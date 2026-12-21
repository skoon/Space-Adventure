/** @jest-environment node */
import { CombatActionError, getAvailableActions, applyAction } from '../../../systems/combat/actions.js';
import { sequenceRng } from '../../helpers/rng.js';
import { items } from '../../../data/items.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};

const mkEnemy = (uid, extra = {}) => ({
    uid, name: uid, role: 'brute', hp: 200, maxHp: 200, attack: 10, defense: 0,
    breakCurrent: 200, breakMax: 200, statuses: [], intent: null, charge: null,
    isBoss: false, defeated: false, surrendered: false, ...extra
});

const mkCompanion = (extra = {}) => ({
    id: 'c', hp: 50, maxHp: 100, defense: 0, statuses: [], downed: false, intent: null, order: null, ...extra
});

const mkCombat = (playerExtra = {}, enemies = [mkEnemy('e1')], extra = {}) => ({
    encounterId: 't', round: 1, phase: 'player',
    player: {
        hp: 100, maxHp: 100, ap: 3, maxAp: 3, momentum: 5, maxMomentum: 5, stance: 'Neutral',
        statuses: [], targetUid: enemies[0].uid, targetLockStacks: 0,
        roundFlags: { assist: false, readDefense: false, siphon: false, freeAction: false },
        ...playerExtra
    },
    companion: null, enemies, pendingChoice: null, flagsToSet: {}, outcome: null,
    script: { environment: [] }, usedEnvironment: [], ...extra
});

const mkCtx = (extra = {}) => ({
    role: 'Warrior', level: 1, skills: [], specs: [],
    player: { hp: 100, maxHp: 100, attack: 20, defense: 0, maxAp: 3, critChance: 0.1,
        critMultiplierBonus: 0, evasion: 0, damageReduction: 0, damageType: 'Physical' },
    passives: { healMultiplier: 0, staggerMultiplier: 0 },
    cybernetics: {}, environment: null, companion: null, inventory: {},
    data: { items }, ...extra
});

const ev = (events, type) => events.filter(e => e.type === type);
const enemyOf = (combat, uid) => combat.enemies.find(e => e.uid === uid);
const ids = (combat, ctx) => getAvailableActions(combat, ctx).map(a => a.id);
const find = (combat, ctx, id) => getAvailableActions(combat, ctx).find(a => a.id === id);
const run = (combat, id, ctx, rngValues = [], extra = {}) =>
    applyAction(deepFreeze(combat), { id, ...extra }, ctx, sequenceRng(rngValues));
const noCrit = 0.99;

describe('gating', () => {
    test('kits by class; skill/spec gating hides actions', () => {
        const c = mkCombat();
        expect(ids(c, mkCtx())).toEqual(expect.arrayContaining(['sunder', 'power_strike']));
        expect(ids(c, mkCtx())).not.toContain('whirlwind');
        expect(ids(c, mkCtx())).not.toContain('mark');
        expect(ids(c, mkCtx({ skills: ['warrior_whirlwind'] }))).toContain('whirlwind');
        expect(ids(c, mkCtx({ role: 'Rogue' }))).toEqual(expect.arrayContaining(['mark', 'assassinate']));
        expect(ids(c, mkCtx({ role: 'Scientist' }))).toEqual(expect.arrayContaining(['stasis', 'shield_boost']));
        expect(ids(c, mkCtx({ specs: ['spec_system_override'] }))).toContain('system_override');
        expect(ids(c, mkCtx({ specs: ['spec_overdrive_strikes'], role: 'Rogue' }))).toContain('overdrive_strikes');
    });

    test('an action not available to this character throws', () => {
        expect(() => run(mkCombat(), 'whirlwind', mkCtx())).toThrow(CombatActionError);
        expect(() => run(mkCombat(), 'mark', mkCtx())).toThrow(CombatActionError);
    });
});

