/**
 * @module @4diac/api/modules/auth/infrastructure/auth.infrastructure
 * @description Implementações de infraestrutura (MongoDB Repository, Hardened Password Hasher e HTTP Controller com Cookies HttpOnly) do módulo `auth`.
 */

import crypto from "node:crypto";
import { AuthRequestSchema } from "@4diac/shared";
import { getDatabase } from "@/shared/database/mongodb";
import { UnauthorizedError } from "@/shared/http/errors";
import { handleHttpError, jsonResponse } from "@/shared/http/router";
import {
    assertSafeScalarString,
    buildClearSessionCookieHeader,
    buildSessionSetCookieHeader,
    extractAuthenticatedUser,
} from "@/shared/security/security";
import type { IPasswordHasher, IUserEntity, IUserRepository } from "../domain/auth.entity";
import { AuthenticateOrRegisterOperatorUseCase } from "../application/auth.use-cases";

/** Parâmetros OWASP de custo de memória/CPU para KDF Scrypt (`N=16384, r=8, p=1, keylen=64`). */
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, maxmem: 32 * 1024 * 1024 };
const KEY_LENGTH = 64;

/**
 * Implementação de `IPasswordHasher` utilizando derivação de chave resistente a ASIC/GPU
 * no formato modular PHC (`$scrypt$n=16384,r=8,p=1$<salt>$<derivedKey>`) e comparação
 * em tempo constante (`crypto.timingSafeEqual`) contra ataques de *timing side-channel*.
 */
export class ScryptPasswordHasher implements IPasswordHasher {
    /**
     * Gera um salt criptográfico de 16 bytes (128 bits) em formato hexadecimal.
     *
     * @returns String hexadecimal de 32 caracteres.
     */
    public generateSalt(): string {
        return crypto.randomBytes(16).toString("hex");
    }

    /**
     * Deriva um hash de 64 bytes (512 bits) codificado em envelope PHC.
     *
     * @param password - Senha em texto plano.
     * @param salt - Salt hexadecimal.
     * @returns String estruturada `$scrypt$n=16384,r=8,p=1$<salt>$<hexHash>`.
     */
    public hash(password: string, salt: string): string {
        const derivedHex = crypto
            .scryptSync(password, salt, KEY_LENGTH, SCRYPT_PARAMS)
            .toString("hex");
        return `$scrypt$n=${SCRYPT_PARAMS.N},r=${SCRYPT_PARAMS.r},p=${SCRYPT_PARAMS.p}$${salt}$${derivedHex}`;
    }

    /**
     * Verifica a senha em texto plano contra o hash persistido usando `crypto.timingSafeEqual`.
     * Suporta tanto o envelope PHC atual quanto hashes hexadecimais puros legados.
     *
     * @param password - Senha candidata.
     * @param storedHash - Hash armazenado no banco de dados.
     * @param salt - Salt associado ao registro do operador.
     * @returns `true` se coincidir em tempo constante.
     */
    public verify(password: string, storedHash: string, salt: string): boolean {
        if (!storedHash || !salt) return false;

        let expectedHex = storedHash;
        let effectiveSalt = salt;

        if (storedHash.startsWith("$scrypt$")) {
            const parts = storedHash.split("$");
            // Formato: ["", "scrypt", "n=16384,r=8,p=1", "<salt>", "<derivedHex>"]
            if (parts.length === 5) {
                effectiveSalt = parts[3] || salt;
                expectedHex = parts[4] || "";
            }
        }

        const candidateHex = crypto
            .scryptSync(password, effectiveSalt, KEY_LENGTH, SCRYPT_PARAMS)
            .toString("hex");

        const bufCandidate = Buffer.from(candidateHex, "utf-8");
        const bufExpected = Buffer.from(expectedHex, "utf-8");

        if (bufCandidate.length !== bufExpected.length) {
            return false;
        }

        return crypto.timingSafeEqual(bufCandidate, bufExpected);
    }
}

