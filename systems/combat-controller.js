// The impure layer between the pure combat engine (systems/combat/) and the rest of the game.
// It builds the engine's Context from game state, starts fights, runs engine calls, turns events into log text and
// applies outcomes (XP, credits, loot, flags, quests). Everything reaches the game through injected deps.
import {
    createCombat, applyPlayerAction, endPlayerTurn as engineEndPlayerTurn, setTarget as engineSetTarget, resolveChoice
} from './combat/engine.js';
import { getSituationOptions, resolveSituation, avoidXp } from './combat/situation.js';
import { leadEnemyName } from './combat/encounter.js';
import { weaponDamageType } from './combat/damage.js';
import { isLiving } from './combat/actions.js';
import { visibleIntent } from './combat/intents.js';
import { getCritChance, getEvasion } from './combat/player-chances.js';
import { formatEvent } from './combat-log.js';

const ATTRIBUTES = ['strength', 'agility', 'intelligence', 'charisma'];
const AMBUSH_ENCOUNTERS = {
    corsairs: 'ambush_corsairs', federation: 'ambush_federation', corsair_bounty_hunter: 'ambush_bounty_hunter'
};
const PLATING_REDUCTION = 0.1;
const TARGETING_CRIT_BONUS = 0.5;

const SITUATION_LABEL_KEYS = {
    fight: 'combatFight', sneak: 'combatSneak', talk: 'combatTalk', pay: 'combatPay', wave: 'combatWaveThrough'
};

const COMPANION_DOWNED_TRUST = -5;
const COMPANION_SAVED_TRUST = 2;
// The companion's own line replaces the generic one for these events.
const EVENT_CALLOUTS = { saved: 'saved', companionDowned: 'downed' };
// The companion calls these out the first time per fight an enemy shows an intent of that kind.
const INTENT_CALLOUTS = ['heavy', 'support'];
const LOSS_HP_FRACTION = 0.5;
const SETBACK_CREDIT_FRACTION = 0.1;
// Below this share of max HP the fight counts as intense (music).
const INTENSE_HP_FRACTION = 0.3;

// Same values the old engine's winCombat used.
const DEFAULT_DROPS = ['Energy Cell', 'Alien Crystal', 'Data Chip'];
const VOID_SENTINEL = 'Void Sentinel Alpha';
const SENTINEL_BLUEPRINTS = ['Quantum Shield Core Recipe', 'Plasma Targeting HUD Recipe'];
const EQUIPMENT_TYPES = ['weapon', 'armor', 'accessory'];
const EQUIPMENT_DROP = { chance: 0.2, bossChance: 0.5, rarityBonus: 0.05, bossRarityBonus: 0.25 };
const LOOT_RARITY_BONUS = { normal: 0, boss: 0.15 };
const CREDIT_VARIANCE = { min: 0.8, spread: 0.4 };

let deps = null;

export function initCombatController(injected) {
    deps = injected;
}

const inDerelict = () => Boolean(deps.state.derelict && deps.state.derelict.active);
const log = (line) => deps.ui.addLog(line);
const hasKeys = (object) => Boolean(object) && Object.keys(object).length > 0;

// --- Context ----------------------------------------------------------------

function inventoryCounts() {
    const counts = {};
    deps.state.inventory.forEach(name => {
        const item = deps.data.items[name];
        if (item && (item.effect === 'heal' || item.effect === 'damage')) counts[name] = (counts[name] || 0) + 1;
    });
    return counts;
}

function companionContext() {
    const record = deps.companions.getActiveCompanion();
    if (!record) return null;
    const level = record.level || 1;
    return {
        id: record.id, name: record.name, level,
        abilityValue: deps.companions.getCompanionAbilityValue(record.id, level), combat: record.combat
    };
}

function playerContext(gear, bonus) {
    const { character } = deps.state;
    const stats = deps.equipment.getGearStats();
    return {
        hp: character.hp, maxHp: character.maxHp,
        attack: stats.attack + bonus('attack'), defense: stats.defense + bonus('defense'),
        maxAp: character.maxAp || 3,
        critChance: getCritChance(character, bonus),
        critMultiplierBonus: gear.head === 'targeting_matrix' ? TARGETING_CRIT_BONUS : 0,
        evasion: getEvasion(character, bonus),
        damageReduction: gear.torso === 'subdermal_plating' ? PLATING_REDUCTION : 0,
        damageType: weaponDamageType(deps.data.items, character.equipment.weapon)
    };
}

