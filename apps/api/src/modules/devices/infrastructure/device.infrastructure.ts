/**
 * @module @4diac/api/modules/devices/infrastructure/device.infrastructure
 * @description Adaptadores de infraestrutura para mDNS (Bonjour), persistência híbrida (MongoDB + `registry.json`),
 * Gateway HTTP para o firmware ESP32 e Controladores HTTP.
 */

import BonjourImport from "bonjour-service";
import fs from "fs/promises";
import os from "node:os";
import path from "path";
import { getDatabase } from "@/shared/database/mongodb";
import { BadGatewayError, GatewayTimeoutError } from "@/shared/http/errors";
import { handleHttpError, jsonResponse } from "@/shared/http/router";
import { requireAuthenticatedUser } from "@/shared/security/security";
import type {
    IDeviceRegistryMap,
    IDeviceRegistryRepositoryPort,
    IEsp32GatewayPort,
    IMdnsScannerPort,
    IRawMdnsAnnouncement,
} from "../domain/device.entity";
import {
    DeployMeshUseCase,
    DiscoverDevicesUseCase,
    ProvisionDeviceUseCase,
} from "../application/device.use-cases";

interface IDeviceRegistryDocument extends Record<string, unknown> {
    mac: string;
    name: string;
    board: string;
    firstSeen: string;
}

/**
 * Resolve o caminho do arquivo `registry.json` na raiz do monorepo.
 */
function resolveRegistryPath(): string {
    const cwd = process.cwd();
    if (cwd.endsWith(path.join("apps", "api")) || cwd.endsWith(path.join("apps", "web"))) {
        return path.resolve(cwd, "..", "..", "registry.json");
    }
    return path.join(cwd, "registry.json");
}

const REGISTRY_PATH = resolveRegistryPath();

/**
 * Repositório híbrido que sincroniza o registro de controladores entre a coleção `devices` do MongoDB
 * e o arquivo `registry.json` local.
 */
export class MongoFileDeviceRegistryRepository implements IDeviceRegistryRepositoryPort {
    private async readFileRegistry(): Promise<IDeviceRegistryMap> {
        try {
            const data = await fs.readFile(REGISTRY_PATH, "utf-8");
            return JSON.parse(data);
        } catch {
            return {};
        }
    }

    /**
     * Carrega o registro de controladores priorizando o MongoDB e realizando seed inicial a partir do `registry.json`.
     *
     * @returns Mapa de dispositivos indexado pelo MAC.
     */
    public async loadRegistry(): Promise<IDeviceRegistryMap> {
        try {
            const db = await getDatabase();
            const collection = db.collection<IDeviceRegistryDocument>("devices");
            const docs = await collection.find({}, { projection: { _id: 0 } }).toArray();

            if (docs.length === 0) {
                const fileRegistry = await this.readFileRegistry();
                const entries = Object.entries(fileRegistry);
                if (entries.length > 0) {
                    await collection.insertMany(
                        entries.map(([mac, item]) => ({
                            mac,
                            name: item.name,
                            board: item.board,
                            firstSeen: item.firstSeen,
                        }))
                    );
                }
                return fileRegistry;
            }

            const registry: IDeviceRegistryMap = {};
            for (const doc of docs) {
                registry[doc.mac] = {
                    name: doc.name,
                    board: doc.board,
                    firstSeen: doc.firstSeen,
                };
            }
            return registry;
        } catch {
            return this.readFileRegistry();
        }
    }

    /**
     * Salva o mapa de dispositivos em lote no MongoDB e atualiza o arquivo `registry.json`.
     *
     * @param registry - Mapa atualizado de dispositivos.
     */
    public async saveRegistry(registry: IDeviceRegistryMap): Promise<void> {
        try {
            const db = await getDatabase();
            const collection = db.collection<IDeviceRegistryDocument>("devices");
            const ops = Object.entries(registry).map(([mac, item]) => ({
                updateOne: {
                    filter: { mac },
                    update: {
                        $set: {
                            mac,
                            name: item.name,
                            board: item.board,
                            firstSeen: item.firstSeen,
                        },
                    },
                    upsert: true,
                },
            }));
            if (ops.length > 0) {
                await collection.bulkWrite(ops);
            }
        } catch {
            // Fallback silencioso para arquivo caso o container não esteja acessível
        }

        await fs.writeFile(REGISTRY_PATH, JSON.stringify(registry, null, 4));
    }
}

interface IPersistentMdnsEntry {
    bonjour: InstanceType<typeof BonjourImport>;
    browser: ReturnType<InstanceType<typeof BonjourImport>["find"]>;
}

