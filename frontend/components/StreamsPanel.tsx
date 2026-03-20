"use client";
import { useState, useEffect, useCallback } from "react";
import { useStreamFlow, StreamWithMetrics } from "../hooks/useStreamFlow";
import { useWebSocket } from "../hooks/useWebSocket";
import { StreamCard } from "./StreamCard";
import { StreamDetail } from "./StreamDetail";

interface Props {
  wallet: { address: string | null; signer: any };
  refreshKey: number;
  onRefresh: () => void;
  onNewStream: () => void;
}

export function StreamsPanel({ wallet, refreshKey, onRefresh, onNewStream }: Props) {
  const { getUserStreams } = useStreamFlow();
  const [streams, setStreams] = useState<StreamWithMetrics[]>([]);
  const [selected, setSelected] = useState<StreamWithMetrics | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"all" | "active" | "closed">("all");

  const { connected } = useWebSocket(wallet.address);

  const load = useCallback(async () => {
    if (!wallet.address) return;
    setLoading(true);
    const result = await getUserStreams(wallet.address);
    setStreams(result);
    setLoading(false);
  }, [wallet.address, getUserStreams]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const filtered = streams.filter(s => {
    if (filter === "active") return s.status === 0;
    if (filter === "closed") return s.status !== 0;
    return true;
  });

  const active = streams.filter(s => s.status === 0).length;
  const closed = streams.length - active;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
      {/* Stream list */}
      <div className={selected ? "lg:col-span-3" : "lg:col-span-5"}>
        {/* Controls */}
        <div className="flex items-center justify-between mb-4">
          {/* Filter tabs */}
          <div className="flex gap-1">
            {(["all", "active", "closed"] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className="text-xs px-3 py-1 rounded-md transition-all capitalize"
                style={{
                  background: filter === f ? "rgba(56,189,248,0.1)" : "transparent",
                  border: `1px solid ${filter === f ? "rgba(56,189,248,0.25)" : "var(--border)"}`,
                  color: filter === f ? "var(--cyan)" : "var(--text-2)",
                  cursor: "pointer",
                  fontFamily: "var(--display)",
                  fontWeight: 500,
                }}
              >
                {f} {f === "all" ? `(${streams.length})` : f === "active" ? `(${active})` : `(${closed})`}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <button
              onClick={onRefresh}
              className="btn btn-ghost text-xs"
              style={{ padding: "0.3rem 0.75rem" }}
            >
              ↺ Refresh
            </button>
          </div>
        </div>

        {/* List */}
        {loading ? (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div
                key={i}
                className="card rounded-xl h-28"
                style={{ opacity: 0.5, animation: `pulse 1.5s ease-in-out ${i * 0.15}s infinite` }}
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="card rounded-xl p-12 text-center">
            <p className="text-2xl mb-3">📡</p>
            <p className="font-semibold mb-1" style={{ color: "var(--text)" }}>
              {streams.length === 0 ? "No streams yet" : `No ${filter} streams`}
            </p>
            <p className="text-xs mb-4" style={{ color: "var(--text-2)" }}>
              {streams.length === 0 ? "Create your first stream to start streaming payments" : "Change the filter above"}
            </p>
            {streams.length === 0 && (
              <button onClick={onNewStream} className="btn btn-primary text-xs">
                + Create Stream
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map(stream => (
              <StreamCard
                key={stream.id}
                stream={stream}
                isSelected={selected?.id === stream.id}
                userAddress={wallet.address!}
                onClick={() => setSelected(s => s?.id === stream.id ? null : stream)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Detail panel */}
      {selected && (
        <div className="lg:col-span-2 anim-fade">
          <StreamDetail
            stream={selected}
            userAddress={wallet.address!}
            onAction={async () => {
              await load();
              setSelected(null);
            }}
            onClose={() => setSelected(null)}
          />
        </div>
      )}
    </div>
  );
}
