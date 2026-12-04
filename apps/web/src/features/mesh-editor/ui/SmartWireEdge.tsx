"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/SmartWireEdge
 * @description Componente customizado de fio ortogonal interativo para React Flow com suporte a:
 * desvio automático de obstáculos, separação de canais, arcos em cruzamentos, junções em derivações
 * e manipulação manual livre de segmentos e quebras (waypoints).
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    EdgeLabelRenderer,
    Position,
    useReactFlow,
    type EdgeProps,
} from "@xyflow/react";
import { Plus, RotateCcw } from "lucide-react";
import {
    computeAllWireRoutes,
    dragOrthogonalSegment,
    insertBreakpointOnSegment,
    moveWaypoint,
    removeWaypoint,
    snapToWireGrid,
    splitSegmentWithJog,
    WIRE_GRID_SIZE,
    type Point,
    type WireRouteResult,
    type WireSegment,
    type WireSide,
} from "../lib/wireRouter";
import { useWireDragControl, useWireRoute } from "../model/WireRoutingContext";

function positionToSide(pos: Position | undefined, fallback: WireSide): WireSide {
    switch (pos) {
        case Position.Left:
            return "left";
        case Position.Right:
            return "right";
        case Position.Top:
            return "top";
        case Position.Bottom:
            return "bottom";
        default:
            return fallback;
    }
}

function readEdgeWaypoints(data: Record<string, unknown> | undefined): Point[] {
    const raw = data?.waypoints;
    if (!Array.isArray(raw)) return [];
    const pts: Point[] = [];
    for (const item of raw) {
        if (
            item &&
            typeof item === "object" &&
            typeof (item as { x?: unknown }).x === "number" &&
            typeof (item as { y?: unknown }).y === "number" &&
            Number.isFinite((item as { x: number }).x) &&
            Number.isFinite((item as { y: number }).y)
        ) {
            pts.push({
                x: (item as { x: number }).x,
                y: (item as { y: number }).y,
            });
        }
    }
    return pts;
}

/**
 * Renderiza um fio IEC 61499 ortogonal roteado coordenadamente e editável diretamente no canvas.
 */