function passivesContext(bonus) {
    const matrix = deps.skills.hasSkill('sci_energymatrix') ? 1 : 0;
    return {
        healOnKill: bonus('healOnKill'), healMultiplier: bonus('healMultiplier'), opportunistDmg: bonus('opportunistDmg'),
        plasmaDmgMultiplier: bonus('plasmaDmgMultiplier'), staggerMultiplier: bonus('staggerMultiplier'),
        turnRegen: bonus('turnRegen'), emergencyHeal: bonus('emergencyHeal'), glitchImmunity: bonus('glitchImmunity'),
        energySiphon: bonus('energySiphon') > 0, fleetingShadow: deps.skills.hasSkill('rogue_fleeting_shadow'),
        maxMomentumBonus: matrix, startMomentum: matrix
    };
}

function cyberneticsContext(gear) {
    const synergies = new Set(deps.cybernetics.getActiveSynergies().map(s => s.id));
    return {
        reflexBoosters: gear.arms === 'reflex_boosters', targetingMatrix: gear.head === 'targeting_matrix',
        targetLock: synergies.has('target_lock'), neuralOverdrive: synergies.has('neural_overdrive'),
        naniteShielding: synergies.has('nanite_shielding'), overcharge: synergies.has('cybernetic_overcharge')
    };
}

function locationContext() {
    const { state, data } = deps;
    const location = data.locations[state.currentLocation];
    const hazardLevel = location && location.hazardLevel !== undefined ? location.hazardLevel : 1;
    if (inDerelict()) return { hazardLevel, environment: 'Vacuum', oxygen: state.derelict.oxygen };
    return { hazardLevel, environment: (location && location.environment) || null, oxygen: null };
}

export function buildContext() {
    const { state } = deps;
    const { character } = state;
    const gear = character.cybernetics || {};
    const bonus = (name) => deps.skills.getPassiveBonus(name) || 0;
    const { enemyHpModifier, enemyDmgModifier } = deps.settings.getDifficulty();
    return {
        role: character.role, level: character.level,
        attributes: Object.fromEntries(ATTRIBUTES.map(name => [name, deps.character.getEffectiveAttribute(name)])),
        player: playerContext(gear, bonus),
        passives: passivesContext(bonus),
        skills: character.unlockedSkills, specs: character.unlockedSpecializations,
        cybernetics: cyberneticsContext(gear),
        instability: deps.cybernetics.getSystemInstability(),
        difficulty: { enemyHpModifier, enemyDmgModifier },
        credits: character.credits || 0,
        ...locationContext(),
        scannerLevel: deps.ship.getScannerLevel(),
        standing: character.factions,
        companion: companionContext(),
        inventory: inventoryCounts(),
        data: { enemies: deps.data.enemies, bosses: deps.data.bosses, items: deps.data.items }
    };
}

// --- Starting fights --------------------------------------------------------

function assertNoActiveFight() {
    if (deps.state.combat) throw new Error('A fight is already active');
}

const bossIn = (combat) => combat.enemies.find(e => e.isBoss);
const bossTemplate = (boss) => deps.data.bosses.find(b => b.name === boss.name);

function sceneFor(combat) {
    const boss = bossIn(combat);
    if (boss) {
        const template = bossTemplate(boss);
        return { kind: 'boss', id: template.id, label: boss.name, sub: `HP ${boss.hp}/${boss.maxHp}`, emoji: '💀' };
    }
    const [first] = combat.enemies;
    return { kind: 'enemy', id: first.name, label: first.name, sub: `HP ${first.hp}/${first.maxHp}` };
}

// Saved with the fight: its companion's lines, and the intent callouts already logged (reset per fight).
function calloutState(combat) {
    const record = combat.companion ? deps.companions.getActiveCompanion() : null;
    return { lines: (record && record.callouts) || null, shown: [] };
}

// A boss's cutscene comes first; the encounter's own intro waits until it ends (at once when already seen).
function showOpening(combat, intro) {
    const showIntro = () => {
        if (intro) deps.ui.showDialogue(intro.speaker, intro.text);
    };
    const boss = bossIn(combat);
    const cutscene = boss && bossTemplate(boss).cutscene;
    if (cutscene) deps.cutscene.playCutscene(cutscene, { onComplete: showIntro });
    else showIntro();
}

