import {
    initCombat,
    processStatusEffects,
    dealStaggerDamage,
    applyAttackStatusEffects,
    playerAttack,
    endPlayerTurn,
    useSpecialAbility,
    useAcidSpray,
    useOverdriveStrikes,
    useSystemOverride,
    updateCombatUI,
    encounterEnemy,
    encounterBoss,
    encounterEnemyByName,
    getEffectiveEnemyDefense
} from '../../systems/combat.js';
import { initSkills } from '../../systems/skills.js';
import { initCompanions } from '../../systems/companions.js';

const ENEMY_TEMPLATES = [
    { name: 'Goblin', hp: 50, attack: 8, defense: 2, locations: ['terra_prime'] },
    { name: 'Elsewhere Beast', hp: 70, attack: 9, defense: 3, locations: ['crio_prime'] }
];
const BOSS_TEMPLATES = [
    { id: 'boss_test', name: 'Test Boss', hp: 200, attack: 20, defense: 5, locations: ['terra_prime'] }
];

const OVERCHARGE = { head: 'targeting_matrix', torso: 'subdermal_plating' };

function makeState() {
    return {
        character: {
            name: 'Hero',
            hp: 100,
            maxHp: 100,
            energy: 100,
            maxEnergy: 100,
            role: 'Warrior',
            ap: 3,
            maxAp: 3,
            level: 5,
            unlockedSkills: [],
            unlockedSpecializations: [],
            cybernetics: null,
            equipment: { weapon: null, armor: null, accessory: null }
        },
        enemy: {
            name: 'Goblin',
            hp: 500,
            maxHp: 500,
            attack: 8,
            defense: 10,
            breakMax: 1000,
            breakCurrent: 1000
        },
        playerStatusEffects: [],
        enemyStatusEffects: [],
        gameState: 'combat',
        inventory: [],
        currentLocation: 'terra_prime',
        combatStance: 'Neutral',
        companionCooldown: 0,
        activeCompanion: null
    };
}

