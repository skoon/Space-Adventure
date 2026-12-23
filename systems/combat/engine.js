import {
    applyAction, getAvailableActions, setTarget as baseSetTarget, CombatActionError, isLiving, livingEnemies,
    getEnemy, setEnemy, addMomentum, killEnemy
} from './actions.js';
import { chooseIntent, isTelegraphed, resolveTarget, playerDefense, companionDefense } from './intents.js';
import { chooseCompanionIntent, applyCompanionTurn, damageCompanion } from './companion-ai.js';
import { createCombatState, buildWave, leaderOfWave } from './encounter.js';
import { tickUnit, hasStatus, addStatus } from './statuses.js';
import { enemyHitDamage } from './damage.js';
import { runStoryStep, openPendingChoice, resolveStoryChoice } from './story.js';

export { getAvailableActions, CombatActionError };

const GLITCH_THRESHOLD = 15;
const GLITCH_CHANCE_PER_POINT = 0.05;
const GLITCH_DAMAGE = 10;
const EMERGENCY_HP_FRACTION = 0.2;
const OXYGEN_DAMAGE_FRACTION = 0.1;
// Applied during the enemy phase, so duration 2 keeps it up through the next player phase.
const GUARD_DURATION = 2;
const VANGUARD_TAUNTED_RULES = ['weakest', 'companion'];

const clone = (value) => JSON.parse(JSON.stringify(value));
const companionAvailable = (combat) => Boolean(combat.companion) && !combat.companion.downed;
const emit = (draft, event) => draft.events.push(event);
const patchPlayer = (draft, patch) => { draft.combat.player = { ...draft.combat.player, ...patch }; };
const emptyFlags = () => ({ setFlags: {}, incFlags: {}, reputation: {} });

function newDraft(combat, context, rng, events = []) {
    return { combat: clone(combat), events, context, rng };
}

function result(draft) {
    return { combat: draft.combat, events: draft.events };
}

// The loop stops when the fight is over or waiting on a choice.
const isHalted = (draft) => draft.combat.phase === 'ended' || Boolean(draft.combat.outcome) || Boolean(draft.combat.pendingChoice);

function assertActive(combat) {
    if (combat.phase === 'ended' || combat.outcome) throw new CombatActionError('Combat has ended');
}

function assertPlayerPhase(combat) {
    assertActive(combat);
    if (combat.phase !== 'player') throw new CombatActionError(`Cannot end the turn during the ${combat.phase} phase`);
    if (combat.pendingChoice) throw new CombatActionError('A choice is pending');
}

// --- Intents ----------------------------------------------------------------

function moveOf(enemy, moveId) {
    const move = enemy.moves.find(m => m.id === moveId);
    if (!move) throw new Error(`Enemy ${enemy.name} has no move ${moveId}`);
    return move;
}

// Vanguard redirects at choice time, so the intent would otherwise show the player as the target.
// `shownTarget` remembers who it would have been aimed at, for the "saved" check.
function tagShownTarget(enemy, combat) {
    const { intent } = enemy;
    if (!intent || !VANGUARD_TAUNTED_RULES.includes(moveOf(enemy, intent.moveId).target)) return enemy;
    if (combat.player.stance !== 'Vanguard') return enemy;
    const neutral = { ...combat, player: { ...combat.player, stance: 'Neutral' } };
    const shown = resolveTarget(moveOf(enemy, intent.moveId).target, neutral, enemy.uid);
    return shown.side === intent.target.side ? enemy : { ...enemy, intent: { ...intent, shownTarget: shown } };
}

function pickIntent(draft, uid) {
    const enemy = getEnemy(draft, uid);
    if (enemy.charge && enemy.charge.roundsLeft > 0) throw new Error(`Enemy ${enemy.name} is mid-charge and keeps its intent`);
    const chosen = chooseIntent(enemy, draft.combat, draft.context, draft.rng);
    setEnemy(draft, tagShownTarget(chosen, draft.combat));
}

