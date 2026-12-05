extern crate std;

use super::*;
use soroban_sdk::{testutils::{Address as _, Ledger as _}, vec};

const UNIT: i128 = 10_000_000;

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
