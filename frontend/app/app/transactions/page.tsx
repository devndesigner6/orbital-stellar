"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { EXPLORER, POOL, TOKENS, decimal, server } from "@/lib/stellar";
import { fetchHistory, type History } from "@/lib/stellar-history";
import deployments from "../../../../soroban/deployments.json";

const V2 = deployments.testnetV2;
// History must come from the same contract the app trades with; the deploy ledger only applies to the recorded pool.
const START = POOL === V2.pool ? V2.deployLedger : 0;
const SYMBOLS = TOKENS.map((token) => token.symbol);

export default function TransactionsPage() {
  const { owner, connect } = useStellar();
  const [filter, setFilter] = useState("All");
  const [history, setHistory] = useState<History | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [connectError, setConnectError] = useState("");
  const request = useRef(0);
  const load = useCallback(async () => {
    if (!owner || !POOL) return;
    // Only the latest request may write, so a slow earlier read or an old account never overwrites the list.
    const id = ++request.current;
    const live = () => id === request.current;
    setLoading(true); setError("");
    try { const next = await fetchHistory(server, POOL, START, owner, SYMBOLS, decimal); if (live()) setHistory(next); }
    catch { if (live()) setError("Stellar Testnet RPC could not be read. Try again in a moment."); }
    finally { if (live()) setLoading(false); }
  }, [owner]);
  useEffect(() => {
    const requests = request;
    setHistory(null);
    void load();
    return () => { requests.current++; };
  }, [load]);
  const visible = history?.rows.filter((row) => filter === "All" || row.action === filter) ?? [];
  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <header className="mb-9">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Stellar activity</p>
      <h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-3">Transactions</h1>
      <p className="max-w-xl text-sm leading-6" style={{ color: color.textMuted }}>Your swaps and liquidity actions, read from pool contract events on Stellar Testnet. Each row links to its transaction.</p>
    </header>
    {!owner && <div className="p-8 sm:p-12" style={{ backgroundColor: color.surface1 }}><p className="text-xl mb-3">Connect your Stellar wallet</p><p className="text-sm mb-6" style={{ color: color.textMuted }}>Activity is shown only for your connected account.</p><button onClick={() => { setConnectError(""); connect().catch((error) => setConnectError(error instanceof Error ? error.message : "Wallet connection failed.")); }} className="px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Connect Wallet</button>{connectError && <p role="alert" className="mt-4 text-sm" style={{ color: color.error }}>{connectError}</p>}</div>}
    {owner && <>
      <div className="flex flex-wrap items-center gap-1 mb-7" role="group" aria-label="Filter transactions">
        {["All", "Swap", "Add", "Remove", "Collect", "Claim", "Deferred"].map((value) => <button key={value} aria-pressed={filter === value} className="px-4 py-2.5 text-xs transition-colors" style={{ backgroundColor: filter === value ? color.textPrimary : color.surface1, color: filter === value ? color.bg : color.textSecondary }} onClick={() => setFilter(value)}>{value}</button>)}
        <button className="ml-auto px-4 py-2.5 text-xs" disabled={loading} style={{ backgroundColor: color.surface1, color: color.textSecondary }} onClick={() => void load()}>{loading ? "Loading…" : "Refresh"}</button>
      </div>
      {error && <p role="alert" className="mb-5" style={{ color: color.error }}>{error}</p>}
      {history && history.from > V2.deployLedger && <p className="mb-5 text-xs" style={{ color: color.textMuted }}>Showing events from ledger {history.from}. Older events are past the RPC retention window; open your account in the explorer for full history.</p>}
      {history?.truncated && <p className="mb-5 text-xs" style={{ color: color.textMuted }}>Showing the oldest {history.rows.length} matching events. Newer ones are in the explorer.</p>}
      {!loading && history && !visible.length && <div className="border-t border-b py-10" style={{ borderColor: color.borderSubtle }}><p className="text-lg mb-2">No {filter === "All" ? "activity" : filter.toLowerCase() + " activity"} found for this account.</p><p className="text-sm" style={{ color: color.textMuted }}>Confirmed pool actions appear here within a few seconds.</p></div>}
      {visible.length > 0 && <div className="overflow-x-auto border-t" style={{ borderColor: color.border }}><table className="w-full min-w-[720px] text-left"><thead><tr className="text-[10px] uppercase tracking-widest" style={{ color: color.textMuted }}>{["Action", "Details", "Time", "Transaction"].map((label) => <th className="py-4 pr-4 font-normal" key={label}>{label}</th>)}</tr></thead><tbody>{visible.map((row) => <tr className="border-t text-sm" style={{ borderColor: color.borderSubtle }} key={row.id}><td className="py-5 pr-4">{row.action}</td><td className="pr-4 font-mono">{row.detail}</td><td className="pr-4 whitespace-nowrap" style={{ color: color.textMuted }}>{new Date(row.time).toLocaleString()}</td><td><a className="inline-flex items-center gap-1 underline underline-offset-4 font-mono" target="_blank" rel="noreferrer" href={`${EXPLORER}/tx/${row.hash}`}>{row.hash.slice(0, 8)}…{row.hash.slice(-8)} <ArrowUpRight size={14} /></a></td></tr>)}</tbody></table></div>}
      <p className="mt-6 text-xs" style={{ color: color.textMuted }}><a className="underline underline-offset-4" target="_blank" rel="noreferrer" href={`${EXPLORER}/account/${owner}`}>View this account on Stellar Expert</a></p>
    </>}
  </section>;
}
