/**
 * @module @4diac/web/features/mesh-editor/lib/meshCompiler
 * @description Compilador de topologia distribuída IEC 61499.
 * Particiona o grafo visual por endereço IP dos controladores e injeta automaticamente
 * blocos de transporte UDP (`EventPublisher`/`EventSubscriber` e `DataPublisher`/`DataSubscriber`)
 * nas arestas que cruzam fronteiras físicas entre diferentes ESP32.
 */

import type { Node, Edge } from "@xyflow/react";
import {
    BLOCK_SCHEMA,
    DEFAULT_LUA_SCRIPT,
    decodeUtf8Base64,
    encodeUtf8Base64,
    type IBlockPayload,
    type IConnectionPayload,
    type IDeployPayload,
} from "@4diac/shared";
import {
    extractMeshVariables,
    hasVariablePlaceholder,
    isVirtualCanvasNode,
    resolveConfigValue,
    resolveLuaScript,
    resolveTargetIpValue,
} from "./meshVariables";

function getResolvedTargetIp(node: Node, variables: Map<string, string>): string {
    const rawIp = node.data?.targetIp;
    if (rawIp === null || rawIp === undefined || String(rawIp).trim() === "") {
        return "UNMAPPED";
    }
    const blockLabel = (node.data?.label as string) || node.id;
    if (hasVariablePlaceholder(rawIp)) {
        const resolved = resolveTargetIpValue(rawIp, variables);
        if (resolved.invalidPlaceholders.length > 0) {
            throw new Error(
                `Bloco "${blockLabel}" (targetIp): placeholder inválido (${resolved.invalidPlaceholders.join(", ")}).`
            );
        }
        if (resolved.cyclicVariables.length > 0) {
            throw new Error(
                `Bloco "${blockLabel}" (targetIp): referência circular em variável (${resolved.cyclicVariables.map((m) => `\${${m}}`).join(", ")}).`
            );
        }
        if (resolved.missing.length > 0) {
            throw new Error(
                `Bloco "${blockLabel}" (targetIp): variável não definida (${resolved.missing.map((m) => `\${${m}}`).join(", ")}).`
            );
        }
        if (resolved.emptyValue) {
            throw new Error(`Bloco "${blockLabel}" (targetIp): variável resolvida está vazia.`);
        }
        return String(resolved.value).trim() || "UNMAPPED";
    }
    return String(rawIp).trim() || "UNMAPPED";
}

/**
 * Compila o grafo visual React Flow em uma lista de payloads de deploy particionados por controlador,
 * ignorando nós virtuais do canvas e resolvendo variáveis `${NOME}` das tabelas de variáveis.
 *
 * @param nodes - Lista de nós do canvas (Function Blocks e elementos virtuais).
 * @param edges - Lista de arestas de eventos e dados.
 * @param networkName - Nome identificador da malha distribuída (padrão `"TCC_Network"`).
 * @returns Lista de payloads prontos para transmissão a cada IP de controlador.
 */
