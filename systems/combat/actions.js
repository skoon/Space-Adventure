import { playerHitDamage, itemHitDamage, rollCrit } from './damage.js';
import { hasStatus, addStatus, removeStatus, dealStagger, applyStun, applyDelay } from './statuses.js';
import { gainMomentum, maxMomentum, momentumCost } from './momentum.js';
import { COMBAT_ACTIONS, CLASS_KITS } from '../../data/class-kits.js';
import { buildCompanionOrder, companionOrderOptions } from './companion-ai.js';
import { rollCheck, rollEvent } from './roll.js';

export class CombatActionError extends Error {
    constructor(message) {
        super(message);
        this.name = 'CombatActionError';
    }
}

export const ROLE_STANCES = {
    Warrior: ['Vanguard', 'Berserker'],
    Rogue: ['Shadow', 'Skirmisher'],
    Scientist: ['Support Overclock', 'Disruption']
};

const ELEMENTAL_STATUSES = ['burning', 'frozen', 'electrified', 'melted'];
const STATUS_DURATION = 3;
const BURNING_DAMAGE = 8;
const BASE_STAGGER = 10;
const BERSERKER_STAGGER = 20;
const TARGET_LOCK_CRIT_PER_STACK = 0.2;
const NEURAL_OVERDRIVE_CHANCE = 0.2;
const MARKED_MULTIPLIER = 1.5;
const EXPOSED_STAGGER_MULTIPLIER = 3;
export const CLEANSE_TYPES = ['burn', 'burning', 'poison', 'frozen', 'apDrained', 'defenseBreak'];

const clone = (value) => JSON.parse(JSON.stringify(value));
export const isLiving = (enemy) => !enemy.defeated && !enemy.surrendered;
export const livingEnemies = (combat) => combat.enemies.filter(isLiving);
const isHighGravity = (context) => context.environment === 'High Gravity';

function requirePlayerPhase(combat) {
    if (combat.phase !== 'player') throw new CombatActionError(`Cannot act during the ${combat.phase} phase`);
    if (combat.pendingChoice) throw new CombatActionError('A choice is pending');
}

function findLivingEnemy(combat, uid) {
    const enemy = combat.enemies.find(e => e.uid === uid);
    if (!enemy) throw new CombatActionError(`Unknown target: ${uid}`);
    if (!isLiving(enemy)) throw new CombatActionError(`Target is no longer in the fight: ${uid}`);
    return enemy;
}

export function resolveTarget(combat, action) {
    const uid = action.targetUid ?? combat.player.targetUid;
    if (uid === null || uid === undefined) throw new CombatActionError('No target selected');
    return findLivingEnemy(combat, uid).uid;
}

export function setTarget(combat, uid) {
    findLivingEnemy(combat, uid);
    return { ...combat, player: { ...combat.player, targetUid: uid } };
}

// Draft helpers: `draft` is { combat, events, context }, a private clone that is safe to mutate.

function enemyIndex(draft, uid) {
    return draft.combat.enemies.findIndex(e => e.uid === uid);
}

export function getEnemy(draft, uid) {
    return draft.combat.enemies[enemyIndex(draft, uid)];
}

export function setEnemy(draft, enemy) {
    draft.combat.enemies[enemyIndex(draft, enemy.uid)] = enemy;
}

export function addMomentum(draft, source) {
    const { player, gained } = gainMomentum(draft.combat.player, source, draft.context);
    draft.combat.player = player;
    if (gained > 0) draft.events.push({ type: 'momentum', amount: gained, source });
}

function applyEnemyStatus(draft, uid, status) {
    const enemy = getEnemy(draft, uid);
    if (hasStatus(enemy, status.type)) return;
    setEnemy(draft, addStatus(enemy, status));
    draft.events.push({ type: 'status', uid, status: status.type, kind: 'applied' });
}

function applyElementalStatus(draft, uid, type) {
    applyEnemyStatus(draft, uid, type === 'burning'
        ? { type, damage: BURNING_DAMAGE, duration: STATUS_DURATION }
        : { type, duration: STATUS_DURATION });
}

