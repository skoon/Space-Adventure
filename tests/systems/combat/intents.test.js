/** @jest-environment node */
import {
    MOVE_KINDS, TARGET_RULES, resolveTarget, chooseIntent, previewIntent, visibleIntent, isTelegraphed
} from '../../../systems/combat/intents.js';
import { sequenceRng } from '../../helpers/rng.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};

const move = (over = {}) => ({ id: 'slash', kind: 'attack', target: 'player', ...over });
const enemy = (over = {}) => ({
    uid: 'e1', name: 'Drone', hp: 10, maxHp: 10, attack: 20, defense: 0, statuses: [],
    moves: [move()], pattern: 'weighted', patternIndex: 0, charge: null, intent: null,
    phaseIndex: 0, hiddenIntent: false, isBoss: false, ...over
});
const companion = (over = {}) => ({ hp: 20, maxHp: 20, defense: 0, statuses: [], downed: false, ...over });
const combat = (over = {}) => ({
    round: 1, phase: 'player',
    player: { hp: 30, maxHp: 30, stance: 'Balanced', statuses: [] },
    companion: null, enemies: [enemy()], ...over
});
const context = (over = {}) => ({
    player: { defense: 5 }, role: 'Warrior', scannerLevel: 0, data: { bosses: [] }, ...over
});
const rngNever = () => { throw new Error('rng should not be called'); };

describe('constants', () => {
    test('expose move kinds and target rules', () => {
        expect(MOVE_KINDS).toEqual(['attack', 'multi', 'heavy', 'support', 'debuff', 'guard']);
        expect(TARGET_RULES).toEqual(['player', 'companion', 'weakest', 'allyLowestHp', 'self']);
    });
});

describe('resolveTarget', () => {
    test('player and self', () => {
        const c = combat();
        expect(resolveTarget('player', c, 'e1')).toEqual({ side: 'player' });
        expect(resolveTarget('self', c, 'e1')).toEqual({ side: 'enemy', uid: 'e1' });
    });

    test('weakest: lower HP wins, tie goes to the player', () => {
        const c = (pHp, cHp) => combat({
            player: { hp: pHp, maxHp: 30, stance: 'Balanced', statuses: [] },
            companion: companion({ hp: cHp })
        });
        expect(resolveTarget('weakest', c(30, 10), 'e1')).toEqual({ side: 'companion' });
        expect(resolveTarget('weakest', c(5, 10), 'e1')).toEqual({ side: 'player' });
        expect(resolveTarget('weakest', c(10, 10), 'e1')).toEqual({ side: 'player' });
    });

    test('downed or absent companion resolves to the player', () => {
        const downed = combat({ companion: companion({ hp: 0, downed: true }) });
        expect(resolveTarget('weakest', downed, 'e1')).toEqual({ side: 'player' });
        expect(resolveTarget('companion', downed, 'e1')).toEqual({ side: 'player' });
        expect(resolveTarget('weakest', combat(), 'e1')).toEqual({ side: 'player' });
        expect(resolveTarget('companion', combat(), 'e1')).toEqual({ side: 'player' });
    });

    test('companion rule targets a live companion', () => {
        expect(resolveTarget('companion', combat({ companion: companion() }), 'e1')).toEqual({ side: 'companion' });
    });

    test('Vanguard retargets weakest and companion to the player', () => {
        const c = combat({
            player: { hp: 30, maxHp: 30, stance: 'Vanguard', statuses: [] },
            companion: companion({ hp: 1 })
        });
        expect(resolveTarget('weakest', c, 'e1')).toEqual({ side: 'player' });
        expect(resolveTarget('companion', c, 'e1')).toEqual({ side: 'player' });
    });

    test('allyLowestHp picks the lowest-HP-fraction living other enemy', () => {
        const c = combat({ enemies: [
            enemy(), enemy({ uid: 'e2', hp: 8 }), enemy({ uid: 'e3', hp: 3 }), enemy({ uid: 'e4', hp: 0 })
        ] });
        expect(resolveTarget('allyLowestHp', c, 'e1')).toEqual({ side: 'enemy', uid: 'e3' });
    });

    test('unknown rule throws', () => {
        expect(() => resolveTarget('everyone', combat(), 'e1')).toThrow(/target rule/i);
    });
});

