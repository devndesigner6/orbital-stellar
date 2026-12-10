"use client";

import { useEffect, useState } from "react";
import { maximumInput } from "@/lib/stellar-amounts";
import { color } from "@/constants";
import { useStellar } from "@/components/providers/StellarProvider";
import { BAND_BPS, DEFAULT_BAND, bandLabel } from "@/lib/bands";
import { WAD, bandStatus, radiusForTotal } from "@/lib/orbital-v2";
import { useT } from "@/lib/i18n";
import { POOL, POOL_LABEL, TOKENS, EXPLORER, units, decimal, read, u32, i128, address, amounts, invoke, server, addTrustline } from "@/lib/stellar";

// Quote one million WAD of radius, then scale: tight bands need very little capital per unit of radius.
const PROBE = 1_000_000n * WAD;
const bandName = (id: number) => `Band ${id + 1} · ${bandLabel(id)}`;

/** `fixedBand` locks the band (the Save screen picks it); otherwise the user chooses. */
export function StellarLiquidity({ withdraw = false, fixedBand }: { withdraw?: boolean; fixedBand?: number }) {
  const { owner, pool, wallet, connect, submit, transactions } = useStellar();
  const t = useT();
  const held = wallet?.holdings.filter((holding) => holding.r > 0n) ?? [];
  const [chosen, setBand] = useState(DEFAULT_BAND);
  const band = fixedBand ?? (withdraw && !held.some((holding) => holding.id === chosen) ? held[0]?.id ?? chosen : chosen);
  const [input, setInput] = useState("");
  const [preview, setPreview] = useState<{ amounts: bigint[]; r: bigint; key: string; time: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hash, setHash] = useState("");
  const position = wallet?.positions[band] ?? 0n;
  const key = `${withdraw}:${band}:${input}:${position}`;

  // Re-quote when reserves change, not every time the 30 s poll hands back a new pool object.
  const reserves = pool?.reserves.join();
  useEffect(() => {
    let live = true;
    const timer = setTimeout(async () => {
      setPreview(null); setError("");
      if (!input || !POOL) return;
      try {
        let r: bigint;
        if (withdraw) {
          if (!/^\d{1,3}$/.test(input.trim()) || Number(input) < 1 || Number(input) > 100) throw new Error("Enter a whole percentage from 1 to 100.");
          if (position === 0n) throw new Error("You have no liquidity in this band.");
          r = Number(input) === 100 ? position : position * BigInt(input) / 100n;
        } else {
          const probe = await read(POOL!, "preview_deposit", [u32(band), i128(PROBE)]);
          r = radiusForTotal(units(input), PROBE, probe.value as bigint[]);
        }
        const { value } = withdraw
          ? await read(POOL!, "preview_withdraw", [address(owner), u32(band), i128(r)])
          : await read(POOL!, "preview_deposit", [u32(band), i128(r)]);
        if (!Array.isArray(value) || value.length !== TOKENS.length || value.some((amount) => typeof amount !== "bigint" || amount < 0n) || value.every((amount) => amount === 0n)) throw new Error("The pool returned an empty quote for this amount.");
        if (live) setPreview({ amounts: value, r, key, time: Date.now() });
      } catch (error) { if (live) setError(error instanceof Error && !error.message.startsWith("Stellar RPC") ? error.message : "The pool could not quote this liquidity request."); }
    }, 350);
    return () => { live = false; clearTimeout(timer); };
  }, [input, band, withdraw, owner, position, key, reserves]);

  async function act(trustline?: number) {
    setBusy(true); setError(""); setHash("");
    try {
      if (!owner) { await connect(); return; }
      if (trustline !== undefined) {
        setHash(await submit("Trustline", () => addTrustline(owner, trustline)));
        return;
      }
      if (!preview || preview.key !== key || Date.now() - preview.time > 60_000) throw new Error("Wait for a fresh liquidity quote.");
      if (!wallet) throw new Error("Wait for your wallet balances to load.");
      if (!withdraw && preview.amounts.some((amount, index) => wallet.balances[index] == null || amount > wallet.balances[index]!)) throw new Error("Insufficient balance for this deposit.");
      // Deposits cap each input at +10 bps; withdrawals accept at most -10 bps.
      const limits = preview.amounts.map((amount) => withdraw ? amount * 9_990n / 10_000n : amount === 0n ? 0n : maximumInput(amount, 10));
      const { sequence } = await server.getLatestLedger();
      setHash(await submit(withdraw ? "Remove" : "Add", () => invoke(owner, withdraw ? "withdraw" : "deposit", [u32(band), i128(preview.r), amounts(limits), u32(sequence + 36)])));
      setInput("");
    } catch (error) { setError(error instanceof Error ? error.message : "Liquidity request failed."); }
    finally { setBusy(false); }
  }

  const current = preview && preview.key === key ? preview : null;
  const state = pool?.bands[band];
  const options = withdraw ? held.map((holding) => holding.id) : BAND_BPS.map((_, id) => id);
  return <div className="max-w-xl space-y-px">
    <div className="p-6 space-y-5" style={{ backgroundColor: color.surface1 }}>
      <h2 className="text-2xl tracking-tight">{withdraw ? t("Remove liquidity", "Retirar liquidez") : fixedBand === undefined ? t("Add liquidity", "Agregar liquidez") : t("Deposit savings", "Depositar ahorros")}</h2>
      {withdraw && owner && wallet && held.length === 0 && <p className="text-sm" style={{ color: color.textMuted }}>{t("You have no liquidity to remove.", "No tienes liquidez para retirar.")}</p>}
      {fixedBand === undefined && <label className="flex items-center justify-between gap-4">{t("Band", "Banda")}<select className="p-2" style={{ backgroundColor: color.surface2 }} value={band} onChange={(event) => setBand(Number(event.target.value))} disabled={busy || options.length === 0}>{options.map((id) => <option key={id} value={id}>{bandName(id)}</option>)}</select></label>}
      <p className="text-xs leading-relaxed" style={{ color: color.textMuted }}>{BAND_BPS[band] ? t(`Provides liquidity while every asset stays above $${(BAND_BPS[band] / 10_000).toFixed(4)}. Tighter bands earn more per dollar near the peg.`, `Aporta liquidez mientras cada activo se mantenga sobre $${(BAND_BPS[band] / 10_000).toFixed(4)}. Las bandas más estrechas ganan más por dólar cerca de la paridad.`) : t("Provides liquidity at every price.", "Aporta liquidez a cualquier precio.")} {state && `${bandStatus(state)}.`}</p>
      <label className="block">{withdraw ? t("Percent of your band liquidity", "Porcentaje de tu liquidez en la banda") : t(`Deposit size in dollars (${POOL_LABEL})`, `Monto a depositar en dólares (${POOL_LABEL})`)}<input inputMode={withdraw ? "numeric" : "decimal"} className="block w-full bg-transparent text-3xl py-3" placeholder={withdraw ? "100" : "0.00"} value={input} onChange={(event) => setInput(event.target.value)} disabled={busy} /></label>
      {TOKENS.map((token, index) => <div className="flex justify-between gap-4" key={token.symbol}><span>{withdraw ? t("You receive", "Recibes") : t("You deposit", "Depositas")} {token.symbol}</span><span>{current ? decimal(current.amounts[index]) : t("Awaiting quote", "Esperando cotización")}</span></div>)}
      <p className="text-xs leading-relaxed" style={{ color: color.textMuted }}>{t("The contract sets the exact token amounts for your share of the band. Input limits or minimum outputs use 10 bps tolerance. Swap fees accrue separately; collect them from Positions.", "El contrato fija los montos exactos de cada token para tu parte de la banda, con 10 bps de tolerancia. Las comisiones de swap se acumulan aparte; cóbralas en Posiciones.")}</p>
      <button className="w-full py-4 disabled:opacity-40" style={{ backgroundColor: color.textPrimary, color: color.bg }} disabled={busy || (!!owner && !current)} onClick={() => void act()}>{busy ? t("Awaiting wallet and network…", "Esperando billetera y red…") : !owner ? t("Connect Wallet", "Conectar billetera") : withdraw ? t("Review withdrawal", "Revisar retiro") : t("Review deposit", "Revisar depósito")}</button>
      {error && <p role="alert" className="text-sm" style={{ color: color.error }}>{error}</p>}
      {hash && <div className="text-sm space-y-2"><p role="status">{transactions.find((transaction) => transaction.hash === hash)?.status ?? t("Submitted", "Enviada")}</p><a className="underline break-all" href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">{t("View transaction ↗", "Ver transacción ↗")}</a></div>}
    </div>
    {!withdraw && <div className="p-6 space-y-3" style={{ backgroundColor: color.surface1 }}><h3>{t("Prepare your Stellar wallet", "Prepara tu billetera Stellar")}</h3><p className="text-sm" style={{ color: color.textMuted }}>{t(`Fund test XLM, add asset trustlines, then get testnet tokens. A deposit needs all ${TOKENS.length} assets.`, `Obtén XLM de prueba, agrega las líneas de confianza y consigue tokens de testnet. Un depósito necesita los ${TOKENS.length} activos.`)}</p>
      <a href="https://laboratory.stellar.org/#account-creator?network=test" className="block underline" target="_blank" rel="noreferrer">{t("Stellar Testnet funding", "Fondos de Stellar Testnet")} ↗</a>
      {TOKENS.map((token, index) => <div className="flex flex-wrap gap-x-5 gap-y-1" key={token.symbol}>{wallet && wallet.balances[index] !== null
        ? <span style={{ color: color.textMuted }}>{t(`${token.symbol} trustline ready`, `Línea de confianza ${token.symbol} lista`)}</span>
        : <button className="underline disabled:opacity-40" disabled={busy} onClick={() => void act(index)}>{t(`Add ${token.symbol} trustline`, `Agregar línea de confianza ${token.symbol}`)}</button>}
        <a className="underline" href={token.faucet} target="_blank" rel="noreferrer">{token.dex ? t(`Buy ${token.symbol} with test XLM on the DEX`, `Compra ${token.symbol} con XLM de prueba en el DEX`) : t(`${token.symbol} faucet`, `Faucet de ${token.symbol}`)} ↗</a></div>)}
    </div>}
  </div>;
}
