/**
 * @module @4diac/web/features/scada-dashboard
 * @description API pública da feature `scada-dashboard`.
 */

export {
    dashboardRepository,
    HttpDashboardRepository,
    type IDashboardRepository,
    type IDashboardPayload,
    type IWidgetConfig,
    type IWidgetLayout,
    type WidgetType,
} from "./api/dashboardApi";
export {
    fetchTelemetryChannels,
    fetchChannelHistory,
    fetchChannelHistoryWithMeta,
    fetchAllChannelHistory,
    updateChannelPersistence,
    publishTelemetryPacket,
    fetchAdaptersState,
    openUdpListenerPort,
    closeUdpListenerPort,
    startMqttBrokerPort,
    stopMqttBrokerPort,
    triggerModbusRead,
    sendTelemetryCommand,
} from "./api/telemetryApi";
export {
    GRID_COLS,
    ROW_HEIGHT,
    GRID_GAP,
    MIN_W,
    MIN_H,
    normalizeWidgetLayout,
    type IInteractionState,
} from "./model/useDashboardGrid";
export {
    TelemetryWidgetCard,
    type TelemetryWidgetCardProps,
    type ResizeDirection,
} from "./ui/TelemetryWidgetCard";
export {
    WidgetStoreSidebar,
    WIDGET_CATALOG,
    type WidgetStoreSidebarProps,
    type IWidgetStoreItem,
} from "./ui/WidgetStoreSidebar";
export { DashboardCanvas, type DashboardCanvasProps } from "./ui/DashboardCanvas";
