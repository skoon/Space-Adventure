/** @jest-environment node */
import {
    GROUP_BUDGET, BOSS_ADD_SCALE, scaleEnemy, scaleBoss, buildWave, createCombatState, leadEnemyName
} from '../../../systems/combat/encounter.js';
import { COMPANIONS } from '../../../data/companions.js';
import { enemies as realEnemies, bosses as realBosses } from '../../../data/enemies.js';
import { DIFFICULTIES } from '../../../systems/settings.js';
import { sequenceRng, seededRng } from '../../helpers/rng.js';

const deepFreeze = (o) => {
    Object.values(o).forEach(v => { if (v && typeof v === 'object') deepFreeze(v); });
    return Object.freeze(o);
};

const MOVES = [{ id: 'hit', kind: 'attack', label: 'Hit', multiplier: 1, target: 'player', weight: 1 }];
const grunt = { name: 'Grunt', hp: 100, attack: 20, defense: 5, drops: ['Scrap'], role: 'striker', moves: MOVES,
    resistances: { Thermal: 0.5 }, evasion: { Physical: 0.2 }, onDeath: { damage: 5 }, surrender: true };
const medic = { name: 'Medic', hp: 40, attack: 8, defense: 2, drops: ['Gel'], role: 'support', moves: MOVES, hiddenIntent: true };
const tyrant = { id: 'boss_t', name: 'Tyrant', role: 'boss', hp: 200, attack: 30, defense: 10, drops: ['Core'],
    phases: [], moves: MOVES };

const mkCtx = (extra = {}) => ({
    role: 'Warrior', level: 1,
    attributes: { strength: 5, agility: 5, intelligence: 5, charisma: 5 },
    player: { hp: 90, maxHp: 100, attack: 20, defense: 4, maxAp: 3, critChance: 0.1, critMultiplierBonus: 0,
        evasion: 0, damageReduction: 0, damageType: 'Physical' },
    passives: { maxMomentumBonus: 0, startMomentum: 1 },
    cybernetics: { reflexBoosters: false },
    difficulty: { enemyHpModifier: 1, enemyDmgModifier: 1 }, hazardLevel: 1, environment: null, oxygen: null,
    scannerLevel: 0, companion: null, inventory: {},
    data: { enemies: [grunt, medic], bosses: [tyrant], items: [] },
    ...extra
});

const HALF = () => 0.5;

describe('leadEnemyName', () => {
    test.each([
        ['the leader, wherever it stands', { enemies: ['Grunt', 'Medic'], leader: { enemy: 1, hp: 1, attack: 1 } }, 'Medic'],
        ['a leader in a later wave', { waves: [['Grunt'], ['Grunt', 'Medic']], leader: { wave: 1, enemy: 1, hp: 1, attack: 1 } }, 'Medic'],
        ['the first enemy without a leader', { enemies: ['Grunt', 'Medic'] }, 'Grunt'],
        ['the first enemy of the first wave without a leader', { waves: [['Medic'], ['Grunt']] }, 'Medic']
    ])('names %s', (_case, def, expected) => {
        expect(leadEnemyName(def)).toBe(expected);
    });

    test('a definition without enemies throws', () => {
        expect(() => leadEnemyName({ enemies: [] })).toThrow('empty wave');
    });
});

describe('scaleEnemy / scaleBoss', () => {
    test('level 1, hazard 1, difficulty 1, variance rng 0.5 -> template stats', () => {
        const e = scaleEnemy(grunt, mkCtx(), HALF);
        expect(e).toMatchObject({ hp: 100, maxHp: 100, attack: 20, defense: 5, breakMax: 50, breakCurrent: 50, rewardXp: 55 });
    });

    test('scaleEnemy level 3 hp x 1.56; scaleBoss level 3 hp x 1.30', () => {
        const ctx = mkCtx({ level: 3 });
        expect(scaleEnemy(grunt, ctx, HALF)).toMatchObject({ hp: 156, attack: 31, defense: 7, breakMax: 78 });
        expect(scaleBoss(tyrant, ctx, HALF)).toMatchObject({ hp: 260, attack: 39, defense: 10, breakMax: 156 });
    });

    test('hazard and difficulty scale hp and attack; variance spans 0.8 to 1.2', () => {
        const ctx = mkCtx({ hazardLevel: 3, difficulty: { enemyHpModifier: 2, enemyDmgModifier: 0.5 } });
        expect(scaleEnemy(grunt, ctx, HALF)).toMatchObject({ hp: 272, attack: 13, defense: 6 });
        expect(scaleEnemy(grunt, mkCtx(), () => 0).hp).toBe(80);
        expect(scaleBoss(tyrant, mkCtx(), () => 0).hp).toBe(180);
    });

    test('copies combat fields from the template with safe defaults', () => {
        const e = scaleEnemy(grunt, mkCtx(), HALF);
        expect(e).toMatchObject({
            name: 'Grunt', role: 'striker', moves: MOVES, pattern: 'weighted', patternIndex: 0, usedMoves: [], charge: null, phaseIndex: 0,
            resistances: { Thermal: 0.5 }, evasion: { Physical: 0.2 }, onDeath: { damage: 5 }, surrender: true,
            hiddenIntent: false, surrenderOffered: false, drops: ['Scrap'], isBoss: false,
            defeated: false, surrendered: false, statuses: [], intent: null
        });
        const plain = scaleEnemy(medic, mkCtx(), HALF);
        expect(plain).toMatchObject({ resistances: null, evasion: null, onDeath: null, surrender: false, hiddenIntent: true });
    });

    test('boss is flagged isBoss and rewards x3', () => {
        const b = scaleBoss(tyrant, mkCtx(), HALF);
        expect(b.isBoss).toBe(true);
        expect(b.rewardXp).toBe(Math.floor(30 * 2 + 10 * 3) * 3);
    });
});

