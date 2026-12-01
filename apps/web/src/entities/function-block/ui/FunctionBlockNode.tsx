/**
 * @module @4diac/web/entities/function-block/ui/FunctionBlockNode
 * @description Modelo visual de negócio de um Function Block IEC 61499 renderizado no grafo React Flow.
 */

import { useEffect } from "react";
import { Handle, Position, useUpdateNodeInternals } from "@xyflow/react";
import { BLOCK_SCHEMA, type IFunctionBlockData } from "@4diac/shared";

/**
 * Componente visual de um nó Function Block IEC 61499 com separação física entre cabeçalho de eventos
 * (portas vermelhas) e corpo de dados (portas azuis).
 */
export function FunctionBlockNode({
    id,
    data,
    selected,
}: {
    id: string;
    data: IFunctionBlockData;
    selected?: boolean;
}) {
    const updateNodeInternals = useUpdateNodeInternals();
    const schema = BLOCK_SCHEMA[data.blockType];

    const numIn = data.config?.num_in;
    const numOut = data.config?.num_out;
    const regsIn = data.config?.regs_in;
    const regsOut = data.config?.regs_out;

    useEffect(() => {
        updateNodeInternals(id);
    }, [id, numIn, numOut, regsIn, regsOut, updateNodeInternals]);

    if (!schema) {
        return <div className="p-2 bg-red-500 text-white rounded">Schema Inválido</div>;
    }

    const resolveDynamicPorts = (
        basePorts: string[],
        dynamicCount: string | number | boolean | undefined,
        prefix: string
    ) => {
        if (
            dynamicCount !== undefined &&
            dynamicCount !== "" &&
            typeof dynamicCount !== "boolean"
        ) {
            const count = Number(dynamicCount);
            if (!Number.isNaN(count) && count >= 0) {
                return Array.from({ length: count }, (_, i) => `${prefix}${i}`);
            }
        }
        return basePorts.filter((p) => !p.includes("..."));
    };

    const eventsInPorts = schema.events_in.some((p) => p.includes("EI_N"))
        ? resolveDynamicPorts(schema.events_in, numIn, "EI_")
        : schema.events_in;

    const dataInPorts = schema.data_in.some((p) => p.includes("REG_IN_N"))
        ? resolveDynamicPorts(schema.data_in, regsIn, "REG_IN_")
        : resolveDynamicPorts(schema.data_in, numIn, "IN_");
    const dataOutPorts = schema.data_out.some((p) => p.includes("REG_OUT_N"))
        ? resolveDynamicPorts(schema.data_out, regsOut, "REG_OUT_")
        : resolveDynamicPorts(schema.data_out, numOut, "OUT_");

    const borderClass = selected
        ? "border-blue-600 dark:border-blue-400"
        : "border-neutral-300 dark:border-neutral-700";

    const targetIp = data.targetIp as string | undefined;

    return (
        <div className="flex flex-col min-w-46 font-sans text-xs drop-shadow-xs select-none transition-shadow">
            <div
                className={`bg-white dark:bg-[#15181e] border ${borderClass} rounded-t-lg flex flex-col transition-colors duration-150`}
            >
                <div
                    className={`text-center border-b ${borderClass} py-1.5 px-2.5 bg-[#f8f9fa] dark:bg-neutral-900 rounded-t-lg transition-colors duration-150 flex flex-col items-center justify-center gap-0.5`}
                >
                    <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 font-semibold">
                            {data.blockType}
                        </span>
                        {data.blockType === "Sandbox" && (
                            <span className="text-[8px] font-mono px-1 py-px rounded bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700">
                                LUA
                            </span>
                        )}
                    </div>
                    <span className="font-bold text-neutral-900 dark:text-neutral-100 text-xs px-1 truncate max-w-full tracking-tight">
                        {data.label}
                    </span>
                    <span
                        className={`text-[9px] font-mono px-1.5 py-px rounded-full border ${
                            targetIp
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                                : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-800/60"
                        }`}
                    >
                        {targetIp ? `• ${targetIp}` : "• Não Alocado"}
                    </span>
                </div>

                <div className="flex justify-between px-2.5 py-1.5 relative text-neutral-700 dark:text-neutral-300 font-mono text-[11px] min-h-6">
                    <div className="flex flex-col gap-1.5">
                        {eventsInPorts.map((evt) => (
                            <div key={`ev-in-${evt}`} className="flex items-center relative">
                                <Handle
                                    type="target"
                                    position={Position.Left}
                                    id={`EV_IN_${evt}`}
                                    className="w-2 h-2 rounded-none bg-red-600 border-neutral-800 dark:border-neutral-300 -ml-3.5"
                                />
                                <span>{evt}</span>
                            </div>
                        ))}
                    </div>
                    <div className="flex flex-col gap-1.5 items-end">
                        {schema.events_out.map((evt) => (
                            <div key={`ev-out-${evt}`} className="flex items-center relative">
                                <span>{evt}</span>
                                <Handle
                                    type="source"
                                    position={Position.Right}
                                    id={`EV_OUT_${evt}`}
                                    className="w-2 h-2 rounded-none bg-red-600 border-neutral-800 dark:border-neutral-300 -mr-3.5"
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div
                className={`h-2.5 bg-[#f8f9fa] dark:bg-neutral-900 border-x ${borderClass} mx-2.5 -my-px relative z-10 transition-colors duration-150`}
            />

            <div
                className={`bg-white dark:bg-[#15181e] border ${borderClass} rounded-b-lg flex flex-col px-2.5 py-2 min-h-6 transition-colors duration-150`}
            >
                <div className="flex justify-between relative text-neutral-700 dark:text-neutral-300 font-mono text-[11px]">
                    <div className="flex flex-col gap-1.5">
                        {dataInPorts.map((dt) => (
                            <div key={`dt-in-${dt}`} className="flex items-center relative">
                                <Handle
                                    type="target"
                                    position={Position.Left}
                                    id={`DT_IN_${dt}`}
                                    className="w-2 h-2 rounded-none bg-blue-600 border-neutral-800 dark:border-neutral-300 -ml-3.5"
                                />
                                <span>{dt}</span>
                            </div>
                        ))}
                    </div>
                    <div className="flex flex-col gap-1.5 items-end">
                        {dataOutPorts.map((dt) => (
                            <div key={`dt-out-${dt}`} className="flex items-center relative">
                                <span>{dt}</span>
                                <Handle
                                    type="source"
                                    position={Position.Right}
                                    id={`DT_OUT_${dt}`}
                                    className="w-2 h-2 rounded-none bg-blue-600 border-neutral-800 dark:border-neutral-300 -mr-3.5"
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
export type { IFunctionBlockData };
