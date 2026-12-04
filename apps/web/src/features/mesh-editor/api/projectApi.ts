/**
 * @module @4diac/web/features/mesh-editor/api/projectApi
 * @description Repositório HTTP do cliente para persistência e consulta de projetos de malhas de controle.
 */

import type { Node, Edge } from "@xyflow/react";
import { httpRequest } from "@/shared";

/**
 * Identificador único da aba atual do navegador para evitar eco ao receber eventos SSE
 * originados pelo próprio clique em "Salvar" nesta aba.
 */
export const PROJECT_TAB_CLIENT_ID: string =
    typeof globalThis.crypto?.randomUUID === "function"
        ? `tab-${globalThis.crypto.randomUUID()}`
        : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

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
            headers: {
                "X-4diac-Client-Id": PROJECT_TAB_CLIENT_ID,
            },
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
            headers: {
                "X-4diac-Client-Id": PROJECT_TAB_CLIENT_ID,
            },
        });
    }
}

export const projectRepository: IProjectRepository = new HttpProjectRepository();
