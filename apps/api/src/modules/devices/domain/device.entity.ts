/**
 * @module @4diac/api/modules/devices/domain/device.entity
 * @description Entidades puras, regras de negócio de nomenclatura sequencial e portas de saída
 * para descoberta mDNS, provisionamento e deploy em controladores ESP32.
 */

import type { IDiscoveredDevice } from "@4diac/shared";

/**
 * Item individual armazenado no registro persistente de controladores conhecidos.
 */
export interface IDeviceRegistryEntry {
    /** Nome lógico atribuído ao controlador (ex.: `ESP32S3-0001`). */
    name: string;
    /** Modelo de hardware da placa (ex.: `ESP32-S3`). */
    board: string;
    /** Data/hora ISO 8601 do primeiro avistamento na rede. */
    firstSeen: string;
}

/**
 * Mapa indexado pelo endereço MAC físico do controlador.
 */
export interface IDeviceRegistryMap {
    [mac: string]: IDeviceRegistryEntry;
}

/**
 * Dados brutos capturados de um anúncio de serviço mDNS na rede local.
 */
export interface IRawMdnsAnnouncement {
    mac: string;
    board: string;
    actualName: string;
    ip: string;
    port: number;
}

/**
 * Regra pura de domínio: gera um identificador sequencial padronizado (`<PLACA>-0001`)
 * baseado na quantidade de dispositivos da mesma família já catalogados no registro.
 *
 * @param board - Nome bruto da placa reportado via TXT mDNS.
 * @param registry - Mapa de dispositivos registrados até o momento.
 * @returns Identificador sequencial formatado (ex.: `ESP32S3-0001`).
 */
export function generateSequentialDeviceName(
    board: string,
    registry: IDeviceRegistryMap
): string {
    const prefix = board.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

    let count = 0;
    for (const mac in registry) {
        if (registry[mac].name.startsWith(prefix)) {
            count++;
        }
    }

    const sequential = String(count + 1).padStart(4, "0");
    return `${prefix}-${sequential}`;
}

/**
 * Porta de saída (Repository Port) para leitura e gravação do registro de controladores.
 */
export interface IDeviceRegistryRepositoryPort {
    /**
     * Carrega o mapa completo de dispositivos registrados.
     *
     * @returns Mapa indexado por endereço MAC.
     */
    loadRegistry(): Promise<IDeviceRegistryMap>;

    /**
     * Persiste o mapa atualizado de dispositivos no banco de dados e no espelho local.
     *
     * @param registry - Mapa atualizado de dispositivos.
     */
    saveRegistry(registry: IDeviceRegistryMap): Promise<void>;
}

/**
 * Porta de saída (Adapter Port) para varredura de serviços HTTP via mDNS/Bonjour.
 */
export interface IMdnsScannerPort {
    /**
     * Escaneia a rede local pelo período especificado em busca de controladores anunciando mDNS.
     *
     * @param timeoutMs - Duração da janela de escuta em milissegundos.
     * @returns Lista de anúncios mDNS brutos recebidos.
     */
    scan(timeoutMs?: number): Promise<IRawMdnsAnnouncement[]>;

    /**
     * Invalida o cache local e reinicia o navegador mDNS para um endereço IP específico.
     *
     * @param ip - Endereço IPv4 do controlador cujo cache deve ser limpo.
     */
    invalidateByIp?(ip: string): void;
}

/**
 * Porta de saída (Gateway Port) para comunicação HTTP direta com o firmware ESP32.
 */
export interface IEsp32GatewayPort {
    /**
     * Envia comando de provisionamento de hostname (`POST http://<ip>/provision`).
     *
     * @param ip - Endereço IPv4 do controlador.
     * @param name - Novo identificador a ser gravado na NVS.
     * @returns Resposta JSON retornada pelo controlador.
     */
    provision(ip: string, name: string): Promise<Record<string, unknown>>;

    /**
     * Transmite o payload JSON da malha compilada (`POST http://<ip>/deploy`).
     *
     * @param ip - Endereço IPv4 do controlador.
     * @param payload - Topologia de blocos e conexões.
     * @returns Resposta JSON retornada pelo runtime C++ do ESP32.
     */
    deploy(ip: string, payload: Record<string, unknown>): Promise<Record<string, unknown>>;
}

export type { IDiscoveredDevice };
