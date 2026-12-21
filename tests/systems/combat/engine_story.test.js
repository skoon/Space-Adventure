/** @jest-environment node */
import {
    createCombat, applyPlayerAction, endPlayerTurn, resolveChoice, getAvailableActions, CombatActionError
} from '../../../systems/combat/engine.js';
import { isTelegraphed } from '../../../systems/combat/intents.js';
import { sequenceRng } from '../../helpers/rng.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const tweak = (combat, fn) => { const d = clone(combat); fn(d); return d; };
const HALF = () => 0.5;

const HIT = { id: 'hit', kind: 'attack', label: 'Hit', multiplier: 1, target: 'player' };
const tpl = (name, over = {}) => ({
    name, hp: 100, attack: 20, defense: 0, drops: [], role: 'striker', pattern: 'sequence', moves: [HIT], ...over
});
const TEMPLATES = [
    tpl('Grunt'),
    tpl('Yielder', { surrender: true, drops: ['Scrap', 'Core'] }),
    tpl('Bare', { surrender: true })
];
const WARLORD = tpl('Warlord', {
    hp: 200, defense: 5,
    phases: [
        { threshold: 0.5, name: 'Enraged', attackBuff: 10, defenseBuff: 5, msg: 'The Warlord roars.' },
        { threshold: 0.2, name: 'Desperate', defenseNerf: 3, hiddenIntent: true, msg: 'Armour cracks.' }
    ]
});

const mkCtx = (extra = {}) => ({
    role: 'Warrior', level: 1,
    attributes: { strength: 5, agility: 5, intelligence: 5, charisma: 5 },
    player: { hp: 100, maxHp: 100, attack: 20, defense: 4, maxAp: 3, critChance: 0, critMultiplierBonus: 0,
        evasion: 0, damageReduction: 0, damageType: 'Physical' },
    passives: {}, skills: [], specs: [],
    cybernetics: { reflexBoosters: false },
    instability: 0, difficulty: { enemyHpModifier: 1, enemyDmgModifier: 1 }, hazardLevel: 1,
    environment: null, oxygen: null, scannerLevel: 0, standing: {},
    companion: null, inventory: {},
    data: { enemies: TEMPLATES, bosses: [WARLORD], items: {} },
    ...extra
});

const start = (names, defOver = {}, ctxOver = {}) => {
    const ctx = mkCtx(ctxOver);
    const { combat } = createCombat({ id: 't', enemies: names, ...defOver }, ctx, HALF);
    return { ctx, combat };
};
const act = (combat, id, ctx, rng = HALF, extra = {}) => applyPlayerAction(combat, { id, ...extra }, ctx, rng);
const ofType = (events, type) => events.filter(e => e.type === type);
const lowHp = (combat, uid, hp) => tweak(combat, d => { d.enemies.find(e => e.uid === uid).hp = hp; });