function refreshCompanionIntent(draft) {
    const { companion } = draft.combat;
    if (!companion || companion.order) return;
    const intent = livingEnemies(draft.combat).length > 0 ? chooseCompanionIntent(draft.combat, draft.context) : null;
    draft.combat.companion = { ...companion, intent };
}

// --- Ending and waves -------------------------------------------------------

function recordDefeated(combat) {
    combat.enemies.filter(e => !isLiving(e) && !e.fled && !combat.defeated.some(d => d.uid === e.uid)).forEach(e => {
        combat.defeated.push({
            uid: e.uid, name: e.name, rewardXp: e.rewardXp, drops: e.drops, isBoss: e.isBoss, surrendered: e.surrendered,
            ...(e.bonusDrop === undefined ? {} : { bonusDrop: e.bonusDrop })
        });
    });
}

function finish(draft, type) {
    const { combat } = draft;
    const flags = { ...emptyFlags(), ...combat.flagsToSet };
    combat.outcome = {
        type, defeated: clone(combat.defeated), companionDowned: Boolean(combat.companion && combat.companion.downed),
        companionSaved: Boolean(combat.companionSaved), flags: clone(flags)
    };
    combat.phase = 'ended';
    combat.pendingChoice = null;
    emit(draft, { type });
}

function spawnWave(draft) {
    const { combat, context } = draft;
    const firstUid = Math.max(...combat.enemies.map(e => Number(e.uid.slice(1)))) + 1;
    const next = combat.waveIndex + 1;
    const wave = clone(buildWave(combat.waves[next], context, draft.rng, firstUid, leaderOfWave(combat.leader, next)));
    combat.waveIndex = next;
    combat.enemies = wave;
    patchPlayer(draft, { targetUid: wave[0].uid });
    wave.forEach(e => pickIntent(draft, e.uid));
    refreshCompanionIntent(draft);
    emit(draft, { type: 'wave', index: combat.waveIndex, enemies: wave.map(e => e.name) });
}

// Returns 'ended', 'wave' (a new wave replaced the old one) or null (the fight goes on).
function checkEnd(draft) {
    const { combat } = draft;
    recordDefeated(combat);
    runStoryStep(draft);
    if (combat.player.hp <= 0) {
        finish(draft, 'lose');
        return 'ended';
    }
    if (livingEnemies(combat).length > 0) return null;
    if (combat.waveIndex + 1 < combat.waves.length) {
        spawnWave(draft);
        return 'wave';
    }
    finish(draft, 'win');
    return 'ended';
}

// --- Enemy hits -------------------------------------------------------------

function markSaved(draft, enemy) {
    if (draft.combat.companionSaved) return;
    draft.combat.companionSaved = true;
    emit(draft, { type: 'saved', uid: enemy.uid });
}

function resolveLanding(draft, enemy, intent, move) {
    const { combat } = draft;
    const { side } = intent.target;
    if (side === 'player') {
        if (intent.shownTarget && intent.shownTarget.side === 'companion' && companionAvailable(combat)) markSaved(draft, enemy);
        return 'player';
    }
    if (side !== 'companion') throw new Error(`Enemy ${enemy.name} cannot hit target side ${side}`);
    if (!companionAvailable(combat)) return 'player';
    if (!intent.taunted && combat.player.stance === 'Vanguard' && VANGUARD_TAUNTED_RULES.includes(move.target)) {
        markSaved(draft, enemy);
        return 'player';
    }
    return 'companion';
}

function spendEvadeCharge(unit) {
    const statuses = unit.statuses
        .map(s => (s.type === 'evade' ? { ...s, charges: s.charges - 1 } : s))
        .filter(s => s.type !== 'evade' || s.charges > 0);
    return { ...unit, statuses };
}

