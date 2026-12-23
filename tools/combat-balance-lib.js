import {
    createCombat, applyPlayerAction, endPlayerTurn, resolveChoice, getAvailableActions
} from '../systems/combat/engine.js';
import { visibleIntent, isTelegraphed } from '../systems/combat/intents.js';
import { hasStatus } from '../systems/combat/statuses.js';
import { enemies, bosses } from '../data/enemies.js';
import { COMPANIONS } from '../data/companions.js';
import { CLASS_KITS, COMBAT_ACTIONS } from '../data/class-kits.js';

export const ROLES = ['Warrior', 'Rogue', 'Scientist'];
export const GROUPS = {
    xenobots: ['Xenobot', 'Xenobot', 'Xenobot'],
    reavers: ['Void Corsair Reaver', 'Void Corsair Reaver', 'Corsair Medic'],
    hulk: ['Ashen Hulk']
};
export const MAX_ROUNDS = 30;
const READ_DAMAGE_FRACTION = 0.2;
const TEST_LEVEL = 3;
const LEVEL_UPS = TEST_LEVEL - 1;
const LEVEL_UP_HP = 5 * LEVEL_UPS; // +5 HP per level-up (gainXp)
// The 5 stat points per level-up, spent evenly enough to stand in for an ordinary player: 2 attack, 1.5 defense and
// 1.5 health (+5 HP a point). Without them the test player loses fights that a real one wins.
const SPENT_POINTS = { attack: 2 * LEVEL_UPS, defense: 1.5 * LEVEL_UPS, hp: 1.5 * 5 * LEVEL_UPS };
const VANCE_ABILITY_VALUE = 5; // "+5 DEF" per data/companions.js
const MAX_STEPS_PER_FIGHT = 500;
const MAX_ACTIONS_PER_TURN = 20; // spin guard: a policy that never ends its turn is cut off

// Base stats copied from systems/character.js (role stats at creation).
export const ROLE_STATS = {
    Warrior: { hp: 120, attack: 12, defense: 8, strength: 12, agility: 8, intelligence: 6, charisma: 8 },
    Rogue: { hp: 90, attack: 15, defense: 5, strength: 8, agility: 12, intelligence: 8, charisma: 8 },
    Scientist: { hp: 100, attack: 10, defense: 10, strength: 6, agility: 8, intelligence: 12, charisma: 10 }
};

// --- Seeded randomness (mulberry32, copied from tests/helpers/rng.js) --------

export function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// FNV-1a over the parts, so every fight has its own independent stream.
export function hashSeed(...parts) {
    let h = 0x811C9DC5;
    for (const ch of parts.join('|')) {
        h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    }
    return h;
}

// --- Context -----------------------------------------------------------------

export function buildContext(role) {
    const stats = ROLE_STATS[role];
    if (!stats) throw new Error(`Unknown role: ${role}`);
    const maxHp = stats.hp + LEVEL_UP_HP + SPENT_POINTS.hp;
    return {
        role, level: TEST_LEVEL,
        attributes: {
            strength: stats.strength, agility: stats.agility, intelligence: stats.intelligence, charisma: stats.charisma
        },
        player: {
            hp: maxHp, maxHp, attack: stats.attack + SPENT_POINTS.attack, defense: stats.defense + SPENT_POINTS.defense, maxAp: 3,
            critChance: 0, critMultiplierBonus: 0, evasion: 0, damageReduction: 0, damageType: 'Physical'
        },
        passives: {}, skills: [], specs: [],
        cybernetics: { reflexBoosters: false },
        instability: 0, difficulty: { enemyHpModifier: 1, enemyDmgModifier: 1 }, hazardLevel: 1,
        environment: null, oxygen: null, scannerLevel: 0, standing: {},
        companion: { id: 'vance', name: COMPANIONS.vance.name, level: 1, abilityValue: VANCE_ABILITY_VALUE, combat: COMPANIONS.vance.combat },
        inventory: {},
        data: { enemies, bosses, items: {} }
    };
}

// --- Policies ----------------------------------------------------------------

export const enabledActions = (combat, context) => getAvailableActions(combat, context).filter(a => a.enabled);
const find = (actions, id) => actions.find(a => a.id === id);

const targetOf = (combat) => combat.enemies.find(e => e.uid === combat.player.targetUid);

// A delay on a target that is already delayed is wasted, so a bot that spends Momentum there would be a strawman.
const redundant = (id, combat) => COMBAT_ACTIONS[id].delay === true && hasStatus(targetOf(combat), 'delayed');

function bestSpecial(actions, role, combat) {
    const specials = CLASS_KITS[role]
        .filter(id => COMBAT_ACTIONS[id].momentum > 0 && !redundant(id, combat))
        .map(id => find(actions, id))
        .filter(Boolean);
    return specials.reduce((best, a) => (!best || a.momentum > best.momentum ? a : best), null);
}

