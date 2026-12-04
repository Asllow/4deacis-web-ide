"use client";

import { useState, useEffect, useSyncExternalStore } from "react";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import { ReactFlowProvider, type Node, type Edge } from "@xyflow/react";
import { useAuthStore } from "@/entities/session";
import { SystemModelSidebar } from "@/features/device-discovery";
import {
    DeployHeader,
    FlowCanvas,
    RightSidebar,
    projectRepository,
} from "@/features/mesh-editor";

const emptySubscribe = () => () => {};

export default function MeshEditorPage() {
    const params = useParams<{ id: string }>();
    const searchParams = useSearchParams();
    const projectId = params?.id;
    const defaultNameFromQuery = searchParams?.get("name") || "Nova_Malha";

    const [targetIp, setTargetIp] = useState<string | null>(null);
    const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
    const [projectName, setProjectName] = useState(defaultNameFromQuery);
    const [initialFlow, setInitialFlow] = useState<{ nodes: Node[]; edges: Edge[] } | null>(
        null
    );

    const isMounted = useSyncExternalStore(
        emptySubscribe,
        () => true,
        () => false
    );

    const user = useAuthStore((state) => state.user);
    const router = useRouter();

    useEffect(() => {
        if (isMounted && !user) {
            router.push("/login");
        }
    }, [user, router, isMounted]);

    useEffect(() => {
        if (!isMounted || !user || !projectId) return;

        let active = true;
        projectRepository
            .loadProjectById(projectId)
            .then((proj) => {
                if (!active) return;
                if (proj) {
                    setProjectName(proj.name);
                    setInitialFlow({
                        nodes: proj.flowData?.nodes || [],
                        edges: proj.flowData?.edges || [],
                    });
                } else {
                    setProjectName(defaultNameFromQuery);
                    setInitialFlow({ nodes: [], edges: [] });
                }
            })
            .catch(() => {
                if (active) setInitialFlow({ nodes: [], edges: [] });
            });

        return () => {
            active = false;
        };
    }, [isMounted, user, projectId, defaultNameFromQuery]);

    if (!isMounted || !user || !initialFlow) {
        return (
            <div className="flex h-screen w-full flex-col items-center justify-center bg-neutral-100 dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 font-sans gap-3">
                <div className="h-6 w-6 rounded-full border-2 border-neutral-300 dark:border-neutral-700 border-t-blue-600 animate-spin" />
                <span className="text-xs font-mono text-neutral-600 dark:text-neutral-400">
                    Inicializando ambiente IEC 61499...
                </span>
            </div>
        );
    }

    return (
        <ReactFlowProvider>
            <main className="flex h-screen w-full bg-neutral-100 dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 overflow-hidden font-sans transition-colors duration-150">
                <SystemModelSidebar selectedIp={targetIp} onSelectIp={setTargetIp} />

                <section className="flex-1 min-w-0 bg-neutral-100 dark:bg-neutral-950 flex flex-col relative transition-colors duration-150">
                    <DeployHeader projectId={projectId} initialProjectName={projectName} />

                    <div className="flex-1 min-h-0 w-full relative">
                        <FlowCanvas
                            initialNodes={initialFlow.nodes}
                            initialEdges={initialFlow.edges}
                            editingNodeId={editingNodeId}
                            onEditNode={setEditingNodeId}
                        />
                    </div>
                </section>

                <RightSidebar activeTargetIp={targetIp} onEditLuaNode={setEditingNodeId} />
            </main>
        </ReactFlowProvider>
    );
}
