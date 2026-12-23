// Turns engine events into log lines. Pure text: no DOM, no state.
// Wording is genre-neutral; mapping it onto theme tokens is a later task.

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const humanize = (camel) => camel.replace(/([A-Z])/g, ' $1').toLowerCase();
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const MOMENTUM_SOURCES = {
    readDefense: 'read the attack', vanguardBlock: 'vanguard block', berserkerCrit: 'berserker crit',
    fleetingShadow: 'fleeting shadow', solarRadiation: 'solar radiation', spend: 'spent', drain: 'drained'
};
const HEAL_SOURCES = { turnRegen: 'Regeneration', emergency: 'Emergency nanites' };

function companionOf(combat) {
    if (!combat.companion) throw new Error('This event needs a companion, but the fight has none');
    return combat.companion;
}

// A unit as the subject or object of a sentence.
function unit(combat, ref) {
    if (ref === 'player') return { subject: 'You', object: 'you', isYou: true };
    if (ref === 'companion') {
        const { name } = companionOf(combat);
        return { subject: name, object: name, isYou: false };
    }
    const enemy = (combat.enemies || []).find(e => e.uid === ref);
    if (!enemy) throw new Error(`Unknown combat unit: ${ref}`);
    return { subject: enemy.name, object: enemy.name, isYou: false };
}

const verb = (u, you, other) => (u.isYou ? you : other);
const possessive = (u) => (u.isYou ? 'Your' : `${u.subject}'s`);

function hit(event, combat) {
    const source = unit(combat, event.source);
    const target = unit(combat, event.target);
    if (event.onDeath) return `${possessive(source)} death blast hits ${target.object} for ${event.amount}.`;
    const crit = event.crit ? ' (critical!)' : '';
    return `${source.subject} ${verb(source, 'hit', 'hits')} ${target.object} for ${event.amount}${crit}.`;
}

function miss(event, combat) {
    const source = unit(combat, event.source);
    return `${source.subject} ${verb(source, 'miss', 'misses')} ${unit(combat, event.target).object}.`;
}

function evade(event, combat) {
    const target = unit(combat, event.target);
    const attacker = event.uid === undefined ? 'the' : possessive(unit(combat, event.uid));
    const attack = `${attacker.replace(/^Your$/, 'your')} attack`;
    if (event.passive) return `${target.subject} ${verb(target, 'slip', 'slips')} past ${attack}.`;
    return `${target.subject} ${verb(target, 'dodge', 'dodges')} ${attack}.`;
}

function block(event, combat) {
    const target = unit(combat, event.target);
    return `${target.subject} ${verb(target, 'block', 'blocks')} ${possessive(unit(combat, event.uid))} attack.`;
}

function breakEvent(event, combat) {
    const u = unit(combat, event.uid);
    if (event.recovered) return `${u.subject} ${verb(u, 'recover', 'recovers')} from being broken.`;
    return `${u.subject} ${verb(u, 'are', 'is')} broken!`;
}

function interrupt(event, combat) {
    return `${possessive(unit(combat, event.uid))} attack is interrupted!`;
}

function status(event, combat) {
    const u = unit(combat, event.uid);
    const label = humanize(event.status);
    if (event.kind === 'applied') return `${u.subject} ${verb(u, 'are', 'is')} now ${label}.`;
    if (event.kind === 'expired') return `${capitalize(label)} fades from ${u.object}.`;
    if (event.kind === 'damage') return `${u.subject} ${verb(u, 'take', 'takes')} ${event.amount} ${label} damage.`;
    if (event.kind === 'shatter') return `${u.subject} ${verb(u, 'are', 'is')} shattered!`;
    if (event.kind === 'heal') return `${u.subject} ${verb(u, 'recover', 'recovers')} ${event.amount} HP from ${label}.`;
    throw new Error(`Unknown status event kind: ${event.kind}`);
}

function heal(event, combat) {
    const target = unit(combat, event.target);
    if (event.source === undefined) return `${target.subject} ${verb(target, 'recover', 'recovers')} ${event.amount} HP.`;
    if (HEAL_SOURCES[event.source]) {
        return `${HEAL_SOURCES[event.source]}: ${target.object} ${verb(target, 'recover', 'recovers')} ${event.amount} HP.`;
    }
    return `${unit(combat, event.source).subject} heals ${target.object} for ${event.amount}.`;
}

function momentum(event) {
    const source = MOMENTUM_SOURCES[event.source] || event.source;
    const sign = event.amount > 0 ? '+' : '';
    return `${sign}${event.amount} Momentum (${source}).`;
}

function charge(event, combat) {
    const { subject } = unit(combat, event.uid);
    if (event.roundsLeft === 0) return `${subject} finishes charging!`;
    return `${subject} is charging a heavy attack (${plural(event.roundsLeft, 'round')} left).`;
}

const empower = (event, combat) => `${possessive(unit(combat, event.uid))} attack rises by ${event.amount}.`;

function intent(event, combat) {
    const enemy = unit(combat, event.uid);
    if (event.target.side === 'companion') return `${companionOf(combat).name} taunts ${enemy.subject}, drawing its attack.`;
    if (event.target.side === 'player') return `${enemy.subject} turns on you.`;
    throw new Error(`Unknown intent target side: ${event.target.side}`);
}

function surrender(event, combat) {
    const { subject } = unit(combat, event.uid);
    if (event.option === 'spare') return `You spare ${subject}.`;
    if (event.option === 'execute') return `You execute ${subject}.`;
    if (event.option === 'interrogate') {
        return event.success ? `You interrogate ${subject}, who talks.` : `${subject} refuses to talk and escapes.`;
    }
    throw new Error(`Unknown surrender option: ${event.option}`);
}

function line(event, combat) {
    const speaker = combat.companion && event.speaker === combat.companion.id ? combat.companion.name : event.speaker;
    return `${capitalize(speaker)}: "${event.text}"`;
}

function roll(event) {
    return `${capitalize(event.attribute)} check (DC ${event.dc}): rolled ${event.d20}, total ${event.total}. `
        + `${event.success ? 'Success' : 'Failure'}.`;
}

function oxygen(event) {
    if (event.damage > 0) return `Out of oxygen! You take ${event.damage} damage.`;
    return `Oxygen remaining: ${event.oxygen}.`;
}

const FORMATTERS = {
    hit, miss, evade, block, break: breakEvent, interrupt, status, heal, momentum, charge, empower, intent, surrender, line, roll, oxygen,
    defeated: (event) => `${event.name} is defeated!`,
    phase: (event, combat) => `${unit(combat, event.uid).subject} enters its ${event.name} phase. ${event.msg}`,
    wave: (event) => `Wave ${event.index + 1}: ${event.enemies.join(', ')} arrive.`,
    itemUsed: (event) => `You use ${event.item}.`,
    companionDowned: (event, combat) => `${companionOf(combat).name} is down!`,
    saved: (event, combat) => `You turn ${unit(combat, event.uid).subject}'s attack away from ${companionOf(combat).name}.`,
    glitch: (event) => `Cybernetic glitch! You take ${event.damage} damage and lose 1 AP.`,
    choice: (event) => `You ${event.option} the ${event.kind}.`,
    win: () => 'Victory!',
    lose: () => 'You have fallen.'
};

// Returns the log line for an event. `combat` resolves unit names; it must still list every unit the event mentions.
export function formatEvent(event, combat) {
    const formatter = FORMATTERS[event.type];
    if (!formatter) throw new Error(`Unknown combat event type: ${event.type}`);
    return formatter(event, combat);
}
