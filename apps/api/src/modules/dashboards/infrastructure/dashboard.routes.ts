/**
 * @module @4diac/api/modules/dashboards/infrastructure/dashboard.routes
 * @description Registro de rotas HTTP do módulo `dashboards`.
 */

import { dashboardController } from "./dashboard.infrastructure";

/**
 * Resolve requisições destinadas ao contexto `/api/dashboards`.
 *
 * @param pathname - Caminho normalizado da URL.
 * @param method - Verbo HTTP em maiúsculas.
 * @param request - Objeto `Request`.
 * @returns `Response` ou `null` caso a rota não pertença a este módulo.
 */
export async function handleDashboardRoutes(
    pathname: string,
    method: string,
    request: Request
): Promise<Response | null> {
    if (pathname === "/api/dashboards") {
        if (method === "GET") return dashboardController.handleGet(request);
        if (method === "POST") return dashboardController.handlePost(request);
        if (method === "DELETE") return dashboardController.handleDelete(request);
    }
    return null;
}
