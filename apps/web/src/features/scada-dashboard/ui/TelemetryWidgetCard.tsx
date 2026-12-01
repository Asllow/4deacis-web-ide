"use client";

/**
 * @module @4diac/web/features/scada-dashboard/ui/TelemetryWidgetCard
 * @description Card de instrumento supervisório SCADA com suporte a visualização em tempo real,
 * controle de setpoints (`setpoint_control`, `setpoint_schedule`), redimensionamento em 8 direções
 * e exportação CSV completa do banco de dados.
 */

import { useState, useEffect, type MouseEvent as ReactMouseEvent } from "react";
import {
    Database,
    Trash2,
    Download,
    GripVertical,
    Hash,
    Activity,
    Gauge,
    Power,
    Table,
    SlidersHorizontal,
    ListOrdered,
    Settings,
} from "lucide-react";
import type {
    ITelemetryChannel,
    ITelemetryPoint,
    IWidgetConfig,
    ResizeDirection,
    WidgetType,
} from "@4diac/shared";
import { useNotificationStore } from "@/entities/notification";
import { fetchAllChannelHistory, fetchChannelHistoryWithMeta } from "../api/telemetryApi";
import {
    SetpointWidgetBody,
    formatCommandBadge,
    getDefaultCommandTarget,
} from "./SetpointWidgetBody";
import { SetpointScheduleWidgetBody } from "./SetpointScheduleWidgetBody";

export interface TelemetryWidgetCardProps {
    widget: IWidgetConfig;
    style: React.CSSProperties;
    isInteracting?: boolean;
    channel?: ITelemetryChannel;
    allAddresses: string[];
    onUpdate: (updated: IWidgetConfig) => void;
    onDelete: (id: string) => void;
    onTogglePersist: (address: string, nextState: boolean) => void;
    onCommandSent?: () => void;
    onStartMove: (id: string, e: ReactMouseEvent) => void;
    onStartResize: (id: string, dir: ResizeDirection, e: ReactMouseEvent) => void;
}

function getWidgetTypeIcon(type: WidgetType) {
    if (type === "value_card")
        return <Hash size={13} className="text-neutral-500 dark:text-neutral-400" />;
    if (type === "line_chart")
        return <Activity size={13} className="text-neutral-500 dark:text-neutral-400" />;
    if (type === "gauge")
        return <Gauge size={13} className="text-neutral-500 dark:text-neutral-400" />;
    if (type === "status_led")
        return <Power size={13} className="text-neutral-500 dark:text-neutral-400" />;
    if (type === "setpoint_control")
        return <SlidersHorizontal size={13} className="text-amber-600 dark:text-amber-400" />;
    if (type === "setpoint_schedule")
        return <ListOrdered size={13} className="text-amber-600 dark:text-amber-400" />;
    return <Table size={13} className="text-neutral-500 dark:text-neutral-400" />;
}

