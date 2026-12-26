import { readFileSync } from 'fs';
import { initUI, updateUI } from '../../systems/ui.js';
import { initEquipment, getGearStats, getEffectiveStats } from '../../systems/equipment.js';
import { initSkills, hasSkill, getPassiveBonus, unlockSkill, unlockSpecialization } from '../../systems/skills.js';
import { initCompanions, setActiveCrewDirective } from '../../systems/companions.js';
import { initCybernetics } from '../../systems/cybernetics.js';
import { initCombatController, buildContext } from '../../systems/combat-controller.js';
import { items } from '../../data/items.js';
import { locations } from '../../data/locations.js';
import { theme } from '../../data/theme.js';
import { applyThemeToDOM } from '../../systems/theme-engine.js';

const PAGE = readFileSync('index.html', 'utf8');

describe('the character sheet shows what a fight uses', () => {
    let state;
    const shown = (id) => Number(document.getElementById(id).textContent);
    const sheet = () => ({ attack: shown('characterAtk'), defense: shown('characterDef'), maxAp: shown('characterMaxAp') });
    const inFight = () => {
        const { attack, defense, maxAp } = buildContext().player;
        return { attack, defense, maxAp };
    };

    beforeEach(() => {
        document.documentElement.innerHTML = PAGE;
        state = {
            character: {
                name: 'Tester', race: 'Human', role: 'Warrior', level: 5, xp: 0, credits: 0,
                hp: 120, maxHp: 120, energy: 100, maxEnergy: 100, attack: 12, defense: 8, ap: 3, maxAp: 3,
                equipment: { weapon: null, armor: null, accessory: null },
                skillPoints: 6, unlockedSkills: [], specializationPoints: 6, unlockedSpecializations: [],
                activeQuests: {}, completedQuests: [], pendingOrders: [], factions: {}
            },
            inventory: [], log: [], playerStatusEffects: [], gameState: 'exploring', currentLocation: 'terra_prime'
        };
        const ui = { addLog: jest.fn(), updateUI, showDialog: jest.fn() };
        const elements = { characterAtk: document.getElementById('characterAtk'), characterDef: document.getElementById('characterDef') };
        const settings = { getDifficulty: () => ({ id: 'NORMAL', description: '', enemyHpModifier: 1, enemyDmgModifier: 1 }), setDifficulty: jest.fn() };
        const deps = { state, data: { items, locations, quests: {}, recipes: {} }, ui, settings };
        initEquipment(deps);
        initSkills(deps);
        initCompanions(deps);
        initCybernetics(deps);
        initUI({
            ...deps,
            dom: { screens: {}, elements, inventoryElement: document.getElementById('inventory'), missionLogElement: document.getElementById('missionLog') },
            equipment: { getEffectiveStats }, character: { getCharacterAvatar: () => '' }, shop: {}
        });
        initCombatController({
            ...deps, equipment: { getGearStats }, skills: { hasSkill, getPassiveBonus },
            companions: { getActiveCompanion: () => null }, character: { getEffectiveAttribute: () => 8 },
            cybernetics: { getActiveSynergies: () => [], getSystemInstability: () => 0 }, ship: { getScannerLevel: () => 0 }
        });
        updateUI();
    });

    test('without bonuses it shows the base numbers', () => {
        expect(sheet()).toEqual({ attack: 12, defense: 8, maxAp: 3 });
        expect(sheet()).toEqual(inFight());
    });

    test.each([
        ['Heavy Strikes', () => unlockSkill('warrior_heavy_strikes'), { attack: 17, defense: 8, maxAp: 3 }],
        ['Toughness', () => unlockSkill('warrior_toughness'), { attack: 12, defense: 13, maxAp: 3 }],
        ['Adrenaline Surge', () => ['warrior_toughness', 'warrior_adrenaline'].forEach(unlockSkill), { attack: 12, defense: 13, maxAp: 4 }],
        ['Colossus Plating', () => unlockSpecialization('spec_colossus_plating'), { attack: 12, defense: 13, maxAp: 3 }],
        ['a crew directive', () => setActiveCrewDirective('scrapper_smugglers'), { attack: 15, defense: 11, maxAp: 3 }],
        ['a Shield Mod Chip', () => { state.character.cyberneticsMods = { torso: ['shield_mod_chip'] }; updateUI(); }, { attack: 12, defense: 13, maxAp: 3 }]
    ])('%s shows up at once', (name, gain, expected) => {
        gain();
        expect(sheet()).toEqual(expected);
        expect(sheet()).toEqual(inFight());
    });

    test('gear and every kind of bonus add up', () => {
        Object.assign(state.character.equipment, { weapon: 'Laser Blade', armor: 'Titanium Plating' });
        const gear = getGearStats();
        ['warrior_heavy_strikes', 'warrior_bloodlust', 'warrior_toughness'].forEach(unlockSkill);
        unlockSpecialization('spec_colossus_plating');
        setActiveCrewDirective('scrapper_smugglers');
        expect(sheet()).toEqual({ attack: gear.attack + 10 + 3, defense: gear.defense + 5 + 5 + 3, maxAp: 3 });
        expect(sheet()).toEqual(inFight());
    });

    test('a bonus that goes away leaves the sheet', () => {
        setActiveCrewDirective('scrapper_smugglers');
        setActiveCrewDirective(null);
        expect(sheet()).toEqual({ attack: 12, defense: 8, maxAp: 3 });
    });

    describe('Crit and Evasion', () => {
        const chances = () => ['characterCrit', 'characterEvasion'].map(id => document.getElementById(id).textContent);
        const chancesInFight = () => {
            const { critChance, evasion } = buildContext().player;
            return [critChance, evasion].map(chance => `${Math.round(chance * 100)}%`);
        };
        const become = (role) => { state.character.role = role; updateUI(); };
        const install = (changes) => { Object.assign(state.character, changes); updateUI(); };

        test.each([['Warrior', '15%'], ['Rogue', '25%'], ['Scientist', '15%']])('a new %s has %s Crit and no Evasion', (role, crit) => {
            become(role);
            expect(chances()).toEqual([crit, '0%']);
            expect(chances()).toEqual(chancesInFight());
        });

        test.each([
            ['Lethality', () => unlockSkill('rogue_lethality'), ['40%', '0%']],
            ['Evasion', () => unlockSkill('rogue_evasion'), ['25%', '10%']],
            ['System Infiltrator', () => unlockSpecialization('spec_system_infiltrator'), ['30%', '0%']],
            ['a crew directive', () => setActiveCrewDirective('precision_focus'), ['30%', '0%']],
            ['a Crit Mod Chip', () => install({ cyberneticsMods: { head: ['crit_mod_chip'] } }), ['30%', '0%']],
            ['a Dodge Mod Chip', () => install({ cyberneticsMods: { arms: ['dodge_mod_chip'] } }), ['25%', '5%']],
            ['a Synaptic Accelerator', () => install({ cybernetics: { nervous: 'synaptic_accelerator' } }), ['25%', '5%']]
        ])('%s shows up at once for a Rogue', (name, gain, expected) => {
            become('Rogue');
            gain();
            expect(chances()).toEqual(expected);
            expect(chances()).toEqual(chancesInFight());
        });

        test('Evasion stops at the most a fight allows', () => {
            become('Rogue');
            unlockSkill('rogue_evasion');
            install({ cyberneticsMods: { arms: Array(6).fill('dodge_mod_chip') } });
            expect(chances()).toEqual(['25%', '35%']);
            expect(chances()).toEqual(chancesInFight());
        });

        test('both are labelled in the words of the theme', () => {
            applyThemeToDOM();
            const label = (id) => document.getElementById(id).parentElement.querySelector('[data-term]').textContent;
            expect([label('characterCrit'), label('characterEvasion')]).toEqual([theme.critAbbrev, theme.evasionAbbrev]);
            expect(theme.critAbbrev && theme.evasionAbbrev).toBeTruthy();
        });
    });
});