function beginFight(definition, { questId = null, ambushed = false } = {}) {
    assertNoActiveFight();
    const { state, ui } = deps;
    const encounter = ambushed ? { ...definition, ambushed: true } : definition;
    const { combat, events } = createCombat(encounter, buildContext(), deps.rng);
    const fight = {
        ...combat, questId, onWin: definition.onWin || null, onLose: definition.onLose || null, callouts: calloutState(combat)
    };
    state.combat = fight;
    state.gameState = 'combat';
    ui.showScreen('combat');
    ui.setScene(sceneFor(fight));
    deps.companions.resetCompanionTalkFlags();
    fight.log.push(`Hostiles engaged: ${fight.enemies.map(e => e.name).join(', ')}.`);
    log(fight.log[0]);
    emit(fightMusic(fight));
    showOpening(fight, definition.intro);
    commit(null, { combat: fight, events });
}

export function startEncounter(id, { questId = null } = {}) {
    assertNoActiveFight();
    const definition = deps.encounters.ENCOUNTERS[id];
    if (!definition) throw new Error(`Unknown encounter: ${id}`);
    beginFight(definition, { questId });
}

export function startAmbush(factionId) {
    const encounterId = AMBUSH_ENCOUNTERS[factionId];
    if (!encounterId) throw new Error(`Unknown ambush: ${factionId}`);
    startEncounter(encounterId);
}

function groupsFor(locationId) {
    const groups = deps.encounters.RANDOM_GROUPS[locationId];
    if (!Array.isArray(groups) || groups.length === 0) {
        throw new Error(`No random encounter groups for location: ${locationId}`);
    }
    return groups;
}

function pickWeighted(groups) {
    const total = groups.reduce((sum, g) => sum + g.weight, 0);
    let roll = deps.rng() * total;
    return groups.find(g => (roll -= g.weight) < 0) || groups[groups.length - 1];
}

const fightFromGroup = (group) => ({ id: group.id, title: 'Encounter', enemies: group.enemies, faction: group.faction });

function rosterOf(group) {
    const counts = new Map();
    group.enemies.forEach(name => counts.set(name, (counts.get(name) || 0) + 1));
    return [...counts].map(([name, count]) => `${count} x ${name}`);
}

export function startDerelictFight({ boss = false } = {}) {
    assertNoActiveFight();
    if (boss) {
        startEncounter('derelict_void_sentinel');
        return;
    }
    beginFight(fightFromGroup(pickWeighted(groupsFor('derelict'))));
}

export function startRandomEncounter() {
    assertNoActiveFight();
    const group = pickWeighted(groupsFor(deps.state.currentLocation));
    const context = buildContext();
    const options = getSituationOptions(group, {
        standing: context.standing, credits: context.credits, level: context.level, hazardLevel: context.hazardLevel
    });
    deps.ui.showDialog('Encounter', `<p>You come across hostiles: ${rosterOf(group).join(', ')}.</p><p>What do you do?</p>`,
        options.map(option => ({ text: situationLabel(option), disabled: !option.enabled, action: () => chooseSituation(group, option.id) })),
        { enemy: leadEnemyName(group) });
}

// --- Random encounter situation ---------------------------------------------

function situationLabel(option) {
    const key = SITUATION_LABEL_KEYS[option.id];
    if (!key) throw new Error(`Unknown situation option: ${option.id}`);
    const label = deps.theme.tToken(key);
    return option.id === 'pay' ? `${label} ${option.cost} ${deps.theme.tToken('currency').toLowerCase()}` : label;
}

function showSituationRoll(roll, onComplete) {
    deps.ui.showDialogueRoll({
        attribute: roll.attribute, dc: roll.dc, rollValue: roll.d20, modifier: roll.total - roll.d20,
        total: roll.total, isSuccess: roll.success, onComplete
    });
}

function applyAvoided(group, context, resolution) {
    const xp = avoidXp(group, context, deps.rng);
    deps.character.gainXp(xp);
    if (resolution.cost) deps.state.character.credits -= resolution.cost;
    const paid = resolution.cost ? ` and pay ${resolution.cost} credits` : '';
    log(`You avoid ${rosterOf(group).join(', ')}${paid}. Gained ${xp} XP.`);
    deps.ui.updateUI();
}

function chooseSituation(group, optionId) {
    const context = buildContext();
    const resolution = resolveSituation(optionId, group, context, deps.rng);
    const finish = () => {
        if (resolution.result === 'avoided') applyAvoided(group, context, resolution);
        else beginFight(fightFromGroup(group), { ambushed: resolution.result === 'ambushed' });
    };
    if (resolution.roll) showSituationRoll(resolution.roll, finish);
    else finish();
}

