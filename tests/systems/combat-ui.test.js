import { initCombatUI, renderCombat } from '../../systems/ui/combat-ui.js';
import { getAvailableActions, ROLE_STANCES } from '../../systems/combat/actions.js';
import { SURRENDER_OPTIONS, OFFER_OPTIONS } from '../../systems/combat/story.js';
import { theme } from '../../data/theme.js';
import { combatIcons } from '../../data/combat-icons.js';
import { COMBAT_ACTIONS } from '../../data/class-kits.js';
import { ENCOUNTERS } from '../../data/encounters.js';
import * as companionData from '../../data/companions.js';
import { localize, setLocale, applyLocaleToDOM } from '../../systems/theme-engine.js';

jest.mock('../../systems/combat/actions.js', () => ({
    ...jest.requireActual('../../systems/combat/actions.js'),
    getAvailableActions: jest.fn()
}));

const ACTIONS = [
    { id: 'attack', label: 'Attack', icon: '⚔️', ap: 1, momentum: 0, enabled: true, reason: null },
    { id: 'block', label: 'Block', icon: '🛡️', ap: 1, momentum: 0, enabled: true, reason: null },
    { id: 'power_strike', label: 'Power Strike', icon: '💥', ap: 2, momentum: 3, enabled: false, reason: 'Needs 3 Momentum' },
    { id: 'item:Medkit', label: 'Medkit', icon: '💊', ap: 1, momentum: 0, target: 'ally', enabled: true, reason: null },
    { id: 'item:Grenade', label: 'Grenade', icon: '💣', ap: 1, momentum: 0, target: 'enemy', enabled: false, reason: 'Not enough AP' },
    { id: 'order:heal', label: 'Heal', icon: '🤝', ap: 1, momentum: 0, enabled: true, reason: null }
];

// Attack 20 against the Vanguard stance's 5 defense: Slam hits for 40.
const SLAM = { id: 'slam', kind: 'heavy', label: 'Slam', multiplier: 2.25, chargeRounds: 1, target: 'player' };
const intentOf = (move, over = {}) => ({ moveId: move.id, kind: move.kind, target: { side: 'player' }, label: move.label, ...over });
const enemy = (uid, over = {}) => ({
    uid, name: `Enemy ${uid}`, hp: 30, maxHp: 40, attack: 20, breakCurrent: 10, breakMax: 20, statuses: [],
    moves: [SLAM], intent: intentOf(SLAM, { chargeLeft: 0 }),
    isBoss: false, defeated: false, surrendered: false, ...over
});

const makeCombat = (over = {}) => ({
    round: 2, phase: 'player', outcome: null, pendingChoice: null, log: [],
    enemies: [enemy('e1'), enemy('e2', { hiddenIntent: true })],
    player: { hp: 80, maxHp: 120, ap: 2, maxAp: 3, momentum: 3, maxMomentum: 5, stance: 'Vanguard', statuses: [], targetUid: 'e1' },
    companion: { name: 'Lyra', hp: 40, maxHp: 60, defense: 3, downed: false, statuses: [],
        intent: { moveId: 'heal', kind: 'heal', target: { side: 'player' }, label: 'Heal you +30', preview: { heal: 30 } } },
    ...over
});
const context = (over = {}) => ({ role: 'Warrior', scannerLevel: 0, environment: null, player: { defense: 0 }, data: { bosses: [] }, ...over });

let root;
let handlers;
beforeEach(() => {
    document.body.innerHTML = '<div id="root"></div>';
    root = document.getElementById('root');
    handlers = { onAction: jest.fn(), onTarget: jest.fn(), onEndTurn: jest.fn(), onChoice: jest.fn() };
    getAvailableActions.mockReturnValue(ACTIONS);
    initCombatUI({
        root, getStatusIcon: jest.fn(type => `[${type}]`), tToken: key => theme[key] || key, localize, ...handlers
    });
});

const buttons = () => [...root.querySelectorAll('button')];
const button = (text) => buttons().find(b => b.textContent.includes(text));
const cards = () => [...root.querySelectorAll('.tc-enemy')];
const labelOf = (b) => b.querySelector('.tc-btn-label').textContent;
const costOf = (b) => b.querySelector('.tc-cost').textContent;

