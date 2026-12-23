import * as Q from '../../systems/quests.js';
import { initDistrictsUI, talkToNPC, renderDistricts } from '../../systems/ui/districts-ui.js';
import { initDialogueUI, hideDialogue } from '../../systems/ui/dialogue-ui.js';
import { showDialog } from '../../systems/ui/notifications.js';
import { initCompanionsUI, renderCompanionsTab } from '../../systems/ui/companions-ui.js';
import { initCompanions } from '../../systems/companions.js';
import { quests } from '../../data/quests.js';
import { locations } from '../../data/locations.js';
import { theme } from '../../data/theme.js';

const PATHS = {
    federation: { act2: 'story_act2_fed', giver: 'vance', planet: 'terra_prime', finale: 'act2_fed_finale', picks: /Transmit the telemetry|FEDERATION ALIGNED/i },
    corsairs: { act2: 'story_act2_cor', giver: 'nesta', planet: 'xylo_delta', finale: 'act2_cor_finale', picks: /sell the telemetry|CORSAIRS ALIGNED/i },
    syndicate: { act2: 'story_act2_syn', giver: 'thorne', planet: 'norkon_outpost', finale: 'act2_syn_finale', picks: /De-?crypt|SYNDICATE ALIGNED/i }
};
const RUNS = [
    ['Warrior', 'federation'], ['Warrior', 'corsairs'],
    ['Rogue', 'federation'], ['Rogue', 'corsairs'],
    ['Scientist', 'federation'], ['Scientist', 'corsairs'], ['Scientist', 'syndicate']
];
const CLOSES = /Close\)|Not yet|Not just yet|Later|need a moment|return shortly|must decline|still working/i;

