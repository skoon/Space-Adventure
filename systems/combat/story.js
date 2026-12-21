import { isLiving, livingEnemies, getEnemy, setEnemy, retargetIfNeeded, CombatActionError } from './actions.js';
import { rollCheck, rollEvent } from './roll.js';

const SURRENDER_HP_FRACTION = 0.25;
const INTERROGATE_CHECK = { attribute: 'charisma', dc: 12 };
export const SURRENDER_OPTIONS = ['spare', 'execute', 'interrogate'];
export const OFFER_OPTIONS = ['accept', 'decline'];
const OFFER_OUTCOMES = ['win', 'lose'];
const SPARE_REPUTATION = 3;
const EXECUTE_REPUTATION = -3;

const emit = (draft, event) => draft.events.push(event);
const sumInto = (target, source) => {
    Object.entries(source || {}).forEach(([key, value]) => { target[key] = (target[key] || 0) + value; });
};

function mergeFlags(combat, { setFlags, incFlags, reputation }) {
    const flags = combat.flagsToSet;
    Object.assign(flags.setFlags, setFlags);
    sumInto(flags.incFlags, incFlags);
    sumInto(flags.reputation, reputation);
}

// --- Boss phases ------------------------------------------------------------

function bossPhases(enemy, context) {
    const boss = context.data.bosses.find(b => b.name === enemy.name);
    if (!boss) throw new Error(`Unknown boss template: ${enemy.name}`);
    return boss.phases || [];
}

function phaseLine(draft, enemy, phaseIndex) {
    const line = draft.combat.script.phaseLines[phaseIndex];
    if (!line) return;
    const { speaker, text } = typeof line === 'string' ? { speaker: enemy.name, text: line } : line;
    emit(draft, { type: 'line', speaker, text });
}

// One phase per check, like the old checkPhaseTransition.
function advancePhase(draft, enemy) {
    const phases = bossPhases(enemy, draft.context);
    const next = phases[enemy.phaseIndex];
    if (!next || enemy.hp / enemy.maxHp > next.threshold) return;
    const phaseIndex = enemy.phaseIndex + 1;
    setEnemy(draft, {
        ...enemy, phaseIndex, attack: enemy.attack + (next.attackBuff || 0),
        defense: Math.max(0, enemy.defense + (next.defenseBuff || 0) - (next.defenseNerf || 0))
    });
    emit(draft, { type: 'phase', uid: enemy.uid, phaseIndex, name: next.name, msg: next.msg });
    phaseLine(draft, enemy, phaseIndex);
}

function advancePhases(draft) {
    livingEnemies(draft.combat).filter(e => e.isBoss).forEach(e => advancePhase(draft, e));
}

// --- Beats ------------------------------------------------------------------

function waveEnemy(combat, index) {
    const enemy = combat.enemies[index];
    if (!enemy) throw new Error(`Beat refers to enemy ${index}, but the wave has ${combat.enemies.length}`);
    return enemy;
}

// Enemy-indexed beats belong to one wave (default 0); they are idle in every other wave.
function beatHolds(combat, when) {
    const inWave = combat.waveIndex === (when.wave ?? 0);
    if (when.round !== undefined) return (when.wave === undefined || inWave) && combat.round >= when.round;
    if (!inWave) return false;
    if (when.enemyHpBelow !== undefined) {
        const enemy = waveEnemy(combat, when.enemy);
        return isLiving(enemy) && enemy.hp / enemy.maxHp <= when.enemyHpBelow;
    }
    if (when.enemyDefeated !== undefined) return !isLiving(waveEnemy(combat, when.enemyDefeated));
    throw new Error(`Unknown beat condition: ${JSON.stringify(when)}`);
}

function fireBeats(draft) {
    const { combat } = draft;
    combat.script.beats.forEach((beat, index) => {
        if (combat.firedBeats.includes(index) || !beatHolds(combat, beat.when)) return;
        combat.firedBeats.push(index);
        emit(draft, { type: 'line', speaker: beat.line.speaker, text: beat.line.text });
    });
}

