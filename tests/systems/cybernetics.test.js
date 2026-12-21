import {
    initCybernetics,
    installImplant,
    uninstallImplant,
    IMPLANTS,
    getActiveSynergies
} from '../../systems/cybernetics.js';

// Mock dependencies
const mockLog = jest.fn();
const mockUpdateUI = jest.fn();

const mockState = {
    character: {
        name: 'Cybersoldier',
        credits: 500,
        level: 1,
        hp: 100,
        maxHp: 100,
        energy: 50,
        maxEnergy: 100,
        ap: 3,
        maxAp: 3,
        role: 'Warrior',
        attack: 10,
        defense: 5,
        cybernetics: null
    },
    inventory: [
        'Quantum Chip', 'Circuit Board', 'Circuit Board',
        'Robotic Arm', 'Robotic Arm', 'Circuit Board', 'Circuit Board',
        'Titanium Ingot', 'Titanium Ingot', 'Nanites', 'Nanites', 'Nanites', 'Nanites',
        'Bio-Gel', 'Bio-Gel', 'Bio-Gel', 'Carbon Nanotubes', 'Carbon Nanotubes'
    ],
    gameState: 'exploring',
    currentLocation: 'terra_prime'
};

const mockUiDeps = {
    addLog: mockLog,
    updateUI: mockUpdateUI
};

describe('Cybernetics System Core Logic', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        
        // Reset mockState
        mockState.character.credits = 500;
        mockState.character.hp = 100;
        mockState.character.energy = 50;
        mockState.character.cybernetics = null;
        mockState.inventory = [
            'Quantum Chip', 'Circuit Board', 'Circuit Board',
            'Robotic Arm', 'Robotic Arm', 'Circuit Board', 'Circuit Board',
            'Titanium Ingot', 'Titanium Ingot', 'Nanites', 'Nanites', 'Nanites', 'Nanites',
            'Bio-Gel', 'Bio-Gel', 'Bio-Gel', 'Carbon Nanotubes', 'Carbon Nanotubes'
        ];
        mockState.gameState = 'exploring';

        initCybernetics({
            state: mockState,
            ui: mockUiDeps
        });
    });

    test('initCybernetics initializes slots', () => {
        expect(mockState.character.cybernetics).toEqual({
            head: null,
            arms: null,
            torso: null,
            nervous: null
        });
    });

    test('installImplant successfully installs targeting_matrix', () => {
        const res = installImplant('targeting_matrix');
        expect(res.success).toBe(true);
        expect(mockState.character.cybernetics.head).toBe('targeting_matrix');
        expect(mockState.character.credits).toBe(250); // 500 - 250
        // Inventory checks
        expect(mockState.inventory.filter(x => x === 'Quantum Chip').length).toBe(0);
        expect(mockState.inventory.filter(x => x === 'Circuit Board').length).toBe(2); // 4 initial - 2 used
    });

    test('installImplant fails with insufficient credits', () => {
        mockState.character.credits = 100;
        const res = installImplant('targeting_matrix');
        expect(res.success).toBe(false);
        expect(res.message).toContain('Insufficient credits');
        expect(mockState.character.cybernetics.head).toBeNull();
    });

    test('installImplant fails with insufficient materials', () => {
        mockState.inventory = []; // empty inventory
        const res = installImplant('targeting_matrix');
        expect(res.success).toBe(false);
        expect(res.message).toContain('Missing material');
        expect(mockState.character.cybernetics.head).toBeNull();
    });

    test('installImplant prevents double installation of same implant', () => {
        installImplant('targeting_matrix');
        const res = installImplant('targeting_matrix');
        expect(res.success).toBe(false);
        expect(res.message).toContain('already installed');
    });

    test('uninstallImplant successfully removes implant for a fee', () => {
        installImplant('targeting_matrix'); // costs 250 CR, leaves 250 CR
        expect(mockState.character.cybernetics.head).toBe('targeting_matrix');

        const res = uninstallImplant('head');
        expect(res.success).toBe(true);
        expect(mockState.character.cybernetics.head).toBeNull();
        expect(mockState.character.credits).toBe(200); // 250 - 50 CR surgical fee
    });

    test('uninstallImplant fails if slot is vacant', () => {
        const res = uninstallImplant('head');
        expect(res.success).toBe(false);
        expect(res.message).toContain('already empty');
    });

    test('uninstallImplant fails if character cannot afford extraction fee', () => {
        installImplant('targeting_matrix');
        mockState.character.credits = 10; // set low credits
        const res = uninstallImplant('head');
        expect(res.success).toBe(false);
        expect(res.message).toContain('Insufficient credits for surgery fee');
    });
});

describe('Cybernetic Augmentation Synergies', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockState.character.cybernetics = {
            head: null,
            arms: null,
            torso: null,
            nervous: null
        };
    });

    test('getActiveSynergies returns empty array if no synergies active, and returns correct synergies when active', () => {
        expect(getActiveSynergies()).toEqual([]);

        // Target Lock: head (targeting_matrix) + arms (reflex_boosters)
        mockState.character.cybernetics.head = 'targeting_matrix';
        mockState.character.cybernetics.arms = 'reflex_boosters';
        let syns = getActiveSynergies();
        expect(syns.map(s => s.id)).toContain('target_lock');

        // Cybernetic Overcharge: head (targeting_matrix) + torso (subdermal_plating)
        mockState.character.cybernetics.torso = 'subdermal_plating';
        syns = getActiveSynergies();
        expect(syns.map(s => s.id)).toContain('cybernetic_overcharge');
    });
});
