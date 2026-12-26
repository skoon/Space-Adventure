import { initEquipment, getGearStats, getEffectiveStats } from '../../systems/equipment.js';
import { theme } from '../../data/theme.js';
import { formatEvent } from '../../systems/combat-log.js';
import { DIFFICULTIES } from '../../systems/settings.js';
import {
    initCombatController, startEncounter, startRandomEncounter, startDerelictFight, startAmbush,
    performAction, setTarget, endTurn, chooseOption, resumeFromSave, buildContext
} from '../../systems/combat-controller.js';

jest.mock('../../systems/combat-log.js', () => {
    const actual = jest.requireActual('../../systems/combat-log.js');
    return { formatEvent: jest.fn(actual.formatEvent) };
});

const HIT = { id: 'hit', kind: 'attack', label: 'Hit', multiplier: 1, target: 'player', weight: 1 };
const SLAM = { id: 'slam', kind: 'heavy', label: 'Slam', multiplier: 1.5, chargeRounds: 1, target: 'player', weight: 1 };
const MEND = { id: 'mend', kind: 'support', label: 'Mend', target: 'allyLowestHp', weight: 1, effect: { heal: 0.2 } };
const tpl = (name, over = {}) => ({
    name, hp: 10, attack: 5, defense: 0, drops: ['Scrap Metal'], role: 'striker', pattern: 'sequence', moves: [HIT], ...over
});

const ENEMIES = [
    tpl('Grunt'),
    tpl('Slayer', { attack: 500 }),
    tpl('Pest', { attack: 1, hp: 50 }),
    tpl('Deserter', { hp: 100, surrender: true }),
    tpl('Stalker', { attack: 40, hp: 500, moves: [{ ...HIT, id: 'snipe', target: 'companion' }] }),
    tpl('Brawler', { attack: 100, hp: 500, moves: [{ ...HIT, id: 'smash', target: 'companion' }] }),
    // Shows Hit first, then a heavy Slam, then Hit and Slam again.
    tpl('Windup', { attack: 1, hp: 500, moves: [HIT, SLAM] }),
    tpl('Mender', { attack: 1, hp: 500, role: 'support', moves: [MEND] }),
    tpl('Lurker', { attack: 1, hp: 500, hiddenIntent: true, moves: [SLAM] }),
    tpl('Crusher', { attack: 100, hp: 500, moves: [{ ...HIT, id: 'smash', target: 'companion' }, SLAM] }),
    tpl('Bruiser', { attack: 44, hp: 500 }),
    tpl('Bomb', { onDeath: { damage: 5, target: 'player' } })
];
const BOSSES = [
    { ...tpl('Void Sentinel Alpha', { hp: 10, attack: 5 }), id: 'void_sentinel', phases: [] },
    { ...tpl('Overlord', { hp: 10, attack: 5 }), id: 'overlord', phases: [], cutscene: 'overlord_arrives' }
];
const ITEMS = {
    Medkit: { type: 'consumable', effect: 'heal', value: 30 },
    Grenade: { type: 'consumable', effect: 'damage', value: 5, target: 'enemy' },
    'Scrap Metal': { type: 'material' },
    'Plasma Rifle': { type: 'weapon', damageType: 'Plasma', stats: { attack: 9 } },
    'Iron Armor': { type: 'armor', stats: { defense: 3 } }
};
const COMPANION_RECORD = {
    id: 'bot', name: 'Bot', level: 1,
    combat: { hp: [50, 60, 70], defense: [3, 4, 5], attack: [10, 12, 14], behavior: 'striker', abilities: ['strike', 'precision_shot'] }
};
const CALLOUTS = { saved: 'Thanks for the cover.', heavy: 'Big hit coming!', support: 'Take out their fixer!', downed: 'I am down!' };
const CALLOUT_COMPANION = { ...COMPANION_RECORD, callouts: CALLOUTS };

const ENCOUNTERS = {
    derelict_void_sentinel: { id: 'derelict_void_sentinel', enemies: ['Void Sentinel Alpha'], faction: null },
    ambush_corsairs: { id: 'ambush_corsairs', enemies: ['Grunt', 'Grunt'], faction: 'corsairs' },
    ambush_federation: { id: 'ambush_federation', enemies: ['Grunt'], faction: 'federation' },
    ambush_bounty_hunter: { id: 'ambush_bounty_hunter', enemies: ['Grunt'], faction: 'corsairs' },
    solo: { id: 'solo', enemies: ['Grunt'], faction: null },
    pair: { id: 'pair', enemies: ['Grunt', 'Grunt'], faction: null },
    story_win: {
        id: 'story_win', enemies: ['Grunt'], faction: null, intro: { speaker: 'vance', text: 'Contact!' },
        onWin: { setFlags: { hangar_held: true }, incFlags: { kills: 1 }, reputation: { federation: 5 } }
    },
    story_lose: {
        id: 'story_lose', enemies: ['Slayer'], faction: null,
        onLose: { speaker: 'reaver', text: 'Too slow.', setFlags: { reaver_escaped: true }, reputation: { corsairs: -2 } }
    },
    narrated_lose: { id: 'narrated_lose', enemies: ['Pest', 'Slayer'], faction: null, onLose: { text: 'You crawl away.' } },
    blast_lose: { id: 'blast_lose', enemies: ['Bomb'], faction: null, onLose: { text: 'You crawl away.' } },
    led_lose: {
        id: 'led_lose', enemies: ['Pest', 'Slayer'], leader: { enemy: 1, hp: 1, attack: 1 }, faction: null,
        onLose: { text: 'You crawl away.' }
    },
    plain_lose: { id: 'plain_lose', enemies: ['Slayer'], faction: null },
    spare_then_lose: { id: 'spare_then_lose', enemies: ['Deserter', 'Slayer'], faction: 'corsairs' },
    deserter: { id: 'deserter', enemies: ['Deserter'], faction: 'corsairs' },
    escort: { id: 'escort', enemies: ['Pest'], faction: null },
    saver: { id: 'saver', enemies: ['Stalker'], faction: null },
    killer: { id: 'killer', enemies: ['Brawler'], faction: null },
    offer_win: {
        id: 'offer_win', enemies: ['Void Sentinel Alpha'], faction: null,
        offer: { atPhase: 0, text: 'Join me.', accept: { outcome: 'win' }, decline: {} }
    },
    crane: {
        id: 'crane', enemies: ['Pest'], faction: null,
        environment: [{ id: 'crane', label: 'Drop the crane', ap: 1, roll: { attribute: 'strength', dc: 5 }, effect: { damageAll: 1 } }]
    },
    bruiser: { id: 'bruiser', enemies: ['Bruiser'], faction: null },
    windup: { id: 'windup', enemies: ['Windup'], faction: null },
    windup_pair: { id: 'windup_pair', enemies: ['Windup', 'Windup'], faction: null },
    mender: { id: 'mender', enemies: ['Mender'], faction: null },
    lurker: { id: 'lurker', enemies: ['Lurker'], faction: null },
    crusher: { id: 'crusher', enemies: ['Crusher'], faction: null },
    overlord: { id: 'overlord', enemies: ['Overlord'], faction: null, intro: { speaker: 'Overlord', text: 'Kneel.' } },
    late_boss: { id: 'late_boss', waves: [['Grunt'], ['Overlord']], faction: null },
    bomb: { id: 'bomb', enemies: ['Bomb', 'Pest'], faction: null }
};
const RANDOM_GROUPS = {
    terra_prime: [{ id: 'tp_corsairs', enemies: ['Grunt', 'Grunt'], faction: 'corsairs', weight: 1 }],
    derelict: [{ id: 'derelict_pests', enemies: ['Pest'], faction: null, weight: 1 }],
};

