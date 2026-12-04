"use client";

/**
 * @module @4diac/web/features/mesh-editor/model/WireRoutingContext
 * @description Store seletivo por aresta e contexto React que coordena o roteamento ortogonal global
 * dos fios sem disparar recálculos durante pan/zoom nem re-renderizar fios não afetados.
 */

import {
    createContext,
    useCallback,
    useContext,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
} from "react";
import {
    Position,
    useNodesInitialized,
    useStore,
    useStoreApi,
    type Edge,
    type Node,
} from "@xyflow/react";
import { CANVAS_NODE_TYPES } from "@4diac/shared";
import { isVirtualCanvasNode } from "../lib/meshVariables";
import {
    computeAllWireRoutes,
    type ObstacleRect,
    type Point,
    type WireRouteInput,
    type WireRouteResult,
    type WireSide,
} from "../lib/wireRouter";

const DEFAULT_FB_WIDTH = 192;
const DEFAULT_FB_HEIGHT = 136;
const DEFAULT_VARTABLE_WIDTH = 400;
const DEFAULT_VARTABLE_HEIGHT = 240;

function routesEquivalent(a: WireRouteResult | undefined, b: WireRouteResult): boolean {
    if (!a) return false;
    if (
        a.svgPath !== b.svgPath ||
        a.isManual !== b.isManual ||
        a.points.length !== b.points.length ||
        a.junctions.length !== b.junctions.length ||
        a.labelPosition.x !== b.labelPosition.x ||
        a.labelPosition.y !== b.labelPosition.y
    ) {
        return false;
    }
    for (let i = 0; i < a.junctions.length; i++) {
        if (
            a.junctions[i].x !== b.junctions[i].x ||
            a.junctions[i].y !== b.junctions[i].y
        ) {
            return false;
        }
    }
    return true;
}

class WireRouteStore {
    private routes = new Map<string, WireRouteResult>();
    private edgeListeners = new Map<string, Set<() => void>>();
    private draggingEdgeId: string | null = null;
    private draggingListeners = new Set<() => void>();

    getRoute(edgeId: string): WireRouteResult | undefined {
        return this.routes.get(edgeId);
    }

    getAllRoutes(): Map<string, WireRouteResult> {
        return this.routes;
    }

    subscribeEdge(edgeId: string, listener: () => void): () => void {
        let set = this.edgeListeners.get(edgeId);
        if (!set) {
            set = new Set();
            this.edgeListeners.set(edgeId, set);
        }
        set.add(listener);
        return () => {
            const current = this.edgeListeners.get(edgeId);
            if (!current) return;
            current.delete(listener);
            if (current.size === 0) {
                this.edgeListeners.delete(edgeId);
            }
        };
    }

    getDraggingEdgeId(): string | null {
        return this.draggingEdgeId;
    }

    setDraggingEdgeId = (edgeId: string | null): void => {
        if (this.draggingEdgeId === edgeId) return;
        this.draggingEdgeId = edgeId;
        for (const listener of this.draggingListeners) {
            listener();
        }
    };

    subscribeDragging = (listener: () => void): () => void => {
        this.draggingListeners.add(listener);
        return () => {
            this.draggingListeners.delete(listener);
        };
    };

    setRoutes(nextRoutes: Map<string, WireRouteResult>): void {
        const changedIds: string[] = [];
        const merged = new Map<string, WireRouteResult>();

        for (const [edgeId, nextRoute] of nextRoutes) {
            const prevRoute = this.routes.get(edgeId);
            if (routesEquivalent(prevRoute, nextRoute)) {
                merged.set(edgeId, prevRoute!);
            } else {
                merged.set(edgeId, nextRoute);
                changedIds.push(edgeId);
            }
        }

        for (const oldEdgeId of this.routes.keys()) {
            if (!nextRoutes.has(oldEdgeId)) {
                changedIds.push(oldEdgeId);
            }
        }

        this.routes = merged;

        for (const edgeId of changedIds) {
            const listeners = this.edgeListeners.get(edgeId);
            if (!listeners) continue;
            for (const listener of listeners) {
                listener();
            }
        }
    }
}

