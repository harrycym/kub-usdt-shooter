//! Killpot duel stakes on Solana.
//!
//! Two players stake the same amount of one SPL token (USDT) into a vault that only this
//! program controls. The game server (the "settler") can do exactly two things with it:
//! pay the whole pot to one of the two players, or give both stakes back. It can never send
//! the tokens anywhere else. If the server never settles, anyone can refund both players
//! once the duel's deadline has passed.
//!
//! The settler also co-signs every join and pays the Solana fees and rent, so players only
//! need the token (no SOL). The rent goes back to the settler when the duel closes.
//!
//! Same rules as KillpotDuelPot on KUB.
#![no_std]

use pinocchio::{
    cpi::{invoke_signed, Seed, Signer},
    error::ProgramError,
    instruction::{InstructionAccount, InstructionView},
    sysvars::{clock::Clock, rent::Rent, Sysvar},
    AccountView, Address, ProgramResult,
};
use pinocchio_system::instructions::{Allocate, Assign, CreateAccount, Transfer};

#[cfg(not(feature = "no-entrypoint"))]
mod entrypoint {
    pinocchio::program_entrypoint!(crate::process_instruction);
    pinocchio::no_allocator!();
    pinocchio::nostd_panic_handler!();
}

// ---------------------------------------------------------------- constants

/// SPL Token (classic): TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA. USDT on Solana is a classic SPL token.
pub const TOKEN_PROGRAM: Address = Address::new_from_array([
    6, 221, 246, 225, 215, 101, 161, 147, 217, 203, 225, 70, 206, 235, 121, 172, 28, 180, 133, 237,
    95, 91, 55, 145, 58, 140, 245, 133, 126, 255, 0, 169,
]);
/// BPF upgradeable loader: BPFLoaderUpgradeab1e11111111111111111111111.
pub const UPGRADEABLE_LOADER: Address = Address::new_from_array([
    2, 168, 246, 145, 78, 136, 161, 176, 226, 16, 21, 62, 247, 99, 174, 43, 0, 194, 185, 61, 22,
    193, 36, 210, 192, 83, 122, 16, 4, 128, 0, 0,
]);

pub const CONFIG_SEED: &[u8] = b"config";
pub const DUEL_SEED: &[u8] = b"duel";
pub const VAULT_SEED: &[u8] = b"vault";

/// Longest allowed refund deadline (1 day), so a setting can never lock stakes for long.
pub const MAX_TIMEOUT: i64 = 86_400;
/// Shortest allowed refund deadline (1 minute).
pub const MIN_TIMEOUT: i64 = 60;

pub const KIND_CONFIG: u8 = 1;
pub const KIND_DUEL: u8 = 2;

pub const STATUS_OPEN: u8 = 1; // one player in
pub const STATUS_LOCKED: u8 = 2; // both players in, waiting for the result

pub const OUTCOME_A: u8 = 0;
pub const OUTCOME_B: u8 = 1;
pub const OUTCOME_DRAW: u8 = 2;

// Instruction tags (first byte of the instruction data).
pub const IX_INIT_CONFIG: u8 = 0;
pub const IX_UPDATE_CONFIG: u8 = 1;
pub const IX_JOIN: u8 = 2;
pub const IX_SETTLE: u8 = 3;
pub const IX_REFUND: u8 = 4;

// Token account layout (SPL Token, 165 bytes).
const TOKEN_ACCOUNT_LEN: usize = 165;
const TA_MINT: usize = 0;
const TA_OWNER: usize = 32;
const TA_AMOUNT: usize = 64;
const TA_STATE: usize = 108;
// Mint layout (82 bytes).
const MINT_LEN: usize = 82;
const MINT_DECIMALS: usize = 44;
const MINT_INITIALIZED: usize = 45;

// ---------------------------------------------------------------- account layouts

/// Config (PDA ["config"]), 128 bytes.
pub mod config {
    pub const LEN: usize = 128;
    pub const KIND: usize = 0;
    pub const BUMP: usize = 1;
    pub const DECIMALS: usize = 2;
    pub const ADMIN: usize = 8;
    pub const SETTLER: usize = 40;
    pub const MINT: usize = 72;
    pub const MAX_STAKE: usize = 104;
    pub const TIMEOUT: usize = 112;
}

