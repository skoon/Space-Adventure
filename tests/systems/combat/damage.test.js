/** @jest-environment node */
import { items } from '../../../data/items.js';
import { registerRarityItem } from '../../../systems/rarity.js';
import {
    effectiveEnemyDefense, playerHitDamage, enemyHitDamage, itemHitDamage, rollCrit, weaponDamageType
} from '../../../systems/combat/damage.js';
import { sequenceRng, seededRng } from '../../helpers/rng.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};
const enemy = (over = {}) => ({ defense: 0, statuses: [], resistances: {}, ...over });

describe('rng helpers', () => {
    test('sequenceRng returns values in order then throws', () => {
        const r = sequenceRng([0.1, 0.2]);
        expect(r()).toBe(0.1);
        expect(r()).toBe(0.2);
        expect(() => r()).toThrow('sequenceRng exhausted');
    });
    test('seededRng is deterministic and in [0,1)', () => {
        const a = seededRng(42), b = seededRng(42);
        for (let i = 0; i < 20; i++) {
            const v = a();
            expect(v).toBe(b());
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
        }
    });
});

test('effectiveEnemyDefense subtracts 5 for melted and the strongest defenseBreak, floored at 0', () => {
    const e = { defense: 12, statuses: [{ type: 'melted' }, { type: 'defenseBreak', value: 3 }, { type: 'defenseBreak', value: 6 }] };
    expect(effectiveEnemyDefense(e)).toBe(1);
    expect(effectiveEnemyDefense({ defense: 4, statuses: [{ type: 'melted' }, { type: 'defenseBreak', value: 6 }] })).toBe(0);
});

test('effectiveEnemyDefense throws on a defenseBreak without a numeric value', () => {
    expect(() => effectiveEnemyDefense({ defense: 4, statuses: [{ type: 'defenseBreak' }] })).toThrow();
});

describe('playerHitDamage', () => {
    test('base hit is attack minus defense, minimum 1', () => {
        expect(playerHitDamage({ attack: 20, enemy: enemy({ defense: 8 }), damageType: 'Physical' }).amount).toBe(12);
        expect(playerHitDamage({ attack: 5, enemy: enemy({ defense: 10 }), damageType: 'Physical' }).amount).toBe(1);
    });
    test('multiplier scales the base hit', () => {
        expect(playerHitDamage({ attack: 20, enemy: enemy({ defense: 8 }), damageType: 'Physical', multiplier: 1.5 }).amount).toBe(18);
    });
    test('broken doubles damage', () => {
        const e = enemy({ statuses: [{ type: 'broken' }] });
        expect(playerHitDamage({ attack: 10, enemy: e, damageType: 'Physical' }).amount).toBe(20);
    });
    test('Physical on frozen shatters for 2x and consumes frozen', () => {
        const e = enemy({ uid: 'e1', statuses: [{ type: 'frozen' }] });
        const r = playerHitDamage({ attack: 10, enemy: e, damageType: 'Physical' });
        expect(r.amount).toBe(20);
        expect(r.consumed).toEqual(['frozen']);
        expect(r.events).toEqual([expect.objectContaining({ type: 'status', uid: 'e1', status: 'frozen', kind: 'shatter' })]);
        const cryo = playerHitDamage({ attack: 10, enemy: e, damageType: 'Cryo' });
        expect(cryo.amount).toBe(10);
        expect(cryo.consumed).toEqual([]);
    });
    test('resistances multiply by damage type', () => {
        const e = enemy({ resistances: { Thermal: 0.5, Cryo: 1.5 } });
        expect(playerHitDamage({ attack: 20, enemy: e, damageType: 'Thermal' }).amount).toBe(10);
        expect(playerHitDamage({ attack: 20, enemy: e, damageType: 'Cryo' }).amount).toBe(30);
        expect(playerHitDamage({ attack: 20, enemy: e, damageType: 'Physical' }).amount).toBe(20);
    });
    test('an enemy with null resistances (the encounter default) takes full damage', () => {
        const e = enemy({ resistances: null });
        expect(playerHitDamage({ attack: 20, enemy: e, damageType: 'Physical' }).amount).toBe(20);
        expect(itemHitDamage({ value: 20, enemy: e, damageType: 'Thermal' })).toBe(20);
    });
    test('opportunist vs poisoned/stunned and plasma multiplier apply with flooring between steps', () => {
        const e = enemy({ statuses: [{ type: 'poison' }] });
        const passives = { opportunistDmg: 0.2, plasmaDmgMultiplier: 0.2 };
        // 11 -> floor(13.2)=13 -> floor(15.6)=15
        expect(playerHitDamage({ attack: 11, enemy: e, damageType: 'Plasma', passives }).amount).toBe(15);
        // plasma bonus only for Plasma
        expect(playerHitDamage({ attack: 11, enemy: e, damageType: 'Physical', passives }).amount).toBe(13);
        const stunned = enemy({ statuses: [{ type: 'stunned' }] });
        expect(playerHitDamage({ attack: 10, enemy: stunned, damageType: 'Physical', passives }).amount).toBe(12);
        expect(playerHitDamage({ attack: 10, enemy: enemy(), damageType: 'Plasma', passives }).amount).toBe(12);
    });
    test('guard status halves damage', () => {
        const e = enemy({ statuses: [{ type: 'guard' }] });
        expect(playerHitDamage({ attack: 11, enemy: e, damageType: 'Physical' }).amount).toBe(5);
    });
    test('crit multiplier applies last', () => {
        const e = enemy({ statuses: [{ type: 'broken' }] });
        const crit = { isCrit: true, multiplier: 2.5 };
        expect(playerHitDamage({ attack: 10, enemy: e, damageType: 'Physical', crit }).amount).toBe(50);
    });
    test('melted defense reduction feeds the base hit', () => {
        const e = enemy({ defense: 8, statuses: [{ type: 'melted' }] });
        expect(playerHitDamage({ attack: 20, enemy: e, damageType: 'Physical' }).amount).toBe(17);
    });
});

