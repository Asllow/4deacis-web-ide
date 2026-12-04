/**
 * @module @4diac/shared/schemas/save.schema
 * @description Schemas Zod e tipos para exportação (download) e importação (upload) portável de saves em JSON.
 */

import { z } from "zod";
import { FlowDataSchema, FlowEdgeSchema, FlowNodeSchema } from "./project.schema";
import { WidgetConfigSchema, type IWidgetConfig } from "./dashboard.schema";

/** Versão atual do formato portável de save JSON. */
export const SAVE_FILE_FORMAT_VERSION = 1 as const;

/** Tamanho máximo permitido para leitura e upload de saves (2 MB). */
export const SAVE_FILE_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Schema de validação para arquivo JSON de save de Malha de Controle (IEC 61499).
 * `kind` é opcional para permitir compatibilidade com payloads legados de `IProjectPayload`.
 */
export const MeshSaveFileSchema = z.object({
    kind: z.literal("4diac-mesh").optional(),
    version: z.number().int().positive().optional(),
    exportedAt: z.string().optional(),
    name: z.string().trim().min(1).optional(),
    flowData: FlowDataSchema,
});

/**
 * Schema de validação para arquivo JSON de save de Painel Supervisório (IHM/SCADA).
 * `widgets` não possui `.default([])` para impedir que objetos vazios ou de malha sejam aceitos.
 */
export const DashboardSaveFileSchema = z.object({
    kind: z.literal("4diac-dashboard").optional(),
    version: z.number().int().positive().optional(),
    exportedAt: z.string().optional(),
    name: z.string().trim().min(1).optional(),
    widgets: z.array(WidgetConfigSchema),
});

/** Estrutura canônica exportada em JSON de uma Malha de Controle. */
export type IMeshSaveFile = {
    kind: "4diac-mesh";
    version: number;
    exportedAt: string;
    name: string;
    flowData: {
        nodes: Array<z.infer<typeof FlowNodeSchema>>;
        edges: Array<z.infer<typeof FlowEdgeSchema>>;
    };
};

/** Estrutura canônica exportada em JSON de um Painel Supervisório SCADA. */
export type IDashboardSaveFile = {
    kind: "4diac-dashboard";
    version: number;
    exportedAt: string;
    name: string;
    widgets: IWidgetConfig[];
};

/** Resultado validado da importação de um save de Malha de Controle. */
export type IParsedMeshSave = {
    name: string;
    flowData: IMeshSaveFile["flowData"];
};

/** Resultado validado da importação de um save de Painel Supervisório. */
export type IParsedDashboardSave = {
    name: string;
    widgets: IWidgetConfig[];
};
