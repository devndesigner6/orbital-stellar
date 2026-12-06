import { Networks, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";

export function signedEnvelope(expected: Transaction, signedXdr: string, signerAddress?: string) {
  if (signerAddress && signerAddress !== expected.source) throw new Error("The wallet signed for a different account. Reconnect before signing.");
  const envelope = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
  if (!envelope.hash().equals(expected.hash())) throw new Error("The signed transaction does not match the requested operation.");
  if (envelope.signatures.length === 0) throw new Error("The wallet returned an unsigned transaction.");
  return envelope;
}
