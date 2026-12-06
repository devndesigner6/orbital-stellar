import assert from "node:assert/strict";
import { test } from "node:test";
import { baseMainnetDeployment, canMintTestToken } from "../lib/base-mainnet.ts";

const record = () => ({
  name: "Base", short: "Base", explorer: "https://basescan.org",
  orbitalHook: "0x1111111111111111111111111111111111111111",
  poolManager: "0x498581fF718922c3f8e6A244956aF099B2652b2b",
  v4Router: "0x15c40591096E938FE2A62515A7f4B8f4349D1DEE",
  quoter: "0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  deployBlock: 65_596_774,
  assets: {
    USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, index: 2 },
    USDS: { address: "0x820C137fa70C8691f0e44Dc420a5e53c168921Dc", decimals: 18, index: 1 },
    DAI: { address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", decimals: 18, index: 0 },
  },
});

test("Base stays inactive until a deployment record exists", () => {
  assert.equal(baseMainnetDeployment(undefined), undefined);
});

test("Base uses the real basket and address order, with same-chain routing", () => {
  const deployment = baseMainnetDeployment(record());
  assert.equal(deployment.chainId, 8453);
  assert.equal(deployment.assets.USDC.index, 2);
  assert.equal(deployment.assets.USDS.decimals, 18);
  assert.equal(deployment.assets.DAI.index, 0);
  assert.equal(deployment.intentSettler, undefined);
});

for (const [name, mutate] of [
  ["wrong index", (r) => { r.assets.USDC.index = 0; }],
  ["wrong decimals", (r) => { r.assets.USDC.decimals = 18; }],
  ["test token", (r) => { r.assets.USDC.address = r.orbitalHook; }],
  ["missing asset", (r) => { delete r.assets.USDS; }],
  ["wrong router", (r) => { r.v4Router = r.orbitalHook; }],
  ["zero hook", (r) => { r.orbitalHook = "0x0000000000000000000000000000000000000000"; }],
  ["missing block", (r) => { r.deployBlock = 0; }],
  ["testnet settler", (r) => { r.intentSettler = r.orbitalHook; }],
]) {
  test(`Base rejects ${name}`, () => {
    const invalid = record();
    mutate(invalid);
    assert.throws(() => baseMainnetDeployment(invalid), /Base mainnet/);
  });
}

test("real mainnet assets never offer a token mint", () => {
  for (const symbol of ["USDC", "USDS", "DAI"]) assert.equal(canMintTestToken(8453, symbol), false);
  assert.equal(canMintTestToken(1874, "USDC"), false);
  assert.equal(canMintTestToken(84532, "USDC"), true);
  assert.equal(canMintTestToken(84532, "USDS"), false);
});
