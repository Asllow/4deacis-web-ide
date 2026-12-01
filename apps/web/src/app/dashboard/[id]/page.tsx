"use client";

import { useParams, useSearchParams } from "next/navigation";
import { DashboardCanvas } from "@/features/scada-dashboard";

export default function DashboardViewPage() {
    const params = useParams<{ id: string }>();
    const searchParams = useSearchParams();
    const dashboardId = params?.id;
    const defaultNameFromQuery = searchParams?.get("name") || "Novo_Painel";

    return <DashboardCanvas dashboardId={dashboardId} defaultName={defaultNameFromQuery} />;
}
