"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/RightSidebar
 * @description Barra lateral contextual direita do editor IEC 61499: alterna entre o Catálogo de Blocos
 * e o Painel de Propriedades conforme a seleção no canvas.
 */

import { useReactFlow, useStore, useStoreApi } from "@xyflow/react";
import { GitBranch, Minus, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
    CANVAS_NODE_TYPES,
    type CanvasTextFontSize,
    type CanvasTextTone,
    type ICanvasTextData,
    type IVariableTableData,
} from "@4diac/shared";
import {
    computeAllWireRoutes,
    insertBreakpointOnSegment,
    moveWaypoint,
    removeWaypoint,
    snapToWireGrid,
    WIRE_GRID_SIZE,
    type Point,
} from "../lib/wireRouter";
import { useWireRoute } from "../model/WireRoutingContext";
import { BlockCatalog } from "./BlockCatalog";
import { PropertiesPanel } from "./PropertiesPanel";

export interface RightSidebarProps {
    activeTargetIp?: string | null;
    onEditLuaNode?: (nodeId: string) => void;
}

/**
 * Renderiza a barra lateral direita do ambiente de engenharia de malhas.
 */
export function RightSidebar({ activeTargetIp, onEditLuaNode }: RightSidebarProps) {
    const storeApi = useStoreApi();
    const { setEdges, updateNodeData } = useReactFlow();

    const selectedNodeId = useStore((s) => s.nodes.find((n) => n.selected)?.id ?? null);
    const selectedNodeType = useStore((s) => s.nodes.find((n) => n.selected)?.type ?? null);
    const selectedNodeData = useStore(
        (s) => s.nodes.find((n) => n.selected)?.data ?? null
    );
    const selectedEdge = useStore((s) =>
        s.nodes.some((n) => n.selected) ? undefined : s.edges.find((e) => e.selected)
    );
    const selectedEdgeSrcLabel = useStore((s) => {
        if (!selectedEdge) return "";
        const n = s.nodes.find((node) => node.id === selectedEdge.source);
        return (n?.data?.label as string) || selectedEdge.source;
    });
    const selectedEdgeTgtLabel = useStore((s) => {
        if (!selectedEdge) return "";
        const n = s.nodes.find((node) => node.id === selectedEdge.target);
        return (n?.data?.label as string) || selectedEdge.target;
    });

    const activeEdgeRoute = useWireRoute(selectedEdge?.id ?? "");

    const hasSelectedNode = selectedNodeId !== null;
    const isTextNote = selectedNodeType === CANVAS_NODE_TYPES.TEXT_NOTE;
    const isVariableTable = selectedNodeType === CANVAS_NODE_TYPES.VARIABLE_TABLE;

    const isEventEdge = selectedEdge
        ? Boolean(selectedEdge.sourceHandle?.startsWith("EV_")) ||
          Boolean(selectedEdge.targetHandle?.startsWith("EV_")) ||
          String(selectedEdge.style?.stroke ?? "").toLowerCase() === "#dc2626"
        : false;

    const headerTitle = hasSelectedNode
        ? isTextNote
            ? "Nota de Texto"
            : isVariableTable
              ? "Tabela de Variáveis"
              : "Propriedades do Bloco"
        : selectedEdge
          ? "Propriedades do Fio"
          : "Catálogo de Blocos";

    const headerBadge = hasSelectedNode
        ? isTextNote
            ? "TEXTO"
            : isVariableTable
              ? "TABELA"
              : (selectedNodeData?.blockType as string) || selectedNodeType
        : selectedEdge
          ? isEventEdge
              ? "EVENTO"
              : "DADO"
          : null;

    const formatPortName = (handleId?: string | null) =>
        (handleId ?? "porta").replace(/^(EV|DT)_(IN|OUT)_/, "");

    const updateEdgeWaypoints = (edgeId: string, nextWaypoints: Point[] | undefined) => {
        setEdges((eds) =>
            eds.map((edge) => {
                if (edge.id !== edgeId) return edge;
                const nextData: Record<string, unknown> = { ...(edge.data ?? {}) };
                if (nextWaypoints && nextWaypoints.length > 0) {
                    nextData.waypoints = nextWaypoints;
                } else {
                    delete nextData.waypoints;
                }
                return { ...edge, data: nextData };
            })
        );
    };

    const renderSelectedEdgeInspector = () => {
        if (!selectedEdge) return null;

        const srcLabel = selectedEdgeSrcLabel;
        const tgtLabel = selectedEdgeTgtLabel;

        const rawWaypoints = (selectedEdge.data as { waypoints?: unknown } | undefined)?.waypoints;
        const waypoints: Point[] = Array.isArray(rawWaypoints)
            ? rawWaypoints.filter(
                  (w): w is Point =>
                      Boolean(w) &&
                      typeof (w as Point).x === "number" &&
                      typeof (w as Point).y === "number"
              )
            : [];
        const isManual = waypoints.length > 0;

        const handleAddBreak = () => {
            let routePoints = activeEdgeRoute?.points;
            const currentNodes = storeApi.getState().nodes;
            const srcNode = currentNodes.find((n) => n.id === selectedEdge.source);
            const tgtNode = currentNodes.find((n) => n.id === selectedEdge.target);

            if (!routePoints && srcNode && tgtNode) {
                const srcW = srcNode.measured?.width ?? srcNode.width ?? 192;
                const srcH = srcNode.measured?.height ?? srcNode.height ?? 136;
                const tgtH = tgtNode.measured?.height ?? tgtNode.height ?? 136;
                const yRatio = isEventEdge ? 0.56 : 0.78;
                const map = computeAllWireRoutes(
                    [
                        {
                            id: selectedEdge.id,
                            sourceNodeId: srcNode.id,
                            targetNodeId: tgtNode.id,
                            sourceHandle: selectedEdge.sourceHandle,
                            targetHandle: selectedEdge.targetHandle,
                            source: {
                                x: srcNode.position.x + srcW,
                                y: srcNode.position.y + srcH * yRatio,
                            },
                            target: {
                                x: tgtNode.position.x,
                                y: tgtNode.position.y + tgtH * yRatio,
                            },
                            sourceSide: "right",
                            targetSide: "left",
                            waypoints: waypoints.length > 0 ? waypoints : undefined,
                        },
                    ],
                    [],
                    { mode: "fast" }
                );
                routePoints = map.get(selectedEdge.id)?.points;
            }

            if (routePoints && routePoints.length >= 2) {
                let bestSegIdx = 0;
                let bestLen = -1;
                for (let i = 0; i < routePoints.length - 1; i++) {
                    const len = Math.hypot(
                        routePoints[i + 1].x - routePoints[i].x,
                        routePoints[i + 1].y - routePoints[i].y
                    );
                    if (len > bestLen) {
                        bestLen = len;
                        bestSegIdx = i;
                    }
                }
                const mid = {
                    x: (routePoints[bestSegIdx].x + routePoints[bestSegIdx + 1].x) / 2,
                    y: (routePoints[bestSegIdx].y + routePoints[bestSegIdx + 1].y) / 2,
                };
                const { waypoints: nextWps } = insertBreakpointOnSegment(
                    routePoints,
                    bestSegIdx,
                    mid
                );
                updateEdgeWaypoints(selectedEdge.id, nextWps);
            } else if (srcNode && tgtNode) {
                const midPoint = {
                    x: snapToWireGrid((srcNode.position.x + tgtNode.position.x) / 2),
                    y: snapToWireGrid((srcNode.position.y + tgtNode.position.y) / 2),
                };
                updateEdgeWaypoints(selectedEdge.id, [...waypoints, midPoint]);
            }
        };

        return (
            <div className="flex flex-col gap-4 px-4 pb-4">
                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-900/70 p-3 flex flex-col gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">
                        <GitBranch
                            size={13}
                            className={
                                isEventEdge
                                    ? "text-red-600 dark:text-red-400"
                                    : "text-blue-600 dark:text-blue-400"
                            }
                        />
                        <span>Conexão de {isEventEdge ? "Evento" : "Dado"}</span>
                    </div>
                    <div className="font-mono text-[11px] text-neutral-700 dark:text-neutral-300 break-all">
                        {srcLabel}.{formatPortName(selectedEdge.sourceHandle)} → {tgtLabel}.
                        {formatPortName(selectedEdge.targetHandle)}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Modo:{" "}
                        <span className="font-medium text-neutral-800 dark:text-neutral-200">
                            {isManual
                                ? `Manual • ${waypoints.length} ${waypoints.length === 1 ? "quebra" : "quebras"}`
                                : "Automático (desvio de blocos)"}
                        </span>
                    </div>
                </div>

                <div className="flex flex-col gap-2">
                    <button
                        type="button"
                        onClick={handleAddBreak}
                        className="flex items-center justify-center gap-1.5 w-full py-2 px-3 rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-xs font-semibold transition-colors cursor-pointer"
                    >
                        <Plus size={13} />
                        Adicionar Quebra
                    </button>

                    <button
                        type="button"
                        disabled={!isManual}
                        onClick={() => updateEdgeWaypoints(selectedEdge.id, undefined)}
                        className="flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-45 disabled:pointer-events-none text-neutral-800 dark:text-neutral-200 text-xs font-medium transition-colors cursor-pointer"
                    >
                        <RotateCcw size={12} />
                        Resetar Rota Automática
                    </button>

                    <button
                        type="button"
                        onClick={() =>
                            setEdges((eds) => eds.filter((edge) => edge.id !== selectedEdge.id))
                        }
                        className="flex items-center justify-center gap-1.5 w-full py-1.5 px-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 text-red-700 dark:text-red-300 text-xs font-medium transition-colors cursor-pointer"
                    >
                        <Trash2 size={12} />
                        Remover Fio
                    </button>
                </div>

                {waypoints.length > 0 && (
                    <div className="flex flex-col gap-2">
                        <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                            Quebras Manuais ({waypoints.length})
                        </span>
                        <div className="flex flex-col gap-1.5">
                            {waypoints.map((wp, idx) => (
                                <div
                                    key={`wp-ctrl-${idx}`}
                                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-900/70 text-[11px]"
                                >
                                    <span className="font-medium text-neutral-700 dark:text-neutral-300 shrink-0">
                                        Quebra {idx + 1}
                                    </span>
                                    <div className="flex items-center gap-1 font-mono text-[10px] text-neutral-600 dark:text-neutral-400">
                                        <span>X:{Math.round(wp.x)}</span>
                                        <button
                                            type="button"
                                            title="Mover quebra para esquerda (-8px)"
                                            onClick={() =>
                                                updateEdgeWaypoints(
                                                    selectedEdge.id,
                                                    moveWaypoint(waypoints, idx, {
                                                        x: wp.x - WIRE_GRID_SIZE,
                                                        y: wp.y,
                                                    })
                                                )
                                            }
                                            className="p-0.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                                        >
                                            <Minus size={10} />
                                        </button>
                                        <button
                                            type="button"
                                            title="Mover quebra para direita (+8px)"
                                            onClick={() =>
                                                updateEdgeWaypoints(
                                                    selectedEdge.id,
                                                    moveWaypoint(waypoints, idx, {
                                                        x: wp.x + WIRE_GRID_SIZE,
                                                        y: wp.y,
                                                    })
                                                )
                                            }
                                            className="p-0.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                                        >
                                            <Plus size={10} />
                                        </button>
                                        <span className="ml-1">Y:{Math.round(wp.y)}</span>
                                        <button
                                            type="button"
                                            title="Mover quebra para cima (-8px)"
                                            onClick={() =>
                                                updateEdgeWaypoints(
                                                    selectedEdge.id,
                                                    moveWaypoint(waypoints, idx, {
                                                        x: wp.x,
                                                        y: wp.y - WIRE_GRID_SIZE,
                                                    })
                                                )
                                            }
                                            className="p-0.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                                        >
                                            <Minus size={10} />
                                        </button>
                                        <button
                                            type="button"
                                            title="Mover quebra para baixo (+8px)"
                                            onClick={() =>
                                                updateEdgeWaypoints(
                                                    selectedEdge.id,
                                                    moveWaypoint(waypoints, idx, {
                                                        x: wp.x,
                                                        y: wp.y + WIRE_GRID_SIZE,
                                                    })
                                                )
                                            }
                                            className="p-0.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                                        >
                                            <Plus size={10} />
                                        </button>
                                    </div>
                                    <button
                                        type="button"
                                        title={`Remover Quebra ${idx + 1}`}
                                        onClick={() => {
                                            const next = removeWaypoint(waypoints, idx);
                                            updateEdgeWaypoints(
                                                selectedEdge.id,
                                                next.length > 0 ? next : undefined
                                            );
                                        }}
                                        className="text-neutral-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                                    >
                                        <Trash2 size={11} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                    Arraste qualquer trecho reto do fio para deslocá-lo, dê duplo clique no fio (ou
                    use os botões{" "}
                    <code className="font-mono text-neutral-800 dark:text-neutral-200">+</code>)
                    para criar novas dobras, e dê duplo clique ou clique direito em uma alça para
                    removê-la.
                </p>
            </div>
        );
    };

    const renderSelectedInspector = () => {
        if (!selectedNodeId || !selectedNodeData) return null;

        if (isTextNote) {
            const noteData = selectedNodeData as Partial<ICanvasTextData>;
            const tone: CanvasTextTone = noteData.tone ?? "neutral";
            const fontSize: CanvasTextFontSize = noteData.fontSize ?? "sm";

            return (
                <div className="flex flex-col gap-4 px-4 pb-4">
                    <div className="flex flex-col gap-1.5">
                        <label className="font-semibold text-neutral-700 dark:text-neutral-300">
                            Título da Nota
                        </label>
                        <input
                            type="text"
                            value={noteData.title ?? "Anotação"}
                            onChange={(e) =>
                                updateNodeData(selectedNodeId, { title: e.target.value })
                            }
                            className="border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-3 py-1.5 text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-blue-600"
                        />
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                            Cor
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                            {(
                                [
                                    { id: "neutral", label: "Neutra" },
                                    { id: "blue", label: "Azul" },
                                    { id: "amber", label: "Âmbar" },
                                    { id: "emerald", label: "Verde" },
                                ] as Array<{ id: CanvasTextTone; label: string }>
                            ).map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() =>
                                        updateNodeData(selectedNodeId, { tone: item.id })
                                    }
                                    className={`py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                                        tone === item.id
                                            ? "bg-neutral-900 text-white border-neutral-900 dark:bg-neutral-100 dark:text-neutral-900 dark:border-neutral-100"
                                            : "bg-[#f8f9fa] dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300"
                                    }`}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                            Tamanho do Texto
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                            {(["sm", "md", "lg"] as CanvasTextFontSize[]).map((sz) => (
                                <button
                                    key={sz}
                                    type="button"
                                    onClick={() =>
                                        updateNodeData(selectedNodeId, { fontSize: sz })
                                    }
                                    className={`py-1.5 rounded-lg border text-[11px] font-mono uppercase transition-colors cursor-pointer ${
                                        fontSize === sz
                                            ? "bg-neutral-900 text-white border-neutral-900 dark:bg-neutral-100 dark:text-neutral-900 dark:border-neutral-100"
                                            : "bg-[#f8f9fa] dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300"
                                    }`}
                                >
                                    {sz}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className="font-semibold text-neutral-700 dark:text-neutral-300">
                            Conteúdo
                        </label>
                        <textarea
                            rows={6}
                            value={noteData.text ?? ""}
                            onChange={(e) =>
                                updateNodeData(selectedNodeId, { text: e.target.value })
                            }
                            placeholder="Escreva notas para organizar a malha..."
                            className="border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-3 py-2 text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-blue-600 resize-y"
                        />
                    </div>
                </div>
            );
        }

        if (isVariableTable) {
            const tableData = selectedNodeData as Partial<IVariableTableData>;
            const entries = Array.isArray(tableData.entries) ? tableData.entries : [];

            return (
                <div className="flex flex-col gap-4 px-4 pb-4">
                    <div className="flex flex-col gap-1.5">
                        <label className="font-semibold text-neutral-700 dark:text-neutral-300">
                            Nome da Tabela
                        </label>
                        <input
                            type="text"
                            value={tableData.title ?? "Tabela de Variáveis"}
                            onChange={(e) =>
                                updateNodeData(selectedNodeId, { title: e.target.value })
                            }
                            className="border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-3 py-1.5 text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-blue-600"
                        />
                    </div>

                    <div className="flex items-center justify-between">
                        <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                            Variáveis ({entries.length})
                        </span>
                        <button
                            type="button"
                            onClick={() =>
                                updateNodeData(selectedNodeId, {
                                    entries: [
                                        ...entries,
                                        {
                                            id: `var_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                                            name: "",
                                            value: "",
                                        },
                                    ],
                                })
                            }
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-[11px] font-semibold cursor-pointer"
                        >
                            <Plus size={12} />
                            Variável
                        </button>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        {entries.length === 0 ? (
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                Nenhuma variável cadastrada nesta tabela.
                            </p>
                        ) : (
                            entries.map((entry) => (
                                <div
                                    key={entry.id}
                                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-900/70 font-mono text-[11px]"
                                >
                                    <span className="text-neutral-900 dark:text-neutral-100 truncate">
                                        {entry.name.trim() ? `\${${entry.name.trim()}}` : "(sem nome)"}
                                    </span>
                                    <span className="text-neutral-500 dark:text-neutral-400 truncate max-w-28">
                                        {entry.value || "--"}
                                    </span>
                                </div>
                            ))
                        )}
                    </div>

                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                        Edite nomes e valores diretamente na tabela do canvas. Para referenciar em
                        qualquer campo de bloco ou no Lua, use{" "}
                        <code className="font-mono text-neutral-800 dark:text-neutral-200">
                            {"${NOME}"}
                        </code>
                        .
                    </p>
                </div>
            );
        }

        return (
            <PropertiesPanel
                nodeId={selectedNodeId}
                activeTargetIp={activeTargetIp || null}
                onEditLuaNode={onEditLuaNode}
            />
        );
    };

    const badgeColorClass =
        selectedEdge && !hasSelectedNode
            ? isEventEdge
                ? "text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800"
                : "text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800"
            : "text-neutral-600 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700";

    return (
        <aside className="w-76 bg-white dark:bg-[#111317] border-l border-neutral-200/90 dark:border-neutral-800/90 flex flex-col transition-colors duration-150 shrink-0">
            <header className="h-12 px-4 border-b border-neutral-200/80 dark:border-neutral-800/80 bg-white dark:bg-[#111317] flex items-center shrink-0">
                <h2 className="font-semibold text-xs tracking-tight text-neutral-900 dark:text-neutral-100 flex justify-between items-center w-full">
                    {hasSelectedNode || selectedEdge ? (
                        <>
                            <span>{headerTitle}</span>
                            <span
                                className={`text-[10px] font-mono border px-2 py-0.5 rounded-full ${badgeColorClass}`}
                            >
                                {headerBadge}
                            </span>
                        </>
                    ) : (
                        headerTitle
                    )}
                </h2>
            </header>

            <div className="flex-1 py-4 text-xs text-neutral-500 dark:text-neutral-400 overflow-y-auto">
                {hasSelectedNode ? (
                    renderSelectedInspector()
                ) : selectedEdge ? (
                    renderSelectedEdgeInspector()
                ) : (
                    <div className="px-3.5 h-full">
                        <BlockCatalog />
                    </div>
                )}
            </div>
        </aside>
    );
}
