/**
 * Loader de resolução ESM/TypeScript nativo para Node.js v22.15+ / v24+.
 * Permite importar módulos TypeScript sem extensão explícita (.ts),
 * resolve o path alias `@/*` do pacote `@4diac/api` e mapeia `@4diac/shared`
 * diretamente para `packages/shared/src/index.ts`.
 */

import { registerHooks } from "node:module";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const monorepoRoot = path.resolve(__dirname, "..");
const apiSrcDir = path.join(monorepoRoot, "apps", "api", "src");
const sharedSrcDir = path.join(monorepoRoot, "packages", "shared", "src");

/**
 * Tenta localizar um arquivo TypeScript existente adicionando `.ts` ou `/index.ts`.
 *
 * @param {string} candidatePath - Caminho absoluto base no sistema de arquivos.
 * @returns {string | null} URL `file://` caso encontrado, ou `null`.
 */
function resolveTsFile(candidatePath) {
    if (existsSync(candidatePath) && statSync(candidatePath).isFile()) {
        return pathToFileURL(candidatePath).href;
    }

    const withTs = `${candidatePath}.ts`;
    if (existsSync(withTs) && statSync(withTs).isFile()) {
        return pathToFileURL(withTs).href;
    }

    const indexTs = path.join(candidatePath, "index.ts");
    if (existsSync(indexTs) && statSync(indexTs).isFile()) {
        return pathToFileURL(indexTs).href;
    }

    return null;
}

registerHooks({
    resolve(specifier, context, nextResolve) {
        // 1. Resolução do pacote compartilhado @4diac/shared
        if (specifier === "@4diac/shared") {
            const target = resolveTsFile(path.join(sharedSrcDir, "index.ts"));
            if (target) {
                return { url: target, shortCircuit: true };
            }
        }

        if (specifier.startsWith("@4diac/shared/")) {
            const subPath = specifier.slice("@4diac/shared/".length);
            const target = resolveTsFile(path.join(sharedSrcDir, subPath));
            if (target) {
                return { url: target, shortCircuit: true };
            }
        }

        // 2. Resolução do alias @/* dentro de apps/api/src
        if (specifier.startsWith("@/")) {
            const subPath = specifier.slice(2);
            const target = resolveTsFile(path.join(apiSrcDir, subPath));
            if (target) {
                return { url: target, shortCircuit: true };
            }
        }

        // 3. Resolução de caminhos relativos sem extensão (.ts / index.ts)
        if (
            (specifier.startsWith("./") || specifier.startsWith("../")) &&
            context.parentURL &&
            context.parentURL.startsWith("file:")
        ) {
            const parentDir = path.dirname(fileURLToPath(context.parentURL));
            const absoluteTarget = path.resolve(parentDir, specifier);
            const resolvedUrl = resolveTsFile(absoluteTarget);
            if (resolvedUrl) {
                return { url: resolvedUrl, shortCircuit: true };
            }
        }

        return nextResolve(specifier, context);
    },
});
