/**
 * @module @4diac/mcp/mesh-layout
 * @description Algoritmo determinístico de auto-layout da esquerda para a direita (camadas DAG + baricentro)
 * alinhado ao grid de 8px do React Flow para evitar sobreposição de Function Blocks e fios cruzados.
 */

import { BLOCK_SCHEMA, CANVAS_NODE_TYPES, type IFunctionBlockData } from "@4diac/shared";
import { isVirtualNode, resolveBlockPorts, type FlowEdge, type FlowNode } from "./mesh-domain";

const GRID_STEP = 8;
const BLOCK_WIDTH = 224;
const HORIZONTAL_GAP = 128;
const COLUMN_STRIDE = BLOCK_WIDTH + HORIZONTAL_GAP;
const VERTICAL_GAP = 64;
const START_X = 80;

function snap8(value: number): number {
    return Math.round(value / GRID_STEP) * GRID_STEP;
}

function estimateBlockHeight(node: FlowNode): number {
    const data = node.data as Partial<IFunctionBlockData> | undefined;
    const blockType = String(data?.blockType || "");
    if (!(blockType in BLOCK_SCHEMA)) {
        return 160;
    }
    const ports = resolveBlockPorts(
        blockType,
        (data?.config || {}) as Record<string, unknown>
    );
    const eventRows = Math.max(ports.eventsIn.length, ports.eventsOut.length, 1);
    const dataRows = Math.max(ports.dataIn.length, ports.dataOut.length, 1);
    return snap8(116 + eventRows * 22 + dataRows * 22);
}

function getVirtualNodeSize(node: FlowNode): { width: number; height: number } {
    const style = (node as { style?: { width?: number; height?: number } }).style;
    if (node.type === CANVAS_NODE_TYPES.VARIABLE_TABLE) {
        return {
            width: Number(style?.width) || 400,
            height: Number(style?.height) || 240,
        };
    }
    return {
        width: Number(style?.width) || 280,
        height: Number(style?.height) || 140,
    };
}

/**
 * Reorganiza os nós do diagrama no canvas React Flow sem sobreposições:
 * - Posiciona tabelas de variáveis e anotações numa faixa superior dedicada.
 * - Organiza os Function Blocks em colunas da esquerda para a direita respeitando o fluxo
 *   de eventos/dados (inclusive com ciclos de realimentação) e ordenação por baricentro.
 */
