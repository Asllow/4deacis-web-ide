/**
 * @module @4diac/api/modules/telemetry/infrastructure/telemetry.routes
 * @description Registro de rotas HTTP do módulo `telemetry` (`/api/telemetry` e sub-rotas `udp`, `mqtt`, `modbus`).
 */

import { telemetryController } from "./telemetry.infrastructure";

/**
 * Resolve requisições destinadas ao contexto de telemetria e protocolos industriais.
 *
 * @param pathname - Caminho normalizado da URL.
 * @param method - Verbo HTTP em maiúsculas.
 * @param request - Objeto `Request`.
 * @returns `Response` ou `null` caso a rota não pertença a este módulo.
 */
export async function handleTelemetryRoutes(
    pathname: string,
    method: string,
    request: Request
): Promise<Response | null> {
    if (pathname === "/api/telemetry") {
        if (method === "GET") return telemetryController.handleGet(request);
        if (method === "POST") return telemetryController.handlePost(request);
        if (method === "PATCH") return telemetryController.handlePatch(request);
    }

    if (pathname === "/api/telemetry/udp") {
        if (method === "GET") return telemetryController.handleUdpGet(request);
        if (method === "POST") return telemetryController.handleUdpPost(request);
        if (method === "DELETE") return telemetryController.handleUdpDelete(request);
    }

    if (pathname === "/api/telemetry/mqtt") {
        if (method === "GET") return telemetryController.handleMqttGet(request);
        if (method === "POST") return telemetryController.handleMqttPost(request);
        if (method === "DELETE") return telemetryController.handleMqttDelete(request);
    }

    if (pathname === "/api/telemetry/modbus" && method === "POST") {
        return telemetryController.handleModbusPost(request);
    }

    if (pathname === "/api/telemetry/command" && method === "POST") {
        return telemetryController.handleCommandPost(request);
    }

    return null;
}