describe('Combat bug fixes', () => {
    let state;
    let ui;
    let globalRandom;

    beforeAll(() => {
        globalRandom = Math.random;
    });

    afterAll(() => {
        Math.random = globalRandom;
    });

    beforeEach(() => {
        // 0.5 → no crits, no random status procs, no reflex-booster AP, hpRandomness at its midpoint (1.0)
        Math.random = jest.fn(() => 0.5);
        document.body.innerHTML = '<div id="combatActiveSkillsContainer"></div>';

        state = makeState();
        ui = {
            addLog: jest.fn(),
            updateCombatLog: jest.fn(),
            showScreen: jest.fn(),
            updateUI: jest.fn(),
            getStatusEffectIcon: jest.fn().mockReturnValue('ICON'),
            showVictoryMessage: jest.fn(),
            showDialog: jest.fn(),
            setScene: jest.fn()
        };

        initSkills({ state, ui });
        initCompanions({ state, ui });
        initCombat({
            state,
            data: { enemies: ENEMY_TEMPLATES, bosses: BOSS_TEMPLATES, locations: undefined },
            dom: { combatElements: {} },
            ui,
            equipment: { getEffectiveStats: () => ({ attack: 20, defense: 5 }) },
            character: { getCharacterAvatar: () => 'AVATAR', gainXp: jest.fn() },
            quests: { checkQuestProgress: jest.fn() },
            exploration: { simulateExploration: jest.fn() },
            settings: { getDifficulty: () => ({ enemyHpModifier: 1, enemyDmgModifier: 1 }) }
        });
    });

    describe('A. Break gauge refills when Broken ends', () => {
        test('gauge stays empty while Broken and refills to breakMax when Broken expires', () => {
            state.enemy.breakMax = 25;
            state.enemy.breakCurrent = 25;

            dealStaggerDamage(25);
            expect(state.enemyStatusEffects.some(e => e.type === 'broken')).toBe(true);
            expect(state.enemy.breakCurrent).toBe(0);

            processStatusEffects();

            expect(state.enemyStatusEffects.some(e => e.type === 'broken')).toBe(false);
            expect(state.enemy.breakCurrent).toBe(25);
        });

        test('gauge does not refill while a longer Broken is still active', () => {
            state.enemy.breakMax = 25;
            state.enemy.breakCurrent = 0;
            state.enemyStatusEffects = [{ type: 'broken', duration: 2 }];

            processStatusEffects();

            expect(state.enemyStatusEffects.some(e => e.type === 'broken')).toBe(true);
            expect(state.enemy.breakCurrent).toBe(0);
        });

        test('enemy is not re-broken by the first hit after Broken wears off', () => {
            state.enemy.breakMax = 25;
            state.enemy.breakCurrent = 5;

            playerAttack(); // 10 stagger breaks the gauge; 1 AP left
            expect(state.enemyStatusEffects.some(e => e.type === 'broken')).toBe(true);

            endPlayerTurn(); // enemy skips its turn; Broken expires
            expect(state.enemyStatusEffects.some(e => e.type === 'broken')).toBe(false);

            playerAttack(); // 10 stagger against a refilled gauge
            expect(state.enemyStatusEffects.some(e => e.type === 'broken')).toBe(false);
            expect(state.enemy.breakCurrent).toBe(15);

            const hpBefore = state.character.hp;
            endPlayerTurn(); // enemy acts this time
            expect(state.character.hp).toBeLessThan(hpBefore);
        });
    });

    describe('B. Enemy Burning deals damage over time', () => {
        test('a burning enemy takes its burn damage when statuses tick', () => {
            state.enemy.hp = 50;
            state.enemyStatusEffects = [{ type: 'burning', damage: 8, duration: 3 }];

            processStatusEffects();

            expect(state.enemy.hp).toBe(42);
        });

        test('burning applied by a Thermal hit ticks', () => {
            state.enemy.hp = 50;
            Math.random = jest.fn(() => 0.1); // under the 50% Thermal burn proc
            applyAttackStatusEffects('Thermal');
            expect(state.enemyStatusEffects).toEqual([{ type: 'burning', damage: 8, duration: 3 }]);

            processStatusEffects();

            expect(state.enemy.hp).toBe(42);
        });
    });

    describe('C. Enemy defenseBreak lowers enemy defense everywhere', () => {
        test('getEffectiveEnemyDefense subtracts defenseBreak and Melted, never below 0', () => {
            expect(getEffectiveEnemyDefense()).toBe(10);

            state.enemyStatusEffects = [{ type: 'defenseBreak', value: 4, duration: 2 }];
            expect(getEffectiveEnemyDefense()).toBe(6);

            state.enemyStatusEffects.push({ type: 'melted', duration: 3 });
            expect(getEffectiveEnemyDefense()).toBe(1);

            state.enemyStatusEffects = [
                { type: 'defenseBreak', value: 8, duration: 2 },
                { type: 'melted', duration: 3 }
            ];
            expect(getEffectiveEnemyDefense()).toBe(0);
        });

        test('player defenseBreak does not lower enemy defense', () => {
            state.playerStatusEffects = [{ type: 'defenseBreak', value: 3, duration: 3 }];
            expect(getEffectiveEnemyDefense()).toBe(10);
        });

        test('defenseBreak without a numeric value fails loudly', () => {
            state.enemyStatusEffects = [{ type: 'defenseBreak', duration: 2 }];
            expect(() => getEffectiveEnemyDefense()).toThrow(/defenseBreak/);
        });

        const shred = () => { state.enemyStatusEffects = [{ type: 'defenseBreak', value: 4, duration: 2 }]; };

        test('playerAttack', () => {
            playerAttack();
            expect(state.enemy.hp).toBe(500 - 10);

            state.enemy.hp = 500;
            state.character.ap = 3;
            shred();
            playerAttack();
            expect(state.enemy.hp).toBe(500 - 14);
        });

        test('useSpecialAbility (Power Strike)', () => {
            useSpecialAbility();
            expect(state.enemy.hp).toBe(500 - 15);

            state.enemy.hp = 500;
            state.character.ap = 3;
            state.character.energy = 100;
            shred();
            useSpecialAbility();
            expect(state.enemy.hp).toBe(500 - 21);
        });

        test('useAcidSpray', () => {
            state.character.role = 'Scientist';
            useAcidSpray();
            expect(state.enemy.hp).toBe(500 - 15);

            state.enemy.hp = 500;
            state.character.ap = 3;
            state.character.energy = 100;
            shred();
            useAcidSpray();
            expect(state.enemy.hp).toBe(500 - 21);
        });

        test('useOverdriveStrikes', () => {
            useOverdriveStrikes();
            expect(state.enemy.hp).toBe(500 - 18);

            state.enemy.hp = 500;
            state.character.ap = 3;
            state.character.energy = 100;
            shred();
            useOverdriveStrikes();
            expect(state.enemy.hp).toBe(500 - 25);
        });

        test('Overload shreds defense for the attacks that follow it', () => {
            state.character.role = 'Scientist';
            state.character.unlockedSkills = ['sci_overload'];

            useSpecialAbility(); // Overload: halves defense (value 5) for 2 turns, ends the turn
            expect(state.enemyStatusEffects.find(e => e.type === 'defenseBreak').value).toBe(5);

            const hpBefore = state.enemy.hp;
            playerAttack();
            expect(hpBefore - state.enemy.hp).toBe(20 - 5);
        });
    });

    describe('D. Specialization active skill buttons', () => {
        const findButton = (label) =>
            [...document.querySelectorAll('#combatActiveSkillsContainer button')]
                .find(b => b.textContent.includes(label));

        const energyShown = (btn) => Number(btn.textContent.match(/(\d+) E\)/)[1]);

        test('no specialization buttons without the specializations', () => {
            updateCombatUI();
            expect(findButton('Overdrive Strikes')).toBeUndefined();
            expect(findButton('System Override')).toBeUndefined();
        });

        test.each([
            ['spec_overdrive_strikes', 'Overdrive Strikes', 30, 20],
            ['spec_system_override', 'System Override', 40, 30]
        ])('%s renders an enabled button with real AP and Overcharge-aware energy cost', (specId, label, energy, overchargedEnergy) => {
            state.character.unlockedSpecializations = [specId];
            updateCombatUI();
            let btn = findButton(label);
            expect(btn).toBeDefined();
            expect(btn.disabled).toBe(false);
            expect(btn.textContent).toContain(`(2 AP, ${energy} E)`);

            state.character.cybernetics = { ...OVERCHARGE };
            updateCombatUI();
            btn = findButton(label);
            expect(btn.textContent).toContain(`(2 AP, ${overchargedEnergy} E)`);
        });

        test.each([
            ['spec_overdrive_strikes', 'no Overcharge', 'Overdrive Strikes', useOverdriveStrikes, null],
            ['spec_overdrive_strikes', 'Overcharge', 'Overdrive Strikes', useOverdriveStrikes, OVERCHARGE],
            ['spec_system_override', 'no Overcharge', 'System Override', useSystemOverride, null],
            ['spec_system_override', 'Overcharge', 'System Override', useSystemOverride, OVERCHARGE]
        ])('%s button cost matches what the skill actually charges (%s)', (specId, _cyberLabel, label, skill, cyber) => {
            state.character.unlockedSpecializations = [specId];
            state.character.cybernetics = cyber ? { ...cyber } : null;
            updateCombatUI();
            const shown = energyShown(findButton(label));

            skill();

            expect(state.character.energy).toBe(100 - shown);
            expect(state.character.ap).toBe(1);
        });

        test.each([
            ['spec_overdrive_strikes', 'Overdrive Strikes', 29],
            ['spec_system_override', 'System Override', 39]
        ])('%s button is disabled on low AP, low energy, and in Shadow stance', (specId, label, tooLittleEnergy) => {
            state.character.unlockedSpecializations = [specId];

            state.character.ap = 1;
            updateCombatUI();
            expect(findButton(label).disabled).toBe(true);

            state.character.ap = 3;
            state.character.energy = tooLittleEnergy;
            updateCombatUI();
            expect(findButton(label).disabled).toBe(true);

            state.character.energy = 100;
            state.character.role = 'Rogue';
            state.combatStance = 'Shadow';
            updateCombatUI();
            expect(findButton(label).disabled).toBe(true);
        });

        test.each(['Warrior', 'Rogue', 'Scientist'])('specializations are not role-restricted (%s)', (role) => {
            state.character.role = role;
            state.character.unlockedSpecializations = ['spec_overdrive_strikes', 'spec_system_override'];
            updateCombatUI();
            expect(findButton('Overdrive Strikes')).toBeDefined();
            expect(findButton('System Override')).toBeDefined();
        });

        test('clicking the System Override button runs the skill', async () => {
            state.character.unlockedSpecializations = ['spec_system_override'];
            updateCombatUI();

            findButton('System Override').click();
            await new Promise(resolve => setTimeout(resolve, 0));

            expect(state.enemyStatusEffects.some(e => e.type === 'stunned')).toBe(true);
            expect(state.character.energy).toBe(60);
        });
    });

    describe('E. encounterEnemyByName', () => {
        const scaledFields = (e) => ({
            name: e.name, hp: e.hp, maxHp: e.maxHp, attack: e.attack, defense: e.defense,
            breakMax: e.breakMax, breakCurrent: e.breakCurrent, isBoss: e.isBoss, currentPhase: e.currentPhase
        });

        test('a regular enemy name scales exactly like encounterEnemy', () => {
            encounterEnemy();
            const viaRandom = scaledFields(state.enemy);

            encounterEnemyByName('Goblin');

            expect(scaledFields(state.enemy)).toEqual(viaRandom);
            // level 5 → 1 + 4 * 0.28 = 2.12x, no location hazard data
            expect(scaledFields(state.enemy)).toEqual({
                name: 'Goblin', hp: 106, maxHp: 106, attack: 16, defense: 4,
                breakMax: 53, breakCurrent: 53, isBoss: undefined, currentPhase: undefined
            });
            expect(ui.setScene).toHaveBeenLastCalledWith({ kind: 'enemy', id: 'Goblin', label: 'Goblin', sub: 'HP 106/106' });
            expect(ui.addLog).toHaveBeenLastCalledWith('You encountered a Goblin!');
        });

        test('a regular enemy can be fought by name outside its usual locations', () => {
            encounterEnemyByName('Elsewhere Beast');
            expect(state.enemy.name).toBe('Elsewhere Beast');
            expect(state.gameState).toBe('combat');
        });

        test('does not mutate the enemy template', () => {
            encounterEnemyByName('Goblin');
            state.enemy.hp = 1;
            expect(ENEMY_TEMPLATES[0]).toEqual({ name: 'Goblin', hp: 50, attack: 8, defense: 2, locations: ['terra_prime'] });
        });

        test('a boss name scales exactly like encounterBoss', () => {
            encounterBoss();
            const viaRandom = scaledFields(state.enemy);

            encounterEnemyByName('Test Boss');

            expect(scaledFields(state.enemy)).toEqual(viaRandom);
            // level 5 → 1 + 4 * 0.15 = 1.6x, defense unscaled
            expect(scaledFields(state.enemy)).toEqual({
                name: 'Test Boss', hp: 320, maxHp: 320, attack: 32, defense: 5,
                breakMax: 192, breakCurrent: 192, isBoss: true, currentPhase: 0
            });
            expect(ui.setScene).toHaveBeenLastCalledWith({ kind: 'boss', id: 'boss_test', label: 'Test Boss', sub: 'HP 320/320', emoji: '💀' });
            expect(ui.addLog).toHaveBeenLastCalledWith('⚠️ WARNING: YOU HAVE ENCOUNTERED THE AREA BOSS, TEST BOSS!');
        });

        test('boss: true scales a regular enemy as a boss', () => {
            encounterEnemyByName('Goblin', { boss: true });

            expect(scaledFields(state.enemy)).toEqual({
                name: 'Goblin', hp: 80, maxHp: 80, attack: 12, defense: 2,
                breakMax: 48, breakCurrent: 48, isBoss: true, currentPhase: 0
            });
            // Art is keyed by the template's registry, so a regular enemy keeps its enemy portrait
            expect(ui.setScene).toHaveBeenLastCalledWith({ kind: 'enemy', id: 'Goblin', label: 'Goblin', sub: 'HP 80/80' });
        });

        test('an unknown name throws an error naming the enemy and leaves state alone', () => {
            state.gameState = 'exploring';
            const enemyBefore = state.enemy;

            expect(() => encounterEnemyByName('Nonexistent Horror')).toThrow(/Nonexistent Horror/);

            expect(state.enemy).toBe(enemyBefore);
            expect(state.gameState).toBe('exploring');
            expect(ui.showScreen).not.toHaveBeenCalled();
        });

        test.each([
            ['encounterEnemy', () => encounterEnemy()],
            ['encounterBoss', () => encounterBoss()],
            ['encounterEnemyByName', () => encounterEnemyByName('Goblin')],
            ['encounterEnemyByName (boss)', () => encounterEnemyByName('Test Boss')]
        ])('%s resets combat state through the shared setup', (_label, start) => {
            state.gameState = 'exploring';
            state.combatStance = 'Berserker';
            state.targetLockStacks = 3;
            state.emergencyNanitesTriggered = true;
            state.companionCooldown = 2;
            state.companions.vance.talkedSinceLastAction = true;
            state.character.ap = 0;
            state.playerStatusEffects = [{ type: 'poison', damage: 5, duration: 3 }];
            state.enemyStatusEffects = [{ type: 'burning', damage: 8, duration: 3 }];

            start();

            expect(state.gameState).toBe('combat');
            expect(state.combatStance).toBe('Neutral');
            expect(state.targetLockStacks).toBe(0);
            expect(state.emergencyNanitesTriggered).toBe(false);
            expect(state.companionCooldown).toBe(0);
            expect(state.companions.vance.talkedSinceLastAction).toBe(false);
            expect(state.character.ap).toBe(3);
            expect(state.playerStatusEffects).toEqual([]);
            expect(state.enemyStatusEffects).toEqual([]);
            expect(ui.showScreen).toHaveBeenCalledWith('combat');
            expect(ui.setScene).toHaveBeenCalledTimes(1);
        });
    });
});
