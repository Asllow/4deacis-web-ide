/**
 * @module @4diac/shared/constants/widget-catalog
 * @description Catálogo de instrumentos visuais para painéis supervisórios SCADA (norma ANSI/ISA-101).
 */

import type { WidgetType } from "../schemas/dashboard.schema";

/**
 * Metadados de um item do catálogo de instrumentos supervisórios.
 */
export interface IWidgetStoreItem {
    /** Identificador do tipo de instrumento SCADA. */
    type: WidgetType;
    /** Título descritivo exibido no catálogo e usado como padrão ao instanciar. */
    title: string;
    /** Resumo funcional do instrumento. */
    description: string;
    /** Largura padrão na grade de 24 colunas. */
    defaultW: number;
    /** Altura padrão em linhas de 40px. */
    defaultH: number;
}

/**
 * Lista de instrumentos disponíveis para inserção nos painéis supervisórios IHM.
 */
export const WIDGET_CATALOG: IWidgetStoreItem[] = [
    {
        type: "value_card",
        title: "Indicador Numérico",
        description: "Leitura digital direta da variável, unidade de engenharia e protocolo.",
        defaultW: 6,
        defaultH: 4,
    },
    {
        type: "line_chart",
        title: "Gráfico de Tendência",
        description: "Curva temporal contínua sincronizada com o histórico da variável.",
        defaultW: 12,
        defaultH: 6,
    },
    {
        type: "gauge",
        title: "Medidor Analógico (Gauge)",
        description: "Escala semicircular com faixas operacionais mínima e máxima.",
        defaultW: 6,
        defaultH: 6,
    },
    {
        type: "status_led",
        title: "Sinalizador de Estado",
        description: "Indicador discreto ON/OFF acionado por estado lógico ou limite.",
        defaultW: 6,
        defaultH: 4,
    },
    {
        type: "history_table",
        title: "Tabela de Registros (CSV)",
        description: "Histórico tabular do banco de dados com exportação para arquivo CSV.",
        defaultW: 12,
        defaultH: 6,
    },
    {
        type: "setpoint_control",
        title: "Controle de Setpoint",
        description:
            "Envia setpoints numéricos via UDP, Modbus/TCP, MQTT, Siemens S7 ou Broker interno.",
        defaultW: 6,
        defaultH: 5,
    },
    {
        type: "setpoint_schedule",
        title: "Setpoint Variável",
        description:
            "Executa uma sequência programada de múltiplos setpoints com intervalo de tempo configurável entre etapas.",
        defaultW: 8,
        defaultH: 7,
    },
];