interface ICachedMdnsDevice {
    announcement: IRawMdnsAnnouncement;
    lastSeen: number;
}

interface IMdnsPacketRecord {
    name?: string;
    type?: string;
    ttl?: number;
    data?: unknown;
}

interface IMdnsPacket {
    answers?: IMdnsPacketRecord[];
    additionals?: IMdnsPacketRecord[];
}

interface IRawBonjourService {
    name?: string;
    port?: number;
    txt?: Record<string, unknown>;
    addresses?: Array<string | { address?: string }>;
    referer?: { address?: string };
}

declare global {
    var _mdnsInterfaces: Map<string, IPersistentMdnsEntry> | undefined;
    var _mdnsDeviceCache: Map<string, ICachedMdnsDevice> | undefined;
}

const VIRTUAL_IFACE_KEYWORDS = [
    "vethernet",
    "wsl",
    "docker",
    "virtual",
    "loopback",
    "hyper-v",
    "vbox",
    "vmware",
];

const MDNS_CACHE_TTL_MS = 45000;

function getMdnsInterfacesMap(): Map<string, IPersistentMdnsEntry> {
    if (!global._mdnsInterfaces) {
        global._mdnsInterfaces = new Map<string, IPersistentMdnsEntry>();
    }
    return global._mdnsInterfaces;
}

function getMdnsDeviceCache(): Map<string, ICachedMdnsDevice> {
    if (!global._mdnsDeviceCache) {
        global._mdnsDeviceCache = new Map<string, ICachedMdnsDevice>();
    }
    return global._mdnsDeviceCache;
}

function getActiveIpv4Interfaces(): string[] {
    const interfaces = os.networkInterfaces();
    const candidates: Array<{ address: string; isVirtual: boolean }> = [];

    for (const [name, addrs] of Object.entries(interfaces)) {
        if (!addrs) continue;
        const lowerName = name.toLowerCase();
        const isVirtual = VIRTUAL_IFACE_KEYWORDS.some((kw) => lowerName.includes(kw));

        for (const iface of addrs) {
            if (
                iface.family !== "IPv4" ||
                iface.internal ||
                iface.address.startsWith("127.") ||
                iface.address.startsWith("169.254.")
            ) {
                continue;
            }
            candidates.push({ address: iface.address, isVirtual });
        }
    }

    candidates.sort((a, b) => Number(a.isVirtual) - Number(b.isVirtual));
    return Array.from(new Set(candidates.map((c) => c.address)));
}

/**
 * Adaptador persistente e multi-interface de varredura de rede local baseado no protocolo mDNS (`bonjour-service`).
 */
export class BonjourMdnsScannerAdapter implements IMdnsScannerPort {
    private getBonjourConstructor(): new (
        opts?: Record<string, unknown>,
        errorCallback?: (err: unknown) => void
    ) => InstanceType<typeof BonjourImport> {
        const mod = BonjourImport as unknown as {
            default?: new (
                opts?: Record<string, unknown>,
                errorCallback?: (err: unknown) => void
            ) => InstanceType<typeof BonjourImport>;
            Bonjour?: new (
                opts?: Record<string, unknown>,
                errorCallback?: (err: unknown) => void
            ) => InstanceType<typeof BonjourImport>;
        };
        if (typeof BonjourImport === "function") {
            return BonjourImport as unknown as new (
                opts?: Record<string, unknown>,
                errorCallback?: (err: unknown) => void
            ) => InstanceType<typeof BonjourImport>;
        }
        return (mod.default || mod.Bonjour)!;
    }

    private recordService = (rawService: unknown): void => {
        const service = rawService as IRawBonjourService | undefined;
        if (!service?.txt || !service.txt.mac || !service.txt.board) return;

        const mac = String(service.txt.mac).trim();
        const board = String(service.txt.board).trim();
        if (!mac || !board) return;

        const actualName = String(service.name || "");
        const rawAddrs = service.addresses || [];
        const strAddrs = rawAddrs
            .map((addr) => (typeof addr === "string" ? addr : addr?.address || ""))
            .filter(Boolean);

        const refererIp =
            typeof service.referer?.address === "string" && service.referer.address.includes(".")
                ? service.referer.address
                : "";

        const ipv4 = strAddrs.find((addr) => addr.includes(".")) || refererIp || strAddrs[0] || "";

        getMdnsDeviceCache().set(mac, {
            announcement: {
                mac,
                board,
                actualName,
                ip: ipv4,
                port: service.port || 80,
            },
            lastSeen: Date.now(),
        });
    };

