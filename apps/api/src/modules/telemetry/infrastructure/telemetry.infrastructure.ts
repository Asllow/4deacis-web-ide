/**
 * @module @4diac/api/modules/telemetry/infrastructure/telemetry.infrastructure
 * @description Implementações de infraestrutura do módulo `telemetry`:
 * - `MongoTelemetryRepository`: Persistência em `telemetry_channels` e `telemetry_history`
 * - `NodeUdpDaemonAdapter`: Receptor de datagramas UDP (`dgram`)
 * - `NodeEmbeddedMqttBrokerAdapter`: Broker MQTT v3.1.1 embarcado (`net`)
 * - `NodeModbusTcpClientAdapter`: Cliente SCADA Modbus/TCP Function Code 0x03 (`net`)
 * - `TelemetryController`: Controladores HTTP REST
 */

import dgram from "dgram";
import net from "net";
import type {
    IIngestTelemetryInput,
    IModbusReadOptions,
    ITelemetryChannel,
    ITelemetryPoint,
} from "@4diac/shared";
import { getDatabase } from "@/shared/database/mongodb";
import { BadGatewayError, DomainValidationError } from "@/shared/http/errors";
import { handleHttpError, jsonResponse } from "@/shared/http/router";
import { requireAuthenticatedUser } from "@/shared/security/security";
import {
    buildS7CotpConnectRequest,
    buildS7SetupCommRequest,
    buildS7WriteVarRequest,
    parseS7Tag,
    validateS7CotpConnectConfirm,
    validateS7SetupCommResponse,
    validateS7WriteVarResponse,
} from "../domain/s7-protocol";
import {
    buildModbusWriteFloat32Frame,
    buildModbusWriteSingleRegisterFrame,
    buildMqttConnectPacket,
    buildMqttDisconnectPacket,
    buildMqttPublishPacket,
    encodeMqttRemainingLength,
    matchMqttTopicFilter,
    parseTelemetryStringValue,
    parseUdpDatagramPayload,
    type IModbusClientPort,
    type IModbusWriteOptions,
    type IMqttBrokerPort,
    type IMqttExternalPublisherPort,
    type IS7ClientPort,
    type IS7WriteOptions,
    type ITelemetryRepositoryPort,
    type IUdpCommandSenderPort,
    type IUdpDaemonPort,
} from "../domain/telemetry.entity";
import {
    IngestTelemetryUseCase,
    ManageMqttBrokerUseCase,
    ManageUdpDaemonUseCase,
    QueryTelemetryUseCase,
    ReadModbusRegistersUseCase,
    SendTelemetryCommandUseCase,
    UpdateChannelPersistenceUseCase,
} from "../application/telemetry.use-cases";

declare global {
    var _activeUdpSockets: Map<number, dgram.Socket> | undefined;
    var _mqttBrokerServer: net.Server | undefined;
    var _mqttBrokerPort: number | undefined;
    var _mqttSubscribers: Map<net.Socket, Set<string>> | undefined;
    var _mqttClients: Set<net.Socket> | undefined;
}

/**
 * Repositório MongoDB para canais e séries históricas de telemetria.
 */
export class MongoTelemetryRepository implements ITelemetryRepositoryPort {
    public async findChannelByAddress(address: string): Promise<ITelemetryChannel | null> {
        const db = await getDatabase();
        return db
            .collection<ITelemetryChannel & Record<string, unknown>>("telemetry_channels")
            .findOne({ address }, { projection: { _id: 0 } });
    }

    public async findAllChannels(): Promise<ITelemetryChannel[]> {
        const db = await getDatabase();
        return db
            .collection<ITelemetryChannel & Record<string, unknown>>("telemetry_channels")
            .find({}, { projection: { _id: 0 } })
            .sort({ updatedAt: -1 })
            .toArray();
    }

    public async upsertChannel(channel: ITelemetryChannel): Promise<void> {
        const db = await getDatabase();
        await db
            .collection<ITelemetryChannel & Record<string, unknown>>("telemetry_channels")
            .updateOne({ address: channel.address }, { $set: { ...channel } }, { upsert: true });
    }

    public async updateChannelPersistence(address: string, persistHistory: boolean): Promise<void> {
        const db = await getDatabase();
        await db
            .collection<ITelemetryChannel & Record<string, unknown>>("telemetry_channels")
            .updateOne(
                { address },
                {
                    $set: {
                        persistHistory,
                        updatedAt: new Date().toISOString(),
                    },
                    $setOnInsert: {
                        address,
                        lastValue: null,
                        dataType: "number",
                        protocol: "internal",
                    },
                },
                { upsert: true }
            );
    }