const LOCATIONS = {
    terra_prime: { hazardLevel: 1 },
    inferno: { hazardLevel: 4, environment: 'Solar Radiation' }
};

function makeState() {
    return {
        gameState: 'exploring', currentLocation: 'terra_prime', inventory: ['Medkit', 'Medkit', 'Grenade', 'Scrap Metal'],
        combat: null, derelict: null, stats: {}, worldFlags: {},
        character: {
            role: 'Warrior', level: 1, hp: 60, maxHp: 100, energy: 5, maxEnergy: 50, credits: 200, maxAp: 3,
            equipment: { weapon: 'Plasma Rifle' }, cybernetics: {},
            factions: { federation: 0, corsairs: 0, syndicate: 0 },
            unlockedSkills: [], unlockedSpecializations: [], storyline: { variables: {} }
        }
    };
}

// rng is 0.5 everywhere unless a test queues values. `rngQueue` feeds the next calls; `outcomeQueue` feeds only the
// calls made while a finished fight's outcome is being applied.
function makeRng(getState, rngQueue, outcomeQueue) {
    return () => {
        const { combat } = getState();
        if (combat && combat.outcome && outcomeQueue.length > 0) return outcomeQueue.shift();
        return rngQueue.length > 0 ? rngQueue.shift() : 0.5;
    };
}

function makeDeps(over = {}) {
    const state = over.state || makeState();
    const passives = over.passives || {};
    const skillSet = over.skillSet || [];
    const synergies = (cyb) => [
        cyb.head === 'targeting_matrix' && cyb.arms === 'reflex_boosters' && 'target_lock',
        cyb.torso === 'subdermal_plating' && cyb.nervous === 'synaptic_accelerator' && 'nanite_shielding',
        cyb.head === 'targeting_matrix' && cyb.torso === 'subdermal_plating' && 'cybernetic_overcharge',
        cyb.arms === 'reflex_boosters' && cyb.nervous === 'synaptic_accelerator' && 'neural_overdrive'
    ].filter(Boolean).map(id => ({ id }));
    const rngQueue = [];
    const outcomeQueue = [];
    const deps = {
        state, rngQueue, outcomeQueue,
        data: { enemies: ENEMIES, bosses: BOSSES, items: ITEMS, locations: LOCATIONS },
        encounters: { ENCOUNTERS, RANDOM_GROUPS: JSON.parse(JSON.stringify(RANDOM_GROUPS)) },
        ui: {
            addLog: jest.fn(), showScreen: jest.fn(), updateUI: jest.fn(), setScene: jest.fn(), showDialog: jest.fn(),
            showDialogue: jest.fn(), hideDialogue: jest.fn(), showDialogueRoll: jest.fn(a => a.onComplete()),
            showVictoryMessage: jest.fn(),
            renderCombat: jest.fn()
        },
        equipment: { getGearStats: jest.fn(() => ({ attack: 80, defense: 4 })) },
        skills: {
            hasSkill: jest.fn(id => skillSet.includes(id)),
            getPassiveBonus: jest.fn(name => passives[name] || 0),
            hasSpecialization: jest.fn(() => false)
        },
        cybernetics: {
            getActiveSynergies: jest.fn(() => synergies(state.character.cybernetics || {})),
            getSystemInstability: jest.fn(() => over.instability || 0),
            getModStatsBonus: jest.fn(() => 0)
        },
        companions: {
            getActiveCompanion: jest.fn(() => over.companion || null),
            addTrust: jest.fn(), getCompanionAbilityValue: jest.fn(() => 10), resetCompanionTalkFlags: jest.fn()
        },
        character: { gainXp: jest.fn(), getEffectiveAttribute: jest.fn(() => 10) },
        quests: {
            checkQuestProgress: jest.fn(), resolveEncounterStep: jest.fn(), applyQuestFlagWrites: jest.fn(),
            applyReputation: jest.fn(), triggerChoiceStepIfActive: jest.fn()
        },
        achievements: { checkAchievement: jest.fn(), updateDailyProgress: jest.fn() },
        codex: { unlockEnemyEntry: jest.fn() },
        cutscene: { playCutscene: jest.fn((id, { onComplete }) => onComplete()) },
        eventEmitter: { emit: jest.fn() },
        ship: { getMedbayHealAmount: jest.fn(() => over.medbay || 0), getScannerLevel: jest.fn(() => over.scanner || 0) },
        derelict: { failRun: jest.fn() },
        rarity: { rollRarity: jest.fn(name => name) },
        settings: { getDifficulty: jest.fn(() => ({ enemyHpModifier: 1, enemyDmgModifier: 1 })) },
        theme: { tToken: jest.fn(key => theme[key] || key) },
        rng: makeRng(() => state, rngQueue, outcomeQueue)
    };
    return deps;
}

let deps;
const setup = (over) => {
    deps = makeDeps(over);
    initCombatController(deps);
    return deps;
};
const logged = () => deps.ui.addLog.mock.calls.map(c => c[0]);
const attack = () => performAction({ id: 'attack' });
const emitted = () => deps.eventEmitter.emit.mock.calls.map(c => c[0]);

