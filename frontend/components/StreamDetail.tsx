"use client";
import { useState, useEffect } from "react";
import { ethers } from "ethers";
import { StreamWithMetrics } from "../hooks/useStreamFlow";
import { useStreamFlow } from "../hooks/useStreamFlow";
import { useLiveBalance } from "../hooks/useLiveBalance";
import { fetchStreamEvents } from "../hooks/useAnalytics";
import { shortAddress, formatDuration } from "../lib/utils";

interface Props {
  stream: StreamWithMetrics;
  userAddress: string;
  onAction: () => Promise<void>;
  onClose: () => void;
}

const STATUS_LABEL = ["Active", "Cancelled", "Exhausted"];
const STATUS_COLOR = ["var(--emerald)", "var(--amber)", "var(--text-3)"];

export function StreamDetail({ stream, userAddress, onAction, onClose }: Props) {
  const { withdraw, cancelStream, loading, error, txHash } = useStreamFlow();
  const live = useLiveBalance(stream);
  const [confirming, setConfirming] = useState(false);
  const [events, setEvents] = useState<any[]>([]);
  const [tab, setTab] = useState<"info" | "events">("info");

  const isSender = stream.sender.toLowerCase() === userAddress.toLowerCase();
  const isReceiver = stream.receiver.toLowerCase() === userAddress.toLowerCase();
  const isActive = stream.status === 0;
  const isEth = stream.token === ethers.ZeroAddress;

  useEffect(() => {
    fetchStreamEvents(stream.id).then(setEvents);
  }, [stream.id]);

  const handleWithdraw = async () => {
    const ok = await withdraw(stream.id);
    if (ok) await onAction();
  };

  const handleCancel = async () => {
    const ok = await cancelStream(stream.id);
    if (ok) { setConfirming(false); await onAction(); }
  };

  return (
    <div className="card-hi rounded-xl overflow-hidden anim-up" style={{ position: "sticky", top: "4.5rem" }}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-4 py-3"
        style={{ borderBottom: "1px solid var(--border)" }}
      >
        <div className="flex items-center gap-2">
          <span className={`dot ${stream.status === 0 ? "dot-active" : stream.status === 1 ? "dot-cancelled" : "dot-exhausted"}`} />
          <span className="text-xs font-bold uppercase tracking-widest" style={{ color: STATUS_COLOR[stream.status] }}>
            {STATUS_LABEL[stream.status]}
          </span>
        </div>
        <button
          onClick={onClose}
          className="btn btn-ghost text-xs"
          style={{ padding: "0.2rem 0.5rem" }}
        >
          ✕
        </button>
      </div>

      {/* Live counter for receiver */}
      {isReceiver && isActive && (
        <div
          className="px-4 py-4 text-center"
          style={{ background: "rgba(56,189,248,0.04)", borderBottom: "1px solid var(--border)" }}
        >
          <p className="text-xs uppercase tracking-widest mb-1" style={{ color: "var(--text-2)" }}>
            Claimable Balance
          </p>
          <p className="text-3xl font-bold live-num anim-pulse" style={{ color: "var(--cyan)" }}>
            {parseFloat(ethers.formatEther(live)).toFixed(9)}
          </p>
          <p className="text-xs mt-1 mono" style={{ color: "var(--text-3)" }}>
            {isEth ? "ETH" : "tokens"} · ticking every second
          </p>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex" style={{ borderBottom: "1px solid var(--border)" }}>
        {(["info", "events"] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className="flex-1 py-2.5 text-xs font-semibold uppercase tracking-widest transition-colors"
            style={{
              background: "transparent",
              border: "none",
              borderBottom: tab === t ? "2px solid var(--cyan)" : "2px solid transparent",
              color: tab === t ? "var(--cyan)" : "var(--text-2)",
              cursor: "pointer",
              fontFamily: "var(--display)",
            }}
          >
            {t === "events" ? `Events (${events.length})` : "Info"}
          </button>
        ))}
      </div>

      <div className="p-4">
        {tab === "info" ? (
          <InfoTab stream={stream} isEth={isEth} live={live} />
        ) : (
          <EventsTab events={events} />
        )}

        {/* Error / txHash */}
        {error && (
          <div
            className="rounded p-2.5 text-xs mono mt-3"
            style={{ background: "rgba(251,113,133,0.07)", border: "1px solid rgba(251,113,133,0.2)", color: "var(--rose)" }}
          >
            {error}
          </div>
        )}
        {txHash && (
          <p className="text-xs mono mt-2" style={{ color: "var(--text-3)" }}>
            tx: {txHash.slice(0, 22)}...
          </p>
        )}

        {/* Actions */}
        {isActive && (
          <div className="space-y-2 mt-4">
            {isReceiver && (
              <button
                onClick={handleWithdraw}
                disabled={loading || live === 0n}
                className="btn btn-primary w-full"
                style={{ padding: "0.7rem" }}
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="anim-spin inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full" />
                    Withdrawing...
                  </span>
                ) : `Withdraw ${parseFloat(ethers.formatEther(live)).toFixed(6)} ${isEth ? "ETH" : "tok"}`}
              </button>
            )}

            {(isSender || isReceiver) && !confirming && (
              <button
                onClick={() => setConfirming(true)}
                disabled={loading}
                className="btn btn-danger w-full"
                style={{ padding: "0.6rem" }}
              >
                Cancel Stream
              </button>
            )}

            {confirming && (
              <div
                className="rounded-lg p-3.5"
                style={{ background: "rgba(251,113,133,0.05)", border: "1px solid rgba(251,113,133,0.18)" }}
              >
                <p className="text-xs mb-3" style={{ color: "var(--text-2)" }}>
                  {isSender
                    ? "Accrued amount → receiver. Remaining deposit → you."
                    : "Accrued amount → you. Remaining → sender."}
                </p>
                <div className="flex gap-2">
                  <button onClick={handleCancel} disabled={loading} className="btn btn-danger flex-1" style={{ padding: "0.5rem" }}>
                    {loading ? "Cancelling..." : "Confirm"}
                  </button>
                  <button onClick={() => setConfirming(false)} className="btn btn-ghost flex-1" style={{ padding: "0.5rem" }}>
                    Keep
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {!isActive && (
          <div
            className="rounded-lg p-3 text-center text-xs mt-4"
            style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border)", color: "var(--text-3)" }}
          >
            Stream {STATUS_LABEL[stream.status].toLowerCase()} — no actions available
          </div>
        )}
      </div>
    </div>
  );
}

function InfoTab({ stream, isEth, live }: { stream: StreamWithMetrics; isEth: boolean; live: bigint }) {
  const rows: [string, string][] = [
    ["Stream ID", `${stream.id.slice(0, 14)}...`],
    ["NFT Token ID", stream.nftTokenId?.toString() ?? "—"],
    ["From", shortAddress(stream.sender)],
    ["To", shortAddress(stream.receiver)],
    ["Token", isEth ? "ETH (native)" : shortAddress(stream.token)],
    ["Flow rate", `${parseFloat(stream.flowRatePerHour).toFixed(6)} ${isEth ? "ETH" : "tok"}/hr`],
    ["Deposit", `${parseFloat(ethers.formatEther(stream.deposit)).toFixed(6)} ${isEth ? "ETH" : "tok"}`],
    ["Withdrawn", `${parseFloat(ethers.formatEther(stream.totalWithdrawn)).toFixed(6)} ${isEth ? "ETH" : "tok"}`],
    ["Started", new Date(Number(stream.startTime) * 1000).toLocaleString()],
    ...(stream.status === 0 && stream.timeUntilExhausted > 0n
      ? [["Expires in", formatDuration(stream.timeUntilExhausted)] as [string, string]]
      : []),
  ];

  return (
    <>
      <div className="space-y-2 mb-4">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between items-center text-xs">
            <span style={{ color: "var(--text-3)" }}>{label}</span>
            <span className="mono" style={{ color: "var(--text-2)" }}>{value}</span>
          </div>
        ))}
      </div>

      <div className="mb-2">
        <div className="flex justify-between text-xs mono mb-1">
          <span style={{ color: "var(--text-3)" }}>Deposit used</span>
          <span style={{ color: "var(--text-2)" }}>{stream.progressPercent.toFixed(2)}%</span>
        </div>
        <div className="progress-track" style={{ height: "5px" }}>
          <div className="progress-fill" style={{ width: `${stream.progressPercent}%` }} />
        </div>
      </div>
    </>
  );
}

function EventsTab({ events }: { events: any[] }) {
  if (!events.length) {
    return (
      <div className="text-center py-6">
        <p className="text-xs" style={{ color: "var(--text-3)" }}>
          No events indexed yet
        </p>
        <p className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
          Start the backend server to index events
        </p>
      </div>
    );
  }

  const iconFor = (type: string) => {
    if (type.includes("Created")) return "⚡";
    if (type.includes("Withdrawn")) return "💰";
    if (type.includes("Cancelled")) return "❌";
    if (type.includes("Auto")) return "🤖";
    return "📋";
  };

  return (
    <div className="space-y-2">
      {events.map((e, i) => (
        <div
          key={i}
          className="flex items-start gap-2.5 text-xs rounded p-2"
          style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border)" }}
        >
          <span className="text-sm flex-shrink-0">{iconFor(e.eventType || e.type)}</span>
          <div>
            <p className="font-semibold mono" style={{ color: "var(--text)" }}>
              {e.eventType || e.type}
            </p>
            <p style={{ color: "var(--text-3)" }}>
              {new Date(e.timestamp || e.created_at).toLocaleString()}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
