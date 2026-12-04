/**
 * @module @4diac/mcp/mesh-domain
 * @description Regras puras de construção, conexão, validação sintática Lua, resolução de portas
 * dinâmicas e checagem de variáveis `${NOME}` para malhas IEC 61499.
 */

import luaparse from "luaparse";
import {
    BLOCK_SCHEMA,
    CANVAS_EDGE_TYPES,
    CANVAS_NODE_TYPES,
    DEFAULT_LUA_SCRIPT,
    ProjectPayloadSchema,
    decodeUtf8Base64,
    encodeUtf8Base64,
    getSmartDefault,
    type CanvasTextFontSize,
    type CanvasTextTone,
    type ICanvasTextData,
    type IFunctionBlockData,
    type IProjectPayload,
    type IVariableEntry,
    type IVariableTableData,
} from "@4diac/shared";

export type FlowNode = IProjectPayload["flowData"]["nodes"][number];
export type FlowEdge = IProjectPayload["flowData"]["edges"][number];

const VARIABLE_PLACEHOLDER_REGEX = /\$\{([A-Za-z_][A-Za-z0-9_.-]*)\}/g;
const VALID_VARIABLE_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

export interface ResolvedBlockPorts {
    eventsIn: string[];
    eventsOut: string[];
    dataIn: string[];
    dataOut: string[];
}

export interface AddFunctionBlockInput {
    id?: string;
    blockType: string;
    label?: string;
    targetIp?: string;
    config?: Record<string, string | number | boolean>;
    luaScript?: string;
    position?: { x: number; y: number };
}

export interface AddTextNoteInput {
    id?: string;
    title?: string;
    text: string;
    tone?: CanvasTextTone;
    fontSize?: CanvasTextFontSize;
    position?: { x: number; y: number };
    width?: number;
    height?: number;
}

export interface AddVariableTableInput {
    id?: string;
    title?: string;
    entries: Array<{ id?: string; name: string; value: string; comment?: string }>;
    position?: { x: number; y: number };
    width?: number;
    height?: number;
}

export interface MeshValidationReport {
    valid: boolean;
    errors: string[];
    warnings: string[];
    summary: {
        functionBlockCount: number;
        noteCount: number;
        variableTableCount: number;
        edgeCount: number;
        mappedIps: string[];
        unmappedBlockIds: string[];
    };
}

/** Verifica se um nó do canvas é organizacional (anotação ou tabela de variáveis). */
export function isVirtualNode(node: Pick<FlowNode, "type">): boolean {
    return (
        node.type === CANVAS_NODE_TYPES.TEXT_NOTE ||
        node.type === CANVAS_NODE_TYPES.VARIABLE_TABLE
    );
}

function resolveDynamicPortList(
    basePorts: string[],
    dynamicCount: unknown,
    prefix: string
): string[] {
    if (
        dynamicCount !== undefined &&
        dynamicCount !== "" &&
        typeof dynamicCount !== "boolean"
    ) {
        const count = Number(dynamicCount);
        if (!Number.isNaN(count) && count >= 0) {
            return Array.from({ length: count }, (_, idx) => `${prefix}${idx}`);
        }
    }
    return basePorts.filter((p) => !p.includes("..."));
}

/**
 * Resolve as portas reais de um bloco (incluindo portas dinâmicas de `EMux`, `Sandbox`,
 * `SerialMonitor` e `ModbusTcpServer`) exatamente como `FunctionBlockNode.tsx`.
 */
export function resolveBlockPorts(
    blockType: string,
    config: Record<string, unknown> = {}
): ResolvedBlockPorts {
    const schema = BLOCK_SCHEMA[blockType];
    if (!schema) {
        throw new Error(
            `Tipo de bloco desconhecido '${blockType}'. Use 'list_block_catalog' para consultar os blocos suportados.`
        );
    }

    const eventsIn = schema.events_in.some((p) => p.includes("EI_N"))
        ? resolveDynamicPortList(schema.events_in, config.num_in, "EI_")
        : [...schema.events_in];

    const eventsOut = [...schema.events_out];

    const dataIn = schema.data_in.some((p) => p.includes("REG_IN_N"))
        ? resolveDynamicPortList(schema.data_in, config.regs_in, "REG_IN_")
        : resolveDynamicPortList(schema.data_in, config.num_in, "IN_");

    const dataOut = schema.data_out.some((p) => p.includes("REG_OUT_N"))
        ? resolveDynamicPortList(schema.data_out, config.regs_out, "REG_OUT_")
        : resolveDynamicPortList(schema.data_out, config.num_out, "OUT_");

    return { eventsIn, eventsOut, dataIn, dataOut };
}

