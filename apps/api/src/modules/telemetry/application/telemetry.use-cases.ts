/**
 * @module @4diac/api/modules/telemetry/application/telemetry.use-cases
 * @description Casos de uso do Broker Dinâmico de Telemetria e orquestração dos adaptadores UDP, MQTT e Modbus/TCP.
 */

import {
    SendTelemetryCommandRequestSchema,
    type IIngestTelemetryInput,
    type IModbusReadOptions,
    type ISendTelemetryCommandResponse,
    type ITelemetryChannel,
    type ITelemetryPoint,
    type TelemetryProtocol,
} from "@4diac/shared";
import { DomainValidationError } from "@/shared/http/errors";
import { assertSafeLanDeviceIp, assertSafeScalarString } from "@/shared/security/security";
import { parseS7Tag } from "../domain/s7-protocol";
import {
    encodeUdpCommandPayload,
    inferTelemetryDataType,
    resolveCommandDefaultAddress,
    type IModbusClientPort,
    type IMqttBrokerPort,
    type IMqttExternalPublisherPort,
    type IS7ClientPort,
    type ITelemetryRepositoryPort,
    type IUdpCommandSenderPort,
    type IUdpDaemonPort,
} from "../domain/telemetry.entity";

/**
 * Caso de uso central do Broker Dinâmico: recebe pacotes normalizados de qualquer protocolo
 * (HTTP, UDP, MQTT, Modbus), atualiza o estado em tempo real do canal e grava série histórica se habilitado.
 */
export class IngestTelemetryUseCase {
    private readonly repository: ITelemetryRepositoryPort;

    constructor(repository: ITelemetryRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Ingere uma amostra de telemetria no Broker Dinâmico.
     *
     * @param input - Pacote normalizado contendo `address`, `value`, `protocol`, `sourceIp` e `forcePersist`.
     * @returns Estado atualizado do canal de telemetria.
     * @throws {DomainValidationError} Se o endereço (`address`) for vazio ou `value` for `undefined`.
     */
    public async execute(input: IIngestTelemetryInput): Promise<ITelemetryChannel> {
        const cleanAddress = String(input.address || "").trim();
        if (!cleanAddress || input.value === undefined) {
            throw new DomainValidationError("Campos 'address' e 'value' são obrigatórios");
        }

        const now = new Date().toISOString();
        const protocol: TelemetryProtocol = input.protocol || "http";
        const dataType = inferTelemetryDataType(input.value);

        const existing = await this.repository.findChannelByAddress(cleanAddress);
        const shouldPersist = input.forcePersist ?? existing?.persistHistory ?? false;

        const updatedChannel: ITelemetryChannel = {
            address: cleanAddress,
            lastValue: input.value,
            dataType,
            protocol,
            sourceIp: input.sourceIp,
            persistHistory: shouldPersist,
            updatedAt: now,
        };

        await this.repository.upsertChannel(updatedChannel);

        if (shouldPersist) {
            await this.repository.insertHistoryPoint({
                address: cleanAddress,
                value: input.value,
                protocol,
                sourceIp: input.sourceIp,
                timestamp: now,
            });
        }

        return updatedChannel;
    }
}

/**
 * Caso de uso para consulta de canais ativos ou séries temporais históricas.
 */
export class QueryTelemetryUseCase {
    private readonly repository: ITelemetryRepositoryPort;