/**
 * Repositório MongoDB para persistência parametrizada da coleção `users`.
 */
export class MongoUserRepository implements IUserRepository {
    /**
     * Busca um operador pelo `username` na coleção `users` após sanitização escalar contra NoSQL Injection.
     *
     * @param username - Nome de usuário.
     * @returns Documento do operador ou `null`.
     */
    public async findByUsername(username: string): Promise<IUserEntity | null> {
        const safeUsername = assertSafeScalarString(username, "username");
        const db = await getDatabase();
        return db
            .collection<IUserEntity & Record<string, unknown>>("users")
            .findOne({ username: safeUsername }, { projection: { _id: 0 } });
    }

    /**
     * Insere um novo documento de operador na coleção `users`.
     *
     * @param user - Entidade do operador.
     */
    public async create(user: IUserEntity): Promise<void> {
        const safeUsername = assertSafeScalarString(user.username, "username");
        const db = await getDatabase();
        await db.collection<IUserEntity & Record<string, unknown>>("users").insertOne({
            username: safeUsername,
            passwordHash: user.passwordHash,
            salt: user.salt,
            createdAt: user.createdAt,
        });
    }
}

/**
 * Controlador HTTP para o endpoint `/api/auth` com emissão de Cookies `HttpOnly` + `SameSite` + `Secure`.
 */
export class AuthController {
    private readonly useCase: AuthenticateOrRegisterOperatorUseCase;

    constructor(
        useCase: AuthenticateOrRegisterOperatorUseCase = new AuthenticateOrRegisterOperatorUseCase(
            new MongoUserRepository(),
            new ScryptPasswordHasher()
        )
    ) {
        this.useCase = useCase;
    }

    /**
     * Processa requisições `POST /api/auth` (login ou registro) e emite o token assinado
     * exclusivamente via Cookie `HttpOnly`.
     *
     * @param request - Objeto `Request` padrão contendo o corpo JSON de login/registro.
     * @returns `Response` JSON com o cabeçalho `Set-Cookie` configurado.
     */
    public handlePost = async (request: Request): Promise<Response> => {
        try {
            const rawBody = (await request.json()) as Record<string, unknown> | null;
            const parsed = AuthRequestSchema.parse({
                mode: rawBody?.mode === "register" ? "register" : "login",
                username: String(rawBody?.username || ""),
                password: String(rawBody?.password || ""),
            });

            const result = await this.useCase.execute(parsed);
            const setCookieHeader = buildSessionSetCookieHeader(result.username, request);

            return jsonResponse(
                result,
                200,
                { "Set-Cookie": setCookieHeader },
                request
            );
        } catch (error) {
            return handleHttpError(error, "Erro de autenticação no servidor", request);
        }
    };

    /**
     * Processa requisições `GET /api/auth` para inspecionar a sessão atual a partir do Cookie `HttpOnly`.
     *
     * @param request - Requisição HTTP contendo o cabeçalho `Cookie`.
     * @returns `{ status: "ok", username }` caso autenticado ou `HTTP 401`.
     */
    public handleGet = async (request: Request): Promise<Response> => {
        try {
            const username = extractAuthenticatedUser(request);
            if (!username) {
                throw new UnauthorizedError("Nenhuma sessão ativa encontrada.");
            }
            return jsonResponse({ status: "ok", username }, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao verificar sessão", request);
        }
    };

    /**
     * Processa requisições `DELETE /api/auth` (Logout), invalidando o Cookie `HttpOnly` no navegador.
     *
     * @param request - Requisição HTTP.
     * @returns Confirmação `{ status: "ok" }` com `Set-Cookie` expirado (`Max-Age=0`).
     */
    public handleDelete = async (request: Request): Promise<Response> => {
        return jsonResponse(
            { status: "ok" },
            200,
            { "Set-Cookie": buildClearSessionCookieHeader() },
            request
        );
    };
}

export const authController = new AuthController();
