"use client";

/**
 * @module @4diac/web/features/scada-dashboard/ui/WidgetStoreSidebar
 * @description Barra lateral do Supervisório SCADA contendo o catálogo de instrumentos
 * e o console de gerenciamento de adaptadores do Broker Dinâmico (UDP, MQTT, Modbus/TCP e gerador de sinal).
 */

import { useState, useEffect, useCallback } from "react";
import {
    Activity,
    Gauge,
    Hash,
    Radio,
    Table,
    Power,
    Database,
    Send,
    SlidersHorizontal,
    ListOrdered,
    Wifi,
    X,
} from "lucide-react";
import {
    WIDGET_CATALOG,
    type ITelemetryChannel,
    type IWidgetStoreItem,
    type WidgetType,
} from "@4diac/shared";
import { useNotificationStore } from "@/entities/notification";
import {
    closeUdpListenerPort,
    fetchAdaptersState,
    openUdpListenerPort,
    publishTelemetryPacket,
    startMqttBrokerPort,
    stopMqttBrokerPort,
    triggerModbusRead,
} from "../api/telemetryApi";

export interface WidgetStoreSidebarProps {
    channels: ITelemetryChannel[];
    onAddWidget: (item: IWidgetStoreItem) => void;
    onTogglePersist: (address: string, nextState: boolean) => void;
    onRefreshTelemetry: () => void;
}

/**
 * Barra lateral direita do painel supervisório (Instrumentos e Canais/Adaptadores).
 */
