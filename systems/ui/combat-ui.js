// Tactical combat screen. Presentational only: it renders state.combat and forwards clicks.
// Rules live in the engine; this module reads `enabled`/`reason` from getAvailableActions and nothing more.
import { getAvailableActions, isLiving } from '../combat/actions.js';
import { visibleIntent } from '../combat/intents.js';

const LOG_LINES = 8;
const ITEM_PREFIX = 'item:';
const ORDER_PREFIX = 'order:';
const GROUP_ITEMS = 'items';
const GROUP_ORDERS = 'orders';
// A button's kind sets its color (see [data-kind] in style.css).
const BASIC_ACTIONS = ['attack', 'block', 'dodge'];
const KIND_BY_PREFIX = { 'stance:': 'stance', [ITEM_PREFIX]: 'item', [ORDER_PREFIX]: 'order', 'env:': 'environment' };
const ITEM_LABEL_KEY = 'combat_item';
// Actions with a translation in data/locales.js; the others show the engine's label.
const ACTION_LABEL_KEYS = { attack: 'combat_attack', block: 'combat_block', dodge: 'combat_dodge' };

let ui = null;
let lastRender = null;
let openGroup = null;

export function initCombatUI(options) {
    const required = ['root', 'getStatusIcon', 'tToken', 'localize', 'onAction', 'onTarget', 'onEndTurn', 'onChoice'];
    required.forEach(key => {
        if (!options[key]) throw new Error(`initCombatUI requires ${key}`);
    });
    ui = options;
    lastRender = null;
    openGroup = null;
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

// The cost in the same symbols as the player's AP and Momentum.
function costPips({ ap, momentum }) {
    if (!ap && !momentum) return el('span', 'tc-cost', ui.tToken('combatFree'));
    const pips = el('span', 'tc-cost', '●'.repeat(ap) + '◆'.repeat(momentum));
    pips.setAttribute('role', 'img');
    pips.setAttribute('aria-label', [ap && `${ap} ${ui.tToken('combatAp')}`, momentum && `${momentum} ${ui.tToken('combatMomentum')}`]
        .filter(Boolean).join(', '));
    return pips;
}

// Every combat button: an icon plate, the label and, for actions, the cost.
function iconButton(className, { kind, icon, label, cost }, onClick) {
    const button = el('button', className);
    button.type = 'button';
    button.dataset.kind = kind;
    const plate = el('span', 'tc-icon', icon);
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

function actionButton(action, locked, onClick) {
    const labelKey = ACTION_LABEL_KEYS[action.id];
    const label = labelKey ? localizedLabel(labelKey) : el('span', null, action.label);
    const button = iconButton('tc-action', { kind: kindOf(action.id), icon: action.icon, label, cost: costPips(action) }, onClick);
    button.disabled = locked || !action.enabled;
    if (!action.enabled && action.reason) button.title = action.reason;
    return button;
}

function groupToggle(name, look, locked) {
    const button = iconButton('tc-action tc-group', look, () => {
        openGroup = openGroup === name ? null : name;
        rerender();
    });
    button.disabled = locked;
    button.setAttribute('aria-expanded', String(openGroup === name));
    if (openGroup === name) button.classList.add('tc-open');
    return button;
}

function actionBar(combat, actions, locked) {
    const section = el('div', 'tc-actions');
    const items = actions.filter(a => a.id.startsWith(ITEM_PREFIX));
    const orders = actions.filter(a => a.id.startsWith(ORDER_PREFIX));
    const plain = actions.filter(a => !items.includes(a) && !orders.includes(a));
    const choose = (action) => () => {
        openGroup = null;
        ui.onAction(action.id);
    };
    plain.forEach(action => section.append(actionButton(action, locked, choose(action))));
    if (items.length) {
        const look = { kind: 'item', icon: ui.tToken('combatItemIcon'), label: localizedLabel(ITEM_LABEL_KEY) };
        section.append(groupToggle(GROUP_ITEMS, look, locked));
    }
    if (orders.length) {
        const label = el('span', null, `${ui.tToken('combatOrder')} ${combat.companion.name}`);
        section.append(groupToggle(GROUP_ORDERS, { kind: 'order', icon: ui.tToken('combatOrderIcon'), label }, locked));
    }
    const listed = { [GROUP_ITEMS]: items, [GROUP_ORDERS]: orders }[openGroup];
    if (listed && listed.length) {
        const list = el('div', 'tc-sublist');
        list.dataset.kind = kindOf(listed[0].id);
        listed.forEach(action => list.append(actionButton(action, locked, choose(action))));
        section.append(list);
    }
    return section;
}

function endTurnButton(combat) {
    const look = { kind: 'end', icon: ui.tToken('combatEndTurnIcon'), label: el('span', null, ui.tToken('combatEndTurn')) };
    const button = iconButton('tc-end-turn', look, () => ui.onEndTurn());
    button.disabled = combat.phase !== 'player' || Boolean(combat.pendingChoice) || Boolean(combat.outcome);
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
        const look = { kind: id, icon: ui.tToken(`${key}Icon`), label: el('span', null, ui.tToken(key)) };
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
}
