/** @jest-environment node */
import {
    createCombat, applyPlayerAction, endPlayerTurn, setTarget, resolveChoice
} from '../../../systems/combat/engine.js';
import { enemies as realEnemies, bosses as realBosses } from '../../../data/enemies.js';
import { sequenceRng, seededRng } from '../../helpers/rng.js';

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
const GUARD = { id: 'brace', kind: 'guard', label: 'Brace', target: 'self' };

const TEMPLATES = [
    tpl('Grunt'),
    tpl('Slasher', { moves: [{ id: 'flurry', kind: 'multi', label: 'Flurry', hits: 3, multiplier: 0.5, target: 'player' }] }),
    tpl('Brute', { moves: [
        { id: 'slam', kind: 'heavy', label: 'Slam', multiplier: 2, chargeRounds: 1, target: 'player' },
        { id: 'jab', kind: 'attack', label: 'Jab', multiplier: 1, target: 'player' }
    ] }),
    tpl('Rager', { moves: [
        HIT,
        { id: 'rage', kind: 'attack', label: 'Rage', multiplier: 1.5, target: 'player', once: true,
            when: { selfHpBelow: 0.5 }, effect: { attackBuff: 6 } }
    ] }),
    tpl('Shade', { hiddenIntent: true, moves: [{ id: 'flurry', kind: 'multi', label: 'Flurry', hits: 3, multiplier: 0.5, target: 'player' }] }),
    tpl('Statue', { attack: 1, moves: [GUARD] }),
    tpl('Drainer', { moves: [{ id: 'jam', kind: 'debuff', label: 'Jam', target: 'player',
        effect: { momentumDrain: 2, stripDefenseBoost: 10 } }] }),
    tpl('Dripper', { moves: [{ id: 'drip', kind: 'debuff', label: 'Drip', target: 'player', effect: { apDrain: 1 } }] }),
    tpl('Freezer', { moves: [{ id: 'chill', kind: 'debuff', label: 'Chill', target: 'player', effect: { freeze: true } }] }),
    tpl('Magma', { onDeath: { damage: 200 } }),
    tpl('Stalker', { attack: 40, moves: [{ id: 'snipe', kind: 'attack', label: 'Snipe', multiplier: 1, target: 'companion' }] }),
    tpl('Brawler', { attack: 100, moves: [{ id: 'smash', kind: 'attack', label: 'Smash', multiplier: 1, target: 'companion' }] })
];

const COMPANION = {
    id: 'bot', name: 'Bot', level: 1, abilityValue: 10,
    combat: { hp: [50, 60, 70], defense: [3, 4, 5], attack: [10, 12, 14], behavior: 'striker', abilities: ['strike', 'precision_shot'] }
};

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
    data: { enemies: TEMPLATES, bosses: [], items: {} },
    ...extra
});

const start = (names, ctxOver = {}, defOver = {}, rng = HALF) => {
    const ctx = mkCtx(ctxOver);
    const { combat, events } = createCombat({ id: 't', enemies: names, ...defOver }, ctx, rng);
    return { ctx, combat, events };
};

const hitsOn = (events, target) => events.filter(e => e.type === 'hit' && e.target === target);
const ofType = (events, type) => events.filter(e => e.type === type);
const act = (combat, id, ctx, rng = HALF, extra = {}) => applyPlayerAction(combat, { id, ...extra }, ctx, rng);

