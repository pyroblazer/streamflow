"use client";
import { WalletState } from "../hooks/useWallet";

interface Props {
  wallet: WalletState & { connect: () => void; isConnecting: boolean; error: string | null };
}

const FEATURES = [
  {
    icon: "🤖",
    title: "Chainlink Automation",
    desc: "Streams auto-finalize when exhausted. No manual intervention required.",
  },
  {
    icon: "🎟️",
    title: "NFT Stream Positions",
    desc: "Each stream is an ERC-721. Transfer it to sell your receivable.",
  },
  {
    icon: "📡",
    title: "The Graph Indexed",
    desc: "All events indexed for instant historical queries — no slow RPC scans.",
  },
  {
    icon: "🔔",
    title: "Real-time Notifications",
    desc: "WebSocket alerts for low balance, incoming streams, and withdrawals.",
  },
  {
    icon: "🏛️",
    title: "Protocol Treasury",
    desc: "1% fee flows to a DAO-controlled treasury. Governance-upgradeable.",
  },
  {
    icon: "💎",
    title: "ETH + ERC20",
    desc: "Stream native ETH or any ERC20 token at any rate per second.",
  },
];

export function WalletGate({ wallet }: Props) {
  return (
    <div style={{ maxWidth: "600px", margin: "0 auto" }} className="anim-up">
      {/* Connect card */}
      <div
        className="card-hi rounded-2xl p-8 text-center mb-6"
        style={{ background: "var(--surface-2)" }}
      >
        <div
          className="w-16 h-16 rounded-2xl mx-auto mb-5 flex items-center justify-center text-2xl"
          style={{
            background: "linear-gradient(135deg, var(--cyan-dim), var(--violet-dim))",
            border: "1px solid var(--border-hi)",
          }}
        >
          ⚡
        </div>
        <h2 className="text-2xl font-bold mb-1" style={{ color: "var(--text)" }}>
          Connect your wallet
        </h2>
        <p className="text-sm mb-6" style={{ color: "var(--text-2)" }}>
          MetaMask, OKX Wallet, or any EIP-1193 provider
        </p>

        <button
          onClick={wallet.connect}
          disabled={wallet.isConnecting}
          className="btn btn-primary w-full"
          style={{ padding: "0.75rem", fontSize: "0.875rem" }}
        >
          {wallet.isConnecting ? (
            <span className="flex items-center justify-center gap-2">
              <span className="anim-spin inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full" />
              Connecting...
            </span>
          ) : (
            "Connect Wallet →"
          )}
        </button>

        {wallet.error && (
          <p className="mt-3 text-xs mono" style={{ color: "var(--rose)" }}>
            {wallet.error}
          </p>
        )}

        <p className="mt-4 text-xs" style={{ color: "var(--text-3)" }}>
          Works on{" "}
          <span style={{ color: "var(--cyan)" }}>Hardhat Local (31337)</span>
          {" · "}
          <span style={{ color: "var(--cyan)" }}>Sepolia (11155111)</span>
        </p>
      </div>

      {/* Feature grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {FEATURES.map((f) => (
          <div key={f.title} className="card rounded-xl p-3.5">
            <div className="text-lg mb-1.5">{f.icon}</div>
            <div className="text-xs font-semibold mb-1" style={{ color: "var(--text)" }}>
              {f.title}
            </div>
            <div className="text-xs leading-relaxed" style={{ color: "var(--text-3)" }}>
              {f.desc}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
