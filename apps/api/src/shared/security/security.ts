/**
 * @module @4diac/api/shared/security/security
 * @description Infraestrutura de segurança OWASP para o `@4diac/api`:
 * - Tokens de sessão assinados via HMAC-SHA256 e transportados exclusivamente em Cookies `HttpOnly` + `SameSite` + `Secure`
 * - Controle de acesso por propriedade de objeto (prevenção de BOLA / IDOR — OWASP API1:2023)
 * - Cabeçalhos de blindagem HTTP equivalentes ao `helmet` (CSP, HSTS, X-Frame-Options, nosniff, Referrer-Policy)
 * - Política de CORS restritiva baseada em lista de origens autorizadas (`ALLOWED_ORIGINS`)
 * - Rate Limiting por IP e categoria de rota (prevenção de Brute Force e DoS — OWASP API4:2023)
 * - Validação estrita Anti-SSRF para comunicação LAN com controladores ESP32 e Modbus/TCP (OWASP API7:2023)
 * - Sanitização de filtros contra NoSQL Operator Injection (`$ne`, `$gt`, `$where`, `__proto__`)
 */

import crypto from "node:crypto";
import os from "node:os";
import {
    DomainValidationError,
    ForbiddenError,
    TooManyRequestsError,
    UnauthorizedError,
} from "../http/errors";

/** Nome do cookie `HttpOnly` de sessão do operador. */
export const SESSION_COOKIE_NAME = "4diac_session";

/** Tempo de expiração da sessão em segundos (24 horas). */
const SESSION_TTL_SECONDS = 60 * 60 * 24;

/**
 * Chave secreta de assinatura HMAC-SHA256 da sessão.
 * Em produção deve ser injetada via `AUTH_SECRET`; em desenvolvimento utiliza uma chave derivada determinística local.
 */
const SESSION_SECRET =
    process.env.AUTH_SECRET ||
    crypto
        .createHash("sha256")
        .update("4diac-web-ide-industrial-hmac-secret-key-v1")
        .digest("hex");

/**
 * Lista de origens autorizadas para requisições Cross-Origin (CORS).
 */
const DEFAULT_ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:3333",
    "http://127.0.0.1:3333",
];

function getAllowedOrigins(): Set<string> {
    const custom = (process.env.ALLOWED_ORIGINS || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    return new Set([...DEFAULT_ALLOWED_ORIGINS, ...custom]);
}

// ============================================================================
// 1. Tokens de Sessão Assinados (HMAC-SHA256) e Cookies HttpOnly + Secure + SameSite
// ============================================================================

interface ISessionPayload {
    /** Identificador único do operador autenticado (`username`). */
    sub: string;
    /** Timestamp Unix (segundos) de emissão. */
    iat: number;
    /** Timestamp Unix (segundos) de expiração. */
    exp: number;
}

/**
 * Assina um token compacto `base64url(payload).base64url(hmac_sha256)` para o operador autenticado.
 *
 * @param username - Identificador do operador.
 * @returns Token assinado resistente a adulteração.
 */
export function signSessionToken(username: string): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: ISessionPayload = {
        sub: username,
        iat: now,
        exp: now + SESSION_TTL_SECONDS,
    };

    const encodedPayload = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
    const signature = crypto
        .createHmac("sha256", SESSION_SECRET)
        .update(encodedPayload)
        .digest("base64url");

    return `${encodedPayload}.${signature}`;
}

/**
 * Verifica a assinatura criptográfica em tempo constante (`timingSafeEqual`) e a validade temporal de um token de sessão.
 *
 * @param token - Token extraído do cookie `HttpOnly`.
 * @returns `username` autenticado ou `null` caso inválido/expirado.
 */
