/**
 * Hive positive-vote mana, not governance weight or resource credits.
 * Hive uses effective VESTS (including delegations and the next power-down step)
 * and replenishes the current manabar linearly over five days.
 */
export interface VotingPowerAccount {
  voting_manabar?: { current_mana?: string | number; last_update_time?: string | number };
  vesting_shares?: string;
  received_vesting_shares?: string;
  delegated_vesting_shares?: string;
  vesting_withdraw_rate?: string;
  to_withdraw?: string | number;
  withdrawn?: string | number;
  next_vesting_withdrawal?: string;
  voting_power?: number;
  last_vote_time?: string;
}

const REGEN_SECONDS = 5 * 86_400;

function integer(value: unknown): bigint | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === 'string' && /^-?\d{1,20}$/.test(value)) return BigInt(value);
  return null;
}

function vestingUnits(value: unknown): bigint | null {
  const match = typeof value === 'string' ? /^(\d{1,20})\.(\d{6}) VESTS$/.exec(value) : null;
  return match ? BigInt(match[1] + match[2]) : null;
}

function hiveDate(value: unknown): number {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})?$/.test(value)) return NaN;
  return Date.parse(/Z$|[+-]\d{2}:\d{2}$/.test(value) ? value : value + 'Z');
}

export function accountVotingPower(account: VotingPowerAccount | null, now = Date.now()): number | null {
  if (!account || !Number.isFinite(now)) return null;
  const owned = vestingUnits(account.vesting_shares);
  const delegated = vestingUnits(account.delegated_vesting_shares);
  const received = vestingUnits(account.received_vesting_shares);
  const current = integer(account.voting_manabar?.current_mana);
  const updated = integer(account.voting_manabar?.last_update_time);

  if (owned !== null && delegated !== null && received !== null) {
    let max = owned - delegated + received;
    // Inactive power-downs return the uint32-max timestamp (1969-12-31 in
    // condenser JSON). A positive scheduled withdrawal reserves one installment.
    const next = hiveDate(account.next_vesting_withdrawal);
    if (Number.isFinite(next) && next > 0 && next < 4_294_967_295_000) {
      const rate = vestingUnits(account.vesting_withdraw_rate);
      const total = integer(account.to_withdraw);
      const withdrawn = integer(account.withdrawn);
      if (rate === null || total === null || withdrawn === null) return null;
      const remaining = total - withdrawn;
      if (remaining > 0n) max -= rate < remaining ? rate : remaining;
    }
    if (max <= 0n) return 0;
    if (current !== null && updated !== null && updated >= 0n && updated <= 4_294_967_295n) {
      const seconds = Math.min(REGEN_SECONDS, Math.max(0, Math.floor(now / 1000) - Number(updated)));
      const regenerated = current + max * BigInt(seconds) / BigInt(REGEN_SECONDS);
      if (regenerated <= 0n) return 0;
      if (regenerated >= max) return 100;
      return Number(regenerated * 10_000n / max) / 100;
    }
  }

  // Older condenser responses expose basis points at last_vote_time, not at
  // last_update_time. Never turn a missing field or bad timestamp into 100%.
  const legacy = account.voting_power;
  const lastVote = hiveDate(account.last_vote_time);
  if (typeof legacy !== 'number' || !Number.isFinite(legacy) || legacy < 0 || legacy > 10_000 || !Number.isFinite(lastVote) || lastVote <= 0) return null;
  return Math.min(100, legacy / 100 + Math.max(0, now - lastVote) / (REGEN_SECONDS * 10));
}
