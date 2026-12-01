/**
 * @module @4diac/web/features/mesh-editor/api/deployApi
 * @description Cliente HTTP para envio de topologias compiladas ao endpoint `/api/deploy`.
 */

import { httpRequest } from "@/shared";

/**
 * Envia a topologia de blocos e conexões particionada para um controlador ESP32 específico.
 *
 * @param ip - Endereço IPv4 do controlador alvo.
 * @param meshPayload - Objeto contendo `network_name`, `blocks` e `connections`.
 * @returns Status da transmissão.
 * @throws {Error} Caso ocorra timeout ou recusa pelo ESP32.
 */
export async function deployMesh(
    ip: string,
    meshPayload: Record<string, unknown>
): Promise<{ status: string }> {
    return httpRequest<{ status: string }>("/api/deploy", {
        method: "POST",
        json: { ip, payload: meshPayload },
    });
}