/// Duel (PDA ["duel", duel_id]), 148 bytes.
pub mod duel {
    pub const LEN: usize = 148;
    pub const KIND: usize = 0;
    pub const STATUS: usize = 1;
    pub const BUMP: usize = 2;
    pub const VAULT_BUMP: usize = 3;
    pub const ID: usize = 4;
    pub const STAKE: usize = 36;
    pub const REFUND_AFTER: usize = 44;
    pub const RENT_PAYER: usize = 52;
    pub const PLAYER_A: usize = 84;
    pub const PLAYER_B: usize = 116;
}

// ---------------------------------------------------------------- errors

#[repr(u32)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EscrowError {
    NotSettler = 1,
    NotAdmin = 2,
    BadConfig = 3,
    BadMint = 4,
    BadStake = 5,
    BadDuel = 6,
    DuelFull = 7,
    AlreadyJoined = 8,
    NotLocked = 9,
    WrongPlayerAccount = 10,
    TooEarly = 11,
    BadVault = 12,
    BadRentReceiver = 13,
    BadTimeout = 14,
    BadSettler = 15,
    BadOutcome = 16,
}

impl From<EscrowError> for ProgramError {
    fn from(e: EscrowError) -> Self {
        ProgramError::Custom(e as u32)
    }
}

// ---------------------------------------------------------------- small helpers

#[inline(always)]
fn read_u64(d: &[u8], at: usize) -> u64 {
    let mut b = [0u8; 8];
    b.copy_from_slice(&d[at..at + 8]);
    u64::from_le_bytes(b)
}

#[inline(always)]
fn read_i64(d: &[u8], at: usize) -> i64 {
    read_u64(d, at) as i64
}

#[inline(always)]
fn read_addr(d: &[u8], at: usize) -> Address {
    let mut b = [0u8; 32];
    b.copy_from_slice(&d[at..at + 32]);
    Address::new_from_array(b)
}

#[inline(always)]
fn write_u64(d: &mut [u8], at: usize, v: u64) {
    d[at..at + 8].copy_from_slice(&v.to_le_bytes());
}

#[inline(always)]
fn write_addr(d: &mut [u8], at: usize, a: &Address) {
    d[at..at + 32].copy_from_slice(a.as_ref());
}

#[inline(always)]
fn ensure(cond: bool, e: EscrowError) -> ProgramResult {
    if cond {
        Ok(())
    } else {
        Err(e.into())
    }
}

const ZERO: Address = Address::new_from_array([0u8; 32]);

/// Config values the instructions need.
struct Config {
    decimals: u8,
    admin: Address,
    settler: Address,
    mint: Address,
    max_stake: u64,
    timeout: i64,
}

fn load_config(program_id: &Address, acc: &AccountView) -> Result<Config, ProgramError> {
    ensure(acc.owned_by(program_id), EscrowError::BadConfig)?;
    let d = acc.try_borrow()?;
    ensure(d.len() == config::LEN && d[config::KIND] == KIND_CONFIG, EscrowError::BadConfig)?;
    let expected = Address::create_program_address(&[CONFIG_SEED, &[d[config::BUMP]]], program_id)
        .map_err(|_| ProgramError::from(EscrowError::BadConfig))?;
    ensure(&expected == acc.address(), EscrowError::BadConfig)?;
    Ok(Config {
        decimals: d[config::DECIMALS],
        admin: read_addr(&d, config::ADMIN),
        settler: read_addr(&d, config::SETTLER),
        mint: read_addr(&d, config::MINT),
        max_stake: read_u64(&d, config::MAX_STAKE),
        timeout: read_i64(&d, config::TIMEOUT),
    })
}

/// Creates a program-derived account. Works even if someone sent lamports to the address first.
fn create_pda(
    payer: &AccountView,
    target: &AccountView,
    space: usize,
    owner: &Address,
    seeds: &[Seed],
) -> ProgramResult {
    let rent = Rent::get()?.try_minimum_balance(space)?;
    let current = target.lamports();
    if current == 0 {
        CreateAccount { from: payer, to: target, lamports: rent, space: space as u64, owner }
            .invoke_signed(&[Signer::from(seeds)])
    } else {
        if current < rent {
            Transfer { from: payer, to: target, lamports: rent - current }.invoke()?;
        }
        Allocate { account: target, space: space as u64 }.invoke_signed(&[Signer::from(seeds)])?;
        Assign { account: target, owner }.invoke_signed(&[Signer::from(seeds)])
    }
}

