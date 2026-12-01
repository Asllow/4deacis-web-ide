/**
 * @module @4diac/web/shared/api/httpClient
 * @description Cliente HTTP base padronizado para comunicação entre as features do frontend
 * e o backend `@4diac/api`, com suporte nativo a Cookies `HttpOnly` (`credentials: "include"`)
 * e tratamento automático de sessão expirada (`HTTP 401`).
 */

/**
 * Opções estendidas para requisições HTTP no cliente web.
 */
export interface IHttpRequestOptions extends Omit<RequestInit, "body"> {
    /** Corpo serializável automaticamente como JSON. */
    json?: unknown;
}

/**
 * Executa uma requisição HTTP tipada enviando credenciais via Cookie `HttpOnly` (`credentials: "include"`)
 * e extrai a resposta JSON, lançando um `Error` semântico em caso de status não-2xx.
 *
 * @template TResponse - Tipo esperado do payload JSON de retorno.
 * @param endpoint - URL relativa ou absoluta (ex.: `"/api/projects"`).
 * @param options - Opções de configuração (`method`, `json`, `cache`, etc.).
 * @returns Promessa resolvida com o payload tipado `TResponse`.
 * @throws {Error} Caso o status HTTP indique falha (`!response.ok`).
 */
export async function httpRequest<TResponse>(
    endpoint: string,
    options: IHttpRequestOptions = {}
): Promise<TResponse> {
    const { json, headers, ...rest } = options;

    const response = await fetch(endpoint, {
        credentials: "include",
        ...rest,
        headers: {
            ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
            ...headers,
        },
        body: json !== undefined ? JSON.stringify(json) : undefined,
    });

    if (!response.ok) {
        const errData = (await response.json().catch(() => ({}))) as { error?: string };

        // Se a sessão HttpOnly expirou ou não existe (401) fora da tela de login, limpa estado visual e redireciona
        if (
            response.status === 401 &&
            typeof window !== "undefined" &&
            !endpoint.startsWith("/api/auth") &&
            window.location.pathname !== "/login"
        ) {
            localStorage.removeItem("@4deacis/user");
            window.location.href = "/login";
        }

        throw new Error(errData.error || `Erro HTTP: ${response.status}`);
    }

    return (await response.json()) as TResponse;
}
