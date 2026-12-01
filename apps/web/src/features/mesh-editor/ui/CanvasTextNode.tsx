"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/CanvasTextNode
 * @description Nó virtual organizacional de anotação/texto livre para o canvas do editor de malhas.
 */

import { NodeResizer, useReactFlow, type NodeProps } from "@xyflow/react";
import { StickyNote } from "lucide-react";
import type { CanvasTextFontSize, CanvasTextTone, ICanvasTextData } from "@4diac/shared";

const TONE_CLASSES: Record<
    CanvasTextTone,
    { container: string; header: string; accent: string; swatch: string }
> = {
    neutral: {
        container:
            "bg-white/95 dark:bg-[#15181e]/95 border-neutral-300 dark:border-neutral-700",
        header: "bg-[#f8f9fa] dark:bg-neutral-900 border-neutral-200/90 dark:border-neutral-800",
        accent: "text-neutral-600 dark:text-neutral-400",
        swatch: "bg-neutral-400",
    },
    blue: {
        container: "bg-blue-50/90 dark:bg-blue-950/35 border-blue-300 dark:border-blue-800",
        header: "bg-blue-100/70 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800/80",
        accent: "text-blue-700 dark:text-blue-300",
        swatch: "bg-blue-500",
    },
    amber: {
        container: "bg-amber-50/90 dark:bg-amber-950/35 border-amber-300 dark:border-amber-800",
        header: "bg-amber-100/70 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/80",
        accent: "text-amber-700 dark:text-amber-300",
        swatch: "bg-amber-500",
    },
    emerald: {
        container:
            "bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-800",
        header: "bg-emerald-100/70 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800/80",
        accent: "text-emerald-700 dark:text-emerald-300",
        swatch: "bg-emerald-500",
    },
};

const FONT_SIZE_CLASSES: Record<CanvasTextFontSize, string> = {
    sm: "text-xs",
    md: "text-sm",
    lg: "text-base",
};

/**
 * Renderiza uma nota de texto redimensionável e editável inline no canvas React Flow.
 */
export function CanvasTextNode({ id, data, selected }: NodeProps) {
    const { updateNodeData } = useReactFlow();
    const noteData = (data || {}) as Partial<ICanvasTextData>;

    const title = noteData.title ?? "Anotação";
    const text = noteData.text ?? "";
    const tone: CanvasTextTone = noteData.tone ?? "neutral";
    const fontSize: CanvasTextFontSize = noteData.fontSize ?? "sm";
    const toneStyle = TONE_CLASSES[tone] || TONE_CLASSES.neutral;

    return (
        <div
            className={`w-full h-full min-w-[180px] min-h-[96px] rounded-xl border shadow-xs flex flex-col overflow-hidden transition-colors duration-150 ${
                toneStyle.container
            } ${selected ? "ring-2 ring-blue-500/40 border-blue-600 dark:border-blue-400" : ""}`}
        >
            <NodeResizer
                isVisible={Boolean(selected)}
                minWidth={180}
                minHeight={96}
                lineClassName="border-blue-500/60"
                handleClassName="h-2.5 w-2.5 rounded-xs bg-blue-600 border border-white dark:border-neutral-900"
            />

            <div
                className={`px-2.5 py-1.5 border-b flex items-center justify-between gap-2 shrink-0 ${toneStyle.header}`}
            >
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <StickyNote size={12} className={`shrink-0 ${toneStyle.accent}`} />
                    <input
                        type="text"
                        value={title}
                        aria-label="Título da anotação"
                        onChange={(e) => updateNodeData(id, { title: e.target.value })}
                        placeholder="Anotação"
                        className="nodrag nopan nowheel w-full min-w-0 bg-transparent text-xs font-semibold text-neutral-800 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 rounded px-0.5"
                    />
                </div>

                {selected && (
                    <div className="nodrag flex items-center gap-1 shrink-0">
                        {(["neutral", "blue", "amber", "emerald"] as CanvasTextTone[]).map((t) => (
                            <button
                                key={t}
                                type="button"
                                onClick={() => updateNodeData(id, { tone: t })}
                                title={`Cor: ${t}`}
                                aria-label={`Selecionar cor ${t}`}
                                className={`nodrag w-3 h-3 rounded-full ${TONE_CLASSES[t].swatch} ${
                                    tone === t
                                        ? "ring-2 ring-offset-1 ring-neutral-700 dark:ring-neutral-200"
                                        : "opacity-65 hover:opacity-100"
                                }`}
                            />
                        ))}
                        <span className="h-3 w-px bg-neutral-300 dark:bg-neutral-700 mx-0.5" />
                        {(["sm", "md", "lg"] as CanvasTextFontSize[]).map((sz) => (
                            <button
                                key={sz}
                                type="button"
                                onClick={() => updateNodeData(id, { fontSize: sz })}
                                title={`Tamanho ${sz.toUpperCase()}`}
                                className={`nodrag px-1 py-0.5 rounded text-[9px] font-mono uppercase border ${
                                    fontSize === sz
                                        ? "bg-neutral-900 text-white border-neutral-900 dark:bg-neutral-100 dark:text-neutral-900 dark:border-neutral-100"
                                        : "bg-white/70 dark:bg-neutral-800/70 text-neutral-600 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700"
                                }`}
                            >
                                {sz}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <textarea
                value={text}
                aria-label="Conteúdo da anotação"
                onChange={(e) => updateNodeData(id, { text: e.target.value })}
                placeholder="Escreva notas, áreas da planta, descrições..."
                className={`nodrag nopan nowheel flex-1 w-full h-full resize-none bg-transparent p-2.5 text-neutral-800 dark:text-neutral-200 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 leading-relaxed focus:outline-none ${FONT_SIZE_CLASSES[fontSize]}`}
            />
        </div>
    );
}
