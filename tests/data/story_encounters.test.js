/** @jest-environment node */
import { quests } from '../../data/quests.js';
import { ENCOUNTERS, RANDOM_GROUPS } from '../../data/encounters.js';
import { COMPANIONS } from '../../data/companions.js';
import { enemies, bosses } from '../../data/enemies.js';
import { cutscenes } from '../../data/cutscenes.js';

const X = 'Xenobot';
const R = 'Void Corsair Reaver';
const P = 'Plasmavore';

// Kill steps converted in place: quest -> encounter on step 0.
const CONVERTED = {
    quest_001: 'q001_landing_zone',
    quest_003: 'q003_plasmavore_nest',
    story_01: 'story01_patrol',
    story_01_scientist: 'story01_patrol',
    story_01_warrior: 'story01_patrol_warrior',
    story_01_rogue: 'story01_patrol_rogue',
    quest_branch_01: 'branch01_sweep',
    quest_branch_01_scientist: 'branch01_sweep',
    quest_branch_01_warrior: 'branch01_sweep_warrior',
    quest_branch_01_rogue: 'branch01_sweep_rogue',
    story_act1: 'act1_perimeter',
    story_act1_scientist: 'act1_perimeter',
    story_act1_warrior: 'act1_perimeter_warrior',
    story_act1_rogue: 'act1_perimeter_rogue',
    story_act2_fed: 'act2_fed_raiders',
    story_act2_fed_rogue: 'act2_fed_raiders',
    story_act2_fed_warrior: 'act2_fed_raiders_warrior',
    story_act2_fed_scientist: 'act2_fed_raiders_scientist'
};

// The old kill steps' rewards, dialog title and the quest's step count, which the conversion keeps.
const KEPT = {
    story_01: { rewards: { xp: 20 }, dialog: 'Target Eliminated', steps: 2 },
    quest_branch_01: { rewards: { xp: 50 }, dialog: 'Comms Link Secured', steps: 5 },
    story_act1: { rewards: { xp: 50 }, dialog: 'Landing Zone Secured', steps: 6 },
    story_act2_fed: { rewards: { xp: 50 }, dialog: 'Smuggler Patrol Complete', steps: 5 }
};

const GROUPS = {
    q001_landing_zone: [[X, X, X]],
    q003_plasmavore_nest: [[P, P, P], [P, P]],
    story01_patrol: [[X]],
    story01_patrol_warrior: [[X, X]],
    story01_patrol_rogue: [[R]],
    branch01_sweep: [[X, X]],
    branch01_sweep_warrior: [[X, X], [X, X]],
    branch01_sweep_rogue: [[R, R]],
    act1_perimeter: [[X, X, X]],
    act1_perimeter_warrior: [[X, X, X], [X, X, X]],
    act1_perimeter_rogue: [[R, R, R]],
    act2_fed_raiders: [[R, R, R]],
    act2_fed_raiders_warrior: [[R, R], [R, R]],
    act2_fed_raiders_scientist: [[X, X, X]],
    act2_fed_finale: [['Overlord Xylar', X, X]],
    act2_cor_finale: [['The Great Sandworm']],
    act3_summit_guardian: [['Void Stalker Alpha', 'Void Stalker']]
};

// Finales: encounterBefore on the step shown, for the quest and every class copy.
const FINALES = [
    { base: 'story_act2_fed', step: 4, encounter: 'act2_fed_finale', dialogTitle: 'Patrol Successful' },
    { base: 'story_act2_cor', step: 4, encounter: 'act2_cor_finale' },
    { base: 'story_act2_syn', step: 4, encounter: 'act2_syn_finale' },
    { base: 'story_act3', step: 0, encounter: 'act3_summit_guardian', dialogTitle: 'The Peace Summit' }
];
const CLASS_SUFFIXES = ['', '_warrior', '_rogue', '_scientist'];

// The Warrior's patrol lost two Reavers to stay near 10 rounds; the step pays back their XP.
const STEP_REWARD_CHANGES = { story_act2_fed_warrior: { xp: 120 } };

// Which enemy leads each story fight: [wave, name].
const LEADERS = {
    branch01_sweep: [0, X],
    branch01_sweep_warrior: [1, X],
    branch01_sweep_rogue: [0, R],
    act2_fed_raiders: [0, R],
    act2_fed_raiders_warrior: [1, R],
    act2_fed_raiders_scientist: [0, X],
    act2_fed_hangar_ambush: [0, R],
    act2_fed_finale: [0, 'Overlord Xylar'],
    act2_cor_security_overload: [0, X],
    act2_cor_finale: [0, 'The Great Sandworm'],
    act2_syn_radiation_purge: [0, 'Magma Elemental'],
    act2_syn_finale: [0, R]
};

