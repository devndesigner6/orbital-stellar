"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { poolState, receipt, server, walletState, type PoolState } from "@/lib/stellar";
import { connectWallet, disconnectWallet } from "@/lib/stellar-wallet";
import { connectPasskeyAccount, createPasskeyAccount, disconnectPasskeyAccount } from "@/lib/passkey-wallet";
import { StrKey } from "@stellar/stellar-sdk";
import { receiptsForOwner, storedReceipts, type TransactionReceipt } from "@/lib/stellar-receipts";

type State = {
  owner: string; pool: PoolState | null; wallet: Awaited<ReturnType<typeof walletState>> | null;
  ledger: number | null; loading: boolean; error: string; transactions: TransactionReceipt[];
  connect: () => Promise<void>; connectPasskey: (create: boolean) => Promise<void>; disconnect: () => void; refresh: () => Promise<void>;
  submit: (action: string, send: () => Promise<string>) => Promise<string>;
};
const Context = createContext<State | null>(null);
const STORAGE = "orbital.stellar.transactions.v1";

export function StellarProvider({ children }: { children: React.ReactNode }) {
  const [owner, setOwner] = useState("");
  const [pool, setPool] = useState<PoolState | null>(null);
  const [wallet, setWallet] = useState<State["wallet"]>(null);
  const [ledger, setLedger] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [transactions, setTransactions] = useState<TransactionReceipt[]>(() => {
    if (typeof window === "undefined") return [];
    try { return storedReceipts(localStorage.getItem(STORAGE)); }
    catch { return []; }
  });
  const generation = useRef(0);
  const active = useRef(false);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    const results = await Promise.allSettled([server.getLatestLedger(), poolState(), owner ? walletState(owner) : Promise.resolve(null)]);
    if (current !== generation.current) return;
    const [network, state, balances] = results;
    // Keep the last good reads through a failed poll (a rate limit or RPC blip); the error line says what failed.
    if (network.status === "fulfilled") setLedger(network.value.sequence);
    if (state.status === "fulfilled") setPool(state.value);
    if (balances.status === "fulfilled") setWallet(balances.value);
    setError(network.status === "rejected" ? "Stellar RPC is unavailable. Retrying every 30 seconds." : state.status === "rejected" ? "Pool reserves could not be verified." : balances.status === "rejected" ? "Wallet balances could not be read." : "");
    setLoading(false);
  }, [owner]);

  const invalidateReads = useCallback(() => { generation.current++; }, []);

  useEffect(() => {
    void refresh();
    // Hidden tabs skip the poll to stay under the public RPC rate limit.
    const timer = setInterval(() => void (document.hidden || refresh()), 30_000);
    return () => { clearInterval(timer); invalidateReads(); };
  }, [refresh, invalidateReads]);

  const update = useCallback((transaction: TransactionReceipt) => {
    setTransactions((old) => {
      const next = [transaction, ...old.filter((row) => row.hash !== transaction.hash)].slice(0, 100);
      try { localStorage.setItem(STORAGE, JSON.stringify(next)); } catch { /* Receipts remain accessible in the explorer. */ }
      return next;
    });
  }, []);

  async function submit(action: string, send: () => Promise<string>) {
    if (!owner) throw new Error("Connect your Stellar wallet first.");
    if (active.current) throw new Error("A wallet request is already in progress.");
    active.current = true;
    let hash: string;
    // Hold the lock only while the wallet signs and submits, not while waiting for the receipt.
    try { hash = await send(); } finally { active.current = false; }
    const transaction = { hash, owner, action, time: Date.now(), status: "Submitted" };
    update(transaction);
    try { update({ ...transaction, status: await receipt(hash) }); } catch { /* The transaction remains submitted while RPC is unavailable. */ }
    await refresh();
    return hash;
  }

  async function link(connector: () => Promise<string>) {
    if (active.current) throw new Error("A wallet request is already in progress.");
    active.current = true;
    try { const account = await connector(); invalidateReads(); setWallet(null); setOwner(account); }
    finally { active.current = false; }
  }

  return <Context.Provider value={{ owner, pool, wallet, ledger, loading, error, transactions: receiptsForOwner(transactions, owner),
    connect: () => link(connectWallet),
    connectPasskey: (create) => link(create ? createPasskeyAccount : connectPasskeyAccount),
    disconnect: () => { generation.current++; setOwner(""); setWallet(null); void (StrKey.isValidContract(owner) ? disconnectPasskeyAccount() : disconnectWallet()).catch(() => {}); }, refresh, submit,
  }}>{children}</Context.Provider>;
}

export function useStellar() {
  const state = useContext(Context);
  if (!state) throw new Error("StellarProvider is required.");
  return state;
}
