/**
 * @module @4diac/web/features/mesh-editor/lib/meshVariables
 * @description Utilitários puros para leitura de tabelas virtuais de variáveis (`variableTable`),
 * detecção de nós virtuais do canvas e resolução/validação da sintaxe `${NOME}` em configurações e scripts Lua.
 */

import type { Node } from "@xyflow/react";
import {
    BLOCK_SCHEMA,
    CANVAS_NODE_TYPES,
    DEFAULT_LUA_SCRIPT,
    decodeUtf8Base64,
    type IFunctionBlockData,
    type IVariableTableData,
} from "@4diac/shared";

/** Expressão regular para placeholders `${NOME}` (ex.: `${PLC_IP}`, `${TAG_NIVEL}`, `${motor.sp}`). */
export const VARIABLE_PLACEHOLDER_REGEX = /\$\{([A-Za-z_][A-Za-z0-9_.-]*)\}/g;

/** Expressão regular ampla para capturar qualquer `${...}` (incluindo nomes inválidos/vazios). */
export const RAW_PLACEHOLDER_REGEX = /\$\{([^}]*)\}/g;

/** Expressão regular para validação de identificadores de variáveis na tabela. */
export const VALID_VARIABLE_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

const MAX_TEMPLATE_DEPTH = 8;

export interface IMeshVariableItem {
    name: string;
    value: string;
    comment?: string;
    tableId: string;
    tableTitle: string;
}

export interface ITemplateResolution {
    resolved: string;
    missing: string[];
    used: string[];
    invalidPlaceholders: string[];
    emptyVariables: string[];
    cyclicVariables: string[];
}

export interface IConfigValueResolution {
    value: unknown;
    resolvedString?: string;
    missing: string[];
    used: string[];
    invalidPlaceholders: string[];
    emptyVariables: string[];
    cyclicVariables: string[];
    emptyValue?: boolean;
    invalidNumber?: string;
    invalidBoolean?: string;
}

/**
 * Indica se um nó do canvas é um elemento virtual organizacional (não é um Function Block IEC 61499).
 */
export function isVirtualCanvasNode(node: Pick<Node, "type">): boolean {
    return (
        node.type === CANVAS_NODE_TYPES.TEXT_NOTE ||
        node.type === CANVAS_NODE_TYPES.VARIABLE_TABLE
    );
}

/**
 * Indica se um valor textual contém ao menos uma referência `${...}` (válida ou malformada).
 */
export function hasVariablePlaceholder(value: unknown): boolean {
    if (typeof value !== "string") return false;
    RAW_PLACEHOLDER_REGEX.lastIndex = 0;
    return RAW_PLACEHOLDER_REGEX.test(value);
}

/**
 * Extrai a lista completa de variáveis definidas em todas as tabelas de variáveis do canvas.
 */
export function extractMeshVariableEntries(nodes: Node[]): IMeshVariableItem[] {
    const items: IMeshVariableItem[] = [];

    for (const node of nodes) {
        if (node.type !== CANVAS_NODE_TYPES.VARIABLE_TABLE) continue;
        const data = node.data as Partial<IVariableTableData> | undefined;
        const tableTitle = String(data?.title || "Tabela de Variáveis");
        const entries = Array.isArray(data?.entries) ? data.entries : [];

        for (const entry of entries) {
            const name = String(entry?.name || "").trim();
            if (!name) continue;
            items.push({
                name,
                value: String(entry?.value ?? ""),
                comment: entry?.comment,
                tableId: node.id,
                tableTitle,
            });
        }
    }

    return items;
}

/**
 * Constrói um dicionário consolidado (`nome -> valor`) com todas as variáveis definidas no canvas.
 */
export function extractMeshVariables(nodes: Node[]): Map<string, string> {
    const map = new Map<string, string>();
    for (const item of extractMeshVariableEntries(nodes)) {
        map.set(item.name, item.value);
    }
    return map;
}

/**
 * Retorna o conjunto de nomes de variáveis declarados mais de uma vez no projeto.
 */
export function findDuplicateVariableNames(nodes: Node[]): Set<string> {
    const counts = new Map<string, number>();
    for (const item of extractMeshVariableEntries(nodes)) {
        counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    }
    const duplicates = new Set<string>();
    for (const [name, count] of counts.entries()) {
        if (count > 1) duplicates.add(name);
    }
    return duplicates;
}

/**
 * Substitui todas as ocorrências de `${NOME}` em uma string utilizando o dicionário fornecido,
 * suportando referências encadeadas e detectando placeholders inválidos, ciclos e variáveis vazias.
 */
