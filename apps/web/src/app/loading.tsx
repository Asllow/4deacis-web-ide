export default function GlobalLoading() {
    return (
        <div className="flex h-screen w-full flex-col items-center justify-center bg-neutral-100 dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 font-sans gap-3">
            <div className="h-6 w-6 rounded-full border-2 border-neutral-300 dark:border-neutral-700 border-t-blue-600 animate-spin" />
            <div className="flex flex-col items-center gap-0.5">
                <span className="text-xs font-semibold tracking-wide uppercase text-neutral-700 dark:text-neutral-300">
                    Carregando Módulo
                </span>
                <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
                    4diac Web IDE • IEC 61499
                </span>
            </div>
        </div>
    );
}