    private handleServiceDown = (rawService: unknown): void => {
        const service = rawService as IRawBonjourService | undefined;
        const mac = service?.txt?.mac;
        if (mac) {
            getMdnsDeviceCache().delete(String(mac).trim());
        }
    };

    private handleMdnsResponse = (packet: IMdnsPacket, rinfo?: { address?: string }): void => {
        const records = [...(packet?.answers || []), ...(packet?.additionals || [])].filter(
            (rr) => (rr.ttl ?? 0) > 0
        );
        if (records.length === 0) return;

        const packetIps = new Set<string>();
        if (rinfo?.address && rinfo.address.includes(".")) {
            packetIps.add(rinfo.address);
        }

        const aRecords = new Map<string, string>();
        const srvRecords = new Map<string, { port?: number; target?: string }>();
        const txtRecords = new Map<string, Record<string, string>>();

        for (const rr of records) {
            const nameLower = String(rr.name || "").toLowerCase();
            if (rr.type === "A" && typeof rr.data === "string" && rr.data.includes(".")) {
                aRecords.set(nameLower, rr.data);
                packetIps.add(rr.data);
            } else if (rr.type === "SRV" && rr.data && typeof rr.data === "object") {
                const srv = rr.data as { port?: number; target?: string };
                srvRecords.set(nameLower, srv);
            } else if (rr.type === "TXT" && Array.isArray(rr.data)) {
                const parsedTxt: Record<string, string> = {};
                for (const item of rr.data) {
                    const str = Buffer.isBuffer(item) ? item.toString("utf-8") : String(item);
                    const eqIdx = str.indexOf("=");
                    if (eqIdx > 0) {
                        const k = str.slice(0, eqIdx).trim().toLowerCase();
                        const v = str.slice(eqIdx + 1).trim();
                        parsedTxt[k] = v;
                    }
                }
                if (Object.keys(parsedTxt).length > 0) {
                    txtRecords.set(nameLower, parsedTxt);
                }
            }
        }

        const now = Date.now();
        const cache = getMdnsDeviceCache();

        // Re-registra serviços _http._tcp completos diretamente do pacote, mesmo quando
        // o cache interno do bonjour-service (serviceMap) já conhece o FQDN e omite 'up'.
        for (const [fqdnLower, txt] of txtRecords.entries()) {
            if (!fqdnLower.includes("_http._tcp")) continue;
            const mac = txt.mac;
            const board = txt.board;
            if (!mac || !board) continue;

            const srv = srvRecords.get(fqdnLower);
            const targetLower = srv?.target ? srv.target.toLowerCase() : "";
            const resolvedIp =
                (targetLower && aRecords.get(targetLower)) ||
                (rinfo?.address && rinfo.address.includes(".") ? rinfo.address : "") ||
                Array.from(aRecords.values())[0] ||
                "";

            const ptrRecord = records.find(
                (rr) =>
                    rr.type === "PTR" &&
                    typeof rr.data === "string" &&
                    rr.data.toLowerCase() === fqdnLower
            );
            const rawFqdn = typeof ptrRecord?.data === "string" ? ptrRecord.data : fqdnLower;
            const instanceName = rawFqdn.split(".")[0] || "";
            const existing = cache.get(mac);

            cache.set(mac, {
                announcement: {
                    mac,
                    board,
                    actualName: instanceName || existing?.announcement.actualName || "",
                    ip: resolvedIp || existing?.announcement.ip || "",
                    port: srv?.port || existing?.announcement.port || 80,
                },
                lastSeen: now,
            });
        }

        const hasHttpAliveRecord = records.some(
            (rr) =>
                String(rr.name || "")
                    .toLowerCase()
                    .includes("_http._tcp") ||
                (typeof rr.data === "string" && rr.data.toLowerCase().includes("_http._tcp"))
        );

        if (!hasHttpAliveRecord || packetIps.size === 0) return;

        for (const cached of cache.values()) {
            if (packetIps.has(cached.announcement.ip)) {
                cached.lastSeen = now;
            }
        }
    };

