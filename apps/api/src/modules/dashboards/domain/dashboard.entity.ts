/**
 * @module @4diac/api/modules/dashboards/domain/dashboard.entity
 * @description Contratos de domínio para persistência de Painéis Supervisórios (Dashboards SCADA).
 */

import type { IDashboardPayload } from "@4diac/shared";

/**
 * Porta de saída (Repository Port) para persistência de painéis supervisórios.
 */
export interface IDashboardRepositoryPort {
    /**
     * Busca um painel supervisório específico pelo seu identificador único.
     *
     * @param id - Identificador único do painel.
     * @returns Painel encontrado ou `null`.
     */
    findById(id: string): Promise<IDashboardPayload | null>;

    /**
     * Lista todos os painéis supervisórios pertencentes a um operador.
     *
     * @param userId - Identificador do operador proprietário.
     * @returns Lista de painéis ordenada por data de modificação decrescente.
     */
    findByUserId(userId: string): Promise<IDashboardPayload[]>;

    /**
     * Salva ou atualiza (upsert) um painel supervisório e sua lista de instrumentos.
     *
     * @param dashboard - Entidade completa do painel supervisório.
     */
    save(dashboard: IDashboardPayload): Promise<void>;

    /**
     * Remove permanentemente um painel supervisório pelo seu identificador.
     *
     * @param id - Identificador único do painel.
     */
    deleteById(id: string): Promise<void>;
}