describe('round loop', () => {
    test('companion then enemies left to right execute shown intents, then the next round starts', () => {
        const { ctx, combat } = start(['Grunt', 'Grunt'], { companion: COMPANION });
        const res = endPlayerTurn(combat, ctx, HALF);
        const hits = ofType(res.events, 'hit');
        expect(hits.map(h => h.source)).toEqual(['companion', 'e1', 'e2']);
        expect(res.combat.enemies[0].hp).toBe(75);
        expect(res.combat.round).toBe(2);
        expect(res.combat.phase).toBe('player');
        expect(res.combat.player.ap).toBe(3);
        expect(res.combat.player.momentum).toBe(1);
        expect(res.combat.companion.intent).not.toBeNull();
        res.combat.enemies.forEach(e => expect(e.intent).not.toBeNull());
    });

    test('each enemy picks its next intent after acting', () => {
        const { ctx, combat } = start(['Brute']);
        const jab = tweak(combat, d => { d.enemies[0].intent = { ...d.enemies[0].intent, moveId: 'jab', kind: 'attack' }; d.enemies[0].charge = null; d.enemies[0].patternIndex = 0; });
        const res = endPlayerTurn(jab, ctx, HALF);
        expect(res.combat.enemies[0].intent.moveId).toBe('slam');
        expect(res.combat.enemies[0].charge).toEqual({ moveId: 'slam', roundsLeft: 1 });
    });

    test('heavy with chargeRounds 1: shown, charges one enemy phase, fires the next', () => {
        const { ctx, combat } = start(['Brute']);
        expect(combat.enemies[0].intent).toMatchObject({ moveId: 'slam', chargeLeft: 1 });
        const first = endPlayerTurn(combat, ctx, HALF);
        expect(hitsOn(first.events, 'player')).toHaveLength(0);
        expect(ofType(first.events, 'charge')).toEqual([{ type: 'charge', uid: 'e1', roundsLeft: 0 }]);
        expect(first.combat.player.hp).toBe(100);
        expect(first.combat.enemies[0].intent).toMatchObject({ moveId: 'slam', chargeLeft: 0 });
        const second = endPlayerTurn(first.combat, ctx, HALF);
        expect(hitsOn(second.events, 'player').map(h => h.amount)).toEqual([36]);
        expect(second.combat.player.hp).toBe(64);
        expect(second.combat.enemies[0].charge).toBeNull();
        expect(second.combat.enemies[0].intent.moveId).toBe('jab');
    });

    test('Broken before the heavy fires cancels it and earns interrupt +2', () => {
        const { ctx, combat } = start(['Brute']);
        const fragile = tweak(combat, d => { d.enemies[0].breakCurrent = 1; });
        const hit = act(fragile, 'attack', ctx);
        expect(ofType(hit.events, 'interrupt')).toHaveLength(1);
        expect(hit.combat.player.momentum).toBe(3);
        expect(hit.combat.enemies[0].charge).toBeNull();
        expect(hit.combat.enemies[0].intent.kind).toBe('stunned');
        const res = endPlayerTurn(hit.combat, ctx, HALF);
        expect(hitsOn(res.events, 'player')).toHaveLength(0);
        expect(res.combat.player.hp).toBe(100);
        expect(res.combat.enemies[0].intent.moveId).toBe('jab');
    });

    test('Block halves every hit aimed at the player this phase', () => {
        const { ctx, combat } = start(['Slasher']);
        const blocked = act(combat, 'block', ctx);
        const res = endPlayerTurn(blocked.combat, ctx, HALF);
        expect(hitsOn(res.events, 'player').map(h => h.amount)).toEqual([3, 3, 3]);
        expect(res.combat.player.hp).toBe(91);
    });

    test('Dodge negates only the first hit of a multi', () => {
        const { ctx, combat } = start(['Slasher']);
        const dodged = act(combat, 'dodge', ctx);
        const res = endPlayerTurn(dodged.combat, ctx, HALF);
        expect(ofType(res.events, 'evade')).toHaveLength(1);
        expect(hitsOn(res.events, 'player').map(h => h.amount)).toEqual([6, 6]);
        expect(res.combat.player.hp).toBe(88);
    });

    test('readDefense +1 once per round for telegraphed hits; none for hidden intents; Vanguard block +1 more', () => {
        const telegraphed = start(['Slasher']);
        const t = endPlayerTurn(act(telegraphed.combat, 'block', telegraphed.ctx).combat, telegraphed.ctx, HALF);
        expect(t.combat.player.momentum).toBe(1);
        expect(ofType(t.events, 'momentum')).toEqual([{ type: 'momentum', amount: 1, source: 'readDefense' }]);

        const hidden = start(['Shade']);
        const h = endPlayerTurn(act(hidden.combat, 'block', hidden.ctx).combat, hidden.ctx, HALF);
        expect(h.combat.player.momentum).toBe(0);

        const vanguard = start(['Slasher']);
        const stanced = tweak(vanguard.combat, d => { d.player.stance = 'Vanguard'; });
        const v = endPlayerTurn(act(stanced, 'block', vanguard.ctx).combat, vanguard.ctx, HALF);
        expect(ofType(v.events, 'momentum').map(m => m.source)).toEqual(['readDefense', 'vanguardBlock']);
        expect(v.combat.player.momentum).toBe(2);
    });

    test('a Scientist reads hidden intents, so Block still earns readDefense', () => {
        const { ctx, combat } = start(['Shade'], { role: 'Scientist' });
        const res = endPlayerTurn(act(combat, 'block', ctx).combat, ctx, HALF);
        expect(res.combat.player.momentum).toBe(1);
    });

    test('passive evasion negates on rng < evasion, with no Momentum', () => {
        const { ctx, combat } = start(['Grunt'], { player: { ...mkCtx().player, evasion: 0.5 } });
        const dodged = endPlayerTurn(combat, ctx, () => 0.1);
        expect(dodged.combat.player.hp).toBe(100);
        expect(ofType(dodged.events, 'evade')).toEqual([{ type: 'evade', target: 'player', uid: 'e1', passive: true }]);
        expect(dodged.combat.player.momentum).toBe(0);
        const hit = endPlayerTurn(combat, ctx, () => 0.9);
        expect(hit.combat.player.hp).toBe(84);
    });

    // Ported from the old engine's Sub-dermal Plating check (cybernetics.test.js); the implant is now flat reduction.
    test('Sub-dermal Plating: damageReduction 0.1 takes 10% off an enemy hit', () => {
        const { ctx, combat } = start(['Grunt'], { player: { ...mkCtx().player, damageReduction: 0.1 } });
        const res = endPlayerTurn(combat, ctx, HALF);
        expect(hitsOn(res.events, 'player').map(h => h.amount)).toEqual([14]);
        expect(res.combat.player.hp).toBe(86);
    });

    test('Fleeting Shadow: Dodge negation gives +1 Momentum and +1 AP next round', () => {
        const { ctx, combat } = start(['Shade'], { passives: { fleetingShadow: true } });
        const res = endPlayerTurn(act(combat, 'dodge', ctx).combat, ctx, HALF);
        expect(res.combat.player.momentum).toBe(1);
        expect(ofType(res.events, 'momentum')[0]).toMatchObject({ source: 'fleetingShadow' });
        expect(res.combat.player.ap).toBe(4);
        expect(res.combat.player.apBonusNextRound).toBe(0);
        const next = endPlayerTurn(res.combat, ctx, HALF);
        expect(next.combat.player.ap).toBe(3);
    });

    test('a Smoke Bomb evade on the player earns no read-defense Momentum, even in Vanguard', () => {
        const { ctx, combat } = start(['Slasher'], { passives: { fleetingShadow: true } });
        const smoked = tweak(combat, d => { d.player.stance = 'Vanguard'; d.player.statuses = [{ type: 'evade', charges: 1, duration: 2 }]; });
        const res = endPlayerTurn(smoked, ctx, HALF);
        expect(ofType(res.events, 'evade')).toHaveLength(1);
        expect(ofType(res.events, 'momentum')).toEqual([]);
        expect(res.combat.player.momentum).toBe(0);
        expect(res.combat.player.ap).toBe(3);
    });

    test('Fleeting Shadow does nothing without the passive', () => {
        const { ctx, combat } = start(['Shade']);
        const res = endPlayerTurn(act(combat, 'dodge', ctx).combat, ctx, HALF);
        expect(res.combat.player.momentum).toBe(0);
        expect(res.combat.player.ap).toBe(3);
    });
});

