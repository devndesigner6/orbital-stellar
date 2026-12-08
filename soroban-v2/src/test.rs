extern crate std;

use super::*;
use soroban_sdk::testutils::{storage::Instance as _, storage::Persistent as _, Address as _, Ledger as _};
use soroban_sdk::{token::StellarAssetClient, vec};

const UNIT: i128 = 10_000_000;
const WAD: i128 = 1_000_000_000_000_000_000;

struct F {
    env: Env,
    pool: OrbitalV2Client<'static>,
    lp: Address,
    trader: Address,
    assets: Vec<Address>,
}

fn fixture(n: u32) -> F {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    env.ledger().set_sequence_number(20);
    let admin = Address::generate(&env);
    let lp = Address::generate(&env);
    let trader = Address::generate(&env);
    let mut assets = Vec::new(&env);
    for _ in 0..n {
        let sac = env.register_stellar_asset_contract_v2(admin.clone());
        // Issuers like USDC can freeze holders; tests need that power.
        sac.issuer().set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
        let a = sac.address();
        let t = StellarAssetClient::new(&env, &a);
        t.mint(&lp, &(1_000_000 * UNIT));
        t.mint(&trader, &(1_000 * UNIT));
        assets.push_back(a);
    }
    let id = env.register(OrbitalV2, (assets.clone(), 100u32));
    let pool = OrbitalV2Client::new(&env, &id);
    F { env, pool, lp, trader, assets }
}

fn max(f: &F) -> Vec<i128> {
    let mut v = Vec::new(&f.env);
    for _ in 0..f.assets.len() {
        v.push_back(i128::MAX);
    }
    v
}

fn zeros(f: &F) -> Vec<i128> {
    let mut v = Vec::new(&f.env);
    for _ in 0..f.assets.len() {
        v.push_back(0);
    }
    v
}

fn bal(f: &F, a: u32, who: &Address) -> i128 {
    token::Client::new(&f.env, &f.assets.get_unchecked(a)).balance(who)
}

#[test]
fn three_asset_lifecycle_across_bands() {
    let f = fixture(3);
    for band in [0u32, 10, 20, 30] {
        f.pool.deposit(&f.lp, &band, &(1_000 * WAD), &max(&f), &100);
    }
    assert_eq!(f.pool.position(&f.lp, &10), 1_000 * WAD);
    let before = bal(&f, 1, &f.trader);
    let (quoted, fee) = f.pool.quote(&0, &1, &(10 * UNIT));
    assert_eq!(fee, 10 * UNIT / 10_000);
    let out = f.pool.swap(&f.trader, &0, &1, &(10 * UNIT), &quoted, &100);
    assert_eq!(out, quoted);
    assert_eq!(bal(&f, 1, &f.trader), before + out);
    let back = f.pool.swap(&f.trader, &1, &2, &(5 * UNIT), &1, &100);
    assert!(back > 0);
    let fees = f.pool.fees_owed(&f.lp, &30);
    assert!(fees.get_unchecked(0) >= 0);
    let preview = f.pool.preview_withdraw(&f.lp, &30, &(500 * WAD));
    let paid = f.pool.withdraw(&f.lp, &30, &(500 * WAD), &preview, &100);
    assert_eq!(paid, preview);
    // Contract still holds at least what the curve says is real.
    let state = f.pool.state();
    for a in 0..3 {
        assert!(bal(&f, a, &f.pool.address) >= state.reserves.get_unchecked(a));
    }
}

#[test]
fn depeg_swap_emits_crossings_and_recovers() {
    let f = fixture(3);
    for band in 0..31u32 {
        f.pool.deposit(&f.lp, &band, &(100 * WAD), &max(&f), &100);
    }
    f.pool.swap(&f.trader, &0, &1, &(5 * UNIT), &1, &100);
    let pinned = f.pool.state().pinned;
    assert!(pinned & 1 == 1, "tightest band pinned");
    assert!(f.pool.band(&0).pinned);
    for _ in 0..20 {
        if f.pool.state().pinned == 0 {
            break;
        }
        f.pool.swap(&f.trader, &1, &0, &(1 * UNIT), &1, &100);
    }
    assert_eq!(f.pool.state().pinned, 0);
}

#[test]
fn guards_auth_deadline_slippage() {
    let f = fixture(2);
    f.pool.deposit(&f.lp, &30, &(1_000 * WAD), &max(&f), &100);
    assert_eq!(f.pool.try_swap(&f.trader, &0, &1, &UNIT, &1, &10), Err(Ok(Error::Expired)));
    assert_eq!(f.pool.try_swap(&f.trader, &0, &1, &UNIT, &UNIT, &100), Err(Ok(Error::Slippage)));
    assert_eq!(f.pool.try_withdraw(&f.trader, &30, &WAD, &zeros(&f), &100), Err(Ok(Error::NotEnoughLiquidity)));
    assert_eq!(f.pool.try_deposit(&f.lp, &31, &WAD, &max(&f), &100), Err(Ok(Error::InvalidBand)));
    assert_eq!(f.pool.try_deposit(&f.lp, &5, &WAD, &zeros(&f), &100), Err(Ok(Error::Slippage)));

    // Without mocked auth a third party cannot move the LP's position.
    f.env.set_auths(&[]);
    assert!(f.pool.try_withdraw(&f.lp, &30, &WAD, &zeros(&f), &100).is_err());
    assert!(f.pool.try_swap(&f.trader, &0, &1, &UNIT, &1, &100).is_err());
}