describe('surrender', () => {
    test('pauses at <=25% HP, once per enemy, left to right; actions throw until resolved', () => {
        const { ctx, combat } = start(['Yielder', 'Yielder'], { faction: 'corsairs' });
        const low = tweak(combat, d => { d.enemies.forEach(e => { e.hp = 10; }); });
        const res = act(low, 'block', ctx);
        expect(res.combat.pendingChoice).toEqual({ kind: 'surrender', enemyUid: 'e1', options: ['spare', 'execute', 'interrogate'] });
        expect(res.combat.enemies[0].surrenderOffered).toBe(true);
        expect(res.combat.enemies[1].surrenderOffered).toBe(false);
        expect(() => act(res.combat, 'attack', ctx)).toThrow(CombatActionError);
        expect(() => endPlayerTurn(res.combat, ctx, HALF)).toThrow(CombatActionError);
        expect(getAvailableActions(res.combat, ctx)).toEqual([]);
        const next = resolveChoice(res.combat, 'spare', ctx, HALF);
        expect(next.combat.pendingChoice).toMatchObject({ kind: 'surrender', enemyUid: 'e2' });
        const last = resolveChoice(next.combat, 'execute', ctx, HALF);
        expect(last.combat.pendingChoice).toBeNull();
        expect(last.combat.outcome.type).toBe('win');
    });

    test('does not trigger above 25% or for enemies that cannot surrender', () => {
        const { ctx, combat } = start(['Yielder', 'Grunt']);
        const res = act(tweak(combat, d => { d.enemies[0].hp = 26; d.enemies[1].hp = 5; }), 'block', ctx);
        expect(res.combat.pendingChoice).toBeNull();
    });

    test('a choice opens only at the next player phase, not mid enemy phase', () => {
        const { ctx, combat } = start(['Yielder']);
        const burning = tweak(combat, d => {
            d.enemies[0].hp = 28; d.enemies[0].statuses.push({ type: 'burning', damage: 5, duration: 3 });
        });
        const res = endPlayerTurn(burning, ctx, HALF);
        expect(res.combat).toMatchObject({ round: 2, phase: 'player' });
        expect(res.combat.pendingChoice).toMatchObject({ kind: 'surrender', enemyUid: 'e1' });
    });

    test('spare: surrendered counts as defeated; default rep +3 for the faction', () => {
        const { ctx, combat } = start(['Yielder'], { faction: 'corsairs' });
        const paused = act(lowHp(combat, 'e1', 10), 'block', ctx).combat;
        const res = resolveChoice(paused, 'spare', ctx, HALF);
        expect(ofType(res.events, 'surrender')).toEqual([{ type: 'surrender', uid: 'e1', option: 'spare' }]);
        expect(res.combat.outcome.type).toBe('win');
        expect(res.combat.outcome.defeated).toEqual([expect.objectContaining({ uid: 'e1', surrendered: true })]);
        expect(res.combat.outcome.flags).toEqual({ setFlags: {}, incFlags: {}, reputation: { corsairs: 3 } });
        expect(res.combat.player.momentum).toBe(paused.player.momentum);
    });

    test('execute: default rep -3 and executions +1, no kill Momentum; null faction still counts executions', () => {
        const { ctx, combat } = start(['Yielder'], { faction: 'corsairs' });
        const paused = act(lowHp(combat, 'e1', 10), 'block', ctx).combat;
        const res = resolveChoice(paused, 'execute', ctx, HALF);
        expect(res.combat.outcome.flags).toEqual({ setFlags: {}, incFlags: { executions: 1 }, reputation: { corsairs: -3 } });
        expect(res.combat.outcome.defeated[0]).toMatchObject({ uid: 'e1', surrendered: false });
        expect(ofType(res.events, 'momentum')).toEqual([]);
        expect(res.combat.player.momentum).toBe(paused.player.momentum);

        const bare = start(['Yielder']);
        const p2 = act(lowHp(bare.combat, 'e1', 10), 'block', bare.ctx).combat;
        const r2 = resolveChoice(p2, 'execute', bare.ctx, HALF);
        expect(r2.combat.outcome.flags).toEqual({ setFlags: {}, incFlags: { executions: 1 }, reputation: {} });
    });

    test('executions accumulate; script flags replace the defaults for that option', () => {
        const { ctx, combat } = start(['Yielder', 'Yielder'], {
            faction: 'corsairs',
            surrender: { spare: { setFlags: { mercy: true }, incFlags: { favours: 1 }, reputation: { federation: 2 } } }
        });
        const low = tweak(combat, d => { d.enemies.forEach(e => { e.hp = 10; }); });
        let res = act(low, 'block', ctx);
        res = resolveChoice(res.combat, 'execute', ctx, HALF);
        res = resolveChoice(res.combat, 'execute', ctx, HALF);
        expect(res.combat.outcome.flags.incFlags).toEqual({ executions: 2 });
        expect(res.combat.outcome.flags.reputation).toEqual({ corsairs: -6 });

        let res2 = act(low, 'block', ctx);
        res2 = resolveChoice(res2.combat, 'spare', ctx, HALF);
        res2 = resolveChoice(res2.combat, 'spare', ctx, HALF);
        expect(res2.combat.outcome.flags).toEqual({
            setFlags: { mercy: true }, incFlags: { favours: 2 }, reputation: { federation: 4 }
        });
    });

    test('interrogate success: spare plus a bonusDrop from its drops', () => {
        const { ctx, combat } = start(['Yielder']);
        const paused = act(lowHp(combat, 'e1', 10), 'block', ctx).combat;
        const res = resolveChoice(paused, 'interrogate', ctx, sequenceRng([0.5, 0.9]));
        expect(ofType(res.events, 'roll')).toEqual([{ type: 'roll', attribute: 'charisma', dc: 12, d20: 11, total: 13, success: true }]);
        expect(ofType(res.events, 'surrender')).toEqual([{ type: 'surrender', uid: 'e1', option: 'interrogate', success: true }]);
        expect(res.combat.outcome.defeated).toEqual([expect.objectContaining({ uid: 'e1', surrendered: true, bonusDrop: 'Core' })]);
        expect(res.combat.outcome.flags).toEqual({ setFlags: {}, incFlags: {}, reputation: {} });
    });

    test('interrogate success with no drops gives bonusDrop null', () => {
        const { ctx, combat } = start(['Bare']);
        const paused = act(lowHp(combat, 'e1', 10), 'block', ctx).combat;
        const res = resolveChoice(paused, 'interrogate', ctx, sequenceRng([0.5]));
        expect(res.combat.outcome.defeated[0].bonusDrop).toBeNull();
    });

    test('interrogate failure: the enemy flees with no rewards and is not counted as defeated', () => {
        const { ctx, combat } = start(['Yielder', 'Grunt']);
        const paused = act(tweak(combat, d => { d.enemies[0].hp = 10; }), 'block', ctx).combat;
        const res = resolveChoice(paused, 'interrogate', ctx, sequenceRng([0]));
        expect(ofType(res.events, 'surrender')).toEqual([{ type: 'surrender', uid: 'e1', option: 'interrogate', success: false }]);
        expect(res.combat.enemies[0]).toMatchObject({ fled: true, surrendered: true });
        expect(res.combat.defeated).toEqual([]);
        expect(res.combat.player.targetUid).toBe('e2');
        const rest = act(tweak(res.combat, d => { d.enemies[1].hp = 1; }), 'attack', ctx);
        expect(rest.combat.outcome.defeated.map(d => d.uid)).toEqual(['e2']);
    });

    test('resolveChoice rejects: no pending choice, unknown option, ended fight', () => {
        const { ctx, combat } = start(['Yielder']);
        expect(() => resolveChoice(combat, 'spare', ctx, HALF)).toThrow(CombatActionError);
        const paused = act(lowHp(combat, 'e1', 10), 'block', ctx).combat;
        expect(() => resolveChoice(paused, 'bribe', ctx, HALF)).toThrow(CombatActionError);
        const ended = resolveChoice(paused, 'spare', ctx, HALF).combat;
        expect(() => resolveChoice(ended, 'spare', ctx, HALF)).toThrow(CombatActionError);
    });
});

