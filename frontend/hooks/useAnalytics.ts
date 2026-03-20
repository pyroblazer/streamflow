"use client";
import { useState, useEffect, useCallback } from "react";

export interface ProtocolStats {
  totalStreams: number;
  activeStreams: number;
  totalVolumeEth: string;
  totalWithdrawnEth: string;
  ethFeesAccumulated: string;
  totalNftsIssued: number;
  indexedStreams: number;
}

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:4000";

export function useAnalytics() {
  const [stats, setStats] = useState<ProtocolStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [backendOnline, setBackendOnline] = useState(false);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, healthRes] = await Promise.allSettled([
        fetch(`${BACKEND_URL}/api/stats`),
        fetch(`${BACKEND_URL}/health`),
      ]);

      if (healthRes.status === "fulfilled" && healthRes.value.ok) {
        setBackendOnline(true);
      }

      if (statsRes.status === "fulfilled" && statsRes.value.ok) {
        const data = await statsRes.value.json();
        setStats(data);
      }
    } catch {
      setBackendOnline(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
    const interval = setInterval(fetchStats, 15000); // refresh every 15s
    return () => clearInterval(interval);
  }, [fetchStats]);

  return { stats, loading, backendOnline, refresh: fetchStats };
}

export async function fetchUserStreams(address: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/streams/user/${address}`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchStreamEvents(streamId: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/stream/${streamId}/events`);
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}
