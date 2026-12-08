# Orbital V2 (full 31-tick torus pool on Soroban) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A new, versioned Soroban contract that implements the original Orbital hook's engine (shared N-asset reserves, 31 fixed depeg bands, interior/boundary torus with tick crossing, virtual reserves, per-band fee growth) and replaces nothing in V1 until it is proven on Testnet.

**Architecture:** New crate `soroban-v2/` beside the untouched V1 `soroban/`. Pure math modules are a faithful U256 port of the reference Solidity libraries, checked against vectors produced by running those same libraries in Foundry. An engine module holds the swap-with-crossings walk as pure functions over an in-memory state; `lib.rs` owns storage, auth, tokens, TTL and events.

**Tech Stack:** Rust 1.100.1, `soroban-sdk = "=25.3.0"`, `ethnum = "=1.5.3"` (no_std U256/I256), target `wasm32v1-none`, stellar-cli 30.0.1, Foundry 1.10.1 (vectors only).

**Spec:** `CLAUDE_ORBITAL_STELLAR_MASTER_PROMPT.md` mission items 4 to 6. Reference: `orbital-reference` at commit `58fb4846ecaa5b598a965239c38f6e119a5e39b6`, files `orbitalHook/src/libraries/{FullMath,SphereMath,TickLib,TorusMath,QuadraticSolver,BandLib}.sol` and `orbitalHook/src/OrbitalHook.sol`.

## Global Constraints

