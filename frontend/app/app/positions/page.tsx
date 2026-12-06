"use client";

import Link from "next/link";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { BANDS, POOL, TOKENS, decimal } from "@/lib/stellar";
import { StellarLiquidity } from "@/components/app/lp/StellarLiquidity";

export default function PositionsPage() {
  const { owner, wallet, bands, error } = useStellar();
  return <section className="py-10 space-y-8 flex-1" style={{ color: color.textPrimary }}>
    <header><h1 className="text-4xl tracking-tight mb-3">Positions</h1><p style={{ color: color.textMuted }}>Your Soroban liquidity shares and proportional reserves.</p></header>
    {error && <p role="alert" style={{ color: color.error }}>{error}</p>}
    {!owner && <p>Connect your Stellar wallet to read your positions.</p>}
    {owner && !wallet && <p role="status">Reading your positions…</p>}
    {wallet && <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr style={{ color: color.textMuted }}>{["Band", "Your shares", ...TOKENS.map((token) => token.symbol)].map((label) => <th className="py-4 font-normal" key={label}>{label}</th>)}</tr></thead><tbody>{BANDS.map((band) => {
      const shares = wallet.positions[band.id] ?? 0n;
      const state = bands?.[band.id];
      return <tr className="border-t" style={{ borderColor: color.borderSubtle }} key={band.id}><td className="py-5">{band.title}</td><td>{decimal(shares)}</td>{TOKENS.map((token, index) => <td key={token.symbol}>{state ? decimal(state.shares > 0n ? state.reserves[index] * shares / state.shares : 0n) : "Unavailable"}</td>)}</tr>;
    })}</tbody></table></div>}
    <Link className="inline-block underline" href={`/app/pool/${POOL}/add`}>Add liquidity ↗</Link>
    <StellarLiquidity withdraw />
  </section>;
}
