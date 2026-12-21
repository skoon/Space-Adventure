import { quests } from '../data/quests.js';
import { ENCOUNTERS } from '../data/encounters.js';
import { enemies, bosses } from '../data/enemies.js';
import { locations } from '../data/locations.js';
import { buildWave } from '../systems/combat/encounter.js';

export const ROLES = ['Warrior', 'Rogue', 'Scientist'];
export const BASE_PATH = 'base';
export const PATHS = [BASE_PATH, ...ROLES];

const NORMAL_DIFFICULTY = { enemyHpModifier: 1, enemyDmgModifier: 1 }; // data/settings.js NORMAL
const ACT_ID = /^story_act(\d+)(?:_([a-z]+))?$/;
const ROLE_COPY_SUFFIX = /_(warrior|rogue|scientist)$/;
// The live main-story chain. systems/quests.js acceptQuest prerequisites (branch_01 needs story_01, act2 needs
// branch_01, act3 needs act2) and the entry points (job board offers only story_01; districts-ui offers the rest).
export const CHAIN_IDS = ['story_01', 'quest_branch_01', 'story_act2_fed', 'story_act2_cor', 'story_act2_syn', 'story_act3'];
// Main-story quests nothing in systems/ or districts-ui.js ever accepts.
const UNREACHABLE_IDS = ['story_act1'];
const FIXED_RNG = () => 0.5; // rewardXp ignores the HP variance the rng drives

// Mirrors systems/character.js gainXp: one level-up per gain, xpToNext = level x 100.
function gain(progress, amount) {
    if (!amount) return progress;
    let { level, xp } = progress;
    xp += amount;
    if (xp >= level * 100) {
        xp -= level * 100;
        level += 1;
    }
    return { level, xp, total: progress.total + amount };
}

const START = { level: 1, xp: 0, total: 0 };
const lowest = (candidates) => candidates.reduce((best, c) => (c.total < best.total ? c : best));

function roleQuestId(baseId, role) {
    if (role === BASE_PATH) return baseId;
    const copyId = `${baseId}_${role.toLowerCase()}`;
    return quests[copyId] ? copyId : baseId;
}

function encounterWinXp(encounterId, quest, level) {
    const encounter = ENCOUNTERS[encounterId];
    if (!encounter) throw new Error(`Quest '${quest.id}' names unknown encounter '${encounterId}'`);
    const planet = quest.requiredPlanet;
    if (planet && !locations[planet]) throw new Error(`Quest '${quest.id}' requires unknown planet '${planet}'`);
    const context = {
        level, difficulty: NORMAL_DIFFICULTY,
        hazardLevel: planet ? locations[planet].hazardLevel : 1,
        data: { enemies, bosses }
    };
    const waves = encounter.waves ?? [encounter.enemies];
    return waves.flatMap(names => buildWave(names, context, FIXED_RNG).map(e => e.rewardXp));
}

// Each defeated enemy is its own gainXp call in the controller, so level-ups land in the same places.
function winFight(progress, encounterId, quest) {
    return encounterWinXp(encounterId, quest, progress.level).reduce(gain, progress);
}

function choiceAvailable(choice, role) {
    const required = choice.requires && choice.requires.role;
    return !required || required.toLowerCase() === role.toLowerCase();
}

function nextIndexes(choice, index, quest) {
    const next = choice.roll ? [choice.roll.successStep, choice.roll.failureStep] : [choice.nextStepIndex ?? index + 1];
    next.forEach(n => {
        if (!Number.isInteger(n) || n <= index) {
            throw new Error(`Quest '${quest.id}' step ${index}: a choice leads to step ${n}, which is not forward`);
        }
    });
    return next;
}

