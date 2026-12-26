import { chooseIntent } from './intents.js';
import { createCompanionUnit, chooseCompanionIntent } from './companion-ai.js';
import { startingMomentum, maxMomentum } from './momentum.js';

export const GROUP_BUDGET = 1.45;
export const BOSS_ADD_SCALE = 0.6;
const REFLEX_CHANCE = 0.35;

const isBossName = (name, context) => context.data.bosses.some(b => b.name === name);

function findTemplate(name, context) {
    const template = context.data.enemies.find(e => e.name === name) || context.data.bosses.find(b => b.name === name);
    if (!template) throw new Error(`Unknown enemy: ${name}`);
    return template;
}

function difficultyOf(context) {
    return context.difficulty;
}

function levelScaleOf(context, perLevel) {
    return 1 + (context.level - 1) * perLevel;
}

const rewardXpOf = (enemy) => Math.floor(enemy.attack * 2 + enemy.defense * 3) * (enemy.isBoss ? 3 : 1);

function combatFields(template, stats, isBoss) {
    return {
        name: template.name,
        role: template.role,
        ...stats,
        maxHp: stats.hp,
        breakMax: stats.breakMax,
        breakCurrent: stats.breakMax,
        statuses: [],
        intent: null,
        moves: template.moves,
        pattern: template.pattern ?? 'weighted',
        patternIndex: 0,
        usedMoves: [],
        charge: null,
        phaseIndex: 0,
        resistances: template.resistances ?? null,
        evasion: template.evasion ?? null,
        onDeath: template.onDeath ?? null,
        surrender: template.surrender ?? false,
        hiddenIntent: template.hiddenIntent ?? false,
        surrenderOffered: false,
        drops: template.drops ?? [],
        isBoss,
        isLeader: false,
        defeated: false,
        surrendered: false
    };
}

export function scaleEnemy(template, context, rng) {
    const difficulty = difficultyOf(context);
    const hazardScale = 1 + (context.hazardLevel - 1) * 0.18;
    const scale = levelScaleOf(context, 0.28) * hazardScale;
    const variance = 0.8 + rng() * 0.4;
    const hp = Math.floor(template.hp * variance * difficulty.enemyHpModifier * scale);
    const stats = {
        hp,
        attack: Math.floor(template.attack * difficulty.enemyDmgModifier * scale),
        defense: Math.floor((template.defense || 0) * scale),
        breakMax: Math.floor(hp * 0.5)
    };
    const enemy = combatFields(template, stats, false);
    return { ...enemy, rewardXp: rewardXpOf(enemy) };
}

export function scaleBoss(template, context, rng) {
    const difficulty = difficultyOf(context);
    const scale = levelScaleOf(context, 0.15);
    const variance = 0.9 + rng() * 0.2;
    const hp = Math.floor(template.hp * variance * difficulty.enemyHpModifier * scale);
    const stats = {
        hp,
        attack: Math.floor(template.attack * difficulty.enemyDmgModifier * scale),
        defense: template.defense || 0,
        breakMax: Math.floor(hp * 0.6)
    };
    const boss = combatFields(template, stats, true);
    return { ...boss, rewardXp: rewardXpOf(boss) };
}

function rescale(enemy, factor, attackFactor = factor) {
    const hp = Math.floor(enemy.hp * factor);
    const breakMax = Math.floor(hp * (enemy.isBoss ? 0.6 : 0.5));
    const rescaled = {
        ...enemy, hp, maxHp: hp, attack: Math.floor(enemy.attack * attackFactor), breakMax, breakCurrent: breakMax
    };
    return { ...rescaled, rewardXp: rewardXpOf(rescaled) };
}

function applyGroupBudget(enemies) {
    if (enemies.some(e => e.isBoss)) {
        return enemies.map(e => (e.isBoss ? e : rescale(e, BOSS_ADD_SCALE)));
    }
    if (enemies.length > 1) {
        const factor = Math.sqrt(GROUP_BUDGET / enemies.length);
        return enemies.map(e => rescale(e, factor));
    }
    return enemies;
}

// One strong enemy and weaker followers. XP is still what the wave pays without a leader, so levelling pace stays put.
function applyLeader(scaled, budgeted, leader) {
    return scaled.map((e, i) => {
        const isLeader = i === leader.enemy;
        const unit = isLeader ? rescale(e, leader.hp, leader.attack) : rescale(e, BOSS_ADD_SCALE);
        return { ...unit, isLeader, rewardXp: budgeted[i].rewardXp };
    });
}

