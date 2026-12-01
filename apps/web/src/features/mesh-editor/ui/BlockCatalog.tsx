"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/BlockCatalog
 * @description Catálogo categorizado de Function Blocks IEC 61499 arrastáveis.
 */

import { BLOCK_SCHEMA } from "@4diac/shared";

/**
 * Renderiza a paleta de blocos funcionais agrupados por categoria (`Timers`, `Eventos`, `IO`, `Math`, `Debug`, `Redes`).
 */
export function BlockCatalog() {
    const onDragStart = (event: React.DragEvent, blockType: string) => {
        event.dataTransfer.setData("application/reactflow", blockType);
        event.dataTransfer.effectAllowed = "move";
    };

    const categories = Array.from(new Set(Object.values(BLOCK_SCHEMA).map((b) => b.category)));

    return (
        <div className="flex flex-col h-full overflow-y-auto gap-4">
            {categories.map((category) => (
                <div key={category} className="flex flex-col gap-2">
                    <h3 className="text-[10px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider px-1">
                        {category}
                    </h3>
                    <div className="flex flex-col gap-2">
                        {Object.entries(BLOCK_SCHEMA)
                            .filter(([, schema]) => schema.category === category)
                            .map(([blockType, schema]) => (
                                <div
                                    key={blockType}
                                    draggable
                                    onDragStart={(e) => onDragStart(e, blockType)}
                                    className="bg-[#f8f9fa] dark:bg-neutral-900/80 border border-neutral-200/90 dark:border-neutral-800 p-3 rounded-xl cursor-grab active:cursor-grabbing hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors duration-150 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold font-mono text-neutral-900 dark:text-neutral-100 text-xs">
                                            {blockType}
                                        </span>
                                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-500">
                                            FB
                                        </span>
                                    </div>
                                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed line-clamp-2">
                                        {schema.description}
                                    </div>
                                </div>
                            ))}
                    </div>
                </div>
            ))}
        </div>
    );
}
