"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/FlowCanvas
 * @description Área gráfica interativa (React Flow) para construção de malhas de controle IEC 61499.
 */

import {
    ReactFlow,
    Background,
    Controls,
    MiniMap,
    Panel,
    addEdge,
    useNodesState,
    useEdgesState,
    useReactFlow,
    type Connection,
    type Edge,
    type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { StickyNote, Table2 } from "lucide-react";
import { CANVAS_EDGE_TYPES, CANVAS_NODE_TYPES } from "@4diac/shared";
import { FunctionBlockNode } from "@/entities/function-block";
import { useFlowDrop } from "../model/useFlowDrop";
import { WireRoutingProvider } from "../model/WireRoutingContext";
import { isVirtualCanvasNode } from "../lib/meshVariables";
import { CanvasTextNode } from "./CanvasTextNode";
import { VariableTableNode } from "./VariableTableNode";
import { SmartWireEdge } from "./SmartWireEdge";

const LuaEditorModal = dynamic(
    () => import("./LuaEditorModal").then((mod) => mod.LuaEditorModal),
    { ssr: false }
);

const nodeTypes = {
    functionBlock: FunctionBlockNode,
    [CANVAS_NODE_TYPES.TEXT_NOTE]: CanvasTextNode,
    [CANVAS_NODE_TYPES.VARIABLE_TABLE]: VariableTableNode,
};

const edgeTypes = {
    [CANVAS_EDGE_TYPES.SMART_WIRE]: SmartWireEdge,
    smoothstep: SmartWireEdge,
    default: SmartWireEdge,
};

export interface FlowCanvasProps {
    initialNodes?: Node[];
    initialEdges?: Edge[];
    editingNodeId?: string | null;
    onEditNode?: (nodeId: string | null) => void;
}

/**
 * Canvas visual de modelagem de Function Blocks com validação de conexões (Evento vs Dado).
 */
export function FlowCanvas({
    initialNodes = [],
    initialEdges = [],
    editingNodeId: externalEditingNodeId,
    onEditNode,
}: FlowCanvasProps) {
    const { resolvedTheme } = useTheme();
    const { screenToFlowPosition } = useReactFlow();
    const wrapperRef = useRef<HTMLDivElement | null>(null);

    const [nodes, setNodes, onNodesChange] = useNodesState<Node>(initialNodes);
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);
    const [internalEditingNodeId, setInternalEditingNodeId] = useState<string | null>(null);

    const editingNodeId =
        externalEditingNodeId !== undefined ? externalEditingNodeId : internalEditingNodeId;
    const setEditingNodeId = onEditNode || setInternalEditingNodeId;

    const getCanvasSpawnPosition = useCallback(
        (existingCount: number) => {
            const rect = wrapperRef.current?.getBoundingClientRect();
            const offset = (existingCount % 5) * 24;
            if (rect) {
                return screenToFlowPosition({
                    x: rect.left + rect.width * 0.42 + offset,
                    y: rect.top + rect.height * 0.35 + offset,
                });
            }
            return { x: 120 + offset, y: 120 + offset };
        },
        [screenToFlowPosition]
    );

    const handleAddTextNote = useCallback(() => {
        setNodes((nds) => {
            const virtualCount = nds.filter(isVirtualCanvasNode).length;
            const position = getCanvasSpawnPosition(virtualCount);
            const newNode: Node = {
                id: `text_${Date.now()}`,
                type: CANVAS_NODE_TYPES.TEXT_NOTE,
                position,
                style: { width: 240, height: 130 },
                data: {
                    title: "Anotação",
                    text: "",
                    tone: "neutral",
                    fontSize: "sm",
                },
            };
            return [...nds, newNode];
        });
    }, [getCanvasSpawnPosition, setNodes]);

    const handleAddVariableTable = useCallback(() => {
        setNodes((nds) => {
            const existingTables = nds.filter(
                (n) => n.type === CANVAS_NODE_TYPES.VARIABLE_TABLE
            );
            const virtualCount = nds.filter(isVirtualCanvasNode).length;
            const position = getCanvasSpawnPosition(virtualCount);
            const now = Date.now();
            const initialEntries =
                existingTables.length === 0
                    ? [
                          { id: `var_${now}_1`, name: "PLC_IP", value: "192.168.0.10" },
                          { id: `var_${now}_2`, name: "TAG_ENTRADA", value: "IW276" },
                      ]
                    : [{ id: `var_${now}_1`, name: "", value: "" }];

            const newNode: Node = {
                id: `vartable_${now}`,
                type: CANVAS_NODE_TYPES.VARIABLE_TABLE,
                position,
                style: { width: 400, height: 240 },
                data: {
                    title:
                        existingTables.length === 0
                            ? "Tabela de Variáveis"
                            : `Variáveis ${existingTables.length + 1}`,
                    entries: initialEntries,
                },
            };
            return [...nds, newNode];
        });
    }, [getCanvasSpawnPosition, setNodes]);

    const onConnect = useCallback(
        (params: Connection | Edge) => {
            const { sourceHandle, targetHandle } = params;

            if (!sourceHandle || !targetHandle) return;

            const isSourceEvent = sourceHandle.startsWith("EV_");
            const isTargetEvent = targetHandle.startsWith("EV_");

            if (isSourceEvent !== isTargetEvent) {
                return;
            }

            const edgeColor = isSourceEvent ? "#dc2626" : "#2563eb";

            const newEdge: Edge = {
                ...params,
                id: `e-${params.source}-${params.target}-${Date.now()}`,
                type: CANVAS_EDGE_TYPES.SMART_WIRE,
                style: {
                    stroke: edgeColor,
                    strokeWidth: 2,
                },
            };

            setEdges((eds) => addEdge(newEdge, eds));
        },
        [setEdges]
    );

    const onNodeDoubleClick = useCallback(
        (_event: React.MouseEvent, node: Node) => {
            if (!isVirtualCanvasNode(node) && node.data.blockType === "Sandbox") {
                setEditingNodeId(node.id);
            }
        },
        [setEditingNodeId]
    );

    const { onDragOver, onDrop } = useFlowDrop(setNodes);

    const isDark = resolvedTheme === "dark";

    return (
        <div
            ref={wrapperRef}
            className="w-full h-full relative"
            onDrop={onDrop}
            onDragOver={onDragOver}
        >
            <WireRoutingProvider nodes={nodes} edges={edges}>
                <ReactFlow
                    nodes={nodes}
                    edges={edges}
                    nodeTypes={nodeTypes}
                    edgeTypes={edgeTypes}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onConnect={onConnect}
                    onNodeDoubleClick={onNodeDoubleClick}
                    proOptions={{ hideAttribution: true }}
                    colorMode={isDark ? "dark" : "light"}
                    deleteKeyCode={["Backspace", "Delete"]}
                    elevateNodesOnSelect={true}
                    snapToGrid={true}
                    snapGrid={[8, 8]}
                    minZoom={0.1}
                    maxZoom={2.5}
                    fitView
                    fitViewOptions={{ padding: 0.15 }}
                >
                    <Background gap={8} size={1} />
                    <Panel position="top-left" className="flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={handleAddTextNote}
                            title="Adicionar anotação de texto no canvas"
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/95 hover:bg-neutral-100 dark:bg-[#111317]/95 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 text-xs font-medium shadow-xs transition-colors cursor-pointer"
                        >
                            <StickyNote size={13} className="text-amber-600 dark:text-amber-400" />+
                            Texto
                        </button>
                        <button
                            type="button"
                            onClick={handleAddVariableTable}
                            title="Adicionar tabela/dicionário de variáveis no canvas"
                            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/95 hover:bg-neutral-100 dark:bg-[#111317]/95 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 text-xs font-medium shadow-xs transition-colors cursor-pointer"
                        >
                            <Table2 size={13} className="text-blue-600 dark:text-blue-400" />+ Tabela
                            de Variáveis
                        </button>
                    </Panel>
                    <Controls />
                    <MiniMap
                        zoomable
                        pannable
                        nodeColor={(node) => {
                            if (node.type === CANVAS_NODE_TYPES.TEXT_NOTE) {
                                return isDark ? "#f59e0b" : "#d97706";
                            }
                            if (node.type === CANVAS_NODE_TYPES.VARIABLE_TABLE) {
                                return isDark ? "#3b82f6" : "#2563eb";
                            }
                            return isDark ? "#64748b" : "#94a3b8";
                        }}
                        maskColor={isDark ? "rgba(0, 0, 0, 0.7)" : "rgba(229, 231, 235, 0.6)"}
                        className="bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded"
                    />
                </ReactFlow>
            </WireRoutingProvider>

            {editingNodeId && (
                <LuaEditorModal
                    nodeId={editingNodeId}
                    onClose={() => setEditingNodeId(null)}
                />
            )}
        </div>
    );
}
