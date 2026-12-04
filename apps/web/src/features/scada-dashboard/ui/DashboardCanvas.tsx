"use client";

/**
 * @module @4diac/web/features/scada-dashboard/ui/DashboardCanvas
 * @description Orquestrador de visualização e edição em grade de Painéis Supervisórios SCADA.
 */

import {
    useState,
    useEffect,
    useCallback,
    useRef,
    useSyncExternalStore,
    type ChangeEvent,
    type MouseEvent as ReactMouseEvent,
} from "react";
import { useRouter } from "next/navigation";
import { Home, LayoutGrid, Save, LogOut, Download, Upload } from "lucide-react";
import type { ITelemetryChannel, IWidgetConfig, WidgetType } from "@4diac/shared";
import { ThemeToggle, exportDashboardSaveFile, parseDashboardSaveFile } from "@/shared";
import { useAuthStore } from "@/entities/session";
import { useNotificationStore } from "@/entities/notification";
import { dashboardRepository } from "../api/dashboardApi";
import { fetchTelemetryChannels, updateChannelPersistence } from "../api/telemetryApi";
import {
    GRID_COLS,
    GRID_GAP,
    MIN_H,
    MIN_W,
    ROW_HEIGHT,
    normalizeWidgetLayout,
    type IInteractionState,
} from "../model/useDashboardGrid";
import { TelemetryWidgetCard, type ResizeDirection } from "./TelemetryWidgetCard";
import { DEFAULT_SETPOINT_STEPS } from "./SetpointScheduleWidgetBody";
import {
    WIDGET_CATALOG,
    WidgetStoreSidebar,
    type IWidgetStoreItem,
} from "./WidgetStoreSidebar";

const emptySubscribe = () => () => {};

export interface DashboardCanvasProps {
    dashboardId?: string;
    defaultName?: string;
}

/**
 * Renderiza o painel supervisório SCADA completo com barra superior, grade de 24 colunas e barra lateral.
 */
