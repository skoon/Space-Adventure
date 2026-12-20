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
    let questsData;

    beforeAll(() => {
        jest.useFakeTimers();

        const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8');
        document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;

        require('../../game.js');
        document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));

        const { initDungeonRenderer } = require('../../systems/ui/dungeon-renderer.js');
        state = initDungeonRenderer.mock.calls.at(-1)[0];
        questsSystem = require('../../systems/quests.js');
        derelictSystem = require('../../systems/derelict.js');
        characterSystem = require('../../systems/character.js');
        questsData = require('../../data/quests.js').quests;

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
        state.enemy = null;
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

    test('a quest triggerCombat choice starts the named fight', () => {
        questsSystem.acceptQuest('story_act1');
        const questId = questsSystem.getRoleQuestId('story_act1');
        const steps = questsData[questId].steps;
        const stepIndex = steps.findIndex(s => (s.choices || []).some(c => c.triggerCombat));
        const choiceIndex = steps[stepIndex].choices.findIndex(c => c.triggerCombat);
        const { enemyName } = steps[stepIndex].choices[choiceIndex].triggerCombat;
        state.character.activeQuests[questId].currentStep = stepIndex;

        questsSystem.evaluateChoice(questId, choiceIndex);
        jest.advanceTimersByTime(200);

        expect(state.gameState).toBe('combat');
        expect(state.enemy.name).toBe(enemyName);
    });

    test('reaching the derelict boss room starts the boss fight', () => {
        derelictSystem.startDerelictRun({ id: 'terra_prime', name: 'Terra Prime' });
        state.derelict.map[2][1] = 4; // boss room directly ahead (runs start at (1,1) facing south)

        derelictSystem.exploreRoom();

        expect(state.gameState).toBe('combat');
        expect(state.enemy.name).toBe('Void Sentinel Alpha');
        expect(state.enemy.isBoss).toBe(true);
    });
});
