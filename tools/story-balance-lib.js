// Plays the main-story fights with a player built the way a real one is by then: levels, spent points, skills, gear.
import { createCombat, applyPlayerAction, endPlayerTurn, setTarget } from '../systems/combat/engine.js';
import { isTelegraphed } from '../systems/combat/intents.js';
import { hasStatus } from '../systems/combat/statuses.js';
import { weaponDamageType } from '../systems/combat/damage.js';
import { SKILL_TREES } from '../systems/skills.js';
import { DIFFICULTIES } from '../systems/settings.js';
import { getCompanionAbilityValue } from '../systems/companions.js';
import { ENCOUNTERS } from '../data/encounters.js';
import { enemies, bosses } from '../data/enemies.js';
import { items } from '../data/items.js';
import { locations } from '../data/locations.js';
import { COMPANIONS } from '../data/companions.js';
import { CLASS_KITS, COMBAT_ACTIONS } from '../data/class-kits.js';
import { ROLES, ROLE_STATS, mulberry32, hashSeed, enabledActions, incomingHits, settleChoice } from './combat-balance-lib.js';

const perClass = (Warrior, Rogue, Scientist) => ({ Warrior, Rogue, Scientist });
const shared = (id) => perClass(id, id, id);
const NO_GEAR = [];
const MID_GEAR = ['Laser Blade', 'Titanium Plating'];

// Levels follow tools/story-xp.js; gear is what Act II rewards can buy by the finale.
export const STORY_FIGHTS = [
    { id: 'scout', encounters: perClass('story01_patrol_warrior', 'story01_patrol_rogue', 'story01_patrol'),
        level: 1, planet: 'terra_prime', gear: NO_GEAR, companion: false },
    { id: 'mainframe', encounters: perClass('branch01_sweep_warrior', 'branch01_sweep_rogue', 'branch01_sweep'),
        level: 2, planet: 'terra_prime', gear: NO_GEAR, companion: false },
    { id: 'fed_raiders', encounters: perClass('act2_fed_raiders_warrior', 'act2_fed_raiders', 'act2_fed_raiders_scientist'),
        level: 3, planet: 'terra_prime', gear: NO_GEAR, companion: true },
    { id: 'fed_hangar', encounters: shared('act2_fed_hangar_ambush'), level: 4, planet: 'terra_prime', gear: NO_GEAR, companion: true },
    { id: 'fed_xylar', encounters: shared('act2_fed_finale'), level: 4, planet: 'terra_prime', gear: MID_GEAR, companion: true },
    { id: 'cor_vault', encounters: shared('act2_cor_security_overload'), level: 3, planet: 'xylo_delta', gear: NO_GEAR, companion: true },
    { id: 'cor_sandworm', encounters: shared('act2_cor_finale'), level: 4, planet: 'xylo_delta', gear: MID_GEAR, companion: true },
    { id: 'syn_purge', encounters: shared('act2_syn_radiation_purge'), level: 3, planet: 'norkon_outpost', gear: NO_GEAR, companion: true },
    { id: 'syn_raid', encounters: shared('act2_syn_finale'), level: 4, planet: 'norkon_outpost', gear: MID_GEAR, companion: true },
    { id: 'summit', encounters: shared('act3_summit_guardian'), level: 5, planet: 'nebula_outpost', gear: MID_GEAR, companion: true }
];

const MAX_ROUNDS = 40;
const MAX_ACTIONS_PER_TURN = 20; // spin guard, as in combat-balance-lib.js
const HEAL_ITEM = 'Nano Stimpack';
const HEAL_BELOW = 0.45;
const DEFEND_AT = 0.2; // incoming damage as a share of current health
const BASE_AP = 3;

// One skill point per level-up, spent in this order.
const SKILL_ORDER = {
    Warrior: ['warrior_heavy_strikes', 'warrior_toughness', 'warrior_adrenaline', 'warrior_bloodlust'],
    Rogue: ['rogue_lethality', 'rogue_evasion', 'rogue_opportunist', 'rogue_shadowstrike'],
    Scientist: ['sci_energymatrix', 'sci_overload_boost', 'sci_overload', 'sci_fieldmedic']
};
// Mirrors CRIT_BASE in systems/combat/player-chances.js.
const CRIT_BASE = { Warrior: 0.15, Rogue: 0.25, Scientist: 0.15 };

// --- The player ---------------------------------------------------------------

