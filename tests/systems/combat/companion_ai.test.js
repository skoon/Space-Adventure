/** @jest-environment node */
import {
    createCompanionUnit, chooseCompanionIntent, applyCompanionTurn, companionOrderOptions, damageCompanion
} from '../../../systems/combat/companion-ai.js';
import { applyAction, getAvailableActions, CombatActionError } from '../../../systems/combat/actions.js';
import { COMPANIONS } from '../../../data/companions.js';
import { sequenceRng } from '../../helpers/rng.js';
import { items } from '../../../data/items.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};
const ev = (events, type) => events.filter(e => e.type === type);
const enemyOf = (combat, uid) => combat.enemies.find(e => e.uid === uid);

const VALUES = { vance: 5, lyra: 25, apex: 20 };
const mkCompCtx = (id, level = 1) => ({
    id, name: COMPANIONS[id].name, level, abilityValue: VALUES[id], combat: COMPANIONS[id].combat
});

const mkEnemy = (uid, extra = {}) => ({
    uid, name: uid, role: 'brute', hp: 100, maxHp: 100, attack: 10, defense: 0,
    breakCurrent: 100, breakMax: 100, statuses: [], intent: null, charge: null,
    isBoss: false, defeated: false, surrendered: false, ...extra
});

const mkCtx = (id = 'vance', extra = {}) => ({
    role: 'Warrior', level: 1,
    player: { hp: 100, maxHp: 100, attack: 20, defense: 0, maxAp: 3, critChance: 0.1,
        critMultiplierBonus: 0, evasion: 0, damageReduction: 0, damageType: 'Physical' },
    passives: { healMultiplier: 0, staggerMultiplier: 0 },
    cybernetics: {}, environment: null, inventory: {}, data: { items },
    companion: id ? mkCompCtx(id) : null, ...extra
});

const mkCombat = (ctx, { enemies = [mkEnemy('e1'), mkEnemy('e2')], player = {}, companion = {} } = {}) => ({
    encounterId: 't', round: 1, phase: 'player',
    player: {
        hp: 100, maxHp: 100, ap: 3, maxAp: 3, momentum: 0, maxMomentum: 5, stance: 'Neutral',
        statuses: [], targetUid: enemies[0].uid,
        roundFlags: { assist: false, readDefense: false, siphon: false, freeAction: false }, ...player
    },
    companion: ctx.companion ? { ...createCompanionUnit(ctx), ...companion } : null,
    enemies, pendingChoice: null, flagsToSet: {}, outcome: null,
    script: { environment: [] }, usedEnvironment: []
});

const aimAtPlayer = (damage, kind = 'attack') => ({
    moveId: 'm', kind, target: { side: 'player' }, label: 'x', preview: { damage }
});

describe('createCompanionUnit', () => {
    test('returns null with no companion', () => {
        expect(createCompanionUnit(mkCtx(null))).toBeNull();
    });

    test('builds a full-HP unit from the combat block at its level', () => {
        const ctx = { ...mkCtx('lyra'), companion: mkCompCtx('lyra', 3) };
        expect(createCompanionUnit(ctx)).toEqual({
            id: 'lyra', name: 'Dr. Lyra', level: 3, hp: 85, maxHp: 85, defense: 5, attack: 11, abilityValue: 25,
            behavior: 'medic', abilities: ['heal', 'cleanse', 'strike'], statuses: [], downed: false,
            intent: null, order: null
        });
    });

    test('throws on a level outside 1-3 or a missing combat block', () => {
        expect(() => createCompanionUnit({ companion: { ...mkCompCtx('vance'), level: 4 } })).toThrow();
        expect(() => createCompanionUnit({ companion: { ...mkCompCtx('vance'), level: 0 } })).toThrow();
        expect(() => createCompanionUnit({ companion: { ...mkCompCtx('vance'), combat: undefined } })).toThrow();
    });
});

