"use client";

/**
 * @module @4diac/web/features/mesh-editor/model/useProjectLiveSync
 * @description Hook React para sincronização em tempo real (SSE) do canvas React Flow
 * quando um agente MCP ou outra sessão atualiza a malha IEC 61499 aberta.
 */

import { useEffect, useRef, useState } from "react";
import { useReactFlow, type Edge, type Node } from "@xyflow/react";
import { useNotificationStore } from "@/entities/notification";
import { PROJECT_TAB_CLIENT_ID, type IProjectPayload } from "../api/projectApi";

/** Estado da conexão Server-Sent Events com o backend. */
export type LiveSyncStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface UseProjectLiveSyncOptions {
    projectId?: string;
    enabled?: boolean;
    onProjectNameChange?: (name: string) => void;
}

interface ProjectUpdatedEventPayload {
    type: "project.updated";
    projectId: string;
    userId: string;
    project: IProjectPayload;
    clientId?: string;
    timestamp: string;
}

interface ProjectDeletedEventPayload {
    type: "project.deleted";
    projectId: string;
    userId: string;
    clientId?: string;
    timestamp: string;
}

/**
 * Conecta-se ao endpoint SSE `/api/projects/events?id=<projectId>` e aplica
 * atualizações remotas (ex.: geradas pelo servidor MCP) diretamente no grafo React Flow.
 */
export function useProjectLiveSync({
    projectId,
    enabled = true,
    onProjectNameChange,
}: UseProjectLiveSyncOptions): LiveSyncStatus {
    const { setNodes, setEdges, fitView } = useReactFlow();
    const notify = useNotificationStore((state) => state.notify);
    const [status, setStatus] = useState<LiveSyncStatus>(
        enabled && projectId ? "connecting" : "offline"
    );

    const onProjectNameChangeRef = useRef(onProjectNameChange);
    useEffect(() => {
        onProjectNameChangeRef.current = onProjectNameChange;
    }, [onProjectNameChange]);

    const lastToastAtRef = useRef<number>(0);

    useEffect(() => {
        if (!enabled || !projectId || typeof EventSource === "undefined") {
            return;
        }

        const streamUrl = `/api/projects/events?id=${encodeURIComponent(projectId)}`;
        const eventSource = new EventSource(streamUrl, { withCredentials: true });

        const markLive = () => {
            setStatus("live");
        };

        const handleProjectUpdated = (event: MessageEvent<string>) => {
            try {
                const payload = JSON.parse(event.data) as ProjectUpdatedEventPayload;
                if (!payload?.project) return;
                if (payload.clientId && payload.clientId === PROJECT_TAB_CLIENT_ID) {
                    return;
                }

                const nextNodes = (payload.project.flowData?.nodes || []) as Node[];
                const nextEdges = (payload.project.flowData?.edges || []) as Edge[];

                setNodes(nextNodes);
                setEdges(nextEdges);
                if (payload.project.name) {
                    onProjectNameChangeRef.current?.(payload.project.name);
                }

                requestAnimationFrame(() => {
                    fitView({ padding: 0.2, duration: 250 });
                });

                const now = Date.now();
                if (now - lastToastAtRef.current > 1500) {
                    lastToastAtRef.current = now;
                    notify(
                        "Malha Atualizada ao Vivo",
                        `Alteração recebida para "${payload.project.name}" (${nextNodes.length} nós, ${nextEdges.length} conexões).`,
                        "info"
                    );
                }
            } catch {
                // Ignora payload malformado
            }
        };

        const handleProjectDeleted = (event: MessageEvent<string>) => {
            try {
                const payload = JSON.parse(event.data) as ProjectDeletedEventPayload;
                if (payload.clientId && payload.clientId === PROJECT_TAB_CLIENT_ID) {
                    return;
                }
                notify(
                    "Projeto Removido",
                    "Esta malha foi excluída externamente (via MCP ou outra aba).",
                    "warning"
                );
            } catch {
                // Ignora payload malformado
            }
        };

        eventSource.onopen = markLive;
        eventSource.addEventListener("connected", markLive);
        eventSource.addEventListener("project.updated", handleProjectUpdated as EventListener);
        eventSource.addEventListener("project.deleted", handleProjectDeleted as EventListener);
        eventSource.onerror = () => {
            setStatus("reconnecting");
        };

        return () => {
            eventSource.removeEventListener("connected", markLive);
            eventSource.removeEventListener(
                "project.updated",
                handleProjectUpdated as EventListener
            );
            eventSource.removeEventListener(
                "project.deleted",
                handleProjectDeleted as EventListener
            );
            eventSource.close();
        };
    }, [enabled, projectId, setNodes, setEdges, fitView, notify]);

    return !enabled || !projectId ? "offline" : status;
}
