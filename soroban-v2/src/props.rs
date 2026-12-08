//! Randomized engine properties: after every accepted or rejected operation
//! the pool stays solvent, on its invariant, and every band on the side of
//! its plane. Deterministic xorshift so failures reproduce.
extern crate std;

use crate::engine::*;
use crate::full_math::{U256, WAD};
use crate::math::NUM_BANDS;
use crate::torus;
use std::vec::Vec;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

fn check(p: &Pool, positions: &[(usize, Position)]) {
    let n = p.n();
    for a in 0..n {
        assert!(p.reserves[a] >= p.virtual_reserve, "reserve below virtual floor");
    }
    if p.torus.r_int > U256::ZERO {
        assert!(torus::check_invariant(&p.torus).unwrap(), "invariant drift");
        let alpha = p.alpha_norm_now();
        for b in 0..NUM_BANDS {
            if p.is_interior(b) {
                assert!(p.k_norm[b] >= alpha, "interior band {b} behind its plane");
            }
        }
    }
    assert_eq!(p.interior & p.pinned, 0);
    for a in 0..n {
        let mut owed = U256::ZERO;
        for (b, pos) in positions {
            let mut q = *pos;
            p.settle(&mut q, *b);
            owed += q.owed[a];
        }
        assert!(owed <= p.fees_accrued[a], "fees owed exceed fees held");
    }
}

fn run(n: u32, seed: u64, ops: usize) -> (usize, usize) {
    let mut rng = Rng(seed);
    let mut p = Pool::new(n, 100).unwrap();
    let mut positions: Vec<(usize, Position)> = Vec::new();
    // Token balance the pool would hold: deposits in, payouts out (WAD).
    let mut held = [U256::ZERO; MAX_ASSETS];
    let (mut ok, mut refused) = (0, 0);
    for _ in 0..ops {
        let before = p.clone();
        let op = rng.below(10);
        let result: Result<(), EngineError> = if op < 3 || positions.is_empty() {
            let band = rng.below(NUM_BANDS as u64) as usize;
            let r = U256::from(1 + rng.below(500)) * WAD;
            let mut pos = Position::default();
            p.mint(&mut pos, band, r).map(|amounts| {
                for a in 0..n as usize {
                    held[a] += amounts[a];
                }
                positions.push((band, pos));
            })
        } else if op < 4 {
            let k = rng.below(positions.len() as u64) as usize;
            let (band, mut pos) = positions[k];
            let r = pos.r * U256::from(1 + rng.below(100)) / U256::new(100);
            p.burn(&mut pos, band, r).map(|amounts| {
                for a in 0..n as usize {
                    held[a] -= amounts[a];
                }
                positions[k].1 = pos;
            })
        } else {
            let i = rng.below(n as u64) as usize;
            let j = (i + 1 + rng.below(n as u64 - 1) as usize) % n as usize;
            // Mostly peg-sized trades, sometimes depeg-sized ones.
            let size = if rng.below(5) == 0 { 1 + rng.below(200) } else { 1 + rng.below(5) };
            let amt = U256::from(size) * WAD / U256::new(1 + rng.below(4) as u128);
            p.swap_exact_in(i, j, amt).map(|(out, _, _)| {
                held[i] += amt;
                held[j] -= out;
            })
        };
        match result {
            Ok(()) => ok += 1,
            Err(_) => {
                // A refused operation leaves the contract untouched (the host rolls back).
                p = before;
                refused += 1;
            }
        }
        for a in 0..n as usize {
            // What the pool holds always covers the real part of its reserves plus fees.
            assert!(held[a] + U256::new(16) >= p.reserves[a] - p.virtual_reserve + p.fees_accrued[a], "insolvent on asset {a}");
        }
        check(&p, &positions);
    }
    (ok, refused)
}

#[test]
fn solvency_after_random_ops() {
    for (n, seed) in [(2u32, 7u64), (3, 11), (5, 13), (8, 17)] {
        let (ok, refused) = run(n, seed, 400);
        assert!(ok > 200, "n={n}: only {ok} ops accepted ({refused} refused)");
    }
}