function stunEnemy(draft, uid) {
    const enemy = getEnemy(draft, uid);
    if (hasStatus(enemy, 'stunned') || (enemy.isBoss && hasStatus(enemy, 'delayed'))) return;
    if (enemy.isBoss) {
        setEnemy(draft, applyDelay(enemy));
        draft.events.push({ type: 'status', uid, status: 'delayed', kind: 'applied' });
        return;
    }
    const { enemy: stunned, interrupted } = applyStun(enemy);
    setEnemy(draft, stunned);
    draft.events.push({ type: 'status', uid, status: 'stunned', kind: 'applied' });
    if (interrupted) registerInterrupt(draft, uid);
}

function registerInterrupt(draft, uid) {
    draft.events.push({ type: 'interrupt', uid });
    addMomentum(draft, 'interrupt');
}

export function staggerEnemy(draft, uid, amount, staggerMultiplier = draft.context.passives.staggerMultiplier || 0) {
    const { enemy, broke, interrupted } = dealStagger(getEnemy(draft, uid), amount, staggerMultiplier);
    setEnemy(draft, enemy);
    if (broke) draft.events.push({ type: 'break', uid });
    if (interrupted) registerInterrupt(draft, uid);
}

function damagePlayerFromDeath(draft, enemy) {
    const { damage = 0, applyStatus } = enemy.onDeath;
    const player = draft.combat.player;
    if (damage > 0) {
        const amount = hasStatus(player, 'blocking') ? Math.max(1, Math.floor(damage * 0.5)) : damage;
        draft.combat.player = { ...draft.combat.player, hp: Math.max(0, player.hp - amount) };
        draft.events.push({ type: 'hit', source: enemy.uid, target: 'player', amount, onDeath: true });
    }
    if (applyStatus) {
        const withStatus = addStatus(draft.combat.player, applyStatus);
        const added = withStatus.statuses.length > draft.combat.player.statuses.length;
        draft.combat.player = withStatus;
        if (added) draft.events.push({ type: 'status', uid: 'player', status: applyStatus.type, kind: 'applied' });
    }
}

export function retargetIfNeeded(draft) {
    const player = draft.combat.player;
    const current = draft.combat.enemies.find(e => e.uid === player.targetUid);
    if (current && isLiving(current)) return;
    const next = livingEnemies(draft.combat)[0];
    draft.combat.player = { ...player, targetUid: next ? next.uid : null };
}

export function dealDamage(draft, uid, amount) {
    const enemy = getEnemy(draft, uid);
    const hp = Math.max(0, enemy.hp - amount);
    setEnemy(draft, { ...enemy, hp });
    return hp === 0;
}

export function killEnemy(draft, uid, { momentum = true } = {}) {
    const enemy = getEnemy(draft, uid);
    setEnemy(draft, { ...enemy, hp: 0, defeated: true });
    draft.events.push({ type: 'defeated', uid, name: enemy.name });
    if (momentum) addMomentum(draft, 'kill');
    if (enemy.onDeath) damagePlayerFromDeath(draft, enemy);
    retargetIfNeeded(draft);
}

// --- AP -------------------------------------------------------------------

const FREE_ACTION_PREFIXES = ['item:', 'order:'];
export const isFreeActionEligible = (id) => FREE_ACTION_PREFIXES.some(prefix => id.startsWith(prefix));

const isKitAction = (id) => Object.prototype.hasOwnProperty.call(COMBAT_ACTIONS, id);

function apCost(action, combat, context) {
    const { id } = action;
    if (isKitAction(id)) {
        const def = COMBAT_ACTIONS[id];
        return def.ap + (isHighGravity(context) && def.damage ? 1 : 0);
    }
    if (id === 'attack' || id === 'dodge') return isHighGravity(context) ? 2 : 1;
    if (isFreeActionEligible(id)) {
        const free = combat.player.stance === 'Skirmisher' && !combat.player.roundFlags.freeAction;
        return free ? 0 : 1;
    }
    return 1;
}

function spendAp(draft, cost) {
    const player = draft.combat.player;
    if (player.ap < cost) throw new CombatActionError('Not enough AP');
    draft.combat.player = { ...player, ap: player.ap - cost };
}

function markFreeActionUsed(draft, id) {
    if (!isFreeActionEligible(id)) return;
    const player = draft.combat.player;
    if (player.stance !== 'Skirmisher' || player.roundFlags.freeAction) return;
    draft.combat.player = { ...player, roundFlags: { ...player.roundFlags, freeAction: true } };
}

