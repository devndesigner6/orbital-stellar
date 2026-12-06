"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { POOL } from "@/lib/stellar";
import { StellarLiquidity } from "@/components/app/lp/StellarLiquidity";

export default function AddLiquidityPage() {
  const { address } = useParams<{ address: string }>();
  if (address !== POOL) return <p className="py-10">Unknown pool. <Link href="/app/pools">View pools</Link></p>;
  return <section className="py-10 flex-1"><Link className="inline-block underline mb-8" href={`/app/pool/${POOL}`}>← USDC / PYUSD</Link><StellarLiquidity /></section>;
}
