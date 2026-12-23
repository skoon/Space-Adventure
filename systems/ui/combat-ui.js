// Tactical combat screen. Presentational only: it renders state.combat and forwards clicks.
// Rules live in the engine; this module reads `enabled`/`reason` from getAvailableActions and nothing more.
import { getAvailableActions, isLiving } from '../combat/actions.js';
import { visibleIntent } from '../combat/intents.js';
import { combatIcons } from '../../data/combat-icons.js';

const LOG_LINES = 8;
const ITEM_PREFIX = 'item:';
const ORDER_PREFIX = 'order:';
const STANCE_PREFIX = 'stance:';
const GROUP_ITEMS = 'items';
const GROUP_ORDERS = 'orders';
// A button's kind sets its color (see [data-kind] in style.css).
const BASIC_ACTIONS = ['attack', 'block', 'dodge'];
const KIND_BY_PREFIX = { [STANCE_PREFIX]: 'stance', [ITEM_PREFIX]: 'item', [ORDER_PREFIX]: 'order', 'env:': 'environment' };
const ITEM_LABEL_KEY = 'combat_item';
// Actions with a translation in data/locales.js; the others show the engine's label.
const ACTION_LABEL_KEYS = { attack: 'combat_attack', block: 'combat_block', dodge: 'combat_dodge' };
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_LAYERS = ['soft', 'fill', 'line'];

let ui = null;
let lastRender = null;
let openGroup = null;
let firedId = null; // the action just used: its button reacts on the next draw
let chargedIds = new Set(); // the specials that had their Momentum on the last draw

export function initCombatUI(options) {
    const required = ['root', 'getStatusIcon', 'tToken', 'localize', 'onAction', 'onTarget', 'onEndTurn', 'onChoice'];
    required.forEach(key => {
        if (!options[key]) throw new Error(`initCombatUI requires ${key}`);
    });
    ui = options;
    lastRender = null;
    openGroup = null;
    firedId = null;
    chargedIds = new Set();
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function bar(className, current, max) {
    const track = el('div', `tc-bar ${className}`);
    const fill = el('div', 'tc-bar-fill');
    fill.style.width = `${max > 0 ? Math.max(0, Math.min(100, (current / max) * 100)) : 0}%`;
    track.append(fill);
    return track;
}

const pips = (className, filled, total, on, off) =>
    el('span', className, on.repeat(Math.min(filled, total)) + off.repeat(Math.max(0, total - filled)));

function statusRow(unit) {
    const row = el('div', 'tc-statuses');
    unit.statuses.forEach(status => row.append(el('span', 'tc-status', ui.getStatusIcon(status.type))));
    return row;
}

// e.g. "Slam 40 (charging: 1)", "Flurry 5×3", "Snipe 17 → Lyra"
function intentText(intent, combat) {
    if (!intent) return '';
    if (intent.hidden) return ui.tToken('combatHiddenIntent');
    const { damage, hits, heal, drain, attackBuff } = intent.preview ?? {};
    const parts = [intent.label];
    if (damage !== undefined) parts.push(hits ? `${damage}×${hits}` : `${damage}`);
    if (heal !== undefined) parts.push(`+${heal}`);
    if (attackBuff !== undefined) parts.push(`(+${attackBuff} ATK)`);
    if (drain !== undefined) parts.push(`(-${drain} ${ui.tToken('combatMomentum')})`);
    if (intent.chargeLeft > 0) parts.push(`(charging: ${intent.chargeLeft})`);
    if (intent.target?.side === 'companion') parts.push(`→ ${combat.companion.name}`);
    return parts.join(' ');
}

function enemyCard(enemy, combat, context) {
    const card = el('div', 'tc-enemy');
    if (combat.player.targetUid === enemy.uid) card.classList.add('tc-target');
    if (enemy.isBoss) card.classList.add('tc-boss');
    card.addEventListener('click', () => ui.onTarget(enemy.uid));
    const name = el('div', 'tc-name', enemy.name);
    if (enemy.isLeader) name.append(' ', el('span', 'tc-leader', ui.tToken('combatLeader')));
    card.append(name);
    card.append(bar('tc-hp', enemy.hp, enemy.maxHp), el('div', 'tc-numbers', `HP ${enemy.hp}/${enemy.maxHp}`));
    card.append(bar('tc-brk', enemy.breakCurrent, enemy.breakMax), el('div', 'tc-numbers', `BRK ${enemy.breakCurrent}/${enemy.breakMax}`));
    card.append(statusRow(enemy));
    card.append(el('div', 'tc-intent', intentText(visibleIntent(enemy, combat, context), combat)));
    return card;
}

function companionCard(companion) {
    const card = el('div', 'tc-companion');
    if (companion.downed) card.classList.add('tc-downed');
    card.append(el('div', 'tc-name', companion.name));
    card.append(bar('tc-hp', companion.hp, companion.maxHp), el('div', 'tc-numbers', `HP ${companion.hp}/${companion.maxHp}`));
    card.append(statusRow(companion));
    card.append(el('div', 'tc-intent', companion.intent ? companion.intent.label : ''));
    return card;
}

function playerPanel(combat) {
    const { player } = combat;
    const panel = el('div', 'tc-player');
    panel.append(el('div', 'tc-name', 'YOU'));
    panel.append(bar('tc-hp', player.hp, player.maxHp), el('div', 'tc-numbers', `HP ${player.hp}/${player.maxHp}`));
    panel.append(el('span', 'tc-label', 'AP '), pips('tc-ap', player.ap, Math.max(player.maxAp, player.ap), '●', '○'));
    panel.append(el('span', 'tc-label', ` ${ui.tToken('combatMomentum').toUpperCase()} `),
        pips('tc-momentum', player.momentum, player.maxMomentum, '◆', '◇'));
    panel.append(el('div', 'tc-stance', `Stance: ${player.stance}`));
    panel.append(statusRow(player));
    return panel;
}

function kindOf(id) {
    if (BASIC_ACTIONS.includes(id)) return id;
    const prefix = Object.keys(KIND_BY_PREFIX).find(p => id.startsWith(p));
    return prefix ? KIND_BY_PREFIX[prefix] : 'special';
}

// The cost in the same symbols as the player's AP and Momentum: lit where the player has it, dim where it is missing.
function costPips({ ap, momentum }, player) {
    if (!ap && !momentum) return el('span', 'tc-cost', ui.tToken('combatFree'));
    const pips = el('span', 'tc-cost');
    const addPips = (count, have, symbol, className) => {
        const row = el('span', 'tc-pips');
        for (let i = 0; i < count; i++) row.append(el('span', `tc-pip ${className}${i < have ? ' tc-lit' : ''}`, symbol));
        pips.append(row);
    };
    addPips(ap, player.ap, '●', 'tc-pip-ap');
    addPips(momentum, player.momentum, '◆', 'tc-pip-momentum');
    pips.setAttribute('role', 'img');
    pips.setAttribute('aria-label', [ap && `${ap} ${ui.tToken('combatAp')}`, momentum && `${momentum} ${ui.tToken('combatMomentum')}`]
        .filter(Boolean).join(', '));
    return pips;
}

function iconArt(key) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.dataset.icon = key;
    ICON_LAYERS.filter(layer => combatIcons[key][layer]).forEach(layer => {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('class', `tc-art-${layer}`);
        path.setAttribute('d', combatIcons[key][layer]);
        svg.append(path);
    });
    return svg;
}