function spendMomentum(draft, cost) {
    const player = draft.combat.player;
    if (player.momentum < cost) throw new CombatActionError(`Needs ${cost} Momentum`);
    draft.combat.player = { ...player, momentum: player.momentum - cost };
}

// Shared hit sequence. Returns true if the enemy died.
function strikeEnemy(draft, uid, { amount, crit, stagger, momentumOnHit }) {
    draft.events.push({ type: 'hit', source: 'player', target: uid, amount, crit });
    const killed = dealDamage(draft, uid, amount);
    momentumOnHit.forEach(source => addMomentum(draft, source));
    if (killed) {
        killEnemy(draft, uid);
        return true;
    }
    if (stagger) staggerEnemy(draft, uid, stagger);
    return false;
}

// --- Attack ---------------------------------------------------------------

function applyWeaponElement(draft, uid, damageType, rng) {
    if (draft.combat.player.stance === 'Disruption') {
        applyElementalStatus(draft, uid, ELEMENTAL_STATUSES[Math.floor(rng() * ELEMENTAL_STATUSES.length)]);
        return;
    }
    if (damageType === 'Thermal') {
        if (rng() < 0.5) applyElementalStatus(draft, uid, 'burning');
    } else if (damageType === 'Cryo') {
        if (rng() < 0.5) applyElementalStatus(draft, uid, 'frozen');
    } else if (damageType === 'Corrosive') {
        if (rng() < 0.5) applyElementalStatus(draft, uid, 'melted');
    } else if (damageType === 'Plasma') {
        applyPlasmaElement(draft, uid, rng);
    }
}

function applyPlasmaElement(draft, uid, rng) {
    if (hasStatus(getEnemy(draft, uid), 'electrified')) {
        setEnemy(draft, removeStatus(getEnemy(draft, uid), 'electrified'));
        if (rng() < 0.5) stunEnemy(draft, uid);
    } else if (rng() < 0.3) {
        applyElementalStatus(draft, uid, 'electrified');
    }
}

function resolveAttack(draft, action, rng) {
    const { combat, context } = draft;
    const uid = resolveTarget(combat, action);
    const stance = combat.player.stance;
    const damageType = context.player.damageType;
    spendAp(draft, apCost(action, combat, context));
    if (stance === 'Shadow') draft.combat.player = { ...draft.combat.player, stance: 'Neutral' };

    const enemy = getEnemy(draft, uid);
    const evasion = enemy.evasion && enemy.evasion[damageType];
    if (typeof evasion === 'number' && rng() < evasion) {
        draft.events.push({ type: 'miss', source: 'player', target: uid });
        return;
    }

    const targetLock = context.cybernetics.targetLock && stance === 'Berserker';
    const stacks = combat.player.targetLockStacks || 0;
    const crit = rollCrit({
        chance: context.player.critChance + (targetLock ? TARGET_LOCK_CRIT_PER_STACK * stacks : 0),
        guaranteed: stance === 'Shadow',
        multiplierBonus: context.player.critMultiplierBonus
    }, rng);
    const { amount, consumed, events } = playerHitDamage({
        attack: context.player.attack, enemy, damageType, crit, passives: context.passives
    });
    consumed.forEach(type => setEnemy(draft, removeStatus(getEnemy(draft, uid), type)));
    draft.events.push(...events);
    const momentumOnHit = ['hit'];
    if (crit.isCrit && stance === 'Berserker') momentumOnHit.push('berserkerCrit');
    if (context.passives.energySiphon) momentumOnHit.push('siphon');
    if (targetLock) {
        draft.combat.player = { ...draft.combat.player, targetLockStacks: crit.isCrit ? 0 : stacks + 1 };
    }
    const killed = strikeEnemy(draft, uid, {
        amount, crit: crit.isCrit, momentumOnHit,
        stagger: stance === 'Berserker' ? BERSERKER_STAGGER : BASE_STAGGER
    });
    if (!killed) applyWeaponElement(draft, uid, damageType, rng);
}

// --- Block / Dodge / Stance ------------------------------------------------

function requireNotShadow(combat) {
    if (combat.player.stance === 'Shadow') throw new CombatActionError('Unavailable in Shadow stance');
}

function resolveDefense(draft, action, status) {
    requireNotShadow(draft.combat);
    spendAp(draft, apCost(action, draft.combat, draft.context));
    draft.combat.player = addStatus(draft.combat.player, status);
}

