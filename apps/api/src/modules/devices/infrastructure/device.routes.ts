/**
 * @module @4diac/api/modules/devices/infrastructure/device.routes
 * @description Definição de rotas HTTP do módulo `devices` (`/api/devices`, `/api/provision`, `/api/deploy`).
 */

import { deviceController } from "./device.infrastructure";

/**
 * Roteador do módulo `devices`.
 *
 * @param pathname - Caminho da URL da requisição.
 * @param method - Método HTTP (`GET`, `POST`).
 * @param request - Objeto `Request` da Web Fetch API.
 * @returns `Response` caso a rota pertença ao módulo, ou `null` caso contrário.
 */
export async function handleDeviceRoutes(
    pathname: string,
    method: string,
    request: Request
): Promise<Response | null> {
    if (pathname === "/api/devices" && method === "GET") {
        return deviceController.handleDiscoverGet(request);
    }

    if (pathname === "/api/provision" && method === "POST") {
        return deviceController.handleProvisionPost(request);
    }

    if (pathname === "/api/deploy" && method === "POST") {
        return deviceController.handleDeployPost(request);
    }

    return null;
}