describe('chooseIntent', () => {
    test('a when-move is chosen when its condition holds', () => {
        const repair = move({ id: 'repair', kind: 'support', target: 'allyLowestHp', when: { allyHpBelow: 0.5 }, effect: { heal: 0.3 } });
        const e = enemy({ moves: [move(), repair] });
        const hurtAlly = enemy({ uid: 'e2', hp: 4 });
        const out = chooseIntent(e, combat({ enemies: [e, hurtAlly] }), context(), rngNever);
        expect(out.intent.moveId).toBe('repair');
        expect(out.intent.target).toEqual({ side: 'enemy', uid: 'e2' });
    });

    test('a when-move is skipped when its condition fails', () => {
        const repair = move({ id: 'repair', kind: 'support', target: 'allyLowestHp', when: { allyHpBelow: 0.5 } });
        const e = enemy({ moves: [move(), repair] });
        const healthyAlly = enemy({ uid: 'e2', hp: 9 });
        const out = chooseIntent(e, combat({ enemies: [e, healthyAlly] }), context(), sequenceRng([0.99]));
        expect(out.intent.moveId).toBe('slash');
    });

    test('selfHpBelow triggers on own HP fraction', () => {
        const flee = move({ id: 'brace', kind: 'guard', target: 'self', when: { selfHpBelow: 0.3 } });
        const e = enemy({ hp: 2, moves: [move(), flee] });
        expect(chooseIntent(e, combat({ enemies: [e] }), context(), rngNever).intent.moveId).toBe('brace');
    });

    test('playerStatus triggers while the player has that status', () => {
        const shatter = move({ id: 'shatter', when: { playerStatus: 'frozen' } });
        const e = enemy({ moves: [move(), shatter] });
        const withStatuses = (statuses) => combat({ enemies: [e], player: { hp: 30, maxHp: 30, stance: 'Balanced', statuses } });
        expect(chooseIntent(e, withStatuses([{ type: 'frozen', duration: 1 }]), context(), rngNever).intent.moveId).toBe('shatter');
        expect(chooseIntent(e, withStatuses([{ type: 'burn', duration: 1 }]), context(), sequenceRng([0])).intent.moveId).toBe('slash');
    });

    test('a once-only move is not picked again after it has been used', () => {
        const rage = move({ id: 'rage', once: true, when: { selfHpBelow: 0.5 } });
        const pick = (usedMoves) => {
            const e = enemy({ hp: 2, moves: [move(), rage], usedMoves });
            return chooseIntent(e, combat({ enemies: [e] }), context(), sequenceRng([0])).intent.moveId;
        };
        expect(pick([])).toBe('rage');
        expect(pick(['rage'])).toBe('slash');
    });

    test('weighted pick by cumulative weight', () => {
        const e = enemy({ moves: [move({ id: 'a', weight: 3 }), move({ id: 'b', weight: 1 })] });
        const c = combat({ enemies: [e] });
        expect(chooseIntent(e, c, context(), sequenceRng([0.74])).intent.moveId).toBe('a');
        expect(chooseIntent(e, c, context(), sequenceRng([0.76])).intent.moveId).toBe('b');
    });

    test('weighted is the default and weight defaults to 1', () => {
        const e = enemy({ pattern: undefined, moves: [move({ id: 'a' }), move({ id: 'b' })] });
        expect(chooseIntent(e, combat({ enemies: [e] }), context(), sequenceRng([0.6])).intent.moveId).toBe('b');
    });

    test('sequence cycles through moves and advances patternIndex', () => {
        let e = enemy({ pattern: 'sequence', moves: [move({ id: 'a' }), move({ id: 'b' }), move({ id: 'c' })] });
        const ids = [];
        const indices = [];
        for (let i = 0; i < 4; i++) {
            e = chooseIntent(e, combat({ enemies: [e] }), context(), rngNever);
            ids.push(e.intent.moveId);
            indices.push(e.patternIndex);
        }
        expect(ids).toEqual(['a', 'b', 'c', 'a']);
        expect(indices).toEqual([1, 2, 0, 1]);
    });

    test('sequence ignores when-moves that do not hold', () => {
        const gated = move({ id: 'gated', when: { selfHpBelow: 0.1 } });
        const e = enemy({ pattern: 'sequence', moves: [gated, move({ id: 'a' }), move({ id: 'b' })] });
        expect(chooseIntent(e, combat({ enemies: [e] }), context(), rngNever).intent.moveId).toBe('a');
    });

    test('heavy sets charge and chargeLeft', () => {
        const e = enemy({ moves: [move({ id: 'slam', kind: 'heavy', multiplier: 2, chargeRounds: 1 })] });
        const out = chooseIntent(e, combat({ enemies: [e] }), context(), sequenceRng([0]));
        expect(out.charge).toEqual({ moveId: 'slam', roundsLeft: 1 });
        expect(out.intent.chargeLeft).toBe(1);
    });

    test('a non-heavy move clears charge', () => {
        const e = enemy({ charge: { moveId: 'slam', roundsLeft: 0 } });
        expect(chooseIntent(e, combat({ enemies: [e] }), context(), sequenceRng([0])).charge).toBeNull();
    });

    test('intent label falls back to id and carries the preview', () => {
        const e = enemy({ moves: [move({ id: 'slash', label: 'Rend' })] });
        const out = chooseIntent(e, combat({ enemies: [e] }), context(), sequenceRng([0]));
        expect(out.intent.label).toBe('Rend');
        expect(out.intent.preview).toEqual({ damage: 15 });
        const e2 = enemy({ moves: [move()] });
        expect(chooseIntent(e2, combat({ enemies: [e2] }), context(), sequenceRng([0])).intent.label).toBe('slash');
    });

    test('does not mutate inputs and throws on a bad move kind', () => {
        const e = deepFreeze(enemy({ moves: [move({ kind: 'attack' })] }));
        const c = deepFreeze(combat({ enemies: [e] }));
        expect(() => chooseIntent(e, c, deepFreeze(context()), sequenceRng([0]))).not.toThrow();
        const bad = enemy({ moves: [move({ kind: 'explode' })] });
        expect(() => chooseIntent(bad, combat({ enemies: [bad] }), context(), sequenceRng([0]))).toThrow(/move kind/i);
    });

    test('enemy with no moves throws', () => {
        const e = enemy({ moves: [] });
        expect(() => chooseIntent(e, combat({ enemies: [e] }), context(), rngNever)).toThrow(/no moves/i);
    });
});

