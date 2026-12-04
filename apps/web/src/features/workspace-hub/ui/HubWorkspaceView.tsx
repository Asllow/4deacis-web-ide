"use client";

/**
 * @module @4diac/web/features/workspace-hub/ui/HubWorkspaceView
 * @description Visão principal do Hub de Engenharia e Supervisão (listagem e criação de Malhas IEC 61499 e Painéis SCADA).
 */

import {
    useState,
    useEffect,
    useCallback,
    useRef,
    useSyncExternalStore,
    type ChangeEvent,
} from "react";
import { useRouter } from "next/navigation";
import type { Node, Edge } from "@xyflow/react";
import {
    Cpu,
    LayoutGrid,
    Plus,
    Trash2,
    FolderOpen,
    Clock,
    LogOut,
    Layers,
    Download,
    Upload,
} from "lucide-react";
import {
    ThemeToggle,
    exportMeshSaveFile,
    exportDashboardSaveFile,
    parseMeshSaveFile,
    parseDashboardSaveFile,
} from "@/shared";
import { useAuthStore } from "@/entities/session";
import { useNotificationStore } from "@/entities/notification";
import { isVirtualCanvasNode, projectRepository, type IProjectPayload } from "@/features/mesh-editor";
import {
    dashboardRepository,
    normalizeWidgetLayout,
    type IDashboardPayload,
} from "@/features/scada-dashboard";

const emptySubscribe = () => () => {};

/**
 * Renderiza o Hub Central dividido em duas colunas: Malhas de Controle Distribuído e Painéis Supervisórios (IHM).
 */