/** The leader to build wave `waveIndex` with, or null. Fights saved before leaders existed have none. */
export function leaderOfWave(leader, waveIndex) {
    return leader && leader.wave === waveIndex ? leader : null;
}

export function buildWave(names, context, rng, firstUid = 1, leader = null) {
    const scaled = names.map(name => {
        const template = findTemplate(name, context);
        return isBossName(name, context) ? scaleBoss(template, context, rng) : scaleEnemy(template, context, rng);
    });
    const budgeted = applyGroupBudget(scaled);
    const wave = leader ? applyLeader(scaled, budgeted, leader) : budgeted;
    return wave.map((e, i) => ({ ...e, uid: `e${firstUid + i}` }));
}

function validateDef(def) {
    const hasEnemies = Array.isArray(def.enemies);
    const hasWaves = Array.isArray(def.waves);
    if (hasEnemies === hasWaves) throw new Error('Encounter definition needs exactly one of enemies or waves');
    const waves = hasWaves ? def.waves : [def.enemies];
    if (waves.length === 0 || waves.some(w => w.length === 0)) throw new Error('Encounter definition has an empty wave');
    return waves;
}

const isMultiplier = (value) => Number.isFinite(value) && value > 0;

function leaderFrom(def, waves) {
    if (!def.leader) return null;
    const leader = { wave: 0, enemy: 0, ...def.leader };
    const wave = waves[leader.wave];
    if (!wave || !wave[leader.enemy]) throw new Error(`Encounter leader names no enemy: ${JSON.stringify(leader)}`);
    if (!isMultiplier(leader.hp) || !isMultiplier(leader.attack)) {
        throw new Error(`Encounter leader needs hp and attack multipliers above 0: ${JSON.stringify(leader)}`);
    }
    return leader;
}

/** The enemy that stands for the encounter: its leader, or the first enemy when it has none. */
export function leadEnemyName(def) {
    const waves = validateDef(def);
    const { wave, enemy } = leaderFrom(def, waves) || { wave: 0, enemy: 0 };
    return waves[wave][enemy];
}

function createPlayer(context, enemies, rng) {
    const reflex = context.cybernetics.reflexBoosters && rng() < REFLEX_CHANCE ? 1 : 0;
    return {
        hp: context.player.hp, maxHp: context.player.maxHp,
        ap: context.player.maxAp + reflex, maxAp: context.player.maxAp,
        momentum: startingMomentum(context), maxMomentum: maxMomentum(context, 'Neutral'),
        stance: 'Neutral', statuses: [], targetUid: enemies[0].uid,
        roundFlags: { assist: false, readDefense: false, siphon: false, freeAction: false },
        targetLockStacks: 0, apBonusNextRound: 0, emergencyUsed: false
    };
}

export function createCombatState(encounterDef, context, rng) {
    const waves = validateDef(encounterDef);
    const leader = leaderFrom(encounterDef, waves);
    const wave = buildWave(waves[0], context, rng, 1, leaderOfWave(leader, 0));
    const player = createPlayer(context, wave, rng);
    let combat = {
        encounterId: encounterDef.id ?? null,
        round: 1,
        phase: encounterDef.ambushed ? 'enemy' : 'player',
        waves, waveIndex: 0, leader,
        ambushed: Boolean(encounterDef.ambushed),
        faction: encounterDef.faction ?? null,
        player,
        companion: createCompanionUnit(context),
        enemies: wave,
        defeated: [],
        script: {
            beats: encounterDef.beats ?? [], environment: encounterDef.environment ?? [],
            phaseLines: encounterDef.phaseLines ?? {}, offer: encounterDef.offer ?? null,
            surrender: encounterDef.surrender ?? null
        },
        firedBeats: [], usedEnvironment: [],
        oxygen: context.oxygen,
        log: [], pendingChoice: null, flagsToSet: {}, outcome: null
    };
    for (const enemy of wave) {
        const chosen = chooseIntent(enemy, combat, context, rng);
        combat = { ...combat, enemies: combat.enemies.map(e => (e.uid === enemy.uid ? chosen : e)) };
    }
    if (combat.companion) {
        combat = { ...combat, companion: { ...combat.companion, intent: chooseCompanionIntent(combat, context) } };
    }
    return combat;
}
