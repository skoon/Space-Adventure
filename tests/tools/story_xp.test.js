/** @jest-environment node */
import { storyXp, excludedMainStory, CHAIN_IDS, PATHS } from '../../tools/story-xp-lib.js';
import { quests } from '../../data/quests.js';

const dataActs = () => [...new Set(Object.values(quests)
    .filter(q => q.isMainStory)
    .map(q => /^story_act(\d+)/.exec(q.id))
    .filter(Boolean)
    .map(m => Number(m[1])))].sort((a, b) => a - b);

describe('storyXp on the real story data', () => {
    test.each(PATHS)('%s: one row per act the main story has', (path) => {
        expect(storyXp(path).map(r => r.act)).toEqual(dataActs());
    });

    test.each(PATHS)('%s: guaranteed XP never decreases and the level is at least 1', (path) => {
        const rows = storyXp(path);
        rows.forEach((row, i) => {
            expect(row.levelReached).toBeGreaterThanOrEqual(1);
            expect(row.xpGuaranteed).toBeGreaterThan(0);
            if (i > 0) expect(row.xpGuaranteed).toBeGreaterThanOrEqual(rows[i - 1].xpGuaranteed);
        });
    });

    test('the Act II row names the faction branch with the smallest total', () => {
        const act2 = storyXp('Warrior').find(r => r.act === 2);
        expect(['fed', 'cor', 'syn']).toContain(act2.branch);
    });

    test('every chain quest id exists in the data', () => {
        CHAIN_IDS.forEach(id => expect(quests[id]).toBeDefined());
    });

    test('lists the main-story quests the chain leaves out, none of them on the chain', () => {
        const left = excludedMainStory();
        expect(left.map(q => q.id)).toEqual(expect.arrayContaining(['story_act1', 'quest_001', 'quest_003']));
        left.forEach(q => expect(CHAIN_IDS).not.toContain(q.id));
    });

    test('is deterministic', () => {
        expect(storyXp('Rogue')).toEqual(storyXp('Rogue'));
    });

    test('throws on an unknown path', () => {
        expect(() => storyXp('Pirate')).toThrow(/unknown path/i);
    });
});