// Momentum for reading the enemy: a Block or Dodge against a shown intent.
// kind is 'dodge' (a Dodge-sourced evade) or 'block'.
function rewardReadDefense(draft, enemy, kind) {
    if (kind === 'dodge' && draft.context.passives.fleetingShadow) {
        addMomentum(draft, 'fleetingShadow');
        patchPlayer(draft, { apBonusNextRound: draft.combat.player.apBonusNextRound + 1 });
    }
    if (!isTelegraphed(enemy, draft.combat, draft.context)) return;
    if (draft.combat.player.roundFlags.readDefense) return;
    addMomentum(draft, 'readDefense');
    if (kind === 'block' && draft.combat.player.stance === 'Vanguard') addMomentum(draft, 'vanguardBlock');
}

// Returns true when the hit landed.
function hitPlayer(draft, enemy, multiplier) {
    const { combat, context } = draft;
    const evade = combat.player.statuses.find(s => s.type === 'evade');
    if (evade) {
        draft.combat.player = spendEvadeCharge(combat.player);
        emit(draft, { type: 'evade', target: 'player', uid: enemy.uid });
        if (evade.source === 'dodge') rewardReadDefense(draft, enemy, 'dodge');
        return false;
    }
    const { evasion } = context.player;
    if (evasion > 0 && draft.rng() < evasion) {
        emit(draft, { type: 'evade', target: 'player', uid: enemy.uid, passive: true });
        return false;
    }
    const blocking = hasStatus(combat.player, 'blocking');
    const amount = enemyHitDamage({
        attack: enemy.attack, multiplier, defense: playerDefense(combat, context), blocking,
        damageReduction: context.player.damageReduction
    });
    patchPlayer(draft, { hp: Math.max(0, combat.player.hp - amount) });
    emit(draft, { type: 'hit', source: enemy.uid, target: 'player', amount });
    if (blocking) {
        emit(draft, { type: 'block', target: 'player', uid: enemy.uid });
        rewardReadDefense(draft, enemy, 'block');
    }
    return true;
}

function hitCompanion(draft, enemy, multiplier) {
    const { combat } = draft;
    const evade = combat.companion.statuses.find(s => s.type === 'evade');
    if (evade) {
        draft.combat.companion = spendEvadeCharge(combat.companion);
        emit(draft, { type: 'evade', target: 'companion', uid: enemy.uid });
        markSaved(draft, enemy);
        return false;
    }
    const amount = enemyHitDamage({ attack: enemy.attack, multiplier, defense: companionDefense(combat) });
    emit(draft, { type: 'hit', source: enemy.uid, target: 'companion', amount });
    const damaged = damageCompanion(combat, amount);
    draft.combat = damaged.combat;
    draft.events.push(...damaged.events);
    return true;
}

// --- Move effects -----------------------------------------------------------

function applyPlayerStatus(draft, status) {
    const player = addStatus(draft.combat.player, status);
    if (player.statuses.length === draft.combat.player.statuses.length) return;
    draft.combat.player = player;
    emit(draft, { type: 'status', uid: 'player', status: status.type, kind: 'applied' });
}

function drainMomentum(draft, amount, source) {
    const { momentum } = draft.combat.player;
    const lost = Math.min(momentum, amount);
    if (lost === 0) return;
    patchPlayer(draft, { momentum: momentum - lost });
    emit(draft, { type: 'momentum', amount: -lost, source });
}

function stripDefenseBoost(draft, amount) {
    const statuses = draft.combat.player.statuses
        .map(s => (s.type === 'defenseBoost' ? { ...s, value: s.value - amount } : s))
        .filter(s => s.type !== 'defenseBoost' || s.value > 0);
    if (statuses.length < draft.combat.player.statuses.length) {
        emit(draft, { type: 'status', uid: 'player', status: 'defenseBoost', kind: 'expired' });
    }
    patchPlayer(draft, { statuses });
}