- Testnet only, passphrase `Test SDF Network ; September 2015`; assert it before every broadcast.
- V1 contract `CBCXO56APYMDAIGNIYFMRFHTJPIOLE3HL4G4RZINDGR3M7ZNLGNXHWCY` and `soroban/` stay unchanged. V1 LP shares do not migrate automatically.
- Engine values are WAD (1e18) U256. Token boundary: 7-decimal assets, scale `1e11`; deposits round raw up, payouts round raw down.
- `NUM_BANDS = 31`, menu in bps exactly as `BandLib.depegBps`: 9999, 9998, 9995, 9990, 9985, 9980, 9975, 9970, 9960, 9950, 9940, 9925, 9900, 9875, 9850, 9800, 9750, 9700, 9600, 9500, 9400, 9200, 9000, 8800, 8500, 8000, 7500, 7000, 6000, 5000, 0.
- Assets 2..=8 (Soroban footprint bound, lower than the reference's 10), each with 7 decimals, distinct.
- Fee in hundredths of a bip, `MIN_FEE = 10`; deploy with 100 (1 bp) to match V1.
- `MAX_CROSSINGS = 20`, `MAX_RINT = 1e34`, `VIRTUAL_HAIRCUT_DIVISOR = 1e9`, solver iterations 128, invariant tolerance 1 ppm.
- Ledger-sequence deadlines (as V1), `require_auth` on owner for every state change.
- Deliberately out of scope (named, not built): exact-output swaps, pause/owner admin, soulbound ERC-6909 share token (positions are contract storage keyed by owner and band, which already cannot move), cross-chain settler.

## Review Focus

1. A swap that crosses several bands in one call must leave every band on the correct side of its plane (exercised by a 3-asset, 31-band depeg-and-recover test in Task 6).
2. A frozen or deauthorized trustline on one asset must not block payouts of the other assets (deferred `owed`, Task 7).
3. Repeated small trades must never let `reserves[i] < virtual_reserve` or pay more than the pool holds (property test, Task 8).
4. A burn while the band is pinned must pay the pinned-part formula, not pro rata (Task 7).
5. Instruction budget: a 20-crossing swap must fit Soroban's per-transaction CPU limit, measured by simulation on Testnet (Task 9). If it does not, `MAX_CROSSINGS` is lowered and the measured figure stated.

---

### Task 1: Crate scaffold, U256 full math, reference vectors

**Files:**
- Create: `soroban-v2/Cargo.toml`, `soroban-v2/src/lib.rs` (module declarations only), `soroban-v2/src/full_math.rs`
- Create: `soroban-v2/vectors/Vectors.t.sol`, `soroban-v2/vectors/foundry.toml`, `soroban-v2/vectors/README.md` (one paragraph: how to regenerate, reference commit)
- Create: `soroban-v2/vectors/math.json` (generated)
- Modify: `.github/workflows/soroban.yml` (matrix over `soroban` and `soroban-v2`)

**Interfaces:**
- Produces: `type U256 = ethnum::U256; type I256 = ethnum::I256; const WAD: U256;`
  `fn mul_div(a: U256, b: U256, d: U256) -> U256` (floor, 512-bit intermediate, panics on d == 0 or overflow like FullMath),
  `fn mul_div_up(a: U256, b: U256, d: U256) -> U256`, `fn sqrt(x: U256) -> U256` (floor).

- [ ] **Step 1:** Write `Vectors.t.sol` importing the reference libraries via a remapping to `../../../orbital-reference/orbitalHook/src/libraries`. One test per library writes JSON with `vm.writeJson`: mulDiv/mulDivRoundingUp/sqrt on edge values (0, 1, WAD, 2^128, 2^255, products overflowing 256 bits); `equalPricePoint`, `kMin`, `kMax`, `kFromDepegPrice` for n in {2,3,4,8} and all 31 band prices at r = WAD and r = 1e30; `xMin`/`xMax` for the same; `computeS`; `smallestRootAtLeast` on 20 coefficient triples including negative discriminants; `solveSwapBounded` for 30 states (n = 2, 3, 5; with and without boundary k/s).
- [ ] **Step 2:** Run `forge test --root soroban-v2/vectors -vv`; expected: writes `math.json`, all tests pass.
- [ ] **Step 3:** Write failing Rust test `full_math_matches_reference` reading `vectors/math.json` via `include_str!` + a hex parser in the test module; asserts every mulDiv/sqrt row.
- [ ] **Step 4:** Implement `full_math.rs`. mul_div via U256 hi/lo widening multiply and 512/256 long division (port FullMath's algorithm, not Solidity assembly tricks).
- [ ] **Step 5:** `cargo test --lib --locked` in `soroban-v2`: PASS. Commit `feat(v2): U256 full math with Solidity reference vectors`.

### Task 2: Sphere, tick, band and quadratic math

**Files:** Create `soroban-v2/src/{sphere.rs,tick.rs,quadratic.rs}`; tests in each file's `mod tests`.

**Interfaces:**
- Consumes: Task 1 full math.
- Produces: `sphere::equal_price_point(r: U256, n: u32) -> U256`; `tick::{k_min, k_max, k_from_depeg_price, x_min, x_max}(r: U256, n: u32, ..) -> Result<U256, MathError>`; `tick::DEPEG_BPS: [u16; 31]`; `tick::band_k_norm(n: u32) -> [U256; 31]` (strictly ascending, else `MathError::BandsNotOrdered`); `quadratic::smallest_root_at_least(b: I256, c: I256, lo: U256) -> Option<U256>`; `enum MathError { PriceOutOfRange, KAboveValidRange, NegativeDiscriminant, BoundaryRadiusUndefined, AlphaBelowKBound, DegenerateGradient, InvalidSwapAssets, ZeroAmountIn, EmptyOutputReserve, OutputExceedsReserve, BandsNotOrdered }`.

- [ ] **Step 1:** Failing tests `sphere_tick_quadratic_match_reference` asserting every row of the matching sections of `math.json`, plus `band_k_norm_ascends_for_n_2_to_8`.
- [ ] **Step 2:** Port. Reverts become `Err(MathError::..)`; keep every clamp and saturation the Solidity comments justify (kMin snap at p >= 1, p = 0 → kMax, the 1e-12 discriminant tolerance, A²/(k√n + √D + 1) for xMin).
- [ ] **Step 3:** Tests PASS. Commit `feat(v2): sphere, tick, band and quadratic math`.

### Task 3: Torus invariant and bounded swap solver

**Files:** Create `soroban-v2/src/torus.rs`.

**Interfaces:**
- Produces: `struct TorusState { r_int, k_bound, s_bound, sum_x, sum_x_sq: U256, n: u32, sqrt_n: U256 }` (Copy);
  `compute_s(r, k, n) -> Result<U256>`, `w_norm(&TorusState) -> U256`, `check_invariant(&TorusState) -> Result<bool>`, `priced_positive(&TorusState, xk: U256) -> Result<bool>`, `apply_input/apply_output/apply_trade(..) -> Result<TorusState>`, `solve_swap_bounded(&TorusState, i: u32, j: u32, amount_in: U256, xi: U256, xj: U256) -> Result<Option<U256>>` (None = not found).

- [ ] **Step 1:** Failing test `torus_matches_reference` for computeS, checkInvariant and all 30 solveSwapBounded rows (output must equal the Solidity output exactly).
- [ ] **Step 2:** Port, passing xi/xj instead of a reserves array (the solver reads only those two). Skip `solveSwapInputBounded` (exact-out is out of scope).
- [ ] **Step 3:** PASS. Commit `feat(v2): torus invariant and safeguarded Newton solver`.

### Task 4: Engine state and swap walk with tick crossing

**Files:** Create `soroban-v2/src/engine.rs`.

**Interfaces:**
- Produces: `struct Tick { k: U256, r: U256 }`; `struct Pool { n: u32, sqrt_n: U256, fee: u32, k_norm: [U256; 31], torus: TorusState, reserves: Vec<U256>, virtual_reserve: U256, interior: u32, pinned: u32, ticks: [Tick; 31], fee_growth_global: Vec<U256>, fee_growth_carry: Vec<U256>, fees_accrued: Vec<U256>, tick_growth_inside: [[U256; 8]; 31], tick_growth_snapshot: [[U256; 8]; 31] }` using `alloc::vec::Vec` only inside pure tests; in contract code use fixed `[U256; 8]` arrays to stay allocation-free.
  `Pool::swap_exact_in(&mut self, i: u32, j: u32, gross_in: U256) -> Result<SwapOutcome, EngineError>` with `SwapOutcome { out: U256, fee: U256, crossed: [Option<(u32, bool)>; 20] }`; `EngineError` adds `NotEnoughLiquidity, SwapAmountTooLarge, SwapAmountTooSmall, ZeroSwapOutput, SwapExceedsLiquidity, TooManyCrossings, CrossingPartialExceedsOutputReserve, InvariantBroken, SwapBeyondZeroPrice, InsufficientRealReserves` and wraps `MathError`.
- [ ] **Step 1:** Failing tests: `peg_swap_no_crossing_n3` (output < input, fee = in·fee/1e6, invariant holds); `depeg_crosses_tightest_band_first` (31 bands seeded, n = 3, sell asset 0 until band 0 flips; assert `pinned & 1 == 1`, event list order ascending); `recover_uncrosses` (reverse trade returns band 0 interior); `fee_credit_only_interior_bands` (pinned band's inside growth frozen across a swap).
- [ ] **Step 2:** Port `_beforeSwap` exact-in path, `_solveWithCrossings`, `_creditSegmentFee`, `_crossTicksOnPlane`, `_detectCrossing`, `_xoverCoeffs`, `_tradeToXover`, `_crossTick`, `_applyPartial`, `_alphaNormOf`, `_updateReserves` with the same rounding sides and the same post-trade checks (virtual floor, invariant, priced positive).
- [ ] **Step 3:** PASS. Commit `feat(v2): swap walk with bounded tick crossing`.

### Task 5: Engine mint, burn, collect accounting

**Files:** Modify `soroban-v2/src/engine.rs`.

**Interfaces:**
- Produces: `Pool::deposit_amounts(&self, band: u32, r: U256) -> Result<([U256; 8], [U256; 8], U256 /*k*/, U256 /*virt*/)>`; `Pool::mint(&mut self, band, r) -> Result<[U256; 8]>`; `Pool::burn(&mut self, band, r) -> Result<[U256; 8]>` (WAD payouts); `Pool::tick_inside_growth(&self, band, asset) -> U256`; `struct Position { r: U256, growth_last: [U256; 8], owed: [U256; 8] }` and `Position::settle(&mut self, pool: &Pool, band)`.
- [ ] **Step 1:** Failing tests: `first_mint_at_equal_price_point`; `second_mint_pro_rata_at_peg`; `mint_blocked_when_all_pinned`; `mint_outside_band_rejected`; `burn_interior_returns_share_minus_virtual`; `burn_pinned_uses_pinned_part`; `collect_never_exceeds_fees_accrued` (sum of owed over positions ≤ fees_accrued after 50 trades); `max_rint_cap`.
- [ ] **Step 2:** Port `_depositAmounts`, `_pinnedPart`, `_joinBand`, `_applyMintToTorus`, `_executeBurn` math, `_updatePositionFees`, collect bookkeeping.
- [ ] **Step 3:** PASS. Commit `feat(v2): mint, burn and per-band fee accounting`.

### Task 6: Soroban contract surface, storage, TTL, events

**Files:** Modify `soroban-v2/src/lib.rs`; create `soroban-v2/src/test.rs`.

**Interfaces (contract `OrbitalV2`):**
- `__constructor(tokens: Vec<Address>, fee: u32) -> Result<(), Error>`
- views: `assets() -> Vec<Address>`, `fee() -> u32`, `state() -> PoolView` (sum_x, sum_x_sq, r_int, k_bound, s_bound, reserves raw, virtual, interior/pinned masks), `band(id: u32) -> BandView`, `position(owner, id) -> PositionView`, `quote(from, to, amount_raw: i128) -> Result<(i128, i128), Error>`, `preview_deposit(id, r_wad: U256) -> Result<Vec<i128>, Error>`, `preview_withdraw(owner, id, r_wad) -> Result<Vec<i128>, Error>`
- mutations: `deposit(owner, id, r_wad: U256, max_amounts: Vec<i128>, deadline: u32)`, `withdraw(owner, id, r_wad, min_amounts, deadline)`, `swap(owner, from, to, amount_raw, min_out, deadline) -> i128`, `collect(owner, id) -> Vec<i128>`, `claim_owed(owner, asset: u32) -> i128`
- Storage: instance = config (tokens, fee, n, sqrt_n, k_norm[31]) + `Pool` aggregates and masks; persistent `Band(id)` = tick, virtual, growth inside/snapshot; persistent `Position(owner, id)`; persistent `Owed(owner, asset)`. Every write extends TTL (threshold 100_000, target 500_000 capped by `max_ttl`). U256 crosses the contract boundary as `soroban_sdk::U256`.
- Events: `Mint`, `Burn`, `Collect`, `Swap`, `TickCrossed`, `PayoutDeferred`, `OwedClaimed` (`#[contractevent]`, topics owner and band/asset).
- [ ] **Step 1:** Failing tests with `testutils` SAC tokens: lifecycle at n = 3 (deposit two bands, swap both ways, withdraw, collect); `unauthorized_withdraw_fails` (`mock_auths` for wrong owner); `expired_deadline`; `slippage_min_out`; `ttl_extended_on_write` (read `get_ttl` after write); `persistent_entries_survive_ttl_bump` (advance ledger past instance threshold, touch, entries readable).
- [ ] **Step 2:** Implement contract by loading `Pool` from storage, calling engine, saving, then token transfers (checks-effects-interactions; Soroban rolls back the whole tx on panic).
- [ ] **Step 3:** PASS. `cargo build --release --target wasm32v1-none --locked`; `stellar contract optimize`; record WASM size and SHA-256. Commit `feat(v2): Soroban contract surface`.

### Task 7: Deferred payouts and failure atomicity

**Files:** Modify `soroban-v2/src/lib.rs`, `soroban-v2/src/test.rs`.
- [ ] **Step 1:** Failing tests: `deauthorized_trustline_defers_only_that_asset` (SAC `set_authorized(owner, false)` on asset 1; withdraw pays asset 0, `owed(owner,1)` set, `PayoutDeferred` emitted; re-authorize then `claim_owed` pays); `failed_deposit_transfer_rolls_back` (insufficient balance: pool state unchanged after `try_deposit`).
- [ ] **Step 2:** Implement `pay_or_defer` with `token::Client::try_transfer`; `claim_owed` uses plain `transfer`.
- [ ] **Step 3:** PASS. Commit `feat(v2): defer frozen payouts per asset`.

### Task 8: Property and fuzz invariants

**Files:** Create `soroban-v2/src/props.rs` (test-only module).
- [ ] **Step 1:** Deterministic xorshift-driven test `solvency_after_random_ops` (n in {2,3,5}, 31 bands, 2_000 random deposits, withdrawals, swaps both directions including depeg-sized trades): after each op assert invariant within 1 ppm, every `reserves[i] >= virtual_reserve`, token balance of contract ≥ raw(reserves − virtual) + fees owed, every band on the correct side of its plane (`interior ⇔ kNorm ≥ αNorm`), `Σ position.owed ≤ fees_accrued`.
- [ ] **Step 2:** `extreme_rounding` cases: 1-stroop swaps rejected as too small, max-cap mint rejected by `MAX_RINT`, full exit of every position leaves zero reserves within N·scale wei.
- [ ] **Step 3:** PASS (`cargo test --release` if debug is slow). Commit `test(v2): solvency and band-side properties`.

### Task 9: Testnet deployment and lifecycle proof

**Files:** Create `frontend/scripts/v2-deploy.mjs`, `frontend/scripts/v2-prove.mjs`; modify `soroban/deployments.json` (add `testnetV2`, keep `testnet`).
- [ ] **Step 1:** Simulate a 20-crossing worst case on Testnet first; record CPU instructions and fee. If over budget, lower `MAX_CROSSINGS`, rerun Tasks 4 to 8, and state the measured complexity.
- [ ] **Step 2:** Deploy with the seeder signer (DPAPI, passphrase asserted), constructor `[USDC SAC, PYUSD SAC]`, fee 100. Verify `assets()` order and on-chain WASM hash equals the local optimized SHA-256.
- [ ] **Step 3:** Seed two bands from seeder balances (leave V1 untouched), swap both directions, partial withdraw, collect. Each step dry-runs first; record hash, ledger, amounts, fee from Horizon into `deployments.json`.
- [ ] **Step 4:** Commit `feat(v2): deploy Orbital V2 to Testnet with lifecycle receipts`; push; confirm CI and Vercel.

### Task 10: Frontend switch to V2 (separate review)

Point frontend config at V2 only after Task 9 evidence exists; V1 remains listed as legacy with its evidence. Hemanth verifies wallet flows manually. Scoped in its own plan once V2 is live, because UI changes depend on the final view structs.
