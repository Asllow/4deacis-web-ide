/**
 * @module @4diac/api/modules/telemetry/domain/telemetry.entity
 * @description Entidades, funções puras de decodificação de protocolos industriais (UDP, MQTT)
 * e interfaces de portas para o domínio de Telemetria.
 */

import type {
    ICommandTarget,
    IIngestTelemetryInput,
    IModbusReadOptions,
    IS7CommandTarget,
    ITelemetryChannel,
    ITelemetryPoint,
    TelemetryDataType,
} from "@4diac/shared";

/**
 * Regra pura de domínio: infere o tipo semântico (`number`, `boolean`, `string`, `json`)
 * a partir de uma amostra arbitrária recebida pelo Broker.
 *
 * @param value - Valor bruto decodificado.
 * @returns Tipo de dado catalogado para o canal.
 */
export function inferTelemetryDataType(value: unknown): TelemetryDataType {
    if (typeof value === "number") return "number";
    if (typeof value === "boolean") return "boolean";
    if (typeof value === "string") return "string";
    return "json";
}

/**
 * Regra pura de domínio: interpreta um payload textual (ex.: recebido via MQTT ou UDP)
 * convertendo booleanos, números e estruturas JSON quando apropriado.
 *
 * @param raw - String bruta recebida.
 * @returns Valor tipado correspondente.
 */
