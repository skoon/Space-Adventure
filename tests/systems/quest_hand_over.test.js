import {
    initQuests, acceptQuest, completeStep, checkQuestProgress, getCollectStatus, getHandOverQuest, handOverQuestItems
} from '../../systems/quests.js';
import { initDistrictsUI, talkToNPC, renderDistricts } from '../../systems/ui/districts-ui.js';
import { initDialogueUI } from '../../systems/ui/dialogue-ui.js';
import { initQuestUI, renderQuestList } from '../../systems/ui/quest-ui.js';
import { initCompanionsUI, renderCompanionsTab } from '../../systems/ui/companions-ui.js';
import { quests } from '../../data/quests.js';
import { locations } from '../../data/locations.js';
import { theme } from '../../data/theme.js';

const CLASSES = ['Warrior', 'Rogue', 'Scientist'];

describe('handing quest items to the quest giver', () => {
    let state, addLog;

    const setUp = (role = 'Warrior', inventory = []) => {
        state = {
            character: {
                name: 'Tester', role, level: 1, xp: 0, activeQuests: {}, completedQuests: [],
                factions: { federation: 0, corsairs: 0, syndicate: 0 }, storyline: { variables: {} }, npcs: {}
            },
            inventory: [...inventory], worldFlags: {}, stats: {}, gameState: 'exploring', currentLocation: 'terra_prime'
        };
        addLog = jest.fn();
        const deps = {
            state,
            data: { quests, locations },
            ui: { addLog, updateUI: jest.fn(), showDialog: jest.fn(), showSaveMessage: jest.fn(), showVictoryMessage: jest.fn() },
            theme: { tToken: key => theme[key] || key }
        };
        initQuests(deps);
        initDialogueUI(deps);
        initDistrictsUI(deps);
        initQuestUI(deps);
    };

    beforeEach(() => {
        document.body.innerHTML = `
            <div id="districtsModal"><h2 id="districtsModalTitle"></h2><p id="districtsModalSubtitle"></p><div id="districtsContainer"></div></div>
            <div id="questList"></div>
            <div id="dialogueOverlay" class="hidden">
                <div id="dialogueNpcName"></div><div id="dialogueTextBody"></div><div id="dialogueChoicesList"></div>
            </div>`;
        setUp();
    });

    const choices = () => [...document.querySelectorAll('#dialogueChoicesList button')];
    const choose = (text) => {
        const button = choices().find(b => b.textContent.includes(text));
        if (!button) throw new Error(`no choice "${text}" in: ${choices().map(b => b.textContent).join(' | ')}`);
        button.click();
    };
    const active = (id) => state.character.activeQuests[id];
    const carrying = (item) => state.inventory.filter(name => name === item).length;

    // The Awakening with its fight won: only the scrap is left.
    const startAwakening = (role, inventory) => {
        setUp(role, inventory);
        const id = `story_01_${role.toLowerCase()}`;
        acceptQuest('story_01');
        completeStep(id);
        return id;
    };

    test('every class version of a quest collects the item its giver asks for', () => {
        const collected = (quest) => (quest.steps || []).filter(s => s.type === 'collect').map(s => s.target);
        const wrong = Object.keys(quests).flatMap(baseId => CLASSES.map(c => `${baseId}_${c.toLowerCase()}`)
            .filter(id => quests[id] && collected(quests[id]).join() !== collected(quests[baseId]).join())
            .map(id => `${id} wants ${collected(quests[id])}, its giver asks for ${collected(quests[baseId])}`));
        expect(wrong).toEqual([]);
    });

    test.each(CLASSES)('a %s who beat the patrol and carries scrap can finish The Awakening with Vance', (role) => {
        const id = startAwakening(role, ['Scrap Metal', 'Scrap Metal', 'Scrap Metal', 'Energy Cell']);
        const { amount } = getCollectStatus(id);

        talkToNPC('vance');
        choose('Hand over');
        expect(carrying('Scrap Metal')).toBe(3 - amount);
        expect(active(id).readyToTurnIn).toBe(true);

        choose('Complete: The Awakening'); // Vance goes straight on to the turn-in
        expect(state.character.completedQuests).toContain(id);
    });

    test('keeping the items leaves the quest as it was', () => {
        const id = startAwakening('Warrior', ['Scrap Metal']);
        talkToNPC('vance');
        choose(theme.questHandOverLater);
        expect(carrying('Scrap Metal')).toBe(1);
        expect(active(id).readyToTurnIn).toBeUndefined();
    });

    test('with too few items the giver does not ask for them, and handing them over fails loudly', () => {
        const id = startAwakening('Rogue', ['Scrap Metal']);
        expect(getCollectStatus(id)).toEqual({ target: 'Scrap Metal', amount: 2, have: 1, canHandOver: false });
        expect(getHandOverQuest('vance')).toBeNull();
        talkToNPC('vance');
        expect(choices().some(b => b.textContent.includes('Hand over'))).toBe(false);
        expect(() => handOverQuestItems(id)).toThrow(id);
        expect(carrying('Scrap Metal')).toBe(1);
    });

    test('only the quest giver takes the items, and only once the quest needs them', () => {
        setUp('Warrior', ['Scrap Metal']);
        acceptQuest('story_01');
        expect(getHandOverQuest('vance')).toBeNull(); // the fight comes first
        completeStep('story_01_warrior');
        expect(getHandOverQuest('vance')).toBe('story_01_warrior');
        expect(getHandOverQuest('nesta')).toBeNull();
    });

    test('a quest without steps can be handed over too, and items found while exploring still count', () => {
        setUp('Warrior', ['Scrap Metal', 'Scrap Metal']);
        acceptQuest('quest_002');
        handOverQuestItems('quest_002');
        expect(active('quest_002').readyToTurnIn).toBe(true);
        expect(getCollectStatus('quest_002')).toBeNull();

        acceptQuest('quest_004');
        checkQuestProgress('collect', 'Data Chip', 1);
        expect(active('quest_004').readyToTurnIn).toBe(true);
    });

    test('one pile of items pays for one quest only', () => {
        setUp('Rogue', ['Scrap Metal', 'Scrap Metal']);
        acceptQuest('story_01');
        completeStep('story_01_rogue');
        acceptQuest('quest_002');
        handOverQuestItems(getHandOverQuest('vance'));
        expect(carrying('Scrap Metal')).toBe(0);
        expect(getHandOverQuest('vance')).toBeNull();
    });

    test('a companion takes their loyalty item in the Crew Cabin, wherever it came from', () => {
        setUp('Warrior', ['Bounty Hunter Emblem']);
        state.companions = Object.fromEntries(['vance', 'lyra', 'apex'].map(id => [id, { unlocked: true, trust: 60 }]));
        document.body.insertAdjacentHTML('beforeend', '<div id="shipCrewPanel"></div>');
        const showDialog = jest.fn();
        initCompanionsUI({ state, data: { quests } }, { updateUI: jest.fn(), showDialog });
        acceptQuest('loyalty_apex');
        renderCompanionsTab();

        [...document.querySelectorAll('#shipCrewPanel button')].filter(b => b.textContent.includes('Chat')).forEach(b => b.click());
        const handOver = showDialog.mock.calls.flatMap(([, , options]) => options).find(o => o.text.includes('Hand over'));
        handOver.action();
        expect(carrying('Bounty Hunter Emblem')).toBe(0);
        expect(active('loyalty_apex').currentStep).toBe(1);
    });

    describe('what the player is told', () => {
        const log = () => { renderQuestList(); return document.getElementById('questList').textContent; };
        const badge = () => { renderDistricts(); return document.getElementById('districtsContainer').textContent; };

        test('the quest log counts what you carry and says who to take it to', () => {
            startAwakening('Rogue', ['Scrap Metal']);
            expect(log()).toContain('1/2 Scrap Metal');
            expect(log()).not.toContain('Talk to');
            state.inventory.push('Scrap Metal');
            expect(log()).toContain('2/2 Scrap Metal');
            expect(log()).toContain('Talk to Captain Vance');
        });

        test('a quest without a giver points to the inventory instead', () => {
            quests.test_bounty = { id: 'test_bounty', title: 'Acquisition', description: 'x', type: 'collect', target: 'Data Chip', amount: 1, rewards: { xp: 1 } };
            setUp('Warrior', ['Data Chip']);
            acceptQuest('test_bounty');
            const text = log();
            delete quests.test_bounty;
            expect(text).toContain(theme.questCarryingNoGiver);
        });

        test('Vance is marked for class versions of his quests, and when he can take your items', () => {
            const id = startAwakening('Warrior', []);
            expect(badge()).toContain('ACTIVE QUEST');
            expect(badge()).not.toContain('STORY MISSION');
            state.inventory.push('Scrap Metal');
            expect(badge()).toContain('READY TO TURN IN');
            handOverQuestItems(id);
            expect(badge()).toContain('READY TO TURN IN');
        });
    });
});