const WireRouteStoreContext = createContext<WireRouteStore | null>(null);

function positionToWireSide(pos?: Position | null): WireSide {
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
            return "right";
    }
}

function parseNumericSize(val: unknown): number | undefined {
    if (typeof val === "number" && Number.isFinite(val) && val > 0) return val;
    if (typeof val === "string") {
        const parsed = parseFloat(val);
        if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return undefined;
}

function parseWaypoints(data: Record<string, unknown> | undefined): Point[] | undefined {
    const raw = data?.waypoints;
    if (!Array.isArray(raw) || raw.length === 0) return undefined;
    const valid: Point[] = [];
    for (const item of raw) {
        if (
            item &&
            typeof item === "object" &&
            typeof (item as { x?: unknown }).x === "number" &&
            typeof (item as { y?: unknown }).y === "number" &&
            Number.isFinite((item as { x: number }).x) &&
            Number.isFinite((item as { y: number }).y)
        ) {
            valid.push({
                x: (item as { x: number }).x,
                y: (item as { y: number }).y,
            });
        }
    }
    return valid.length > 0 ? valid : undefined;
}

function getNodeGeometrySignature(node: Node): string {
    const w =
        node.measured?.width ??
        node.width ??
        parseNumericSize(node.style?.width) ??
        0;
    const h =
        node.measured?.height ??
        node.height ??
        parseNumericSize(node.style?.height) ??
        0;
    const cfg = (node.data?.config ?? {}) as Record<string, unknown>;
    const dynPorts = `${cfg.num_in ?? ""}:${cfg.num_out ?? ""}:${cfg.regs_in ?? ""}:${cfg.regs_out ?? ""}`;
    return `${node.id}:${node.type ?? ""}@${Math.round(node.position.x)},${Math.round(node.position.y)},${Math.round(w)}x${Math.round(h)}[${dynPorts}]`;
}

function getEdgeGeometrySignature(edge: Edge): string {
    const wps = parseWaypoints(edge.data as Record<string, unknown> | undefined);
    const wpStr = wps ? wps.map((p) => `${p.x},${p.y}`).join(";") : "";
    return `${edge.id}:${edge.source}#${edge.sourceHandle ?? ""}->${edge.target}#${edge.targetHandle ?? ""}[${wpStr}]`;
}

export interface WireRoutingProviderProps {
    nodes: Node[];
    edges: Edge[];
    children: ReactNode;
}

/**
 * Envolve o `<ReactFlow>` (dentro de `<ReactFlowProvider>`) fornecendo rotas ortogonais
 * incrementais e seletivas por fio.
 */
export function WireRoutingProvider({ nodes, edges, children }: WireRoutingProviderProps) {
    const storeApi = useStoreApi();
    const nodesInitialized = useNodesInitialized();
    const [store] = useState(() => new WireRouteStore());

    const internalGeometrySig = useStore((s) => {
        if (s.nodeLookup.size === 0) return "";
        const parts: string[] = [];
        for (const [id, internal] of s.nodeLookup) {
            const mw = Math.round(internal.measured?.width ?? 0);
            const mh = Math.round(internal.measured?.height ?? 0);
            const hb = internal.internals.handleBounds;
            if (!hb) {
                parts.push(`${id}:${mw}x${mh}:none`);
                continue;
            }
            const src =
                hb.source
                    ?.map(
                        (h) =>
                            `${h.id ?? ""}@${Math.round(h.x)},${Math.round(h.y)},${Math.round(h.width)}x${Math.round(h.height)}`
                    )
                    .join(",") ?? "";
            const tgt =
                hb.target
                    ?.map(
                        (h) =>
                            `${h.id ?? ""}@${Math.round(h.x)},${Math.round(h.y)},${Math.round(h.width)}x${Math.round(h.height)}`
                    )
                    .join(",") ?? "";
            parts.push(`${id}:${mw}x${mh}:S[${src}]T[${tgt}]`);
        }
        return parts.join("|");
    });

    const draggingEdgeId = useSyncExternalStore(
        store.subscribeDragging,
        () => store.getDraggingEdgeId(),
        () => null
    );

    const isAnyNodeDragging = nodes.some((node) => Boolean(node.dragging));
    const isInteractiveDrag = isAnyNodeDragging || draggingEdgeId !== null;

    const nodeSigs = useMemo(() => {
        const map = new Map<string, string>();
        const parts: string[] = [];
        for (const node of nodes) {
            const sig = getNodeGeometrySignature(node);
            map.set(node.id, sig);
            parts.push(sig);
        }
        return { map, key: parts.join("||") };
    }, [nodes]);

    const edgeSigs = useMemo(() => {
        const map = new Map<string, string>();
        const parts: string[] = [];
        for (const edge of edges) {
            const sig = getEdgeGeometrySignature(edge);
            map.set(edge.id, sig);
            parts.push(sig);
        }
        return { map, key: parts.join("||") };
    }, [edges]);

    const prevNodeSigsRef = useRef<Map<string, string>>(new Map());
    const prevEdgeSigsRef = useRef<Map<string, string>>(new Map());
    const prevRunKeyRef = useRef<string>("");

    useLayoutEffect(() => {
        const runKey = `${nodeSigs.key}##${edgeSigs.key}##${nodesInitialized ? 1 : 0}##${internalGeometrySig}##${isInteractiveDrag ? 1 : 0}##${draggingEdgeId ?? ""}`;
        if (prevRunKeyRef.current === runKey) {
            return;
        }

        const nodeLookup = storeApi.getState().nodeLookup;
        const nodeMap = new Map(nodes.map((n) => [n.id, n]));

        const dirtyNodeIds = new Set<string>();
        const prevNodes = prevNodeSigsRef.current;
        for (const [id, sig] of nodeSigs.map) {
            if (prevNodes.get(id) !== sig) {
                dirtyNodeIds.add(id);
            }
        }
        for (const oldId of prevNodes.keys()) {
            if (!nodeSigs.map.has(oldId)) {
                dirtyNodeIds.add(oldId);
            }
        }

        const dirtyEdgeIds = new Set<string>();
        const prevEdges = prevEdgeSigsRef.current;
        for (const [id, sig] of edgeSigs.map) {
            if (prevEdges.get(id) !== sig) {
                dirtyEdgeIds.add(id);
            }
        }
        if (draggingEdgeId) {
            dirtyEdgeIds.add(draggingEdgeId);
        }

        const getNodeBox = (node: Node): ObstacleRect => {
            const internal = nodeLookup.get(node.id);
            const absPos = internal?.internals.positionAbsolute ?? node.position;
            const isVarTable = node.type === CANVAS_NODE_TYPES.VARIABLE_TABLE;
            const fallbackW = isVarTable ? DEFAULT_VARTABLE_WIDTH : DEFAULT_FB_WIDTH;
            const fallbackH = isVarTable ? DEFAULT_VARTABLE_HEIGHT : DEFAULT_FB_HEIGHT;

            const width =
                internal?.measured?.width ??
                node.measured?.width ??
                internal?.width ??
                node.width ??
                parseNumericSize(node.style?.width) ??
                fallbackW;
            const height =
                internal?.measured?.height ??
                node.measured?.height ??
                internal?.height ??
                node.height ??
                parseNumericSize(node.style?.height) ??
                fallbackH;

            return {
                id: node.id,
                x: absPos.x,
                y: absPos.y,
                width,
                height,
            };
        };

        const obstacles: ObstacleRect[] = [];
        for (const node of nodes) {
            if (isVirtualCanvasNode(node) && node.type !== CANVAS_NODE_TYPES.VARIABLE_TABLE) {
                continue;
            }
            obstacles.push(getNodeBox(node));
        }

        const resolvePort = (
            nodeId: string,
            handleId: string | null | undefined,
            kind: "source" | "target"
        ): { point: Point; side: WireSide } | null => {
            const node = nodeMap.get(nodeId);
            if (!node) return null;

            const box = getNodeBox(node);
            const internal = nodeLookup.get(nodeId);
            const handles =
                kind === "source"
                    ? internal?.internals.handleBounds?.source
                    : internal?.internals.handleBounds?.target;

            const matched = handles?.find((h) => (handleId ? h.id === handleId : true));

            if (matched) {
                const side = positionToWireSide(matched.position);
                let px = box.x + matched.x;
                let py = box.y + matched.y;
                if (side === "right") {
                    px += matched.width;
                    py += matched.height / 2;
                } else if (side === "left") {
                    py += matched.height / 2;
                } else if (side === "top") {
                    px += matched.width / 2;
                } else {
                    px += matched.width / 2;
                    py += matched.height;
                }
                return { point: { x: px, y: py }, side };
            }

            const isEvent = Boolean(handleId?.startsWith("EV_"));
            const yRatio = isEvent ? 0.56 : 0.78;
            if (kind === "source") {
                return {
                    point: { x: box.x + box.width, y: box.y + box.height * yRatio },
                    side: "right",
                };
            }
            return {
                point: { x: box.x, y: box.y + box.height * yRatio },
                side: "left",
            };
        };

        const inputs: WireRouteInput[] = [];
        for (const edge of edges) {
            const src = resolvePort(edge.source, edge.sourceHandle, "source");
            const tgt = resolvePort(edge.target, edge.targetHandle, "target");
            if (!src || !tgt) continue;

            inputs.push({
                id: edge.id,
                sourceNodeId: edge.source,
                targetNodeId: edge.target,
                sourceHandle: edge.sourceHandle,
                targetHandle: edge.targetHandle,
                source: src.point,
                target: tgt.point,
                sourceSide: src.side,
                targetSide: tgt.side,
                waypoints: parseWaypoints(edge.data as Record<string, unknown> | undefined),
            });
        }

        const existingRoutes = store.getAllRoutes();
        const useFastIncremental = isInteractiveDrag && existingRoutes.size > 0;

        const nextRoutes = computeAllWireRoutes(
            inputs,
            obstacles,
            useFastIncremental
                ? {
                      mode: "fast",
                      previousRoutes: existingRoutes,
                      dirtyNodeIds,
                      dirtyEdgeIds,
                  }
                : { mode: "full" }
        );

        store.setRoutes(nextRoutes);
        prevNodeSigsRef.current = nodeSigs.map;
        prevEdgeSigsRef.current = edgeSigs.map;
        prevRunKeyRef.current = runKey;
    }, [
        draggingEdgeId,
        edgeSigs,
        edges,
        internalGeometrySig,
        isInteractiveDrag,
        nodeSigs,
        nodes,
        nodesInitialized,
        store,
        storeApi,
    ]);

    return (
        <WireRouteStoreContext.Provider value={store}>
            {children}
        </WireRouteStoreContext.Provider>
    );
}

/**
 * Assina seletivamente apenas a rota calculada do `edgeId` informado.
 */
export function useWireRoute(edgeId: string): WireRouteResult | undefined {
    const store = useContext(WireRouteStoreContext);
    const subscribe = useCallback(
        (onStoreChange: () => void) =>
            store ? store.subscribeEdge(edgeId, onStoreChange) : () => {},
        [store, edgeId]
    );
    const getSnapshot = useCallback(
        () => (store ? store.getRoute(edgeId) : undefined),
        [store, edgeId]
    );
    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * Retorna um callback estável para sinalizar ao contexto qual fio está em arraste interativo
 * (ativando roteamento incremental durante o movimento e refinamento completo ao soltar).
 */
export function useWireDragControl(): (edgeId: string | null) => void {
    const store = useContext(WireRouteStoreContext);
    return useCallback(
        (edgeId: string | null) => {
            store?.setDraggingEdgeId(edgeId);
        },
        [store]
    );
}