// Ported from the retired tests/verify_difficulty.test.js: the settings presets, fed in as context.difficulty.
describe('difficulty presets', () => {
    const raider = { name: 'Raider', hp: 100, attack: 20, defense: 0, role: 'striker', moves: MOVES };
    const SPAWNS = 100;

    function spawnAverages(preset) {
        const { enemyHpModifier, enemyDmgModifier } = preset;
        const ctx = mkCtx({ difficulty: { enemyHpModifier, enemyDmgModifier } });
        const rng = seededRng(11);
        const spawned = Array.from({ length: SPAWNS }, () => scaleEnemy(raider, ctx, rng));
        return { hp: spawned.reduce((sum, e) => sum + e.hp, 0) / SPAWNS, attack: spawned[0].attack };
    }

    test('Easy scales enemy HP and attack down to 70%', () => {
        expect(DIFFICULTIES.EASY).toMatchObject({ id: 'easy', enemyHpModifier: 0.7, enemyDmgModifier: 0.7 });
        const { hp, attack } = spawnAverages(DIFFICULTIES.EASY);
        expect(hp).toBeGreaterThan(60);
        expect(hp).toBeLessThan(80);
        expect(attack).toBe(14);
    });

    test('Hard scales enemy HP and attack up to 130%', () => {
        expect(DIFFICULTIES.HARD).toMatchObject({ id: 'hard', enemyHpModifier: 1.3, enemyDmgModifier: 1.3 });
        const { hp, attack } = spawnAverages(DIFFICULTIES.HARD);
        expect(hp).toBeGreaterThan(120);
        expect(hp).toBeLessThan(140);
        expect(attack).toBe(26);
    });
});

describe('buildWave', () => {
    test('single enemy is unmodified; uid starts at e1', () => {
        const [e] = buildWave(['Grunt'], mkCtx(), HALF);
        expect(e).toMatchObject({ uid: 'e1', hp: 100, attack: 20 });
    });

    test('group of 3: sum(hp x attack) within [1.3, 1.6] x one scaled enemy', () => {
        const ctx = mkCtx();
        const one = scaleEnemy(grunt, ctx, HALF);
        const wave = buildWave(['Grunt', 'Grunt', 'Grunt'], ctx, HALF);
        const sum = wave.reduce((s, e) => s + e.hp * e.attack, 0);
        const ratio = sum / (one.hp * one.attack);
        expect(ratio).toBeGreaterThanOrEqual(1.3);
        expect(ratio).toBeLessThanOrEqual(1.6);
    });

    test('group scaling floors hp/attack and recomputes break; rewardXp from final stats', () => {
        const [a, b] = buildWave(['Grunt', 'Medic'], mkCtx(), HALF);
        const f = Math.sqrt(GROUP_BUDGET / 2);
        expect(a.hp).toBe(Math.floor(100 * f));
        expect(a.attack).toBe(Math.floor(20 * f));
        expect(a).toMatchObject({ maxHp: a.hp, breakMax: Math.floor(a.hp * 0.5), breakCurrent: Math.floor(a.hp * 0.5) });
        expect(a.rewardXp).toBe(a.attack * 2 + a.defense * 3);
        expect(b.hp).toBe(Math.floor(40 * f));
    });

    test('boss adds are scaled by 0.6; the boss is not', () => {
        const [boss, add] = buildWave(['Tyrant', 'Grunt'], mkCtx(), HALF);
        expect(boss).toMatchObject({ hp: 200, attack: 30, breakMax: 120 });
        expect(add).toMatchObject({ hp: Math.floor(100 * BOSS_ADD_SCALE), attack: Math.floor(20 * BOSS_ADD_SCALE) });
        expect(add.breakMax).toBe(Math.floor(add.hp * 0.5));
    });

    test('variance draws are taken in spawn order', () => {
        const wave = buildWave(['Grunt', 'Grunt'], mkCtx(), sequenceRng([0, 1]));
        expect(wave[0].hp).toBeLessThan(wave[1].hp);
    });

    test('unknown enemy name throws', () => {
        expect(() => buildWave(['Nope'], mkCtx(), HALF)).toThrow(/Unknown enemy: Nope/);
    });
});