describe('boss phases', () => {
    test('applies data buffs one phase per check, emits phase and scripted line, hides intents', () => {
        const phaseLines = { 1: { speaker: 'Warlord', text: 'You will pay.' } };
        const { ctx, combat } = start(['Warlord'], { phaseLines });
        const base = combat.enemies[0];
        const crashed = lowHp(combat, 'e1', 30);
        const first = act(crashed, 'block', ctx);
        const boss = first.combat.enemies[0];
        expect(boss).toMatchObject({ phaseIndex: 1, attack: base.attack + 10, defense: base.defense + 5 });
        expect(ofType(first.events, 'phase')).toEqual([{
            type: 'phase', uid: 'e1', phaseIndex: 1, name: 'Enraged', msg: 'The Warlord roars.'
        }]);
        expect(ofType(first.events, 'line')).toEqual([{ type: 'line', speaker: 'Warlord', text: 'You will pay.' }]);
        expect(isTelegraphed(boss, first.combat, ctx)).toBe(true);

        const second = act(first.combat, 'block', ctx);
        expect(second.combat.enemies[0]).toMatchObject({ phaseIndex: 2, defense: boss.defense - 3 });
        expect(ofType(second.events, 'line')).toEqual([]);
        expect(isTelegraphed(second.combat.enemies[0], second.combat, ctx)).toBe(false);
        expect(ofType(act(second.combat, 'block', ctx).events, 'phase')).toEqual([]);
    });
});