describe('guard (Vance)', () => {
    test('taunts the first enemy whose intent is a heavy aimed at the player', () => {
        const ctx = mkCtx('vance');
        const enemies = [mkEnemy('e1', { intent: aimAtPlayer(5) }), mkEnemy('e2', { intent: aimAtPlayer(5, 'heavy') })];
        const intent = chooseCompanionIntent(mkCombat(ctx, { enemies }), ctx);
        expect(intent).toMatchObject({ moveId: 'taunt', target: { side: 'enemy', uid: 'e2' }, label: 'Taunt e2' });
    });

    test('taunts an enemy whose damage is at least 25% of the player HP', () => {
        const ctx = mkCtx('vance');
        const enemies = [mkEnemy('e1', { intent: aimAtPlayer(24) }), mkEnemy('e2', { intent: aimAtPlayer(25) })];
        const intent = chooseCompanionIntent(mkCombat(ctx, { enemies }), ctx);
        expect(intent.target).toEqual({ side: 'enemy', uid: 'e2' });
    });

    test('ignores intents aimed at the companion and defeated enemies', () => {
        const ctx = mkCtx('vance');
        const enemies = [
            mkEnemy('e1', { intent: { ...aimAtPlayer(90), target: { side: 'companion' } } }),
            mkEnemy('e2', { intent: aimAtPlayer(90), defeated: true }),
            mkEnemy('e3')
        ];
        expect(chooseCompanionIntent(mkCombat(ctx, { enemies }), ctx).moveId).toBe('shield');
    });

    test('shields the player when there is no threat and no defenseBoost', () => {
        const ctx = mkCtx('vance');
        const intent = chooseCompanionIntent(mkCombat(ctx), ctx);
        expect(intent).toMatchObject({ moveId: 'shield', target: { side: 'player' }, label: 'Shield you +5 DEF' });
    });

    test('strikes the player target once the player is shielded', () => {
        const ctx = mkCtx('vance');
        const combat = mkCombat(ctx, { player: { statuses: [{ type: 'defenseBoost', value: 5, duration: 2 }], targetUid: 'e2' } });
        const intent = chooseCompanionIntent(combat, ctx);
        expect(intent).toMatchObject({ moveId: 'strike', target: { side: 'enemy', uid: 'e2' }, label: 'Strike e2', preview: { damage: 10 } });
    });

    test('strike falls back to the first living enemy when the target is gone', () => {
        const ctx = mkCtx('vance');
        const enemies = [mkEnemy('e1', { defeated: true }), mkEnemy('e2')];
        const combat = mkCombat(ctx, { enemies, player: { statuses: [{ type: 'defenseBoost', value: 5, duration: 2 }] } });
        expect(chooseCompanionIntent(combat, ctx).target.uid).toBe('e2');
    });

    test('taunt redirects the enemy intent to the companion on its turn', () => {
        const ctx = mkCtx('vance');
        const enemies = [mkEnemy('e1', { intent: aimAtPlayer(60, 'heavy') })];
        const combat = mkCombat(ctx, { enemies });
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        const { combat: next, events } = applyCompanionTurn(deepFreeze(withIntent), deepFreeze(ctx), sequenceRng([]));
        expect(enemyOf(next, 'e1').intent.target).toEqual({ side: 'companion' });
        expect(enemyOf(next, 'e1').intent.taunted).toBe(true);
        expect(enemyOf(next, 'e1').intent.preview).toEqual({ damage: 60 });
        expect(ev(events, 'intent')).toEqual([{ type: 'intent', uid: 'e1', target: { side: 'companion' } }]);
    });

    test('shield gives the player defenseBoost = abilityValue for 2 rounds', () => {
        const ctx = mkCtx('vance');
        const combat = mkCombat(ctx);
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        const { combat: next, events } = applyCompanionTurn(withIntent, ctx, sequenceRng([]));
        expect(next.player.statuses).toEqual([{ type: 'defenseBoost', value: 5, duration: 2 }]);
        expect(ev(events, 'status')[0]).toMatchObject({ uid: 'player', status: 'defenseBoost', kind: 'applied' });
    });
});

