/**
 * @module @4diac/web/app/api/projects/events/route
 * @description Route Handler Next.js (Node.js runtime) que faz proxy em streaming real
 * do endpoint SSE `/api/projects/events` do `@4diac/api`, evitando bufferização de rewrites.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const API_INTERNAL_URL = process.env.API_INTERNAL_URL || "http://127.0.0.1:3333";

/**
 * Faz proxy do stream Server-Sent Events preservando os cookies de sessão `HttpOnly`.
 */
export async function GET(request: Request): Promise<Response> {
    const incomingUrl = new URL(request.url);
    const targetUrl = `${API_INTERNAL_URL}/api/projects/events${incomingUrl.search}`;

    const forwardHeaders = new Headers();
    const cookie = request.headers.get("cookie");
    if (cookie) {
        forwardHeaders.set("cookie", cookie);
    }
    const accept = request.headers.get("accept");
    if (accept) {
        forwardHeaders.set("accept", accept);
    }

    try {
        const upstream = await fetch(targetUrl, {
            method: "GET",
            headers: forwardHeaders,
            cache: "no-store",
            signal: request.signal,
        });

        if (!upstream.ok || !upstream.body) {
            const errorBody = await upstream.text().catch(() => "");
            return new Response(errorBody || JSON.stringify({ error: "Falha no stream SSE." }), {
                status: upstream.status,
                headers: {
                    "Content-Type":
                        upstream.headers.get("content-type") || "application/json; charset=utf-8",
                    "Cache-Control": "no-store",
                },
            });
        }

        return new Response(upstream.body, {
            status: 200,
            headers: {
                "Content-Type": "text/event-stream; charset=utf-8",
                "Cache-Control": "no-cache, no-transform",
                Connection: "keep-alive",
                "X-Accel-Buffering": "no",
            },
        });
    } catch (error) {
        if (request.signal.aborted) {
            return new Response(null, { status: 499 });
        }
        const message =
            error instanceof Error ? error.message : "Erro ao conectar ao stream SSE da API.";
        return new Response(JSON.stringify({ error: message }), {
            status: 502,
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "Cache-Control": "no-store",
            },
        });
    }
}
