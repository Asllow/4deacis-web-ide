/**
 * @module @4diac/api/modules/projects/application/project.use-cases
 * @description Casos de uso para gerenciamento de malhas de controle distribuído IEC 61499
 * com controle de acesso por propriedade de recurso (prevenção de BOLA — OWASP API1:2023).
 */

import { ProjectPayloadSchema, type IProjectPayload } from "@4diac/shared";
import { DomainValidationError } from "@/shared/http/errors";
import { assertResourceOwnership, assertSafeScalarString } from "@/shared/security/security";
import type { IProjectRepositoryPort } from "../domain/project.entity";

/**
 * Caso de uso para consulta de projetos (por ID único ou listagem por operador autenticado).
 */
export class GetProjectsUseCase {
    private readonly repository: IProjectRepositoryPort;

    constructor(repository: IProjectRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Recupera um projeto específico quando `id` é informado (verificando que pertence a `authenticatedUser`),
     * ou lista os projetos pertencentes a `authenticatedUser`.
     *
     * @param params - Critérios de busca (`id`, `userId` e `authenticatedUser`).
     * @returns Objeto contendo `{ project }` ou `{ projects }`.
     * @throws {ForbiddenError} Se o projeto consultado por `id` pertencer a outro operador (BOLA).
     */
    public async execute(params: {
        id?: string | null;
        userId?: string | null;
        authenticatedUser: string;
    }): Promise<{ project: IProjectPayload | null } | { projects: IProjectPayload[] }> {
        const owner = assertSafeScalarString(params.authenticatedUser, "authenticatedUser");

        if (params.id) {
            const safeId = assertSafeScalarString(params.id, "id");
            const project = await this.repository.findById(safeId);
            if (project) {
                assertResourceOwnership(project.userId, owner);
            }
            return { project: project || null };
        }

        const projects = await this.repository.findByUserId(owner);
        return { projects };
    }
}

/**
 * Caso de uso para criação ou atualização (upsert) de uma malha de controle com validação Zod e proteção BOLA.
 */
export class SaveProjectUseCase {
    private readonly repository: IProjectRepositoryPort;

    constructor(repository: IProjectRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Valida o schema Zod, verifica se o projeto existente não pertence a terceiros (BOLA)
     * e persiste o estado do grafo React Flow vinculado ao `authenticatedUser`.
     *
     * @param payload - Dados brutos do projeto a ser gravado.
     * @param authenticatedUser - Identificador do operador autenticado via Cookie `HttpOnly`.
     * @returns Confirmação `{ status: "ok" }`.
     * @throws {DomainValidationError} Se o payload falhar na validação.
     * @throws {ForbiddenError} Se tentar sobrescrever projeto pertencente a outro operador.
     */
    public async execute(
        payload: unknown,
        authenticatedUser: string
    ): Promise<{ status: "ok" }> {
        const owner = assertSafeScalarString(authenticatedUser, "authenticatedUser");
        const parsed = ProjectPayloadSchema.parse(payload);
        const safeId = assertSafeScalarString(parsed.id, "id");

        if (parsed.userId !== owner) {
            assertResourceOwnership(parsed.userId, owner);
        }

        const existing = await this.repository.findById(safeId);
        if (existing) {
            assertResourceOwnership(existing.userId, owner);
        }

        await this.repository.save({
            id: safeId,
            userId: owner,
            name: parsed.name || "Malha Padrão",
            flowData: parsed.flowData,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
        });

        return { status: "ok" };
    }
}

/**
 * Caso de uso para exclusão permanente de uma malha de controle com verificação de propriedade (BOLA).
 */
export class DeleteProjectUseCase {
    private readonly repository: IProjectRepositoryPort;

    constructor(repository: IProjectRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Exclui um projeto pelo seu identificador único após verificar que pertence ao `authenticatedUser`.
     *
     * @param id - Identificador único da malha.
     * @param authenticatedUser - Operador autenticado na sessão.
     * @returns Confirmação `{ status: "ok" }`.
     * @throws {DomainValidationError} Se o parâmetro `id` estiver ausente.
     * @throws {ForbiddenError} Se o projeto pertencer a outro operador.
     */
    public async execute(
        id: string | null | undefined,
        authenticatedUser: string
    ): Promise<{ status: "ok" }> {
        if (!id) {
            throw new DomainValidationError("Parâmetro id é obrigatório");
        }

        const safeId = assertSafeScalarString(id, "id");
        const owner = assertSafeScalarString(authenticatedUser, "authenticatedUser");

        const existing = await this.repository.findById(safeId);
        if (existing) {
            assertResourceOwnership(existing.userId, owner);
            await this.repository.deleteById(safeId);
        }

        return { status: "ok" };
    }
}
