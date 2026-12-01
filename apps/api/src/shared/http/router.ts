/**
 * @module @4diac/api/shared/http/router
 * @description Micro-roteador HTTP baseado nos padrões Web Fetch API (`Request` / `Response`)
 * com cabeçalhos de blindagem Helmet, CORS restritivo e tratamento seguro de exceções (sem vazamento de stack traces).
 */

import { ZodError } from "zod";
import { AppError, TooManyRequestsError } from "./errors";
import { getSecurityHeaders } from "../security/security";

/**
 * Assinatura de um handler HTTP assíncrono baseado na Web Fetch API.
 */
export type HttpHandler = (request: Request) => Promise<Response> | Response;

/**
 * Cria uma resposta HTTP JSON padronizada com cabeçalhos de segurança Helmet e CORS restritivo.
 *
 * @param data - Corpo serializável em JSON.
 * @param status - Código HTTP (padrão `200`).
 * @param extraHeaders - Cabeçalhos adicionais opcionais (ex.: `Set-Cookie`, `Retry-After`).
 * @param request - Requisição original para resolução de `Origin` no CORS.
 * @returns Instância de `Response` pronta para transmissão.
 */
export function jsonResponse(
    data: unknown,
    status: number = 200,
    extraHeaders?: Record<string, string>,
    request?: Request
): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            ...getSecurityHeaders(request),
            ...extraHeaders,
        },
    });
}

/**
 * Converte qualquer exceção capturada em uma resposta HTTP JSON semântica,
 * ocultando detalhes internos (`stack traces` e mensagens cruas de infraestrutura) em falhas 500.
 *
 * @param error - Exceção lançada pelo caso de uso, controlador ou parser Zod.
 * @param fallbackMessage - Mensagem pública segura para erros internos inesperados (`HTTP 500`).
 * @param request - Requisição original opcional.
 * @returns Resposta HTTP formatada com `{ error: string }`.
 */
export function handleHttpError(
    error: unknown,
    fallbackMessage: string = "Erro interno no servidor.",
    request?: Request
): Response {
    if (error instanceof TooManyRequestsError) {
        return jsonResponse(
            { error: error.message },
            error.statusCode,
            { "Retry-After": String(error.retryAfterSeconds) },
            request
        );
    }

    if (error instanceof AppError) {
        return jsonResponse({ error: error.message }, error.statusCode, undefined, request);
    }

    if (error instanceof ZodError) {
        const firstIssue = error.issues[0];
        const msg = firstIssue?.message || "Dados de entrada inválidos.";
        return jsonResponse(
            {
                error: msg,
                issues: error.issues.map((i) => ({
                    path: i.path,
                    message: i.message,
                })),
            },
            400,
            undefined,
            request
        );
    }

    // Loga internamente no console do servidor mas NUNCA expõe stack trace ou detalhes internos ao cliente
    console.error("[@4diac/api] Exceção interna não tratada:", error);
    return jsonResponse({ error: fallbackMessage }, 500, undefined, request);
}