describe('offer', () => {
    const offer = {
        atPhase: 1, text: 'Join me.',
        accept: { outcome: 'win', setFlags: { joined: true }, reputation: { syndicate: 5 } }, decline: {}
    };

    test('opens once when the boss enters atPhase; accept ends the fight with the scripted outcome', () => {
        const { ctx, combat } = start(['Warlord'], { offer });
        const res = act(lowHp(combat, 'e1', 100), 'block', ctx);
        expect(res.combat.pendingChoice).toEqual({ kind: 'offer', options: ['accept', 'decline'], text: 'Join me.' });
        expect(() => act(res.combat, 'attack', ctx)).toThrow(CombatActionError);
        const done = resolveChoice(res.combat, 'accept', ctx, HALF);
        expect(done.combat.outcome).toMatchObject({ type: 'win' });
        expect(done.combat.outcome.flags).toEqual({ setFlags: { joined: true }, incFlags: {}, reputation: { syndicate: 5 } });
        expect(ofType(done.events, 'choice')).toEqual([{ type: 'choice', kind: 'offer', option: 'accept' }]);
        expect(ofType(done.events, 'win')).toHaveLength(1);
    });

    test('decline continues and the offer never reopens', () => {
        const { ctx, combat } = start(['Warlord'], { offer });
        const res = act(lowHp(combat, 'e1', 100), 'block', ctx);
        const declined = resolveChoice(res.combat, 'decline', ctx, HALF);
        expect(declined.combat).toMatchObject({ pendingChoice: null, outcome: null, phase: 'player' });
        expect(ofType(declined.events, 'choice')).toEqual([{ type: 'choice', kind: 'offer', option: 'decline' }]);
        expect(act(declined.combat, 'block', ctx).combat.pendingChoice).toBeNull();
        expect(endPlayerTurn(declined.combat, ctx, HALF).combat.pendingChoice).toBeNull();
    });

    test('an accept outcome outside win/lose throws', () => {
        const bad = { ...offer, accept: { outcome: 'draw' } };
        const { ctx, combat } = start(['Warlord'], { offer: bad });
        const res = act(lowHp(combat, 'e1', 100), 'block', ctx);
        expect(() => resolveChoice(res.combat, 'accept', ctx, HALF)).toThrow();
    });
});

describe('beats', () => {
    test('fire once each, when their condition first holds', () => {
        const beats = [
            { when: { round: 2 }, line: { speaker: 'A', text: 'round two' } },
            { when: { enemyHpBelow: 0.5, enemy: 0 }, line: { speaker: 'B', text: 'wounded' } },
            { when: { enemyDefeated: 1 }, line: { speaker: 'C', text: 'one down' } }
        ];
        const { ctx, combat } = start(['Grunt', 'Grunt'], { beats });
        const lines = (events) => ofType(events, 'line').map(l => l.text);

        const wounded = act(lowHp(combat, 'e1', 40), 'block', ctx);
        expect(lines(wounded.events)).toEqual(['wounded']);
        expect(wounded.combat.firedBeats).toEqual([1]);
        expect(lines(act(wounded.combat, 'block', ctx).events)).toEqual([]);

        const r2 = endPlayerTurn(wounded.combat, ctx, HALF);
        expect(lines(r2.events)).toEqual(['round two']);
        expect(lines(endPlayerTurn(r2.combat, ctx, HALF).events)).toEqual([]);

        const killed = act(lowHp(r2.combat, 'e2', 1), 'attack', ctx, HALF, { targetUid: 'e2' });
        expect(lines(killed.events)).toEqual(['one down']);
        expect(killed.combat.firedBeats.sort()).toEqual([0, 1, 2]);
        expect(ofType(killed.events, 'line')[0]).toEqual({ type: 'line', speaker: 'C', text: 'one down' });
    });
});