    public async insertHistoryPoint(point: ITelemetryPoint): Promise<void> {
        const db = await getDatabase();
        await db
            .collection<ITelemetryPoint & Record<string, unknown>>("telemetry_history")
            .insertOne({ ...point });
    }

    public async findHistoryByAddress(address: string, limit?: number): Promise<ITelemetryPoint[]> {
        const db = await getDatabase();
        const collection = db.collection<ITelemetryPoint & Record<string, unknown>>(
            "telemetry_history"
        );

        if (limit === undefined) {
            return collection
                .find({ address }, { projection: { _id: 0 } })
                .sort({ timestamp: 1 })
                .toArray();
        }

        const points = await collection
            .find({ address }, { projection: { _id: 0 } })
            .sort({ timestamp: -1 })
            .limit(limit)
            .toArray();

        return points.reverse();
    }

    public async countHistoryByAddress(address: string): Promise<number> {
        const db = await getDatabase();
        return db
            .collection<ITelemetryPoint & Record<string, unknown>>("telemetry_history")
            .countDocuments({ address });
    }
}

const defaultTelemetryRepository = new MongoTelemetryRepository();
const defaultIngestUseCase = new IngestTelemetryUseCase(defaultTelemetryRepository);
const defaultPersistenceUseCase = new UpdateChannelPersistenceUseCase(defaultTelemetryRepository);

/**
 * Helper público de alto nível para ingestão programática de pacotes de telemetria.
 *
 * @param input - Dados da amostra recebida.
 * @returns Canal atualizado.
 */
export async function ingestTelemetryPacket(
    input: IIngestTelemetryInput
): Promise<ITelemetryChannel> {
    return defaultIngestUseCase.execute(input);
}

/**
 * Helper público para alteração de persistência histórica de um canal.
 *
 * @param address - Endereço do canal.
 * @param persistHistory - Indica se deve persistir série temporal.
 */
export async function setChannelPersistence(
    address: string,
    persistHistory: boolean
): Promise<void> {
    await defaultPersistenceUseCase.execute({ address, persistHistory });
}

// ============================================================================
// Adaptador 1: Receptor de Datagramas UDP (dgram)
// ============================================================================
function getUdpSocketsMap(): Map<number, dgram.Socket> {
    if (!global._activeUdpSockets) {
        global._activeUdpSockets = new Map<number, dgram.Socket>();
    }
    return global._activeUdpSockets;
}

/**
 * Adaptador de infraestrutura que gerencia sockets UDP (`udp4`) em background
 * e encaminha datagramas recebidos para o `IngestTelemetryUseCase`.
 */
export class NodeUdpDaemonAdapter implements IUdpDaemonPort {
    private readonly ingestUseCase: IngestTelemetryUseCase;

    constructor(ingestUseCase: IngestTelemetryUseCase = defaultIngestUseCase) {
        this.ingestUseCase = ingestUseCase;
    }

    public async startListening(port: number): Promise<{ port: number; status: string }> {
        const sockets = getUdpSocketsMap();
        if (sockets.has(port)) {
            return { port, status: "already_listening" };
        }

        return new Promise((resolve, reject) => {
            const socket = dgram.createSocket("udp4");

            socket.on("error", (err) => {
                sockets.delete(port);
                try {
                    socket.close();
                } catch {
                    // Ignora erro ao fechar socket
                }
                reject(err);
            });

            socket.on("message", (msg, rinfo) => {
                const { address, value } = parseUdpDatagramPayload(msg, port, rinfo.address);
                this.ingestUseCase
                    .execute({
                        address,
                        value,
                        protocol: "udp",
                        sourceIp: rinfo.address,
                    })
                    .catch(() => {
                        // Ignora falha pontual de gravação
                    });
            });

            socket.bind(port, "0.0.0.0", () => {
                sockets.set(port, socket);
                resolve({ port, status: "listening" });
            });
        });
    }

    public stopListening(port: number): boolean {
        const sockets = getUdpSocketsMap();
        const socket = sockets.get(port);
        if (!socket) return false;

        try {
            socket.close();
        } catch {
            // Ignora erro ao fechar
        }
        sockets.delete(port);
        return true;
    }

    public getActivePorts(): number[] {
        return Array.from(getUdpSocketsMap().keys()).sort((a, b) => a - b);
    }
}