describe('power-up moves', () => {
    // A Rager below half health that has just shown its rage.
    const raging = () => {
        const { ctx, combat } = start(['Rager']);
        const hurt = tweak(combat, d => { d.enemies[0].hp = 40; });
        return { ctx, combat: endPlayerTurn(hurt, ctx, HALF).combat };
    };

    test('the enemy shows the powered-up hit a round ahead and is not stronger yet', () => {
        const { combat } = raging();
        expect(combat.enemies[0].intent).toMatchObject({ moveId: 'rage', preview: { damage: 35, attackBuff: 6 } });
        expect(combat.enemies[0].attack).toBe(20);
    });

    test('it hits for the shown damage, stays stronger and never repeats the move', () => {
        const { ctx, combat } = raging();
        const res = endPlayerTurn(combat, ctx, HALF);
        expect(hitsOn(res.events, 'player').map(h => h.amount)).toEqual([35]);
        expect(ofType(res.events, 'empower')).toEqual([{ type: 'empower', uid: 'e1', amount: 6 }]);
        expect(res.combat.enemies[0].attack).toBe(26);
        expect(res.combat.enemies[0].intent).toMatchObject({ moveId: 'hit', preview: { damage: 22 } });
        const next = endPlayerTurn(res.combat, ctx, HALF);
        expect(next.combat.enemies[0].attack).toBe(26);
        expect(next.combat.enemies[0].intent.moveId).toBe('hit');
    });

    test('dodging avoids the hit but not the power-up', () => {
        const { ctx, combat } = raging();
        const res = endPlayerTurn(act(combat, 'dodge', ctx).combat, ctx, HALF);
        expect(hitsOn(res.events, 'player')).toEqual([]);
        expect(res.combat.enemies[0].attack).toBe(26);
    });

    test('a stun before it fires delays the move instead of using it up', () => {
        const { ctx, combat } = raging();
        const stunned = tweak(combat, d => {
            d.enemies[0].statuses = [{ type: 'stunned', duration: 1 }];
            d.enemies[0].intent = { kind: 'stunned', label: 'Stunned' };
        });
        const res = endPlayerTurn(stunned, ctx, HALF);
        expect(res.combat.enemies[0].attack).toBe(20);
        expect(res.combat.enemies[0].intent.moveId).toBe('rage');
    });
});

describe('Cryo Drake', () => {
    const biting = () => {
        const { ctx, combat } = start(['Cryo Drake'], { data: { enemies: realEnemies, bosses: realBosses, items: {} } });
        const bite = tweak(combat, d => {
            d.enemies[0].intent = { moveId: 'freezing_bite', kind: 'attack', target: { side: 'player' }, label: 'Freezing Bite', preview: {} };
            d.enemies[0].charge = null;
        });
        return { ctx, combat: bite };
    };

    test('a bite that lands freezes the player, and the Drake shows a double-damage strike it uses once', () => {
        const { ctx, combat } = biting();
        const frozen = endPlayerTurn(combat, ctx, HALF).combat;
        expect(frozen.player.ap).toBe(2);
        expect(frozen.enemies[0].intent).toMatchObject({ moveId: 'shatter_strike', preview: { damage: 36 } });
        const shattered = endPlayerTurn(frozen, ctx, HALF);
        expect(hitsOn(shattered.events, 'player').map(h => h.amount)).toEqual([36]);
        expect(shattered.combat.enemies[0].intent.moveId).not.toBe('shatter_strike');
    });

    test('dodging the bite avoids both the freeze and the strike', () => {
        const { ctx, combat } = biting();
        const res = endPlayerTurn(act(combat, 'dodge', ctx).combat, ctx, HALF).combat;
        expect(res.player.ap).toBe(3);
        expect(res.enemies[0].intent.moveId).not.toBe('shatter_strike');
    });
});