function resolveStance(draft, action) {
    const name = action.id.slice('stance:'.length);
    const { role } = draft.context;
    if (!(ROLE_STANCES[role] || []).includes(name)) {
        throw new CombatActionError(`Stance ${name} is not available to ${role}`);
    }
    spendAp(draft, apCost(action, draft.combat, draft.context));
    const stance = draft.combat.player.stance === name ? 'Neutral' : name;
    const max = maxMomentum(draft.context, stance);
    const player = draft.combat.player;
    draft.combat.player = { ...player, stance, maxMomentum: max, momentum: Math.min(player.momentum, max) };
}

// --- Items ----------------------------------------------------------------

function lookupItem(context, name) {
    if (!(context.inventory[name] > 0)) throw new CombatActionError(`No ${name} available`);
    const item = context.data.items[name];
    if (!item) throw new CombatActionError(`Unknown item: ${name}`);
    return item;
}

function healAmount(item, context) {
    return Math.floor(item.value * (1 + (context.passives.healMultiplier || 0)));
}

function resolveHealItem(draft, action, item) {
    const amount = healAmount(item, draft.context);
    if (action.ally === 'companion') {
        const companion = draft.combat.companion;
        if (!companion || companion.downed) throw new CombatActionError('Companion cannot be healed');
        const hp = Math.min(companion.maxHp, companion.hp + amount);
        draft.events.push({ type: 'heal', target: 'companion', amount: hp - companion.hp });
        draft.combat.companion = { ...companion, hp };
        return;
    }
    const player = draft.combat.player;
    const hp = Math.min(player.maxHp, player.hp + amount);
    draft.events.push({ type: 'heal', target: 'player', amount: hp - player.hp });
    draft.combat.player = { ...player, hp };
}

function hitWithItem(draft, uid, item) {
    const enemy = getEnemy(draft, uid);
    const amount = itemHitDamage({ value: item.value, enemy, damageType: item.damageType || 'Physical' });
    const killed = strikeEnemy(draft, uid, { amount, crit: false, stagger: item.stagger, momentumOnHit: [] });
    if (killed) return;
    if (item.applyStatus) applyEnemyStatus(draft, uid, { type: item.applyStatus.toLowerCase(), duration: STATUS_DURATION });
    if (item.stun) stunEnemy(draft, uid);
}

function resolveDamageItem(draft, action, item) {
    const targets = item.target === 'allEnemies'
        ? livingEnemies(draft.combat).map(e => e.uid)
        : [resolveTarget(draft.combat, action)];
    targets.forEach(uid => hitWithItem(draft, uid, item));
}

function resolveItem(draft, action) {
    const name = action.id.slice('item:'.length);
    const item = lookupItem(draft.context, name);
    if (item.effect !== 'heal' && item.effect !== 'damage') {
        throw new CombatActionError(`Item ${name} has no combat effect`);
    }
    spendAp(draft, apCost(action, draft.combat, draft.context));
    markFreeActionUsed(draft, action.id);
    if (item.effect === 'damage') resolveDamageItem(draft, action, item);
    else resolveHealItem(draft, action, item);
    draft.events.push({ type: 'itemUsed', item: name });
}

// --- Class kits -----------------------------------------------------------

function kitIds(context) {
    const base = CLASS_KITS[context.role];
    if (!base) throw new CombatActionError(`Unknown role: ${context.role}`);
    const skills = context.skills || [];
    const specs = context.specs || [];
    const unlocked = Object.keys(COMBAT_ACTIONS).filter(id => {
        const { requires } = COMBAT_ACTIONS[id];
        return requires && (skills.includes(requires.skill) || specs.includes(requires.spec));
    });
    return [...base, ...unlocked];
}

function unitFor(draft, side) {
    return side === 'companion' ? draft.combat.companion : draft.combat.player;
}

function setUnit(draft, side, unit) {
    if (side === 'companion') draft.combat.companion = unit;
    else draft.combat.player = unit;
}

function allySide(draft, action) {
    if (action.ally !== 'companion') return 'player';
    const companion = draft.combat.companion;
    if (!companion || companion.downed) throw new CombatActionError('Companion is not available');
    return 'companion';
}

export function giveAllyStatus(draft, side, status) {
    const unit = unitFor(draft, side);
    const next = addStatus(unit, status);
    if (next.statuses.length === unit.statuses.length) return;
    setUnit(draft, side, next);
    draft.events.push({ type: 'status', uid: side, status: status.type, kind: 'applied' });
}

