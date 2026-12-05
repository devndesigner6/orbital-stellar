#![no_std]

use soroban_sdk::{contract, contracterror, contractevent, contractimpl, contracttype, token, Address, Env, Vec};

mod curve;

const TTL_THRESHOLD: u32 = 100_000;
const TTL_TARGET: u32 = 500_000;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidAssets = 1,
    InvalidBand = 2,
    InvalidAmount = 3,
    EmptyBand = 4,
    Slippage = 5,
    Expired = 6,
    InsufficientShares = 7,
    ReserveLimit = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Band {
    pub reserves: Vec<i128>,
    pub shares: i128,
}

#[contracttype]
enum Key {
    Tokens,
    Band(u32),
    Position(Address, u32),
}

#[contractevent]
pub struct Swap {
    #[topic]
    pub owner: Address,
    #[topic]
    pub band: u32,
    pub input_index: u32,
    pub output_index: u32,
    pub input: i128,
    pub output: i128,
    pub fee: i128,
}

#[contractevent]
pub struct Liquidity {
    #[topic]
    pub owner: Address,
    #[topic]
    pub band: u32,
    pub deposit: bool,
    pub shares: i128,
    pub amounts: Vec<i128>,
}

#[contract]
pub struct OrbitalPool;

#[contractimpl]
impl OrbitalPool {
    pub fn __constructor(env: Env, tokens: Vec<Address>) -> Result<(), Error> {
        if !(2..=8).contains(&tokens.len()) {
            return Err(Error::InvalidAssets);
        }
        for i in 0..tokens.len() {
            let asset = tokens.get_unchecked(i);
            if token::Client::new(&env, &asset).decimals() != 7 {
                return Err(Error::InvalidAssets);
            }
            for j in 0..i {
                if asset == tokens.get_unchecked(j) {
                    return Err(Error::InvalidAssets);
                }
            }
        }
        env.storage().instance().set(&Key::Tokens, &tokens);
        renew(&env);
        Ok(())
    }

    pub fn assets(env: Env) -> Vec<Address> {
        env.storage().instance().get(&Key::Tokens).unwrap()
    }

    pub fn band(env: Env, id: u32) -> Result<Band, Error> {
        band(&env, id)
    }

    pub fn position(env: Env, owner: Address, id: u32) -> Result<i128, Error> {
        curve::factor(id).ok_or(Error::InvalidBand)?;
        Ok(position(&env, &Key::Position(owner, id)))
    }

    pub fn quote(env: Env, id: u32, from: u32, to: u32, amount: i128) -> Result<(i128, i128), Error> {
        quote(&band(&env, id)?, id, from, to, amount)
    }

    pub fn preview_deposit(env: Env, id: u32, shares: i128) -> Result<Vec<i128>, Error> {
        deposit_amounts(&env, id, &band(&env, id)?, shares)
    }

    pub fn preview_withdraw(env: Env, id: u32, shares: i128) -> Result<Vec<i128>, Error> {
        withdraw_amounts(&env, &band(&env, id)?, shares)
    }

    pub fn deposit(env: Env, owner: Address, id: u32, shares: i128, max_amounts: Vec<i128>, deadline: u32) -> Result<Vec<i128>, Error> {
        require_deadline(&env, deadline)?;
        owner.require_auth();
        let tokens = Self::assets(env.clone());
        let mut state = band(&env, id)?;
        let amounts = deposit_amounts(&env, id, &state, shares)?;
        if max_amounts.len() != amounts.len() {
            return Err(Error::InvalidAmount);
        }
        for i in 0..amounts.len() {
            let amount = amounts.get_unchecked(i);
            if amount > max_amounts.get_unchecked(i) {
                return Err(Error::Slippage);
            }
            state.reserves.set(i, state.reserves.get_unchecked(i) + amount);
        }
        state.shares += shares;
        let key = Key::Position(owner.clone(), id);
        let owned = position(&env, &key);
        set_position(&env, &key, owned + shares);
        save(&env, id, &state);
        for i in 0..amounts.len() {
            token::Client::new(&env, &tokens.get_unchecked(i))
                .transfer(&owner, &env.current_contract_address(), &amounts.get_unchecked(i));
        }
        Liquidity { owner, band: id, deposit: true, shares, amounts: amounts.clone() }.publish(&env);
        Ok(amounts)
    }

    pub fn withdraw(env: Env, owner: Address, id: u32, shares: i128, min_amounts: Vec<i128>, deadline: u32) -> Result<Vec<i128>, Error> {
        require_deadline(&env, deadline)?;
        owner.require_auth();
        let key = Key::Position(owner.clone(), id);
        let owned = position(&env, &key);
        if shares > owned {
            return Err(Error::InsufficientShares);
        }
        let mut state = band(&env, id)?;
        let amounts = withdraw_amounts(&env, &state, shares)?;
        if min_amounts.len() != amounts.len() {
            return Err(Error::InvalidAmount);
        }
        for i in 0..amounts.len() {
            let amount = amounts.get_unchecked(i);
            let min = min_amounts.get_unchecked(i);
            if min < 0 || amount < min {
                return Err(Error::Slippage);
            }
            let next = state.reserves.get_unchecked(i) - amount;
            if shares != state.shares && (next == 0 || next >= (state.shares - shares) * curve::factor(id).unwrap()) {
                return Err(Error::ReserveLimit);
            }
            state.reserves.set(i, next);
        }
        state.shares -= shares;
        set_position(&env, &key, owned - shares);
        save(&env, id, &state);
        let tokens = Self::assets(env.clone());
        for i in 0..amounts.len() {
            let amount = amounts.get_unchecked(i);
            if amount > 0 {
                token::Client::new(&env, &tokens.get_unchecked(i))
                    .transfer(&env.current_contract_address(), &owner, &amount);
            }
        }
        Liquidity { owner, band: id, deposit: false, shares, amounts: amounts.clone() }.publish(&env);
        Ok(amounts)
    }

