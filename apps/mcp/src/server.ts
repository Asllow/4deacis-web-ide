/**
 * @module @4diac/mcp/server
 * @description Servidor MCP (`McpServer`) com tools semânticas de alto nível, resources
 * e prompts para criação, edição, layout automático e validação de malhas IEC 61499.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
    BLOCK_SCHEMA,
    CANVAS_NODE_TYPES,
    DEFAULT_LUA_SCRIPT,
    decodeUtf8Base64,
    encodeUtf8Base64,
    type IFunctionBlockData,
    type IProjectPayload,
    type IVariableTableData,
} from "@4diac/shared";
import { FourdiacApiClient } from "./api-client";
import {
    assertValidLuaScript,
    buildFunctionBlockNode,
    buildTextNoteNode,
    buildValidatedEdge,
    buildVariableTableNode,
    formatProjectForAgent,
    isVirtualNode,
    resolveBlockPorts,
    validateProjectMesh,
    type FlowEdge,
    type FlowNode,
} from "./mesh-domain";
import { autoLayoutFlowData } from "./mesh-layout";

function jsonTextResult(data: unknown) {
    return {
        content: [
            {
                type: "text" as const,
                text: JSON.stringify(data, null, 2),
            },
        ],
    };
}

function errorTextResult(message: string) {
    return {
        isError: true,
        content: [
            {
                type: "text" as const,
                text: message,
            },
        ],
    };
}

async function runTool<T>(fn: () => Promise<T>) {
    try {
        const result = await fn();
        return jsonTextResult(result);
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return errorTextResult(msg);
    }
}

async function loadOwnedProject(api: FourdiacApiClient, projectId: string): Promise<IProjectPayload> {
    const project = await api.getProject(projectId);
    if (!project) {
        throw new Error(
            `Projeto '${projectId}' não encontrado. Use 'list_projects' para listar ou 'create_project' / 'build_mesh' para criar.`
        );
    }
    return project;
}

const IEC61499_MODELING_GUIDE = `# Guia de Modelagem IEC 61499 — 4diac Web IDE

1. **Separação Evento vs. Dado (Regra Fundamental):**
   - Portas vermelhas (\`EV_OUT_*\` -> \`EV_IN_*\`) disparam a execução do bloco destino.
   - Portas azuis (\`DT_OUT_*\` -> \`DT_IN_*\`) transportam valores numéricos.
   - NUNCA conecte Evento com Dado. Em malhas cíclicas, ligue a saída de evento do bloco produtor (\`EO\` / \`CNF\`) no evento de disparo do bloco consumidor (\`REQ\` / \`EI\`) E ligue a saída de dado (\`DATA_OUT\` / \`OUT\` / \`OUT_0\`) na entrada de dado (\`IN_1\` / \`IN_0\` / \`DUTY_CYCLE\`).

2. **Blocos Geradores de Tempo (Fontes da Malha):**
   - \`ECycle\`: emite \`EO\` a cada \`period_ms\` ms (\`auto_start: true\` inicia após deploy).
   - \`ERandomCycle\` / \`EFuncCycle\`: intervalos aleatórios ou por expressão TinyExpr.
   - \`EDelay\`: atraso one-shot (\`dt_ms\`).

3. **Bloco \`Sandbox\` (VM Lua Embarcada):**
   - Possui \`events_in: ["REQ"]\`, \`events_out: ["CNF"]\`, e portas dinâmicas \`IN_0..IN_{num_in-1}\` e \`OUT_0..OUT_{num_out-1}\`.
   - Sempre defina \`config.num_in\` e \`config.num_out\` compatíveis com a função \`tick\` do \`luaScript\`.
   - Assinatura esperada pelo runtime ESP32:
     \`\`\`lua
     function tick(in0, in1)
         return in0 + in1
     end
     \`\`\`
   - Você pode informar \`luaScript\` em texto puro nas tools MCP; o servidor valida a sintaxe AST e converte para \`script_b64\` automaticamente.

4. **Tabela de Variáveis (\`\${NOME}\`):**
   - Crie uma \`variableTable\` com constantes/parâmetros (ex.: \`SETPOINT = "45.0"\`, \`KP = "1.2"\`, \`PLC_IP = "192.168.0.10"\`) e referencie como \`\${KP}\` em \`config\` ou dentro do \`luaScript\`.

5. **Execução Distribuída (Multi-ESP32):**
   - Use \`list_devices\` para descobrir IPs disponíveis e atribua \`targetIp\` em cada bloco.
   - Ao conectar blocos com \`targetIp\` diferentes, o compilador da IDE injeta pares \`UdpPublisher\` / \`UdpSubscriber\` automaticamente no deploy.
`;

/**
 * Cria e configura a instância do `McpServer` com todas as tools, resources e prompts.
 */