export function WidgetStoreSidebar({
    channels,
    onAddWidget,
    onTogglePersist,
    onRefreshTelemetry,
}: WidgetStoreSidebarProps) {
    const [tab, setTab] = useState<"store" | "broker">("store");
    const [udpPorts, setUdpPorts] = useState<number[]>([]);
    const [newUdpPort, setNewUdpPort] = useState("4500");
    const [mqttPort, setMqttPort] = useState<number | null>(null);
    const [newMqttPort, setNewMqttPort] = useState("1883");
    const [modbusIp, setModbusIp] = useState("192.168.1.100");
    const [modbusPort, setModbusPort] = useState("502");
    const [modbusReg, setModbusReg] = useState("0");
    const [simAddress, setSimAddress] = useState("planta/motor1/rpm");
    const [simValue, setSimValue] = useState("1450");
    const [simPersist, setSimPersist] = useState(true);

    const notify = useNotificationStore((state) => state.notify);

    const fetchAdaptersStatus = useCallback(async () => {
        const state = await fetchAdaptersState();
        setUdpPorts(state.udpPorts);
        setMqttPort(state.mqttPort);
    }, []);

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchAdaptersStatus();
        }, 0);
        return () => clearTimeout(timer);
    }, [fetchAdaptersStatus]);

    const handleOpenUdpPort = async () => {
        const port = Number(newUdpPort);
        if (Number.isNaN(port)) return;

        try {
            const ports = await openUdpListenerPort(port);
            setUdpPorts(ports);
            notify("Socket UDP Ativo", `Escutando pacotes na porta UDP ${port}.`, "success");
        } catch (err) {
            notify(
                "Falha na Porta UDP",
                err instanceof Error ? err.message : "Não foi possível abrir o socket UDP.",
                "error"
            );
        }
    };

    const handleCloseUdpPort = async (port: number) => {
        try {
            const ports = await closeUdpListenerPort(port);
            setUdpPorts(ports);
            notify("Socket UDP Encerrado", `Porta UDP ${port} liberada.`, "info");
        } catch {
            // Ignora falha ao fechar
        }
    };

    const handleToggleMqttBroker = async () => {
        if (mqttPort) {
            await stopMqttBrokerPort();
            setMqttPort(null);
            notify("Broker MQTT Encerrado", "Servidor TCP MQTT finalizado.", "info");
            return;
        }
        const port = Number(newMqttPort);
        if (Number.isNaN(port)) return;
        try {
            const activePort = await startMqttBrokerPort(port);
            setMqttPort(activePort);
            notify(
                "Broker MQTT Ativo",
                `Escutando conexões TCP na porta ${activePort}.`,
                "success"
            );
        } catch (err) {
            notify(
                "Falha no Broker MQTT",
                err instanceof Error ? err.message : "Erro ao iniciar servidor MQTT.",
                "error"
            );
        }
    };

    const handleReadModbus = async () => {
        try {
            await triggerModbusRead({
                ip: modbusIp.trim(),
                port: Number(modbusPort) || 502,
                register: Number(modbusReg) || 0,
                count: 1,
            });
            onRefreshTelemetry();
            notify(
                "Leitura Modbus Concluída",
                `Registrador lido de ${modbusIp}:${modbusPort}.`,
                "success"
            );
        } catch (err) {
            notify(
                "Erro de Leitura Modbus",
                err instanceof Error ? err.message : "Falha ao ler registrador Modbus/TCP.",
                "error"
            );
        }
    };

    const handleSendSimulatedPacket = async (customVal?: number) => {
        if (!simAddress.trim()) return;
        const raw = customVal !== undefined ? customVal : Number(simValue);
        const finalValue =
            !Number.isNaN(raw) && String(simValue).trim() !== "" ? raw : simValue;

        await publishTelemetryPacket({
            address: simAddress.trim(),
            value: finalValue,
            protocol: "http",
            forcePersist: simPersist,
        });

        onRefreshTelemetry();
    };

    const getWidgetIcon = (type: WidgetType) => {
        if (type === "value_card")
            return <Hash size={15} className="text-neutral-600 dark:text-neutral-300" />;
        if (type === "line_chart")
            return <Activity size={15} className="text-blue-600 dark:text-blue-400" />;
        if (type === "gauge")
            return <Gauge size={15} className="text-neutral-600 dark:text-neutral-300" />;
        if (type === "status_led")
            return <Power size={15} className="text-emerald-600 dark:text-emerald-400" />;
        if (type === "setpoint_control")
            return <SlidersHorizontal size={15} className="text-amber-600 dark:text-amber-400" />;
        if (type === "setpoint_schedule")
            return <ListOrdered size={15} className="text-amber-600 dark:text-amber-400" />;
        return <Table size={15} className="text-neutral-600 dark:text-neutral-300" />;
    };

    return (
        <aside className="w-80 bg-white dark:bg-[#111317] border-l border-neutral-200/90 dark:border-neutral-800/90 flex flex-col shrink-0 transition-colors duration-150">
            <div className="p-2.5 border-b border-neutral-200/80 dark:border-neutral-800/80 bg-white dark:bg-[#111317]">
                <div className="grid grid-cols-2 bg-[#f4f5f7] dark:bg-neutral-900 p-1 rounded-xl gap-1 border border-neutral-200/60 dark:border-neutral-800">
                    <button
                        type="button"
                        onClick={() => setTab("store")}
                        className={`py-1.5 text-xs font-semibold rounded-lg transition-colors duration-150 ${
                            tab === "store"
                                ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                                : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                        }`}
                    >
                        Instrumentos
                    </button>
                    <button
                        type="button"
                        onClick={() => setTab("broker")}
                        className={`py-1.5 text-xs font-semibold rounded-lg transition-colors duration-150 ${
                            tab === "broker"
                                ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                                : "text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                        }`}
                    >
                        Canais ({channels.length})
                    </button>
                </div>
            </div>

            {tab === "store" ? (
                <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-2.5">
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        Arraste um instrumento para a grade ou clique para inseri-lo no painel.
                    </p>

                    {WIDGET_CATALOG.map((item) => (
                        <div
                            key={item.type}
                            draggable
                            onDragStart={(e) => {
                                e.dataTransfer.setData("application/widget-type", item.type);
                                e.dataTransfer.effectAllowed = "copy";
                            }}
                            onClick={() => onAddWidget(item)}
                            className="p-3.5 rounded-xl bg-[#f8f9fa] dark:bg-neutral-900/80 border border-neutral-200/90 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600 cursor-grab active:cursor-grabbing transition-colors duration-150 flex flex-col gap-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                        >
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2 font-semibold text-xs text-neutral-900 dark:text-neutral-100">
                                    {getWidgetIcon(item.type)}
                                    <span>{item.title}</span>
                                </div>
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300">
                                    {item.defaultW}×{item.defaultH}
                                </span>
                            </div>
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
                                {item.description}
                            </p>
                        </div>
                    ))}
                </div>
            ) : (
                <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5 text-xs">
                    <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[#f8f9fa] dark:bg-neutral-900/70 border border-neutral-200/90 dark:border-neutral-800">
                        <div className="flex items-center gap-1.5 font-semibold text-neutral-800 dark:text-neutral-200">
                            <Wifi size={13} />
                            <span>Receptor UDP (UdpPublisher)</span>
                        </div>
                        <div className="flex gap-1.5">
                            <input
                                type="number"
                                value={newUdpPort}
                                onChange={(e) => setNewUdpPort(e.target.value)}
                                placeholder="Porta (4500)"
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 font-mono text-xs"
                            />
                            <button
                                type="button"
                                onClick={handleOpenUdpPort}
                                className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 font-semibold text-xs transition-colors"
                            >
                                Abrir Porta
                            </button>
                        </div>

                        {udpPorts.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-0.5">
                                {udpPorts.map((p) => (
                                    <span
                                        key={p}
                                        className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 font-mono text-[10px]"
                                    >
                                        udp:{p}
                                        <button
                                            type="button"
                                            onClick={() => handleCloseUdpPort(p)}
                                            className="hover:text-red-500"
                                            title="Fechar porta UDP"
                                        >
                                            <X size={11} />
                                        </button>
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[#f8f9fa] dark:bg-neutral-900/70 border border-neutral-200/90 dark:border-neutral-800">
                        <div className="flex items-center justify-between">
                            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                                Broker MQTT (MqttPublisher)
                            </span>
                            {mqttPort && (
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                    • TCP :{mqttPort}
                                </span>
                            )}
                        </div>
                        <div className="flex gap-1.5">
                            <input
                                type="number"
                                value={newMqttPort}
                                onChange={(e) => setNewMqttPort(e.target.value)}
                                disabled={Boolean(mqttPort)}
                                placeholder="Porta (1883)"
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 font-mono text-xs disabled:opacity-50"
                            />
                            <button
                                type="button"
                                onClick={handleToggleMqttBroker}
                                className={`px-3 py-1.5 rounded-lg font-semibold text-xs transition-colors ${
                                    mqttPort
                                        ? "bg-red-600 hover:bg-red-500 text-white"
                                        : "bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900"
                                }`}
                            >
                                {mqttPort ? "Parar" : "Iniciar"}
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[#f8f9fa] dark:bg-neutral-900/70 border border-neutral-200/90 dark:border-neutral-800">
                        <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                            Cliente Modbus/TCP (FC 0x03)
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                            <input
                                type="text"
                                value={modbusIp}
                                onChange={(e) => setModbusIp(e.target.value)}
                                placeholder="IP"
                                className="col-span-2 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 font-mono text-xs"
                            />
                            <input
                                type="number"
                                value={modbusPort}
                                onChange={(e) => setModbusPort(e.target.value)}
                                placeholder="502"
                                className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 font-mono text-xs"
                            />
                        </div>
                        <div className="flex gap-1.5">
                            <input
                                type="number"
                                value={modbusReg}
                                onChange={(e) => setModbusReg(e.target.value)}
                                placeholder="Reg (0)"
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 font-mono text-xs"
                            />
                            <button
                                type="button"
                                onClick={handleReadModbus}
                                className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 font-semibold text-xs transition-colors"
                            >
                                Ler Reg
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-[#f8f9fa] dark:bg-neutral-900/70 border border-neutral-200/90 dark:border-neutral-800">
                        <div className="flex items-center gap-1.5 font-semibold text-neutral-800 dark:text-neutral-200">
                            <Send size={13} />
                            <span>Gerador de Sinal de Teste</span>
                        </div>
                        <input
                            type="text"
                            value={simAddress}
                            onChange={(e) => setSimAddress(e.target.value)}
                            placeholder="Endereço (ex: planta/motor1/rpm)"
                            className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 font-mono text-xs"
                        />
                        <div className="flex gap-1.5">
                            <input
                                type="text"
                                value={simValue}
                                onChange={(e) => setSimValue(e.target.value)}
                                placeholder="Valor"
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 font-mono text-xs"
                            />
                            <button
                                type="button"
                                onClick={() => handleSendSimulatedPacket()}
                                className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 font-semibold transition-colors"
                            >
                                Publicar
                            </button>
                        </div>
                        <div className="flex items-center justify-between mt-0.5">
                            <label className="flex items-center gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-400 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={simPersist}
                                    onChange={(e) => setSimPersist(e.target.checked)}
                                />
                                Gravar série temporal
                            </label>
                            <button
                                type="button"
                                onClick={() => {
                                    const randomVal = Number(
                                        (Math.sin(Date.now() / 1000) * 50 + 50).toFixed(1)
                                    );
                                    setSimValue(String(randomVal));
                                    handleSendSimulatedPacket(randomVal);
                                }}
                                className="text-[11px] text-neutral-700 dark:text-neutral-300 hover:underline font-semibold"
                            >
                                + Amostra Senoidal
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-neutral-700 dark:text-neutral-300 uppercase text-[11px] tracking-wider">
                            <Radio size={13} />
                            <span>Variáveis Ativas ({channels.length})</span>
                        </div>

                        {channels.length === 0 ? (
                            <p className="text-[11px] text-neutral-500">
                                Nenhum endereço registrado no broker.
                            </p>
                        ) : (
                            channels.map((ch) => (
                                <div
                                    key={ch.address}
                                    className="p-3 rounded-xl border border-neutral-200/90 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-900/70 flex flex-col gap-1.5"
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200 truncate">
                                            {ch.address}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                onTogglePersist(ch.address, !ch.persistHistory)
                                            }
                                            className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono border ${
                                                ch.persistHistory
                                                    ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800"
                                                    : "bg-white text-neutral-500 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700"
                                            }`}
                                        >
                                            <Database size={10} />
                                            {ch.persistHistory ? "HIST: ON" : "HIST: OFF"}
                                        </button>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500">
                                        <span className="truncate max-w-36 text-neutral-900 dark:text-neutral-100 font-bold tabular-nums">
                                            {JSON.stringify(ch.lastValue)}
                                        </span>
                                        <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-neutral-800 border border-neutral-200/60 dark:border-neutral-700">
                                            {ch.protocol}
                                        </span>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </aside>
    );
}
export { WIDGET_CATALOG, type IWidgetStoreItem };
