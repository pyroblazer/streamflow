"use client";
import { createContext, useContext, useState, useCallback, ReactNode } from "react";
import { Notification } from "../hooks/useWebSocket";

interface NotifCtx {
  notifications: Notification[];
  addNotification: (n: Omit<Notification, "id">) => void;
  removeNotification: (id: string) => void;
}

const Ctx = createContext<NotifCtx>({
  notifications: [],
  addNotification: () => {},
  removeNotification: () => {},
});

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const addNotification = useCallback((n: Omit<Notification, "id">) => {
    const id = `${n.type}-${Date.now()}-${Math.random()}`;
    setNotifications(prev => [{ ...n, id }, ...prev].slice(0, 8));
    // Auto-dismiss after 6s
    setTimeout(() => {
      setNotifications(prev => prev.filter(x => x.id !== id));
    }, 6000);
  }, []);

  const removeNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(x => x.id !== id));
  }, []);

  return (
    <Ctx.Provider value={{ notifications, addNotification, removeNotification }}>
      {children}
      <ToastStack notifications={notifications} onDismiss={removeNotification} />
    </Ctx.Provider>
  );
}

export const useNotifications = () => useContext(Ctx);

// ─── Toast Stack ──────────────────────────────────────────────────────────────

function ToastStack({ notifications, onDismiss }: { notifications: Notification[]; onDismiss: (id: string) => void }) {
  if (!notifications.length) return null;

  const typeColor = (type: string, severity?: string) => {
    if (severity === "warning") return "var(--amber)";
    if (severity === "error") return "var(--rose)";
    if (type.includes("created") || type.includes("success")) return "var(--emerald)";
    return "var(--cyan)";
  };

  const typeIcon = (type: string) => {
    if (type.includes("low_balance") || type.includes("warning")) return "⚠️";
    if (type.includes("cancel")) return "❌";
    if (type.includes("withdraw")) return "💰";
    if (type.includes("created") || type.includes("incoming")) return "⚡";
    return "🔔";
  };

  return (
    <div
      className="fixed bottom-4 right-4 flex flex-col gap-2 z-50"
      style={{ maxWidth: "340px", width: "100%" }}
    >
      {notifications.map((n) => (
        <div
          key={n.id}
          className="toast flex items-start gap-3"
          style={{ borderLeftColor: typeColor(n.type, n.severity), borderLeftWidth: "3px" }}
        >
          <span className="text-base flex-shrink-0">{typeIcon(n.type)}</span>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold" style={{ color: typeColor(n.type, n.severity) }}>
              {n.type.replace(/_/g, " ").toUpperCase()}
            </p>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-2)" }}>
              {n.message}
            </p>
          </div>
          <button
            onClick={() => onDismiss(n.id)}
            className="text-xs flex-shrink-0 mt-0.5"
            style={{ color: "var(--text-3)", cursor: "pointer", background: "none", border: "none" }}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
