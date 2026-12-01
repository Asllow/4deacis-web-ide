/**
 * @module @4diac/api/shared/openapi/registry
 * @description Geração dinâmica de contratos de API Vivos (OpenAPI 3.1.0 + Scalar UI)
 * sincronizados diretamente com os schemas Zod do pacote `@4diac/shared`.
 */

import { z } from "zod";
import {
    AuthRequestSchema,
    AuthResponseSchema,
    ProjectPayloadSchema,
    DiscoveredDeviceSchema,
    ProvisionDeviceRequestSchema,
    DeployMeshRequestSchema,
    TelemetryChannelSchema,
    TelemetryPointSchema,
    IngestTelemetryRequestSchema,
    UpdateChannelPersistenceSchema,
    NetworkPortRequestSchema,
    ModbusReadRequestSchema,
    SendTelemetryCommandRequestSchema,
    DashboardPayloadSchema,
} from "@4diac/shared";

/**
 * Converte um schema Zod em um objeto JSON Schema compatível com OpenAPI 3.1.
 *
 * @param schema - Instância de `z.ZodType` definida em `@4diac/shared`.
 * @returns Representação JSON Schema gerada em tempo de execução.
 */
function toOpenApiSchema(schema: z.ZodType): Record<string, unknown> {
    try {
        const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
        const { $schema: _unused, ...rest } = jsonSchema;
        return rest;
    } catch {
        return { type: "object" };
    }
}

/**
 * Gera a especificação completa OpenAPI 3.1.0 para todos os módulos do `apps/api`.
 *
 * @returns Documento OpenAPI 3.1.0 estruturado e sincronizado com `@4diac/shared`.
 */
