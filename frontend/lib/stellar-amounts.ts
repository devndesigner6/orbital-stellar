const UNIT = 10_000_000n;
const MAX = 10_000_000_000_000_000n;

export function units(value: string): bigint {
  if (!/^\d{1,10}(\.\d{1,7})?$/.test(value.trim())) throw new Error("Enter an amount with up to seven decimal places.");
  const [whole, fractional = ""] = value.trim().split(".");
  const amount = BigInt(whole) * UNIT + BigInt(fractional.padEnd(7, "0"));
  if (amount <= 0n || amount > MAX) throw new Error("Amount is outside the pool limits.");
  return amount;
}

export function decimal(amount: bigint) {
  const negative = amount < 0n ? "-" : "";
  const absolute = amount < 0n ? -amount : amount;
  const fraction = (absolute % UNIT).toString().padStart(7, "0").replace(/0+$/, "");
  return negative + (absolute / UNIT).toString() + (fraction ? "." + fraction : "");
}

export function minimumOutput(amount: bigint, tolerance: number) {
  if (amount <= 0n || !Number.isInteger(tolerance) || tolerance < 1 || tolerance > 500) throw new Error("Slippage must be 1 to 500 basis points.");
  const minimum = amount * (10_000n - BigInt(tolerance)) / 10_000n;
  if (minimum <= 0n) throw new Error("The amount is too small for a safe minimum output.");
  return minimum;
}

export function maximumInput(amount: bigint, tolerance: number) {
  if (amount <= 0n || !Number.isInteger(tolerance) || tolerance < 1 || tolerance > 500) throw new Error("Slippage must be 1 to 500 basis points.");
  return (amount * (10_000n + BigInt(tolerance)) + 9999n) / 10_000n;
}