export function autoLayoutFlowData(
    nodes: FlowNode[],
    edges: FlowEdge[]
): { nodes: FlowNode[]; edges: FlowEdge[] } {
    const virtualNodes = nodes.filter(isVirtualNode);
    const blockNodes = nodes.filter((n) => !isVirtualNode(n));

    const positionMap = new Map<string, { x: number; y: number }>();

    let maxVirtualBottom = 80;
    if (virtualNodes.length > 0) {
        // Coloca VariableTables primeiro e depois CanvasText na faixa superior
        const orderedVirtual = [...virtualNodes].sort((a, b) => {
            if (a.type === b.type) return 0;
            return a.type === CANVAS_NODE_TYPES.VARIABLE_TABLE ? -1 : 1;
        });

        let cursorX = START_X;
        const topY = 48;
        for (const vNode of orderedVirtual) {
            const size = getVirtualNodeSize(vNode);
            positionMap.set(vNode.id, { x: snap8(cursorX), y: snap8(topY) });
            cursorX += size.width + 48;
            maxVirtualBottom = Math.max(maxVirtualBottom, topY + size.height + 72);
        }
    }

    const blockStartY = snap8(Math.max(96, maxVirtualBottom));

    if (blockNodes.length > 0) {
        const blockIds = new Set(blockNodes.map((n) => n.id));
        const outgoing = new Map<string, string[]>();
        const incoming = new Map<string, string[]>();
        const inDegree = new Map<string, number>();

        for (const b of blockNodes) {
            outgoing.set(b.id, []);
            incoming.set(b.id, []);
            inDegree.set(b.id, 0);
        }

        for (const edge of edges) {
            if (!blockIds.has(edge.source) || !blockIds.has(edge.target)) continue;
            if (edge.source === edge.target) continue;
            if (!outgoing.get(edge.source)!.includes(edge.target)) {
                outgoing.get(edge.source)!.push(edge.target);
                incoming.get(edge.target)!.push(edge.source);
                inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
            }
        }

        // Atribui camadas topológicas tolerando ciclos de realimentação
        const layerById = new Map<string, number>();
        const remainingInDegree = new Map(inDegree);
        const queue: string[] = [];

        for (const b of blockNodes) {
            if ((remainingInDegree.get(b.id) || 0) === 0) {
                queue.push(b.id);
                layerById.set(b.id, 0);
            }
        }

        const processed = new Set<string>();
        while (processed.size < blockNodes.length) {
            if (queue.length === 0) {
                // Quebra ciclo escolhendo o bloco não processado com menor grau de entrada
                const nextCandidate = blockNodes
                    .filter((b) => !processed.has(b.id))
                    .sort(
                        (a, b) =>
                            (remainingInDegree.get(a.id) || 0) -
                            (remainingInDegree.get(b.id) || 0)
                    )[0];
                if (!nextCandidate) break;
                const preds = incoming.get(nextCandidate.id) || [];
                const maxPredLayer = preds.reduce(
                    (acc, p) => Math.max(acc, layerById.get(p) ?? -1),
                    -1
                );
                layerById.set(nextCandidate.id, Math.max(0, maxPredLayer + 1));
                queue.push(nextCandidate.id);
            }

            const currentId = queue.shift()!;
            if (processed.has(currentId)) continue;
            processed.add(currentId);

            const curLayer = layerById.get(currentId) ?? 0;
            for (const targetId of outgoing.get(currentId) || []) {
                if (!processed.has(targetId)) {
                    const prevLayer = layerById.get(targetId) ?? 0;
                    if (curLayer + 1 > prevLayer) {
                        layerById.set(targetId, curLayer + 1);
                    }
                    const nextDeg = (remainingInDegree.get(targetId) || 1) - 1;
                    remainingInDegree.set(targetId, nextDeg);
                    if (nextDeg <= 0) {
                        queue.push(targetId);
                    }
                }
            }
        }

        const columns = new Map<number, FlowNode[]>();
        for (const b of blockNodes) {
            const col = layerById.get(b.id) ?? 0;
            if (!columns.has(col)) columns.set(col, []);
            columns.get(col)!.push(b);
        }

        const sortedLayerKeys = Array.from(columns.keys()).sort((a, b) => a - b);
        const yOrderMap = new Map<string, number>();

        for (const colIdx of sortedLayerKeys) {
            const colNodes = columns.get(colIdx)!;

            // Ordena por baricentro dos predecessores já posicionados
            colNodes.sort((a, b) => {
                const predsA = (incoming.get(a.id) || []).filter((id) => yOrderMap.has(id));
                const predsB = (incoming.get(b.id) || []).filter((id) => yOrderMap.has(id));
                const scoreA =
                    predsA.length > 0
                        ? predsA.reduce((acc, id) => acc + (yOrderMap.get(id) || 0), 0) /
                          predsA.length
                        : Number.MAX_SAFE_INTEGER;
                const scoreB =
                    predsB.length > 0
                        ? predsB.reduce((acc, id) => acc + (yOrderMap.get(id) || 0), 0) /
                          predsB.length
                        : Number.MAX_SAFE_INTEGER;
                if (scoreA !== scoreB) return scoreA - scoreB;
                return a.id.localeCompare(b.id);
            });

            let cursorY = blockStartY;
            for (const b of colNodes) {
                const x = snap8(START_X + colIdx * COLUMN_STRIDE);
                const y = snap8(cursorY);
                positionMap.set(b.id, { x, y });
                yOrderMap.set(b.id, y);
                cursorY += estimateBlockHeight(b) + VERTICAL_GAP;
            }
        }
    }

    const updatedNodes = nodes.map((node) => {
        const nextPos = positionMap.get(node.id);
        return nextPos ? { ...node, position: nextPos } : node;
    });

    return {
        nodes: updatedNodes,
        edges,
    };
}
