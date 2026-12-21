/** @jest-environment node */
import {
    CombatActionError, getAvailableActions, applyAction, setTarget
} from '../../../systems/combat/actions.js';
import { sequenceRng } from '../../helpers/rng.js';
import { items } from '../../../data/items.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};

const mkEnemy = (uid, extra = {}) => ({
    uid, name: uid, role: 'brute', hp: 100, maxHp: 100, attack: 10, defense: 0,
    breakCurrent: 100, breakMax: 100, statuses: [], intent: null, charge: null,
    isBoss: false, defeated: false, surrendered: false, ...extra
});

const mkCombat = (playerExtra = {}, enemies = [mkEnemy('e1')], extra = {}) => ({
    encounterId: 't', round: 1, phase: 'player',
    player: {
        hp: 100, maxHp: 100, ap: 3, maxAp: 3, momentum: 0, maxMomentum: 5, stance: 'Neutral',
        statuses: [], targetUid: enemies[0].uid,
        roundFlags: { assist: false, readDefense: false, siphon: false, freeAction: false },
        ...playerExtra
    },
    companion: null, enemies, pendingChoice: null, flagsToSet: {}, outcome: null,
    script: { environment: [] }, usedEnvironment: [], ...extra
});

const mkCtx = (extra = {}) => ({
    role: 'Warrior', level: 1,
    player: { hp: 100, maxHp: 100, attack: 20, defense: 0, maxAp: 3, critChance: 0.1,
        critMultiplierBonus: 0, evasion: 0, damageReduction: 0, damageType: 'Physical' },
    passives: { healMultiplier: 0, staggerMultiplier: 0 },
    cybernetics: {}, environment: null, companion: null, inventory: {},
    data: { items }, ...extra
});

const ev = (events, type) => events.filter(e => e.type === type);
const enemyOf = (combat, uid) => combat.enemies.find(e => e.uid === uid);
const noCrit = 0.99;

