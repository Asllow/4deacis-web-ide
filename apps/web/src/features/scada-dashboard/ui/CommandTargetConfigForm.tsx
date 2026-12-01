"use client";

/**
 * @module @4diac/web/features/scada-dashboard/ui/CommandTargetConfigForm
 * @description Formulário reutilizável de configuração de destino e protocolo de comando SCADA
 * (`UDP`, `Modbus/TCP`, `MQTT`, `Siemens S7` e `Broker Interno`), compartilhado entre os widgets
 * de setpoint único e setpoint variável programado.
 */

import { useId, useState, type ReactNode } from "react";
import type { CommandProtocol, ICommandTarget, IWidgetConfig } from "@4diac/shared";

export const INPUT_CLASS =
    "w-full px-2 py-1 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-[11px] font-mono text-neutral-900 dark:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400";

export const LABEL_CLASS =
    "text-[10px] font-medium text-neutral-600 dark:text-neutral-400 leading-tight";

/**
 * Gera a configuração de destino padrão para cada protocolo suportado.
 */
export function getDefaultCommandTarget(
    protocol: CommandProtocol,
    fallbackAddress?: string,
    preserveIp?: string
): ICommandTarget {
    if (protocol === "modbus") {
        return {
            protocol: "modbus",
            ip: preserveIp || "192.168.1.100",
            port: 502,
            unitId: 1,
            register: 0,
            encoding: "int16",
        };
    }
    if (protocol === "mqtt") {
        return {
            protocol: "mqtt",
            mode: "embedded",
            topic: fallbackAddress || "planta/setpoint",
            ip: preserveIp || "192.168.1.100",
            port: 1883,
            encoding: "ascii",
        };
    }
    if (protocol === "s7") {
        return {
            protocol: "s7",
            ip: preserveIp || "192.168.0.10",
            port: 102,
            rack: 0,
            slot: 2,
            tag: "QW272",
            dataType: "auto",
        };
    }
    if (protocol === "internal") {
        return {
            protocol: "internal",
            address: fallbackAddress || "planta/setpoint",
        };
    }
    return {
        protocol: "udp",
        ip: preserveIp || "192.168.1.100",
        port: 5000,
        encoding: "float32_le",
    };
}

/**
 * Formata o selo compacto do protocolo e destino exibido no cabeçalho do widget.
 */
export function formatCommandBadge(target: ICommandTarget): string {
    if (target.protocol === "udp") return `UDP :${target.port}`;
    if (target.protocol === "modbus") return `MB R${target.register}`;
    if (target.protocol === "mqtt") return "MQTT";
    if (target.protocol === "s7") {
        const tag = target.tag.trim().toUpperCase();
        return `S7 ${tag || "?"}`;
    }
    return "INT";
}

/**
 * Formata a linha resumida de destino exibida no rodapé operacional.
 */
export function formatCommandDestination(target: ICommandTarget): string {
    if (target.protocol === "udp") return `${target.ip}:${target.port}`;
    if (target.protocol === "modbus") return `${target.ip}:${target.port} · R${target.register}`;
    if (target.protocol === "mqtt") {
        return target.mode === "external"
            ? `${target.ip || "broker"}:${target.port ?? 1883} · ${target.topic}`
            : `Broker · ${target.topic}`;
    }
    if (target.protocol === "s7") {
        return `${target.ip}:${target.port} · R${target.rack}/S${target.slot}`;
    }
    return target.address;
}

export interface INumericFieldProps {
    id: string;
    name: string;
    value: number;
    fallback: number;
    min?: number;
    max?: number;
    step?: number | "any";
    integer?: boolean;
    disabled?: boolean;
    ariaLabel?: string;
    onCommit: (next: number) => void;
}

/**
 * Campo numérico controlado com edição fluida via rascunho local e normalização ao confirmar.
 */
