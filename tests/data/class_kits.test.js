import { CLASS_KITS, COMBAT_ACTIONS } from '../../data/class-kits.js';
import { SKILL_TREES, SPECIALIZATION_TREES } from '../../systems/skills.js';

const collectIds = (trees) => new Set(Object.values(trees).flat().map(s => s.id));
const skillIds = collectIds(SKILL_TREES);
const specIds = collectIds(SPECIALIZATION_TREES);

test('every kit id exists in COMBAT_ACTIONS', () => {
    expect(Object.keys(CLASS_KITS).sort()).toEqual(['Rogue', 'Scientist', 'Warrior']);
    Object.values(CLASS_KITS).flat().forEach(id => expect(COMBAT_ACTIONS[id]).toBeDefined());
});

test('every requires.skill is in SKILL_TREES; every requires.spec in SPECIALIZATION_TREES', () => {
    Object.entries(COMBAT_ACTIONS).forEach(([id, a]) => {
        if (a.requires && a.requires.skill) expect({ id, ok: skillIds.has(a.requires.skill) }).toEqual({ id, ok: true });
        if (a.requires && a.requires.spec) expect({ id, ok: specIds.has(a.requires.spec) }).toEqual({ id, ok: true });
    });
});

test('setups cost no Momentum except stasis', () => {
    Object.entries(COMBAT_ACTIONS).forEach(([id, a]) => {
        if (a.setup) expect({ id, momentum: a.momentum }).toEqual({ id, momentum: 0 });
    });
    expect(COMBAT_ACTIONS.stasis.momentum).toBeGreaterThan(0);
});

test('every action has the required shape', () => {
    expect(Object.keys(COMBAT_ACTIONS)).toHaveLength(15);
    Object.entries(COMBAT_ACTIONS).forEach(([id, a]) => {
        expect(typeof a.label).toBe('string');
        expect(typeof a.icon).toBe('string');
        expect(Number.isInteger(a.ap)).toBe(true);
        expect(Number.isInteger(a.momentum)).toBe(true);
        expect(['enemy', 'allEnemies', 'ally', 'self']).toContain(a.target);
    });
});

test('spot-check values from the spec table', () => {
    expect(COMBAT_ACTIONS.power_strike).toMatchObject({ ap: 2, momentum: 3, target: 'enemy', damage: { multiplier: 1.5 }, stagger: 40 });
    expect(COMBAT_ACTIONS.assassinate.damage).toEqual({ multiplier: 2.5, guaranteedCrit: true });
    expect(COMBAT_ACTIONS.overload.damage.damageType).toBe('Plasma');
    expect(COMBAT_ACTIONS.overload.applyStatus).toEqual({ type: 'defenseBreak', value: 'half', duration: 2 });
    expect(COMBAT_ACTIONS.nanite_repair.heal).toEqual({ amount: 40, cleanse: true });
    expect(COMBAT_ACTIONS.system_override.stun).toBe(true);
    expect(COMBAT_ACTIONS.stasis.delay).toBe(true);
    expect(COMBAT_ACTIONS.whirlwind.requires).toEqual({ skill: 'warrior_whirlwind' });
    expect(COMBAT_ACTIONS.overdrive_strikes.requires).toEqual({ spec: 'spec_overdrive_strikes' });
});