describe('combat ui', () => {
    test('renders one card per living enemy with HP, BRK and intent text; ??? for hidden', () => {
        const combat = makeCombat({ enemies: [enemy('e1'), enemy('e2', { hiddenIntent: true }), enemy('e3', { defeated: true }),
            enemy('e4', { surrendered: true })] });
        renderCombat(combat, context());
        expect(cards()).toHaveLength(2);
        expect(cards()[0].textContent).toContain('Enemy e1');
        expect(cards()[0].textContent).toContain('30/40');
        expect(cards()[0].textContent).toContain('BRK');
        expect(cards()[0].textContent).toContain('Slam 40');
        expect(cards()[1].textContent).toContain('???');
        expect(cards()[1].textContent).not.toContain('Slam 40');
    });

    test('only the leader card carries the leader tag', () => {
        renderCombat(makeCombat({ enemies: [enemy('e1', { isLeader: false }), enemy('e2', { isLeader: true }), enemy('e3')] }), context());
        expect(cards().map(c => c.querySelector('.tc-leader')?.textContent)).toEqual([undefined, theme.combatLeader, undefined]);
        expect(theme.combatLeader).toBe('Leader');
    });

    describe('what an enemy is about to do', () => {
        const shown = (move, over = {}, combatOver = {}) => {
            const acting = enemy('e1', { moves: [move], intent: intentOf(move, over) });
            renderCombat(makeCombat({ enemies: [acting], ...combatOver }), context());
            return root.querySelector('.tc-enemy .tc-intent').textContent;
        };

        test('a multi-hit move shows damage per hit and the number of hits', () => {
            expect(shown({ id: 'f', kind: 'multi', label: 'Flurry', hits: 3, multiplier: 0.5, target: 'player' })).toBe('Flurry 5×3');
        });

        test('a charging move shows the rounds left, and no countdown once it is ready', () => {
            expect(shown(SLAM, { chargeLeft: 1 })).toBe('Slam 40 (charging: 1)');
            expect(shown(SLAM, { chargeLeft: 0 })).toBe('Slam 40');
        });

        test('an attack on the companion names the companion', () => {
            const snipe = { id: 's', kind: 'attack', label: 'Snipe', multiplier: 1, target: 'companion' };
            expect(shown(snipe, { target: { side: 'companion' } })).toBe('Snipe 17 → Lyra');
        });

        test('a power-up shows how much attack it adds', () => {
            const rage = { id: 'r', kind: 'attack', label: 'Rage', multiplier: 1, target: 'player', effect: { attackBuff: 6 } };
            expect(shown(rage)).toBe('Rage 21 (+6 ATK)');
        });

        test('a repair shows how much it heals', () => {
            const repair = { id: 'p', kind: 'support', label: 'Repair', target: 'allyLowestHp', effect: { heal: 0.2 } };
            expect(shown(repair, { target: { side: 'enemy', uid: 'e1' } })).toBe('Repair +8');
        });

        test('a drain shows the Momentum it takes', () => {
            const jam = { id: 'j', kind: 'debuff', label: 'Jam', target: 'player', effect: { momentumDrain: 2 } };
            expect(shown(jam)).toBe(`Jam (-2 ${theme.combatMomentum})`);
        });

        test('a move with nothing to measure shows only its name', () => {
            expect(shown({ id: 'g', kind: 'guard', label: 'Brace', target: 'self' }, { target: { side: 'enemy', uid: 'e1' } })).toBe('Brace');
        });

        test('a stunned enemy shows only that it is stunned', () => {
            renderCombat(makeCombat({ enemies: [enemy('e1', { intent: { kind: 'stunned', label: 'Stunned' } })] }), context());
            expect(root.querySelector('.tc-enemy .tc-intent').textContent).toBe('Stunned');
        });
    });

    test('status icons come from the injected getStatusIcon', () => {
        const combat = makeCombat({ enemies: [enemy('e1', { statuses: [{ type: 'burn' }] })] });
        renderCombat(combat, context());
        expect(cards()[0].textContent).toContain('[burn]');
    });

    test('clicking an enemy card calls onTarget(uid); target card has .tc-target', () => {
        renderCombat(makeCombat(), context());
        expect(cards()[0].classList.contains('tc-target')).toBe(true);
        expect(cards()[1].classList.contains('tc-target')).toBe(false);
        cards()[1].click();
        expect(handlers.onTarget).toHaveBeenCalledWith('e2');
    });

    describe('language', () => {
        afterEach(() => setLocale('en'));

        test('Attack, Block, Dodge and Item are drawn in the active language, with their cost', () => {
            getAvailableActions.mockReturnValue([...ACTIONS, { id: 'dodge', label: 'Dodge', icon: '💨', ap: 1, momentum: 0, enabled: true, reason: null }]);
            setLocale('es');
            renderCombat(makeCombat(), context());
            expect(buttons().map(labelOf)).toEqual(expect.arrayContaining(['Atacar', 'Bloquear', 'Esquivar', 'Objeto']));
            expect(costOf(button('Atacar'))).toBe('●');
            expect(costOf(button('Power Strike'))).toBe('●●◆◆◆'); // no translation exists for kit actions
        });

        test('switching language mid-fight relabels the buttons already on screen and keeps their cost', () => {
            renderCombat(makeCombat(), context());
            const attack = button('Attack');
            setLocale('es');
            applyLocaleToDOM();
            expect(attack.textContent).toBe('Atacar●');
            setLocale('en');
            applyLocaleToDOM();
            expect(attack.textContent).toBe('Attack●');
        });
    });

    describe('button graphics', () => {
        const look = (b) => [b.dataset.kind, b.querySelector('.tc-icon svg').dataset.icon];
        const action = (id, label, icon, over = {}) => ({ id, label, icon, ap: 1, momentum: 0, enabled: true, reason: null, ...over });

        test('every action shows its own art and is marked with its kind, which sets its color', () => {
            getAvailableActions.mockReturnValue([...ACTIONS, action('dodge', 'Dodge', '💨'),
                action('stance:Vanguard', 'Vanguard', '🔄'), action('env:drop_crane', 'Drop the crane', '🌐'), action('env:new', 'Something new', '🌐')]);
            renderCombat(makeCombat(), context());
            expect(look(button('Attack'))).toEqual(['attack', 'attack']);
            expect(look(button('Block'))).toEqual(['block', 'block']);
            expect(look(button('Dodge'))).toEqual(['dodge', 'dodge']);
            expect(look(button('Power Strike'))).toEqual(['special', 'power_strike']);
            expect(look(button('Vanguard'))).toEqual(['stance', 'stance:Vanguard']);
            expect(look(button('Drop the crane'))).toEqual(['environment', 'env:drop_crane']);
            expect(look(button('Something new'))).toEqual(['environment', 'environment']);
        });

        test('an action without art shows its emoji', () => {
            getAvailableActions.mockReturnValue([action('new_special', 'New Special', '🌟')]);
            renderCombat(makeCombat(), context());
            expect(button('New Special').querySelector('.tc-icon').textContent).toBe('🌟');
        });

        test('every move in the game has its own art, drawn in known layers', () => {
            const orders = Object.values(companionData).flatMap(group => Object.values(group ?? {}))
                .flatMap(companion => companion?.combat?.abilities ?? []);
            const environment = Object.values(ENCOUNTERS).flatMap(e => e.environment ?? []);
            expect(orders.length).toBeGreaterThan(0);
            expect(environment.length).toBeGreaterThan(0);
            const ids = ['attack', 'block', 'dodge', 'item', 'item:ally', 'item:enemy', 'order', 'environment', 'end',
                ...Object.keys(COMBAT_ACTIONS), ...Object.values(ROLE_STANCES).flat().map(name => `stance:${name}`),
                ...orders.map(id => `order:${id}`), ...environment.map(def => `env:${def.id}`),
                ...[...SURRENDER_OPTIONS, ...OFFER_OPTIONS].map(id => `choice:${id}`)];
            expect(ids.filter(id => !combatIcons[id])).toEqual([]);
            Object.entries(combatIcons).forEach(([id, layers]) => {
                expect([id, Object.keys(layers).filter(layer => !['soft', 'fill', 'line'].includes(layer))]).toEqual([id, []]);
                Object.values(layers).forEach(d => expect(d).toMatch(/^M[\d\sMLHVCSQTAZmlhvcsqtaz.,-]+$/));
            });
        });

        test('Item, Order and End Turn have icons too, and an open list keeps the color of its button', () => {
            renderCombat(makeCombat(), context());
            expect(look(button('Item'))).toEqual(['item', 'item']);
            expect(look(button(theme.combatOrder))).toEqual(['order', 'order']);
            expect(look(button(theme.combatEndTurn))).toEqual(['end', 'end']);
            expect(button('Item').getAttribute('aria-expanded')).toBe('false');
            button('Item').click();
            expect(button('Item').getAttribute('aria-expanded')).toBe('true');
            expect(root.querySelector('.tc-sublist').dataset.kind).toBe('item');
            expect(look(button('Medkit'))).toEqual(['item', 'item:ally']);
            expect(look(button('Grenade'))).toEqual(['item', 'item:enemy']);
        });

        test('the cost lights what you have and dims what you lack', () => {
            const lit = (b) => [...b.querySelectorAll('.tc-pip')].map(pip => pip.textContent + (pip.classList.contains('tc-lit') ? '+' : '-')).join('');
            const { player } = makeCombat();
            renderCombat(makeCombat({ player: { ...player, ap: 1, momentum: 2 } }), context());
            expect(lit(button('Power Strike'))).toBe('●+●-◆+◆+◆-');
            expect(lit(button('Attack'))).toBe('●+');
        });

        describe('a special charges with Momentum', () => {
            const strike = (enabled) => action('power_strike', 'Power Strike', '💪', { ap: 2, momentum: 3, enabled });
            const show = (momentum, ap = 3) => {
                getAvailableActions.mockReturnValue([action('attack', 'Attack', '⚔️'), strike(momentum >= 3 && ap >= 2)]);
                renderCombat(makeCombat({ player: { ...makeCombat().player, ap, momentum } }), context());
                return button('Power Strike');
            };
            const charge = (b) => b.style.getPropertyValue('--tc-charge');

            test('the tile fills in step with it, and never past full', () => {
                expect(charge(show(0))).toBe('0%');
                expect(charge(show(1))).toBe('33%');
                expect(charge(show(3))).toBe('100%');
                expect(charge(show(5))).toBe('100%');
                expect(charge(button('Attack'))).toBe('');
            });

            test('it flares once, on the action that fills it', () => {
                expect(show(2).classList.contains('tc-ignite')).toBe(false);
                expect(show(3).classList.contains('tc-ignite')).toBe(true);
                expect(show(3).classList.contains('tc-ignite')).toBe(false);
                show(0);
                expect(show(4).classList.contains('tc-ignite')).toBe(true);
            });
        });

        test('the button you just used reacts, once', () => {
            handlers.onAction.mockImplementation(() => renderCombat(makeCombat(), context()));
            renderCombat(makeCombat(), context());
            button('Attack').click();
            expect(button('Attack').classList.contains('tc-fired')).toBe(true);
            expect(button('Block').classList.contains('tc-fired')).toBe(false);
            renderCombat(makeCombat(), context());
            expect(button('Attack').classList.contains('tc-fired')).toBe(false);
        });

        test('the stance you are in is marked', () => {
            getAvailableActions.mockReturnValue([action('stance:Vanguard', 'Vanguard', '🔄'), action('stance:Berserker', 'Berserker', '🔄'), action('attack', 'Attack', '⚔️')]);
            renderCombat(makeCombat(), context());
            expect(['Vanguard', 'Berserker', 'Attack'].map(name => button(name).getAttribute('aria-pressed'))).toEqual(['true', 'false', null]);
        });

        test('Item and Order dim when nothing in their list can be used, and still open', () => {
            renderCombat(makeCombat(), context());
            expect(button('Item').classList.contains('tc-idle')).toBe(false);
            getAvailableActions.mockReturnValue(ACTIONS.map(a => ({ ...a, enabled: false, reason: 'Not enough AP' })));
            renderCombat(makeCombat(), context());
            expect(button('Item').classList.contains('tc-idle')).toBe(true);
            expect(button(theme.combatOrder).classList.contains('tc-idle')).toBe(true);
            button('Item').click();
            expect(button('Medkit').title).toBe('Not enough AP');
        });

        test('End Turn calls for attention only when your AP is spent', () => {
            const end = (ap) => {
                renderCombat(makeCombat({ player: { ...makeCombat().player, ap } }), context());
                return button(theme.combatEndTurn).classList.contains('tc-call');
            };
            expect([end(2), end(0)]).toEqual([false, true]);
        });

        test('the cost uses the AP and Momentum symbols, and is spelled out for screen readers', () => {
            renderCombat(makeCombat(), context());
            const cost = button('Power Strike').querySelector('.tc-cost');
            expect(cost.textContent).toBe('●●◆◆◆');
            expect(cost.getAttribute('aria-label')).toBe(`2 AP, 3 ${theme.combatMomentum}`);
            expect(button('Attack').querySelector('.tc-cost').getAttribute('aria-label')).toBe('1 AP');
            expect(button('Attack').querySelector('.tc-icon').getAttribute('aria-hidden')).toBe('true');
        });

        test('an action that costs nothing says so', () => {
            getAvailableActions.mockReturnValue([action('stance:Shadow', 'Shadow', '🔄', { ap: 0 })]);
            renderCombat(makeCombat(), context());
            expect(costOf(button('Shadow'))).toBe(theme.combatFree);
        });

        test('each choice in a surrender or an offer has its own icon and kind', () => {
            const choices = () => [...root.querySelectorAll('.tc-choice-option')].map(look);
            renderCombat(makeCombat({ pendingChoice: { kind: 'surrender', enemyUid: 'e1', options: SURRENDER_OPTIONS } }), context());
            expect(choices()).toEqual([['spare', 'choice:spare'], ['execute', 'choice:execute'], ['interrogate', 'choice:interrogate']]);
            renderCombat(makeCombat({ pendingChoice: { kind: 'offer', text: 'Deal?', options: OFFER_OPTIONS } }), context());
            expect(choices()).toEqual([['accept', 'choice:accept'], ['decline', 'choice:decline']]);
        });

        test('the theme names every icon and word the buttons use', () => {
            const keys = ['combatFree', 'combatAp', 'combatItemIcon', 'combatOrderIcon', 'combatEndTurnIcon', 'combatChoiceSpareIcon',
                'combatChoiceExecuteIcon', 'combatChoiceInterrogateIcon', 'combatChoiceAcceptIcon', 'combatChoiceDeclineIcon'];
            expect(keys.filter(key => typeof theme[key] !== 'string' || theme[key].trim() === '')).toEqual([]);
        });
    });

    test('actions call onAction with the action; disabled ones carry the reason as title and do nothing', () => {
        renderCombat(makeCombat(), context());
        button('Attack').click();
        expect(handlers.onAction).toHaveBeenCalledWith('attack');
        const locked = button('Power Strike');
        expect(locked.disabled).toBe(true);
        expect(locked.title).toBe('Needs 3 Momentum');
        locked.click();
        expect(handlers.onAction).toHaveBeenCalledTimes(1);
    });

    test('Items and Order open inline lists with their own entries and reasons', () => {
        renderCombat(makeCombat(), context());
        expect(button('Medkit')).toBeUndefined();
        button('Item').click();
        expect(button('Grenade').title).toBe('Not enough AP');
        button('Medkit').click();
        expect(handlers.onAction).toHaveBeenCalledWith('item:Medkit');

        button(`${theme.combatOrder} Lyra`).click();
        expect(button('Heal')).toBeDefined();
        button('Heal').click();
        expect(handlers.onAction).toHaveBeenCalledWith('order:heal');
    });

    test('End Turn is enabled with leftover AP and with no affordable action', () => {
        renderCombat(makeCombat(), context());
        expect(button(theme.combatEndTurn).disabled).toBe(false);
        getAvailableActions.mockReturnValue(ACTIONS.map(a => ({ ...a, enabled: false, reason: 'Not enough AP' })));
        const combat = makeCombat();
        combat.player.ap = 0;
        renderCombat(combat, context());
        expect(button(theme.combatEndTurn).disabled).toBe(false);
        button(theme.combatEndTurn).click();
        expect(handlers.onEndTurn).toHaveBeenCalledTimes(1);
    });

    test('End Turn is disabled outside the player phase', () => {
        renderCombat(makeCombat({ phase: 'enemy' }), context());
        expect(button(theme.combatEndTurn).disabled).toBe(true);
    });

    test('pendingChoice shows the choice panel and disables every action', () => {
        const pendingChoice = { kind: 'surrender', enemyUid: 'e1', options: ['spare', 'execute'] };
        renderCombat(makeCombat({ pendingChoice }), context());
        const panel = root.querySelector('.tc-choice');
        expect(panel).not.toBeNull();
        expect(panel.querySelectorAll('button')).toHaveLength(2);
        panel.querySelector('button').click();
        expect(handlers.onChoice).toHaveBeenCalledWith('spare');
        const bar = [...root.querySelectorAll('.tc-actions button')];
        expect(bar.length).toBeGreaterThan(0);
        expect(bar.every(b => b.disabled)).toBe(true);
        expect(button(theme.combatEndTurn).disabled).toBe(true);
    });

    test('an offer choice shows its text', () => {
        const pendingChoice = { kind: 'offer', text: 'Join us, or die.', options: ['accept', 'decline'] };
        renderCombat(makeCombat({ pendingChoice }), context());
        expect(root.querySelector('.tc-choice').textContent).toContain('Join us, or die.');
    });

    test('choice buttons are labelled with the combatChoice theme token for each option', () => {
        initCombatUI({ root, getStatusIcon: jest.fn(), tToken: key => `T:${key}`, localize, ...handlers });
        const labels = () => [...root.querySelectorAll('.tc-choice-option')].map(labelOf);
        renderCombat(makeCombat({ pendingChoice: { kind: 'surrender', enemyUid: 'e1', options: SURRENDER_OPTIONS } }), context());
        expect(labels()).toEqual(['T:combatChoiceSpare', 'T:combatChoiceExecute', 'T:combatChoiceInterrogate']);
        renderCombat(makeCombat({ pendingChoice: { kind: 'offer', text: 'Deal?', options: OFFER_OPTIONS } }), context());
        expect(labels()).toEqual(['T:combatChoiceAccept', 'T:combatChoiceDecline']);
    });

    test('every surrender and offer option has its combatChoice token in the theme', () => {
        expect(SURRENDER_OPTIONS).toEqual(['spare', 'execute', 'interrogate']);
        expect(OFFER_OPTIONS).toEqual(['accept', 'decline']);
        const missing = [...SURRENDER_OPTIONS, ...OFFER_OPTIONS]
            .map(id => `combatChoice${id.charAt(0).toUpperCase()}${id.slice(1)}`)
            .filter(key => typeof theme[key] !== 'string' || theme[key].trim() === '');
        expect(missing).toEqual([]);
    });

    test('Momentum and AP pips match state', () => {
        renderCombat(makeCombat(), context());
        expect(root.querySelector('.tc-ap').textContent).toBe('●●○');
        expect(root.querySelector('.tc-momentum').textContent).toBe('◆◆◆◇◇');
        expect(root.querySelector('.tc-player').textContent).toContain('80/120');
        expect(root.querySelector('.tc-player').textContent).toContain('Vanguard');
    });

    test('companion card shows intent and downed state', () => {
        renderCombat(makeCombat(), context());
        const card = root.querySelector('.tc-companion');
        expect(card.textContent).toContain('Lyra');
        expect(card.textContent).toContain('Heal you +30');
        expect(card.classList.contains('tc-downed')).toBe(false);
        const combat = makeCombat();
        combat.companion = { ...combat.companion, hp: 0, downed: true, intent: null };
        renderCombat(combat, context());
        expect(root.querySelector('.tc-companion').classList.contains('tc-downed')).toBe(true);
    });

    test('no companion card without a companion', () => {
        getAvailableActions.mockReturnValue(ACTIONS.filter(a => !a.id.startsWith('order:')));
        renderCombat(makeCombat({ companion: null }), context());
        expect(root.querySelector('.tc-companion')).toBeNull();
        expect(button(`${theme.combatOrder}`)).toBeUndefined();
    });

    test('log shows the last 8 lines', () => {
        const log = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
        renderCombat(makeCombat({ log }), context());
        const lines = [...root.querySelectorAll('.tc-log li')].map(li => li.textContent);
        expect(lines).toEqual(log.slice(4));
    });

    test('round header and environment banner', () => {
        renderCombat(makeCombat(), context({ environment: 'High Gravity' }));
        expect(root.querySelector('.tc-round').textContent).toContain('2');
        expect(root.querySelector('.tc-environment').textContent).toContain('High Gravity');
        renderCombat(makeCombat(), context());
        expect(root.querySelector('.tc-environment')).toBeNull();
    });

    test('story text is rendered as text, never as markup', () => {
        const combat = makeCombat({ log: ['<img src=x onerror=alert(1)>'] });
        renderCombat(combat, context());
        expect(root.querySelector('.tc-log img')).toBeNull();
        expect(root.querySelector('.tc-log').textContent).toContain('<img');
    });

    test('an ended fight renders its final state with every control disabled', () => {
        const combat = makeCombat({ outcome: { result: 'win' }, phase: 'ended', enemies: [enemy('e1', { defeated: true })] });
        expect(() => renderCombat(combat, context())).not.toThrow();
        expect(cards()).toHaveLength(0);
        expect(buttons().every(b => b.disabled)).toBe(true);
    });

    test('renderCombat before initCombatUI fails loudly', () => {
        jest.resetModules();
        const fresh = require('../../systems/ui/combat-ui.js');
        expect(() => fresh.renderCombat(makeCombat(), context())).toThrow(/initCombatUI/);
    });
});
