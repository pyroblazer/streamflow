"use client";
import { WalletState } from "../hooks/useWallet";
import { shortAddress } from "../lib/utils";

interface Props {
  wallet: WalletState & { connect: () => void; disconnect: () => void; networkName: string | null };
  wsConnected: boolean;
  onNewStream: () => void;
}

export function Header({ wallet, wsConnected, onNewStream }: Props) {
  return (
    <header
      className="sticky top-0 z-50"
      style={{
        background: "rgba(3,5,15,0.88)",
        backdropFilter: "blur(20px)",
        borderBottom: "1px solid var(--border)",
      }}
    >
      <div
        style={{ maxWidth: "1100px", margin: "0 auto", padding: "0 1rem" }}
        className="flex items-center justify-between h-14"
      >
        {/* Logo */}
        <div className="flex items-center gap-3">
          <div
            className="w-7 h-7 rounded flex items-center justify-center text-xs font-bold mono"
            style={{
              background: "linear-gradient(135deg, var(--cyan-dim), var(--violet-dim))",
              border: "1px solid var(--border-hi)",
              color: "var(--cyan)",
            }}
          >
            SF
          </div>
          <span className="text-xs font-bold uppercase tracking-widest hidden sm:block" style={{ color: "var(--text)" }}>
            StreamFlow
          </span>
          <span
            className="text-xs px-1.5 py-0.5 rounded mono hidden sm:block"
            style={{ background: "rgba(167,139,250,0.1)", border: "1px solid rgba(167,139,250,0.2)", color: "var(--violet)" }}
          >
            v2
          </span>
        </div>

        {/* Right side */}
        <div className="flex items-center gap-2">
          {/* WS status */}
          <div
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded text-xs mono"
            style={{
              background: wsConnected ? "rgba(52,211,153,0.05)" : "rgba(251,113,133,0.05)",
              border: `1px solid ${wsConnected ? "rgba(52,211,153,0.15)" : "rgba(251,113,133,0.15)"}`,
              color: wsConnected ? "var(--emerald)" : "var(--rose)",
            }}
          >
            <span className={`dot ${wsConnected ? "dot-active" : "dot-cancelled"}`} style={{ width: "5px", height: "5px" }} />
            {wsConnected ? "Live" : "Offline"}
          </div>

          {/* Network */}
          {wallet.address && wallet.networkName && (
            <div
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded text-xs mono"
              style={{
                background: "var(--surface-2)",
                border: "1px solid var(--border)",
                color: "var(--text-2)",
              }}
            >
              {wallet.networkName}
            </div>
          )}

          {wallet.address ? (
            <>
              <button
                onClick={onNewStream}
                className="btn btn-primary text-xs"
                style={{ padding: "0.45rem 1rem" }}
              >
                + New Stream
              </button>
              <div
                className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs mono cursor-pointer"
                style={{ background: "var(--surface-2)", border: "1px solid var(--border)", color: "var(--text-2)" }}
                onClick={wallet.disconnect}
                title="Click to disconnect"
              >
                <span style={{ color: "var(--text-3)" }}>{wallet.balance?.slice(0, 6)} ETH</span>
                <span style={{ color: "var(--border-hi)" }}>|</span>
                <span>{shortAddress(wallet.address)}</span>
              </div>
            </>
          ) : (
            <button
              onClick={wallet.connect}
              disabled={wallet.isConnecting}
              className="btn btn-primary text-xs"
            >
              {wallet.isConnecting ? (
                <span className="anim-spin inline-block w-3 h-3 border border-current border-t-transparent rounded-full" />
              ) : "Connect Wallet"}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
