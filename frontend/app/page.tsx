"use client";
import { useState, useEffect, useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Header } from "../components/Header";
import { WalletGate } from "../components/WalletGate";
import { StreamsPanel } from "../components/StreamsPanel";
import { CreateStreamModal } from "../components/CreateStreamModal";
import DashboardPage from "./dashboard/page";
import { useWallet } from "../hooks/useWallet";
import { useWebSocket } from "../hooks/useWebSocket";
import { useNotifications } from "../components/NotificationProvider";

type Tab = "streams" | "dashboard";

export default function Home() {
  const wallet = useWallet();
  const [tab, setTab] = useState<Tab>("streams");
  const [showCreate, setShowCreate] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const { notifications, connected } = useWebSocket(wallet.address);
  const { addNotification } = useNotifications();

  // Forward WS notifications into global toast system
  useEffect(() => {
    if (notifications.length > 0) {
      addNotification(notifications[0]);
    }
  }, [notifications, addNotification]);

  const refresh = useCallback(() => setRefreshKey(k => k + 1), []);

  return (
    <div style={{ position: "relative", zIndex: 1, minHeight: "100vh" }}>
      <Header
        wallet={wallet}
        wsConnected={connected}
        onNewStream={() => setShowCreate(true)}
      />

      <main style={{ maxWidth: "1100px", margin: "0 auto", padding: "2rem 1rem 5rem" }}>
        {/* Hero */}
        <div className="text-center mb-10 anim-up">
          <div
            className="inline-flex items-center gap-2 text-xs uppercase tracking-widest mb-4 px-3 py-1 rounded-full"
            style={{ border: "1px solid var(--border-hi)", color: "var(--text-3)" }}
          >
            <span className="dot dot-active" />
            Day 14 — Protocol + System Engineering
          </div>
          <h1 className="text-5xl sm:text-6xl font-bold mb-3 leading-none">
            <span className="gradient-text">StreamFlow</span>
            <span style={{ color: "var(--text)", fontSize: "0.55em", display: "block", letterSpacing: "0.12em", marginTop: "4px" }}>
              PROTOCOL v2
            </span>
          </h1>
          <p className="text-sm max-w-lg mx-auto" style={{ color: "var(--text-2)", lineHeight: 1.7 }}>
            Automation · Indexing · Real-time WS · NFT Positions · Analytics
          </p>
        </div>

        {!wallet.address ? (
          <WalletGate wallet={wallet} />
        ) : (
          <>
            {/* Tab bar */}
            <div
              className="flex items-center gap-0 mb-7 rounded-lg p-1 w-fit"
              style={{ background: "var(--surface-2)", border: "1px solid var(--border)" }}
            >
              {(["streams", "dashboard"] as Tab[]).map(t => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className="btn text-xs px-4 py-1.5 rounded-md transition-all"
                  style={{
                    background: tab === t ? "rgba(56,189,248,0.12)" : "transparent",
                    border: tab === t ? "1px solid rgba(56,189,248,0.25)" : "1px solid transparent",
                    color: tab === t ? "var(--cyan)" : "var(--text-2)",
                    fontFamily: "var(--display)",
                  }}
                >
                  {t === "streams" ? "⚡ My Streams" : "📊 Analytics"}
                </button>
              ))}
            </div>

            {tab === "streams" ? (
              <StreamsPanel
                wallet={wallet}
                refreshKey={refreshKey}
                onRefresh={refresh}
                onNewStream={() => setShowCreate(true)}
              />
            ) : (
              <DashboardPage />
            )}
          </>
        )}
      </main>

      {/* Create Stream Modal */}
      {showCreate && (
        <CreateStreamModal
          signer={wallet.signer}
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            setTab("streams");
            setTimeout(refresh, 2000);
          }}
        />
      )}
    </div>
  );
}
