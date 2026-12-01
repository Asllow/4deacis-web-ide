/**
 * @module @4diac/web/features/device-discovery/api/deviceApi
 * @description Cliente HTTP para descoberta mDNS e provisionamento de hostname em controladores ESP32.
 */

import type { IDiscoveredDevice } from "@4diac/shared";
import { httpRequest } from "@/shared";

/**
 * Consulta a lista de controladores ESP32 descobertos na rede local via mDNS.
 *
 * @returns Lista de dispositivos descobertos.
 */
export async function fetchDiscoveredDevices(): Promise<IDiscoveredDevice[]> {
    const data = await httpRequest<{ devices?: IDiscoveredDevice[] }>("/api/devices");
    return data.devices || [];
}

/**
 * Solicita o provisionamento de um novo identificador (hostname) em um controlador ESP32.
 *
 * @param ip - Endereço IPv4 do controlador.
 * @param newName - Novo nome lógico a ser atribuído.
 * @returns Resposta de confirmação do provisionamento.
 */
export async function provisionDevice(
    ip: string,
    newName: string
): Promise<{ status: string; message?: string }> {
    return httpRequest<{ status: string; message?: string }>("/api/provision", {
        method: "POST",
        json: { ip, name: newName },
    });
}
