# ⚡ StreamFlow Protocol v2

> Day 14 — Full Web3 System Engineering: automation, indexing, real-time backend, NFT positions, and analytics.

This is the production-grade evolution of the Day 13 StreamFlow contract into a complete protocol stack. The leap from "smart contract dev" to "Web3 systems engineer."

---

## 🏗️ System Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│  BROWSER                                                            │
│                                                                     │
│  Next.js Frontend                                                   │
│  ├── ethers.js ──────────────────► StreamFlowV2.sol                 │
│  ├── Socket.IO client ──────────► Backend (WS)                      │
│  └── fetch() ───────────────────► Backend (REST)                    │
│                                                                     │
└────────────────────────────────────┬────────────────────────────────┘
                                     │
        ┌────────────────────────────▼────────────────────────────┐
        │  Node.js Backend (Express + Socket.IO)                  │
        │  ├── REST API  /api/stats /api/stream/:id               │
        │  ├── WebSocket  notifications, live data                │
        │  ├── Event Indexer  listens to contract events          │
        │  ├── Job Runner  balance check every 5min               │
        │  ├── Redis  response cache (30s TTL)                    │
        │  └── PostgreSQL  event history, stream records          │
        └─────────────────────────────────────────────────────────┘
                                     │
        ┌────────────────────────────▼────────────────────────────┐
        │  StreamFlowV2.sol (Ethereum / Sepolia)                  │
        │  ├── ETH + ERC20 streaming                              │
        │  ├── ERC-721 NFT per stream (transferable receivables)  │
        │  ├── Chainlink Automation (auto-finalize exhausted)     │
        │  ├── ReentrancyGuard + Pausable + CEI pattern           │
        │  └── Protocol fee treasury (DAO-upgradeable)            │
        └─────────────────────────────────────────────────────────┘
                                     │
        ┌────────────────────────────▼────────────────────────────┐
        │  The Graph Subgraph (optional, Sepolia)                 │
        │  ├── schema.graphql  Stream, Withdrawal, Cancellation   │
        │  ├── subgraph.yaml   manifest                           │
        │  └── src/mapping.ts  AssemblyScript event handlers      │
        └─────────────────────────────────────────────────────────┘
```

---

## 🚀 Quick Start (Local — 3 Terminals)

### Prerequisites
- Node.js ≥ 18
- MetaMask / OKX Wallet browser extension

### Option A — One command
```bash
unzip streamflow-protocol.zip && cd streamflow-protocol
bash start-local.sh
```

### Option B — Manual

**Terminal 1 — Blockchain**
```bash
npm install
npx hardhat node
```

**Terminal 2 — Compile + Deploy**
```bash
npx hardhat compile
npx hardhat test          # 30+ tests should pass
npx hardhat run scripts/deploy.ts --network localhost
# Contract address auto-written to frontend/lib/contract.ts
```

**Terminal 3 — Backend** *(optional but enables analytics + WS)*
```bash
cd backend && npm install && npm run dev
# → http://localhost:4000
```

**Terminal 4 — Frontend**
```bash
cd frontend && npm install && npm run dev
# → http://localhost:3000
```

### MetaMask setup
| Field | Value |
|---|---|
| Network name | Hardhat Local |
| RPC URL | `http://127.0.0.1:8545` |
| Chain ID | `31337` |
| Currency | ETH |

Import Account #0: `0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80`

---

## 🧪 Testing

```bash
npm test               # full suite
npm run test:coverage  # coverage report
npm run test:gas       # gas usage table
```

### Test coverage (30+ tests across 8 suites)

| Suite | Coverage |
|---|---|
| Deployment | constructor, fee, NFT name |
| ETH Streams | create, fee, validations |
| ERC20 Streams | create, withdraw, token guard |
| NFT Transfer | receiving rights transfer |
| Withdraw | ETH accrual, cap, exhaustion |
| Cancel | sender/receiver/third-party |
| Chainlink Automation | checkUpkeep, performUpkeep, multi-stream |
| Admin | fee update, treasury, pause |

---

## 📡 Deploying to Sepolia

```bash
# 1. Fill .env
PRIVATE_KEY=0x<your-key>
NEXT_PUBLIC_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/<your-key>
ETHERSCAN_API_KEY=<optional>

# 2. Deploy
npm run deploy:sepolia

# 3. Register Chainlink Upkeep
# Visit https://automation.chain.link
# → Register new upkeep → Custom logic
# → Contract address: <deployed address>
# → Fund with LINK
```

---

## 📊 Backend API Reference

