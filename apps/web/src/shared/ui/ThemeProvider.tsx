"use client";

/**
 * @module @4diac/web/shared/ui/ThemeProvider
 * @description Provedor global de tema claro/escuro compatível com React 19 e Next.js 16+.
 */

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
    const orig = console.error;
    console.error = (...args: unknown[]) => {
        if (typeof args[0] === "string" && args[0].includes("Encountered a script tag")) return;
        orig.apply(console, args);
    };
}

/**
 * Envolve a árvore de componentes com suporte a temas via classes CSS (`next-themes`).
 */
export function ThemeProvider({
    children,
    ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
    return (
        <NextThemesProvider attribute="class" defaultTheme="system" enableSystem {...props}>
            {children}
        </NextThemesProvider>
    );
}
