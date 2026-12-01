/**
 * @module @4diac/api/app
 * @description Composição central do Modular Monolith (`@4diac/api`).
 * Registra todos os módulos de domínio (`auth`, `projects`, `devices`, `telemetry`, `dashboards`),
 * aplica Rate Limiting, CORS restritivo, cabeçalhos Helmet e expõe a especificação viva OpenAPI 3.1.
 */

import { handleHttpError, jsonResponse } from "./shared/http/router";
import { enforceRateLimit, getSecurityHeaders } from "./shared/security/security";
import { buildOpenApiDocument, renderScalarApiDocsHtml } from "./shared/openapi/registry";
import { handleAuthRoutes } from "./modules/auth/infrastructure/auth.routes";
import { handleProjectRoutes } from "./modules/projects/infrastructure/project.routes";
import { handleDashboardRoutes } from "./modules/dashboards/infrastructure/dashboard.routes";
import { handleDeviceRoutes } from "./modules/devices/infrastructure/device.routes";
import { handleTelemetryRoutes } from "./modules/telemetry/infrastructure/telemetry.routes";

const moduleRouters = [
    handleAuthRoutes,
    handleProjectRoutes,
    handleDashboardRoutes,
    handleDeviceRoutes,
    handleTelemetryRoutes,
];

/**
 * Despacha uma requisição padrão Web Fetch (`Request`) para o controlador do módulo correspondente,
 * aplicando Rate Limiting e cabeçalhos de segurança.
 *
 * @param request - Objeto `Request` contendo método, URL, cabeçalhos e corpo.
 * @returns Promessa resolvida com o objeto `Response` HTTP.
 */
export async function handleApiRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();

    if (method === "OPTIONS") {
        return new Response(null, {
            status: 204,
            headers: getSecurityHeaders(request),
        });
    }

    try {
        enforceRateLimit(request, pathname, method);
    } catch (rateErr) {
        return handleHttpError(rateErr, "Limite de requisições excedido.", request);
    }

    if (pathname === "/api/openapi.json" && method === "GET") {
        return jsonResponse(buildOpenApiDocument(), 200, undefined, request);
    }

    if (pathname === "/api/docs" && method === "GET") {
        const secHeaders = getSecurityHeaders(request);
        return new Response(renderScalarApiDocsHtml(), {
            status: 200,
            headers: {
                ...secHeaders,
                "Content-Type": "text/html; charset=utf-8",
                "Content-Security-Policy":
                    "default-src 'self' https://cdn.jsdelivr.net; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https:; font-src 'self' data: https://cdn.jsdelivr.net; connect-src 'self'",
            },
        });
    }

    for (const routeHandler of moduleRouters) {
        const response = await routeHandler(pathname, method, request);
        if (response) return response;
    }

    return jsonResponse(
        { error: `Rota não encontrada: ${method} ${pathname}` },
        404,
        undefined,
        request
    );
}