/**
 * Valida a sintaxe Lua de um script `Sandbox` substituindo placeholders `${VAR}` por `0`.
 */
export function assertValidLuaScript(luaScript: string, contextLabel: string): void {
    const syntaxInput = luaScript.replace(VARIABLE_PLACEHOLDER_REGEX, "0");
    try {
        luaparse.parse(syntaxInput);
    } catch (err) {
        const message = err instanceof Error ? err.message : "Erro de sintaxe Lua";
        throw new Error(`Script Lua inválido em '${contextLabel}': ${message}`);
    }
}

/**
 * Constrói um nó Function Block validado com defaults inteligentes e encoding Base64 do Lua.
 */
export function buildFunctionBlockNode(
    input: AddFunctionBlockInput,
    existingIds: Set<string> = new Set()
): FlowNode {
    const schema = BLOCK_SCHEMA[input.blockType];
    if (!schema) {
        const available = Object.keys(BLOCK_SCHEMA).join(", ");
        throw new Error(
            `Bloco '${input.blockType}' não existe em BLOCK_SCHEMA. Tipos válidos: ${available}`
        );
    }

    const id = input.id?.trim() || generateUniqueId(input.blockType, existingIds);
    const label = input.label?.trim() || id;

    const mergedConfig: Record<string, string | number | boolean> = {};
    for (const [key, type] of Object.entries(schema.config)) {
        mergedConfig[key] = getSmartDefault(key, type, input.blockType);
    }

    if (input.config) {
        for (const [key, val] of Object.entries(input.config)) {
            if (val !== undefined) {
                mergedConfig[key] = val;
            }
        }
    }

    if (input.blockType === "Sandbox") {
        let luaText = input.luaScript;
        if (luaText === undefined && typeof mergedConfig.script_b64 === "string") {
            try {
                luaText = decodeUtf8Base64(mergedConfig.script_b64);
            } catch {
                luaText = DEFAULT_LUA_SCRIPT;
            }
        }
        const effectiveLua = luaText ?? DEFAULT_LUA_SCRIPT;
        assertValidLuaScript(effectiveLua, label);
        mergedConfig.script_b64 = encodeUtf8Base64(effectiveLua);
    }

    const data: IFunctionBlockData = {
        label,
        blockType: input.blockType,
        ...(input.targetIp?.trim() ? { targetIp: input.targetIp.trim() } : {}),
        config: mergedConfig,
    };

    return {
        id,
        type: CANVAS_NODE_TYPES.FUNCTION_BLOCK,
        position: input.position || { x: 120, y: 120 },
        data,
    };
}

/** Constrói um nó virtual de anotação de texto (`canvasText`). */
export function buildTextNoteNode(
    input: AddTextNoteInput,
    existingIds: Set<string> = new Set()
): FlowNode {
    const id = input.id?.trim() || generateUniqueId("text", existingIds);
    const data: ICanvasTextData = {
        title: input.title?.trim() || "Anotação",
        text: input.text,
        tone: input.tone || "neutral",
        fontSize: input.fontSize || "sm",
    };

    return {
        id,
        type: CANVAS_NODE_TYPES.TEXT_NOTE,
        position: input.position || { x: 80, y: 40 },
        style: {
            width: input.width ?? 280,
            height: input.height ?? 140,
        },
        data,
    };
}

/** Constrói um nó virtual de tabela de variáveis (`variableTable`). */
export function buildVariableTableNode(
    input: AddVariableTableInput,
    existingIds: Set<string> = new Set()
): FlowNode {
    const id = input.id?.trim() || generateUniqueId("vartable", existingIds);
    const entries: IVariableEntry[] = input.entries.map((entry, idx) => {
        const name = entry.name.trim();
        if (!name || !VALID_VARIABLE_NAME_REGEX.test(name)) {
            throw new Error(
                `Nome de variável inválido '${entry.name}'. Use apenas letras, números, '_', '.' ou '-' começando por letra ou '_'.`
            );
        }
        return {
            id: entry.id?.trim() || `var_${Date.now()}_${idx + 1}`,
            name,
            value: String(entry.value ?? ""),
            ...(entry.comment ? { comment: entry.comment } : {}),
        };
    });

    const data: IVariableTableData = {
        title: input.title?.trim() || "Tabela de Variáveis",
        entries,
    };

    return {
        id,
        type: CANVAS_NODE_TYPES.VARIABLE_TABLE,
        position: input.position || { x: 80, y: 40 },
        style: {
            width: input.width ?? 400,
            height: input.height ?? Math.max(200, 110 + entries.length * 38),
        },
        data,
    };
}

