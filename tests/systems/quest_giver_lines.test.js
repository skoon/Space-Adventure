import { initQuests, acceptQuest, completeStep, completeQuest, resolveDialogText } from '../../systems/quests.js';
import { initDistrictsUI, talkToNPC } from '../../systems/ui/districts-ui.js';
import { initDialogueUI } from '../../systems/ui/dialogue-ui.js';
import { quests } from '../../data/quests.js';
import { ENCOUNTERS } from '../../data/encounters.js';
import { locations } from '../../data/locations.js';

describe('The Awakening names the enemy the player really fights', () => {
    let state;

    const setUp = (role) => {
        document.body.innerHTML = `
            <div id="dialogueOverlay" class="hidden">
                <div id="dialogueNpcName"></div><div id="dialogueTextBody"></div><div id="dialogueChoicesList"></div>
            </div>`;
        state = {
            character: { name: 'Tester', role, level: 1, xp: 0, activeQuests: {}, completedQuests: [], storyline: { variables: {} }, npcs: {} },
            inventory: [], worldFlags: {}, stats: {}, gameState: 'exploring', currentLocation: 'terra_prime'
        };
        const deps = {
            state,
            data: { quests, locations },
            ui: { addLog: jest.fn(), updateUI: jest.fn(), showDialog: jest.fn(), showSaveMessage: jest.fn(), showVictoryMessage: jest.fn() },
            theme: { tToken: key => key }
        };
        initQuests(deps);
        initDialogueUI(deps);
        initDistrictsUI(deps);
    };

    const vanceSays = () => {
        talkToNPC('vance');
        return document.getElementById('dialogueTextBody').textContent;
    };

    // What Vance says when he offers the quest, while it is running, and when it is done.
    const vanceLines = (role) => {
        setUp(role);
        const id = `story_01_${role.toLowerCase()}`;
        const offer = vanceSays();
        acceptQuest('story_01');
        const running = vanceSays();
        completeStep(id);
        completeQuest(id);
        return { offer, running, done: vanceSays() };
    };

    test.each([
        ['Warrior', 'Xenobot', /Xenobot/, /Corsair/],
        ['Scientist', 'Xenobot', /Xenobot/, /Corsair/],
        ['Rogue', 'Void Corsair Reaver', /Corsair/, /Xenobot/]
    ])('%s: Vance speaks of the %s at every stage', (role, enemy, named, notNamed) => {
        const fight = ENCOUNTERS[quests[`story_01_${role.toLowerCase()}`].steps[0].encounter];
        expect(new Set(fight.enemies)).toEqual(new Set([enemy]));

        Object.values(vanceLines(role)).forEach(line => {
            expect(line).toMatch(named);
            expect(line).not.toMatch(notNamed);
            expect(line).toMatch(/scrap metal/);
        });
    });

    test('only a robot has a chassis: the Rogue beats a Corsair', () => {
        const afterFight = (id) => resolveDialogText(quests[id].steps[0].dialog);
        expect(afterFight('story_01_warrior')).toMatch(/chassis/);
        expect(afterFight('story_01_rogue')).not.toMatch(/chassis/);
    });
});