export function resolveTemplateString(
    raw: string,
    variables: Map<string, string>
): ITemplateResolution {
    const missingSet = new Set<string>();
    const usedSet = new Set<string>();
    const invalidSet = new Set<string>();
    const emptySet = new Set<string>();
    const cyclicSet = new Set<string>();

    const resolveInner = (text: string, stack: Set<string>, depth: number): string => {
        const regex = new RegExp(RAW_PLACEHOLDER_REGEX.source, "g");
        return text.replace(regex, (fullMatch, innerName: string) => {
            if (!VALID_VARIABLE_NAME_REGEX.test(innerName)) {
                invalidSet.add(fullMatch);
                return fullMatch;
            }
            if (stack.has(innerName) || depth >= MAX_TEMPLATE_DEPTH) {
                cyclicSet.add(innerName);
                return fullMatch;
            }
            if (!variables.has(innerName)) {
                missingSet.add(innerName);
                return fullMatch;
            }
            usedSet.add(innerName);
            const rawVal = variables.get(innerName)!;
            const nextStack = new Set(stack);
            nextStack.add(innerName);
            const resolvedVal = resolveInner(rawVal, nextStack, depth + 1);
            if (resolvedVal.trim() === "") {
                emptySet.add(innerName);
            }
            return resolvedVal;
        });
    };

    const resolved = resolveInner(raw, new Set(), 0);

    return {
        resolved,
        missing: Array.from(missingSet),
        used: Array.from(usedSet),
        invalidPlaceholders: Array.from(invalidSet),
        emptyVariables: Array.from(emptySet),
        cyclicVariables: Array.from(cyclicSet),
    };
}

/**
 * Resolve um parâmetro de `config` de Function Block aplicando substituição `${NOME}` e
 * conversão para `number` ou `boolean` quando o schema declarar o campo.
 */
export function resolveConfigValue(
    rawValue: unknown,
    expectedType: string | undefined,
    variables: Map<string, string>
): IConfigValueResolution {
    if (typeof rawValue !== "string" || !hasVariablePlaceholder(rawValue)) {
        return {
            value: rawValue,
            missing: [],
            used: [],
            invalidPlaceholders: [],
            emptyVariables: [],
            cyclicVariables: [],
        };
    }

    const {
        resolved,
        missing,
        used,
        invalidPlaceholders,
        emptyVariables,
        cyclicVariables,
    } = resolveTemplateString(rawValue, variables);

    if (
        invalidPlaceholders.length > 0 ||
        missing.length > 0 ||
        cyclicVariables.length > 0
    ) {
        return {
            value: rawValue,
            resolvedString: resolved,
            missing,
            used,
            invalidPlaceholders,
            emptyVariables,
            cyclicVariables,
        };
    }

    if (expectedType === "number") {
        const trimmed = resolved.trim();
        const num = Number(trimmed);
        if (trimmed === "" || !Number.isFinite(num)) {
            return {
                value: rawValue,
                resolvedString: resolved,
                missing: [],
                used,
                invalidPlaceholders: [],
                emptyVariables,
                cyclicVariables: [],
                invalidNumber: resolved,
            };
        }
        return {
            value: num,
            resolvedString: resolved,
            missing: [],
            used,
            invalidPlaceholders: [],
            emptyVariables,
            cyclicVariables: [],
        };
    }

    if (expectedType === "boolean") {
        const normalized = resolved.trim().toLowerCase();
        if (normalized === "true" || normalized === "1") {
            return {
                value: true,
                resolvedString: resolved,
                missing: [],
                used,
                invalidPlaceholders: [],
                emptyVariables,
                cyclicVariables: [],
            };
        }
        if (normalized === "false" || normalized === "0") {
            return {
                value: false,
                resolvedString: resolved,
                missing: [],
                used,
                invalidPlaceholders: [],
                emptyVariables,
                cyclicVariables: [],
            };
        }
        return {
            value: rawValue,
            resolvedString: resolved,
            missing: [],
            used,
            invalidPlaceholders: [],
            emptyVariables,
            cyclicVariables: [],
            invalidBoolean: resolved,
        };
    }

    const trimmed = resolved.trim();
    if (trimmed === "") {
        return {
            value: rawValue,
            resolvedString: resolved,
            missing: [],
            used,
            invalidPlaceholders: [],
            emptyVariables,
            cyclicVariables: [],
            emptyValue: true,
        };
    }

    return {
        value: trimmed,
        resolvedString: trimmed,
        missing: [],
        used,
        invalidPlaceholders: [],
        emptyVariables: [],
        cyclicVariables: [],
    };
}

/**
 * Resolve uma referência `${NOME}` no campo `targetIp` de um Function Block.
 */
export function resolveTargetIpValue(
    rawTargetIp: unknown,
    variables: Map<string, string>
): IConfigValueResolution {
    if (typeof rawTargetIp !== "string") {
        return {
            value: rawTargetIp,
            missing: [],
            used: [],
            invalidPlaceholders: [],
            emptyVariables: [],
            cyclicVariables: [],
        };
    }
    if (!hasVariablePlaceholder(rawTargetIp)) {
        const trimmed = rawTargetIp.trim();
        return {
            value: trimmed,
            resolvedString: trimmed,
            missing: [],
            used: [],
            invalidPlaceholders: [],
            emptyVariables: [],
            cyclicVariables: [],
        };
    }
    return resolveConfigValue(rawTargetIp, "string", variables);
}

/**
 * Resolve referências `${NOME}` presentes em um script Lua de bloco `Sandbox`.
 */