function iconKeyOf(action) {
    if (combatIcons[action.id]) return action.id;
    return action.id.startsWith(ITEM_PREFIX) ? `${ITEM_PREFIX}${action.target === 'ally' ? 'ally' : 'enemy'}` : kindOf(action.id);
}

// Every combat button: its art (or, without any, its emoji), the label and, for actions, the cost.
function iconButton(className, { kind, iconKey, icon, label, cost }, onClick) {
    const button = el('button', className);
    button.type = 'button';
    button.dataset.kind = kind;
    const plate = el('span', 'tc-icon', combatIcons[iconKey] ? undefined : icon);
    if (combatIcons[iconKey]) plate.append(iconArt(iconKey));
    plate.setAttribute('aria-hidden', 'true');
    label.classList.add('tc-btn-label');
    const text = el('span', 'tc-btn-text');
    text.append(label);
    if (cost) text.append(cost);
    button.append(plate, text);
    button.addEventListener('click', onClick);
    return button;
}

// data-i18n lets a language change relabel the text while it is on screen.
function localizedLabel(key) {
    const label = el('span', null, ui.localize(key));
    label.dataset.i18n = key;
    return label;
}

// A special's tile fills as Momentum builds, and flares on the draw that fills it.
function showCharge(button, action, player) {
    const share = Math.min(1, player.momentum / action.momentum);
    button.classList.add('tc-special');
    button.style.setProperty('--tc-charge', `${Math.floor(share * 100)}%`);
    if (share < 1) {
        chargedIds.delete(action.id);
        return;
    }
    if (!chargedIds.has(action.id)) button.classList.add('tc-ignite');
    chargedIds.add(action.id);
}

function actionButton(action, player, locked, onClick) {
    const labelKey = ACTION_LABEL_KEYS[action.id];
    const label = labelKey ? localizedLabel(labelKey) : el('span', null, action.label);
    const look = { kind: kindOf(action.id), iconKey: iconKeyOf(action), icon: action.icon, label, cost: costPips(action, player) };
    const button = iconButton('tc-action', look, onClick);
    button.disabled = locked || !action.enabled;
    if (action.momentum > 0) showCharge(button, action, player);
    if (action.id.startsWith(STANCE_PREFIX)) button.setAttribute('aria-pressed', String(action.id === `${STANCE_PREFIX}${player.stance}`));
    if (action.id === firedId) button.classList.add('tc-fired');
    if (!action.enabled && action.reason) button.title = action.reason;
    return button;
}

