"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/LuaEditorModal
 * @description Editor de algoritmos de controle Lua (Monaco Editor + parser AST `luaparse`)
 * para blocos funcionais do tipo `Sandbox`.
 */

import Editor, { type OnMount, type Monaco } from "@monaco-editor/react";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useTheme } from "next-themes";
import { useReactFlow, useNodes } from "@xyflow/react";
import {
    DEFAULT_LUA_SCRIPT,
    decodeUtf8Base64,
    encodeUtf8Base64,
    type IFunctionBlockData,
} from "@4diac/shared";
import { useNotificationStore } from "@/entities/notification";
import luaparse from "luaparse";
import {
    RAW_PLACEHOLDER_REGEX,
    VALID_VARIABLE_NAME_REGEX,
    extractMeshVariableEntries,
    extractMeshVariables,
    resolveLuaScript,
} from "../lib/meshVariables";

export interface LuaEditorModalProps {
    nodeId: string;
    onClose: () => void;
}

interface IMonacoMarker {
    message: string;
    severity: number;
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
}

/**
 * Modal de edição de código Lua com validação sintática em tempo real e serialização Base64.
 */
export function LuaEditorModal({ nodeId, onClose }: LuaEditorModalProps) {
    const { updateNodeData } = useReactFlow();
    const nodes = useNodes();
    const node = nodes.find((n) => n.id === nodeId);
    const data = node?.data as IFunctionBlockData | undefined;
    const { notify } = useNotificationStore();

    const { resolvedTheme } = useTheme();

    const monacoRef = useRef<Monaco | null>(null);
    const editorRef = useRef<Parameters<OnMount>[0] | null>(null);

    const variables = useMemo(() => extractMeshVariables(nodes), [nodes]);
    const uniqueVariables = useMemo(() => {
        const seen = new Map<string, string>();
        for (const entry of extractMeshVariableEntries(nodes)) {
            if (!VALID_VARIABLE_NAME_REGEX.test(entry.name)) continue;
            seen.set(entry.name, entry.value);
        }
        return Array.from(seen.entries()).map(([name, value]) => ({ name, value }));
    }, [nodes]);

    const getInitialCode = () => {
        try {
            const b64 = data?.config?.script_b64 as string | undefined;
            return b64 ? decodeUtf8Base64(b64) : DEFAULT_LUA_SCRIPT;
        } catch {
            return DEFAULT_LUA_SCRIPT;
        }
    };

    const [code, setCode] = useState(getInitialCode());

    const validateLua = useCallback(
        (currentCode: string, monacoInstance: Monaco) => {
            if (!monacoInstance) return;

            const model = monacoInstance.editor.getModels()[0];
            if (!model) return;

            const markers: IMonacoMarker[] = [];
            const luaRes = resolveLuaScript(currentCode, variables);

            if (
                luaRes.invalidPlaceholders.length > 0 ||
                luaRes.missing.length > 0 ||
                luaRes.cyclicVariables.length > 0 ||
                luaRes.emptyVariables.length > 0
            ) {
                const lines = currentCode.split("\n");
                const cyclicSet = new Set(luaRes.cyclicVariables);
                const emptySet = new Set(luaRes.emptyVariables);
                lines.forEach((lineText, idx) => {
                    const lineRegex = new RegExp(RAW_PLACEHOLDER_REGEX.source, "g");
                    let match: RegExpExecArray | null;
                    while ((match = lineRegex.exec(lineText)) !== null) {
                        const varName = match[1];
                        let warningMessage: string | null = null;
                        if (!VALID_VARIABLE_NAME_REGEX.test(varName)) {
                            warningMessage = `Placeholder inválido: \${${varName}}`;
                        } else if (cyclicSet.has(varName)) {
                            warningMessage = `Referência circular na variável: \${${varName}}`;
                        } else if (!variables.has(varName)) {
                            warningMessage = `Variável não definida na tabela: \${${varName}}`;
                        } else if (emptySet.has(varName)) {
                            warningMessage = `Variável com valor vazio: \${${varName}}`;
                        }
                        if (warningMessage) {
                            markers.push({
                                message: warningMessage,
                                severity: monacoInstance.MarkerSeverity.Warning,
                                startLineNumber: idx + 1,
                                startColumn: match.index + 1,
                                endLineNumber: idx + 1,
                                endColumn: match.index + match[0].length + 1,
                            });
                        }
                    }
                });
            }

            const syntaxInput = luaRes.resolved.replace(
                new RegExp(RAW_PLACEHOLDER_REGEX.source, "g"),
                "0"
            );

            try {
                luaparse.parse(syntaxInput);
            } catch (err: unknown) {
                const parseErr = err as Error & { line?: number; column?: number };
                const line = parseErr.line || 1;
                const maxCol = model.getLineMaxColumn(line);

                markers.push({
                    message: parseErr.message
                        ? parseErr.message.replace(/\[\d+:\d+\]\s/, "")
                        : "Syntax Error",
                    severity: monacoInstance.MarkerSeverity.Error,
                    startLineNumber: line,
                    startColumn: 1,
                    endLineNumber: line,
                    endColumn: maxCol,
                });
            }

            monacoInstance.editor.setModelMarkers(model, "lua", markers);
        },
        [variables]
    );

    const handleEditorDidMount: OnMount = (editor, monaco) => {
        editorRef.current = editor;
        monacoRef.current = monaco;
        validateLua(code, monaco);
    };

    const handleInsertVariable = (varName: string) => {
        const token = `\${${varName}}`;
        const editor = editorRef.current;
        if (!editor) {
            setCode((prev) => `${prev}${token}`);
            return;
        }
        const selection = editor.getSelection();
        if (selection) {
            editor.executeEdits("insert-variable", [
                {
                    range: selection,
                    text: token,
                    forceMoveMarkers: true,
                },
            ]);
            editor.focus();
        }
    };

    useEffect(() => {
        if (monacoRef.current) {
            validateLua(code, monacoRef.current);
        }
    }, [code, validateLua]);

    const handleSave = () => {
        if (!data) return;

        const base64Code = encodeUtf8Base64(code || "");

        updateNodeData(nodeId, {
            config: {
                ...data.config,
                script_b64: base64Code,
            },
        });
        notify("Script Lua atualizado", `Algoritmo aplicado ao bloco "${data.label}".`, "success");
        onClose();
    };

    if (!data) return null;

    return (
        <div className="absolute inset-0 z-50 flex flex-col bg-white dark:bg-neutral-950 transition-opacity duration-150">
            <div className="flex items-center justify-between px-5 py-3 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 shrink-0">
                <div>
                    <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                        Editor de Algoritmo Lua
                    </h2>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Bloco:{" "}
                        <span className="font-mono text-neutral-700 dark:text-neutral-300">
                            {data.label}
                        </span>
                    </p>
                </div>
                <div className="flex gap-2">
                    <button
                        onClick={onClose}
                        className="px-3 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 rounded transition-colors duration-150"
                    >
                        Cancelar
                    </button>
                    <button
                        onClick={handleSave}
                        className="px-3 py-1.5 text-xs font-medium bg-neutral-800 hover:bg-neutral-700 dark:bg-neutral-200 dark:hover:bg-neutral-300 text-white dark:text-neutral-900 rounded transition-colors duration-150"
                    >
                        Aplicar Algoritmo
                    </button>
                </div>
            </div>

            {uniqueVariables.length > 0 && (
                <div className="px-5 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 flex items-center gap-1.5 overflow-x-auto shrink-0">
                    <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0 mr-1">
                        Variáveis:
                    </span>
                    {uniqueVariables.map((v) => (
                        <button
                            key={v.name}
                            type="button"
                            onClick={() => handleInsertVariable(v.name)}
                            title={`${v.name} = ${v.value} (clique para inserir)`}
                            className="px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-mono text-[11px] shrink-0 transition-colors cursor-pointer"
                        >
                            {`\${${v.name}}`}
                        </button>
                    ))}
                </div>
            )}

            <div className="flex-1 w-full relative">
                <Editor
                    height="100%"
                    defaultLanguage="lua"
                    theme={resolvedTheme === "dark" ? "vs-dark" : "light"}
                    value={code}
                    onChange={(value) => setCode(value || "")}
                    onMount={handleEditorDidMount}
                    options={{
                        minimap: { enabled: true },
                        fontSize: 14,
                        fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                        padding: { top: 16 },
                        smoothScrolling: true,
                        overviewRulerLanes: 0,
                        hideCursorInOverviewRuler: true,
                        overviewRulerBorder: false,
                        scrollbar: {
                            verticalScrollbarSize: 12,
                            horizontalScrollbarSize: 12,
                            verticalSliderSize: 6,
                            horizontalSliderSize: 6,
                            useShadows: false,
                        },
                    }}
                />
            </div>
        </div>
    );
}
