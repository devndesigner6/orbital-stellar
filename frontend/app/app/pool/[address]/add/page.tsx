"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { color, typography } from "@/constants";
import { POOL, POOL_LABEL } from "@/lib/stellar";
import { StellarLiquidity } from "@/components/app/lp/StellarLiquidity";

export default function AddLiquidityPage() {
  const { address } = useParams<{ address: string }>();
  if (address !== POOL) return <p className="py-10">Unknown pool. <Link className="underline" href="/app/pools">View pools</Link></p>;
  return <section className="flex-1 py-8 sm:py-10" style={{ color: color.textPrimary }}>
    <Link className="inline-block mb-9 text-xs underline underline-offset-4" href={`/app/pool/${POOL}`} style={{ color: color.textMuted }}>← {POOL_LABEL}</Link>
    <header className="mb-10"><p className="mb-3 font-mono text-[11px] uppercase tracking-widest" style={{ color: color.textMuted }}>Orbital / Supply</p><h1 style={{ fontFamily: typography.h1.family, letterSpacing: typography.h1.letterSpacing }} className="text-[40px] leading-none mb-3">Add liquidity</h1><p className="max-w-xl text-sm leading-6" style={{ color: color.textMuted }}>Choose a band, preview the exact amount of each asset the contract requires, then sign in your Stellar wallet.</p></header>
    <StellarLiquidity />
  </section>;
}