describe('round start', () => {
    test('AP refill: Frozen and apDrained lower it, never below 1; Overclock adds 1', () => {
        const { ctx, combat } = start(['Statue']);
        const frozenAndDrained = tweak(combat, d => {
            d.player.statuses = [{ type: 'frozen', duration: 1 }, { type: 'apDrained', value: 1, duration: 1 }];
        });
        const a = endPlayerTurn(frozenAndDrained, ctx, HALF);
        expect(a.combat.player.ap).toBe(1);
        expect(a.combat.player.statuses).toEqual([]);

        const heavilyDrained = tweak(combat, d => { d.player.statuses = [{ type: 'apDrained', value: 5, duration: 1 }]; });
        expect(endPlayerTurn(heavilyDrained, ctx, HALF).combat.player.ap).toBe(1);

        const overclock = tweak(combat, d => { d.player.stance = 'Support Overclock'; });
        expect(endPlayerTurn(overclock, ctx, HALF).combat.player.ap).toBe(4);
    });

    test('DoT, duration ticks and Broken recovery', () => {
        const { ctx, combat } = start(['Statue']);
        const afflicted = tweak(combat, d => {
            d.player.statuses = [{ type: 'poison', damage: 5, duration: 2 }];
            d.enemies[0].breakCurrent = 0;
            d.enemies[0].statuses = [{ type: 'broken', duration: 1 }, { type: 'poison', damage: 7, duration: 2 }];
        });
        const res = endPlayerTurn(afflicted, ctx, HALF);
        expect(res.combat.player.hp).toBe(95);
        expect(res.combat.player.statuses).toEqual([{ type: 'poison', damage: 5, duration: 1 }]);
        const enemy = res.combat.enemies[0];
        expect(enemy.hp).toBe(93);
        expect(enemy.statuses.map(s => s.type).sort()).toEqual(['guard', 'poison']);
        expect(enemy.breakCurrent).toBe(enemy.breakMax);
        expect(ofType(res.events, 'break')).toEqual([{ type: 'break', uid: 'e1', recovered: true }]);
    });

    test('turnRegen heals the player at round start', () => {
        const { ctx, combat } = start(['Statue'], { passives: { turnRegen: 6 } });
        const hurt = tweak(combat, d => { d.player.hp = 50; });
        expect(endPlayerTurn(hurt, ctx, HALF).combat.player.hp).toBe(56);
    });

    test('roundFlags reset at round start', () => {
        const { ctx, combat } = start(['Statue']);
        const flagged = tweak(combat, d => { d.player.roundFlags = { assist: true, readDefense: true, siphon: true, freeAction: true }; });
        const res = endPlayerTurn(flagged, ctx, HALF);
        expect(res.combat.player.roundFlags).toEqual({ assist: false, readDefense: false, siphon: false, freeAction: false });
    });

    test('debuffs: momentumDrain floors at 0 and stripDefenseBoost lowers or removes the boost', () => {
        const { ctx, combat } = start(['Drainer']);
        const weak = tweak(combat, d => {
            d.player.momentum = 1;
            d.player.statuses = [{ type: 'defenseBoost', value: 5, duration: 3 }];
        });
        const a = endPlayerTurn(weak, ctx, HALF);
        expect(a.combat.player.momentum).toBe(0);
        expect(a.combat.player.statuses).toEqual([]);

        const strong = tweak(combat, d => {
            d.player.momentum = 4;
            d.player.statuses = [{ type: 'defenseBoost', value: 15, duration: 3 }];
        });
        const b = endPlayerTurn(strong, ctx, HALF);
        expect(b.combat.player.momentum).toBe(2);
        expect(b.combat.player.statuses).toEqual([{ type: 'defenseBoost', value: 5, duration: 2 }]);
    });

    test('debuffs: apDrain and freeze each lower next round AP by 1', () => {
        const drip = start(['Dripper']);
        const a = endPlayerTurn(drip.combat, drip.ctx, HALF);
        expect(a.combat.player.ap).toBe(2);
        expect(a.combat.player.statuses).toEqual([]);
        const chill = start(['Freezer']);
        expect(endPlayerTurn(chill.combat, chill.ctx, HALF).combat.player.ap).toBe(2);
    });

    test('two consecutive guard rounds keep the guard up for the next player phase', () => {
        const { ctx, combat } = start(['Statue']);
        const r1 = endPlayerTurn(combat, ctx, HALF);
        expect(r1.combat.enemies[0].statuses).toEqual([{ type: 'guard', duration: 1 }]);
        const r2 = endPlayerTurn(r1.combat, ctx, HALF);
        expect(r2.combat.enemies[0].statuses).toEqual([{ type: 'guard', duration: 1 }]);
        expect(ofType(r2.events, 'status').filter(e => e.status === 'guard' && e.kind === 'applied')).toHaveLength(1);
    });

    test('guard puts a guard status on the enemy that is still up during the next player phase', () => {
        const { ctx, combat } = start(['Statue']);
        const res = endPlayerTurn(combat, ctx, HALF);
        expect(res.combat.enemies[0].statuses).toEqual([{ type: 'guard', duration: 1 }]);
    });

    test('glitch: excess instability rolls once for -1 AP and 10 damage; none with glitchImmunity or at 15', () => {
        const { ctx, combat } = start(['Statue'], { instability: 25 });
        const hit = endPlayerTurn(combat, ctx, sequenceRng([0.1]));
        expect(hit.combat.player.ap).toBe(2);
        expect(hit.combat.player.hp).toBe(90);
        expect(ofType(hit.events, 'glitch')).toHaveLength(1);
        const miss = endPlayerTurn(combat, ctx, sequenceRng([0.9]));
        expect(miss.combat.player.ap).toBe(3);
        expect(miss.combat.player.hp).toBe(100);

        const immune = start(['Statue'], { instability: 25, passives: { glitchImmunity: true } });
        expect(endPlayerTurn(immune.combat, immune.ctx, sequenceRng([])).combat.player.hp).toBe(100);
        const edge = start(['Statue'], { instability: 15 });
        expect(endPlayerTurn(edge.combat, edge.ctx, sequenceRng([])).combat.player.hp).toBe(100);
    });

    // Ported from cybernetics_modding.test.js: four mod chips (instability 20) glitch at (20 - 15) x 5% = 25%.
    test('glitch chance is 5% per point over the safe limit: 25% at instability 20', () => {
        const { ctx, combat } = start(['Statue'], { instability: 20 });
        const glitched = endPlayerTurn(combat, ctx, sequenceRng([0.24]));
        expect(glitched.combat.player.ap).toBe(2);
        expect(glitched.combat.player.hp).toBe(90);
        const steady = endPlayerTurn(combat, ctx, sequenceRng([0.26]));
        expect(steady.combat.player.ap).toBe(3);
        expect(steady.combat.player.hp).toBe(100);
    });

    test('Vacuum: oxygen -1 per round, then 10% max HP per round at 0', () => {
        const { ctx, combat } = start(['Statue'], { environment: 'Vacuum', oxygen: 2 });
        const r1 = endPlayerTurn(combat, ctx, HALF);
        expect(r1.combat.oxygen).toBe(1);
        expect(r1.combat.player.hp).toBe(100);
        const r2 = endPlayerTurn(r1.combat, ctx, HALF);
        expect(r2.combat.oxygen).toBe(0);
        expect(r2.combat.player.hp).toBe(90);
        expect(ofType(r2.events, 'oxygen')).toHaveLength(1);
        expect(endPlayerTurn(r2.combat, ctx, HALF).combat.player.hp).toBe(80);
    });

    test('Vacuum without oxygen in the context throws', () => {
        const { ctx, combat } = start(['Statue'], { environment: 'Vacuum', oxygen: null });
        expect(() => endPlayerTurn(combat, ctx, HALF)).toThrow(/oxygen/i);
    });

    test('Solar Radiation costs 1 Momentum at round end', () => {
        const { ctx, combat } = start(['Statue'], { environment: 'Solar Radiation' });
        const warm = tweak(combat, d => { d.player.momentum = 3; });
        expect(endPlayerTurn(warm, ctx, HALF).combat.player.momentum).toBe(2);
        const cold = tweak(combat, d => { d.player.momentum = 0; });
        expect(endPlayerTurn(cold, ctx, HALF).combat.player.momentum).toBe(0);
    });

    test('Emergency Nanites heals once below 20% HP', () => {
        const { ctx, combat } = start(['Statue'], { passives: { emergencyHeal: 40 } });
        const low = tweak(combat, d => { d.player.hp = 15; });
        const first = endPlayerTurn(low, ctx, HALF);
        expect(first.combat.player.hp).toBe(55);
        expect(first.combat.player.emergencyUsed).toBe(true);
        const again = tweak(first.combat, d => { d.player.hp = 10; });
        expect(endPlayerTurn(again, ctx, HALF).combat.player.hp).toBe(10);
        const healthy = tweak(combat, d => { d.player.hp = 20; });
        expect(endPlayerTurn(healthy, ctx, HALF).combat.player.emergencyUsed).toBe(false);
    });
});

