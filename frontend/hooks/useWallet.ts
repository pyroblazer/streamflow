"use client";
import { useState, useEffect, useCallback } from "react";
import { ethers, BrowserProvider, JsonRpcSigner } from "ethers";

export interface WalletState {
  address: string | null;
  provider: BrowserProvider | null;
  signer: JsonRpcSigner | null;
  chainId: number | null;
  balance: string | null;
  isConnecting: boolean;
  error: string | null;
}

const SUPPORTED: Record<number, string> = {
  31337: "Hardhat Local",
  11155111: "Sepolia Testnet",
  1: "Ethereum Mainnet",
};

export function useWallet() {
  const [state, setState] = useState<WalletState>({
    address: null, provider: null, signer: null,
    chainId: null, balance: null, isConnecting: false, error: null,
  });

  const connect = useCallback(async () => {
    if (typeof window === "undefined" || !window.ethereum) {
      setState(s => ({ ...s, error: "No wallet detected. Install MetaMask." }));
      return;
    }
    setState(s => ({ ...s, isConnecting: true, error: null }));
    try {
      const provider = new BrowserProvider(window.ethereum);
      await provider.send("eth_requestAccounts", []);
      const signer = await provider.getSigner();
      const address = await signer.getAddress();
      const network = await provider.getNetwork();
      const chainId = Number(network.chainId);
      const bal = await provider.getBalance(address);
      setState({
        address, provider, signer, chainId,
        balance: ethers.formatEther(bal).slice(0, 8),
        isConnecting: false, error: null,
      });
      sessionStorage.setItem("sf_wallet", "1");
    } catch (err: any) {
      setState(s => ({
        ...s, isConnecting: false,
        error: err.code === 4001 ? "Rejected." : err.message,
      }));
    }
  }, []);

  const disconnect = useCallback(() => {
    sessionStorage.removeItem("sf_wallet");
    setState({ address: null, provider: null, signer: null, chainId: null, balance: null, isConnecting: false, error: null });
  }, []);

  useEffect(() => {
    if (sessionStorage.getItem("sf_wallet")) connect();
  }, [connect]);

  useEffect(() => {
    if (!window.ethereum) return;
    const onAccounts = (accounts: string[]) => {
      if (!accounts.length) disconnect();
      else setState(s => ({ ...s, address: accounts[0] }));
    };
    const onChain = () => window.location.reload();
    window.ethereum.on("accountsChanged", onAccounts);
    window.ethereum.on("chainChanged", onChain);
    return () => {
      window.ethereum?.removeListener("accountsChanged", onAccounts);
      window.ethereum?.removeListener("chainChanged", onChain);
    };
  }, [disconnect]);

  const networkName = state.chainId ? SUPPORTED[state.chainId] ?? `Chain ${state.chainId}` : null;
  const isSupported = state.chainId ? !!SUPPORTED[state.chainId] : false;
  return { ...state, connect, disconnect, networkName, isSupported };
}

declare global { interface Window { ethereum?: any; } }