function executeDebuff(draft, enemy, intent, move) {
    const effect = move.effect || {};
    if (effect.momentumDrain) drainMomentum(draft, effect.momentumDrain, 'drain');
    if (effect.apDrain) applyPlayerStatus(draft, { type: 'apDrained', value: effect.apDrain, duration: 1 });
    if (effect.freeze) applyPlayerStatus(draft, { type: 'frozen', duration: 1 });
    if (effect.stripDefenseBoost) stripDefenseBoost(draft, effect.stripDefenseBoost);
    if (effect.applyStatus) applyPlayerStatus(draft, { ...effect.applyStatus });
}

function executeStrikes(draft, enemy, intent, move) {
    const hits = move.kind === 'multi' ? move.hits : 1;
    const multiplier = move.multiplier ?? 1;
    let landed = false;
    for (let i = 0; i < hits; i++) {
        const side = resolveLanding(draft, enemy, intent, move);
        const hit = side === 'companion' ? hitCompanion(draft, enemy, multiplier) : hitPlayer(draft, enemy, multiplier);
        landed = landed || (hit && side === 'player');
        if (draft.combat.player.hp <= 0) return;
    }
    if (landed && move.effect && move.effect.applyStatus) applyPlayerStatus(draft, { ...move.effect.applyStatus });
}

function executeSupport(draft, enemy, intent, move) {
    const fraction = move.effect && move.effect.heal;
    if (fraction === undefined) throw new Error(`Support move ${move.id} has no supported effect`);
    const aimed = intent.target.uid && getEnemy(draft, intent.target.uid);
    const target = aimed && isLiving(aimed) ? aimed : getEnemy(draft, resolveTarget('allyLowestHp', draft.combat, enemy.uid).uid);
    const hp = Math.min(target.maxHp, target.hp + Math.floor(target.maxHp * fraction));
    setEnemy(draft, { ...target, hp });
    emit(draft, { type: 'heal', source: enemy.uid, target: target.uid, amount: hp - target.hp });
}

function executeGuard(draft, enemy) {
    const current = getEnemy(draft, enemy.uid);
    const existing = current.statuses.find(s => s.type === 'guard');
    if (existing) {
        const duration = Math.max(existing.duration, GUARD_DURATION);
        if (duration === existing.duration) return;
        setEnemy(draft, { ...current, statuses: current.statuses.map(s => (s === existing ? { ...s, duration } : s)) });
    } else {
        setEnemy(draft, addStatus(current, { type: 'guard', duration: GUARD_DURATION }));
    }
    emit(draft, { type: 'status', uid: enemy.uid, status: 'guard', kind: 'applied' });
}

const EXECUTORS = {
    attack: executeStrikes, heavy: executeStrikes, multi: executeStrikes,
    support: executeSupport, debuff: executeDebuff, guard: executeGuard
};

function advanceCharge(draft, enemy) {
    const roundsLeft = enemy.charge.roundsLeft - 1;
    setEnemy(draft, { ...enemy, charge: { ...enemy.charge, roundsLeft }, intent: { ...enemy.intent, chargeLeft: roundsLeft } });
    emit(draft, { type: 'charge', uid: enemy.uid, roundsLeft });
}

// Runs as the move fires, so a stun before then delays a once-only move instead of using it up.
function applyMoveCost(draft, uid, move) {
    const enemy = getEnemy(draft, uid);
    const attackBuff = move.effect?.attackBuff ?? 0;
    if (!move.once && !attackBuff) return enemy;
    const usedMoves = move.once ? [...enemy.usedMoves, move.id] : enemy.usedMoves;
    const changed = { ...enemy, attack: enemy.attack + attackBuff, usedMoves };
    setEnemy(draft, changed);
    if (attackBuff) emit(draft, { type: 'empower', uid, amount: attackBuff });
    return changed;
}

function fire(draft, enemy) {
    const { intent } = enemy;
    const execute = EXECUTORS[intent.kind];
    if (!execute) throw new Error(`Enemy ${enemy.name} has an intent it cannot carry out: ${intent.kind}`);
    if (intent.kind === 'heavy') setEnemy(draft, { ...enemy, charge: null });
    const move = moveOf(enemy, intent.moveId);
    execute(draft, applyMoveCost(draft, enemy.uid, move), intent, move);
}

