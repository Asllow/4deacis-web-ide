"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/PropertiesPanel
 * @description Inspetor de propriedades e alocação de hardware de um Function Block selecionado.
 */

import { useReactFlow, useNodes, useUpdateNodeInternals } from "@xyflow/react";
import { Code2, Cpu, Unlink } from "lucide-react";
import { BLOCK_SCHEMA, getSmartDefault, type IFunctionBlockData } from "@4diac/shared";
import { useId, useMemo, type ChangeEvent } from "react";
import {
    VALID_VARIABLE_NAME_REGEX,
    extractMeshVariableEntries,
    extractMeshVariables,
    hasVariablePlaceholder,
    resolveConfigValue,
} from "../lib/meshVariables";

export interface PropertiesPanelProps {
    nodeId: string;
    activeTargetIp: string | null;
    onEditLuaNode?: (nodeId: string) => void;
}

/**
 * Painel de edição de parâmetros estáticos, portas dinâmicas (`num_in`/`num_out`) e vínculo de IP.
 */
export function PropertiesPanel({
    nodeId,
    activeTargetIp,
    onEditLuaNode,
}: PropertiesPanelProps) {
    const idPrefix = useId();
    const { updateNodeData, setEdges } = useReactFlow();
    const updateNodeInternals = useUpdateNodeInternals();
    const nodes = useNodes();
    const node = nodes.find((n) => n.id === nodeId);

    const allVariables = useMemo(() => extractMeshVariables(nodes), [nodes]);
    const uniqueVars = useMemo(() => {
        const seen = new Map<string, string>();
        for (const entry of extractMeshVariableEntries(nodes)) {
            if (!VALID_VARIABLE_NAME_REGEX.test(entry.name)) continue;
            seen.set(entry.name, entry.value);
        }
        return Array.from(seen.entries()).map(([name, value]) => ({ name, value }));
    }, [nodes]);

    if (!node) return null;

    const data = node.data as IFunctionBlockData;
    const schema = BLOCK_SCHEMA[data.blockType];
    if (!schema) return null;

    const handleLabelChange = (e: ChangeEvent<HTMLInputElement>) => {
        updateNodeData(nodeId, { label: e.target.value });
    };

    const handleMapToActive = () => {
        if (activeTargetIp) {
            updateNodeData(nodeId, { targetIp: activeTargetIp });
        }
    };

    const handleUnmap = () => {
        updateNodeData(nodeId, { targetIp: undefined });
    };

    const handleConfigChange = (key: string, value: string | number | boolean) => {
        let finalValue = value;
        const isDynamicPortCount =
            key === "num_in" || key === "num_out" || key === "regs_in" || key === "regs_out";

        if (isDynamicPortCount) {
            const isEmuxNumIn = data.blockType === "EMux" && key === "num_in";
            const minPorts = isEmuxNumIn ? 2 : 1;
            const maxPorts = isEmuxNumIn ? 8 : 16;
            const parsed = Number(finalValue);
            const safeCount =
                Number.isNaN(parsed) || parsed < minPorts
                    ? minPorts
                    : Math.min(Math.floor(parsed), maxPorts);
            finalValue = safeCount;

            setEdges((eds) =>
                eds.filter((edge) => {
                    if (key === "num_in" && edge.target === nodeId) {
                        if (edge.targetHandle?.startsWith("DT_IN_IN_")) {
                            const idx = Number(edge.targetHandle.replace("DT_IN_IN_", ""));
                            return Number.isNaN(idx) || idx < safeCount;
                        }
                        if (edge.targetHandle?.startsWith("EV_IN_EI_")) {
                            const idx = Number(edge.targetHandle.replace("EV_IN_EI_", ""));
                            return Number.isNaN(idx) || idx < safeCount;
                        }
                    }
                    if (
                        key === "num_out" &&
                        edge.source === nodeId &&
                        edge.sourceHandle?.startsWith("DT_OUT_OUT_")
                    ) {
                        const idx = Number(edge.sourceHandle.replace("DT_OUT_OUT_", ""));
                        return Number.isNaN(idx) || idx < safeCount;
                    }
                    if (
                        key === "regs_in" &&
                        edge.target === nodeId &&
                        edge.targetHandle?.startsWith("DT_IN_REG_IN_")
                    ) {
                        const idx = Number(edge.targetHandle.replace("DT_IN_REG_IN_", ""));
                        return Number.isNaN(idx) || idx < safeCount;
                    }
                    if (
                        key === "regs_out" &&
                        edge.source === nodeId &&
                        edge.sourceHandle?.startsWith("DT_OUT_REG_OUT_")
                    ) {
                        const idx = Number(edge.sourceHandle.replace("DT_OUT_REG_OUT_", ""));
                        return Number.isNaN(idx) || idx < safeCount;
                    }
                    return true;
                })
            );
        }

        updateNodeData(nodeId, {
            config: {
                ...data.config,
                [key]: finalValue,
            },
        });

        if (isDynamicPortCount) {
            updateNodeInternals(nodeId);
        }
    };

    const instanceLabelId = `${idPrefix}-label`;
    const varDatalistId = `${idPrefix}-vars-datalist`;
    const isS7Block = data.blockType === "S7Client" || data.blockType === "S7Publisher";

    return (
        <div className="flex flex-col h-full overflow-y-auto px-4 gap-4 pb-4">
            {uniqueVars.length > 0 && (
                <datalist id={varDatalistId}>
                    {uniqueVars.map((v) => (
                        <option key={v.name} value={`\${${v.name}}`} label={v.value} />
                    ))}
                </datalist>
            )}
            <div className="flex flex-col gap-1.5">
                <label
                    htmlFor={instanceLabelId}
                    className="font-semibold text-neutral-700 dark:text-neutral-300"
                >
                    Identificador da Instância
                </label>
                <input
                    id={instanceLabelId}
                    name="label"
                    type="text"
                    value={data.label}
                    onChange={handleLabelChange}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-3 py-1.5 font-mono text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 focus:border-neutral-500 transition-colors"
                />
            </div>

            <div className="flex flex-col gap-2.5 p-3.5 bg-[#f8f9fa] dark:bg-neutral-900/70 border border-neutral-200/90 dark:border-neutral-800 rounded-xl">
                <div className="font-semibold text-[11px] uppercase tracking-wider text-neutral-700 dark:text-neutral-300 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                        <Cpu size={13} />
                        Alocação de Hardware
                    </span>
                    {Boolean(data.targetIp) && (
                        <button
                            type="button"
                            onClick={handleUnmap}
                            className="flex items-center gap-1 text-red-600 hover:text-red-500 text-[10px] font-medium"
                        >
                            <Unlink size={11} />
                            Desvincular
                        </button>
                    )}
                </div>

                <div className="flex flex-col gap-2 mt-0.5">
                    <div className="flex justify-between items-center text-xs">
                        <span className="text-neutral-500 dark:text-neutral-400">Destino:</span>
                        {Boolean(data.targetIp) ? (
                            <span className="font-mono text-[11px] bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                                • {data.targetIp as string}
                            </span>
                        ) : (
                            <span className="text-amber-700 dark:text-amber-400 font-mono text-[11px] bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-800">
                                • Não Alocado
                            </span>
                        )}
                    </div>

                    {activeTargetIp && activeTargetIp !== (data.targetIp as string) ? (
                        <button
                            type="button"
                            onClick={handleMapToActive}
                            className="w-full mt-1 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-xs font-semibold py-1.5 rounded-lg transition-colors duration-150"
                        >
                            Alocar em {activeTargetIp}
                        </button>
                    ) : null}

                    {!activeTargetIp && !data.targetIp ? (
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 leading-relaxed">
                            Selecione um controlador no painel esquerdo para alocar este bloco.
                        </p>
                    ) : null}
                </div>
            </div>

            {data.blockType === "Sandbox" && onEditLuaNode && (
                <button
                    type="button"
                    onClick={() => onEditLuaNode(nodeId)}
                    className="w-full flex items-center justify-center gap-1.5 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 font-semibold py-2 px-3 rounded-lg transition-colors duration-150 text-xs"
                >
                    <Code2 size={14} />
                    Editar Script Lua
                </button>
            )}

            {schema.config &&
                Object.entries(schema.config).map(([key, type]) => {
                    if (type === "string (hidden/modal)") return null;

                    const isNumber = type === "number";
                    const isBoolean = type === "boolean";
                    const isPortCount =
                        key === "num_in" ||
                        key === "num_out" ||
                        key === "regs_in" ||
                        key === "regs_out";
                    const isEmuxNumIn = data.blockType === "EMux" && key === "num_in";
                    const currentValue = data.config[key];
                    const displayValue = currentValue ?? "";
                    const inputId = `${idPrefix}-${key}`;
                    const helpId = `${idPrefix}-${key}-help`;
                    const description = schema.configDescriptions?.[key];
                    const smartDefault = getSmartDefault(key, type, data.blockType);
                    const placeholderValue =
                        isNumber || schema.defaults?.[key] !== undefined
                            ? String(smartDefault)
                            : "";
                    const hasPlaceholder = hasVariablePlaceholder(displayValue);
                    const varResolution = hasPlaceholder
                        ? resolveConfigValue(displayValue, type, allVariables)
                        : null;

                    const minLimit = isEmuxNumIn
                        ? 2
                        : isPortCount
                          ? 1
                          : key === "rack" || key === "slot"
                            ? 0
                            : isS7Block && key === "port"
                              ? 1
                              : undefined;
                    const maxLimit = isEmuxNumIn
                        ? 8
                        : isPortCount
                          ? 16
                          : isS7Block && key === "port"
                            ? 65535
                            : undefined;

                    if (key === "operation") {
                        return (
                            <div key={key} className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={inputId}
                                    className="font-mono font-semibold text-neutral-700 dark:text-neutral-300"
                                >
                                    {key}
                                </label>
                                <select
                                    id={inputId}
                                    name={key}
                                    value={String(displayValue || "+")}
                                    onChange={(e) => handleConfigChange(key, e.target.value)}
                                    aria-describedby={description ? helpId : undefined}
                                    className="border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-3 py-1.5 font-mono text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 focus:border-neutral-500 transition-colors"
                                >
                                    <option value="+">+ (Adição)</option>
                                    <option value="-">- (Subtração)</option>
                                    <option value="*">* (Multiplicação)</option>
                                    <option value="/">/ (Divisão)</option>
                                </select>
                                {description && (
                                    <p
                                        id={helpId}
                                        className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug"
                                    >
                                        {description}
                                    </p>
                                )}
                            </div>
                        );
                    }

                    if (key === "edge") {
                        return (
                            <div key={key} className="flex flex-col gap-1.5">
                                <label
                                    htmlFor={inputId}
                                    className="font-mono font-semibold text-neutral-700 dark:text-neutral-300"
                                >
                                    {key}
                                </label>
                                <select
                                    id={inputId}
                                    name={key}
                                    value={String(displayValue || "rising")}
                                    onChange={(e) => handleConfigChange(key, e.target.value)}
                                    aria-describedby={description ? helpId : undefined}
                                    className="border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-3 py-1.5 font-mono text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 focus:border-neutral-500 transition-colors"
                                >
                                    <option value="rising">rising (Borda de subida 0 → 1)</option>
                                    <option value="falling">falling (Borda de descida 1 → 0)</option>
                                    <option value="both">both (Ambas as bordas)</option>
                                </select>
                                {description && (
                                    <p
                                        id={helpId}
                                        className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug"
                                    >
                                        {description}
                                    </p>
                                )}
                            </div>
                        );
                    }

                    if (isBoolean && !hasPlaceholder) {
                        const boolChecked =
                            typeof currentValue === "boolean"
                                ? currentValue
                                : typeof smartDefault === "boolean"
                                  ? smartDefault
                                  : false;

                        return (
                            <div key={key} className="flex flex-col gap-1.5">
                                <div className="flex items-center gap-2">
                                    <label
                                        htmlFor={inputId}
                                        className="flex-1 flex items-center justify-between gap-3 min-h-11 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 cursor-pointer hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors"
                                    >
                                        <span className="font-mono font-semibold text-neutral-700 dark:text-neutral-300">
                                            {key}
                                        </span>
                                        <span className="flex items-center gap-2.5">
                                            <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                                                {boolChecked ? "true" : "false"}
                                            </span>
                                            <input
                                                id={inputId}
                                                name={key}
                                                type="checkbox"
                                                checked={boolChecked}
                                                onChange={(e) =>
                                                    handleConfigChange(key, e.target.checked)
                                                }
                                                aria-describedby={description ? helpId : undefined}
                                                className="w-4 h-4 m-0 accent-blue-600 dark:accent-blue-400 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400"
                                            />
                                        </span>
                                    </label>
                                    {uniqueVars.length > 0 && (
                                        <select
                                            aria-label={`Inserir variável em ${key}`}
                                            value=""
                                            onChange={(e) => {
                                                const varName = e.target.value;
                                                if (!varName) return;
                                                handleConfigChange(key, `\${${varName}}`);
                                            }}
                                            title="Inserir variável da tabela"
                                            className="max-w-28 px-1.5 py-1.5 rounded border border-neutral-200 dark:border-neutral-700 bg-[#f8f9fa] dark:bg-neutral-900 text-[10px] font-mono text-blue-700 dark:text-blue-300 focus-visible:outline-2 focus-visible:outline-blue-600 cursor-pointer"
                                        >
                                            <option value="">{"${}"}</option>
                                            {uniqueVars.map((v) => (
                                                <option key={v.name} value={v.name}>
                                                    {v.name} ({v.value})
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                                {description && (
                                    <p
                                        id={helpId}
                                        className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug"
                                    >
                                        {description}
                                    </p>
                                )}
                            </div>
                        );
                    }

                    return (
                        <div key={key} className="flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <label
                                    htmlFor={inputId}
                                    className="font-mono font-semibold text-neutral-700 dark:text-neutral-300"
                                >
                                    {key}
                                </label>
                                <div className="flex items-center gap-1.5">
                                    {isBoolean && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                handleConfigChange(
                                                    key,
                                                    typeof smartDefault === "boolean"
                                                        ? smartDefault
                                                        : false
                                                )
                                            }
                                            className="px-1.5 py-0.5 rounded border border-neutral-200 dark:border-neutral-700 bg-[#f8f9fa] dark:bg-neutral-900 text-[10px] font-mono text-neutral-600 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-500 focus-visible:outline-2 focus-visible:outline-blue-600 cursor-pointer"
                                        >
                                            Usar checkbox
                                        </button>
                                    )}
                                    {!isPortCount && uniqueVars.length > 0 && (
                                        <select
                                            aria-label={`Inserir variável em ${key}`}
                                            value=""
                                            onChange={(e) => {
                                                const varName = e.target.value;
                                                if (!varName) return;
                                                const token = `\${${varName}}`;
                                                const currentStr = String(currentValue ?? "");
                                                if (
                                                    !isNumber &&
                                                    !isBoolean &&
                                                    currentStr.length > 0 &&
                                                    (currentStr.endsWith("://") ||
                                                        currentStr.endsWith("/"))
                                                ) {
                                                    handleConfigChange(key, `${currentStr}${token}`);
                                                } else {
                                                    handleConfigChange(key, token);
                                                }
                                            }}
                                            title="Inserir variável da tabela"
                                            className="max-w-28 px-1.5 py-0.5 rounded border border-neutral-200 dark:border-neutral-700 bg-[#f8f9fa] dark:bg-neutral-900 text-[10px] font-mono text-blue-700 dark:text-blue-300 focus-visible:outline-2 focus-visible:outline-blue-600 cursor-pointer"
                                        >
                                            <option value="">{"${}"}</option>
                                            {uniqueVars.map((v) => (
                                                <option key={v.name} value={v.name}>
                                                    {v.name} ({v.value})
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            </div>
                            <input
                                id={inputId}
                                name={key}
                                type={isPortCount ? "number" : "text"}
                                inputMode={isNumber && !isPortCount ? "decimal" : undefined}
                                list={
                                    !isPortCount && uniqueVars.length > 0
                                        ? varDatalistId
                                        : undefined
                                }
                                min={isPortCount ? minLimit : undefined}
                                max={isPortCount ? maxLimit : undefined}
                                value={
                                    typeof displayValue === "boolean"
                                        ? String(displayValue)
                                        : displayValue
                                }
                                placeholder={placeholderValue}
                                aria-describedby={description ? helpId : undefined}
                                autoCorrect={!isPortCount ? "off" : undefined}
                                autoCapitalize={!isPortCount ? "none" : undefined}
                                spellCheck={!isPortCount ? false : undefined}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    if (isPortCount) {
                                        if (val === "" || val === "-") {
                                            handleConfigChange(key, val);
                                        } else {
                                            const num = Number(val);
                                            if (!Number.isNaN(num)) {
                                                handleConfigChange(key, num);
                                            }
                                        }
                                        return;
                                    }

                                    if (isNumber) {
                                        if (val.includes("$") || val === "" || val === "-") {
                                            handleConfigChange(key, val);
                                            return;
                                        }
                                        if (/^-?\d*\.?\d*$/.test(val)) {
                                            if (val.endsWith(".")) {
                                                handleConfigChange(key, val);
                                            } else {
                                                const num = Number(val);
                                                if (!Number.isNaN(num)) {
                                                    handleConfigChange(key, num);
                                                }
                                            }
                                        }
                                    } else {
                                        handleConfigChange(key, val);
                                    }
                                }}
                                onBlur={(e) => {
                                    if (isBoolean) {
                                        const val = e.target.value.trim();
                                        if (val === "") {
                                            handleConfigChange(
                                                key,
                                                typeof smartDefault === "boolean"
                                                    ? smartDefault
                                                    : false
                                            );
                                        } else if (val !== e.target.value) {
                                            handleConfigChange(key, val);
                                        }
                                    } else if (isNumber) {
                                        const val = e.target.value;
                                        if (!isPortCount && hasVariablePlaceholder(val)) {
                                            const trimmed = val.trim();
                                            if (trimmed !== val) {
                                                handleConfigChange(key, trimmed);
                                            }
                                            return;
                                        }
                                        const num = Number(val);
                                        if (val === "" || val === "-" || Number.isNaN(num)) {
                                            const fallback =
                                                typeof smartDefault === "number"
                                                    ? smartDefault
                                                    : key.startsWith("num_") ||
                                                        key.startsWith("regs_")
                                                      ? 1
                                                      : 0;
                                            handleConfigChange(key, fallback);
                                            return;
                                        }
                                        if (key === "rack" || key === "slot") {
                                            handleConfigChange(
                                                key,
                                                Math.max(0, Math.floor(num))
                                            );
                                        } else if (isS7Block && key === "port") {
                                            handleConfigChange(
                                                key,
                                                Math.min(65535, Math.max(1, Math.floor(num)))
                                            );
                                        }
                                    } else if (key === "target_ip" || key === "tag") {
                                        const trimmed = e.target.value.trim();
                                        if (trimmed !== e.target.value) {
                                            handleConfigChange(key, trimmed);
                                        }
                                    }
                                }}
                                className="border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-3 py-1.5 font-mono text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400 focus:border-neutral-500 transition-colors"
                            />
                            {varResolution && (
                                <p
                                    role="status"
                                    aria-live="polite"
                                    className={`text-[11px] font-mono leading-snug px-2 py-1 rounded border ${
                                        varResolution.invalidPlaceholders.length > 0 ||
                                        varResolution.cyclicVariables.length > 0 ||
                                        varResolution.missing.length > 0 ||
                                        varResolution.emptyValue ||
                                        varResolution.invalidNumber !== undefined ||
                                        varResolution.invalidBoolean !== undefined
                                            ? "bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300"
                                            : "bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                                    }`}
                                >
                                    {varResolution.invalidPlaceholders.length > 0
                                        ? `Placeholder inválido: ${varResolution.invalidPlaceholders.join(", ")}`
                                        : varResolution.cyclicVariables.length > 0
                                          ? `Referência circular: ${varResolution.cyclicVariables.map((m) => `\${${m}}`).join(", ")}`
                                          : varResolution.missing.length > 0
                                            ? `Não definida: ${varResolution.missing.map((m) => `\${${m}}`).join(", ")}`
                                            : varResolution.invalidNumber !== undefined
                                              ? `Valor "${varResolution.invalidNumber}" não é numérico`
                                              : varResolution.invalidBoolean !== undefined
                                                ? `Valor "${varResolution.invalidBoolean}" não é booleano (use true/false ou 1/0)`
                                                : varResolution.emptyValue
                                                  ? "Variável com valor vazio"
                                                  : `→ ${String(varResolution.value)}`}
                                </p>
                            )}
                            {description && (
                                <p
                                    id={helpId}
                                    className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug"
                                >
                                    {description}
                                </p>
                            )}
                        </div>
                    );
                })}
        </div>
    );
}
