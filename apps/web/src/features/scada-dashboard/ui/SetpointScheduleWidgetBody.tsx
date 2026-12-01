"use client";

/**
 * @module @4diac/web/features/scada-dashboard/ui/SetpointScheduleWidgetBody
 * @description Corpo operacional e configuração do instrumento `Setpoint Variável`,
 * permitindo definir uma sequência de múltiplos setpoints e o intervalo de tempo entre etapas.
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
    ArrowDown,
    ArrowUp,
    Pause,
    Play,
    Plus,
    Repeat,
    SkipForward,
    Square,
    Trash2,
} from "lucide-react";
import type { ISetpointStep, ITelemetryChannel, IWidgetConfig } from "@4diac/shared";
import { useNotificationStore } from "@/entities/notification";
import { sendTelemetryCommand } from "../api/telemetryApi";
import {
    CommandTargetConfigForm,
    INPUT_CLASS,
    LABEL_CLASS,
    NumericField,
    formatCommandDestination,
    getDefaultCommandTarget,
} from "./CommandTargetConfigForm";

export const DEFAULT_SETPOINT_STEPS: ISetpointStep[] = [
    { id: "step_1", value: 20, durationSec: 10 },
    { id: "step_2", value: 60, durationSec: 10 },
    { id: "step_3", value: 40, durationSec: 10 },
];

type ScheduleStatus = "idle" | "running" | "paused" | "completed";

export interface SetpointScheduleWidgetBodyProps {
    widget: IWidgetConfig;
    channel?: ITelemetryChannel;
    isConfigOpen: boolean;
    onUpdate: (updated: IWidgetConfig) => void;
    onCommandSent?: () => void;
}

function formatSecondsCompact(totalSeconds: number): string {
    const safe = Math.max(0, totalSeconds);
    if (safe >= 60) {
        const mins = Math.floor(safe / 60);
        const secs = Math.round(safe % 60);
        return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    if (safe < 10 && Math.abs(safe - Math.round(safe)) > 0.05) {
        return `${safe.toFixed(1)}s`;
    }
    return `${Math.round(safe)}s`;
}

/**
 * Renderiza o instrumento `setpoint_schedule` com lista editável de etapas, perfil visual em degraus
 * e executor temporal baseado no relógio do sistema (`Date.now()`).
 */