describe('playing the main story through its quest givers', () => {
    let state, pendingFight, fought;

    const setUp = (role) => {
        state = {
            character: {
                name: 'Tester', role, level: 5, xp: 0, credits: 0, activeQuests: {}, completedQuests: [`story_01_${role.toLowerCase()}`],
                factions: { federation: 0, corsairs: 0, syndicate: 0 },
                storyline: { act: 1, alignment: 'neutral', variables: {} },
                npcs: Object.fromEntries(['vance', 'mercer', 'thorne', 'nesta'].map(id => [id, { disposition: 0, memoryFlags: [] }]))
            },
            inventory: [], worldFlags: {}, stats: {}, gameState: 'exploring', currentLocation: 'terra_prime'
        };
        pendingFight = null;
        fought = [];
        const deps = {
            state,
            data: { quests, locations },
            ui: { addLog: jest.fn(), updateUI: jest.fn(), showDialog, showSaveMessage: jest.fn(), showVictoryMessage: jest.fn() },
            theme: { tToken: key => theme[key] || key },
            combat: { startEncounter: (encounterId, { questId }) => { pendingFight = { encounterId, questId }; } }
        };
        initDialogueUI(deps);
        Q.initQuests(deps);
        initDistrictsUI(deps);
        return deps;
    };

    beforeEach(() => {
        jest.useFakeTimers();
        document.body.innerHTML = `
            <div id="districtsModal"><h2 id="districtsModalTitle"></h2><p id="districtsModalSubtitle"></p><div id="districtsContainer"></div></div>
            <div id="dialogueOverlay" style="display: none">
                <div id="dialogueNpcName"></div><div id="dialogueTextBody"></div><div id="dialogueChoicesList"></div>
            </div>`;
    });
    afterEach(() => jest.useRealTimers());

    const settle = () => jest.advanceTimersByTimeAsync(1100);
    const isOpen = () => document.getElementById('dialogueOverlay').style.display !== 'none';
    const text = () => document.getElementById('dialogueTextBody').textContent;
    const choices = () => [...document.querySelectorAll('#dialogueChoicesList button')].filter(b => !b.disabled);
    const roleId = (baseId) => `${baseId}_${state.character.role.toLowerCase()}`;
    const talk = async (npc) => { hideDialogue(); talkToNPC(npc); await settle(); };

    // One thing a player would do next for this quest. `losePopups` closes every dialog the player did not ask for.
    const takeStep = async (questId, giver, picks, losePopups) => {
        const active = state.character.activeQuests[questId];
        const step = active && quests[questId].steps[active.currentStep];
        if (isOpen()) {
            const button = choices().find(b => picks.test(b.textContent)) || choices().find(b => !CLOSES.test(b.textContent)) || choices()[0];
            if (CLOSES.test(button.textContent)) hideDialogue(); else button.click();
            await settle();
            if (losePopups) hideDialogue();
        } else if (pendingFight) {
            const { encounterId } = pendingFight;
            fought.push(encounterId);
            const forQuest = pendingFight.questId;
            pendingFight = null;
            Q.resolveEncounterStep(forQuest, 'win', encounterId);
            await settle();
            if (losePopups) hideDialogue();
        } else if (step?.type === 'encounter') {
            Q.offerEncounter(Q.getPendingEncounter(state.currentLocation).questId);
        } else {
            if (step?.type === 'collect') state.inventory.push(...Array(step.amount).fill(step.target));
            await talk(giver);
        }
    };

    const playQuest = async (baseId, giver, planet, picks, losePopups) => {
        const questId = roleId(baseId);
        state.currentLocation = planet;
        hideDialogue();
        for (let turn = 0; turn < 40 && !state.character.completedQuests.includes(questId); turn++) {
            await takeStep(questId, giver, picks, losePopups);
        }
        if (!state.character.completedQuests.includes(questId)) {
            throw new Error(`${questId} is stuck at ${JSON.stringify(state.character.activeQuests[questId])}; ${giver} says: ${text()}`);
        }
    };

    describe.each([['', false], [' when every popup is lost, as after a reload', true]])('from The Diplomatic Crisis to the end%s', (_, losePopups) => {
        test.each(RUNS)('a %s siding with the %s', async (role, faction) => {
            const { act2, giver, planet, finale, picks } = PATHS[faction];
            setUp(role);

            await playQuest('quest_branch_01', 'vance', 'terra_prime', picks, losePopups);
            expect(state.character.storyline.alignment).toBe(faction);
            await playQuest(act2, giver, planet, picks, losePopups);
            await playQuest('story_act3', 'delegates', 'nebula_outpost', picks, losePopups);

            expect(state.character.completedQuests).toEqual(['story_01', 'quest_branch_01', act2, 'story_act3'].map(roleId));
            expect(fought).toEqual(expect.arrayContaining([finale, 'act3_summit_guardian']));
        });
    });

    describe('Act II and III', () => {
        test.each(Object.entries(PATHS))('the %s giver does not close Act II before its finale is fought', async (faction, { act2, giver, planet, finale }) => {
            setUp('Scientist');
            const id = roleId(act2);
            state.currentLocation = planet;
            state.character.activeQuests[id] = { progress: 0, currentStep: 4 };

            await talk(giver);
            choices().find(b => !CLOSES.test(b.textContent)).click();

            expect(state.character.completedQuests).not.toContain(id);
            expect(pendingFight).toEqual({ encounterId: finale, questId: id });
        });

        test('the delegates close Act III when its fight was found by exploring', async () => {
            setUp('Warrior');
            const id = roleId('story_act3');
            state.currentLocation = 'nebula_outpost';
            state.character.factions.federation = 50;
            state.character.activeQuests[id] = { progress: 0, currentStep: 0 };
            Q.resolveEncounterStep(id, 'win', 'act3_summit_guardian');
            while (isOpen()) { choices()[0].click(); await settle(); }
            expect(state.character.activeQuests[id].readyToTurnIn).toBe(true);

            await talk('delegates');
            choices()[0].click();
            await settle();

            expect(state.character.completedQuests).toContain(id);
        });
    });

    describe('a side quest choice whose popup was lost', () => {
        test('Sparky asks again', async () => {
            setUp('Warrior');
            state.currentLocation = 'xylo_delta';
            state.character.activeQuests[roleId('quest_branch_02')] = { progress: 0, currentStep: 2 };
            await talk('mercer');
            expect(text()).toContain(quests[roleId('quest_branch_02')].steps[2].dialogText);
        });

        test('a companion asks again in the Crew Cabin', async () => {
            const deps = setUp('Warrior');
            state.companions = { lyra: { unlocked: true, trust: 50 } };
            document.body.insertAdjacentHTML('beforeend', '<div id="shipCrewPanel"></div>');
            initCompanions(deps);
            initCompanionsUI(deps);
            state.character.activeQuests.loyalty_lyra = { progress: 0, currentStep: 1 };
            renderCompanionsTab();
            [...document.querySelectorAll('button')].find(b => /Chat/.test(b.textContent)).click();
            expect(text()).toContain(quests.loyalty_lyra.steps[1].dialogText);
        });
    });

    describe('turning in The Diplomatic Crisis', () => {
        // The state a save is in once the telemetry has gone to someone.
        const finishCrisis = async (role, faction) => {
            setUp(role);
            const id = roleId('quest_branch_01');
            Q.acceptQuest(id);
            Q.completeStep(id);
            Q.evaluateChoice(id, Object.keys(PATHS).indexOf(faction));
            Q.evaluateChoice(id, 0);
            expect(state.character.activeQuests[id].readyToTurnIn).toBe(true);
            await talk('vance');
            return id;
        };

        test.each([
            ['federation', /Federation/], ['corsairs', /Nesta.*Xylo Delta/], ['syndicate', /Thorne.*Norkon Outpost/]
        ])('after siding with the %s, Vance closes it and says what comes next', async (faction, next) => {
            const id = await finishCrisis('Scientist', faction);

            expect(text()).toMatch(next);
            choices().find(b => /Complete: The Diplomatic Crisis/.test(b.textContent)).click();
            expect(state.character.completedQuests).toContain(id);
        });

        test('Vance is marked as ready for it', async () => {
            await finishCrisis('Warrior', 'corsairs');
            hideDialogue();
            renderDistricts();
            expect(document.getElementById('districtsContainer').textContent).toContain('READY TO TURN IN');
        });

        test('Vance does not talk about a finished summit before there was one', async () => {
            await finishCrisis('Warrior', 'corsairs');
            choices()[0].click();
            await talk('vance');
            expect(text()).not.toMatch(/summit is over/i);
        });
    });
});