// 5 points per level-up (gainXp): 40% attack, 30% defense, the rest health at +5 HP a point.
function spentPoints(levelUps) {
    const points = levelUps * 5;
    const attack = Math.round(points * 0.4);
    const defense = Math.round(points * 0.3);
    return { attack, defense, hp: (points - attack - defense) * 5 };
}

const gearStat = (gear, stat) => gear.reduce((sum, name) => sum + (items[name].stats[stat] || 0), 0);

function skillBonus(role, skills, stat) {
    return SKILL_TREES[role].filter(s => skills.includes(s.id)).reduce((sum, s) => sum + ((s.bonus && s.bonus[stat]) || 0), 0);
}

function companionFor(id) {
    if (id === null) return null;
    const companion = COMPANIONS[id];
    if (!companion) throw new Error(`Unknown companion: ${id}`);
    return { id, name: companion.name, level: 1, abilityValue: getCompanionAbilityValue(id, 1), combat: companion.combat };
}

function playerFor(role, { level, gear }, skills) {
    const base = ROLE_STATS[role];
    const points = spentPoints(level - 1);
    const bonus = (stat) => skillBonus(role, skills, stat);
    const maxHp = base.hp + (level - 1) * 5 + points.hp;
    return {
        hp: maxHp, maxHp,
        attack: base.attack + points.attack + gearStat(gear, 'attack') + bonus('attack'),
        defense: base.defense + points.defense + gearStat(gear, 'defense') + bonus('defense'),
        maxAp: BASE_AP + bonus('maxAp'), critChance: CRIT_BASE[role] + bonus('critChance'), critMultiplierBonus: 0,
        evasion: bonus('dodgeChance'), damageReduction: 0,
        damageType: weaponDamageType(items, gear.find(name => items[name].type === 'weapon'))
    };
}

function passivesFor(role, skills) {
    const bonus = (stat) => skillBonus(role, skills, stat);
    const matrix = skills.includes('sci_energymatrix') ? 1 : 0;
    return {
        healOnKill: bonus('healOnKill'), healMultiplier: bonus('healMultiplier'), opportunistDmg: bonus('opportunistDmg'),
        plasmaDmgMultiplier: bonus('plasmaDmgMultiplier'), maxMomentumBonus: matrix, startMomentum: matrix
    };
}

export function buildStoryContext(role, fight, { difficulty = 'NORMAL', companion = 'vance' } = {}) {
    const setting = DIFFICULTIES[difficulty];
    if (!setting) throw new Error(`Unknown difficulty: ${difficulty}`);
    const { strength, agility, intelligence, charisma } = ROLE_STATS[role];
    const skills = SKILL_ORDER[role].slice(0, fight.level - 1);
    return {
        role, level: fight.level, attributes: { strength, agility, intelligence, charisma },
        player: playerFor(role, fight, skills), passives: passivesFor(role, skills), skills, specs: [],
        cybernetics: { reflexBoosters: false }, instability: 0,
        difficulty: { enemyHpModifier: setting.enemyHpModifier, enemyDmgModifier: setting.enemyDmgModifier },
        hazardLevel: locations[fight.planet].hazardLevel, environment: null, oxygen: null, scannerLevel: 0, standing: {},
        companion: fight.companion ? companionFor(companion) : null,
        inventory: { [HEAL_ITEM]: 1 }, data: { enemies, bosses, items }
    };
}

// --- How it plays --------------------------------------------------------------

const living = (combat) => combat.enemies.filter(e => !e.defeated && !e.surrendered && e.hp > 0);
const targetOf = (combat) => combat.enemies.find(e => e.uid === combat.player.targetUid);
const byId = (actions, id) => actions.find(a => a.id === id) || null;

function healIfHurt(actions, combat) {
    const { hp, maxHp } = combat.player;
    return hp < HEAL_BELOW * maxHp ? byId(actions, `item:${HEAL_ITEM}`) : null;
}

function strongestAttack(actions) {
    const specials = actions.filter(a => COMBAT_ACTIONS[a.id] && COMBAT_ACTIONS[a.id].damage && COMBAT_ACTIONS[a.id].momentum > 0);
    return specials.sort((a, b) => b.momentum - a.momentum)[0] || null;
}

function defendIfThreatened(actions, combat, context, turn) {
    if (turn.defended || hasStatus(combat.player, 'blocking') || hasStatus(combat.player, 'evade')) return null;
    const hits = incomingHits(combat, context);
    const hidden = living(combat).some(e => !isTelegraphed(e, combat, context));
    const total = hits.reduce((sum, h) => sum + h.total, 0);
    if (!hidden && total < DEFEND_AT * combat.player.hp) return null;
    turn.defended = true;
    return byId(actions, !hidden && hits.length === 1 && !hits[0].multi ? 'dodge' : 'block');
}