const SCRIPTED = ['act1_security_breach', 'act2_fed_hangar_ambush', 'act2_cor_security_overload', 'act2_syn_radiation_purge'];
const SETBACK_FIGHTS = ['q001_landing_zone', 'q003_plasmavore_nest'];
const CALLOUTS = ['saved', 'heavy', 'support', 'downed'];
const SURRENDER_OPTIONS = ['spare', 'execute', 'interrogate'];
// Mirrors ENVIRONMENT_EFFECTS in systems/combat/actions.js, which throws on any other key.
const ENVIRONMENT_EFFECTS = ['damageAll', 'damage', 'stunAll', 'applyStatusAll'];
const ATTRIBUTES = ['strength', 'agility', 'intelligence', 'charisma'];

const BOSS_NAMES = new Set(bosses.map(b => b.name));
const wavesOf = (def) => def.waves ?? [def.enemies];
const namesOf = (def) => wavesOf(def).flat();
const isBossFight = (def) => namesOf(def).some(name => BOSS_NAMES.has(name));
const template = (name) => enemies.find(e => e.name === name) || bosses.find(b => b.name === name);
const nonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const hasKeys = (object) => Boolean(object) && Object.keys(object).length > 0;

function references(quest) {
    const found = [];
    (quest.steps || []).forEach((step, stepIndex) => {
        if (step.type === 'encounter') found.push({ quest: quest.id, stepIndex, id: step.encounter, offered: true });
        if (step.encounterBefore) found.push({ quest: quest.id, stepIndex, id: step.encounterBefore, offered: true });
        (step.choices || []).forEach(choice => {
            if (choice.triggerCombat) found.push({ quest: quest.id, stepIndex, id: choice.triggerCombat.encounter, offered: false });
        });
    });
    return found;
}

const allReferences = Object.values(quests).flatMap(references);
const mainStoryReferences = Object.values(quests).filter(q => q.isMainStory).flatMap(references);
const mainStoryIds = [...new Set(mainStoryReferences.map(r => r.id))];

describe('quest references', () => {
    test('every encounter, encounterBefore and triggerCombat.encounter resolves in ENCOUNTERS', () => {
        const missing = allReferences.filter(r => !ENCOUNTERS[r.id]).map(r => `${r.quest} step ${r.stepIndex}: ${r.id}`);
        expect(missing).toEqual([]);
    });

    test('no main-story step of type kill remains', () => {
        const kills = Object.values(quests).filter(q => q.isMainStory)
            .flatMap(q => (q.steps || []).map((s, i) => ({ id: q.id, i, type: s.type })))
            .filter(s => s.type === 'kill')
            .map(s => `${s.id} step ${s.i}`);
        expect(kills).toEqual([]);
    });

    test('every encounter referenced by a main-story quest has onLose.text, except the setback fights', () => {
        const without = mainStoryIds
            .filter(id => !SETBACK_FIGHTS.includes(id))
            .filter(id => !nonEmptyString(ENCOUNTERS[id].onLose && ENCOUNTERS[id].onLose.text));
        expect(without).toEqual([]);
    });

    // quest_001 and quest_003 are one-step contracts: losing must leave the step to retry (spec §7), not end the quest.
    test.each(SETBACK_FIGHTS)('%s has no onLose, so a loss falls back to the setback', (id) => {
        expect(ENCOUNTERS[id]).toBeDefined();
        expect(ENCOUNTERS[id].onLose).toBeUndefined();
    });

    test('every encounter a quest step offers has the title and briefing the offer needs', () => {
        const offered = [...new Set(allReferences.filter(r => r.offered).map(r => r.id))];
        offered.forEach(id => {
            expect(nonEmptyString(ENCOUNTERS[id].title)).toBe(true);
            expect(nonEmptyString(ENCOUNTERS[id].briefing)).toBe(true);
        });
    });
});

describe('kill steps converted to encounter steps', () => {
    test('quest_001 and quest_003 are side jobs with one encounter step each', () => {
        expect(quests.quest_001.steps).toEqual([{ type: 'encounter', encounter: 'q001_landing_zone' }]);
        expect(quests.quest_003.steps).toEqual([{ type: 'encounter', encounter: 'q003_plasmavore_nest' }]);
        expect([quests.quest_001.isMainStory, quests.quest_003.isMainStory]).toEqual([false, false]);
    });

    test.each(Object.entries(CONVERTED))('%s step 0 is the encounter %s', (questId, encounterId) => {
        const step = quests[questId].steps[0];
        expect(step.type).toBe('encounter');
        expect(step.encounter).toBe(encounterId);
        expect(step).not.toHaveProperty('target');
        expect(step).not.toHaveProperty('amount');
    });

    test.each(Object.entries(KEPT))('%s and its class copies keep the step rewards, dialog and step count', (base, kept) => {
        CLASS_SUFFIXES.forEach(suffix => {
            const quest = quests[base + suffix];
            expect(quest.steps).toHaveLength(kept.steps);
            expect(quest.steps[0].rewards).toEqual(STEP_REWARD_CHANGES[quest.id] || kept.rewards);
            expect(quest.steps[0].dialog.title).toBe(kept.dialog);
        });
    });

    test('story_01_rogue fights a Reaver', () => {
        expect(namesOf(ENCOUNTERS[quests.story_01_rogue.steps[0].encounter])).toContain(R);
    });
});