/**
 * Adaptador para transmissão ativa de datagramas UDP de comando.
 */
export class NodeUdpCommandSenderAdapter implements IUdpCommandSenderPort {
    public async sendDatagram(options: {
        ip: string;
        port: number;
        payload: Buffer;
    }): Promise<{ bytesSent: number }> {
        return new Promise((resolve, reject) => {
            const socket = dgram.createSocket("udp4");
            socket.send(options.payload, options.port, options.ip, (err, bytes) => {
                try {
                    socket.close();
                } catch {
                    // Ignora erro ao fechar socket
                }
                if (err) {
                    reject(new BadGatewayError(`Falha ao enviar datagrama UDP: ${err.message}`, 502));
                    return;
                }
                resolve({ bytesSent: bytes });
            });
        });
    }
}

// ============================================================================
// Adaptador 2: Broker MQTT v3.1.1 Embarcado via TCP Nativo (net)
// ============================================================================
function getMqttSubscribersMap(): Map<net.Socket, Set<string>> {
    if (!global._mqttSubscribers) {
        global._mqttSubscribers = new Map<net.Socket, Set<string>>();
    }
    return global._mqttSubscribers;
}

function getMqttClientsSet(): Set<net.Socket> {
    if (!global._mqttClients) {
        global._mqttClients = new Set<net.Socket>();
    }
    return global._mqttClients;
}
function decodeMqttRemainingLength(
    buf: Buffer,
    offset: number
): { length: number; bytesUsed: number } | null {
    let multiplier = 1;
    let value = 0;
    let bytesUsed = 0;

    while (offset + bytesUsed < buf.length) {
        const encodedByte = buf[offset + bytesUsed];
        bytesUsed++;
        value += (encodedByte & 127) * multiplier;
        if ((encodedByte & 128) === 0) {
            return { length: value, bytesUsed };
        }
        multiplier *= 128;
        if (multiplier > 128 * 128 * 128) return null;
    }
    return null;
}

/**
 * Adaptador de infraestrutura que executa um servidor TCP MQTT v3.1.1 leve em memória,
 * permitindo que blocos `MqttPublisher` do ESP32 publiquem telemetria sem brokers externos.
 */
export class NodeEmbeddedMqttBrokerAdapter implements IMqttBrokerPort {
    private readonly ingestUseCase: IngestTelemetryUseCase;

    constructor(ingestUseCase: IngestTelemetryUseCase = defaultIngestUseCase) {
        this.ingestUseCase = ingestUseCase;
    }