test('enemyHitDamage: min 15% of attack, block halves (min 1), reduction after block', () => {
    expect(enemyHitDamage({ attack: 20, defense: 30 })).toBe(3);
    expect(enemyHitDamage({ attack: 20, defense: 5 })).toBe(15);
    expect(enemyHitDamage({ attack: 20, defense: 5, blocking: true })).toBe(7);
    expect(enemyHitDamage({ attack: 20, defense: 5, damageReduction: 0.1 })).toBe(13);
    expect(enemyHitDamage({ attack: 20, multiplier: 2, defense: 5 })).toBe(35);
    expect(enemyHitDamage({ attack: 2, defense: 50, blocking: true })).toBe(1);
});

test('itemHitDamage ignores defense but applies resistances', () => {
    const e = enemy({ defense: 99, resistances: { Thermal: 0.5 } });
    expect(itemHitDamage({ value: 20, enemy: e, damageType: 'Physical' })).toBe(20);
    expect(itemHitDamage({ value: 21, enemy: e, damageType: 'Thermal' })).toBe(10);
});

describe('rollCrit', () => {
    test('rolls against chance, base multiplier 2 plus bonus', () => {
        expect(rollCrit({ chance: 0.3 }, sequenceRng([0.29]))).toEqual({ isCrit: true, multiplier: 2 });
        expect(rollCrit({ chance: 0.3 }, sequenceRng([0.3])).isCrit).toBe(false);
        expect(rollCrit({ chance: 0.3, multiplierBonus: 0.5 }, sequenceRng([0])).multiplier).toBe(2.5);
    });
    test('guaranteed crits without consuming rng', () => {
        expect(rollCrit({ chance: 0, guaranteed: true }, sequenceRng([])).isCrit).toBe(true);
    });
});

test('weaponDamageType reads damageType; Physical with no weapon; throws for an unknown weapon', () => {
    expect(weaponDamageType(items, 'Laser Blade')).toBe('Thermal');
    expect(weaponDamageType(items, null)).toBe('Physical');
    expect(() => weaponDamageType(items, 'Nope')).toThrow();
    expect(weaponDamageType(items, 'Plasma Rifle')).toBe('Plasma');
    expect(weaponDamageType(items, 'Enhanced Plasma Rifle')).toBe('Plasma');
    expect(weaponDamageType(items, 'Photon Cannon')).toBe('Plasma');
    expect(weaponDamageType(items, 'Cryo Pistol')).toBe('Cryo');
    expect(weaponDamageType(items, 'Acid Injector')).toBe('Corrosive');
});

test('rarity copies keep damageType', () => {
    const name = registerRarityItem('Laser Blade', 'Epic');
    expect(items[name].damageType).toBe('Thermal');
});

test('functions do not mutate inputs', () => {
    const e = deepFreeze(enemy({ defense: 3, statuses: [{ type: 'frozen' }, { type: 'poison' }], resistances: { Cryo: 2 } }));
    const passives = deepFreeze({ opportunistDmg: 0.2, plasmaDmgMultiplier: 0.2 });
    expect(() => playerHitDamage({ attack: 10, enemy: e, damageType: 'Physical', passives })).not.toThrow();
    expect(() => effectiveEnemyDefense(e)).not.toThrow();
    expect(() => itemHitDamage({ value: 5, enemy: e, damageType: 'Cryo' })).not.toThrow();
    expect(() => weaponDamageType(deepFreeze({ X: { damageType: 'Cryo' } }), 'X')).not.toThrow();
});