describe('waves and endings', () => {
    test('next wave spawns with intents and fresh uids; win after the last wave', () => {
        const { ctx, combat } = start(null, {}, { enemies: undefined, waves: [['Grunt'], ['Grunt', 'Grunt']] });
        const ready = tweak(combat, d => { d.enemies[0].hp = 1; });
        const killed = act(ready, 'attack', ctx);
        expect(ofType(killed.events, 'wave')).toHaveLength(1);
        expect(killed.combat.waveIndex).toBe(1);
        expect(killed.combat.enemies.map(e => e.uid)).toEqual(['e2', 'e3']);
        killed.combat.enemies.forEach(e => expect(e.intent).not.toBeNull());
        expect(killed.combat.player.targetUid).toBe('e2');
        expect(killed.combat.defeated).toEqual([
            { uid: 'e1', name: 'Grunt', rewardXp: 40, drops: [], isBoss: false, surrendered: false }
        ]);
        expect(killed.combat.phase).toBe('player');

        const weak = tweak(killed.combat, d => { d.enemies.forEach(e => { e.hp = 1; }); });
        const one = act(weak, 'attack', ctx);
        expect(one.combat.outcome).toBeNull();
        const win = act(one.combat, 'attack', ctx);
        expect(win.combat.outcome).toMatchObject({ type: 'win', companionDowned: false, companionSaved: false });
        expect(win.combat.outcome.defeated.map(d => d.uid)).toEqual(['e1', 'e2', 'e3']);
        expect(win.combat.outcome.flags).toEqual({ setFlags: {}, incFlags: {}, reputation: {} });
        expect(win.combat.phase).toBe('ended');
        expect(ofType(win.events, 'win')).toHaveLength(1);
        expect(() => act(win.combat, 'attack', ctx)).toThrow(/ended/i);
        expect(() => endPlayerTurn(win.combat, ctx, HALF)).toThrow(/ended/i);
    });

    describe('a leader in the second wave', () => {
        const waves = [['Grunt'], ['Grunt', 'Grunt']];
        const clearFirstWave = (combat, ctx) => act(tweak(combat, d => { d.enemies[0].hp = 1; }), 'attack', ctx).combat;

        test('arrives with that wave', () => {
            const { ctx, combat } = start(null, {}, { enemies: undefined, waves, leader: { wave: 1, enemy: 1, hp: 2, attack: 1.5 } });
            expect(combat.enemies[0].isLeader).toBe(false);
            const [add, leader] = clearFirstWave(combat, ctx).enemies;
            expect([add.isLeader, leader.isLeader]).toEqual([false, true]);
            expect(leader.maxHp).toBe(combat.enemies[0].maxHp * 2);
        });

        test('a first-wave leader does not return in the second', () => {
            const { ctx, combat } = start(null, {}, { enemies: undefined, waves, leader: { hp: 2, attack: 1.5 } });
            expect(combat.enemies[0].isLeader).toBe(true);
            expect(clearFirstWave(combat, ctx).enemies.map(e => e.isLeader)).toEqual([false, false]);
        });

        test('a fight saved before leaders existed still gets its next wave', () => {
            const { ctx, combat } = start(null, {}, { enemies: undefined, waves });
            const old = tweak(combat, d => { delete d.leader; d.enemies.forEach(e => { delete e.isLeader; }); });
            expect(clearFirstWave(old, ctx).enemies.map(e => e.uid)).toEqual(['e2', 'e3']);
        });
    });

    test('lose when the player dies in the same step the last enemy dies (Magma onDeath)', () => {
        const { ctx, combat } = start(['Magma']);
        const doomed = tweak(combat, d => { d.enemies[0].hp = 1; d.player.hp = 10; });
        const res = act(doomed, 'attack', ctx);
        expect(res.combat.outcome.type).toBe('lose');
        expect(res.combat.outcome.defeated.map(d => d.uid)).toEqual(['e1']);
        expect(ofType(res.events, 'lose')).toHaveLength(1);
        expect(ofType(res.events, 'win')).toHaveLength(0);
        expect(res.combat.phase).toBe('ended');
    });

    test('DoT tick at round start can win the fight', () => {
        const { ctx, combat } = start(['Grunt']);
        const poisoned = tweak(combat, d => { d.enemies[0].statuses = [{ type: 'poison', damage: 200, duration: 3 }]; });
        const res = endPlayerTurn(poisoned, ctx, HALF);
        expect(res.combat.outcome.type).toBe('win');
        expect(res.combat.outcome.defeated.map(d => d.uid)).toEqual(['e1']);
        expect(ofType(res.events, 'defeated')).toHaveLength(1);
        expect(res.combat.round).toBe(2);
    });

    test('a DoT tick that kills the player is a loss', () => {
        const { ctx, combat } = start(['Statue']);
        const dying = tweak(combat, d => { d.player.hp = 3; d.player.statuses = [{ type: 'poison', damage: 5, duration: 2 }]; });
        const res = endPlayerTurn(dying, ctx, HALF);
        expect(res.combat.outcome.type).toBe('lose');
        expect(res.combat.player.hp).toBe(0);
    });

    test('the enemy phase stops once the player is dead', () => {
        const { ctx, combat } = start(['Grunt', 'Grunt']);
        const frail = tweak(combat, d => { d.player.hp = 5; });
        const res = endPlayerTurn(frail, ctx, HALF);
        expect(res.combat.outcome.type).toBe('lose');
        expect(hitsOn(res.events, 'player')).toHaveLength(1);
    });

    test('a companion kill that clears the wave spawns the next one, which does not act that round', () => {
        const { ctx, combat } = start(null, { companion: COMPANION }, { enemies: undefined, waves: [['Grunt'], ['Grunt']] });
        const ready = tweak(combat, d => { d.enemies[0].hp = 5; });
        const res = endPlayerTurn(ready, ctx, HALF);
        expect(ofType(res.events, 'wave')).toHaveLength(1);
        expect(hitsOn(res.events, 'player')).toHaveLength(0);
        expect(res.combat.enemies.map(e => e.uid)).toEqual(['e2']);
        expect(res.combat.round).toBe(2);
        expect(res.combat.phase).toBe('player');
    });
});

