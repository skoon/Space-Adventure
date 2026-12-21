import { initQuests, applyReputation } from '../../systems/quests.js';
import { initShip, getScannerLevel, getScannerBonus } from '../../systems/ship.js';

const makeState = () => ({
    character: { factions: { federation: 0, corsairs: 95, syndicate: 0 }, ship: { scannerLevel: 2 } },
    inventory: []
});

describe('applyReputation', () => {
    let state;
    let addLog;
    beforeEach(() => {
        state = makeState();
        addLog = jest.fn();
        initQuests({ state, ui: { addLog, updateUI: jest.fn() }, data: { quests: {}, locations: {}, enemies: [], bosses: [], items: {} } });
    });

    test('adds deltas, clamps to -100..100 and logs each change', () => {
        applyReputation({ federation: -120, corsairs: 10, syndicate: 5 });
        expect(state.character.factions).toEqual({ federation: -100, corsairs: 100, syndicate: 5 });
        expect(addLog).toHaveBeenCalledWith('Reputation: FEDERATION -120');
        expect(addLog).toHaveBeenCalledWith('Reputation: SYNDICATE +5');
    });

    test('a missing reputation object is a no-op', () => {
        applyReputation(undefined);
        expect(addLog).not.toHaveBeenCalled();
    });
});

describe('getScannerLevel', () => {
    test('returns the Scanner Array module level that getScannerBonus reads', () => {
        const state = makeState();
        initShip({ state, ui: { addLog: jest.fn(), updateUI: jest.fn(), showDialog: jest.fn() }, character: { gainXp: jest.fn() } });
        expect(getScannerLevel()).toBe(2);
        expect(getScannerBonus()).toBe(25);
        state.character.ship = undefined;
        expect(getScannerLevel()).toBe(0);
    });
});
