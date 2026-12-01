/**
 * @module @4diac/api/modules/devices/application/device.use-cases
 * @description Casos de uso para descoberta mDNS, reconciliação de identidades, provisionamento e deploy em ESP32
 * com validação Zod e blindagem Anti-SSRF (OWASP API7:2023).
 */

import {
    DeployMeshRequestSchema,
    ProvisionDeviceRequestSchema,
    type IDiscoveredDevice,
} from "@4diac/shared";
import { DomainValidationError } from "@/shared/http/errors";
import { assertSafeLanDeviceIp } from "@/shared/security/security";
import {
    generateSequentialDeviceName,
    type IDeviceRegistryRepositoryPort,
    type IEsp32GatewayPort,
    type IMdnsScannerPort,
} from "../domain/device.entity";

/**
 * Caso de uso que varre a rede local via mDNS e reconcilia os controladores encontrados
 * com o registro persistente, detectando novos dispositivos e divergências de hostname.
 */
export class DiscoverDevicesUseCase {
    private readonly registryRepository: IDeviceRegistryRepositoryPort;
    private readonly mdnsScanner: IMdnsScannerPort;

    constructor(
        registryRepository: IDeviceRegistryRepositoryPort,
        mdnsScanner: IMdnsScannerPort
    ) {
        this.registryRepository = registryRepository;
        this.mdnsScanner = mdnsScanner;
    }

    /**
     * Executa a descoberta mDNS por 3 segundos e atualiza o registro caso novos MACs sejam detectados.
     *
     * @returns Lista de dispositivos únicos reconciliados.
     */
    public async execute(): Promise<{ devices: IDiscoveredDevice[] }> {
        const [registry, announcements] = await Promise.all([
            this.registryRepository.loadRegistry(),
            this.mdnsScanner.scan(3000),
        ]);

        const discovered: IDiscoveredDevice[] = [];
        let registryUpdated = false;

        for (const item of announcements) {
            const { mac, board, actualName, ip, port } = item;
            let deviceName = "";
            let isNew = false;
            let hasConflict = false;
            const actualNameStr = String(actualName);

            if (registry[mac]) {
                deviceName = registry[mac].name;
                const safeActual = actualNameStr.trim().toLowerCase();
                const safeExpected = String(deviceName).trim().toLowerCase();
                isNew = false;
                hasConflict = safeActual !== safeExpected;
            } else {
                deviceName = generateSequentialDeviceName(board, registry);
                registry[mac] = {
                    name: deviceName,
                    board,
                    firstSeen: new Date().toISOString(),
                };
                registryUpdated = true;
                isNew = true;
                hasConflict = false;
            }

            discovered.push({
                mac,
                board,
                ip,
                port,
                name: deviceName,
                actualName: actualNameStr,
                isNew,
                hasConflict,
            });
        }

        if (registryUpdated) {
            await this.registryRepository.saveRegistry(registry);
        }

        const uniqueDevices = Array.from(
            new Map(discovered.map((item) => [item.mac, item])).values()
        );

        return { devices: uniqueDevices };
    }
}

/**
 * Caso de uso para provisionamento de hostname em um controlador ESP32 com proteção Anti-SSRF.
 */
export class ProvisionDeviceUseCase {
    private readonly gateway: IEsp32GatewayPort;

    constructor(gateway: IEsp32GatewayPort) {
        this.gateway = gateway;
    }

    /**
     * Valida os parâmetros via Zod, bloqueia IPs fora da LAN privada (Anti-SSRF) e solicita ao controlador
     * que grave seu novo hostname na NVS.
     *
     * @param input - Objeto contendo `ip` e `name`.
     * @returns Resposta do controlador ESP32.
     * @throws {DomainValidationError} Se `ip` ou `name` forem inválidos ou violarem a política Anti-SSRF.
     */
    public async execute(input: {
        ip?: string;
        name?: string;
    }): Promise<Record<string, unknown>> {
        if (!input?.ip || !input?.name) {
            throw new DomainValidationError("IP e nome são obrigatórios");
        }

        const parsed = ProvisionDeviceRequestSchema.parse(input);
        const safeIp = assertSafeLanDeviceIp(parsed.ip);

        return this.gateway.provision(safeIp, parsed.name);
    }
}

/**
 * Caso de uso para transmissão de malha de controle compilada para um controlador ESP32 com proteção Anti-SSRF.
 */
export class DeployMeshUseCase {
    private readonly gateway: IEsp32GatewayPort;

    constructor(gateway: IEsp32GatewayPort) {
        this.gateway = gateway;
    }

    /**
     * Valida o destino via Zod + Anti-SSRF e transmite a topologia de blocos e conexões ao runtime ESP32.
     *
     * @param input - Objeto contendo `ip` e `payload`.
     * @returns Resposta de confirmação do runtime embarcado.
     * @throws {DomainValidationError} Se `ip` ou `payload` forem inválidos ou violarem a política Anti-SSRF.
     */
    public async execute(input: {
        ip?: string;
        payload?: Record<string, unknown>;
    }): Promise<Record<string, unknown>> {
        if (!input?.ip || !input?.payload) {
            throw new DomainValidationError("IP e payload são obrigatórios");
        }

        const parsed = DeployMeshRequestSchema.parse(input);
        const safeIp = assertSafeLanDeviceIp(parsed.ip);

        return this.gateway.deploy(safeIp, parsed.payload as unknown as Record<string, unknown>);
    }
}
