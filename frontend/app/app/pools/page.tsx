"use client";

import Link from "next/link";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { TokenIcon } from "@/components/app/shared/TokenIcon";
import { POOL, POOL_LABEL, TOKENS, decimal } from "@/lib/stellar";
import { bandLabel, NUM_BANDS } from "@/lib/bands";
import { bandStatus, radiusShare } from "@/lib/orbital-v2";

export default function PoolsPage() {
  const { pool, loading, error, refresh, ledger } = useStellar();
  const funded = pool?.bands.filter((band) => band.r > 0n) ?? [];

  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <header className="mb-9">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Stellar Testnet</p>
      <h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-3">Pools</h1>
      <p className="max-w-xl text-sm leading-6" style={{ color: color.textMuted }}>One shared asset basket on a single curve. Each depeg band concentrates liquidity down to its own price floor.</p>
    </header>

    <div className="grid gap-px sm:grid-cols-2 lg:grid-cols-4 mb-10" style={{ backgroundColor: color.borderSubtle }}>
      <div className="p-5" style={{ backgroundColor: color.surface1 }}>
        <p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Pool</p>
        <div className="flex items-center gap-2">{TOKENS.map((token) => <TokenIcon key={token.symbol} symbol={token.symbol} size={24} />)}<span className="ml-2 text-lg">{POOL_LABEL}</span></div>
      </div>
      {TOKENS.map((token, index) => <div className="p-5" style={{ backgroundColor: color.surface1 }} key={token.symbol}>
        <p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Total <span className="normal-case">{token.symbol}</span> reserves</p>
        <p className="font-mono text-xl tabular-nums">{pool ? decimal(pool.reserves[index]) : error ? "Unavailable" : "Reading…"}</p>
      </div>)}
    </div>

    <div className="flex justify-between items-end gap-4 mb-4">
      <div><h2 className="text-xl">Funded bands</h2><p className="text-xs mt-1" style={{ color: color.textMuted }}>{pool ? `${funded.length} of ${NUM_BANDS} bands hold liquidity · ` : ""}{ledger ? `Stellar ledger ${ledger.toLocaleString()}` : "Live Soroban state"}</p></div>
      <button onClick={() => void refresh()} className="text-xs underline underline-offset-4" disabled={loading}>Refresh</button>
    </div>
    {error && <p role="alert" className="py-4" style={{ color: color.error }}>{error}</p>}
    {loading && <p role="status" className="py-5 text-sm" style={{ color: color.textMuted }}>Reading pool reserves…</p>}
    {pool && <div className="border-t" style={{ borderColor: color.border }}>
      {funded.map((band) => <Link href={`/app/pool/${POOL}`} key={band.id} className="grid grid-cols-2 md:grid-cols-[minmax(180px,2fr)_repeat(2,minmax(120px,1fr))_28px] items-center gap-4 py-5 border-b transition-colors hover:bg-(--color-surface-1)" style={{ borderColor: color.borderSubtle }}>
        <div><p className="text-base">Band {band.id + 1} · {bandLabel(band.id)}</p><p className="text-xs mt-1" style={{ color: color.textMuted }}>{bandStatus(band)}</p></div>
        <div className="text-right md:text-left"><p className="font-mono text-sm tabular-nums">{radiusShare(band.r, pool.radiusTotal)}</p><p className="text-[10px] uppercase tracking-widest" style={{ color: color.textMuted }}>Share of liquidity</p></div>
        <div className="hidden md:block"><p className="font-mono text-sm tabular-nums">{pool.fee / 100} bp</p><p className="text-[10px] uppercase tracking-widest" style={{ color: color.textMuted }}>Swap fee</p></div>
        <ArrowUpRight className="hidden md:block" size={18} />
      </Link>)}
      {funded.length === 0 && <p className="py-8 text-sm" style={{ color: color.textMuted }}>No band holds liquidity yet.</p>}
    </div>}
    <Link href={`/app/pool/${POOL}/add`} className="inline-flex items-center gap-2 mt-8 px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Add liquidity <ArrowUpRight size={15} /></Link>
  </section>;
}
