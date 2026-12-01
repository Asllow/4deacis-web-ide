"use client";

/**
 * @module @4diac/web/features/scada-dashboard/ui/SetpointWidgetBody
 * @description Corpo operacional e painel de configuração por protocolo do instrumento `Controle de Setpoint`.
 */

import { useId, useState, type FormEvent } from "react";
import { Minus, Plus, Send } from "lucide-react";
import type { ITelemetryChannel, IWidgetConfig } from "@4diac/shared";
import { useNotificationStore } from "@/entities/notification";
import { sendTelemetryCommand } from "../api/telemetryApi";
import {
    CommandTargetConfigForm,
    INPUT_CLASS,
    LABEL_CLASS,
    NumericField,
    formatCommandBadge,
    formatCommandDestination,
    getDefaultCommandTarget,
} from "./CommandTargetConfigForm";

export { formatCommandBadge, formatCommandDestination, getDefaultCommandTarget };

export interface SetpointWidgetBodyProps {
    widget: IWidgetConfig;
    channel?: ITelemetryChannel;
    isConfigOpen: boolean;
    onUpdate: (updated: IWidgetConfig) => void;
    onCommandSent?: () => void;
}

/**
 * Renderiza o corpo do widget `setpoint_control` alternando entre operação direta e configuração.
 */