/**
 * Normaliza e valida uma conexão entre dois Function Blocks, garantindo compatibilidade
 * estrita Evento↔Evento ou Dado↔Dado e criando a aresta `smartWire` com a cor padrão da IDE.
 */
export function buildValidatedEdge(params: {
    id?: string;
    sourceNode: FlowNode;
    targetNode: FlowNode;
    sourcePort: string;
    targetPort: string;
}): { edge: FlowEdge; kind: "event" | "data" } {
    const { sourceNode, targetNode, sourcePort, targetPort } = params;

    if (isVirtualNode(sourceNode) || isVirtualNode(targetNode)) {
        throw new Error("Apenas nós Function Block podem ser conectados por fios.");
    }

    const srcData = sourceNode.data as Partial<IFunctionBlockData>;
    const dstData = targetNode.data as Partial<IFunctionBlockData>;
    const srcType = String(srcData.blockType || "");
    const dstType = String(dstData.blockType || "");

    const srcPorts = resolveBlockPorts(srcType, (srcData.config || {}) as Record<string, unknown>);
    const dstPorts = resolveBlockPorts(dstType, (dstData.config || {}) as Record<string, unknown>);

    const cleanSrc = sourcePort.trim().replace(/^(EV_OUT_|DT_OUT_|EV_IN_|DT_IN_)/, "");
    const cleanDst = targetPort.trim().replace(/^(EV_OUT_|DT_OUT_|EV_IN_|DT_IN_)/, "");

    const srcIsEvent = srcPorts.eventsOut.includes(cleanSrc);
    const srcIsData = srcPorts.dataOut.includes(cleanSrc);
    if (!srcIsEvent && !srcIsData) {
        throw new Error(
            `Porta de saída '${sourcePort}' inexistente no bloco '${sourceNode.id}' (${srcType}). Eventos de saída: [${srcPorts.eventsOut.join(", ") || "nenhum"}]; Dados de saída: [${srcPorts.dataOut.join(", ") || "nenhum"}].`
        );
    }

    const dstIsEvent = dstPorts.eventsIn.includes(cleanDst);
    const dstIsData = dstPorts.dataIn.includes(cleanDst);
    if (!dstIsEvent && !dstIsData) {
        throw new Error(
            `Porta de entrada '${targetPort}' inexistente no bloco '${targetNode.id}' (${dstType}). Eventos de entrada: [${dstPorts.eventsIn.join(", ") || "nenhum"}]; Dados de entrada: [${dstPorts.dataIn.join(", ") || "nenhum"}].`
        );
    }

    if (srcIsEvent !== dstIsEvent) {
        throw new Error(
            `Conexão incompatível entre '${sourceNode.id}.${cleanSrc}' (${srcIsEvent ? "EVENTO" : "DADO"}) e '${targetNode.id}.${cleanDst}' (${dstIsEvent ? "EVENTO" : "DADO"}). Eventos só podem ligar em Eventos e Dados só podem ligar em Dados.`
        );
    }

    const kind: "event" | "data" = srcIsEvent ? "event" : "data";
    const sourceHandle = kind === "event" ? `EV_OUT_${cleanSrc}` : `DT_OUT_${cleanSrc}`;
    const targetHandle = kind === "event" ? `EV_IN_${cleanDst}` : `DT_IN_${cleanDst}`;
    const stroke = kind === "event" ? "#dc2626" : "#2563eb";

    const edge: FlowEdge = {
        id: params.id?.trim() || `e-${sourceNode.id}-${cleanSrc}-${targetNode.id}-${cleanDst}`,
        source: sourceNode.id,
        target: targetNode.id,
        sourceHandle,
        targetHandle,
        type: CANVAS_EDGE_TYPES.SMART_WIRE,
        style: {
            stroke,
            strokeWidth: 2,
        },
    };

    return { edge, kind };
}

/**
 * Executa validação estrutural, semântica, sintática (Lua) e de variáveis `${NOME}`
 * em um projeto completo de malha IEC 61499.
 */
