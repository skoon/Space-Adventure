/** @jest-environment node */
import { runBalance, ROLES, POLICIES, GROUPS } from '../../tools/combat-balance-lib.js';

describe('runBalance', () => {
    const rows = runBalance({ fights: 5, seed: 1 });

    test('returns one row per role x policy x group', () => {
        expect(rows).toHaveLength(ROLES.length * Object.keys(POLICIES).length * Object.keys(GROUPS).length);
        const keys = new Set(rows.map(r => `${r.role}|${r.policy}|${r.group}`));
        expect(keys.size).toBe(rows.length);
    });

    test('every row has a win rate in [0,1], positive average rounds and a timeout count', () => {
        rows.forEach(r => {
            expect(r.winRate).toBeGreaterThanOrEqual(0);
            expect(r.winRate).toBeLessThanOrEqual(1);
            expect(r.avgRounds).toBeGreaterThan(0);
            expect(r.timeouts).toBeGreaterThanOrEqual(0);
        });
    });

    test('is deterministic for a given seed', () => {
        expect(runBalance({ fights: 5, seed: 1 })).toEqual(rows);
    });

    test('filters by classes, policies and groups', () => {
        const some = runBalance({ fights: 2, seed: 3, classes: ['Rogue'], policies: ['reader'], groups: ['hulk'] });
        expect(some).toHaveLength(1);
        expect(some[0]).toMatchObject({ role: 'Rogue', policy: 'reader', group: 'hulk' });
    });

    test('throws on an unknown policy', () => {
        expect(() => runBalance({ fights: 1, seed: 1, policies: ['nope'] })).toThrow(/policy/i);
    });
});
