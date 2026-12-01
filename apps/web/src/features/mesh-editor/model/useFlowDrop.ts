"use client";

/**
 * @module @4diac/web/features/mesh-editor/model/useFlowDrop
 * @description Hook para instanciação de Function Blocks via Drag-and-Drop do catálogo para o canvas React Flow.
 */

import { useReactFlow, type Node, type XYPosition } from "@xyflow/react";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { BLOCK_SCHEMA, getSmartDefault, type IFunctionBlockData } from "@4diac/shared";

/**
 * Gerencia os eventos `onDragOver` e `onDrop` no canvas de engenharia IEC 61499.
 *
 * @param setNodes - Setter de estado da lista de nós do React Flow.
 * @returns Handlers `onDragOver` e `onDrop`.
 */
export function useFlowDrop(setNodes: Dispatch<SetStateAction<Node[]>>) {
    const { screenToFlowPosition } = useReactFlow();

    const onDragOver = useCallback((event: React.DragEvent) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
    }, []);

    const onDrop = useCallback(
        (event: React.DragEvent) => {
            event.preventDefault();

            const blockType = event.dataTransfer.getData("application/reactflow");

            if (!blockType || !(blockType in BLOCK_SCHEMA)) {
                return;
            }

            const schema = BLOCK_SCHEMA[blockType];

            const position: XYPosition = screenToFlowPosition({
                x: event.clientX,
                y: event.clientY,
            });

            const initialConfig: Record<string, string | number | boolean> = {};

            if (schema.config) {
                Object.entries(schema.config).forEach(([key, type]) => {
                    initialConfig[key] = getSmartDefault(key, type, blockType);
                });
            }

            const newNode: Node<IFunctionBlockData> = {
                id: `${blockType}-${Date.now()}`,
                type: "functionBlock",
                position,
                data: {
                    label: `${blockType}_${Math.floor(Math.random() * 1000)}`,
                    blockType,
                    config: initialConfig,
                },
            };

            setNodes((nds) => [...nds, newNode]);
        },
        [screenToFlowPosition, setNodes]
    );

    return { onDragOver, onDrop };
}