describe('companion targeting', () => {
    test('intents aimed at a downed companion hit the player', () => {
        const { ctx, combat } = start(['Stalker'], { companion: COMPANION });
        expect(combat.enemies[0].intent.target).toEqual({ side: 'companion' });
        const downed = tweak(combat, d => { d.companion = { ...d.companion, hp: 0, downed: true, intent: null, order: null }; });
        const res = endPlayerTurn(downed, ctx, HALF);
        expect(hitsOn(res.events, 'player').map(h => h.amount)).toEqual([36]);
        expect(res.combat.player.hp).toBe(64);
    });

    test('intents aimed at an absent companion hit the player', () => {
        const { ctx, combat } = start(['Grunt']);
        const forced = tweak(combat, d => { d.enemies[0].intent.target = { side: 'companion' }; });
        const res = endPlayerTurn(forced, ctx, HALF);
        expect(res.combat.player.hp).toBe(84);
    });

    test('hits on the companion use its defense and can down it', () => {
        const { ctx, combat } = start(['Brawler'], { companion: COMPANION });
        const res = endPlayerTurn(combat, ctx, HALF);
        expect(hitsOn(res.events, 'companion').map(h => h.amount)).toEqual([97]);
        expect(ofType(res.events, 'companionDowned')).toHaveLength(1);
        expect(res.combat.companion).toMatchObject({ hp: 0, downed: true });
        expect(res.combat.player.hp).toBe(100);
        const win = tweak(res.combat, d => { d.enemies[0].hp = 1; });
        expect(act(win, 'attack', ctx).combat.outcome).toMatchObject({ type: 'win', companionDowned: true });
    });

    test('saved: Vanguard redirect of a companion-targeted intent sets companionSaved once', () => {
        const { ctx, combat } = start(['Stalker'], { companion: COMPANION });
        const vanguard = act(combat, 'stance:Vanguard', ctx);
        const r1 = endPlayerTurn(vanguard.combat, ctx, HALF);
        expect(hitsOn(r1.events, 'player')).toHaveLength(1);
        expect(hitsOn(r1.events, 'companion')).toHaveLength(0);
        expect(ofType(r1.events, 'saved')).toHaveLength(1);
        expect(r1.combat.companionSaved).toBe(true);
        expect(r1.combat.enemies[0].intent.target).toEqual({ side: 'player' });
        const r2 = endPlayerTurn(r1.combat, ctx, HALF);
        expect(hitsOn(r2.events, 'player')).toHaveLength(1);
        expect(ofType(r2.events, 'saved')).toHaveLength(0);
        const done = tweak(r2.combat, d => { d.enemies[0].hp = 1; });
        expect(act(done, 'attack', ctx).combat.outcome.companionSaved).toBe(true);
    });

    test('a taunted weakest-rule intent in Vanguard hits the companion and fires no saved', () => {
        const weakestTpl = tpl('Skirmisher', { moves: [{ id: 'jab', kind: 'attack', label: 'Jab', multiplier: 1, target: 'weakest' }] });
        const ctx = mkCtx({ companion: COMPANION, data: { enemies: [weakestTpl], bosses: [], items: {} } });
        const { combat } = createCombat({ id: 't', enemies: ['Skirmisher'] }, ctx, HALF);
        const taunted = tweak(combat, d => {
            d.player.stance = 'Vanguard';
            d.enemies[0].intent = { ...d.enemies[0].intent, target: { side: 'companion' }, taunted: true };
        });
        const res = endPlayerTurn(taunted, ctx, HALF);
        expect(hitsOn(res.events, 'companion')).toHaveLength(1);
        expect(hitsOn(res.events, 'player')).toHaveLength(0);
        expect(ofType(res.events, 'saved')).toHaveLength(0);
        expect(res.combat.companionSaved).toBe(false);
    });

    test('setTarget recomputes the companion intent, and throws for dead, unknown or ended combats', () => {
        const { ctx, combat } = start(['Grunt', 'Grunt'], { companion: COMPANION });
        const blank = tweak(combat, d => { d.companion.intent = null; });
        expect(setTarget(blank, 'e2', ctx).combat.companion.intent).not.toBeNull();
        expect(() => setTarget(combat, 'nope', ctx)).toThrow();
        const dead = tweak(combat, d => { d.enemies[1].defeated = true; });
        expect(() => setTarget(dead, 'e2', ctx)).toThrow();
        const ended = tweak(combat, d => { d.phase = 'ended'; d.outcome = { type: 'win' }; });
        expect(() => setTarget(ended, 'e1', ctx)).toThrow(/ended/i);
    });

    test('saved: an evade on the companion negates the hit', () => {
        const { ctx, combat } = start(['Stalker'], { companion: COMPANION });
        const smoked = tweak(combat, d => { d.companion.statuses = [{ type: 'evade', charges: 1, duration: 2 }]; });
        const res = endPlayerTurn(smoked, ctx, HALF);
        expect(res.combat.companion.hp).toBe(res.combat.companion.maxHp);
        expect(ofType(res.events, 'evade')).toEqual([{ type: 'evade', target: 'companion', uid: 'e1' }]);
        expect(ofType(res.events, 'saved')).toHaveLength(1);
        expect(res.combat.companionSaved).toBe(true);
    });

    test('an ordered companion strike hits the chosen target and clears the order', () => {
        const { ctx, combat } = start(['Grunt', 'Grunt'], { companion: COMPANION });
        const ordered = act(combat, 'order:strike', ctx, HALF, { targetUid: 'e2' });
        expect(ordered.combat.companion.order).not.toBeNull();
        const res = endPlayerTurn(ordered.combat, ctx, HALF);
        expect(res.combat.enemies[1].hp).toBeLessThan(85);
        expect(res.combat.companion.order).toBeNull();
    });
});

