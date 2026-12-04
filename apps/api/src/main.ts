/**
 * @module @4diac/api/main
 * @description Ponto de entrada (Bootstrap) do servidor HTTP standalone Node.js (`@4diac/api`).
 * Converte requisições `node:http` nativas para o padrão Web Fetch (`Request`/`Response`),
 * impõe limite máximo de payload contra ataques DoS (`MAX_BODY_BYTES`) e despacha para `handleApiRequest`.
 */

import http from "node:http";
import { handleApiRequest } from "./app";
import { getSecurityHeaders } from "./shared/security/security";

// Blindagem contra SEC-CRIT-04: garante que a verificação TLS nunca fique desativada no processo
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
}

const PORT = Number(process.env.API_PORT || process.env.PORT || 3333);

/** Limite máximo de corpo de requisição HTTP (2 MB) para prevenção de exaustão de memória (DoS). */
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * Inicializa o servidor HTTP nativo do `@4diac/api`.
 *
 * @param port - Porta TCP de escuta (padrão `3333`).
 * @returns Instância do servidor `http.Server`.
 */
export function startApiServer(port: number = PORT): http.Server {
    const server = http.createServer(async (req, res) => {
        try {
            const host = req.headers.host || `localhost:${port}`;
            const url = `http://${host}${req.url || "/"}`;
            const method = req.method || "GET";

            const chunks: Buffer[] = [];
            let receivedBytes = 0;

            for await (const chunk of req) {
                const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
                receivedBytes += buf.length;
                if (receivedBytes > MAX_BODY_BYTES) {
                    res.statusCode = 413;
                    res.setHeader("Content-Type", "application/json; charset=utf-8");
                    res.end(
                        JSON.stringify({
                            error: "Payload excede o tamanho máximo permitido (2 MB).",
                        })
                    );
                    return;
                }
                chunks.push(buf);
            }
            const bodyBuffer = Buffer.concat(chunks);

            const headers = new Headers();
            for (const [key, val] of Object.entries(req.headers)) {
                if (Array.isArray(val)) {
                    val.forEach((v) => headers.append(key, v));
                } else if (val !== undefined) {
                    headers.set(key, val);
                }
            }

            if (!headers.has("x-real-ip") && req.socket?.remoteAddress) {
                headers.set("x-real-ip", req.socket.remoteAddress);
            }

            const abortController = new AbortController();
            res.on("close", () => {
                if (!res.writableEnded) {
                    abortController.abort();
                }
            });

            const hasBody = method !== "GET" && method !== "HEAD" && bodyBuffer.length > 0;
            const fetchRequest = new Request(url, {
                method,
                headers,
                body: hasBody ? bodyBuffer : undefined,
                signal: abortController.signal,
            });

            const fetchResponse = await handleApiRequest(fetchRequest);

            res.statusCode = fetchResponse.status;
            fetchResponse.headers.forEach((value, key) => {
                if (key.toLowerCase() === "set-cookie") return;
                res.setHeader(key, value);
            });

            const setCookies = fetchResponse.headers.getSetCookie?.() || [];
            if (setCookies.length > 0) {
                res.setHeader("Set-Cookie", setCookies);
            } else {
                const singleCookie = fetchResponse.headers.get("set-cookie");
                if (singleCookie) {
                    res.setHeader("Set-Cookie", singleCookie);
                }
            }

            const contentType = fetchResponse.headers.get("content-type") || "";
            if (contentType.includes("text/event-stream") && fetchResponse.body) {
                res.flushHeaders();
                const reader = fetchResponse.body.getReader();
                const onClose = () => {
                    reader.cancel().catch(() => {});
                };
                res.on("close", onClose);

                try {
                    while (!res.destroyed && !abortController.signal.aborted) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        if (value && value.length > 0) {
                            res.write(value);
                        }
                    }
                } catch {
                    // Stream encerrado ou abortado pelo cliente
                } finally {
                    res.off("close", onClose);
                    if (!res.writableEnded) {
                        res.end();
                    }
                }
                return;
            }

            const responseText = await fetchResponse.text();
            res.end(responseText);
        } catch (err) {
            console.error("[@4diac/api] Erro crítico no processamento HTTP:", err);
            res.statusCode = 500;
            const secHeaders = getSecurityHeaders();
            for (const [k, v] of Object.entries(secHeaders)) {
                res.setHeader(k, v);
            }
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ error: "Erro interno no servidor API." }));
        }
    });

    server.listen(port, "0.0.0.0", () => {
        console.log(`[@4diac/api] Servidor Modular Monolith ativo em http://localhost:${port}`);
        console.log(
            `[@4diac/api] Especificação OpenAPI 3.1: http://localhost:${port}/api/openapi.json`
        );
        console.log(
            `[@4diac/api] Documentação Interativa (Scalar): http://localhost:${port}/api/docs`
        );
    });

    return server;
}

startApiServer();
