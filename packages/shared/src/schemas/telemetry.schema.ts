/**
 * @module @4diac/shared/schemas/telemetry.schema
 * @description Schemas de validação Zod e DTOs para o Broker Dinâmico de Telemetria e adaptadores (UDP, MQTT, Modbus/TCP).
 */

import { z } from "zod";

/**
 * Protocolos de comunicação industrial suportados pelo Broker Dinâmico.
 */
export const TelemetryProtocolSchema = z.enum([
    "udp",
    "mqtt",
    "http",
    "modbus",
    "s7",
    "websocket",
    "internal",
]);

/**
 * Tipos de dados primitivos inferidos automaticamente pelo Broker de Telemetria.
 */
export const TelemetryDataTypeSchema = z.enum(["number", "string", "boolean", "json"]);

/**
 * Schema de um canal ativo de telemetria (estado atual da variável/tag).
 */
export const TelemetryChannelSchema = z.object({
    /** Endereço/Tag único da variável (ex.: `planta/motor1/rpm`, `udp:4500`, `modbus://192.168.1.100:502/reg/0`). */
    address: z.string(),
    /** Último valor recebido no canal. */
    lastValue: z.unknown(),
    /** Tipo de dado inferido da última amostra. */
    dataType: TelemetryDataTypeSchema,
    /** Protocolo de origem da última amostra. */
    protocol: TelemetryProtocolSchema,
    /** Endereço IP de origem do pacote, quando aplicável. */
    sourceIp: z.string().optional(),
    /** Indica se as amostras recebidas neste canal devem ser gravadas na coleção histórica. */
    persistHistory: z.boolean(),
    /** Carimbo de tempo ISO 8601 da última leitura. */
    updatedAt: z.string(),
});

/**
 * Schema de uma amostra histórica de série temporal (Time-Series Point).
 */
export const TelemetryPointSchema = z.object({
    address: z.string(),
    value: z.unknown(),
    protocol: TelemetryProtocolSchema,
    sourceIp: z.string().optional(),
    timestamp: z.string(),
});

/**
 * Schema de entrada para ingestão de pacote de telemetria (`POST /api/telemetry`).
 */
export const IngestTelemetryRequestSchema = z.object({
    address: z.string().trim().min(1, { message: "Campos 'address' e 'value' são obrigatórios" }),
    value: z.unknown().refine((val) => val !== undefined, {
        message: "Campos 'address' e 'value' são obrigatórios",
    }),
    protocol: TelemetryProtocolSchema.optional().default("http"),
    sourceIp: z.string().optional(),
    forcePersist: z.boolean().optional(),
});

/**
 * Schema para ativação/desativação de persistência histórica (`PATCH /api/telemetry`).
 */
export const UpdateChannelPersistenceSchema = z.object({
    address: z.string().trim().min(1, {
        message: "Campos 'address' e 'persistHistory' (boolean) são obrigatórios",
    }),
    persistHistory: z.boolean({
        message: "Campos 'address' e 'persistHistory' (boolean) são obrigatórios",
    }),
});

/**
 * Schema para abertura de porta em adaptadores de transporte UDP ou MQTT (`1024` a `65535`).
 */
export const NetworkPortRequestSchema = z.object({
    port: z
        .number()
        .int()
        .min(1024, { message: "Informe uma porta válida entre 1024 e 65535." })
        .max(65535, { message: "Informe uma porta válida entre 1024 e 65535." }),
});

/**
 * Schema para leitura ativa de registradores Holding via Modbus/TCP (Function Code 0x03).
 */
export const ModbusReadRequestSchema = z.object({
    ip: z.string().trim().min(1, { message: "Campo 'ip' é obrigatório" }),
    port: z.number().int().min(1).max(65535).optional().default(502),
    unitId: z.number().int().min(0).max(255).optional().default(1),
    register: z.number().int().min(0).max(65535).optional().default(0),
    count: z.number().int().min(1).max(16).optional().default(1),
    forcePersist: z.boolean().optional(),
});

/**
 * Destino de envio de comando/setpoint via datagrama UDP.
 */
export const UdpCommandTargetSchema = z.object({
    protocol: z.literal("udp"),
    ip: z.string().trim().min(1, { message: "Campo 'ip' é obrigatório" }),
    port: z.number().int().min(1).max(65535).default(5000),
    encoding: z.enum(["float32_le", "int32_le", "ascii"]).default("float32_le"),
});

/**
 * Destino de envio de comando/setpoint via escrita Modbus/TCP (`FC 0x06` / `FC 0x10`).
 */
export const ModbusCommandTargetSchema = z.object({
    protocol: z.literal("modbus"),
    ip: z.string().trim().min(1, { message: "Campo 'ip' é obrigatório" }),
    port: z.number().int().min(1).max(65535).default(502),
    unitId: z.number().int().min(0).max(255).default(1),
    register: z.number().int().min(0).max(65535).default(0),
    encoding: z.enum(["int16", "uint16", "float32_be"]).default("int16"),
});

