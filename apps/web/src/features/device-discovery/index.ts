/**
 * @module @4diac/web/features/device-discovery
 * @description API pública da feature `device-discovery`.
 */

export { fetchDiscoveredDevices, provisionDevice } from "./api/deviceApi";
export { useDeviceScanner } from "./model/useDeviceScanner";
export { SystemModelSidebar, type ISystemModelSidebarProps } from "./ui/SystemModelSidebar";
