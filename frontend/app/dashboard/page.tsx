"use client";
import { useAnalytics } from "../../hooks/useAnalytics";

export default function DashboardPage() {
  const { stats, loading, backendOnline } = useAnalytics();

  return (
    <div className="anim-up">
      {/* Backend status */}
      <div className="flex items-center gap-2 mb-6">
        <span
          className="dot"
          style={{ background: backendOnline ? "var(--emerald)" : "var(--rose)" }}
        />
        <span className="text-xs mono" style={{ color: "var(--text-2)" }}>
          Backend {backendOnline ? "online" : "offline — data may be stale"}
        </span>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-8">
        <KpiCard
          label="Total Streams"
          value={loading ? "—" : String(stats?.totalStreams ?? 0)}
          sub="all time"
          color="var(--cyan)"
        />
        <KpiCard
          label="Active Streams"
          value={loading ? "—" : String(stats?.activeStreams ?? 0)}
          sub="currently flowing"
          color="var(--emerald)"
          pulse
        />
        <KpiCard
          label="Total Volume"
          value={loading ? "—" : `${parseFloat(stats?.totalVolumeEth ?? "0").toFixed(4)} ETH`}
          sub="deposited"
          color="var(--violet)"
        />
        <KpiCard
          label="Withdrawn"
          value={loading ? "—" : `${parseFloat(stats?.totalWithdrawnEth ?? "0").toFixed(4)} ETH`}
          sub="claimed by receivers"
          color="var(--amber)"
        />
      </div>

      {/* Secondary stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
        <StatRow label="Protocol Fees Collected" value={`${parseFloat(stats?.ethFeesAccumulated ?? "0").toFixed(6)} ETH`} />
        <StatRow label="NFT Stream Positions Issued" value={String(stats?.totalNftsIssued ?? 0)} />
        <StatRow label="Indexed by Backend" value={`${stats?.indexedStreams ?? 0} streams`} />
      </div>

      {/* Architecture diagram */}
      <div className="card-hi rounded-xl p-5 mb-6">
        <h3 className="text-xs uppercase tracking-widest mb-4" style={{ color: "var(--text-2)" }}>
          System Architecture
        </h3>
        <ArchDiagram />
      </div>

      {/* Info cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <InfoCard
          title="🤖 Chainlink Automation"
          body="checkUpkeep() scans active streams every block. Exhausted streams are automatically finalized via performUpkeep(), paying the receiver their accrued balance and refunding the sender."
        />
        <InfoCard
          title="📡 The Graph Indexer"
          body="StreamCreated, StreamWithdrawn, StreamCancelled, and StreamAutoFinalized events are indexed by a subgraph for fast querying of historical data without hitting the RPC."
        />
        <InfoCard
          title="🔔 WebSocket Notifications"
          body="The Node.js backend listens to contract events and broadcasts real-time notifications to subscribed clients. Get alerts when a stream is low on balance, expires, or new income arrives."
        />
        <InfoCard
          title="🎟️ NFT Stream Positions"
          body="Each stream mints an ERC-721 NFT to the receiver. Transferring the NFT transfers receiving rights — enabling stream trading, collateralisation, and secondary markets."
        />
      </div>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function KpiCard({
  label, value, sub, color, pulse = false
}: { label: string; value: string; sub: string; color: string; pulse?: boolean }) {
  return (
    <div className="card-hi rounded-xl p-4">
      <p className="text-xs uppercase tracking-widest mb-2" style={{ color: "var(--text-2)" }}>
        {label}
      </p>
      <p
        className={`text-2xl font-bold live-num mb-1 ${pulse ? "anim-pulse" : ""}`}
        style={{ color }}
      >
        {value}
      </p>
      <p className="text-xs" style={{ color: "var(--text-3)" }}>{sub}</p>
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="card rounded-xl p-4 flex items-center justify-between">
      <span className="text-xs" style={{ color: "var(--text-2)" }}>{label}</span>
      <span className="text-xs mono font-semibold" style={{ color: "var(--text)" }}>{value}</span>
    </div>
  );
}

function InfoCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="card rounded-xl p-4">
      <p className="text-sm font-semibold mb-2">{title}</p>
      <p className="text-xs leading-relaxed" style={{ color: "var(--text-2)" }}>{body}</p>
    </div>
  );
}

function ArchDiagram() {
  const nodes = [
    { label: "Frontend\n(Next.js)", x: 50, y: 50, color: "var(--cyan)" },
    { label: "Contract\n(StreamFlowV2)", x: 300, y: 50, color: "var(--violet)" },
    { label: "Chainlink\nAutomation", x: 550, y: 50, color: "var(--amber)" },
    { label: "Backend\n(Node.js WS)", x: 50, y: 200, color: "var(--emerald)" },
    { label: "The Graph\n(Subgraph)", x: 300, y: 200, color: "var(--rose)" },
    { label: "Redis +\nPostgres", x: 550, y: 200, color: "var(--text-2)" },
  ];

  const edges = [
    [0, 1], [1, 2], [1, 4], [0, 3], [3, 5], [1, 3],
  ];

  return (
    <div style={{ overflowX: "auto" }}>
      <svg viewBox="0 0 670 290" style={{ width: "100%", minWidth: "500px", height: "auto" }}>
        {/* Edges */}
        {edges.map(([a, b], i) => {
          const n1 = nodes[a], n2 = nodes[b];
          return (
            <line
              key={i}
              x1={n1.x + 55} y1={n1.y + 25}
              x2={n2.x + 55} y2={n2.y + 25}
              stroke="rgba(56,189,248,0.15)"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
          );
        })}
        {/* Nodes */}
        {nodes.map((n, i) => (
          <g key={i}>
            <rect
              x={n.x} y={n.y}
              width={110} height={50}
              rx={6}
              fill="rgba(13,21,38,0.8)"
              stroke={n.color}
              strokeWidth="1"
              strokeOpacity="0.4"
            />
            {n.label.split("\n").map((line, j) => (
              <text
                key={j}
                x={n.x + 55}
                y={n.y + 18 + j * 14}
                textAnchor="middle"
                fill={j === 0 ? n.color : "rgba(148,163,184,0.8)"}
                fontSize="9"
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={j === 0 ? "600" : "400"}
              >
                {line}
              </text>
            ))}
          </g>
        ))}
      </svg>
    </div>
  );
}
