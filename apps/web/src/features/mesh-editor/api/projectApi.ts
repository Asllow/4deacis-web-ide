/**
 * @module @4diac/web/features/mesh-editor/api/projectApi
 * @description Repositório HTTP do cliente para persistência e consulta de projetos de malhas de controle.
 */

import type { Node, Edge } from "@xyflow/react";
import { httpRequest } from "@/shared";

/**
 * Payload de projeto utilizado no frontend (com tipagem estrita `Node` e `Edge` do `@xyflow/react`).
 */
export interface IProjectPayload {
    id: string;
    userId: string;
    name: string;
    flowData: {
        nodes: Node[];
        edges: Edge[];
    };
    updatedAt: string;
}

/**
 * Contrato de operações de persistência de projetos no cliente.
 */
export interface IProjectRepository {
    saveProject(payload: IProjectPayload): Promise<void>;
    loadProjectsByUser(userId: string): Promise<IProjectPayload[]>;
    loadProjectById(id: string): Promise<IProjectPayload | null>;
    deleteProject(id: string): Promise<void>;
}

/**
 * Implementação HTTP do repositório de projetos que consome `/api/projects`.
 */
export class HttpProjectRepository implements IProjectRepository {
    public async saveProject(payload: IProjectPayload): Promise<void> {
        await httpRequest<{ status: string }>("/api/projects", {
            method: "POST",
            json: payload,
        });
    }

    public async loadProjectsByUser(userId: string): Promise<IProjectPayload[]> {
        const data = await httpRequest<{ projects?: IProjectPayload[] }>(
            `/api/projects?userId=${encodeURIComponent(userId)}`,
            { method: "GET", cache: "no-store" }
        );
        return data.projects || [];
    }

    public async loadProjectById(id: string): Promise<IProjectPayload | null> {
        try {
            const data = await httpRequest<{ project?: IProjectPayload | null }>(
                `/api/projects?id=${encodeURIComponent(id)}`,
                { method: "GET", cache: "no-store" }
            );
            return data.project || null;
        } catch {
            return null;
        }
    }

    public async deleteProject(id: string): Promise<void> {
        await httpRequest<{ status: string }>(`/api/projects?id=${encodeURIComponent(id)}`, {
            method: "DELETE",
        });
    }
}

export const projectRepository: IProjectRepository = new HttpProjectRepository();