describe('leaders', () => {
    const LEADER = { wave: 0, enemy: 1, hp: 2, attack: 1.5 };

    test('the leader takes its own multipliers and skips the group cut; the others drop to 0.6', () => {
        const [add, leader] = buildWave(['Grunt', 'Grunt'], mkCtx(), HALF, 1, LEADER);
        expect(leader).toMatchObject({
            uid: 'e2', isLeader: true, hp: 200, maxHp: 200, attack: 30, defense: 5, breakMax: 100, breakCurrent: 100
        });
        expect(add).toMatchObject({ uid: 'e1', isLeader: false, hp: 60, maxHp: 60, attack: 12, breakMax: 30 });
    });

    test('in a boss fight only the boss is multiplied, and it keeps the boss break gauge', () => {
        const [boss, add] = buildWave(['Tyrant', 'Grunt'], mkCtx(), HALF, 1, { ...LEADER, enemy: 0, hp: 1 });
        expect(boss).toMatchObject({ isLeader: true, isBoss: true, hp: 200, attack: 45, breakMax: 120 });
        expect(add).toMatchObject({ isLeader: false, hp: 60, attack: 12 });
    });

    test.each([
        ['a group', ['Grunt', 'Medic', 'Grunt']], ['a boss fight', ['Tyrant', 'Grunt']], ['a lone enemy', ['Grunt', 'Grunt'].slice(1)]
    ])('XP is what the same enemies pay without a leader: %s', (_, names) => {
        const xp = wave => wave.map(e => e.rewardXp);
        const leader = { ...LEADER, enemy: 0 };
        expect(xp(buildWave(names, mkCtx(), HALF, 1, leader))).toEqual(xp(buildWave(names, mkCtx(), HALF)));
    });

    test('createCombatState applies a first-wave leader; wave and enemy default to 0', () => {
        const c = createCombatState({ title: 'T', enemies: ['Grunt', 'Grunt'], leader: { hp: 2, attack: 1.5 } }, mkCtx(), HALF);
        expect(c.leader).toEqual({ wave: 0, enemy: 0, hp: 2, attack: 1.5 });
        expect(c.enemies.map(e => e.isLeader)).toEqual([true, false]);
    });

    test('a leader in a later wave leaves the first wave alone', () => {
        const waves = [['Grunt', 'Grunt'], ['Grunt', 'Grunt']];
        const plain = createCombatState({ title: 'T', waves }, mkCtx(), HALF);
        const led = createCombatState({ title: 'T', waves, leader: { ...LEADER, wave: 1 } }, mkCtx(), HALF);
        expect(led.enemies).toEqual(plain.enemies);
        expect(plain.leader).toBeNull();
    });

    test.each([
        ['wave out of range', { wave: 1 }], ['enemy out of range', { enemy: 2 }], ['negative enemy', { enemy: -1 }],
        ['zero hp', { hp: 0 }], ['missing hp', { hp: undefined }], ['negative attack', { attack: -1 }], ['attack not a number', { attack: '2' }]
    ])('a bad leader throws: %s', (_, bad) => {
        const make = () => createCombatState({ title: 'T', enemies: ['Grunt', 'Grunt'], leader: { ...LEADER, ...bad } }, mkCtx(), HALF);
        expect(make).toThrow(/leader/i);
    });
});