describe('Power Strike', () => {
    test('disabled at 2 Momentum with reason, enabled at 3', () => {
        const low = find(mkCombat({ momentum: 2 }), mkCtx(), 'power_strike');
        expect(low).toMatchObject({ enabled: false, reason: 'Needs 3 Momentum', ap: 2, momentum: 3 });
        expect(find(mkCombat({ momentum: 3 }), mkCtx(), 'power_strike').enabled).toBe(true);
    });

    test('never available as the first action of a fight (momentum 0)', () => {
        const entry = find(mkCombat({ momentum: 0 }), mkCtx(), 'power_strike');
        expect(entry).toMatchObject({ enabled: false, reason: 'Needs 3 Momentum' });
        expect(() => run(mkCombat({ momentum: 0 }), 'power_strike', mkCtx())).toThrow('Needs 3 Momentum');
    });

    test('2 AP, -3 Momentum, x1.5 damage, 40 stagger, no hit Momentum', () => {
        const { combat, events } = run(mkCombat({ momentum: 3 }), 'power_strike', mkCtx(), [noCrit]);
        expect(combat.player.ap).toBe(1);
        expect(combat.player.momentum).toBe(0);
        expect(enemyOf(combat, 'e1').hp).toBe(170);
        expect(enemyOf(combat, 'e1').breakCurrent).toBe(160);
        expect(ev(events, 'hit')[0]).toMatchObject({ amount: 30, crit: false });
        expect(ev(events, 'momentum')).toHaveLength(0);
    });

    test('costs +1 AP in High Gravity', () => {
        const ctx = mkCtx({ environment: 'High Gravity' });
        expect(find(mkCombat(), ctx, 'power_strike').ap).toBe(3);
        expect(find(mkCombat(), ctx, 'sunder').ap).toBe(1);
    });

    test('Overcharge lowers special cost by 1 (min 1); setups stay free', () => {
        const ctx = mkCtx({ cybernetics: { overcharge: true } });
        expect(find(mkCombat(), ctx, 'power_strike').momentum).toBe(2);
        expect(find(mkCombat(), ctx, 'sunder').momentum).toBe(0);
        const { combat } = run(mkCombat({ momentum: 2 }), 'power_strike', ctx, [noCrit]);
        expect(combat.player.momentum).toBe(0);
    });
});

describe('setups', () => {
    test('Sunder then Power Strike: 120 stagger, Exposed consumed', () => {
        const first = run(mkCombat(), 'sunder', mkCtx());
        expect(first.combat.player.ap).toBe(2);
        expect(first.combat.player.momentum).toBe(5);
        expect(enemyOf(first.combat, 'e1').statuses).toEqual([{ type: 'exposed', duration: 2 }]);
        const second = run(first.combat, 'power_strike', mkCtx(), [noCrit]);
        expect(enemyOf(second.combat, 'e1').breakCurrent).toBe(80);
        expect(enemyOf(second.combat, 'e1').statuses.map(s => s.type)).not.toContain('exposed');
    });

    test('Mark then Assassinate: x2.5 x1.5, guaranteed crit, Marked consumed', () => {
        const ctx = mkCtx({ role: 'Rogue' });
        const marked = run(mkCombat(), 'mark', ctx).combat;
        expect(enemyOf(marked, 'e1').statuses.map(s => s.type)).toEqual(['marked']);
        const { combat, events } = run(marked, 'assassinate', ctx, []);
        expect(ev(events, 'hit')[0]).toMatchObject({ amount: 150, crit: true });
        expect(enemyOf(combat, 'e1').statuses.map(s => s.type)).not.toContain('marked');
        expect(enemyOf(combat, 'e1').breakCurrent).toBe(180);
    });

    test('a non-special does not consume Exposed or Marked', () => {
        const e = mkEnemy('e1', { statuses: [{ type: 'exposed', duration: 2 }, { type: 'marked', duration: 2 }] });
        const { combat } = run(mkCombat({}, [e]), 'attack', mkCtx(), [noCrit]);
        expect(enemyOf(combat, 'e1').statuses.map(s => s.type)).toEqual(['exposed', 'marked']);
    });
});