describe('previewIntent', () => {
    const build = (m, over = {}) => {
        const e = enemy({ moves: [m], ...over });
        const c = combat({ enemies: [e] });
        const intent = { moveId: m.id, kind: m.kind, target: { side: 'player' }, label: m.id };
        return { e, c, intent };
    };

    test('uses current defense, not Block', () => {
        const { e, c, intent } = build(move());
        expect(previewIntent(intent, e, c, context()).preview).toEqual({ damage: 15 });
    });

    test('heavy x2 and multi 3 x 0.45', () => {
        const heavy = build(move({ id: 'h', kind: 'heavy', multiplier: 2, chargeRounds: 1 }));
        expect(previewIntent(heavy.intent, heavy.e, heavy.c, context()).preview).toEqual({ damage: 35 });
        const multi = build(move({ id: 'm', kind: 'multi', multiplier: 0.45, hits: 3 }));
        expect(previewIntent(multi.intent, multi.e, multi.c, context()).preview).toEqual({ damage: 4, hits: 3 });
    });

    test('defenseBoost statuses and stance change player defense', () => {
        const m = move();
        const { e, intent } = build(m);
        const withBoost = combat({
            enemies: [e],
            player: { hp: 30, maxHp: 30, stance: 'Balanced', statuses: [{ type: 'defenseBoost', duration: 2, value: 3 }] }
        });
        expect(previewIntent(intent, e, withBoost, context()).preview.damage).toBe(12);
        const vanguard = combat({ enemies: [e], player: { hp: 30, maxHp: 30, stance: 'Vanguard', statuses: [] } });
        expect(previewIntent(intent, e, vanguard, context()).preview.damage).toBe(10);
        const berserker = combat({ enemies: [e], player: { hp: 30, maxHp: 30, stance: 'Berserker', statuses: [] } });
        expect(previewIntent(intent, e, berserker, context()).preview.damage).toBe(18);
    });

    test('player defense floors at 0', () => {
        const { e, intent } = build(move());
        const c = combat({ enemies: [e], player: { hp: 30, maxHp: 30, stance: 'Berserker', statuses: [] } });
        expect(previewIntent(intent, e, c, context({ player: { defense: 1 } })).preview.damage).toBe(20);
    });

    test('companion target uses companion defense and boosts', () => {
        const { e, intent } = build(move());
        const comp = companion({ defense: 2, statuses: [{ type: 'defenseBoost', duration: 1, value: 3 }] });
        const c = combat({ enemies: [e], companion: comp });
        const out = previewIntent({ ...intent, target: { side: 'companion' } }, e, c, context());
        expect(out.preview.damage).toBe(15);
    });

    test('support heal and debuff drain', () => {
        const heal = build(move({ id: 'r', kind: 'support', target: 'allyLowestHp', effect: { heal: 0.25 } }));
        const ally = enemy({ uid: 'e2', hp: 2, maxHp: 25 });
        const out = previewIntent({ ...heal.intent, target: { side: 'enemy', uid: 'e2' } }, heal.e, combat({ enemies: [heal.e, ally] }), context());
        expect(out.preview).toEqual({ heal: 6 });
        const drain = build(move({ id: 'd', kind: 'debuff', effect: { momentumDrain: 2 } }));
        expect(previewIntent(drain.intent, drain.e, drain.c, context()).preview).toEqual({ drain: 2 });
    });

    test('an attack that powers the enemy up previews the powered-up damage and the buff', () => {
        const rage = build(move({ id: 'rage', multiplier: 1.5, effect: { attackBuff: 6 } }));
        expect(previewIntent(rage.intent, rage.e, rage.c, context()).preview).toEqual({ damage: 34, attackBuff: 6 });
    });

    test('guard has an empty preview', () => {
        const g = build(move({ id: 'g', kind: 'guard', target: 'self' }));
        expect(previewIntent(g.intent, g.e, g.c, context()).preview).toEqual({});
    });

    test('unknown move id or kind throws', () => {
        const { e, c, intent } = build(move());
        expect(() => previewIntent({ ...intent, moveId: 'nope' }, e, c, context())).toThrow(/move/i);
        const bad = build(move({ kind: 'explode' }));
        expect(() => previewIntent(bad.intent, bad.e, bad.c, context())).toThrow(/move kind/i);
    });
});

