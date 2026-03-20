#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# StreamFlow Protocol v2 — Local Development Setup
# Usage: bash start-local.sh
# ─────────────────────────────────────────────────────────────────────────────
set -e

CYAN='\033[0;36m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
RED='\033[0;31m'; BOLD='\033[1m'; NC='\033[0m'

log()  { echo -e "${CYAN}${BOLD}[StreamFlow]${NC} $1"; }
ok()   { echo -e "${GREEN}✓${NC} $1"; }
warn() { echo -e "${YELLOW}⚠${NC}  $1"; }
err()  { echo -e "${RED}✗${NC}  $1"; exit 1; }

echo ""
echo -e "${CYAN}${BOLD}  ⚡ StreamFlow Protocol v2 — Local Setup${NC}"
echo -e "${CYAN}  ─────────────────────────────────────────${NC}"
echo ""

# ── Node check ────────────────────────────────────────────────────────────────
command -v node &>/dev/null || err "Node.js not found — install from https://nodejs.org"
NODE_VER=$(node -v | cut -dv -f2 | cut -d. -f1)
[ "$NODE_VER" -ge 18 ] || err "Node.js 18+ required (found $(node -v))"
ok "Node.js $(node -v)"

# ── Docker check (optional, for Postgres + Redis) ─────────────────────────────
if command -v docker &>/dev/null; then
  log "Starting Docker services (Postgres + Redis)..."
  docker-compose up -d postgres redis 2>/dev/null && ok "Postgres + Redis running" \
    || warn "Docker services failed — backend will run without DB/cache"
else
  warn "Docker not found — skipping Postgres + Redis (backend runs in memory-only mode)"
fi

# ── Install deps ──────────────────────────────────────────────────────────────
log "Installing root dependencies..."
npm install --silent && ok "Root deps installed"

log "Installing frontend dependencies..."
cd frontend && npm install --silent && cd .. && ok "Frontend deps installed"

log "Installing backend dependencies..."
cd backend && npm install --silent && cd .. && ok "Backend deps installed"

# ── .env ──────────────────────────────────────────────────────────────────────
[ -f .env ] || { cp .env.example .env; ok ".env created from .env.example"; }

# ── Kill stale processes ──────────────────────────────────────────────────────
pkill -f "hardhat node" 2>/dev/null || true
pkill -f "server.js" 2>/dev/null || true
sleep 1

# ── Start Hardhat node ────────────────────────────────────────────────────────
log "Starting Hardhat local node..."
npx hardhat node > /tmp/hardhat.log 2>&1 &
HARDHAT_PID=$!
sleep 4
ok "Hardhat node running (PID $HARDHAT_PID, logs: /tmp/hardhat.log)"

# ── Compile ───────────────────────────────────────────────────────────────────
log "Compiling contracts..."
npx hardhat compile 2>&1 | grep -E "(Compiled|Error|Warning)" || true
ok "Contracts compiled"

# ── Tests ─────────────────────────────────────────────────────────────────────
log "Running test suite..."
npx hardhat test 2>&1
ok "All tests passed"

# ── Deploy ────────────────────────────────────────────────────────────────────
log "Deploying to localhost..."
npx hardhat run scripts/deploy.ts --network localhost
ok "Contract deployed and address written to frontend/lib/contract.ts"

# ── Start backend ─────────────────────────────────────────────────────────────
log "Starting backend server..."
cd backend && node server.js > /tmp/backend.log 2>&1 &
BACKEND_PID=$!
cd ..
sleep 2
ok "Backend running (PID $BACKEND_PID, logs: /tmp/backend.log)"

# ── Print accounts ────────────────────────────────────────────────────────────
echo ""
echo -e "${CYAN}${BOLD}  📋 Hardhat Test Accounts${NC}"
echo -e "${CYAN}  ──────────────────────────${NC}"
echo "  #0  0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
echo "  Key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
echo ""
echo "  #1  0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
echo "  Key 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
echo ""
echo -e "${CYAN}  🌐 MetaMask Network${NC}"
echo "  Name:     Hardhat Local"
echo "  RPC:      http://127.0.0.1:8545"
echo "  Chain ID: 31337"
echo ""
echo -e "${CYAN}  🔌 Services${NC}"
echo "  Frontend  → http://localhost:3000"
echo "  Backend   → http://localhost:4000"
echo "  Health    → http://localhost:4000/health"
echo "  Stats API → http://localhost:4000/api/stats"
echo ""

# ── Start frontend ────────────────────────────────────────────────────────────
echo -e "${GREEN}${BOLD}  ✅ All systems ready — starting frontend...${NC}"
echo ""
cd frontend && npm run dev
