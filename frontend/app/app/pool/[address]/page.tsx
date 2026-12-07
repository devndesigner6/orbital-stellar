"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowUpRight } from "@phosphor-icons/react";
import { color, typography } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { TokenIcon } from "@/components/app/shared/TokenIcon";
import { BANDS, POOL, TOKENS, EXPLORER, decimal } from "@/lib/stellar";

export default function PoolDetailPage() {
  const { address } = useParams<{ address: string }>();
  const { bands, error, loading, refresh, ledger } = useStellar();
  if (address !== POOL) return <p className="py-10">Unknown pool. <Link className="underline" href="/app/pools">View pools</Link></p>;
  const active = bands?.filter((band) => band.shares > 0n).length;

  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <Link href="/app/pools" className="inline-block mb-9 text-xs underline underline-offset-4" style={{ color: color.textMuted }}>← All pools</Link>
    <header className="flex flex-wrap justify-between gap-7 mb-10">
      <div>
        <p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Stellar Testnet</p>
        <div className="flex items-center gap-3 mb-3">{TOKENS.map((token) => <TokenIcon key={token.symbol} symbol={token.symbol} size={28} />)}<h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none ml-2">USDC / PYUSD</h1></div>
        <p className="text-sm leading-6 max-w-xl" style={{ color: color.textMuted }}>A single Soroban reserve basket. Supply liquidity in a band and receive proportional LP shares.</p>
      </div>
      <div className="flex items-start gap-2"><Link href={`/app/pool/${POOL}/add`} className="px-5 py-3 text-sm" style={{ backgroundColor: color.textPrimary, color: color.bg }}>Add liquidity</Link><Link href="/app/swap" className="px-5 py-3 text-sm" style={{ backgroundColor: color.surface2 }}>Swap</Link></div>
    </header>

    <div className="grid sm:grid-cols-3 gap-px mb-10" style={{ backgroundColor: color.borderSubtle }}>
      <div className="p-5" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Active bands</p><p className="font-mono text-xl">{active === undefined ? "Reading…" : `${active} / ${BANDS.length}`}</p></div>
      <div className="p-5" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Assets</p><p className="font-mono text-xl">{TOKENS.length}</p></div>
      <div className="p-5" style={{ backgroundColor: color.surface1 }}><p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: color.textMuted }}>Last read</p><p className="font-mono text-xl">{ledger ? `Ledger ${ledger.toLocaleString()}` : "Reading…"}</p></div>
    </div>

    <div className="flex justify-between items-end gap-4 mb-4"><div><h2 className="text-xl">Reserve books</h2><p className="text-xs mt-1" style={{ color: color.textMuted }}>Each band holds its own reserves and LP shares.</p></div><button onClick={() => void refresh()} className="text-xs underline underline-offset-4" disabled={loading}>Refresh</button></div>
    {error && <p role="alert" className="py-4" style={{ color: color.error }}>{error}</p>}
    {loading && <p role="status" className="py-5 text-sm" style={{ color: color.textMuted }}>Reading contract state…</p>}
    <div className="grid lg:grid-cols-3 gap-px" style={{ backgroundColor: color.borderSubtle }}>{bands?.map((state, index) => <article className="p-6" style={{ backgroundColor: color.surface1 }} key={BANDS[index].id}>
      <div className="flex justify-between items-start gap-4 mb-8"><div><p className="text-[10px] uppercase tracking-widest mb-2" style={{ color: color.textMuted }}>Band {index + 1} / Factor {BANDS[index].factor}</p><h3 className="text-2xl">{BANDS[index].title}</h3></div><span className="text-[10px] uppercase tracking-widest" style={{ color: state.shares > 0n ? color.success : color.textMuted }}>{state.shares > 0n ? "Active" : "Empty"}</span></div>
      {TOKENS.map((token, tokenIndex) => <div className="flex items-center justify-between gap-3 py-3 border-t" style={{ borderColor: color.borderSubtle }} key={token.symbol}><span className="flex items-center gap-2 text-sm"><TokenIcon symbol={token.symbol} size={20} />{token.symbol}</span><span className="font-mono text-sm tabular-nums">{decimal(state.reserves[tokenIndex])}</span></div>)}
      <div className="flex justify-between gap-3 pt-4 border-t text-sm" style={{ borderColor: color.borderSubtle }}><span style={{ color: color.textMuted }}>LP shares</span><span className="font-mono tabular-nums">{decimal(state.shares)}</span></div>
    </article>)}</div>
    <a className="inline-flex items-center gap-1 mt-8 text-xs font-mono underline underline-offset-4 break-all" href={`${EXPLORER}/contract/${POOL}`} target="_blank" rel="noreferrer">View contract {POOL} <ArrowUpRight size={14} /></a>
  </section>;
}
