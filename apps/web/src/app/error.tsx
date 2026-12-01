"use client";

/**
 * @module @4diac/web/app/error
 * @description Error Boundary global da camada de roteamento (`app/`).
 */

export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return (
        <div className="flex h-screen w-full flex-col items-center justify-center bg-[#f4f5f7] dark:bg-[#0b0c0e] text-neutral-900 dark:text-neutral-100 font-sans p-6">
            <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-[#111317] border border-red-300 dark:border-red-900/60 shadow-sm flex flex-col gap-3">
                <span className="text-xs font-mono uppercase font-bold text-red-600 dark:text-red-400">
                    [FALHA DE EXECUÇÃO NA INTERFACE]
                </span>
                <h2 className="text-base font-bold">Ocorreu uma exceção inesperada</h2>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 font-mono break-words">
                    {error.message || "Erro interno na renderização da rota."}
                </p>
                <button
                    type="button"
                    onClick={() => reset()}
                    className="self-end px-4 py-2 rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-xs font-semibold"
                >
                    Tentar Novamente
                </button>
            </div>
        </div>
    );
}
