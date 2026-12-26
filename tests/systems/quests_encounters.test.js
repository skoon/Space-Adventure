jest.mock('../../data/encounters.js', () => ({
    ENCOUNTERS: {
        fx_fight: { id: 'fx_fight', title: 'Hangar Ambush', briefing: 'Reavers block the hangar.', enemies: ['Xenobot'] },
        fx_before: { id: 'fx_before', title: 'Guard Post', briefing: 'Guards stand between you and the door.', enemies: ['Xenobot'] },
        fx_choice: { id: 'fx_choice', title: 'Betrayal', briefing: 'He draws.', enemies: ['Xenobot', 'Void Corsair Reaver'], leader: { enemy: 1, hp: 1, attack: 1 } },
        fx_untitled: { id: 'fx_untitled', briefing: 'no title', enemies: ['Xenobot'] },
        fx_nobrief: { id: 'fx_nobrief', title: 'No briefing', enemies: ['Xenobot'] }
    }
}));

import {
    initQuests, acceptQuest, checkQuestProgress, evaluateChoice, triggerChoiceStepIfActive,
    offerEncounter, getPendingEncounter, resolveEncounterStep
} from '../../systems/quests.js';

const encounterStep = (extra = {}) => ({ type: 'encounter', encounter: 'fx_fight', ...extra });
const choiceStep = (extra = {}) => ({
    type: 'choice',
    dialogTitle: 'Decide',
    dialogText: 'Well?',
    choices: [{ text: 'Go', nextStepIndex: 1 }],
    ...extra
});

