import { ethers } from "ethers";

export function formatEth(wei: bigint, d = 6): string {
  const [int, frac = ""] = ethers.formatEther(wei).split(".");
  return `${int}.${frac.slice(0, d).padEnd(d, "0")}`;
}

export function shortAddress(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

export function formatDuration(seconds: bigint | number): string {
  const s = typeof seconds === "bigint" ? Number(seconds) : seconds;
  if (s <= 0) return "0s";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h && `${h}h`, m && `${m}m`, sec && `${sec}s`].filter(Boolean).join(" ");
}

export function ethPerHourToWeiPerSec(ethPerHour: string): bigint {
  if (!ethPerHour || parseFloat(ethPerHour) <= 0) return 0n;
  return ethers.parseEther(ethPerHour) / 3600n;
}

export function estimateDeposit(weiPerSec: bigint, hours: number): bigint {
  return weiPerSec * BigInt(Math.ceil(hours * 3600));
}
