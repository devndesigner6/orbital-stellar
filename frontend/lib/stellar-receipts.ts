export type TransactionReceipt = { hash: string; owner: string; action: string; time: number; status: string };

export function storedReceipts(raw: string | null): TransactionReceipt[] {
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(saved)
      ? saved.filter((row) => typeof row?.hash === "string" && /^[a-f0-9]{64}$/.test(row.hash) &&
          typeof row.owner === "string" && typeof row.action === "string" &&
          typeof row.time === "number" && Number.isFinite(row.time) && typeof row.status === "string").slice(0, 100)
      : [];
  } catch {
    return [];
  }
}

export function receiptsForOwner(receipts: TransactionReceipt[], owner: string) {
  return owner ? receipts.filter((receipt) => receipt.owner === owner) : [];
}
