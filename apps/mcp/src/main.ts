/**
 * @module @4diac/mcp/main
 * @description Ponto de entrada stdio do servidor MCP `@4diac/mcp`.
 * IMPORTANTE: Nunca utilizar `console.log` neste processo; `stdout` pertence exclusivamente ao protocolo JSON-RPC.
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createFourdiacMcpServer } from "./server";

async function main(): Promise<void> {
    const server = createFourdiacMcpServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[@4diac/mcp] Servidor MCP IEC 61499 ativo via stdio.");
}

main().catch((err) => {
    console.error("[@4diac/mcp] Erro fatal ao iniciar servidor MCP:", err);
    process.exit(1);
});
