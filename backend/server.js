/**
 * StreamFlow Backend Server
 *
 * Responsibilities:
 *   1. REST API  — stream data, analytics, user history
 *   2. WebSocket — real-time notifications (balance low, expired, new stream)
 *   3. Indexer   — listens to contract events, stores in Postgres + Redis cache
 *   4. Job queue — periodic health checks & notification dispatch
 */

"use strict";

const express = require("express");
const http = require("http");
const { Server: SocketIO } = require("socket.io");
const cors = require("cors");
const { ethers } = require("ethers");
require("dotenv/config");

// ─── Conditional deps (graceful fallback if not installed) ───────────────────
let Redis, IORedis, pg;
try { IORedis = require("ioredis"); } catch {}
try { pg = require("pg"); } catch {}

// ─────────────────────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 4000;
const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8545";
const CONTRACT_ADDRESS = process.env.CONTRACT_ADDRESS || "";
const DATABASE_URL = process.env.DATABASE_URL || "";
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const LOW_BALANCE_THRESHOLD_HOURS = 2; // notify when < 2h remaining

const ABI = [
  "event StreamCreated(bytes32 indexed streamId, address indexed sender, address indexed receiver, address token, uint256 flowRate, uint256 deposit, uint256 startTime, uint256 nftTokenId)",
  "event StreamWithdrawn(bytes32 indexed streamId, address indexed recipient, address token, uint256 amount, uint256 timestamp)",
  "event StreamCancelled(bytes32 indexed streamId, address indexed cancelledBy, uint256 refundToSender, uint256 amountToReceiver, uint256 timestamp)",
  "event StreamAutoFinalized(bytes32 indexed streamId, uint256 timestamp)",
  "function getStream(bytes32) view returns (tuple(address sender, address receiver, address token, uint256 flowRate, uint256 deposit, uint256 startTime, uint256 lastWithdrawTime, uint256 totalWithdrawn, uint8 status, uint256 nftTokenId))",
  "function getAccruedBalance(bytes32) view returns (uint256)",
  "function timeUntilExhausted(bytes32) view returns (uint256)",
  "function getProtocolStats() view returns (uint256 totalActiveStreams, uint256 ethFeesAccumulated, uint256 nextNftId)",
  "function getActiveStreams(uint256 offset, uint256 limit) view returns (bytes32[])",
];

// ─────────────────────────────────────────────────────────────────────────────
// IN-MEMORY STORE (used when Redis/Postgres unavailable)
// ─────────────────────────────────────────────────────────────────────────────