describe('Stasis, Whirlwind, buffs', () => {
    test('Stasis delays; a charge keeps its countdown', () => {
        const e = mkEnemy('e1', { charge: { moveId: 'slam', roundsLeft: 2 } });
        const { combat, events } = run(mkCombat({}, [e]), 'stasis', mkCtx({ role: 'Scientist' }));
        expect(enemyOf(combat, 'e1').statuses.map(s => s.type)).toEqual(['delayed']);
        expect(enemyOf(combat, 'e1').charge).toEqual({ moveId: 'slam', roundsLeft: 2 });
        expect(combat.player.momentum).toBe(3);
        expect(ev(events, 'interrupt')).toHaveLength(0);
    });

    test('Whirlwind hits every living enemy and skips the defeated and surrendered', () => {
        const enemies = [mkEnemy('a'), mkEnemy('b'), mkEnemy('c', { defeated: true, hp: 0 }),
            mkEnemy('d', { surrendered: true })];
        const ctx = mkCtx({ skills: ['warrior_whirlwind'] });
        const { combat, events } = run(mkCombat({ momentum: 4 }, enemies), 'whirlwind', ctx, [noCrit, noCrit]);
        expect(ev(events, 'hit').map(h => h.target)).toEqual(['a', 'b']);
        expect(enemyOf(combat, 'a')).toMatchObject({ hp: 180, breakCurrent: 175 });
        expect(enemyOf(combat, 'b')).toMatchObject({ hp: 180, breakCurrent: 175 });
        expect(enemyOf(combat, 'd').hp).toBe(200);
        expect(combat.player.momentum).toBe(0);
    });

    test('Whirlwind can kill several enemies', () => {
        const enemies = [mkEnemy('a', { hp: 10 }), mkEnemy('b', { hp: 10 })];
        const ctx = mkCtx({ skills: ['warrior_whirlwind'] });
        const { combat } = run(mkCombat({ momentum: 4 }, enemies), 'whirlwind', ctx, [noCrit, noCrit]);
        expect(combat.enemies.every(e => e.defeated)).toBe(true);
        expect(combat.player.targetUid).toBeNull();
    });

    test('Shield Wall buffs player and companion; only the player without one', () => {
        const ctx = mkCtx({ skills: ['warrior_shield_wall'] });
        const withComp = run(mkCombat({}, [mkEnemy('e1')], { companion: mkCompanion() }), 'shield_wall', ctx).combat;
        const buff = { type: 'defenseBoost', value: 8, duration: 2 };
        expect(withComp.player.statuses).toEqual([buff]);
        expect(withComp.companion.statuses).toEqual([buff]);
        const downed = run(mkCombat({}, [mkEnemy('e1')], { companion: mkCompanion({ downed: true }) }), 'shield_wall', ctx).combat;
        expect(downed.companion.statuses).toEqual([]);
        expect(run(mkCombat(), 'shield_wall', ctx).combat.player.statuses).toEqual([buff]);
    });

    test('Smoke Bomb gives both an evade charge for 2 rounds', () => {
        const ctx = mkCtx({ role: 'Rogue', skills: ['rogue_smoke_bomb'] });
        const { combat } = run(mkCombat({}, [mkEnemy('e1')], { companion: mkCompanion() }), 'smoke_bomb', ctx);
        const evade = { type: 'evade', charges: 1, duration: 2 };
        expect(combat.player.statuses).toEqual([evade]);
        expect(combat.companion.statuses).toEqual([evade]);
    });

    test('Shield Boost targets the player or the companion (throws if absent or downed)', () => {
        const ctx = mkCtx({ role: 'Scientist' });
        const buff = { type: 'defenseBoost', value: 5, duration: 3 };
        const comp = mkCombat({}, [mkEnemy('e1')], { companion: mkCompanion() });
        const toComp = run(comp, 'shield_boost', ctx, [], { ally: 'companion' }).combat;
        expect(toComp.companion.statuses).toEqual([buff]);
        expect(toComp.player.statuses).toEqual([]);
        expect(run(comp, 'shield_boost', ctx).combat.player.statuses).toEqual([buff]);
        expect(() => run(mkCombat(), 'shield_boost', ctx, [], { ally: 'companion' })).toThrow(CombatActionError);
        const downed = mkCombat({}, [mkEnemy('e1')], { companion: mkCompanion({ downed: true }) });
        expect(() => run(downed, 'shield_boost', ctx, [], { ally: 'companion' })).toThrow(CombatActionError);
    });
});