export function createFourdiacMcpServer(api: FourdiacApiClient = new FourdiacApiClient()): McpServer {
    const server = new McpServer({
        name: "4diac-web-ide-mcp",
        version: "1.0.0",
    });

    // ========================================================================
    // RESOURCES
    // ========================================================================

    server.registerResource(
        "block-catalog",
        "4diac://catalog/blocks",
        {
            title: "Catálogo de Function Blocks IEC 61499",
            description:
                "Definição canônica de todos os Function Blocks suportados pelo runtime ESP32 do 4diac Web IDE.",
            mimeType: "application/json",
        },
        async (uri) => ({
            contents: [
                {
                    uri: uri.href,
                    mimeType: "application/json",
                    text: JSON.stringify(BLOCK_SCHEMA, null, 2),
                },
            ],
        })
    );

    server.registerResource(
        "iec61499-modeling-guide",
        "4diac://guide/iec61499-modeling",
        {
            title: "Guia de Modelagem IEC 61499 no 4diac Web IDE",
            description:
                "Regras de conexões Evento/Dado, uso de Sandbox Lua, variáveis ${NOME} e particionamento multi-ESP32.",
            mimeType: "text/markdown",
        },
        async (uri) => ({
            contents: [
                {
                    uri: uri.href,
                    mimeType: "text/markdown",
                    text: IEC61499_MODELING_GUIDE,
                },
            ],
        })
    );

    // ========================================================================
    // PROMPT
    // ========================================================================

    server.registerPrompt(
        "design_iec61499_mesh",
        {
            title: "Projetar Malha de Controle IEC 61499",
            description:
                "Orienta a IA a consultar o catálogo, inspecionar controladores disponíveis e desenhar uma malha IEC 61499 validada no canvas ao vivo.",
            argsSchema: {
                goal: z.string().describe("Objetivo da malha de controle a ser modelada."),
                projectId: z
                    .string()
                    .optional()
                    .describe("ID de projeto existente para editar (opcional)."),
            },
        },
        async ({ goal, projectId }) => ({
            messages: [
                {
                    role: "user",
                    content: {
                        type: "text",
                        text: [
                            `Projete e implemente uma malha de controle IEC 61499 no 4diac Web IDE para o seguinte objetivo:`,
                            `Objetivo: ${goal}`,
                            projectId
                                ? `Projeto alvo: ${projectId} (leia primeiro com 'get_project').`
                                : `Crie um novo projeto ou peça para construir diretamente com 'build_mesh'.`,
                            "",
                            "Passos obrigatórios:",
                            "1. Consulte 'list_block_catalog' para conferir os nomes exatos dos blocos, portas e parâmetros.",
                            "2. Consulte 'list_devices' para verificar se há controladores ESP32 disponíveis para mapear 'targetIp'.",
                            "3. Modele a malha garantindo que todo bloco consumidor receba disparo de EVENTO além dos DADOS.",
                            "4. Em blocos 'Sandbox', ajuste 'num_in' e 'num_out' e forneça 'luaScript' limpo com `function tick(...)`.",
                            "5. Monte a malha com 'build_mesh' (com autoLayout=true) e confira 'validate_project' com valid=true.",
                            "6. Ao final, informe a URL do editor ('editorUrl') para o usuário acompanhar ou fazer deploy.",
                        ].join("\n"),
                    },
                },
            ],
        })
    );

    // ========================================================================
    // TOOLS (17)
    // ========================================================================

    server.registerTool(
        "authenticate",
        {
            title: "Autenticar no 4diac Web IDE",
            description:
                "Faz login no backend @4diac/api com username e password de um operador cadastrado para liberar acesso às malhas e dispositivos.",
            inputSchema: {
                username: z.string().min(1).describe("Nome de usuário do operador."),
                password: z.string().min(1).describe("Senha do operador."),
            },
        },
        async ({ username, password }) =>
            runTool(async () => {
                const session = await api.login(username, password);
                return {
                    authenticated: true,
                    username: session.username,
                    apiUrl: api.apiUrl,
                    webUrl: api.webUrl,
                };
            })
    );

    server.registerTool(
        "list_block_catalog",
        {
            title: "Listar Catálogo de Blocos IEC 61499",
            description:
                "Retorna os Function Blocks IEC 61499 suportados, suas portas de evento/dado, parâmetros de configuração e valores padrão.",
            inputSchema: {
                category: z
                    .string()
                    .optional()
                    .describe("Filtro opcional por categoria (ex.: Timers, Eventos, IO, Math, Debug, Redes)."),
                blockType: z
                    .string()
                    .optional()
                    .describe("Filtro opcional por tipo exato de bloco (ex.: Sandbox, ECycle)."),
            },
        },
        async ({ category, blockType }) =>
            runTool(async () => {
                const entries = Object.entries(BLOCK_SCHEMA)
                    .filter(([name, schema]) => {
                        if (blockType && name !== blockType) return false;
                        if (
                            category &&
                            schema.category.toLowerCase() !== category.trim().toLowerCase()
                        ) {
                            return false;
                        }
                        return true;
                    })
                    .map(([name, schema]) => ({
                        blockType: name,
                        ...schema,
                    }));

                return {
                    count: entries.length,
                    categories: Array.from(
                        new Set(Object.values(BLOCK_SCHEMA).map((s) => s.category))
                    ),
                    blocks: entries,
                    defaultLuaScript: DEFAULT_LUA_SCRIPT,
                };
            })
    );

    server.registerTool(
        "list_devices",
        {
            title: "Listar Controladores ESP32 na Rede",
            description:
                "Consulta controladores ESP32 descobertos via mDNS/Bonjour na LAN para obter seus endereços IPv4 (targetIp).",
            inputSchema: {},
        },
        async () =>
            runTool(async () => {
                const devices = await api.listDevices();
                return { count: devices.length, devices };
            })
    );

    server.registerTool(
        "list_projects",
        {
            title: "Listar Malhas do Operador",
            description:
                "Lista todos os projetos de malhas IEC 61499 pertencentes ao operador autenticado.",
            inputSchema: {},
        },
        async () =>
            runTool(async () => {
                const projects = await api.listProjects();
                return {
                    count: projects.length,
                    projects: projects.map((p) => ({
                        id: p.id,
                        name: p.name,
                        updatedAt: p.updatedAt,
                        nodeCount: p.flowData?.nodes?.length ?? 0,
                        edgeCount: p.flowData?.edges?.length ?? 0,
                        editorUrl: api.getMeshEditorUrl(p.id),
                    })),
                };
            })
    );

    server.registerTool(
        "get_project",
        {
            title: "Inspecionar Malha",
            description:
                "Carrega um projeto de malha completo pelo ID, decodificando scripts Lua e executando validação.",
            inputSchema: {
                projectId: z.string().min(1).describe("Identificador do projeto."),
            },
        },
        async ({ projectId }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                return formatProjectForAgent(project, api.getMeshEditorUrl(project.id));
            })
    );

    server.registerTool(
        "create_project",
        {
            title: "Criar Projeto de Malha",
            description:
                "Cria um novo projeto de malha IEC 61499 vazio (ou com nome definido) e retorna o ID e o link do editor.",
            inputSchema: {
                name: z.string().min(1).describe("Nome amigável do projeto."),
                projectId: z
                    .string()
                    .optional()
                    .describe("ID opcional customizado; se omitido, gera automaticamente."),
            },
        },
        async ({ name, projectId }) =>
            runTool(async () => {
                const user = await api.ensureAuthenticated();
                const id = projectId?.trim() || `mesh_${user}_${Date.now()}`;
                const existing = await api.getProject(id);
                if (existing) {
                    throw new Error(`Já existe um projeto com ID '${id}'.`);
                }
                const payload: IProjectPayload = {
                    id,
                    userId: user,
                    name: name.trim(),
                    flowData: { nodes: [], edges: [] },
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(payload);
                return formatProjectForAgent(payload, api.getMeshEditorUrl(id));
            })
    );

    server.registerTool(
        "build_mesh",
        {
            title: "Construir Malha IEC 61499 Completa",
            description:
                "Cria ou substitui uma malha IEC 61499 inteira (blocos, scripts Lua, conexões Evento/Dado, tabelas de variáveis e anotações), aplica auto-layout, valida e salva atualizando o canvas ao vivo.",
            inputSchema: {
                projectId: z
                    .string()
                    .optional()
                    .describe("ID do projeto (cria novo se omitido ou ainda não existir)."),
                name: z.string().min(1).describe("Nome do projeto da malha."),
                blocks: z
                    .array(
                        z.object({
                            id: z
                                .string()
                                .min(1)
                                .describe("ID único do bloco (ex.: timer_1, adc_1, pid_lua)."),
                            blockType: z
                                .string()
                                .min(1)
                                .describe("Tipo do bloco em BLOCK_SCHEMA (ex.: ECycle, Sandbox)."),
                            label: z.string().optional().describe("Rótulo exibido no cabeçalho."),
                            targetIp: z
                                .string()
                                .optional()
                                .describe("IPv4 do controlador ESP32 alvo (opcional)."),
                            config: z
                                .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
                                .optional()
                                .describe("Parâmetros de configuração do bloco."),
                            luaScript: z
                                .string()
                                .optional()
                                .describe("Código Lua em texto puro (apenas para blocos Sandbox)."),
                            position: z
                                .object({ x: z.number(), y: z.number() })
                                .optional()
                                .describe("Posição manual (ignorada quando autoLayout=true)."),
                        })
                    )
                    .describe("Lista de Function Blocks da malha."),
                connections: z
                    .array(
                        z.object({
                            id: z.string().optional(),
                            source: z.string().min(1).describe("ID do bloco de origem."),
                            sourcePort: z
                                .string()
                                .min(1)
                                .describe("Porta de saída (ex.: EO, CNF, DATA_OUT, OUT_0)."),
                            target: z.string().min(1).describe("ID do bloco de destino."),
                            targetPort: z
                                .string()
                                .min(1)
                                .describe("Porta de entrada (ex.: REQ, EI, IN_0, DUTY_CYCLE)."),
                        })
                    )
                    .default([])
                    .describe("Lista de conexões entre portas compatíveis (Evento↔Evento ou Dado↔Dado)."),
                variableTables: z
                    .array(
                        z.object({
                            id: z.string().optional(),
                            title: z.string().optional(),
                            entries: z.array(
                                z.object({
                                    name: z.string().min(1),
                                    value: z.string(),
                                    comment: z.string().optional(),
                                })
                            ),
                        })
                    )
                    .optional()
                    .describe("Tabelas opcionais de variáveis ${NOME}."),
                notes: z
                    .array(
                        z.object({
                            id: z.string().optional(),
                            title: z.string().optional(),
                            text: z.string(),
                            tone: z.enum(["neutral", "blue", "amber", "emerald"]).optional(),
                            fontSize: z.enum(["sm", "md", "lg"]).optional(),
                        })
                    )
                    .optional()
                    .describe("Anotações organizacionais opcionais no canvas."),
                autoLayout: z
                    .boolean()
                    .default(true)
                    .describe("Calcula automaticamente coordenadas limpas da esquerda para a direita."),
            },
        },
        async ({ projectId, name, blocks, connections, variableTables, notes, autoLayout }) =>
            runTool(async () => {
                const user = await api.ensureAuthenticated();
                const id = projectId?.trim() || `mesh_${user}_${Date.now()}`;
                const usedIds = new Set<string>();
                const builtNodes: FlowNode[] = [];

                for (const table of variableTables || []) {
                    const tableNode = buildVariableTableNode(table, usedIds);
                    usedIds.add(tableNode.id);
                    builtNodes.push(tableNode);
                }

                for (const note of notes || []) {
                    const noteNode = buildTextNoteNode(note, usedIds);
                    usedIds.add(noteNode.id);
                    builtNodes.push(noteNode);
                }

                for (const block of blocks) {
                    if (usedIds.has(block.id.trim())) {
                        throw new Error(`ID de nó duplicado em 'build_mesh': '${block.id}'.`);
                    }
                    const fbNode = buildFunctionBlockNode(block, usedIds);
                    usedIds.add(fbNode.id);
                    builtNodes.push(fbNode);
                }

                const nodeMap = new Map(builtNodes.map((n) => [n.id, n]));
                const builtEdges: FlowEdge[] = [];
                for (const conn of connections || []) {
                    const sourceNode = nodeMap.get(conn.source);
                    const targetNode = nodeMap.get(conn.target);
                    if (!sourceNode) {
                        throw new Error(
                            `Conexão inválida: bloco de origem '${conn.source}' não existe em 'blocks'.`
                        );
                    }
                    if (!targetNode) {
                        throw new Error(
                            `Conexão inválida: bloco de destino '${conn.target}' não existe em 'blocks'.`
                        );
                    }
                    const { edge } = buildValidatedEdge({
                        id: conn.id,
                        sourceNode,
                        targetNode,
                        sourcePort: conn.sourcePort,
                        targetPort: conn.targetPort,
                    });
                    builtEdges.push(edge);
                }

                const laidOut = autoLayout
                    ? autoLayoutFlowData(builtNodes, builtEdges)
                    : { nodes: builtNodes, edges: builtEdges };

                const project: IProjectPayload = {
                    id,
                    userId: user,
                    name: name.trim(),
                    flowData: laidOut,
                    updatedAt: new Date().toISOString(),
                };

                const validation = validateProjectMesh(project);
                if (!validation.valid) {
                    throw new Error(
                        `Validação da malha falhou:\n- ${validation.errors.join("\n- ")}`
                    );
                }

                await api.saveProject(project);
                return formatProjectForAgent(project, api.getMeshEditorUrl(id));
            })
    );

    server.registerTool(
        "add_block",
        {
            title: "Adicionar Function Block",
            description:
                "Adiciona um novo Function Block IEC 61499 a uma malha existente e salva para atualizar o canvas ao vivo.",
            inputSchema: {
                projectId: z.string().min(1).describe("ID do projeto."),
                blockType: z.string().min(1).describe("Tipo do bloco no BLOCK_SCHEMA."),
                id: z.string().optional().describe("ID único opcional do bloco."),
                label: z.string().optional().describe("Rótulo do bloco."),
                targetIp: z.string().optional().describe("IPv4 do ESP32 alvo."),
                config: z
                    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
                    .optional(),
                luaScript: z.string().optional().describe("Script Lua (apenas Sandbox)."),
                position: z.object({ x: z.number(), y: z.number() }).optional(),
                autoLayout: z.boolean().default(false),
            },
        },
        async ({
            projectId,
            blockType,
            id,
            label,
            targetIp,
            config,
            luaScript,
            position,
            autoLayout,
        }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const nodes = [...(project.flowData?.nodes || [])];
                const edges = [...(project.flowData?.edges || [])];
                const existingIds = new Set(nodes.map((n) => n.id));

                if (id && existingIds.has(id.trim())) {
                    throw new Error(`Já existe um nó com ID '${id}' no projeto '${projectId}'.`);
                }

                const fbCount = nodes.filter((n) => !isVirtualNode(n)).length;
                const fallbackPos = position || {
                    x: 120 + (fbCount % 4) * 320,
                    y: 120 + Math.floor(fbCount / 4) * 220,
                };

                const newNode = buildFunctionBlockNode(
                    {
                        id,
                        blockType,
                        label,
                        targetIp,
                        config,
                        luaScript,
                        position: fallbackPos,
                    },
                    existingIds
                );

                const nextNodes = [...nodes, newNode];
                const flowData = autoLayout
                    ? autoLayoutFlowData(nextNodes, edges)
                    : { nodes: nextNodes, edges };

                const updated: IProjectPayload = {
                    ...project,
                    flowData,
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(updated);

                return {
                    addedNodeId: newNode.id,
                    project: formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id)),
                };
            })
    );

    server.registerTool(
        "update_block",
        {
            title: "Atualizar Function Block",
            description:
                "Atualiza label, targetIp, parâmetros de config, script Lua ou posição de um Function Block existente.",
            inputSchema: {
                projectId: z.string().min(1),
                nodeId: z.string().min(1),
                label: z.string().optional(),
                targetIp: z.string().nullable().optional(),
                config: z
                    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
                    .optional(),
                luaScript: z.string().optional(),
                position: z.object({ x: z.number(), y: z.number() }).optional(),
            },
        },
        async ({ projectId, nodeId, label, targetIp, config, luaScript, position }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const nodes = [...(project.flowData?.nodes || [])];
                const idx = nodes.findIndex((n) => n.id === nodeId);
                if (idx === -1) {
                    throw new Error(`Nó '${nodeId}' não encontrado no projeto '${projectId}'.`);
                }

                const target = nodes[idx];
                if (isVirtualNode(target)) {
                    throw new Error(
                        `O nó '${nodeId}' é organizacional (${target.type}), não um Function Block.`
                    );
                }

                const currentData = target.data as IFunctionBlockData;
                const nextConfig: Record<string, string | number | boolean> = {
                    ...(currentData.config || {}),
                    ...(config || {}),
                };

                if (luaScript !== undefined) {
                    if (currentData.blockType !== "Sandbox") {
                        throw new Error(
                            `Apenas blocos 'Sandbox' aceitam 'luaScript' (bloco atual: ${currentData.blockType}).`
                        );
                    }
                    assertValidLuaScript(luaScript, label || currentData.label);
                    nextConfig.script_b64 = encodeUtf8Base64(luaScript);
                } else if (
                    currentData.blockType === "Sandbox" &&
                    typeof nextConfig.script_b64 === "string"
                ) {
                    assertValidLuaScript(
                        decodeUtf8Base64(nextConfig.script_b64),
                        label || currentData.label
                    );
                }

                const nextData: IFunctionBlockData = {
                    ...currentData,
                    label: label !== undefined ? label.trim() : currentData.label,
                    config: nextConfig,
                };

                if (targetIp === null) {
                    delete nextData.targetIp;
                } else if (targetIp !== undefined) {
                    const cleanIp = targetIp.trim();
                    if (cleanIp) {
                        nextData.targetIp = cleanIp;
                    } else {
                        delete nextData.targetIp;
                    }
                }

                nodes[idx] = {
                    ...target,
                    position: position || target.position,
                    data: nextData,
                };

                const updated: IProjectPayload = {
                    ...project,
                    flowData: {
                        nodes,
                        edges: project.flowData?.edges || [],
                    },
                    updatedAt: new Date().toISOString(),
                };

                await api.saveProject(updated);
                return formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id));
            })
    );

    server.registerTool(
        "remove_node",
        {
            title: "Remover Nó da Malha",
            description:
                "Remove um Function Block, anotação ou tabela de variáveis do projeto e limpa suas conexões.",
            inputSchema: {
                projectId: z.string().min(1),
                nodeId: z.string().min(1),
            },
        },
        async ({ projectId, nodeId }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const nodes = project.flowData?.nodes || [];
                if (!nodes.some((n) => n.id === nodeId)) {
                    throw new Error(`Nó '${nodeId}' não encontrado no projeto '${projectId}'.`);
                }

                const nextNodes = nodes.filter((n) => n.id !== nodeId);
                const nextEdges = (project.flowData?.edges || []).filter(
                    (e) => e.source !== nodeId && e.target !== nodeId
                );

                const updated: IProjectPayload = {
                    ...project,
                    flowData: { nodes: nextNodes, edges: nextEdges },
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(updated);

                return formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id));
            })
    );

    server.registerTool(
        "connect_blocks",
        {
            title: "Conectar Portas de Blocos",
            description:
                "Cria um fio smartWire entre uma porta de saída e uma porta de entrada compatíveis (Evento↔Evento ou Dado↔Dado).",
            inputSchema: {
                projectId: z.string().min(1),
                source: z.string().min(1).describe("ID do bloco de origem."),
                sourcePort: z.string().min(1).describe("Nome da porta de saída (ex.: EO, DATA_OUT)."),
                target: z.string().min(1).describe("ID do bloco de destino."),
                targetPort: z.string().min(1).describe("Nome da porta de entrada (ex.: REQ, IN_0)."),
                edgeId: z.string().optional(),
            },
        },
        async ({ projectId, source, sourcePort, target, targetPort, edgeId }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const nodes = project.flowData?.nodes || [];
                const edges = [...(project.flowData?.edges || [])];

                const sourceNode = nodes.find((n) => n.id === source);
                const targetNode = nodes.find((n) => n.id === target);
                if (!sourceNode) {
                    throw new Error(`Bloco de origem '${source}' não encontrado no projeto.`);
                }
                if (!targetNode) {
                    throw new Error(`Bloco de destino '${target}' não encontrado no projeto.`);
                }

                const { edge } = buildValidatedEdge({
                    id: edgeId,
                    sourceNode,
                    targetNode,
                    sourcePort,
                    targetPort,
                });

                const duplicate = edges.some(
                    (e) =>
                        e.source === edge.source &&
                        e.target === edge.target &&
                        e.sourceHandle === edge.sourceHandle &&
                        e.targetHandle === edge.targetHandle
                );
                if (duplicate) {
                    throw new Error(
                        `Já existe uma conexão de '${edge.source}.${edge.sourceHandle}' para '${edge.target}.${edge.targetHandle}'.`
                    );
                }

                edges.push(edge);
                const updated: IProjectPayload = {
                    ...project,
                    flowData: { nodes, edges },
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(updated);

                return {
                    createdEdge: edge,
                    project: formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id)),
                };
            })
    );

    server.registerTool(
        "disconnect_blocks",
        {
            title: "Remover Conexão da Malha",
            description:
                "Remove uma conexão pelo 'edgeId' ou pelo par origem/destino (source, sourcePort, target, targetPort).",
            inputSchema: {
                projectId: z.string().min(1),
                edgeId: z.string().optional(),
                source: z.string().optional(),
                sourcePort: z.string().optional(),
                target: z.string().optional(),
                targetPort: z.string().optional(),
            },
        },
        async ({ projectId, edgeId, source, sourcePort, target, targetPort }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const edges = project.flowData?.edges || [];

                const norm = (p?: string) =>
                    p ? p.trim().replace(/^(EV_OUT_|DT_OUT_|EV_IN_|DT_IN_)/, "") : undefined;

                const nextEdges = edges.filter((e) => {
                    if (edgeId && e.id === edgeId) return false;
                    if (source && target && e.source === source && e.target === target) {
                        const matchSrc =
                            !sourcePort || norm(String(e.sourceHandle || "")) === norm(sourcePort);
                        const matchDst =
                            !targetPort || norm(String(e.targetHandle || "")) === norm(targetPort);
                        if (matchSrc && matchDst) return false;
                    }
                    return true;
                });

                if (nextEdges.length === edges.length) {
                    throw new Error("Nenhuma conexão correspondente encontrada para remoção.");
                }

                const updated: IProjectPayload = {
                    ...project,
                    flowData: {
                        nodes: project.flowData?.nodes || [],
                        edges: nextEdges,
                    },
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(updated);

                return formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id));
            })
    );

    server.registerTool(
        "add_note",
        {
            title: "Adicionar Anotação no Canvas",
            description:
                "Adiciona um card de anotação explicativa ('canvasText') ao diagrama de malha.",
            inputSchema: {
                projectId: z.string().min(1),
                title: z.string().optional(),
                text: z.string(),
                tone: z.enum(["neutral", "blue", "amber", "emerald"]).optional(),
                fontSize: z.enum(["sm", "md", "lg"]).optional(),
                position: z.object({ x: z.number(), y: z.number() }).optional(),
            },
        },
        async ({ projectId, title, text, tone, fontSize, position }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const nodes = [...(project.flowData?.nodes || [])];
                const existingIds = new Set(nodes.map((n) => n.id));
                const noteCount = nodes.filter(
                    (n) => n.type === CANVAS_NODE_TYPES.TEXT_NOTE
                ).length;

                const noteNode = buildTextNoteNode(
                    {
                        title,
                        text,
                        tone,
                        fontSize,
                        position: position || { x: 80 + noteCount * 320, y: 48 },
                    },
                    existingIds
                );

                const updated: IProjectPayload = {
                    ...project,
                    flowData: {
                        nodes: [...nodes, noteNode],
                        edges: project.flowData?.edges || [],
                    },
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(updated);

                return formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id));
            })
    );

    server.registerTool(
        "upsert_variable_table",
        {
            title: "Criar ou Atualizar Tabela de Variáveis",
            description:
                "Cria uma nova tabela de variáveis ('variableTable') ou atualiza uma existente com entradas ${NOME} = valor.",
            inputSchema: {
                projectId: z.string().min(1),
                tableId: z
                    .string()
                    .optional()
                    .describe("ID da tabela existente (se omitido, cria ou atualiza a primeira)."),
                title: z.string().optional(),
                entries: z.array(
                    z.object({
                        name: z.string().min(1),
                        value: z.string(),
                        comment: z.string().optional(),
                    })
                ),
            },
        },
        async ({ projectId, tableId, title, entries }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const nodes = [...(project.flowData?.nodes || [])];
                const existingIds = new Set(nodes.map((n) => n.id));

                const targetIdx = tableId
                    ? nodes.findIndex(
                          (n) =>
                              n.id === tableId &&
                              n.type === CANVAS_NODE_TYPES.VARIABLE_TABLE
                      )
                    : nodes.findIndex((n) => n.type === CANVAS_NODE_TYPES.VARIABLE_TABLE);

                if (targetIdx >= 0) {
                    const current = nodes[targetIdx];
                    const currentData = (current.data || {}) as Partial<IVariableTableData>;
                    const built = buildVariableTableNode(
                        {
                            id: current.id,
                            title: title ?? currentData.title,
                            entries,
                            position: current.position,
                        },
                        existingIds
                    );
                    nodes[targetIdx] = built;
                } else {
                    const built = buildVariableTableNode(
                        { id: tableId, title, entries },
                        existingIds
                    );
                    nodes.push(built);
                }

                const updated: IProjectPayload = {
                    ...project,
                    flowData: {
                        nodes,
                        edges: project.flowData?.edges || [],
                    },
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(updated);

                return formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id));
            })
    );

    server.registerTool(
        "auto_layout_project",
        {
            title: "Organizar Layout da Malha",
            description:
                "Reorganiza automaticamente todos os blocos, tabelas e anotações do projeto no canvas sem sobreposição.",
            inputSchema: {
                projectId: z.string().min(1),
            },
        },
        async ({ projectId }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                const laidOut = autoLayoutFlowData(
                    project.flowData?.nodes || [],
                    project.flowData?.edges || []
                );
                const updated: IProjectPayload = {
                    ...project,
                    flowData: laidOut,
                    updatedAt: new Date().toISOString(),
                };
                await api.saveProject(updated);

                return formatProjectForAgent(updated, api.getMeshEditorUrl(updated.id));
            })
    );

    server.registerTool(
        "validate_project",
        {
            title: "Validar Malha IEC 61499",
            description:
                "Verifica schema Zod, existência de portas, compatibilidade Evento/Dado, sintaxe AST Lua em blocos Sandbox e referências ${VAR}.",
            inputSchema: {
                projectId: z.string().min(1),
            },
        },
        async ({ projectId }) =>
            runTool(async () => {
                const project = await loadOwnedProject(api, projectId);
                return {
                    projectId: project.id,
                    name: project.name,
                    editorUrl: api.getMeshEditorUrl(project.id),
                    ...validateProjectMesh(project),
                };
            })
    );

    server.registerTool(
        "delete_project",
        {
            title: "Excluir Projeto de Malha",
            description: "Remove permanentemente um projeto de malha pelo ID.",
            inputSchema: {
                projectId: z.string().min(1),
            },
        },
        async ({ projectId }) =>
            runTool(async () => {
                await api.deleteProject(projectId);
                return { status: "ok", deletedProjectId: projectId };
            })
    );

    return server;
}