const memStore = {
  streams: new Map(),     // streamId → stream object
  events: [],             // all indexed events
  stats: {
    totalStreams: 0,
    totalVolumeWei: BigInt(0),
    totalWithdrawnWei: BigInt(0),
    protocolFeesWei: BigInt(0),
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// SETUP: Express + Socket.IO
// ─────────────────────────────────────────────────────────────────────────────

const app = express();
const server = http.createServer(app);
const io = new SocketIO(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

app.use(cors());
app.use(express.json());

// ─────────────────────────────────────────────────────────────────────────────
// SETUP: Redis (optional)
// ─────────────────────────────────────────────────────────────────────────────

let redis = null;
if (IORedis && REDIS_URL) {
  try {
    redis = new IORedis(REDIS_URL, { lazyConnect: true, enableOfflineQueue: false });
    redis.on("error", () => { redis = null; });
    redis.connect().catch(() => { redis = null; });
  } catch { redis = null; }
}

async function cacheSet(key, value, ttlSeconds = 30) {
  if (!redis) return;
  try { await redis.setex(key, ttlSeconds, JSON.stringify(value, jsonReplacer)); } catch {}
}

async function cacheGet(key) {
  if (!redis) return null;
  try {
    const v = await redis.get(key);
    return v ? JSON.parse(v, jsonReviver) : null;
  } catch { return null; }
}

function jsonReplacer(_, v) { return typeof v === "bigint" ? v.toString() : v; }
function jsonReviver(_, v) {
  if (typeof v === "string" && /^\d{10,}$/.test(v)) {
    try { return BigInt(v); } catch {}
  }
  return v;
}

// ─────────────────────────────────────────────────────────────────────────────
// SETUP: Postgres (optional)
// ─────────────────────────────────────────────────────────────────────────────

let pool = null;
if (pg && DATABASE_URL) {
  try {
    pool = new pg.Pool({ connectionString: DATABASE_URL });
    pool.query("SELECT 1").catch(() => { pool = null; });
  } catch { pool = null; }
}

async function dbQuery(sql, params = []) {
  if (!pool) return null;
  try { return await pool.query(sql, params); } catch { return null; }
}

async function initDb() {
  await dbQuery(`
    CREATE TABLE IF NOT EXISTS streams (
      id TEXT PRIMARY KEY,
      sender TEXT NOT NULL,
      receiver TEXT NOT NULL,
      token TEXT NOT NULL,
      flow_rate TEXT NOT NULL,
      deposit TEXT NOT NULL,
      start_time BIGINT NOT NULL,
      last_withdraw_time BIGINT NOT NULL,
      total_withdrawn TEXT NOT NULL,
      status INTEGER NOT NULL DEFAULT 0,
      nft_token_id TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await dbQuery(`
    CREATE TABLE IF NOT EXISTS stream_events (
      id SERIAL PRIMARY KEY,
      stream_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      block_number BIGINT,
      tx_hash TEXT,
      data JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await dbQuery(`
    CREATE INDEX IF NOT EXISTS idx_streams_sender ON streams(sender);
    CREATE INDEX IF NOT EXISTS idx_streams_receiver ON streams(receiver);
    CREATE INDEX IF NOT EXISTS idx_stream_events_stream_id ON stream_events(stream_id);
  `).catch(() => {}); // ignore if indices exist
}

// ─────────────────────────────────────────────────────────────────────────────
// SETUP: Ethers Provider + Contract
// ─────────────────────────────────────────────────────────────────────────────

let provider = null;
let contract = null;

function setupProvider() {
  try {
    provider = new ethers.JsonRpcProvider(RPC_URL);
    if (CONTRACT_ADDRESS) {
      contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, provider);
      console.log(`✅ Connected to contract at ${CONTRACT_ADDRESS}`);
    } else {
      console.warn("⚠️  CONTRACT_ADDRESS not set — contract reads disabled");
    }
  } catch (err) {
    console.error("❌ Provider setup failed:", err.message);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// INDEXER: Listen to events
// ─────────────────────────────────────────────────────────────────────────────

function startIndexer() {
  if (!contract) return;

  console.log("📡 Starting event indexer...");

  // StreamCreated
  contract.on("StreamCreated", async (streamId, sender, receiver, token, flowRate, deposit, startTime, nftTokenId, event) => {
    const streamData = {
      id: streamId,
      sender,
      receiver,
      token,
      flowRate: flowRate.toString(),
      deposit: deposit.toString(),
      startTime: Number(startTime),
      lastWithdrawTime: Number(startTime),
      totalWithdrawn: "0",
      status: 0,
      nftTokenId: nftTokenId.toString(),
    };

    // Store
    memStore.streams.set(streamId, streamData);
    memStore.stats.totalStreams++;
    memStore.stats.totalVolumeWei += deposit;

    await dbQuery(
      `INSERT INTO streams (id, sender, receiver, token, flow_rate, deposit, start_time, last_withdraw_time, total_withdrawn, status, nft_token_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING`,
      [streamId, sender, receiver, token, flowRate.toString(), deposit.toString(), Number(startTime), Number(startTime), "0", 0, nftTokenId.toString()]
    );

    await recordEvent(streamId, "StreamCreated", event, { sender, receiver, token, flowRate: flowRate.toString(), deposit: deposit.toString() });

    // Broadcast
    io.emit("stream:created", streamData);
    io.to(`user:${sender.toLowerCase()}`).emit("notification", {
      type: "stream_created",
      streamId,
      message: `New stream started to ${receiver.slice(0, 8)}...`,
      timestamp: Date.now(),
    });
    io.to(`user:${receiver.toLowerCase()}`).emit("notification", {
      type: "stream_incoming",
      streamId,
      message: `Incoming stream from ${sender.slice(0, 8)}...`,
      timestamp: Date.now(),
    });

    console.log(`📥 StreamCreated: ${streamId.slice(0, 12)}...`);
  });

  // StreamWithdrawn
  contract.on("StreamWithdrawn", async (streamId, recipient, token, amount, timestamp, event) => {
    const s = memStore.streams.get(streamId);
    if (s) {
      s.totalWithdrawn = (BigInt(s.totalWithdrawn) + amount).toString();
      s.lastWithdrawTime = Number(timestamp);
    }

    memStore.stats.totalWithdrawnWei += amount;
    await dbQuery(
      `UPDATE streams SET total_withdrawn = $2, last_withdraw_time = $3, updated_at = NOW() WHERE id = $1`,
      [streamId, (BigInt(s?.totalWithdrawn || 0)).toString(), Number(timestamp)]
    );
    await recordEvent(streamId, "StreamWithdrawn", event, { recipient, token, amount: amount.toString() });

    io.emit("stream:withdrawn", { streamId, amount: amount.toString() });
    io.to(`user:${recipient.toLowerCase()}`).emit("notification", {
      type: "withdrawal_success",
      streamId,
      message: `Withdrew ${ethers.formatEther(amount)} ETH`,
      timestamp: Date.now(),
    });
  });

  // StreamCancelled
  contract.on("StreamCancelled", async (streamId, cancelledBy, refundToSender, amountToReceiver, timestamp, event) => {
    const s = memStore.streams.get(streamId);
    if (s) s.status = 1;

    await dbQuery(
      `UPDATE streams SET status = 1, updated_at = NOW() WHERE id = $1`,
      [streamId]
    );
    await recordEvent(streamId, "StreamCancelled", event, { cancelledBy, refundToSender: refundToSender.toString(), amountToReceiver: amountToReceiver.toString() });

    io.emit("stream:cancelled", { streamId, cancelledBy });
  });

  // StreamAutoFinalized (Chainlink upkeep)
  contract.on("StreamAutoFinalized", async (streamId, timestamp, event) => {
    const s = memStore.streams.get(streamId);
    if (s) s.status = 1;

    await dbQuery(`UPDATE streams SET status = 1, updated_at = NOW() WHERE id = $1`, [streamId]);
    await recordEvent(streamId, "StreamAutoFinalized", event, { timestamp: Number(timestamp) });

    io.emit("stream:auto_finalized", { streamId });
    console.log(`🤖 Auto-finalized: ${streamId.slice(0, 12)}...`);
  });
}

async function recordEvent(streamId, eventType, event, data) {
  memStore.events.push({ streamId, eventType, data, timestamp: Date.now() });

  await dbQuery(
    `INSERT INTO stream_events (stream_id, event_type, block_number, tx_hash, data) VALUES ($1,$2,$3,$4,$5)`,
    [streamId, eventType, event?.blockNumber || null, event?.transactionHash || null, JSON.stringify(data, jsonReplacer)]
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// BACKGROUND JOBS
// ─────────────────────────────────────────────────────────────────────────────

async function runBalanceCheckJob() {
  if (!contract) return;

  const streams = Array.from(memStore.streams.values()).filter(s => s.status === 0);

  for (const s of streams) {
    try {
      const ttl = await contract.timeUntilExhausted(s.id);
      const ttlHours = Number(ttl) / 3600;

      if (ttlHours > 0 && ttlHours <= LOW_BALANCE_THRESHOLD_HOURS) {
        io.to(`user:${s.sender.toLowerCase()}`).emit("notification", {
          type: "stream_low_balance",
          streamId: s.id,
          message: `Stream expiring in ${ttlHours.toFixed(1)} hours — top up to keep streaming!`,
          severity: "warning",
          timestamp: Date.now(),
        });
        io.to(`user:${s.receiver.toLowerCase()}`).emit("notification", {
          type: "stream_low_balance",
          streamId: s.id,
          message: `Incoming stream will expire in ${ttlHours.toFixed(1)} hours`,
          severity: "warning",
          timestamp: Date.now(),
        });
      }
    } catch {}
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// REST API
// ─────────────────────────────────────────────────────────────────────────────

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    contract: CONTRACT_ADDRESS || "not configured",
    rpc: RPC_URL,
    redis: redis ? "connected" : "unavailable",
    postgres: pool ? "connected" : "unavailable",
    indexedStreams: memStore.streams.size,
    uptime: process.uptime(),
  });
});

// Protocol analytics
app.get("/api/stats", async (req, res) => {
  const cacheKey = "stats:global";
  const cached = await cacheGet(cacheKey);
  if (cached) return res.json(cached);

  let onChainStats = null;
  if (contract) {
    try {
      const [totalActiveStreams, ethFeesAccumulated, nextNftId] = await contract.getProtocolStats();
      onChainStats = {
        totalActiveStreams: Number(totalActiveStreams),
        ethFeesAccumulated: ethers.formatEther(ethFeesAccumulated),
        totalNftsIssued: Number(nextNftId) - 1,
      };
    } catch {}
  }

  const result = {
    indexedStreams: memStore.streams.size,
    totalEvents: memStore.events.length,
    ...onChainStats,
    ...{
      totalVolumeEth: ethers.formatEther(memStore.stats.totalVolumeWei),
      totalWithdrawnEth: ethers.formatEther(memStore.stats.totalWithdrawnWei),
    },
  };

  await cacheSet(cacheKey, result, 10);
  res.json(result);
});

// Stream by ID
app.get("/api/stream/:id", async (req, res) => {
  const { id } = req.params;
  const cacheKey = `stream:${id}`;
  const cached = await cacheGet(cacheKey);
  if (cached) return res.json(cached);

  let data = memStore.streams.get(id) || null;

  if (!data && contract) {
    try {
      const s = await contract.getStream(id);
      if (s.sender !== ethers.ZeroAddress) {
        data = {
          id,
          sender: s.sender,
          receiver: s.receiver,
          token: s.token,
          flowRate: s.flowRate.toString(),
          deposit: s.deposit.toString(),
          startTime: Number(s.startTime),
          lastWithdrawTime: Number(s.lastWithdrawTime),
          totalWithdrawn: s.totalWithdrawn.toString(),
          status: Number(s.status),
          nftTokenId: s.nftTokenId.toString(),
        };
      }
    } catch {}
  }

  if (!data) return res.status(404).json({ error: "Stream not found" });

  // Enrich with live data
  if (contract && data.status === 0) {
    try {
      const [accrued, ttl] = await Promise.all([
        contract.getAccruedBalance(id),
        contract.timeUntilExhausted(id),
      ]);
      data.accruedBalance = ethers.formatEther(accrued);
      data.timeUntilExhausted = Number(ttl);
    } catch {}
  }

  await cacheSet(cacheKey, data, 5);
  res.json(data);
});

// Streams by user
app.get("/api/streams/user/:address", async (req, res) => {
  const { address } = req.params;
  const lower = address.toLowerCase();

  let streams = Array.from(memStore.streams.values()).filter(
    s => s.sender.toLowerCase() === lower || s.receiver.toLowerCase() === lower
  );

  // Fallback: query DB
  if (!streams.length && pool) {
    const result = await dbQuery(
      `SELECT * FROM streams WHERE LOWER(sender) = $1 OR LOWER(receiver) = $1 ORDER BY start_time DESC LIMIT 100`,
      [lower]
    );
    if (result?.rows) {
      streams = result.rows.map(r => ({
        id: r.id,
        sender: r.sender,
        receiver: r.receiver,
        token: r.token,
        flowRate: r.flow_rate,
        deposit: r.deposit,
        startTime: Number(r.start_time),
        lastWithdrawTime: Number(r.last_withdraw_time),
        totalWithdrawn: r.total_withdrawn,
        status: r.status,
        nftTokenId: r.nft_token_id,
      }));
    }
  }

  res.json({ address, streams, count: streams.length });
});

// Events for a stream
app.get("/api/stream/:id/events", async (req, res) => {
  const { id } = req.params;

  const events = memStore.events.filter(e => e.streamId === id);

  if (!events.length && pool) {
    const result = await dbQuery(
      `SELECT * FROM stream_events WHERE stream_id = $1 ORDER BY created_at DESC`,
      [id]
    );
    return res.json(result?.rows || []);
  }

  res.json(events);
});

// Active streams (paginated)
app.get("/api/streams/active", async (req, res) => {
  const offset = parseInt(req.query.offset || "0");
  const limit = parseInt(req.query.limit || "20");

  const active = Array.from(memStore.streams.values())
    .filter(s => s.status === 0)
    .slice(offset, offset + limit);

  res.json({ streams: active, total: active.length, offset, limit });
});

// ─────────────────────────────────────────────────────────────────────────────
// WEBSOCKET
// ─────────────────────────────────────────────────────────────────────────────

io.on("connection", (socket) => {
  console.log(`🔌 WS client connected: ${socket.id}`);

  // Client subscribes to their own notifications
  socket.on("subscribe", ({ address }) => {
    if (!address) return;
    const room = `user:${address.toLowerCase()}`;
    socket.join(room);
    socket.emit("subscribed", { address, room });
    console.log(`  → ${socket.id} subscribed to ${room}`);
  });

  socket.on("unsubscribe", ({ address }) => {
    if (!address) return;
    socket.leave(`user:${address.toLowerCase()}`);
  });

  // Client requests live stream data
  socket.on("watch:stream", async ({ streamId }) => {
    if (!streamId || !contract) return;
    try {
      const [accrued, ttl] = await Promise.all([
        contract.getAccruedBalance(streamId),
        contract.timeUntilExhausted(streamId),
      ]);
      socket.emit("stream:live", {
        streamId,
        accruedWei: accrued.toString(),
        timeUntilExhausted: Number(ttl),
        timestamp: Date.now(),
      });
    } catch {}
  });

  socket.on("disconnect", () => {
    console.log(`🔌 WS client disconnected: ${socket.id}`);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// START
// ─────────────────────────────────────────────────────────────────────────────

async function start() {
  await initDb();
  setupProvider();
  startIndexer();

  // Balance check job every 5 minutes
  setInterval(runBalanceCheckJob, 5 * 60 * 1000);

  server.listen(PORT, () => {
    console.log(`\n⚡ StreamFlow Backend`);
    console.log(`   REST API  → http://localhost:${PORT}`);
    console.log(`   WebSocket → ws://localhost:${PORT}`);
    console.log(`   Health    → http://localhost:${PORT}/health\n`);
  });
}

start().catch(console.error);

module.exports = { app, io, server };
