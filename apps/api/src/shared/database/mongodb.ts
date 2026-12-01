/**
 * @module @4diac/api/shared/database/mongodb
 * @description Infraestrutura de persistência MongoDB com auto-reconexão, criação idempotente de índices,
 * sanitização contra NoSQL Operator Injection e contingência transparente em arquivo local (`local_db.json`).
 */

import { MongoClient, type Db } from "mongodb";
import fs from "fs/promises";
import path from "path";
import { ConflictError } from "../http/errors";
import { sanitizeMongoFilter } from "../security/security";

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/4diac_web_ide";
const MONGODB_DB = process.env.MONGODB_DB || "4diac_web_ide";

/** Mapa de chaves únicas por coleção para garantir integridade também no modo de contingência (`local_db.json`). */
const COLLECTION_UNIQUE_KEYS: Record<string, string> = {
    users: "username",
    projects: "id",
    dashboards: "id",
    devices: "mac",
    telemetry_channels: "address",
};

/**
 * Resolve o caminho do arquivo `local_db.json` na raiz do workspace ou diretório atual.
 *
 * @returns Caminho absoluto para o arquivo de contingência JSON.
 */
function resolveLocalFallbackPath(): string {
    if (process.env.LOCAL_DB_PATH) return process.env.LOCAL_DB_PATH;
    const cwd = process.cwd();
    if (cwd.endsWith(path.join("apps", "api")) || cwd.endsWith(path.join("apps", "web"))) {
        return path.resolve(cwd, "..", "..", "local_db.json");
    }
    return path.join(cwd, "local_db.json");
}

const LOCAL_FALLBACK_PATH = resolveLocalFallbackPath();

declare global {
    var _mongoClient: MongoClient | undefined;
    var _mongoIndexesInitialized: boolean | undefined;
    var _localDbCache: Record<string, Record<string, unknown>[]> | undefined;
}

/**
 * Lê o estado atual do banco de contingência em disco (`local_db.json`).
 *
 * @returns Mapa de coleções e seus respectivos documentos.
 */
async function readLocalStore(): Promise<Record<string, Record<string, unknown>[]>> {
    if (global._localDbCache) return global._localDbCache;
    try {
        const raw = await fs.readFile(LOCAL_FALLBACK_PATH, "utf-8");
        global._localDbCache = JSON.parse(raw);
        return global._localDbCache!;
    } catch {
        global._localDbCache = {};
        return global._localDbCache;
    }
}

/**
 * Persiste o estado atualizado das coleções no arquivo `local_db.json`.
 *
 * @param store - Mapa completo de coleções a ser gravado.
 */
async function writeLocalStore(store: Record<string, Record<string, unknown>[]>): Promise<void> {
    global._localDbCache = store;
    try {
        await fs.writeFile(LOCAL_FALLBACK_PATH, JSON.stringify(store, null, 2), "utf-8");
    } catch {
        // Ignora erro de escrita concorrente em disco
    }
}

/**
 * Avalia se um documento satisfaz um filtro estilo MongoDB (`equality` e `$in`) após sanitização contra NoSQL Injection.
 *
 * @param doc - Documento candidato.
 * @param rawFilter - Critério de filtragem.
 * @returns `true` caso o documento atenda a todas as condições do filtro.
 */
function matchesFilter(
    doc: Record<string, unknown>,
    rawFilter: Record<string, unknown>
): boolean {
    const filter = sanitizeMongoFilter(rawFilter);
    for (const [k, v] of Object.entries(filter)) {
        if (v && typeof v === "object" && "$in" in (v as Record<string, unknown>)) {
            const arr = (v as { $in: unknown[] }).$in;
            if (!arr.includes(doc[k])) return false;
        } else if (doc[k] !== v) {
            return false;
        }
    }
    return true;
}

/**
 * Cria uma implementação em memória/arquivo compatível com o subconjunto da API `Collection` do driver MongoDB,
 * aplicando sanitização de filtros e restrições de chave única (`UNIQUE`).
 *
 * @param collectionName - Nome da coleção.
 * @returns Objeto emulando operações `find`, `findOne`, `insertOne`, `insertMany`, `updateOne`, `deleteOne` e `bulkWrite`.
 */
