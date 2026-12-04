/**
 * @module @4diac/web/shared/lib/saveFile
 * @description Utilitários de exportação (download) e importação (upload) de saves portáveis em JSON
 * para Malhas de Controle IEC 61499 e Painéis Supervisórios IHM/SCADA.
 */

import {
    DashboardSaveFileSchema,
    MeshSaveFileSchema,
    SAVE_FILE_FORMAT_VERSION,
    SAVE_FILE_MAX_BYTES,
    type IDashboardSaveFile,
    type IMeshSaveFile,
    type IParsedDashboardSave,
    type IParsedMeshSave,
    type IWidgetConfig,
} from "@4diac/shared";

/**
 * Sanitiza um nome de projeto ou painel para compor um nome de arquivo seguro.
 *
 * @param name - Nome original do projeto ou painel.
 * @param fallback - Valor substituto caso o resultado sanitizado fique vazio.
 * @returns Nome sanitizado limitado a 80 caracteres.
 */
export function sanitizeSaveFilename(name: string, fallback: string): string {
    const cleaned = name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-zA-Z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 80)
        .replace(/^_+|_+$/g, "");

    return cleaned || fallback;
}

/**
 * Serializa um objeto em JSON formatado e dispara o download no navegador.
 *
 * @param data - Dados serializáveis em JSON.
 * @param filename - Nome do arquivo desejado (recebe `.json` se ausente).
 * @returns Nome final do arquivo baixado.
 */
export function downloadJsonFile(data: unknown, filename: string): string {
    const finalFilename = filename.toLowerCase().endsWith(".json")
        ? filename
        : `${filename}.json`;

    const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = finalFilename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);

    return finalFilename;
}

function stripTransientFlowNode(node: Record<string, unknown>): Record<string, unknown> {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
        if (key === "selected" || key === "dragging" || key === "resizing") continue;
        clean[key] = value;
    }
    return clean;
}

function stripTransientFlowEdge(edge: Record<string, unknown>): Record<string, unknown> {
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(edge)) {
        if (key === "selected") continue;
        clean[key] = value;
    }
    return clean;
}

/**
 * Constrói o payload JSON portável de uma Malha de Controle sem `id` nem `userId`.
 *
 * @param input - Nome e topologia (`nodes` e `edges`) da malha.
 * @returns Payload canônico pronto para exportação.
 */
export function buildMeshSavePayload(input: {
    name: string;
    flowData: { nodes: unknown[]; edges: unknown[] };
}): IMeshSaveFile {
    const cleanNodes = (input.flowData.nodes || []).map((n) =>
        n && typeof n === "object" ? stripTransientFlowNode(n as Record<string, unknown>) : n
    ) as IMeshSaveFile["flowData"]["nodes"];

    const cleanEdges = (input.flowData.edges || []).map((e) =>
        e && typeof e === "object" ? stripTransientFlowEdge(e as Record<string, unknown>) : e
    ) as IMeshSaveFile["flowData"]["edges"];

    return {
        kind: "4diac-mesh",
        version: SAVE_FILE_FORMAT_VERSION,
        exportedAt: new Date().toISOString(),
        name: input.name.trim() || "Malha_Sem_Titulo",
        flowData: {
            nodes: cleanNodes,
            edges: cleanEdges,
        },
    };
}

/**
 * Exporta e baixa um arquivo JSON portável de Malha de Controle.
 *
 * @param input - Nome e topologia (`nodes` e `edges`) da malha.
 * @returns Nome do arquivo baixado.
 */
export function exportMeshSaveFile(input: {
    name: string;
    flowData: { nodes: unknown[]; edges: unknown[] };
}): string {
    const payload = buildMeshSavePayload(input);
    const filename = `malha_${sanitizeSaveFilename(payload.name, "sem_titulo")}.json`;
    return downloadJsonFile(payload, filename);
}

/**
 * Constrói o payload JSON portável de um Painel Supervisório sem `id` nem `userId`.
 *
 * @param input - Nome e lista de instrumentos (`widgets`) do painel.
 * @returns Payload canônico pronto para exportação.
 */
export function buildDashboardSavePayload(input: {
    name: string;
    widgets: IWidgetConfig[];
}): IDashboardSaveFile {
    return {
        kind: "4diac-dashboard",
        version: SAVE_FILE_FORMAT_VERSION,
        exportedAt: new Date().toISOString(),
        name: input.name.trim() || "Painel_Sem_Titulo",
        widgets: input.widgets || [],
    };
}