describe('start of fight', () => {
    test('ambushed: the enemy phase runs before the first player phase', () => {
        const { combat, events } = start(['Grunt'], {}, { ambushed: true });
        expect(combat.round).toBe(2);
        expect(combat.phase).toBe('player');
        expect(combat.player.hp).toBe(84);
        expect(combat.player.ap).toBe(3);
        expect(hitsOn(events, 'player')).toHaveLength(1);
    });

    test('a normal start emits nothing and begins in round 1', () => {
        const { combat, events } = start(['Grunt']);
        expect(events).toEqual([]);
        expect(combat).toMatchObject({ round: 1, phase: 'player', companionSaved: false, outcome: null });
        expect(combat.flagsToSet).toEqual({ setFlags: {}, incFlags: {}, reputation: {} });
        expect(combat.enemies[0].intent).toMatchObject({ moveId: 'hit' });
    });

    test('endPlayerTurn outside the player phase throws; setTarget and resolveChoice are exported', () => {
        const { ctx, combat } = start(['Grunt', 'Grunt']);
        expect(() => endPlayerTurn(tweak(combat, d => { d.phase = 'enemy'; }), ctx, HALF)).toThrow();
        const res = setTarget(combat, 'e2', ctx);
        expect(res.combat.player.targetUid).toBe('e2');
        expect(res.events).toEqual([]);
        expect(() => resolveChoice(combat, 'x', ctx, HALF)).toThrow('No choice is pending');
    });
});

