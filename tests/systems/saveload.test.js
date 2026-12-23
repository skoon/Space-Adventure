import { initSaveLoad, saveGame, loadGame, exportGame, importGame, hasSaveGame, deleteSaveGame, autoSave, initializeSaveSystem } from '../../systems/saveload.js';

// Mock dependencies
const mockState = {
    gameState: 'exploring',
    character: null,
    inventory: [],
    enemy: null,
    combat: null,
    log: [],
    playerStatusEffects: [],
    enemyStatusEffects: [],
    levelUpNotification: 'mock',
    victoryMessage: 'mock'
};

const mockUi = {
    addLog: jest.fn(),
    showSaveMessage: jest.fn(),
    showScreen: jest.fn(),
    updateUI: jest.fn()
};

const mockCombat = {
    resumeFromSave: jest.fn()
};

const deps = {
    state: mockState,
    ui: mockUi,
    combat: mockCombat
};

describe('Save/Load System', () => {
    describe('a save from before the telemetry choice recorded a faction', () => {
        const load = ({ active = {}, completed = [], alignment = 'neutral', nesta = 0, thorne = 0 }) => {
            const npc = disposition => ({ disposition, memoryFlags: [] });
            const character = {
                name: 'Old Save', role: 'Warrior', activeQuests: active, completedQuests: completed,
                storyline: { act: 1, alignment, variables: {} },
                npcs: { vance: npc(15), mercer: npc(0), nesta: npc(nesta), thorne: npc(thorne) }
            };
            window.localStorage.getItem.mockReturnValue(JSON.stringify({ version: '1.0', gameState: 'exploring', character, inventory: [], log: [] }));
            expect(loadGame(1)).toBe(true);
            return mockState.character.storyline.alignment;
        };
        const done = { quest_branch_01_warrior: { progress: 0, currentStep: 5, readyToTurnIn: true } };

        test.each([
            ['federation', {}], ['corsairs', { nesta: 15 }], ['syndicate', { thorne: 20 }]
        ])('gets %s back from who was won over', (faction, npcs) => {
            expect(load({ active: done, ...npcs })).toBe(faction);
            expect(load({ completed: ['quest_branch_01_warrior'], ...npcs })).toBe(faction);
        });

        test('stays neutral while the choice is still open', () => {
            expect(load({ active: { quest_branch_01_warrior: { progress: 0, currentStep: 1 } } })).toBe('neutral');
            expect(load({})).toBe('neutral');
        });

        test('keeps a faction that was recorded', () => {
            expect(load({ completed: ['quest_branch_01_warrior'], alignment: 'corsairs' })).toBe('corsairs');
        });
    });

    let mockLocalStorage;

    beforeEach(() => {
        jest.clearAllMocks();
        
        // Setup state
        mockState.gameState = 'exploring';
        mockState.character = {
            name: 'SaveHero',
            level: 3,
            xp: 20,
            hp: 100,
            maxHp: 100,
            skillPoints: 2,
            unlockedSkills: ['toughness'],
            ship: { engineLevel: 1, medbayLevel: 1, cargoLevel: 0, scannerLevel: 0 }
        };
        mockState.inventory = ['Scrap Metal', 'Energy Cell'];
        mockState.enemy = null;
        mockState.combat = null;
        mockState.log = ['Started game'];
        mockState.playerStatusEffects = [];
        mockState.enemyStatusEffects = [];
        mockState.levelUpNotification = 'mock';
        mockState.victoryMessage = 'mock';

        // Mock window functions
        window.alert = jest.fn();
        window.confirm = jest.fn(() => true);

        // Mock localStorage
        let store = {};
        mockLocalStorage = {
            getItem: jest.fn(key => store[key] || null),
            setItem: jest.fn((key, val) => { store[key] = val.toString(); }),
            removeItem: jest.fn(key => { delete store[key]; }),
            clear: jest.fn(() => { store = {}; })
        };
        Object.defineProperty(window, 'localStorage', {
            value: mockLocalStorage,
            writable: true
        });

        initSaveLoad(deps);
        
        // Mock DOM elements
        const loadBtn = document.createElement('button');
        loadBtn.id = 'loadGameButton';
        document.body.appendChild(loadBtn);
    });

    afterEach(() => {
        const btn = document.getElementById('loadGameButton');
        if (btn) btn.remove();
    });

    test('saveGame successfully saves current state to localStorage', () => {
        const success = saveGame();
        
        expect(success).toBe(true);
        expect(mockLocalStorage.setItem).toHaveBeenCalledWith(
            'galacticOdyssey_save',
            expect.any(String)
        );

        // Verify serializable elements
        const savedData = JSON.parse(mockLocalStorage.setItem.mock.calls[0][1]);
        expect(savedData.character.name).toBe('SaveHero');
        expect(savedData.inventory).toContain('Scrap Metal');
        expect(mockUi.addLog).toHaveBeenCalledWith('💾 Game saved successfully!');
        expect(mockUi.showSaveMessage).toHaveBeenCalledWith('Game Saved!');
    });

    test('saveGame stores the live fight as combat, not the old enemy and status fields', () => {
        mockState.gameState = 'combat';
        mockState.combat = { round: 3, enemies: [{ uid: 'e1', name: 'Xenobot', intent: { kind: 'attack' } }] };

        saveGame();

        const savedData = JSON.parse(mockLocalStorage.setItem.mock.calls[0][1]);
        expect(savedData.combat).toEqual(mockState.combat);
        expect(savedData).not.toHaveProperty('enemy');
        expect(savedData).not.toHaveProperty('playerStatusEffects');
        expect(savedData).not.toHaveProperty('enemyStatusEffects');
    });

    test('loadGame restores a saved fight and resumes it after the screen is shown', () => {
        const fight = { round: 2, enemies: [{ uid: 'e1', name: 'Xenobot', intent: { kind: 'heavy' } }] };
        mockState.gameState = 'combat';
        mockState.combat = fight;
        saveGame();
        mockState.combat = null;
        mockState.gameState = 'start';
        mockCombat.resumeFromSave.mockImplementation(() => {
            expect(mockUi.showScreen).toHaveBeenCalled();
            expect(mockState.combat).toEqual(fight);
        });

        expect(loadGame()).toBe(true);

        expect(mockState.gameState).toBe('combat');
        expect(mockCombat.resumeFromSave).toHaveBeenCalledTimes(1);
        mockCombat.resumeFromSave.mockReset();
    });

    test('loadGame drops an old-engine fight: back to exploring, with a log line', () => {
        const oldSave = {
            gameState: 'combat',
            character: { name: 'OldHero', level: 2, skillPoints: 1, ship: { engineLevel: 1 } },
            inventory: [],
            enemy: { name: 'Xenobot', hp: 12, maxHp: 40 },
            playerStatusEffects: [{ type: 'blocking', duration: 1 }],
            enemyStatusEffects: []
        };
        mockLocalStorage.setItem('galacticOdyssey_save', JSON.stringify(oldSave));
        mockState.combat = { round: 9 };

        expect(loadGame()).toBe(true);

        expect(mockState.gameState).toBe('exploring');
        expect(mockState.combat).toBeNull();
        expect(mockUi.showScreen).toHaveBeenCalledWith('exploring');
        expect(mockUi.addLog).toHaveBeenCalledWith('Your saved fight could not be restored; you are back on patrol.');
        expect(mockCombat.resumeFromSave).not.toHaveBeenCalled();
    });

    test('loading an exploring save clears any fight left in memory', () => {
        saveGame();
        mockState.combat = { round: 4 };

        expect(loadGame()).toBe(true);

        expect(mockState.combat).toBeNull();
        expect(mockCombat.resumeFromSave).not.toHaveBeenCalled();
    });

    test('saveGame fails and alerts if no character exists', () => {
        mockState.character = null;
        const success = saveGame();

        expect(success).toBe(false);
        expect(window.alert).toHaveBeenCalledWith('No game to save! Please create a character first.');
        expect(mockLocalStorage.setItem).not.toHaveBeenCalled();
    });

    test('loadGame successfully restores state from localStorage', () => {
        // Save first
        saveGame();
        
        // Clear runtime state
        mockState.character = null;
        mockState.inventory = [];
        mockState.gameState = 'start';

        // Load
        const success = loadGame();

        expect(success).toBe(true);
        expect(mockState.character.name).toBe('SaveHero');
        expect(mockState.inventory).toContain('Energy Cell');
        expect(mockState.gameState).toBe('exploring');
        
        // Verify UI hooks
        expect(mockUi.showScreen).toHaveBeenCalledWith('exploring');
        expect(mockUi.updateUI).toHaveBeenCalled();
        expect(mockUi.addLog).toHaveBeenCalledWith('📂 Game loaded successfully!');
        expect(mockUi.showSaveMessage).toHaveBeenCalledWith('Game Loaded!');
    });

    test('loadGame applies retroactive defaults for retro-compatibility', () => {
        // Prepare corrupted or legacy save data in localStorage
        const legacySave = {
            gameState: 'exploring',
            character: {
                name: 'LegacyHero',
                level: 5,
                // skillPoints missing!
                // ship missing!
            },
            inventory: []
        };
        mockLocalStorage.setItem('galacticOdyssey_save', JSON.stringify(legacySave));

        const success = loadGame();
        expect(success).toBe(true);
        
        // Retroactive skill points (level - 1 -> 5 - 1 = 4 points)
        expect(mockState.character.skillPoints).toBe(4);
        
        // Retroactive ship settings
        expect(mockState.character.ship).toBeDefined();
        expect(mockState.character.ship.engineLevel).toBe(1);
        expect(mockState.character.ship.medbayLevel).toBe(0);
    });

    test('hasSaveGame returns true if save exists in localStorage', () => {
        expect(hasSaveGame()).toBe(false);

        saveGame();
        expect(hasSaveGame()).toBe(true);
    });

    test('deleteSaveGame deletes save if confirmed by player', () => {
        saveGame();
        expect(hasSaveGame()).toBe(true);

        // User denies confirmation
        window.confirm.mockReturnValueOnce(false);
        deleteSaveGame();
        expect(hasSaveGame()).toBe(true); // Still there

        // User confirms
        window.confirm.mockReturnValueOnce(true);
        deleteSaveGame();
        expect(hasSaveGame()).toBe(false); // Deleted!
        expect(mockLocalStorage.removeItem).toHaveBeenCalledWith('galacticOdyssey_save');
    });

    test('autoSave works only in active gameplay states', () => {
        saveGame();
        mockLocalStorage.setItem.mockClear();

        // Start screen: no auto-save
        mockState.gameState = 'start';
        autoSave();
        expect(mockLocalStorage.setItem).not.toHaveBeenCalled();

        // Defeat screen: no auto-save
        mockState.gameState = 'defeat';
        autoSave();
        expect(mockLocalStorage.setItem).not.toHaveBeenCalled();

        // Exploring state: triggers auto-save!
        mockState.gameState = 'exploring';
        autoSave();
        expect(mockLocalStorage.setItem).toHaveBeenCalled();
    });

    test('initializeSaveSystem sets up start screen load button display', () => {
        const loadBtn = document.getElementById('loadGameButton');
        loadBtn.style.display = 'none';

        // Save exists
        saveGame();
        initializeSaveSystem();
        expect(loadBtn.style.display).toBe('block');
        expect(loadBtn.title).toContain('Last saved');
    });

    test('exportGame triggers browser JSON download file action', () => {
        // Mock Blob, URL, and DOM click interactions
        const mockBlobInstance = {};
        window.Blob = jest.fn(() => mockBlobInstance);
        
        window.URL.createObjectURL = jest.fn(() => 'blob:url');
        window.URL.revokeObjectURL = jest.fn();

        const mockAnchor = {
            href: '',
            download: '',
            click: jest.fn()
        };
        document.createElement = jest.fn(tagName => {
            if (tagName === 'a') return mockAnchor;
            return document.createElement.bind(document)(tagName);
        });
        document.body.appendChild = jest.fn();
        document.body.removeChild = jest.fn();

        exportGame();

        expect(window.Blob).toHaveBeenCalled();
        expect(window.URL.createObjectURL).toHaveBeenCalledWith(mockBlobInstance);
        expect(mockAnchor.download).toContain('galactic-odyssey-save');
        expect(mockAnchor.click).toHaveBeenCalled();
        expect(window.URL.revokeObjectURL).toHaveBeenCalledWith('blob:url');
    });
});
