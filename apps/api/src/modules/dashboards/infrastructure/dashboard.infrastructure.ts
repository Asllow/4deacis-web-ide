/**
 * @module @4diac/api/modules/dashboards/infrastructure/dashboard.infrastructure
 * @description Repositório MongoDB parametrizado e Controlador HTTP com proteção anti-BOLA para o módulo `dashboards`.
 */

import type { IDashboardPayload } from "@4diac/shared";
import { getDatabase } from "@/shared/database/mongodb";
import { handleHttpError, jsonResponse } from "@/shared/http/router";
import {
    assertSafeScalarString,
    requireAuthenticatedUser,
} from "@/shared/security/security";
import type { IDashboardRepositoryPort } from "../domain/dashboard.entity";
import {
    DeleteDashboardUseCase,
    GetDashboardsUseCase,
    SaveDashboardUseCase,
} from "../application/dashboard.use-cases";

/**
 * Implementação MongoDB para persistência parametrizada da coleção `dashboards`.
 */
export class MongoDashboardRepository implements IDashboardRepositoryPort {
    /**
     * Localiza um painel supervisório pelo `id`.
     *
     * @param id - Identificador único do painel.
     * @returns Painel ou `null`.
     */
    public async findById(id: string): Promise<IDashboardPayload | null> {
        const safeId = assertSafeScalarString(id, "id");
        const db = await getDatabase();
        return db
            .collection<IDashboardPayload & Record<string, unknown>>("dashboards")
            .findOne({ id: safeId }, { projection: { _id: 0 } });
    }

    /**
     * Lista painéis de um operador ordenados por data de modificação decrescente.
     *
     * @param userId - Identificador do operador.
     * @returns Lista de painéis supervisórios.
     */
    public async findByUserId(userId: string): Promise<IDashboardPayload[]> {
        const safeUserId = assertSafeScalarString(userId, "userId");
        const db = await getDatabase();
        return db
            .collection<IDashboardPayload & Record<string, unknown>>("dashboards")
            .find({ userId: safeUserId }, { projection: { _id: 0 } })
            .sort({ updatedAt: -1 })
            .toArray();
    }

    /**
     * Cria ou atualiza um documento na coleção `dashboards`.
     *
     * @param dashboard - Entidade do painel supervisório.
     */
    public async save(dashboard: IDashboardPayload): Promise<void> {
        const safeId = assertSafeScalarString(dashboard.id, "id");
        const safeUserId = assertSafeScalarString(dashboard.userId, "userId");
        const db = await getDatabase();
        await db.collection<IDashboardPayload & Record<string, unknown>>("dashboards").updateOne(
            { id: safeId },
            {
                $set: {
                    id: safeId,
                    userId: safeUserId,
                    name: dashboard.name,
                    widgets: dashboard.widgets,
                    updatedAt: dashboard.updatedAt,
                },
            },
            { upsert: true }
        );
    }

    /**
     * Exclui um documento da coleção `dashboards` pelo `id`.
     *
     * @param id - Identificador do painel.
     */
    public async deleteById(id: string): Promise<void> {
        const safeId = assertSafeScalarString(id, "id");
        const db = await getDatabase();
        await db
            .collection<IDashboardPayload & Record<string, unknown>>("dashboards")
            .deleteOne({ id: safeId });
    }
}

/**
 * Controlador HTTP para o endpoint `/api/dashboards`.
 */
export class DashboardController {
    private readonly getDashboardsUseCase: GetDashboardsUseCase;
    private readonly saveDashboardUseCase: SaveDashboardUseCase;
    private readonly deleteDashboardUseCase: DeleteDashboardUseCase;

    constructor(repository: IDashboardRepositoryPort = new MongoDashboardRepository()) {
        this.getDashboardsUseCase = new GetDashboardsUseCase(repository);
        this.saveDashboardUseCase = new SaveDashboardUseCase(repository);
        this.deleteDashboardUseCase = new DeleteDashboardUseCase(repository);
    }

    /**
     * Processa requisições `GET /api/dashboards` exigindo Cookie `HttpOnly` e validando BOLA.
     *
     * @param request - Requisição HTTP contendo `id` ou `userId` na query string.
     * @returns `Response` JSON com o(s) painel(is).
     */
    public handleGet = async (request: Request): Promise<Response> => {
        try {
            const { searchParams } = new URL(request.url);
            const requestedUserId = searchParams.get("userId");
            const authenticatedUser = requireAuthenticatedUser(request, requestedUserId);

            const result = await this.getDashboardsUseCase.execute({
                id: searchParams.get("id"),
                userId: requestedUserId,
                authenticatedUser,
            });
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao consultar dashboards no servidor", request);
        }
    };

    /**
     * Processa requisições `POST /api/dashboards` exigindo Cookie `HttpOnly` e validando BOLA.
     *
     * @param request - Requisição HTTP contendo o payload do painel.
     * @returns `Response` JSON `{ status: "ok" }`.
     */
    public handlePost = async (request: Request): Promise<Response> => {
        try {
            const payload = (await request.json()) as Partial<IDashboardPayload>;
            const authenticatedUser = requireAuthenticatedUser(request, payload?.userId);
            const result = await this.saveDashboardUseCase.execute(payload, authenticatedUser);
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao salvar dashboard no servidor", request);
        }
    };

    /**
     * Processa requisições `DELETE /api/dashboards` exigindo Cookie `HttpOnly` e validando BOLA.
     *
     * @param request - Requisição HTTP contendo `id` na query string.
     * @returns `Response` JSON `{ status: "ok" }`.
     */
    public handleDelete = async (request: Request): Promise<Response> => {
        try {
            const { searchParams } = new URL(request.url);
            const authenticatedUser = requireAuthenticatedUser(request);
            const result = await this.deleteDashboardUseCase.execute(
                searchParams.get("id"),
                authenticatedUser
            );
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao remover dashboard", request);
        }
    };
}

export const dashboardController = new DashboardController();
