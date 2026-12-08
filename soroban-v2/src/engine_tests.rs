extern crate std;

use crate::engine::*;
use crate::full_math::{U256, WAD};
use crate::math::NUM_BANDS;
use crate::torus;

fn w(x: u128) -> U256 {
    U256::from(x) * WAD
}

/// Pool of `n` assets with `r` radius in each listed band.
fn seeded(n: u32, bands: &[usize], r: U256) -> (Pool, std::vec::Vec<Position>) {
    let mut p = Pool::new(n, 100).unwrap();
    let mut positions = std::vec::Vec::new();
    for &b in bands {
        let mut pos = Position::default();
        p.mint(&mut pos, b, r).unwrap();
        positions.push(pos);
    }
    (p, positions)
}

/// Every live band sits on the side of its plane the paper requires.
fn bands_consistent(p: &Pool) {
    let a = p.alpha_norm_now();
    for b in 0..NUM_BANDS {
        if p.is_interior(b) {
            assert!(p.k_norm[b] >= a, "interior band {b} behind plane");
        }
    }
    assert_eq!(p.interior & p.pinned, 0);
}

#[test]
fn first_mint_at_equal_price_point_then_pro_rata() {
    let (mut p, _) = seeded(3, &[15], w(1000));
    let r0 = p.reserves;
    assert!(r0[0] == r0[1] && r0[1] == r0[2]);
    let mut pos = Position::default();
    let amounts = p.mint(&mut pos, 15, w(1000)).unwrap();
    assert!(amounts[0] > U256::ZERO);
    assert_eq!(p.reserves[0], r0[0] * U256::new(2));
    assert!(torus::check_invariant(&p.torus).unwrap());
}

#[test]
fn concentrated_band_needs_less_capital() {
    let (wide, _) = seeded(3, &[30], w(1000));
    let (tight, _) = seeded(3, &[0], w(1000));
    let real = |p: &Pool| p.reserves[0] - p.virtual_reserve;
    assert!(real(&tight) * U256::new(100) < real(&wide));
}

#[test]
fn peg_swap_charges_fee_and_keeps_invariant() {
    let (mut p, _) = seeded(3, &[10, 20, 30], w(1000));
    let (out, fee, c) = p.swap_exact_in(0, 1, w(1)).unwrap();
    assert_eq!(fee, w(1) / U256::new(10_000));
    assert!(out < w(1) - fee && out > w(1) * U256::new(9_990) / U256::new(10_000));
    assert_eq!(c.len, 0);
    bands_consistent(&p);
}

#[test]
fn depeg_crosses_tightest_band_then_recovers() {
    let all: std::vec::Vec<usize> = (0..NUM_BANDS).collect();
    let (mut p, _) = seeded(3, &all, w(100));
    let mut sold = U256::ZERO;
    while p.pinned & 1 == 0 {
        let (_, _, c) = p.swap_exact_in(0, 1, w(2)).unwrap();
        sold += w(2);
        for k in 0..c.len {
            assert!(!c.items[k].1, "selling only pins bands");
        }
        bands_consistent(&p);
    }
    assert!(p.pinned & 1 == 1 && !p.is_interior(0));
    let mut bought = 0;
    while p.pinned != 0 {
        p.swap_exact_in(1, 0, w(2)).unwrap();
        bought += 1;
        bands_consistent(&p);
        assert!(bought < 10_000);
    }
    assert!(p.is_interior(0));
    assert!(sold > U256::ZERO);
}

#[test]
fn one_swap_crosses_several_bands_in_order() {
    let all: std::vec::Vec<usize> = (0..NUM_BANDS).collect();
    let (mut p, _) = seeded(3, &all, w(100));
    let (_, _, c) = p.swap_exact_in(0, 1, w(5)).unwrap();
    assert!(c.len >= 5, "crossed {}", c.len);
    // Selling 40 here would cross about 22 bands: past MAX_CROSSINGS, refused as the reference does.
    let (mut fresh, _) = seeded(3, &all, w(100));
    assert_eq!(fresh.swap_exact_in(0, 1, w(40)).map(|x| x.0), Err(EngineError::TooManyCrossings));
    for k in 1..c.len {
        assert!(c.items[k].0 > c.items[k - 1].0);
    }
    bands_consistent(&p);
}