export function HubWorkspaceView() {
    const [projects, setProjects] = useState<IProjectPayload[]>([]);
    const [dashboards, setDashboards] = useState<IDashboardPayload[]>([]);
    const [newMeshName, setNewMeshName] = useState("");
    const [newDashboardName, setNewDashboardName] = useState("");
    const [loadingData, setLoadingData] = useState(true);
    const [navigatingLabel, setNavigatingLabel] = useState<string | null>(null);
    const [isImportingMesh, setIsImportingMesh] = useState(false);
    const [isImportingDashboard, setIsImportingDashboard] = useState(false);

    const meshFileInputRef = useRef<HTMLInputElement | null>(null);
    const dashboardFileInputRef = useRef<HTMLInputElement | null>(null);

    const isMounted = useSyncExternalStore(
        emptySubscribe,
        () => true,
        () => false
    );

    const user = useAuthStore((state) => state.user);
    const logout = useAuthStore((state) => state.logout);
    const notify = useNotificationStore((state) => state.notify);
    const askConfirm = useNotificationStore((state) => state.askConfirm);
    const router = useRouter();

    useEffect(() => {
        if (isMounted && !user) {
            router.push("/login");
        }
    }, [user, router, isMounted]);

    const loadUserWorkspace = useCallback(async () => {
        if (!user) return;
        setLoadingData(true);
        try {
            const [userProjects, userDashboards] = await Promise.all([
                projectRepository.loadProjectsByUser(user),
                dashboardRepository.loadDashboardsByUser(user),
            ]);
            setProjects(userProjects);
            setDashboards(userDashboards);
        } catch {
            notify(
                "Falha de leitura",
                "Não foi possível carregar os registros do usuário.",
                "error"
            );
        } finally {
            setLoadingData(false);
        }
    }, [user, notify]);

    useEffect(() => {
        if (isMounted && user) {
            loadUserWorkspace();
        }
    }, [isMounted, user, loadUserWorkspace]);

    const handleCreateMesh = () => {
        if (!user) return;
        const id = `mesh_${user}_${Date.now()}`;
        const name = newMeshName.trim() || `Malha_${projects.length + 1}`;
        setNavigatingLabel(`Abrindo editor de malha (${name})...`);
        router.push(`/mesh/${id}?name=${encodeURIComponent(name)}`);
    };

    const handleOpenMesh = (proj: IProjectPayload) => {
        setNavigatingLabel(`Carregando malha ${proj.name}...`);
        router.push(`/mesh/${proj.id}`);
    };

    const handleDeleteMesh = (id: string, name: string) => {
        askConfirm({
            title: "Excluir Malha de Controle",
            message: `Confirmar a remoção permanente da malha "${name}" do banco de dados?`,
            confirmLabel: "Excluir Malha",
            onConfirm: async () => {
                try {
                    await projectRepository.deleteProject(id);
                    setProjects((prev) => prev.filter((p) => p.id !== id));
                    notify("Malha removida", `O projeto "${name}" foi excluído.`, "info");
                } catch (err) {
                    const msg = err instanceof Error ? err.message : "Erro ao excluir malha.";
                    notify("Erro de operação", msg, "error");
                }
            },
        });
    };

    const handleCreateDashboard = () => {
        if (!user) return;
        const id = `dash_${user}_${Date.now()}`;
        const name = newDashboardName.trim() || `Painel_${dashboards.length + 1}`;
        setNavigatingLabel(`Abrindo painel supervisório (${name})...`);
        router.push(`/dashboard/${id}?name=${encodeURIComponent(name)}`);
    };

    const handleOpenDashboard = (dash: IDashboardPayload) => {
        setNavigatingLabel(`Carregando painel ${dash.name}...`);
        router.push(`/dashboard/${dash.id}`);
    };

    const handleDeleteDashboard = (id: string, name: string) => {
        askConfirm({
            title: "Excluir Painel Supervisório",
            message: `Confirmar a remoção permanente do painel "${name}" do banco de dados?`,
            confirmLabel: "Excluir Painel",
            onConfirm: async () => {
                try {
                    await dashboardRepository.deleteDashboard(id);
                    setDashboards((prev) => prev.filter((d) => d.id !== id));
                    notify("Painel removido", `O painel "${name}" foi excluído.`, "info");
                } catch (err) {
                    const msg = err instanceof Error ? err.message : "Erro ao excluir painel.";
                    notify("Erro de operação", msg, "error");
                }
            },
        });
    };

    const handleExportMesh = (proj: IProjectPayload) => {
        try {
            const filename = exportMeshSaveFile({
                name: proj.name,
                flowData: proj.flowData,
            });
            notify("Save Baixado", `Arquivo "${filename}" exportado.`, "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao exportar save da malha.";
            notify("Falha na Exportação", msg, "error");
        }
    };

    const handleImportMeshFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file || !user) return;

        setIsImportingMesh(true);
        try {
            const imported = await parseMeshSaveFile(file);
            const newProject: IProjectPayload = {
                id: `mesh_${user}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                userId: user,
                name: imported.name,
                flowData: {
                    nodes: imported.flowData.nodes as Node[],
                    edges: imported.flowData.edges as Edge[],
                },
                updatedAt: new Date().toISOString(),
            };
            await projectRepository.saveProject(newProject);
            setProjects((prev) => [newProject, ...prev]);
            notify(
                "Malha Importada",
                `Projeto "${newProject.name}" importado com sucesso.`,
                "success"
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao importar save da malha.";
            notify("Falha na Importação", msg, "error");
        } finally {
            setIsImportingMesh(false);
        }
    };

    const handleExportDashboard = (dash: IDashboardPayload) => {
        try {
            const filename = exportDashboardSaveFile({
                name: dash.name,
                widgets: dash.widgets || [],
            });
            notify("Save Baixado", `Arquivo "${filename}" exportado.`, "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao exportar save do painel.";
            notify("Falha na Exportação", msg, "error");
        }
    };

    const handleImportDashboardFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file || !user) return;

        setIsImportingDashboard(true);
        try {
            const imported = await parseDashboardSaveFile(file);
            const normalizedWidgets = imported.widgets.map((w, i) => normalizeWidgetLayout(w, i));
            const newDashboard: IDashboardPayload = {
                id: `dash_${user}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                userId: user,
                name: imported.name,
                widgets: normalizedWidgets,
                updatedAt: new Date().toISOString(),
            };
            await dashboardRepository.saveDashboard(newDashboard);
            setDashboards((prev) => [newDashboard, ...prev]);
            notify(
                "Painel Importado",
                `Painel "${newDashboard.name}" importado com sucesso.`,
                "success"
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao importar save do painel.";
            notify("Falha na Importação", msg, "error");
        } finally {
            setIsImportingDashboard(false);
        }
    };

    if (!isMounted || !user) return null;

    if (navigatingLabel) {
        return (
            <div className="flex h-screen w-full flex-col items-center justify-center bg-[#f4f5f7] dark:bg-[#0b0c0e] text-neutral-800 dark:text-neutral-200 font-sans gap-3">
                <div className="h-6 w-6 rounded-full border-2 border-neutral-300 dark:border-neutral-700 border-t-neutral-900 dark:border-t-neutral-100 animate-spin" />
                <span className="text-xs font-mono text-neutral-600 dark:text-neutral-400">
                    {navigatingLabel}
                </span>
            </div>
        );
    }

    return (
        <main className="flex flex-col h-screen w-full bg-[#f4f5f7] dark:bg-[#0b0c0e] text-neutral-900 dark:text-neutral-100 font-sans transition-colors duration-150 overflow-hidden">
            <header className="h-14 border-b border-neutral-200/90 dark:border-neutral-800/90 px-6 flex items-center justify-between bg-white dark:bg-[#111317] shrink-0 gap-4">
                <div className="flex items-center gap-3">
                    <div className="h-8 w-8 rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 flex items-center justify-center shadow-2xs">
                        <Cpu size={16} />
                    </div>
                    <span className="font-bold text-sm tracking-tight text-neutral-900 dark:text-neutral-100">
                        4deiacs IDE
                    </span>
                </div>

                <div className="flex items-center gap-3">
                    <span className="text-xs bg-[#f8f9fa] dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 px-3 py-1.5 rounded-lg font-mono text-neutral-700 dark:text-neutral-300">
                        Operador:{" "}
                        <strong className="font-semibold text-neutral-900 dark:text-white">
                            {user}
                        </strong>
                    </span>

                    <ThemeToggle />

                    <button
                        type="button"
                        onClick={logout}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs text-neutral-700 dark:text-neutral-300 font-medium transition-colors duration-150"
                    >
                        <LogOut size={13} />
                        <span className="hidden sm:inline">Sair</span>
                    </button>
                </div>
            </header>

            <div className="flex-1 flex flex-col p-6 overflow-hidden max-w-[1680px] w-full mx-auto">
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-5 overflow-hidden min-h-0">
                    <section className="flex flex-col h-full overflow-hidden bg-white dark:bg-[#111317] rounded-2xl border border-neutral-200/90 dark:border-neutral-800/90 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
                        <div className="p-5 border-b border-neutral-200/80 dark:border-neutral-800/80 flex flex-col gap-4 shrink-0">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="h-9 w-9 rounded-xl bg-neutral-100 dark:bg-neutral-800/90 text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center">
                                        <Cpu size={18} />
                                    </div>
                                    <h2 className="text-base font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                                        Malhas de Controle Distribuído
                                    </h2>
                                </div>
                                <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                                    {projects.length}
                                </span>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                    type="text"
                                    value={newMeshName}
                                    onChange={(e) => setNewMeshName(e.target.value)}
                                    onKeyDown={(e) => e.key === "Enter" && handleCreateMesh()}
                                    placeholder="Identificador da nova malha (ex: Controle_Bomba_01)..."
                                    className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 transition-colors"
                                />
                                <input
                                    ref={meshFileInputRef}
                                    type="file"
                                    accept=".json,application/json"
                                    onChange={handleImportMeshFile}
                                    className="hidden"
                                    aria-label="Importar malha em JSON"
                                />
                                <button
                                    type="button"
                                    onClick={() => meshFileInputRef.current?.click()}
                                    disabled={isImportingMesh}
                                    title="Importar malha a partir de arquivo JSON"
                                    className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-semibold text-xs transition-colors duration-150 shrink-0 disabled:opacity-50"
                                >
                                    <Upload size={14} />
                                    {isImportingMesh ? "Importando..." : "Importar"}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCreateMesh}
                                    className="flex items-center justify-center gap-1.5 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 font-semibold px-4 py-2 rounded-lg text-xs transition-colors duration-150 shrink-0 shadow-2xs"
                                >
                                    <Plus size={14} />
                                    Nova Malha
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3">
                            {loadingData ? (
                                <div className="flex flex-col items-center justify-center py-12 gap-2 text-neutral-400">
                                    <div className="h-5 w-5 rounded-full border-2 border-neutral-300 dark:border-neutral-700 border-t-neutral-700 dark:border-t-neutral-300 animate-spin" />
                                    <span className="text-xs font-mono">
                                        Carregando projetos...
                                    </span>
                                </div>
                            ) : projects.length === 0 ? (
                                <div className="border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl p-10 text-center my-auto">
                                    <Layers size={22} className="mx-auto mb-2 text-neutral-400" />
                                    <p className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                                        Nenhuma malha encontrada
                                    </p>
                                    <p className="text-[11px] text-neutral-400 mt-1">
                                        Inicie uma nova malha acima e salve-a no editor para
                                        listá-la aqui.
                                    </p>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                                    {projects.map((proj) => {
                                        const nodes = proj.flowData?.nodes || [];
                                        const edges = proj.flowData?.edges || [];
                                        const functionBlocks = nodes.filter(
                                            (n) => !isVirtualCanvasNode(n)
                                        );
                                        const unmappedCount = functionBlocks.filter(
                                            (n) => !n.data?.targetIp
                                        ).length;
                                        const isReady =
                                            functionBlocks.length > 0 && unmappedCount === 0;

                                        return (
                                            <div
                                                key={proj.id}
                                                onClick={() => handleOpenMesh(proj)}
                                                className="group p-4 rounded-xl bg-white dark:bg-neutral-900/70 border border-neutral-200/90 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors duration-150 flex flex-col justify-between gap-3.5 cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0 flex-1">
                                                        <h3 className="font-semibold text-sm text-neutral-900 dark:text-neutral-100 truncate tracking-tight">
                                                            {proj.name}
                                                        </h3>
                                                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                                                            <Clock size={11} />
                                                            <span>
                                                                {new Date(
                                                                    proj.updatedAt
                                                                ).toLocaleString("pt-BR", {
                                                                    day: "2-digit",
                                                                    month: "2-digit",
                                                                    year: "numeric",
                                                                    hour: "2-digit",
                                                                    minute: "2-digit",
                                                                })}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <span
                                                            className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                                                                isReady
                                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70"
                                                                    : functionBlocks.length === 0
                                                                      ? "bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700"
                                                                      : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70"
                                                            }`}
                                                        >
                                                            {isReady
                                                                ? "• Alocada"
                                                                : functionBlocks.length === 0
                                                                  ? "• Vazia"
                                                                  : `• ${unmappedCount} s/ IP`}
                                                        </span>

                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleExportMesh(proj);
                                                            }}
                                                            className="p-1.5 rounded-lg border border-transparent hover:border-neutral-200 dark:hover:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors"
                                                            title="Baixar save (JSON)"
                                                            aria-label={`Baixar save JSON da malha ${proj.name}`}
                                                        >
                                                            <Download size={14} />
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleDeleteMesh(
                                                                    proj.id,
                                                                    proj.name
                                                                );
                                                            }}
                                                            className="p-1.5 rounded-lg border border-transparent hover:border-red-200 dark:hover:border-red-900/60 hover:bg-red-50/60 dark:hover:bg-red-950/30 text-neutral-400 hover:text-red-600 transition-colors"
                                                            title="Excluir malha"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2">
                                                    <div className="bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-3 py-2">
                                                        <div className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                                                            Blocos Funcionais
                                                        </div>
                                                        <div className="text-base font-bold tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                                                            {functionBlocks.length}
                                                        </div>
                                                    </div>
                                                    <div className="bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-3 py-2">
                                                        <div className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                                                            Conexões
                                                        </div>
                                                        <div className="text-base font-bold tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                                                            {edges.length}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex items-center justify-between pt-1 border-t border-neutral-100 dark:border-neutral-800/70 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 group-hover:text-neutral-900 dark:group-hover:text-white">
                                                    <span className="font-mono text-[10px] text-neutral-400 truncate max-w-36">
                                                        ID: {proj.id.slice(0, 18)}
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <FolderOpen size={12} />
                                                        Abrir Malha
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </section>

                    <section className="flex flex-col h-full overflow-hidden bg-white dark:bg-[#111317] rounded-2xl border border-neutral-200/90 dark:border-neutral-800/90 shadow-[0_1px_3px_rgba(0,0,0,0.03)]">
                        <div className="p-5 border-b border-neutral-200/80 dark:border-neutral-800/80 flex flex-col gap-4 shrink-0">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="h-9 w-9 rounded-xl bg-neutral-100 dark:bg-neutral-800/90 text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 flex items-center justify-center">
                                        <LayoutGrid size={18} />
                                    </div>
                                    <h2 className="text-base font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
                                        Supervisório e Aquisição de Dados (IHM)
                                    </h2>
                                </div>
                                <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                                    {dashboards.length}
                                </span>
                            </div>

                            <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                    type="text"
                                    value={newDashboardName}
                                    onChange={(e) => setNewDashboardName(e.target.value)}
                                    onKeyDown={(e) =>
                                        e.key === "Enter" && handleCreateDashboard()
                                    }
                                    placeholder="Identificador do novo painel (ex: Supervisao_Caldeira)..."
                                    className="flex-1 px-3.5 py-2 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-neutral-500 transition-colors"
                                />
                                <input
                                    ref={dashboardFileInputRef}
                                    type="file"
                                    accept=".json,application/json"
                                    onChange={handleImportDashboardFile}
                                    className="hidden"
                                    aria-label="Importar painel em JSON"
                                />
                                <button
                                    type="button"
                                    onClick={() => dashboardFileInputRef.current?.click()}
                                    disabled={isImportingDashboard}
                                    title="Importar painel a partir de arquivo JSON"
                                    className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-semibold text-xs transition-colors duration-150 shrink-0 disabled:opacity-50"
                                >
                                    <Upload size={14} />
                                    {isImportingDashboard ? "Importando..." : "Importar"}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCreateDashboard}
                                    className="flex items-center justify-center gap-1.5 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 font-semibold px-4 py-2 rounded-lg text-xs transition-colors duration-150 shrink-0 shadow-2xs"
                                >
                                    <Plus size={14} />
                                    Novo Painel
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3">
                            {loadingData ? (
                                <div className="flex flex-col items-center justify-center py-12 gap-2 text-neutral-400">
                                    <div className="h-5 w-5 rounded-full border-2 border-neutral-300 dark:border-neutral-700 border-t-neutral-700 dark:border-t-neutral-300 animate-spin" />
                                    <span className="text-xs font-mono">Carregando painéis...</span>
                                </div>
                            ) : dashboards.length === 0 ? (
                                <div className="border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl p-10 text-center my-auto">
                                    <LayoutGrid
                                        size={22}
                                        className="mx-auto mb-2 text-neutral-400"
                                    />
                                    <p className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                                        Nenhum painel supervisório encontrado
                                    </p>
                                    <p className="text-[11px] text-neutral-400 mt-1">
                                        Crie um painel acima e salve-o após configurar os
                                        instrumentos.
                                    </p>
                                </div>
                            ) : (
                                <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                                    {dashboards.map((dash) => {
                                        const widgetsList = dash.widgets || [];
                                        const boundTags = new Set(
                                            widgetsList.map((w) => w.address).filter(Boolean)
                                        ).size;

                                        return (
                                            <div
                                                key={dash.id}
                                                onClick={() => handleOpenDashboard(dash)}
                                                className="group p-4 rounded-xl bg-white dark:bg-neutral-900/70 border border-neutral-200/90 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600 transition-colors duration-150 flex flex-col justify-between gap-3.5 cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <div className="min-w-0 flex-1">
                                                        <h3 className="font-semibold text-sm text-neutral-900 dark:text-neutral-100 truncate tracking-tight">
                                                            {dash.name}
                                                        </h3>
                                                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                                                            <Clock size={11} />
                                                            <span>
                                                                {new Date(
                                                                    dash.updatedAt
                                                                ).toLocaleString("pt-BR", {
                                                                    day: "2-digit",
                                                                    month: "2-digit",
                                                                    year: "numeric",
                                                                    hour: "2-digit",
                                                                    minute: "2-digit",
                                                                })}
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        <span
                                                            className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                                                                widgetsList.length > 0
                                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70"
                                                                    : "bg-neutral-100 text-neutral-600 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700"
                                                            }`}
                                                        >
                                                            {widgetsList.length > 0
                                                                ? "• Ativo"
                                                                : "• Vazio"}
                                                        </span>

                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleExportDashboard(dash);
                                                            }}
                                                            className="p-1.5 rounded-lg border border-transparent hover:border-neutral-200 dark:hover:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors"
                                                            title="Baixar save (JSON)"
                                                            aria-label={`Baixar save JSON do painel ${dash.name}`}
                                                        >
                                                            <Download size={14} />
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleDeleteDashboard(
                                                                    dash.id,
                                                                    dash.name
                                                                );
                                                            }}
                                                            className="p-1.5 rounded-lg border border-transparent hover:border-red-200 dark:hover:border-red-900/60 hover:bg-red-50/60 dark:hover:bg-red-950/30 text-neutral-400 hover:text-red-600 transition-colors"
                                                            title="Excluir painel"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-2">
                                                    <div className="bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-3 py-2">
                                                        <div className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                                                            Instrumentos
                                                        </div>
                                                        <div className="text-base font-bold tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                                                            {widgetsList.length}
                                                        </div>
                                                    </div>
                                                    <div className="bg-[#f8f9fa] dark:bg-neutral-950/70 border border-neutral-200/60 dark:border-neutral-800/80 rounded-lg px-3 py-2">
                                                        <div className="text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                                                            Tags Vinculadas
                                                        </div>
                                                        <div className="text-base font-bold tabular-nums text-neutral-900 dark:text-neutral-100 mt-0.5">
                                                            {boundTags}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="flex items-center justify-between pt-1 border-t border-neutral-100 dark:border-neutral-800/70 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 group-hover:text-neutral-900 dark:group-hover:text-white">
                                                    <span className="font-mono text-[10px] text-neutral-400 truncate max-w-36">
                                                        ID: {dash.id.slice(0, 18)}
                                                    </span>
                                                    <span className="flex items-center gap-1">
                                                        <FolderOpen size={12} />
                                                        Abrir Painel
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </section>
                </div>
            </div>
        </main>
    );
}
