"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { BANDS, POOL, TOKENS, EXPLORER, decimal } from "@/lib/stellar";

export default function PoolDetailPage() {
  const { address } = useParams<{ address: string }>();
  const { bands, error, loading } = useStellar();
  if (address !== POOL) return <p className="py-10">Unknown pool. <Link className="underline" href="/app/pools">View pools</Link></p>;
  return <section className="py-10 space-y-8 flex-1" style={{ color: color.textPrimary }}>
    <header><p className="text-xs uppercase tracking-widest mb-4" style={{ color: color.textMuted }}>Stellar Testnet / Soroban</p><h1 className="text-4xl tracking-tight">USDC / PYUSD</h1></header>
    <a className="underline text-xs break-all" href={`${EXPLORER}/contract/${POOL}`} target="_blank" rel="noreferrer">{POOL} ↗</a>
    <div className="flex gap-6"><Link className="underline" href={`/app/pool/${POOL}/add`}>Add liquidity</Link><Link className="underline" href="/app/swap">Swap</Link></div>
    {error && <p role="alert" style={{ color: color.error }}>{error}</p>}{loading && <p>Reading contract state…</p>}
    <div className="grid md:grid-cols-3 gap-px">{bands?.map((state, index) => <article className="p-6" style={{ backgroundColor: color.surface1 }} key={index}><h2 className="text-2xl mb-5">{BANDS[index].title}</h2><p className="mb-4 text-sm">Concentration factor: {BANDS[index].factor}</p>{TOKENS.map((token, i) => <p key={token.symbol} className="flex justify-between gap-4 py-2"><span>{token.symbol}</span><span>{decimal(state.reserves[i])}</span></p>)}<p className="mt-4 text-sm">LP shares: {decimal(state.shares)}</p></article>)}</div>
    <p className="max-w-2xl leading-relaxed" style={{ color: color.textSecondary }}>Each band maintains its own reserves and LP shares. Deposits use proportional token amounts. A 1 bp swap fee, rounded up to token precision, stays in the selected band.</p>
  </section>;
}
