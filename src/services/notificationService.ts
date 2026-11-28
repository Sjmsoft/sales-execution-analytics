import { supabase } from "../lib/supabase";
import {
  messagingEvents,
  normalizeCommRoleKey,
  playMessageNotificationSound,
  type ChatMessage,
} from "./messagingService";

export type NotificationType =
  | "target"
  | "broadcast"
  | "sale"
  | "visit"
  | "attendance"
  | "system";

export type NotificationPriority = "low" | "normal" | "high" | "urgent";

export type NotificationItem = {
  id: string;
  title: string;
  message: string;
  type: NotificationType;
  priority: NotificationPriority;
  createdAt: string; // ISO string
  isRead: boolean;
  link?: string;
  actionLabel?: string;
  category?: string;
  sender?: string;
  senderId?: string;
  recipientId?: string | null;
  targetRole?: string | null;
  targetRegion?: string | null;
};

export interface NotificationViewerContext {
  userId?: string | null;
  roleKey?: string | null;
  region?: string | null;
  assignedRegions?: string[];
}

export interface NotificationUserPreferences {
  notifSaleAlert: boolean;
  notifTargetAlert: boolean;
  notifWeeklyReport: boolean;
  notifSystemUpdate: boolean;
}

const STORAGE_KEY_PREFIX = "pen_edge_notifications_v2";
const LEGACY_STORAGE_KEY = "pen_edge_notifications_v1";
const PREFS_STORAGE_KEY = "sea_notif_prefs_v1";