describe('Attack', () => {
    test('1 AP, +1 Momentum on hit, 10 stagger', () => {
        const { combat, events } = applyAction(deepFreeze(mkCombat()), { id: 'attack' }, mkCtx(), sequenceRng([noCrit]));
        expect(combat.player.ap).toBe(2);
        expect(combat.player.momentum).toBe(1);
        expect(enemyOf(combat, 'e1').hp).toBe(80);
        expect(enemyOf(combat, 'e1').breakCurrent).toBe(90);
        expect(ev(events, 'hit')[0]).toMatchObject({ source: 'player', target: 'e1', amount: 20, crit: false });
        expect(ev(events, 'momentum')[0]).toMatchObject({ amount: 1, source: 'hit' });
    });

    test('2 AP in High Gravity', () => {
        const { combat } = applyAction(mkCombat(), { id: 'attack' }, mkCtx({ environment: 'High Gravity' }), sequenceRng([noCrit]));
        expect(combat.player.ap).toBe(1);
    });

    test('Berserker stance deals 20 stagger and a crit earns +1 Momentum', () => {
        const { combat, events } = applyAction(mkCombat({ stance: 'Berserker' }), { id: 'attack' }, mkCtx(), sequenceRng([0.0]));
        expect(enemyOf(combat, 'e1').breakCurrent).toBe(80);
        expect(ev(events, 'hit')[0]).toMatchObject({ amount: 40, crit: true });
        expect(combat.player.momentum).toBe(2);
        expect(ev(events, 'momentum').map(m => m.source)).toEqual(['hit', 'berserkerCrit']);
    });

    // Ported from specialization_tree.test.js (Staggering Force: 20 x 1.2 = 24).
    test('staggerMultiplier 0.2 raises Berserker stagger from 20 to 24', () => {
        const ctx = mkCtx({ passives: { healMultiplier: 0, staggerMultiplier: 0.2 } });
        const { combat } = applyAction(mkCombat({ stance: 'Berserker' }), { id: 'attack' }, ctx, sequenceRng([noCrit]));
        expect(enemyOf(combat, 'e1').breakCurrent).toBe(76);
    });

    test('breaking a charging enemy emits interrupt and grants +2 Momentum', () => {
        const e = mkEnemy('e1', { breakCurrent: 5, charge: { moveId: 'x', roundsLeft: 1 } });
        const { combat, events } = applyAction(mkCombat({}, [e]), { id: 'attack' }, mkCtx(), sequenceRng([noCrit]));
        expect(ev(events, 'break')).toHaveLength(1);
        expect(ev(events, 'interrupt')).toHaveLength(1);
        expect(enemyOf(combat, 'e1').charge).toBeNull();
        expect(combat.player.momentum).toBe(3);
    });

    test('Shadow stance: guaranteed crit (no crit draw), then back to Neutral', () => {
        const { combat, events } = applyAction(mkCombat({ stance: 'Shadow' }), { id: 'attack' }, mkCtx(), sequenceRng([]));
        expect(ev(events, 'hit')[0]).toMatchObject({ amount: 40, crit: true });
        expect(combat.player.stance).toBe('Neutral');
    });

    test('critMultiplierBonus raises the crit multiplier', () => {
        const ctx = mkCtx();
        ctx.player.critMultiplierBonus = 1;
        const { events } = applyAction(mkCombat({ stance: 'Shadow' }), { id: 'attack' }, ctx, sequenceRng([]));
        expect(ev(events, 'hit')[0].amount).toBe(60);
    });

    test('Disruption applies a random elemental status (floor(rng*4))', () => {
        const pick = (r) => applyAction(mkCombat({ stance: 'Disruption' }), { id: 'attack' }, mkCtx(), sequenceRng([noCrit, r]));
        const types = [0.0, 0.3, 0.6, 0.9].map(r => enemyOf(pick(r).combat, 'e1').statuses.map(s => s.type)[0]);
        expect(types).toEqual(['burning', 'frozen', 'electrified', 'melted']);
        const burning = enemyOf(pick(0.0).combat, 'e1').statuses[0];
        expect(burning).toMatchObject({ type: 'burning', damage: 8, duration: 3 });
    });

    test('weapon elements: Thermal burning, Cryo frozen, Corrosive melted at 50%', () => {
        const run = (damageType, r) => {
            const ctx = mkCtx();
            ctx.player.damageType = damageType;
            return enemyOf(applyAction(mkCombat(), { id: 'attack' }, ctx, sequenceRng([noCrit, r])).combat, 'e1').statuses.map(s => s.type);
        };
        expect(run('Thermal', 0.4)).toEqual(['burning']);
        expect(run('Thermal', 0.5)).toEqual([]);
        expect(run('Cryo', 0.4)).toEqual(['frozen']);
        expect(run('Corrosive', 0.4)).toEqual(['melted']);
        expect(run('Corrosive', 0.6)).toEqual([]);
    });

    test('Plasma: 30% electrified; Shock combo removes it and stuns on < 0.5', () => {
        const ctx = mkCtx();
        ctx.player.damageType = 'Plasma';
        const first = applyAction(mkCombat(), { id: 'attack' }, ctx, sequenceRng([noCrit, 0.2])).combat;
        expect(enemyOf(first, 'e1').statuses.map(s => s.type)).toEqual(['electrified']);
        const none = applyAction(mkCombat(), { id: 'attack' }, ctx, sequenceRng([noCrit, 0.3])).combat;
        expect(enemyOf(none, 'e1').statuses).toEqual([]);

        const elec = mkEnemy('e1', { statuses: [{ type: 'electrified', duration: 2 }] });
        const stun = applyAction(mkCombat({}, [elec]), { id: 'attack' }, ctx, sequenceRng([noCrit, 0.4])).combat;
        expect(enemyOf(stun, 'e1').statuses.map(s => s.type)).toEqual(['stunned']);
        const fail = applyAction(mkCombat({}, [elec]), { id: 'attack' }, ctx, sequenceRng([noCrit, 0.6])).combat;
        expect(enemyOf(fail, 'e1').statuses).toEqual([]);
    });

    test('Shock combo on a boss delays instead of stunning', () => {
        const ctx = mkCtx();
        ctx.player.damageType = 'Plasma';
        const boss = mkEnemy('e1', { isBoss: true, statuses: [{ type: 'electrified', duration: 2 }] });
        const c = applyAction(mkCombat({}, [boss]), { id: 'attack' }, ctx, sequenceRng([noCrit, 0.1])).combat;
        expect(enemyOf(c, 'e1').statuses.map(s => s.type)).toEqual(['delayed']);
    });

    test('Eldritch evasion: Physical misses on rng < 0.9, no Momentum, AP still spent', () => {
        const e = mkEnemy('e1', { evasion: { Physical: 0.9 } });
        const { combat, events } = applyAction(mkCombat({}, [e]), { id: 'attack' }, mkCtx(), sequenceRng([0.5]));
        expect(ev(events, 'miss')).toHaveLength(1);
        expect(enemyOf(combat, 'e1').hp).toBe(100);
        expect(combat.player.momentum).toBe(0);
        expect(combat.player.ap).toBe(2);
        const hit = applyAction(mkCombat({}, [e]), { id: 'attack' }, mkCtx(), sequenceRng([0.95, noCrit]));
        expect(enemyOf(hit.combat, 'e1').hp).toBe(80);
    });

    test('targetUid in the action overrides the current target', () => {
        const c = mkCombat({}, [mkEnemy('e1'), mkEnemy('e2')]);
        const { combat } = applyAction(c, { id: 'attack', targetUid: 'e2' }, mkCtx(), sequenceRng([noCrit]));
        expect(enemyOf(combat, 'e2').hp).toBe(80);
        expect(enemyOf(combat, 'e1').hp).toBe(100);
    });
});

