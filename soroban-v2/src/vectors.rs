//! Checks the Rust port against `vectors/math.txt`, produced by running the
//! reference Solidity libraries in Foundry (see `vectors/Vectors.t.sol`).
extern crate std;

use crate::full_math::{mul_div, mul_div_up, sqrt, I256, U256};
use crate::math::*;
use crate::torus::{compute_s, solve_swap_bounded, TorusState};
use std::{format, string::String, vec::Vec};

fn n(s: &str) -> U256 {
    U256::from_str_radix(s, 10).unwrap()
}

fn show<E: core::fmt::Debug>(r: Result<U256, E>) -> String {
    r.map(|v| format!("{v}")).unwrap_or_else(|_| String::from("ERR"))
}

fn guard(f: impl FnOnce() -> U256 + std::panic::UnwindSafe) -> String {
    std::panic::catch_unwind(f).map(|v| format!("{v}")).unwrap_or_else(|_| String::from("ERR"))
}

#[test]
fn port_matches_solidity_reference() {
    let mut checked = 0;
    for line in include_str!("../vectors/math.txt").lines().filter(|l| !l.is_empty()) {
        let (call, want) = line.split_once(" = ").unwrap();
        let a: Vec<&str> = call.split(' ').collect();
        let u32_of = |s: &str| s.parse::<u32>().unwrap();
        let got = match a[0] {
            "mul_div" => { let (x, y, d) = (n(a[1]), n(a[2]), n(a[3])); guard(move || mul_div(x, y, d)) }
            "mul_div_up" => { let (x, y, d) = (n(a[1]), n(a[2]), n(a[3])); guard(move || mul_div_up(x, y, d)) }
            "sqrt" => format!("{}", sqrt(n(a[1]))),
            "equal_price_point" => format!("{}", equal_price_point(n(a[1]), u32_of(a[2]))),
            "k_min" => format!("{}", k_min(n(a[1]), u32_of(a[2]))),
            "k_max" => format!("{}", k_max(n(a[1]), u32_of(a[2]))),
            "k_depeg" => show(k_from_depeg_price(n(a[1]), u32_of(a[2]), n(a[3]))),
            "x_min" => show(reserve_bounds(n(a[1]), u32_of(a[2]), n(a[3])).map(|b| b.0)),
            "x_max" => show(reserve_bounds(n(a[1]), u32_of(a[2]), n(a[3])).map(|b| b.1)),
            "compute_s" => show(compute_s(n(a[1]), n(a[2]), u32_of(a[3]))),
            "root" => smallest_root_at_least(I256::from_str_radix(a[1], 10).unwrap(), I256::from_str_radix(a[2], 10).unwrap(), n(a[3]))
                .map(|v| format!("{v}")).unwrap_or_else(|| String::from("NONE")),
            "solve" => {
                let k = u32_of(a[6]);
                let s = TorusState { r_int: n(a[1]), k_bound: n(a[2]), s_bound: n(a[3]), sum_x: n(a[4]), sum_x_sq: n(a[5]), n: k, sqrt_n: sqrt_n(k) };
                match solve_swap_bounded(&s, 0, 1, n(a[9]), n(a[7]), n(a[8])) {
                    Ok(Some(v)) => format!("{v}"),
                    Ok(None) => String::from("NONE"),
                    Err(_) => String::from("ERR"),
                }
            }
            other => panic!("unknown vector {other}"),
        };
        assert_eq!(got, want, "{line}");
        checked += 1;
    }
    assert_eq!(checked, 2800);
}

#[test]
fn bands_ascend_for_2_to_8_assets() {
    for k in 2..=8 {
        band_k_norm(k).unwrap();
    }
}