export function SetpointWidgetBody({
    widget,
    channel,
    isConfigOpen,
    onUpdate,
    onCommandSent,
}: SetpointWidgetBodyProps) {
    const idPrefix = useId();
    const notify = useNotificationStore((state) => state.notify);

    const minRaw = Number(widget.options?.min ?? 0);
    const maxRaw = Number(widget.options?.max ?? 100);
    const min = Number.isFinite(minRaw) ? minRaw : 0;
    const max = Number.isFinite(maxRaw) ? maxRaw : 100;
    const stepRaw = Number(widget.options?.step ?? 1);
    const step = Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : 1;
    const showSlider = widget.options?.showSlider !== false;
    const mirrorToBroker = widget.options?.mirrorToBroker !== false;

    const target =
        widget.commandTarget ?? getDefaultCommandTarget("udp", widget.address || "planta/setpoint");

    const [inputValue, setInputValue] = useState<string>(() => {
        if (typeof channel?.lastValue === "number" && Number.isFinite(channel.lastValue)) {
            return String(channel.lastValue);
        }
        return String(min);
    });
    const [isSending, setIsSending] = useState(false);
    const [lastSentInfo, setLastSentInfo] = useState<{ value: number; time: string } | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const parsedInput = Number(inputValue);
    const safeNumeric = Number.isFinite(parsedInput) ? parsedInput : min;
    const clampedSlider = Math.min(Math.max(safeNumeric, min), max);
    const span = max - min;
    const progressPct = span > 0 ? ((clampedSlider - min) / span) * 100 : 0;

    const updateOptions = (patch: Record<string, string | number | boolean>) => {
        onUpdate({
            ...widget,
            options: {
                ...widget.options,
                ...patch,
            },
        });
    };

    const handleStepAdjust = (direction: -1 | 1) => {
        const next = Number((safeNumeric + direction * step).toFixed(6));
        const clamped = span > 0 ? Math.min(Math.max(next, min), max) : next;
        setInputValue(String(clamped));
        setErrorMessage(null);
    };

    const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const numericVal = Number(inputValue);
        if (inputValue.trim() === "" || !Number.isFinite(numericVal)) {
            setErrorMessage("Informe um valor numérico válido.");
            return;
        }

        setIsSending(true);
        setErrorMessage(null);
        try {
            const res = await sendTelemetryCommand({
                value: numericVal,
                target,
                mirrorToBroker,
                mirrorAddress: widget.address.trim() || undefined,
            });
            setLastSentInfo({
                value: res.value,
                time: new Date(res.sentAt).toLocaleTimeString("pt-BR"),
            });
            onCommandSent?.();
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Falha ao enviar comando.";
            setErrorMessage(msg);
            notify("Falha no Envio de Comando", msg, "error");
        } finally {
            setIsSending(false);
        }
    };

    if (isConfigOpen) {
        const sliderCheckId = `${idPrefix}-show-slider`;

        return (
            <CommandTargetConfigForm widget={widget} onUpdate={onUpdate} sectionTitle="Faixa e Exibição">
                <div className="grid grid-cols-4 gap-1.5">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-opt-min`} className={LABEL_CLASS}>
                            Mín
                        </label>
                        <NumericField
                            id={`${idPrefix}-opt-min`}
                            name="min"
                            value={min}
                            fallback={0}
                            step="any"
                            onCommit={(nextMin) => updateOptions({ min: nextMin })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-opt-max`} className={LABEL_CLASS}>
                            Máx
                        </label>
                        <NumericField
                            id={`${idPrefix}-opt-max`}
                            name="max"
                            value={max}
                            fallback={100}
                            step="any"
                            onCommit={(nextMax) => updateOptions({ max: nextMax })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-opt-step`} className={LABEL_CLASS}>
                            Step
                        </label>
                        <NumericField
                            id={`${idPrefix}-opt-step`}
                            name="step"
                            value={step}
                            fallback={1}
                            min={0.0001}
                            step="any"
                            onCommit={(nextStep) => updateOptions({ step: nextStep })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-opt-unit`} className={LABEL_CLASS}>
                            Unid
                        </label>
                        <input
                            id={`${idPrefix}-opt-unit`}
                            name="unit"
                            type="text"
                            value={widget.unit || ""}
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={(e) => onUpdate({ ...widget, unit: e.target.value })}
                            className={INPUT_CLASS}
                        />
                    </div>
                </div>

                <label
                    htmlFor={sliderCheckId}
                    className="flex items-center gap-2 text-[11px] text-neutral-700 dark:text-neutral-300 cursor-pointer"
                >
                    <input
                        id={sliderCheckId}
                        type="checkbox"
                        checked={showSlider}
                        onChange={(e) => updateOptions({ showSlider: e.target.checked })}
                        className="accent-blue-600 dark:accent-blue-400"
                    />
                    Exibir controle deslizante (Slider)
                </label>
            </CommandTargetConfigForm>
        );
    }

    const setpointInputId = `${idPrefix}-setpoint-val`;
    const setpointSliderId = `${idPrefix}-setpoint-slider`;

    return (
        <form onSubmit={handleSubmit} className="flex flex-col justify-between flex-1 min-h-0 gap-2">
            <div className="flex flex-col gap-2 my-auto">
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => handleStepAdjust(-1)}
                        aria-label="Diminuir setpoint"
                        className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                    >
                        <Minus size={13} />
                    </button>

                    <div className="relative flex-1 min-w-0 flex items-center border border-neutral-200 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950 px-2.5 py-1.5 focus-within:border-blue-600 dark:focus-within:border-blue-400">
                        <label htmlFor={setpointInputId} className="sr-only">
                            Valor de Setpoint
                        </label>
                        <input
                            id={setpointInputId}
                            name="setpoint"
                            type="number"
                            step="any"
                            value={inputValue}
                            onChange={(e) => {
                                setInputValue(e.target.value);
                                if (errorMessage) setErrorMessage(null);
                            }}
                            className="w-full min-w-0 bg-transparent text-base font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50 focus:outline-none"
                        />
                        {widget.unit && (
                            <span className="text-[11px] font-mono font-semibold text-neutral-500 dark:text-neutral-400 ml-1.5 shrink-0">
                                {widget.unit}
                            </span>
                        )}
                    </div>

                    <button
                        type="button"
                        onClick={() => handleStepAdjust(1)}
                        aria-label="Aumentar setpoint"
                        className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                    >
                        <Plus size={13} />
                    </button>

                    <button
                        type="submit"
                        disabled={isSending}
                        className="flex items-center gap-1 px-3 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                    >
                        <Send size={12} />
                        {isSending ? "Enviando..." : "Enviar"}
                    </button>
                </div>

                {showSlider && (
                    <div className="flex flex-col gap-1 px-0.5">
                        <label htmlFor={setpointSliderId} className="sr-only">
                            Ajuste deslizante de setpoint
                        </label>
                        <input
                            id={setpointSliderId}
                            type="range"
                            min={min}
                            max={max}
                            step={step}
                            value={clampedSlider}
                            onChange={(e) => {
                                setInputValue(e.target.value);
                                if (errorMessage) setErrorMessage(null);
                            }}
                            style={{ ["--range-progress" as string]: `${progressPct}%` }}
                            className="scada-range w-full cursor-pointer"
                        />
                        <div className="flex justify-between text-[10px] font-mono tabular-nums text-neutral-400">
                            <span>{min}</span>
                            <span>{max}</span>
                        </div>
                    </div>
                )}
            </div>

            <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-between gap-2 text-[10px] pt-1.5 border-t border-neutral-100 dark:border-neutral-800/80 shrink-0"
            >
                <span className="font-mono text-neutral-500 dark:text-neutral-400 truncate">
                    {formatCommandDestination(target)}
                </span>
                {errorMessage ? (
                    <span className="font-mono text-red-600 dark:text-red-400 truncate">
                        {errorMessage}
                    </span>
                ) : lastSentInfo ? (
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                        Enviado: {lastSentInfo.value} · {lastSentInfo.time}
                    </span>
                ) : channel?.lastValue !== undefined && channel?.lastValue !== null ? (
                    <span className="font-mono tabular-nums text-neutral-400 shrink-0">
                        Atual: {String(channel.lastValue)}
                    </span>
                ) : (
                    <span className="font-mono text-neutral-400 shrink-0">Pronto para envio</span>
                )}
            </div>
        </form>
    );
}