    public async startBroker(port: number = 1883): Promise<{ port: number; status: string }> {
        if (global._mqttBrokerServer && global._mqttBrokerPort === port) {
            return { port, status: "already_listening" };
        }

        if (global._mqttBrokerServer) {
            this.stopBroker();
        }

        return new Promise((resolve, reject) => {
            const server = net.createServer((socket) => {
                getMqttClientsSet().add(socket);
                let buffer = Buffer.alloc(0);

                socket.on("data", (chunk) => {
                    if (global._mqttBrokerServer !== server) {
                        socket.destroy();
                        return;
                    }
                    buffer = Buffer.concat([buffer, chunk]);

                    while (buffer.length >= 2) {
                        const headerByte = buffer[0];
                        const packetType = headerByte >> 4;
                        const rem = decodeMqttRemainingLength(buffer, 1);
                        if (!rem) break;

                        const totalPacketLen = 1 + rem.bytesUsed + rem.length;
                        if (buffer.length < totalPacketLen) break;

                        const packet = buffer.subarray(0, totalPacketLen);
                        buffer = buffer.subarray(totalPacketLen);

                        const payloadStart = 1 + rem.bytesUsed;

                        if (packetType === 1) {
                            socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00]));
                        } else if (packetType === 3) {
                            const qos = (headerByte & 0x06) >> 1;
                            if (payloadStart + 2 <= packet.length) {
                                const topicLen = packet.readUInt16BE(payloadStart);
                                const topicStart = payloadStart + 2;
                                const topicEnd = topicStart + topicLen;

                                if (topicEnd <= packet.length) {
                                    const topic = packet
                                        .subarray(topicStart, topicEnd)
                                        .toString("utf-8");
                                    const msgStart = qos > 0 ? topicEnd + 2 : topicEnd;
                                    const rawPayload = packet.subarray(msgStart);

                                    let value: unknown;
                                    if (
                                        rawPayload.length === 4 &&
                                        !/^[\x20-\x7E]+$/.test(rawPayload.toString("ascii"))
                                    ) {
                                        value = Number(rawPayload.readFloatLE(0).toFixed(4));
                                    } else {
                                        value = parseTelemetryStringValue(
                                            rawPayload.toString("utf-8")
                                        );
                                    }

                                    const resolvedTopic = topic || "mqtt/unknown";
                                    this.ingestUseCase
                                        .execute({
                                            address: resolvedTopic,
                                            value,
                                            protocol: "mqtt",
                                            sourceIp: socket.remoteAddress,
                                        })
                                        .catch(() => {});

                                    const forwardPacket = buildMqttPublishPacket(
                                        resolvedTopic,
                                        rawPayload
                                    );
                                    for (const [
                                        subSocket,
                                        filters,
                                    ] of getMqttSubscribersMap().entries()) {
                                        if (
                                            subSocket === socket ||
                                            subSocket.destroyed ||
                                            !subSocket.writable
                                        ) {
                                            continue;
                                        }
                                        const matched = Array.from(filters).some((f) =>
                                            matchMqttTopicFilter(f, resolvedTopic)
                                        );
                                        if (matched) {
                                            try {
                                                subSocket.write(forwardPacket);
                                            } catch {
                                                // Ignora falha de socket individual
                                            }
                                        }
                                    }

                                    if (qos === 1 && topicEnd + 2 <= packet.length) {
                                        const pktIdMsb = packet[topicEnd];
                                        const pktIdLsb = packet[topicEnd + 1];
                                        socket.write(
                                            Buffer.from([0x40, 0x02, pktIdMsb, pktIdLsb])
                                        );
                                    }
                                }
                            }
                        } else if (packetType === 8 && payloadStart + 2 <= packet.length) {
                            const pktIdMsb = packet[payloadStart];
                            const pktIdLsb = packet[payloadStart + 1];
                            let offset = payloadStart + 2;
                            const returnCodes: number[] = [];
                            const subscribers = getMqttSubscribersMap();
                            let filters = subscribers.get(socket);
                            if (!filters) {
                                filters = new Set<string>();
                                subscribers.set(socket, filters);
                            }

                            while (offset + 2 <= packet.length) {
                                const filterLen = packet.readUInt16BE(offset);
                                offset += 2;
                                if (offset + filterLen + 1 > packet.length) break;
                                const filter = packet
                                    .subarray(offset, offset + filterLen)
                                    .toString("utf-8");
                                offset += filterLen + 1;
                                if (filter) {
                                    filters.add(filter);
                                }
                                returnCodes.push(0x00);
                            }

                            if (returnCodes.length === 0) {
                                socket.write(Buffer.from([0x90, 0x03, pktIdMsb, pktIdLsb, 0x00]));
                            } else {
                                const suback = Buffer.concat([
                                    Buffer.from([0x90]),
                                    encodeMqttRemainingLength(2 + returnCodes.length),
                                    Buffer.from([pktIdMsb, pktIdLsb, ...returnCodes]),
                                ]);
                                socket.write(suback);
                            }
                        } else if (packetType === 10 && payloadStart + 2 <= packet.length) {
                            const pktIdMsb = packet[payloadStart];
                            const pktIdLsb = packet[payloadStart + 1];
                            let offset = payloadStart + 2;
                            const filters = getMqttSubscribersMap().get(socket);

                            while (offset + 2 <= packet.length) {
                                const filterLen = packet.readUInt16BE(offset);
                                offset += 2;
                                if (offset + filterLen > packet.length) break;
                                const filter = packet
                                    .subarray(offset, offset + filterLen)
                                    .toString("utf-8");
                                offset += filterLen;
                                filters?.delete(filter);
                            }

                            socket.write(Buffer.from([0xb0, 0x02, pktIdMsb, pktIdLsb]));
                        } else if (packetType === 12) {
                            socket.write(Buffer.from([0xd0, 0x00]));
                        } else if (packetType === 14) {
                            getMqttSubscribersMap().delete(socket);
                            getMqttClientsSet().delete(socket);
                            socket.end();
                        }
                    }
                });

                socket.on("close", () => {
                    getMqttSubscribersMap().delete(socket);
                    getMqttClientsSet().delete(socket);
                });
                socket.on("error", () => {
                    getMqttSubscribersMap().delete(socket);
                    getMqttClientsSet().delete(socket);
                });
            });

            server.on("error", (err) => {
                reject(err);
            });