export function SetpointScheduleWidgetBody({
    widget,
    channel,
    isConfigOpen,
    onUpdate,
    onCommandSent,
}: SetpointScheduleWidgetBodyProps) {
    const idPrefix = useId();
    const notify = useNotificationStore((state) => state.notify);

    const steps: ISetpointStep[] =
        widget.setpointSteps && widget.setpointSteps.length > 0
            ? widget.setpointSteps
            : DEFAULT_SETPOINT_STEPS;

    const defaultDurationRaw = Number(widget.options?.defaultDurationSec ?? 10);
    const defaultDurationSec =
        Number.isFinite(defaultDurationRaw) && defaultDurationRaw >= 0.5 ? defaultDurationRaw : 10;
    const loop = widget.options?.loop === true;
    const mirrorToBroker = widget.options?.mirrorToBroker !== false;

    const target =
        widget.commandTarget ?? getDefaultCommandTarget("udp", widget.address || "planta/setpoint");

    const [status, setStatus] = useState<ScheduleStatus>("idle");
    const [activeIndex, setActiveIndex] = useState<number>(0);
    const [remainingMs, setRemainingMs] = useState<number>(0);
    const [lastSentInfo, setLastSentInfo] = useState<{
        value: number;
        stepIndex: number;
        time: string;
    } | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const stepsRef = useRef(steps);
    const targetRef = useRef(target);
    const loopRef = useRef(loop);
    const mirrorRef = useRef(mirrorToBroker);
    const addressRef = useRef(widget.address);
    const onCommandSentRef = useRef(onCommandSent);

    const runTokenRef = useRef(0);
    const activeIndexRef = useRef(0);
    const remainingMsRef = useRef(0);
    const stepEndTimeMsRef = useRef(0);
    const intervalIdRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const isTransitioningRef = useRef(false);

    useEffect(() => {
        stepsRef.current = steps;
        targetRef.current = target;
        loopRef.current = loop;
        mirrorRef.current = mirrorToBroker;
        addressRef.current = widget.address;
        onCommandSentRef.current = onCommandSent;
    }, [steps, target, loop, mirrorToBroker, widget.address, onCommandSent]);

    const clearTickTimer = useCallback(() => {
        if (intervalIdRef.current !== null) {
            clearInterval(intervalIdRef.current);
            intervalIdRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => {
            runTokenRef.current += 1;
            clearTickTimer();
        };
    }, [clearTickTimer]);

    const startTickLoop = useCallback(
        (token: number, startStepFn: (nextIdx: number, activeToken: number) => void) => {
            clearTickTimer();
            intervalIdRef.current = setInterval(() => {
                if (runTokenRef.current !== token) {
                    clearTickTimer();
                    return;
                }
                if (isTransitioningRef.current) return;

                const rem = Math.max(0, stepEndTimeMsRef.current - Date.now());
                remainingMsRef.current = rem;
                setRemainingMs(rem);

                if (rem <= 0) {
                    const currentSteps = stepsRef.current;
                    const nextIdx = activeIndexRef.current + 1;
                    if (nextIdx < currentSteps.length) {
                        startStepFn(nextIdx, token);
                    } else if (loopRef.current && currentSteps.length > 0) {
                        startStepFn(0, token);
                    } else {
                        runTokenRef.current += 1;
                        clearTickTimer();
                        setStatus("completed");
                        setRemainingMs(0);
                    }
                }
            }, 100);
        },
        [clearTickTimer]
    );

    const dispatchAndRunStep = useCallback(
        async (index: number, token: number) => {
            const currentSteps = stepsRef.current;
            const step = currentSteps[index];
            if (!step || runTokenRef.current !== token) return;

            isTransitioningRef.current = true;
            activeIndexRef.current = index;
            setActiveIndex(index);

            const durationMs = Math.max(500, step.durationSec * 1000);
            remainingMsRef.current = durationMs;
            setRemainingMs(durationMs);
            setErrorMessage(null);

            try {
                const res = await sendTelemetryCommand({
                    value: step.value,
                    target: targetRef.current,
                    mirrorToBroker: mirrorRef.current,
                    mirrorAddress: addressRef.current.trim() || undefined,
                });

                if (runTokenRef.current !== token) return;

                setLastSentInfo({
                    value: res.value,
                    stepIndex: index,
                    time: new Date(res.sentAt).toLocaleTimeString("pt-BR"),
                });
                onCommandSentRef.current?.();

                stepEndTimeMsRef.current = Date.now() + durationMs;
                startTickLoop(token, (nextIdx, activeToken) => {
                    void dispatchAndRunStep(nextIdx, activeToken);
                });
            } catch (err) {
                if (runTokenRef.current !== token) return;
                const msg = err instanceof Error ? err.message : "Falha ao enviar setpoint.";
                runTokenRef.current += 1;
                clearTickTimer();
                setStatus("paused");
                setErrorMessage(msg);
                notify("Falha no Envio de Setpoint", msg, "error");
            } finally {
                isTransitioningRef.current = false;
            }
        },
        [clearTickTimer, notify, startTickLoop]
    );

    const handleStart = () => {
        if (steps.length === 0) return;
        const token = ++runTokenRef.current;
        setStatus("running");
        void dispatchAndRunStep(0, token);
    };

    const handlePause = () => {
        runTokenRef.current += 1;
        clearTickTimer();
        const rem = Math.max(0, stepEndTimeMsRef.current - Date.now());
        remainingMsRef.current = rem;
        setRemainingMs(rem);
        setStatus("paused");
    };

    const handleResume = () => {
        const currentSteps = stepsRef.current;
        if (currentSteps.length === 0) return;
        const safeIdx = Math.min(activeIndexRef.current, currentSteps.length - 1);
        const fallbackMs = Math.max(500, currentSteps[safeIdx].durationSec * 1000);
        const resumeMs = remainingMsRef.current > 50 ? remainingMsRef.current : fallbackMs;

        const token = ++runTokenRef.current;
        activeIndexRef.current = safeIdx;
        setActiveIndex(safeIdx);
        setErrorMessage(null);
        setStatus("running");
        stepEndTimeMsRef.current = Date.now() + resumeMs;

        startTickLoop(token, (nextIdx, activeToken) => {
            void dispatchAndRunStep(nextIdx, activeToken);
        });
    };

    const handleSkipNext = () => {
        const currentSteps = stepsRef.current;
        if (currentSteps.length === 0) return;
        const nextIdx = activeIndexRef.current + 1;

        if (nextIdx >= currentSteps.length && !loopRef.current) {
            runTokenRef.current += 1;
            clearTickTimer();
            setStatus("completed");
            setRemainingMs(0);
            return;
        }

        const resolvedIdx = nextIdx < currentSteps.length ? nextIdx : 0;
        if (status === "running") {
            const token = ++runTokenRef.current;
            void dispatchAndRunStep(resolvedIdx, token);
        } else {
            activeIndexRef.current = resolvedIdx;
            setActiveIndex(resolvedIdx);
            const nextMs = Math.max(500, currentSteps[resolvedIdx].durationSec * 1000);
            remainingMsRef.current = nextMs;
            setRemainingMs(nextMs);
        }
    };

    const handleStop = () => {
        runTokenRef.current += 1;
        clearTickTimer();
        isTransitioningRef.current = false;
        activeIndexRef.current = 0;
        remainingMsRef.current = 0;
        setActiveIndex(0);
        setRemainingMs(0);
        setStatus("idle");
        setErrorMessage(null);
    };

    const updateOptions = (patch: Record<string, string | number | boolean>) => {
        onUpdate({
            ...widget,
            options: {
                ...widget.options,
                ...patch,
            },
        });
    };

    const updateSteps = (nextSteps: ISetpointStep[]) => {
        onUpdate({
            ...widget,
            setpointSteps: nextSteps,
        });
    };

    const handleAddStep = () => {
        const lastVal = steps[steps.length - 1]?.value ?? 0;
        const nextStep: ISetpointStep = {
            id: `step_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            value: lastVal,
            durationSec: defaultDurationSec,
        };
        updateSteps([...steps, nextStep]);
    };

    const handleRemoveStep = (idx: number) => {
        if (steps.length <= 1) return;
        const next = steps.filter((_, i) => i !== idx);
        updateSteps(next);
        if (activeIndex >= next.length) {
            const clampedIdx = Math.max(0, next.length - 1);
            activeIndexRef.current = clampedIdx;
            setActiveIndex(clampedIdx);
        }
    };

    const handleMoveStep = (idx: number, direction: -1 | 1) => {
        const targetIdx = idx + direction;
        if (targetIdx < 0 || targetIdx >= steps.length) return;
        const copy = [...steps];
        const [item] = copy.splice(idx, 1);
        copy.splice(targetIdx, 0, item);
        updateSteps(copy);
    };

    const handleApplyUniformInterval = () => {
        updateSteps(steps.map((s) => ({ ...s, durationSec: defaultDurationSec })));
    };

    if (isConfigOpen) {
        const loopCheckId = `${idPrefix}-cfg-loop`;

        return (
            <CommandTargetConfigForm
                widget={widget}
                onUpdate={onUpdate}
                sectionTitle="Temporização e Exibição"
            >
                <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-cfg-interval`} className={LABEL_CLASS}>
                            Intervalo padrão (s)
                        </label>
                        <NumericField
                            id={`${idPrefix}-cfg-interval`}
                            name="defaultDurationSec"
                            value={defaultDurationSec}
                            fallback={10}
                            min={0.5}
                            step="any"
                            onCommit={(nextVal) => updateOptions({ defaultDurationSec: nextVal })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-cfg-unit`} className={LABEL_CLASS}>
                            Unidade
                        </label>
                        <input
                            id={`${idPrefix}-cfg-unit`}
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
                    htmlFor={loopCheckId}
                    className="flex items-center gap-2 text-[11px] text-neutral-700 dark:text-neutral-300 cursor-pointer"
                >
                    <input
                        id={loopCheckId}
                        type="checkbox"
                        checked={loop}
                        onChange={(e) => updateOptions({ loop: e.target.checked })}
                        className="accent-blue-600 dark:accent-blue-400"
                    />
                    Repetir sequência em loop contínuo
                </label>
            </CommandTargetConfigForm>
        );
    }

    const totalDurationSec = steps.reduce((acc, s) => acc + s.durationSec, 0);
    const isRunning = status === "running";
    const isPaused = status === "paused";
    const isActiveRun = isRunning || isPaused;

    // Cálculos do perfil em degraus (SVG)
    const svgW = 360;
    const svgH = 42;
    const padX = 4;
    const padY = 5;
    const values = steps.map((s) => s.value);
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const valRange = maxV - minV === 0 ? 1 : maxV - minV;
    const safeTotalDur = totalDurationSec > 0 ? totalDurationSec : 1;

    let accTime = 0;
    const stepSegments = steps.map((s, idx) => {
        const x1 = padX + (accTime / safeTotalDur) * (svgW - padX * 2);
        accTime += s.durationSec;
        const x2 = padX + (accTime / safeTotalDur) * (svgW - padX * 2);
        const y =
            maxV === minV
                ? svgH / 2
                : svgH - padY - ((s.value - minV) / valRange) * (svgH - padY * 2);
        return { idx, x1, x2, y, durationSec: s.durationSec };
    });

    const staircasePoints = stepSegments
        .flatMap((seg) => [`${seg.x1},${seg.y}`, `${seg.x2},${seg.y}`])
        .join(" ");

    const activeSeg = stepSegments[activeIndex];
    let playheadX: number | null = null;
    if (isActiveRun && activeSeg) {
        const totalStepMs = Math.max(500, activeSeg.durationSec * 1000);
        const elapsedRatio = Math.min(1, Math.max(0, 1 - remainingMs / totalStepMs));
        playheadX = activeSeg.x1 + elapsedRatio * (activeSeg.x2 - activeSeg.x1);
    }

    return (
        <div className="flex flex-col flex-1 min-h-0 justify-between gap-2">
            {/* Barra de controle de execução */}
            <div className="flex items-center justify-between gap-1.5 shrink-0 flex-wrap">
                <div className="flex items-center gap-1">
                    {isRunning ? (
                        <button
                            type="button"
                            onClick={handlePause}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                            <Pause size={11} />
                            Pausar
                        </button>
                    ) : isPaused ? (
                        <button
                            type="button"
                            onClick={handleResume}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                            <Play size={11} />
                            Retomar
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={handleStart}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                            <Play size={11} />
                            Iniciar
                        </button>
                    )}

                    {isActiveRun && (
                        <>
                            <button
                                type="button"
                                onClick={handleSkipNext}
                                title="Avançar para a próxima etapa"
                                aria-label="Próxima etapa"
                                className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                            >
                                <SkipForward size={12} />
                            </button>
                            <button
                                type="button"
                                onClick={handleStop}
                                title="Parar sequência"
                                aria-label="Parar sequência"
                                className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-red-50 hover:text-red-600 dark:bg-neutral-900 dark:hover:bg-red-950/40 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                            >
                                <Square size={12} />
                            </button>
                        </>
                    )}

                    <button
                        type="button"
                        onClick={() => updateOptions({ loop: !loop })}
                        aria-pressed={loop}
                        title={loop ? "Loop ativado" : "Ativar repetição em loop"}
                        className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
                            loop
                                ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800"
                                : "bg-[#f8f9fa] text-neutral-500 border-neutral-200 dark:bg-neutral-900 dark:text-neutral-400 dark:border-neutral-800"
                        }`}
                    >
                        <Repeat size={11} />
                        Loop
                    </button>
                </div>

                <span
                    className={`text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-full border ${
                        isRunning
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                            : isPaused
                              ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                              : status === "completed"
                                ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                                : "bg-[#f8f9fa] text-neutral-500 border-neutral-200 dark:bg-neutral-900 dark:text-neutral-400 dark:border-neutral-800"
                    }`}
                >
                    {isActiveRun
                        ? `Etapa ${activeIndex + 1}/${steps.length} · ${formatSecondsCompact(remainingMs / 1000)}`
                        : status === "completed"
                          ? `Concluído (${steps.length} etapas)`
                          : `${steps.length} etapas · ${formatSecondsCompact(totalDurationSec)}`}
                </span>
            </div>

            {/* Prévia SVG do perfil em degraus */}
            <div className="w-full h-11 shrink-0 rounded-lg border border-neutral-200/70 dark:border-neutral-800/80 bg-[#f8f9fa] dark:bg-neutral-950/90 overflow-hidden px-1">
                <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    preserveAspectRatio="none"
                    className="w-full h-full"
                >
                    {isActiveRun && activeSeg && (
                        <rect
                            x={activeSeg.x1}
                            y={0}
                            width={Math.max(2, activeSeg.x2 - activeSeg.x1)}
                            height={svgH}
                            fill="#2563eb"
                            fillOpacity="0.12"
                        />
                    )}
                    <polyline
                        fill="none"
                        stroke="currentColor"
                        className="text-neutral-400 dark:text-neutral-600"
                        strokeWidth="1.8"
                        strokeLinejoin="round"
                        points={staircasePoints}
                    />
                    {isActiveRun && activeSeg && (
                        <line
                            x1={activeSeg.x1}
                            y1={activeSeg.y}
                            x2={activeSeg.x2}
                            y2={activeSeg.y}
                            stroke="#2563eb"
                            strokeWidth="2.6"
                        />
                    )}
                    {playheadX !== null && (
                        <line
                            x1={playheadX}
                            y1={0}
                            x2={playheadX}
                            y2={svgH}
                            stroke="#f59e0b"
                            strokeWidth="1.5"
                            strokeDasharray="2 2"
                        />
                    )}
                </svg>
            </div>

            {/* Atalho de tempo uniforme entre etapas */}
            <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/70 dark:border-neutral-800/80 shrink-0 text-[10px]">
                <label
                    htmlFor={`${idPrefix}-uniform-interval`}
                    className="text-neutral-600 dark:text-neutral-400 font-medium whitespace-nowrap"
                >
                    Tempo padrão (s)
                </label>
                <div className="flex items-center gap-1.5">
                    <div className="w-16">
                        <NumericField
                            id={`${idPrefix}-uniform-interval`}
                            name="uniformInterval"
                            value={defaultDurationSec}
                            fallback={10}
                            min={0.5}
                            step="any"
                            disabled={isRunning}
                            onCommit={(nextVal) => updateOptions({ defaultDurationSec: nextVal })}
                        />
                    </div>
                    <button
                        type="button"
                        disabled={isRunning}
                        onClick={handleApplyUniformInterval}
                        className="px-2 py-1 rounded-md border border-neutral-200 dark:border-neutral-700 bg-white hover:bg-neutral-100 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                        Aplicar a todas
                    </button>
                </div>
            </div>

            {/* Lista editável de etapas */}
            <div className="flex-1 min-h-0 overflow-y-auto border border-neutral-200/80 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950/80 p-1.5 flex flex-col gap-1">
                {steps.map((step, idx) => {
                    const isCurrent = isActiveRun && idx === activeIndex;
                    const stepTotalMs = Math.max(500, step.durationSec * 1000);
                    const stepPct = isCurrent
                        ? Math.min(100, Math.max(0, ((stepTotalMs - remainingMs) / stepTotalMs) * 100))
                        : 0;

                    return (
                        <div
                            key={step.id}
                            className={`relative flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] overflow-hidden ${
                                isCurrent
                                    ? "bg-blue-50/70 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800"
                                    : "bg-white dark:bg-neutral-900/90 border-neutral-200/80 dark:border-neutral-800"
                            }`}
                        >
                            {isCurrent && (
                                <div
                                    style={{ width: `${stepPct}%` }}
                                    className="absolute bottom-0 left-0 h-0.5 bg-blue-600 dark:bg-blue-400 transition-[width] duration-100 pointer-events-none"
                                />
                            )}
                            <span
                                className={`w-6 font-mono text-[10px] font-bold shrink-0 ${
                                    isCurrent
                                        ? "text-blue-700 dark:text-blue-300"
                                        : "text-neutral-400"
                                }`}
                            >
                                #{idx + 1}
                            </span>

                            <div className="flex-1 min-w-0 flex items-center gap-1">
                                <NumericField
                                    id={`${idPrefix}-step-val-${step.id}`}
                                    name={`step-val-${idx}`}
                                    ariaLabel={`Valor do setpoint da etapa ${idx + 1}`}
                                    value={step.value}
                                    fallback={0}
                                    step="any"
                                    disabled={isRunning}
                                    onCommit={(nextVal) =>
                                        updateSteps(
                                            steps.map((item, i) =>
                                                i === idx ? { ...item, value: nextVal } : item
                                            )
                                        )
                                    }
                                />
                                {widget.unit && (
                                    <span className="text-[9px] font-mono text-neutral-400 shrink-0">
                                        {widget.unit}
                                    </span>
                                )}
                            </div>

                            <div className="w-20 shrink-0 flex items-center gap-1">
                                <NumericField
                                    id={`${idPrefix}-step-dur-${step.id}`}
                                    name={`step-dur-${idx}`}
                                    ariaLabel={`Duração em segundos da etapa ${idx + 1}`}
                                    value={step.durationSec}
                                    fallback={defaultDurationSec}
                                    min={0.5}
                                    step="any"
                                    disabled={isRunning}
                                    onCommit={(nextDur) =>
                                        updateSteps(
                                            steps.map((item, i) =>
                                                i === idx ? { ...item, durationSec: nextDur } : item
                                            )
                                        )
                                    }
                                />
                                <span className="text-[10px] font-mono text-neutral-400 shrink-0">
                                    s
                                </span>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                    type="button"
                                    disabled={isRunning || idx === 0}
                                    onClick={() => handleMoveStep(idx, -1)}
                                    aria-label={`Mover etapa ${idx + 1} para cima`}
                                    className="p-1 rounded text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                >
                                    <ArrowUp size={11} />
                                </button>
                                <button
                                    type="button"
                                    disabled={isRunning || idx === steps.length - 1}
                                    onClick={() => handleMoveStep(idx, 1)}
                                    aria-label={`Mover etapa ${idx + 1} para baixo`}
                                    className="p-1 rounded text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                >
                                    <ArrowDown size={11} />
                                </button>
                                <button
                                    type="button"
                                    disabled={isRunning || steps.length <= 1}
                                    onClick={() => handleRemoveStep(idx)}
                                    aria-label={`Remover etapa ${idx + 1}`}
                                    className="p-1 rounded text-neutral-400 hover:text-red-600 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                                >
                                    <Trash2 size={11} />
                                </button>
                            </div>
                        </div>
                    );
                })}

                <button
                    type="button"
                    disabled={isRunning}
                    onClick={handleAddStep}
                    className="mt-0.5 flex items-center justify-center gap-1 py-1 rounded-md border border-dashed border-neutral-300 dark:border-neutral-700 text-[10px] font-semibold text-neutral-600 dark:text-neutral-300 hover:border-neutral-500 hover:bg-white dark:hover:bg-neutral-900 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                    <Plus size={11} />
                    Adicionar etapa
                </button>
            </div>

            {/* Rodapé de status */}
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
                        Etapa #{lastSentInfo.stepIndex + 1}: {lastSentInfo.value} ·{" "}
                        {lastSentInfo.time}
                    </span>
                ) : channel?.lastValue !== undefined && channel?.lastValue !== null ? (
                    <span className="font-mono tabular-nums text-neutral-400 shrink-0">
                        Atual: {String(channel.lastValue)}
                    </span>
                ) : (
                    <span className="font-mono text-neutral-400 shrink-0">Pronto para iniciar</span>
                )}
            </div>
        </div>
    );
}