function enemyAct(draft, uid) {
    const enemy = getEnemy(draft, uid);
    if (!isLiving(enemy)) return;
    if (hasStatus(enemy, 'stunned')) {
        pickIntent(draft, uid);
        return;
    }
    if (hasStatus(enemy, 'delayed')) return;
    if (enemy.intent.kind === 'heavy' && enemy.charge && enemy.charge.roundsLeft > 0) {
        advanceCharge(draft, enemy);
        return;
    }
    fire(draft, enemy);
    if (draft.combat.player.hp > 0) pickIntent(draft, uid);
}

// --- Phases -----------------------------------------------------------------

function runCompanionPhase(draft) {
    draft.combat.phase = 'companion';
    const turn = applyCompanionTurn(draft.combat, draft.context, draft.rng);
    draft.combat = turn.combat;
    draft.events.push(...turn.events);
    refreshCompanionIntent(draft);
}

function runEnemyPhase(draft) {
    draft.combat.phase = 'enemy';
    for (const { uid } of livingEnemies(draft.combat)) {
        enemyAct(draft, uid);
        const status = checkEnd(draft);
        if (isHalted(draft)) return status;
    }
    return null;
}

function endRound(draft) {
    if (draft.context.environment === 'Solar Radiation') drainMomentum(draft, 1, 'solarRadiation');
}

function nextRoundAp(player) {
    const frozen = hasStatus(player, 'frozen') ? 1 : 0;
    const drain = player.statuses.find(s => s.type === 'apDrained');
    const base = Math.max(1, player.maxAp - frozen - (drain ? drain.value : 0));
    return base + (player.stance === 'Support Overclock' ? 1 : 0) + player.apBonusNextRound;
}

function tickEnemies(draft) {
    for (const { uid } of livingEnemies(draft.combat)) {
        const ticked = tickUnit(getEnemy(draft, uid));
        setEnemy(draft, ticked.unit);
        draft.events.push(...ticked.events);
        if (ticked.unit.hp <= 0) killEnemy(draft, uid);
    }
}

function tickUnits(draft) {
    const player = tickUnit(draft.combat.player);
    draft.combat.player = player.unit;
    draft.events.push(...player.events.map(e => ({ ...e, uid: 'player' })));
    if (companionAvailable(draft.combat)) {
        const companion = tickUnit(draft.combat.companion);
        draft.combat.companion = companion.unit;
        draft.events.push(...companion.events.map(e => ({ ...e, uid: 'companion' })));
        if (companion.unit.hp <= 0) {
            const downed = damageCompanion(draft.combat, 0);
            draft.combat = downed.combat;
            draft.events.push(...downed.events);
        }
    }
    tickEnemies(draft);
}

function healPlayer(draft, amount, source) {
    const { hp, maxHp } = draft.combat.player;
    const healed = Math.min(maxHp, hp + amount);
    if (healed === hp) return;
    patchPlayer(draft, { hp: healed });
    emit(draft, { type: 'heal', target: 'player', amount: healed - hp, source });
}

function rollGlitch(draft) {
    const { instability } = draft.context;
    if (instability <= GLITCH_THRESHOLD || draft.context.passives.glitchImmunity) return;
    const chance = Math.min(1, (instability - GLITCH_THRESHOLD) * GLITCH_CHANCE_PER_POINT);
    if (!(draft.rng() < chance)) return;
    const { ap, hp } = draft.combat.player;
    patchPlayer(draft, { ap: Math.max(0, ap - 1), hp: Math.max(0, hp - GLITCH_DAMAGE) });
    emit(draft, { type: 'glitch', damage: GLITCH_DAMAGE });
}