            server.listen(port, "0.0.0.0", () => {
                global._mqttBrokerServer = server;
                global._mqttBrokerPort = port;
                resolve({ port, status: "listening" });
            });
        });
    }

    public stopBroker(): boolean {
        const server = global._mqttBrokerServer;
        if (!server) return false;

        global._mqttBrokerServer = undefined;
        global._mqttBrokerPort = undefined;

        const clients = getMqttClientsSet();
        for (const clientSocket of clients) {
            try {
                clientSocket.destroy();
            } catch {
                // Ignora erro ao encerrar cliente conectado
            }
        }
        clients.clear();

        const subscribers = getMqttSubscribersMap();
        for (const subSocket of subscribers.keys()) {
            try {
                subSocket.destroy();
            } catch {
                // Ignora erro ao encerrar assinante
            }
        }
        subscribers.clear();

        try {
            server.close();
        } catch {
            // Ignora erro ao fechar
        }
        return true;
    }

    public getActivePort(): number | null {
        return global._mqttBrokerPort ?? null;
    }

    /**
     * Publica um payload diretamente a todos os clientes inscritos no broker embarcado.
     */
    public publishMessage(topic: string, payload: Buffer): { deliveredClients: number } {
        if (!global._mqttBrokerServer) {
            throw new DomainValidationError(
                "Broker MQTT embarcado não está ativo. Inicie-o na aba Canais ou use o modo Broker Externo."
            );
        }

        const outPacket = buildMqttPublishPacket(topic, payload);
        let deliveredClients = 0;

        for (const [subSocket, filters] of getMqttSubscribersMap().entries()) {
            if (subSocket.destroyed || !subSocket.writable) continue;
            const matched = Array.from(filters).some((f) => matchMqttTopicFilter(f, topic));
            if (matched) {
                try {
                    subSocket.write(outPacket);
                    deliveredClients += 1;
                } catch {
                    // Ignora falha de escrita em socket desconectado
                }
            }
        }

        return { deliveredClients };
    }
}

/**
 * Adaptador TCP cliente para publicação MQTT v3.1.1 (QoS 0) em brokers externos na LAN.
 */
export class NodeMqttExternalPublisherAdapter implements IMqttExternalPublisherPort {
    public async publishToBroker(options: {
        ip: string;
        port: number;
        topic: string;
        payload: Buffer;
    }): Promise<void> {
        return new Promise((resolve, reject) => {
            const socket = new net.Socket();
            socket.setTimeout(5000);
            let settled = false;
            let rxBuf = Buffer.alloc(0);

            const finishError = (message: string) => {
                if (settled) return;
                settled = true;
                socket.destroy();
                reject(new BadGatewayError(message, 502));
            };

            socket.connect(options.port, options.ip, () => {
                socket.write(buildMqttConnectPacket(`scada-cmd-${Date.now()}`));
            });

            socket.on("data", (chunk) => {
                if (settled) return;
                rxBuf = Buffer.concat([rxBuf, chunk]);
                if (rxBuf.length < 4) return;

                const packetType = rxBuf[0] >> 4;
                const returnCode = rxBuf[3];
                if (packetType !== 2) {
                    finishError("Resposta inválida do broker MQTT (esperado CONNACK).");
                    return;
                }
                if (returnCode !== 0) {
                    finishError(`Broker MQTT recusou conexão (código ${returnCode}).`);
                    return;
                }

                settled = true;
                const pub = buildMqttPublishPacket(options.topic, options.payload);
                const disc = buildMqttDisconnectPacket();
                socket.write(Buffer.concat([pub, disc]), () => {
                    socket.end();
                    resolve();
                });
            });

            socket.on("timeout", () => {
                finishError(`Timeout ao publicar no broker MQTT (${options.ip}:${options.port}).`);
            });

            socket.on("error", (err) => {
                finishError(err.message || "Erro de rede ao publicar no broker MQTT.");
            });

            socket.on("close", () => {
                if (!settled) {
                    finishError("Conexão encerrada pelo broker MQTT antes da confirmação.");
                }
            });
        });
    }
}

// ============================================================================
// Adaptador 3: Cliente SCADA Modbus/TCP (Function Code 0x03)
// ============================================================================
/**
 * Adaptador de infraestrutura para leitura de registradores Holding via Modbus/TCP.
 */
export class NodeModbusTcpClientAdapter implements IModbusClientPort {
    private readonly ingestUseCase: IngestTelemetryUseCase;

    constructor(ingestUseCase: IngestTelemetryUseCase = defaultIngestUseCase) {
        this.ingestUseCase = ingestUseCase;
    }

