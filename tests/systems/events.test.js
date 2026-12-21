jest.mock('../../systems/ship.js', () => ({ getScannerBonus: jest.fn(() => 0) }));

import { initEvents, generateRandomEvent, handleEvent, scanForSignals } from '../../systems/events.js';
import { getScannerBonus } from '../../systems/ship.js';
import { DIFFICULTIES } from '../../systems/settings.js';

describe('random events: combat band and hand-off to the combat controller', () => {
    let state;
    let combat;
    let randomSpy;

    const rollAlways = (value) => { randomSpy = jest.spyOn(Math, 'random').mockReturnValue(value); };

    beforeEach(() => {
        state = {
            character: { knownRecipes: {}, energy: 50, maxEnergy: 100, credits: 0 },
            inventory: [],
            currentLocation: 'terra_prime'
        };
        combat = { startRandomEncounter: jest.fn() };
        getScannerBonus.mockReturnValue(0);
        initEvents({
            state,
            data: { quests: {}, locations: { terra_prime: { id: 'terra_prime' } }, recipes: {} },
            ui: { addLog: jest.fn(), updateUI: jest.fn(), showDialog: jest.fn() },
            combat,
            character: { gainXp: jest.fn() },
            quests: { checkQuestProgress: jest.fn() }
        });
    });

    afterEach(() => {
        if (randomSpy) randomSpy.mockRestore();
        randomSpy = null;
        jest.useRealTimers();
    });

    test('a roll in [0.40, 0.50) is a combat event', () => {
        rollAlways(0.45);
        expect(generateRandomEvent('terra_prime')).toEqual({ type: 'combat' });
    });

    test('rolls from 0.50 up to 0.80 are loot: the combat share dropped to 10%', () => {
        [0.5, 0.55, 0.64, 0.79].forEach(roll => {
            rollAlways(roll);
            expect(generateRandomEvent('terra_prime').type).toBe('loot');
            randomSpy.mockRestore();
        });
        randomSpy = null;
    });

    test('the scanner reroll moves a combat roll into the loot band', () => {
        getScannerBonus.mockReturnValue(100);
        randomSpy = jest.spyOn(Math, 'random')
            .mockReturnValueOnce(0.45) // combat band
            .mockReturnValueOnce(0)    // reroll check passes
            .mockReturnValueOnce(0)    // rerolled to the bottom of the loot band
            .mockReturnValue(0.3);
        expect(generateRandomEvent('terra_prime').type).toBe('loot');
    });

    test('a combat event opens a random encounter through the controller', () => {
        handleEvent({ type: 'combat' });
        expect(combat.startRandomEncounter).toHaveBeenCalledTimes(1);
        expect(combat.startRandomEncounter).toHaveBeenCalledWith();
    });

    test('a scan ambush opens a random encounter a second later', () => {
        jest.useFakeTimers();
        rollAlways(0.9); // ambush band (>= 0.80)

        scanForSignals();
        expect(combat.startRandomEncounter).not.toHaveBeenCalled();
        jest.advanceTimersByTime(1000);

        expect(combat.startRandomEncounter).toHaveBeenCalledTimes(1);
    });
});

// Ported from the retired tests/verify_difficulty.test.js.
describe('hazard events scale with difficulty', () => {
    let state;
    const hazard = { type: 'hazard', text: 'Ouch', damage: 20 };

    const initWith = (preset) => {
        state = { character: { hp: 100, maxHp: 100 }, inventory: [], currentLocation: 'terra_prime' };
        initEvents({
            state,
            data: { quests: {}, locations: { terra_prime: { id: 'terra_prime' } }, recipes: {} },
            ui: { addLog: jest.fn(), updateUI: jest.fn(), showDialog: jest.fn() },
            combat: { startRandomEncounter: jest.fn() },
            character: { gainXp: jest.fn() },
            quests: { checkQuestProgress: jest.fn() },
            settings: { getDifficulty: () => preset }
        });
    };

    test('Easy halves hazard damage', () => {
        initWith(DIFFICULTIES.EASY);
        handleEvent(hazard);
        expect(state.character.hp).toBe(90);
    });

    test('Hard raises hazard damage by half', () => {
        initWith(DIFFICULTIES.HARD);
        handleEvent(hazard);
        expect(state.character.hp).toBe(70);
    });
});