export function verifySessionToken(token: string | undefined | null): string | null {
    if (!token || typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;

    const [encodedPayload, providedSig] = parts;
    if (!encodedPayload || !providedSig) return null;

    const expectedSig = crypto
        .createHmac("sha256", SESSION_SECRET)
        .update(encodedPayload)
        .digest("base64url");

    const bufProvided = Buffer.from(providedSig, "utf-8");
    const bufExpected = Buffer.from(expectedSig, "utf-8");

    if (
        bufProvided.length !== bufExpected.length ||
        !crypto.timingSafeEqual(bufProvided, bufExpected)
    ) {
        return null;
    }

    try {
        const payload = JSON.parse(
            Buffer.from(encodedPayload, "base64url").toString("utf-8")
        ) as ISessionPayload;

        const now = Math.floor(Date.now() / 1000);
        if (!payload.sub || typeof payload.exp !== "number" || payload.exp < now) {
            return null;
        }

        return payload.sub;
    } catch {
        return null;
    }
}

/**
 * Constrói o cabeçalho `Set-Cookie` com as flags de segurança `HttpOnly`, `SameSite=Lax`, `Path=/`
 * e `Secure` (quando em produção ou sob HTTPS).
 *
 * @param username - Nome do operador autenticado.
 * @param request - Requisição HTTP para detecção de protocolo seguro.
 * @returns Valor formatado para o cabeçalho `Set-Cookie`.
 */
export function buildSessionSetCookieHeader(username: string, request?: Request): string {
    const token = signSessionToken(username);
    const isHttps =
        process.env.NODE_ENV === "production" ||
        request?.headers.get("x-forwarded-proto") === "https" ||
        request?.url.startsWith("https://");

    const directives = [
        `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        `Max-Age=${SESSION_TTL_SECONDS}`,
    ];

    if (isHttps) {
        directives.push("Secure");
    }

    return directives.join("; ");
}

/**
 * Constrói o cabeçalho `Set-Cookie` para revogar/expirar imediatamente o cookie de sessão no navegador.
 *
 * @returns Valor formatado para `Set-Cookie` com `Max-Age=0`.
 */
export function buildClearSessionCookieHeader(): string {
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/**
 * Extrai e valida o operador autenticado a partir do cabeçalho `Cookie` da requisição HTTP.
 *
 * @param request - Objeto `Request` da Web Fetch API.
 * @returns `username` autenticado ou `null` caso não haja cookie válido.
 */
export function extractAuthenticatedUser(request: Request): string | null {
    const cookieHeader = request.headers.get("cookie");
    if (!cookieHeader) return null;

    const pairs = cookieHeader.split(";");
    for (const pair of pairs) {
        const eqIdx = pair.indexOf("=");
        if (eqIdx === -1) continue;
        const key = pair.slice(0, eqIdx).trim();
        const rawVal = pair.slice(eqIdx + 1).trim();
        if (key === SESSION_COOKIE_NAME) {
            try {
                return verifySessionToken(decodeURIComponent(rawVal));
            } catch {
                return null;
            }
        }
    }

    return null;
}

// ============================================================================
// 2. Prevenção de BOLA / IDOR (Broken Object Level Authorization — OWASP API1:2023)
// ============================================================================

/**
 * Exige que a requisição possua sessão autenticada via Cookie `HttpOnly` e valida que o `requestedUserId`
 * (quando enviado pelo cliente) pertence estritamente ao próprio operador autenticado.
 *
 * @param request - Requisição HTTP recebida.
 * @param requestedUserId - `userId` opcional informado na query string ou corpo da requisição.
 * @returns Identificador do operador autenticado e verificado.
 * @throws {UnauthorizedError} Se o cookie de sessão estiver ausente ou inválido (`HTTP 401`).
 * @throws {ForbiddenError} Se o cliente tentar acessar recursos de outro `userId` (`HTTP 403`).
 */
export function requireAuthenticatedUser(
    request: Request,
    requestedUserId?: string | null
): string {
    const sessionUser = extractAuthenticatedUser(request);
    if (!sessionUser) {
        throw new UnauthorizedError(
            "Sessão expirada ou não autenticada. Autentique-se novamente."
        );
    }

    if (requestedUserId && requestedUserId.trim() !== "" && requestedUserId !== sessionUser) {
        throw new ForbiddenError(
            "Acesso negado (BOLA): você não tem permissão para acessar ou modificar recursos de outro operador."
        );
    }

    return sessionUser;
}

/**
 * Verifica se o proprietário (`ownerUserId`) de uma entidade carregada do banco coincide
 * com o operador autenticado na sessão.
 *
 * @param ownerUserId - `userId` gravado no documento do banco de dados.
 * @param authenticatedUser - `username` extraído do cookie `HttpOnly`.
 * @throws {ForbiddenError} Caso o recurso pertença a outro operador (`HTTP 403`).
 */
export function assertResourceOwnership(ownerUserId: string, authenticatedUser: string): void {
    if (ownerUserId !== authenticatedUser) {
        throw new ForbiddenError(
            "Acesso negado (BOLA): este recurso pertence a outro operador."
        );
    }
}

// ============================================================================
// 3. Hardening HTTP (Helmet Headers + CORS Restritivo)
// ============================================================================

/**
 * Gera os cabeçalhos de segurança HTTP (padrão `helmet`) e cabeçalhos `CORS` restritivos
 * para todas as respostas do `@4diac/api`.
 *
 * @param request - Requisição HTTP opcional para inspeção do cabeçalho `Origin`.
 * @returns Mapa de cabeçalhos de segurança.
 */
export function getSecurityHeaders(request?: Request): Record<string, string> {
    const allowedOrigins = getAllowedOrigins();
    const requestOrigin = request?.headers.get("origin");
    const resolvedOrigin =
        requestOrigin && allowedOrigins.has(requestOrigin)
            ? requestOrigin
            : "http://localhost:3000";

    return {
        // Helmet-equivalent Security Headers
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "X-DNS-Prefetch-Control": "off",
        "X-Download-Options": "noopen",
        "X-Permitted-Cross-Domain-Policies": "none",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Resource-Policy": "same-site",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
        "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
        "Content-Security-Policy":
            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
        // Restrictive CORS with Credentials support for HttpOnly Cookies
        "Access-Control-Allow-Origin": resolvedOrigin,
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers":
            "Content-Type, Authorization, X-Requested-With, X-4diac-Client-Id",
        Vary: "Origin",
    };
}

// ============================================================================
// 4. Rate Limiting em Memória (Prevenção contra Brute Force e DoS)
// ============================================================================

interface IRateLimitBucket {
    count: number;
    resetAt: number;
}

declare global {
    var _rateLimitBuckets: Map<string, IRateLimitBucket> | undefined;
}

function getRateLimitStore(): Map<string, IRateLimitBucket> {
    if (!global._rateLimitBuckets) {
        global._rateLimitBuckets = new Map<string, IRateLimitBucket>();
    }
    return global._rateLimitBuckets;
}

/**
 * Extrai o endereço IP do cliente a partir dos cabeçalhos de proxy reverso.
 *
 * @param request - Requisição HTTP.
 * @returns Endereço IP identificado ou `"127.0.0.1"`.
 */
export function extractClientIp(request: Request): string {
    const forwarded = request.headers.get("x-forwarded-for");
    if (forwarded) {
        return forwarded.split(",")[0]?.trim() || "127.0.0.1";
    }
    return request.headers.get("x-real-ip") || "127.0.0.1";
}

/**
 * Aplica controle de taxa de requisições (Rate Limiting) baseado em janela fixa por IP e rota.
 *
 * @param request - Requisição HTTP recebida.
 * @param pathname - Caminho normalizado da rota.
 * @param method - Método HTTP.
 * @throws {TooManyRequestsError} Quando o cliente ultrapassa o limite configurado (`HTTP 429`).
 */
export function enforceRateLimit(request: Request, pathname: string, method: string): void {
    const ip = extractClientIp(request);
    const now = Date.now();
    const store = getRateLimitStore();

    // Limpeza periódica de buckets expirados para evitar vazamento de memória
    if (store.size > 2000) {
        for (const [k, v] of store.entries()) {
            if (v.resetAt <= now) store.delete(k);
        }
    }

    let bucketScope = "general";
    let maxRequests = 300;
    const windowMs = 60_000;

    if (pathname === "/api/auth" && method === "POST") {
        bucketScope = "auth";
        maxRequests = 15; // Máximo de 15 tentativas de login/registro por minuto por IP
    } else if (pathname === "/api/deploy" || pathname === "/api/provision") {
        bucketScope = "hardware-write";
        maxRequests = 30;
    }

    const key = `${bucketScope}:${ip}`;
    const current = store.get(key);

    if (!current || current.resetAt <= now) {
        store.set(key, { count: 1, resetAt: now + windowMs });
        return;
    }

    current.count += 1;
    if (current.count > maxRequests) {
        const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
        throw new TooManyRequestsError(
            "Muitas tentativas em um curto intervalo. Aguarde antes de tentar novamente.",
            retryAfterSeconds
        );
    }
}

// ============================================================================
// 5. Proteção Anti-SSRF para Controladores Industriais na LAN (RFC 1918)
// ============================================================================

const IPV4_REGEX = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

function ipv4ToUint32(ip: string): number {
    const octets = ip.split(".").map(Number);
    return (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
}

function isInLocalInterfaceSubnet(targetInt: number): boolean {
    const interfaces = os.networkInterfaces();
    for (const addrs of Object.values(interfaces)) {
        if (!addrs) continue;
        for (const iface of addrs) {
            if (
                iface.family !== "IPv4" ||
                iface.internal ||
                !IPV4_REGEX.test(iface.address) ||
                !iface.netmask ||
                !IPV4_REGEX.test(iface.netmask)
            ) {
                continue;
            }
            const maskInt = ipv4ToUint32(iface.netmask);
            if (maskInt === 0 || maskInt === 0xffffffff) {
                continue;
            }
            const ifaceInt = ipv4ToUint32(iface.address);
            const network = (ifaceInt & maskInt) >>> 0;
            const broadcast = (network | (~maskInt >>> 0)) >>> 0;
            if (
                ((targetInt & maskInt) >>> 0) === network &&
                targetInt !== network &&
                targetInt !== broadcast
            ) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Valida estritamente se o endereço IP informado corresponde a um host IPv4 de rede local
 * (RFC 1918 ou sub-rede LAN ativa das interfaces do servidor), bloqueando ataques de
 * Server-Side Request Forgery (SSRF) contra loopback (`127.0.0.1`), metadados de nuvem
 * (`169.254.169.254`), `0.0.0.0`, multicast ou hosts públicos fora da rede local.
 *
 * @param rawIp - Endereço IP informado pelo cliente.
 * @returns Endereço IPv4 sanitizado.
 * @throws {DomainValidationError} Caso o IP seja inválido, público ou pertença a faixa reservada/loopback.
 */
export function assertSafeLanDeviceIp(rawIp: string | undefined | null): string {
    const ip = String(rawIp || "").trim();
    if (!IPV4_REGEX.test(ip)) {
        throw new DomainValidationError(
            "Endereço IP inválido: informe um endereço IPv4 estrito (ex.: 192.168.1.100)."
        );
    }

    const octets = ip.split(".").map(Number);
    const [o1, o2] = octets;

    const isForbiddenReserved =
        o1 === 0 || o1 === 127 || (o1 === 169 && o2 === 254) || o1 >= 224;
    if (isForbiddenReserved) {
        throw new DomainValidationError(
            "Bloqueio de segurança (Anti-SSRF): endereço IP reservado ou de loopback não é permitido."
        );
    }

    // Permite redes privadas RFC 1918 (10.x, 172.16-31.x, 192.168.x) ou a mesma sub-rede LAN do servidor
    const isPrivate10 = o1 === 10;
    const isPrivate172 = o1 === 172 && o2 >= 16 && o2 <= 31;
    const isPrivate192 = o1 === 192 && o2 === 168;

    if (!isPrivate10 && !isPrivate172 && !isPrivate192 && !isInLocalInterfaceSubnet(ipv4ToUint32(ip))) {
        throw new DomainValidationError(
            "Bloqueio de segurança (Anti-SSRF): apenas controladores em sub-redes locais privadas (RFC 1918) ou a mesma sub-rede LAN do servidor são permitidos."
        );
    }

    return ip;
}

// ============================================================================
// 6. Sanitização contra NoSQL Injection e Prototype Pollution
// ============================================================================

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype", "$where", "$expr"]);

/**
 * Garante que um valor utilizado como filtro escalar em consultas MongoDB seja uma string primitiva segura,
 * impedindo injeção de operadores como `{ "$ne": null }` ou `{ "$gt": "" }`.
 *
 * @param value - Valor de entrada.
 * @param fieldName - Nome do campo para diagnóstico.
 * @returns String sanitizada.
 * @throws {DomainValidationError} Caso o valor não seja uma string válida ou exceda limites seguros.
 */
export function assertSafeScalarString(value: unknown, fieldName: string): string {
    if (typeof value !== "string") {
        throw new DomainValidationError(`Parâmetro '${fieldName}' inválido.`);
    }
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 256 || trimmed.startsWith("$") || trimmed.includes("\0")) {
        throw new DomainValidationError(`Parâmetro '${fieldName}' contém formato inválido.`);
    }
    return trimmed;
}

/**
 * Remove recursivamente chaves proibidas de Prototype Pollution ou operadores NoSQL não autorizados
 * de um objeto de filtro.
 *
 * @param filter - Objeto de filtro MongoDB.
 * @returns Filtro sanitizado.
 */
export function sanitizeMongoFilter<T extends Record<string, unknown>>(filter: T): T {
    const clean: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(filter)) {
        if (FORBIDDEN_KEYS.has(key) || key.startsWith("$")) {
            continue;
        }
        if (val && typeof val === "object" && !Array.isArray(val)) {
            const nested = val as Record<string, unknown>;
            const allowedKeys = Object.keys(nested);
            if (allowedKeys.length === 1 && allowedKeys[0] === "$in" && Array.isArray(nested.$in)) {
                clean[key] = {
                    $in: nested.$in.filter(
                        (item) =>
                            typeof item === "string" ||
                            typeof item === "number" ||
                            typeof item === "boolean"
                    ),
                };
            }
            continue;
        }
        clean[key] = val;
    }
    return clean as T;
}
