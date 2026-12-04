/**
 * @module @4diac/shared
 * @description Ponto único de exportação (Barrel File) para constantes, utilitários,
 * schemas de validação Zod e contratos TypeScript compartilhados entre `apps/web` e `apps/api`.
 */

export * from "./utils/base64";
export * from "./constants/block-schema";
export * from "./constants/widget-catalog";
export * from "./schemas/auth.schema";
export * from "./schemas/project.schema";
export * from "./schemas/device.schema";
export * from "./schemas/telemetry.schema";
export * from "./schemas/dashboard.schema";
export * from "./schemas/save.schema";