    public async readHoldingRegisters(options: IModbusReadOptions): Promise<{
        registers: number[];
        channel: ITelemetryChannel;
    }> {
        const ip = options.ip.trim();
        const port = options.port ?? 502;
        const unitId = options.unitId ?? 1;
        const startRegister = options.register ?? 0;
        const registerCount = Math.min(Math.max(options.count ?? 1, 1), 16);

        return new Promise((resolve, reject) => {
            const socket = new net.Socket();
            socket.setTimeout(5000);

            const requestFrame = Buffer.alloc(12);
            requestFrame.writeUInt16BE(1, 0);
            requestFrame.writeUInt16BE(0, 2);
            requestFrame.writeUInt16BE(6, 4);
            requestFrame.writeUInt8(unitId, 6);
            requestFrame.writeUInt8(0x03, 7);
            requestFrame.writeUInt16BE(startRegister, 8);
            requestFrame.writeUInt16BE(registerCount, 10);

            let responseBuf = Buffer.alloc(0);

            socket.connect(port, ip, () => {
                socket.write(requestFrame);
            });

            socket.on("data", async (chunk) => {
                responseBuf = Buffer.concat([responseBuf, chunk]);
                if (responseBuf.length < 9) return;

                const funcCode = responseBuf.readUInt8(7);
                if (funcCode & 0x80) {
                    const exceptionCode = responseBuf.readUInt8(8);
                    socket.destroy();
                    reject(new BadGatewayError(`Exceção Modbus/TCP código ${exceptionCode}`, 502));
                    return;
                }

                const byteCount = responseBuf.readUInt8(8);
                if (responseBuf.length < 9 + byteCount) return;

                const registers: number[] = [];
                for (let i = 0; i < byteCount; i += 2) {
                    registers.push(responseBuf.readInt16BE(9 + i));
                }

                socket.destroy();

                try {
                    const address = `modbus://${ip}:${port}/reg/${startRegister}`;
                    const value = registers.length === 1 ? registers[0] : registers;
                    const channel = await this.ingestUseCase.execute({
                        address,
                        value,
                        protocol: "modbus",
                        sourceIp: ip,
                        forcePersist: options.forcePersist,
                    });
                    resolve({ registers, channel });
                } catch (err) {
                    reject(err);
                }
            });

            socket.on("timeout", () => {
                socket.destroy();
                reject(new BadGatewayError(`Timeout ao ler Modbus/TCP em ${ip}:${port}`, 502));
            });

            socket.on("error", (err) => {
                socket.destroy();
                reject(new BadGatewayError(err.message || "Erro ao ler Modbus/TCP", 502));
            });
        });
    }

    /**
     * Escreve um valor em registradores Holding via Modbus/TCP (`FC 0x06` ou `FC 0x10`).
     */
    public async writeHoldingRegister(
        options: IModbusWriteOptions
    ): Promise<{ functionCode: number }> {
        const ip = options.ip.trim();
        const port = options.port ?? 502;
        const unitId = options.unitId ?? 1;
        const register = options.register ?? 0;

        const expectedFc = options.encoding === "float32_be" ? 0x10 : 0x06;
        const frame =
            options.encoding === "float32_be"
                ? buildModbusWriteFloat32Frame(unitId, register, options.value)
                : buildModbusWriteSingleRegisterFrame(
                      unitId,
                      register,
                      options.value,
                      options.encoding
                  );

        return new Promise((resolve, reject) => {
            const socket = new net.Socket();
            socket.setTimeout(5000);
            let settled = false;
            let responseBuf = Buffer.alloc(0);

            const fail = (message: string) => {
                if (settled) return;
                settled = true;
                socket.destroy();
                reject(new BadGatewayError(message, 502));
            };

            socket.connect(port, ip, () => {
                socket.write(frame);
            });

            socket.on("data", (chunk) => {
                if (settled) return;
                responseBuf = Buffer.concat([responseBuf, chunk]);
                if (responseBuf.length < 9) return;

                const funcCode = responseBuf.readUInt8(7);
                if (funcCode & 0x80) {
                    const exceptionCode = responseBuf.readUInt8(8);
                    fail(`Exceção Modbus/TCP na escrita (código ${exceptionCode}).`);
                    return;
                }

                if (responseBuf.length < 12) return;

                if (funcCode !== expectedFc) {
                    fail(
                        `Resposta Modbus/TCP inesperada (recebido FC 0x${funcCode.toString(16)}, esperado FC 0x${expectedFc.toString(16)}).`
                    );
                    return;
                }

                settled = true;
                socket.destroy();
                resolve({ functionCode: funcCode });
            });

            socket.on("timeout", () => {
                fail(`Timeout ao escrever Modbus/TCP em ${ip}:${port}.`);
            });

            socket.on("error", (err) => {
                fail(err.message || "Erro ao escrever Modbus/TCP.");
            });

            socket.on("close", () => {
                if (!settled) {
                    fail(`Conexão Modbus/TCP encerrada por ${ip}:${port} antes da confirmação.`);
                }
            });
        });
    }
}

