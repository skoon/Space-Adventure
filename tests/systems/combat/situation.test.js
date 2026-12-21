/** @jest-environment node */
import { getSituationOptions, resolveSituation, avoidXp } from '../../../systems/combat/situation.js';
import { sequenceRng } from '../../helpers/rng.js';

const MOVES = [{ id: 'hit', kind: 'attack', label: 'Hit', multiplier: 1, target: 'player', weight: 1 }];
const grunt = { name: 'Grunt', hp: 100, attack: 20, defense: 5, drops: [], role: 'striker', moves: MOVES };

const base = { standing: { federation: 0, corsairs: 0, syndicate: 0 }, credits: 1000, level: 2, hazardLevel: 3 };
const ids = (opts) => opts.map(o => o.id);
const monsters = { enemies: ['Grunt'], faction: null };
const corsairs = { enemies: ['Grunt', 'Grunt'], faction: 'corsairs' };
const federation = { enemies: ['Grunt'], faction: 'federation' };

const mkCtx = (extra = {}) => ({
    level: 2, hazardLevel: 3, credits: 1000,
    attributes: { strength: 5, agility: 10, intelligence: 5, charisma: 7 },
    standing: base.standing,
    difficulty: { enemyHpModifier: 1, enemyDmgModifier: 1 },
    data: { enemies: [grunt], bosses: [], items: [] },
    ...extra
});

describe('getSituationOptions', () => {
    test('monsters (faction null): fight and sneak only', () => {
        const opts = getSituationOptions(monsters, base);
        expect(ids(opts)).toEqual(['fight', 'sneak']);
        expect(opts[1].roll).toEqual({ attribute: 'agility', dc: 13 });
    });

    test('corsairs: talk and pay; federation: talk, no pay', () => {
        const c = getSituationOptions(corsairs, base);
        expect(ids(c)).toEqual(['fight', 'sneak', 'talk', 'pay']);
        expect(c[2].roll).toEqual({ attribute: 'charisma', dc: 12 });
        expect(c[3]).toMatchObject({ cost: 40, label: 'Pay 40 credits', enabled: true });
        expect(ids(getSituationOptions(federation, base))).toEqual(['fight', 'sneak', 'talk']);
        expect(ids(getSituationOptions({ enemies: ['Grunt'], faction: 'syndicate' }, base))).toContain('pay');
    });

    test('standing >= 30 adds wave; <= -30 removes talk and pay', () => {
        const friendly = { ...base, standing: { ...base.standing, corsairs: 30 } };
        expect(ids(getSituationOptions(corsairs, friendly))).toEqual(['fight', 'sneak', 'talk', 'pay', 'wave']);
        expect(ids(getSituationOptions(corsairs, { ...base, standing: { ...base.standing, corsairs: 29 } }))).not.toContain('wave');
        const hated = { ...base, standing: { ...base.standing, corsairs: -30 } };
        expect(ids(getSituationOptions(corsairs, hated))).toEqual(['fight', 'sneak']);
        expect(ids(getSituationOptions(corsairs, { ...base, standing: { ...base.standing, corsairs: -29 } }))).toContain('talk');
    });

    test('pay disabled when credits < 20 x level', () => {
        const pay = (credits) => getSituationOptions(corsairs, { ...base, credits }).find(o => o.id === 'pay');
        expect(pay(39).enabled).toBe(false);
        expect(pay(40).enabled).toBe(true);
    });
});

describe('resolveSituation', () => {
    test('fight, wave and pay need no roll', () => {
        const friendly = mkCtx({ standing: { federation: 0, corsairs: 40, syndicate: 0 } });
        const rng = sequenceRng([]);
        expect(resolveSituation('fight', corsairs, friendly, rng)).toEqual({ result: 'fight' });
        expect(resolveSituation('wave', corsairs, friendly, rng)).toEqual({ result: 'avoided' });
        expect(resolveSituation('pay', corsairs, friendly, rng)).toEqual({ result: 'avoided', cost: 40 });
    });

    test('rolls: d20 + floor(attr/2) vs DC; pass avoids', () => {
        // agility 10 -> +5; DC 13; d20 = 8 -> total 13
        const r = resolveSituation('sneak', monsters, mkCtx(), sequenceRng([0.35]));
        expect(r).toEqual({ result: 'avoided', roll: { attribute: 'agility', dc: 13, d20: 8, total: 13, success: true } });
    });

    test('fail -> ambushed', () => {
        // d20 = 7 -> total 12 < 13
        const r = resolveSituation('sneak', monsters, mkCtx(), sequenceRng([0.3]));
        expect(r.result).toBe('ambushed');
        expect(r.roll).toMatchObject({ d20: 7, total: 12, success: false });
    });

    test('talk uses charisma vs DC 12', () => {
        // charisma 7 -> +3; d20 = 9 -> 12
        const r = resolveSituation('talk', corsairs, mkCtx(), sequenceRng([0.4]));
        expect(r).toMatchObject({ result: 'avoided', roll: { attribute: 'charisma', dc: 12, total: 12, success: true } });
    });

    test('option not offered throws; unaffordable pay throws', () => {
        expect(() => resolveSituation('talk', monsters, mkCtx(), sequenceRng([]))).toThrow(/not offered/);
        expect(() => resolveSituation('pay', federation, mkCtx(), sequenceRng([]))).toThrow(/not offered/);
        expect(() => resolveSituation('pay', corsairs, mkCtx({ credits: 10 }), sequenceRng([]))).toThrow(/unavailable/);
    });
});

describe('avoidXp', () => {
    test('is 50% of the group rewardXp', () => {
        // two grunts at level 2, hazard 3: scale 1.28 x 1.36, then group factor sqrt(1.45 / 2)
        const scale = 1.28 * 1.36;
        const attack = Math.floor(Math.floor(20 * scale) * Math.sqrt(1.45 / 2));
        const each = attack * 2 + Math.floor(5 * scale) * 3;
        expect(avoidXp(corsairs, mkCtx(), () => 0.5)).toBe(Math.floor(each * 2 * 0.5));
    });
});
