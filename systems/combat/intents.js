import { enemyHitDamage } from './damage.js';
import { hasStatus } from './statuses.js';

export const MOVE_KINDS = ['attack', 'multi', 'heavy', 'support', 'debuff', 'guard'];
export const TARGET_RULES = ['player', 'companion', 'weakest', 'allyLowestHp', 'self'];

const HIDDEN_INTENT = { hidden: true, label: '???' };
const STANCE_DEFENSE = { Vanguard: 5, Berserker: -3 };

function livingAllies(combat, enemyUid) {
    return combat.enemies.filter(e => e.uid !== enemyUid && e.hp > 0);
}

function companionAvailable(combat) {
    return Boolean(combat.companion) && !combat.companion.downed;
}

function lowestHpAlly(combat, enemyUid) {
    const allies = livingAllies(combat, enemyUid);
    if (allies.length === 0) return null;
    return allies.reduce((low, e) => (e.hp / e.maxHp < low.hp / low.maxHp ? e : low));
}

export function resolveTarget(rule, combat, enemyUid) {
    if (!TARGET_RULES.includes(rule)) throw new Error(`Unknown target rule: ${rule}`);
    if (rule === 'player') return { side: 'player' };
    if (rule === 'self') return { side: 'enemy', uid: enemyUid };
    if (rule === 'allyLowestHp') {
        const ally = lowestHpAlly(combat, enemyUid);
        return { side: 'enemy', uid: ally ? ally.uid : enemyUid };
    }
    if (combat.player.stance === 'Vanguard' || !companionAvailable(combat)) return { side: 'player' };
    if (rule === 'companion') return { side: 'companion' };
    return combat.companion.hp < combat.player.hp ? { side: 'companion' } : { side: 'player' };
}

function statusDefenseBonus(unit) {
    return unit.statuses
        .filter(s => s.type === 'defenseBoost')
        .reduce((sum, s) => sum + s.value, 0);
}

export function playerDefense(combat, context) {
    const base = context.player.defense + statusDefenseBonus(combat.player);
    return Math.max(0, base + (STANCE_DEFENSE[combat.player.stance] || 0));
}

function findMove(enemy, moveId) {
    const found = enemy.moves.find(m => m.id === moveId);
    if (!found) throw new Error(`Enemy ${enemy.name} has no move ${moveId}`);
    return found;
}

function assertKind(move) {
    if (!MOVE_KINDS.includes(move.kind)) throw new Error(`Unknown move kind: ${move.kind}`);
}

export function companionDefense(combat) {
    return combat.companion.defense + statusDefenseBonus(combat.companion);
}

function targetDefense(target, combat, context) {
    if (target.side === 'player') return playerDefense(combat, context);
    if (target.side === 'companion') return companionDefense(combat);
    throw new Error('Damaging moves cannot target an enemy');
}

function targetMaxHp(target, combat) {
    if (target.side === 'player') return combat.player.maxHp;
    if (target.side === 'companion') return combat.companion.maxHp;
    return combat.enemies.find(e => e.uid === target.uid).maxHp;
}

function previewFor(move, intent, enemy, combat, context) {
    const attackBuff = move.effect?.attackBuff;
    const buffPreview = attackBuff === undefined ? {} : { attackBuff };
    const damageAt = () => enemyHitDamage({
        attack: enemy.attack + (attackBuff ?? 0),
        multiplier: move.multiplier ?? 1,
        defense: targetDefense(intent.target, combat, context)
    });
    switch (move.kind) {
        case 'attack':
        case 'heavy':
            return { damage: damageAt(), ...buffPreview };
        case 'multi':
            return { damage: damageAt(), hits: move.hits, ...buffPreview };
        case 'support':
            return move.effect?.heal !== undefined
                ? { heal: Math.floor(targetMaxHp(intent.target, combat) * move.effect.heal) }
                : {};
        case 'debuff':
            return move.effect?.momentumDrain !== undefined ? { drain: move.effect.momentumDrain } : {};
        default:
            return {};
    }
}

export function previewIntent(intent, enemy, combat, context) {
    const move = findMove(enemy, intent.moveId);
    assertKind(move);
    return { ...intent, preview: previewFor(move, intent, enemy, combat, context) };
}

function conditionHolds(move, enemy, combat) {
    const { allyHpBelow, selfHpBelow, playerStatus } = move.when;
    if (allyHpBelow !== undefined) {
        const ally = lowestHpAlly(combat, enemy.uid);
        if (ally && ally.hp / ally.maxHp < allyHpBelow) return true;
    }
    if (playerStatus !== undefined && hasStatus(combat.player, playerStatus)) return true;
    return selfHpBelow !== undefined && enemy.hp / enemy.maxHp < selfHpBelow;
}

const isSpent = (move, enemy) => Boolean(move.once) && enemy.usedMoves.includes(move.id);

function pickWeighted(moves, rng) {
    const total = moves.reduce((sum, m) => sum + (m.weight ?? 1), 0);
    const roll = rng() * total;
    let cumulative = 0;
    for (const m of moves) {
        cumulative += m.weight ?? 1;
        if (roll < cumulative) return m;
    }
    return moves[moves.length - 1];
}

function pickMove(enemy, combat, rng) {
    if (enemy.moves.length === 0) throw new Error(`Enemy ${enemy.name} has no moves`);
    const triggered = enemy.moves.find(m => m.when && !isSpent(m, enemy) && conditionHolds(m, enemy, combat));
    if (triggered) return { move: triggered, patternIndex: enemy.patternIndex };
    const plain = enemy.moves.filter(m => !m.when);
    if (plain.length === 0) throw new Error(`Enemy ${enemy.name} has no usable move`);
    if (enemy.pattern === 'sequence') {
        const index = enemy.patternIndex % plain.length;
        return { move: plain[index], patternIndex: (index + 1) % plain.length };
    }
    return { move: pickWeighted(plain, rng), patternIndex: enemy.patternIndex };
}

export function chooseIntent(enemy, combat, context, rng) {
    const { move, patternIndex } = pickMove(enemy, combat, rng);
    assertKind(move);
    const base = {
        moveId: move.id,
        kind: move.kind,
        target: resolveTarget(move.target, combat, enemy.uid),
        label: move.label ?? move.id
    };
    const isHeavy = move.kind === 'heavy';
    if (isHeavy) base.chargeLeft = move.chargeRounds;
    const intent = previewIntent(base, enemy, combat, context);
    const charge = isHeavy ? { moveId: move.id, roundsLeft: move.chargeRounds } : null;
    return { ...enemy, intent, patternIndex, charge };
}

function bossPhaseHidden(enemy, context) {
    const boss = context.data.bosses.find(b => b.name === enemy.name);
    if (!boss) throw new Error(`Unknown boss template: ${enemy.name}`);
    return Boolean(boss.phases[enemy.phaseIndex - 1]?.hiddenIntent);
}

export function isTelegraphed(enemy, combat, context) {
    const hidden = enemy.isBoss && enemy.phaseIndex >= 1
        ? bossPhaseHidden(enemy, context)
        : Boolean(enemy.hiddenIntent);
    return !hidden || context.scannerLevel >= 2 || context.role === 'Scientist';
}

// The player's defense can change after the enemy picked its move, so the preview is worked out again here.
export function visibleIntent(enemy, combat, context) {
    if (!isTelegraphed(enemy, combat, context)) return { ...HIDDEN_INTENT };
    if (!enemy.intent || enemy.intent.kind === 'stunned') return enemy.intent;
    return previewIntent(enemy.intent, enemy, combat, context);
}