describe('visibility', () => {
    const intent = { moveId: 'slash', kind: 'attack', target: { side: 'player' }, label: 'Rend', preview: { damage: 15 } };

    test('visible intents pass through', () => {
        const e = enemy({ intent });
        expect(visibleIntent(e, combat(), context())).toEqual(intent);
        expect(isTelegraphed(e, combat(), context())).toBe(true);
    });

    test('a visible intent shows damage against the defense the player has now', () => {
        const shielded = combat({ player: { hp: 30, maxHp: 30, stance: 'Balanced', statuses: [{ type: 'defenseBoost', value: 4 }] } });
        expect(visibleIntent(enemy({ intent }), shielded, context()).preview).toEqual({ damage: 11 });
    });

    test('a stunned enemy shows that it is stunned', () => {
        const stunned = { kind: 'stunned', label: 'Stunned' };
        expect(visibleIntent(enemy({ intent: stunned }), combat(), context())).toEqual(stunned);
    });

    test('hidden intents show ??? unless scanner >= 2 or Scientist', () => {
        const e = enemy({ intent, hiddenIntent: true });
        expect(visibleIntent(e, combat(), context())).toEqual({ hidden: true, label: '???' });
        expect(isTelegraphed(e, combat(), context())).toBe(false);
        expect(visibleIntent(e, combat(), context({ scannerLevel: 1 }))).toEqual({ hidden: true, label: '???' });
        expect(visibleIntent(e, combat(), context({ scannerLevel: 2 }))).toEqual(intent);
        expect(visibleIntent(e, combat(), context({ role: 'Scientist' }))).toEqual(intent);
        expect(isTelegraphed(e, combat(), context({ scannerLevel: 2 }))).toBe(true);
    });

    test('boss hidden state follows the current phase', () => {
        const bosses = [{ name: 'Overlord', phases: [{ hiddenIntent: true }, { hiddenIntent: false }] }];
        const ctx = context({ data: { bosses } });
        const boss = (phaseIndex) => enemy({ name: 'Overlord', isBoss: true, hiddenIntent: false, phaseIndex, intent });
        expect(visibleIntent(boss(0), combat(), ctx)).toEqual(intent);
        expect(visibleIntent(boss(1), combat(), ctx)).toEqual({ hidden: true, label: '???' });
        expect(visibleIntent(boss(2), combat(), ctx)).toEqual(intent);
    });

    test('a boss phase without hiddenIntent is visible', () => {
        const ctx = context({ data: { bosses: [{ name: 'Overlord', phases: [{}] }] } });
        const e = enemy({ name: 'Overlord', isBoss: true, phaseIndex: 1, hiddenIntent: true, intent });
        expect(visibleIntent(e, combat(), ctx)).toEqual(intent);
    });

    test('unknown boss template throws', () => {
        const e = enemy({ name: 'Ghost', isBoss: true, phaseIndex: 1, intent });
        expect(() => visibleIntent(e, combat(), context())).toThrow(/boss/i);
    });
});
