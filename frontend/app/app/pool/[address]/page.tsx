"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { TokenIcon } from "@/components/app/shared/TokenIcon";
import { LEGACY_POOL, POOL, POOL_LABEL, TOKENS, EXPLORER, decimal } from "@/lib/stellar";
import { bandLabel, NUM_BANDS } from "@/lib/bands";
import { bandStatus, radiusShare } from "@/lib/orbital-v2";

export default function PoolDetailPage() {
  const { address } = useParams<{ address: string }>();
  const { pool, error, loading, refresh, ledger } = useStellar();
  if (address !== POOL) return <p className="py-10">Unknown pool. <Link className="underline" href="/app/pools">View pools</Link></p>;
  const active = pool?.bands.filter((band) => band.r > 0n).length;

  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <Link href="/app/pools" className="inline-block mb-9 text-xs underline underline-offset-4" style={{ color: color.textMuted }}>← All pools</Link>
    <header className="flex flex-wrap justify-between gap-7 mb-10">
      <div>
        <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Stellar Testnet</p>
        <div className="flex flex-wrap items-center gap-3 mb-3">{TOKENS.map((token) => <TokenIcon key={token.symbol} symbol={token.symbol} size={28} />)}<h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[28px] sm:text-[40px] leading-none sm:ml-2">{POOL_LABEL}</h1></div>
        <p className="text-sm leading-6 max-w-xl" style={{ color: color.textMuted }}>A single Soroban reserve basket traded on one curve. Each of the 31 depeg bands is a tick: liquidity in a band stays active until a price falls to its floor.</p>
      </div>
      <div className="flex items-start gap-2"><Link href={`/app/pool/${POOL}/add`} className="px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Add liquidity</Link><Link href="/app/swap" className="px-5 py-3 text-sm" style={{ backgroundColor: color.surface2 }}>Swap</Link></div>
    </header>

    <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-px mb-10" style={{ backgroundColor: color.borderSubtle }}>
      <div className="p-5" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Active bands</p><p className="font-mono text-xl">{active === undefined ? (error ? "Unavailable" : "Reading…") : `${active} / ${NUM_BANDS}`}</p></div>
      {TOKENS.map((token, index) => <div key={token.symbol} className="p-5" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}><span className="normal-case">{token.symbol}</span> reserves</p><p className="font-mono text-xl tabular-nums">{pool ? decimal(pool.reserves[index]) : error ? "Unavailable" : "Reading…"}</p></div>)}
      <div className="p-5" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Swap fee</p><p className="font-mono text-xl">{pool ? `${pool.fee / 100} bp` : error ? "Unavailable" : "Reading…"}</p></div>
      <div className="p-5" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Last read</p><p className="font-mono text-xl">{ledger ? `Ledger ${ledger.toLocaleString()}` : error ? "Unavailable" : "Reading…"}</p></div>
    </div>

    <div className="flex justify-between items-end gap-4 mb-4"><div><h2 className="text-xl">Depeg bands</h2><p className="text-xs mt-1" style={{ color: color.textMuted }}>Tightest first. A band at its boundary has handed its range to the bands below it.</p></div><button onClick={() => void refresh()} className="text-xs underline underline-offset-4" disabled={loading}>Refresh</button></div>
    {error && <p role="alert" className="py-4" style={{ color: color.error }}>{error}</p>}
    {loading && <p role="status" className="py-5 text-sm" style={{ color: color.textMuted }}>Reading contract state…</p>}
    {pool && <div className="overflow-x-auto border-t" style={{ borderColor: color.border }}><table className="w-full min-w-[560px] text-left"><thead><tr className="text-[10px] uppercase tracking-widest" style={{ color: color.textMuted }}>{["Band", "Price floor", "Share of liquidity", "Status"].map((label) => <th className="py-4 pr-4 font-normal" key={label}>{label}</th>)}</tr></thead>
      <tbody>{pool.bands.map((band) => <tr key={band.id} className="border-t text-sm" style={{ borderColor: color.borderSubtle, color: band.r > 0n ? color.textPrimary : color.textMuted }}><td className="py-3 pr-4">{band.id + 1}</td><td className="pr-4 font-mono">{bandLabel(band.id)}</td><td className="pr-4 font-mono tabular-nums">{radiusShare(band.r, pool.radiusTotal)}</td><td style={{ color: band.r > 0n && band.interior ? color.success : undefined }}>{bandStatus(band)}</td></tr>)}</tbody></table></div>}
    <a className="inline-flex items-center gap-1 mt-8 text-xs font-mono underline underline-offset-4 break-all" href={`${EXPLORER}/contract/${POOL}`} target="_blank" rel="noreferrer">View contract {POOL} <ArrowUpRight size={14} /></a>
    <p className="mt-3 text-xs" style={{ color: color.textMuted }}>The earlier three-band pool stays on Testnet with its recorded transactions; its LP shares do not move to this pool. <a className="underline underline-offset-4 font-mono break-all" href={`${EXPLORER}/contract/${LEGACY_POOL}`} target="_blank" rel="noreferrer">{LEGACY_POOL}</a></p>
  </section>;
}
