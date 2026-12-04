"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/VariableTableNode
 * @description Nó virtual de dicionário/tabela de variáveis (estilo PLC Tag Table) para o canvas IEC 61499.
 */

import { useId, useMemo, useState } from "react";
import { NodeResizer, useNodes, useReactFlow, type NodeProps } from "@xyflow/react";
import { AlertTriangle, Check, Copy, Plus, Table2, Trash2 } from "lucide-react";
import type { IVariableEntry, IVariableTableData } from "@4diac/shared";
import {
    VALID_VARIABLE_NAME_REGEX,
    findDuplicateVariableNames,
} from "../lib/meshVariables";

/**
 * Renderiza uma tabela editável de variáveis no canvas para substituição `${NOME}` em blocos e scripts Lua.
 */
export function VariableTableNode({ id, data, selected }: NodeProps) {
    const { updateNodeData } = useReactFlow();
    const nodes = useNodes();
    const captionId = useId();
    const [copiedId, setCopiedId] = useState<string | null>(null);

    const tableData = (data || {}) as Partial<IVariableTableData>;
    const title = tableData.title ?? "Tabela de Variáveis";
    const entries: IVariableEntry[] = useMemo(
        () => (Array.isArray(tableData.entries) ? tableData.entries : []),
        [tableData.entries]
    );

    const duplicates = useMemo(() => findDuplicateVariableNames(nodes), [nodes]);

    const updateEntries = (nextEntries: IVariableEntry[]) => {
        updateNodeData(id, { entries: nextEntries });
    };

    const handleAddRow = () => {
        const nextRow: IVariableEntry = {
            id: `var_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            name: "",
            value: "",
        };
        updateEntries([...entries, nextRow]);
    };

    const handleUpdateRow = (rowId: string, patch: Partial<IVariableEntry>) => {
        updateEntries(
            entries.map((entry) => (entry.id === rowId ? { ...entry, ...patch } : entry))
        );
    };

    const handleDeleteRow = (rowId: string) => {
        updateEntries(entries.filter((entry) => entry.id !== rowId));
    };

    const handleCopyPlaceholder = (rowId: string, name: string) => {
        const trimmed = name.trim();
        if (!trimmed || !VALID_VARIABLE_NAME_REGEX.test(trimmed)) return;
        navigator.clipboard?.writeText(`\${${trimmed}}`).catch(() => {});
        setCopiedId(rowId);
        setTimeout(() => {
            setCopiedId((prev) => (prev === rowId ? null : prev));
        }, 1500);
    };

    return (
        <div
            className={`w-full h-full min-w-[360px] min-h-[180px] bg-white dark:bg-[#15181e] rounded-xl border shadow-xs flex flex-col overflow-hidden transition-colors duration-150 ${
                selected
                    ? "border-blue-600 dark:border-blue-400 ring-2 ring-blue-500/30"
                    : "border-neutral-300 dark:border-neutral-700"
            }`}
        >
            <NodeResizer
                isVisible={Boolean(selected)}
                minWidth={360}
                minHeight={180}
                lineClassName="border-blue-500/60"
                handleClassName="h-2.5 w-2.5 rounded-xs bg-blue-600 border border-white dark:border-neutral-900"
            />

            <div className="px-3 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-900 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <Table2 size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />
                    <input
                        type="text"
                        value={title}
                        aria-label="Nome da tabela de variáveis"
                        onChange={(e) => updateNodeData(id, { title: e.target.value })}
                        placeholder="Tabela de Variáveis"
                        className="nodrag nopan nowheel w-full min-w-0 bg-transparent text-xs font-semibold text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 rounded px-0.5"
                    />
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-500 shrink-0">
                        {entries.length}
                    </span>
                </div>

                <button
                    type="button"
                    onClick={handleAddRow}
                    className="nodrag flex items-center gap-1 px-2 py-1 rounded-md bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-[10px] font-semibold transition-colors cursor-pointer shrink-0"
                >
                    <Plus size={11} />
                    Variável
                </button>
            </div>

            <div
                tabIndex={0}
                role="region"
                aria-labelledby={captionId}
                className="nodrag nopan nowheel flex-1 min-h-0 overflow-auto bg-white dark:bg-[#15181e]"
            >
                <table className="w-full border-separate border-spacing-0 text-left text-[11px]">
                    <caption id={captionId} className="sr-only">
                        {title || "Tabela de Variáveis"}
                    </caption>
                    <thead className="sticky top-0 z-10 bg-neutral-100 dark:bg-neutral-900 text-[10px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        <tr>
                            <th className="py-1.5 px-2.5 font-semibold border-b border-neutral-200 dark:border-neutral-800 w-[42%]">
                                Nome
                            </th>
                            <th className="py-1.5 px-2.5 font-semibold border-b border-neutral-200 dark:border-neutral-800 w-[44%]">
                                Valor
                            </th>
                            <th className="py-1.5 px-2 font-semibold border-b border-neutral-200 dark:border-neutral-800 text-right w-[14%]">
                                Ações
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {entries.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={3}
                                    className="py-5 px-3 text-center text-neutral-400 dark:text-neutral-500 font-sans text-[11px]"
                                >
                                    Nenhuma variável declarada. Clique em{" "}
                                    <span className="font-semibold">+ Variável</span>.
                                </td>
                            </tr>
                        ) : (
                            entries.map((entry) => {
                                const trimmedName = entry.name.trim();
                                const isInvalidName =
                                    trimmedName.length > 0 &&
                                    !VALID_VARIABLE_NAME_REGEX.test(trimmedName);
                                const isDuplicate =
                                    trimmedName.length > 0 && duplicates.has(trimmedName);
                                const hasIssue = isInvalidName || isDuplicate;
                                const issueTitle = isDuplicate
                                    ? `Variável "${trimmedName}" duplicada no projeto`
                                    : isInvalidName
                                      ? "Use apenas letras, números, _, . ou - (iniciando com letra ou _)"
                                      : undefined;

                                return (
                                    <tr
                                        key={entry.id}
                                        className="border-b border-neutral-100 dark:border-neutral-800/70 hover:bg-neutral-50/70 dark:hover:bg-neutral-900/40"
                                    >
                                        <td className="p-1.5 border-b border-neutral-100 dark:border-neutral-800/70 align-middle">
                                            <div className="flex items-center gap-1">
                                                <input
                                                    type="text"
                                                    value={entry.name}
                                                    aria-label="Nome da variável"
                                                    title={issueTitle}
                                                    placeholder="PLC_IP"
                                                    autoCorrect="off"
                                                    autoCapitalize="none"
                                                    spellCheck={false}
                                                    onChange={(e) =>
                                                        handleUpdateRow(entry.id, {
                                                            name: e.target.value,
                                                        })
                                                    }
                                                    className={`nodrag nopan nowheel w-full px-2 py-1 rounded border font-mono text-[11px] bg-[#f8f9fa] dark:bg-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                                                        hasIssue
                                                            ? "border-amber-500 text-amber-700 dark:text-amber-300"
                                                            : "border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100"
                                                    }`}
                                                />
                                                {hasIssue && (
                                                    <span title={issueTitle} className="shrink-0">
                                                        <AlertTriangle
                                                            size={12}
                                                            className="text-amber-500"
                                                        />
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-1.5 border-b border-neutral-100 dark:border-neutral-800/70 align-middle">
                                            <input
                                                type="text"
                                                value={entry.value}
                                                aria-label="Valor da variável"
                                                placeholder="192.168.0.10"
                                                autoCorrect="off"
                                                autoCapitalize="none"
                                                spellCheck={false}
                                                onChange={(e) =>
                                                    handleUpdateRow(entry.id, {
                                                        value: e.target.value,
                                                    })
                                                }
                                                onBlur={(e) => {
                                                    const trimmedVal = e.target.value.trim();
                                                    if (trimmedVal !== e.target.value) {
                                                        handleUpdateRow(entry.id, {
                                                            value: trimmedVal,
                                                        });
                                                    }
                                                }}
                                                className="nodrag nopan nowheel w-full px-2 py-1 rounded border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 font-mono text-[11px] text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                                            />
                                        </td>
                                        <td className="p-1.5 border-b border-neutral-100 dark:border-neutral-800/70 align-middle">
                                            <div className="flex items-center justify-end gap-1">
                                                <button
                                                    type="button"
                                                    disabled={!trimmedName || isInvalidName}
                                                    onClick={() =>
                                                        handleCopyPlaceholder(entry.id, entry.name)
                                                    }
                                                    title={
                                                        !trimmedName
                                                            ? "Preencha o nome"
                                                            : isInvalidName
                                                              ? "Nome inválido para placeholder"
                                                              : `Copiar \${${trimmedName}}`
                                                    }
                                                    className="nodrag p-1 rounded text-neutral-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-35 transition-colors cursor-pointer"
                                                >
                                                    {copiedId === entry.id ? (
                                                        <Check
                                                            size={12}
                                                            className="text-emerald-600"
                                                        />
                                                    ) : (
                                                        <Copy size={12} />
                                                    )}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteRow(entry.id)}
                                                    title="Remover variável"
                                                    className="nodrag p-1 rounded text-neutral-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                                >
                                                    <Trash2 size={12} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })
                        )}
                    </tbody>
                </table>
            </div>

            <div className="px-3 py-1.5 border-t border-neutral-200/80 dark:border-neutral-800/80 bg-[#f8f9fa] dark:bg-neutral-900/70 text-[10px] text-neutral-500 dark:text-neutral-400 font-mono shrink-0">
                Use <span className="text-neutral-800 dark:text-neutral-200">{"${NOME}"}</span> nos
                campos dos blocos ou no Lua
            </div>
        </div>
    );
}