describe('medic (Lyra)', () => {
    const lyraCombat = (extra = {}) => {
        const ctx = mkCtx('lyra');
        return { ctx, combat: mkCombat(ctx, extra) };
    };

    test('heals the lowest-HP ally below 60%', () => {
        const { ctx, combat } = lyraCombat({ player: { hp: 59 }, companion: { hp: 30 } });
        // companion 30/55 = 54.5% is lower than the player's 59%
        expect(chooseCompanionIntent(combat, ctx)).toMatchObject({
            moveId: 'heal', target: { side: 'companion' }, label: 'Heal self +25', preview: { heal: 25 }
        });
    });

    test('heals the player when the player is the lowest ally', () => {
        const { ctx, combat } = lyraCombat({ player: { hp: 40 } });
        expect(chooseCompanionIntent(combat, ctx)).toMatchObject({ moveId: 'heal', target: { side: 'player' }, label: 'Heal you +25' });
    });

    test('does not heal at exactly 60%', () => {
        const { ctx, combat } = lyraCombat({ player: { hp: 60 } });
        expect(chooseCompanionIntent(combat, ctx).moveId).toBe('strike');
    });

    test('heal is flat abilityValue, clamped at maxHp, with no healMultiplier', () => {
        const ctx = { ...mkCtx('lyra'), passives: { healMultiplier: 1, staggerMultiplier: 0 } };
        const combat = mkCombat(ctx, { player: { hp: 20, maxHp: 40 } });
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        const { combat: next, events } = applyCompanionTurn(deepFreeze(withIntent), ctx, sequenceRng([]));
        expect(next.player.hp).toBe(40);
        expect(ev(events, 'heal')).toEqual([{ type: 'heal', source: 'companion', target: 'player', amount: 20 }]);
    });

    test('cleanses the first ally with a cleansable status, player first', () => {
        const { ctx, combat } = lyraCombat({
            player: { statuses: [{ type: 'poison', damage: 3, duration: 2 }, { type: 'defenseBoost', value: 5, duration: 1 }] },
            companion: { statuses: [{ type: 'burn', damage: 3, duration: 2 }] }
        });
        const intent = chooseCompanionIntent(combat, ctx);
        expect(intent).toMatchObject({ moveId: 'cleanse', target: { side: 'player' }, label: 'Cleanse you' });
        const withIntent = { ...combat, companion: { ...combat.companion, intent } };
        const { combat: next, events } = applyCompanionTurn(withIntent, ctx, sequenceRng([]));
        expect(next.player.statuses).toEqual([{ type: 'defenseBoost', value: 5, duration: 1 }]);
        expect(next.companion.statuses).toHaveLength(1);
        expect(ev(events, 'status')[0]).toMatchObject({ uid: 'player', status: 'poison', kind: 'expired' });
    });

    test('cleanses herself when only she is afflicted', () => {
        const { ctx, combat } = lyraCombat({ companion: { statuses: [{ type: 'frozen', duration: 2 }] } });
        expect(chooseCompanionIntent(combat, ctx).target).toEqual({ side: 'companion' });
    });

    test('otherwise strikes', () => {
        const { ctx, combat } = lyraCombat();
        expect(chooseCompanionIntent(combat, ctx)).toMatchObject({ moveId: 'strike', preview: { damage: 7 } });
    });

    test('Nanite Shielding: heal on the player adds defenseBoost +6 for 2 rounds', () => {
        const ctx = mkCtx('lyra', { cybernetics: { naniteShielding: true } });
        const combat = mkCombat(ctx, { player: { hp: 30 } });
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        const { combat: next } = applyCompanionTurn(withIntent, ctx, sequenceRng([]));
        expect(next.player.hp).toBe(55);
        expect(next.player.statuses).toContainEqual({ type: 'defenseBoost', value: 6, duration: 2 });
    });

    test('no Nanite Shielding when healing herself or without the cybernetic', () => {
        const ctx = mkCtx('lyra', { cybernetics: { naniteShielding: true } });
        const combat = mkCombat(ctx, { companion: { hp: 10 } });
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        expect(applyCompanionTurn(withIntent, ctx, sequenceRng([])).combat.player.statuses).toEqual([]);

        const plain = mkCtx('lyra');
        const c2 = mkCombat(plain, { player: { hp: 30 } });
        const w2 = { ...c2, companion: { ...c2.companion, intent: chooseCompanionIntent(c2, plain) } };
        expect(applyCompanionTurn(w2, plain, sequenceRng([])).combat.player.statuses).toEqual([]);
    });
});

