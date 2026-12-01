/**
 * @module @4diac/web/features/scada-dashboard/api/dashboardApi
 * @description Repositório HTTP do cliente para persistência e consulta de painéis supervisórios SCADA.
 */

import type {
    IDashboardPayload,
    IWidgetConfig,
    IWidgetLayout,
    WidgetType,
} from "@4diac/shared";
import { httpRequest } from "@/shared";

/**
 * Contrato de operações de persistência de painéis supervisórios no cliente.
 */
export interface IDashboardRepository {
    saveDashboard(payload: IDashboardPayload): Promise<void>;
    loadDashboardsByUser(userId: string): Promise<IDashboardPayload[]>;
    loadDashboardById(id: string): Promise<IDashboardPayload | null>;
    deleteDashboard(id: string): Promise<void>;
}

/**
 * Implementação HTTP do repositório de painéis supervisórios que consome `/api/dashboards`.
 */
export class HttpDashboardRepository implements IDashboardRepository {
    public async saveDashboard(payload: IDashboardPayload): Promise<void> {
        await httpRequest<{ status: string }>("/api/dashboards", {
            method: "POST",
            json: payload,
        });
    }

    public async loadDashboardsByUser(userId: string): Promise<IDashboardPayload[]> {
        const data = await httpRequest<{ dashboards?: IDashboardPayload[] }>(
            `/api/dashboards?userId=${encodeURIComponent(userId)}`,
            { method: "GET", cache: "no-store" }
        );
        return data.dashboards || [];
    }

    public async loadDashboardById(id: string): Promise<IDashboardPayload | null> {
        try {
            const data = await httpRequest<{ dashboard?: IDashboardPayload | null }>(
                `/api/dashboards?id=${encodeURIComponent(id)}`,
                { method: "GET", cache: "no-store" }
            );
            return data.dashboard || null;
        } catch {
            return null;
        }
    }

    public async deleteDashboard(id: string): Promise<void> {
        await httpRequest<{ status: string }>(`/api/dashboards?id=${encodeURIComponent(id)}`, {
            method: "DELETE",
        });
    }
}

export const dashboardRepository: IDashboardRepository = new HttpDashboardRepository();
export type { IDashboardPayload, IWidgetConfig, IWidgetLayout, WidgetType };
