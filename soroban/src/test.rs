extern crate std;

use super::*;
use soroban_sdk::{testutils::{Address as _, Ledger as _}, vec};

const UNIT: i128 = 10_000_000;

struct Fixture {
    env: Env,
    pool_id: Address,
    lp: Address,
    trader: Address,
    assets: Vec<Address>,
}

fn fixture() -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(20);
    let admin = Address::generate(&env);
    let lp = Address::generate(&env);
    let trader = Address::generate(&env);
    let assets = vec![&env,
        env.register_stellar_asset_contract_v2(admin.clone()).address(),
        env.register_stellar_asset_contract_v2(admin).address(),
    ];
    let pool_id = env.register(OrbitalPool, (assets.clone(),));
    for asset in assets.iter() {
        let token = token::StellarAssetClient::new(&env, &asset);
        token.mint(&lp, &(1_000 * UNIT));
        token.mint(&trader, &(10 * UNIT));
    }
    Fixture { env, pool_id, lp, trader, assets }
}

fn seed(f: &Fixture, id: u32) {
    let pool = OrbitalPoolClient::new(&f.env, &f.pool_id);
    let shares = 100 * UNIT;
    pool.deposit(&f.lp, &id, &shares, &pool.preview_deposit(&id, &shares), &20);
}

#[test]
fn deposit_swap_withdraw_against_stellar_asset_contracts() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let lp = Address::generate(&env);
    let trader = Address::generate(&env);
    let a = env.register_stellar_asset_contract_v2(admin.clone()).address();
    let b = env.register_stellar_asset_contract_v2(admin).address();
    let pool_id = env.register(OrbitalPool, (vec![&env, a.clone(), b.clone()],));
    let pool = OrbitalPoolClient::new(&env, &pool_id);
    for asset in [&a, &b] {
        token::StellarAssetClient::new(&env, asset).mint(&lp, &(100 * UNIT));
    }
    token::StellarAssetClient::new(&env, &a).mint(&trader, &(5 * UNIT));
    env.ledger().set_sequence_number(20);
    assert_eq!(pool.assets(), vec![&env, a.clone(), b.clone()]);
    let shares = 100 * UNIT;
    let seed = pool.preview_deposit(&2, &shares);
    assert_eq!(pool.deposit(&lp, &2, &shares, &seed, &22), seed);
    assert_eq!(pool.position(&lp, &2), shares);
    let (expected, fee) = pool.quote(&2, &0, &1, &UNIT);
    assert_eq!(fee, 1_000);
    assert_eq!(pool.try_swap(&trader, &2, &0, &1, &UNIT, &(expected + 1), &22), Err(Ok(Error::Slippage)));
    assert_eq!(pool.try_swap(&trader, &2, &0, &1, &UNIT, &expected, &19), Err(Ok(Error::Expired)));
    assert_eq!(pool.swap(&trader, &2, &0, &1, &UNIT, &expected, &22), expected);
    assert_eq!(token::Client::new(&env, &b).balance(&trader), expected);
    assert_eq!(pool.position(&trader, &2), 0);
    assert_eq!(pool.band(&0).shares, 0);
    let withdrawal = vec![&env, 101 * UNIT, 100 * UNIT - expected];
    assert_eq!(pool.withdraw(&lp, &2, &shares, &withdrawal, &22), withdrawal);
    assert_eq!(token::Client::new(&env, &a).balance(&lp), 101 * UNIT);
    assert_eq!(token::Client::new(&env, &b).balance(&pool_id), 0);
    assert_eq!(pool.position(&lp, &2), 0);
}

#[test]
fn all_mutations_require_owner_authorization() {
    let f = fixture();
    seed(&f, 1);
    let pool = OrbitalPoolClient::new(&f.env, &f.pool_id);
    let before = pool.band(&1);
    let deposit = pool.preview_deposit(&1, &UNIT);
    let withdrawal = pool.preview_withdraw(&1, &UNIT);
    let (output, _) = pool.quote(&1, &0, &1, &UNIT);
    f.env.set_auths(&[]);
    assert!(pool.try_deposit(&f.lp, &1, &UNIT, &deposit, &22).is_err());
    assert!(pool.try_withdraw(&f.lp, &1, &UNIT, &withdrawal, &22).is_err());
    assert!(pool.try_swap(&f.trader, &1, &0, &1, &UNIT, &output, &22).is_err());
    assert_eq!(pool.band(&1), before);
    assert_eq!(pool.position(&f.lp, &1), 100 * UNIT);
    assert_eq!(token::Client::new(&f.env, &f.assets.get_unchecked(0)).balance(&f.trader), 10 * UNIT);
}