describe('striker (Apex) and strike', () => {
    test('precision_shot targets the first support enemy', () => {
        const ctx = mkCtx('apex');
        const enemies = [mkEnemy('e1', { hp: 5 }), mkEnemy('e2', { role: 'support' }), mkEnemy('e3', { role: 'support', hp: 1 })];
        const intent = chooseCompanionIntent(mkCombat(ctx, { enemies }), ctx);
        expect(intent).toMatchObject({ moveId: 'precision_shot', target: { side: 'enemy', uid: 'e2' }, preview: { damage: 20 } });
    });

    test('precision_shot targets the lowest-HP enemy when there is no support', () => {
        const ctx = mkCtx('apex');
        const enemies = [mkEnemy('e1', { hp: 50 }), mkEnemy('e2', { hp: 20 }), mkEnemy('e3', { hp: 20, defeated: true })];
        expect(chooseCompanionIntent(mkCombat(ctx, { enemies }), ctx).target.uid).toBe('e2');
    });

    test('precision_shot deals flat damage ignoring defense, plus 15 stagger', () => {
        const ctx = mkCtx('apex');
        const enemies = [mkEnemy('e1', { defense: 50, evasion: { Physical: 0.2 } })];
        const combat = mkCombat(ctx, { enemies });
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        const { combat: next, events } = applyCompanionTurn(deepFreeze(withIntent), deepFreeze(ctx), sequenceRng([0.9]));
        expect(enemyOf(next, 'e1').hp).toBe(80);
        expect(enemyOf(next, 'e1').breakCurrent).toBe(85);
        expect(ev(events, 'hit')[0]).toMatchObject({ source: 'companion', target: 'e1', amount: 20 });
    });

    test('strike deals max(1, attack - defense) and 10 stagger', () => {
        const ctx = mkCtx('apex');
        const enemies = [mkEnemy('e1', { defense: 100, role: 'support' })];
        const combat = mkCombat(ctx, { enemies });
        const intent = { moveId: 'strike', kind: 'attack', target: { side: 'enemy', uid: 'e1' }, label: 'Strike e1', preview: { damage: 1 } };
        const { combat: next } = applyCompanionTurn({ ...combat, companion: { ...combat.companion, intent } }, ctx, sequenceRng([]));
        expect(enemyOf(next, 'e1').hp).toBe(99);
        expect(enemyOf(next, 'e1').breakCurrent).toBe(90);
    });

    test('a Physical evasion roll can miss, and a miss deals nothing and earns no assist', () => {
        const ctx = mkCtx('apex');
        const enemies = [mkEnemy('e1', { evasion: { Physical: 0.5 } })];
        const combat = mkCombat(ctx, { enemies });
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        const { combat: next, events } = applyCompanionTurn(withIntent, ctx, sequenceRng([0.1]));
        expect(enemyOf(next, 'e1').hp).toBe(100);
        expect(ev(events, 'miss')).toEqual([{ type: 'miss', source: 'companion', target: 'e1' }]);
        expect(next.player.momentum).toBe(0);
    });
});

