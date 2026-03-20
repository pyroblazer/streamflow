"use client";
import { ethers } from "ethers";
import { StreamWithMetrics } from "../hooks/useStreamFlow";
import { useLiveBalance } from "../hooks/useLiveBalance";
import { shortAddress } from "../lib/utils";

interface Props {
  stream: StreamWithMetrics;
  isSelected: boolean;
  userAddress: string;
  onClick: () => void;
}

const STATUS = ["Active", "Cancelled", "Exhausted"];
const STATUS_DOT = ["dot-active", "dot-cancelled", "dot-exhausted"];
const STATUS_COLOR = ["var(--emerald)", "var(--amber)", "var(--text-3)"];

export function StreamCard({ stream, isSelected, userAddress, onClick }: Props) {
  const live = useLiveBalance(stream);
  const isSender = stream.sender.toLowerCase() === userAddress.toLowerCase();
  const isReceiver = stream.receiver.toLowerCase() === userAddress.toLowerCase();
  const isEth = stream.token === ethers.ZeroAddress;

  return (
    <div
      onClick={onClick}
      className="card rounded-xl p-4 cursor-pointer transition-all"
      style={{
        border: isSelected ? "1px solid rgba(56,189,248,0.35)" : "1px solid var(--border)",
        background: isSelected ? "rgba(56,189,248,0.03)" : "var(--surface)",
        boxShadow: isSelected ? "0 0 24px rgba(56,189,248,0.06)" : "none",
      }}
    >
      {/* Top row */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className={`dot ${STATUS_DOT[stream.status]}`} />
          <span
            className="text-xs font-semibold uppercase tracking-widest"
            style={{ color: STATUS_COLOR[stream.status] }}
          >
            {STATUS[stream.status]}
          </span>

          {isSender && (
            <span
              className="text-xs px-1.5 py-0.5 rounded mono"
              style={{ background: "var(--violet-dim)", border: "1px solid rgba(167,139,250,0.2)", color: "var(--violet)" }}
            >
              Sending
            </span>
          )}
          {isReceiver && (
            <span
              className="text-xs px-1.5 py-0.5 rounded mono"
              style={{ background: "var(--cyan-dim)", border: "1px solid rgba(56,189,248,0.2)", color: "var(--cyan)" }}
            >
              Receiving
            </span>
          )}
          {!isEth && (
            <span
              className="text-xs px-1.5 py-0.5 rounded mono"
              style={{ background: "rgba(251,191,36,0.08)", border: "1px solid rgba(251,191,36,0.2)", color: "var(--amber)" }}
            >
              ERC20
            </span>
          )}
        </div>
        <span className="text-xs mono" style={{ color: "var(--text-3)" }}>
          #{stream.id.slice(2, 8)}
        </span>
      </div>

      {/* Flow arrow */}
      <div className="flex items-center gap-2 mb-3 text-xs mono">
        <span style={{ color: "var(--text-2)" }}>{shortAddress(stream.sender)}</span>
        <div className="flex-1 relative h-px" style={{ background: "var(--border)" }}>
          {stream.status === 0 && (
            <div
              className="absolute inset-y-0 left-0"
              style={{
                background: "linear-gradient(90deg, var(--cyan), var(--violet))",
                width: `${stream.progressPercent}%`,
                transition: "width 1s linear",
              }}
            />
          )}
        </div>
        <span style={{ color: "var(--text-2)" }}>{shortAddress(stream.receiver)}</span>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-2">
        <Stat
          label="Rate"
          value={parseFloat(stream.flowRatePerHour).toFixed(5)}
          unit={isEth ? "ETH/hr" : "tok/hr"}
          color="var(--text)"
        />
        <Stat
          label={isReceiver ? "Claimable" : "Accrued"}
          value={parseFloat(ethers.formatEther(live)).toFixed(7)}
          unit={isEth ? "ETH" : "tok"}
          color={stream.status === 0 ? "var(--emerald)" : "var(--text-3)"}
          live={stream.status === 0}
        />
        <Stat
          label="Deposit"
          value={parseFloat(ethers.formatEther(stream.deposit)).toFixed(4)}
          unit={isEth ? "ETH" : "tok"}
          color="var(--text)"
        />
      </div>

      {/* Progress */}
      <div className="mt-3">
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${stream.progressPercent}%` }} />
        </div>
        <div className="flex justify-between text-xs mono mt-1" style={{ color: "var(--text-3)" }}>
          <span>{stream.progressPercent.toFixed(1)}% used</span>
          {stream.status === 0 && stream.timeUntilExhausted > 0n && (
            <span style={{ color: "var(--text-2)" }}>
              ~{Math.floor(Number(stream.timeUntilExhausted) / 3600)}h left
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({
  label, value, unit, color, live = false,
}: { label: string; value: string; unit: string; color: string; live?: boolean }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-widest mb-0.5" style={{ color: "var(--text-3)", fontFamily: "var(--display)" }}>
        {label}
      </p>
      <p
        className={`text-xs font-semibold live-num ${live ? "anim-pulse" : ""}`}
        style={{ color }}
      >
        {value}
      </p>
      <p className="text-xs mono" style={{ color: "var(--text-3)" }}>{unit}</p>
    </div>
  );
}
