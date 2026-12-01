/**
 * @module @4diac/api/modules/dashboards/application/dashboard.use-cases
 * @description Casos de uso para gerenciamento de Painéis Supervisórios IHM/SCADA
 * com controle de acesso por propriedade de recurso (prevenção de BOLA — OWASP API1:2023).
 */

import { DashboardPayloadSchema, type IDashboardPayload } from "@4diac/shared";
import { DomainValidationError } from "@/shared/http/errors";
import { assertResourceOwnership, assertSafeScalarString } from "@/shared/security/security";
import type { IDashboardRepositoryPort } from "../domain/dashboard.entity";

/**
 * Caso de uso para consulta de painéis supervisórios (por ID ou por operador autenticado).
 */
export class GetDashboardsUseCase {
    private readonly repository: IDashboardRepositoryPort;

    constructor(repository: IDashboardRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Busca um painel específico por `id` (verificando propriedade contra BOLA)
     * ou lista todos os painéis pertencentes a `authenticatedUser`.
     *
     * @param params - Critérios de consulta (`id`, `userId` e `authenticatedUser`).
     * @returns Objeto contendo `{ dashboard }` ou `{ dashboards }`.
     * @throws {ForbiddenError} Se o painel pertencer a outro operador.
     */
    public async execute(params: {
        id?: string | null;
        userId?: string | null;
        authenticatedUser: string;
    }): Promise<{ dashboard: IDashboardPayload | null } | { dashboards: IDashboardPayload[] }> {
        const owner = assertSafeScalarString(params.authenticatedUser, "authenticatedUser");

        if (params.id) {
            const safeId = assertSafeScalarString(params.id, "id");
            const dashboard = await this.repository.findById(safeId);
            if (dashboard) {
                assertResourceOwnership(dashboard.userId, owner);
            }
            return { dashboard: dashboard || null };
        }

        const dashboards = await this.repository.findByUserId(owner);
        return { dashboards };
    }
}

/**
 * Caso de uso para criação ou atualização (upsert) de um painel supervisório com validação Zod e proteção BOLA.
 */
export class SaveDashboardUseCase {
    private readonly repository: IDashboardRepositoryPort;

    constructor(repository: IDashboardRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Valida e persiste a configuração de um painel supervisório e seus instrumentos,
     * impedindo sobrescrita de painéis de outros operadores.
     *
     * @param payload - Dados do painel supervisório.
     * @param authenticatedUser - Identificador do operador autenticado via Cookie `HttpOnly`.
     * @returns Confirmação `{ status: "ok" }`.
     * @throws {DomainValidationError} Se o payload falhar na validação Zod.
     * @throws {ForbiddenError} Se o painel já existir e pertencer a outro operador.
     */
    public async execute(
        payload: unknown,
        authenticatedUser: string
    ): Promise<{ status: "ok" }> {
        const owner = assertSafeScalarString(authenticatedUser, "authenticatedUser");
        const parsed = DashboardPayloadSchema.parse(payload);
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
            name: parsed.name || "Painel sem título",
            widgets: Array.isArray(parsed.widgets) ? parsed.widgets : [],
            updatedAt: parsed.updatedAt || new Date().toISOString(),
        });

        return { status: "ok" };
    }
}

/**
 * Caso de uso para exclusão permanente de um painel supervisório com verificação de propriedade (BOLA).
 */
export class DeleteDashboardUseCase {
    private readonly repository: IDashboardRepositoryPort;

    constructor(repository: IDashboardRepositoryPort) {
        this.repository = repository;
    }

    /**
     * Remove um painel supervisório pelo seu identificador após validar que pertence ao `authenticatedUser`.
     *
     * @param id - Identificador único do painel.
     * @param authenticatedUser - Operador autenticado na sessão.
     * @returns Confirmação `{ status: "ok" }`.
     * @throws {DomainValidationError} Se o parâmetro `id` não for informado.
     * @throws {ForbiddenError} Se o painel pertencer a outro operador.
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
