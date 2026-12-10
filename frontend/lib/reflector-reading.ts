// Pure Reflector reading logic, kept free of RPC imports so node:test can load it.

// Same limits as soroban-v2/src/oracle.rs: the contract ignores prices older than 30 minutes and blocks below $0.99.
export const MAX_AGE_SECONDS = 1_800;
const DEPEG_BPS = 100n;
const MAX_CLOCK_SKEW_SECONDS = 60;

type Price = { price: bigint; timestamp: bigint };
/** Reflector publishes no price for this asset (no ticker, or the ticker is not listed on this oracle). */
export const NO_FEED = "no-feed" as const;
export type ReflectorPrice = { price: string; timestamp: number; deltaBps: string; stale: boolean; tripped: boolean };
export type ReflectorReading = ReflectorPrice | typeof NO_FEED | null;

/** One `lastprice` result to a reading: undefined is a failed read, null or void is no feed. */
export function readingOf(result: { value: unknown } | null | undefined, divisor: bigint, now: number): ReflectorReading {
  if (result === undefined) return null;
  if (result === null || result.value === null || result.value === undefined) return NO_FEED;
  const value = result.value as Price;
  if (!value || typeof value.price !== "bigint" || typeof value.timestamp !== "bigint" || value.price <= 0n) return null;
  const timestamp = Number(value.timestamp);
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > now + MAX_CLOCK_SKEW_SECONDS) return null;
  const deltaBps = (value.price - divisor) * 10_000n / divisor;
  return {
    price: (Number(value.price) / Number(divisor)).toFixed(5),
    timestamp,
    deltaBps: deltaBps.toString(),
    stale: now - timestamp > MAX_AGE_SECONDS,
    tripped: now - timestamp <= MAX_AGE_SECONDS && value.price * 10_000n < divisor * (10_000n - DEPEG_BPS),
  };
}