export function generateDistributedMesh(
    nodes: Node[],
    edges: Edge[],
    networkName: string = "TCC_Network"
): IDeployPayload[] {
    const deployments = new Map<string, IDeployPayload["payload"]>();
    const variables = extractMeshVariables(nodes);
    let udpPortAllocator = 60000;

    nodes.forEach((node) => {
        if (isVirtualCanvasNode(node)) return;

        const targetIp = getResolvedTargetIp(node, variables);

        if (!deployments.has(targetIp)) {
            deployments.set(targetIp, {
                network_name: networkName,
                blocks: [],
                connections: [],
            });
        }

        const blockType = (node.data?.blockType as string) || "Unknown";
        const blockLabel = (node.data?.label as string) || node.id;
        const schema = BLOCK_SCHEMA[blockType];
        const rawConfig = node.data?.config
            ? { ...(node.data.config as Record<string, unknown>) }
            : {};
        const cleanConfig: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(rawConfig)) {
            if (key === "script_b64" || key === "script") continue;
            if (value !== null && value !== undefined && value !== "") {
                const expectedType = schema?.config?.[key];
                const resolved = resolveConfigValue(value, expectedType, variables);
                if (resolved.invalidPlaceholders.length > 0) {
                    throw new Error(
                        `Bloco "${blockLabel}" (${key}): placeholder inválido (${resolved.invalidPlaceholders.join(", ")}).`
                    );
                }
                if (resolved.cyclicVariables.length > 0) {
                    throw new Error(
                        `Bloco "${blockLabel}" (${key}): referência circular em variável (${resolved.cyclicVariables.map((m) => `\${${m}}`).join(", ")}).`
                    );
                }
                if (resolved.missing.length > 0) {
                    throw new Error(
                        `Bloco "${blockLabel}" (${key}): variável não definida (${resolved.missing.map((m) => `\${${m}}`).join(", ")}).`
                    );
                }
                if (resolved.invalidNumber !== undefined) {
                    throw new Error(
                        `Bloco "${blockLabel}" (${key}): valor resolvido "${resolved.invalidNumber}" não é numérico.`
                    );
                }
                if (resolved.invalidBoolean !== undefined) {
                    throw new Error(
                        `Bloco "${blockLabel}" (${key}): valor resolvido "${resolved.invalidBoolean}" não é booleano (use true/false ou 1/0).`
                    );
                }
                if (
                    resolved.emptyValue ||
                    (expectedType !== "number" &&
                        expectedType !== "boolean" &&
                        resolved.emptyVariables.length > 0)
                ) {
                    throw new Error(
                        `Bloco "${blockLabel}" (${key}): variável com valor vazio.`
                    );
                }
                if (
                    resolved.value !== null &&
                    resolved.value !== undefined &&
                    resolved.value !== ""
                ) {
                    cleanConfig[key] = resolved.value;
                }
            }
        }

        if (blockType === "Sandbox") {
            let rawScript = DEFAULT_LUA_SCRIPT;
            if (typeof rawConfig.script === "string") {
                rawScript = rawConfig.script;
            } else if (typeof rawConfig.script_b64 === "string" && rawConfig.script_b64) {
                rawScript = decodeUtf8Base64(rawConfig.script_b64);
            }

            const luaResolved = resolveLuaScript(rawScript, variables);
            if (luaResolved.invalidPlaceholders.length > 0) {
                throw new Error(
                    `Bloco "${blockLabel}" (Script Lua): placeholder inválido (${luaResolved.invalidPlaceholders.join(", ")}).`
                );
            }
            if (luaResolved.cyclicVariables.length > 0) {
                throw new Error(
                    `Bloco "${blockLabel}" (Script Lua): referência circular em variável (${luaResolved.cyclicVariables.map((m) => `\${${m}}`).join(", ")}).`
                );
            }
            if (luaResolved.missing.length > 0) {
                throw new Error(
                    `Bloco "${blockLabel}" (Script Lua): variável não definida (${luaResolved.missing.map((m) => `\${${m}}`).join(", ")}).`
                );
            }
            if (luaResolved.emptyVariables.length > 0) {
                throw new Error(
                    `Bloco "${blockLabel}" (Script Lua): variável com valor vazio (${luaResolved.emptyVariables.map((m) => `\${${m}}`).join(", ")}).`
                );
            }
            cleanConfig.script_b64 = encodeUtf8Base64(luaResolved.resolved);
        }

        deployments.get(targetIp)!.blocks.push({
            id: node.id,
            type: blockType,
            config: cleanConfig,
        });
    });

    interface ICrossIpEdge {
        edge: Edge;
        srcNode: Node;
        dstNode: Node;
        srcIp: string;
        dstIp: string;
        srcPort: string;
        dstPort: string;
    }

    const sanitizePort = (handle: string) => {
        return handle.replace(/^(EV_IN_|EV_OUT_|DT_IN_|DT_OUT_)/, "");
    };

    const crossDataEdges: ICrossIpEdge[] = [];
    const crossEventEdges: ICrossIpEdge[] = [];

    edges.forEach((edge) => {
        const srcNode = nodes.find((n) => n.id === edge.source);
        const dstNode = nodes.find((n) => n.id === edge.target);

        if (!srcNode || !dstNode) return;
        if (isVirtualCanvasNode(srcNode) || isVirtualCanvasNode(dstNode)) return;

        const srcIp = getResolvedTargetIp(srcNode, variables);
        const dstIp = getResolvedTargetIp(dstNode, variables);

        if (srcIp === "UNMAPPED" || dstIp === "UNMAPPED") return;

        const rawSrc = String(edge.sourceHandle || "");
        const rawDst = String(edge.targetHandle || "");
        const srcPort = sanitizePort(rawSrc);
        const dstPort = sanitizePort(rawDst);

        const isEvent =
            rawSrc.includes("EV_") || rawSrc.includes("event") || edge.type === "event";

        if (srcIp === dstIp) {
            deployments.get(srcIp)!.connections.push({
                source: `${edge.source}.${srcPort}`,
                target: `${edge.target}.${dstPort}`,
            });
        } else {
            const crossItem: ICrossIpEdge = {
                edge,
                srcNode,
                dstNode,
                srcIp,
                dstIp,
                srcPort,
                dstPort,
            };
            if (isEvent) {
                crossEventEdges.push(crossItem);
            } else {
                crossDataEdges.push(crossItem);
            }
        }
    });

    const consumedEventIndices = new Set<number>();

    crossDataEdges.forEach((dataItem) => {
        const currentUdpPort = udpPortAllocator++;
        const pubId = `PUB_${dataItem.edge.id}`;
        const subId = `SUB_${dataItem.edge.id}`;

        const matchIdx = crossEventEdges.findIndex(
            (evItem, idx) =>
                !consumedEventIndices.has(idx) &&
                evItem.srcNode.id === dataItem.srcNode.id &&
                evItem.dstNode.id === dataItem.dstNode.id
        );

        const pairedEvent = matchIdx >= 0 ? crossEventEdges[matchIdx] : undefined;
        if (matchIdx >= 0) {
            consumedEventIndices.add(matchIdx);
        }

        deployments.get(dataItem.srcIp)!.blocks.push({
            id: pubId,
            type: "UdpPublisher",
            config: {
                target_ip: dataItem.dstIp,
                target_port: currentUdpPort,
            },
        });

        deployments.get(dataItem.srcIp)!.connections.push({
            source: `${dataItem.edge.source}.${dataItem.srcPort}`,
            target: `${pubId}.DATA_IN`,
        });

        if (pairedEvent) {
            deployments.get(dataItem.srcIp)!.connections.push({
                source: `${pairedEvent.edge.source}.${pairedEvent.srcPort}`,
                target: `${pubId}.REQ`,
            });
        } else {
            const srcBlockType = (dataItem.srcNode.data?.blockType as string) || "";
            const primaryOutEvent = BLOCK_SCHEMA[srcBlockType]?.events_out?.[0];
            if (primaryOutEvent) {
                deployments.get(dataItem.srcIp)!.connections.push({
                    source: `${dataItem.edge.source}.${primaryOutEvent}`,
                    target: `${pubId}.REQ`,
                });
            }
        }

        deployments.get(dataItem.dstIp)!.blocks.push({
            id: subId,
            type: "UdpSubscriber",
            config: {
                port: currentUdpPort,
            },
        });

        deployments.get(dataItem.dstIp)!.connections.push({
            source: `${subId}.DATA_OUT`,
            target: `${dataItem.edge.target}.${dataItem.dstPort}`,
        });

        if (pairedEvent) {
            deployments.get(dataItem.dstIp)!.connections.push({
                source: `${subId}.IND`,
                target: `${pairedEvent.edge.target}.${pairedEvent.dstPort}`,
            });
        }
    });

    crossEventEdges.forEach((evItem, idx) => {
        if (consumedEventIndices.has(idx)) {
            return;
        }

        const currentUdpPort = udpPortAllocator++;
        const pubId = `PUB_${evItem.edge.id}`;
        const subId = `SUB_${evItem.edge.id}`;

        deployments.get(evItem.srcIp)!.blocks.push({
            id: pubId,
            type: "UdpPublisher",
            config: {
                target_ip: evItem.dstIp,
                target_port: currentUdpPort,
            },
        });

        deployments.get(evItem.srcIp)!.connections.push({
            source: `${evItem.edge.source}.${evItem.srcPort}`,
            target: `${pubId}.REQ`,
        });

        deployments.get(evItem.dstIp)!.blocks.push({
            id: subId,
            type: "UdpSubscriber",
            config: {
                port: currentUdpPort,
            },
        });

        deployments.get(evItem.dstIp)!.connections.push({
            source: `${subId}.IND`,
            target: `${evItem.edge.target}.${evItem.dstPort}`,
        });
    });

    const results: IDeployPayload[] = [];
    deployments.forEach((payload, ip) => {
        if (ip !== "UNMAPPED") {
            results.push({ ip, payload });
        }
    });

    return results;
}

export type { IBlockPayload, IConnectionPayload, IDeployPayload };