export function DashboardCanvas({
    dashboardId,
    defaultName = "Novo_Painel",
}: DashboardCanvasProps) {
    const [dashboardName, setDashboardName] = useState(defaultName);
    const [widgets, setWidgets] = useState<IWidgetConfig[]>([]);
    const [channels, setChannels] = useState<ITelemetryChannel[]>([]);
    const [isSaving, setIsSaving] = useState(false);
    const [isLoaded, setIsLoaded] = useState(false);

    const gridContainerRef = useRef<HTMLDivElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [containerWidth, setContainerWidth] = useState(960);
    const [interaction, setInteraction] = useState<IInteractionState | null>(null);

    const isMounted = useSyncExternalStore(
        emptySubscribe,
        () => true,
        () => false
    );

    const user = useAuthStore((state) => state.user);
    const logout = useAuthStore((state) => state.logout);
    const notify = useNotificationStore((state) => state.notify);
    const askConfirm = useNotificationStore((state) => state.askConfirm);
    const router = useRouter();

    useEffect(() => {
        if (isMounted && !user) {
            router.push("/login");
        }
    }, [user, router, isMounted]);

    useEffect(() => {
        const el = gridContainerRef.current;
        if (!el) return;

        const updateSize = () => {
            const rect = el.getBoundingClientRect();
            if (rect.width > 100) {
                setContainerWidth(rect.width - 32);
            }
        };

        updateSize();
        const observer = new ResizeObserver(updateSize);
        observer.observe(el);
        return () => observer.disconnect();
    }, [isMounted, isLoaded]);

    const colWidth = Math.max(18, (containerWidth - (GRID_COLS - 1) * GRID_GAP) / GRID_COLS);
    const stepX = colWidth + GRID_GAP;
    const stepY = ROW_HEIGHT + GRID_GAP;

    const fetchTelemetry = useCallback(async () => {
        try {
            const list = await fetchTelemetryChannels();
            setChannels(list);
        } catch {
            // Falha temporária de rede ignorada
        }
    }, []);

    useEffect(() => {
        if (!isMounted || !user || !dashboardId) return;

        let active = true;
        let timeoutId: NodeJS.Timeout;

        dashboardRepository
            .loadDashboardById(dashboardId)
            .then((dash) => {
                if (!active) return;
                if (dash) {
                    setDashboardName(dash.name || defaultName);
                    setWidgets((dash.widgets || []).map((w, i) => normalizeWidgetLayout(w, i)));
                } else {
                    setDashboardName(defaultName);
                    setWidgets([]);
                }
                setIsLoaded(true);
            })
            .catch(() => {
                if (active) setIsLoaded(true);
            });

        const poll = async () => {
            await fetchTelemetry();
            if (active) {
                timeoutId = setTimeout(poll, 1500);
            }
        };

        poll();

        return () => {
            active = false;
            clearTimeout(timeoutId);
        };
    }, [isMounted, user, dashboardId, defaultName, fetchTelemetry]);

    useEffect(() => {
        if (!interaction) return;

        const handleMouseMove = (e: MouseEvent) => {
            const dx = e.clientX - interaction.startMouseX;
            const dy = e.clientY - interaction.startMouseY;

            const deltaCols = Math.round(dx / stepX);
            const deltaRows = Math.round(dy / stepY);

            const s = interaction.startLayout;
            let nextX = s.x;
            let nextY = s.y;
            let nextW = s.w;
            let nextH = s.h;

            if (interaction.mode === "move") {
                nextX = Math.min(Math.max(0, s.x + deltaCols), GRID_COLS - s.w);
                nextY = Math.max(0, s.y + deltaRows);
            } else if (interaction.mode === "resize" && interaction.dir) {
                const dir = interaction.dir;

                if (dir.includes("e")) {
                    nextW = Math.min(Math.max(MIN_W, s.w + deltaCols), GRID_COLS - s.x);
                }
                if (dir.includes("s")) {
                    nextH = Math.max(MIN_H, s.h + deltaRows);
                }
                if (dir.includes("w")) {
                    const maxDeltaLeft = s.w - MIN_W;
                    const clampedDelta = Math.min(Math.max(-s.x, deltaCols), maxDeltaLeft);
                    nextX = s.x + clampedDelta;
                    nextW = s.w - clampedDelta;
                }
                if (dir.includes("n")) {
                    const maxDeltaTop = s.h - MIN_H;
                    const clampedDelta = Math.min(Math.max(-s.y, deltaRows), maxDeltaTop);
                    nextY = s.y + clampedDelta;
                    nextH = s.h - clampedDelta;
                }
            }

            setWidgets((prev) =>
                prev.map((w) =>
                    w.id === interaction.widgetId
                        ? { ...w, layout: { x: nextX, y: nextY, w: nextW, h: nextH } }
                        : w
                )
            );
        };

        const handleMouseUp = () => {
            setInteraction(null);
        };

        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);
        return () => {
            window.removeEventListener("mousemove", handleMouseMove);
            window.removeEventListener("mouseup", handleMouseUp);
        };
    }, [interaction, stepX, stepY]);

    const handleAddWidget = useCallback(
        (item: IWidgetStoreItem, dropCoords?: { x: number; y: number }) => {
            const defaultAddr = channels[0]?.address || "planta/motor1/rpm";

            setWidgets((prev) => {
                const w = item.defaultW;
                const h = item.defaultH;
                let x = dropCoords ? Math.min(Math.max(0, dropCoords.x), GRID_COLS - w) : 0;
                let y = dropCoords ? Math.max(0, dropCoords.y) : 0;

                if (!dropCoords) {
                    const maxBottom = prev.reduce(
                        (acc, cur) => Math.max(acc, (cur.layout?.y ?? 0) + (cur.layout?.h ?? 4)),
                        0
                    );
                    const totalColsOnFirstRow = prev
                        .filter((cur) => cur.layout?.y === 0)
                        .reduce((acc, cur) => acc + (cur.layout?.w ?? 6), 0);

                    if (prev.length === 0) {
                        x = 0;
                        y = 0;
                    } else if (totalColsOnFirstRow + w <= GRID_COLS && maxBottom <= 6) {
                        x = totalColsOnFirstRow;
                        y = 0;
                    } else {
                        x = 0;
                        y = maxBottom;
                    }
                }

                const isSetpoint = item.type === "setpoint_control";
                const isSetpointSchedule = item.type === "setpoint_schedule";
                const isCommandWidget = isSetpoint || isSetpointSchedule;
                const newWidget: IWidgetConfig = {
                    id: `w_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
                    type: item.type,
                    title: item.title,
                    address: isCommandWidget ? "planta/setpoint" : defaultAddr,
                    unit: item.type === "gauge" || item.type === "value_card" ? "RPM" : "",
                    layout: { x, y, w, h },
                    options:
                        item.type === "gauge"
                            ? { min: 0, max: 2000 }
                            : isSetpoint
                              ? {
                                    min: 0,
                                    max: 100,
                                    step: 1,
                                    showSlider: true,
                                    mirrorToBroker: true,
                                }
                              : isSetpointSchedule
                                ? {
                                      defaultDurationSec: 10,
                                      loop: false,
                                      mirrorToBroker: true,
                                  }
                                : { threshold: 0 },
                    ...(isCommandWidget
                        ? {
                              commandTarget: {
                                  protocol: "udp",
                                  ip: "192.168.1.100",
                                  port: 5000,
                                  encoding: "float32_le",
                              },
                          }
                        : {}),
                    ...(isSetpointSchedule
                        ? {
                              setpointSteps: DEFAULT_SETPOINT_STEPS.map((s) => ({ ...s })),
                          }
                        : {}),
                };

                return [...prev, newWidget];
            });
        },
        [channels]
    );

    const handleUpdateWidget = (updated: IWidgetConfig) => {
        setWidgets((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
    };

    const handleDeleteWidget = (id: string) => {
        setWidgets((prev) => prev.filter((w) => w.id !== id));
    };

    const handleDropFromStore = (e: React.DragEvent) => {
        e.preventDefault();
        const storeType = e.dataTransfer.getData("application/widget-type") as WidgetType;
        if (!storeType) return;

        const found = WIDGET_CATALOG.find((item) => item.type === storeType);
        if (!found) return;

        const rect = gridContainerRef.current?.getBoundingClientRect();
        if (rect) {
            const relX = e.clientX - rect.left - 16;
            const relY = e.clientY - rect.top - 16 + (gridContainerRef.current?.scrollTop || 0);
            const gx = Math.floor(relX / stepX);
            const gy = Math.floor(relY / stepY);
            handleAddWidget(found, { x: gx, y: gy });
        } else {
            handleAddWidget(found);
        }
    };

    const handleStartMove = (widgetId: string, e: ReactMouseEvent) => {
        const target = widgets.find((w) => w.id === widgetId);
        if (!target) return;
        setInteraction({
            widgetId,
            mode: "move",
            startMouseX: e.clientX,
            startMouseY: e.clientY,
            startLayout: { ...target.layout },
        });
    };

    const handleStartResize = (
        widgetId: string,
        dir: ResizeDirection,
        e: ReactMouseEvent
    ) => {
        const target = widgets.find((w) => w.id === widgetId);
        if (!target) return;
        setInteraction({
            widgetId,
            mode: "resize",
            dir,
            startMouseX: e.clientX,
            startMouseY: e.clientY,
            startLayout: { ...target.layout },
        });
    };

    const handleTogglePersist = async (address: string, nextState: boolean) => {
        try {
            await updateChannelPersistence(address, nextState);
            fetchTelemetry();
            notify(
                "Persistência Atualizada",
                `Gravação histórica para "${address}": ${nextState ? "ATIVADA" : "DESATIVADA"}.`,
                "info"
            );
        } catch {
            notify(
                "Erro de Comunicação",
                "Não foi possível alterar a configuração do canal.",
                "error"
            );
        }
    };

    const handleSaveDashboard = useCallback(async () => {
        if (!user || !dashboardId) return;
        const cleanName = dashboardName.trim() || "Painel_Sem_Titulo";
        setIsSaving(true);
        try {
            await dashboardRepository.saveDashboard({
                id: dashboardId,
                userId: user,
                name: cleanName,
                widgets,
                updatedAt: new Date().toISOString(),
            });
            notify(
                "Painel Salvo",
                `Configuração de "${cleanName}" gravada (${widgets.length} instrumentos).`,
                "success"
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao gravar painel.";
            notify("Falha na Gravação", msg, "error");
        } finally {
            setIsSaving(false);
        }
    }, [user, dashboardId, dashboardName, widgets, notify]);

    const handleExportJson = () => {
        try {
            const filename = exportDashboardSaveFile({
                name: dashboardName.trim() || "Painel_Sem_Titulo",
                widgets,
            });
            notify("Save Baixado", `Arquivo "${filename}" exportado.`, "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao exportar save do painel.";
            notify("Falha na Exportação", msg, "error");
        }
    };

    const handleImportJsonFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;

        try {
            const imported = await parseDashboardSaveFile(file);
            const normalized = imported.widgets.map((w, i) => normalizeWidgetLayout(w, i));
            const applyImport = () => {
                setDashboardName(imported.name);
                setWidgets(normalized);
                notify(
                    "Save Carregado",
                    `Painel "${imported.name}" carregado na grade. Clique em Salvar Painel para gravar no banco.`,
                    "success"
                );
            };

            if (widgets.length > 0) {
                askConfirm({
                    title: "Substituir Painel Atual",
                    message: `Carregar o save "${imported.name}" substituirá os instrumentos atuais do painel. Deseja continuar?`,
                    confirmLabel: "Substituir",
                    onConfirm: applyImport,
                });
            } else {
                applyImport();
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao importar save do painel.";
            notify("Falha na Importação", msg, "error");
        }
    };

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                handleSaveDashboard();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [handleSaveDashboard]);

    if (!isMounted || !user || !isLoaded) {
        return (
            <div className="flex h-screen w-full flex-col items-center justify-center bg-neutral-100 dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 font-sans gap-3">
                <div className="h-6 w-6 rounded-full border-2 border-neutral-300 dark:border-neutral-700 border-t-blue-600 animate-spin" />
                <span className="text-xs font-mono text-neutral-600 dark:text-neutral-400">
                    Inicializando painel supervisório...
                </span>
            </div>
        );
    }

    const channelMap = new Map(channels.map((ch) => [ch.address, ch]));
    const allAddresses = channels.map((ch) => ch.address);

    const maxGridRow = Math.max(
        16,
        widgets.reduce((acc, w) => Math.max(acc, (w.layout?.y || 0) + (w.layout?.h || 4) + 4), 16)
    );
    const totalCanvasHeight = maxGridRow * stepY;

    const activeInteractingWidget = interaction
        ? widgets.find((w) => w.id === interaction.widgetId)
        : null;

    return (
        <main className="flex flex-col h-screen w-full bg-[#f4f5f7] dark:bg-[#0b0c0e] text-neutral-900 dark:text-neutral-100 font-sans transition-colors duration-150 overflow-hidden">
            <header className="h-14 border-b border-neutral-200/90 dark:border-neutral-800/90 px-5 flex items-center justify-between bg-white dark:bg-[#111317] shrink-0 gap-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                        type="button"
                        onClick={() => router.push("/")}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 transition-colors duration-150 whitespace-nowrap shrink-0"
                    >
                        <Home size={13} />
                        Página Inicial
                    </button>

                    <div className="h-4 w-px bg-neutral-200 dark:bg-neutral-800 shrink-0" />

                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                            Painel:
                        </span>
                        <input
                            type="text"
                            value={dashboardName}
                            onChange={(e) => setDashboardName(e.target.value)}
                            placeholder="Identificador do painel..."
                            className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-neutral-500 min-w-28 flex-1 max-w-56 transition-colors"
                        />
                    </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                    <ThemeToggle />

                    <div className="flex items-center gap-1.5 border-x border-neutral-200 dark:border-neutral-800 px-2.5">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json,application/json"
                            onChange={handleImportJsonFile}
                            className="hidden"
                            aria-label="Importar save de painel em JSON"
                        />
                        <button
                            type="button"
                            onClick={handleExportJson}
                            title="Baixar save do painel (JSON)"
                            aria-label="Baixar save do painel em JSON"
                            className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap"
                        >
                            <Download size={13} />
                            <span className="hidden xl:inline">Exportar</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            title="Importar save de painel (JSON)"
                            aria-label="Importar save de painel em JSON"
                            className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap"
                        >
                            <Upload size={13} />
                            <span className="hidden xl:inline">Importar</span>
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handleSaveDashboard}
                        disabled={isSaving}
                        title="Salvar painel no banco de dados (Ctrl+S)"
                        className="flex items-center gap-1.5 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors duration-150 disabled:opacity-50 shadow-2xs whitespace-nowrap"
                    >
                        <Save size={13} />
                        {isSaving ? "Gravando..." : "Salvar Painel"}
                    </button>

                    <button
                        type="button"
                        onClick={logout}
                        title="Encerrar sessão"
                        className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 transition-colors duration-150"
                    >
                        <LogOut size={13} />
                    </button>
                </div>
            </header>

            <div className="flex-1 flex overflow-hidden">
                <section
                    ref={gridContainerRef}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={handleDropFromStore}
                    className="flex-1 p-4 overflow-y-auto overflow-x-hidden relative"
                >
                    <div
                        style={{ height: `${totalCanvasHeight}px` }}
                        className="relative w-full"
                    >
                        <div
                            style={{
                                display: "grid",
                                gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))`,
                                gridAutoRows: `${ROW_HEIGHT}px`,
                                gap: `${GRID_GAP}px`,
                                height: `${totalCanvasHeight}px`,
                            }}
                            className="absolute inset-0 pointer-events-none"
                        >
                            {Array.from({ length: GRID_COLS * maxGridRow }).map((_, idx) => (
                                <div
                                    key={idx}
                                    className={`rounded-xs border border-dashed transition-colors ${
                                        interaction
                                            ? "border-blue-500/35 bg-blue-500/5"
                                            : "border-neutral-200/60 dark:border-neutral-800/40"
                                    }`}
                                />
                            ))}
                        </div>

                        {activeInteractingWidget && (
                            <div
                                style={{
                                    left: `${activeInteractingWidget.layout.x * stepX}px`,
                                    top: `${activeInteractingWidget.layout.y * stepY}px`,
                                    width: `${activeInteractingWidget.layout.w * colWidth + (activeInteractingWidget.layout.w - 1) * GRID_GAP}px`,
                                    height: `${activeInteractingWidget.layout.h * ROW_HEIGHT + (activeInteractingWidget.layout.h - 1) * GRID_GAP}px`,
                                }}
                                className="absolute rounded-xl bg-blue-500/10 border-2 border-dashed border-blue-600 pointer-events-none z-20"
                            />
                        )}

                        {widgets.length === 0 && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center gap-2.5 pointer-events-none">
                                <div className="p-3 rounded-xl bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800 shadow-2xs">
                                    <LayoutGrid size={22} />
                                </div>
                                <h2 className="text-sm font-bold tracking-tight text-neutral-800 dark:text-neutral-200">
                                    Área de Supervisão Vazia
                                </h2>
                                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md">
                                    Arraste instrumentos da aba lateral para a grade. Movimente
                                    pelo centro do bloco ou arraste as bordas e cantos para
                                    redimensionar.
                                </p>
                            </div>
                        )}

                        {widgets.map((widget) => {
                            const { x, y, w, h } = widget.layout;
                            const style: React.CSSProperties = {
                                left: `${x * stepX}px`,
                                top: `${y * stepY}px`,
                                width: `${w * colWidth + (w - 1) * GRID_GAP}px`,
                                height: `${h * ROW_HEIGHT + (h - 1) * GRID_GAP}px`,
                            };

                            return (
                                <TelemetryWidgetCard
                                    key={widget.id}
                                    widget={widget}
                                    style={style}
                                    isInteracting={interaction?.widgetId === widget.id}
                                    channel={channelMap.get(widget.address)}
                                    allAddresses={allAddresses}
                                    onUpdate={handleUpdateWidget}
                                    onDelete={handleDeleteWidget}
                                    onTogglePersist={handleTogglePersist}
                                    onCommandSent={fetchTelemetry}
                                    onStartMove={handleStartMove}
                                    onStartResize={handleStartResize}
                                />
                            );
                        })}
                    </div>
                </section>

                <WidgetStoreSidebar
                    channels={channels}
                    onAddWidget={handleAddWidget}
                    onTogglePersist={handleTogglePersist}
                    onRefreshTelemetry={fetchTelemetry}
                />
            </div>
        </main>
    );
}
