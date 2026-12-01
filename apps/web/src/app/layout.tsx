import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/shared";
import { NotificationOverlay } from "@/entities/notification";

const jakarta = Plus_Jakarta_Sans({
    subsets: ["latin"],
    variable: "--font-sans",
    weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
    subsets: ["latin"],
    variable: "--font-mono",
    weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
    title: "4deiacs IDE",
    description: "Ambiente Web Integrado IEC 61499 e Supervisório SCADA",
    other: {
        "color-scheme": "light dark",
    },
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html
            lang="pt-BR"
            suppressHydrationWarning
            className={`${jakarta.variable} ${jetbrainsMono.variable}`}
        >
            <body
                className={`${jakarta.className} bg-[#f4f5f7] dark:bg-[#0b0c0e] text-neutral-900 dark:text-neutral-100 antialiased selection:bg-blue-600/20`}
            >
                <ThemeProvider
                    attribute="class"
                    defaultTheme="system"
                    enableSystem
                    disableTransitionOnChange
                >
                    {children}
                    <NotificationOverlay />
                </ThemeProvider>
            </body>
        </html>
    );
}