    constructor(repository: ITelemetryRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Consulta histórico de um endereço, estado de um canal específico ou todos os canais ativos.
     *
     * @param params - Parâmetros `address`, `history`, `all` e `limit`.
     * @returns Objeto contendo `{ address, history, totalCount }`, `{ channel }` ou `{ channels }`.
     */
    public async execute(params: {
        address?: string | null;
        history?: boolean;
        all?: boolean;
        limit?: number;
    }): Promise<
        | { address: string; history: ITelemetryPoint[]; totalCount: number }
        | { channel: ITelemetryChannel | null }
        | { channels: ITelemetryChannel[] }
    > {
        if (params.address && params.history) {
            const safeAddress = assertSafeScalarString(params.address, "address");
            if (params.all) {
                const history = await this.repository.findHistoryByAddress(safeAddress);
                return { address: safeAddress, history, totalCount: history.length };
            }

            const limit = Math.min(Math.max(Number(params.limit || 100), 1), 1000);
            const [history, totalCount] = await Promise.all([
                this.repository.findHistoryByAddress(safeAddress, limit),
                this.repository.countHistoryByAddress(safeAddress),
            ]);
            return { address: safeAddress, history, totalCount };
        }

        if (params.address) {
            const safeAddress = assertSafeScalarString(params.address, "address");
            const channel = await this.repository.findChannelByAddress(safeAddress);
            return { channel: channel || null };
        }

        const channels = await this.repository.findAllChannels();
        return { channels };
    }
}

/**
 * Caso de uso para habilitar ou desabilitar a gravação de histórico de um canal.
 */
export class UpdateChannelPersistenceUseCase {
    private readonly repository: ITelemetryRepositoryPort;

    constructor(repository: ITelemetryRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Atualiza a flag `persistHistory` do canal especificado.
     *
     * @param input - Endereço do canal e estado booleano `persistHistory`.
     * @returns Confirmação `{ status: "ok" }`.
     * @throws {DomainValidationError} Se os parâmetros forem inválidos.
     */
    public async execute(input: {
        address?: string;
        persistHistory?: boolean;
    }): Promise<{ status: "ok" }> {
        const cleanAddress = String(input.address || "").trim();
        if (!cleanAddress || typeof input.persistHistory !== "boolean") {
            throw new DomainValidationError(
                "Campos 'address' e 'persistHistory' (boolean) são obrigatórios"
            );
        }

        await this.repository.updateChannelPersistence(cleanAddress, input.persistHistory);
        return { status: "ok" };
    }
}

/**
 * Caso de uso para gerenciamento de portas do daemon receptor UDP.
 */
export class ManageUdpDaemonUseCase {
    private readonly udpDaemon: IUdpDaemonPort;

    constructor(udpDaemon: IUdpDaemonPort) {
        this.udpDaemon = udpDaemon;
    }

    public getPorts(): { ports: number[] } {
        return { ports: this.udpDaemon.getActivePorts() };
    }

    /**
     * Abre uma nova porta UDP entre 1024 e 65535.
     *
     * @param port - Número da porta UDP.
     * @returns Status da operação e lista de portas ativas.
     * @throws {DomainValidationError} Caso a porta esteja fora da faixa permitida.
     */
    public async openPort(port: number): Promise<{ status: string; ports: number[] }> {
        if (Number.isNaN(port) || port < 1024 || port > 65535) {
            throw new DomainValidationError(
                "Informe uma porta UDP válida entre 1024 e 65535."
            );
        }

        const result = await this.udpDaemon.startListening(port);
        return { status: result.status, ports: this.udpDaemon.getActivePorts() };
    }

    public closePort(port: number): { ports: number[] } {
        if (!Number.isNaN(port)) {
            this.udpDaemon.stopListening(port);
        }
        return { ports: this.udpDaemon.getActivePorts() };
    }
}

/**
 * Caso de uso para gerenciamento do Broker TCP MQTT v3.1.1 embarcado.
 */
export class ManageMqttBrokerUseCase {
    private readonly mqttBroker: IMqttBrokerPort;

    constructor(mqttBroker: IMqttBrokerPort) {
        this.mqttBroker = mqttBroker;
    }

    public getStatus(): { port: number | null } {
        return { port: this.mqttBroker.getActivePort() };
    }

    /**
     * Inicia o broker MQTT embarcado na porta informada (`1024` a `65535`).
     *
     * @param port - Porta TCP (padrão `1883`).
     * @returns Porta ativa e status.
     * @throws {DomainValidationError} Caso a porta seja inválida.
     */
    public async start(port: number = 1883): Promise<{ port: number; status: string }> {
        if (Number.isNaN(port) || port < 1024 || port > 65535) {
            throw new DomainValidationError(
                "Informe uma porta MQTT válida entre 1024 e 65535."
            );
        }
        return this.mqttBroker.startBroker(port);
    }

