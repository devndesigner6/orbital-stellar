import { StrKey, xdr } from "@stellar/stellar-sdk";
import { read, TOKENS } from "./stellar";

const contract = (process.env.NEXT_PUBLIC_REFLECTOR_ORACLE ?? "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63").trim();
export const ORACLE = contract && StrKey.isValidContract(contract) ? contract : undefined;
const MAX_AGE_SECONDS = 900;
const MAX_CLOCK_SKEW_SECONDS = 60;

type Price = { price: bigint; timestamp: bigint };

function symbol(value: string) {
  return xdr.ScVal.scvSymbol(value);
}

export async function reflectorPrices() {
  if (!ORACLE) return null;
  const id = ORACLE;
  const [decimals, base, ...feeds] = await Promise.all([
    read(id, "decimals"),
    read(id, "base"),
    ...TOKENS.map(({ feed }) => feed ? read(id, "lastprice", [
      xdr.ScVal.scvVec([symbol("Other"), symbol(feed)]),
    ]).catch(() => null) : null),
  ]);
  if (!Array.isArray(base.value) || base.value[0] !== "Other" || base.value[1] !== "USD") {
    throw new Error("Configured Reflector feed does not use USD as its reference currency.");
  }
  const digits = Number(decimals.value);
  if (!Number.isInteger(digits) || digits < 0 || digits > 18) throw new Error("Reflector returned invalid precision.");
  const divisor = 10n ** BigInt(digits);
  const now = Math.floor(Date.now() / 1000);
  return feeds.map((result) => {
    const value = result?.value as Price | null | undefined;
    if (!value || typeof value.price !== "bigint" || typeof value.timestamp !== "bigint" || value.price <= 0n) return null;
    const timestamp = Number(value.timestamp);
    if (!Number.isSafeInteger(timestamp) || timestamp <= 0 || timestamp > now + MAX_CLOCK_SKEW_SECONDS) return null;
    const deltaBps = (value.price - divisor) * 10_000n / divisor;
    return {
      price: (Number(value.price) / Number(divisor)).toFixed(5),
      timestamp,
      deltaBps: deltaBps.toString(),
      stale: now - timestamp > MAX_AGE_SECONDS,
    };
  });
}
