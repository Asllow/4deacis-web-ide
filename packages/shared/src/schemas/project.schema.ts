/**
 * @module @4diac/shared/schemas/project.schema
 * @description Schemas de validação Zod e DTOs para projetos de malhas de controle distribuído IEC 61499.
 */

import { z } from "zod";

/**
 * Identificadores dos tipos de nós suportados no canvas do editor de malhas.
 */
export const CANVAS_NODE_TYPES = {
    FUNCTION_BLOCK: "functionBlock",
    TEXT_NOTE: "canvasText",
    VARIABLE_TABLE: "variableTable",
} as const;

/**
 * Identificadores dos tipos de arestas (fios) suportados no canvas do editor de malhas.
 */
export const CANVAS_EDGE_TYPES = {
    SMART_WIRE: "smartWire",
} as const;

/**
 * Ponto de quebra (waypoint) manual salvo em um fio ortogonal no canvas.
 */
export const WireWaypointSchema = z.object({
    x: z.number(),
    y: z.number(),
});

/**
 * Metadados opcionais persistidos em uma aresta de fio do canvas.
 */
export const WireEdgeDataSchema = z
    .object({
        waypoints: z.array(WireWaypointSchema).optional(),
    })
    .catchall(z.unknown());

/**
 * Paleta de tons visuais para anotações de texto organizacionais no canvas.
 */
export const CanvasTextToneSchema = z.enum(["neutral", "blue", "amber", "emerald"]);

/**
 * Tamanhos tipográficos suportados nas anotações de texto do canvas.
 */
export const CanvasTextFontSizeSchema = z.enum(["sm", "md", "lg"]);

/**
 * Dados internos de um nó virtual de anotação/texto organizacional no canvas.
 */
export const CanvasTextDataSchema = z.object({
    title: z.string().default("Anotação"),
    text: z.string().default(""),
    tone: CanvasTextToneSchema.default("neutral"),
    fontSize: CanvasTextFontSizeSchema.default("sm"),
});

/**
 * Entrada individual de um dicionário/tabela de variáveis de projeto (estilo PLC Tag Table).
 */
export const VariableEntrySchema = z.object({
    id: z.string(),
    name: z.string(),
    value: z.string(),
    comment: z.string().optional(),
});

/**
 * Dados internos de um nó virtual de tabela/dicionário de variáveis no canvas.
 */
export const VariableTableDataSchema = z.object({
    title: z.string().default("Tabela de Variáveis"),
    entries: z.array(VariableEntrySchema).default([]),
});

/**
 * Dados internos armazenados em um nó visual de Function Block no grafo.
 */
export const FunctionBlockDataSchema = z
    .object({
        /** Rótulo identificador da instância do bloco (ex.: `ECycle_120`). */
        label: z.string(),
        /** Tipo do bloco presente em `BLOCK_SCHEMA` (ex.: `ECycle`, `Sandbox`, `PwmOutput`). */
        blockType: z.string(),
        /** Endereço IPv4 do controlador ESP32 onde o bloco está alocado. */
        targetIp: z.string().optional(),
        /** Mapa chave-valor das propriedades configuráveis do bloco. */
        config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
    })
    .catchall(z.unknown());

/**
 * Representação serializável de um nó do grafo React Flow.
 */
export const FlowNodeSchema = z
    .object({
        id: z.string(),
        type: z.string().optional(),
        position: z.object({
            x: z.number(),
            y: z.number(),
        }),
        data: z.record(z.string(), z.unknown()),
    })
    .catchall(z.unknown());

/**
 * Representação serializável de uma aresta (conexão de evento ou dado) do grafo React Flow.
 */
export const FlowEdgeSchema = z
    .object({
        id: z.string(),
        source: z.string(),
        target: z.string(),
        sourceHandle: z.string().nullable().optional(),
        targetHandle: z.string().nullable().optional(),
        type: z.string().optional(),
        style: z.record(z.string(), z.unknown()).optional(),
        data: WireEdgeDataSchema.optional(),
    })
    .catchall(z.unknown());

/**
 * Estrutura de dados do diagrama de malha de controle.
 */
export const FlowDataSchema = z.object({
    nodes: z.array(FlowNodeSchema),
    edges: z.array(FlowEdgeSchema),
});

/**
 * Schema completo de um projeto de malha de controle persistido.
 */
export const ProjectPayloadSchema = z.object({
    /** Identificador único da malha (ex.: `mesh_operador_1700000000`). */
    id: z.string().min(1, { message: "ID do projeto é obrigatório." }),
    /** Identificador do operador proprietário da malha. */
    userId: z.string().min(1, { message: "userId é obrigatório." }),
    /** Nome amigável da malha de controle. */
    name: z.string().default("Malha Padrão"),
    /** Topologia de nós e conexões do diagrama IEC 61499. */
    flowData: FlowDataSchema,
    /** Carimbo de tempo ISO 8601 da última atualização. */
    updatedAt: z.string().optional(),
});

/**
 * Schema de parâmetros de busca para consulta de projetos (`GET /api/projects`).
 */
export const ProjectQuerySchema = z.object({
    id: z.string().optional(),
    userId: z.string().optional(),
});

/** Tipo inferido de uma entrada de waypoint manual de fio. */
export type IWireWaypoint = z.infer<typeof WireWaypointSchema>;

/** Tipo inferido dos metadados persistidos em um fio do canvas. */
export type IWireEdgeData = z.infer<typeof WireEdgeDataSchema>;

/** Tipo inferido dos dados de um Function Block. */
export type IFunctionBlockData = z.infer<typeof FunctionBlockDataSchema>;

/** Tom visual de uma anotação de texto no canvas. */
export type CanvasTextTone = z.infer<typeof CanvasTextToneSchema>;

/** Tamanho tipográfico de uma anotação de texto no canvas. */
export type CanvasTextFontSize = z.infer<typeof CanvasTextFontSizeSchema>;

/** Dados de um nó virtual de anotação de texto no canvas. */
export type ICanvasTextData = z.infer<typeof CanvasTextDataSchema>;

/** Entrada individual de uma tabela de variáveis. */
export type IVariableEntry = z.infer<typeof VariableEntrySchema>;

/** Dados de um nó virtual de tabela de variáveis no canvas. */
export type IVariableTableData = z.infer<typeof VariableTableDataSchema>;

/** Tipo inferido de um projeto de malha de controle. */
export type IProjectPayload = {
    id: string;
    userId: string;
    name: string;
    flowData: {
        nodes: Array<z.infer<typeof FlowNodeSchema>>;
        edges: Array<z.infer<typeof FlowEdgeSchema>>;
    };
    updatedAt: string;
};