function groupToggle(name, look, listed, locked) {
    const button = iconButton('tc-action tc-group', look, () => {
        openGroup = openGroup === name ? null : name;
        rerender();
    });
    button.disabled = locked;
    button.setAttribute('aria-expanded', String(openGroup === name));
    if (openGroup === name) button.classList.add('tc-open');
    if (!listed.some(action => action.enabled)) button.classList.add('tc-idle');
    return button;
}

function actionBar(combat, actions, locked) {
    const section = el('div', 'tc-actions');
    const items = actions.filter(a => a.id.startsWith(ITEM_PREFIX));
    const orders = actions.filter(a => a.id.startsWith(ORDER_PREFIX));
    const plain = actions.filter(a => !items.includes(a) && !orders.includes(a));
    const choose = (action) => () => {
        openGroup = null;
        firedId = action.id;
        ui.onAction(action.id);
    };
    plain.forEach(action => section.append(actionButton(action, combat.player, locked, choose(action))));
    if (items.length) {
        const look = { kind: 'item', iconKey: 'item', icon: ui.tToken('combatItemIcon'), label: localizedLabel(ITEM_LABEL_KEY) };
        section.append(groupToggle(GROUP_ITEMS, look, items, locked));
    }
    if (orders.length) {
        const label = el('span', null, `${ui.tToken('combatOrder')} ${combat.companion.name}`);
        section.append(groupToggle(GROUP_ORDERS, { kind: 'order', iconKey: 'order', icon: ui.tToken('combatOrderIcon'), label }, orders, locked));
    }
    const listed = { [GROUP_ITEMS]: items, [GROUP_ORDERS]: orders }[openGroup];
    if (listed && listed.length) {
        const list = el('div', 'tc-sublist');
        list.dataset.kind = kindOf(listed[0].id);
        listed.forEach(action => list.append(actionButton(action, combat.player, locked, choose(action))));
        section.append(list);
    }
    return section;
}

function endTurnButton(combat) {
    const look = { kind: 'end', iconKey: 'end', icon: ui.tToken('combatEndTurnIcon'), label: el('span', null, ui.tToken('combatEndTurn')) };
    const button = iconButton('tc-end-turn', look, () => ui.onEndTurn());
    button.disabled = combat.phase !== 'player' || Boolean(combat.pendingChoice) || Boolean(combat.outcome);
    if (combat.player.ap === 0) button.classList.add('tc-call');
    return button;
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function choicePanel(combat) {
    const choice = combat.pendingChoice;
    const panel = el('div', 'tc-choice');
    if (choice.kind === 'offer') panel.append(el('p', 'tc-choice-text', choice.text));
    if (choice.kind === 'surrender') {
        const surrendered = combat.enemies.find(e => e.uid === choice.enemyUid);
        if (surrendered) panel.append(el('p', 'tc-choice-text', surrendered.name));
    }
    choice.options.forEach(id => {
        const key = `combatChoice${capitalize(id)}`;
        const look = { kind: id, iconKey: `choice:${id}`, icon: ui.tToken(`${key}Icon`), label: el('span', null, ui.tToken(key)) };
        panel.append(iconButton('tc-choice-option', look, () => ui.onChoice(id)));
    });
    return panel;
}

function logPanel(combat) {
    const list = el('ul', 'tc-log');
    combat.log.slice(-LOG_LINES).forEach(line => list.append(el('li', null, line)));
    return list;
}

function build(combat, context) {
    const locked = combat.phase !== 'player' || Boolean(combat.pendingChoice) || Boolean(combat.outcome);
    const screen = el('div', 'tc-screen');
    screen.append(el('div', 'tc-round', `${ui.tToken('combatRound')} ${combat.round}`));
    if (context.environment) screen.append(el('div', 'tc-environment', context.environment));
    const enemies = el('div', 'tc-enemies');
    combat.enemies.filter(isLiving).forEach(enemy => enemies.append(enemyCard(enemy, combat, context)));
    screen.append(enemies);
    const allies = el('div', 'tc-allies');
    allies.append(playerPanel(combat));
    if (combat.companion) allies.append(companionCard(combat.companion));
    screen.append(allies);
    if (combat.pendingChoice) screen.append(choicePanel(combat));
    const controls = el('div', 'tc-controls');
    controls.append(actionBar(combat, getAvailableActions(combat, context), locked), endTurnButton(combat));
    screen.append(controls, logPanel(combat));
    return screen;
}

function rerender() {
    renderCombat(lastRender.combat, lastRender.context);
}

export function renderCombat(combat, context) {
    if (!ui) throw new Error('initCombatUI must be called before renderCombat');
    lastRender = { combat, context };
    ui.root.replaceChildren(build(combat, context));
    firedId = null;
}