// --- Companion callouts -----------------------------------------------------

function calloutsOf(combat) {
    if (!combat.callouts) throw new Error('This fight has no callout state');
    return combat.callouts;
}

const calloutLine = (combat, text) => formatEvent({ type: 'line', speaker: combat.companion.id, text }, combat);

function eventLine(event, view) {
    const key = EVENT_CALLOUTS[event.type];
    const { lines } = calloutsOf(view);
    return key && lines && lines[key] ? calloutLine(view, lines[key]) : formatEvent(event, view);
}

// Intent kinds to call out now: not yet logged this fight, and shown (not hidden) by a living enemy.
function dueIntentCallouts(combat) {
    const { lines, shown } = calloutsOf(combat);
    if (!lines || combat.outcome || !combat.companion || combat.companion.downed) return [];
    const due = INTENT_CALLOUTS.filter(kind => lines[kind] && !shown.includes(kind));
    if (due.length === 0) return [];
    const context = buildContext();
    const showing = new Set(combat.enemies.filter(isLiving).map(e => visibleIntent(e, combat, context).kind));
    return due.filter(kind => showing.has(kind));
}

// --- Engine calls -----------------------------------------------------------

function activeFight() {
    if (!deps.state.combat) throw new Error('No active fight');
    return deps.state.combat;
}

// Events can name enemies from a wave that has just been replaced, so names resolve against both.
function nameView(previous, combat) {
    if (!previous) return combat;
    const known = new Set(combat.enemies.map(e => e.uid));
    return { ...combat, enemies: [...previous.enemies.filter(e => !known.has(e.uid)), ...combat.enemies] };
}

function removeUsedItem(name) {
    const index = deps.state.inventory.indexOf(name);
    if (index === -1) throw new Error(`Used item is not in the inventory: ${name}`);
    deps.state.inventory.splice(index, 1);
}

function showRoll(event) {
    showSituationRoll(event, () => {});
}

function applyEventEffects(events, combat) {
    events.forEach(event => {
        if (event.type === 'itemUsed') removeUsedItem(event.item);
        else if (event.type === 'roll') showRoll(event);
        else if (event.type === 'companionDowned') deps.companions.addTrust(combat.companion.id, COMPANION_DOWNED_TRUST);
        else if (event.type === 'saved') deps.companions.addTrust(combat.companion.id, COMPANION_SAVED_TRUST);
    });
    if (deps.state.derelict && deps.state.derelict.active && typeof combat.oxygen === 'number') {
        deps.state.derelict.oxygen = combat.oxygen;
    }
}

// --- Events for other systems (audio) ---------------------------------------

const emit = (name) => deps.eventEmitter.emit(name);
const fightMusic = (combat) => (bossIn(combat) ? 'bossPhase' : 'combatStart');

const isPlayerAttack = (e) => (e.type === 'hit' || e.type === 'miss') && e.source === 'player';
const isExplosion = (e) => e.type === 'hit' && Boolean(e.onDeath);
const isEnemyAttack = (e) => e.type === 'evade'
    || (e.type === 'hit' && !e.onDeath && e.source !== 'player' && e.source !== 'companion');

// Each is emitted at most once per step, however many targets were hit.
function emitCombatEvents(events, combat) {
    if (events.some(isPlayerAttack)) emit('playerAttack');
    if (events.some(isEnemyAttack)) emit('enemyAttack');
    if (events.some(isExplosion)) emit('explosion');
    if (combat.outcome) return;
    if (events.some(e => e.type === 'wave') && bossIn(combat)) emit('bossPhase');
    if (!combat.intense && combat.player.hp < combat.player.maxHp * INTENSE_HP_FRACTION) {
        combat.intense = true;
        emit('combatIntense');
    }
}

function commit(previous, { combat, events }) {
    // Format first: a fail-loud throw here must leave the previous state intact.
    const view = nameView(previous, combat);
    const lines = events.map(event => eventLine(event, view)).filter(line => line !== null);
    const callouts = dueIntentCallouts(combat);
    lines.push(...callouts.map(kind => calloutLine(combat, combat.callouts.lines[kind])));
    deps.state.combat = combat;
    combat.callouts.shown.push(...callouts);
    combat.log.push(...lines);
    lines.forEach(line => log(line));
    applyEventEffects(events, combat);
    emitCombatEvents(events, combat);
    if (combat.outcome) {
        applyOutcome(combat);
        return;
    }
    deps.ui.updateUI();
    deps.ui.renderCombat(combat);
}