export function validateProjectMesh(project: IProjectPayload): MeshValidationReport {
    const errors: string[] = [];
    const warnings: string[] = [];

    const schemaCheck = ProjectPayloadSchema.safeParse(project);
    if (!schemaCheck.success) {
        for (const issue of schemaCheck.error.issues) {
            errors.push(`Schema (${issue.path.join(".") || "root"}): ${issue.message}`);
        }
    }

    const nodes = project.flowData?.nodes || [];
    const edges = project.flowData?.edges || [];
    const nodeMap = new Map<string, FlowNode>();
    const variableMap = new Map<string, string>();
    const duplicateVariables = new Set<string>();

    let functionBlockCount = 0;
    let noteCount = 0;
    let variableTableCount = 0;
    const mappedIpSet = new Set<string>();
    const unmappedBlockIds: string[] = [];

    for (const node of nodes) {
        if (nodeMap.has(node.id)) {
            errors.push(`ID de nó duplicado: '${node.id}'.`);
        }
        nodeMap.set(node.id, node);

        if (node.type === CANVAS_NODE_TYPES.TEXT_NOTE) {
            noteCount += 1;
            continue;
        }

        if (node.type === CANVAS_NODE_TYPES.VARIABLE_TABLE) {
            variableTableCount += 1;
            const tableData = node.data as Partial<IVariableTableData> | undefined;
            const entries = Array.isArray(tableData?.entries) ? tableData.entries : [];
            for (const entry of entries) {
                const varName = String(entry?.name || "").trim();
                if (!varName) continue;
                if (!VALID_VARIABLE_NAME_REGEX.test(varName)) {
                    errors.push(`Variável com nome inválido na tabela '${node.id}': '${varName}'.`);
                }
                if (variableMap.has(varName)) {
                    duplicateVariables.add(varName);
                }
                variableMap.set(varName, String(entry?.value ?? ""));
            }
            continue;
        }

        functionBlockCount += 1;
        const fbData = node.data as Partial<IFunctionBlockData> | undefined;
        const blockType = String(fbData?.blockType || "");
        const label = String(fbData?.label || node.id);

        if (!(blockType in BLOCK_SCHEMA)) {
            errors.push(`Bloco '${node.id}' usa tipo inválido '${blockType}'.`);
            continue;
        }

        const targetIp = typeof fbData?.targetIp === "string" ? fbData.targetIp.trim() : "";
        if (targetIp) {
            mappedIpSet.add(targetIp);
        } else {
            unmappedBlockIds.push(node.id);
        }

        const config = (fbData?.config || {}) as Record<string, unknown>;
        const schema = BLOCK_SCHEMA[blockType];

        for (const [key, value] of Object.entries(config)) {
            if (key === "script_b64" || key === "script" || typeof value !== "string") continue;
            VARIABLE_PLACEHOLDER_REGEX.lastIndex = 0;
            let match: RegExpExecArray | null;
            let resolvedText = value;
            while ((match = VARIABLE_PLACEHOLDER_REGEX.exec(value)) !== null) {
                const varName = match[1];
                if (!variableMap.has(varName)) {
                    errors.push(
                        `Bloco '${label}' (${key}): variável não definida '\${${varName}}'.`
                    );
                } else {
                    resolvedText = resolvedText.replace(`\${${varName}}`, variableMap.get(varName)!);
                }
            }
            const expectedType = schema.config?.[key];
            if (expectedType === "number" && value.includes("${")) {
                const num = Number(resolvedText.trim());
                if (!resolvedText.trim() || !Number.isFinite(num)) {
                    errors.push(
                        `Bloco '${label}' (${key}): valor resolvido '${resolvedText}' não é numérico.`
                    );
                }
            }
        }

        if (blockType === "Sandbox") {
            let rawLua = DEFAULT_LUA_SCRIPT;
            if (typeof config.script === "string") {
                rawLua = config.script;
            } else if (typeof config.script_b64 === "string" && config.script_b64) {
                try {
                    rawLua = decodeUtf8Base64(config.script_b64);
                } catch {
                    errors.push(`Bloco '${label}': 'script_b64' não é Base64 UTF-8 válido.`);
                    continue;
                }
            }

            VARIABLE_PLACEHOLDER_REGEX.lastIndex = 0;
            let match: RegExpExecArray | null;
            while ((match = VARIABLE_PLACEHOLDER_REGEX.exec(rawLua)) !== null) {
                const varName = match[1];
                if (!variableMap.has(varName)) {
                    errors.push(
                        `Bloco '${label}' (Script Lua): variável não definida '\${${varName}}'.`
                    );
                }
            }

            try {
                assertValidLuaScript(rawLua, label);
            } catch (luaErr) {
                errors.push(luaErr instanceof Error ? luaErr.message : String(luaErr));
            }
        }
    }

    if (duplicateVariables.size > 0) {
        warnings.push(
            `Variáveis duplicadas nas tabelas: ${Array.from(duplicateVariables).join(", ")}.`
        );
    }

    const connectedNodeIds = new Set<string>();
    const edgeIds = new Set<string>();

    for (const edge of edges) {
        if (edgeIds.has(edge.id)) {
            warnings.push(`ID de aresta duplicado: '${edge.id}'.`);
        }
        edgeIds.add(edge.id);

        const srcNode = nodeMap.get(edge.source);
        const dstNode = nodeMap.get(edge.target);
        if (!srcNode) {
            errors.push(`Aresta '${edge.id}' aponta para origem inexistente '${edge.source}'.`);
            continue;
        }
        if (!dstNode) {
            errors.push(`Aresta '${edge.id}' aponta para destino inexistente '${edge.target}'.`);
            continue;
        }

        connectedNodeIds.add(srcNode.id);
        connectedNodeIds.add(dstNode.id);

        try {
            buildValidatedEdge({
                id: edge.id,
                sourceNode: srcNode,
                targetNode: dstNode,
                sourcePort: String(edge.sourceHandle || ""),
                targetPort: String(edge.targetHandle || ""),
            });
        } catch (edgeErr) {
            errors.push(edgeErr instanceof Error ? edgeErr.message : String(edgeErr));
        }
    }

    if (unmappedBlockIds.length > 0) {
        warnings.push(
            `${unmappedBlockIds.length} bloco(s) ainda sem 'targetIp' atribuído (${unmappedBlockIds.join(", ")}). Necessário antes de transmitir para ESP32.`
        );
    }

    const isolatedBlocks = nodes
        .filter((n) => !isVirtualNode(n) && !connectedNodeIds.has(n.id))
        .map((n) => n.id);
    if (functionBlockCount > 1 && isolatedBlocks.length > 0) {
        warnings.push(`Blocos sem conexões na malha: ${isolatedBlocks.join(", ")}.`);
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        summary: {
            functionBlockCount,
            noteCount,
            variableTableCount,
            edgeCount: edges.length,
            mappedIps: Array.from(mappedIpSet),
            unmappedBlockIds,
        },
    };
}