describe('createCombatState', () => {
    const def = { id: 'enc1', title: 'T', enemies: ['Grunt', 'Medic'] };

    test('initial state: round, phase, player, intents, script defaults', () => {
        const c = createCombatState(def, mkCtx(), seededRng(1));
        expect(c).toMatchObject({
            encounterId: 'enc1', round: 1, phase: 'player', waveIndex: 0, ambushed: false, faction: null,
            waves: [['Grunt', 'Medic']], defeated: [], firedBeats: [], usedEnvironment: [], oxygen: null,
            log: [], pendingChoice: null, flagsToSet: {}, outcome: null, companion: null,
            script: { beats: [], environment: [], phaseLines: {}, offer: null, surrender: null }
        });
        expect(c.enemies.map(e => e.uid)).toEqual(['e1', 'e2']);
        expect(c.enemies.every(e => e.intent && e.intent.moveId === 'hit')).toBe(true);
        expect(c.player).toMatchObject({
            hp: 90, maxHp: 100, ap: 3, maxAp: 3, momentum: 1, maxMomentum: 5, stance: 'Neutral', statuses: [],
            targetUid: 'e1', roundFlags: { assist: false, readDefense: false, siphon: false, freeAction: false },
            targetLockStacks: 0, apBonusNextRound: 0, emergencyUsed: false
        });
    });

    test('script, faction and ambushed are copied from the definition; id may be absent', () => {
        const script = {
            beats: [{ id: 'b' }], environment: [{ id: 'v' }], phaseLines: { 1: 'x' }, offer: { o: 1 }, surrender: { s: 1 }
        };
        const c = createCombatState({ title: 'T', enemies: ['Grunt'], faction: 'corsairs', ambushed: true, ...script }, mkCtx(), HALF);
        expect(c.encounterId).toBeNull();
        expect(c).toMatchObject({ faction: 'corsairs', ambushed: true, phase: 'enemy', script });
    });

    test('waves: only wave 0 is spawned', () => {
        const c = createCombatState({ title: 'T', waves: [['Grunt'], ['Medic', 'Medic']] }, mkCtx(), HALF);
        expect(c.enemies.map(e => e.name)).toEqual(['Grunt']);
        expect(c.waves).toEqual([['Grunt'], ['Medic', 'Medic']]);
    });

    test('reflex boosters: +1 AP when rng < .35, none otherwise; no roll without the cybernetic', () => {
        const ctx = mkCtx({ cybernetics: { reflexBoosters: true } });
        // variance, reflex roll, intent roll
        expect(createCombatState({ title: 'T', enemies: ['Grunt'] }, ctx, sequenceRng([0.5, 0.34, 0.5])).player.ap).toBe(4);
        expect(createCombatState({ title: 'T', enemies: ['Grunt'] }, ctx, sequenceRng([0.5, 0.35, 0.5])).player.ap).toBe(3);
        // variance + intent only: a third draw would throw
        expect(createCombatState({ title: 'T', enemies: ['Grunt'] }, mkCtx(), sequenceRng([0.5, 0.5])).player.ap).toBe(3);
    });

    test('companion unit is created and given an intent', () => {
        const ctx = mkCtx({
            companion: { id: 'vance', name: 'Vance', level: 1, abilityValue: 5, combat: COMPANIONS.vance.combat }
        });
        const c = createCombatState(def, ctx, seededRng(2));
        expect(c.companion).toMatchObject({ id: 'vance', downed: false });
        expect(c.companion.intent).not.toBeNull();
    });

    test('intents can target the companion (weakest) once it exists', () => {
        const weakest = { ...grunt, moves: [{ ...MOVES[0], target: 'weakest' }] };
        const ctx = mkCtx({
            companion: { id: 'vance', name: 'Vance', level: 1, abilityValue: 5, combat: COMPANIONS.vance.combat },
            data: { enemies: [weakest], bosses: [], items: [] }
        });
        const c = createCombatState({ title: 'T', enemies: ['Grunt'] }, ctx, HALF);
        expect(['player', 'companion']).toContain(c.enemies[0].intent.target.side);
    });

    test('does not mutate the context and output is JSON-safe', () => {
        const ctx = deepFreeze(mkCtx());
        const c = createCombatState(def, ctx, seededRng(3));
        expect(JSON.parse(JSON.stringify(c))).toEqual(c);
    });

    test('rewardXp from spawn stats and unique uids across waves', () => {
        const ctx = mkCtx();
        const first = buildWave(['Grunt', 'Medic'], ctx, HALF);
        const second = buildWave(['Medic'], ctx, HALF, 3);
        const uids = [...first, ...second].map(e => e.uid);
        expect(new Set(uids).size).toBe(3);
        expect(second[0].uid).toBe('e3');
    });

    test('invalid definitions throw: both, neither, unknown enemy', () => {
        expect(() => createCombatState({ title: 'T', enemies: ['Grunt'], waves: [['Grunt']] }, mkCtx(), HALF)).toThrow(/exactly one/);
        expect(() => createCombatState({ title: 'T' }, mkCtx(), HALF)).toThrow(/exactly one/);
        expect(() => createCombatState({ title: 'T', enemies: ['Nope'] }, mkCtx(), HALF)).toThrow(/Unknown enemy/);
    });

    test('real data: every enemy and boss spawns with an intent', () => {
        const ctx = mkCtx({ data: { enemies: realEnemies, bosses: realBosses, items: [] } });
        for (const t of [...realEnemies, ...realBosses]) {
            const c = createCombatState({ title: 'T', enemies: [t.name] }, ctx, seededRng(4));
            expect(c.enemies[0].intent).not.toBeNull();
            expect(c.enemies[0].isBoss).toBe(realBosses.includes(t));
        }
    });
});
