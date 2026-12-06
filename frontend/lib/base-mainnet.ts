import { isAddress, zeroAddress, type Address } from "viem";
import type { CrossChainDeployment } from "./crosschain";

export const BASE_MAINNET_ID = 8453;

export const BASE_MAINNET_INFRASTRUCTURE = {
  poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
  v4Router: "0x15c40591096E938FE2A62515A7f4B8f4349D1DEE",
  quoter: "0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const;

export const BASE_MAINNET_ASSETS = {
  DAI: { address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", decimals: 18, index: 0 },
  USDS: { address: "0x820C137fa70C8691f0e44Dc420a5e53c168921Dc", decimals: 18, index: 1 },
  USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, index: 2 },
} as const;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Base mainnet record");
  return value as Record<string, unknown>;
}

function address(value: unknown): Address {
  if (typeof value !== "string" || !isAddress(value, { strict: false }) || value.toLowerCase() === zeroAddress) {
    throw new Error("Invalid Base mainnet address");
  }
  return value as Address;
}

// No entry means no live Base pool. Publishing a record still requires on-chain
// verification of the hook, seed receipts and deployBlock before the site builds.
export function baseMainnetDeployment(value: unknown): CrossChainDeployment | undefined {
  if (value === undefined) return undefined;
  const record = object(value);
  for (const [key, expected] of Object.entries(BASE_MAINNET_INFRASTRUCTURE)) {
    if (address(record[key]).toLowerCase() !== expected.toLowerCase()) throw new Error(`Unexpected Base mainnet ${key}`);
  }
  if (!Number.isSafeInteger(record.deployBlock) || (record.deployBlock as number) <= 0) {
    throw new Error("Invalid Base mainnet deployment block");
  }
  for (const key of ["intentSettler", "hyperlaneMailbox"]) {
    if (record[key] && record[key] !== zeroAddress) throw new Error("Base mainnet supports same-chain settlement only");
  }
  const rawAssets = object(record.assets);
  if (Object.keys(rawAssets).length !== 3) throw new Error("Unexpected Base mainnet basket");
  const assets: CrossChainDeployment["assets"] = {};
  for (const [symbol, expected] of Object.entries(BASE_MAINNET_ASSETS)) {
    const asset = object(rawAssets[symbol]);
    if (address(asset.address).toLowerCase() !== expected.address.toLowerCase()
      || asset.decimals !== expected.decimals || asset.index !== expected.index) {
      throw new Error(`Invalid Base mainnet ${symbol} asset or index`);
    }
    assets[symbol] = { symbol, ...expected };
  }
  return {
    chainId: BASE_MAINNET_ID, name: "Base", short: "Base", explorer: "https://basescan.org",
    orbitalHook: address(record.orbitalHook), poolManager: BASE_MAINNET_INFRASTRUCTURE.poolManager,
    swapRouter: BASE_MAINNET_INFRASTRUCTURE.v4Router, quoter: BASE_MAINNET_INFRASTRUCTURE.quoter,
    deployBlock: BigInt(record.deployBlock as number), logWindow: 10_000n, assets,
    crossChainNote: "Base trades settle on Base",
  };
}

// Only the existing test-token deployments expose mint. Real assets never do.
export function canMintTestToken(chainId: number, symbol: string): boolean {
  return [421614, 11155111, 84532, 46630].includes(chainId)
    && ["USDC", "USDT", "DAI", "FRAX"].includes(symbol);
}
