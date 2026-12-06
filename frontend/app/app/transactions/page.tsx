"use client";

import { useEffect, useState } from "react";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { EXPLORER, receipt } from "@/lib/stellar";

export default function TransactionsPage() {
  const { transactions, owner } = useStellar();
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
  const visible = transactions.filter((tx) => (!owner || tx.owner === owner) && (filter === "All" || tx.action === filter));
  return <section className="py-10 flex-1" style={{ color: color.textPrimary }}>
    <header className="mb-8"><h1 className="text-4xl tracking-tight mb-3">Transactions</h1><p style={{ color: color.textMuted }}>Wallet receipts saved on this device. Confirmations are checked on Stellar Testnet.</p></header>
    <div className="flex flex-wrap gap-2 mb-6">{["All", "Swap", "Add", "Remove", "Trustline"].map((value) => <button key={value} className="px-4 py-2" style={{ backgroundColor: filter === value ? color.surface3 : color.surface1 }} onClick={() => setFilter(value)}>{value}</button>)}</div>
    {error && <p role="alert" style={{ color: color.error }}>{error}</p>}
    {!visible.length && <p className="py-8" style={{ color: color.textMuted }}>Your submitted transactions will appear here.</p>}
    <div className="overflow-x-auto">{visible.length > 0 && <table className="w-full text-left"><thead><tr style={{ color: color.textMuted }}>{["Action", "Time", "Status", "Transaction"].map((label) => <th className="py-4 font-normal" key={label}>{label}</th>)}</tr></thead><tbody>{visible.map((tx) => <tr className="border-t" style={{ borderColor: color.borderSubtle }} key={tx.hash}><td className="py-5 pr-4">{tx.action}</td><td className="pr-4 whitespace-nowrap">{new Date(tx.time).toLocaleString()}</td><td className="pr-4">{statuses[tx.hash] ?? tx.status}</td><td><a className="underline" target="_blank" rel="noreferrer" href={`${EXPLORER}/tx/${tx.hash}`}>{tx.hash.slice(0, 8)}…{tx.hash.slice(-8)} ↗</a></td></tr>)}</tbody></table>}</div>
  </section>;
}