describe('encounter groups', () => {
    test.each(Object.entries(GROUPS))('%s has the planned group', (id, waves) => {
        expect(wavesOf(ENCOUNTERS[id])).toEqual(waves);
    });

    test('Reaver fights are corsairs; robot and beast fights are unaligned', () => {
        Object.keys(GROUPS).forEach(id => {
            const expected = namesOf(ENCOUNTERS[id]).includes(R) ? 'corsairs' : null;
            expect(ENCOUNTERS[id].faction).toBe(expected);
        });
    });

    test('the Act I and II story fights have the planned leaders, and no other fight has one', () => {
        const led = Object.values(ENCOUNTERS).filter(def => def.leader).map(def => {
            const { wave = 0, enemy = 0 } = def.leader;
            return [def.id, [wave, wavesOf(def)[wave][enemy]]];
        });
        expect(Object.fromEntries(led)).toEqual(LEADERS);
    });

    test('in a boss fight the boss leads', () => {
        Object.values(ENCOUNTERS).filter(def => def.leader && isBossFight(def)).forEach(def => {
            const { wave = 0, enemy = 0 } = def.leader;
            expect(BOSS_NAMES.has(wavesOf(def)[wave][enemy])).toBe(true);
        });
    });

    test('group sizes are at most 3 per wave', () => {
        Object.values(ENCOUNTERS).forEach(def => wavesOf(def).forEach(wave => expect(wave.length).toBeLessThanOrEqual(3)));
    });

    test('act2_syn_finale is a written group of 3 from Norkon enemies and support units', () => {
        const norkon = new Set(RANDOM_GROUPS.norkon_outpost.flatMap(g => g.enemies));
        const names = namesOf(ENCOUNTERS.act2_syn_finale);
        expect(names).toHaveLength(3);
        names.forEach(name => expect(norkon.has(name) || template(name).role === 'support').toBe(true));
        expect(isBossFight(ENCOUNTERS.act2_syn_finale)).toBe(false);
    });
});

describe('finales', () => {
    test.each(FINALES)('$base and its class copies fight $encounter before step $step', ({ base, step, encounter, dialogTitle }) => {
        CLASS_SUFFIXES.forEach(suffix => {
            const target = quests[base + suffix].steps[step];
            expect(target.type).toBe('choice');
            expect(target.encounterBefore).toBe(encounter);
            if (dialogTitle) expect(target.dialogTitle).toBe(dialogTitle);
        });
    });

    test('every main-story boss fight has a line for each boss phase and an onLose', () => {
        const bossFights = mainStoryIds.filter(id => isBossFight(ENCOUNTERS[id]));
        expect(bossFights.sort()).toEqual(['act2_cor_finale', 'act2_fed_finale', 'act3_summit_guardian']);
        bossFights.forEach(id => {
            const def = ENCOUNTERS[id];
            const boss = bosses.find(b => b.name === namesOf(def).find(name => BOSS_NAMES.has(name)));
            boss.phases.forEach((phase, index) => {
                const line = def.phaseLines[index + 1];
                expect(nonEmptyString(line.speaker)).toBe(true);
                expect(nonEmptyString(line.text)).toBe(true);
            });
            expect(nonEmptyString(def.onLose.text)).toBe(true);
            expect(hasKeys(def.onLose.setFlags)).toBe(true);
        });
    });

    test("the summit guardian's phase line covers the Alpha's Cloaked phase", () => {
        const alpha = bosses.find(b => b.name === 'Void Stalker Alpha');
        const cloaked = alpha.phases.findIndex(p => p.name === 'Cloaked' && p.hiddenIntent);
        expect(cloaked).toBeGreaterThanOrEqual(0);
        expect(nonEmptyString(ENCOUNTERS.act3_summit_guardian.phaseLines[cloaked + 1].text)).toBe(true);
    });

    test("Xylar's cutscene is set where his fight is: on foot in the weapon depot, with his war machines", () => {
        const { briefing } = ENCOUNTERS.act2_fed_finale;
        const spoken = cutscenes[template('Overlord Xylar').cutscene].beats.map(beat => beat.text).join(' ');
        ['weapon depot', 'war machines'].forEach(detail => {
            expect(briefing).toContain(detail);
            expect(spoken).toContain(detail);
        });
        expect(spoken).not.toMatch(/dreadnought|cloak|flown|\bships?\b/i);
    });

    test('Xylar offers one deal: a text, a phase to open at, and an accept that ends the fight', () => {
        const { offer } = ENCOUNTERS.act2_fed_finale;
        const xylar = bosses.find(b => b.name === 'Overlord Xylar');
        expect(nonEmptyString(offer.text)).toBe(true);
        expect(offer.atPhase).toBeGreaterThanOrEqual(0);
        expect(offer.atPhase).toBeLessThanOrEqual(xylar.phases.length);
        expect(['win', 'lose']).toContain(offer.accept.outcome);
        expect(hasKeys(offer.accept.setFlags)).toBe(true);
        expect(offer.decline).toBeDefined();
        const others = Object.values(ENCOUNTERS).filter(def => def.offer && def.id !== 'act2_fed_finale');
        expect(others).toEqual([]);
    });
});

