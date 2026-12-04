/**
 * @module @4diac/web/features/mesh-editor
 * @description API pública da feature `mesh-editor`.
 */

export {
    projectRepository,
    HttpProjectRepository,
    PROJECT_TAB_CLIENT_ID,
    type IProjectPayload,
    type IProjectRepository,
} from "./api/projectApi";
export {
    useProjectLiveSync,
    type LiveSyncStatus,
    type UseProjectLiveSyncOptions,
} from "./model/useProjectLiveSync";
export { deployMesh } from "./api/deployApi";
export {
    generateDistributedMesh,
    type IBlockPayload,
    type IConnectionPayload,
    type IDeployPayload,
} from "./lib/meshCompiler";
export {
    VARIABLE_PLACEHOLDER_REGEX,
    RAW_PLACEHOLDER_REGEX,
    VALID_VARIABLE_NAME_REGEX,
    isVirtualCanvasNode,
    hasVariablePlaceholder,
    extractMeshVariableEntries,
    extractMeshVariables,
    findDuplicateVariableNames,
    resolveTemplateString,
    resolveConfigValue,
    resolveTargetIpValue,
    resolveLuaScript,
    validateMeshVariablesForDeploy,
    type IMeshVariableItem,
    type ITemplateResolution,
    type IConfigValueResolution,
} from "./lib/meshVariables";
export { useFlowDrop } from "./model/useFlowDrop";
export { WireRoutingProvider, useWireRoute, useWireDragControl } from "./model/WireRoutingContext";
export {
    WIRE_GRID_SIZE,
    OBSTACLE_MARGIN,
    PORT_STUB_LENGTH,
    LANE_SPACING,
    CORNER_RADIUS,
    HOP_RADIUS,
    snapToWireGrid,
    simplifyOrthogonalPoints,
    segmentIntersectsRectInterior,
    computeSafePortStub,
    buildManualOrthogonalPolyline,
    buildOrthogonalSvgPath,
    computeAllWireRoutes,
    extractEditableWaypointsFromPolyline,
    dragOrthogonalSegment,
    insertBreakpointOnSegment,
    splitSegmentWithJog,
    moveWaypoint,
    removeWaypoint,
    type Point,
    type WireSide,
    type ObstacleRect,
    type WireSegment,
    type WireRouteInput,
    type WireCrossing,
    type WireRouteResult,
    type ComputeWireRoutesOptions,
} from "./lib/wireRouter";
export { SmartWireEdge } from "./ui/SmartWireEdge";
export { BlockCatalog } from "./ui/BlockCatalog";
export { CanvasTextNode } from "./ui/CanvasTextNode";
export { VariableTableNode } from "./ui/VariableTableNode";
export { PropertiesPanel, type PropertiesPanelProps } from "./ui/PropertiesPanel";
export { LuaEditorModal, type LuaEditorModalProps } from "./ui/LuaEditorModal";
export { RightSidebar, type RightSidebarProps } from "./ui/RightSidebar";
export { DeployHeader, type DeployHeaderProps } from "./ui/DeployHeader";
export { FlowCanvas, type FlowCanvasProps } from "./ui/FlowCanvas";
