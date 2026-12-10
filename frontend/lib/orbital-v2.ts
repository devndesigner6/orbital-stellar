/** Orbital V2 keeps the whole pool in one byte string of 32-byte big-endian
 *  words (`save_pool` in soroban-v2/src/lib.rs), so one ledger read returns
 *  every band. Positions use the same words: radius first. */
export const WAD = 10n ** 18n;
const SCALE = 100_000_000_000n; // WAD per raw unit of a 7-decimal asset
const NUM_BANDS = 31;

export type V2Band = { id: number; r: bigint; interior: boolean; pinned: boolean };
export type V2Pool = { fee: number; reserves: bigint[]; radiusTotal: bigint; bands: V2Band[] };

function words(bytes: Uint8Array) {
  if (bytes.length === 0 || bytes.length % 32) throw new Error("Pool state is not word aligned.");
  return (index: number) => {
    let value = 0n;
    for (let at = index * 32; at < index * 32 + 32; at++) value = (value << 8n) | BigInt(bytes[at]);
    return value;
  };
}

export function decodePool(bytes: Uint8Array): V2Pool {
  const word = words(bytes);
  const n = Number(word(0));
  const base = 43 + 4 * n;
  const stride = 3 + 2 * n;
  if (n < 2 || n > 8 || bytes.length !== (base + NUM_BANDS * stride) * 32) throw new Error("Unexpected pool state layout.");
  const virtual = word(39);
  const interior = Number(word(41));
  const pinned = Number(word(42));
  return {
    fee: Number(word(1)),
    reserves: Array.from({ length: n }, (_, asset) => (word(43 + asset) - virtual) / SCALE),
    radiusTotal: word(40),
    bands: Array.from({ length: NUM_BANDS }, (_, id) => ({
      id, r: word(base + id * stride + 2), interior: ((interior >> id) & 1) === 1, pinned: ((pinned >> id) & 1) === 1,
    })),
  };
}

export function positionRadius(bytes: Uint8Array) {
  return words(bytes)(0);
}

/** Radius for a deposit worth about `total` raw units across all assets, from a probe quote of `probe` radius. */
export function radiusForTotal(total: bigint, probe: bigint, probeAmounts: bigint[]) {
  const sum = probeAmounts.reduce((a, b) => a + b, 0n);
  if (total <= 0n || sum <= 0n) throw new Error("The pool could not size this deposit.");
  return (total * probe) / sum;
}

const ERRORS: Record<number, string> = {
  3: "The quote expired. Refresh and sign again.",
  4: "Prices moved past your limit. Refresh the quote.",
  5: "The amount is too small for the pool to price.",
  6: "Nothing to collect yet.",
  11: "The amount is too small for this band.",
  12: "This band sits at its boundary right now. Deposits reopen when prices move back.",
  13: "This band sits at its boundary right now. Deposits reopen when prices move back.",
  14: "This deposit is above the pool's size limit.",
  15: "You do not have that much liquidity in this band.",
  16: "The swap is too large for the liquidity available.",
  17: "The swap amount is too small.",
  18: "The swap output rounds to zero.",
  19: "There is not enough liquidity for this swap.",
  20: "This swap would push a price to zero.",
  21: "This swap crosses too many bands at once. Try a smaller amount.",
  22: "There is not enough liquidity for this swap.",
  24: "There is not enough liquidity for this swap.",
  28: "Reflector prices this asset below $0.99, so the pool will not buy it. You can still swap into it.",
};

/** A readable reason for a failed Orbital V2 call, from the RPC's simulation error text. */
export function contractError(detail: string | undefined, fallback: string) {
  const code = /Error\(Contract, #(\d+)\)/.exec(detail ?? "")?.[1];
  return (code && ERRORS[Number(code)]) || fallback;
}

export function bandStatus(band: V2Band) {
  return band.r === 0n ? "No liquidity yet" : band.pinned ? "At its boundary" : band.interior ? "Active at the current price" : "Inactive";
}

/** "12.34%" of the pool's total radius. */
export function radiusShare(r: bigint, total: bigint) {
  return total > 0n ? `${(Number((r * 10_000n) / total) / 100).toFixed(2)}%` : "0.00%";
}