export function buildOpenApiDocument(): Record<string, unknown> {
    return {
        openapi: "3.1.0",
        info: {
            title: "4diac Web IDE — Industrial Control & SCADA API",
            version: "1.0.0",
            description:
                "Especificação OpenAPI viva gerada automaticamente a partir dos schemas Zod centralizados em `@4diac/shared`. Abrange os contextos de Autenticação, Engenharia de Malhas IEC 61499, Descoberta/Deploy em Controladores ESP32, Broker Dinâmico de Telemetria (HTTP/UDP/MQTT/Modbus) e Supervisório SCADA.",
        },
        servers: [
            {
                url: "/",
                description: "Servidor Principal / Proxy Next.js",
            },
            {
                url: "http://localhost:3333",
                description: "Servidor Standalone @4diac/api",
            },
        ],
        tags: [
            { name: "Auth", description: "Autenticação e registro de operadores industriais" },
            { name: "Projects", description: "Gestão de malhas de controle distribuído IEC 61499" },
            {
                name: "Devices",
                description: "Descoberta mDNS, provisionamento de hostname e deploy OTA/HTTP para ESP32",
            },
            {
                name: "Telemetry",
                description: "Broker Dinâmico de Telemetria e adaptadores UDP, MQTT e Modbus/TCP",
            },
            { name: "Dashboards", description: "Painéis supervisórios IHM/SCADA (ISA-101)" },
        ],
        components: {
            schemas: {
                AuthRequest: toOpenApiSchema(AuthRequestSchema),
                AuthResponse: toOpenApiSchema(AuthResponseSchema),
                ProjectPayload: toOpenApiSchema(ProjectPayloadSchema),
                DiscoveredDevice: toOpenApiSchema(DiscoveredDeviceSchema),
                ProvisionDeviceRequest: toOpenApiSchema(ProvisionDeviceRequestSchema),
                DeployMeshRequest: toOpenApiSchema(DeployMeshRequestSchema),
                TelemetryChannel: toOpenApiSchema(TelemetryChannelSchema),
                TelemetryPoint: toOpenApiSchema(TelemetryPointSchema),
                IngestTelemetryRequest: toOpenApiSchema(IngestTelemetryRequestSchema),
                UpdateChannelPersistence: toOpenApiSchema(UpdateChannelPersistenceSchema),
                NetworkPortRequest: toOpenApiSchema(NetworkPortRequestSchema),
                ModbusReadRequest: toOpenApiSchema(ModbusReadRequestSchema),
                SendTelemetryCommandRequest: toOpenApiSchema(SendTelemetryCommandRequestSchema),
                DashboardPayload: toOpenApiSchema(DashboardPayloadSchema),
            },
        },
        paths: {
            "/api/auth": {
                post: {
                    tags: ["Auth"],
                    summary: "Autentica ou registra um operador",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/AuthRequest" },
                            },
                        },
                    },
                    responses: {
                        "200": {
                            description: "Operador autenticado ou registrado com sucesso",
                            content: {
                                "application/json": {
                                    schema: { $ref: "#/components/schemas/AuthResponse" },
                                },
                            },
                        },
                        "400": { description: "Credenciais ausentes ou senha curta" },
                        "401": { description: "Usuário não encontrado ou senha incorreta" },
                        "409": { description: "Nome de usuário já registrado" },
                    },
                },
            },
            "/api/projects": {
                get: {
                    tags: ["Projects"],
                    summary: "Lista projetos por usuário ou busca projeto por ID",
                    parameters: [
                        { name: "id", in: "query", required: false, schema: { type: "string" } },
                        { name: "userId", in: "query", required: false, schema: { type: "string" } },
                    ],
                    responses: {
                        "200": { description: "Projeto(s) retornado(s) com sucesso" },
                        "400": { description: "Parâmetros ausentes" },
                    },
                },
                post: {
                    tags: ["Projects"],
                    summary: "Cria ou atualiza (upsert) uma malha de controle IEC 61499",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/ProjectPayload" },
                            },
                        },
                    },
                    responses: {
                        "200": { description: "Projeto salvo com sucesso" },
                    },
                },
                delete: {
                    tags: ["Projects"],
                    summary: "Remove permanentemente uma malha de controle pelo ID",
                    parameters: [
                        { name: "id", in: "query", required: true, schema: { type: "string" } },
                    ],
                    responses: {
                        "200": { description: "Projeto excluído com sucesso" },
                    },
                },
            },
            "/api/devices": {
                get: {
                    tags: ["Devices"],
                    summary: "Executa varredura mDNS (Bonjour) por controladores ESP32 na rede local",
                    responses: {
                        "200": {
                            description: "Lista de controladores descobertos e reconciliados",
                        },
                    },
                },
            },
            "/api/provision": {
                post: {
                    tags: ["Devices"],
                    summary: "Provisiona o identificador (hostname) de um controlador ESP32",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/ProvisionDeviceRequest" },
                            },
                        },
                    },
                    responses: {
                        "200": { description: "Provisionamento aceito pelo ESP32" },
                        "502": { description: "Falha de comunicação com o controlador" },
                        "504": { description: "Timeout ao contatar o controlador" },
                    },
                },
            },
            "/api/deploy": {
                post: {
                    tags: ["Devices"],
                    summary: "Transmite a partição da malha de controle compilada para um ESP32",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/DeployMeshRequest" },
                            },
                        },
                    },
                    responses: {
                        "200": { description: "Topologia instanciada no runtime ESP32" },
                        "502": { description: "Erro de rede ao contatar o ESP32" },
                        "504": { description: "Timeout de 10s excedido" },
                    },
                },
            },
            "/api/telemetry": {
                get: {
                    tags: ["Telemetry"],
                    summary: "Consulta canais ativos de telemetria ou série temporal histórica",
                    parameters: [
                        { name: "address", in: "query", required: false, schema: { type: "string" } },
                        { name: "history", in: "query", required: false, schema: { type: "boolean" } },
                        { name: "all", in: "query", required: false, schema: { type: "boolean" } },
                        { name: "limit", in: "query", required: false, schema: { type: "integer" } },
                    ],
                    responses: {
                        "200": { description: "Canais ou histórico retornados" },
                    },
                },
                post: {
                    tags: ["Telemetry"],
                    summary: "Ingere um pacote de telemetria no Broker Dinâmico",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/IngestTelemetryRequest" },
                            },
                        },
                    },
                    responses: {
                        "200": { description: "Amostra processada e canal atualizado" },
                    },
                },
                patch: {
                    tags: ["Telemetry"],
                    summary: "Ativa ou desativa a gravação de histórico em banco para um canal",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/UpdateChannelPersistence" },
                            },
                        },
                    },
                    responses: {
                        "200": { description: "Configuração de persistência atualizada" },
                    },
                },
            },
            "/api/telemetry/udp": {
                get: {
                    tags: ["Telemetry"],
                    summary: "Lista portas UDP atualmente abertas pelo daemon receptor",
                    responses: { "200": { description: "Lista de portas UDP ativas" } },
                },
                post: {
                    tags: ["Telemetry"],
                    summary: "Abre um socket receptor UDP em uma porta específica",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/NetworkPortRequest" },
                            },
                        },
                    },
                    responses: { "200": { description: "Socket UDP vinculado com sucesso" } },
                },
                delete: {
                    tags: ["Telemetry"],
                    summary: "Encerra um socket receptor UDP",
                    parameters: [
                        { name: "port", in: "query", required: true, schema: { type: "integer" } },
                    ],
                    responses: { "200": { description: "Porta UDP encerrada" } },
                },
            },
            "/api/telemetry/mqtt": {
                get: {
                    tags: ["Telemetry"],
                    summary: "Obtém a porta ativa do broker MQTT v3.1.1 embarcado",
                    responses: { "200": { description: "Status da porta TCP MQTT" } },
                },
                post: {
                    tags: ["Telemetry"],
                    summary: "Inicia o broker MQTT v3.1.1 embarcado via TCP nativo",
                    requestBody: {
                        required: false,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/NetworkPortRequest" },
                            },
                        },
                    },
                    responses: { "200": { description: "Broker MQTT iniciado" } },
                },
                delete: {
                    tags: ["Telemetry"],
                    summary: "Encerra o broker MQTT embarcado",
                    responses: { "200": { description: "Broker MQTT encerrado" } },
                },
            },
            "/api/telemetry/modbus": {
                post: {
                    tags: ["Telemetry"],
                    summary: "Lê registradores Holding (FC 0x03) via Modbus/TCP e injeta no Broker",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/ModbusReadRequest" },
                            },
                        },
                    },
                    responses: {
                        "200": { description: "Registradores lidos e canal atualizado" },
                        "502": { description: "Exceção ou timeout Modbus/TCP" },
                    },
                },
            },
            "/api/telemetry/command": {
                post: {
                    tags: ["Telemetry"],
                    summary:
                        "Envia comando/setpoint via protocolo configurável (UDP, Modbus/TCP, MQTT, Siemens S7 ou Interno)",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: {
                                    $ref: "#/components/schemas/SendTelemetryCommandRequest",
                                },
                            },
                        },
                    },
                    responses: {
                        "200": { description: "Comando despachado com sucesso" },
                        "400": { description: "Payload inválido ou bloqueio Anti-SSRF" },
                        "502": { description: "Falha ou timeout no controlador de destino" },
                    },
                },
            },
            "/api/dashboards": {
                get: {
                    tags: ["Dashboards"],
                    summary: "Lista painéis supervisórios por usuário ou busca painel por ID",
                    parameters: [
                        { name: "id", in: "query", required: false, schema: { type: "string" } },
                        { name: "userId", in: "query", required: false, schema: { type: "string" } },
                    ],
                    responses: { "200": { description: "Painel(is) retornado(s)" } },
                },
                post: {
                    tags: ["Dashboards"],
                    summary: "Salva ou atualiza um painel supervisório SCADA",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { $ref: "#/components/schemas/DashboardPayload" },
                            },
                        },
                    },
                    responses: { "200": { description: "Painel salvo com sucesso" } },
                },
                delete: {
                    tags: ["Dashboards"],
                    summary: "Remove permanentemente um painel supervisório pelo ID",
                    parameters: [
                        { name: "id", in: "query", required: true, schema: { type: "string" } },
                    ],
                    responses: { "200": { description: "Painel excluído com sucesso" } },
                },
            },
        },
    };
}

/**
 * Renderiza a página HTML interativa do Scalar API Reference apontando para `/api/openapi.json`.
 *
 * @returns String HTML completa da documentação viva da API.
 */
export function renderScalarApiDocsHtml(): string {
    return `<!doctype html>
<html lang="pt-BR">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>4diac Web IDE — API Reference (OpenAPI 3.1)</title>
</head>
<body>
    <script id="api-reference" data-url="/api/openapi.json"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
</body>
</html>`;
}
