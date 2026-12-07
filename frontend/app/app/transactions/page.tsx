"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { EXPLORER, receipt } from "@/lib/stellar";

export default function TransactionsPage() {
  const { transactions, owner, connect } = useStellar();
  const [filter, setFilter] = useState("All");
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const pending = transactions.filter((tx) => tx.status !== "Confirmed" && tx.status !== "Failed on-chain");
    void Promise.all(pending.map(async (tx) => {
      try { const status = await receipt(tx.hash); if (live) setStatuses((old) => ({ ...old, [tx.hash]: status })); }
      catch { if (live) setError("Confirmation could not be read. Open the transaction in the explorer."); }
    }));
    return () => { live = false; };
  }, [transactions]);
  const visible = owner ? transactions.filter((tx) => tx.owner === owner && (filter === "All" || tx.action === filter)) : [];
  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <header className="mb-9">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Stellar receipts</p>
      <h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-3">Transactions</h1>
      <p className="max-w-xl text-sm leading-6" style={{ color: color.textMuted }}>Wallet actions saved on this device. Each receipt links to its Stellar Testnet transaction.</p>
    </header>
    {!owner && <div className="p-8 sm:p-12" style={{ backgroundColor: color.surface1 }}><p className="text-xl mb-3">Connect your Stellar wallet</p><p className="text-sm mb-6" style={{ color: color.textMuted }}>Your submitted transactions are shown only for your connected account.</p><button onClick={() => void connect()} className="px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Connect Wallet</button></div>}
    {owner && <>
      <div className="flex flex-wrap gap-1 mb-7" role="group" aria-label="Filter transactions">{["All", "Swap", "Add", "Remove", "Trustline"].map((value) => <button key={value} aria-pressed={filter === value} className="px-4 py-2.5 text-xs transition-colors" style={{ backgroundColor: filter === value ? color.textPrimary : color.surface1, color: filter === value ? color.bg : color.textSecondary }} onClick={() => setFilter(value)}>{value}</button>)}</div>
      {error && <p role="alert" className="mb-5" style={{ color: color.error }}>{error}</p>}
      {!visible.length && <div className="border-t border-b py-10" style={{ borderColor: color.borderSubtle }}><p className="text-lg mb-2">No {filter === "All" ? "transactions" : filter.toLowerCase() + " transactions"} here yet.</p><p className="text-sm" style={{ color: color.textMuted }}>Signed actions will appear after submission.</p></div>}
      {visible.length > 0 && <div className="overflow-x-auto border-t" style={{ borderColor: color.border }}><table className="w-full min-w-[620px] text-left"><thead><tr className="text-[10px] uppercase tracking-widest" style={{ color: color.textMuted }}>{["Action", "Time", "Status", "Transaction"].map((label) => <th className="py-4 pr-4 font-normal" key={label}>{label}</th>)}</tr></thead><tbody>{visible.map((tx) => <tr className="border-t text-sm" style={{ borderColor: color.borderSubtle }} key={tx.hash}><td className="py-5 pr-4">{tx.action}</td><td className="pr-4 whitespace-nowrap" style={{ color: color.textMuted }}>{new Date(tx.time).toLocaleString()}</td><td className="pr-4">{statuses[tx.hash] ?? tx.status}</td><td><a className="inline-flex items-center gap-1 underline underline-offset-4 font-mono" target="_blank" rel="noreferrer" href={`${EXPLORER}/tx/${tx.hash}`}>{tx.hash.slice(0, 8)}…{tx.hash.slice(-8)} <ArrowUpRight size={14} /></a></td></tr>)}</tbody></table></div>}
    </>}
  </section>;
}
