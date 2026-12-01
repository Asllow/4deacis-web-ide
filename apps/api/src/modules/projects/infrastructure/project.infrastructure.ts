/**
 * @module @4diac/api/modules/projects/infrastructure/project.infrastructure
 * @description Repositório MongoDB parametrizado e Controlador HTTP com proteção anti-BOLA para o módulo `projects`.
 */

import type { IProjectPayload } from "@4diac/shared";
import { getDatabase } from "@/shared/database/mongodb";
import { handleHttpError, jsonResponse } from "@/shared/http/router";
import {
    assertSafeScalarString,
    requireAuthenticatedUser,
} from "@/shared/security/security";
import type { IProjectRepositoryPort } from "../domain/project.entity";
import {
    DeleteProjectUseCase,
    GetProjectsUseCase,
    SaveProjectUseCase,
} from "../application/project.use-cases";

/**
 * Implementação MongoDB para persistência parametrizada da coleção `projects`.
 */
export class MongoProjectRepository implements IProjectRepositoryPort {
    /**
     * Busca um projeto pelo `id` sem expor o `_id` interno do MongoDB.
     *
     * @param id - Identificador do projeto.
     * @returns Projeto ou `null`.
     */
    public async findById(id: string): Promise<IProjectPayload | null> {
        const safeId = assertSafeScalarString(id, "id");
        const db = await getDatabase();
        return db
            .collection<IProjectPayload & Record<string, unknown>>("projects")
            .findOne({ id: safeId }, { projection: { _id: 0 } });
    }

    /**
     * Lista projetos de um operador ordenados por `updatedAt` decrescente.
     *
     * @param userId - Identificador do operador.
     * @returns Lista de projetos.
     */
    public async findByUserId(userId: string): Promise<IProjectPayload[]> {
        const safeUserId = assertSafeScalarString(userId, "userId");
        const db = await getDatabase();
        return db
            .collection<IProjectPayload & Record<string, unknown>>("projects")
            .find({ userId: safeUserId }, { projection: { _id: 0 } })
            .sort({ updatedAt: -1 })
            .toArray();
    }

    /**
     * Persiste ou atualiza um documento de projeto na coleção `projects`.
     *
     * @param project - Dados completos do projeto.
     */
    public async save(project: IProjectPayload): Promise<void> {
        const safeId = assertSafeScalarString(project.id, "id");
        const safeUserId = assertSafeScalarString(project.userId, "userId");
        const db = await getDatabase();
        await db.collection<IProjectPayload & Record<string, unknown>>("projects").updateOne(
            { id: safeId },
            {
                $set: {
                    id: safeId,
                    userId: safeUserId,
                    name: project.name,
                    flowData: project.flowData,
                    updatedAt: project.updatedAt,
                },
            },
            { upsert: true }
        );
    }

    /**
     * Remove um documento de projeto pelo seu `id`.
     *
     * @param id - Identificador do projeto.
     */
    public async deleteById(id: string): Promise<void> {
        const safeId = assertSafeScalarString(id, "id");
        const db = await getDatabase();
        await db
            .collection<IProjectPayload & Record<string, unknown>>("projects")
            .deleteOne({ id: safeId });
    }
}

/**
 * Controlador HTTP para o endpoint `/api/projects`.
 */
export class ProjectController {
    private readonly getProjectsUseCase: GetProjectsUseCase;
    private readonly saveProjectUseCase: SaveProjectUseCase;
    private readonly deleteProjectUseCase: DeleteProjectUseCase;

    constructor(repository: IProjectRepositoryPort = new MongoProjectRepository()) {
        this.getProjectsUseCase = new GetProjectsUseCase(repository);
        this.saveProjectUseCase = new SaveProjectUseCase(repository);
        this.deleteProjectUseCase = new DeleteProjectUseCase(repository);
    }

    /**
     * Processa requisições `GET /api/projects` exigindo Cookie `HttpOnly` e validando BOLA.
     *
     * @param request - Requisição HTTP contendo `id` ou `userId` na query string.
     * @returns `Response` JSON com o(s) projeto(s).
     */
    public handleGet = async (request: Request): Promise<Response> => {
        try {
            const { searchParams } = new URL(request.url);
            const requestedUserId = searchParams.get("userId");
            const authenticatedUser = requireAuthenticatedUser(request, requestedUserId);

            const result = await this.getProjectsUseCase.execute({
                id: searchParams.get("id"),
                userId: requestedUserId,
                authenticatedUser,
            });
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao consultar projetos no servidor", request);
        }
    };

    /**
     * Processa requisições `POST /api/projects` exigindo Cookie `HttpOnly` e validando BOLA.
     *
     * @param request - Requisição HTTP contendo o payload do projeto.
     * @returns `Response` JSON `{ status: "ok" }`.
     */
    public handlePost = async (request: Request): Promise<Response> => {
        try {
            const payload = (await request.json()) as Partial<IProjectPayload>;
            const authenticatedUser = requireAuthenticatedUser(request, payload?.userId);
            const result = await this.saveProjectUseCase.execute(payload, authenticatedUser);
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao salvar projeto no servidor", request);
        }
    };

    /**
     * Processa requisições `DELETE /api/projects` exigindo Cookie `HttpOnly` e validando BOLA.
     *
     * @param request - Requisição HTTP contendo `id` na query string.
     * @returns `Response` JSON `{ status: "ok" }`.
     */
    public handleDelete = async (request: Request): Promise<Response> => {
        try {
            const { searchParams } = new URL(request.url);
            const authenticatedUser = requireAuthenticatedUser(request);
            const result = await this.deleteProjectUseCase.execute(
                searchParams.get("id"),
                authenticatedUser
            );
            return jsonResponse(result, 200, undefined, request);
        } catch (error) {
            return handleHttpError(error, "Erro ao excluir projeto no servidor", request);
        }
    };
}

export const projectController = new ProjectController();