test('evasion: null does not draw rng and never misses', () => {
    const e = mkEnemy('e1', { evasion: null });
    const { combat, events } = applyAction(mkCombat({}, [e]), { id: 'attack' }, mkCtx(), sequenceRng([noCrit]));
    expect(ev(events, 'miss')).toHaveLength(0);
    expect(enemyOf(combat, 'e1').hp).toBe(80);
});

describe('Block, Dodge, stances', () => {
    test('Block adds blocking; Dodge adds evade(1); costs 1 AP each', () => {
        const b = applyAction(mkCombat(), { id: 'block' }, mkCtx(), sequenceRng([])).combat;
        expect(b.player.statuses).toEqual([{ type: 'blocking', duration: 1 }]);
        expect(b.player.ap).toBe(2);
        const d = applyAction(mkCombat(), { id: 'dodge' }, mkCtx(), sequenceRng([])).combat;
        expect(d.player.statuses).toEqual([{ type: 'evade', charges: 1, duration: 1, source: 'dodge' }]);
    });

    test('Dodge costs 2 in High Gravity; Block still 1', () => {
        const ctx = mkCtx({ environment: 'High Gravity' });
        expect(applyAction(mkCombat(), { id: 'dodge' }, ctx, sequenceRng([])).combat.player.ap).toBe(1);
        expect(applyAction(mkCombat(), { id: 'block' }, ctx, sequenceRng([])).combat.player.ap).toBe(2);
    });

    test('Block and Dodge are unavailable in Shadow stance', () => {
        const c = mkCombat({ stance: 'Shadow' });
        for (const id of ['block', 'dodge']) {
            expect(() => applyAction(c, { id }, mkCtx(), sequenceRng([]))).toThrow(CombatActionError);
            const entry = getAvailableActions(c, mkCtx()).find(a => a.id === id);
            expect(entry).toMatchObject({ enabled: false, reason: 'Unavailable in Shadow stance' });
        }
    });

    test('stance costs 1 AP; same stance returns to Neutral', () => {
        const a = applyAction(mkCombat(), { id: 'stance:Vanguard' }, mkCtx(), sequenceRng([])).combat;
        expect(a.player.stance).toBe('Vanguard');
        expect(a.player.ap).toBe(2);
        const b = applyAction(a, { id: 'stance:Vanguard' }, mkCtx(), sequenceRng([])).combat;
        expect(b.player.stance).toBe('Neutral');
        expect(b.player.ap).toBe(1);
    });

    test('stance not belonging to the role throws', () => {
        expect(() => applyAction(mkCombat(), { id: 'stance:Shadow' }, mkCtx(), sequenceRng([]))).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat(), { id: 'stance:Bogus' }, mkCtx(), sequenceRng([]))).toThrow(CombatActionError);
    });

    test('Support Overclock clamps Momentum to the new max', () => {
        const ctx = mkCtx({ role: 'Scientist' });
        const { combat } = applyAction(mkCombat({ momentum: 5 }), { id: 'stance:Support Overclock' }, ctx, sequenceRng([]));
        expect(combat.player.momentum).toBe(4);
        expect(combat.player.maxMomentum).toBe(4);
        const back = applyAction(combat, { id: 'stance:Support Overclock' }, ctx, sequenceRng([])).combat;
        expect(back.player.stance).toBe('Neutral');
        expect(back.player.maxMomentum).toBe(5);
    });
});