/**
 * Gera uma visualização amigável do projeto para retorno em tools MCP,
 * decodificando `script_b64` em `luaScript` legível nos blocos `Sandbox`.
 */
export function formatProjectForAgent(project: IProjectPayload, editorUrl: string) {
    const validation = validateProjectMesh(project);
    const nodes = (project.flowData?.nodes || []).map((node) => {
        if (isVirtualNode(node)) {
            return {
                id: node.id,
                type: node.type,
                position: node.position,
                data: node.data,
            };
        }

        const fb = node.data as Partial<IFunctionBlockData>;
        const config = { ...((fb.config || {}) as Record<string, unknown>) };
        let luaScript: string | undefined;
        if (fb.blockType === "Sandbox" && typeof config.script_b64 === "string") {
            try {
                luaScript = decodeUtf8Base64(config.script_b64);
            } catch {
                luaScript = undefined;
            }
        }

        return {
            id: node.id,
            type: node.type || CANVAS_NODE_TYPES.FUNCTION_BLOCK,
            blockType: fb.blockType,
            label: fb.label,
            targetIp: fb.targetIp,
            position: node.position,
            config,
            ...(luaScript !== undefined ? { luaScript } : {}),
            ports:
                fb.blockType && fb.blockType in BLOCK_SCHEMA
                    ? resolveBlockPorts(fb.blockType, config)
                    : undefined,
        };
    });

    return {
        id: project.id,
        name: project.name,
        userId: project.userId,
        updatedAt: project.updatedAt,
        editorUrl,
        validation,
        nodes,
        edges: project.flowData?.edges || [],
    };
}

function generateUniqueId(prefix: string, existingIds: Set<string>): string {
    const base = prefix.replace(/[^A-Za-z0-9_-]/g, "");
    let index = 1;
    while (existingIds.has(`${base}_${index}`)) {
        index += 1;
    }
    const candidate = `${base}_${index}`;
    existingIds.add(candidate);
    return candidate;
}