// Runs after every step, whatever the phase.
export function runStoryStep(draft) {
    advancePhases(draft);
    fireBeats(draft);
}

// --- Pending choices --------------------------------------------------------

function offerDue(combat) {
    const { offer } = combat.script;
    return Boolean(offer) && !combat.offerShown && combat.enemies.some(e => e.isBoss && e.phaseIndex >= offer.atPhase);
}

function surrenderCandidate(combat) {
    return livingEnemies(combat).find(e =>
        e.surrender && !e.surrenderOffered && e.hp <= SURRENDER_HP_FRACTION * e.maxHp);
}

// Called only at player-phase boundaries.
export function openPendingChoice(draft) {
    const { combat } = draft;
    if (combat.pendingChoice || combat.outcome) return;
    if (offerDue(combat)) {
        combat.offerShown = true;
        combat.pendingChoice = { kind: 'offer', options: [...OFFER_OPTIONS], text: combat.script.offer.text };
        return;
    }
    const enemy = surrenderCandidate(combat);
    if (!enemy) return;
    setEnemy(draft, { ...enemy, surrenderOffered: true });
    combat.pendingChoice = { kind: 'surrender', enemyUid: enemy.uid, options: [...SURRENDER_OPTIONS] };
}

function defaultSurrenderFlags(option, faction) {
    if (option === 'spare') return { reputation: faction ? { [faction]: SPARE_REPUTATION } : {} };
    if (option === 'execute') {
        return { incFlags: { executions: 1 }, reputation: faction ? { [faction]: EXECUTE_REPUTATION } : {} };
    }
    return {};
}

function surrenderFlags(combat, option) {
    const scripted = combat.script.surrender && combat.script.surrender[option];
    return scripted || defaultSurrenderFlags(option, combat.faction);
}

function leaveFight(draft, uid, patch) {
    setEnemy(draft, { ...getEnemy(draft, uid), ...patch });
    retargetIfNeeded(draft);
}

function interrogate(draft, enemy, rng) {
    const roll = rollCheck(INTERROGATE_CHECK, draft.context, rng);
    emit(draft, rollEvent(roll));
    if (!roll.success) {
        leaveFight(draft, enemy.uid, { fled: true, surrendered: true });
        return false;
    }
    const bonusDrop = enemy.drops.length > 0 ? enemy.drops[Math.floor(rng() * enemy.drops.length)] : null;
    leaveFight(draft, enemy.uid, { surrendered: true, bonusDrop });
    return true;
}

function resolveSurrender(draft, choice, option, rng) {
    const enemy = getEnemy(draft, choice.enemyUid);
    const event = { type: 'surrender', uid: enemy.uid, option };
    if (option === 'spare') leaveFight(draft, enemy.uid, { surrendered: true });
    else if (option === 'execute') leaveFight(draft, enemy.uid, { hp: 0, defeated: true });
    else event.success = interrogate(draft, enemy, rng);
    mergeFlags(draft.combat, surrenderFlags(draft.combat, option));
    emit(draft, event);
}

function resolveOffer(draft, option) {
    const { offer } = draft.combat.script;
    emit(draft, { type: 'choice', kind: 'offer', option });
    if (option === 'decline') return null;
    if (!OFFER_OUTCOMES.includes(offer.accept.outcome)) {
        throw new Error(`Offer outcome must be win or lose, not ${offer.accept.outcome}`);
    }
    mergeFlags(draft.combat, offer.accept);
    return offer.accept.outcome;
}

// Applies the player's pick. Returns an outcome type when the pick ends the fight, else null.
export function resolveStoryChoice(draft, choice, option, rng) {
    if (!choice.options.includes(option)) throw new CombatActionError(`Not a valid option: ${option}`);
    draft.combat.pendingChoice = null;
    if (choice.kind === 'surrender') {
        resolveSurrender(draft, choice, option, rng);
        return null;
    }
    if (choice.kind === 'offer') return resolveOffer(draft, option);
    throw new Error(`Unknown choice kind: ${choice.kind}`);
}