/// SPL Token TransferChecked.
fn token_transfer(
    from: &AccountView,
    mint: &AccountView,
    to: &AccountView,
    authority: &AccountView,
    amount: u64,
    decimals: u8,
    signers: &[Signer],
) -> ProgramResult {
    let mut data = [0u8; 10];
    data[0] = 12; // TransferChecked
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    data[9] = decimals;
    let metas = [
        InstructionAccount::writable(from.address()),
        InstructionAccount::readonly(mint.address()),
        InstructionAccount::writable(to.address()),
        InstructionAccount::readonly_signer(authority.address()),
    ];
    let ix = InstructionView { program_id: &TOKEN_PROGRAM, data: &data, accounts: &metas };
    invoke_signed(&ix, &[from, mint, to, authority], signers)
}

/// SPL Token InitializeAccount3 (needs no rent sysvar).
fn token_init_account(account: &AccountView, mint: &AccountView, owner: &Address) -> ProgramResult {
    let mut data = [0u8; 33];
    data[0] = 18; // InitializeAccount3
    data[1..33].copy_from_slice(owner.as_ref());
    let metas = [
        InstructionAccount::writable(account.address()),
        InstructionAccount::readonly(mint.address()),
    ];
    let ix = InstructionView { program_id: &TOKEN_PROGRAM, data: &data, accounts: &metas };
    invoke_signed(&ix, &[account, mint], &[])
}

/// SPL Token CloseAccount.
fn token_close(
    account: &AccountView,
    destination: &AccountView,
    authority: &AccountView,
    signers: &[Signer],
) -> ProgramResult {
    let data = [9u8]; // CloseAccount
    let metas = [
        InstructionAccount::writable(account.address()),
        InstructionAccount::writable(destination.address()),
        InstructionAccount::readonly_signer(authority.address()),
    ];
    let ix = InstructionView { program_id: &TOKEN_PROGRAM, data: &data, accounts: &metas };
    invoke_signed(&ix, &[account, destination, authority], signers)
}

/// Checks that `acc` is an initialized token account of `mint` that belongs to `owner`.
fn check_token_account(acc: &AccountView, mint: &Address, owner: &Address) -> ProgramResult {
    ensure(acc.owned_by(&TOKEN_PROGRAM), EscrowError::WrongPlayerAccount)?;
    let d = acc.try_borrow()?;
    ensure(d.len() >= TOKEN_ACCOUNT_LEN, EscrowError::WrongPlayerAccount)?;
    ensure(&read_addr(&d, TA_MINT) == mint, EscrowError::WrongPlayerAccount)?;
    ensure(&read_addr(&d, TA_OWNER) == owner, EscrowError::WrongPlayerAccount)?;
    ensure(d[TA_STATE] == 1, EscrowError::WrongPlayerAccount)
}

/// Checks the vault is the duel's own token account (PDA ["vault", duel_id]).
fn check_vault(program_id: &Address, duel_id: &[u8; 32], vault_bump: u8, vault: &AccountView) -> ProgramResult {
    let expected = Address::create_program_address(&[VAULT_SEED, duel_id, &[vault_bump]], program_id)
        .map_err(|_| ProgramError::from(EscrowError::BadVault))?;
    ensure(vault.address() == &expected, EscrowError::BadVault)
}

// ---------------------------------------------------------------- entry