export function performAction(action) {
    const combat = activeFight();
    const result = applyPlayerAction(combat, action, buildContext(), deps.rng);
    if (action.id === 'dodge') emit('playerDodge');
    commit(combat, result);
}

export function setTarget(uid) {
    const combat = activeFight();
    commit(combat, engineSetTarget(combat, uid, buildContext()));
}

export function endTurn() {
    const combat = activeFight();
    commit(combat, engineEndPlayerTurn(combat, buildContext(), deps.rng));
}

export function chooseOption(choiceId) {
    const combat = activeFight();
    commit(combat, resolveChoice(combat, choiceId, buildContext(), deps.rng));
}

export function resumeFromSave() {
    const { state, ui } = deps;
    if (!state.combat) throw new Error('No fight to resume');
    state.gameState = 'combat';
    ui.showScreen('combat');
    ui.setScene(sceneFor(state.combat));
    emit(state.combat.intense ? 'combatIntense' : fightMusic(state.combat));
    ui.renderCombat(state.combat);
}

// --- Outcomes ---------------------------------------------------------------

function writeFlags(source) {
    const { setFlags, incFlags, reputation } = source || {};
    const writes = {};
    if (hasKeys(setFlags)) writes.setFlags = setFlags;
    if (hasKeys(incFlags)) writes.incFlags = incFlags;
    if (hasKeys(writes)) deps.quests.applyQuestFlagWrites(writes);
    if (hasKeys(reputation)) deps.quests.applyReputation(reputation);
}

const pickFrom = (list) => list[Math.floor(deps.rng() * list.length)];

function addLoot(name) {
    if (inDerelict()) deps.state.derelict.currentLoot.push(name);
    else deps.state.inventory.push(name);
}

function rollLoot(defeated) {
    const table = defeated.drops.length > 0 ? defeated.drops : DEFAULT_DROPS;
    const bonus = defeated.isBoss ? LOOT_RARITY_BONUS.boss : LOOT_RARITY_BONUS.normal;
    return deps.rarity.rollRarity(pickFrom(table), bonus);
}

function rollEquipmentDrop(isBoss) {
    const chance = isBoss ? EQUIPMENT_DROP.bossChance : EQUIPMENT_DROP.chance;
    if (!(deps.rng() < chance)) return null;
    const pool = Object.keys(deps.data.items).filter(name => EQUIPMENT_TYPES.includes(deps.data.items[name].type));
    if (pool.length === 0) return null;
    return deps.rarity.rollRarity(pickFrom(pool), isBoss ? EQUIPMENT_DROP.bossRarityBonus : EQUIPMENT_DROP.rarityBonus);
}

function payDefeated(defeated) {
    const { character } = deps.state;
    const credits = Math.floor(defeated.rewardXp * (CREDIT_VARIANCE.min + deps.rng() * CREDIT_VARIANCE.spread));
    let loot = rollLoot(defeated);
    if (defeated.name === VOID_SENTINEL) {
        if (deps.state.derelict) deps.state.derelict.bossDefeated = true;
        loot = pickFrom(SENTINEL_BLUEPRINTS);
    }
    deps.character.gainXp(defeated.rewardXp);
    character.credits = (character.credits || 0) + credits;
    addLoot(loot);
    if (defeated.bonusDrop) addLoot(deps.rarity.rollRarity(defeated.bonusDrop, LOOT_RARITY_BONUS.normal));
    const equipment = rollEquipmentDrop(defeated.isBoss);
    if (equipment) addLoot(equipment);
    deps.quests.checkQuestProgress('kill', defeated.name, 1);
    deps.codex.unlockEnemyEntry(defeated.name);
    const found = [loot, defeated.bonusDrop, equipment].filter(Boolean).join(', ');
    log(`Defeated ${defeated.name}: +${defeated.rewardXp} XP, +${credits} credits, found ${found}.`);
}

// The engine keeps its own player HP during a fight; the character only sees it once the fight ends.
function writeBackHp(combat) {
    const { character } = deps.state;
    character.hp = Math.min(character.maxHp, Math.max(1, combat.player.hp));
}

function healAfterVictory() {
    const { character } = deps.state;
    const healOnKill = deps.skills.getPassiveBonus('healOnKill') || 0;
    if (healOnKill > 0 && character.hp < character.maxHp) {
        character.hp = Math.min(character.maxHp, character.hp + healOnKill);
        log(`Bloodlust: restored ${healOnKill} HP on victory!`);
    }
}