function setUpOnce(actions, combat, context, turn) {
    if (turn.setUp) return null;
    const setup = CLASS_KITS[context.role].map(id => byId(actions, id))
        .find(a => a && COMBAT_ACTIONS[a.id].setup && !hasStatus(targetOf(combat), COMBAT_ACTIONS[a.id].setup));
    if (setup) turn.setUp = true;
    return setup || null;
}

// Followers first: whoever is charging a big hit, else the weakest. The boss comes last.
function carefulTarget(combat) {
    const followers = living(combat).filter(e => !e.isBoss);
    return followers.sort((a, b) => Number(Boolean(b.charge)) - Number(Boolean(a.charge)) || a.hp - b.hp)[0] || null;
}

const POLICY_FUNCTIONS = {
    attackOnly: {
        target: () => null,
        act: (actions, combat) => healIfHurt(actions, combat) || strongestAttack(actions) || byId(actions, 'attack')
    },
    careful: {
        target: carefulTarget,
        act: (actions, combat, context, turn) => healIfHurt(actions, combat) || defendIfThreatened(actions, combat, context, turn)
            || strongestAttack(actions) || setUpOnce(actions, combat, context, turn) || byId(actions, 'attack')
    }
};
export const POLICIES = Object.fromEntries(Object.keys(POLICY_FUNCTIONS).map(name => [name, name]));

// --- Fight loop ------------------------------------------------------------------

function retarget(combat, policy, context) {
    const wanted = combat.outcome ? null : policy.target(combat);
    return wanted && wanted.uid !== combat.player.targetUid ? setTarget(combat, wanted.uid, context).combat : combat;
}

function playTurn(combat, policy, context, rng) {
    const turn = { defended: false, setUp: false };
    let current = retarget(combat, policy, context);
    for (let i = 0; i < MAX_ACTIONS_PER_TURN && !current.outcome; i++) {
        const action = policy.act(enabledActions(current, context), current, context, turn);
        if (!action) break;
        current = settleChoice(applyPlayerAction(current, { id: action.id }, context, rng).combat, context, rng);
        if (action.id === `item:${HEAL_ITEM}`) context.inventory[HEAL_ITEM] -= 1;
        current = retarget(current, policy, context);
    }
    return current.outcome ? current : settleChoice(endPlayerTurn(current, context, rng).combat, context, rng);
}

function playFight(role, policy, fight, options, rng) {
    const context = buildStoryContext(role, fight, options);
    let combat = settleChoice(createCombat(ENCOUNTERS[fight.encounters[role]], context, rng).combat, context, rng);
    while (!combat.outcome && combat.round <= MAX_ROUNDS) combat = playTurn(combat, policy, context, rng);
    const won = Boolean(combat.outcome) && combat.outcome.type === 'win';
    return { won, rounds: combat.round, health: won ? combat.player.hp / combat.player.maxHp : 0, timedOut: !combat.outcome };
}

const average = (list, pick) => list.reduce((sum, item) => sum + pick(item), 0) / list.length;

function fightsFor(ids) {
    return ids.map(id => {
        const fight = STORY_FIGHTS.find(f => f.id === id);
        if (!fight) throw new Error(`Unknown story fight: ${id}`);
        return fight;
    });
}

/** One row per fight x class x policy. healthKept averages the health left at the end; a loss counts as 0. */
export function runStoryBalance({ fights, seed, fightIds = STORY_FIGHTS.map(f => f.id), ...options }) {
    if (!Number.isInteger(fights) || fights < 1) throw new Error('fights must be a positive integer');
    return fightsFor(fightIds).flatMap(fight => ROLES.flatMap(role => Object.keys(POLICY_FUNCTIONS).map(policy => {
        const results = Array.from({ length: fights }, (_, i) =>
            playFight(role, POLICY_FUNCTIONS[policy], fight, options, mulberry32(hashSeed(seed, i, role, policy, fight.id))));
        return {
            fight: fight.id, role, policy,
            winRate: average(results, r => Number(r.won)), healthKept: average(results, r => r.health),
            avgRounds: average(results, r => r.rounds), timeouts: results.filter(r => r.timedOut).length
        };
    })));
}
