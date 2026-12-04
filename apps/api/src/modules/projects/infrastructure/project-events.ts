/**
 * @module @4diac/api/modules/projects/infrastructure/project-events
 * @description Event Bus em memória (isolado por `userId`) para propagação em tempo real (SSE)
 * de atualizações e exclusões de projetos de malhas IEC 61499.
 */

import type { IProjectPayload } from "@4diac/shared";

/**
 * Evento emitido quando uma malha de controle é salva ou excluída.
 */
export type ProjectLiveEvent =
    | {
          type: "project.updated";
          projectId: string;
          userId: string;
          project: IProjectPayload;
          clientId?: string;
          timestamp: string;
      }
    | {
          type: "project.deleted";
          projectId: string;
          userId: string;
          clientId?: string;
          timestamp: string;
      };

type ProjectEventListener = (event: ProjectLiveEvent) => void;

declare global {
    var _projectEventListeners: Map<string, Set<ProjectEventListener>> | undefined;
}

function getListenerStore(): Map<string, Set<ProjectEventListener>> {
    if (!globalThis._projectEventListeners) {
        globalThis._projectEventListeners = new Map<string, Set<ProjectEventListener>>();
    }
    return globalThis._projectEventListeners;
}

/**
 * Barramento de eventos em memória para notificação instantânea de clientes SSE conectados.
 * Cada inscrição é indexada estritamente pelo `userId` autenticado para preservar isolamento anti-BOLA.
 */
export class ProjectEventBus {
    /**
     * Inscreve um listener para eventos de projetos pertencentes a `userId`.
     *
     * @param userId - Operador autenticado.
     * @param listener - Callback invocado quando um projeto do operador muda.
     * @returns Função idempotente de cancelamento da inscrição.
     */
    public subscribe(userId: string, listener: ProjectEventListener): () => void {
        const store = getListenerStore();
        let listeners = store.get(userId);
        if (!listeners) {
            listeners = new Set<ProjectEventListener>();
            store.set(userId, listeners);
        }
        listeners.add(listener);

        return () => {
            const current = store.get(userId);
            if (!current) return;
            current.delete(listener);
            if (current.size === 0) {
                store.delete(userId);
            }
        };
    }

    /**
     * Emite um evento de atualização/exclusão apenas para os listeners inscritos do mesmo `userId`.
     *
     * @param event - Payload do evento de ciclo de vida do projeto.
     */
    public emit(event: ProjectLiveEvent): void {
        const listeners = getListenerStore().get(event.userId);
        if (!listeners || listeners.size === 0) return;

        for (const listener of Array.from(listeners)) {
            try {
                listener(event);
            } catch (err) {
                console.error("[@4diac/api] Erro ao notificar listener SSE de projeto:", err);
            }
        }
    }
}

export const projectEventBus = new ProjectEventBus();