    private ensureStarted(): void {
        const interfacesMap = getMdnsInterfacesMap();
        const activeIfaces = getActiveIpv4Interfaces();
        const targetKeys = activeIfaces.length > 0 ? activeIfaces : ["default"];
        const targetSet = new Set(targetKeys);

        for (const [key, entry] of interfacesMap.entries()) {
            if (!targetSet.has(key)) {
                try {
                    entry.browser.stop();
                    entry.bonjour.destroy();
                } catch {
                    // Ignora erro ao encerrar interface removida
                }
                interfacesMap.delete(key);
            }
        }

        const BonjourCtor = this.getBonjourConstructor();

        for (const key of targetKeys) {
            if (interfacesMap.has(key)) continue;

            try {
                const opts = key === "default" ? {} : { interface: key };
                const bonjour = new BonjourCtor(opts, () => {});
                const browser = bonjour.find({ type: "http" });

                browser.on("up", this.recordService);
                browser.on("txt-update", this.recordService);
                browser.on("down", this.handleServiceDown);

                const rawMdns = (
                    bonjour as unknown as {
                        server?: {
                            mdns?: {
                                on?: (event: string, listener: (...args: never[]) => void) => void;
                            };
                        };
                    }
                ).server?.mdns;

                if (rawMdns?.on) {
                    rawMdns.on("error", () => {});
                    rawMdns.on("warning", () => {});
                    rawMdns.on("response", ((packet: IMdnsPacket, rinfo?: { address?: string }) => {
                        this.handleMdnsResponse(packet, rinfo);
                    }) as (...args: never[]) => void);
                }

                interfacesMap.set(key, { bonjour, browser });
            } catch {
                // Ignora falha pontual de bind em interface virtual
            }
        }
    }

    /**
     * Encerra os sockets mDNS persistentes (útil para testes e shutdown limpo).
     */
    public stop(): void {
        const interfacesMap = getMdnsInterfacesMap();
        for (const entry of interfacesMap.values()) {
            try {
                entry.browser.stop();
                entry.bonjour.destroy();
            } catch {
                // Ignora erro no encerramento
            }
        }
        interfacesMap.clear();
        getMdnsDeviceCache().clear();
    }

    /**
     * Remove entradas em cache associadas ao IP informado e reinicia os browsers mDNS
     * para descartar nomes de serviço antigos imediatamente após provisionamento.
     */
    public invalidateByIp(ip: string): void {
        const cache = getMdnsDeviceCache();
        for (const [mac, cached] of cache.entries()) {
            if (cached.announcement.ip === ip) {
                cache.delete(mac);
            }
        }

        const interfacesMap = getMdnsInterfacesMap();
        for (const entry of interfacesMap.values()) {
            try {
                entry.browser.stop();
                entry.bonjour.destroy();
            } catch {
                // Ignora erro ao reiniciar navegador mDNS
            }
        }
        interfacesMap.clear();

        this.ensureStarted();
        for (const entry of interfacesMap.values()) {
            try {
                entry.browser.update();
            } catch {
                // Ignora falha pontual de consulta imediata
            }
        }
    }

    /**
     * Mantém listeners persistentes ativos por interface IPv4 e consulta anúncios `_http._tcp`
     * durante a janela especificada, preservando descobertas recentes no cache TTL.
     *
     * @param timeoutMs - Duração da janela de coleta em milissegundos (limitada a 1500ms).
     * @returns Lista de anúncios contendo `mac` e `board` no registro TXT.
     */
    public async scan(timeoutMs: number = 1500): Promise<IRawMdnsAnnouncement[]> {
        this.ensureStarted();

        const windowMs = Math.min(Math.max(timeoutMs, 200), 1500);
        const queryAllInterfaces = () => {
            for (const entry of getMdnsInterfacesMap().values()) {
                try {
                    entry.browser.update();
                } catch {
                    // Ignora falha pontual de query
                }
            }
        };

        queryAllInterfaces();

        const midTimer = setTimeout(queryAllInterfaces, Math.floor(windowMs / 2));

        return new Promise<IRawMdnsAnnouncement[]>((resolve) => {
            setTimeout(() => {
                clearTimeout(midTimer);
                const now = Date.now();
                const cache = getMdnsDeviceCache();

                for (const [mac, cached] of cache.entries()) {
                    if (now - cached.lastSeen > MDNS_CACHE_TTL_MS) {
                        cache.delete(mac);
                    }
                }

                resolve(Array.from(cache.values()).map((entry) => entry.announcement));
            }, windowMs);
        });
    }
}

/**
 * Gateway HTTP para comunicação direta com os endpoints embarcados do ESP32 (`/provision` e `/deploy`).
 */
export class Esp32HttpGateway implements IEsp32GatewayPort {
    /**
     * Envia requisição `POST http://<ip>/provision` com timeout de 10 segundos.
     *
     * @param ip - Endereço IPv4 do controlador.
     * @param name - Novo hostname.
     * @returns Objeto de status retornado pelo ESP32.
     * @throws {GatewayTimeoutError} Caso o ESP32 não responda em 10s.
     * @throws {BadGatewayError} Caso ocorra falha de socket ou status HTTP de erro.
     */
    public async provision(ip: string, name: string): Promise<Record<string, unknown>> {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        try {
            const response = await fetch(`http://${ip}/provision`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name }),
                signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                throw new BadGatewayError("Falha na comunicação com ESP32", response.status);
            }