export function NumericField({
    id,
    name,
    value,
    fallback,
    min,
    max,
    step = 1,
    integer = false,
    disabled = false,
    ariaLabel,
    onCommit,
}: INumericFieldProps) {
    const [draft, setDraft] = useState<string | null>(null);

    const clampValue = (num: number) => {
        let next = integer ? Math.round(num) : num;
        if (min !== undefined) next = Math.max(min, next);
        if (max !== undefined) next = Math.min(max, next);
        return next;
    };

    return (
        <input
            id={id}
            name={name}
            type="number"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            aria-label={ariaLabel}
            value={draft ?? String(value)}
            onFocus={() => setDraft(String(value))}
            onChange={(e) => {
                const raw = e.target.value;
                setDraft(raw);
                if (raw.trim() === "" || raw === "-") return;
                const num = Number(raw);
                if (Number.isFinite(num)) {
                    onCommit(clampValue(num));
                }
            }}
            onBlur={() => {
                const raw = draft ?? String(value);
                const num = Number(raw);
                const resolved =
                    raw.trim() === "" || !Number.isFinite(num) ? fallback : clampValue(num);
                onCommit(resolved);
                setDraft(null);
            }}
            className={`${INPUT_CLASS} disabled:opacity-50 disabled:cursor-not-allowed`}
        />
    );
}

export interface CommandTargetConfigFormProps {
    widget: IWidgetConfig;
    onUpdate: (updated: IWidgetConfig) => void;
    sectionTitle?: string;
    children?: ReactNode;
}

/**
 * Painel de configuração de protocolo de saída, espelhamento no broker e opções extras do instrumento.
 */