/**
 * Destino de envio de comando/setpoint via publicação em tópico MQTT (broker embarcado ou externo).
 */
export const MqttCommandTargetSchema = z.object({
    protocol: z.literal("mqtt"),
    mode: z.enum(["embedded", "external"]).default("embedded"),
    topic: z.string().trim().min(1, { message: "Campo 'topic' é obrigatório" }),
    ip: z.string().trim().optional(),
    port: z.number().int().min(1).max(65535).optional().default(1883),
    encoding: z.enum(["ascii", "float32_le"]).default("ascii"),
});

/**
 * Destino de envio de comando/setpoint direto para CLP Siemens S7 via ISO-on-TCP (RFC 1006).
 */
export const S7CommandTargetSchema = z.object({
    protocol: z.literal("s7"),
    ip: z.string().trim().min(1, { message: "Campo 'ip' é obrigatório" }),
    port: z.number().int().min(1).max(65535).default(102),
    rack: z.number().int().min(0).max(7).default(0),
    slot: z.number().int().min(0).max(31).default(2),
    tag: z.string().trim().min(1, { message: "Campo 'tag' S7 é obrigatório" }),
    dataType: z.enum(["auto", "int16", "uint16", "dint", "real", "bit"]).default("auto"),
});

/**
 * Destino de envio de comando/setpoint apenas para o Broker Dinâmico interno do SCADA.
 */
export const InternalCommandTargetSchema = z.object({
    protocol: z.literal("internal"),
    address: z.string().trim().min(1, { message: "Campo 'address' é obrigatório" }),
});

/**
 * Schema discriminado pelo protocolo para destinos de escrita/comando do Supervisório SCADA.
 */
export const CommandTargetSchema = z.discriminatedUnion("protocol", [
    UdpCommandTargetSchema,
    ModbusCommandTargetSchema,
    MqttCommandTargetSchema,
    S7CommandTargetSchema,
    InternalCommandTargetSchema,
]);

/**
 * Schema de requisição para despacho de comando/setpoint (`POST /api/telemetry/command`).
 */
export const SendTelemetryCommandRequestSchema = z.object({
    value: z.number().finite({ message: "Valor numérico finito é obrigatório" }),
    target: CommandTargetSchema,
    mirrorToBroker: z.boolean().optional().default(true),
    mirrorAddress: z.string().trim().optional(),
    forcePersist: z.boolean().optional(),
});

/** Tipo de protocolo de telemetria. */
export type TelemetryProtocol = z.infer<typeof TelemetryProtocolSchema>;

/** Tipo de protocolo suportado para comandos de saída do SCADA. */
export type CommandProtocol = "udp" | "modbus" | "mqtt" | "s7" | "internal";

/** Destino de comando UDP. */
export type IUdpCommandTarget = z.infer<typeof UdpCommandTargetSchema>;

/** Destino de comando Modbus/TCP. */
export type IModbusCommandTarget = z.infer<typeof ModbusCommandTargetSchema>;

/** Destino de comando MQTT. */
export type IMqttCommandTarget = z.infer<typeof MqttCommandTargetSchema>;

/** Destino de comando Siemens S7. */
export type IS7CommandTarget = z.infer<typeof S7CommandTargetSchema>;

/** Destino de comando interno no Broker SCADA. */
export type IInternalCommandTarget = z.infer<typeof InternalCommandTargetSchema>;

/** União discriminada dos destinos de comando do SCADA. */
export type ICommandTarget = z.infer<typeof CommandTargetSchema>;

/** DTO de entrada para envio de comando/setpoint. */
export type ISendTelemetryCommandInput = z.input<typeof SendTelemetryCommandRequestSchema>;

/** DTO de resposta após despacho de comando/setpoint. */
export type ISendTelemetryCommandResponse = {
    status: "ok";
    protocol: CommandProtocol;
    value: number;
    sentAt: string;
    summary: string;
    channel?: ITelemetryChannel;
};

/** Tipo de dado inferido de telemetria. */
export type TelemetryDataType = z.infer<typeof TelemetryDataTypeSchema>;

/** Interface de um canal ativo de telemetria. */
export type ITelemetryChannel = z.infer<typeof TelemetryChannelSchema>;

/** Interface de um ponto na série temporal de telemetria. */
export type ITelemetryPoint = z.infer<typeof TelemetryPointSchema>;

/** DTO de entrada para ingestão de pacote de telemetria. */
export type IIngestTelemetryInput = {
    address: string;
    value: unknown;
    protocol?: TelemetryProtocol;
    sourceIp?: string;
    forcePersist?: boolean;
};

/** Opções de leitura Modbus/TCP. */
export type IModbusReadOptions = {
    ip: string;
    port?: number;
    unitId?: number;
    register?: number;
    count?: number;
    forcePersist?: boolean;
};