function applyVacuum(draft) {
    if (draft.context.environment !== 'Vacuum') return;
    const { combat } = draft;
    if (typeof combat.oxygen !== 'number') throw new Error('A Vacuum fight needs an oxygen value');
    combat.oxygen = Math.max(0, combat.oxygen - 1);
    const damage = combat.oxygen === 0 ? Math.floor(OXYGEN_DAMAGE_FRACTION * combat.player.maxHp) : 0;
    patchPlayer(draft, { hp: Math.max(0, combat.player.hp - damage) });
    emit(draft, { type: 'oxygen', oxygen: combat.oxygen, damage });
}

function checkEmergencyNanites(draft) {
    const heal = draft.context.passives.emergencyHeal || 0;
    const { player } = draft.combat;
    if (heal <= 0 || player.emergencyUsed || player.hp >= EMERGENCY_HP_FRACTION * player.maxHp) return;
    patchPlayer(draft, { emergencyUsed: true });
    healPlayer(draft, heal, 'emergency');
}

// Returns true if the fight ended during the round start.
function startRound(draft) {
    const { combat, context } = draft;
    combat.round += 1;
    combat.phase = 'player';
    const ap = nextRoundAp(combat.player);
    healPlayer(draft, context.passives.turnRegen || 0, 'turnRegen');
    tickUnits(draft);
    if (checkEnd(draft) === 'ended') return true;
    patchPlayer(draft, {
        ap, apBonusNextRound: 0,
        roundFlags: { assist: false, readDefense: false, siphon: false, freeAction: false }
    });
    rollGlitch(draft);
    applyVacuum(draft);
    if (checkEnd(draft) === 'ended') return true;
    checkEmergencyNanites(draft);
    refreshCompanionIntent(draft);
    openPendingChoice(draft);
    return false;
}

function closeRound(draft) {
    endRound(draft);
    startRound(draft);
}

// --- Public API -------------------------------------------------------------

export function createCombat(encounterDef, context, rng) {
    const created = clone(createCombatState(encounterDef, context, rng));
    created.companionSaved = false;
    created.flagsToSet = emptyFlags();
    created.offerShown = false;
    const draft = newDraft(created, context, rng);
    draft.combat.enemies = draft.combat.enemies.map(e => tagShownTarget(e, draft.combat));
    if (draft.combat.phase === 'enemy') {
        if (runEnemyPhase(draft) !== 'ended') closeRound(draft);
    } else {
        checkEnd(draft);
        openPendingChoice(draft);
    }
    return result(draft);
}

export function applyPlayerAction(combat, action, context, rng) {
    assertActive(combat);
    const applied = applyAction(combat, action, context, rng);
    const draft = newDraft(applied.combat, context, rng, applied.events);
    checkEnd(draft);
    if (!draft.combat.outcome) {
        openPendingChoice(draft);
        refreshCompanionIntent(draft);
    }
    return result(draft);
}

export function endPlayerTurn(combat, context, rng) {
    assertPlayerPhase(combat);
    const draft = newDraft(combat, context, rng);
    runCompanionPhase(draft);
    const afterCompanion = checkEnd(draft);
    if (isHalted(draft)) return result(draft);
    // A wave that arrives during the companion phase has not acted yet, so it sits out this enemy phase.
    if (afterCompanion === null && runEnemyPhase(draft) === 'ended') return result(draft);
    closeRound(draft);
    return result(draft);
}

export function setTarget(combat, uid, context) {
    assertActive(combat);
    const draft = newDraft(baseSetTarget(combat, uid), context, null);
    refreshCompanionIntent(draft);
    return result(draft);
}

export function resolveChoice(combat, choiceId, context, rng) {
    assertActive(combat);
    const choice = combat.pendingChoice;
    if (!choice) throw new CombatActionError('No choice is pending');
    const draft = newDraft(combat, context, rng);
    const endType = resolveStoryChoice(draft, choice, choiceId, rng);
    if (endType) {
        finish(draft, endType);
        return result(draft);
    }
    checkEnd(draft);
    if (!draft.combat.outcome) {
        openPendingChoice(draft);
        refreshCompanionIntent(draft);
    }
    return result(draft);
}