describe('starting a fight', () => {
    test('startEncounter throws for an unknown id', () => {
        setup();
        expect(() => startEncounter('nope')).toThrow(/Unknown encounter: nope/);
        expect(deps.state.combat).toBeNull();
    });

    test('startEncounter while a fight is active throws and leaves state.combat unchanged', () => {
        setup();
        startEncounter('solo');
        const before = JSON.stringify(deps.state.combat);
        const ref = deps.state.combat;
        expect(() => startEncounter('pair')).toThrow(/already active/);
        expect(deps.state.combat).toBe(ref);
        expect(JSON.stringify(deps.state.combat)).toBe(before);
    });

    test('random and derelict starts also refuse while a fight is active', () => {
        setup();
        startEncounter('solo');
        expect(() => startRandomEncounter()).toThrow(/already active/);
        expect(() => startDerelictFight()).toThrow(/already active/);
        expect(deps.ui.showDialog).not.toHaveBeenCalled();
    });

    test('sets up combat state, screen, scene, companion flags, and shows the intro before the first render', () => {
        setup();
        startEncounter('story_win', { questId: 'q1' });
        const { combat } = deps.state;
        expect(combat.encounterId).toBe('story_win');
        expect(combat.log).toEqual(expect.any(Array));
        expect(combat.questId).toBe('q1');
        expect(deps.state.gameState).toBe('combat');
        expect(deps.ui.showScreen).toHaveBeenCalledWith('combat');
        expect(deps.ui.setScene).toHaveBeenCalledWith(expect.objectContaining({ kind: 'enemy', id: 'Grunt' }));
        expect(deps.companions.resetCompanionTalkFlags).toHaveBeenCalled();
        expect(deps.ui.showDialogue).toHaveBeenCalledWith('vance', 'Contact!');
        const introOrder = deps.ui.showDialogue.mock.invocationCallOrder[0];
        expect(introOrder).toBeLessThan(deps.ui.renderCombat.mock.invocationCallOrder[0]);
    });

    test('a boss fight sets a boss scene keyed by the boss id', () => {
        setup();
        startEncounter('derelict_void_sentinel');
        expect(deps.ui.setScene).toHaveBeenCalledWith(expect.objectContaining({ kind: 'boss', id: 'void_sentinel' }));
    });

    test('startAmbush maps the old travel ids to written encounters, with no situation card', () => {
        setup();
        startAmbush('corsairs');
        expect(deps.state.combat.encounterId).toBe('ambush_corsairs');
        expect(deps.state.combat.ambushed).toBe(false);
        expect(deps.ui.showDialog).not.toHaveBeenCalled();
    });

    test.each([['federation', 'ambush_federation'], ['corsair_bounty_hunter', 'ambush_bounty_hunter']])(
        'startAmbush(%s) -> %s', (id, encounterId) => {
            setup();
            startAmbush(id);
            expect(deps.state.combat.encounterId).toBe(encounterId);
        });

    test('startAmbush throws for an unknown id', () => {
        setup();
        expect(() => startAmbush('aliens')).toThrow(/Unknown ambush: aliens/);
    });

    test('resumeFromSave re-shows the saved fight without logging, and throws when there is none', () => {
        setup();
        expect(() => resumeFromSave()).toThrow(/No fight to resume/);
        startEncounter('solo');
        deps.state.gameState = 'exploring';
        deps.ui.addLog.mockClear();
        deps.ui.showScreen.mockClear();
        deps.ui.renderCombat.mockClear();
        resumeFromSave();
        expect(deps.state.gameState).toBe('combat');
        expect(deps.ui.showScreen).toHaveBeenCalledWith('combat');
        expect(deps.ui.renderCombat).toHaveBeenCalled();
        expect(deps.ui.addLog).not.toHaveBeenCalled();
    });
});