function createFallbackCollection<T extends Record<string, unknown>>(collectionName: string) {
    const uniqueKey = COLLECTION_UNIQUE_KEYS[collectionName];

    return {
        createIndex: async () => "ok",
        find: (filter: Record<string, unknown> = {}) => {
            let sortField: string | null = null;
            let sortDir: 1 | -1 = 1;
            let limitCount: number | null = null;
            const safeFilter = sanitizeMongoFilter(filter);

            const cursor = {
                sort: (spec: Record<string, 1 | -1>) => {
                    const [field, dir] = Object.entries(spec)[0] || [];
                    if (field) {
                        sortField = field;
                        sortDir = dir;
                    }
                    return cursor;
                },
                limit: (n: number) => {
                    limitCount = n;
                    return cursor;
                },
                toArray: async (): Promise<T[]> => {
                    const store = await readLocalStore();
                    const list = (store[collectionName] || []).filter((item) =>
                        matchesFilter(item, safeFilter)
                    );
                    const sorted = [...list];
                    if (sortField) {
                        const sf = sortField;
                        sorted.sort((a, b) => {
                            const va = String(a[sf] ?? "");
                            const vb = String(b[sf] ?? "");
                            return sortDir === -1 ? vb.localeCompare(va) : va.localeCompare(vb);
                        });
                    }
                    const sliced = limitCount !== null ? sorted.slice(0, limitCount) : sorted;
                    return sliced as T[];
                },
            };
            return cursor;
        },
        findOne: async (filter: Record<string, unknown>): Promise<T | null> => {
            const safeFilter = sanitizeMongoFilter(filter);
            const store = await readLocalStore();
            const list = store[collectionName] || [];
            const found = list.find((item) => matchesFilter(item, safeFilter));
            return (found as T) || null;
        },
        insertOne: async (doc: T) => {
            const store = await readLocalStore();
            if (!store[collectionName]) store[collectionName] = [];
            if (uniqueKey && doc[uniqueKey] !== undefined) {
                const duplicate = store[collectionName].some(
                    (existing) => existing[uniqueKey] === doc[uniqueKey]
                );
                if (duplicate) {
                    throw new ConflictError(
                        `Violação de chave única (${collectionName}.${uniqueKey}): registro já existe.`
                    );
                }
            }
            store[collectionName].push({ ...doc });
            await writeLocalStore(store);
            return { acknowledged: true };
        },
        insertMany: async (docs: T[]) => {
            const store = await readLocalStore();
            if (!store[collectionName]) store[collectionName] = [];
            for (const d of docs) {
                if (uniqueKey && d[uniqueKey] !== undefined) {
                    const exists = store[collectionName].some(
                        (item) => item[uniqueKey] === d[uniqueKey]
                    );
                    if (exists) continue;
                }
                store[collectionName].push({ ...d });
            }
            await writeLocalStore(store);
            return { acknowledged: true };
        },
        updateOne: async (
            filter: Record<string, unknown>,
            update: { $set?: Record<string, unknown>; $setOnInsert?: Record<string, unknown> },
            options?: { upsert?: boolean }
        ) => {
            const safeFilter = sanitizeMongoFilter(filter);
            const store = await readLocalStore();
            if (!store[collectionName]) store[collectionName] = [];
            const list = store[collectionName];
            const idx = list.findIndex((item) => matchesFilter(item, safeFilter));

            if (idx >= 0) {
                list[idx] = { ...list[idx], ...(update.$set || {}) };
                await writeLocalStore(store);
                return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
            } else if (options?.upsert) {
                list.push({
                    ...safeFilter,
                    ...(update.$setOnInsert || {}),
                    ...(update.$set || {}),
                });
                await writeLocalStore(store);
                return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
            }
            return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
        },
        deleteOne: async (filter: Record<string, unknown>) => {
            const safeFilter = sanitizeMongoFilter(filter);
            const store = await readLocalStore();
            if (!store[collectionName]) return { acknowledged: true, deletedCount: 0 };
            const idx = store[collectionName].findIndex((item) => matchesFilter(item, safeFilter));
            if (idx >= 0) {
                store[collectionName].splice(idx, 1);
                await writeLocalStore(store);
                return { acknowledged: true, deletedCount: 1 };
            }
            return { acknowledged: true, deletedCount: 0 };
        },
        countDocuments: async (filter: Record<string, unknown> = {}) => {
            const safeFilter = sanitizeMongoFilter(filter);
            const store = await readLocalStore();
            const list = store[collectionName] || [];
            return list.filter((item) => matchesFilter(item, safeFilter)).length;
        },
        bulkWrite: async (
            ops: Array<{
                updateOne?: {
                    filter: Record<string, unknown>;
                    update: { $set?: Record<string, unknown> };
                    upsert?: boolean;
                };
            }>
        ) => {
            const col = createFallbackCollection(collectionName);
            for (const op of ops) {
                if (op.updateOne) {
                    await col.updateOne(op.updateOne.filter, op.updateOne.update, {
                        upsert: op.updateOne.upsert,
                    });
                }
            }
            return { acknowledged: true };
        },
    };
}