// ============================================================================
// Adaptador 4: Cliente Siemens S7 ISO-on-TCP (RFC 1006 / TPKT + COTP + S7comm)
// ============================================================================
/**
 * Adaptador de infraestrutura para escrita direta em tags de CLPs Siemens S7 via porta 102.
 */
export class NodeS7ClientAdapter implements IS7ClientPort {
    public async writeTag(
        options: IS7WriteOptions
    ): Promise<{ normalizedTag: string; resolvedType: string }> {
        const parsedTag = parseS7Tag(options.tag);
        const { frame: writeFrame, resolvedType } = buildS7WriteVarRequest(
            parsedTag,
            options.value,
            options.dataType
        );

        return new Promise((resolve, reject) => {
            const socket = new net.Socket();
            socket.setTimeout(5000);
            let settled = false;
            let state: "cotp" | "setup" | "write" = "cotp";
            let rxBuf = Buffer.alloc(0);

            const fail = (message: string) => {
                if (settled) return;
                settled = true;
                socket.destroy();
                reject(new BadGatewayError(message, 502));
            };

            socket.connect(options.port, options.ip, () => {
                socket.write(buildS7CotpConnectRequest(options.rack, options.slot));
            });

            socket.on("data", (chunk) => {
                if (settled) return;
                rxBuf = Buffer.concat([rxBuf, chunk]);

                try {
                    while (rxBuf.length >= 4) {
                        if (rxBuf[0] !== 0x03) {
                            throw new Error("Cabeçalho TPKT inválido recebido do CLP S7.");
                        }
                        const tpktLen = rxBuf.readUInt16BE(2);
                        if (tpktLen < 7) {
                            throw new Error("Comprimento de quadro TPKT inválido.");
                        }
                        if (rxBuf.length < tpktLen) {
                            break;
                        }

                        const frame = rxBuf.subarray(0, tpktLen);
                        rxBuf = rxBuf.subarray(tpktLen);

                        if (state === "cotp") {
                            validateS7CotpConnectConfirm(frame);
                            state = "setup";
                            socket.write(buildS7SetupCommRequest());
                        } else if (state === "setup") {
                            validateS7SetupCommResponse(frame);
                            state = "write";
                            socket.write(writeFrame);
                        } else if (state === "write") {
                            validateS7WriteVarResponse(frame);
                            settled = true;
                            socket.destroy();
                            resolve({
                                normalizedTag: parsedTag.normalizedTag,
                                resolvedType,
                            });
                            return;
                        }
                    }
                } catch (err) {
                    fail(
                        err instanceof Error
                            ? err.message
                            : `Falha de protocolo S7 em ${options.ip}:${options.port}.`
                    );
                }
            });

            socket.on("timeout", () => {
                fail(`Timeout na comunicação S7 com ${options.ip}:${options.port}.`);
            });

            socket.on("error", (err) => {
                fail(err.message || `Erro de rede S7 em ${options.ip}:${options.port}.`);
            });

            socket.on("close", () => {
                if (!settled) {
                    fail(
                        `Conexão S7 encerrada por ${options.ip}:${options.port} antes da confirmação.`
                    );
                }
            });
        });
    }
}

// ============================================================================
// Controlador HTTP REST Unificado do Módulo Telemetry
// ============================================================================
/**
 * Controlador HTTP para `/api/telemetry`, `/api/telemetry/udp`, `/api/telemetry/mqtt`,
 * `/api/telemetry/modbus` e `/api/telemetry/command`.
 */
export class TelemetryController {
    private readonly ingestUseCase: IngestTelemetryUseCase;
    private readonly queryUseCase: QueryTelemetryUseCase;
    private readonly persistenceUseCase: UpdateChannelPersistenceUseCase;
    private readonly udpUseCase: ManageUdpDaemonUseCase;
    private readonly mqttUseCase: ManageMqttBrokerUseCase;
    private readonly modbusUseCase: ReadModbusRegistersUseCase;
    private readonly commandUseCase: SendTelemetryCommandUseCase;

