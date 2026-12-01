/**
 * @module @4diac/web/entities/notification
 * @description API pública da entidade `notification`.
 */

export {
    useNotificationStore,
    type NotificationSeverity,
    type INotificationItem,
    type IConfirmDialogState,
    type INotificationState,
} from "./model/notificationStore";
export { NotificationOverlay } from "./ui/NotificationOverlay";