function allyStatusSides(draft, def, action) {
    if (def.target === 'ally') return [allySide(draft, action)];
    const companion = draft.combat.companion;
    return companion && !companion.downed ? ['player', 'companion'] : ['player'];
}

function healAlly(draft, side, def) {
    const unit = unitFor(draft, side);
    const raw = Math.floor(def.heal.amount * (1 + (draft.context.passives.healMultiplier || 0)));
    const hp = Math.min(unit.maxHp, unit.hp + raw);
    draft.events.push({ type: 'heal', target: side, amount: hp - unit.hp });
    let healed = { ...unit, hp };
    if (def.heal.cleanse) {
        CLEANSE_TYPES.filter(type => hasStatus(healed, type)).forEach(type => {
            healed = removeStatus(healed, type);
            draft.events.push({ type: 'status', uid: side, status: type, kind: 'expired' });
        });
    }
    setUnit(draft, side, healed);
}

function delayEnemy(draft, uid) {
    const enemy = getEnemy(draft, uid);
    if (hasStatus(enemy, 'delayed')) return;
    setEnemy(draft, applyDelay(enemy));
    draft.events.push({ type: 'status', uid, status: 'delayed', kind: 'applied' });
}

function enemyStatusFor(enemy, status) {
    if (status.value !== 'half') return { ...status };
    return { ...status, value: Math.floor(enemy.defense / 2) };
}

function consumeSetup(draft, uid, type) {
    setEnemy(draft, removeStatus(getEnemy(draft, uid), type));
}

// Exposed triples the stagger of a special and is consumed by it.
function kitStagger(draft, uid, def, special) {
    const exposed = special && hasStatus(getEnemy(draft, uid), 'exposed');
    if (exposed) consumeSetup(draft, uid, 'exposed');
    return (def.stagger || 0) * (exposed ? EXPOSED_STAGGER_MULTIPLIER : 1);
}

// Returns true if the enemy died.
function kitHit(draft, uid, def, special, rng) {
    const { context } = draft;
    const enemy = getEnemy(draft, uid);
    const marked = special && hasStatus(enemy, 'marked');
    const crit = rollCrit({
        chance: context.player.critChance,
        guaranteed: Boolean(def.damage.guaranteedCrit),
        multiplierBonus: context.player.critMultiplierBonus
    }, rng);
    const { amount, consumed, events } = playerHitDamage({
        attack: context.player.attack, enemy, crit, passives: context.passives,
        damageType: def.damage.damageType || context.player.damageType,
        multiplier: def.damage.multiplier * (marked ? MARKED_MULTIPLIER : 1)
    });
    consumed.forEach(type => consumeSetup(draft, uid, type));
    if (marked) consumeSetup(draft, uid, 'marked');
    draft.events.push(...events);
    const momentumOnHit = crit.isCrit && draft.combat.player.stance === 'Berserker' ? ['berserkerCrit'] : [];
    return strikeEnemy(draft, uid, {
        amount, crit: crit.isCrit, momentumOnHit, stagger: kitStagger(draft, uid, def, special)
    });
}

function kitHitMisses(draft, uid, def, rng) {
    const damageType = def.damage.damageType || draft.context.player.damageType;
    const evasion = getEnemy(draft, uid).evasion && getEnemy(draft, uid).evasion[damageType];
    if (typeof evasion !== 'number' || !(rng() < evasion)) return false;
    draft.events.push({ type: 'miss', source: 'player', target: uid });
    return true;
}

function kitEffectsOnEnemy(draft, uid, def, special, rng) {
    if (def.damage && kitHitMisses(draft, uid, def, rng)) return;
    if (def.damage) {
        if (kitHit(draft, uid, def, special, rng)) return;
    } else if (def.stagger) {
        staggerEnemy(draft, uid, kitStagger(draft, uid, def, special));
    }
    if (def.applyStatus) applyEnemyStatus(draft, uid, enemyStatusFor(getEnemy(draft, uid), def.applyStatus));
    if (def.stun) stunEnemy(draft, uid);
    if (def.delay) delayEnemy(draft, uid);
}

function kitTargets(draft, def, action) {
    if (def.target === 'allEnemies') return livingEnemies(draft.combat).map(e => e.uid);
    if (def.target === 'enemy') return [resolveTarget(draft.combat, action)];
    return [];
}