// Lowest-XP way through one quest from `progress`; the quest reward pays on completion.
function playQuest(quest, progress, role) {
    const visit = (index, at) => {
        if (index >= quest.steps.length) return gain(at, quest.rewards && quest.rewards.xp);
        const step = quest.steps[index];
        if (step.showIf) throw new Error(`Quest '${quest.id}' step ${index}: showIf is not supported by the XP report`);
        if (step.type === 'encounter') {
            const won = gain(winFight(at, step.encounter, quest), step.rewards && step.rewards.xp);
            return visit(index + 1, won);
        }
        if (step.type === 'collect') return visit(index + 1, gain(at, step.rewards && step.rewards.xp));
        if (step.type !== 'choice') throw new Error(`Quest '${quest.id}' step ${index}: unknown step type '${step.type}'`);
        const ready = step.encounterBefore ? winFight(at, step.encounterBefore, quest) : at;
        const options = step.choices.filter(c => choiceAvailable(c, role)).map(choice => {
            let after = gain(ready, choice.rewards && choice.rewards.xp);
            if (choice.triggerCombat) after = winFight(after, choice.triggerCombat.encounter, quest);
            return lowest(nextIndexes(choice, index, quest).map(n => visit(n, after)));
        });
        if (options.length === 0) throw new Error(`Quest '${quest.id}' step ${index}: no choice is open to ${role}`);
        return lowest(options);
    };
    return visit(0, progress);
}

// Main-story base quests by act. A quest with no act in its id is the lead-in to the first act.
// Several quests sharing an act number that carry a variant suffix (story_act2_fed) are alternatives.
function assertChainExists() {
    const missing = CHAIN_IDS.filter(id => !quests[id]);
    if (missing.length > 0) throw new Error(`Chain quest(s) missing from data/quests.js: ${missing.join(', ')}`);
}

const mainStoryBase = () => Object.values(quests).filter(q => q.isMainStory && !ROLE_COPY_SUFFIX.test(q.id));

/** Main-story base quests the chain leaves out, with why. */
export function excludedMainStory() {
    assertChainExists();
    return mainStoryBase().filter(q => !CHAIN_IDS.includes(q.id)).map(q => ({
        id: q.id, reason: UNREACHABLE_IDS.includes(q.id) ? 'unreachable' : 'off the chain'
    }));
}

function mainStoryActs() {
    assertChainExists();
    const found = mainStoryBase().filter(q => CHAIN_IDS.includes(q.id));
    const parsed = found.map(q => {
        const match = ACT_ID.exec(q.id);
        return { id: q.id, act: match ? Number(match[1]) : 0, variant: match ? match[2] ?? null : null };
    });
    const numbered = parsed.filter(p => p.act > 0);
    if (numbered.length === 0) throw new Error('No chain quest carries an act number');
    const first = Math.min(...mainStoryBase().map(q => ACT_ID.exec(q.id)).filter(Boolean).map(m => Number(m[1])));
    const byAct = new Map();
    parsed.forEach(p => {
        const act = p.act || first;
        if (!byAct.has(act)) byAct.set(act, []);
        byAct.get(act).push(p);
    });
    return [...byAct.entries()].sort(([a], [b]) => a - b).map(([act, list]) => ({
        act,
        sequence: list.filter(p => !p.variant).map(p => p.id),
        variants: list.filter(p => p.variant)
    }));
}

function playSequence(ids, progress, role) {
    return ids.reduce((at, id) => playQuest(quests[roleQuestId(id, role)], at, role), progress);
}

/**
 * The XP a player is guaranteed by the end of each main-story act, taking the lowest-XP option at every
 * choice and the lowest faction branch. Fights count their win XP. Totals are cumulative.
 * @param {string} role 'Warrior' | 'Rogue' | 'Scientist' | 'base' (the class-neutral quests)
 * @returns {{act:number, branch:string|null, xpGuaranteed:number, levelReached:number}[]}
 */
export function storyXp(role) {
    if (!PATHS.includes(role)) throw new Error(`Unknown path '${role}' (expected one of ${PATHS.join(', ')})`);
    let progress = START;
    return mainStoryActs().map(({ act, sequence, variants }) => {
        progress = playSequence(sequence, progress, role);
        let branch = null;
        if (variants.length > 0) {
            const outcomes = variants.map(v => ({ v, end: playSequence([v.id], progress, role) }));
            const best = outcomes.reduce((a, b) => (b.end.total < a.end.total ? b : a));
            progress = best.end;
            branch = best.v.variant;
        }
        return { act, branch, xpGuaranteed: progress.total, levelReached: progress.level };
    });
}