const specialOrAttack = (actions, role, combat) => bestSpecial(actions, role, combat) || find(actions, 'attack') || null;

export function incomingHits(combat, context) {
    return combat.enemies
        .filter(e => !e.defeated && !e.surrendered)
        .map(e => ({ enemy: e, intent: visibleIntent(e, combat, context) }))
        .filter(({ enemy, intent }) => isTelegraphed(enemy, combat, context)
            && intent.target && intent.target.side === 'player' && intent.preview && intent.preview.damage
            && !(enemy.charge && enemy.charge.roundsLeft > 0))
        .map(({ intent }) => ({ multi: Boolean(intent.preview.hits), total: intent.preview.damage * (intent.preview.hits || 1) }));
}

// Each policy returns an action entry, or null to end the turn. `turn` is scratch state for the current turn.
const POLICY_FUNCTIONS = {
    attackBlock(combat, context, turn) {
        const plan = ['attack', 'block', 'attack'];
        while (turn.step < plan.length) {
            const wanted = find(enabledActions(combat, context), plan[turn.step]);
            turn.step += 1;
            if (wanted) return wanted;
        }
        return null;
    },
    specialFirst(combat, context) {
        return specialOrAttack(enabledActions(combat, context), context.role, combat);
    },
    reader(combat, context, turn) {
        const actions = enabledActions(combat, context);
        const defended = hasStatus(combat.player, 'blocking') || hasStatus(combat.player, 'evade');
        if (!turn.defended && !defended) {
            const hits = incomingHits(combat, context);
            const total = hits.reduce((sum, h) => sum + h.total, 0);
            if (total >= READ_DAMAGE_FRACTION * combat.player.hp) {
                const single = hits.length === 1 && !hits[0].multi;
                const defense = find(actions, single ? 'dodge' : 'block');
                if (defense) {
                    turn.defended = true;
                    return defense;
                }
            }
        }
        return specialOrAttack(actions, context.role, combat);
    }
};
export const POLICIES = Object.fromEntries(Object.keys(POLICY_FUNCTIONS).map(name => [name, name]));

// --- Fight loop --------------------------------------------------------------

export function settleChoice(combat, context, rng) {
    let current = combat;
    while (current.pendingChoice && !current.outcome) {
        const choice = current.pendingChoice.kind === 'surrender' ? 'spare' : 'decline';
        current = resolveChoice(current, choice, context, rng).combat;
    }
    return current;
}

function playFight(role, policyName, groupName, rng) {
    const context = buildContext(role);
    const policy = POLICY_FUNCTIONS[policyName];
    let combat = settleChoice(createCombat({ id: `balance:${groupName}`, enemies: GROUPS[groupName] }, context, rng).combat, context, rng);
    for (let steps = 0; !combat.outcome; steps++) {
        if (steps > MAX_STEPS_PER_FIGHT) throw new Error(`Fight ${role}/${policyName}/${groupName} did not terminate`);
        if (combat.round > MAX_ROUNDS) return { won: false, rounds: MAX_ROUNDS, timedOut: true };
        const turn = { step: 0, defended: false };
        for (let actions = 0; actions < MAX_ACTIONS_PER_TURN; actions++) {
            const action = policy(combat, context, turn);
            if (!action) break;
            combat = settleChoice(applyPlayerAction(combat, { id: action.id }, context, rng).combat, context, rng);
            if (combat.outcome) break;
        }
        if (!combat.outcome) combat = settleChoice(endPlayerTurn(combat, context, rng).combat, context, rng);
    }
    return { won: combat.outcome.type === 'win', rounds: combat.round, timedOut: false };
}

function summarize(role, policy, group, results) {
    const count = results.length;
    return {
        role, policy, group,
        winRate: results.filter(r => r.won).length / count,
        avgRounds: results.reduce((sum, r) => sum + r.rounds, 0) / count,
        timeouts: results.filter(r => r.timedOut).length
    };
}

function validate(list, allowed, label) {
    list.forEach(item => {
        if (!allowed.includes(item)) throw new Error(`Unknown ${label}: ${item}`);
    });
    return list;
}

export function runBalance({ fights, seed, classes = ROLES, policies = Object.keys(POLICIES), groups = Object.keys(GROUPS) }) {
    if (!Number.isInteger(fights) || fights < 1) throw new Error('fights must be a positive integer');
    validate(classes, ROLES, 'class');
    validate(policies, Object.keys(POLICIES), 'policy');
    validate(groups, Object.keys(GROUPS), 'group');
    const rows = [];
    for (const role of classes) {
        for (const policy of policies) {
            for (const group of groups) {
                const results = Array.from({ length: fights }, (_, i) =>
                    playFight(role, policy, group, mulberry32(hashSeed(seed, i, role, policy, group))));
                rows.push(summarize(role, policy, group, results));
            }
        }
    }
    return rows;
}
