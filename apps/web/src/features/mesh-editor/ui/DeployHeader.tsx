"use client";

/**
 * @module @4diac/web/features/mesh-editor/ui/DeployHeader
 * @description Cabeçalho de operações do editor de malhas (gravação, restauração e transmissão distribuída).
 */

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useReactFlow } from "@xyflow/react";
import { Home, Save, RotateCcw, Play, LogOut } from "lucide-react";
import { ThemeToggle } from "@/shared";
import { useAuthStore } from "@/entities/session";
import { useNotificationStore } from "@/entities/notification";
import { generateDistributedMesh } from "../lib/meshCompiler";
import { isVirtualCanvasNode, validateMeshVariablesForDeploy } from "../lib/meshVariables";
import { deployMesh } from "../api/deployApi";
import { projectRepository } from "../api/projectApi";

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
    const { getNodes, getEdges, setNodes, setEdges } = useReactFlow();
    const [isDeploying, setIsDeploying] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [projectName, setProjectName] = useState(initialProjectName);

    const user = useAuthStore((state) => state.user);
    const logout = useAuthStore((state) => state.logout);
    const notify = useNotificationStore((state) => state.notify);
    const router = useRouter();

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

        const deployments = generateDistributedMesh(nodes, edges);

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
        <header className="h-14 border-b border-neutral-200/90 dark:border-neutral-800/90 flex items-center px-5 justify-between bg-white dark:bg-[#111317] transition-colors duration-150 shrink-0 gap-4">
            <div className="flex items-center gap-3">
                <button
                    type="button"
                    onClick={() => router.push("/")}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 transition-colors duration-150 whitespace-nowrap"
                    title="Voltar para a Página Inicial"
                >
                    <Home size={13} />
                    Página Inicial
                </button>

                <div className="h-4 w-px bg-neutral-200 dark:bg-neutral-800" />

                <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                        Projeto:
                    </span>
                    <input
                        type="text"
                        value={projectName}
                        onChange={(e) => setProjectName(e.target.value)}
                        placeholder="Identificador da malha..."
                        className="px-3 py-1.5 text-xs font-mono font-semibold rounded-lg border border-neutral-200 dark:border-neutral-800 bg-[#f8f9fa] dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-neutral-500 w-56 transition-colors"
                    />
                </div>
            </div>

            <div className="flex items-center gap-2.5">
                <ThemeToggle />

                <div className="flex items-center gap-1.5 border-x border-neutral-200 dark:border-neutral-800 px-2.5">
                    <button
                        type="button"
                        onClick={handleSaveProject}
                        disabled={isSaving}
                        title="Salvar malha no banco de dados (Ctrl+S)"
                        className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors duration-150 disabled:opacity-50 whitespace-nowrap"
                    >
                        <Save size={13} />
                        {isSaving ? "Gravando..." : "Salvar"}
                    </button>
                    <button
                        type="button"
                        onClick={handleLoadProject}
                        title="Restaurar última versão salva"
                        className="flex items-center gap-1.5 bg-[#f8f9fa] hover:bg-neutral-200/70 dark:bg-neutral-900 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors duration-150 whitespace-nowrap"
                    >
                        <RotateCcw size={13} />
                        Restaurar
                    </button>
                </div>

                <button
                    type="button"
                    onClick={handleDeploy}
                    disabled={isDeploying}
                    className="flex items-center gap-1.5 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 text-white dark:text-neutral-900 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors duration-150 disabled:opacity-50 disabled:cursor-wait shadow-2xs whitespace-nowrap"
                >
                    <Play size={13} />
                    {isDeploying ? "Transmitindo..." : "Transmitir Malha"}
                </button>

                {user && (
                    <button
                        type="button"
                        onClick={logout}
                        title="Encerrar sessão"
                        className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-red-600 hover:border-red-300 dark:hover:border-red-800 transition-colors duration-150"
                    >
                        <LogOut size={13} />
                    </button>
                )}
            </div>
        </header>
    );
}
