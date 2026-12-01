"use client";

/**
 * @module @4diac/web/features/auth/ui/LoginForm
 * @description Componente de autenticação e registro de operadores industriais.
 */

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Cpu } from "lucide-react";
import type { AuthMode } from "@4diac/shared";
import { useAuthStore } from "@/entities/session";
import { authenticateOperator } from "../api/authApi";

/**
 * Formulário interativo de login e criação de conta de operador.
 */
export function LoginForm() {
    const [mode, setMode] = useState<AuthMode>("login");
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    const login = useAuthStore((state) => state.login);
    const router = useRouter();

    const handleAuthentication = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setErrorMsg(null);

        const sanitizedUsername = username.trim();
        if (!sanitizedUsername || !password) return;

        setLoading(true);
        try {
            const data = await authenticateOperator({
                mode,
                username: sanitizedUsername,
                password,
            });

            login(data.username);
            router.push("/");
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : "Erro de comunicação com o servidor.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="w-full max-w-sm p-7 bg-white dark:bg-[#111317] rounded-2xl shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-neutral-200/90 dark:border-neutral-800/90">
            <header className="mb-6 flex flex-col items-center text-center">
                <div className="h-10 w-10 rounded-xl bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 flex items-center justify-center mb-3 shadow-xs">
                    <Cpu size={20} />
                </div>
                <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 tracking-tight">
                    4deiacs IDE
                </h1>
            </header>

            <div className="grid grid-cols-2 gap-1 p-1 mb-5 bg-[#f4f5f7] dark:bg-neutral-900 rounded-xl text-xs font-semibold border border-neutral-200/60 dark:border-neutral-800">
                <button
                    type="button"
                    onClick={() => {
                        setMode("login");
                        setErrorMsg(null);
                    }}
                    className={`py-1.5 rounded-lg transition-colors duration-150 ${
                        mode === "login"
                            ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                            : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"
                    }`}
                >
                    Autenticar
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setMode("register");
                        setErrorMsg(null);
                    }}
                    className={`py-1.5 rounded-lg transition-colors duration-150 ${
                        mode === "register"
                            ? "bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-2xs"
                            : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"
                    }`}
                >
                    Registrar Operador
                </button>
            </div>

            {errorMsg && (
                <div className="mb-4 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs text-red-600 dark:text-red-400 font-medium">
                    {errorMsg}
                </div>
            )}

            <form onSubmit={handleAuthentication} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                    <label
                        htmlFor="username"
                        className="text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                    >
                        Identificador do Operador
                    </label>
                    <input
                        id="username"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Digite seu usuário"
                        className="w-full px-3.5 py-2.5 text-xs font-mono border border-neutral-200 dark:border-neutral-800 rounded-xl bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-neutral-500 transition-colors"
                        required
                        autoComplete="username"
                    />
                </div>

                <div className="flex flex-col gap-1.5">
                    <label
                        htmlFor="password"
                        className="text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                    >
                        Credencial de Acesso
                    </label>
                    <input
                        id="password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        minLength={4}
                        className="w-full px-3.5 py-2.5 text-xs border border-neutral-200 dark:border-neutral-800 rounded-xl bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-neutral-500 transition-colors"
                        required
                        autoComplete={mode === "login" ? "current-password" : "new-password"}
                    />
                </div>

                <button
                    type="submit"
                    disabled={loading}
                    className="w-full mt-2 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 disabled:opacity-50 text-white dark:text-neutral-900 font-semibold py-2.5 px-4 rounded-xl transition-colors duration-150 shadow-2xs text-xs"
                >
                    {loading
                        ? "Verificando credenciais..."
                        : mode === "login"
                          ? "Acessar Ambiente"
                          : "Registrar e Acessar"}
                </button>
            </form>
        </section>
    );
}
