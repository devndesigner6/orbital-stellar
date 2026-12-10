"use client";

import Link from "next/link";
import { color, typography } from "@/constants";
import { SectionLabel } from "./SectionLabel";
import { useStellar } from "@/components/providers/StellarProvider";
import { TOKENS, POOL, POOL_LABEL, decimal } from "@/lib/stellar";
import { bandLabel } from "@/lib/bands";
import { bandStatus, radiusShare } from "@/lib/orbital-v2";

export function LiveReserves() {
  const { pool, ledger, loading, error, refresh } = useStellar();
  return <section className="mx-6 my-1">
    <SectionLabel border chapter="VII" section="06" path="ORBITAL / LIVE RESERVES" />
    <div className="pt-20 pb-12"><h2 style={{ fontFamily: typography.h1.family, fontSize: "clamp(40px, 5vw, 72px)", lineHeight: 1.05, letterSpacing: "-0.04em", color: color.textPrimary }}>Read the reserves.<br /><span style={{ color: color.textMuted }}>Directly from Stellar.</span></h2></div>
    <div className="flex flex-wrap justify-between gap-4 mb-6 text-xs uppercase tracking-widest" style={{ color: color.textMuted }}><span><span className="normal-case">{POOL_LABEL}</span> · Stellar Testnet</span><span>{ledger ? `Ledger ${ledger.toLocaleString()}` : "Connecting to Stellar RPC"}</span></div>
    {loading && <p role="status" className="mb-8">Reading contract state…</p>}
    {error && <p role="alert" className="mb-8" style={{ color: color.error }}>{error} <button className="underline" onClick={() => void refresh()}>Retry</button></p>}
    {pool && <div className="grid md:grid-cols-3 gap-px mb-8">
      <article className="p-6" style={{ backgroundColor: color.surface1 }}><p className="text-xs uppercase tracking-widest mb-6" style={{ color: color.textMuted }}>Pool reserves</p>{TOKENS.map((token, tokenIndex) => <div key={token.symbol} className="flex justify-between gap-4 py-3"><span>{token.symbol}</span><span className="font-mono">{decimal(pool.reserves[tokenIndex])}</span></div>)}<div className="border-t pt-4 mt-4 flex justify-between" style={{ borderColor: color.borderSubtle }}><span>Swap fee</span><span>{pool.fee / 100} bp</span></div></article>
      {pool.bands.filter((band) => band.r > 0n).slice(0, 2).map((band) => <article className="p-6" key={band.id} style={{ backgroundColor: color.surface1 }}><p className="text-xs uppercase tracking-widest mb-6" style={{ color: color.textMuted }}>Band {band.id + 1} / {bandLabel(band.id)}</p><div className="flex justify-between gap-4 py-3"><span>Share of liquidity</span><span className="font-mono">{radiusShare(band.r, pool.radiusTotal)}</span></div><div className="border-t pt-4 mt-4 flex justify-between" style={{ borderColor: color.borderSubtle }}><span>Status</span><span>{bandStatus(band)}</span></div></article>)}
    </div>}
    <div className="pb-20 flex flex-wrap gap-6"><Link className="underline" href="/app/pools">Explore pool ↗</Link><Link className="underline" href={`/app/pool/${POOL}/add`}>Supply liquidity ↗</Link></div>
  </section>;
}
