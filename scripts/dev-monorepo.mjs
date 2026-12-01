/**
 * Orquestrador de desenvolvimento para o Monorepo 4diac Web IDE.
 * Inicia simultaneamente o backend Modular Monolith (@4diac/api na porta 3333)
 * e o frontend Next.js (@4diac/web na porta 3000) sem uso de shell inseguro (DEP0190)
 * e garantindo verificação estrita de TLS.
 */

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const tsLoaderUrl = pathToFileURL(path.join(rootDir, "scripts", "ts-loader.mjs")).href;
const nextBinPath = path.join(rootDir, "node_modules", "next", "dist", "bin", "next");

/**
 * Cria um ambiente limpo e seguro para os processos filhos, removendo flags inseguras de TLS.
 */
function buildSecureEnv() {
    const cleanEnv = {
        ...process.env,
        API_PORT: process.env.API_PORT || "3333",
        API_INTERNAL_URL: process.env.API_INTERNAL_URL || "http://127.0.0.1:3333",
    };

    // Blindagem contra SEC-CRIT-04: nunca permitir desativação global de verificação TLS
    if (cleanEnv.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
        delete cleanEnv.NODE_TLS_REJECT_UNAUTHORIZED;
    }

    return cleanEnv;
}

/**
 * Inicia um serviço Node.js filho diretamente via `process.execPath` (`shell: false`),
 * prevenindo Command Injection e eliminando o warning DEP0190.
 */
function spawnNodeService(label, cwd, nodeArgs) {
    const child = spawn(process.execPath, nodeArgs, {
        cwd,
        stdio: "inherit",
        shell: false,
        env: buildSecureEnv(),
    });

    child.on("exit", (code) => {
        if (code !== 0 && code !== null) {
            console.error(`[${label}] encerrado com código ${code}`);
        }
    });

    return child;
}

console.log("[4diac-monorepo] Iniciando @4diac/api (porta 3333) e @4diac/web (porta 3000)...");

const apiProcess = spawnNodeService(
    "@4diac/api",
    path.join(rootDir, "apps", "api"),
    ["--watch", "--import", tsLoaderUrl, "src/main.ts"]
);

const webProcess = spawnNodeService(
    "@4diac/web",
    path.join(rootDir, "apps", "web"),
    [nextBinPath, "dev"]
);

function shutdown() {
    apiProcess.kill();
    webProcess.kill();
    process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
