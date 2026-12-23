import { initQuests, getJobBoardQuests, acceptQuest, checkQuestProgress } from '../../systems/quests.js';
import { initEvents, handleEvent, scanForSignals } from '../../systems/events.js';
import { quests as realQuests } from '../../data/quests.js';
import { locations } from '../../data/locations.js';
import { theme } from '../../data/theme.js';

const ROLES = ['Warrior', 'Rogue', 'Scientist'];
const PLANETS = [...new Set(Object.values(realQuests).map(q => q.requiredPlanet).filter(Boolean))];
const ALL_RECRUITED = { vance: { unlocked: true }, lyra: { unlocked: true }, apex: { unlocked: true } };
const isOpenToNewPlayers = quest => !quest.id.startsWith('loyalty_') && (!quest.isMainStory || quest.id.startsWith('story_01'));

let state;
let quests;
let ui;
let randomSpy;

function newGame(role = 'Warrior', currentLocation = 'terra_prime') {
    quests = { ...realQuests };
    state = {
        currentLocation, inventory: [], companions: ALL_RECRUITED,
        character: {
            role, level: 1, xp: 0, credits: 100, energy: 100, maxEnergy: 100, activeQuests: {}, completedQuests: [],
            factions: { federation: 0, corsairs: 0, syndicate: 0 }
        }
    };
    ui = { addLog: jest.fn(), updateUI: jest.fn(), showDialog: jest.fn(), showSaveMessage: jest.fn(), showVictoryMessage: jest.fn() };
    const deps = {
        state, ui, data: { quests, locations, recipes: {} }, character: { gainXp: jest.fn() },
        combat: { startRandomEncounter: jest.fn(), startEncounter: jest.fn() },
        quests: { checkQuestProgress, getJobBoardQuests, acceptQuest }, theme: { tToken: key => theme[key] || key }
    };
    initQuests(deps);
    initEvents(deps);
}

const rollAlways = (value) => { randomSpy = jest.spyOn(Math, 'random').mockReturnValue(value); };
const lastDialog = () => {
    const [title, text, options] = ui.showDialog.mock.calls.at(-1);
    return { title, text, click: label => options.find(o => o.text === label).action() };
};
const logged = () => ui.addLog.mock.calls.map(([line]) => line);
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => newGame());
afterEach(() => {
    if (randomSpy) randomSpy.mockRestore();
    randomSpy = null;
});

describe('the job board', () => {
    test.each(ROLES)('offers a new %s no later story quests and no companion loyalty quests, on any planet', role => {
        PLANETS.forEach(planet => {
            newGame(role, planet);
            const early = getJobBoardQuests().filter(q => !isOpenToNewPlayers(q)).map(q => q.id);
            expect({ planet, early }).toEqual({ planet, early: [] });
        });
    });
});

describe('a quest giver met while exploring', () => {
    // Every roll that still means "quest giver" (below 0.7) picks a different quest from the pool.
    const ROLLS = Array.from({ length: 70 }, (_, i) => i / 100);

    // The reported bug: Act II and III quests were offered from the start.
    test.each(ROLES)('offers a new %s only what the job board would', role => {
        PLANETS.forEach(planet => ROLLS.forEach(roll => {
            newGame(role, planet);
            rollAlways(roll);
            handleEvent({ type: 'npc' });
            const { title, text } = lastDialog();
            expect(title).toBe('NPC Encounter');
            const allowed = getJobBoardQuests().filter(isOpenToNewPlayers).map(q => q.title);
            expect(allowed.some(name => text.includes(`Quest: ${name}<`))).toBe(true);
            randomSpy.mockRestore();
        }));
    });

    test('accepting puts the quest in the log and says so', () => {
        rollAlways(0);
        handleEvent({ type: 'npc' });
        lastDialog().click('Accept Quest');
        const [accepted] = Object.keys(state.character.activeQuests);
        expect(accepted).toBeDefined();
        expect(logged()).toContain(`You accepted the quest: ${quests[accepted].title}`);
    });

    test('a refused quest is never reported as accepted', () => {
        rollAlways(0);
        handleEvent({ type: 'npc' });
        state.character.completedQuests.push(...Object.keys(quests));
        lastDialog().click('Accept Quest');
        expect(state.character.activeQuests).toEqual({});
        expect(logged().filter(line => /accepted/i.test(line))).toEqual([]);
    });
});

describe('a distress signal', () => {
    test('a refused contract is never reported as accepted', async () => {
        rollAlways(0);
        scanForSignals();
        await flush();
        state.character.completedQuests.push(...Object.keys(quests));
        lastDialog().click('Accept Contract');
        expect(logged().filter(line => /accepted/i.test(line))).toEqual([]);
    });
});

describe('acceptQuest', () => {
    test('says whether the quest was accepted', () => {
        expect(acceptQuest('story_act2_fed')).toBe(false);
        expect(acceptQuest('quest_002')).toBe(true);
        expect(acceptQuest('quest_002')).toBe(false);
        expect(acceptQuest('no_such_quest')).toBe(false);
    });
});