let activeViewerContext: NotificationViewerContext = {};
let notifChannel: ReturnType<typeof supabase.channel> | null = null;
const CLIENT_INSTANCE_ID = `notif-client-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

type NotificationListener = (notifications: NotificationItem[]) => void;
const listeners: Set<NotificationListener> = new Set();

function getScopedStorageKey(userId?: string | null): string {
  const uid = (userId || activeViewerContext.userId || "").trim();
  return uid && uid !== "current-user"
    ? `${STORAGE_KEY_PREFIX}_${uid}`
    : STORAGE_KEY_PREFIX;
}

export function getNotificationUserPreferences(): NotificationUserPreferences {
  try {
    const raw =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(PREFS_STORAGE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        notifSaleAlert: parsed.notifSaleAlert ?? true,
        notifTargetAlert: parsed.notifTargetAlert ?? true,
        notifWeeklyReport: parsed.notifWeeklyReport ?? false,
        notifSystemUpdate: parsed.notifSystemUpdate ?? true,
      };
    }
  } catch { }
  return {
    notifSaleAlert: true,
    notifTargetAlert: true,
    notifWeeklyReport: false,
    notifSystemUpdate: true,
  };
}

export function isNotificationAllowedByPreferences(type: NotificationType): boolean {
  const prefs = getNotificationUserPreferences();
  if (type === "sale") return prefs.notifSaleAlert;
  if (type === "target") return prefs.notifTargetAlert;
  if (type === "system") return prefs.notifSystemUpdate;
  return true;
}

export function doesNotificationMatchViewer(
  item: NotificationItem,
  viewer: NotificationViewerContext = activeViewerContext,
): boolean {
  const uid = (viewer.userId || "").trim();
  const viewerRole = normalizeCommRoleKey(viewer.roleKey);
  const viewerRegion = (viewer.region || "").trim().toLowerCase();
  const assignedRegions = Array.isArray(viewer.assignedRegions)
    ? viewer.assignedRegions.map((r) => r.trim().toLowerCase())
    : [];

  // 1. Direct recipient match (or sender viewing their own dispatched alert)
  if (item.recipientId && item.recipientId.trim()) {
    if (!uid || uid === "current-user") return true;
    return item.recipientId === uid;
  }

  // 2. Role target match
  if (item.targetRole && item.targetRole !== "all") {
    const targetNorm = normalizeCommRoleKey(item.targetRole);
    if (
      viewerRole &&
      viewerRole !== "administrator" &&
      viewerRole !== targetNorm &&
      item.senderId !== uid
    ) {
      return false;
    }
  }

  // 3. Region target match
  if (item.targetRegion && item.targetRegion !== "all") {
    const targetReg = item.targetRegion.trim().toLowerCase();
    const isNationalViewer =
      viewerRole === "administrator" ||
      viewerRole === "national_sales_manager" ||
      viewerRole === "hr" ||
      viewerRegion === "national";
    if (
      !isNationalViewer &&
      viewerRegion &&
      viewerRegion !== targetReg &&
      !assignedRegions.includes(targetReg) &&
      item.senderId !== uid
    ) {
      return false;
    }
  }

  return true;
}

function notifyListeners(notifications: NotificationItem[]) {
  listeners.forEach((listener) => {
    try {
      listener(notifications);
    } catch (e) {
      console.error("Error in notification listener:", e);
    }
  });
}

function ensureNotificationRealtimeSync(): void {
  if (typeof window === "undefined") return;
  if (notifChannel) return;

  try {
    notifChannel = supabase.channel("penedge-notifications-hub", {
      config: { broadcast: { self: false } },
    });

    notifChannel
      .on("broadcast", { event: "new_notification" }, ({ payload }) => {
        if (!payload || payload._origin === CLIENT_INSTANCE_ID) return;
        const incoming = payload.notification as NotificationItem | undefined;
        if (!incoming || !incoming.id) return;

        const uid = activeViewerContext.userId;
        // Skip self-sent broadcast echoes
        if (uid && incoming.senderId && incoming.senderId === uid && !incoming.recipientId) {
          return;
        }
        if (!doesNotificationMatchViewer(incoming, activeViewerContext)) {
          return;
        }
        if (!isNotificationAllowedByPreferences(incoming.type)) {
          return;
        }

        const current = getNotifications();
        if (!current.some((n) => n.id === incoming.id)) {
          const next = [{ ...incoming, isRead: false }, ...current];
          saveNotifications(next);
          playMessageNotificationSound(incoming.priority === "urgent");
        }
      })
      .subscribe();

    window.addEventListener("storage", (e: StorageEvent) => {
      if (e.key === getScopedStorageKey()) {
        notifyListeners(getNotifications());
      }
    });
  } catch (err) {
    console.warn("Notification Realtime channel notice:", err);
  }
}

function broadcastNotificationRealtime(item: NotificationItem): void {
  ensureNotificationRealtimeSync();
  if (!notifChannel) return;
  try {
    void notifChannel.send({
      type: "broadcast",
      event: "new_notification",
      payload: {
        notification: item,
        _origin: CLIENT_INSTANCE_ID,
      },
    });
  } catch { }
}

if (typeof window !== "undefined") {
  ensureNotificationRealtimeSync();
}

export function getNotifications(): NotificationItem[] {
  try {
    const key = getScopedStorageKey();
    let raw = localStorage.getItem(key);

    // One-time cleanup of legacy un-scoped key
    if (!raw && key === STORAGE_KEY_PREFIX) {
      raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    }
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const clean = parsed
      .filter(
        (item: NotificationItem) =>
          item && typeof item.id === "string" && !item.id.startsWith("notif-seed-"),
      )
      .filter((item: NotificationItem) =>
        doesNotificationMatchViewer(item, activeViewerContext),
      );

    if (clean.length !== parsed.length) {
      localStorage.setItem(key, JSON.stringify(clean));
    }
    return clean;
  } catch (e) {
    console.error("Failed to parse notifications from localStorage:", e);
    return [];
  }
}

export function saveNotifications(items: NotificationItem[]): void {
  try {
    const key = getScopedStorageKey();
    localStorage.setItem(key, JSON.stringify(items));
    notifyListeners(items);
  } catch (e) {
    console.error("Failed to save notifications to localStorage:", e);
  }
}

/**
 * Sets the active signed-in user context and hydrates persisted notifications
 * from Supabase (`public.app_notifications`) filtered by user ID, role, and region.
 */
export async function syncNotificationsForUser(
  viewer: NotificationViewerContext,
): Promise<NotificationItem[]> {
  ensureNotificationRealtimeSync();
  activeViewerContext = {
    userId: viewer.userId || null,
    roleKey: viewer.roleKey || null,
    region: viewer.region || null,
    assignedRegions: viewer.assignedRegions || [],
  };

  const uid = (viewer.userId || "").trim();
  const localItems = getNotifications();

  if (!uid || uid === "current-user") {
    notifyListeners(localItems);
    return localItems;
  }

  try {
    const { data, error } = await supabase
      .from("app_notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);

    if (!error && Array.isArray(data)) {
      const localMap = new Map<string, NotificationItem>();
      localItems.forEach((item) => localMap.set(item.id, item));

      const mergedMap = new Map<string, NotificationItem>();

      for (const row of data) {
        const readBy: string[] = Array.isArray(row.read_by) ? row.read_by : [];
        const dismissedBy: string[] = Array.isArray(row.dismissed_by)
          ? row.dismissed_by
          : [];

        if (dismissedBy.includes(uid)) {
          continue;
        }

        const localExisting = localMap.get(row.id);
        const item: NotificationItem = {
          id: row.id,
          title: row.title,
          message: row.message,
          type: (row.type as NotificationType) || "system",
          priority: (row.priority as NotificationPriority) || "normal",
          createdAt: row.created_at || new Date().toISOString(),
          isRead: readBy.includes(uid) || Boolean(localExisting?.isRead),
          link: row.link || undefined,
          actionLabel: row.action_label || undefined,
          category: row.category || undefined,
          sender: row.sender_name || undefined,
          senderId: row.sender_id || undefined,
          recipientId: row.recipient_id || null,
          targetRole: row.target_role || null,
          targetRegion: row.target_region || null,
        };

        if (
          doesNotificationMatchViewer(item, activeViewerContext) &&
          isNotificationAllowedByPreferences(item.type)
        ) {
          mergedMap.set(item.id, item);
        }
      }

      // Include any local-only notifications that belong to this user
      for (const loc of localItems) {
        if (!mergedMap.has(loc.id) && doesNotificationMatchViewer(loc, activeViewerContext)) {
          mergedMap.set(loc.id, loc);
        }
      }

      const combined = Array.from(mergedMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      saveNotifications(combined);
      return combined;
    }
  } catch {
    // Fallback to local notifications if offline
  }

  notifyListeners(localItems);
  return localItems;
}

export function getUnreadNotificationsCount(): number {
  const items = getNotifications();
  return items.filter((n) => !n.isRead).length;
}

async function appendUidToNotificationArrayColumn(
  notificationId: string,
  column: "read_by" | "dismissed_by",
): Promise<void> {
  const uid = (activeViewerContext.userId || "").trim();
  if (!uid || uid === "current-user") return;
  try {
    const { data } = await supabase
      .from("app_notifications")
      .select(column)
      .eq("id", notificationId)
      .maybeSingle();
    if (data) {
      const currentArr: string[] = Array.isArray((data as any)[column])
        ? (data as any)[column]
        : [];
      if (!currentArr.includes(uid)) {
        await supabase
          .from("app_notifications")
          .update({ [column]: [...currentArr, uid] })
          .eq("id", notificationId);
      }
    }
  } catch { }
}

async function removeUidFromNotificationReadBy(notificationId: string): Promise<void> {
  const uid = (activeViewerContext.userId || "").trim();
  if (!uid || uid === "current-user") return;
  try {
    const { data } = await supabase
      .from("app_notifications")
      .select("read_by")
      .eq("id", notificationId)
      .maybeSingle();
    if (data && Array.isArray(data.read_by)) {
      const nextArr = data.read_by.filter((id: string) => id !== uid);
      await supabase
        .from("app_notifications")
        .update({ read_by: nextArr })
        .eq("id", notificationId);
    }
  } catch { }
}

export function markNotificationAsRead(id: string): void {
  const items = getNotifications();
  const next = items.map((item) =>
    item.id === id ? { ...item, isRead: true } : item,
  );
  saveNotifications(next);
  void appendUidToNotificationArrayColumn(id, "read_by");
}

export function markNotificationAsUnread(id: string): void {
  const items = getNotifications();
  const next = items.map((item) =>
    item.id === id ? { ...item, isRead: false } : item,
  );
  saveNotifications(next);
  void removeUidFromNotificationReadBy(id);
}

export function markAllNotificationsAsRead(): void {
  const items = getNotifications();
  const unreadIds = items.filter((i) => !i.isRead).map((i) => i.id);
  const next = items.map((item) => ({ ...item, isRead: true }));
  saveNotifications(next);
  unreadIds.forEach((id) => {
    void appendUidToNotificationArrayColumn(id, "read_by");
  });
}

export function clearNotification(id: string): void {
  const items = getNotifications();
  const next = items.filter((item) => item.id !== id);
  saveNotifications(next);
  void appendUidToNotificationArrayColumn(id, "dismissed_by");
}

export function clearAllNotifications(): void {
  const items = getNotifications();
  saveNotifications([]);
  items.forEach((item) => {
    void appendUidToNotificationArrayColumn(item.id, "dismissed_by");
  });
}

export function clearReadNotifications(): void {
  const items = getNotifications();
  const readItems = items.filter((item) => item.isRead);
  const next = items.filter((item) => !item.isRead);
  saveNotifications(next);
  readItems.forEach((item) => {
    void appendUidToNotificationArrayColumn(item.id, "dismissed_by");
  });
}

export function addNotification(
  payload: Omit<NotificationItem, "id" | "createdAt" | "isRead"> & {
    id?: string;
    createdAt?: string;
    isRead?: boolean;
    persistToDb?: boolean;
    broadcastRealtime?: boolean;
  },
): NotificationItem {
  const items = getNotifications();
  const newItem: NotificationItem = {
    id:
      payload.id ||
      `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    title: payload.title,
    message: payload.message,
    type: payload.type || "system",
    priority: payload.priority || "normal",
    createdAt: payload.createdAt || new Date().toISOString(),
    isRead: payload.isRead ?? false,
    link: payload.link,
    actionLabel: payload.actionLabel,
    category: payload.category,
    sender: payload.sender,
    senderId: payload.senderId || activeViewerContext.userId || undefined,
    recipientId: payload.recipientId ?? null,
    targetRole: payload.targetRole ?? null,
    targetRegion: payload.targetRegion ?? null,
  };

  // Only add to the current user's local list if it matches this user AND passes their preference toggles
  if (
    doesNotificationMatchViewer(newItem, activeViewerContext) &&
    isNotificationAllowedByPreferences(newItem.type) &&
    !items.some((i) => i.id === newItem.id)
  ) {
    const next = [newItem, ...items];
    saveNotifications(next);
  }

  // Broadcast live over Supabase Realtime so online recipients receive it immediately
  if (payload.broadcastRealtime !== false) {
    broadcastNotificationRealtime(newItem);
  }

  // Persist to Supabase DB so offline/other-device recipients receive it when they open the app
  if (payload.persistToDb !== false) {
    void (async () => {
      try {
        await supabase.from("app_notifications").upsert(
          {
            id: newItem.id,
            title: newItem.title,
            message: newItem.message,
            type: newItem.type,
            priority: newItem.priority,
            link: newItem.link || null,
            action_label: newItem.actionLabel || null,
            category: newItem.category || null,
            sender_id: newItem.senderId || null,
            sender_name: newItem.sender || null,
            recipient_id: newItem.recipientId || null,
            target_role: newItem.targetRole || null,
            target_region: newItem.targetRegion || null,
            created_at: newItem.createdAt,
          },
          { onConflict: "id" },
        );
      } catch { }
    })();
  }

  return newItem;
}

export function subscribeNotifications(
  listener: NotificationListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Automatically bind incoming real-time push notifications from Messages & Calls into the Notifications Hub
if (typeof window !== "undefined") {
  messagingEvents.on("push_notification", (msg: ChatMessage) => {
    const uid = activeViewerContext.userId;
    // Do not create duplicate self-notification when current user just sent the chat broadcast
    if (uid && msg.senderId === uid) return;

    const targetRole = msg.targetScope?.roleKeys?.[0] || null;
    const targetRegion = msg.targetScope?.regions?.[0] || null;

    addNotification({
      id: `notif-chat-${msg.id}`,
      title:
        msg.priority === "broadcast"
          ? "📢 Management Broadcast"
          : "⚡ Urgent Notice",
      message: `${msg.senderName}: ${msg.content}`,
      type: "broadcast",
      priority: msg.priority === "broadcast" ? "high" : "urgent",
      link: "/messages",
      actionLabel: "Open Messages",
      category: "Broadcast",
      sender: msg.senderName,
      senderId: msg.senderId,
      targetRole,
      targetRegion,
      persistToDb: false,
      broadcastRealtime: false,
    });
  });
}
