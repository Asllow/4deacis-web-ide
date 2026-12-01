/**
 * @module @4diac/web/entities/notification/model/notificationStore
 * @description Store global Zustand para notificações técnicas (ISA-101) e diálogos de confirmação.
 */

import { create } from "zustand";

/** Severidades semânticas de alerta na interface industrial. */
export type NotificationSeverity = "info" | "success" | "warning" | "error";

/**
 * Item individual de notificação exibido no painel flutuante.
 */
export interface INotificationItem {
    id: string;
    title: string;
    message: string;
    severity: NotificationSeverity;
    timestamp: string;
}

/**
 * Estado de configuração do modal de confirmação de operação crítica.
 */
export interface IConfirmDialogState {
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => void;
}

/**
 * Estado completo da store de notificações.
 */
export interface INotificationState {
    items: INotificationItem[];
    confirmDialog: IConfirmDialogState | null;
    notify: (title: string, message: string, severity?: NotificationSeverity) => void;
    dismiss: (id: string) => void;
    askConfirm: (dialog: IConfirmDialogState) => void;
    closeConfirm: () => void;
}

/**
 * Hook Zustand para disparo e gerenciamento de notificações e confirmações.
 */
export const useNotificationStore = create<INotificationState>((set) => ({
    items: [],
    confirmDialog: null,

    notify: (title, message, severity = "info") => {
        const id = `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const timestamp = new Date().toLocaleTimeString("pt-BR", { hour12: false });

        set((state) => ({
            items: [...state.items.slice(-4), { id, title, message, severity, timestamp }],
        }));

        setTimeout(() => {
            set((state) => ({
                items: state.items.filter((item) => item.id !== id),
            }));
        }, 4500);
    },

    dismiss: (id) => {
        set((state) => ({
            items: state.items.filter((item) => item.id !== id),
        }));
    },

    askConfirm: (dialog) => {
        set({ confirmDialog: dialog });
    },

    closeConfirm: () => {
        set({ confirmDialog: null });
    },
}));
