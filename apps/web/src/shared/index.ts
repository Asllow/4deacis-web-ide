/**
 * @module @4diac/web/shared
 * @description API pública da camada `shared` (FSD).
 */

export { httpRequest, type IHttpRequestOptions } from "./api/httpClient";
export { ThemeProvider } from "./ui/ThemeProvider";
export { ThemeToggle } from "./ui/ThemeToggle";
export {
    sanitizeSaveFilename,
    downloadJsonFile,
    buildMeshSavePayload,
    exportMeshSaveFile,
    buildDashboardSavePayload,
    exportDashboardSaveFile,
    parseMeshSaveFile,
    parseDashboardSaveFile,
} from "./lib/saveFile";