describe('Items', () => {
    test('Skirmisher: first Item costs 0 AP, second costs 1', () => {
        const ctx = mkCtx({ inventory: { 'Energy Cell': 5 } });
        const c0 = mkCombat({ stance: 'Skirmisher', hp: 10 });
        const c1 = applyAction(c0, { id: 'item:Energy Cell' }, ctx, sequenceRng([])).combat;
        expect(c1.player.ap).toBe(3);
        expect(c1.player.roundFlags.freeAction).toBe(true);
        const c2 = applyAction(c1, { id: 'item:Energy Cell' }, ctx, sequenceRng([])).combat;
        expect(c2.player.ap).toBe(2);
    });

    test('heal item heals value x (1 + healMultiplier) and emits itemUsed', () => {
        const ctx = mkCtx({ inventory: { 'Energy Cell': 1 }, passives: { healMultiplier: 0.5, staggerMultiplier: 0 } });
        const { combat, events } = applyAction(mkCombat({ hp: 10 }), { id: 'item:Energy Cell' }, ctx, sequenceRng([]));
        expect(combat.player.hp).toBe(55);
        expect(combat.player.ap).toBe(2);
        expect(ev(events, 'itemUsed')).toEqual([{ type: 'itemUsed', item: 'Energy Cell' }]);
        expect(ev(events, 'heal')[0]).toMatchObject({ target: 'player', amount: 45 });
    });

    test('heal clamps at maxHp', () => {
        const ctx = mkCtx({ inventory: { 'Nano Stimpack': 1 } });
        const { combat } = applyAction(mkCombat({ hp: 90 }), { id: 'item:Nano Stimpack' }, ctx, sequenceRng([]));
        expect(combat.player.hp).toBe(100);
    });

    test('heal can target the companion; throws without one or when downed', () => {
        const ctx = mkCtx({ inventory: { 'Energy Cell': 1 } });
        const comp = { id: 'c', hp: 5, maxHp: 50, defense: 0, statuses: [], downed: false, intent: null, order: null };
        const { combat } = applyAction(mkCombat({}, [mkEnemy('e1')], { companion: comp }), { id: 'item:Energy Cell', ally: 'companion' }, ctx, sequenceRng([]));
        expect(combat.companion.hp).toBe(35);
        expect(() => applyAction(mkCombat(), { id: 'item:Energy Cell', ally: 'companion' }, ctx, sequenceRng([]))).toThrow(CombatActionError);
        const downed = { ...comp, hp: 0, downed: true };
        expect(() => applyAction(mkCombat({}, [mkEnemy('e1')], { companion: downed }), { id: 'item:Energy Cell', ally: 'companion' }, ctx, sequenceRng([]))).toThrow(CombatActionError);
    });

    test('Frag hits all living enemies for 30 + 50 stagger, ignoring defeated', () => {
        const ctx = mkCtx({ inventory: { 'Frag Grenade': 1 } });
        const c = mkCombat({}, [mkEnemy('e1'), mkEnemy('e2'), mkEnemy('e3', { hp: 0, defeated: true })]);
        const { combat, events } = applyAction(c, { id: 'item:Frag Grenade' }, ctx, sequenceRng([]));
        for (const uid of ['e1', 'e2']) {
            expect(enemyOf(combat, uid).hp).toBe(70);
            expect(enemyOf(combat, uid).breakCurrent).toBe(50);
        }
        expect(enemyOf(combat, 'e3').hp).toBe(0);
        expect(ev(events, 'hit')).toHaveLength(2);
        expect(combat.player.momentum).toBe(0);
    });

    test('EMP: 10 Plasma, 80 stagger, Electrified, stun on one enemy', () => {
        const ctx = mkCtx({ inventory: { 'EMP Grenade': 1 } });
        const e = mkEnemy('e1', { charge: { moveId: 'x', roundsLeft: 2 } });
        const { combat, events } = applyAction(mkCombat({}, [e, mkEnemy('e2')]), { id: 'item:EMP Grenade' }, ctx, sequenceRng([]));
        const hit = enemyOf(combat, 'e1');
        expect(hit.hp).toBe(90);
        expect(hit.breakCurrent).toBe(20);
        expect(hit.statuses.map(s => s.type)).toEqual(['electrified', 'stunned']);
        expect(hit.charge).toBeNull();
        expect(enemyOf(combat, 'e2').hp).toBe(100);
        expect(ev(events, 'interrupt')).toHaveLength(1);
    });

    test('EMP on a low-Break enemy: the Break stun is not duplicated by the EMP stun', () => {
        const ctx = mkCtx({ inventory: { 'EMP Grenade': 1 } });
        const e = mkEnemy('e1', { breakCurrent: 10 });
        const { combat, events } = applyAction(mkCombat({}, [e]), { id: 'item:EMP Grenade' }, ctx, sequenceRng([]));
        expect(ev(events, 'break')).toHaveLength(1);
        expect(ev(events, 'status').filter(s => s.status === 'stunned')).toHaveLength(0);
        expect(enemyOf(combat, 'e1').statuses.filter(s => s.type === 'stunned')).toHaveLength(1);
    });

    test('EMP delays a boss instead of stunning', () => {
        const ctx = mkCtx({ inventory: { 'EMP Grenade': 1 } });
        const { combat } = applyAction(mkCombat({}, [mkEnemy('e1', { isBoss: true })]), { id: 'item:EMP Grenade' }, ctx, sequenceRng([]));
        expect(enemyOf(combat, 'e1').statuses.map(s => s.type)).toEqual(['electrified', 'delayed']);
    });

    test('item not in inventory (or count 0) and unknown item throw', () => {
        expect(() => applyAction(mkCombat(), { id: 'item:Energy Cell' }, mkCtx(), sequenceRng([]))).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat(), { id: 'item:Energy Cell' }, mkCtx({ inventory: { 'Energy Cell': 0 } }), sequenceRng([]))).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat(), { id: 'item:Nope' }, mkCtx({ inventory: { Nope: 1 } }), sequenceRng([]))).toThrow(CombatActionError);
    });
});

