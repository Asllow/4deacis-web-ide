"use client";

/**
 * @module @4diac/web/entities/notification/ui/NotificationOverlay
 * @description Painel flutuante de notificações técnicas (ISA-101) e modal global de confirmação.
 */

import { CheckCircle2, AlertTriangle, XCircle, Info, X } from "lucide-react";
import {
    useNotificationStore,
    type NotificationSeverity,
} from "../model/notificationStore";

const SEVERITY_STYLES: Record<
    NotificationSeverity,
    { border: string; indicator: string; iconColor: string; label: string }
> = {
    info: {
        border: "border-neutral-300 dark:border-neutral-700",
        indicator: "bg-blue-600",
        iconColor: "text-blue-600 dark:text-blue-400",
        label: "INFO",
    },
    success: {
        border: "border-neutral-300 dark:border-neutral-700",
        indicator: "bg-emerald-600",
        iconColor: "text-emerald-600 dark:text-emerald-400",
        label: "OK",
    },
    warning: {
        border: "border-amber-500/60 dark:border-amber-600/60",
        indicator: "bg-amber-500",
        iconColor: "text-amber-600 dark:text-amber-400",
        label: "ALERTA",
    },
    error: {
        border: "border-red-500/70 dark:border-red-600/70",
        indicator: "bg-red-600",
        iconColor: "text-red-600 dark:text-red-400",
        label: "FALHA",
    },
};

function SeverityIcon({
    severity,
    className,
}: {
    severity: NotificationSeverity;
    className: string;
}) {
    if (severity === "success") return <CheckCircle2 size={15} className={className} />;
    if (severity === "warning") return <AlertTriangle size={15} className={className} />;
    if (severity === "error") return <XCircle size={15} className={className} />;
    return <Info size={15} className={className} />;
}

/**
 * Componente visual de sobreposição que renderiza os alertas ativos e o modal de confirmação.
 */
export function NotificationOverlay() {
    const items = useNotificationStore((state) => state.items);
    const dismiss = useNotificationStore((state) => state.dismiss);
    const confirmDialog = useNotificationStore((state) => state.confirmDialog);
    const closeConfirm = useNotificationStore((state) => state.closeConfirm);

    return (
        <>
            <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-88 max-w-[calc(100vw-2rem)] pointer-events-none font-sans">
                {items.map((item) => {
                    const st = SEVERITY_STYLES[item.severity];
                    return (
                        <div
                            key={item.id}
                            className={`pointer-events-auto relative flex bg-white dark:bg-neutral-900 border ${st.border} rounded shadow-lg overflow-hidden transition-opacity duration-150`}
                        >
                            <div className={`w-1 shrink-0 ${st.indicator}`} />
                            <div className="flex-1 p-3 flex flex-col gap-1 min-w-0">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <SeverityIcon
                                            severity={item.severity}
                                            className={st.iconColor}
                                        />
                                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                                            [{st.label}]
                                        </span>
                                        <span className="text-xs font-bold text-neutral-900 dark:text-neutral-100 truncate">
                                            {item.title}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <span className="text-[10px] font-mono text-neutral-400">
                                            {item.timestamp}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => dismiss(item.id)}
                                            className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 p-0.5"
                                            aria-label="Fechar notificação"
                                        >
                                            <X size={13} />
                                        </button>
                                    </div>
                                </div>
                                <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed whitespace-pre-line">
                                    {item.message}
                                </p>
                            </div>
                        </div>
                    );
                })}
            </div>

            {confirmDialog && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4 font-sans">
                    <div className="w-full max-w-md bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded shadow-xl overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-neutral-800 dark:text-neutral-200">
                                {confirmDialog.title}
                            </span>
                            <button
                                type="button"
                                onClick={closeConfirm}
                                className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                            >
                                <X size={15} />
                            </button>
                        </div>
                        <div className="p-5 text-xs text-neutral-700 dark:text-neutral-300 leading-relaxed">
                            {confirmDialog.message}
                        </div>
                        <div className="px-5 py-3 bg-neutral-50 dark:bg-neutral-950 border-t border-neutral-200 dark:border-neutral-800 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={closeConfirm}
                                className="px-3 py-1.5 text-xs font-medium rounded border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    const fn = confirmDialog.onConfirm;
                                    closeConfirm();
                                    fn();
                                }}
                                className="px-3 py-1.5 text-xs font-semibold rounded bg-red-600 hover:bg-red-500 text-white transition-colors"
                            >
                                {confirmDialog.confirmLabel || "Confirmar Exclusão"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