describe('Momentum and kills', () => {
    const apexTurn = (enemies, player = {}) => {
        const ctx = mkCtx('apex');
        const combat = mkCombat(ctx, { enemies, player });
        const withIntent = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, ctx) } };
        return applyCompanionTurn(deepFreeze(withIntent), ctx, sequenceRng([]));
    };

    test('assist Momentum when the companion damages the player target', () => {
        const { combat, events } = apexTurn([mkEnemy('e1')]);
        expect(combat.player.momentum).toBe(1);
        expect(combat.player.roundFlags.assist).toBe(true);
        expect(ev(events, 'momentum')).toEqual([{ type: 'momentum', amount: 1, source: 'assist' }]);
    });

    test('assist is once per round', () => {
        const { combat } = apexTurn([mkEnemy('e1')], { roundFlags: { assist: true, readDefense: false, siphon: false, freeAction: false } });
        expect(combat.player.momentum).toBe(0);
    });

    test('no assist when the damaged enemy is not the player target', () => {
        const { combat } = apexTurn([mkEnemy('e1'), mkEnemy('e2', { hp: 10 })]);
        expect(combat.player.momentum).toBe(0);
    });

    test('a companion kill defeats the enemy and runs onDeath but earns no kill Momentum', () => {
        const { combat, events } = apexTurn([
            mkEnemy('e1', { hp: 10, onDeath: { damage: 12 } }), mkEnemy('e2')
        ]);
        expect(enemyOf(combat, 'e1')).toMatchObject({ hp: 0, defeated: true });
        expect(ev(events, 'defeated')).toEqual([{ type: 'defeated', uid: 'e1', name: 'e1' }]);
        expect(combat.player.hp).toBe(88);
        expect(combat.player.targetUid).toBe('e2');
        expect(ev(events, 'momentum').map(m => m.source)).toEqual(['assist']);
        expect(combat.player.momentum).toBe(1);
    });

    test('breaking a charging enemy emits interrupt and awards interrupt Momentum', () => {
        const { combat, events } = apexTurn([mkEnemy('e1', { breakCurrent: 10, charge: { moveId: 'x', roundsLeft: 1 } })]);
        expect(ev(events, 'break')).toHaveLength(1);
        expect(ev(events, 'interrupt')).toEqual([{ type: 'interrupt', uid: 'e1' }]);
        expect(enemyOf(combat, 'e1').charge).toBeNull();
        expect(combat.player.momentum).toBe(3);
    });
});

