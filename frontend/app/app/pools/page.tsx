"use client";

import Link from "next/link";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { BANDS, POOL, TOKENS, decimal } from "@/lib/stellar";

export default function PoolsPage() {
  const { bands, loading, error, refresh, ledger } = useStellar();
  return <section className="py-10 flex-1" style={{ color: color.textPrimary }}>
    <header className="mb-8"><h1 className="text-4xl tracking-tight mb-3">Pools</h1><p style={{ color: color.textMuted }}>USDC / PYUSD · Stellar Testnet{ledger ? ` · Ledger ${ledger.toLocaleString()}` : ""}</p></header>
    {error && <p role="alert" style={{ color: color.error }}>{error} <button className="underline" onClick={() => void refresh()}>Retry</button></p>}
    {loading && <p role="status">Reading pool reserves…</p>}
    {bands && <div className="overflow-x-auto"><table className="w-full text-left border-collapse"><thead style={{ color: color.textMuted }}><tr className="border-b" style={{ borderColor: color.border }}>{["Pool", "Band", ...TOKENS.map((token) => `${token.symbol} reserves`), "LP shares", ""].map((label, index) => <th className="py-4 px-3 font-normal text-xs uppercase tracking-widest" key={index}>{label}</th>)}</tr></thead><tbody>{bands.map((state, index) => <tr key={index} className="border-b" style={{ borderColor: color.borderSubtle }}><td className="py-6 px-3"><Link className="underline" href={`/app/pool/${POOL}`}>USDC / PYUSD</Link></td><td className="px-3">{BANDS[index].title}</td>{state.reserves.map((amount, token) => <td className="px-3" key={token}>{decimal(amount)}</td>)}<td className="px-3">{decimal(state.shares)}</td><td className="px-3"><Link className="underline whitespace-nowrap" href={`/app/pool/${POOL}/add`}>Add liquidity ↗</Link></td></tr>)}</tbody></table></div>}
  </section>;
}