describe('purity and serialisation', () => {
    test('engine functions never mutate their inputs', () => {
        const ctx = deepFreeze(mkCtx({ companion: COMPANION, passives: { fleetingShadow: true } }));
        let { combat } = createCombat({ id: 't', waves: [['Grunt', 'Slasher'], ['Brute']] }, ctx, HALF);
        deepFreeze(combat);
        for (let i = 0; i < 12 && !combat.outcome; i++) {
            const res = combat.player.ap > 0 && i % 2 === 0
                ? applyPlayerAction(combat, { id: 'attack' }, ctx, HALF)
                : endPlayerTurn(combat, ctx, HALF);
            combat = deepFreeze(res.combat);
        }
        expect(combat.round).toBeGreaterThan(1);
        const ambush = createCombat({ id: 't', enemies: ['Grunt'], ambushed: true }, ctx, HALF);
        deepFreeze(ambush.combat);
    });

    test('state stays JSON-safe', () => {
        const { ctx, combat } = start(['Grunt', 'Brute'], { companion: COMPANION });
        const c = act(combat, 'attack', ctx).combat;
        expect(JSON.parse(JSON.stringify(c))).toEqual(c);
        const d = endPlayerTurn(c, ctx, HALF).combat;
        expect(JSON.parse(JSON.stringify(d))).toEqual(d);
    });
});

describe('real data smoke test', () => {
    test('a seeded group fight plays to an outcome', () => {
        const ctx = mkCtx({
            data: { enemies: realEnemies, bosses: realBosses, items: {} },
            player: { ...mkCtx().player, hp: 400, maxHp: 400 }
        });
        const rng = seededRng(7);
        let { combat } = createCombat({ id: 's', enemies: ['Corsair Gunner', 'Corsair Medic'] }, ctx, rng);
        for (let i = 0; i < 60 && !combat.outcome; i++) {
            if (combat.player.ap > 0) combat = applyPlayerAction(combat, { id: 'attack' }, ctx, rng).combat;
            else combat = endPlayerTurn(combat, ctx, rng).combat;
        }
        expect(combat.outcome).not.toBeNull();
        expect(combat.phase).toBe('ended');
        expect(JSON.parse(JSON.stringify(combat))).toEqual(combat);
    });
});
