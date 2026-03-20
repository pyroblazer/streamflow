"use client";
import { useState, useMemo } from "react";
import { JsonRpcSigner, ethers } from "ethers";
import { useStreamFlow } from "../hooks/useStreamFlow";
import { ethPerHourToWeiPerSec, estimateDeposit, formatEth } from "../lib/utils";

interface Props {
  signer: JsonRpcSigner | null;
  onClose: () => void;
  onCreated: (streamId: string) => void;
}

type StreamType = "eth" | "erc20";

export function CreateStreamModal({ signer, onClose, onCreated }: Props) {
  const { createEthStream, createTokenStream, loading, error, txHash } = useStreamFlow();

  const [streamType, setStreamType] = useState<StreamType>("eth");
  const [receiver, setReceiver] = useState("");
  const [ethPerHour, setEthPerHour] = useState("");
  const [depositHours, setDepositHours] = useState("24");
  const [tokenAddress, setTokenAddress] = useState("");
  const [tokenPerHour, setTokenPerHour] = useState("");
  const [tokenDeposit, setTokenDeposit] = useState("");
  const [success, setSuccess] = useState<string | null>(null);

  const flowRateWei = useMemo(() => ethPerHourToWeiPerSec(ethPerHour), [ethPerHour]);
  const requiredDepositEth = useMemo(() => {
    if (!flowRateWei || !depositHours) return 0n;
    return estimateDeposit(flowRateWei, parseFloat(depositHours) || 0);
  }, [flowRateWei, depositHours]);

  const isValidEth =
    ethers.isAddress(receiver) && flowRateWei > 0n && parseFloat(depositHours) >= 1;

  const isValidErc20 =
    ethers.isAddress(receiver) &&
    ethers.isAddress(tokenAddress) &&
    parseFloat(tokenPerHour) > 0 &&
    parseFloat(tokenDeposit) > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let streamId: string | null = null;

    if (streamType === "eth" && isValidEth) {
      const depositEth = ethers.formatEther(requiredDepositEth);
      streamId = await createEthStream(receiver, flowRateWei, depositEth);
    } else if (streamType === "erc20" && isValidErc20) {
      // Convert tokenPerHour → per-second (raw units, 18 decimals assumed)
      const perSec = ethers.parseEther(tokenPerHour) / 3600n;
      const depositAmt = ethers.parseEther(tokenDeposit);
      streamId = await createTokenStream(receiver, tokenAddress, perSec, depositAmt);
    }

    if (streamId) {
      setSuccess(streamId);
      onCreated(streamId);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: "rgba(3,5,15,0.85)", backdropFilter: "blur(8px)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="card-hi rounded-2xl w-full anim-up"
        style={{ maxWidth: "480px", maxHeight: "90vh", overflowY: "auto" }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between p-5 sticky top-0"
          style={{ background: "var(--surface-2)", borderBottom: "1px solid var(--border)" }}
        >
          <h2 className="text-sm font-bold uppercase tracking-widest" style={{ color: "var(--text)" }}>
            Create Payment Stream
          </h2>
          <button
            onClick={onClose}
            className="btn btn-ghost text-xs"
            style={{ padding: "0.25rem 0.625rem" }}
          >
            ✕
          </button>
        </div>

        <div className="p-5">
          {success ? (
            <SuccessState streamId={success} txHash={txHash} onReset={() => setSuccess(null)} />
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Stream type toggle */}
              <div>
                <label className="label">Stream Type</label>
                <div
                  className="flex rounded-lg p-1 mt-1"
                  style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
                >
                  {(["eth", "erc20"] as StreamType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setStreamType(t)}
                      className="flex-1 py-1.5 rounded text-xs font-semibold uppercase tracking-widest transition-all"
                      style={{
                        background: streamType === t ? "rgba(56,189,248,0.12)" : "transparent",
                        border: streamType === t ? "1px solid rgba(56,189,248,0.25)" : "1px solid transparent",
                        color: streamType === t ? "var(--cyan)" : "var(--text-2)",
                        cursor: "pointer",
                        fontFamily: "var(--display)",
                      }}
                    >
                      {t === "eth" ? "⟠ ETH" : "🪙 ERC20"}
                    </button>
                  ))}
                </div>
              </div>

              {/* Receiver */}
              <div>
                <label className="label">Receiver Address</label>
                <input
                  className="input mt-1"
                  placeholder="0x..."
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                />
                {receiver && !ethers.isAddress(receiver) && (
                  <p className="text-xs mt-1 mono" style={{ color: "var(--rose)" }}>Invalid address</p>
                )}
              </div>

              {streamType === "eth" ? (
                <>
                  <div>
                    <label className="label">Flow Rate (ETH / hour)</label>
                    <input
                      className="input mt-1"
                      type="number" step="0.0001" min="0.0001"
                      placeholder="e.g. 0.01"
                      value={ethPerHour}
                      onChange={(e) => setEthPerHour(e.target.value)}
                    />
                    {flowRateWei > 0n && (
                      <p className="text-xs mt-1 mono" style={{ color: "var(--text-3)" }}>
                        = {flowRateWei.toString()} wei/sec
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="label">Duration (hours)</label>
                    <input
                      className="input mt-1"
                      type="number" min="1" step="1"
                      placeholder="24"
                      value={depositHours}
                      onChange={(e) => setDepositHours(e.target.value)}
                    />
                    <p className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
                      Minimum 1 hour. Unused deposit refunded on cancel.
                    </p>
                  </div>
                  {isValidEth && (
                    <SummaryBox rows={[
                      ["Flow rate", `${ethPerHour} ETH/hr`],
                      ["Duration", `${depositHours} hours`],
                      ["Total deposit", `${formatEth(requiredDepositEth)} ETH`],
                      ["Protocol fee (1%)", `${formatEth(requiredDepositEth / 100n)} ETH`],
                      ["NFT minted to receiver", "✓"],
                    ]} />
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="label">Token Address (ERC20)</label>
                    <input
                      className="input mt-1"
                      placeholder="0x... (e.g. USDC)"
                      value={tokenAddress}
                      onChange={(e) => setTokenAddress(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label">Flow Rate (tokens / hour)</label>
                    <input
                      className="input mt-1"
                      type="number" step="0.01" min="0.01"
                      placeholder="e.g. 10"
                      value={tokenPerHour}
                      onChange={(e) => setTokenPerHour(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label">Total Deposit (tokens)</label>
                    <input
                      className="input mt-1"
                      type="number" step="0.01" min="0.01"
                      placeholder="e.g. 240"
                      value={tokenDeposit}
                      onChange={(e) => setTokenDeposit(e.target.value)}
                    />
                    <p className="text-xs mt-1" style={{ color: "var(--text-3)" }}>
                      Approve token spend before creating. Min 1hr of flow.
                    </p>
                  </div>
                </>
              )}

              {error && (
                <div
                  className="rounded p-3 text-xs mono"
                  style={{ background: "rgba(251,113,133,0.07)", border: "1px solid rgba(251,113,133,0.2)", color: "var(--rose)" }}
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={streamType === "eth" ? !isValidEth || loading : !isValidErc20 || loading}
                className="btn btn-primary w-full"
                style={{ padding: "0.75rem", fontSize: "0.875rem" }}
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="anim-spin inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full" />
                    Sending tx...
                  </span>
                ) : "Start Stream →"}
              </button>
            </form>
          )}
        </div>
      </div>

      <style>{`
        .label {
          display: block;
          font-size: 0.7rem;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-2);
          font-family: var(--display);
          font-weight: 500;
        }
      `}</style>
    </div>
  );
}

function SummaryBox({ rows }: { rows: [string, string][] }) {
  return (
    <div
      className="rounded-lg p-3.5 space-y-1.5"
      style={{ background: "rgba(56,189,248,0.04)", border: "1px solid rgba(56,189,248,0.1)" }}
    >
      <p className="text-xs uppercase tracking-widest mb-2" style={{ color: "var(--cyan)" }}>Summary</p>
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between text-xs">
          <span style={{ color: "var(--text-2)" }}>{label}</span>
          <span className="mono" style={{ color: "var(--text)" }}>{value}</span>
        </div>
      ))}
    </div>
  );
}

function SuccessState({ streamId, txHash, onReset }: { streamId: string; txHash: string | null; onReset: () => void }) {
  return (
    <div className="text-center py-4 anim-fade">
      <div className="text-4xl mb-3">✅</div>
      <h3 className="text-lg font-bold mb-1" style={{ color: "var(--emerald)" }}>Stream Created!</h3>
      <p className="text-xs mono mb-3" style={{ color: "var(--text-2)" }}>
        {streamId.slice(0, 18)}...{streamId.slice(-6)}
      </p>
      <p className="text-xs mb-1" style={{ color: "var(--text-3)" }}>
        NFT position minted to receiver ✓
      </p>
      {txHash && (
        <p className="text-xs mono mb-4" style={{ color: "var(--text-3)" }}>
          tx: {txHash.slice(0, 18)}...
        </p>
      )}
      <button onClick={onReset} className="btn btn-ghost text-xs">
        Create Another
      </button>
    </div>
  );
}