describe('Kills', () => {
    test('kill sets defeated, +2 Momentum on top of the hit', () => {
        const e = mkEnemy('e1', { hp: 10 });
        const { combat, events } = applyAction(mkCombat({}, [e, mkEnemy('e2')]), { id: 'attack' }, mkCtx(), sequenceRng([noCrit]));
        const dead = enemyOf(combat, 'e1');
        expect(dead).toMatchObject({ hp: 0, defeated: true });
        expect(ev(events, 'defeated')[0]).toMatchObject({ uid: 'e1' });
        expect(combat.player.momentum).toBe(3);
        expect(combat.player.targetUid).toBe('e2');
    });

    test('Magma onDeath damages the player and burns; halved when blocking', () => {
        const onDeath = { damage: 15, target: 'player', applyStatus: { type: 'burn', damage: 8, duration: 2 } };
        const e = mkEnemy('e1', { hp: 10, onDeath });
        const plain = applyAction(mkCombat({}, [e]), { id: 'attack' }, mkCtx(), sequenceRng([noCrit])).combat;
        expect(plain.player.hp).toBe(85);
        expect(plain.player.statuses).toEqual([{ type: 'burn', damage: 8, duration: 2 }]);
        const blocked = applyAction(mkCombat({ statuses: [{ type: 'blocking', duration: 1 }] }, [e]), { id: 'attack' }, mkCtx(), sequenceRng([noCrit])).combat;
        expect(blocked.player.hp).toBe(93);
    });

    test('onDeath can bring the player to 0 HP without going negative', () => {
        const e = mkEnemy('e1', { hp: 10, onDeath: { damage: 15, target: 'player' } });
        const c = applyAction(mkCombat({ hp: 5 }, [e]), { id: 'attack' }, mkCtx(), sequenceRng([noCrit])).combat;
        expect(c.player.hp).toBe(0);
    });

    test('Frag kills each low enemy and awards Momentum per kill', () => {
        const ctx = mkCtx({ inventory: { 'Frag Grenade': 1 } });
        const c = mkCombat({}, [mkEnemy('e1', { hp: 20 }), mkEnemy('e2', { hp: 20 })]);
        const { combat } = applyAction(c, { id: 'item:Frag Grenade' }, ctx, sequenceRng([]));
        expect(combat.enemies.every(e => e.defeated)).toBe(true);
        expect(combat.player.momentum).toBe(4);
    });
});