describe('orders', () => {
    test('companionOrderOptions lists one option per ability with its target kind', () => {
        const ctx = mkCtx('vance');
        expect(companionOrderOptions(mkCombat(ctx), ctx)).toEqual([
            { id: 'order:taunt', label: 'Taunt', target: 'enemy' },
            { id: 'order:shield', label: 'Shield', target: 'ally' },
            { id: 'order:strike', label: 'Strike', target: 'enemy' }
        ]);
        const lyra = mkCtx('lyra');
        expect(companionOrderOptions(mkCombat(lyra), lyra).map(o => [o.id, o.target])).toEqual([
            ['order:heal', 'ally'], ['order:cleanse', 'ally'], ['order:strike', 'enemy']
        ]);
        const apex = mkCtx('apex');
        expect(companionOrderOptions(mkCombat(apex), apex).map(o => o.id)).toEqual(['order:precision_shot', 'order:strike']);
    });

    test('no companion or a downed one: no order options', () => {
        const none = mkCtx(null);
        expect(companionOrderOptions(mkCombat(none), none)).toEqual([]);
        const ctx = mkCtx('vance');
        expect(companionOrderOptions(mkCombat(ctx, { companion: { downed: true } }), ctx)).toEqual([]);
    });

    test('order costs 1 AP, sets order and intent; the order overrides the next action, then clears', () => {
        const ctx = mkCtx('lyra');
        const combat = deepFreeze(mkCombat(ctx, { player: { hp: 30 } }));
        const { combat: ordered, events } = applyAction(combat, { id: 'order:strike', targetUid: 'e2' }, ctx, sequenceRng([]));
        expect(events).toEqual([]);
        expect(ordered.player.ap).toBe(2);
        expect(ordered.companion.order).toEqual({ abilityId: 'strike', target: { side: 'enemy', uid: 'e2' } });
        expect(ordered.companion.intent).toMatchObject({ moveId: 'strike', target: { side: 'enemy', uid: 'e2' } });
        expect(chooseCompanionIntent(ordered, ctx)).toEqual(ordered.companion.intent);

        const { combat: after } = applyCompanionTurn(deepFreeze(ordered), ctx, sequenceRng([]));
        expect(enemyOf(after, 'e2').hp).toBe(93);
        expect(after.player.hp).toBe(30);
        expect(after.companion.order).toBeNull();
        expect(chooseCompanionIntent(after, ctx).moveId).toBe('heal');
    });

    test('ally orders: heal the companion, shield defaults to the player', () => {
        const ctx = mkCtx('lyra');
        const combat = mkCombat(ctx, { companion: { hp: 50 } });
        const { combat: ordered } = applyAction(combat, { id: 'order:heal', ally: 'companion' }, ctx, sequenceRng([]));
        expect(ordered.companion.order.target).toEqual({ side: 'companion' });
        const { combat: after } = applyCompanionTurn(ordered, ctx, sequenceRng([]));
        expect(after.companion.hp).toBe(55);

        const vance = mkCtx('vance');
        const { combat: o2 } = applyAction(mkCombat(vance), { id: 'order:shield' }, vance, sequenceRng([]));
        expect(o2.companion.order.target).toEqual({ side: 'player' });
    });

    test('order is free once under the Skirmisher free action', () => {
        const ctx = mkCtx('vance');
        const combat = mkCombat(ctx, { player: { stance: 'Skirmisher' } });
        const { combat: first } = applyAction(combat, { id: 'order:strike', targetUid: 'e1' }, ctx, sequenceRng([]));
        expect(first.player.ap).toBe(3);
        expect(first.player.roundFlags.freeAction).toBe(true);
        const { combat: second } = applyAction(first, { id: 'order:strike', targetUid: 'e1' }, ctx, sequenceRng([]));
        expect(second.player.ap).toBe(2);
    });

    test('invalid orders throw CombatActionError and leave AP alone', () => {
        const ctx = mkCtx('vance');
        const combat = mkCombat(ctx);
        const bad = (c, action, context = ctx) => expect(() => applyAction(c, action, context, sequenceRng([]))).toThrow(CombatActionError);
        bad(combat, { id: 'order:heal' });
        bad(combat, { id: 'order:strike', targetUid: 'nope' });
        bad(mkCombat(ctx, { enemies: [mkEnemy('e1', { defeated: true }), mkEnemy('e2')] }), { id: 'order:strike', targetUid: 'e1' });
        bad(mkCombat(ctx, { companion: { downed: true } }), { id: 'order:strike', targetUid: 'e1' });
        const none = mkCtx(null);
        bad(mkCombat(none), { id: 'order:strike', targetUid: 'e1' }, none);
    });

    test('order shows up in getAvailableActions, disabled without AP', () => {
        const ctx = mkCtx('vance');
        const list = getAvailableActions(mkCombat(ctx, { player: { ap: 0 } }), ctx).filter(a => a.id.startsWith('order:'));
        expect(list.map(a => a.id)).toEqual(['order:taunt', 'order:shield', 'order:strike']);
        expect(list.every(a => a.enabled === false && a.reason === 'Not enough AP' && a.ap === 1)).toBe(true);
        const live = getAvailableActions(mkCombat(ctx), ctx).find(a => a.id === 'order:strike');
        expect(live).toMatchObject({ enabled: true, target: 'enemy' });
    });

    test('no order entries without a companion', () => {
        const ctx = mkCtx(null);
        expect(getAvailableActions(mkCombat(ctx), ctx).some(a => a.id.startsWith('order:'))).toBe(false);
    });
});

