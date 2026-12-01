/**
 * @module @4diac/web/features/scada-dashboard/api/telemetryApi
 * @description Clientes HTTP para consulta de canais de telemetria, séries históricas e controle de adaptadores.
 */

import type {
    IIngestTelemetryInput,
    IModbusReadOptions,
    ISendTelemetryCommandInput,
    ISendTelemetryCommandResponse,
    ITelemetryChannel,
    ITelemetryPoint,
} from "@4diac/shared";
import { httpRequest } from "@/shared";

/**
 * Busca todos os canais ativos registrados no Broker Dinâmico de Telemetria.
 *
 * @returns Lista de canais ativos.
 */
export async function fetchTelemetryChannels(): Promise<ITelemetryChannel[]> {
    const data = await httpRequest<{ channels?: ITelemetryChannel[] }>("/api/telemetry", {
        cache: "no-store",
    });
    return data.channels || [];
}

/**
 * Consulta a série histórica de um canal específico junto com a contagem total no banco.
 *
 * @param address - Endereço/Tag do canal.
 * @param options - Opções de consulta (`limit` ou `all: true` para retornar toda a série).
 * @returns Histórico retornado e contagem total persistida.
 */
export async function fetchChannelHistoryWithMeta(
    address: string,
    options?: { limit?: number; all?: boolean }
): Promise<{ history: ITelemetryPoint[]; totalCount: number }> {
    const query = options?.all
        ? `address=${encodeURIComponent(address)}&history=true&all=true`
        : `address=${encodeURIComponent(address)}&history=true&limit=${options?.limit ?? 40}`;

    const data = await httpRequest<{ history?: ITelemetryPoint[]; totalCount?: number }>(
        `/api/telemetry?${query}`,
        { cache: "no-store" }
    );
    const history = data.history || [];
    return {
        history,
        totalCount: data.totalCount ?? history.length,
    };
}

/**
 * Consulta a série histórica recente de um canal específico.
 *
 * @param address - Endereço/Tag do canal.
 * @param limit - Limite máximo de amostras (padrão `40`).
 * @returns Lista de pontos históricos.
 */
export async function fetchChannelHistory(
    address: string,
    limit: number = 40
): Promise<ITelemetryPoint[]> {
    const { history } = await fetchChannelHistoryWithMeta(address, { limit });
    return history;
}

/**
 * Consulta todas as amostras históricas armazenadas no banco para um canal (sem limite).
 *
 * @param address - Endereço/Tag do canal.
 * @returns Lista completa de pontos históricos em ordem cronológica.
 */
export async function fetchAllChannelHistory(address: string): Promise<ITelemetryPoint[]> {
    const { history } = await fetchChannelHistoryWithMeta(address, { all: true });
    return history;
}

/**
 * Altera o estado de gravação histórica (`persistHistory`) de um canal.
 *
 * @param address - Endereço do canal.
 * @param persistHistory - Novo valor booleano.
 */
export async function updateChannelPersistence(
    address: string,
    persistHistory: boolean
): Promise<void> {
    await httpRequest<{ status: string }>("/api/telemetry", {
        method: "PATCH",
        json: { address, persistHistory },
    });
}

/**
 * Publica um pacote de telemetria via HTTP diretamente no Broker Dinâmico.
 *
 * @param payload - Dados do pacote a publicar.
 */
export async function publishTelemetryPacket(payload: IIngestTelemetryInput): Promise<void> {
    await httpRequest<{ status: string }>("/api/telemetry", {
        method: "POST",
        json: payload,
    });
}

/**
 * Consulta o estado atual das portas UDP e do Broker MQTT embarcado.
 */
export async function fetchAdaptersState(): Promise<{
    udpPorts: number[];
    mqttPort: number | null;
}> {
    const [udpData, mqttData] = await Promise.all([
        httpRequest<{ ports?: number[] }>("/api/telemetry/udp").catch(() => ({ ports: [] })),
        httpRequest<{ port?: number | null }>("/api/telemetry/mqtt").catch(() => ({ port: null })),
    ]);

    return {
        udpPorts: udpData.ports || [],
        mqttPort: mqttData.port ?? null,
    };
}

/**
 * Abre uma porta no daemon receptor UDP.
 */
export async function openUdpListenerPort(port: number): Promise<number[]> {
    const data = await httpRequest<{ ports?: number[] }>("/api/telemetry/udp", {
        method: "POST",
        json: { port },
    });
    return data.ports || [];
}

/**
 * Encerra uma porta ativa no daemon receptor UDP.
 */
export async function closeUdpListenerPort(port: number): Promise<number[]> {
    const data = await httpRequest<{ ports?: number[] }>(`/api/telemetry/udp?port=${port}`, {
        method: "DELETE",
    });
    return data.ports || [];
}

/**
 * Inicia o broker MQTT v3.1.1 embarcado na porta TCP especificada.
 */
export async function startMqttBrokerPort(port: number): Promise<number> {
    const data = await httpRequest<{ port: number }>("/api/telemetry/mqtt", {
        method: "POST",
        json: { port },
    });
    return data.port;
}

/**
 * Encerra o broker MQTT embarcado.
 */
export async function stopMqttBrokerPort(): Promise<void> {
    await httpRequest<{ port: null }>("/api/telemetry/mqtt", {
        method: "DELETE",
    });
}

/**
 * Executa leitura ativa de registrador Holding via cliente Modbus/TCP (Function Code 0x03).
 */
export async function triggerModbusRead(options: IModbusReadOptions): Promise<void> {
    await httpRequest<{ status: string }>("/api/telemetry/modbus", {
        method: "POST",
        json: options,
    });
}

/**
 * Envia um comando/setpoint do Supervisório SCADA através do protocolo configurado.
 */
export async function sendTelemetryCommand(
    payload: ISendTelemetryCommandInput
): Promise<ISendTelemetryCommandResponse> {
    return httpRequest<ISendTelemetryCommandResponse>("/api/telemetry/command", {
        method: "POST",
        json: payload,
    });
}