describe('Scientist skills and specs', () => {
    const sci = (extra = {}) => mkCtx({ role: 'Scientist', ...extra });

    test('Nanite Repair heals 40 x (1 + healMultiplier) and cleanses, clamped at max HP', () => {
        const ctx = sci({ skills: ['sci_nanite_repair'], passives: { healMultiplier: 0.5, staggerMultiplier: 0 } });
        const statuses = [{ type: 'poison', damage: 5, duration: 2 }, { type: 'defenseBoost', value: 5, duration: 2 },
            { type: 'defenseBreak', value: 3, duration: 1 }];
        const { combat, events } = run(mkCombat({ hp: 20, statuses }), 'nanite_repair', ctx);
        expect(combat.player.hp).toBe(80);
        expect(combat.player.statuses.map(s => s.type)).toEqual(['defenseBoost']);
        expect(ev(events, 'heal')[0]).toMatchObject({ target: 'player', amount: 60 });
        const clamped = run(mkCombat({ hp: 90 }), 'nanite_repair', ctx).combat;
        expect(clamped.player.hp).toBe(100);
    });

    test('Nanite Repair on the companion', () => {
        const ctx = sci({ skills: ['sci_nanite_repair'] });
        const comp = mkCompanion({ statuses: [{ type: 'burning', damage: 4, duration: 2 }] });
        const { combat } = run(mkCombat({}, [mkEnemy('e1')], { companion: comp }), 'nanite_repair', ctx, [], { ally: 'companion' });
        expect(combat.companion.hp).toBe(90);
        expect(combat.companion.statuses).toEqual([]);
    });

    test('System Override stuns and earns interrupt +2 when charging', () => {
        const ctx = sci({ specs: ['spec_system_override'] });
        const e = mkEnemy('e1', { charge: { moveId: 'slam', roundsLeft: 1 } });
        const { combat, events } = run(mkCombat({ momentum: 4 }, [e]), 'system_override', ctx);
        expect(enemyOf(combat, 'e1').statuses.map(s => s.type)).toEqual(['stunned']);
        expect(enemyOf(combat, 'e1').charge).toBeNull();
        expect(ev(events, 'interrupt')).toHaveLength(1);
        expect(combat.player.momentum).toBe(2);
    });

    test('System Override delays a boss instead', () => {
        const ctx = sci({ specs: ['spec_system_override'] });
        const boss = mkEnemy('e1', { isBoss: true, charge: { moveId: 'slam', roundsLeft: 1 } });
        const { combat } = run(mkCombat({ momentum: 4 }, [boss]), 'system_override', ctx);
        expect(enemyOf(combat, 'e1').statuses.map(s => s.type)).toEqual(['delayed']);
        expect(enemyOf(combat, 'e1').charge).toEqual({ moveId: 'slam', roundsLeft: 1 });
    });

    // Ported from specialization_tree.test.js; the Energy cost is now 3 Momentum.
    test('Overdrive Strikes: 2 AP, -3 Momentum, x1.8 damage, 40 stagger (48 with Staggering Force)', () => {
        const ctx = mkCtx({ role: 'Rogue', specs: ['spec_overdrive_strikes'] });
        const { combat, events } = run(mkCombat({ momentum: 3 }), 'overdrive_strikes', ctx, [noCrit]);
        expect(combat.player.ap).toBe(1);
        expect(combat.player.momentum).toBe(0);
        expect(ev(events, 'hit')[0]).toMatchObject({ amount: 36, crit: false });
        expect(enemyOf(combat, 'e1')).toMatchObject({ hp: 164, breakCurrent: 160 });
        const forced = mkCtx({ role: 'Rogue', specs: ['spec_overdrive_strikes'], passives: { healMultiplier: 0, staggerMultiplier: 0.2 } });
        expect(enemyOf(run(mkCombat({ momentum: 3 }), 'overdrive_strikes', forced, [noCrit]).combat, 'e1').breakCurrent).toBe(152);
    });

    test('Overload applies defenseBreak of half the enemy defense (numeric)', () => {
        const ctx = sci({ skills: ['sci_overload'] });
        const e = mkEnemy('e1', { defense: 9 });
        const { combat, events } = run(mkCombat({ momentum: 4 }, [e]), 'overload', ctx, [noCrit]);
        expect(enemyOf(combat, 'e1').statuses).toEqual([{ type: 'defenseBreak', value: 4, duration: 2 }]);
        expect(ev(events, 'hit')[0].amount).toBe(22);
        expect(enemyOf(combat, 'e1').breakCurrent).toBe(170);
    });

    test('Acid Spray applies Melted and Shadow Strike applies poison', () => {
        const acid = run(mkCombat({}, [mkEnemy('e1')]), 'acid_spray', sci({ skills: ['sci_acid_spray'] }), [noCrit]).combat;
        expect(enemyOf(acid, 'e1').statuses.map(s => s.type)).toEqual(['melted']);
        const shadow = run(mkCombat(), 'shadow_strike', mkCtx({ role: 'Rogue', skills: ['rogue_shadowstrike'] }), [noCrit]).combat;
        expect(enemyOf(shadow, 'e1').statuses).toEqual([{ type: 'poison', damage: 8, duration: 3 }]);
    });

    test('a killing blow earns kill Momentum and applies no status', () => {
        const e = mkEnemy('e1', { hp: 5 });
        const { combat } = run(mkCombat({ momentum: 3 }, [e]), 'shadow_strike', mkCtx({ role: 'Rogue', skills: ['rogue_shadowstrike'] }), [noCrit]);
        expect(enemyOf(combat, 'e1').defeated).toBe(true);
        expect(enemyOf(combat, 'e1').statuses).toEqual([]);
        expect(combat.player.momentum).toBe(2);
    });
});

