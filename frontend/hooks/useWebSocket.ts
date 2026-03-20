"use client";
import { useEffect, useRef, useState, useCallback } from "react";

export interface Notification {
  id: string;
  type: string;
  message: string;
  streamId?: string;
  severity?: "info" | "warning" | "success" | "error";
  timestamp: number;
}

export interface StreamLiveData {
  streamId: string;
  accruedWei: string;
  timeUntilExhausted: number;
  timestamp: number;
}

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

export function useWebSocket(address: string | null) {
  const [connected, setConnected] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [liveData, setLiveData] = useState<Record<string, StreamLiveData>>({});
  const socketRef = useRef<any>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!address) return;

    // Dynamic import to avoid SSR issues
    import("socket.io-client").then(({ io }) => {
      if (!mountedRef.current) return;

      const socket = io(BACKEND_URL, {
        transports: ["websocket", "polling"],
        reconnectionDelay: 2000,
        reconnectionAttempts: 5,
      });

      socketRef.current = socket;

      socket.on("connect", () => {
        if (!mountedRef.current) return;
        setConnected(true);
        socket.emit("subscribe", { address });
      });

      socket.on("disconnect", () => {
        if (mountedRef.current) setConnected(false);
      });

      socket.on("notification", (notif: Omit<Notification, "id">) => {
        if (!mountedRef.current) return;
        const id = `${notif.type}-${notif.timestamp}-${Math.random()}`;
        setNotifications(prev => [{ ...notif, id }, ...prev].slice(0, 20));
      });

      socket.on("stream:live", (data: StreamLiveData) => {
        if (!mountedRef.current) return;
        setLiveData(prev => ({ ...prev, [data.streamId]: data }));
      });

      socket.on("stream:created", () => {
        if (!mountedRef.current) return;
        // Trigger refresh in consuming component
      });
    }).catch(() => {
      // socket.io not available — degraded mode
      console.warn("WebSocket unavailable — running in degraded mode");
    });

    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, [address]);

  const clearNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  const watchStream = useCallback((streamId: string) => {
    socketRef.current?.emit("watch:stream", { streamId });
  }, []);

  return { connected, notifications, liveData, clearNotification, watchStream };
}