pub fn process_instruction(
    program_id: &Address,
    accounts: &mut [AccountView],
    data: &[u8],
) -> ProgramResult {
    let (tag, rest) = data.split_first().ok_or(ProgramError::InvalidInstructionData)?;
    match *tag {
        IX_INIT_CONFIG => init_config(program_id, accounts, rest),
        IX_UPDATE_CONFIG => update_config(program_id, accounts, rest),
        IX_JOIN => join(program_id, accounts, rest),
        IX_SETTLE => close_duel(program_id, accounts, rest, true),
        IX_REFUND => close_duel(program_id, accounts, rest, false),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

/// Settings: settler (32) | max_stake (8) | timeout (8).
fn parse_settings(rest: &[u8]) -> Result<(Address, u64, i64), ProgramError> {
    if rest.len() < 48 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let settler = read_addr(rest, 0);
    let max_stake = read_u64(rest, 32);
    let timeout = read_i64(rest, 40);
    ensure(max_stake > 0, EscrowError::BadStake)?;
    ensure((MIN_TIMEOUT..=MAX_TIMEOUT).contains(&timeout), EscrowError::BadTimeout)?;
    ensure(settler != ZERO, EscrowError::BadSettler)?;
    Ok((settler, max_stake, timeout))
}

/// 0 InitConfig. Data: settler | max_stake | timeout.
/// Accounts: admin (signer, writable, pays rent), config (writable), mint, program data, system program.
/// Only the program's upgrade authority can create the config, and only once.
#[inline(never)]
fn init_config(program_id: &Address, accounts: &mut [AccountView], rest: &[u8]) -> ProgramResult {
    let [admin, config_acc, mint, program_data, _system, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    ensure(admin.is_signer(), EscrowError::NotAdmin)?;
    let (settler, max_stake, timeout) = parse_settings(rest)?;
    ensure(&settler != admin.address(), EscrowError::BadSettler)?;

    // The admin must be the program's upgrade authority.
    let (pd_addr, _) = Address::find_program_address(&[program_id.as_ref()], &UPGRADEABLE_LOADER);
    ensure(program_data.address() == &pd_addr, EscrowError::NotAdmin)?;
    ensure(program_data.owned_by(&UPGRADEABLE_LOADER), EscrowError::NotAdmin)?;
    {
        let pd = program_data.try_borrow()?;
        ensure(pd.len() >= 45 && pd[0..4] == [3, 0, 0, 0] && pd[12] == 1, EscrowError::NotAdmin)?;
        ensure(&read_addr(&pd, 13) == admin.address(), EscrowError::NotAdmin)?;
    }

    // The token: an initialized classic SPL mint.
    ensure(mint.owned_by(&TOKEN_PROGRAM), EscrowError::BadMint)?;
    let decimals = {
        let m = mint.try_borrow()?;
        ensure(m.len() == MINT_LEN && m[MINT_INITIALIZED] == 1, EscrowError::BadMint)?;
        m[MINT_DECIMALS]
    };

    let (cfg_addr, bump) = Address::find_program_address(&[CONFIG_SEED], program_id);
    ensure(config_acc.address() == &cfg_addr, EscrowError::BadConfig)?;
    ensure(config_acc.is_data_empty() && !config_acc.owned_by(program_id), EscrowError::BadConfig)?;
    let bump_arr = [bump];
    let seeds = [Seed::from(CONFIG_SEED), Seed::from(&bump_arr)];
    create_pda(admin, config_acc, config::LEN, program_id, &seeds)?;

    let mut d = config_acc.try_borrow_mut()?;
    d[config::KIND] = KIND_CONFIG;
    d[config::BUMP] = bump;
    d[config::DECIMALS] = decimals;
    write_addr(&mut d, config::ADMIN, admin.address());
    write_addr(&mut d, config::SETTLER, &settler);
    write_addr(&mut d, config::MINT, mint.address());
    write_u64(&mut d, config::MAX_STAKE, max_stake);
    write_u64(&mut d, config::TIMEOUT, timeout as u64);
    Ok(())
}

/// 1 UpdateConfig. Data: settler | max_stake | timeout | new admin (32).
/// Accounts: admin (signer), config (writable). Open duels keep their stake and deadline.
#[inline(never)]
fn update_config(program_id: &Address, accounts: &mut [AccountView], rest: &[u8]) -> ProgramResult {
    let [admin, config_acc, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let cfg = load_config(program_id, config_acc)?;
    ensure(admin.is_signer() && admin.address() == &cfg.admin, EscrowError::NotAdmin)?;
    let (settler, max_stake, timeout) = parse_settings(rest)?;
    if rest.len() < 80 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let new_admin = read_addr(rest, 48);
    ensure(new_admin != ZERO, EscrowError::NotAdmin)?;
    // The server key sits on a hosting provider, so it must never be the admin.
    ensure(settler != new_admin, EscrowError::BadSettler)?;

    let mut d = config_acc.try_borrow_mut()?;
    write_addr(&mut d, config::ADMIN, &new_admin);
    write_addr(&mut d, config::SETTLER, &settler);
    write_u64(&mut d, config::MAX_STAKE, max_stake);
    write_u64(&mut d, config::TIMEOUT, timeout as u64);
    Ok(())
}

/// 2 Join. Data: duel_id (32) | stake (8).
/// Accounts: player (signer), player token account (writable), settler (signer, writable, pays rent),
/// config, duel (writable), vault (writable), mint, token program, system program.
/// The first player opens the duel and sets the stake; the second must stake the same amount.
#[inline(never)]
fn join(program_id: &Address, accounts: &mut [AccountView], rest: &[u8]) -> ProgramResult {
    let [player, player_token, settler, config_acc, duel_acc, vault, mint, token_program, _system, ..] =
        accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    if rest.len() < 40 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let mut duel_id = [0u8; 32];
    duel_id.copy_from_slice(&rest[0..32]);
    let stake = read_u64(rest, 32);

    let cfg = load_config(program_id, config_acc)?;
    if !player.is_signer() {
        return Err(ProgramError::MissingRequiredSignature);
    }
    ensure(settler.is_signer() && settler.address() == &cfg.settler, EscrowError::NotSettler)?;
    ensure(mint.address() == &cfg.mint, EscrowError::BadMint)?;
    if token_program.address() != &TOKEN_PROGRAM {
        return Err(ProgramError::IncorrectProgramId);
    }

    if !duel_acc.owned_by(program_id) {
        // New duel: seat A.
        ensure(duel_acc.is_data_empty(), EscrowError::BadDuel)?;
        ensure(stake > 0 && stake <= cfg.max_stake, EscrowError::BadStake)?;
        let (duel_addr, bump) = Address::find_program_address(&[DUEL_SEED, &duel_id], program_id);
        ensure(duel_acc.address() == &duel_addr, EscrowError::BadDuel)?;
        let (vault_addr, vault_bump) =
            Address::find_program_address(&[VAULT_SEED, &duel_id], program_id);
        ensure(vault.address() == &vault_addr, EscrowError::BadVault)?;
        ensure(!vault.owned_by(&TOKEN_PROGRAM), EscrowError::BadVault)?;

        let bump_arr = [bump];
        let duel_seeds = [Seed::from(DUEL_SEED), Seed::from(&duel_id), Seed::from(&bump_arr)];
        create_pda(settler, duel_acc, duel::LEN, program_id, &duel_seeds)?;

        let vbump_arr = [vault_bump];
        let vault_seeds = [Seed::from(VAULT_SEED), Seed::from(&duel_id), Seed::from(&vbump_arr)];
        create_pda(settler, vault, TOKEN_ACCOUNT_LEN, &TOKEN_PROGRAM, &vault_seeds)?;
        token_init_account(vault, mint, duel_acc.address())?;

        let now = Clock::get()?.unix_timestamp;
        let refund_after = now.checked_add(cfg.timeout).ok_or(ProgramError::ArithmeticOverflow)?;
        let mut d = duel_acc.try_borrow_mut()?;
        d[duel::KIND] = KIND_DUEL;
        d[duel::STATUS] = STATUS_OPEN;
        d[duel::BUMP] = bump;
        d[duel::VAULT_BUMP] = vault_bump;
        d[duel::ID..duel::ID + 32].copy_from_slice(&duel_id);
        write_u64(&mut d, duel::STAKE, stake);
        write_u64(&mut d, duel::REFUND_AFTER, refund_after as u64);
        write_addr(&mut d, duel::RENT_PAYER, settler.address());
        write_addr(&mut d, duel::PLAYER_A, player.address());
    } else {
        // Existing duel: seat B.
        let mut d = duel_acc.try_borrow_mut()?;
        ensure(d.len() == duel::LEN && d[duel::KIND] == KIND_DUEL, EscrowError::BadDuel)?;
        ensure(d[duel::ID..duel::ID + 32] == duel_id, EscrowError::BadDuel)?;
        check_vault(program_id, &duel_id, d[duel::VAULT_BUMP], vault)?;
        ensure(d[duel::STATUS] == STATUS_OPEN, EscrowError::DuelFull)?;
        ensure(&read_addr(&d, duel::PLAYER_A) != player.address(), EscrowError::AlreadyJoined)?;
        ensure(read_u64(&d, duel::STAKE) == stake, EscrowError::BadStake)?;
        d[duel::STATUS] = STATUS_LOCKED;
        write_addr(&mut d, duel::PLAYER_B, player.address());
    }

    token_transfer(player_token, mint, vault, player, stake, cfg.decimals, &[])
}

/// 3 Settle (data: outcome; 0 = A wins, 1 = B wins, 2 = draw) and 4 Refund (no data).
/// Accounts: caller (signer), config, duel (writable), vault (writable), mint,
/// player A token account (writable), player B token account (writable; pass A's again if there is no B),
/// rent receiver (writable), token program.
/// Settle: settler only, both players in. Refund: settler at any time, anyone after the deadline.
#[inline(never)]
fn close_duel(
    program_id: &Address,
    accounts: &mut [AccountView],
    rest: &[u8],
    is_settle: bool,
) -> ProgramResult {
    let [caller, config_acc, duel_acc, vault, mint, dest_a, dest_b, rent_receiver, token_program, ..] =
        accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let cfg = load_config(program_id, config_acc)?;
    if !caller.is_signer() {
        return Err(ProgramError::MissingRequiredSignature);
    }
    ensure(mint.address() == &cfg.mint, EscrowError::BadMint)?;
    if token_program.address() != &TOKEN_PROGRAM {
        return Err(ProgramError::IncorrectProgramId);
    }
    let is_settler = caller.address() == &cfg.settler;

    // Read the duel.
    ensure(duel_acc.owned_by(program_id), EscrowError::BadDuel)?;
    let mut duel_id = [0u8; 32];
    let (status, bump, vault_bump, stake, refund_after, rent_payer, player_a, player_b) = {
        let d = duel_acc.try_borrow()?;
        ensure(d.len() == duel::LEN && d[duel::KIND] == KIND_DUEL, EscrowError::BadDuel)?;
        duel_id.copy_from_slice(&d[duel::ID..duel::ID + 32]);
        (
            d[duel::STATUS],
            d[duel::BUMP],
            d[duel::VAULT_BUMP],
            read_u64(&d, duel::STAKE),
            read_i64(&d, duel::REFUND_AFTER),
            read_addr(&d, duel::RENT_PAYER),
            read_addr(&d, duel::PLAYER_A),
            read_addr(&d, duel::PLAYER_B),
        )
    };
    check_vault(program_id, &duel_id, vault_bump, vault)?;
    ensure(rent_receiver.address() == &rent_payer, EscrowError::BadRentReceiver)?;
    check_token_account(dest_a, &cfg.mint, &player_a)?;
    let has_b = player_b != ZERO;
    if has_b {
        check_token_account(dest_b, &cfg.mint, &player_b)?;
    }

    // Who gets what.
    let outcome = if is_settle {
        ensure(is_settler, EscrowError::NotSettler)?;
        ensure(status == STATUS_LOCKED, EscrowError::NotLocked)?;
        let o = *rest.first().ok_or(ProgramError::InvalidInstructionData)?;
        ensure(o <= OUTCOME_DRAW, EscrowError::BadOutcome)?;
        o
    } else {
        ensure(status == STATUS_OPEN || status == STATUS_LOCKED, EscrowError::BadDuel)?;
        if !is_settler {
            let now = Clock::get()?.unix_timestamp;
            ensure(now >= refund_after, EscrowError::TooEarly)?;
        }
        OUTCOME_DRAW
    };

    let total = {
        let v = vault.try_borrow()?;
        read_u64(&v, TA_AMOUNT)
    };
    // The whole vault always leaves, so it can be closed even if someone sent extra tokens to it.
    let (to_a, to_b) = match outcome {
        OUTCOME_A => (total, 0),
        OUTCOME_B => (0, total),
        _ if has_b => {
            let a = core::cmp::min(stake, total);
            (a, total - a)
        }
        _ => (total, 0),
    };

    let bump_arr = [bump];
    let seeds = [Seed::from(DUEL_SEED), Seed::from(&duel_id), Seed::from(&bump_arr)];
    let signer = [Signer::from(&seeds)];
    if to_a > 0 {
        token_transfer(vault, mint, dest_a, duel_acc, to_a, cfg.decimals, &signer)?;
    }
    if to_b > 0 {
        token_transfer(vault, mint, dest_b, duel_acc, to_b, cfg.decimals, &signer)?;
    }

    // Close the vault and the duel; the rent goes back to whoever paid it.
    token_close(vault, rent_receiver, duel_acc, &signer)?;
    let lamports = duel_acc.lamports();
    rent_receiver.set_lamports(
        rent_receiver.lamports().checked_add(lamports).ok_or(ProgramError::ArithmeticOverflow)?,
    );
    duel_acc.set_lamports(0);
    duel_acc.close()
}
