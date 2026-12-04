#!/usr/bin/env node

/**
 * Entrypoint universal stdio para o servidor MCP `@4diac/mcp`.
 * Registra o loader ESM/TypeScript nativo do monorepo e inicia `src/main.ts`
 * sem escrever nada em `stdout` (reservado exclusivamente para JSON-RPC do MCP).
 */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mcpRoot = path.resolve(__dirname, "..");
const monorepoRoot = path.resolve(mcpRoot, "..", "..");

const tsLoaderUrl = pathToFileURL(path.join(monorepoRoot, "scripts", "ts-loader.mjs")).href;
const mainTsUrl = pathToFileURL(path.join(mcpRoot, "src", "main.ts")).href;

await import(tsLoaderUrl);
await import(mainTsUrl);