    public stop(): { port: null } {
        this.mqttBroker.stopBroker();
        return { port: null };
    }
}

/**
 * Caso de uso para leitura ativa de registradores Holding via Modbus/TCP (Function Code 0x03).
 */
export class ReadModbusRegistersUseCase {
    private readonly modbusClient: IModbusClientPort;

    constructor(modbusClient: IModbusClientPort) {
        this.modbusClient = modbusClient;
    }

    /**
     * Conecta ao servidor Modbus/TCP remoto, lê os registradores solicitados e injeta no Broker Dinâmico.
     *
     * @param options - Opções de leitura Modbus/TCP.
     * @returns Registradores lidos e canal de telemetria atualizado.
     * @throws {DomainValidationError} Caso o campo `ip` esteja ausente.
     */
    public async execute(options: Partial<IModbusReadOptions>): Promise<{
        status: "ok";
        registers: number[];
        channel: ITelemetryChannel;
    }> {
        if (!options.ip || !String(options.ip).trim()) {
            throw new DomainValidationError("Campo 'ip' é obrigatório");
        }

        const safeIp = assertSafeLanDeviceIp(options.ip);

        const result = await this.modbusClient.readHoldingRegisters({
            ip: safeIp,
            port: options.port !== undefined ? Number(options.port) : 502,
            unitId: options.unitId !== undefined ? Number(options.unitId) : 1,
            register: options.register !== undefined ? Number(options.register) : 0,
            count: options.count !== undefined ? Number(options.count) : 1,
            forcePersist:
                typeof options.forcePersist === "boolean" ? options.forcePersist : undefined,
        });

        return { status: "ok", ...result };
    }
}

/**
 * Caso de uso para envio de comandos/setpoints configuráveis do Supervisório SCADA
 * para controladores na LAN (`UDP`, `Modbus/TCP`, `MQTT`, `Siemens S7` ou `Interno`).
 */
export class SendTelemetryCommandUseCase {
    private readonly ingestUseCase: IngestTelemetryUseCase;
    private readonly udpSender: IUdpCommandSenderPort;
    private readonly modbusClient: IModbusClientPort;
    private readonly mqttBroker: IMqttBrokerPort;
    private readonly mqttExternalPublisher: IMqttExternalPublisherPort;
    private readonly s7Client: IS7ClientPort;

    constructor(deps: {
        ingestUseCase: IngestTelemetryUseCase;
        udpSender: IUdpCommandSenderPort;
        modbusClient: IModbusClientPort;
        mqttBroker: IMqttBrokerPort;
        mqttExternalPublisher: IMqttExternalPublisherPort;
        s7Client: IS7ClientPort;
    }) {
        this.ingestUseCase = deps.ingestUseCase;
        this.udpSender = deps.udpSender;
        this.modbusClient = deps.modbusClient;
        this.mqttBroker = deps.mqttBroker;
        this.mqttExternalPublisher = deps.mqttExternalPublisher;
        this.s7Client = deps.s7Client;
    }