describe('mapped passives', () => {
    test('Berserker crit +1 Momentum on a kit hit', () => {
        const { combat, events } = run(mkCombat({ stance: 'Berserker', momentum: 3 }), 'power_strike', mkCtx(), [0.0]);
        expect(ev(events, 'momentum').map(m => m.source)).toEqual(['berserkerCrit']);
        expect(combat.player.momentum).toBe(1);
    });

    test('Energy Siphon +1 on the first basic attack per round only', () => {
        const ctx = mkCtx({ passives: { healMultiplier: 0, staggerMultiplier: 0, energySiphon: true } });
        const first = run(mkCombat({ momentum: 0 }), 'attack', ctx, [noCrit]);
        expect(first.combat.player.momentum).toBe(2);
        expect(ev(first.events, 'momentum').map(m => m.source)).toEqual(['hit', 'siphon']);
        const second = run(first.combat, 'attack', ctx, [noCrit]);
        expect(second.combat.player.momentum).toBe(3);
    });

    test('Target Lock stacks on non-crits, adds 0.20 crit per stack, resets on crit', () => {
        const ctx = mkCtx({ cybernetics: { targetLock: true } });
        const s1 = run(mkCombat({ stance: 'Berserker', momentum: 0 }), 'attack', ctx, [noCrit]).combat;
        expect(s1.player.targetLockStacks).toBe(1);
        const s2 = run(s1, 'attack', ctx, [noCrit]).combat;
        expect(s2.player.targetLockStacks).toBe(2);
        // chance is 0.1 + 0.4 = 0.5: 0.45 crits, resetting stacks
        const crit = run(s2, 'attack', ctx, [0.45]);
        expect(ev(crit.events, 'hit')[0].crit).toBe(true);
        expect(crit.combat.player.targetLockStacks).toBe(0);
        const noLock = run(s2, 'attack', mkCtx(), [0.45]);
        expect(ev(noLock.events, 'hit')[0].crit).toBe(false);
    });

    test('Target Lock does nothing outside Berserker', () => {
        const ctx = mkCtx({ cybernetics: { targetLock: true } });
        const { combat } = run(mkCombat({ stance: 'Neutral' }), 'attack', ctx, [noCrit]);
        expect(combat.player.targetLockStacks).toBe(0);
    });

    test('Neural Overdrive refunds 1 AP on rng < 0.2 after a kit action, never above max', () => {
        const ctx = mkCtx({ cybernetics: { neuralOverdrive: true } });
        const hit = run(mkCombat({ momentum: 3 }), 'power_strike', ctx, [noCrit, 0.1]);
        expect(hit.combat.player.ap).toBe(2);
        const miss = run(mkCombat({ momentum: 3 }), 'power_strike', ctx, [noCrit, 0.2]);
        expect(miss.combat.player.ap).toBe(1);
        const capped = run(mkCombat({ ap: 3, maxAp: 2 }), 'sunder', ctx, [0.0]);
        expect(capped.combat.player.ap).toBe(2);
        const refunded = run(mkCombat({ ap: 3, maxAp: 3 }), 'sunder', ctx, [0.0]);
        expect(refunded.combat.player.ap).toBe(3);
    });

    test('Neural Overdrive does not draw for basic actions', () => {
        const ctx = mkCtx({ cybernetics: { neuralOverdrive: true } });
        expect(() => run(mkCombat(), 'attack', ctx, [noCrit])).not.toThrow();
    });
});

