"use client";

/**
 * @module @4diac/web/shared/ui/ThemeToggle
 * @description Botão puro de alternância entre modo claro e modo escuro sem piscar na hidratação SSR.
 */

import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

/**
 * Renderiza o seletor visual de tema claro/escuro.
 */
export function ThemeToggle() {
    const { resolvedTheme, setTheme } = useTheme();
    const mounted = useSyncExternalStore(
        emptySubscribe,
        () => true,
        () => false
    );

    if (!mounted) return <div className="w-8 h-8" />;

    const isDark = resolvedTheme === "dark";

    return (
        <button
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            className="p-2 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-neutral-600 dark:text-neutral-300"
            aria-label={isDark ? "Alternar para modo claro" : "Alternar para modo escuro"}
            title={isDark ? "Modo Claro" : "Modo Escuro"}
        >
            {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>
    );
}
