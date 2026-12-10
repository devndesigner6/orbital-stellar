import { StrKey, xdr } from "@stellar/stellar-sdk";
import { read, TOKENS } from "./stellar";
import { NO_FEED, readingOf, type ReflectorReading } from "./reflector-reading";

export { NO_FEED, type ReflectorPrice, type ReflectorReading } from "./reflector-reading";

const contract = (process.env.NEXT_PUBLIC_REFLECTOR_ORACLE || "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63").trim();
export const ORACLE = contract && StrKey.isValidContract(contract) ? contract : undefined;

function symbol(value: string) {
  return xdr.ScVal.scvSymbol(value);
}

// decimals and base never change, so read them once per page load (retried after a failure).
let header: Promise<bigint> | undefined;
function divisorOf(id: string) {
  header ??= Promise.all([read(id, "decimals"), read(id, "base")]).then(([decimals, base]) => {
    if (!Array.isArray(base.value) || base.value[0] !== "Other" || base.value[1] !== "USD") {
      throw new Error("Configured Reflector feed does not use USD as its reference currency.");
    }
    const digits = Number(decimals.value);
    if (!Number.isInteger(digits) || digits < 0 || digits > 18) throw new Error("Reflector returned invalid precision.");
    return 10n ** BigInt(digits);
  }).catch((error) => { header = undefined; throw error; });
  return header;
}

/** One reading per pool asset. Never throws: an asset with no ticker is always NO_FEED, a failed read is null. */
export async function reflectorPrices(): Promise<ReflectorReading[]> {
  const id = ORACLE;
  const none = TOKENS.map(({ feed }) => feed ? null : NO_FEED);
  if (!id) return none;
  const [divisor, ...feeds] = await Promise.all([
    divisorOf(id).catch(() => null),
    // undefined marks a failed read; a void result means Reflector has no price for that ticker.
    ...TOKENS.map(({ feed }) => feed ? read(id, "lastprice", [
      xdr.ScVal.scvVec([symbol("Other"), symbol(feed)]),
    ]).catch(() => undefined) : null),
  ]);
  if (divisor === null) return none;
  const now = Math.floor(Date.now() / 1000);
  return feeds.map((result) => readingOf(result, divisor, now));
}