describe('kit hits respect enemy evasion', () => {
    const evasive = (uid, extra = {}) => mkEnemy(uid, { evasion: { Physical: 0.9 }, ...extra });

    test('Power Strike misses on rng < 0.9 (no damage, stagger or consumption) and hits on 0.95', () => {
        const e = evasive('e1', { statuses: [{ type: 'exposed', duration: 2 }] });
        const miss = run(mkCombat({ momentum: 3 }, [e]), 'power_strike', mkCtx(), [0.5]);
        expect(ev(miss.events, 'miss')).toHaveLength(1);
        expect(ev(miss.events, 'hit')).toHaveLength(0);
        expect(enemyOf(miss.combat, 'e1')).toMatchObject({ hp: 200, breakCurrent: 200 });
        expect(enemyOf(miss.combat, 'e1').statuses.map(s => s.type)).toEqual(['exposed']);
        expect(miss.combat.player).toMatchObject({ ap: 1, momentum: 0 });
        const hit = run(mkCombat({ momentum: 3 }, [e]), 'power_strike', mkCtx(), [0.95, noCrit]);
        expect(enemyOf(hit.combat, 'e1').hp).toBe(170);
    });

    test('a miss applies no status and still lets Neural Overdrive roll last', () => {
        const e = evasive('e1');
        const ctx = mkCtx({ role: 'Rogue', skills: ['rogue_shadowstrike'], cybernetics: { neuralOverdrive: true } });
        const { combat } = run(mkCombat({ momentum: 3 }, [e]), 'shadow_strike', ctx, [0.5, 0.1]);
        expect(enemyOf(combat, 'e1').statuses).toEqual([]);
        expect(combat.player.ap).toBe(2);
    });

    test('a Plasma kit hit draws no evasion roll against Physical-only evasion', () => {
        const ctx = mkCtx({ role: 'Scientist', skills: ['sci_overload'] });
        const { events } = run(mkCombat({ momentum: 4 }, [evasive('e1')]), 'overload', ctx, [noCrit]);
        expect(ev(events, 'miss')).toHaveLength(0);
        expect(ev(events, 'hit')).toHaveLength(1);
    });

    test('Whirlwind rolls evasion per enemy', () => {
        const ctx = mkCtx({ skills: ['warrior_whirlwind'] });
        const enemies = [evasive('a'), evasive('b')];
        const { combat, events } = run(mkCombat({ momentum: 4 }, enemies), 'whirlwind', ctx, [0.5, 0.95, noCrit]);
        expect(ev(events, 'miss').map(m => m.target)).toEqual(['a']);
        expect(ev(events, 'hit').map(h => h.target)).toEqual(['b']);
        expect(enemyOf(combat, 'a').hp).toBe(200);
        expect(enemyOf(combat, 'b').hp).toBe(180);
    });
});
