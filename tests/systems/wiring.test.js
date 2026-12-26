/**
 * Exercises game.js's real dependency wiring: boots the game against
 * index.html's markup, then drives systems through the deps game.js handed
 * them. System tests inject their own mocks, so only a test like this can
 * catch a dependency game.js forgot to pass.
 */
import fs from 'fs';
import path from 'path';

// Replaced only so the test can reach the live state object (derelict.js hands
// it to initDungeonRenderer) and to skip canvas drawing, which jsdom lacks.
jest.mock('../../systems/ui/dungeon-renderer.js', () => ({
    initDungeonRenderer: jest.fn(),
    renderDungeon: jest.fn()
}));

const SAVE_KEY = 'galacticOdyssey_save';

describe('game.js wiring', () => {
    let state;
    let questsSystem;
    let derelictSystem;
    let characterSystem;
    let locationsSystem;
    let saveloadSystem;
    let combatController;
    let questsData;
    let ENCOUNTERS;
    let RANDOM_GROUPS;
    let randomSpy = null;

    const overlay = () => document.getElementById('dialogueOverlay');
    const choiceButton = (text) =>
        [...document.querySelectorAll('#dialogueChoicesList button')].find(b => b.textContent === text);
    const logged = (text) => state.log.some(line => line.includes(text));
    const dialogueTitle = () => document.getElementById('dialogueTitleText').textContent;
    // Ends turns at 1 HP until the fight is lost.
    const loseFight = () => {
        for (let turn = 0; turn < 10 && state.combat; turn++) {
            state.combat.player.hp = 1;
            combatController.endTurn();
        }
        expect(state.combat).toBeNull();
    };

    beforeAll(() => {
        jest.useFakeTimers();
        jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(); // jsdom has no media playback
        jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});

        const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');
        document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;

        require('../../game.js');
        document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));

        const { initDungeonRenderer } = require('../../systems/ui/dungeon-renderer.js');
        state = initDungeonRenderer.mock.calls.at(-1)[0];
        questsSystem = require('../../systems/quests.js');
        derelictSystem = require('../../systems/derelict.js');
        characterSystem = require('../../systems/character.js');
        locationsSystem = require('../../systems/locations.js');
        saveloadSystem = require('../../systems/saveload.js');
        combatController = require('../../systems/combat-controller.js');
        questsData = require('../../data/quests.js').quests;
        ({ ENCOUNTERS, RANDOM_GROUPS } = require('../../data/encounters.js'));

        document.getElementById('nameInput').value = 'Wiring Tester';
        document.getElementById('raceSelect').value = 'Human';
        document.getElementById('roleSelect').value = 'Warrior';
        window.createCharacter({ preventDefault: () => {} });

        jest.advanceTimersByTime(600); // let the character-creation autosave run
        jest.clearAllTimers(); // drop the pending random exploration event
    });

    afterAll(() => {
        jest.useRealTimers();
    });

    beforeEach(() => {
        localStorage.clear();
        state.gameState = 'exploring';
        state.combat = null;
        state.derelict = null;
        state.currentLocation = 'terra_prime';
        state.character.hp = state.character.maxHp;
        overlay().style.display = 'none';
    });

    afterEach(() => {
        if (randomSpy) randomSpy.mockRestore();
        randomSpy = null;
    });

    test('the game boots and character creation goes through the real systems', () => {
        expect(state.character.name).toBe('Wiring Tester');
        expect(state.character.role).toBe('Warrior');
    });

    test('a level-up autosaves the game', () => {
        characterSystem.gainXp(state.character.level * 100);
        expect(state.character.level).toBe(2);

        jest.advanceTimersByTime(600);

        const saved = localStorage.getItem(SAVE_KEY);
        expect(saved).not.toBeNull();
        expect(JSON.parse(saved).character.level).toBe(2);
    });

    test('quest XP rewards go through gainXp, so they can level the character up', () => {
        questsSystem.acceptQuest('story_act1');
        const questId = questsSystem.getRoleQuestId('story_act1');
        const steps = questsData[questId].steps;
        const stepIndex = steps.findIndex(s => (s.choices || []).some(c =>
            c.rewards && c.rewards.xp && !c.roll && !c.triggerCombat));
        const choiceIndex = steps[stepIndex].choices.findIndex(c =>
            c.rewards && c.rewards.xp && !c.roll && !c.triggerCombat);
        state.character.activeQuests[questId].currentStep = stepIndex;

        const startLevel = state.character.level;
        state.character.xp = startLevel * 100 - 1; // one XP short of the next level

        questsSystem.evaluateChoice(questId, choiceIndex);
        jest.advanceTimersByTime(200);

        expect(state.character.level).toBe(startLevel + 1);
        delete state.character.activeQuests[questId];
    });

    test('a quest triggerCombat starts the written encounter', () => {
        questsSystem.acceptQuest('story_act1');
        const questId = questsSystem.getRoleQuestId('story_act1');
        const steps = questsData[questId].steps;
        const stepIndex = steps.findIndex(s => (s.choices || []).some(c => c.triggerCombat));
        const choiceIndex = steps[stepIndex].choices.findIndex(c => c.triggerCombat);
        state.character.activeQuests[questId].currentStep = stepIndex;

        questsSystem.evaluateChoice(questId, choiceIndex);
        jest.advanceTimersByTime(200);

        expect(state.gameState).toBe('combat');
        expect(state.combat.encounterId).toBe('act1_security_breach');
        expect(state.combat.questId).toBe(questId);
        expect(document.querySelector('#combatRoot .tc-screen')).not.toBeNull();
        delete state.character.activeQuests[questId];
    });

    test('derelict boss room starts derelict_void_sentinel', () => {
        derelictSystem.startDerelictRun({ id: 'terra_prime', name: 'Terra Prime' });
        state.derelict.map[2][1] = 4; // boss room directly ahead (runs start at (1,1) facing south)

        derelictSystem.exploreRoom();

        expect(state.gameState).toBe('combat');
        expect(state.combat.encounterId).toBe('derelict_void_sentinel');
        expect(state.combat.enemies[0].name).toBe('Void Sentinel Alpha');
        expect(state.currentLocation).toBe('terra_prime');
    });

    test('a COMBAT explore event shows the situation card; Fight starts a group fight', () => {
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.45); // inside the combat band [0.40, 0.50)

        window.travelDeeper();
        jest.advanceTimersByTime(2000);

        expect(overlay().style.display).toBe('flex');
        expect(state.combat).toBeNull();
        expect(choiceButton('Sneak past')).toBeDefined();
        const met = document.getElementById('dialogueNpcName').textContent;
        choiceButton('Fight').click();

        expect(overlay().style.display).toBe('none');
        expect(state.gameState).toBe('combat');
        expect(RANDOM_GROUPS.terra_prime.map(g => g.id)).toContain(state.combat.encounterId);
        expect(met).toBe(state.combat.enemies[0].name);
        expect(state.combat.ambushed).toBe(false);
        expect(document.querySelector('#combatRoot .tc-screen')).not.toBeNull();
    });

    test('a situation roll plays out in the still-open card before it resolves', () => {
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.45); // d20 = 10 against DC 11 (10 + hazard 1)

        window.travelDeeper();
        jest.advanceTimersByTime(2000);
        choiceButton('Sneak past').click();

        expect(overlay().style.display).toBe('flex');
        expect(document.getElementById('dialogueRollBox').style.display).toBe('block');
        expect(state.combat).toBeNull();

        jest.advanceTimersByTime(3100);

        expect(overlay().style.display).toBe('none');
        expect(state.combat).toBeNull();
        expect(logged('You avoid')).toBe(true);
    });

    test('an in-fight roll does not close the story dialog that opens right after it', () => {
        const { showDialogue } = require('../../systems/ui/dialogue-ui.js');
        const enemy = require('../../data/enemies.js').enemies.find(e => e.surrender);
        ENCOUNTERS.wiring_surrender = { id: 'wiring_surrender', enemies: [enemy.name], faction: null };
        combatController.startEncounter('wiring_surrender');
        state.combat.enemies[0].hp = 1;
        combatController.performAction({ id: 'block' });
        expect(state.combat.pendingChoice).toMatchObject({ kind: 'surrender' });
        combatController.chooseOption('interrogate');
        showDialogue('Next step', 'Patrol Successful', [{ text: 'Continue', action: () => {} }]);

        jest.advanceTimersByTime(3500);

        expect(overlay().style.display).toBe('flex');
        delete ENCOUNTERS.wiring_surrender;
        state.combat = null;
        state.gameState = 'exploring';
    });

    test('travel ambush starts ambush_corsairs', () => {
        const corsairs = state.character.factions.corsairs;
        state.character.factions.corsairs = -100;
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0); // every ambush roll hits

        try {
            expect(locationsSystem.travelTo('terra_prime')).toBe(true);

            expect(state.currentLocation).toBe('terra_prime');
            expect(state.gameState).toBe('combat');
            expect(state.combat.encounterId).toBe('ambush_corsairs');
            expect(document.querySelector('#combatRoot .tc-screen')).not.toBeNull();
        } finally {
            state.character.factions.corsairs = corsairs;
        }
    });

    describe('a fight reaches the audio, codex, daily challenge and cutscene systems', () => {
        const cutsceneOpen = () => document.getElementById('cutsceneModal').style.display !== 'none';

        test('winning emits the music and sound events, unlocks the codex entry and counts for the daily challenge', () => {
            const { eventEmitter } = require('../../systems/eventEmitter.js');
            const emit = jest.spyOn(eventEmitter, 'emit');
            state.codex = { unlocked: [], unread: [] };
            state.dailyChallenges = null;

            try {
                combatController.startEncounter('story01_patrol');
                state.combat.enemies.forEach(enemy => { enemy.hp = 1; });
                randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
                combatController.performAction({ id: 'attack' });

                expect(state.combat).toBeNull();
                const events = emit.mock.calls.map(call => call[0]);
                expect(events).toEqual(expect.arrayContaining(['combatStart', 'playerAttack', 'combatEnd']));
                expect(state.codex.unlocked).toEqual(['xenobot']);
                expect(state.dailyChallenges.progress.enemiesDefeated).toBe(1);
            } finally {
                emit.mockRestore();
            }
        });

        test('the first Xylar fight plays his cutscene, then his intro; the next one goes straight to the intro', () => {
            const { skipCutscene } = require('../../systems/cutscene.js');
            const { intro } = ENCOUNTERS.act2_fed_finale;
            const introText = () => document.getElementById('dialogueTextBody').textContent;
            state.cutscenesSeen = [];

            combatController.startEncounter('act2_fed_finale');
            expect(cutsceneOpen()).toBe(true);
            expect(overlay().style.display).toBe('none');
            skipCutscene();
            expect(cutsceneOpen()).toBe(false);
            expect(overlay().style.display).toBe('flex');
            expect(introText()).toContain(intro.text);

            overlay().style.display = 'none';
            state.combat = null;
            combatController.startEncounter('act2_fed_finale');
            expect(cutsceneOpen()).toBe(false);
            expect(overlay().style.display).toBe('flex');
        });
    });

    test('the combat screen buttons drive the fight', () => {
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
        combatController.startEncounter('ambush_corsairs');
        const root = document.getElementById('combatRoot');
        const button = (label) => [...root.querySelectorAll('button')].find(b => b.querySelector('.tc-btn-label').textContent === label);

        root.querySelectorAll('.tc-enemy')[1].click();
        expect(state.combat.player.targetUid).toBe(state.combat.enemies[1].uid);

        button('Block').click();
        expect(state.combat.player.ap).toBe(state.combat.player.maxAp - 1);
        expect(state.combat.player.statuses.map(s => s.type)).toContain('blocking');
        expect(root.querySelector('.tc-player .tc-statuses').textContent).toContain('🛡️');

        button('End Turn').click();
        expect(state.combat.round).toBe(2);
    });

    test('save mid-fight, load → same round, same intents', () => {
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
        combatController.startEncounter('ambush_corsairs');
        combatController.endTurn();
        const { round } = state.combat;
        const intents = state.combat.enemies.map(e => e.intent);
        expect(round).toBe(2);
        expect(saveloadSystem.saveGame()).toBe(true);

        state.combat = null;
        state.gameState = 'exploring';
        document.getElementById('combatRoot').innerHTML = '';
        expect(saveloadSystem.loadGame()).toBe(true);

        expect(state.gameState).toBe('combat');
        expect(state.combat.round).toBe(round);
        expect(state.combat.enemies.map(e => e.intent)).toEqual(intents);
        expect(document.querySelector('#combatRoot .tc-screen')).not.toBeNull();
    });

    test('old save with enemy and gameState combat → exploring, fight dropped', () => {
        expect(saveloadSystem.saveGame()).toBe(true);
        const oldSave = JSON.parse(localStorage.getItem(SAVE_KEY));
        oldSave.gameState = 'combat';
        oldSave.enemy = { name: 'Xenobot', hp: 12, maxHp: 40, attack: 8, defense: 2 };
        oldSave.playerStatusEffects = [];
        oldSave.enemyStatusEffects = [];
        delete oldSave.combat;
        localStorage.setItem(SAVE_KEY, JSON.stringify(oldSave));

        expect(saveloadSystem.loadGame()).toBe(true);

        expect(state.gameState).toBe('exploring');
        expect(state.combat).toBeNull();
        expect(logged('Your saved fight could not be restored; you are back on patrol.')).toBe(true);
    });

    test('a pending encounter step is offered on explore at the right planet', () => {
        questsData.wiring_pending_fight = {
            id: 'wiring_pending_fight', title: 'Wiring Pending Fight', requiredPlanet: 'xylo_delta',
            steps: [{ type: 'encounter', encounter: 'act1_security_breach' }]
        };
        state.character.activeQuests.wiring_pending_fight = { progress: 0, currentStep: 0 };
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.85); // otherwise a quiet Ancient Ruins event

        try {
            window.travelDeeper(); // wrong planet: the ordinary event runs
            jest.advanceTimersByTime(2000);
            expect(overlay().style.display).toBe('none');
            expect(logged('Ancient Ruins')).toBe(true);

            questsData.wiring_pending_fight.requiredPlanet = 'terra_prime';
            window.travelDeeper();
            jest.advanceTimersByTime(2000);

            expect(overlay().style.display).toBe('flex');
            expect(document.getElementById('dialogueTitleText').textContent)
                .toBe(ENCOUNTERS.act1_security_breach.title.toUpperCase());
            choiceButton('Engage').click();

            expect(state.combat.encounterId).toBe('act1_security_breach');
            expect(state.combat.questId).toBe('wiring_pending_fight');
        } finally {
            delete state.character.activeQuests.wiring_pending_fight;
            delete questsData.wiring_pending_fight;
        }
    });

    test('a written loss shows its text first; the next choice dialog opens only on Continue', () => {
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
        questsSystem.acceptQuest('story_act1');
        const questId = questsSystem.getRoleQuestId('story_act1');
        const { steps } = questsData[questId];
        const { onLose } = ENCOUNTERS[steps[0].encounter];

        try {
            jest.advanceTimersByTime(200);
            choiceButton('Engage').click();
            expect(state.combat.encounterId).toBe(steps[0].encounter);
            const foe = state.combat.enemies[0].name;
            loseFight();
            jest.advanceTimersByTime(200);

            expect(overlay().style.display).toBe('flex');
            expect(document.getElementById('dialogueTextBody').textContent).toContain(onLose.text);
            expect(document.getElementById('dialogueNpcName').textContent).toBe(foe);
            expect(steps[1].type).toBe('choice');
            expect(dialogueTitle()).not.toBe(steps[1].dialogTitle.toUpperCase());

            choiceButton('Continue').click();
            jest.advanceTimersByTime(200);

            expect(state.character.activeQuests[questId].currentStep).toBe(1);
            expect(overlay().style.display).toBe('flex');
            expect(dialogueTitle()).toBe(steps[1].dialogTitle.toUpperCase());
        } finally {
            delete state.character.activeQuests[questId];
            overlay().style.display = 'none';
        }
    });

    test('accepting a quest at an NPC leaves its fight offer open', () => {
        const { talkToNPC } = require('../../systems/ui/districts-ui.js');
        const questId = questsSystem.getRoleQuestId('story_01');
        expect(state.character.activeQuests[questId]).toBeUndefined();

        try {
            talkToNPC('vance');
            choiceButton('Accept Mission: The Awakening').click();
            jest.advanceTimersByTime(200);

            expect(state.character.activeQuests[questId]).toBeDefined();
            expect(overlay().style.display).toBe('flex');
            expect(dialogueTitle()).toBe(ENCOUNTERS[questsData[questId].steps[0].encounter].title.toUpperCase());
            expect(choiceButton('Engage')).toBeDefined();
        } finally {
            delete state.character.activeQuests[questId];
            overlay().style.display = 'none';
        }
    });

    test('a fight started from a Job Board offer leaves nothing open over the combat screen', async () => {
        const { showJobBoard } = require('../../systems/ui.js');
        const board = document.getElementById('jobBoardModal');
        const questId = questsSystem.getRoleQuestId('story_01');
        const acceptButton = () => document.getElementById(`acceptBtn_${questId}`);

        try {
            showJobBoard();
            // The board renders its cards after a dynamic import resolves.
            for (let tick = 0; tick < 20 && !acceptButton(); tick++) await Promise.resolve();
            acceptButton().click();
            jest.advanceTimersByTime(200);
            expect(overlay().style.display).toBe('flex');
            choiceButton('Engage').click();

            expect(state.gameState).toBe('combat');
            expect(board.style.display).toBe('none');
            expect(board.classList.contains('hidden')).toBe(true);
            expect(overlay().style.display).toBe('none');
        } finally {
            delete state.character.activeQuests[questId];
            board.classList.add('hidden');
            board.style.display = 'none';
            state.combat = null;
            state.gameState = 'exploring';
        }
    });

    test('losing quest_001 applies the setback: the step stays, nothing is turned in or paid', () => {
        randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0.5);
        const { xp, credits } = state.character;

        try {
            questsSystem.acceptQuest('quest_001');
            jest.advanceTimersByTime(200);
            choiceButton('Engage').click();
            expect(state.combat.encounterId).toBe('q001_landing_zone');
            loseFight();
            jest.advanceTimersByTime(200);

            const active = state.character.activeQuests.quest_001;
            expect(active.currentStep || 0).toBe(0);
            expect(active.readyToTurnIn).toBeFalsy();
            expect(state.character.completedQuests).not.toContain('quest_001');
            expect(state.character.xp).toBe(xp);
            expect(state.character.credits).toBe(credits - Math.floor(credits * 0.1));
            expect(logged('You wake aboard your ship')).toBe(true);
        } finally {
            delete state.character.activeQuests.quest_001;
            overlay().style.display = 'none';
        }
    });

    describe('a fight bound to a planet', () => {
        test('accepting Act III at Vance off Nebula Outpost offers no fight; the quest is still accepted', () => {
            const { talkToNPC } = require('../../systems/ui/districts-ui.js');
            const act3Id = questsSystem.getRoleQuestId('story_act3');
            const completedBefore = [...state.character.completedQuests];
            state.character.completedQuests.push(...['story_01', 'quest_branch_01', 'story_act2_fed'].map(questsSystem.getRoleQuestId));

            try {
                expect(questsData[act3Id].requiredPlanet).toBe('nebula_outpost');
                expect(state.currentLocation).toBe('terra_prime');
                talkToNPC('vance');
                choiceButton('Accept: Act III: The Galactic Crucible').click();
                jest.advanceTimersByTime(200);

                expect(state.character.activeQuests[act3Id]).toBeDefined();
                expect(overlay().style.display).toBe('none');
                expect(state.combat).toBeNull();
            } finally {
                delete state.character.activeQuests[act3Id];
                state.character.completedQuests = completedBefore;
                overlay().style.display = 'none';
            }
        });

        test('on Nebula Outpost, Travel Deeper offers the Act III fight', () => {
            const act3Id = questsSystem.getRoleQuestId('story_act3');
            const encounterId = questsData[act3Id].steps[0].encounterBefore;
            state.character.activeQuests[act3Id] = { progress: 0, currentStep: 0 };
            state.currentLocation = 'nebula_outpost';

            try {
                window.travelDeeper();
                jest.advanceTimersByTime(2000);

                expect(overlay().style.display).toBe('flex');
                expect(dialogueTitle()).toBe(ENCOUNTERS[encounterId].title.toUpperCase());
                choiceButton('Engage').click();
                expect(state.combat.encounterId).toBe(encounterId);
                expect(state.combat.questId).toBe(act3Id);
            } finally {
                delete state.character.activeQuests[act3Id];
                overlay().style.display = 'none';
            }
        });
    });

    describe('an option that opens the next dialogue keeps it open', () => {
        test.each([
            ['story_act2_fed', 'terra_prime'],
            ['story_act2_cor', 'xylo_delta'],
            ['story_act2_syn', 'norkon_outpost'],
            ['story_act3', 'nebula_outpost']
        ])('Engage on the %s finale offer leaves the fight intro visible', (baseId, planet) => {
            const questId = questsSystem.getRoleQuestId(baseId);
            const stepIndex = questsData[questId].steps.findIndex(step => step.encounterBefore);
            const encounterId = questsData[questId].steps[stepIndex].encounterBefore;
            state.character.activeQuests[questId] = { progress: 0, currentStep: stepIndex };
            state.currentLocation = planet;
            state.cutscenesSeen = ['first_boss_xylar']; // his cutscene would hold the intro back

            try {
                questsSystem.offerEncounter(questId);
                choiceButton('Engage').click();

                expect(state.combat.encounterId).toBe(encounterId);
                expect(overlay().style.display).toBe('flex');
                expect(document.getElementById('dialogueTextBody').textContent).toContain(ENCOUNTERS[encounterId].intro.text);
            } finally {
                delete state.character.activeQuests[questId];
                overlay().style.display = 'none';
            }
        });

        test('accepting story_01 from the Distress Signal event leaves its fight offer open', async () => {
            const { scanForSignals } = require('../../systems/events.js');
            const questId = questsSystem.getRoleQuestId('story_01');
            const board = questsSystem.getJobBoardQuests();
            const index = board.findIndex(quest => quest.id === questId);
            expect(index).toBeGreaterThanOrEqual(0);
            randomSpy = jest.spyOn(Math, 'random')
                .mockReturnValueOnce(0.1) // the scan finds a signal
                .mockReturnValueOnce((index + 0.5) / board.length) // and the signal is story_01
                .mockReturnValue(0.5);
            const { energy } = state.character;
            state.character.energy = state.character.maxEnergy;

            try {
                scanForSignals();
                // The scan picks its quest after a dynamic import resolves.
                for (let tick = 0; tick < 20 && !choiceButton('Accept Contract'); tick++) await Promise.resolve();
                choiceButton('Accept Contract').click();
                jest.advanceTimersByTime(200);

                expect(state.character.activeQuests[questId]).toBeDefined();
                expect(overlay().style.display).toBe('flex');
                expect(dialogueTitle()).toBe(ENCOUNTERS[questsData[questId].steps[0].encounter].title.toUpperCase());
                expect(choiceButton('Engage')).toBeDefined();
            } finally {
                delete state.character.activeQuests[questId];
                state.character.energy = energy;
                overlay().style.display = 'none';
            }
        });

        test('a choice that leads straight into another choice step keeps the second one open', () => {
            const questId = questsSystem.getRoleQuestId('story_act1');
            const { steps } = questsData[questId];
            const plain = steps[1].choices.find(choice => !choice.roll && !choice.triggerCombat && !choice.requires);
            expect(steps[plain.nextStepIndex].type).toBe('choice');
            state.character.activeQuests[questId] = { progress: 0, currentStep: 1 };

            try {
                questsSystem.triggerChoiceStepIfActive(questId);
                expect(dialogueTitle()).toBe(steps[1].dialogTitle.toUpperCase());
                choiceButton(plain.text).click();

                expect(state.character.activeQuests[questId].currentStep).toBe(plain.nextStepIndex);
                expect(overlay().style.display).toBe('flex');
                expect(dialogueTitle()).toBe(steps[plain.nextStepIndex].dialogTitle.toUpperCase());
            } finally {
                delete state.character.activeQuests[questId];
                overlay().style.display = 'none';
            }
        });
    });
});
