import {
    initSkills,
    unlockSpecialization,
    hasSpecialization,
    getSpecializationPassiveBonus,
    SPECIALIZATION_TREES
} from '../../systems/skills.js';

import {
    initCharacter,
    gainXp,
    buySpecializationPoint
} from '../../systems/character.js';

// Mock dependencies
const mockLog = jest.fn();
const mockUpdateUI = jest.fn();

const mockState = {
    character: {
        name: 'Specialist',
        credits: 1000,
        level: 1,
        xp: 0,
        hp: 100,
        maxHp: 100,
        energy: 50,
        maxEnergy: 100,
        ap: 3,
        maxAp: 3,
        role: 'Warrior',
        attack: 10,
        defense: 5,
        cybernetics: null,
        cyberneticsMods: null,
        unlockedSkills: [],
        unlockedSpecializations: [],
        specializationPoints: 0,
        skillPoints: 0,
        strength: 10,
        agility: 10,
        intelligence: 10,
        charisma: 10,
        equipment: { weapon: null, armor: null, accessory: null }
    },
    inventory: ['Quantum Chip', 'Quantum Chip'],
    gameState: 'exploring',
    currentLocation: 'terra_prime'
};

const mockUiDeps = {
    addLog: mockLog,
    updateUI: mockUpdateUI,
    showScreen: jest.fn(),
    showVictoryMessage: jest.fn(),
    showDialog: jest.fn(),
    showLevelUpNotification: jest.fn(),
    hideLevelUpNotification: jest.fn()
};

describe('Tech Tree Specialization System', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        
        mockState.character.credits = 1000;
        mockState.character.hp = 100;
        mockState.character.maxHp = 100;
        mockState.character.energy = 50;
        mockState.character.maxEnergy = 100;
        mockState.character.level = 1;
        mockState.character.xp = 0;
        mockState.character.cybernetics = null;
        mockState.character.cyberneticsMods = null;
        mockState.character.unlockedSkills = [];
        mockState.character.unlockedSpecializations = [];
        mockState.character.specializationPoints = 0;
        mockState.character.ap = 3;
        mockState.character.maxAp = 3;
        mockState.inventory = ['Quantum Chip', 'Quantum Chip'];
        mockState.gameState = 'exploring';

        initSkills({
            state: mockState,
            ui: mockUiDeps
        });

        initCharacter({
            state: mockState,
            ui: mockUiDeps,
            exploration: { simulateExploration: jest.fn() }
        });
    });

    test('Specialization Points are awarded on level-up', () => {
        expect(mockState.character.specializationPoints).toBe(0);
        
        // Gain enough XP to level up (level 1 to 2 needs 100 XP)
        gainXp(120);
        
        expect(mockState.character.level).toBe(2);
        expect(mockState.character.specializationPoints).toBe(1);
    });

    test('Specialization Points can be bought for 500 CR and 1 Quantum Chip', () => {
        expect(mockState.character.specializationPoints).toBe(0);
        
        const buyRes = buySpecializationPoint();
        expect(buyRes.success).toBe(true);
        expect(mockState.character.specializationPoints).toBe(1);
        expect(mockState.character.credits).toBe(500);
        expect(mockState.inventory).toEqual(['Quantum Chip']);
    });

    test('sequential unlocking and prerequisite gating in specialization trees', () => {
        mockState.character.specializationPoints = 4;

        // Try unlocking tier 2 without tier 1
        const lockRes = unlockSpecialization('spec_staggering_force');
        expect(lockRes.success).toBe(false);
        expect(lockRes.message).toContain('Prerequisite');

        // Unlock Tier 1 Colossus Plating
        const unlock1 = unlockSpecialization('spec_colossus_plating');
        expect(unlock1.success).toBe(true);
        expect(hasSpecialization('spec_colossus_plating')).toBe(true);

        // Unlock Tier 2 Staggering Force
        const unlock2 = unlockSpecialization('spec_staggering_force');
        expect(unlock2.success).toBe(true);
        expect(hasSpecialization('spec_staggering_force')).toBe(true);

        // Try unlocking Tier 3 active without enough points (needs 2 SP, has 2 left)
        const unlock3 = unlockSpecialization('spec_overdrive_strikes');
        expect(unlock3.success).toBe(true); // cost 2 SP, player had 4 - 1 - 1 = 2 left, so it should succeed!
        expect(hasSpecialization('spec_overdrive_strikes')).toBe(true);
    });

    // The engine applies the stagger bonus: tests/systems/combat/actions_basic.test.js and actions_kits.test.js.
    test('Heavy Combat specializations grant +5 defense and +20% stagger', () => {
        mockState.character.specializationPoints = 2;
        unlockSpecialization('spec_colossus_plating');
        unlockSpecialization('spec_staggering_force');

        // Defense passive bonus should be active (+5)
        expect(getSpecializationPassiveBonus('defense')).toBe(5);

        expect(getSpecializationPassiveBonus('staggerMultiplier')).toBeCloseTo(0.2);
    });

    // The engine applies them: tests/systems/combat/engine_rounds.test.js (turnRegen, glitch, Emergency Nanites).
    test('Nano-Biotech passives: 3 HP regen, glitch immunity, 40 HP emergency heal', () => {
        mockState.character.specializationPoints = 4;
        unlockSpecialization('spec_cellular_regen');
        unlockSpecialization('spec_immunology_overclock');
        unlockSpecialization('spec_emergency_nanites');

        expect(getSpecializationPassiveBonus('turnRegen')).toBe(3);
        expect(getSpecializationPassiveBonus('glitchImmunity')).toBe(1);
        expect(getSpecializationPassiveBonus('emergencyHeal')).toBe(40);
    });

    // The engine turns it into Momentum: tests/systems/combat/actions_kits.test.js.
    test('Energy Siphon turns on the siphon passive', () => {
        mockState.character.specializationPoints = 2;
        unlockSpecialization('spec_system_infiltrator');
        unlockSpecialization('spec_energy_siphon');

        expect(getSpecializationPassiveBonus('energySiphon')).toBeGreaterThan(0);
    });
});
