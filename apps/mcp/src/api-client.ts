/**
 * @module @4diac/mcp/api-client
 * @description Cliente HTTP autenticado (via Cookie `HttpOnly` `4diac_session`) para
 * comunicação do servidor MCP com o backend `@4diac/api`.
 */

import type { IDiscoveredDevice, IProjectPayload } from "@4diac/shared";

const MCP_CLIENT_ID = "mcp-4diac-server";

export interface FourdiacApiClientOptions {
    apiUrl?: string;
    webUrl?: string;
    username?: string;
    password?: string;
}

export interface AuthSessionResult {
    status: string;
    username: string;
}

function extractSessionCookieHeader(headers: Headers): string | null {
    const rawCookies =
        typeof headers.getSetCookie === "function"
            ? headers.getSetCookie()
            : headers.get("set-cookie")
              ? [headers.get("set-cookie") as string]
              : [];

    for (const rawCookie of rawCookies) {
        const firstPart = rawCookie.split(";")[0]?.trim();
        if (firstPart && firstPart.startsWith("4diac_session=")) {
            return firstPart;
        }
    }
    return null;
}

/**
 * Gerencia autenticação e operações REST sobre projetos e dispositivos no `@4diac/api`.
 */
export class FourdiacApiClient {
    public readonly apiUrl: string;
    public readonly webUrl: string;
    private username: string | null;
    private password: string | null;
    private sessionCookie: string | null = null;
    private authenticatedUser: string | null = null;

    constructor(options: FourdiacApiClientOptions = {}) {
        this.apiUrl = (
            options.apiUrl ||
            process.env.FOURDIAC_API_URL ||
            "http://127.0.0.1:3333"
        ).replace(/\/+$/, "");
        this.webUrl = (
            options.webUrl ||
            process.env.FOURDIAC_WEB_URL ||
            "http://localhost:3000"
        ).replace(/\/+$/, "");
        this.username = options.username || process.env.FOURDIAC_USERNAME || null;
        this.password = options.password || process.env.FOURDIAC_PASSWORD || null;
    }

    /**
     * Retorna a URL direta do editor visual no frontend para um `projectId`.
     */
    public getMeshEditorUrl(projectId: string): string {
        return `${this.webUrl}/mesh/${encodeURIComponent(projectId)}`;
    }

    /**
     * Retorna o usuário atualmente autenticado na sessão MCP, ou `null`.
     */
    public getAuthenticatedUser(): string | null {
        return this.authenticatedUser;
    }

    /**
     * Autentica um operador no backend (`POST /api/auth`) e armazena o cookie `4diac_session`.
     */
    public async login(username: string, password: string): Promise<AuthSessionResult> {
        const cleanUser = username.trim();
        if (!cleanUser || !password) {
            throw new Error("Informe 'username' e 'password' válidos para autenticar.");
        }

        let response: Response;
        try {
            response = await fetch(`${this.apiUrl}/api/auth`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    mode: "login",
                    username: cleanUser,
                    password,
                }),
            });
        } catch (err) {
            const detail = err instanceof Error ? err.message : String(err);
            throw new Error(
                `Não foi possível conectar ao @4diac/api em ${this.apiUrl} (${detail}). Verifique se 'npm run dev' ou '@4diac/api' está em execução.`
            );
        }

        const payload = (await response.json().catch(() => ({}))) as {
            status?: string;
            username?: string;
            error?: string;
        };

        if (!response.ok) {
            throw new Error(
                payload.error || `Falha na autenticação (HTTP ${response.status}).`
            );
        }

        const cookie = extractSessionCookieHeader(response.headers);
        if (!cookie) {
            throw new Error(
                "O backend não retornou o cookie de sessão '4diac_session' no login."
            );
        }

        this.sessionCookie = cookie;
        this.username = cleanUser;
        this.password = password;
        this.authenticatedUser = payload.username || cleanUser;

        return {
            status: payload.status || "ok",
            username: this.authenticatedUser,
        };
    }

    /**
     * Garante que existe uma sessão autenticada ativa (recorrendo às env vars se necessário).
     */
    public async ensureAuthenticated(): Promise<string> {
        if (this.sessionCookie && this.authenticatedUser) {
            return this.authenticatedUser;
        }

        if (this.username && this.password) {
            const res = await this.login(this.username, this.password);
            return res.username;
        }

        throw new Error(
            "Sessão MCP não autenticada. Chame a tool 'authenticate' com seu username e password do 4diac Web IDE, ou defina FOURDIAC_USERNAME e FOURDIAC_PASSWORD na configuração do servidor MCP."
        );
    }

    private async requestJson<T>(
        path: string,
        init: RequestInit = {},
        allowRetry: boolean = true
    ): Promise<T> {
        await this.ensureAuthenticated();

        const headers = new Headers(init.headers);
        if (this.sessionCookie) {
            headers.set("Cookie", this.sessionCookie);
        }
        headers.set("X-4diac-Client-Id", MCP_CLIENT_ID);
        if (init.body && !headers.has("Content-Type")) {
            headers.set("Content-Type", "application/json");
        }

        let response: Response;
        try {
            response = await fetch(`${this.apiUrl}${path}`, {
                ...init,
                headers,
            });
        } catch (err) {
            const detail = err instanceof Error ? err.message : String(err);
            throw new Error(
                `Falha de rede ao acessar ${this.apiUrl}${path}: ${detail}`
            );
        }

        if (response.status === 401 && allowRetry && this.username && this.password) {
            this.sessionCookie = null;
            this.authenticatedUser = null;
            await this.login(this.username, this.password);
            return this.requestJson<T>(path, init, false);
        }

        const data = (await response.json().catch(() => ({}))) as T & { error?: string };
        if (!response.ok) {
            throw new Error(
                data?.error || `Erro HTTP ${response.status} em ${init.method || "GET"} ${path}`
            );
        }

        return data;
    }

    /** Lista todos os projetos do operador autenticado. */
    public async listProjects(): Promise<IProjectPayload[]> {
        const user = await this.ensureAuthenticated();
        const data = await this.requestJson<{ projects?: IProjectPayload[] }>(
            `/api/projects?userId=${encodeURIComponent(user)}`,
            { method: "GET" }
        );
        return data.projects || [];
    }

    /** Recupera um projeto específico pelo ID. */
    public async getProject(id: string): Promise<IProjectPayload | null> {
        const data = await this.requestJson<{ project?: IProjectPayload | null }>(
            `/api/projects?id=${encodeURIComponent(id)}`,
            { method: "GET" }
        );
        return data.project || null;
    }

    /** Salva (cria ou atualiza) um projeto e dispara broadcast SSE para abas conectadas. */
    public async saveProject(project: IProjectPayload): Promise<void> {
        await this.requestJson<{ status: string }>("/api/projects", {
            method: "POST",
            body: JSON.stringify(project),
        });
    }

    /** Exclui um projeto pelo ID. */
    public async deleteProject(id: string): Promise<void> {
        await this.requestJson<{ status: string }>(
            `/api/projects?id=${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );
    }

    /** Consulta dispositivos ESP32 descobertos via mDNS na rede local. */
    public async listDevices(): Promise<IDiscoveredDevice[]> {
        const data = await this.requestJson<{ devices?: IDiscoveredDevice[] }>("/api/devices", {
            method: "GET",
        });
        return data.devices || [];
    }
}
