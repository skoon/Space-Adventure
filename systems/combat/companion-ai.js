import { effectiveEnemyDefense } from './damage.js';
import { hasStatus, removeStatus } from './statuses.js';
import {
    CombatActionError, CLEANSE_TYPES, isLiving, livingEnemies, resolveTarget, getEnemy, setEnemy,
    addMomentum, staggerEnemy, dealDamage, killEnemy, giveAllyStatus
} from './actions.js';

const THREAT_HP_FRACTION = 0.25;
const MEDIC_HEAL_BELOW = 0.6;
const STRIKE_STAGGER = 10;
const PRECISION_STAGGER = 15;
const NANITE_SHIELD = { type: 'defenseBoost', value: 6, duration: 2 };
const SHIELD_DURATION = 2;

const ABILITIES = {
    strike: { label: 'Strike', target: 'enemy' },
    precision_shot: { label: 'Precision Shot', target: 'enemy' },
    taunt: { label: 'Taunt', target: 'enemy' },
    heal: { label: 'Heal', target: 'ally' },
    cleanse: { label: 'Cleanse', target: 'ally' },
    shield: { label: 'Shield', target: 'ally' }
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const isActive = (companion) => Boolean(companion) && !companion.downed;
const sideUnit = (combat, side) => (side === 'companion' ? combat.companion : combat.player);
const whom = (side) => (side === 'companion' ? 'self' : 'you');
const isCleansable = (unit) => CLEANSE_TYPES.some(type => hasStatus(unit, type));

export function createCompanionUnit(context) {
    const record = context.companion;
    if (!record) return null;
    const { combat: stats } = record;
    if (!stats) throw new Error(`Companion ${record.id} has no combat block`);
    if (![1, 2, 3].includes(record.level)) throw new Error(`Companion ${record.id} has invalid level ${record.level}`);
    const at = (key) => {
        const value = stats[key] && stats[key][record.level - 1];
        if (typeof value !== 'number') throw new Error(`Companion ${record.id} has no combat.${key} for level ${record.level}`);
        return value;
    };
    return {
        id: record.id, name: record.name, level: record.level,
        hp: at('hp'), maxHp: at('hp'), defense: at('defense'), attack: at('attack'),
        abilityValue: record.abilityValue, behavior: stats.behavior, abilities: [...stats.abilities],
        statuses: [], downed: false, intent: null, order: null
    };
}

// --- Intents ----------------------------------------------------------------

function makeIntent(combat, abilityId, target) {
    const { companion } = combat;
    const value = companion.abilityValue;
    if (!ABILITIES[abilityId]) throw new CombatActionError(`Unknown companion ability: ${abilityId}`);
    if (ABILITIES[abilityId].target === 'ally') {
        const base = { moveId: abilityId, target: { side: target.side } };
        if (abilityId === 'heal') return { ...base, kind: 'heal', label: `Heal ${whom(target.side)} +${value}`, preview: { heal: value } };
        if (abilityId === 'shield') return { ...base, kind: 'shield', label: `Shield ${whom(target.side)} +${value} DEF`, preview: {} };
        return { ...base, kind: 'cleanse', label: `Cleanse ${whom(target.side)}`, preview: {} };
    }
    const enemy = combat.enemies.find(e => e.uid === target.uid);
    const base = { moveId: abilityId, target: { side: 'enemy', uid: target.uid } };
    if (abilityId === 'taunt') return { ...base, kind: 'taunt', label: `Taunt ${enemy.name}`, preview: {} };
    const damage = abilityId === 'precision_shot' ? value : Math.max(1, companion.attack - effectiveEnemyDefense(enemy));
    return { ...base, kind: 'attack', label: `${ABILITIES[abilityId].label} ${enemy.name}`, preview: { damage } };
}

function isIntentValid(combat, intent) {
    if (!intent || intent.target.side !== 'enemy') return Boolean(intent);
    const enemy = combat.enemies.find(e => e.uid === intent.target.uid);
    if (!enemy || !isLiving(enemy)) return false;
    return intent.moveId !== 'taunt' || Boolean(enemy.intent);
}

function threatensPlayer(enemy, player) {
    const { intent } = enemy;
    if (!intent || !intent.target || intent.target.side !== 'player') return false;
    return intent.kind === 'heavy' || (intent.preview && intent.preview.damage >= THREAT_HP_FRACTION * player.hp);
}

function strikeTarget(combat) {
    const living = livingEnemies(combat);
    return living.find(e => e.uid === combat.player.targetUid) || living[0];
}

function guardIntent(combat) {
    const threat = livingEnemies(combat).find(e => threatensPlayer(e, combat.player));
    if (threat) return makeIntent(combat, 'taunt', { side: 'enemy', uid: threat.uid });
    if (!hasStatus(combat.player, 'defenseBoost')) return makeIntent(combat, 'shield', { side: 'player' });
    return makeIntent(combat, 'strike', { side: 'enemy', uid: strikeTarget(combat).uid });
}

function medicIntent(combat) {
    const allies = [{ side: 'player', unit: combat.player }, { side: 'companion', unit: combat.companion }];
    const ratio = ({ unit }) => unit.hp / unit.maxHp;
    const lowest = allies.reduce((best, ally) => (ratio(ally) < ratio(best) ? ally : best));
    if (ratio(lowest) < MEDIC_HEAL_BELOW) return makeIntent(combat, 'heal', { side: lowest.side });
    const afflicted = allies.find(({ unit }) => isCleansable(unit));
    if (afflicted) return makeIntent(combat, 'cleanse', { side: afflicted.side });
    return makeIntent(combat, 'strike', { side: 'enemy', uid: strikeTarget(combat).uid });
}

function strikerIntent(combat) {
    const living = livingEnemies(combat);
    const support = living.find(e => e.role === 'support');
    const target = support || living.reduce((best, e) => (e.hp < best.hp ? e : best));
    return makeIntent(combat, 'precision_shot', { side: 'enemy', uid: target.uid });
}

const BEHAVIORS = { guard: guardIntent, medic: medicIntent, striker: strikerIntent };

export function chooseCompanionIntent(combat, context) {
    const { companion } = combat;
    if (!isActive(companion)) return null;
    if (companion.order) {
        const ordered = makeIntent(combat, companion.order.abilityId, companion.order.target);
        if (isIntentValid(combat, ordered)) return ordered;
    }
    const behavior = BEHAVIORS[companion.behavior];
    if (!behavior) throw new Error(`Unknown companion behavior: ${companion.behavior}`);
    return behavior(combat, context);
}

// --- Orders -----------------------------------------------------------------

export function companionOrderOptions(combat) {
    const { companion } = combat;
    if (!isActive(companion)) return [];
    return companion.abilities.map(abilityId => {
        const def = ABILITIES[abilityId];
        if (!def) throw new Error(`Unknown companion ability: ${abilityId}`);
        return { id: `order:${abilityId}`, label: def.label, target: def.target };
    });
}

export function buildCompanionOrder(combat, action) {
    const { companion } = combat;
    if (!companion) throw new CombatActionError('No companion to order');
    if (companion.downed) throw new CombatActionError('Companion is downed');
    const abilityId = action.id.slice('order:'.length);
    if (!companion.abilities.includes(abilityId)) {
        throw new CombatActionError(`${companion.name} cannot ${abilityId}`);
    }
    const target = ABILITIES[abilityId].target === 'enemy'
        ? { side: 'enemy', uid: resolveTarget(combat, action) }
        : { side: action.ally === 'companion' ? 'companion' : 'player' };
    if (abilityId === 'cleanse' && !isCleansable(sideUnit(combat, target.side))) {
        throw new CombatActionError('Nothing to cleanse');
    }
    return { order: { abilityId, target }, intent: makeIntent(combat, abilityId, target) };
}

// --- Execution --------------------------------------------------------------

function companionHit(draft, uid, amount, stagger, rng) {
    const evasion = getEnemy(draft, uid).evasion && getEnemy(draft, uid).evasion.Physical;
    if (typeof evasion === 'number' && rng() < evasion) {
        draft.events.push({ type: 'miss', source: 'companion', target: uid });
        return;
    }
    draft.events.push({ type: 'hit', source: 'companion', target: uid, amount, crit: false });
    const isPlayerTarget = draft.combat.player.targetUid === uid;
    const killed = dealDamage(draft, uid, amount);
    if (isPlayerTarget) addMomentum(draft, 'assist');
    if (killed) killEnemy(draft, uid, { momentum: false });
    else staggerEnemy(draft, uid, stagger, 0);
}

function execAttack(draft, intent, rng) {
    const { uid } = intent.target;
    if (intent.moveId === 'precision_shot') {
        companionHit(draft, uid, draft.combat.companion.abilityValue, PRECISION_STAGGER, rng);
        return;
    }
    const damage = Math.max(1, draft.combat.companion.attack - effectiveEnemyDefense(getEnemy(draft, uid)));
    companionHit(draft, uid, damage, STRIKE_STAGGER, rng);
}

function execTaunt(draft, intent) {
    const enemy = getEnemy(draft, intent.target.uid);
    const target = { side: 'companion' };
    setEnemy(draft, { ...enemy, intent: { ...enemy.intent, target, taunted: true } });
    draft.events.push({ type: 'intent', uid: enemy.uid, target });
}

function execHeal(draft, intent) {
    const { side } = intent.target;
    const unit = sideUnit(draft.combat, side);
    const hp = Math.min(unit.maxHp, unit.hp + draft.combat.companion.abilityValue);
    draft.combat[side] = { ...unit, hp };
    draft.events.push({ type: 'heal', source: 'companion', target: side, amount: hp - unit.hp });
    if (side === 'player' && draft.context.cybernetics.naniteShielding) giveAllyStatus(draft, 'player', { ...NANITE_SHIELD });
}

function execCleanse(draft, intent) {
    const { side } = intent.target;
    let unit = sideUnit(draft.combat, side);
    CLEANSE_TYPES.filter(type => hasStatus(unit, type)).forEach(type => {
        unit = removeStatus(unit, type);
        draft.events.push({ type: 'status', uid: side, status: type, kind: 'expired' });
    });
    draft.combat[side] = unit;
}

function execShield(draft, intent) {
    const status = { type: 'defenseBoost', value: draft.combat.companion.abilityValue, duration: SHIELD_DURATION };
    giveAllyStatus(draft, intent.target.side, status);
}

const EXECUTORS = {
    strike: execAttack, precision_shot: execAttack, taunt: execTaunt,
    heal: execHeal, cleanse: execCleanse, shield: execShield
};

export function applyCompanionTurn(combat, context, rng) {
    if (!isActive(combat.companion)) return { combat, events: [] };
    const draft = { combat: clone(combat), events: [], context };
    const { companion } = draft.combat;
    const planned = companion.order ? chooseCompanionIntent(draft.combat, context) : companion.intent;
    const intent = isIntentValid(draft.combat, planned) ? planned : chooseCompanionIntent(draft.combat, context);
    draft.combat.companion = { ...companion, order: null };
    EXECUTORS[intent.moveId](draft, intent, rng);
    draft.combat.companion = { ...draft.combat.companion, intent: null };
    return { combat: draft.combat, events: draft.events };
}

// --- Damage -----------------------------------------------------------------

export function damageCompanion(combat, amount) {
    const { companion } = combat;
    if (!companion) throw new Error('No companion to damage');
    if (companion.downed) return { combat, events: [] };
    const hp = Math.max(0, companion.hp - amount);
    if (hp > 0) return { combat: { ...clone(combat), companion: { ...clone(companion), hp } }, events: [] };
    const downed = { ...clone(companion), hp: 0, downed: true, intent: null, order: null };
    return { combat: { ...clone(combat), companion: downed }, events: [{ type: 'companionDowned' }] };
}