    constructor(
        repository: ITelemetryRepositoryPort = defaultTelemetryRepository,
        udpDaemon: IUdpDaemonPort = new NodeUdpDaemonAdapter(),
        mqttBroker: IMqttBrokerPort = new NodeEmbeddedMqttBrokerAdapter(),
        modbusClient: IModbusClientPort = new NodeModbusTcpClientAdapter(),
        udpSender: IUdpCommandSenderPort = new NodeUdpCommandSenderAdapter(),
        mqttExternalPublisher: IMqttExternalPublisherPort = new NodeMqttExternalPublisherAdapter(),
        s7Client: IS7ClientPort = new NodeS7ClientAdapter()
    ) {
        this.ingestUseCase = new IngestTelemetryUseCase(repository);
        this.queryUseCase = new QueryTelemetryUseCase(repository);
        this.persistenceUseCase = new UpdateChannelPersistenceUseCase(repository);
        this.udpUseCase = new ManageUdpDaemonUseCase(udpDaemon);
        this.mqttUseCase = new ManageMqttBrokerUseCase(mqttBroker);
        this.modbusUseCase = new ReadModbusRegistersUseCase(modbusClient);
        this.commandUseCase = new SendTelemetryCommandUseCase({
            ingestUseCase: this.ingestUseCase,
            udpSender,
            modbusClient,
            mqttBroker,
            mqttExternalPublisher,
            s7Client,
        });
    }

    /** `GET /api/telemetry` */
    public handleGet = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const { searchParams } = new URL(request.url);
            const result = await this.queryUseCase.execute({
                address: searchParams.get("address"),
                history: searchParams.get("history") === "true",
                all: searchParams.get("all") === "true",
                limit: searchParams.has("limit") ? Number(searchParams.get("limit")) : undefined,
            });
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao consultar telemetria", request);
        }
    };

    /** `POST /api/telemetry` */
    public handlePost = async (request: Request): Promise<Response> => {
        try {
            const body = (await request.json()) as IIngestTelemetryInput;
            const channel = await this.ingestUseCase.execute(body);
            return jsonResponse({ status: "ok", channel }, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao ingerir telemetria", request);
        }
    };

    /** `PATCH /api/telemetry` */
    public handlePatch = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const body = (await request.json()) as {
                address?: string;
                persistHistory?: boolean;
            };
            const result = await this.persistenceUseCase.execute(body);
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao atualizar canal", request);
        }
    };

    /** `GET /api/telemetry/udp` */
    public handleUdpGet = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            return jsonResponse(this.udpUseCase.getPorts(), 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao consultar portas UDP", request);
        }
    };

    /** `POST /api/telemetry/udp` */
    public handleUdpPost = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const body = (await request.json()) as { port?: number };
            const result = await this.udpUseCase.openPort(Number(body?.port));
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao abrir porta UDP", request);
        }
    };

    /** `DELETE /api/telemetry/udp` */
    public handleUdpDelete = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const { searchParams } = new URL(request.url);
            const port = Number(searchParams.get("port"));
            return jsonResponse(this.udpUseCase.closePort(port), 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao fechar porta UDP", request);
        }
    };

    /** `GET /api/telemetry/mqtt` */
    public handleMqttGet = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            return jsonResponse(this.mqttUseCase.getStatus(), 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao consultar status MQTT", request);
        }
    };

    /** `POST /api/telemetry/mqtt` */
    public handleMqttPost = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const body = (await request.json().catch(() => ({}))) as { port?: number };
            const port = Number(body?.port ?? 1883);
            const result = await this.mqttUseCase.start(port);
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao iniciar Broker MQTT", request);
        }
    };

    /** `DELETE /api/telemetry/mqtt` */
    public handleMqttDelete = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            return jsonResponse(this.mqttUseCase.stop(), 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao parar Broker MQTT", request);
        }
    };

    /** `POST /api/telemetry/modbus` */
    public handleModbusPost = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const body = (await request.json()) as Partial<IModbusReadOptions>;
            const result = await this.modbusUseCase.execute(body);
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao ler Modbus/TCP", request);
        }
    };

    /** `POST /api/telemetry/command` */
    public handleCommandPost = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const body = await request.json();
            const result = await this.commandUseCase.execute(body);
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao despachar comando SCADA", request);
        }
    };
}

export const telemetryController = new TelemetryController();
