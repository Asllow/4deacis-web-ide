/**
 * @module @4diac/shared/schemas/auth
 * @description Schemas Zod e DTOs compartilhados para autenticação e registro de operadores.
 */

import { z } from "zod";

/**
 * Modo de operação do endpoint de autenticação: login de conta existente ou registro de novo operador.
 */
export const AuthModeSchema = z.enum(["login", "register"]);

/**
 * Schema de validação de entrada para `POST /api/auth` com limites de comprimento e caracteres seguros
 * contra NoSQL Injection e ataques de negação de serviço em funções KDF.
 */
export const AuthRequestSchema = z.object({
    mode: AuthModeSchema.default("login"),
    username: z
        .string()
        .trim()
        .min(2, "O nome de usuário deve ter pelo menos 2 caracteres.")
        .max(64, "O nome de usuário deve ter no máximo 64 caracteres.")
        .regex(
            /^[a-zA-Z0-9_.-]+$/,
            "O nome de usuário pode conter apenas letras, números, ponto, hífen e sublinhado."
        ),
    password: z
        .string()
        .min(4, "A senha deve ter pelo menos 4 caracteres.")
        .max(128, "A senha deve ter no máximo 128 caracteres."),
});

/**
 * Schema de resposta de sucesso do endpoint `POST /api/auth`.
 */
export const AuthResponseSchema = z.object({
    status: z.literal("ok"),
    username: z.string(),
});

/** Tipo inferido para o modo de autenticação. */
export type AuthMode = z.infer<typeof AuthModeSchema>;

/** DTO de requisição para autenticação/registro. */
export type IAuthRequestDTO = z.infer<typeof AuthRequestSchema>;

/** DTO de resposta de autenticação/registro. */
export type IAuthResponseDTO = z.infer<typeof AuthResponseSchema>;
