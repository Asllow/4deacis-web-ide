"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/DeployHeader
 * @description Cabeçalho de operações do editor de malhas (gravação, restauração e transmissão distribuída).
 */

import { useState, useEffect, useCallback, useRef, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { useReactFlow, type Node, type Edge } from "@xyflow/react";
import { Home, Save, RotateCcw, Play, LogOut, Download, Upload } from "lucide-react";
import { ThemeToggle, exportMeshSaveFile, parseMeshSaveFile } from "@/shared";
import { useAuthStore } from "@/entities/session";
import { useNotificationStore } from "@/entities/notification";
import { generateDistributedMesh } from "../lib/meshCompiler";
import { isVirtualCanvasNode, validateMeshVariablesForDeploy } from "../lib/meshVariables";
import { deployMesh } from "../api/deployApi";
import { projectRepository } from "../api/projectApi";
import { useProjectLiveSync } from "../model/useProjectLiveSync";

export interface DeployHeaderProps {
    projectId?: string;
    initialProjectName?: string;
}

/**
 * Barra superior de ações do Editor de Malhas IEC 61499.
 */
export function DeployHeader({
    projectId,
    initialProjectName = "Nova_Malha",
}: DeployHeaderProps) {
    const { getNodes, getEdges, setNodes, setEdges, fitView } = useReactFlow();
    const [isDeploying, setIsDeploying] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [projectName, setProjectName] = useState(initialProjectName);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const user = useAuthStore((state) => state.user);
    const logout = useAuthStore((state) => state.logout);
    const notify = useNotificationStore((state) => state.notify);
    const askConfirm = useNotificationStore((state) => state.askConfirm);
    const router = useRouter();

    const liveStatus = useProjectLiveSync({
        projectId,
        enabled: Boolean(user && projectId),
        onProjectNameChange: setProjectName,
    });

    useEffect(() => {
        if (initialProjectName) {
            setProjectName(initialProjectName);
        }
    }, [initialProjectName]);

    const handleSaveProject = useCallback(async () => {
        if (!user) return;

        const nodes = getNodes();
        const edges = getEdges();
        const activeId = projectId || `proj_${user}_default`;
        const cleanName = projectName.trim() || "Malha_Sem_Titulo";

        setIsSaving(true);
        try {
            await projectRepository.saveProject({
                id: activeId,
                userId: user,
                name: cleanName,
                flowData: { nodes, edges },
                updatedAt: new Date().toISOString(),
            });
            notify(
                "Malha Salva",
                `Projeto "${cleanName}" gravado (${nodes.length} blocos, ${edges.length} conexões).`,
                "success"
            );
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Falha na gravação do projeto.";
            notify("Erro ao Salvar", msg, "error");
        } finally {
            setIsSaving(false);
        }
    }, [user, getNodes, getEdges, projectId, projectName, notify]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                handleSaveProject();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [handleSaveProject]);

    const handleLoadProject = async () => {
        if (!user) return;

        try {
            if (projectId) {
                const proj = await projectRepository.loadProjectById(projectId);
                if (!proj) {
                    notify(
                        "Registro Inexistente",
                        "Esta malha ainda não foi salva no banco de dados.",
                        "warning"
                    );
                    return;
                }
                setProjectName(proj.name);
                setNodes(proj.flowData.nodes || []);
                setEdges(proj.flowData.edges || []);
                notify(
                    "Malha Recarregada",
                    `Estado salvo de "${proj.name}" restaurado.`,
                    "info"
                );
                return;
            }

            const projects = await projectRepository.loadProjectsByUser(user);
            if (projects.length === 0) {
                notify(
                    "Sem Projetos",
                    "Nenhum projeto salvo encontrado para o operador atual.",
                    "warning"
                );
                return;
            }

            const latestProject = projects[0];
            setProjectName(latestProject.name);
            setNodes(latestProject.flowData.nodes || []);
            setEdges(latestProject.flowData.edges || []);
            notify("Malha Carregada", `Projeto "${latestProject.name}" carregado.`, "info");
        } catch {
            notify(
                "Erro de Leitura",
                "Não foi possível recuperar a malha do banco de dados.",
                "error"
            );
        }
    };

    const handleExportJson = () => {
        try {
            const filename = exportMeshSaveFile({
                name: projectName.trim() || "Malha_Sem_Titulo",
                flowData: {
                    nodes: getNodes(),
                    edges: getEdges(),
                },
            });
            notify("Save Baixado", `Arquivo "${filename}" exportado.`, "success");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao exportar save da malha.";
            notify("Falha na Exportação", msg, "error");
        }
    };

    const handleImportJsonFile = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;

        try {
            const imported = await parseMeshSaveFile(file);
            const applyImport = () => {
                setProjectName(imported.name);
                setNodes(imported.flowData.nodes as Node[]);
                setEdges(imported.flowData.edges as Edge[]);
                requestAnimationFrame(() => fitView({ padding: 0.2, duration: 250 }));
                notify(
                    "Save Carregado",
                    `Malha "${imported.name}" carregada no canvas. Clique em Salvar para gravar no banco.`,
                    "success"
                );
            };

            if (getNodes().length > 0 || getEdges().length > 0) {
                askConfirm({
                    title: "Substituir Malha Atual",
                    message: `Carregar o save "${imported.name}" substituirá os blocos e conexões atuais no canvas. Deseja continuar?`,
                    confirmLabel: "Substituir",
                    onConfirm: applyImport,
                });
            } else {
                applyImport();
            }
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Erro ao importar save da malha.";
            notify("Falha na Importação", msg, "error");
        }
    };

    const handleDeploy = async () => {
        const nodes = getNodes();
        const edges = getEdges();
        const functionBlocks = nodes.filter((n) => !isVirtualCanvasNode(n));

        if (functionBlocks.length === 0) {
            notify(
                "Malha Vazia",
                "Insira blocos funcionais antes de transmitir para o controlador.",
                "warning"
            );
            return;
        }

        const unmappedNodes = functionBlocks.filter((n) => !n.data?.targetIp);
        if (unmappedNodes.length > 0) {
            notify(
                "Transmissão Bloqueada",
                `${unmappedNodes.length} bloco(s) sem controlador atribuído. Mapeie todos os blocos antes do envio.`,
                "warning"
            );
            return;
        }

        const variableErrors = validateMeshVariablesForDeploy(nodes);
        if (variableErrors.length > 0) {
            const extra =
                variableErrors.length > 1 ? ` (+${variableErrors.length - 1} erro(s))` : "";
            notify("Variáveis Inválidas", `${variableErrors[0]}${extra}`, "error");
            return;
        }

        let deployments;
        try {
            deployments = generateDistributedMesh(nodes, edges);
        } catch (err) {
            const msg =
                err instanceof Error ? err.message : "Erro ao compilar a malha para envio.";
            notify("Falha de Compilação", msg, "error");
            return;
        }

        if (deployments.length === 0) {
            notify("Transmissão Cancelada", "Nenhum destino válido identificado.", "warning");
            return;
        }

        setIsDeploying(true);

        try {
            await Promise.all(deployments.map((dep) => deployMesh(dep.ip, dep.payload)));

            notify(
                "Malha Transmitida",
                `Topologia enviada para ${deployments.length} controlador(es) ESP32.`,
                "success"
            );
        } catch (err) {
            const errorMessage =
                err instanceof Error ? err.message : "Erro de comunicação com o controlador.";
            notify("Falha de Transmissão", errorMessage, "error");
        } finally {
            setIsDeploying(false);
        }
    };

    return (
        <header className="@container w-full min-w-0 h-14 border-b border-neutral-200/90 dark:border-neutral-800/90 flex items-center px-4 @[900px]:px-5 justify-between bg-white dark:bg-[#111317] transition-colors duration-150 shrink-0 gap-2.5 @[900px]:gap-4">
            <div className="flex items-center gap-2 @[900px]:gap-3 min-w-0 flex-1">
                <button
                    type="button"
                    onClick={() => router.push("/")}
                    aria-label="Voltar para a Página Inicial"
                    className="flex items-center gap-1.5 px-2.5 @[900px]:px-3 py-1.5 text-xs font-semibold rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 transition-colors duration-150 whitespace-nowrap shrink-0"
                    title="Voltar para a Página Inicial"
                >
                    <Home size={13} />
                    <span className="hidden @[860px]:inline">Página Inicial</span>
                </button>

                <div className="hidden @[620px]:block h-4 w-px bg-neutral-200 dark:bg-neutral-800 shrink-0" />

                <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="hidden @[760px]:inline text-[11px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
                        Projeto:
                    </span>
                    <input
                        type="text"
                        value={projectName}
                        onChange={(e) => setProjectName(e.target.value)}
                        placeholder="Identificador da malha..."
                        className="px-2.5 py-1.5 text-xs font-mono font-semibold rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-neutral-500 min-w-24 flex-1 max-w-52 transition-colors"
                    />
                    {projectId && (
                        <span
                            title={
                                liveStatus === "live"
                                    ? "Sincronização ao vivo (SSE) conectada — alterações via MCP aparecem automaticamente"
                                    : liveStatus === "reconnecting"
                                      ? "Reconectando stream ao vivo (SSE)..."
                                      : liveStatus === "connecting"
                                        ? "Conectando ao stream ao vivo (SSE)..."
                                        : "Sincronização ao vivo desconectada"
                            }
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-[10px] font-mono border whitespace-nowrap shrink-0 ${
                                liveStatus === "live"
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                                    : liveStatus === "reconnecting" || liveStatus === "connecting"
                                      ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                                      : "bg-neutral-100 text-neutral-500 border-neutral-200 dark:bg-neutral-900 dark:text-neutral-400 dark:border-neutral-800"
                            }`}
                        >
                            <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                    liveStatus === "live"
                                        ? "bg-emerald-500 animate-pulse"
                                        : liveStatus === "reconnecting" || liveStatus === "connecting"
                                          ? "bg-amber-500 animate-pulse"
                                          : "bg-neutral-400"
                                }`}
                            />
                            <span className="hidden @[560px]:inline">
                                {liveStatus === "live"
                                    ? "Live"
                                    : liveStatus === "reconnecting"
                                      ? "Reconectando..."
                                      : liveStatus === "connecting"
                                        ? "Conectando..."
                                        : "Offline"}
                            </span>
                        </span>
                    )}
                </div>
            </div>

            <div className="flex items-center gap-1.5 @[900px]:gap-2.5 shrink-0">
                <ThemeToggle />

                <div className="flex items-center gap-1 @[900px]:gap-1.5 border-x border-neutral-200 dark:border-neutral-800 px-2 @[900px]:px-2.5">
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".json,application/json"
                        onChange={handleImportJsonFile}
                        className="hidden"
                        aria-label="Importar save de malha em JSON"
                    />
                    <button
                        type="button"
                        onClick={handleSaveProject}
                        disabled={isSaving}
                        title="Salvar malha no banco de dados (Ctrl+S)"
                        aria-label="Salvar malha no banco de dados"
                        className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-2.5 @[900px]:px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors duration-150 disabled:opacity-50 whitespace-nowrap"
                    >
                        <Save size={13} />
                        <span className="hidden @[660px]:inline">
                            {isSaving ? "Gravando..." : "Salvar"}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={handleLoadProject}
                        title="Restaurar última versão salva"
                        aria-label="Restaurar última versão salva"
                        className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-2.5 @[900px]:px-3 py-1.5 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap"
                    >
                        <RotateCcw size={13} />
                        <span className="hidden @[740px]:inline">Restaurar</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleExportJson}
                        title="Baixar save da malha (JSON)"
                        aria-label="Baixar save da malha em JSON"
                        className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-2.5 @[900px]:px-3 py-1.5 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap"
                    >
                        <Download size={13} />
                        <span className="hidden @[1040px]:inline">Exportar</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        title="Importar save de malha (JSON)"
                        aria-label="Importar save de malha em JSON"
                        className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-2.5 @[900px]:px-3 py-1.5 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap"
                    >
                        <Upload size={13} />
                        <span className="hidden @[1040px]:inline">Importar</span>
                    </button>
                </div>

                <button
                    type="button"
                    onClick={handleDeploy}
                    disabled={isDeploying}
                    title="Transmitir malha para os controladores"
                    aria-label="Transmitir malha para os controladores"
                    className="flex items-center gap-1.5 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 px-3 @[900px]:px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors duration-150 disabled:opacity-50 disabled:cursor-wait shadow-2xs whitespace-nowrap"
                >
                    <Play size={13} />
                    <span className="hidden @[520px]:inline">
                        {isDeploying ? "Transmitindo..." : "Transmitir Malha"}
                    </span>
                </button>

                {user && (
                    <button
                        type="button"
                        onClick={logout}
                        title="Encerrar sessão"
                        aria-label="Encerrar sessão"
                        className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 transition-colors duration-150 shrink-0"
                    >
                        <LogOut size={13} />
                    </button>
                )}
            </div>
        </header>
    );
}
