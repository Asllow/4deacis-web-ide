/**
 * @module @4diac/web/entities/session/model/authStore
 * @description Store global Zustand para gerenciamento do estado visual da sessão do operador.
 * O token criptográfico de autenticação trafega exclusivamente via Cookie `HttpOnly` (`4diac_session`).
 */

import { create } from "zustand";

/**
 * Contrato de estado da sessão do operador na IDE.
 */
export interface IAuthState {
    /** Identificador do operador logado ou `null` quando desautenticado. */
    user: string | null;
    /** Registra o identificador público do operador após emissão do Cookie `HttpOnly` pelo servidor. */
    login: (username: string) => void;
    /** Encerra a sessão ativa do operador e revoga o Cookie `HttpOnly` no backend. */
    logout: () => void;
}

/**
 * Hook global de acesso ao estado de sessão do operador.
 */
export const useAuthStore = create<IAuthState>((set) => ({
    user: typeof window !== "undefined" ? localStorage.getItem("@4deacis/user") : null,

    login: (username: string) => {
        localStorage.setItem("@4deacis/user", username);
        set({ user: username });
    },

    logout: () => {
        localStorage.removeItem("@4deacis/user");
        set({ user: null });
        if (typeof window !== "undefined") {
            fetch("/api/auth", { method: "DELETE", credentials: "include" }).catch(() => {});
        }
    },
}));