    pub fn swap(env: Env, owner: Address, id: u32, from: u32, to: u32, amount: i128, min_out: i128, deadline: u32) -> Result<i128, Error> {
        require_deadline(&env, deadline)?;
        owner.require_auth();
        let mut state = band(&env, id)?;
        let (output, fee) = quote(&state, id, from, to, amount)?;
        if min_out <= 0 || output < min_out {
            return Err(Error::Slippage);
        }
        state.reserves.set(from, state.reserves.get_unchecked(from) + amount);
        state.reserves.set(to, state.reserves.get_unchecked(to) - output);
        save(&env, id, &state);
        let tokens = Self::assets(env.clone());
        let contract = env.current_contract_address();
        token::Client::new(&env, &tokens.get_unchecked(from)).transfer(&owner, &contract, &amount);
        token::Client::new(&env, &tokens.get_unchecked(to)).transfer(&contract, &owner, &output);
        Swap { owner, band: id, input_index: from, output_index: to, input: amount, output, fee }.publish(&env);
        Ok(output)
    }
}

fn band(env: &Env, id: u32) -> Result<Band, Error> {
    curve::factor(id).ok_or(Error::InvalidBand)?;
    if let Some(state) = env.storage().instance().get(&Key::Band(id)) {
        return Ok(state);
    }
    let mut reserves = Vec::new(env);
    for _ in OrbitalPool::assets(env.clone()).iter() {
        reserves.push_back(0i128);
    }
    Ok(Band { reserves, shares: 0 })
}

fn quote(state: &Band, id: u32, from: u32, to: u32, amount: i128) -> Result<(i128, i128), Error> {
    if from == to || from >= state.reserves.len() || to >= state.reserves.len() {
        return Err(Error::InvalidAssets);
    }
    if state.shares == 0 {
        return Err(Error::EmptyBand);
    }
    curve::output(
        state.shares * curve::factor(id).unwrap(),
        amount,
        state.reserves.get_unchecked(from),
        state.reserves.get_unchecked(to),
    ).ok_or(Error::InvalidAmount)
}

fn deposit_amounts(env: &Env, id: u32, state: &Band, shares: i128) -> Result<Vec<i128>, Error> {
    if !(1..=curve::MAX_UNITS - state.shares).contains(&shares) {
        return Err(Error::InvalidAmount);
    }
    let mut amounts = Vec::new(env);
    for reserve in state.reserves.iter() {
        let amount = if state.shares == 0 { shares } else { (reserve * shares + state.shares - 1) / state.shares };
        let next = reserve + amount;
        if next > curve::MAX_UNITS || next >= (state.shares + shares) * curve::factor(id).unwrap() {
            return Err(Error::ReserveLimit);
        }
        amounts.push_back(amount);
    }
    Ok(amounts)
}

fn withdraw_amounts(env: &Env, state: &Band, shares: i128) -> Result<Vec<i128>, Error> {
    if !(1..=state.shares).contains(&shares) {
        return Err(Error::InvalidAmount);
    }
    let mut amounts = Vec::new(env);
    for reserve in state.reserves.iter() {
        amounts.push_back(reserve * shares / state.shares);
    }
    if amounts.iter().all(|amount| amount == 0) {
        return Err(Error::InvalidAmount);
    }
    Ok(amounts)
}

fn require_deadline(env: &Env, deadline: u32) -> Result<(), Error> {
    if env.ledger().sequence() > deadline {
        return Err(Error::Expired);
    }
    Ok(())
}

fn position(env: &Env, key: &Key) -> i128 {
    env.storage().persistent().get(key).unwrap_or(0)
}

fn set_position(env: &Env, key: &Key, shares: i128) {
    let store = env.storage().persistent();
    if shares == 0 {
        store.remove(key);
    } else {
        store.set(key, &shares);
        let limit = env.storage().max_ttl().min(TTL_TARGET);
        store.extend_ttl(key, limit.min(TTL_THRESHOLD), limit);
    }
}

fn renew(env: &Env) {
    let limit = env.storage().max_ttl().min(TTL_TARGET);
    env.storage().instance().extend_ttl(limit.min(TTL_THRESHOLD), limit);
}

fn save(env: &Env, id: u32, state: &Band) {
    env.storage().instance().set(&Key::Band(id), state);
    renew(env);
}

#[cfg(test)]
mod test;