describe('storyXp lower-bound rules, on synthetic data', () => {
    const CHAIN = ['story_01', 'quest_branch_01', 'story_act2_fed', 'story_act2_cor', 'story_act2_syn', 'story_act3'];
    // Chain quests a test does not care about are empty; story_act1 stands in as the unreachable Act I quest.
    const withChain = (questData) => {
        const filled = { story_act1: { id: 'story_act1', isMainStory: true, steps: [] }, ...questData };
        CHAIN.filter(id => !filled[id]).forEach(id => { filled[id] = { id, isMainStory: true, steps: [] }; });
        return filled;
    };
    const load = ({ questData, encounterData, raw = false }) => {
        let lib;
        questData = raw ? questData : withChain(questData);
        jest.isolateModules(() => {
            jest.doMock('../../data/quests.js', () => ({ quests: questData }));
            jest.doMock('../../data/encounters.js', () => ({ ENCOUNTERS: encounterData }));
            jest.doMock('../../data/locations.js', () => ({ locations: { here: { hazardLevel: 1 } } }));
            lib = require('../../tools/story-xp-lib.js');
        });
        jest.dontMock('../../data/quests.js');
        jest.dontMock('../../data/encounters.js');
        jest.dontMock('../../data/locations.js');
        return lib;
    };

    const encounterData = { solo: { id: 'solo', enemies: ['Xenobot'] }, duo: { id: 'duo', enemies: ['Xenobot', 'Xenobot'] } };
    const quest = (id, extra) => ({ id, isMainStory: true, rewards: { xp: 10 }, ...extra });
    const choice = (xp, extra = {}) => ({ text: 'c', rewards: { xp }, ...extra });

    test('takes the smallest option at a choice, counting the fight it triggers', () => {
        const questData = {
            story_01: quest('story_01', {
                steps: [{ type: 'choice', choices: [choice(40), choice(5, { triggerCombat: { encounter: 'solo' } }), choice(60)] }]
            })
        };
        const { storyXp: xp } = load({ questData, encounterData });
        const fightOnly = load({
            questData: { story_01: quest('story_01', { steps: [{ type: 'encounter', encounter: 'solo' }] }) }, encounterData
        }).storyXp('base')[0].xpGuaranteed - 10;
        // 40 + 10 (quest) is the cheap option only if the 5 XP choice plus its fight costs more.
        expect(xp('base')[0].xpGuaranteed).toBe(Math.min(40, 5 + fightOnly) + 10);
    });

    test('a roll takes the worse of its success and failure routes', () => {
        const questData = {
            story_01: quest('story_01', {
                steps: [
                    { type: 'choice', choices: [choice(0, { roll: { attribute: 'strength', dc: 10, successStep: 1, failureStep: 2 } })] },
                    { type: 'choice', choices: [choice(100, { nextStepIndex: 3 })] },
                    { type: 'choice', choices: [choice(20, { nextStepIndex: 3 })] }
                ]
            })
        };
        expect(load({ questData, encounterData }).storyXp('base')[0].xpGuaranteed).toBe(30);
    });

    test('ignores a choice gated to another role, and uses the role copy when one exists', () => {
        const questData = {
            story_01: quest('story_01', {
                steps: [{ type: 'choice', choices: [choice(1, { requires: { role: 'Scientist' } }), choice(50)] }]
            }),
            story_01_rogue: quest('story_01_rogue', { rewards: { xp: 500 }, steps: [{ type: 'collect', rewards: { xp: 5 } }] })
        };
        const { storyXp: xp } = load({ questData, encounterData });
        expect(xp('base')[0].xpGuaranteed).toBe(60);
        expect(xp('Scientist')[0].xpGuaranteed).toBe(11);
        expect(xp('Rogue')[0].xpGuaranteed).toBe(505);
        expect(xp('Warrior')[0].xpGuaranteed).toBe(60);
    });

    test('Act II reports the cheapest faction branch', () => {
        const questData = {
            story_01: quest('story_01', { steps: [] }),
            story_act2_fed: quest('story_act2_fed', { rewards: { xp: 300 }, steps: [] }),
            story_act2_cor: quest('story_act2_cor', { rewards: { xp: 120 }, steps: [] }),
            story_act2_syn: quest('story_act2_syn', { rewards: { xp: 200 }, steps: [] })
        };
        const rows = load({ questData, encounterData }).storyXp('base');
        expect(rows).toEqual([
            { act: 1, branch: null, xpGuaranteed: 10, levelReached: 1 },
            { act: 2, branch: 'cor', xpGuaranteed: 130, levelReached: 2 },
            { act: 3, branch: null, xpGuaranteed: 130, levelReached: 2 }
        ]);
    });

    test('mirrors gainXp: one level-up per gain, level x 100 XP to the next', () => {
        const questData = {
            story_01: quest('story_01', { rewards: { xp: 500 }, steps: [] }),
            story_act3: quest('story_act3', { rewards: { xp: 1 }, steps: [] })
        };
        const rows = load({ questData, encounterData }).storyXp('base');
        // 500 XP is one level-up (L1->L2, 400 left over); the next gain finds 401 >= 200 and levels again.
        expect(rows.map(r => r.levelReached)).toEqual([2, 2, 3]);
    });

    test('throws on an encounter the data does not define', () => {
        const questData = { story_01: quest('story_01', { steps: [{ type: 'encounter', encounter: 'nope' }] }) };
        expect(() => load({ questData, encounterData }).storyXp('base')).toThrow(/unknown encounter/i);
    });

    test('throws on a choice that leads backwards', () => {
        const questData = { story_01: quest('story_01', { steps: [{ type: 'choice', choices: [choice(1, { nextStepIndex: 0 })] }] }) };
        expect(() => load({ questData, encounterData }).storyXp('base')).toThrow(/not forward/i);
    });

    test('the chain leaves out story_act1 (unreachable) and off-chain contracts, and says why', () => {
        const questData = withChain({ quest_001: { id: 'quest_001', isMainStory: true, steps: [] } });
        const { excludedMainStory } = load({ questData, encounterData, raw: true });
        expect(excludedMainStory()).toEqual([
            { id: 'story_act1', reason: 'unreachable' },
            { id: 'quest_001', reason: 'off the chain' }
        ]);
    });

    test('fails loudly when a chain quest is missing from the data', () => {
        const questData = { story_01: { id: 'story_01', isMainStory: true, steps: [] } };
        expect(() => load({ questData, encounterData, raw: true }).storyXp('base')).toThrow(/missing from data\/quests/i);
    });
});