describe('quest encounter support', () => {
    let state, ui, combat, questsData;

    const setup = (quests) => {
        questsData = quests;
        state = {
            character: {
                role: 'Warrior', xp: 0, credits: 0,
                activeQuests: {}, completedQuests: [],
                storyline: { variables: {} }, factions: {}, npcs: {}
            },
            inventory: [],
            currentLocation: 'terra_prime'
        };
        ui = {
            addLog: jest.fn(), updateUI: jest.fn(), showVictoryMessage: jest.fn(),
            showSaveMessage: jest.fn(), showDialog: jest.fn()
        };
        combat = { startEncounter: jest.fn() };
        initQuests({
            state, data: { quests }, ui, combat,
            theme: { tToken: (k) => `T:${k}` },
            character: { gainXp: (n) => { state.character.xp += n; } }
        });
    };

    const active = (id) => state.character.activeQuests[id];
    const lastDialog = () => ui.showDialog.mock.calls[ui.showDialog.mock.calls.length - 1];
    const logs = () => ui.addLog.mock.calls.map(c => c[0]);

    const basicQuests = () => ({
        q: {
            id: 'q', title: 'Q',
            steps: [
                encounterStep({ rewards: { xp: 50 } }),
                { type: 'kill', target: 'Xenobot', amount: 1 }
            ],
            rewards: { xp: 0 }
        }
    });

    test('an encounter step offers Engage / Not yet; Engage starts the encounter with questId', () => {
        setup(basicQuests());
        acceptQuest('q');
        const [title, text, options, portrait] = lastDialog();
        expect(title).toBe('Hangar Ambush');
        expect(text).toBe('Reavers block the hangar.');
        expect(portrait).toEqual({ enemy: 'Xenobot' });
        expect(options.map(o => o.text)).toEqual(['T:combatEngage', 'T:combatNotYet']);

        options[1].action();
        expect(combat.startEncounter).not.toHaveBeenCalled();
        expect(logs().some(l => /fight waits/i.test(l))).toBe(true);

        options[0].action();
        expect(combat.startEncounter).toHaveBeenCalledWith('fx_fight', { questId: 'q' });
    });

    test('offerEncounter throws on an unknown encounter id or missing title/briefing', () => {
        setup({
            a: { id: 'a', title: 'A', steps: [encounterStep({ encounter: 'nope' })] },
            b: { id: 'b', title: 'B', steps: [encounterStep({ encounter: 'fx_untitled' })] },
            c: { id: 'c', title: 'C', steps: [encounterStep({ encounter: 'fx_nobrief' })] }
        });
        for (const id of ['a', 'b', 'c']) {
            state.character.activeQuests[id] = { progress: 0, currentStep: 0 };
            expect(() => offerEncounter(id)).toThrow();
        }
        expect(ui.showDialog).not.toHaveBeenCalled();
    });

    test('special branching quests offer encounters only at the NPC', () => {
        setup({
            story_act3: { id: 'story_act3', title: 'Finale', isMainStory: true, steps: [encounterStep()] }
        });
        state.character.activeQuests.story_act3 = { progress: 0, currentStep: 0 };
        triggerChoiceStepIfActive('story_act3');
        expect(ui.showDialog).not.toHaveBeenCalled();
        expect(logs().some(l => /NARRATIVE EVENT READY/.test(l))).toBe(true);

        state.character.activeQuests.story_act3.atNpc = true;
        triggerChoiceStepIfActive('story_act3');
        expect(lastDialog()[0]).toBe('Hangar Ambush');
    });

    test('getPendingEncounter respects requiredPlanet and skips branching quests', () => {
        setup({
            here: { id: 'here', title: 'H', steps: [encounterStep()] },
            anywhere: { id: 'anywhere', title: 'A', steps: [choiceStep({ encounterBefore: 'fx_before' })] },
            far: { id: 'far', title: 'F', requiredPlanet: 'xylo_delta', steps: [encounterStep()] },
            plain: { id: 'plain', title: 'P', steps: [choiceStep()] },
            story_act3: { id: 'story_act3', title: 'S', steps: [encounterStep()] }
        });
        for (const id of ['far', 'plain', 'story_act3']) {
            state.character.activeQuests[id] = { progress: 0, currentStep: 0 };
        }
        expect(getPendingEncounter('terra_prime')).toBeNull();
        expect(getPendingEncounter('xylo_delta')).toEqual({ questId: 'far' });

        state.character.activeQuests.anywhere = { progress: 0, currentStep: 0 };
        expect(getPendingEncounter('terra_prime')).toEqual({ questId: 'anywhere' });

        state.character.activeQuests.here = { progress: 0, currentStep: 0 };
        // first active quest wins (insertion order): 'far' is skipped here, 'anywhere' precedes 'here'
        expect(getPendingEncounter('terra_prime')).toEqual({ questId: 'anywhere' });

        state.character.activeQuests.anywhere.encounterDone = true;
        expect(getPendingEncounter('terra_prime')).toEqual({ questId: 'here' });
    });

    describe('requiredPlanet', () => {
        const planetQuests = () => ({
            far: { id: 'far', title: 'F', requiredPlanet: 'xylo_delta', steps: [encounterStep()] },
            farBefore: { id: 'farBefore', title: 'FB', requiredPlanet: 'xylo_delta', steps: [choiceStep({ encounterBefore: 'fx_before' })] },
            farChoice: { id: 'farChoice', title: 'FC', requiredPlanet: 'xylo_delta', steps: [choiceStep()] }
        });

        test('accepting off the required planet offers no fight; the quest is still accepted', () => {
            setup(planetQuests());
            acceptQuest('far');
            acceptQuest('farBefore');
            expect(active('far')).toBeDefined();
            expect(active('farBefore')).toBeDefined();
            expect(ui.showDialog).not.toHaveBeenCalled();
        });

        test('on the required planet the fight is offered', () => {
            setup(planetQuests());
            state.currentLocation = 'xylo_delta';
            acceptQuest('far');
            expect(lastDialog()[0]).toBe('Hangar Ambush');
            acceptQuest('farBefore');
            expect(lastDialog()[0]).toBe('Guard Post');
        });

        test('a choice step with no fight still opens off the planet', () => {
            setup(planetQuests());
            acceptQuest('farChoice');
            expect(lastDialog()[0]).toBe('Decide');
        });

        test('offerEncounter throws off the required planet', () => {
            setup(planetQuests());
            state.character.activeQuests.far = { progress: 0, currentStep: 0 };
            expect(() => offerEncounter('far')).toThrow(/xylo_delta/);
            expect(ui.showDialog).not.toHaveBeenCalled();
        });
    });

    describe('resolveEncounterStep on an encounter step', () => {
        const prep = () => {
            setup(basicQuests());
            acceptQuest('q');
            ui.showDialog.mockClear();
        };

        test('win completes the step with rewards and advances', () => {
            prep();
            resolveEncounterStep('q', 'win', 'fx_fight');
            expect(state.character.xp).toBe(50);
            expect(active('q').currentStep).toBe(1);
        });

        test('lose advances without rewards and offers the next encounter step', () => {
            setup({
                q: { id: 'q', title: 'Q', steps: [encounterStep({ rewards: { xp: 50 } }), encounterStep({ encounter: 'fx_before' })] }
            });
            acceptQuest('q');
            ui.showDialog.mockClear();
            resolveEncounterStep('q', 'lose', 'fx_fight');
            expect(state.character.xp).toBe(0);
            expect(active('q').currentStep).toBe(1);
            expect(lastDialog()[0]).toBe('Guard Post');
        });

        test('lose on the last step completes the quest', () => {
            setup({ q: { id: 'q', title: 'Q', steps: [encounterStep()], rewards: { xp: 7 } } });
            acceptQuest('q');
            resolveEncounterStep('q', 'lose', 'fx_fight');
            expect(active('q')).toBeUndefined();
            expect(state.character.completedQuests).toContain('q');
        });

        test('setback leaves the step in place', () => {
            prep();
            resolveEncounterStep('q', 'setback', 'fx_fight');
            expect(active('q').currentStep).toBe(0);
            expect(state.character.xp).toBe(0);
            expect(ui.showDialog).not.toHaveBeenCalled();
        });

        test('an unknown result throws', () => {
            prep();
            expect(() => resolveEncounterStep('q', 'draw', 'fx_fight')).toThrow();
        });
    });

    describe('encounterBefore', () => {
        const quests = () => ({
            q: {
                id: 'q', title: 'Q',
                steps: [
                    choiceStep({ encounterBefore: 'fx_before' }),
                    { type: 'kill', target: 'Xenobot', amount: 1 }
                ]
            }
        });

        test('the fight is offered before the choice dialog', () => {
            setup(quests());
            acceptQuest('q');
            expect(lastDialog()[0]).toBe('Guard Post');
        });

        test.each(['win', 'lose'])('%s marks the fight done and shows the choice dialog', (result) => {
            setup(quests());
            acceptQuest('q');
            ui.showDialog.mockClear();
            resolveEncounterStep('q', result, 'fx_before');
            expect(active('q').encounterDone).toBe(true);
            expect(lastDialog()[0]).toBe('Decide');
            expect(active('q').currentStep).toBe(0);
        });

        test('setback leaves it undone', () => {
            setup(quests());
            acceptQuest('q');
            ui.showDialog.mockClear();
            resolveEncounterStep('q', 'setback', 'fx_before');
            expect(active('q').encounterDone).toBeFalsy();
            expect(ui.showDialog).not.toHaveBeenCalled();
            expect(getPendingEncounter('terra_prime')).toEqual({ questId: 'q' });
        });

        test('encounterDone resets whenever currentStep changes', () => {
            setup({
                q: {
                    id: 'q', title: 'Q',
                    steps: [
                        choiceStep({ encounterBefore: 'fx_before' }),
                        choiceStep({ encounterBefore: 'fx_fight' })
                    ]
                }
            });
            acceptQuest('q');
            resolveEncounterStep('q', 'win', 'fx_before');
            expect(active('q').encounterDone).toBe(true);
            evaluateChoice('q', 0);
            expect(active('q').currentStep).toBe(1);
            expect(active('q').encounterDone).toBeFalsy();
            expect(lastDialog()[0]).toBe('Hangar Ambush');
        });

        test('encounterDone resets when a step is skipped by showIf', () => {
            setup({
                q: {
                    id: 'q', title: 'Q',
                    steps: [
                        { type: 'kill', target: 'Xenobot', amount: 1 },
                        { type: 'kill', target: 'Never', amount: 1, showIf: { flag: 'nope' } },
                        { type: 'kill', target: 'Xenobot', amount: 1 }
                    ]
                }
            });
            state.character.activeQuests.q = { progress: 0, currentStep: 1, encounterDone: true };
            const { advanceToVisibleStep } = require('../../systems/quests.js');
            advanceToVisibleStep('q');
            expect(active('q').currentStep).toBe(2);
            expect(active('q').encounterDone).toBeFalsy();
        });
    });

    describe('triggerCombat.encounter', () => {
        const quests = () => ({
            q: {
                id: 'q', title: 'Q',
                steps: [
                    {
                        type: 'choice', dialogTitle: 'Fork', dialogText: '?',
                        choices: [{
                            text: 'Fight', nextStepIndex: 1, setFlags: { chose: true },
                            triggerCombat: { encounter: 'fx_choice' }
                        }]
                    },
                    choiceStep({ dialogTitle: 'Aftermath' }),
                    { type: 'kill', target: 'Xenobot', amount: 1 }
                ]
            }
        });

        beforeEach(() => jest.useFakeTimers());
        afterEach(() => jest.useRealTimers());

        test('a scene that leaves only the fight shows its lead enemy', () => {
            setup(quests());
            acceptQuest('q');
            expect(lastDialog()[3]).toEqual({ enemy: 'Void Corsair Reaver' });
        });

        test('a scene with another way out keeps its own speaker', () => {
            const withChoice = quests();
            withChoice.q.steps[0].speaker = 'Nesta';
            withChoice.q.steps[0].choices.push({ text: 'Walk away', nextStepIndex: 1 });
            setup(withChoice);
            acceptQuest('q');
            expect(lastDialog()[3]).toEqual({ enemy: null, speaker: 'Nesta' });
        });

        test('consequences applied, encounter started, next step offered only after resolveEncounterStep', () => {
            setup(quests());
            acceptQuest('q');
            ui.showDialog.mockClear();
            evaluateChoice('q', 0);
            expect(state.character.storyline.variables.chose).toBe(true);
            expect(active('q').currentStep).toBe(1);
            expect(ui.showDialog).not.toHaveBeenCalled();

            jest.advanceTimersByTime(200);
            expect(combat.startEncounter).toHaveBeenCalledWith('fx_choice', { questId: 'q' });
            expect(ui.showDialog).not.toHaveBeenCalled();

            resolveEncounterStep('q', 'win', 'fx_choice');
            expect(lastDialog()[0]).toBe('Aftermath');
            expect(active('q').currentStep).toBe(1);
        });

        test('a loss or setback after a choice fight still offers the next step', () => {
            setup(quests());
            acceptQuest('q');
            evaluateChoice('q', 0);
            jest.advanceTimersByTime(200);
            ui.showDialog.mockClear();
            resolveEncounterStep('q', 'setback', 'fx_choice');
            expect(lastDialog()[0]).toBe('Aftermath');
        });

        test('a choice fight followed by an encounter step does not resolve that step', () => {
            const q = quests();
            q.q.steps[1] = encounterStep({ rewards: { xp: 50 } });
            setup(q);
            acceptQuest('q');
            evaluateChoice('q', 0);
            jest.advanceTimersByTime(200);
            ui.showDialog.mockClear();

            resolveEncounterStep('q', 'win', 'fx_choice');
            expect(state.character.xp).toBe(0);
            expect(active('q').currentStep).toBe(1);
            expect(lastDialog()[0]).toBe('Hangar Ambush');
        });

        test('a choice fight that is lost still offers the next step', () => {
            setup(quests());
            acceptQuest('q');
            evaluateChoice('q', 0);
            jest.advanceTimersByTime(200);
            ui.showDialog.mockClear();
            resolveEncounterStep('q', 'lose', 'fx_choice');
            expect(active('q').currentStep).toBe(1);
            expect(lastDialog()[0]).toBe('Aftermath');
        });

        test('a choice fight that never resolves does not swallow the next encounter step win', () => {
            const q = quests();
            q.q.steps[1] = encounterStep({ rewards: { xp: 50 } });
            q.q.steps.push({ type: 'kill', target: 'Xenobot', amount: 1 });
            setup(q);
            acceptQuest('q');
            evaluateChoice('q', 0);
            jest.advanceTimersByTime(200);
            // fx_choice is never reported (e.g. the fight was dropped on load)
            ui.showDialog.mockClear();

            resolveEncounterStep('q', 'win', 'fx_fight');
            expect(state.character.xp).toBe(50);
            expect(active('q').currentStep).toBe(2);
            expect(ui.showDialog).not.toHaveBeenCalled();
        });
    });

    test('resolveEncounterStep requires an encounter id', () => {
        setup(basicQuests());
        acceptQuest('q');
        expect(() => resolveEncounterStep('q', 'win')).toThrow(/encounterId/);
        expect(() => resolveEncounterStep('q', 'win', 5)).toThrow(/encounterId/);
    });

    test('kill progress does not advance encounter steps', () => {
        setup({ q: { id: 'q', title: 'Q', steps: [{ type: 'encounter', encounter: 'fx_fight', target: 'Xenobot', amount: 1 }] } });
        state.character.activeQuests.q = { progress: 0, currentStep: 0 };
        checkQuestProgress('encounter', 'Xenobot', 1);
        checkQuestProgress('kill', 'Xenobot', 1);
        expect(active('q').progress).toBe(0);
        expect(active('q').currentStep).toBe(0);
    });

    test('an unknown triggerCombat shape throws before the choice applies', () => {
        jest.useFakeTimers();
        setup({
            q: {
                id: 'q', title: 'Q',
                steps: [
                    { type: 'choice', dialogTitle: 'Fork', dialogText: '?', choices: [{ text: 'Fight', nextStepIndex: 1, rewards: { xp: 10 }, triggerCombat: { enemyName: 'Xenobot' } }] },
                    { type: 'kill', target: 'Xenobot', amount: 1 }
                ]
            }
        });
        acceptQuest('q');
        expect(() => evaluateChoice('q', 0)).toThrow("Quest 'q' step 0 choice 0: triggerCombat needs an encounter id");
        jest.advanceTimersByTime(200);
        expect(combat.startEncounter).not.toHaveBeenCalled();
        expect(active('q').currentStep).toBe(0);
        expect(state.character.xp).toBe(0);
        jest.useRealTimers();
    });
});