/**
 * Exporta e baixa um arquivo JSON portável de Painel Supervisório.
 *
 * @param input - Nome e lista de instrumentos (`widgets`) do painel.
 * @returns Nome do arquivo baixado.
 */
export function exportDashboardSaveFile(input: {
    name: string;
    widgets: IWidgetConfig[];
}): string {
    const payload = buildDashboardSavePayload(input);
    const filename = `painel_${sanitizeSaveFilename(payload.name, "sem_titulo")}.json`;
    return downloadJsonFile(payload, filename);
}

async function readJsonObjectFromFile(file: File): Promise<Record<string, unknown>> {
    if (file.size > SAVE_FILE_MAX_BYTES) {
        throw new Error("O arquivo excede o tamanho máximo permitido (2 MB).");
    }

    const rawText = await file.text();
    let parsed: unknown;

    try {
        parsed = JSON.parse(rawText, (key, value) =>
            key === "__proto__" || key === "constructor" || key === "prototype"
                ? undefined
                : value
        );
    } catch {
        throw new Error("Arquivo JSON inválido ou corrompido.");
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("O arquivo JSON deve conter um objeto válido na raiz.");
    }

    return parsed as Record<string, unknown>;
}

function deriveNameFromFilename(
    filename: string,
    prefixToStrip: RegExp,
    fallback: string
): string {
    const withoutExt = filename.replace(/\.json$/i, "").replace(prefixToStrip, "").trim();
    return withoutExt || fallback;
}

/**
 * Lê, valida e normaliza um arquivo JSON de save de Malha de Controle.
 *
 * @param file - Arquivo selecionado pelo operador.
 * @returns Dados validados prontos para uso no Hub ou no Editor de Malhas.
 */
export async function parseMeshSaveFile(file: File): Promise<IParsedMeshSave> {
    const raw = await readJsonObjectFromFile(file);

    if (
        raw.kind === "4diac-dashboard" ||
        (!("flowData" in raw) && Array.isArray(raw.widgets))
    ) {
        throw new Error(
            "Este arquivo é um save de Painel Supervisório (IHM), não de Malha de Controle. Importe-o na seção de Painéis."
        );
    }

    const result = MeshSaveFileSchema.safeParse(raw);
    if (!result.success) {
        const firstIssue = result.error.issues[0];
        throw new Error(
            `Arquivo de malha inválido: ${firstIssue?.message || "estrutura incompatível"}`
        );
    }

    const cleanNodes = result.data.flowData.nodes.map((n) =>
        stripTransientFlowNode(n as Record<string, unknown>)
    ) as IMeshSaveFile["flowData"]["nodes"];

    const cleanEdges = result.data.flowData.edges.map((e) =>
        stripTransientFlowEdge(e as Record<string, unknown>)
    ) as IMeshSaveFile["flowData"]["edges"];

    const name =
        result.data.name ||
        deriveNameFromFilename(file.name, /^malha[_-]/i, "Malha_Importada");

    return {
        name,
        flowData: {
            nodes: cleanNodes,
            edges: cleanEdges,
        },
    };
}

/**
 * Lê, valida e normaliza um arquivo JSON de save de Painel Supervisório.
 *
 * @param file - Arquivo selecionado pelo operador.
 * @returns Dados validados prontos para uso no Hub ou no Painel SCADA.
 */
export async function parseDashboardSaveFile(file: File): Promise<IParsedDashboardSave> {
    const raw = await readJsonObjectFromFile(file);

    if (
        raw.kind === "4diac-mesh" ||
        (!("widgets" in raw) && raw.flowData && typeof raw.flowData === "object")
    ) {
        throw new Error(
            "Este arquivo é um save de Malha de Controle, não de Painel Supervisório. Importe-o na seção de Malhas."
        );
    }

    const result = DashboardSaveFileSchema.safeParse(raw);
    if (!result.success) {
        const firstIssue = result.error.issues[0];
        throw new Error(
            `Arquivo de painel inválido: ${firstIssue?.message || "estrutura incompatível"}`
        );
    }

    const name =
        result.data.name ||
        deriveNameFromFilename(file.name, /^painel[_-]/i, "Painel_Importado");

    return {
        name,
        widgets: result.data.widgets,
    };
}