export function resolveLuaScript(
    script: string,
    variables: Map<string, string>
): ITemplateResolution {
    return resolveTemplateString(script, variables);
}

/**
 * Valida todas as referências `${NOME}` em Function Blocks e scripts Lua antes do deploy.
 *
 * @returns Lista de mensagens de erro amigáveis (vazia quando tudo está válido).
 */
export function validateMeshVariablesForDeploy(nodes: Node[]): string[] {
    const variables = extractMeshVariables(nodes);
    const errors: string[] = [];

    for (const node of nodes) {
        if (isVirtualCanvasNode(node)) continue;

        const data = node.data as Partial<IFunctionBlockData> | undefined;
        const blockType = String(data?.blockType || "");
        const label = String(data?.label || node.id);
        const schema = BLOCK_SCHEMA[blockType];
        const rawConfig = (data?.config || {}) as Record<string, unknown>;

        if (hasVariablePlaceholder(data?.targetIp)) {
            const ipRes = resolveTargetIpValue(data?.targetIp, variables);
            if (ipRes.invalidPlaceholders.length > 0) {
                errors.push(
                    `Bloco "${label}" (targetIp): placeholder inválido (${ipRes.invalidPlaceholders.join(", ")}).`
                );
            } else if (ipRes.cyclicVariables.length > 0) {
                errors.push(
                    `Bloco "${label}" (targetIp): referência circular em variável (${ipRes.cyclicVariables.map((m) => `\${${m}}`).join(", ")}).`
                );
            } else if (ipRes.missing.length > 0) {
                errors.push(
                    `Bloco "${label}" (targetIp): variável não definida (${ipRes.missing.map((m) => `\${${m}}`).join(", ")}).`
                );
            } else if (ipRes.emptyValue) {
                errors.push(
                    `Bloco "${label}" (targetIp): variável resolvida está vazia.`
                );
            }
        }

        for (const [key, value] of Object.entries(rawConfig)) {
            if (key === "script_b64" || key === "script") continue;
            const expectedType = schema?.config?.[key];
            const res = resolveConfigValue(value, expectedType, variables);
            if (res.invalidPlaceholders.length > 0) {
                errors.push(
                    `Bloco "${label}" (${key}): placeholder inválido (${res.invalidPlaceholders.join(", ")}).`
                );
            } else if (res.cyclicVariables.length > 0) {
                errors.push(
                    `Bloco "${label}" (${key}): referência circular em variável (${res.cyclicVariables.map((m) => `\${${m}}`).join(", ")}).`
                );
            } else if (res.missing.length > 0) {
                errors.push(
                    `Bloco "${label}" (${key}): variável não definida (${res.missing.map((m) => `\${${m}}`).join(", ")}).`
                );
            } else if (res.invalidNumber !== undefined) {
                errors.push(
                    `Bloco "${label}" (${key}): valor resolvido "${res.invalidNumber}" não é um número válido.`
                );
            } else if (res.invalidBoolean !== undefined) {
                errors.push(
                    `Bloco "${label}" (${key}): valor resolvido "${res.invalidBoolean}" não é um booleano válido (use true/false ou 1/0).`
                );
            } else if (
                res.emptyValue ||
                (expectedType !== "number" &&
                    expectedType !== "boolean" &&
                    res.emptyVariables.length > 0)
            ) {
                const varsInfo =
                    res.emptyVariables.length > 0
                        ? ` (${res.emptyVariables.map((m) => `\${${m}}`).join(", ")})`
                        : "";
                errors.push(
                    `Bloco "${label}" (${key}): variável com valor vazio${varsInfo}.`
                );
            }
        }

        if (blockType === "Sandbox") {
            let rawScript = DEFAULT_LUA_SCRIPT;
            if (typeof rawConfig.script === "string") {
                rawScript = rawConfig.script;
            } else if (typeof rawConfig.script_b64 === "string" && rawConfig.script_b64) {
                try {
                    rawScript = decodeUtf8Base64(rawConfig.script_b64);
                } catch {
                    rawScript = DEFAULT_LUA_SCRIPT;
                }
            }
            const luaRes = resolveLuaScript(rawScript, variables);
            if (luaRes.invalidPlaceholders.length > 0) {
                errors.push(
                    `Bloco "${label}" (Script Lua): placeholder inválido (${luaRes.invalidPlaceholders.join(", ")}).`
                );
            } else if (luaRes.cyclicVariables.length > 0) {
                errors.push(
                    `Bloco "${label}" (Script Lua): referência circular em variável (${luaRes.cyclicVariables.map((m) => `\${${m}}`).join(", ")}).`
                );
            } else if (luaRes.missing.length > 0) {
                errors.push(
                    `Bloco "${label}" (Script Lua): variável não definida (${luaRes.missing.map((m) => `\${${m}}`).join(", ")}).`
                );
            } else if (luaRes.emptyVariables.length > 0) {
                errors.push(
                    `Bloco "${label}" (Script Lua): variável com valor vazio (${luaRes.emptyVariables.map((m) => `\${${m}}`).join(", ")}).`
                );
            }
        }
    }

    return errors;
}