describe('turn rules', () => {
    test('recomputes when the intent target is no longer valid', () => {
        const ctx = mkCtx('apex');
        const combat = mkCombat(ctx, { enemies: [mkEnemy('e1', { defeated: true }), mkEnemy('e2')] });
        const stale = { moveId: 'precision_shot', kind: 'attack', target: { side: 'enemy', uid: 'e1' }, label: 'x', preview: { damage: 20 } };
        const { combat: next, events } = applyCompanionTurn({ ...combat, companion: { ...combat.companion, intent: stale } }, ctx, sequenceRng([]));
        expect(enemyOf(next, 'e2').hp).toBe(80);
        expect(ev(events, 'hit')[0].target).toBe('e2');
    });

    test('a companion without an intent chooses one', () => {
        const ctx = mkCtx('apex');
        const { combat } = applyCompanionTurn(mkCombat(ctx), ctx, sequenceRng([]));
        expect(enemyOf(combat, 'e1').hp).toBe(80);
    });

    test('absent or downed companion: no-op', () => {
        const none = mkCtx(null);
        expect(applyCompanionTurn(mkCombat(none), none, sequenceRng([])).events).toEqual([]);
        const ctx = mkCtx('apex');
        const downed = mkCombat(ctx, { companion: { downed: true } });
        const result = applyCompanionTurn(downed, ctx, sequenceRng([]));
        expect(result.events).toEqual([]);
        expect(result.combat).toEqual(downed);
    });

    test('chooseCompanionIntent returns null for a downed companion', () => {
        const ctx = mkCtx('apex');
        expect(chooseCompanionIntent(mkCombat(ctx, { companion: { downed: true } }), ctx)).toBeNull();
    });
});

describe('downed', () => {
    test('damageCompanion lowers HP without downing above 0', () => {
        const ctx = mkCtx('vance');
        const { combat, events } = damageCompanion(deepFreeze(mkCombat(ctx)), 30);
        expect(combat.companion.hp).toBe(40);
        expect(combat.companion.downed).toBe(false);
        expect(events).toEqual([]);
    });

    test('0 HP: downed, intent and order cleared, companionDowned once, no further turns', () => {
        const ctx = mkCtx('vance');
        const base = mkCombat(ctx);
        const armed = { ...base, companion: { ...base.companion, intent: chooseCompanionIntent(base, ctx), order: { abilityId: 'strike', target: { side: 'enemy', uid: 'e1' } } } };
        const { combat, events } = damageCompanion(deepFreeze(armed), 500);
        expect(combat.companion).toMatchObject({ hp: 0, downed: true, intent: null, order: null });
        expect(ev(events, 'companionDowned')).toEqual([{ type: 'companionDowned' }]);

        const again = damageCompanion(combat, 10);
        expect(again.events).toEqual([]);
        expect(again.combat.companion.hp).toBe(0);

        expect(applyCompanionTurn(combat, ctx, sequenceRng([])).events).toEqual([]);
    });

    test('damageCompanion with no companion throws', () => {
        const none = mkCtx(null);
        expect(() => damageCompanion(mkCombat(none), 5)).toThrow();
    });
});

describe('data', () => {
    test('every companion has a combat block with 3 levels of stats and valid abilities', () => {
        Object.values(COMPANIONS).forEach(c => {
            ['hp', 'defense', 'attack'].forEach(k => expect(c.combat[k]).toHaveLength(3));
            expect(['guard', 'medic', 'striker']).toContain(c.combat.behavior);
            expect(c.combat.abilities.length).toBeGreaterThan(0);
        });
    });
});