function checkNeuralOverdrive(draft, rng) {
    if (!draft.context.cybernetics.neuralOverdrive) return;
    if (!(rng() < NEURAL_OVERDRIVE_CHANCE)) return;
    const player = draft.combat.player;
    draft.combat.player = { ...player, ap: Math.min(player.maxAp, player.ap + 1) };
}

function resolveKit(draft, action, rng) {
    const { id } = action;
    if (!kitIds(draft.context).includes(id)) throw new CombatActionError(`Action ${id} is not available`);
    const def = COMBAT_ACTIONS[id];
    const targets = kitTargets(draft, def, action);
    spendAp(draft, apCost(action, draft.combat, draft.context));
    spendMomentum(draft, momentumCost(def, draft.context));
    const special = def.momentum > 0;
    targets.forEach(uid => kitEffectsOnEnemy(draft, uid, def, special, rng));
    if (def.allyStatus) {
        allyStatusSides(draft, def, action).forEach(side => giveAllyStatus(draft, side, def.allyStatus));
    }
    if (def.heal) healAlly(draft, allySide(draft, action), def);
    checkNeuralOverdrive(draft, rng);
}

// --- Public API -----------------------------------------------------------

function resolveOrder(draft, action) {
    const { order, intent } = buildCompanionOrder(draft.combat, action);
    spendAp(draft, apCost(action, draft.combat, draft.context));
    markFreeActionUsed(draft, action.id);
    draft.combat.companion = { ...draft.combat.companion, order, intent };
}

// --- Environment actions ----------------------------------------------------

function findEnvironmentAction(combat, id) {
    const def = combat.script.environment.find(e => e.id === id);
    if (!def) throw new CombatActionError(`Unknown environment action: ${id}`);
    if (combat.usedEnvironment.includes(id)) throw new CombatActionError(`Environment action already used: ${id}`);
    return def;
}

const ENVIRONMENT_EFFECTS = ['damageAll', 'damage', 'stunAll', 'applyStatusAll'];

function assertKnownEffects(def) {
    const unknown = Object.keys(def.effect || {}).filter(key => !ENVIRONMENT_EFFECTS.includes(key));
    if (unknown.length > 0) throw new Error(`Environment action ${def.id} has unknown effect: ${unknown.join(', ')}`);
}

function applyEnvironmentEffect(draft, action, effect) {
    const hitFor = (uid, amount) => strikeEnemy(draft, uid, { amount, crit: false, stagger: 0, momentumOnHit: [] });
    const everyone = () => livingEnemies(draft.combat).map(e => e.uid);
    if (effect.damageAll) everyone().forEach(uid => hitFor(uid, effect.damageAll));
    if (effect.damage && livingEnemies(draft.combat).length > 0) hitFor(resolveTarget(draft.combat, action), effect.damage);
    if (effect.stunAll) everyone().forEach(uid => stunEnemy(draft, uid));
    if (effect.applyStatusAll) everyone().forEach(uid => applyEnemyStatus(draft, uid, { ...effect.applyStatusAll }));
}

function resolveEnvironment(draft, action, rng) {
    const id = action.id.slice('env:'.length);
    const def = findEnvironmentAction(draft.combat, id);
    assertKnownEffects(def);
    spendAp(draft, def.ap);
    draft.combat.usedEnvironment.push(id);
    if (def.roll) {
        const roll = rollCheck(def.roll, draft.context, rng);
        draft.events.push(rollEvent(roll));
        if (!roll.success) return;
    }
    applyEnvironmentEffect(draft, action, def.effect);
}

const EXACT_RESOLVERS = {
    attack: resolveAttack,
    block: (draft, action) => resolveDefense(draft, action, { type: 'blocking', duration: 1 }),
    dodge: (draft, action) => resolveDefense(draft, action, { type: 'evade', charges: 1, duration: 1, source: 'dodge' })
};

const PREFIX_RESOLVERS = [
    ['stance:', resolveStance],
    ['item:', resolveItem],
    ['order:', resolveOrder],
    ['env:', resolveEnvironment]
];

function findResolver(id) {
    if (Object.prototype.hasOwnProperty.call(EXACT_RESOLVERS, id)) return EXACT_RESOLVERS[id];
    const prefixed = PREFIX_RESOLVERS.find(([prefix]) => id.startsWith(prefix));
    if (prefixed) return prefixed[1];
    if (isKitAction(id)) return resolveKit;
    throw new CombatActionError(`Unknown action: ${id}`);
}

