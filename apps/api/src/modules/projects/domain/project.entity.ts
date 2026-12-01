/**
 * @module @4diac/api/modules/projects/domain/project.entity
 * @description Entidades e contratos de repositório para o domínio de Projetos de Malhas de Controle IEC 61499.
 */

import type { IProjectPayload } from "@4diac/shared";

/**
 * Porta de saída (Repository Port) para persistência de projetos de malhas de controle.
 */
export interface IProjectRepositoryPort {
    /**
     * Busca um projeto específico pelo seu identificador único.
     *
     * @param id - Identificador único da malha.
     * @returns Projeto encontrado ou `null`.
     */
    findById(id: string): Promise<IProjectPayload | null>;

    /**
     * Lista todos os projetos pertencentes a um operador ordenados por data de atualização decrescente.
     *
     * @param userId - Identificador do operador proprietário.
     * @returns Lista de projetos do operador.
     */
    findByUserId(userId: string): Promise<IProjectPayload[]>;

    /**
     * Cria ou atualiza (upsert) um projeto de malha de controle.
     *
     * @param project - Entidade de projeto completa.
     */
    save(project: IProjectPayload): Promise<void>;

    /**
     * Remove permanentemente um projeto pelo seu identificador.
     *
     * @param id - Identificador único do projeto.
     */
    deleteById(id: string): Promise<void>;
}
