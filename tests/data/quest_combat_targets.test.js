/**
 * @jest-environment node
 *
 * Scripted story fights start a written encounter by id and throw on a miss,
 * so a typo'd or undefined encounter in quest data breaks that quest at
 * runtime. This test turns that into a failing build.
 */
import { quests } from '../../data/quests.js';
import { enemies } from '../../data/enemies.js';
import { ENCOUNTERS } from '../../data/encounters.js';

function collectCombatTriggers(questDb) {
    const triggers = [];
    for (const quest of Object.values(questDb)) {
        (quest.steps || []).forEach((step, stepIndex) => {
            (step.choices || []).forEach((choice, choiceIndex) => {
                if (choice.triggerCombat) {
                    triggers.push({ questId: quest.id, stepIndex, choiceIndex, ...choice.triggerCombat });
                }
            });
        });
    }
    return triggers;
}

const where = (t) => `${t.questId} step ${t.stepIndex} choice ${t.choiceIndex}`;

describe('quest combat triggers', () => {
    const triggers = collectCombatTriggers(quests);

    test('quest data contains scripted fights to check', () => {
        expect(triggers.length).toBeGreaterThan(0);
    });

    test('every scripted fight names an encounter in data/encounters.js', () => {
        const missing = triggers
            .filter(t => !ENCOUNTERS[t.encounter])
            .map(t => `${where(t)}: "${t.encounter}"`);
        expect(missing).toEqual([]);
    });

    test('no scripted fight uses the old enemyName / boss shape', () => {
        const legacy = triggers
            .filter(t => 'enemyName' in t || 'boss' in t)
            .map(where);
        expect(legacy).toEqual([]);
    });

    test('story-only enemies stay out of random encounter pools', () => {
        const reaver = enemies.find(e => e.name === 'Void Corsair Reaver');
        expect(reaver).toBeDefined();
        expect(reaver.locations).toEqual([]);
    });
});