function escapeCsvCell(raw: string): string {
    if (/[",\n\r]/.test(raw)) {
        return `"${raw.replace(/"/g, '""')}"`;
    }
    return raw;
}

/**
 * Renderiza um instrumento individual na grade supervisória IHM.
 */
export function TelemetryWidgetCard({
    widget,
    style,
    isInteracting,
    channel,
    allAddresses,
    onUpdate,
    onDelete,
    onTogglePersist,
    onCommandSent,
    onStartMove,
    onStartResize,
}: TelemetryWidgetCardProps) {
    const [points, setPoints] = useState<{ t: string; v: number }[]>([]);
    const [historyRows, setHistoryRows] = useState<ITelemetryPoint[]>([]);
    const [totalHistoryCount, setTotalHistoryCount] = useState<number | null>(null);
    const [isExporting, setIsExporting] = useState(false);
    const [isConfigOpen, setIsConfigOpen] = useState(false);
    const notify = useNotificationStore((state) => state.notify);

    const isSetpointControl = widget.type === "setpoint_control";
    const isSetpointSchedule = widget.type === "setpoint_schedule";
    const isCommandWidget = isSetpointControl || isSetpointSchedule;
    const commandTarget =
        widget.commandTarget ?? getDefaultCommandTarget("udp", widget.address);

    const rawVal = channel?.lastValue;
    const numericVal = typeof rawVal === "number" ? rawVal : Number(rawVal);
    const hasNumeric = rawVal !== null && rawVal !== undefined && !Number.isNaN(numericVal);

    const isPersisting = channel?.persistHistory ?? widget.persistHistory ?? false;

    useEffect(() => {
        if (!widget.address) return;
        if (widget.type !== "line_chart" && widget.type !== "history_table") return;

        let active = true;

        const loadHistory = async () => {
            try {
                const { history: hist, totalCount } = await fetchChannelHistoryWithMeta(
                    widget.address,
                    { limit: 40 }
                );
                if (!active) return;
                setHistoryRows(hist);
                setTotalHistoryCount(totalCount);

                if (hist.length > 0) {
                    const mapped = hist
                        .map((p) => ({
                            t: p.timestamp,
                            v: typeof p.value === "number" ? p.value : Number(p.value),
                        }))
                        .filter((p) => !Number.isNaN(p.v));
                    if (mapped.length > 0) {
                        setPoints(mapped);
                    }
                }
            } catch {
                // Ignora falhas de rede temporárias
            }
        };

        loadHistory();
        const timer = setInterval(loadHistory, 2500);
        return () => {
            active = false;
            clearInterval(timer);
        };
    }, [widget.address, widget.type]);

    useEffect(() => {
        if (widget.type !== "line_chart" || !hasNumeric || !channel?.updatedAt) return;

        const timer = setTimeout(() => {
            setPoints((prev) => {
                if (prev.length > 0 && prev[prev.length - 1].t === channel.updatedAt) {
                    return prev;
                }
                return [...prev.slice(-39), { t: channel.updatedAt, v: numericVal }];
            });
        }, 0);

        return () => clearTimeout(timer);
    }, [widget.type, hasNumeric, numericVal, channel?.updatedAt]);

    const handleExportCsv = async () => {
        if (isExporting) return;

        setIsExporting(true);
        try {
            let dbRows: ITelemetryPoint[] = [];
            if (widget.address) {
                dbRows = await fetchAllChannelHistory(widget.address);
            }

            const rows =
                dbRows.length > 0
                    ? dbRows
                    : historyRows.length > 0
                      ? historyRows
                      : points.map((p) => ({
                            address: widget.address,
                            value: p.v,
                            protocol: channel?.protocol || "http",
                            timestamp: p.t,
                        }));

            if (rows.length === 0) {
                notify(
                    "Sem Registros",
                    "Não há amostras disponíveis para exportação neste endereço.",
                    "warning"
                );
                return;
            }

            const header = "timestamp,address,protocol,value\n";
            const body = rows
                .map((r) => {
                    const serializedValue =
                        typeof r.value === "string" ? r.value : JSON.stringify(r.value);
                    return [
                        escapeCsvCell(String(r.timestamp)),
                        escapeCsvCell(String(r.address)),
                        escapeCsvCell(String(r.protocol)),
                        escapeCsvCell(serializedValue ?? ""),
                    ].join(",");
                })
                .join("\n");

            const blob = new Blob([header + body], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `telemetria_${widget.address.replace(/[^a-zA-Z0-9_-]/g, "_")}.csv`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            notify(
                "Exportação Concluída",
                `${rows.length} amostra(s) exportada(s) do banco em CSV.`,
                "success"
            );
        } catch (err) {
            notify(
                "Falha na Exportação",
                err instanceof Error
                    ? err.message
                    : "Não foi possível consultar o histórico completo no banco.",
                "error"
            );
        } finally {
            setIsExporting(false);
        }
    };

    const handleBodyMouseDown = (e: ReactMouseEvent) => {
        const target = e.target as HTMLElement;
        if (
            target.closest("input") ||
            target.closest("button") ||
            target.closest("select") ||
            target.closest("label") ||
            target.closest("table")
        ) {
            return;
        }
        onStartMove(widget.id, e);
    };

    const datalistId = `addr-list-${widget.id}`;

    const renderWidgetBody = () => {
        if (isSetpointControl) {
            return (
                <SetpointWidgetBody
                    widget={widget}
                    channel={channel}
                    isConfigOpen={isConfigOpen}
                    onUpdate={onUpdate}
                    onCommandSent={onCommandSent}
                />
            );
        }

        if (isSetpointSchedule) {
            return (
                <SetpointScheduleWidgetBody
                    widget={widget}
                    channel={channel}
                    isConfigOpen={isConfigOpen}
                    onUpdate={onUpdate}
                    onCommandSent={onCommandSent}
                />
            );
        }

        if (widget.type === "value_card") {
            return (
                <div className="flex flex-col justify-between flex-1 min-h-0 pt-0.5">
                    <div className="flex items-baseline justify-between gap-2 my-auto px-1 overflow-hidden">
                        <span className="text-3xl font-bold tracking-tight tabular-nums text-neutral-900 dark:text-neutral-50 truncate">
                            {rawVal !== undefined && rawVal !== null
                                ? typeof rawVal === "object"
                                    ? JSON.stringify(rawVal)
                                    : String(rawVal)
                                : "--"}
                        </span>
                        {widget.unit && (
                            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 shrink-0">
                                {widget.unit}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-neutral-400 pt-1.5 border-t border-neutral-100 dark:border-neutral-800/80 shrink-0">
                        <span className="font-mono uppercase px-1.5 py-0.5 rounded bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-500 dark:text-neutral-400 border border-neutral-200/60 dark:border-neutral-800">
                            {channel?.protocol || "S/ CANAL"}
                        </span>
                        <span className="font-mono tabular-nums">
                            {channel?.updatedAt
                                ? new Date(channel.updatedAt).toLocaleTimeString("pt-BR")
                                : "Aguardando leitura"}
                        </span>
                    </div>
                </div>
            );
        }

        if (widget.type === "line_chart") {
            const values = points.map((p) => p.v);
            const minV = values.length > 0 ? Math.min(...values) : 0;
            const maxV = values.length > 0 ? Math.max(...values) : 100;
            const range = maxV - minV === 0 ? 1 : maxV - minV;

            const width = 420;
            const height = 140;
            const pad = 12;

            const coords = points.map((pt, idx) => {
                const x =
                    points.length === 1
                        ? width / 2
                        : pad + (idx / (points.length - 1)) * (width - pad * 2);
                const y = height - pad - ((pt.v - minV) / range) * (height - pad * 2);
                return { x, y };
            });

            const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
            const areaPoints =
                coords.length > 1
                    ? `${coords[0].x},${height - pad} ${polylinePoints} ${coords[coords.length - 1].x},${height - pad}`
                    : "";

            return (
                <div className="flex flex-col flex-1 min-h-0 justify-between gap-1.5">
                    <div className="grid grid-cols-3 gap-1.5 shrink-0">
                        <div className="bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-2 py-1 flex items-center justify-between">
                            <span className="text-[10px] text-neutral-500">Atual</span>
                            <span className="text-[11px] font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                                {hasNumeric ? numericVal : "--"} {widget.unit || ""}
                            </span>
                        </div>
                        <div className="bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-2 py-1 flex items-center justify-between">
                            <span className="text-[10px] text-neutral-500">Mín</span>
                            <span className="text-[11px] font-semibold font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                                {values.length ? minV.toFixed(1) : "--"}
                            </span>
                        </div>
                        <div className="bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-2 py-1 flex items-center justify-between">
                            <span className="text-[10px] text-neutral-500">Máx</span>
                            <span className="text-[11px] font-semibold font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                                {values.length ? maxV.toFixed(1) : "--"}
                            </span>
                        </div>
                    </div>

                    <div className="w-full flex-1 min-h-14 bg-[#f8f9fa] dark:bg-neutral-950/90 rounded-lg border border-neutral-200/70 dark:border-neutral-800/80 flex items-center justify-center overflow-hidden relative">
                        {coords.length === 0 ? (
                            <span className="text-[11px] font-mono text-neutral-400 px-2 text-center">
                                Sem amostras em {widget.address || "..."}
                            </span>
                        ) : (
                            <svg
                                viewBox={`0 0 ${width} ${height}`}
                                preserveAspectRatio="none"
                                className="w-full h-full"
                            >
                                <defs>
                                    <linearGradient
                                        id={`grad-${widget.id}`}
                                        x1="0"
                                        y1="0"
                                        x2="0"
                                        y2="1"
                                    >
                                        <stop offset="0%" stopColor="#2563eb" stopOpacity="0.22" />
                                        <stop offset="100%" stopColor="#2563eb" stopOpacity="0.0" />
                                    </linearGradient>
                                </defs>
                                <line
                                    x1="0"
                                    y1={height * 0.25}
                                    x2={width}
                                    y2={height * 0.25}
                                    stroke="currentColor"
                                    className="text-neutral-200/80 dark:text-neutral-800/80"
                                    strokeDasharray="3 3"
                                    strokeWidth="1"
                                />
                                <line
                                    x1="0"
                                    y1={height * 0.5}
                                    x2={width}
                                    y2={height * 0.5}
                                    stroke="currentColor"
                                    className="text-neutral-200/80 dark:text-neutral-800/80"
                                    strokeDasharray="3 3"
                                    strokeWidth="1"
                                />
                                <line
                                    x1="0"
                                    y1={height * 0.75}
                                    x2={width}
                                    y2={height * 0.75}
                                    stroke="currentColor"
                                    className="text-neutral-200/80 dark:text-neutral-800/80"
                                    strokeDasharray="3 3"
                                    strokeWidth="1"
                                />

                                {areaPoints && (
                                    <polygon
                                        points={areaPoints}
                                        fill={`url(#grad-${widget.id})`}
                                    />
                                )}
                                {coords.length > 1 && (
                                    <polyline
                                        fill="none"
                                        stroke="#2563eb"
                                        strokeWidth="2.2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        points={polylinePoints}
                                    />
                                )}
                                {coords.length > 0 && (
                                    <circle
                                        cx={coords[coords.length - 1].x}
                                        cy={coords[coords.length - 1].y}
                                        r={3.5}
                                        fill="#2563eb"
                                    />
                                )}
                            </svg>
                        )}
                    </div>
                </div>
            );
        }

        if (widget.type === "gauge") {
            const min = Number(widget.options?.min ?? 0);
            const max = Number(widget.options?.max ?? 100);
            const span = max - min === 0 ? 100 : max - min;
            const clamped = hasNumeric ? Math.min(Math.max(numericVal, min), max) : min;
            const ratio = (clamped - min) / span;

            const radius = 54;
            const circumference = Math.PI * radius;
            const strokeDashoffset = circumference * (1 - ratio);

            const strokeColor =
                ratio > 0.85 ? "#dc2626" : ratio > 0.65 ? "#d97706" : "#2563eb";

            return (
                <div className="flex flex-col items-center justify-between flex-1 min-h-0 py-0.5">
                    <div className="relative flex flex-col items-center my-auto max-h-full">
                        <svg width="136" height="78" viewBox="0 0 150 88" className="max-h-full">
                            <path
                                d="M 21 75 A 54 54 0 0 1 129 75"
                                fill="none"
                                stroke="currentColor"
                                className="text-neutral-200 dark:text-neutral-800"
                                strokeWidth="11"
                                strokeLinecap="round"
                            />
                            <path
                                d="M 21 75 A 54 54 0 0 1 129 75"
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth="11"
                                strokeLinecap="round"
                                strokeDasharray={circumference}
                                strokeDashoffset={strokeDashoffset}
                            />
                        </svg>
                        <div className="-mt-6 text-center">
                            <span className="text-base font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                                {hasNumeric ? numericVal : "--"}
                            </span>
                            {widget.unit && (
                                <span className="text-[11px] font-mono text-neutral-500 ml-1">
                                    {widget.unit}
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="w-full grid grid-cols-2 gap-1.5 text-[10px] text-neutral-500 shrink-0">
                        <label className="flex items-center justify-between gap-1 bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-md px-2 py-1">
                            <span>Mín</span>
                            <input
                                type="number"
                                value={min}
                                onChange={(e) =>
                                    onUpdate({
                                        ...widget,
                                        options: {
                                            ...widget.options,
                                            min: Number(e.target.value),
                                        },
                                    })
                                }
                                className="w-12 text-right bg-transparent text-neutral-800 dark:text-neutral-200 font-mono font-semibold focus:outline-none"
                            />
                        </label>
                        <label className="flex items-center justify-between gap-1 bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-md px-2 py-1">
                            <span>Máx</span>
                            <input
                                type="number"
                                value={max}
                                onChange={(e) =>
                                    onUpdate({
                                        ...widget,
                                        options: {
                                            ...widget.options,
                                            max: Number(e.target.value),
                                        },
                                    })
                                }
                                className="w-12 text-right bg-transparent text-neutral-800 dark:text-neutral-200 font-mono font-semibold focus:outline-none"
                            />
                        </label>
                    </div>
                </div>
            );
        }

        if (widget.type === "status_led") {
            const threshold = Number(widget.options?.threshold ?? 0);
            const isActive =
                typeof rawVal === "boolean"
                    ? rawVal
                    : hasNumeric
                      ? numericVal > threshold
                      : Boolean(rawVal);

            return (
                <div className="flex flex-col justify-between flex-1 min-h-0 py-0.5">
                    <div className="flex items-center gap-3 my-auto bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-3 py-2">
                        <div
                            className={`w-4 h-4 rounded-full border shrink-0 transition-colors duration-150 ${
                                isActive
                                    ? "bg-emerald-500 border-emerald-600"
                                    : "bg-neutral-300 dark:bg-neutral-800 border-neutral-400 dark:border-neutral-700"
                            }`}
                        />
                        <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                                {isActive ? "ATIVO (ON)" : "INATIVO (OFF)"}
                            </div>
                            <div className="text-[10px] font-mono tabular-nums text-neutral-500 truncate">
                                Leitura: {rawVal !== undefined ? String(rawVal) : "--"}
                            </div>
                        </div>
                    </div>

                    <div className="w-full flex items-center justify-between text-[10px] text-neutral-500 pt-1 shrink-0">
                        <span>Limite de acionamento (&gt;)</span>
                        <input
                            type="number"
                            value={threshold}
                            onChange={(e) =>
                                onUpdate({
                                    ...widget,
                                    options: {
                                        ...widget.options,
                                        threshold: Number(e.target.value),
                                    },
                                })
                            }
                            className="w-14 px-1.5 py-0.5 text-right rounded border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 font-mono"
                        />
                    </div>
                </div>
            );
        }

        return (
            <div className="flex flex-col flex-1 min-h-0 justify-between gap-1.5 overflow-hidden">
                <div className="flex items-center justify-between shrink-0">
                    <span className="text-[10px] font-mono text-neutral-500">
                        {totalHistoryCount !== null && totalHistoryCount > historyRows.length
                            ? `${totalHistoryCount} no banco (últimas ${historyRows.length})`
                            : `${historyRows.length} amostra(s)`}
                    </span>
                    <button
                        type="button"
                        onClick={() => void handleExportCsv()}
                        disabled={isExporting}
                        className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-[10px] font-semibold transition-colors duration-150 disabled:opacity-50 cursor-pointer"
                    >
                        <Download size={10} />
                        {isExporting ? "Exportando..." : "Exportar CSV"}
                    </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto border border-neutral-200/80 dark:border-neutral-800 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950/90 text-[10px] font-mono">
                    {historyRows.length === 0 ? (
                        <div className="p-3 text-center text-neutral-400 font-sans text-[11px]">
                            Ative <b>DB</b> no topo do instrumento para gravar o histórico desta
                            variável.
                        </div>
                    ) : (
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 bg-neutral-100/60 dark:bg-neutral-900/60">
                                    <th className="py-1 px-2 font-medium">Horário</th>
                                    <th className="py-1 px-2 font-medium">Proto</th>
                                    <th className="py-1 px-2 text-right font-medium">Valor</th>
                                </tr>
                            </thead>
                            <tbody>
                                {[...historyRows]
                                    .reverse()
                                    .slice(0, 25)
                                    .map((r, i) => (
                                        <tr
                                            key={`${r.timestamp}-${i}`}
                                            className="border-b border-neutral-200/40 dark:border-neutral-900"
                                        >
                                            <td className="py-1 px-2 text-neutral-500 tabular-nums">
                                                {new Date(r.timestamp).toLocaleTimeString("pt-BR")}
                                            </td>
                                            <td className="py-1 px-2 uppercase text-neutral-400">
                                                {r.protocol}
                                            </td>
                                            <td className="py-1 px-2 text-right font-semibold tabular-nums text-neutral-900 dark:text-neutral-100">
                                                {JSON.stringify(r.value)}
                                            </td>
                                        </tr>
                                    ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        );
    };

    const handleResizeDown = (dir: ResizeDirection) => (e: ReactMouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        onStartResize(widget.id, dir, e);
    };

    return (
        <div
            style={style}
            onMouseDown={handleBodyMouseDown}
            className={`group absolute p-3 rounded-xl bg-white dark:bg-[#111317] border ${
                isInteracting
                    ? "border-blue-600 ring-2 ring-blue-600/20 z-30 shadow-lg"
                    : "border-neutral-200/90 dark:border-neutral-800/90 hover:border-neutral-400 dark:hover:border-neutral-600 z-10 shadow-[0_1px_3px_rgba(0,0,0,0.03)]"
            } flex flex-col gap-2 select-none cursor-grab active:cursor-grabbing overflow-hidden transition-colors duration-150`}
        >
            <div
                onMouseDown={handleResizeDown("n")}
                className="absolute top-0 left-3 right-3 h-2 cursor-ns-resize z-20 hover:bg-blue-500/25 transition-colors"
                title="Arraste a borda para redimensionar"
            />
            <div
                onMouseDown={handleResizeDown("s")}
                className="absolute bottom-0 left-3 right-3 h-2 cursor-ns-resize z-20 hover:bg-blue-500/25 transition-colors"
                title="Arraste a borda para redimensionar"
            />
            <div
                onMouseDown={handleResizeDown("w")}
                className="absolute left-0 top-3 bottom-3 w-2 cursor-ew-resize z-20 hover:bg-blue-500/25 transition-colors"
                title="Arraste a borda para redimensionar"
            />
            <div
                onMouseDown={handleResizeDown("e")}
                className="absolute right-0 top-3 bottom-3 w-2 cursor-ew-resize z-20 hover:bg-blue-500/25 transition-colors"
                title="Arraste a borda para redimensionar"
            />
            <div
                onMouseDown={handleResizeDown("nw")}
                className="absolute top-0 left-0 w-3.5 h-3.5 cursor-nwse-resize z-30 hover:bg-blue-500/40 rounded-tl-xl transition-colors"
                title="Arraste o canto para redimensionar"
            />
            <div
                onMouseDown={handleResizeDown("ne")}
                className="absolute top-0 right-0 w-3.5 h-3.5 cursor-nesw-resize z-30 hover:bg-blue-500/40 rounded-tr-xl transition-colors"
                title="Arraste o canto para redimensionar"
            />
            <div
                onMouseDown={handleResizeDown("sw")}
                className="absolute bottom-0 left-0 w-3.5 h-3.5 cursor-nesw-resize z-30 hover:bg-blue-500/40 rounded-bl-xl transition-colors"
                title="Arraste o canto para redimensionar"
            />
            <div
                onMouseDown={handleResizeDown("se")}
                className="absolute bottom-0 right-0 w-3.5 h-3.5 cursor-nwse-resize z-30 hover:bg-blue-500/40 rounded-br-xl transition-colors flex items-end justify-end p-0.5"
                title="Arraste o canto para redimensionar"
            >
                <div className="w-1.5 h-1.5 border-r-2 border-b-2 border-neutral-300 dark:border-neutral-700 group-hover:border-neutral-500" />
            </div>

            <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <span className="text-neutral-400 shrink-0" title="Arraste para mover">
                        <GripVertical size={13} />
                    </span>
                    <span className="shrink-0">{getWidgetTypeIcon(widget.type)}</span>
                    <input
                        type="text"
                        value={widget.title}
                        onChange={(e) => onUpdate({ ...widget, title: e.target.value })}
                        className="font-semibold text-xs tracking-tight text-neutral-900 dark:text-neutral-100 bg-transparent border-b border-transparent focus:border-neutral-500 focus:outline-none truncate w-full cursor-text"
                    />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    {isCommandWidget ? (
                        <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/70">
                            {formatCommandBadge(commandTarget)}
                        </span>
                    ) : (
                        <span
                            className={`text-[9px] font-medium px-1.5 py-0.5 rounded-full border ${
                                channel
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70"
                                    : "bg-neutral-100 text-neutral-500 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700"
                            }`}
                        >
                            {channel ? "• Online" : "• S/ sinal"}
                        </span>
                    )}

                    <span className="text-[9px] font-mono text-neutral-400 px-1">
                        {widget.layout.w}×{widget.layout.h}
                    </span>

                    {widget.address &&
                        (!isCommandWidget ||
                            commandTarget.protocol === "internal" ||
                            widget.options?.mirrorToBroker !== false) && (
                            <button
                                type="button"
                                onClick={() => onTogglePersist(widget.address, !isPersisting)}
                                title={
                                    isPersisting
                                        ? "Gravando histórico no banco (clique para pausar)"
                                        : "Apenas tempo real (clique para gravar no banco)"
                                }
                                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-mono font-semibold border transition-colors cursor-pointer ${
                                    isPersisting
                                        ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800"
                                        : "bg-neutral-100 text-neutral-500 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700"
                                }`}
                            >
                                <Database size={9} />
                                DB
                            </button>
                        )}

                    {isCommandWidget && (
                        <button
                            type="button"
                            onClick={() => setIsConfigOpen((prev) => !prev)}
                            aria-expanded={isConfigOpen}
                            title="Configurar protocolo e faixa"
                            className={`p-1 rounded-md border transition-colors cursor-pointer ${
                                isConfigOpen
                                    ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800"
                                    : "border-transparent text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 dark:hover:text-neutral-200 dark:hover:bg-neutral-800"
                            }`}
                        >
                            <Settings size={12} />
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => onDelete(widget.id)}
                        title="Remover instrumento"
                        className="p-1 rounded-md text-neutral-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                    >
                        <Trash2 size={12} />
                    </button>
                </div>
            </div>

            {!isCommandWidget && (
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#f8f9fa] dark:bg-neutral-950/80 border border-neutral-200/70 dark:border-neutral-800/80 shrink-0">
                    <span className="text-[9px] font-mono font-semibold uppercase text-neutral-400 shrink-0">
                        TAG
                    </span>
                    <input
                        type="text"
                        list={datalistId}
                        value={widget.address}
                        onChange={(e) => onUpdate({ ...widget, address: e.target.value })}
                        placeholder="ex: udp:4500 ou planta/rpm"
                        className="flex-1 min-w-0 text-[11px] font-mono bg-transparent text-neutral-800 dark:text-neutral-200 focus:outline-none cursor-text"
                    />
                    <datalist id={datalistId}>
                        {allAddresses.map((addr) => (
                            <option key={addr} value={addr} />
                        ))}
                    </datalist>

                    {(widget.type === "value_card" ||
                        widget.type === "line_chart" ||
                        widget.type === "gauge") && (
                        <>
                            <span className="h-3 w-px bg-neutral-200 dark:bg-neutral-800 shrink-0" />
                            <input
                                type="text"
                                value={widget.unit || ""}
                                onChange={(e) => onUpdate({ ...widget, unit: e.target.value })}
                                placeholder="Unid"
                                className="w-11 text-right text-[11px] font-mono bg-transparent text-neutral-600 dark:text-neutral-400 focus:outline-none cursor-text"
                            />
                        </>
                    )}
                </div>
            )}

            {renderWidgetBody()}
        </div>
    );
}
export type { ResizeDirection };
