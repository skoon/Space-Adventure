/**
 * @jest-environment node
 *
 * Scripted story fights look enemies up by name and throw on a miss, so a
 * typo'd or undefined enemy in quest data breaks that quest at runtime.
 * This test turns that into a failing build.
 */
import { quests } from '../../data/quests.js';
import { enemies, bosses } from '../../data/enemies.js';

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

describe('quest combat triggers', () => {
    const knownNames = new Set([...enemies, ...bosses].map(e => e.name));
    const triggers = collectCombatTriggers(quests);

    test('quest data contains scripted fights to check', () => {
        expect(triggers.length).toBeGreaterThan(0);
    });

    test('every named scripted fight refers to an enemy or boss in data/enemies.js', () => {
        const missing = triggers
            .filter(t => t.enemyName && !knownNames.has(t.enemyName))
            .map(t => `${t.questId} step ${t.stepIndex} choice ${t.choiceIndex}: "${t.enemyName}"`);
        expect(missing).toEqual([]);
    });

    test('story-only enemies stay out of random encounter pools', () => {
        const reaver = enemies.find(e => e.name === 'Void Corsair Reaver');
        expect(reaver).toBeDefined();
        expect(reaver.locations).toEqual([]);
    });
});
