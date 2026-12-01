/**
 * @module @4diac/web/features/scada-dashboard/model/useDashboardGrid
 * @description Constantes e funções utilitárias de normalização de layout para a grade supervisória de 24 colunas.
 */

import type { IWidgetConfig, IWidgetLayout, ResizeDirection } from "@4diac/shared";

/** Número total de colunas da grade supervisória SCADA. */
export const GRID_COLS = 24;
/** Altura base de cada linha da grade em pixels. */
export const ROW_HEIGHT = 40;
/** Espaçamento entre células da grade em pixels. */
export const GRID_GAP = 6;
/** Largura mínima permitida para um instrumento (em colunas). */
export const MIN_W = 3;
/** Altura mínima permitida para um instrumento (em linhas). */
export const MIN_H = 3;

/**
 * Estado de interação ativa de arraste (`move`) ou redimensionamento (`resize`) de um instrumento.
 */
export interface IInteractionState {
    widgetId: string;
    mode: "move" | "resize";
    dir?: ResizeDirection;
    startMouseX: number;
    startMouseY: number;
    startLayout: IWidgetLayout;
}

/**
 * Normaliza as coordenadas de layout de um instrumento legado ou recém-carregado.
 *
 * @param widget - Configuração do instrumento.
 * @param idx - Índice posicional na lista de instrumentos.
 * @returns Configuração do instrumento com `layout` (`x, y, w, h`) garantido.
 */
export function normalizeWidgetLayout(widget: IWidgetConfig, idx: number): IWidgetConfig {
    const l = widget.layout || ({} as IWidgetLayout);
    if (
        typeof l.x === "number" &&
        typeof l.y === "number" &&
        typeof l.w === "number" &&
        typeof l.h === "number"
    ) {
        return widget;
    }

    const w = l.colSpan ? l.colSpan * 6 : 6;
    const h = l.rowSpan ? l.rowSpan * 4 : 4;
    const x = (idx * 6) % GRID_COLS;
    const y = Math.floor((idx * 6) / GRID_COLS) * 4;

    return {
        ...widget,
        layout: { x, y, w, h },
    };
}