const fallbackDb = {
    collection: <T extends Record<string, unknown>>(name: string) =>
        createFallbackCollection<T>(name),
} as unknown as Db;

/**
 * Garante a criação idempotente dos índices de unicidade, chaves estrangeiras lógicas e ordenação no MongoDB.
 *
 * @param db - Instância ativa do banco MongoDB.
 */
async function ensureIndexes(db: Db): Promise<void> {
    if (global._mongoIndexesInitialized) return;
    global._mongoIndexesInitialized = true;

    try {
        await Promise.all([
            // 1. Operadores: username único
            db
                .collection("users")
                .createIndex({ username: 1 }, { unique: true, name: "uk_users_username" }),
            // 2. Projetos: id único + índice composto (userId, updatedAt DESC) para consultas multi-tenant
            db
                .collection("projects")
                .createIndex({ id: 1 }, { unique: true, name: "uk_projects_id" }),
            db
                .collection("projects")
                .createIndex(
                    { userId: 1, updatedAt: -1 },
                    { name: "idx_projects_user_updated" }
                ),
            // 3. Dashboards: id único + índice composto (userId, updatedAt DESC)
            db
                .collection("dashboards")
                .createIndex({ id: 1 }, { unique: true, name: "uk_dashboards_id" }),
            db
                .collection("dashboards")
                .createIndex(
                    { userId: 1, updatedAt: -1 },
                    { name: "idx_dashboards_user_updated" }
                ),
            // 4. Dispositivos: endereço MAC físico único
            db
                .collection("devices")
                .createIndex({ mac: 1 }, { unique: true, name: "uk_devices_mac" }),
            // 5. Canais de telemetria: endereço lógico único
            db
                .collection("telemetry_channels")
                .createIndex(
                    { address: 1 },
                    { unique: true, name: "uk_telemetry_channels_address" }
                ),
            // 6. Série histórica de telemetria: índice composto (address, timestamp DESC)
            db
                .collection("telemetry_history")
                .createIndex(
                    { address: 1, timestamp: -1 },
                    { name: "idx_telemetry_history_addr_ts" }
                ),
        ]);
    } catch {
        // Ignora erro caso índices equivalentes já existam
    }
}

/**
 * Obtém uma instância ativa do banco de dados (`Db`).
 * Caso o container MongoDB não esteja acessível, retorna transparentemente o adaptador local `local_db.json`.
 *
 * @returns Promessa resolvida com a instância `Db` do MongoDB ou fallback compatível.
 */
export async function getDatabase(): Promise<Db> {
    try {
        if (!global._mongoClient) {
            const client = new MongoClient(MONGODB_URI, {
                serverSelectionTimeoutMS: 1500,
                connectTimeoutMS: 1500,
            });
            await client.connect();
            global._mongoClient = client;
        }

        const db = global._mongoClient.db(MONGODB_DB);
        await db.command({ ping: 1 });
        await ensureIndexes(db);
        return db;
    } catch {
        if (global._mongoClient) {
            try {
                await global._mongoClient.close();
            } catch {
                // Ignora erro ao fechar conexão quebrada
            }
            global._mongoClient = undefined;
            global._mongoIndexesInitialized = false;
        }
        return fallbackDb;
    }
}