describe('scripted fights', () => {
    test('the customs vault scene names the drones that attack, as the fight does', () => {
        const scenes = Object.values(quests).flatMap(q => q.steps || [])
            .filter(step => step.choices?.some(c => c.triggerCombat?.encounter === 'act2_cor_security_overload'));
        expect(scenes).toHaveLength(CLASS_SUFFIXES.length);
        expect(ENCOUNTERS.act2_cor_security_overload.briefing).toContain('customs drones');
        scenes.forEach(step => expect(step.dialogText.toLowerCase()).toContain('customs drones'));
    });

    test.each(SCRIPTED)('%s is written out: 2-3 enemies, intro, a beat, one environment action, win and loss flags', (id) => {
        const def = ENCOUNTERS[id];
        expect(def.enemies.length).toBeGreaterThanOrEqual(2);
        expect(def.enemies.length).toBeLessThanOrEqual(3);
        expect(nonEmptyString(def.intro.speaker)).toBe(true);
        expect(nonEmptyString(def.intro.text)).toBe(true);
        expect(def.beats.length).toBeGreaterThanOrEqual(1);
        expect(def.environment).toHaveLength(1);
        expect(hasKeys(def.onWin.setFlags)).toBe(true);
        expect(nonEmptyString(def.onLose.text)).toBe(true);
        expect(hasKeys(def.onLose.setFlags)).toBe(true);
    });

    test.each(SCRIPTED)('%s has surrender writes exactly when its foes are human', (id) => {
        const def = ENCOUNTERS[id];
        const human = def.enemies.some(name => template(name).surrender);
        if (!human) {
            expect(def.surrender).toBeUndefined();
            return;
        }
        expect(Object.keys(def.surrender).sort()).toEqual([...SURRENDER_OPTIONS].sort());
        SURRENDER_OPTIONS.forEach(option => expect(hasKeys(def.surrender[option])).toBe(true));
    });
});

describe('script shapes', () => {
    const scripted = Object.values(ENCOUNTERS);

    test('every beat names an enemy inside its own wave and carries a spoken line', () => {
        scripted.forEach(def => (def.beats || []).forEach(beat => {
            const wave = wavesOf(def)[beat.when.wave ?? 0];
            expect(wave).toBeDefined();
            const index = beat.when.enemy ?? beat.when.enemyDefeated;
            if (index !== undefined) expect(index).toBeLessThan(wave.length);
            expect(nonEmptyString(beat.line.speaker)).toBe(true);
            expect(nonEmptyString(beat.line.text)).toBe(true);
        }));
    });

    test('every environment action has a label, an AP cost, a known attribute and only known effects', () => {
        scripted.forEach(def => (def.environment || []).forEach(action => {
            expect(nonEmptyString(action.id)).toBe(true);
            expect(nonEmptyString(action.label)).toBe(true);
            expect(Number.isInteger(action.ap) && action.ap > 0).toBe(true);
            if (action.roll) expect(ATTRIBUTES).toContain(action.roll.attribute);
            expect(Object.keys(action.effect).every(key => ENVIRONMENT_EFFECTS.includes(key))).toBe(true);
        }));
    });
});

describe('companion callouts', () => {
    test.each(Object.keys(COMPANIONS))('%s has a saved, heavy, support and downed callout', (id) => {
        const { callouts } = COMPANIONS[id];
        expect(Object.keys(callouts).sort()).toEqual([...CALLOUTS].sort());
        CALLOUTS.forEach(key => expect(nonEmptyString(callouts[key])).toBe(true));
    });
});
