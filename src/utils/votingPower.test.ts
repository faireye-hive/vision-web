import { describe, expect, it } from 'vitest';
import { accountVotingPower } from './votingPower';
import { formatMessage, MESSAGES, UI_LOCALES } from '../i18n/messages';

const timestamp = 1_797_487_245;
const now = timestamp * 1000;
const balanced = {
  vesting_shares: '100.000000 VESTS',
  delegated_vesting_shares: '22.000000 VESTS',
  received_vesting_shares: '22.000000 VESTS',
  last_vote_time: '2026-12-12T00:00:00',
  voting_power: 7405,
  voting_manabar: { current_mana: 55_000_000, last_update_time: timestamp },
};

describe('Hive voting power', () => {
  it('prefers the real manabar rather than the legacy percent at last vote', () => {
    expect(accountVotingPower(balanced, now)).toBe(55);
    expect(accountVotingPower(balanced, now + 86_400_000)).toBe(75);
    expect(accountVotingPower(balanced, now + 20 * 86_400_000)).toBe(100);
    expect(accountVotingPower(balanced, now - 1)).toBe(55);
  });

  it('uses the effective vesting balance reported by a real condenser account with active power down', () => {
    // Public Ecency account snapshot from api.hive.blog, 2026-12-17, with
    // both incoming/outgoing delegation and an active vesting withdrawal.
    const account = {
      vesting_shares: '168135221.292997 VESTS',
      delegated_vesting_shares: '51946398.071197 VESTS',
      received_vesting_shares: '4374176390.760749 VESTS',
      vesting_withdraw_rate: '8042036.801129 VESTS',
      to_withdraw: '104546478414665',
      withdrawn: '48252220806774',
      next_vesting_withdrawal: '2026-12-21T05:22:21',
      voting_power: 9212,
      last_vote_time: '2026-12-17T04:51:03',
      voting_manabar: { current_mana: '4172582497783879', last_update_time: timestamp },
    };
    expect(accountVotingPower(account, now)).toBe(93.08);
    expect(accountVotingPower({ ...account, next_vesting_withdrawal: '1969-12-31T23:59:59' }, now)).toBe(92.92);
  });

  it('reserves at most the remaining withdrawal amount, not the whole rate', () => {
    const account = { ...balanced,
      next_vesting_withdrawal: '2026-12-20T12:00:00',
      vesting_withdraw_rate: '25.000000 VESTS',
      to_withdraw: 75_000_000, withdrawn: 55_000_000,
    };
    expect(accountVotingPower(account, now)).toBe(68.75);
  });

  it('distinguishes depleted mana, no stake and unknown data', () => {
    expect(accountVotingPower({ ...balanced, voting_manabar: { current_mana: '0', last_update_time: timestamp } }, now)).toBe(0);
    expect(accountVotingPower({ ...balanced, vesting_shares: '0.000000 VESTS' }, now)).toBe(0);
    expect(accountVotingPower({ voting_power: 0, last_vote_time: 'unclear' }, now)).toBeNull();
    expect(accountVotingPower({}, now)).toBeNull();
    expect(accountVotingPower(null, now)).toBeNull();
  });

  it('recovers from older RPC responses with verified basis points and timestamp', () => {
    const account = { voting_power: 5000, last_vote_time: '2026-12-17T00:00:00Z' };
    expect(accountVotingPower(account, Date.parse('2026-12-18T00:00:00Z'))).toBe(70);
  });

  it('does not lose precision when a node serializes large amounts as integer strings', () => {
    const account = { vesting_shares: '2000000000000.000000 VESTS', delegated_vesting_shares: '0.000000 VESTS', received_vesting_shares: '0.000000 VESTS',
      voting_manabar: { current_mana: '1000000000000000000', last_update_time: timestamp },
    };
    expect(accountVotingPower(account, now)).toBe(50);
  });
});

describe('Voting power labels', () => {
  it('keeps every compact translation catalog aligned', () => {
    for (const { code } of UI_LOCALES) {
      expect(formatMessage(MESSAGES[code]['menu.votingPower'], { value: '73%' })).toContain('73%');
      expect(MESSAGES[code]['menu.votingPowerUnavailable']).toBeTruthy();
    }
    expect(formatMessage(MESSAGES.pt['menu.votingPower'], { value: '73%' })).toBe('Poder de voto: 73%');
  });
});
