/**
 * @module @4diac/api/modules/projects/infrastructure/project.routes
 * @description Registro de rotas HTTP do módulo `projects`.
 */

import { projectController } from "./project.infrastructure";

/**
 * Resolve requisições destinadas ao contexto `/api/projects`.
 *
 * @param pathname - Caminho normalizado da URL.
 * @param method - Verbo HTTP em maiúsculas.
 * @param request - Objeto `Request`.
 * @returns `Response` ou `null` caso a rota não pertença a este módulo.
 */
export async function handleProjectRoutes(
    pathname: string,
    method: string,
    request: Request
): Promise<Response | null> {
    if (pathname === "/api/projects/events" && method === "GET") {
        return projectController.handleEventsStream(request);
    }
    if (pathname === "/api/projects") {
        if (method === "GET") return projectController.handleGet(request);
        if (method === "POST") return projectController.handlePost(request);
        if (method === "DELETE") return projectController.handleDelete(request);
    }
    return null;
}
