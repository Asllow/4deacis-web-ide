/**
 * @module @4diac/shared/schemas/dashboard.schema
 * @description Schemas Zod e tipos compartilhados para painéis supervisórios SCADA e instrumentos visuais.
 */

import { z } from "zod";
import { CommandTargetSchema } from "./telemetry.schema";

/**
 * Tipos de instrumentos visuais suportados pelo supervisório SCADA.
 */
export const WidgetTypeSchema = z.enum([
    "line_chart",
    "gauge",
    "value_card",
    "status_led",
    "history_table",
    "setpoint_control",
    "setpoint_schedule",
]);

/**
 * Etapa individual de uma sequência programada de setpoints com duração em segundos.
 */
export const SetpointStepSchema = z.object({
    id: z.string(),
    value: z.number().finite(),
    durationSec: z.number().positive(),
});

/**
 * Direções de redimensionamento de um instrumento na grade de 24 colunas.
 */
export type ResizeDirection = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/**
 * Schema de coordenadas e dimensões de um instrumento na grade supervisória.
 */
export const WidgetLayoutSchema = z.object({
    x: z.number(),
    y: z.number(),
    w: z.number(),
    h: z.number(),
    colSpan: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    rowSpan: z.union([z.literal(1), z.literal(2)]).optional(),
});

/**
 * Schema de configuração individual de um instrumento (widget) supervisório.
 */
export const WidgetConfigSchema = z.object({
    id: z.string(),
    type: WidgetTypeSchema,
    title: z.string(),
    address: z.string(),
    unit: z.string().optional(),
    persistHistory: z.boolean().optional(),
    layout: WidgetLayoutSchema,
    options: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    commandTarget: CommandTargetSchema.optional(),
    setpointSteps: z.array(SetpointStepSchema).optional(),
});

/**
 * Schema completo de um painel supervisório (Dashboard SCADA).
 */
export const DashboardPayloadSchema = z.object({
    id: z.string().min(1, { message: "ID do dashboard é obrigatório" }),
    userId: z.string().min(1, { message: "userId do dashboard é obrigatório" }),
    name: z.string().default("Painel sem título"),
    widgets: z.array(WidgetConfigSchema).default([]),
    updatedAt: z.string().optional(),
});

/** Tipo de instrumento supervisório. */
export type WidgetType = z.infer<typeof WidgetTypeSchema>;

/** Etapa de um perfil programado de setpoints. */
export type ISetpointStep = z.infer<typeof SetpointStepSchema>;

/** Coordenadas e dimensões na grade supervisória. */
export type IWidgetLayout = z.infer<typeof WidgetLayoutSchema>;

/** Configuração de um instrumento supervisório. */
export type IWidgetConfig = z.infer<typeof WidgetConfigSchema>;

/** Payload de um painel supervisório persistido. */
export type IDashboardPayload = {
    id: string;
    userId: string;
    name: string;
    widgets: IWidgetConfig[];
    updatedAt: string;
};