export function parseTelemetryStringValue(raw: string): unknown {
    const trimmed = raw.trim();
    if (trimmed === "true") return true;
    if (trimmed === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
    if (
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"))
    ) {
        try {
            return JSON.parse(trimmed);
        } catch {
            return trimmed;
        }
    }
    return trimmed;
}

/**
 * Regra pura de domínio: decodifica um datagrama UDP (JSON, chave=valor, ASCII numérico ou
 * pacote binário de 4 bytes Float32/Int32 Little-Endian gerado pelo `UdpPublisher` do ESP32).
 *
 * @param buf - Buffer bruto recebido no socket UDP.
 * @param port - Porta local onde o pacote foi recebido.
 * @param remoteAddress - Endereço IPv4 do remetente.
 * @returns Par `{ address, value }` pronto para ingestão no Broker Dinâmico.
 */
export function parseUdpDatagramPayload(
    buf: Buffer,
    port: number,
    remoteAddress: string
): { address: string; value: unknown } {
    const text = buf.toString("utf-8").trim();

    if (text.startsWith("{") && text.endsWith("}")) {
        try {
            const parsed = JSON.parse(text) as Record<string, unknown>;
            if (typeof parsed.address === "string" && parsed.value !== undefined) {
                return { address: parsed.address, value: parsed.value };
            }
            return { address: `udp:${port}`, value: parsed };
        } catch {
            // Segue para os próximos formatos
        }
    }

    if (text.includes("=") && !text.includes(" ")) {
        const [rawAddr, rawVal] = text.split("=", 2);
        const num = Number(rawVal);
        return {
            address: rawAddr.trim() || `udp:${port}`,
            value: !Number.isNaN(num) && rawVal.trim() !== "" ? num : rawVal.trim(),
        };
    }

    if (/^-?\d+(\.\d+)?$/.test(text)) {
        return {
            address: `udp:${port}`,
            value: Number(text),
        };
    }

    if (buf.length === 4) {
        const floatVal = buf.readFloatLE(0);
        if (
            Number.isFinite(floatVal) &&
            Math.abs(floatVal) < 1e9 &&
            (floatVal === 0 || Math.abs(floatVal) > 1e-6)
        ) {
            return {
                address: `udp:${port}`,
                value: Number(floatVal.toFixed(4)),
            };
        }
        const intVal = buf.readInt32LE(0);
        return {
            address: `udp:${port}`,
            value: intVal,
        };
    }

    return {
        address: `udp://${remoteAddress}:${port}`,
        value: text || buf.toString("hex"),
    };
}

/**
 * Codifica um valor numérico para envio por datagrama UDP (`float32_le`, `int32_le` ou `ascii`).
 */
export function encodeUdpCommandPayload(
    value: number,
    encoding: "float32_le" | "int32_le" | "ascii"
): Buffer {
    if (encoding === "ascii") {
        return Buffer.from(String(value), "utf-8");
    }
    const buf = Buffer.alloc(4);
    if (encoding === "int32_le") {
        const clamped = Math.min(2_147_483_647, Math.max(-2_147_483_648, Math.round(value)));
        buf.writeInt32LE(clamped, 0);
        return buf;
    }
    buf.writeFloatLE(value, 0);
    return buf;
}

/**
 * Monta um quadro Modbus/TCP `FC 0x06` (Write Single Register) para registrador de 16 bits.
 */
export function buildModbusWriteSingleRegisterFrame(
    unitId: number,
    register: number,
    value: number,
    encoding: "int16" | "uint16"
): Buffer {
    const frame = Buffer.alloc(12);
    frame.writeUInt16BE(1, 0);
    frame.writeUInt16BE(0, 2);
    frame.writeUInt16BE(6, 4);
    frame.writeUInt8(unitId & 0xff, 6);
    frame.writeUInt8(0x06, 7);
    frame.writeUInt16BE(register & 0xffff, 8);
    if (encoding === "uint16") {
        const clamped = Math.min(65535, Math.max(0, Math.round(value)));
        frame.writeUInt16BE(clamped, 10);
    } else {
        const clamped = Math.min(32767, Math.max(-32768, Math.round(value)));
        frame.writeInt16BE(clamped, 10);
    }
    return frame;
}

/**
 * Monta um quadro Modbus/TCP `FC 0x10` (Write Multiple Registers) escrevendo Float32 Big-Endian em 2 registradores.
 */
export function buildModbusWriteFloat32Frame(
    unitId: number,
    register: number,
    value: number
): Buffer {
    const frame = Buffer.alloc(17);
    frame.writeUInt16BE(1, 0);
    frame.writeUInt16BE(0, 2);
    frame.writeUInt16BE(11, 4);
    frame.writeUInt8(unitId & 0xff, 6);
    frame.writeUInt8(0x10, 7);
    frame.writeUInt16BE(register & 0xffff, 8);
    frame.writeUInt16BE(2, 10);
    frame.writeUInt8(4, 12);
    frame.writeFloatBE(value, 13);
    return frame;
}

/**
 * Codifica o campo `Remaining Length` conforme especificação MQTT v3.1.1.
 */
export function encodeMqttRemainingLength(length: number): Buffer {
    const bytes: number[] = [];
    let x = Math.max(0, Math.floor(length));
    do {
        let encodedByte = x % 128;
        x = Math.floor(x / 128);
        if (x > 0) {
            encodedByte |= 128;
        }
        bytes.push(encodedByte);
    } while (x > 0);
    return Buffer.from(bytes);
}

/**
 * Monta um pacote MQTT v3.1.1 `CONNECT` com Clean Session.
 */
export function buildMqttConnectPacket(clientId: string): Buffer {
    const clientBuf = Buffer.from(clientId, "utf-8");
    const variableHeader = Buffer.from([
        0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x04, 0x02, 0x00, 0x3c,
    ]);
    const payload = Buffer.alloc(2 + clientBuf.length);
    payload.writeUInt16BE(clientBuf.length, 0);
    clientBuf.copy(payload, 2);

    const remaining = Buffer.concat([variableHeader, payload]);
    return Buffer.concat([
        Buffer.from([0x10]),
        encodeMqttRemainingLength(remaining.length),
        remaining,
    ]);
}

/**
 * Monta um pacote MQTT v3.1.1 `PUBLISH` (QoS 0).
 */
export function buildMqttPublishPacket(topic: string, payload: Buffer): Buffer {
    const topicBuf = Buffer.from(topic, "utf-8");
    const topicHeader = Buffer.alloc(2 + topicBuf.length);
    topicHeader.writeUInt16BE(topicBuf.length, 0);
    topicBuf.copy(topicHeader, 2);

    const body = Buffer.concat([topicHeader, payload]);
    return Buffer.concat([
        Buffer.from([0x30]),
        encodeMqttRemainingLength(body.length),
        body,
    ]);
}

/**
 * Monta o pacote MQTT v3.1.1 `DISCONNECT`.
 */
export function buildMqttDisconnectPacket(): Buffer {
    return Buffer.from([0xe0, 0x00]);
}

/**
 * Avalia se um tópico MQTT publicado corresponde a um filtro de inscrição com suporte a `+` e `#`.
 */
export function matchMqttTopicFilter(filter: string, topic: string): boolean {
    if (filter === topic) return true;
    if (topic.startsWith("$") && (filter.startsWith("+") || filter.startsWith("#"))) {
        return false;
    }

    const filterParts = filter.split("/");
    const topicParts = topic.split("/");

    for (let i = 0; i < filterParts.length; i += 1) {
        const f = filterParts[i];
        if (f === "#") {
            return i === filterParts.length - 1;
        }
        if (i >= topicParts.length) {
            return false;
        }
        if (f !== "+" && f !== topicParts[i]) {
            return false;
        }
    }

    return filterParts.length === topicParts.length;
}

/**
 * Resolve o endereço padrão no Broker Dinâmico para espelhamento de comandos enviados pelo SCADA.
 */
export function resolveCommandDefaultAddress(target: ICommandTarget): string {
    if (target.protocol === "udp") {
        return `udp://${target.ip}:${target.port}`;
    }
    if (target.protocol === "modbus") {
        return `modbus://${target.ip}:${target.port}/reg/${target.register}`;
    }
    if (target.protocol === "mqtt") {
        return target.topic;
    }
    if (target.protocol === "s7") {
        return `s7://${target.ip}/${target.tag.trim().toUpperCase()}`;
    }
    return target.address;
}

/**
 * Porta de saída (Repository Port) para persistência de canais e séries temporais de telemetria.
 */
export interface ITelemetryRepositoryPort {
    /**
     * Busca um canal ativo pelo seu endereço/tag.
     *
     * @param address - Endereço do canal.
     * @returns Canal encontrado ou `null`.
     */
    findChannelByAddress(address: string): Promise<ITelemetryChannel | null>;

    /**
     * Lista todos os canais de telemetria ordenados por atualização mais recente.
     *
     * @returns Lista de canais ativos.
     */
    findAllChannels(): Promise<ITelemetryChannel[]>;

    /**
     * Atualiza ou cria (upsert) o estado atual de um canal de telemetria.
     *
     * @param channel - Estado consolidado do canal.
     */
    upsertChannel(channel: ITelemetryChannel): Promise<void>;

    /**
     * Altera exclusivamente a flag `persistHistory` de um canal (criando-o caso ainda não exista).
     *
     * @param address - Endereço do canal.
     * @param persistHistory - Novo estado booleano de gravação histórica.
     */
    updateChannelPersistence(address: string, persistHistory: boolean): Promise<void>;

    /**
     * Insere uma amostra na série temporal histórica (`telemetry_history`).
     *
     * @param point - Amostra com carimbo de tempo.
     */
    insertHistoryPoint(point: ITelemetryPoint): Promise<void>;

    /**
     * Consulta amostras históricas de um canal em ordem cronológica crescente.
     * Quando `limit` é omitido, retorna toda a série persistida no banco.
     *
     * @param address - Endereço do canal.
     * @param limit - Quantidade máxima opcional de amostras recentes.
     * @returns Lista de amostras históricas.
     */
    findHistoryByAddress(address: string, limit?: number): Promise<ITelemetryPoint[]>;

    /**
     * Retorna a quantidade total de amostras históricas persistidas para o canal.
     *
     * @param address - Endereço do canal.
     * @returns Contagem total de registros em `telemetry_history`.
     */
    countHistoryByAddress(address: string): Promise<number>;
}

/**
 * Porta de saída para gerenciamento de sockets receptores UDP.
 */
export interface IUdpDaemonPort {
    startListening(port: number): Promise<{ port: number; status: string }>;
    stopListening(port: number): boolean;
    getActivePorts(): number[];
}

/**
 * Opções de escrita de registradores Holding via Modbus/TCP.
 */
export interface IModbusWriteOptions {
    ip: string;
    port: number;
    unitId: number;
    register: number;
    value: number;
    encoding: "int16" | "uint16" | "float32_be";
}

/**
 * Opções de escrita direta em tag Siemens S7 via ISO-on-TCP.
 */
export interface IS7WriteOptions {
    ip: string;
    port: number;
    rack: number;
    slot: number;
    tag: string;
    value: number;
    dataType: IS7CommandTarget["dataType"];
}

/**
 * Porta de saída para gerenciamento do Broker TCP MQTT v3.1.1 embarcado.
 */
export interface IMqttBrokerPort {
    startBroker(port?: number): Promise<{ port: number; status: string }>;
    stopBroker(): boolean;
    getActivePort(): number | null;
    publishMessage(topic: string, payload: Buffer): { deliveredClients: number };
}

/**
 * Porta de saída para leitura e escrita em registradores Holding via Modbus/TCP.
 */
export interface IModbusClientPort {
    readHoldingRegisters(options: IModbusReadOptions): Promise<{
        registers: number[];
        channel: ITelemetryChannel;
    }>;
    writeHoldingRegister(options: IModbusWriteOptions): Promise<{ functionCode: number }>;
}

/**
 * Porta de saída para transmissão de datagramas UDP de comando.
 */
export interface IUdpCommandSenderPort {
    sendDatagram(options: { ip: string; port: number; payload: Buffer }): Promise<{
        bytesSent: number;
    }>;
}

/**
 * Porta de saída para publicação MQTT em broker externo na LAN.
 */
export interface IMqttExternalPublisherPort {
    publishToBroker(options: {
        ip: string;
        port: number;
        topic: string;
        payload: Buffer;
    }): Promise<void>;
}

/**
 * Porta de saída para escrita direta em CLPs Siemens S7 via ISO-on-TCP.
 */
export interface IS7ClientPort {
    writeTag(options: IS7WriteOptions): Promise<{ normalizedTag: string; resolvedType: string }>;
}

export type { IIngestTelemetryInput, IModbusReadOptions, ITelemetryChannel, ITelemetryPoint };
