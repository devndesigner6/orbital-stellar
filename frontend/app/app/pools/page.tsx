"use client";

import Link from "next/link";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { TokenIcon } from "@/components/app/shared/TokenIcon";
import { BANDS, POOL, TOKENS, decimal } from "@/lib/stellar";

export default function PoolsPage() {
  const { bands, loading, error, refresh, ledger } = useStellar();
  const total = TOKENS.map((_, token) => bands?.reduce((sum, band) => sum + band.reserves[token], 0n));

  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <header className="mb-9">
      <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Stellar Testnet</p>
      <h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-3">Pools</h1>
      <p className="max-w-xl text-sm leading-6" style={{ color: color.textMuted }}>One shared asset basket. Choose the concentration band that fits your liquidity strategy.</p>
    </header>

    <div className="grid gap-px md:grid-cols-3 mb-10" style={{ backgroundColor: color.borderSubtle }}>
      <div className="p-5" style={{ backgroundColor: color.surface1 }}>
        <p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Pool</p>
        <div className="flex items-center gap-2">{TOKENS.map((token) => <TokenIcon key={token.symbol} symbol={token.symbol} size={24} />)}<span className="ml-2 text-lg">USDC / PYUSD</span></div>
      </div>
      {TOKENS.map((token, index) => <div className="p-5" style={{ backgroundColor: color.surface1 }} key={token.symbol}>
        <p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Total {token.symbol} reserves</p>
        <p className="font-mono text-xl tabular-nums">{total[index] === undefined ? "Reading…" : decimal(total[index])}</p>
      </div>)}
    </div>

    <div className="flex justify-between items-end gap-4 mb-4">
      <div><h2 className="text-xl">Concentration bands</h2><p className="text-xs mt-1" style={{ color: color.textMuted }}>{ledger ? `Stellar ledger ${ledger.toLocaleString()}` : "Live Soroban state"}</p></div>
      <button onClick={() => void refresh()} className="text-xs underline underline-offset-4" disabled={loading}>Refresh</button>
    </div>
    {error && <p role="alert" className="py-4" style={{ color: color.error }}>{error}</p>}
    {loading && <p role="status" className="py-5 text-sm" style={{ color: color.textMuted }}>Reading pool reserves…</p>}
    {bands && <div className="border-t" style={{ borderColor: color.border }}>
      {bands.map((state, index) => <Link href={`/app/pool/${POOL}`} key={BANDS[index].id} className="grid grid-cols-2 md:grid-cols-[minmax(180px,2fr)_repeat(3,minmax(120px,1fr))_28px] items-center gap-4 py-5 border-b transition-colors hover:bg-(--color-surface-1)" style={{ borderColor: color.borderSubtle }}>
        <div><p className="text-base">{BANDS[index].title}</p><p className="text-xs mt-1" style={{ color: color.textMuted }}>Factor {BANDS[index].factor} · {state.shares > 0n ? "Active" : "Awaiting liquidity"}</p></div>
        {state.reserves.map((amount, token) => <div className="text-right md:text-left" key={TOKENS[token].symbol}><p className="font-mono text-sm tabular-nums">{decimal(amount)}</p><p className="text-[10px] uppercase tracking-widest" style={{ color: color.textMuted }}>{TOKENS[token].symbol}</p></div>)}
        <div className="hidden md:block"><p className="font-mono text-sm tabular-nums">{decimal(state.shares)}</p><p className="text-[10px] uppercase tracking-widest" style={{ color: color.textMuted }}>LP shares</p></div>
        <ArrowUpRight className="hidden md:block" size={18} />
      </Link>)}
    </div>}
    <Link href={`/app/pool/${POOL}/add`} className="inline-flex items-center gap-2 mt-8 px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Add liquidity <ArrowUpRight size={15} /></Link>
  </section>;
}