function SmartWireEdgeInner({
    id,
    source,
    target,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    sourceHandleId,
    targetHandleId,
    style,
    markerEnd,
    selected,
    data,
}: EdgeProps) {
    const { setEdges, screenToFlowPosition } = useReactFlow();
    const contextRoute = useWireRoute(id);
    const setDraggingEdgeId = useWireDragControl();

    const [hoveredSegmentIdx, setHoveredSegmentIdx] = useState<number | null>(null);
    const [activeDragKind, setActiveDragKind] = useState<string | null>(null);
    const [liveAnnouncement, setLiveAnnouncement] = useState<string>("");
    const activeCleanupRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        return () => {
            activeCleanupRef.current?.();
            activeCleanupRef.current = null;
        };
    }, []);

    const sourceSide = positionToSide(sourcePosition, "right");
    const targetSide = positionToSide(targetPosition, "left");
    const savedWaypoints = useMemo(
        () => readEdgeWaypoints((data ?? {}) as Record<string, unknown>),
        [data]
    );

    const route: WireRouteResult = useMemo(() => {
        if (contextRoute && contextRoute.points.length >= 2) {
            const first = contextRoute.points[0];
            const last = contextRoute.points[contextRoute.points.length - 1];
            const endpointsMatch =
                Math.abs(first.x - sourceX) <= 3 &&
                Math.abs(first.y - sourceY) <= 3 &&
                Math.abs(last.x - targetX) <= 3 &&
                Math.abs(last.y - targetY) <= 3;
            if (endpointsMatch) {
                return contextRoute;
            }
        }
        const map = computeAllWireRoutes(
            [
                {
                    id,
                    sourceNodeId: source,
                    targetNodeId: target,
                    sourceHandle: sourceHandleId,
                    targetHandle: targetHandleId,
                    source: { x: sourceX, y: sourceY },
                    target: { x: targetX, y: targetY },
                    sourceSide,
                    targetSide,
                    waypoints: savedWaypoints.length > 0 ? savedWaypoints : undefined,
                },
            ],
            [],
            { mode: "fast" }
        );
        return map.get(id)!;
    }, [
        contextRoute,
        id,
        savedWaypoints,
        source,
        sourceHandleId,
        sourceSide,
        sourceX,
        sourceY,
        target,
        targetHandleId,
        targetSide,
        targetX,
        targetY,
    ]);

    const isEvent =
        Boolean(sourceHandleId?.startsWith("EV_")) ||
        Boolean(targetHandleId?.startsWith("EV_")) ||
        String(style?.stroke ?? "").toLowerCase() === "#dc2626";

    const strokeColor =
        typeof style?.stroke === "string" && style.stroke
            ? style.stroke
            : isEvent
              ? "#dc2626"
              : "#2563eb";

    const haloColor = isEvent ? "#ef4444" : "#3b82f6";

    const announce = useCallback((message: string) => {
        setLiveAnnouncement(message);
    }, []);

    const commitWaypoints = useCallback(
        (nextWaypoints: Point[] | undefined, selectThisEdge: boolean = true) => {
            setEdges((eds) =>
                eds.map((edge) => {
                    if (edge.id !== id) {
                        return selectThisEdge && edge.selected
                            ? { ...edge, selected: false }
                            : edge;
                    }
                    const nextData: Record<string, unknown> = { ...(edge.data ?? {}) };
                    if (nextWaypoints && nextWaypoints.length > 0) {
                        nextData.waypoints = nextWaypoints;
                    } else {
                        delete nextData.waypoints;
                    }
                    return {
                        ...edge,
                        selected: selectThisEdge ? true : edge.selected,
                        data: nextData,
                    };
                })
            );
        },
        [id, setEdges]
    );

    const selectEdgeOnly = useCallback(
        (additive: boolean) => {
            setEdges((eds) =>
                eds.map((edge) => {
                    if (edge.id === id) {
                        return { ...edge, selected: additive ? !edge.selected : true };
                    }
                    return additive ? edge : edge.selected ? { ...edge, selected: false } : edge;
                })
            );
        },
        [id, setEdges]
    );

    const startWindowDrag = useCallback(
        (
            dragKind: string,
            startClientX: number,
            startClientY: number,
            onDragMove: (flowPos: Point) => void,
            onClickWithoutDrag?: (flowPos: Point) => void
        ) => {
            activeCleanupRef.current?.();

            let hasDragged = false;
            let rafId: number | null = null;
            let pendingClientPos: Point | null = null;

            const flushPending = () => {
                rafId = null;
                if (!pendingClientPos) return;
                const pos = pendingClientPos;
                pendingClientPos = null;
                onDragMove(screenToFlowPosition(pos));
            };

            const handleMove = (moveEvent: PointerEvent) => {
                const dist = Math.hypot(
                    moveEvent.clientX - startClientX,
                    moveEvent.clientY - startClientY
                );
                if (!hasDragged) {
                    if (dist < 4) return;
                    hasDragged = true;
                    setActiveDragKind(dragKind);
                    setDraggingEdgeId(id);
                }
                pendingClientPos = { x: moveEvent.clientX, y: moveEvent.clientY };
                if (rafId === null) {
                    rafId = window.requestAnimationFrame(flushPending);
                }
            };

            const cleanup = () => {
                if (rafId !== null) {
                    window.cancelAnimationFrame(rafId);
                    rafId = null;
                }
                window.removeEventListener("pointermove", handleMove);
                window.removeEventListener("pointerup", handleEnd);
                window.removeEventListener("pointercancel", handleCancel);
                setActiveDragKind(null);
                setDraggingEdgeId(null);
                activeCleanupRef.current = null;
            };

            const handleCancel = () => {
                pendingClientPos = null;
                cleanup();
            };

            const handleEnd = (endEvent: PointerEvent) => {
                if (hasDragged && pendingClientPos) {
                    const lastPos = pendingClientPos;
                    pendingClientPos = null;
                    onDragMove(screenToFlowPosition(lastPos));
                }
                cleanup();
                if (!hasDragged && onClickWithoutDrag) {
                    onClickWithoutDrag(
                        screenToFlowPosition({
                            x: endEvent.clientX,
                            y: endEvent.clientY,
                        })
                    );
                }
            };

            activeCleanupRef.current = cleanup;
            window.addEventListener("pointermove", handleMove);
            window.addEventListener("pointerup", handleEnd);
            window.addEventListener("pointercancel", handleCancel);
        },
        [id, screenToFlowPosition, setDraggingEdgeId]
    );

    const handleSegmentPointerDown = useCallback(
        (event: React.PointerEvent<SVGPathElement>, seg: WireSegment) => {
            if (event.button !== 0) return;
            event.stopPropagation();

            const snapshotPoints = route.points.map((p) => ({ ...p }));
            const shiftKey = event.shiftKey;

            startWindowDrag(
                `seg-${seg.index}`,
                event.clientX,
                event.clientY,
                (flowPos) => {
                    const coord = seg.orientation === "horizontal" ? flowPos.y : flowPos.x;
                    const nextWaypoints = dragOrthogonalSegment(
                        snapshotPoints,
                        seg.index,
                        coord,
                        sourceSide,
                        targetSide
                    );
                    commitWaypoints(nextWaypoints, true);
                },
                () => {
                    selectEdgeOnly(shiftKey);
                }
            );
        },
        [commitWaypoints, route.points, selectEdgeOnly, sourceSide, startWindowDrag, targetSide]
    );

    const handleSegmentDoubleClick = useCallback(
        (event: React.MouseEvent<SVGPathElement>, seg: WireSegment) => {
            event.stopPropagation();
            const flowPos = screenToFlowPosition({
                x: event.clientX,
                y: event.clientY,
            });
            const { waypoints } = insertBreakpointOnSegment(route.points, seg.index, flowPos);
            commitWaypoints(waypoints, true);
            announce("Quebra adicionada no fio.");
        },
        [announce, commitWaypoints, route.points, screenToFlowPosition]
    );

    const handleMidpointPointerDown = useCallback(
        (event: React.PointerEvent<HTMLButtonElement>, seg: WireSegment) => {
            if (event.button !== 0) return;
            event.stopPropagation();

            const snapshotPoints = route.points.map((p) => ({ ...p }));

            startWindowDrag(
                `mid-${seg.index}`,
                event.clientX,
                event.clientY,
                (flowPos) => {
                    const offsetCoord = seg.orientation === "horizontal" ? flowPos.y : flowPos.x;
                    const nextWaypoints = splitSegmentWithJog(
                        snapshotPoints,
                        seg.index,
                        offsetCoord
                    );
                    commitWaypoints(nextWaypoints, true);
                },
                () => {
                    const { waypoints } = insertBreakpointOnSegment(
                        snapshotPoints,
                        seg.index,
                        seg.midPoint
                    );
                    commitWaypoints(waypoints, true);
                    announce("Quebra adicionada no segmento.");
                }
            );
        },
        [announce, commitWaypoints, route.points, startWindowDrag]
    );

    const handleWaypointPointerDown = useCallback(
        (event: React.PointerEvent<HTMLButtonElement>, wpIndex: number) => {
            if (event.button !== 0) return;
            event.stopPropagation();

            const snapshotWaypoints = savedWaypoints.map((wp) => ({ ...wp }));
            startWindowDrag(
                `wp-${wpIndex}`,
                event.clientX,
                event.clientY,
                (flowPos) => {
                    const nextWaypoints = moveWaypoint(snapshotWaypoints, wpIndex, flowPos);
                    commitWaypoints(nextWaypoints, true);
                }
            );
        },
        [commitWaypoints, savedWaypoints, startWindowDrag]
    );

    const handleRemoveWaypointAt = useCallback(
        (wpIndex: number) => {
            const nextWaypoints = removeWaypoint(savedWaypoints, wpIndex);
            commitWaypoints(nextWaypoints.length > 0 ? nextWaypoints : undefined, true);
            announce(
                nextWaypoints.length > 0
                    ? `Quebra ${wpIndex + 1} removida.`
                    : "Fio restaurado para roteamento automático."
            );
        },
        [announce, commitWaypoints, savedWaypoints]
    );

    const handleWaypointKeyDown = useCallback(
        (event: React.KeyboardEvent<HTMLButtonElement>, wpIndex: number) => {
            const current = savedWaypoints[wpIndex];
            if (!current) return;

            let dx = 0;
            let dy = 0;
            if (event.key === "ArrowLeft") dx = -WIRE_GRID_SIZE;
            else if (event.key === "ArrowRight") dx = WIRE_GRID_SIZE;
            else if (event.key === "ArrowUp") dy = -WIRE_GRID_SIZE;
            else if (event.key === "ArrowDown") dy = WIRE_GRID_SIZE;
            else if (event.key === "Backspace" || event.key === "Delete") {
                event.preventDefault();
                event.stopPropagation();
                handleRemoveWaypointAt(wpIndex);
                return;
            } else {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            const nextPos = {
                x: snapToWireGrid(current.x + dx),
                y: snapToWireGrid(current.y + dy),
            };
            commitWaypoints(moveWaypoint(savedWaypoints, wpIndex, nextPos), true);
            announce(`Quebra ${wpIndex + 1} movida.`);
        },
        [announce, commitWaypoints, handleRemoveWaypointAt, savedWaypoints]
    );

    const handleResetAutoRoute = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            commitWaypoints(undefined, true);
            announce("Fio restaurado para rota automática.");
        },
        [announce, commitWaypoints]
    );

    const visibleMidpoints = selected
        ? route.segments.filter((seg) => seg.length >= 44)
        : [];

    return (
        <>
            {selected && (
                <path
                    d={route.svgPath}
                    fill="none"
                    stroke={haloColor}
                    strokeWidth={8}
                    strokeOpacity={0.22}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ pointerEvents: "none" }}
                />
            )}

            {hoveredSegmentIdx !== null && route.segments[hoveredSegmentIdx] && (
                <line
                    x1={route.segments[hoveredSegmentIdx].p1.x}
                    y1={route.segments[hoveredSegmentIdx].p1.y}
                    x2={route.segments[hoveredSegmentIdx].p2.x}
                    y2={route.segments[hoveredSegmentIdx].p2.y}
                    stroke={haloColor}
                    strokeWidth={6}
                    strokeOpacity={0.26}
                    strokeLinecap="round"
                    style={{ pointerEvents: "none" }}
                />
            )}

            <path
                id={id}
                d={route.svgPath}
                className="react-flow__edge-path"
                fill="none"
                markerEnd={markerEnd}
                style={{
                    ...style,
                    stroke: strokeColor,
                    strokeWidth: selected ? 2.6 : (style?.strokeWidth ?? 2),
                    fill: "none",
                }}
            />

            {route.junctions.map((junction, idx) => (
                <circle
                    key={`junction-${id}-${idx}`}
                    cx={junction.x}
                    cy={junction.y}
                    r={3.5}
                    fill={strokeColor}
                    style={{ pointerEvents: "none" }}
                />
            ))}

            {route.segments.map((seg) => {
                const cursorClass =
                    seg.orientation === "horizontal" ? "ns-resize" : "ew-resize";
                return (
                    <path
                        key={`hit-${id}-${seg.index}`}
                        d={`M ${seg.p1.x} ${seg.p1.y} L ${seg.p2.x} ${seg.p2.y}`}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        style={{
                            pointerEvents: "stroke",
                            cursor: activeDragKind ? "grabbing" : cursorClass,
                        }}
                        onMouseEnter={() => setHoveredSegmentIdx(seg.index)}
                        onMouseLeave={() =>
                            setHoveredSegmentIdx((prev) => (prev === seg.index ? null : prev))
                        }
                        onPointerDown={(e) => handleSegmentPointerDown(e, seg)}
                        onDoubleClick={(e) => handleSegmentDoubleClick(e, seg)}
                    />
                );
            })}

            {selected && (
                <EdgeLabelRenderer>
                    <div className="sr-only" aria-live="polite">
                        {liveAnnouncement}
                    </div>

                    {visibleMidpoints.map((seg) => (
                        <button
                            key={`mid-${id}-${seg.index}`}
                            type="button"
                            title="Arraste para criar degrau ortogonal ou clique para inserir quebra"
                            aria-label={`Dividir segmento ${seg.index + 1} do fio`}
                            onPointerDown={(e) => handleMidpointPointerDown(e, seg)}
                            style={{
                                position: "absolute",
                                transform: `translate(-50%, -50%) translate(${seg.midPoint.x}px, ${seg.midPoint.y}px)`,
                                pointerEvents: "all",
                            }}
                            className="nodrag nopan wire-drag-handle w-4 h-4 rounded-full bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-600 text-neutral-700 dark:text-neutral-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 shadow-xs flex items-center justify-center transition-colors"
                        >
                            <Plus size={10} strokeWidth={2.5} />
                        </button>
                    ))}

                    {savedWaypoints.map((wp, idx) => (
                        <button
                            key={`wp-${id}-${idx}`}
                            type="button"
                            title="Arraste para mover a quebra • Use setas do teclado • Duplo clique ou botão direito para remover"
                            aria-label={`Alça da quebra ${idx + 1} do fio. Use as setas do teclado para mover ou Delete para remover.`}
                            onPointerDown={(e) => handleWaypointPointerDown(e, idx)}
                            onDoubleClick={(e) => {
                                e.stopPropagation();
                                handleRemoveWaypointAt(idx);
                            }}
                            onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleRemoveWaypointAt(idx);
                            }}
                            onKeyDown={(e) => handleWaypointKeyDown(e, idx)}
                            style={{
                                position: "absolute",
                                transform: `translate(-50%, -50%) translate(${wp.x}px, ${wp.y}px)`,
                                pointerEvents: "all",
                            }}
                            className={`nodrag nopan wire-drag-handle w-3.5 h-3.5 rounded-full border-2 bg-white dark:bg-neutral-950 shadow-sm transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-blue-600 ${
                                isEvent
                                    ? "border-red-600 dark:border-red-400"
                                    : "border-blue-600 dark:border-blue-400"
                            }`}
                        />
                    ))}

                    {route.isManual && (
                        <button
                            type="button"
                            onClick={handleResetAutoRoute}
                            title="Remover quebras manuais e recalcular rota automática"
                            style={{
                                position: "absolute",
                                transform: `translate(-50%, -140%) translate(${route.labelPosition.x}px, ${route.labelPosition.y}px)`,
                                pointerEvents: "all",
                            }}
                            className="nodrag nopan flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/95 dark:bg-[#111317]/95 border border-neutral-200 dark:border-neutral-700 text-[10px] font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 shadow-xs cursor-pointer transition-colors"
                        >
                            <RotateCcw size={10} />
                            Auto-rota
                        </button>
                    )}
                </EdgeLabelRenderer>
            )}
        </>
    );
}

export const SmartWireEdge = memo(SmartWireEdgeInner);
