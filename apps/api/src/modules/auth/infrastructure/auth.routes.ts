/**
 * @module @4diac/api/modules/auth/infrastructure/auth.routes
 * @description Definição de rotas HTTP do módulo de Autenticação (`/api/auth`).
 */

import { authController } from "./auth.infrastructure";

/**
 * Roteador do módulo `auth`.
 *
 * @param pathname - Caminho da URL da requisição.
 * @param method - Método HTTP (`GET`, `POST`, `DELETE`).
 * @param request - Objeto `Request` da Web Fetch API.
 * @returns `Response` caso a rota pertença ao módulo, ou `null` caso contrário.
 */
export async function handleAuthRoutes(
    pathname: string,
    method: string,
    request: Request
): Promise<Response | null> {
    if (pathname === "/api/auth") {
        if (method === "POST") return authController.handlePost(request);
        if (method === "GET") return authController.handleGet(request);
        if (method === "DELETE") return authController.handleDelete(request);
    }
    return null;
}