#[test]
fn liquidity_limits_deadlines_and_share_ownership_are_atomic() {
    let f = fixture();
    seed(&f, 1);
    let pool = OrbitalPoolClient::new(&f.env, &f.pool_id);
    let before = pool.band(&1);
    let deposit = pool.preview_deposit(&1, &UNIT);
    let too_small = vec![&f.env, UNIT, UNIT - 1];
    assert_eq!(pool.try_deposit(&f.lp, &1, &UNIT, &too_small, &22), Err(Ok(Error::Slippage)));
    assert_eq!(pool.try_deposit(&f.lp, &1, &UNIT, &deposit, &19), Err(Ok(Error::Expired)));
    assert_eq!(pool.try_deposit(&f.lp, &1, &UNIT, &vec![&f.env, UNIT], &22), Err(Ok(Error::InvalidAmount)));
    assert_eq!(pool.try_deposit(&f.lp, &1, &0, &deposit, &22), Err(Ok(Error::InvalidAmount)));
    assert_eq!(pool.try_withdraw(&f.trader, &1, &UNIT, &deposit, &22), Err(Ok(Error::InsufficientShares)));
    assert_eq!(pool.try_withdraw(&f.lp, &1, &UNIT, &vec![&f.env, UNIT + 1, UNIT], &22), Err(Ok(Error::Slippage)));
    assert_eq!(pool.try_withdraw(&f.lp, &1, &UNIT, &vec![&f.env, -1, 0], &22), Err(Ok(Error::Slippage)));
    assert_eq!(pool.try_withdraw(&f.lp, &1, &UNIT, &deposit, &19), Err(Ok(Error::Expired)));
    assert_eq!(pool.band(&1), before);
    assert_eq!(pool.position(&f.lp, &1), 100 * UNIT);
    for asset in f.assets.iter() {
        assert_eq!(token::Client::new(&f.env, &asset).balance(&f.lp), 900 * UNIT);
    }
}

#[test]
fn second_token_transfer_failure_rolls_back_first_transfer_and_shares() {
    let f = fixture();
    seed(&f, 1);
    let pool = OrbitalPoolClient::new(&f.env, &f.pool_id);
    let before = pool.band(&1);
    let poor = Address::generate(&f.env);
    token::StellarAssetClient::new(&f.env, &f.assets.get_unchecked(0)).mint(&poor, &UNIT);
    assert!(pool.try_deposit(&poor, &1, &UNIT, &vec![&f.env, UNIT, UNIT], &22).is_err());
    assert_eq!(pool.band(&1), before);
    assert_eq!(pool.position(&poor, &1), 0);
    assert_eq!(token::Client::new(&f.env, &f.assets.get_unchecked(0)).balance(&poor), UNIT);
    assert_eq!(token::Client::new(&f.env, &f.assets.get_unchecked(0)).balance(&f.pool_id), 100 * UNIT);
}

#[test]
fn bands_are_isolated_and_small_liquidity_rounds_against_the_caller() {
    let f = fixture();
    seed(&f, 0);
    seed(&f, 2);
    let pool = OrbitalPoolClient::new(&f.env, &f.pool_id);
    let wide = pool.band(&0);
    let (output, _) = pool.quote(&2, &0, &1, &UNIT);
    assert!(output > pool.quote(&0, &0, &1, &UNIT).0);
    pool.swap(&f.trader, &2, &0, &1, &UNIT, &output, &20);
    assert_eq!(pool.band(&0), wide);
    let paid = pool.preview_deposit(&2, &1);
    assert_eq!(paid, vec![&f.env, 2i128, 1i128]);
    pool.deposit(&f.trader, &2, &1, &paid, &20);
    let redeemed = pool.preview_withdraw(&2, &1);
    assert!(redeemed.get_unchecked(0) <= paid.get_unchecked(0));
    assert!(redeemed.get_unchecked(1) <= paid.get_unchecked(1));
    pool.withdraw(&f.trader, &2, &1, &redeemed, &20);
    assert_eq!(pool.position(&f.trader, &2), 0);
    for i in 0..2 {
        let accounted = pool.band(&0).reserves.get_unchecked(i) + pool.band(&2).reserves.get_unchecked(i);
        assert_eq!(token::Client::new(&f.env, &f.assets.get_unchecked(i)).balance(&f.pool_id), accounted);
    }
}

#[test]
fn invalid_books_asset_indices_and_amounts_are_rejected() {
    let f = fixture();
    let pool = OrbitalPoolClient::new(&f.env, &f.pool_id);
    assert_eq!(pool.try_band(&3), Err(Ok(Error::InvalidBand)));
    assert_eq!(pool.try_quote(&1, &0, &1, &UNIT), Err(Ok(Error::EmptyBand)));
    seed(&f, 1);
    assert_eq!(pool.try_quote(&1, &0, &0, &UNIT), Err(Ok(Error::InvalidAssets)));
    assert_eq!(pool.try_quote(&1, &0, &2, &UNIT), Err(Ok(Error::InvalidAssets)));
    assert_eq!(pool.try_quote(&1, &0, &1, &0), Err(Ok(Error::InvalidAmount)));
    assert_eq!(pool.try_quote(&1, &0, &1, &-UNIT), Err(Ok(Error::InvalidAmount)));
    assert_eq!(pool.try_swap(&f.trader, &1, &0, &1, &UNIT, &0, &22), Err(Ok(Error::Slippage)));
    assert_eq!(pool.try_preview_withdraw(&1, &(101 * UNIT)), Err(Ok(Error::InvalidAmount)));
}

#[test]
fn curve_preserves_integer_boundary_and_round_trips_cannot_create_tokens() {
    for reserve in [1_000_000i128, 100 * UNIT, curve::MAX_UNITS / 4] {
        for factor in [5i128, 20, 100] {
            let center = reserve * factor;
            for input in [reserve / 100, reserve / 10] {
                let (output, fee) = curve::output(center, input, reserve, reserve).unwrap();
                let x = center - reserve;
                let next_x = x - (input - fee);
                let invariant = 2 * x * x;
                assert!(next_x * next_x + (x + output).pow(2) <= invariant);
                assert!(next_x * next_x + (x + output + 1).pow(2) > invariant);
                assert_eq!(fee, (input + 9_999) / 10_000);
                let (returned, _) = curve::output(center, output, reserve - output, reserve + input).unwrap();
                assert!(returned < input);
            }
        }
    }
}