#[test]
fn mint_rules() {
    let all: std::vec::Vec<usize> = (0..NUM_BANDS).collect();
    let (mut p, _) = seeded(3, &all, w(100));
    while p.pinned & 1 == 0 {
        p.swap_exact_in(0, 1, w(2)).unwrap();
    }
    let mut pos = Position::default();
    assert_eq!(p.mint(&mut pos, 0, w(1)), Err(EngineError::TickOutsideItsBand));
    assert_eq!(p.mint(&mut pos, 31, w(1)), Err(EngineError::InvalidBand));
    assert_eq!(p.mint(&mut pos, 5, U256::ZERO), Err(EngineError::ZeroRadius));
    let mut big = Pool::new(2, 100).unwrap();
    assert_eq!(big.mint(&mut pos, 30, MAX_RINT + U256::ONE), Err(EngineError::RadiusCapExceeded));
}

#[test]
fn burn_pinned_and_interior_pay_real_reserves() {
    let all: std::vec::Vec<usize> = (0..NUM_BANDS).collect();
    let (mut p, mut pos) = seeded(3, &all, w(100));
    while p.pinned & 1 == 0 {
        p.swap_exact_in(0, 1, w(2)).unwrap();
    }
    let pinned = p.burn(&mut pos[0], 0, w(50)).unwrap();
    // A pinned band holds more of the depegged coin it was sold.
    assert!(pinned[0] > pinned[1]);
    let interior = p.burn(&mut pos[30], 30, w(100)).unwrap();
    assert!(interior[0] > U256::ZERO && interior[1] > U256::ZERO);
    assert!((0..3).all(|a| p.reserves[a] >= p.virtual_reserve));
    assert_eq!(p.burn(&mut pos[30], 30, w(1)), Err(EngineError::NotEnoughLiquidity));
}

#[test]
fn fees_owed_never_exceed_accrued() {
    let (mut p, mut pos) = seeded(2, &[3, 12, 30], w(500));
    for k in 0..60u128 {
        let (i, j) = if k % 2 == 0 { (0, 1) } else { (1, 0) };
        p.swap_exact_in(i, j, w(1 + k % 7)).unwrap();
    }
    for a in 0..2 {
        let mut owed = U256::ZERO;
        for (b, q) in [3usize, 12, 30].iter().zip(pos.iter_mut()) {
            p.settle(q, *b);
            owed += q.owed[a];
        }
        assert!(owed <= p.fees_accrued[a]);
        assert!(owed > U256::ZERO);
    }
    let raw = p.collect(&mut pos[2], 30).unwrap();
    assert!(raw[0] > U256::ZERO);
}

#[test]
fn full_exit_leaves_dust_only() {
    let (mut p, mut pos) = seeded(3, &[4, 30], w(200));
    for k in 0..20u128 {
        p.swap_exact_in((k % 3) as usize, ((k + 1) % 3) as usize, w(3)).unwrap();
    }
    p.burn(&mut pos[0], 4, w(200)).unwrap();
    p.burn(&mut pos[1], 30, w(200)).unwrap();
    for a in 0..3 {
        assert!(p.reserves[a] < U256::new(1_000), "left {}", p.reserves[a]);
    }
    assert_eq!(p.interior | p.pinned, 0);
}

#[test]
fn rejects_dust_and_drain() {
    let (mut p, _) = seeded(2, &[30], w(10));
    assert_eq!(p.swap_exact_in(0, 1, U256::new(9_999)).map(|x| x.0), Err(EngineError::SwapAmountTooSmall));
    assert!(p.swap_exact_in(0, 1, w(1_000_000)).is_err());
    assert_eq!(Pool::new(2, 100).unwrap().swap_exact_in(0, 1, w(1)).map(|x| x.0), Err(EngineError::NotEnoughLiquidity));
}


#[test]
fn short_fee_bucket_pays_what_it_has_and_other_assets_still_pay() {
    let (mut p, mut pos) = seeded(2, &[30], w(500));
    for k in 0..20u128 {
        let (i, j) = if k % 2 == 0 { (0, 1) } else { (1, 0) };
        p.swap_exact_in(i, j, w(5)).unwrap();
    }
    p.fees_accrued[1] = U256::ZERO;
    let raw = p.collect(&mut pos[0], 30).unwrap();
    assert!(raw[0] > U256::ZERO);
    assert_eq!(raw[1], U256::ZERO);
    assert!(pos[0].owed[1] > U256::ZERO, "unpaid fees stay owed");
}