export function applyAction(combat, action, context, rng) {
    requirePlayerPhase(combat);
    const draft = { combat: clone(combat), events: [], context };
    findResolver(action.id)(draft, action, rng);
    return { combat: draft.combat, events: draft.events };
}

function disabledReason(cost, player, extra) {
    if (extra.reason) return extra.reason;
    if (player.ap < cost.ap) return 'Not enough AP';
    if (player.momentum < cost.momentum) return `Needs ${cost.momentum} Momentum`;
    return null;
}

function entry(id, label, icon, cost, target, player, extra = {}) {
    const reason = disabledReason(cost, player, extra);
    return { id, label, icon, ap: cost.ap, momentum: cost.momentum, target, enabled: reason === null, reason };
}

function basicEntries(combat, context) {
    const { player } = combat;
    const shadow = player.stance === 'Shadow' ? { reason: 'Unavailable in Shadow stance' } : {};
    const hasTarget = livingEnemies(combat).length > 0;
    return [
        entry('attack', 'Attack', '⚔️', { ap: apCost({ id: 'attack' }, combat, context), momentum: 0 }, 'enemy', player,
            hasTarget ? {} : { reason: 'No target' }),
        entry('block', 'Block', '🛡️', { ap: 1, momentum: 0 }, 'none', player, shadow),
        entry('dodge', 'Dodge', '💨', { ap: apCost({ id: 'dodge' }, combat, context), momentum: 0 }, 'none', player, shadow)
    ];
}

function stanceEntries(combat, context) {
    const stances = ROLE_STANCES[context.role];
    if (!stances) throw new CombatActionError(`Unknown role: ${context.role}`);
    return stances.map(name => entry(`stance:${name}`, name, '🔄', { ap: 1, momentum: 0 }, 'none', combat.player));
}

function itemTarget(item) {
    if (item.effect === 'heal') return 'ally';
    return item.target === 'allEnemies' ? 'allEnemies' : 'enemy';
}

function itemEntries(combat, context) {
    return Object.keys(context.inventory)
        .filter(name => context.inventory[name] > 0)
        .map(name => {
            const item = context.data.items[name];
            if (!item) throw new CombatActionError(`Unknown item: ${name}`);
            const id = `item:${name}`;
            return entry(id, name, item.effect === 'heal' ? '💊' : '💣',
                { ap: apCost({ id }, combat, context), momentum: 0 }, itemTarget(item), combat.player);
        });
}

function kitEntries(combat, context) {
    const hasTarget = livingEnemies(combat).length > 0;
    return kitIds(context).map(id => {
        const def = COMBAT_ACTIONS[id];
        const cost = { ap: apCost({ id }, combat, context), momentum: momentumCost(def, context) };
        const needsEnemy = def.target === 'enemy' || def.target === 'allEnemies';
        return entry(id, def.label, def.icon, cost, def.target, combat.player,
            needsEnemy && !hasTarget ? { reason: 'No target' } : {});
    });
}

function orderEntries(combat, context) {
    const hasTarget = livingEnemies(combat).length > 0;
    return companionOrderOptions(combat, context).map(option =>
        entry(option.id, option.label, '🤝', { ap: apCost({ id: option.id }, combat, context), momentum: 0 },
            option.target, combat.player, option.target === 'enemy' && !hasTarget ? { reason: 'No target' } : {}));
}

function environmentEntries(combat) {
    const hasTarget = livingEnemies(combat).length > 0;
    return combat.script.environment.filter(def => !combat.usedEnvironment.includes(def.id)).map(def =>
        entry(`env:${def.id}`, def.label, '🌐', { ap: def.ap, momentum: 0 }, def.effect.damage ? 'enemy' : 'none',
            combat.player, def.effect.damage && !hasTarget ? { reason: 'No target' } : {}));
}

export function getAvailableActions(combat, context) {
    if (combat.pendingChoice || combat.phase !== 'player') return [];
    return [
        ...basicEntries(combat, context),
        ...kitEntries(combat, context),
        ...stanceEntries(combat, context),
        ...itemEntries(combat, context),
        ...orderEntries(combat, context),
        ...environmentEntries(combat)
    ];
}
