"use client";

/**
 * @module @4diac/web/features/device-discovery/ui/SystemModelSidebar
 * @description Painel lateral esquerdo de descoberta e seleção de controladores ESP32 via mDNS.
 */

import { AlertTriangle } from "lucide-react";
import { useDeviceScanner } from "../model/useDeviceScanner";

export interface ISystemModelSidebarProps {
    selectedIp: string | null;
    onSelectIp: (ip: string | null) => void;
}

/**
 * Barra lateral que lista os controladores físicos descobertos via mDNS e permite selecioná-los
 * para alocação de blocos funcionais.
 */
export function SystemModelSidebar({ selectedIp, onSelectIp }: ISystemModelSidebarProps) {
    const { displayList, rebootingDevices, handleProvision } = useDeviceScanner(
        selectedIp,
        onSelectIp
    );

    const handleSelectDevice = (ip: string) => {
        onSelectIp(selectedIp === ip ? null : ip);
    };

    return (
        <aside className="w-68 bg-white dark:bg-[#111317] border-r border-neutral-200/90 dark:border-neutral-800/90 flex flex-col transition-colors duration-150 shrink-0">
            <header className="h-12 px-4 border-b border-neutral-200/80 dark:border-neutral-800/80 flex justify-between items-center bg-white dark:bg-[#111317] shrink-0">
                <h2 className="font-semibold text-xs tracking-tight text-neutral-800 dark:text-neutral-200">
                    Controladores (mDNS)
                </h2>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                    {displayList.length}
                </span>
            </header>

            <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-2.5">
                {displayList.length === 0 && (
                    <div className="p-5 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl text-center">
                        <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                            Varrendo rede local...
                        </p>
                    </div>
                )}

                {displayList.map((dev) => {
                    const isRebooting = rebootingDevices.has(dev.mac);
                    const isSelected = selectedIp === dev.ip;

                    return (
                        <div
                            key={dev.mac}
                            onClick={() =>
                                !isRebooting &&
                                !dev.hasConflict &&
                                !dev.isNew &&
                                handleSelectDevice(dev.ip)
                            }
                            className={`flex flex-col p-3.5 rounded-xl border text-xs transition-colors duration-150 ${
                                isRebooting
                                    ? "border-amber-500 bg-[#f8f9fa] dark:bg-neutral-900 opacity-75 cursor-wait"
                                    : isSelected
                                      ? "border-neutral-900 dark:border-neutral-200 bg-neutral-50 dark:bg-neutral-800/90 ring-1 ring-neutral-900/15 dark:ring-neutral-200/20 cursor-pointer"
                                      : "border-neutral-200/90 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-900/60 hover:border-neutral-400 dark:hover:border-neutral-600 cursor-pointer"
                            }`}
                        >
                            <div className="flex justify-between items-start mb-2">
                                <span className="font-semibold font-mono text-neutral-900 dark:text-neutral-100">
                                    {dev.name}
                                </span>
                                <span className="text-[10px] font-mono bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 px-1.5 py-0.5 rounded-md text-neutral-600 dark:text-neutral-300 uppercase">
                                    {dev.board}
                                </span>
                            </div>

                            <div className="text-neutral-500 dark:text-neutral-400 font-mono text-[10px] mb-2.5 flex flex-col gap-0.5 tabular-nums">
                                <span>IP: {isRebooting ? "---" : dev.ip}</span>
                                <span>MAC: {dev.mac}</span>
                            </div>

                            <div className="pt-2 border-t border-neutral-200/80 dark:border-neutral-800">
                                {isRebooting ? (
                                    <span className="text-amber-600 dark:text-amber-400 font-mono font-medium text-[10px] flex items-center gap-1.5">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                                        {dev.isNew
                                            ? "Provisionando ID..."
                                            : "Sincronizando Hostname..."}
                                    </span>
                                ) : dev.hasConflict ? (
                                    <div className="flex flex-col gap-2">
                                        <div className="flex flex-col gap-0.5 text-[10px] font-mono text-amber-700 dark:text-amber-400 bg-amber-50/60 dark:bg-amber-950/30 p-2 rounded-lg border border-amber-300 dark:border-amber-800">
                                            <span className="font-bold flex items-center gap-1">
                                                <AlertTriangle size={11} />
                                                Divergência de ID
                                            </span>
                                            <span className="truncate">
                                                Remoto: {dev.actualName}
                                            </span>
                                            <span className="truncate">Registro: {dev.name}</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleProvision(dev);
                                            }}
                                            className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold py-1.5 rounded-lg text-[11px] transition-colors"
                                        >
                                            Sincronizar Identificador
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex justify-between items-center font-mono text-[10px]">
                                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                                            ONLINE
                                        </span>
                                        {isSelected && (
                                            <span className="text-neutral-900 dark:text-neutral-100 font-bold uppercase">
                                                Ativo
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </aside>
    );
}