#[test]
fn failed_deposit_transfer_rolls_back() {
    let f = fixture(2);
    let poor = Address::generate(&f.env);
    let before = f.pool.state();
    assert!(f.pool.try_deposit(&poor, &30, &(1_000 * WAD), &max(&f), &100).is_err());
    assert_eq!(f.pool.state(), before);
    assert_eq!(f.pool.position(&poor, &30), 0);
}

#[test]
fn frozen_asset_is_deferred_not_blocking() {
    let f = fixture(2);
    f.pool.deposit(&f.lp, &30, &(1_000 * WAD), &max(&f), &100);
    let usd1 = StellarAssetClient::new(&f.env, &f.assets.get_unchecked(1));
    usd1.set_authorized(&f.lp, &false);
    let before0 = bal(&f, 0, &f.lp);
    let paid = f.pool.withdraw(&f.lp, &30, &(100 * WAD), &zeros(&f), &100);
    assert_eq!(bal(&f, 0, &f.lp), before0 + paid.get_unchecked(0));
    assert_eq!(f.pool.owed(&f.lp, &1), paid.get_unchecked(1));
    assert_eq!(f.pool.try_claim_owed(&f.lp, &0), Err(Ok(Error::NothingOwed)));
    usd1.set_authorized(&f.lp, &true);
    let before1 = bal(&f, 1, &f.lp);
    assert_eq!(f.pool.claim_owed(&f.lp, &1), paid.get_unchecked(1));
    assert_eq!(bal(&f, 1, &f.lp), before1 + paid.get_unchecked(1));
}

#[test]
fn position_ttl_extended_on_write() {
    let f = fixture(2);
    f.pool.deposit(&f.lp, &30, &(10 * WAD), &max(&f), &100);
    let ttl = f.env.as_contract(&f.pool.address, || {
        f.env.storage().persistent().get_ttl(&Key::Position(f.lp.clone(), 30))
    });
    assert!(ttl >= TTL_THRESHOLD, "ttl {ttl}");
    f.env.ledger().set_sequence_number(20 + TTL_THRESHOLD);
    // Still readable and withdrawable after a long gap.
    assert_eq!(f.pool.position(&f.lp, &30), 10 * WAD);
    f.pool.withdraw(&f.lp, &30, &(10 * WAD), &zeros(&f), &(30 + TTL_THRESHOLD));
    assert_eq!(f.pool.position(&f.lp, &30), 0);
}

#[test]
fn collect_pays_fees_after_volume() {
    let f = fixture(2);
    f.pool.deposit(&f.lp, &30, &(1_000 * WAD), &max(&f), &100);
    for k in 0..30 {
        let (i, j) = if k % 2 == 0 { (0, 1) } else { (1, 0) };
        f.pool.swap(&f.trader, &i, &j, &(20 * UNIT), &1, &100);
    }
    let owed = f.pool.fees_owed(&f.lp, &30);
    assert!(owed.get_unchecked(0) > 0 && owed.get_unchecked(1) > 0);
    let before = bal(&f, 0, &f.lp);
    let got = f.pool.collect(&f.lp, &30);
    assert_eq!(got, owed);
    assert_eq!(bal(&f, 0, &f.lp), before + got.get_unchecked(0));
    assert_eq!(f.pool.try_collect(&f.lp, &30), Err(Ok(Error::NothingOwed)));
}

#[test]
fn constructor_rejects_bad_config() {
    let env = Env::default();
    let admin = Address::generate(&env);
    let a = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let one = vec![&env, a.clone()];
    assert!(std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| env.register(OrbitalV2, (one, 100u32)))).is_err());
    let dup = vec![&env, a.clone(), a];
    assert!(std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| env.register(OrbitalV2, (dup, 100u32)))).is_err());
}

/// CPU cost of the optimized WASM for multi-band swaps from a fresh 31-band
/// pool, against Testnet's live per-transaction limit (400M instructions on
/// 2026-12-08). Skipped when the release build is absent.
#[test]
fn wasm_swap_crossing_budget() {
    let Ok(wasm) = std::fs::read("target/orbital_v2.optimized.wasm") else { return };
    let mut worst = 0u64;
    for amount in [5 * UNIT, 20 * UNIT, 30 * UNIT, 36 * UNIT] {
        let f = fixture(3);
        let id = f.env.register(wasm.as_slice(), (f.assets.clone(), 100u32));
        let pool = OrbitalV2Client::new(&f.env, &id);
        for band in 0..31u32 {
            pool.deposit(&f.lp, &band, &(100 * WAD), &max(&f), &100);
        }
        f.env.cost_estimate().budget().reset_unlimited();
        let res = pool.try_swap(&f.trader, &0, &1, &amount, &1, &100);
        let cpu = f.env.cost_estimate().budget().cpu_instruction_cost();
        let crossed = pool.state().pinned.count_ones();
        std::println!("swap {amount} ok={} crossed={crossed} cpu={cpu}", res.is_ok());
        worst = worst.max(cpu);
    }
    assert!(worst < 400_000_000, "worst swap used {worst} instructions");
}

#[test]
fn dust_mint_that_pays_nothing_is_rejected() {
    let f = fixture(2);
    assert_eq!(f.pool.try_deposit(&f.lp, &0, &1, &max(&f), &100), Err(Ok(Error::InvalidAmount)));
    assert_eq!(f.pool.position(&f.lp, &0), 0);
}

#[test]
fn bump_renews_instance_ttl() {
    let f = fixture(2);
    f.env.ledger().set_sequence_number(20 + TTL_THRESHOLD);
    f.pool.bump();
    let ttl = f.env.as_contract(&f.pool.address, || f.env.storage().instance().get_ttl());
    assert!(ttl > TTL_THRESHOLD, "ttl {ttl}");
}
