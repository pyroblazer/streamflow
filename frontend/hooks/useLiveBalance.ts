"use client";
import { useState, useEffect, useRef } from "react";
import { StreamWithMetrics } from "./useStreamFlow";

export function useLiveBalance(stream: StreamWithMetrics | null): bigint {
  const [live, setLive] = useState<bigint>(0n);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!stream || stream.status !== 0) {
      setLive(stream?.accrued ?? 0n);
      return;
    }

    const tick = () => {
      const now = BigInt(Math.floor(Date.now() / 1000));
      const elapsed = now - stream.lastWithdrawTime;
      const accrued = elapsed * stream.flowRate;
      const available = stream.deposit - stream.totalWithdrawn;
      setLive(accrued > available ? available : accrued);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [stream]);

  return live;
}
