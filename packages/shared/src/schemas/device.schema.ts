/**
 * @module @4diac/shared/schemas/device.schema
 * @description Schemas Zod e tipos compartilhados para descoberta mDNS, provisionamento e deploy em controladores ESP32.
 */

import { z } from "zod";

/**
 * Schema de um dispositivo controlador descoberto via mDNS (Bonjour).
 */
export const DiscoveredDeviceSchema = z.object({
    /** Endereço MAC físico reportado via registro TXT mDNS. */
    mac: z.string(),
    /** Modelo de placa reportado pelo firmware (ex.: `ESP32-S3`, `ESP32`). */
    board: z.string(),
    /** Endereço IPv4 ativo na rede local. */
    ip: z.string(),
    /** Porta HTTP exposta pelo runtime embarcado. */
    port: z.number(),
    /** Nome lógico atribuído ao controlador no registro central. */
    name: z.string(),
    /** Hostname atualmente configurado na NVS do controlador remoto. */
    actualName: z.string(),
    /** Indica se o dispositivo foi avistado pela primeira vez nesta varredura. */
    isNew: z.boolean(),
    /** Indica divergência entre o nome registrado no banco e o hostname reportado pelo ESP32. */
    hasConflict: z.boolean(),
});

/**
 * Schema de requisição para provisionamento de hostname em um controlador ESP32 (`POST /api/provision`).
 */
export const ProvisionDeviceRequestSchema = z.object({
    /** Endereço IPv4 do controlador alvo. */
    ip: z.string().trim().min(1, { message: "IP e nome são obrigatórios" }),
    /** Novo identificador/hostname a ser gravado na NVS do ESP32. */
    name: z.string().trim().min(1, { message: "IP e nome são obrigatórios" }),
});

/**
 * Schema de um bloco funcional compilado para execução no runtime ESP32.
 */
export const CompiledBlockPayloadSchema = z.object({
    id: z.string(),
    type: z.string(),
    config: z.record(z.string(), z.unknown()),
});

/**
 * Schema de uma conexão compilada (`Origem.Porta -> Destino.Porta`).
 */
export const CompiledConnectionPayloadSchema = z.object({
    source: z.string(),
    target: z.string(),
});

/**
 * Schema da topologia lógica destinada a um controlador específico.
 */
export const MeshTopologyPayloadSchema = z.object({
    network_name: z.string(),
    blocks: z.array(CompiledBlockPayloadSchema),
    connections: z.array(CompiledConnectionPayloadSchema),
});

/**
 * Schema de requisição para deploy de malha em um controlador ESP32 (`POST /api/deploy`).
 */
export const DeployMeshRequestSchema = z.object({
    /** Endereço IPv4 do controlador ESP32 de destino. */
    ip: z.string().trim().min(1, { message: "IP e payload são obrigatórios" }),
    /** Topologia de blocos e conexões particionada para este controlador. */
    payload: MeshTopologyPayloadSchema,
});

/** DTO de um dispositivo descoberto na rede. */
export type IDiscoveredDevice = z.infer<typeof DiscoveredDeviceSchema>;

/** DTO de um bloco funcional compilado. */
export type IBlockPayload = z.infer<typeof CompiledBlockPayloadSchema>;

/** DTO de uma conexão compilada. */
export type IConnectionPayload = z.infer<typeof CompiledConnectionPayloadSchema>;

/** DTO de deploy distribuído por controlador. */
export type IDeployPayload = z.infer<typeof DeployMeshRequestSchema>;

/** DTO de requisição de provisionamento. */
export type IProvisionDeviceRequestDTO = z.infer<typeof ProvisionDeviceRequestSchema>;