            return (await response.json().catch(() => ({ status: "ok" }))) as Record<
                string,
                unknown
            >;
        } catch (fetchErr) {
            clearTimeout(timeoutId);
            if (fetchErr instanceof BadGatewayError) throw fetchErr;
            if (fetchErr instanceof Error && fetchErr.name === "AbortError") {
                throw new GatewayTimeoutError(`Timeout ao provisionar ESP32 (${ip})`);
            }
            throw new BadGatewayError("Falha na comunicação com ESP32", 502);
        }
    }

    /**
     * Envia requisição `POST http://<ip>/deploy` com timeout de 10 segundos.
     *
     * @param ip - Endereço IPv4 do controlador.
     * @param payload - Topologia de blocos e conexões.
     * @returns Objeto de confirmação retornado pelo ESP32.
     * @throws {GatewayTimeoutError} Caso o ESP32 demore mais de 10s.
     * @throws {BadGatewayError} Caso o ESP32 recuse o payload ou esteja inacessível.
     */
    public async deploy(
        ip: string,
        payload: Record<string, unknown>
    ): Promise<Record<string, unknown>> {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        try {
            const response = await fetch(`http://${ip}/deploy`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
                signal: controller.signal,
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
                const text = await response.text();
                throw new BadGatewayError(
                    `ESP32 (${ip}) recusou o payload. HTTP ${response.status}: ${text}`,
                    response.status
                );
            }

            return (await response.json().catch(() => ({ status: "ok" }))) as Record<
                string,
                unknown
            >;
        } catch (fetchErr) {
            clearTimeout(timeoutId);
            if (fetchErr instanceof BadGatewayError) throw fetchErr;
            if (fetchErr instanceof Error) {
                if (fetchErr.name === "AbortError") {
                    throw new GatewayTimeoutError(
                        `Timeout: O ESP32 (${ip}) demorou mais de 10s para responder.`
                    );
                }
                throw new BadGatewayError(
                    `Falha de rede ao tentar contatar ESP32 (${ip}): ${fetchErr.message}`,
                    502
                );
            }
            throw new BadGatewayError(
                `Erro desconhecido de rede ao tentar contatar ESP32 (${ip}).`,
                502
            );
        }
    }
}

/**
 * Controlador HTTP para os endpoints `/api/devices`, `/api/provision` e `/api/deploy`.
 */
export class DeviceController {
    private readonly discoverUseCase: DiscoverDevicesUseCase;
    private readonly provisionUseCase: ProvisionDeviceUseCase;
    private readonly deployUseCase: DeployMeshUseCase;
    private readonly mdnsScanner: IMdnsScannerPort;

    constructor(
        registryRepository: IDeviceRegistryRepositoryPort = new MongoFileDeviceRegistryRepository(),
        mdnsScanner: IMdnsScannerPort = new BonjourMdnsScannerAdapter(),
        esp32Gateway: IEsp32GatewayPort = new Esp32HttpGateway()
    ) {
        this.mdnsScanner = mdnsScanner;
        this.discoverUseCase = new DiscoverDevicesUseCase(registryRepository, mdnsScanner);
        this.provisionUseCase = new ProvisionDeviceUseCase(esp32Gateway);
        this.deployUseCase = new DeployMeshUseCase(esp32Gateway);
    }

    /**
     * Processa `GET /api/devices` exigindo operador autenticado.
     */
    public handleDiscoverGet = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const result = await this.discoverUseCase.execute();
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao escanear dispositivos mDNS", request);
        }
    };

    /**
     * Processa `POST /api/provision` exigindo operador autenticado e validação Anti-SSRF.
     */
    public handleProvisionPost = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const body = (await request.json()) as { ip?: string; name?: string };
            const result = await this.provisionUseCase.execute(body);
            if (body.ip) {
                this.mdnsScanner.invalidateByIp?.(body.ip.trim());
            }
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro interno no servidor proxy", request);
        }
    };

    /**
     * Processa `POST /api/deploy` exigindo operador autenticado e validação Anti-SSRF.
     */
    public handleDeployPost = async (request: Request): Promise<Response> => {
        try {
            requireAuthenticatedUser(request);
            const body = (await request.json()) as {
                ip?: string;
                payload?: Record<string, unknown>;
            };
            const result = await this.deployUseCase.execute(body);
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro interno no servidor", request);
        }
    };
}

export const deviceController = new DeviceController();