describe('beats across waves', () => {
    const lines = (events) => ofType(events, 'line').map(l => l.text);
    const waves = [['Grunt', 'Grunt', 'Grunt'], ['Grunt']];
    const environment = [
        { id: 'boom', label: 'Boom', ap: 1, effect: { damageAll: 999 } },
        { id: 'boom2', label: 'Boom 2', ap: 1, effect: { damageAll: 999 } }
    ];

    test('a wave-0 enemy beat never throws once a smaller wave spawns', () => {
        const beats = [{ when: { enemyHpBelow: 0.5, enemy: 2 }, line: { speaker: 'A', text: 'x' } }];
        const ctx = mkCtx();
        const { combat } = createCombat({ id: 't', waves, beats, environment }, ctx, HALF);
        const res = act(combat, 'env:boom', ctx);
        expect(res.combat.waveIndex).toBe(1);
        expect(() => act(res.combat, 'block', ctx)).not.toThrow();
    });

    test('a wave: 1 beat fires only in wave 1', () => {
        const beats = [{ when: { enemyDefeated: 0, wave: 1 }, line: { speaker: 'A', text: 'w1' } }];
        const ctx = mkCtx();
        const { combat } = createCombat({ id: 't', waves, beats, environment }, ctx, HALF);
        const first = act(combat, 'env:boom', ctx);
        expect(lines(first.events)).toEqual([]);
        expect(lines(act(first.combat, 'env:boom2', ctx).events)).toEqual(['w1']);
    });

    test('a missing enemy index in its own wave still throws', () => {
        const beats = [{ when: { enemyDefeated: 5 }, line: { speaker: 'A', text: 'x' } }];
        const ctx = mkCtx();
        expect(() => createCombat({ id: 't', enemies: ['Grunt'], beats }, ctx, HALF)).toThrow('Beat refers to enemy 5');
    });
});

