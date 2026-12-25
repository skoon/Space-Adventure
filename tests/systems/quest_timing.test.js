import * as Q from '../../systems/quests.js';
import { initDistrictsUI, talkToNPC, renderDistricts } from '../../systems/ui/districts-ui.js';
import { initDialogueUI, hideDialogue } from '../../systems/ui/dialogue-ui.js';
import { showDialog } from '../../systems/ui/notifications.js';
import { initQuestUI, renderQuestList } from '../../systems/ui/quest-ui.js';
import { initSaveLoad, saveGame, loadGame } from '../../systems/saveload.js';
import { quests as questData } from '../../data/quests.js';
import { locations } from '../../data/locations.js';
import { enemies } from '../../data/enemies.js';
import { RANDOM_GROUPS } from '../../data/encounters.js';
import { theme } from '../../data/theme.js';
import { items } from '../../data/items.js';

const ROLES = ['Warrior', 'Rogue', 'Scientist'];
const LEADERS = { federation: 'vance', corsairs: 'nesta', syndicate: 'thorne' };
const HOMES = { vance: 'terra_prime', nesta: 'xylo_delta', thorne: 'norkon_outpost' };

describe('which quests can be played, and when', () => {
    let state, quests, epilogues;

    const newState = (role) => ({
        character: {
            name: 'Tester', role, level: 5, xp: 0, credits: 0, activeQuests: {}, completedQuests: [],
            strength: 8, agility: 8, intelligence: 8, charisma: 8,
            factions: { federation: 0, corsairs: 0, syndicate: 0 },
            storyline: { act: 1, alignment: 'neutral', variables: {} },
            npcs: Object.fromEntries(['vance', 'mercer', 'thorne', 'nesta'].map(id => [id, { disposition: 0, memoryFlags: [] }]))
        },
        inventory: [], worldFlags: {}, stats: {}, log: [], gameState: 'exploring', currentLocation: 'terra_prime'
    });

    // `quests` is a fresh copy, as after opening the page: bounties made earlier are not in it.
    const openPage = (nextState) => {
        state = nextState;
        quests = { ...questData };
        epilogues = [];
        const ui = {
            addLog: jest.fn(), updateUI: jest.fn(), showDialog, showSaveMessage: jest.fn(), showVictoryMessage: jest.fn(), showScreen: jest.fn(),
            showEpilogueCrawl: (ending, onComplete) => { epilogues.push(ending); onComplete(); }
        };
        const deps = {
            state, ui, data: { quests, locations }, theme: { tToken: key => theme[key] || key },
            combat: { startEncounter: jest.fn(), resumeFromSave: jest.fn() }
        };
        initDialogueUI(deps);
        Q.initQuests(deps);
        initDistrictsUI(deps);
        initQuestUI(deps);
        initSaveLoad(deps);
    };

    beforeEach(() => {
        jest.useFakeTimers();
        document.body.innerHTML = `
            <div id="districtsModal"><h2 id="districtsModalTitle"></h2><p id="districtsModalSubtitle"></p><div id="districtsContainer"></div></div>
            <div id="questList"></div>
            <div id="dialogueOverlay" style="display: none">
                <div id="dialogueNpcName"></div><div id="dialogueTextBody"></div><div id="dialogueChoicesList"></div>
            </div>`;
        openPage(newState('Warrior'));
    });
    afterEach(() => {
        jest.useRealTimers();
        localStorage.clear();
    });

    const isOpen = () => document.getElementById('dialogueOverlay').style.display !== 'none';
    const text = () => document.getElementById('dialogueTextBody').textContent;
    const buttons = () => [...document.querySelectorAll('#dialogueChoicesList button')];
    const enabled = () => buttons().filter(b => !b.disabled);
    const variant = (id) => Q.getRoleQuestId(id);
    const board = (planet) => { state.currentLocation = planet; return Q.getJobBoardQuests().filter(q => !q.isDynamic).map(q => q.id).sort(); };
    const talk = async (npc) => { hideDialogue(); talkToNPC(npc); await jest.advanceTimersByTimeAsync(1100); };
    const districts = (planet) => { state.currentLocation = planet; renderDistricts(); return document.getElementById('districtsContainer'); };
    const people = (planet) => [...districts(planet).querySelectorAll('button')].map(b => b.getAttribute('onclick').match(/talkToNPC\('(\w+)'\)/)?.[1]).filter(Boolean);
    const finish = (...ids) => state.character.completedQuests.push(...ids.map(variant));

    describe('the job board', () => {
        test.each(ROLES)('offers a new %s only their own first story quest and the open side jobs', (role) => {
            openPage(newState(role));
            const first = `story_01_${role.toLowerCase()}`;
            const gamble = `quest_branch_02_${role.toLowerCase()}`;
            expect(board('terra_prime')).toEqual(['quest_001', 'quest_002', 'quest_003', 'quest_004', first].sort());
            expect(board('xylo_delta')).toEqual(['quest_002', 'quest_004', gamble, first].sort());
            expect(board('norkon_outpost')).toEqual(['quest_002', 'quest_004', first].sort());
        });

        test('offers faction jobs from 20 reputation, on their own planet', () => {
            finish('story_01');
            const jobs = { federation: ['quest_fed_01', 'terra_prime'], corsairs: ['quest_corsair_01', 'xylo_delta'], syndicate: ['quest_syndicate_01', 'norkon_outpost'] };
            for (const [faction, [id, planet]] of Object.entries(jobs)) {
                state.character.factions[faction] = 19;
                expect(board(planet)).not.toContain(id);
                state.character.factions[faction] = 20;
                expect(board(planet)).toContain(id);
                expect(board('inferno_ix')).not.toContain(id);
            }
        });

        test('the Federation job comes from Vance, on the planet that posts it', () => {
            expect(quests.quest_fed_01.giver).toEqual(quests.quest_002.giver);
        });
    });

    describe('Vance\'s two fight jobs', () => {
        const JOBS = [['quest_001', 'First Contact', 'q001_landing_zone'], ['quest_003', 'Alien Threat', 'q003_plasmavore_nest']];

        test.each(JOBS)('%s can be taken, fought and handed in to Vance', async (id, title, encounterId) => {
            expect(Q.acceptQuest(id)).toBe(true);
            hideDialogue();
            renderQuestList();
            expect(document.getElementById('questList').textContent).toContain('Explore Terra Prime to find the fight');
            expect(Q.getPendingEncounter('xylo_delta')).toBeNull();
            expect(Q.getPendingEncounter('terra_prime')).toEqual({ questId: id });

            Q.resolveEncounterStep(id, 'win', encounterId);
            renderQuestList();
            expect(document.getElementById('questList').textContent).toContain('Return to the quest-giver');
            await talk('vance');
            expect(text()).toContain(title);
            enabled()[0].click();

            expect(state.character.completedQuests).toEqual([id]);
            expect(state.inventory).toEqual(quests[id].rewards.items);
        });

        // A weapon this early would let plain attacks win the Act II fights.
        test.each(JOBS)('%s pays in supplies, not equipment', (id) => {
            expect(quests[id].rewards.items.map(name => items[name].category)).not.toContain('equipment');
        });

        test('while the story has a fight on the same planet, each gets its turn', () => {
            const story = variant('story_01');
            [...JOBS.map(([id]) => id), story].forEach(id => Q.acceptQuest(id));
            const offered = [1, 2, 3, 4].map(() => {
                const { questId } = Q.getPendingEncounter('terra_prime');
                Q.offerEncounter(questId);
                return questId;
            });
            expect(offered).toEqual(['quest_001', 'quest_003', story, 'quest_001']);
        });
    });

    describe('the telemetry', () => {
        test.each(ROLES)('a %s can give it to any of the three sides', async (role) => {
            openPage(newState(role));
            finish('story_01');
            state.character.activeQuests[variant('quest_branch_01')] = { progress: 0, currentStep: 1 };
            await talk('vance');
            expect(enabled().map(b => b.textContent)).toEqual(['FEDERATION', 'CORSAIRS', 'SYNDICATE'].map(side => expect.stringContaining(side)));
        });

        test.each(ROLES)('Dr. Thorne greets a %s by what they are', async (role) => {
            openPage(newState(role));
            ['story_01', 'quest_branch_01'].forEach(finish);
            state.character.storyline.alignment = 'syndicate';
            await talk('thorne');
            expect(/scientific/.test(text())).toBe(role === 'Scientist');
            expect(/scientific/.test(quests[variant('story_act2_syn')].steps[2].dialogText)).toBe(role === 'Scientist');
        });
    });

    describe('the story in order', () => {
        const ORDER = ['story_01', 'quest_branch_01', 'story_act2_fed', 'story_act3'];

        test.each(ROLES)('a %s cannot take a chapter before the one it follows', (role) => {
            openPage(newState(role));
            ORDER.forEach((id, i) => {
                ORDER.slice(i + 1).forEach(later => expect([later, Q.acceptQuest(later)]).toEqual([later, false]));
                finish(id);
            });
        });

        test('a job turned in between does not use up the next chapter', async () => {
            finish('story_01', 'quest_branch_01');
            state.character.storyline.alignment = 'federation';
            const act2 = variant('story_act2_fed');
            state.character.activeQuests = {
                [act2]: { progress: 0, currentStep: 3 },
                quest_002: { progress: 2, currentStep: 0, readyToTurnIn: true, turnedInByNpc: true }
            };
            Q.evaluateChoice(act2, 0);
            Q.completeQuest('quest_002');
            await jest.advanceTimersByTimeAsync(1100);

            state.character.activeQuests[act2].turnedInByNpc = true;
            Q.completeQuest(act2);
            await jest.advanceTimersByTimeAsync(1100);

            expect(Object.keys(state.character.activeQuests)).toEqual([variant('story_act3')]);
        });
    });

    describe('the ending', () => {
        const ENDINGS = ['federation', 'corsairs', 'syndicate', 'coalition'];

        test.each(ROLES.flatMap(role => ENDINGS.map(ending => [role, ending])))('a %s reaches the %s ending', (role, ending) => {
            openPage(newState(role));
            state.character.factions = { federation: 30, corsairs: 30, syndicate: 30 };
            state.character.charisma = 14;
            const act3 = variant('story_act3');
            state.character.activeQuests[act3] = { progress: 0, currentStep: 0, encounterDone: true, turnedInByNpc: true };

            Q.evaluateChoice(act3, ENDINGS.indexOf(ending));
            expect(state.worldFlags).toMatchObject({ endingReached: ending, factionSway: ending });
            Q.evaluateChoice(act3, 0);
            expect(epilogues).toEqual([ending]);
            Q.evaluateChoice(act3, 0);

            expect(state.character.completedQuests).toContain(act3);
            expect(epilogues).toEqual([ending]);
        });

        test('Thorne greets a Syndicate victor as one', async () => {
            openPage(newState('Scientist'));
            finish('story_01', 'quest_branch_01', 'story_act2_syn', 'story_act3');
            state.worldFlags = { endingReached: 'syndicate', factionSway: 'syndicate' };
            state.currentLocation = 'norkon_outpost';
            await talk('thorne');
            expect(text()).toMatch(/Singularity is complete/);
        });

        test('Vance does not hail a Federation hero after a treaty', async () => {
            finish('story_01', 'quest_branch_01', 'story_act2_fed', 'story_act3');
            state.character.storyline.alignment = 'federation';
            state.worldFlags = { endingReached: 'coalition', factionSway: 'coalition' };
            await talk('vance');
            expect(text()).toMatch(/summit is over/);
        });

        test('a summit where no side will have you can be left, and taken up again', async () => {
            finish('story_01', 'quest_branch_01', 'story_act2_fed');
            state.character.factions = { federation: 25, corsairs: 0, syndicate: 0 };
            state.currentLocation = 'nebula_outpost';
            state.character.activeQuests[variant('story_act3')] = { progress: 0, currentStep: 0, encounterDone: true };

            await talk('delegates');
            expect(enabled().map(b => b.textContent)).toEqual([expect.stringContaining('Not yet')]);
            enabled()[0].click();
            expect(isOpen()).toBe(false);

            state.character.factions.federation = 30;
            await talk('delegates');
            expect(enabled().map(b => b.textContent)).toEqual([expect.stringContaining('FEDERATION ALIGNED')]);
        });
    });

    describe('under another faction\'s rule', () => {
        const RIVALS = Object.entries(LEADERS).flatMap(([faction]) => Object.values(LEADERS).filter(npc => npc !== LEADERS[faction]).map(npc => [npc, faction]));
        const JOBS = { vance: 'quest_002', nesta: null, thorne: 'quest_syndicate_01' };

        test.each(RIVALS)('%s is replaced under the %s', (npc, faction) => {
            state.worldFlags.factionSway = faction;
            expect(people(HOMES[npc])).toContain(LEADERS[faction]);
            expect(people(HOMES[npc])).not.toContain(npc);
        });

        test.each(RIVALS.filter(([npc]) => JOBS[npc]))('%s stays under the %s until your job for them is closed', async (npc, faction) => {
            const job = JOBS[npc];
            state.worldFlags.factionSway = faction;
            state.character.activeQuests[job] = { progress: quests[job].amount, currentStep: 0, readyToTurnIn: true };
            expect(people(HOMES[npc])).toContain(npc);

            await talk(npc);
            enabled().find(b => /Complete/.test(b.textContent)).click();

            expect(state.character.completedQuests).toContain(job);
            expect(people(HOMES[npc])).not.toContain(npc);
        });

        test('nobody hands out jobs for a leader who is gone', () => {
            finish('story_01', 'quest_branch_01', 'story_act2_cor');
            state.character.factions = { federation: 50, corsairs: 50, syndicate: 50 };
            state.worldFlags.factionSway = 'corsairs';
            expect(board('terra_prime')).toEqual([]);
            expect(board('norkon_outpost')).toEqual([]);
            expect(board('xylo_delta')).toEqual(['quest_branch_02_warrior', 'quest_corsair_01']);
        });

        test('a leader away from home is not marked with quests they only discuss at home', () => {
            finish('story_01', 'quest_branch_01', 'story_act2_fed');
            state.character.storyline.alignment = 'federation';
            state.worldFlags.factionSway = 'federation';
            expect(districts('xylo_delta').textContent).not.toContain('STORY MISSION');
            expect(districts('terra_prime').textContent).toContain('STORY MISSION');
        });
    });

    describe('bounties', () => {
        const PLANETS = Object.keys(locations);

        test.each(PLANETS)('on %s ask for what can be found there', (planet) => {
            const native = RANDOM_GROUPS[planet].flatMap(group => group.enemies);
            const found = [...locations[planet].lootTable, ...enemies.filter(e => native.includes(e.name)).flatMap(e => e.drops)];
            for (let i = 0; i < 60; i++) {
                const { type, target } = Q.generateDynamicQuest(planet);
                expect([target, (type === 'kill' ? native : found).includes(target)]).toEqual([target, true]);
            }
        });

        test('an accepted one is still there after a reload, and can be finished', () => {
            const bounty = Q.generateDynamicQuest('terra_prime');
            Q.acceptQuest(bounty.id);
            expect(saveGame(1)).toBe(true);

            openPage(newState('Warrior'));
            expect(loadGame(1)).toBe(true);
            renderQuestList();
            expect(document.getElementById('questList').textContent).toContain(bounty.title);

            Q.checkQuestProgress(bounty.type, bounty.target, bounty.amount);
            expect(state.character.completedQuests).toEqual([bounty.id]);
        });
    });

    describe('Scavenger\'s Gamble', () => {
        // [step the choice is on, which choice, what Sparky says about it]
        test.each([
            ['delivering the core', 2, 0, /actually got that Plasma Core/, 'Turn in Plasma Core'],
            ['giving the core to Vance', 2, 1, /Vance/, 'Close the deal'],
            ['reporting Sparky', 0, 2, /Vance/, 'Close the deal']
        ])('after %s, Sparky knows what you did', async (_, step, choice, line, button) => {
            const id = variant('quest_branch_02');
            state.currentLocation = 'xylo_delta';
            state.character.activeQuests[id] = { progress: 0, currentStep: step, atNpc: true };
            Q.evaluateChoice(id, choice);
            Q.evaluateChoice(id, 0);
            expect(state.character.activeQuests[id].readyToTurnIn).toBe(true);

            await talk('mercer');
            expect(text()).toMatch(line);
            enabled().find(b => b.textContent.includes(button)).click();
            expect(state.character.completedQuests).toContain(id);
        });
    });
});
