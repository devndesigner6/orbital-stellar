"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { poolState, receipt, server, walletState, type Band } from "@/lib/stellar";
import { connectWallet, disconnectWallet } from "@/lib/stellar-wallet";

type Transaction = { hash: string; owner: string; action: string; time: number; status: string };
type State = {
  owner: string; bands: Band[] | null; wallet: Awaited<ReturnType<typeof walletState>> | null;
  ledger: number | null; loading: boolean; error: string; transactions: Transaction[];
  connect: () => Promise<void>; disconnect: () => void; refresh: () => Promise<void>;
  submit: (action: string, send: () => Promise<string>) => Promise<string>;
};
const Context = createContext<State | null>(null);
const STORAGE = "orbital.stellar.transactions.v1";

export function StellarProvider({ children }: { children: React.ReactNode }) {
  const [owner, setOwner] = useState("");
  const [bands, setBands] = useState<Band[] | null>(null);
  const [wallet, setWallet] = useState<State["wallet"]>(null);
  const [ledger, setLedger] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? "[]");
      if (Array.isArray(saved)) return saved.filter((row) => typeof row?.hash === "string" && /^[a-f0-9]{64}$/.test(row.hash) && typeof row.owner === "string" && typeof row.action === "string" && typeof row.time === "number" && Number.isFinite(row.time) && typeof row.status === "string").slice(0, 100);
    } catch { /* Ignore an unreadable browser cache. */ }
    return [];
  });
  const generation = useRef(0);
  const active = useRef(false);

  const refresh = useCallback(async () => {
    const current = ++generation.current;
    const results = await Promise.allSettled([server.getLatestLedger(), poolState(), owner ? walletState(owner) : Promise.resolve(null)]);
    if (current !== generation.current) return;
    const [network, pool, balances] = results;
    setLedger(network.status === "fulfilled" ? network.value.sequence : null);
    setBands(pool.status === "fulfilled" ? pool.value : null);
    setWallet(balances.status === "fulfilled" ? balances.value : null);
    setError(network.status === "rejected" ? "Stellar RPC is unavailable. Retry to reconnect." : pool.status === "rejected" ? "Pool reserves could not be verified." : balances.status === "rejected" ? "Wallet balances could not be read." : "");
    setLoading(false);
  }, [owner]);

  const invalidateReads = useCallback(() => { generation.current++; }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 30_000);
    return () => { clearInterval(timer); invalidateReads(); };
  }, [refresh, invalidateReads]);

  const update = useCallback((transaction: Transaction) => {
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
    try {
      const hash = await send();
      const transaction = { hash, owner, action, time: Date.now(), status: "Submitted" };
      update(transaction);
      try { update({ ...transaction, status: await receipt(hash) }); } catch { /* The transaction remains submitted while RPC is unavailable. */ }
      await refresh();
      return hash;
    } finally { active.current = false; }
  }

  return <Context.Provider value={{ owner, bands, wallet, ledger, loading, error, transactions,
    connect: async () => {
      if (active.current) throw new Error("A wallet request is already in progress.");
      active.current = true;
      try { const account = await connectWallet(); invalidateReads(); setWallet(null); setOwner(account); }
      finally { active.current = false; }
    },
    disconnect: () => { generation.current++; setOwner(""); setWallet(null); void disconnectWallet().catch(() => {}); }, refresh, submit,
  }}>{children}</Context.Provider>;
}

export function useStellar() {
  const state = useContext(Context);
  if (!state) throw new Error("StellarProvider is required.");
  return state;
}