function healAtMedbay() {
    const { character } = deps.state;
    const heal = deps.ship.getMedbayHealAmount();
    if (heal > 0 && character.hp < character.maxHp) {
        const before = character.hp;
        character.hp = Math.min(character.maxHp, character.hp + heal);
        log(`Medbay healed you for ${character.hp - before} HP after combat.`);
    }
}

function recordVictoryStats(defeated) {
    const { state } = deps;
    state.stats = state.stats || {};
    state.stats.enemiesDefeated = (state.stats.enemiesDefeated || 0) + defeated.length;
    deps.achievements.updateDailyProgress('enemiesDefeated', defeated.length);
    const bosses = defeated.filter(d => d.isBoss).length;
    if (bosses > 0) {
        state.stats.bossesDefeated = (state.stats.bossesDefeated || 0) + bosses;
        deps.achievements.updateDailyProgress('bossesDefeated', bosses);
    }
}

function victoryMessage(defeated) {
    const boss = defeated.find(d => d.isBoss);
    if (boss) return `Epic Victory! You defeated the area boss ${boss.name}!`;
    if (defeated.length === 0) return 'Victory!';
    return `Victory! ${[...new Set(defeated.map(d => d.name))].join(', ')} defeated!`;
}

function returnToExploring() {
    const { state, ui } = deps;
    const screen = inDerelict() ? 'derelict' : 'exploring';
    state.gameState = screen;
    ui.showScreen(screen);
    ui.updateUI();
}

function applyWin(combat) {
    const { defeated } = combat;
    // Before the XP: a level-up full heal inside gainXp must not be overwritten by the fight-ending HP.
    writeBackHp(combat);
    defeated.forEach(payDefeated);
    healAfterVictory();
    deps.state.character.energy = deps.state.character.maxEnergy;
    recordVictoryStats(defeated);
    deps.achievements.checkAchievement('combat');
    writeFlags(combat.onWin);
    writeFlags(combat.outcome.flags);
    deps.ui.showVictoryMessage(victoryMessage(defeated));
    healAtMedbay();
    returnToExploring();
    return 'win';
}

const halveHp = () => {
    const { character } = deps.state;
    character.hp = Math.floor(character.maxHp * LOSS_HP_FRACTION);
};

// The enemy that beat the player: the leader or the first one still standing.
// None stands when the last one took the player down with it.
function victorName({ enemies }) {
    const standing = enemies.filter(isLiving);
    const candidates = standing.length > 0 ? standing : enemies;
    return (candidates.find(e => e.isLeader) || candidates[0]).name;
}

// The loss text is the story branch: whatever the quest opens next waits until the player has read it.
function applyScriptedLoss(combat, afterRead) {
    const { onLose } = combat;
    deps.ui.showDialogue(onLose.speaker || 'Narrator', onLose.text, [{
        text: deps.theme.tToken('combatContinue'),
        action: () => {
            deps.ui.hideDialogue();
            afterRead();
        }
    }], { enemy: onLose.speaker ? null : victorName(combat) });
    writeFlags(onLose);
    halveHp();
    returnToExploring();
}

function applySetback() {
    const { character } = deps.state;
    const lost = Math.floor((character.credits || 0) * SETBACK_CREDIT_FRACTION);
    character.credits = (character.credits || 0) - lost;
    halveHp();
    log(`You wake aboard your ship, battered. Lost ${lost} credits.`);
    returnToExploring();
    return 'setback';
}

// Returns the quest result, or null when a written loss settles the quest later, from its dialogue's Continue.
function applyLoss(combat, settleQuest) {
    writeFlags(combat.outcome.flags);
    if (inDerelict()) {
        deps.state.character.hp = Math.max(0, combat.player.hp);
        deps.derelict.failRun();
        return 'lose';
    }
    if (!combat.onLose) return applySetback();
    applyScriptedLoss(combat, () => settleQuest('lose'));
    return null;
}

function applyOutcome(combat) {
    const { type } = combat.outcome;
    emit('combatEnd'); // first: the quest step below can open the next fight
    const settleQuest = (result) => {
        if (combat.questId) deps.quests.resolveEncounterStep(combat.questId, result, combat.encounterId);
    };
    let result;
    if (type === 'win') result = applyWin(combat);
    else if (type === 'lose') result = applyLoss(combat, settleQuest);
    else throw new Error(`Unknown combat outcome: ${type}`);
    deps.state.combat = null;
    if (result !== null) settleQuest(result);
}