export function CommandTargetConfigForm({
    widget,
    onUpdate,
    sectionTitle = "Opções do Instrumento",
    children,
}: CommandTargetConfigFormProps) {
    const idPrefix = useId();
    const target =
        widget.commandTarget ?? getDefaultCommandTarget("udp", widget.address || "planta/setpoint");
    const mirrorToBroker = widget.options?.mirrorToBroker !== false;

    const protoId = `${idPrefix}-protocol`;
    const s7TagHelpId = `${idPrefix}-s7-tag-help`;
    const mirrorCheckId = `${idPrefix}-mirror-broker`;

    const updateTarget = (nextTarget: ICommandTarget) => {
        onUpdate({
            ...widget,
            commandTarget: nextTarget,
        });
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

    const handleProtocolChange = (nextProtocol: CommandProtocol) => {
        const currentIp =
            "ip" in target && !(nextProtocol === "s7" && target.ip === "192.168.1.100")
                ? target.ip
                : undefined;
        updateTarget(getDefaultCommandTarget(nextProtocol, widget.address, currentIp));
    };

    return (
        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 flex flex-col gap-2.5 text-[11px]">
            <div className="flex flex-col gap-1">
                <label htmlFor={protoId} className={LABEL_CLASS}>
                    Protocolo de Saída
                </label>
                <select
                    id={protoId}
                    name="protocol"
                    value={target.protocol}
                    onChange={(e) => handleProtocolChange(e.target.value as CommandProtocol)}
                    className={INPUT_CLASS}
                >
                    <option value="udp">UDP (UdpSubscriber ESP32)</option>
                    <option value="modbus">Modbus/TCP (FC 0x06 / 0x10)</option>
                    <option value="mqtt">MQTT (Broker Embarcado / Externo)</option>
                    <option value="s7">Siemens S7 (ISO-on-TCP :102)</option>
                    <option value="internal">Broker Interno SCADA</option>
                </select>
            </div>

            {target.protocol === "udp" && (
                <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex flex-col gap-1 col-span-2 sm:col-span-1">
                        <label htmlFor={`${idPrefix}-udp-ip`} className={LABEL_CLASS}>
                            IP Destino
                        </label>
                        <input
                            id={`${idPrefix}-udp-ip`}
                            name="ip"
                            type="text"
                            value={target.ip}
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={(e) => updateTarget({ ...target, ip: e.target.value })}
                            className={INPUT_CLASS}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-udp-port`} className={LABEL_CLASS}>
                            Porta
                        </label>
                        <NumericField
                            id={`${idPrefix}-udp-port`}
                            name="port"
                            value={target.port}
                            fallback={5000}
                            min={1}
                            max={65535}
                            integer
                            onCommit={(port) => updateTarget({ ...target, port })}
                        />
                    </div>
                    <div className="flex flex-col gap-1 col-span-2">
                        <label htmlFor={`${idPrefix}-udp-enc`} className={LABEL_CLASS}>
                            Formato do Pacote
                        </label>
                        <select
                            id={`${idPrefix}-udp-enc`}
                            name="encoding"
                            value={target.encoding}
                            onChange={(e) =>
                                updateTarget({
                                    ...target,
                                    encoding: e.target.value as
                                        | "float32_le"
                                        | "int32_le"
                                        | "ascii",
                                })
                            }
                            className={INPUT_CLASS}
                        >
                            <option value="float32_le">Float32 LE (4 bytes)</option>
                            <option value="int32_le">Int32 LE (4 bytes)</option>
                            <option value="ascii">Texto ASCII</option>
                        </select>
                    </div>
                </div>
            )}

            {target.protocol === "modbus" && (
                <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-mb-ip`} className={LABEL_CLASS}>
                            IP Modbus
                        </label>
                        <input
                            id={`${idPrefix}-mb-ip`}
                            name="ip"
                            type="text"
                            value={target.ip}
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={(e) => updateTarget({ ...target, ip: e.target.value })}
                            className={INPUT_CLASS}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-mb-port`} className={LABEL_CLASS}>
                            Porta
                        </label>
                        <NumericField
                            id={`${idPrefix}-mb-port`}
                            name="port"
                            value={target.port}
                            fallback={502}
                            min={1}
                            max={65535}
                            integer
                            onCommit={(port) => updateTarget({ ...target, port })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-mb-unit`} className={LABEL_CLASS}>
                            Unit ID
                        </label>
                        <NumericField
                            id={`${idPrefix}-mb-unit`}
                            name="unitId"
                            value={target.unitId}
                            fallback={1}
                            min={0}
                            max={255}
                            integer
                            onCommit={(unitId) => updateTarget({ ...target, unitId })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-mb-reg`} className={LABEL_CLASS}>
                            Registrador
                        </label>
                        <NumericField
                            id={`${idPrefix}-mb-reg`}
                            name="register"
                            value={target.register}
                            fallback={0}
                            min={0}
                            max={65535}
                            integer
                            onCommit={(register) => updateTarget({ ...target, register })}
                        />
                    </div>
                    <div className="flex flex-col gap-1 col-span-2">
                        <label htmlFor={`${idPrefix}-mb-enc`} className={LABEL_CLASS}>
                            Formato / Função
                        </label>
                        <select
                            id={`${idPrefix}-mb-enc`}
                            name="encoding"
                            value={target.encoding}
                            onChange={(e) =>
                                updateTarget({
                                    ...target,
                                    encoding: e.target.value as
                                        | "int16"
                                        | "uint16"
                                        | "float32_be",
                                })
                            }
                            className={INPUT_CLASS}
                        >
                            <option value="int16">Int16 (FC 0x06)</option>
                            <option value="uint16">UInt16 (FC 0x06)</option>
                            <option value="float32_be">Float32 BE (FC 0x10)</option>
                        </select>
                    </div>
                </div>
            )}

            {target.protocol === "mqtt" && (
                <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex flex-col gap-1 col-span-2">
                        <label htmlFor={`${idPrefix}-mqtt-mode`} className={LABEL_CLASS}>
                            Modo do Broker
                        </label>
                        <select
                            id={`${idPrefix}-mqtt-mode`}
                            name="mode"
                            value={target.mode}
                            onChange={(e) =>
                                updateTarget({
                                    ...target,
                                    mode: e.target.value as "embedded" | "external",
                                })
                            }
                            className={INPUT_CLASS}
                        >
                            <option value="embedded">Broker Embarcado (SCADA)</option>
                            <option value="external">Broker Externo na LAN</option>
                        </select>
                    </div>
                    {target.mode === "external" && (
                        <>
                            <div className="flex flex-col gap-1">
                                <label htmlFor={`${idPrefix}-mqtt-ip`} className={LABEL_CLASS}>
                                    IP Broker
                                </label>
                                <input
                                    id={`${idPrefix}-mqtt-ip`}
                                    name="ip"
                                    type="text"
                                    value={target.ip || ""}
                                    autoCorrect="off"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    onChange={(e) =>
                                        updateTarget({ ...target, ip: e.target.value })
                                    }
                                    className={INPUT_CLASS}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <label htmlFor={`${idPrefix}-mqtt-port`} className={LABEL_CLASS}>
                                    Porta TCP
                                </label>
                                <NumericField
                                    id={`${idPrefix}-mqtt-port`}
                                    name="port"
                                    value={target.port ?? 1883}
                                    fallback={1883}
                                    min={1}
                                    max={65535}
                                    integer
                                    onCommit={(port) => updateTarget({ ...target, port })}
                                />
                            </div>
                        </>
                    )}
                    <div className="flex flex-col gap-1 col-span-2">
                        <label htmlFor={`${idPrefix}-mqtt-topic`} className={LABEL_CLASS}>
                            Tópico MQTT
                        </label>
                        <input
                            id={`${idPrefix}-mqtt-topic`}
                            name="topic"
                            type="text"
                            value={target.topic}
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={(e) => updateTarget({ ...target, topic: e.target.value })}
                            className={INPUT_CLASS}
                        />
                    </div>
                    <div className="flex flex-col gap-1 col-span-2">
                        <label htmlFor={`${idPrefix}-mqtt-enc`} className={LABEL_CLASS}>
                            Formato do Payload
                        </label>
                        <select
                            id={`${idPrefix}-mqtt-enc`}
                            name="encoding"
                            value={target.encoding}
                            onChange={(e) =>
                                updateTarget({
                                    ...target,
                                    encoding: e.target.value as "ascii" | "float32_le",
                                })
                            }
                            className={INPUT_CLASS}
                        >
                            <option value="ascii">Texto ASCII</option>
                            <option value="float32_le">Float32 LE (4 bytes)</option>
                        </select>
                    </div>
                </div>
            )}

            {target.protocol === "s7" && (
                <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-s7-ip`} className={LABEL_CLASS}>
                            IP CLP Siemens
                        </label>
                        <input
                            id={`${idPrefix}-s7-ip`}
                            name="ip"
                            type="text"
                            value={target.ip}
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={(e) => updateTarget({ ...target, ip: e.target.value })}
                            className={INPUT_CLASS}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-s7-port`} className={LABEL_CLASS}>
                            Porta
                        </label>
                        <NumericField
                            id={`${idPrefix}-s7-port`}
                            name="port"
                            value={target.port}
                            fallback={102}
                            min={1}
                            max={65535}
                            integer
                            onCommit={(port) => updateTarget({ ...target, port })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-s7-rack`} className={LABEL_CLASS}>
                            Rack
                        </label>
                        <NumericField
                            id={`${idPrefix}-s7-rack`}
                            name="rack"
                            value={target.rack}
                            fallback={0}
                            min={0}
                            max={7}
                            integer
                            onCommit={(rack) => updateTarget({ ...target, rack })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label htmlFor={`${idPrefix}-s7-slot`} className={LABEL_CLASS}>
                            Slot
                        </label>
                        <NumericField
                            id={`${idPrefix}-s7-slot`}
                            name="slot"
                            value={target.slot}
                            fallback={2}
                            min={0}
                            max={31}
                            integer
                            onCommit={(slot) => updateTarget({ ...target, slot })}
                        />
                    </div>
                    <div className="flex flex-col gap-1 col-span-2">
                        <label htmlFor={`${idPrefix}-s7-tag`} className={LABEL_CLASS}>
                            Tag S7
                        </label>
                        <input
                            id={`${idPrefix}-s7-tag`}
                            name="tag"
                            type="text"
                            value={target.tag}
                            aria-describedby={s7TagHelpId}
                            autoCorrect="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={(e) => updateTarget({ ...target, tag: e.target.value })}
                            className={INPUT_CLASS}
                        />
                        <p
                            id={s7TagHelpId}
                            className="text-[10px] text-neutral-500 dark:text-neutral-400 leading-snug"
                        >
                            Ex.: QX0.2, QW272, MD40, DB1.DBW6, DB1.DBD0
                        </p>
                    </div>
                    <div className="flex flex-col gap-1 col-span-2">
                        <label htmlFor={`${idPrefix}-s7-type`} className={LABEL_CLASS}>
                            Tipo de Dado
                        </label>
                        <select
                            id={`${idPrefix}-s7-type`}
                            name="dataType"
                            value={target.dataType}
                            onChange={(e) =>
                                updateTarget({
                                    ...target,
                                    dataType: e.target.value as
                                        | "auto"
                                        | "int16"
                                        | "uint16"
                                        | "dint"
                                        | "real"
                                        | "bit",
                                })
                            }
                            className={INPUT_CLASS}
                        >
                            <option value="auto">Auto (pela tag)</option>
                            <option value="int16">Int16 (Word)</option>
                            <option value="uint16">UInt16 (Word)</option>
                            <option value="dint">DInt (Int32)</option>
                            <option value="real">Real (Float32)</option>
                            <option value="bit">Bit (0 ou 1)</option>
                        </select>
                    </div>
                </div>
            )}

            {target.protocol === "internal" && (
                <div className="flex flex-col gap-1">
                    <label htmlFor={`${idPrefix}-int-addr`} className={LABEL_CLASS}>
                        Endereço / Tag Interna
                    </label>
                    <input
                        id={`${idPrefix}-int-addr`}
                        name="address"
                        type="text"
                        value={target.address}
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        onChange={(e) => {
                            const nextAddress = e.target.value;
                            onUpdate({
                                ...widget,
                                address: nextAddress,
                                commandTarget: { ...target, address: nextAddress },
                            });
                        }}
                        className={INPUT_CLASS}
                    />
                </div>
            )}

            <div className="pt-1.5 border-t border-neutral-200/80 dark:border-neutral-800/80 flex flex-col gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                    {sectionTitle}
                </span>

                {children}

                {target.protocol !== "internal" && (
                    <div className="flex flex-col gap-1.5">
                        <label
                            htmlFor={mirrorCheckId}
                            className="flex items-center gap-2 text-[11px] text-neutral-700 dark:text-neutral-300 cursor-pointer"
                        >
                            <input
                                id={mirrorCheckId}
                                type="checkbox"
                                checked={mirrorToBroker}
                                onChange={(e) =>
                                    updateOptions({ mirrorToBroker: e.target.checked })
                                }
                                className="accent-blue-600 dark:accent-blue-400"
                            />
                            Espelhar no Broker / Histórico
                        </label>
                        {mirrorToBroker && (
                            <div className="flex flex-col gap-1">
                                <label
                                    htmlFor={`${idPrefix}-mirror-addr`}
                                    className={LABEL_CLASS}
                                >
                                    Tag de Espelhamento (SCADA)
                                </label>
                                <input
                                    id={`${idPrefix}-mirror-addr`}
                                    name="mirrorAddress"
                                    type="text"
                                    value={widget.address}
                                    autoCorrect="off"
                                    autoCapitalize="none"
                                    spellCheck={false}
                                    onChange={(e) =>
                                        onUpdate({ ...widget, address: e.target.value })
                                    }
                                    className={INPUT_CLASS}
                                />
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
