import { execSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";

const DOCKER_DESKTOP_PATH = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";

function isDockerRunning() {
    try {
        execSync("docker info", { stdio: "ignore", timeout: 4000 });
        return true;
    } catch {
        return false;
    }
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureDockerAndMongo() {
    console.log("[4diac-ide] Verificando container MongoDB (4diac-mongodb)...");

    if (!isDockerRunning()) {
        if (existsSync(DOCKER_DESKTOP_PATH)) {
            console.log("[4diac-ide] Docker Desktop está fechado. Iniciando Docker Desktop automaticamente...");
            const child = spawn(DOCKER_DESKTOP_PATH, [], {
                detached: true,
                stdio: "ignore",
            });
            child.unref();

            // Aguarda até 45s pelo daemon do Docker ficar pronto
            for (let i = 1; i <= 15; i++) {
                await sleep(3000);
                process.stdout.write(`  -> Aguardando motor do Docker iniciar (${i * 3}s)...\r`);
                if (isDockerRunning()) {
                    console.log("\n[4diac-ide] Docker Desktop iniciado com sucesso.");
                    break;
                }
            }
        } else {
            console.warn("[4diac-ide] Aviso: Docker não está em execução. Usando banco local de contingência (local_db.json).");
            return;
        }
    }

    if (!isDockerRunning()) {
        console.warn("\n[4diac-ide] Aviso: O motor do Docker ainda não respondeu. Prosseguindo com fallback local (local_db.json).");
        return;
    }

    try {
        execSync("docker compose up -d", { stdio: "inherit" });
        console.log("[4diac-ide] Container MongoDB (4diac-mongodb) ativo na porta 27017.");
    } catch {
        try {
            execSync("docker start 4diac-mongodb", { stdio: "inherit" });
            console.log("[4diac-ide] Container 4diac-mongodb iniciado.");
        } catch {
            console.warn("[4diac-ide] Aviso: Não foi possível iniciar o container MongoDB. Usando fallback local (local_db.json).");
        }
    }
}

ensureDockerAndMongo();