| Endpoint | Description |
|---|---|
| `GET /health` | System status, uptime, connectivity |
| `GET /api/stats` | Protocol KPIs: volume, active streams, fees |
| `GET /api/stream/:id` | Stream data + live accrued balance |
| `GET /api/streams/user/:address` | All streams for a wallet |
| `GET /api/streams/active` | Active streams (paginated) |
| `GET /api/stream/:id/events` | Indexed event history |

### WebSocket events (Socket.IO)
```js
// Subscribe to your wallet
socket.emit("subscribe", { address: "0x..." });

// Events you receive
socket.on("notification",       data => ...)  // balance low, new stream, etc.
socket.on("stream:created",     data => ...)
socket.on("stream:withdrawn",   data => ...)
socket.on("stream:cancelled",   data => ...)
socket.on("stream:auto_finalized", data => ...)

// Request live stream data
socket.emit("watch:stream", { streamId: "0x..." });
socket.on("stream:live", data => ...)  // { accruedWei, timeUntilExhausted }
```

---

## 📁 Full Project Structure

```
streamflow-protocol/
├── contracts/
│   ├── StreamFlowV2.sol        # Main protocol (ETH+ERC20, NFT, Chainlink)
│   └── MockERC20.sol           # Test token
├── scripts/
│   └── deploy.ts               # Deploy + writes address to frontend
├── test/
│   └── StreamFlowV2.test.ts    # 30+ test suite
├── subgraph/
│   ├── schema.graphql          # The Graph entity schema
│   ├── subgraph.yaml           # Manifest
│   └── src/mapping.ts         # AssemblyScript event handlers
├── backend/
│   ├── server.js               # Express + Socket.IO + indexer + jobs
│   ├── package.json
│   └── Dockerfile
├── frontend/
│   ├── app/
│   │   ├── page.tsx            # Main app shell with tab nav
│   │   ├── layout.tsx          # Root layout + NotificationProvider
│   │   ├── globals.css         # Design system (IBM Plex Mono + Space Grotesk)
│   │   └── dashboard/page.tsx  # Analytics dashboard + arch diagram
│   ├── components/
│   │   ├── Header.tsx          # Nav with WS status indicator
│   │   ├── WalletGate.tsx      # Connect screen with feature grid
│   │   ├── CreateStreamModal.tsx # ETH + ERC20 stream creation
│   │   ├── StreamsPanel.tsx    # Stream list with filter tabs
│   │   ├── StreamCard.tsx      # Live-balance stream card
│   │   ├── StreamDetail.tsx    # Withdraw/cancel + event history
│   │   └── NotificationProvider.tsx # Toast system + context
│   ├── hooks/
│   │   ├── useWallet.ts        # Wallet connection
│   │   ├── useStreamFlow.ts    # Contract interactions
│   │   ├── useLiveBalance.ts   # RAF 60fps balance counter
│   │   ├── useWebSocket.ts     # Socket.IO client
│   │   └── useAnalytics.ts     # Backend API polling
│   └── lib/
│       ├── contract.ts         # ABI + address (auto-generated)
│       └── utils.ts            # Formatting helpers
├── .github/workflows/ci.yml    # 5-job CI pipeline
├── docker-compose.yml          # Postgres + Redis + backend
├── hardhat.config.ts
├── start-local.sh              # One-command local setup
└── .env.example
```

---

## 🔐 Security Highlights

| Protection | Implementation |
|---|---|
| Reentrancy | `ReentrancyGuard` + Checks-Effects-Interactions on every state-change |
| Overflow | Balance capped at deposit — cannot drain more than locked |
| Pause | `Pausable` for emergency stop of `createEthStream` / `createTokenStream` |
| Fee cap | `MAX_FEE_BPS = 500` (5%) hardcoded — owner cannot extract more |
| Transfer safety | ERC20 uses `SafeERC20.safeTransfer` — handles non-standard tokens |
| NFT auth | Withdraw requires `ownerOf(nftTokenId) == msg.sender` |
| Admin separation | `owner` ≠ `treasury` — keys can be different multisigs |

---

## 🧩 Advanced Extensions (next steps)

- **Foundry tests** — parallel fuzz tests alongside Hardhat
- **Governance module** — on-chain voting to adjust `protocolFeeBps`
- **Stream collateral** — use stream NFT as loan collateral in Aave
- **zk payment proofs** — prove you received X tokens without revealing identity
- **Multi-chain** — deploy same contract on Arbitrum, Base, Optimism
- **The Graph Studio** — deploy subgraph to hosted service for production GraphQL

---

## 📜 License
MIT