describe('engine calls', () => {
    test('actions append formatted lines to combat.log and addLog, and render', () => {
        setup();
        startEncounter('pair');
        deps.ui.addLog.mockClear();
        deps.ui.renderCombat.mockClear();
        attack();
        const lines = logged();
        expect(lines.some(l => /^You hit Grunt for \d+/.test(l))).toBe(true);
        expect(deps.state.combat.log).toEqual(expect.arrayContaining(lines));
        expect(deps.ui.renderCombat).toHaveBeenCalledTimes(1);
    });

    test('setTarget and endTurn and chooseOption go through the engine', () => {
        setup();
        startEncounter('pair');
        setTarget('e2');
        expect(deps.state.combat.player.targetUid).toBe('e2');
        endTurn();
        expect(deps.state.combat.round).toBe(2);
        expect(() => chooseOption('spare')).toThrow(/No choice is pending/);
    });

    test('performAction without a fight throws', () => {
        setup();
        expect(() => attack()).toThrow(/No active fight/);
    });

    test('items used in a fight are removed from state.inventory, one per use', () => {
        setup();
        startEncounter('pair');
        performAction({ id: 'item:Medkit' });
        expect(deps.state.inventory.filter(i => i === 'Medkit')).toHaveLength(1);
        performAction({ id: 'item:Grenade' });
        expect(deps.state.inventory).not.toContain('Grenade');
        expect(deps.state.inventory).toContain('Scrap Metal');
    });

    test('roll events are shown through showDialogueRoll', () => {
        setup();
        startEncounter('crane');
        performAction({ id: 'env:crane' });
        expect(deps.ui.showDialogueRoll).toHaveBeenCalledWith(expect.objectContaining({
            attribute: 'strength', dc: 5, rollValue: 11, modifier: 5, total: 16, isSuccess: true
        }));
    });

    test('companion downed costs 5 trust; saved gives 2 trust, once', () => {
        setup({ companion: COMPANION_RECORD });
        deps.state.character.hp = 100;
        startEncounter('killer');
        endTurn();
        expect(deps.companions.addTrust).toHaveBeenCalledWith('bot', -5);
        expect(deps.companions.addTrust).toHaveBeenCalledTimes(1);

        deps.state.combat = null;
        deps.companions.addTrust.mockClear();
        startEncounter('saver');
        performAction({ id: 'stance:Vanguard' });
        endTurn();
        endTurn();
        expect(deps.companions.addTrust.mock.calls).toEqual([['bot', 2]]);
        expect(logged().some(l => /turn Stalker's attack away from Bot/.test(l))).toBe(true);
    });
});

describe('companion callouts', () => {
    const said = (text) => `Bot: "${text}"`;
    const count = (line) => logged().filter(l => l === line).length;

    test('saved and downed callouts replace the generic lines; trust changes are unchanged', () => {
        setup({ companion: CALLOUT_COMPANION });
        deps.state.character.hp = 100;
        startEncounter('killer');
        endTurn();
        expect(logged()).toContain(said(CALLOUTS.downed));
        expect(logged()).not.toContain('Bot is down!');
        expect(deps.companions.addTrust.mock.calls).toEqual([['bot', -5]]);

        deps.state.combat = null;
        deps.companions.addTrust.mockClear();
        deps.ui.addLog.mockClear();
        startEncounter('saver');
        performAction({ id: 'stance:Vanguard' });
        endTurn();
        endTurn();
        expect(count(said(CALLOUTS.saved))).toBe(1);
        expect(logged().some(l => /turn Stalker's attack away/.test(l))).toBe(false);
        expect(deps.companions.addTrust.mock.calls).toEqual([['bot', 2]]);
        expect(deps.state.combat.log).toContain(said(CALLOUTS.saved));
    });

    test('the heavy callout is logged the first time an enemy shows a heavy intent, and only once per fight', () => {
        setup({ companion: CALLOUT_COMPANION });
        startEncounter('windup_pair');
        expect(count(said(CALLOUTS.heavy))).toBe(0);
        endTurn();
        expect(deps.state.combat.enemies.every(e => e.intent.kind === 'heavy')).toBe(true);
        expect(count(said(CALLOUTS.heavy))).toBe(1);
        expect(deps.state.combat.log).toContain(said(CALLOUTS.heavy));
        endTurn();
        endTurn();
        endTurn();
        expect(deps.state.combat.enemies[0].intent.kind).toBe('heavy');
        expect(count(said(CALLOUTS.heavy))).toBe(1);
    });

    test('the support callout is logged when a support intent shows, including at the start of a fight', () => {
        setup({ companion: CALLOUT_COMPANION });
        startEncounter('mender');
        expect(count(said(CALLOUTS.support))).toBe(1);
        endTurn();
        endTurn();
        expect(count(said(CALLOUTS.support))).toBe(1);
    });

    test('the once-per-fight state is JSON-safe, survives a mid-fight save and load, and resets for a new fight', () => {
        setup({ companion: CALLOUT_COMPANION });
        startEncounter('windup');
        endTurn();
        expect(count(said(CALLOUTS.heavy))).toBe(1);
        const saved = JSON.stringify(deps.state.combat);
        expect(JSON.parse(saved)).toEqual(deps.state.combat);

        deps.state.combat = JSON.parse(saved);
        resumeFromSave();
        endTurn();
        endTurn();
        endTurn();
        expect(count(said(CALLOUTS.heavy))).toBe(1);

        deps.state.combat = null;
        startEncounter('windup');
        endTurn();
        expect(count(said(CALLOUTS.heavy))).toBe(2);
    });

    test('a hidden intent is not shown, so it makes no callout until the scanner reveals it', () => {
        setup({ companion: CALLOUT_COMPANION });
        startEncounter('lurker');
        endTurn();
        expect(count(said(CALLOUTS.heavy))).toBe(0);

        setup({ companion: CALLOUT_COMPANION, scanner: 2 });
        startEncounter('lurker');
        expect(count(said(CALLOUTS.heavy))).toBe(1);
    });

    test('a downed companion makes no heavy or support callouts', () => {
        setup({ companion: CALLOUT_COMPANION });
        deps.state.character.hp = 100;
        startEncounter('crusher');
        endTurn();
        expect(deps.state.combat.companion.downed).toBe(true);
        expect(deps.state.combat.enemies[0].intent.kind).toBe('heavy');
        expect(count(said(CALLOUTS.heavy))).toBe(0);
    });

    test('a companion without callouts keeps the generic lines and makes no intent callouts', () => {
        setup({ companion: COMPANION_RECORD });
        startEncounter('windup');
        endTurn();
        expect(logged().filter(l => l.startsWith('Bot: "'))).toEqual([]);
    });
});

describe('winning', () => {
    const killAll = () => { attack(); attack(); };

    test('XP, credits, loot and kill progress per defeated; stats; achievement; energy; exploring; nothing auto-explores', () => {
        setup({ passives: { healOnKill: 5 }, medbay: 10 });
        startEncounter('pair');
        killAll();
        const xp = deps.character.gainXp.mock.calls.map(c => c[0]);
        expect(xp).toEqual([8, 8]);
        expect(deps.state.character.credits).toBe(200 + 16);
        expect(deps.rarity.rollRarity).toHaveBeenCalledWith('Scrap Metal', 0);
        expect(deps.state.inventory.filter(i => i === 'Scrap Metal')).toHaveLength(3);
        expect(deps.quests.checkQuestProgress.mock.calls).toEqual([['kill', 'Grunt', 1], ['kill', 'Grunt', 1]]);
        expect(deps.state.stats).toMatchObject({ enemiesDefeated: 2 });
        expect(deps.state.stats.bossesDefeated).toBeUndefined();
        expect(deps.achievements.checkAchievement).toHaveBeenCalledTimes(1);
        expect(deps.achievements.checkAchievement).toHaveBeenCalledWith('combat');
        expect(deps.state.character.energy).toBe(50);
        expect(deps.state.character.hp).toBe(60 + 5 + 10);
        expect(deps.state.gameState).toBe('exploring');
        expect(deps.ui.showScreen).toHaveBeenLastCalledWith('exploring');
        expect(deps.state.combat).toBeNull();
        expect(deps.ui.showVictoryMessage).toHaveBeenCalledTimes(1);
    });

    test('equipment drops roll at 20% through rollRarity', () => {
        setup();
        startEncounter('solo');
        // credits, loot pick, equipment chance (0.1 < 0.2), equipment pick
        deps.outcomeQueue.push(0.5, 0.5, 0.1, 0);
        attack();
        expect(deps.rarity.rollRarity).toHaveBeenCalledWith('Plasma Rifle', 0.05);
        expect(deps.state.inventory).toContain('Plasma Rifle');
    });

    test('no equipment drop when the chance misses', () => {
        setup();
        startEncounter('solo');
        deps.outcomeQueue.push(0.5, 0.5, 0.2);
        attack();
        expect(deps.state.inventory).not.toContain('Plasma Rifle');
    });

    test('a surrendered enemy still pays XP, credits and kill progress', () => {
        setup();
        startEncounter('deserter');
        attack();
        expect(deps.state.combat.pendingChoice).toMatchObject({ kind: 'surrender' });
        chooseOption('spare');
        expect(deps.state.combat).toBeNull();
        expect(deps.character.gainXp).toHaveBeenCalledTimes(1);
        expect(deps.quests.checkQuestProgress).toHaveBeenCalledWith('kill', 'Deserter', 1);
        expect(deps.quests.applyReputation).toHaveBeenCalledWith({ corsairs: 3 });
    });

    test('with a questId: resolveEncounterStep(win) after state.combat is cleared; onWin flags and reputation written', () => {
        setup();
        let seen = 'unset';
        deps.quests.resolveEncounterStep.mockImplementation(() => { seen = deps.state.combat; });
        startEncounter('story_win', { questId: 'q1' });
        attack();
        expect(deps.quests.resolveEncounterStep).toHaveBeenCalledWith('q1', 'win', 'story_win');
        expect(seen).toBeNull();
        expect(deps.quests.applyQuestFlagWrites).toHaveBeenCalledWith({ setFlags: { hangar_held: true }, incFlags: { kills: 1 } });
        expect(deps.quests.applyReputation).toHaveBeenCalledWith({ federation: 5 });
    });

    test('without a questId nothing is resolved', () => {
        setup();
        startEncounter('solo');
        attack();
        expect(deps.quests.resolveEncounterStep).not.toHaveBeenCalled();
    });

    test('credits are floor(rewardXp * (0.8 + rng * 0.4)), with no extra boss multiplier', () => {
        setup();
        startDerelictFight({ boss: true });
        expect(deps.state.combat.enemies[0].rewardXp).toBe(30);
        deps.outcomeQueue.push(0.75);
        attack();
        expect(deps.state.character.credits).toBe(200 + Math.floor(30 * (0.8 + 0.75 * 0.4)));
        expect(deps.state.stats.bossesDefeated).toBe(1);
        expect(deps.rarity.rollRarity.mock.calls.some(c => c[1] === 0.15)).toBe(true);
        expect(deps.rarity.rollRarity.mock.calls.some(c => c[1] === 0.25)).toBe(false);
    });
});

describe('losing', () => {
    const lossContinue = () => {
        const [, , options] = deps.ui.showDialogue.mock.calls.at(-1);
        expect(options.map(o => o.text)).toEqual(['Continue']);
        return options[0].action;
    };

    test('with onLose: dialogue, flags, reputation, HP 50%, credits unchanged; resolveEncounterStep(lose) on Continue', () => {
        setup();
        startEncounter('story_lose', { questId: 'q9' });
        endTurn();
        expect(deps.ui.showDialogue).toHaveBeenCalledWith('reaver', 'Too slow.', expect.any(Array), { enemy: null });
        expect(deps.quests.applyQuestFlagWrites).toHaveBeenCalledWith({ setFlags: { reaver_escaped: true } });
        expect(deps.quests.applyReputation).toHaveBeenCalledWith({ corsairs: -2 });
        expect(deps.state.character.hp).toBe(50);
        expect(deps.state.character.credits).toBe(200);
        expect(deps.state.gameState).toBe('exploring');
        expect(deps.state.combat).toBeNull();
        // The loss text is the story branch: the quest (and any dialog it opens next) waits until it has been read.
        expect(deps.quests.resolveEncounterStep).not.toHaveBeenCalled();

        lossContinue()();

        expect(deps.ui.hideDialogue).toHaveBeenCalledTimes(1);
        expect(deps.quests.resolveEncounterStep).toHaveBeenCalledWith('q9', 'lose', 'story_lose');
        expect(deps.ui.hideDialogue.mock.invocationCallOrder[0])
            .toBeLessThan(deps.quests.resolveEncounterStep.mock.invocationCallOrder[0]);
    });

    describe('a loss nobody speaks for shows the enemy that won', () => {
        const loseTo = (id, defeated = []) => {
            setup();
            startEncounter(id);
            defeated.forEach(i => { deps.state.combat.enemies[i].defeated = true; });
            deps.state.combat.player.hp = 1;
            endTurn();
            return deps.ui.showDialogue.mock.calls.at(-1);
        };

        test('the first enemy still standing', () => {
            expect(loseTo('narrated_lose')).toEqual(['Narrator', 'You crawl away.', expect.any(Array), { enemy: 'Pest' }]);
        });

        test('not one the player already beat', () => {
            expect(loseTo('narrated_lose', [0])[3]).toEqual({ enemy: 'Slayer' });
        });

        test('the leader, while standing', () => {
            expect(loseTo('led_lose')[3]).toEqual({ enemy: 'Slayer' });
        });

        test('the survivor once the leader is beaten', () => {
            expect(loseTo('led_lose', [1])[3]).toEqual({ enemy: 'Pest' });
        });

        test('the enemy whose dying blast killed the player', () => {
            setup();
            startEncounter('blast_lose');
            deps.state.combat.player.hp = 1;
            attack();
            expect(deps.state.combat).toBeNull();
            expect(deps.ui.showDialogue.mock.calls.at(-1)[3]).toEqual({ enemy: 'Bomb' });
        });
    });

    test('with onLose and no questId: Continue only closes the dialogue', () => {
        setup();
        startEncounter('story_lose');
        endTurn();
        lossContinue()();
        expect(deps.ui.hideDialogue).toHaveBeenCalledTimes(1);
        expect(deps.quests.resolveEncounterStep).not.toHaveBeenCalled();
    });

    test('without onLose: HP 50%, minus 10% credits, resolveEncounterStep(setback)', () => {
        setup();
        startEncounter('plain_lose', { questId: 'q9' });
        endTurn();
        expect(deps.state.character.hp).toBe(50);
        expect(deps.state.character.credits).toBe(180);
        expect(deps.ui.showDialogue).not.toHaveBeenCalled();
        expect(deps.quests.resolveEncounterStep).toHaveBeenCalledWith('q9', 'setback', 'plain_lose');
        expect(deps.state.gameState).toBe('exploring');
        expect(deps.ui.showScreen).toHaveBeenLastCalledWith('exploring');
    });

    test('a loss without a questId resolves no step', () => {
        setup();
        startEncounter('plain_lose');
        endTurn();
        expect(deps.quests.resolveEncounterStep).not.toHaveBeenCalled();
        expect(deps.state.combat).toBeNull();
    });
});

describe('combat events', () => {
    test('a normal fight emits combatStart; a boss fight emits bossPhase', () => {
        setup();
        startEncounter('escort');
        expect(emitted()).toEqual(['combatStart']);
        setup();
        startEncounter('derelict_void_sentinel');
        expect(emitted()).toEqual(['bossPhase']);
    });

    test('a boss arriving in a later wave emits bossPhase then', () => {
        setup();
        startEncounter('late_boss');
        expect(emitted()).toEqual(['combatStart']);
        attack();
        expect(deps.state.combat.enemies[0].name).toBe('Overlord');
        expect(emitted()).toContain('bossPhase');
    });

    test('an attack emits playerAttack once; a dodge emits playerDodge and no attack', () => {
        setup();
        startEncounter('escort');
        deps.eventEmitter.emit.mockClear();
        performAction({ id: 'dodge' });
        expect(emitted()).toEqual(['playerDodge']);
        deps.eventEmitter.emit.mockClear();
        deps.state.combat.enemies[0].hp = 500;
        attack();
        expect(emitted()).toEqual(['playerAttack']);
    });

    test('ending the turn emits enemyAttack once, however many enemies strike, landed or evaded', () => {
        setup();
        startEncounter('pair');
        deps.eventEmitter.emit.mockClear();
        endTurn();
        expect(emitted()).toEqual(['enemyAttack']);
        setup();
        startEncounter('escort');
        performAction({ id: 'dodge' });
        deps.eventEmitter.emit.mockClear();
        endTurn();
        expect(emitted()).toEqual(['enemyAttack']);
    });

    test('combatIntense fires once per fight, the first time player HP is below 30%', () => {
        setup();
        startEncounter('bruiser'); // 60 of 100 HP, 40 damage a turn
        deps.eventEmitter.emit.mockClear();
        endTurn();
        expect(deps.state.combat.player.hp).toBe(20);
        expect(emitted()).toEqual(['enemyAttack', 'combatIntense']);
        deps.eventEmitter.emit.mockClear();
        performAction({ id: 'dodge' });
        expect(emitted()).toEqual(['playerDodge']);
    });

    test('a losing blow emits combatEnd, not combatIntense', () => {
        setup();
        startEncounter('plain_lose');
        deps.eventEmitter.emit.mockClear();
        endTurn();
        expect(emitted()).toEqual(['enemyAttack', 'combatEnd']);
    });

    test('winning emits combatEnd before the quest can start another fight', () => {
        setup();
        deps.quests.resolveEncounterStep.mockImplementation(() => startEncounter('escort'));
        startEncounter('solo', { questId: 'q1' });
        deps.eventEmitter.emit.mockClear();
        attack();
        expect(emitted()).toEqual(['playerAttack', 'combatEnd', 'combatStart']);
    });

    test('an enemy that detonates on death emits explosion, which is not an enemy attack', () => {
        setup();
        startEncounter('bomb');
        deps.eventEmitter.emit.mockClear();
        attack();
        expect(emitted()).toEqual(['playerAttack', 'explosion']);
    });

    test('resuming a saved fight emits its music again', () => {
        setup();
        startEncounter('bruiser');
        deps.eventEmitter.emit.mockClear();
        resumeFromSave();
        expect(emitted()).toEqual(['combatStart']);
        endTurn();
        deps.state.combat = JSON.parse(JSON.stringify(deps.state.combat));
        deps.eventEmitter.emit.mockClear();
        resumeFromSave();
        expect(emitted()).toEqual(['combatIntense']);
    });
});

describe('codex, daily challenges and cutscenes', () => {
    test('winning unlocks the codex entry of every defeated enemy', () => {
        setup();
        startEncounter('late_boss');
        attack();
        attack();
        expect(deps.codex.unlockEnemyEntry.mock.calls).toEqual([['Grunt'], ['Overlord']]);
    });

    test('losing unlocks nothing and makes no daily progress', () => {
        setup();
        startEncounter('plain_lose');
        endTurn();
        expect(deps.codex.unlockEnemyEntry).not.toHaveBeenCalled();
        expect(deps.achievements.updateDailyProgress).not.toHaveBeenCalled();
    });

    test('winning counts every defeated enemy, and bosses separately, towards the daily challenges', () => {
        setup();
        startEncounter('pair');
        attack();
        attack();
        expect(deps.achievements.updateDailyProgress.mock.calls).toEqual([['enemiesDefeated', 2]]);
        setup();
        startEncounter('late_boss');
        attack();
        attack();
        expect(deps.achievements.updateDailyProgress.mock.calls).toEqual([['enemiesDefeated', 2], ['bossesDefeated', 1]]);
    });

    test('a boss with a cutscene plays it, and the fight intro waits until it ends', () => {
        setup();
        let finish;
        deps.cutscene.playCutscene.mockImplementation((id, { onComplete }) => { finish = onComplete; });
        startEncounter('overlord');
        expect(deps.cutscene.playCutscene).toHaveBeenCalledWith('overlord_arrives', expect.any(Object));
        expect(deps.ui.showDialogue).not.toHaveBeenCalled();
        finish();
        expect(deps.ui.showDialogue).toHaveBeenCalledWith('Overlord', 'Kneel.');
    });

    test('a fight without a cutscene boss plays none', () => {
        setup();
        startEncounter('derelict_void_sentinel');
        expect(deps.cutscene.playCutscene).not.toHaveBeenCalled();
    });
});

describe('derelict', () => {
    const enterDerelict = () => {
        deps.state.derelict = { active: true, oxygen: 10, maxOxygen: 10, currentLoot: [], bossDefeated: false };
    };

    test('group fights skip the situation card, run in Vacuum, write oxygen back; loot goes to currentLoot', () => {
        setup();
        enterDerelict();
        startDerelictFight();
        expect(deps.ui.showDialog).not.toHaveBeenCalled();
        expect(deps.state.combat.encounterId).toBe('derelict_pests');
        endTurn();
        expect(deps.state.derelict.oxygen).toBe(9);
        attack();
        expect(deps.state.combat).toBeNull();
        expect(deps.state.derelict.currentLoot).toContain('Scrap Metal');
        expect(deps.state.inventory.filter(i => i === 'Scrap Metal')).toHaveLength(1);
        expect(deps.state.gameState).toBe('derelict');
        expect(deps.ui.showScreen).toHaveBeenLastCalledWith('derelict');
    });

    test('a loss inside the derelict calls failRun and nothing else', () => {
        setup();
        enterDerelict();
        deps.encounters.RANDOM_GROUPS.derelict = [{ id: 'derelict_slayer', enemies: ['Slayer'], faction: null, weight: 1 }];
        startDerelictFight();
        endTurn();
        expect(deps.derelict.failRun).toHaveBeenCalledTimes(1);
        expect(deps.state.character.credits).toBe(200);
        expect(deps.state.combat).toBeNull();
    });

    test('the Void Sentinel drops a blueprint and marks the boss defeated', () => {
        setup();
        enterDerelict();
        startDerelictFight({ boss: true });
        expect(deps.state.combat.encounterId).toBe('derelict_void_sentinel');
        attack();
        expect(deps.state.derelict.bossDefeated).toBe(true);
        expect(deps.state.derelict.currentLoot).toContain('Plasma Targeting HUD Recipe');
        expect(deps.state.derelict.currentLoot).not.toContain('Scrap Metal');
    });

    test('a missing derelict group table throws', () => {
        setup();
        delete deps.encounters.RANDOM_GROUPS.derelict;
        expect(() => startDerelictFight()).toThrow(/derelict/);
    });
});

describe('random encounters', () => {
    const optionLabels = () => deps.ui.showDialog.mock.calls[0][2].map(o => o.text);
    const pick = (label) => deps.ui.showDialog.mock.calls[0][2].find(o => o.text === label).action();

    test('shows the situation card with the enemies and the options', () => {
        setup();
        startRandomEncounter();
        const [title, html, , portrait] = deps.ui.showDialog.mock.calls[0];
        expect(title).toEqual(expect.any(String));
        expect(html).toContain('2 x Grunt');
        expect(portrait).toEqual({ enemy: 'Grunt' });
        expect(optionLabels()).toEqual(['Fight', 'Sneak past', 'Talk them down', 'Pay 20 credits']);
        expect(deps.state.combat).toBeNull();
    });

    test('situation labels come from theme tokens; pay appends its cost', () => {
        setup();
        deps.theme.tToken.mockImplementation(key => `T:${key}`);
        startRandomEncounter();
        expect(optionLabels()).toEqual(['T:combatFight', 'T:combatSneak', 'T:combatTalk', 'T:combatPay 20 t:currency']);
    });

    test('a location missing from the table throws', () => {
        setup();
        deps.state.currentLocation = 'deep_space';
        expect(() => startRandomEncounter()).toThrow(/deep_space/);
        expect(deps.ui.showDialog).not.toHaveBeenCalled();
    });

    test('Fight starts the group as a fight, not ambushed', () => {
        setup();
        startRandomEncounter();
        pick('Fight');
        expect(deps.state.combat.encounterId).toBe('tp_corsairs');
        expect(deps.state.combat.ambushed).toBe(false);
        expect(deps.state.combat.faction).toBe('corsairs');
    });

    test('avoiding by paying costs credits and grants 50% of the group XP', () => {
        setup();
        startRandomEncounter();
        pick('Pay 20 credits');
        expect(deps.state.character.credits).toBe(180);
        expect(deps.character.gainXp).toHaveBeenCalledWith(8);
        expect(deps.state.combat).toBeNull();
        expect(deps.rarity.rollRarity).not.toHaveBeenCalled();
    });

    test('a passed sneak roll avoids the fight and shows the roll', () => {
        setup();
        startRandomEncounter();
        pick('Sneak past');
        expect(deps.ui.showDialogueRoll).toHaveBeenCalledWith(expect.objectContaining({ attribute: 'agility', dc: 11 }));
        expect(deps.character.gainXp).toHaveBeenCalledWith(8);
        expect(deps.state.combat).toBeNull();
    });

    test('a failed sneak roll starts the fight ambushed, with the enemies acting first', () => {
        setup();
        startRandomEncounter();
        deps.rngQueue.push(0);
        pick('Sneak past');
        expect(deps.ui.showDialogueRoll).toHaveBeenCalledWith(expect.objectContaining({ rollValue: 1, total: 6, isSuccess: false }));
        expect(deps.character.gainXp).not.toHaveBeenCalled();
        expect(deps.state.combat.ambushed).toBe(true);
        expect(deps.state.combat.round).toBe(2);
        expect(logged().some(l => /Grunt hits you/.test(l))).toBe(true);
    });
});

describe('buildContext', () => {
    test('maps the section 6.7 passives, cybernetics and derived player stats', () => {
        setup({
            passives: { attack: 3, critChance: 0.1, dodgeChance: 0.1, healOnKill: 4, turnRegen: 2, emergencyHeal: 20, energySiphon: 1 },
            skillSet: ['sci_energymatrix', 'rogue_fleeting_shadow']
        });
        Object.assign(deps.state.character, {
            role: 'Rogue', level: 4,
            cybernetics: { head: 'targeting_matrix', torso: 'subdermal_plating', nervous: 'synaptic_accelerator', arms: 'reflex_boosters' },
            unlockedSkills: ['sci_energymatrix', 'rogue_fleeting_shadow'], unlockedSpecializations: ['spec_x']
        });
        const ctx = buildContext();
        expect(ctx.role).toBe('Rogue');
        expect(ctx.level).toBe(4);
        expect(ctx.passives).toMatchObject({
            maxMomentumBonus: 1, startMomentum: 1, energySiphon: true, fleetingShadow: true,
            healOnKill: 4, turnRegen: 2, emergencyHeal: 20
        });
        expect(ctx.player).toMatchObject({
            attack: 83, defense: 4, maxAp: 3, hp: 60, maxHp: 100, damageType: 'Plasma',
            damageReduction: 0.1, critMultiplierBonus: 0.5
        });
        expect(ctx.player.critChance).toBeCloseTo(0.35);
        expect(ctx.player.evasion).toBeCloseTo(0.15);
        expect(ctx.cybernetics).toEqual({
            reflexBoosters: true, targetingMatrix: true, targetLock: true, neuralOverdrive: true,
            naniteShielding: true, overcharge: true
        });
        expect(ctx.skills).toEqual(['sci_energymatrix', 'rogue_fleeting_shadow']);
        expect(ctx.specs).toEqual(['spec_x']);
    });

    test('defense from skills, specializations, crew directives and mods counts in a fight', () => {
        setup();
        const plain = buildContext().player.defense;
        setup({ passives: { defense: 10 } });
        expect(buildContext().player.defense).toBe(plain + 10);
    });

    test('without the cyber gear and skills the plain values apply; evasion is capped at 35%', () => {
        setup({ passives: { dodgeChance: 0.5 } });
        const ctx = buildContext();
        expect(ctx.passives).toMatchObject({ maxMomentumBonus: 0, startMomentum: 0, energySiphon: false, fleetingShadow: false });
        expect(ctx.player).toMatchObject({ damageReduction: 0, critMultiplierBonus: 0, evasion: 0.35 });
        expect(ctx.player.critChance).toBeCloseTo(0.15);
        expect(Object.values(ctx.cybernetics).every(v => v === false)).toBe(true);
    });

    test('inventory counts only heal and damage consumables', () => {
        setup();
        expect(buildContext().inventory).toEqual({ Medkit: 2, Grenade: 1 });
    });

    test('world fields: credits, standing, hazard, environment, scanner, instability, difficulty, data', () => {
        setup({ scanner: 2, instability: 18 });
        deps.state.currentLocation = 'inferno';
        const ctx = buildContext();
        expect(ctx).toMatchObject({
            credits: 200, hazardLevel: 4, environment: 'Solar Radiation', oxygen: null, scannerLevel: 2, instability: 18,
            standing: { federation: 0, corsairs: 0, syndicate: 0 }, difficulty: { enemyHpModifier: 1, enemyDmgModifier: 1 }
        });
        expect(ctx.attributes).toEqual({ strength: 10, agility: 10, intelligence: 10, charisma: 10 });
        expect(ctx.data).toEqual({ enemies: ENEMIES, bosses: BOSSES, items: ITEMS });
    });

    // Ported from the retired tests/verify_difficulty.test.js: the chosen preset reaches the engine as context.difficulty.
    test('difficulty carries the selected Easy or Hard preset enemy modifiers, and nothing else', () => {
        setup();
        deps.settings.getDifficulty.mockReturnValue(DIFFICULTIES.EASY);
        expect(buildContext().difficulty).toEqual({ enemyHpModifier: 0.7, enemyDmgModifier: 0.7 });
        deps.settings.getDifficulty.mockReturnValue(DIFFICULTIES.HARD);
        expect(buildContext().difficulty).toEqual({ enemyHpModifier: 1.3, enemyDmgModifier: 1.3 });
    });

    test('inside the derelict the environment is Vacuum with the oxygen supply', () => {
        setup();
        deps.state.derelict = { active: true, oxygen: 7, maxOxygen: 10, currentLoot: [] };
        expect(buildContext()).toMatchObject({ environment: 'Vacuum', oxygen: 7 });
    });

    test('companion is mapped with its ability value and combat block; absent is null', () => {
        setup({ companion: COMPANION_RECORD });
        expect(buildContext().companion).toEqual({
            id: 'bot', name: 'Bot', level: 1, abilityValue: 10, combat: COMPANION_RECORD.combat
        });
        expect(deps.companions.getCompanionAbilityValue).toHaveBeenCalledWith('bot', 1);
        setup();
        expect(buildContext().companion).toBeNull();
    });
});

describe('fix round 1', () => {
    test('a format failure leaves the previous state intact (nothing half-applied)', () => {
        setup();
        startEncounter('pair');
        const before = deps.state.combat;
        const logBefore = [...before.log];
        const inventoryBefore = [...deps.state.inventory];
        deps.ui.renderCombat.mockClear();
        formatEvent.mockImplementationOnce(() => { throw new Error('boom'); });
        expect(() => performAction({ id: 'item:Medkit' })).toThrow('boom');
        expect(deps.state.combat).toBe(before);
        expect(before.log).toEqual(logBefore);
        expect(deps.state.inventory).toEqual(inventoryBefore);
        expect(deps.ui.renderCombat).not.toHaveBeenCalled();
    });

    test('buildContext ignores stale stance and old status buffs (gear stats only)', () => {
        setup();
        const real = deps.state;
        initEquipment({ state: real, data: { items: ITEMS }, ui: { addLog: jest.fn(), updateUI: jest.fn() } });
        Object.assign(real.character, { attack: 10, defense: 5, equipment: { weapon: 'Plasma Rifle', armor: 'Iron Armor' } });
        real.playerStatusEffects = [];
        real.combatStance = 'Neutral';
        deps.equipment = { getGearStats };
        const clean = buildContext().player;
        real.combatStance = 'Vanguard';
        real.playerStatusEffects = [{ type: 'defenseBoost', value: 7 }, { type: 'attackBoost', value: 9 }];
        const dirty = buildContext().player;
        expect(dirty.defense).toBe(clean.defense);
        expect(dirty.attack).toBe(clean.attack);
        expect(clean).toMatchObject({ attack: 19, defense: 8 });
        // getEffectiveStats keeps the status buffs but no longer applies the old stance modifiers.
        expect(getEffectiveStats()).toMatchObject({ attack: 19 + 9, defense: 8 + 7 });
    });

    test('a loss still writes the flags and reputation from mid-fight surrender choices', () => {
        setup();
        deps.state.character.hp = 100;
        startEncounter('spare_then_lose');
        attack();
        expect(deps.state.combat.pendingChoice).toMatchObject({ kind: 'surrender' });
        chooseOption('spare');
        endTurn();
        expect(deps.state.combat).toBeNull();
        expect(deps.quests.applyReputation).toHaveBeenCalledWith({ corsairs: 3 });
        expect(deps.state.character.hp).toBe(50);
    });
});

describe('write-back of fight state', () => {
    test('a win leaves the character at the fight-ending HP, then healOnKill and medbay add on top', () => {
        setup({ passives: { healOnKill: 5 }, medbay: 10 });
        startEncounter('solo');
        endTurn();
        const endingHp = deps.state.combat.player.hp;
        expect(endingHp).toBeLessThan(60);
        attack();
        expect(deps.state.combat).toBeNull();
        expect(deps.state.character.hp).toBe(endingHp + 5 + 10);
    });

    test('a level-up full heal from gainXp is not overwritten by the fight-ending HP', () => {
        setup();
        deps.character.gainXp.mockImplementation(() => { deps.state.character.hp = deps.state.character.maxHp; });
        startEncounter('solo');
        endTurn();
        expect(deps.state.combat.player.hp).toBeLessThan(60);
        attack();
        expect(deps.state.character.hp).toBe(100);
    });

    test('a win never exceeds max HP after the heals', () => {
        setup({ medbay: 1000 });
        startEncounter('solo');
        endTurn();
        attack();
        expect(deps.state.character.hp).toBe(100);
    });

    test('an accepted offer that ends in a win keeps the fight-ending HP plus heals', () => {
        setup({ medbay: 10 });
        startEncounter('offer_win');
        // The offer opens at once; wound the engine's player so the fight HP differs from the character's.
        deps.state.combat.player.hp = 33;
        expect(deps.state.combat.pendingChoice).toMatchObject({ kind: 'offer' });
        const endingHp = deps.state.combat.player.hp;
        chooseOption('accept');
        expect(deps.state.combat).toBeNull();
        expect(deps.state.character.hp).toBe(endingHp + 10);
    });

    test('a derelict loss hands failRun the real (zero) HP, as the old engine did', () => {
        setup();
        deps.state.derelict = { active: true, oxygen: 10, maxOxygen: 10, currentLoot: [], bossDefeated: false };
        deps.encounters.RANDOM_GROUPS.derelict = [{ id: 'derelict_slayer', enemies: ['Slayer'], faction: null, weight: 1 }];
        let hpAtFailRun = null;
        deps.derelict.failRun.mockImplementation(() => { hpAtFailRun = deps.state.character.hp; });
        startDerelictFight();
        endTurn();
        expect(hpAtFailRun).toBe(0);
    });
});