    /**
     * Valida o destino (Zod + Anti-SSRF), despacha o comando no protocolo configurado e,
     * opcionalmente, espelha o setpoint no Broker Dinâmico de Telemetria.
     */
    public async execute(rawInput: unknown): Promise<ISendTelemetryCommandResponse> {
        const parsed = SendTelemetryCommandRequestSchema.parse(rawInput);
        const { value, target, mirrorToBroker, mirrorAddress, forcePersist } = parsed;

        let sourceIp: string | undefined;
        let summary = "";

        if (target.protocol === "internal") {
            const targetAddr = (mirrorAddress && mirrorAddress.trim()) || target.address;
            const channel = await this.ingestUseCase.execute({
                address: targetAddr,
                value,
                protocol: "internal",
                forcePersist,
            });
            return {
                status: "ok",
                protocol: "internal",
                value,
                sentAt: channel.updatedAt,
                summary: `Broker Interno -> ${targetAddr}`,
                channel,
            };
        }

        if (target.protocol === "udp") {
            const safeIp = assertSafeLanDeviceIp(target.ip);
            const payload = encodeUdpCommandPayload(value, target.encoding);
            const { bytesSent } = await this.udpSender.sendDatagram({
                ip: safeIp,
                port: target.port,
                payload,
            });
            sourceIp = safeIp;
            const encLabel =
                target.encoding === "float32_le"
                    ? "Float32 LE"
                    : target.encoding === "int32_le"
                      ? "Int32 LE"
                      : "ASCII";
            summary = `UDP ${encLabel} (${bytesSent}B) -> ${safeIp}:${target.port}`;
        } else if (target.protocol === "modbus") {
            const safeIp = assertSafeLanDeviceIp(target.ip);
            const { functionCode } = await this.modbusClient.writeHoldingRegister({
                ip: safeIp,
                port: target.port,
                unitId: target.unitId,
                register: target.register,
                value,
                encoding: target.encoding,
            });
            sourceIp = safeIp;
            const fcHex = `0x${functionCode.toString(16).padStart(2, "0")}`;
            summary = `Modbus FC ${fcHex} Reg ${target.register} -> ${safeIp}:${target.port}`;
        } else if (target.protocol === "mqtt") {
            const mqttPayload =
                target.encoding === "float32_le"
                    ? encodeUdpCommandPayload(value, "float32_le")
                    : Buffer.from(String(value), "utf-8");

            if (target.mode === "external") {
                if (!target.ip || !target.ip.trim()) {
                    throw new DomainValidationError(
                        "Campo 'ip' é obrigatório no modo Broker Externo MQTT."
                    );
                }
                const safeIp = assertSafeLanDeviceIp(target.ip);
                await this.mqttExternalPublisher.publishToBroker({
                    ip: safeIp,
                    port: target.port,
                    topic: target.topic,
                    payload: mqttPayload,
                });
                sourceIp = safeIp;
                summary = `MQTT Externo (${safeIp}:${target.port}) -> ${target.topic}`;
            } else {
                if (this.mqttBroker.getActivePort() === null) {
                    throw new DomainValidationError(
                        "Broker MQTT embarcado não está ativo. Inicie-o na aba Canais ou use o modo Broker Externo."
                    );
                }
                const { deliveredClients } = this.mqttBroker.publishMessage(
                    target.topic,
                    mqttPayload
                );
                summary = `MQTT Embarcado (${deliveredClients} cliente(s)) -> ${target.topic}`;
            }
        } else if (target.protocol === "s7") {
            const safeIp = assertSafeLanDeviceIp(target.ip);
            let parsedTag;
            try {
                parsedTag = parseS7Tag(target.tag);
            } catch (err) {
                throw new DomainValidationError(
                    err instanceof Error ? err.message : "Tag S7 inválida."
                );
            }
            const { normalizedTag, resolvedType } = await this.s7Client.writeTag({
                ip: safeIp,
                port: target.port,
                rack: target.rack,
                slot: target.slot,
                tag: parsedTag.normalizedTag,
                value,
                dataType: target.dataType,
            });
            sourceIp = safeIp;
            summary = `S7 ${normalizedTag} (${resolvedType}) -> ${safeIp}:${target.port}`;
        }

        let channel: ITelemetryChannel | undefined;
        if (mirrorToBroker !== false) {
            const resolvedMirror =
                (mirrorAddress && mirrorAddress.trim()) || resolveCommandDefaultAddress(target);
            channel = await this.ingestUseCase.execute({
                address: resolvedMirror,
                value,
                protocol: target.protocol,
                sourceIp,
                forcePersist,
            });
        }

        return {
            status: "ok",
            protocol: target.protocol,
            value,
            sentAt: channel?.updatedAt ?? new Date().toISOString(),
            summary,
            channel,
        };
    }
}