describe('environment actions', () => {
    const environment = [
        { id: 'vent', label: 'Vent plasma', ap: 2, roll: { attribute: 'strength', dc: 12 },
            effect: { damageAll: 30, stunAll: true, applyStatusAll: { type: 'burning', damage: 5, duration: 2 } } },
        { id: 'zap', label: 'Zap', ap: 1, effect: { damage: 10 } }
    ];

    test('AP spent, roll vs DC, effect applies, unavailable after use', () => {
        const { ctx, combat } = start(['Grunt', 'Grunt'], { environment });
        const entries = getAvailableActions(combat, ctx).filter(a => a.id.startsWith('env:'));
        expect(entries.map(a => [a.id, a.ap, a.enabled])).toEqual([['env:vent', 2, true], ['env:zap', 1, true]]);

        const res = act(combat, 'env:vent', ctx, sequenceRng([0.5]));
        expect(ofType(res.events, 'roll')).toEqual([{ type: 'roll', attribute: 'strength', dc: 12, d20: 11, total: 13, success: true }]);
        expect(res.combat.player.ap).toBe(1);
        expect(res.combat.enemies.map(e => e.hp)).toEqual([combat.enemies[0].hp - 30, combat.enemies[1].hp - 30]);
        res.combat.enemies.forEach(e => {
            expect(e.statuses.map(s => s.type).sort()).toEqual(['burning', 'stunned']);
        });
        expect(res.combat.usedEnvironment).toEqual(['vent']);
        expect(res.combat.player.momentum).toBe(0);
        expect(getAvailableActions(res.combat, ctx).some(a => a.id === 'env:vent')).toBe(false);
        expect(() => act(res.combat, 'env:vent', ctx)).toThrow(CombatActionError);
        expect(() => act(res.combat, 'env:nope', ctx)).toThrow(CombatActionError);
    });

    test('a failed roll spends the AP, has no effect and still consumes the action', () => {
        const { ctx, combat } = start(['Grunt'], { environment });
        const res = act(combat, 'env:vent', ctx, sequenceRng([0]));
        expect(res.combat.player.ap).toBe(1);
        expect(res.combat.enemies[0].hp).toBe(combat.enemies[0].hp);
        expect(res.combat.enemies[0].statuses).toEqual([]);
        expect(ofType(res.events, 'hit')).toEqual([]);
        expect(ofType(res.events, 'roll')[0].success).toBe(false);
        expect(res.combat.usedEnvironment).toEqual(['vent']);
    });

    test('damage hits the current target; damageAll kills through the shared path and can win', () => {
        const { ctx, combat } = start(['Grunt', 'Grunt'], { environment });
        const zapped = act(combat, 'env:zap', ctx, HALF, { targetUid: 'e2' });
        expect(zapped.combat.enemies.map(e => e.hp)).toEqual([combat.enemies[0].hp, combat.enemies[1].hp - 10]);
        expect(ofType(zapped.events, 'hit')).toEqual([expect.objectContaining({ source: 'player', target: 'e2', amount: 10 })]);

        const weak = tweak(combat, d => { d.enemies.forEach(e => { e.hp = 10; }); });
        const win = act(weak, 'env:vent', ctx, sequenceRng([0.5]));
        expect(ofType(win.events, 'defeated')).toHaveLength(2);
        expect(win.combat.outcome.type).toBe('win');
        expect(win.combat.player.momentum).toBeGreaterThan(0);
    });

    test('an unknown effect key throws before spending AP', () => {
        const typo = [{ id: 'bad', label: 'Bad', ap: 1, effect: { damageAl: 5 } }];
        const { ctx, combat } = start(['Grunt'], { environment: typo });
        expect(() => act(combat, 'env:bad', ctx)).toThrow('unknown effect: damageAl');
    });

    test('a roll on an unknown attribute throws instead of yielding NaN', () => {
        const bad = [{ id: 'bad', label: 'Bad', ap: 1, roll: { attribute: 'luck', dc: 5 }, effect: { damage: 1 } }];
        const { ctx, combat } = start(['Grunt'], { environment: bad });
        expect(() => act(combat, 'env:bad', ctx, HALF)).toThrow('Unknown or non-numeric attribute: luck');
    });

    test('too little AP is rejected', () => {
        const { ctx, combat } = start(['Grunt'], { environment });
        const low = tweak(combat, d => { d.player.ap = 1; });
        expect(getAvailableActions(low, ctx).find(a => a.id === 'env:vent')).toMatchObject({ enabled: false, reason: 'Not enough AP' });
        expect(() => act(low, 'env:vent', ctx, sequenceRng([0.5]))).toThrow(CombatActionError);
    });
});

describe('purity', () => {
    test('story steps never mutate their inputs', () => {
        const ctx = deepFreeze(mkCtx());
        const { combat } = createCombat({ id: 't', enemies: ['Yielder'], faction: 'corsairs' }, ctx, HALF);
        const paused = deepFreeze(act(lowHp(combat, 'e1', 10), 'block', ctx).combat);
        const res = resolveChoice(paused, 'interrogate', ctx, sequenceRng([0.5, 0.1]));
        expect(JSON.parse(JSON.stringify(res.combat))).toEqual(res.combat);
    });
});