describe('Validation', () => {
    const r = sequenceRng([]);
    test('invalid actions throw CombatActionError', () => {
        expect(() => applyAction(mkCombat({ ap: 0 }), { id: 'block' }, mkCtx(), r)).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat({ ap: 1 }), { id: 'attack' }, mkCtx({ environment: 'High Gravity' }), r)).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat({}, [mkEnemy('e1', { defeated: true, hp: 0 })]), { id: 'attack' }, mkCtx(), r)).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat({}, [mkEnemy('e1', { surrendered: true })]), { id: 'attack' }, mkCtx(), r)).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat(), { id: 'attack', targetUid: 'zzz' }, mkCtx(), r)).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat(), { id: 'bogus' }, mkCtx(), r)).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat({}, [mkEnemy('e1')], { pendingChoice: { kind: 'surrender' } }), { id: 'block' }, mkCtx(), r)).toThrow(CombatActionError);
        expect(() => applyAction(mkCombat({}, [mkEnemy('e1')], { phase: 'enemy' }), { id: 'block' }, mkCtx(), r)).toThrow(CombatActionError);
    });

    test('order ids throw CombatActionError when there is no companion', () => {
        expect(() => applyAction(mkCombat(), { id: 'order:x' }, mkCtx(), r)).toThrow(CombatActionError);
    });

    test('getAvailableActions is empty while a pendingChoice is open or phase is not player', () => {
        expect(getAvailableActions(mkCombat({}, [mkEnemy('e1')], { pendingChoice: { kind: 'surrender' } }), mkCtx())).toEqual([]);
        expect(getAvailableActions(mkCombat({}, [mkEnemy('e1')], { phase: 'enemy' }), mkCtx())).toEqual([]);
    });

    test('getAvailableActions lists basics, role stances and held combat items with costs', () => {
        const ctx = mkCtx({ inventory: { 'Energy Cell': 2, 'Frag Grenade': 0 }, environment: 'High Gravity' });
        const list = getAvailableActions(mkCombat({ ap: 1 }), ctx);
        expect(list.map(a => a.id)).toEqual(['attack', 'block', 'dodge', 'sunder', 'power_strike', 'stance:Vanguard', 'stance:Berserker', 'item:Energy Cell']);
        expect(list.find(a => a.id === 'attack')).toMatchObject({ ap: 2, enabled: false, reason: 'Not enough AP' });
        expect(list.find(a => a.id === 'block')).toMatchObject({ ap: 1, enabled: true });
        expect(list.every(a => 'label' in a && 'icon' in a && 'momentum' in a && 'target' in a)).toBe(true);
    });

    test('Skirmisher item shows 0 AP until the free action is used', () => {
        const ctx = mkCtx({ inventory: { 'Energy Cell': 1 } });
        const list = getAvailableActions(mkCombat({ ap: 0, stance: 'Skirmisher' }), ctx);
        expect(list.find(a => a.id === 'item:Energy Cell')).toMatchObject({ ap: 0, enabled: true });
    });

    test('setTarget sets a living enemy and rejects defeated or unknown', () => {
        const c = deepFreeze(mkCombat({}, [mkEnemy('e1'), mkEnemy('e2'), mkEnemy('e3', { defeated: true, hp: 0 })]));
        expect(setTarget(c, 'e2').player.targetUid).toBe('e2');
        expect(() => setTarget(c, 'e3')).toThrow(CombatActionError);
        expect(() => setTarget(c, 'nope')).toThrow(CombatActionError);
    });

    test('does not mutate input combat', () => {
        const c = deepFreeze(mkCombat({}, [mkEnemy('e1', { hp: 10, onDeath: { damage: 5, target: 'player' } })]));
        const ctx = deepFreeze(mkCtx({ inventory: { 'Energy Cell': 1 } }));
        expect(() => applyAction(c, { id: 'attack' }, ctx, sequenceRng([noCrit]))).not.toThrow();
        expect(() => applyAction(c, { id: 'item:Energy Cell' }, ctx, sequenceRng([]))).not.toThrow();
    });
});
