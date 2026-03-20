"use client";
import { useState, useCallback } from "react";
import { ethers, Contract } from "ethers";
import { STREAMFLOW_ADDRESS, STREAMFLOW_ABI } from "../lib/contract";
import { useWallet } from "./useWallet";

export interface StreamWithMetrics {
  id: string;
  sender: string;
  receiver: string;
  token: string;
  flowRate: bigint;
  deposit: bigint;
  startTime: bigint;
  lastWithdrawTime: bigint;
  totalWithdrawn: bigint;
  status: number;
  nftTokenId: bigint;
  accrued: bigint;
  remaining: bigint;
  timeUntilExhausted: bigint;
  flowRatePerHour: string;
  progressPercent: number;
}

export function useStreamFlow() {
  const { signer, provider } = useWallet();
  const [loading, setLoading] = useState(false);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const getContract = useCallback((write = true) => {
    const p = write ? signer : provider;
    if (!p) throw new Error("Wallet not connected");
    return new Contract(STREAMFLOW_ADDRESS, STREAMFLOW_ABI, p);
  }, [signer, provider]);

  const tx = useCallback(async <T>(fn: () => Promise<T>): Promise<T | null> => {
    setLoading(true);
    setError(null);
    setTxHash(null);
    try {
      return await fn();
    } catch (err: any) {
      setError(parseError(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const createEthStream = useCallback(async (receiver: string, flowRate: bigint, depositEth: string) => {
    return tx(async () => {
      const c = getContract();
      const t = await c.createEthStream(receiver, flowRate, { value: ethers.parseEther(depositEth) });
      setTxHash(t.hash);
      const receipt = await t.wait();
      const event = receipt.logs.map((l: any) => { try { return c.interface.parseLog(l); } catch { return null; } })
        .find((e: any) => e?.name === "StreamCreated");
      return event?.args?.streamId as string ?? null;
    });
  }, [tx, getContract]);

  const createTokenStream = useCallback(async (receiver: string, token: string, flowRate: bigint, deposit: bigint) => {
    return tx(async () => {
      const c = getContract();
      const t = await c.createTokenStream(receiver, token, flowRate, deposit);
      setTxHash(t.hash);
      const receipt = await t.wait();
      const event = receipt.logs.map((l: any) => { try { return c.interface.parseLog(l); } catch { return null; } })
        .find((e: any) => e?.name === "StreamCreated");
      return event?.args?.streamId as string ?? null;
    });
  }, [tx, getContract]);

  const withdraw = useCallback(async (streamId: string) => {
    return tx(async () => {
      const c = getContract();
      const t = await c.withdraw(streamId);
      setTxHash(t.hash);
      await t.wait();
      return true;
    });
  }, [tx, getContract]);

  const cancelStream = useCallback(async (streamId: string) => {
    return tx(async () => {
      const c = getContract();
      const t = await c.cancelStream(streamId);
      setTxHash(t.hash);
      await t.wait();
      return true;
    });
  }, [tx, getContract]);

  const getStream = useCallback(async (streamId: string): Promise<StreamWithMetrics | null> => {
    try {
      const c = getContract(false);
      const [s, accrued, remaining, ttl] = await Promise.all([
        c.getStream(streamId),
        c.getAccruedBalance(streamId),
        c.getRemainingDeposit(streamId),
        c.timeUntilExhausted(streamId),
      ]);
      const flowRatePerHour = ethers.formatEther(s.flowRate * 3600n);
      const progressPercent = s.deposit > 0n
        ? Math.min(100, Number(s.totalWithdrawn * 100n / s.deposit))
        : 0;
      return {
        id: streamId,
        sender: s.sender,
        receiver: s.receiver,
        token: s.token,
        flowRate: s.flowRate,
        deposit: s.deposit,
        startTime: s.startTime,
        lastWithdrawTime: s.lastWithdrawTime,
        totalWithdrawn: s.totalWithdrawn,
        status: Number(s.status),
        nftTokenId: s.nftTokenId,
        accrued,
        remaining,
        timeUntilExhausted: ttl,
        flowRatePerHour,
        progressPercent,
      };
    } catch { return null; }
  }, [getContract]);

  const getUserStreams = useCallback(async (address: string): Promise<StreamWithMetrics[]> => {
    try {
      const c = getContract(false);
      const ids: string[] = await c.getSenderStreams(address);
      const streams = await Promise.all(ids.map(id => getStream(id)));
      return streams.filter(Boolean) as StreamWithMetrics[];
    } catch { return []; }
  }, [getContract, getStream]);

  return {
    createEthStream, createTokenStream,
    withdraw, cancelStream,
    getStream, getUserStreams,
    loading, txHash, error,
  };
}

function parseError(err: any): string {
  if (err?.code === "ACTION_REJECTED") return "Transaction rejected.";
  const msg: string = err?.reason ?? err?.message ?? "Unknown error";
  const map: Record<string, string> = {
    InvalidFlowRate: "Flow rate must be > 0.",
    InsufficientDeposit: "Deposit must cover at least 1 hour.",
    StreamNotActive: "Stream is no longer active.",
    NotAuthorized: "You are not authorised for this action.",
    NothingToWithdraw: "Nothing to withdraw yet.",
    TransferFailed: "ETH transfer failed.",
    ZeroAddress: "Cannot use zero address.",
    SameAddress: "Sender and receiver must differ.",
    InvalidToken: "Invalid ERC20 token address.",
  };
  for (const [k, v] of Object.entries(map)) if (msg.includes(k)) return v;
  return msg.length > 120 ? msg.slice(0, 120) + "…" : msg;
}
