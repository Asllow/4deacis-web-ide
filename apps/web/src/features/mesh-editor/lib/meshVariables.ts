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

/** Expressão regular para validação de identificadores de variáveis na tabela. */
export const VALID_VARIABLE_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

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
}

export interface IConfigValueResolution {
    value: unknown;
    resolvedString?: string;
    missing: string[];
    used: string[];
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
 * Indica se um valor textual contém ao menos uma referência `${VAR}`.
 */
export function hasVariablePlaceholder(value: unknown): boolean {
    if (typeof value !== "string") return false;
    VARIABLE_PLACEHOLDER_REGEX.lastIndex = 0;
    return VARIABLE_PLACEHOLDER_REGEX.test(value);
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
 * Substitui todas as ocorrências de `${NOME}` em uma string utilizando o dicionário fornecido.
 */
export function resolveTemplateString(
    raw: string,
    variables: Map<string, string>
): ITemplateResolution {
    const missingSet = new Set<string>();
    const usedSet = new Set<string>();

    const resolved = raw.replace(VARIABLE_PLACEHOLDER_REGEX, (fullMatch, varName: string) => {
        if (variables.has(varName)) {
            usedSet.add(varName);
            return variables.get(varName)!;
        }
        missingSet.add(varName);
        return fullMatch;
    });

    return {
        resolved,
        missing: Array.from(missingSet),
        used: Array.from(usedSet),
    };
}

/**
 * Resolve um parâmetro de `config` de Function Block aplicando substituição `${NOME}` e
 * conversão para `number` quando o schema declarar o campo como numérico.
 */
export function resolveConfigValue(
    rawValue: unknown,
    expectedType: string | undefined,
    variables: Map<string, string>
): IConfigValueResolution {
    if (typeof rawValue !== "string" || !hasVariablePlaceholder(rawValue)) {
        return { value: rawValue, missing: [], used: [] };
    }

    const { resolved, missing, used } = resolveTemplateString(rawValue, variables);
    if (missing.length > 0) {
        return { value: rawValue, resolvedString: resolved, missing, used };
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
                invalidNumber: resolved,
            };
        }
        return { value: num, resolvedString: resolved, missing: [], used };
    }

    if (expectedType === "boolean") {
        const normalized = resolved.trim().toLowerCase();
        if (normalized === "true" || normalized === "1") {
            return { value: true, resolvedString: resolved, missing: [], used };
        }
        if (normalized === "false" || normalized === "0") {
            return { value: false, resolvedString: resolved, missing: [], used };
        }
        return {
            value: rawValue,
            resolvedString: resolved,
            missing: [],
            used,
            invalidBoolean: resolved,
        };
    }

    return { value: resolved, resolvedString: resolved, missing: [], used };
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

        for (const [key, value] of Object.entries(rawConfig)) {
            if (key === "script_b64" || key === "script") continue;
            const res = resolveConfigValue(value, schema?.config?.[key], variables);
            if (res.missing.length > 0) {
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
            if (luaRes.missing.length > 0) {
                errors.push(
                    `Bloco "${label}" (Script Lua): variável não definida (${luaRes.missing.map((m) => `\${${m}}`).join(", ")}).`
                );
            }
        }
    }

    return errors;
}
