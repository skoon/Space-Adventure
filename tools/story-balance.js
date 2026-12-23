import { runStoryBalance, STORY_FIGHTS } from './story-balance-lib.js';

const USAGE = 'Usage: node tools/story-balance.js [--fights N] [--seed N] [--difficulty EASY|NORMAL|HARD] [--companion ID|none] [--only fight,fight]';

const wholeNumber = (value) => {
    if (!/^\d+$/.test(value)) throw new Error(`${USAGE} (got ${value})`);
    return Number(value);
};
const OPTIONS = {
    '--fights': value => ({ fights: wholeNumber(value) }),
    '--seed': value => ({ seed: wholeNumber(value) }),
    '--difficulty': value => ({ difficulty: value }),
    '--companion': value => ({ companion: value === 'none' ? null : value }),
    '--only': value => ({ fightIds: value.split(',') })
};

function parseArgs(argv) {
    let args = { fights: 100, seed: 7 };
    for (let i = 0; i < argv.length; i += 2) {
        const read = OPTIONS[argv[i]];
        if (!read || argv[i + 1] === undefined) throw new Error(`${USAGE} (got ${argv.slice(i, i + 2).join(' ')})`);
        args = { ...args, ...read(argv[i + 1]) };
    }
    return args;
}

const percent = (value) => `${Math.round(value * 100)}%`;
const cell = (row) => `${percent(row.winRate)} won, ${percent(row.healthKept)} hp, ${row.avgRounds.toFixed(1)} r`.padEnd(28);

function printTable(rows) {
    console.log(`${'fight'.padEnd(13)}${'role'.padEnd(11)}${'attack only'.padEnd(28)}careful`);
    for (const { id } of STORY_FIGHTS) {
        const inFight = rows.filter(r => r.fight === id);
        for (const role of new Set(inFight.map(r => r.role))) {
            const of = (policy) => inFight.find(r => r.role === role && r.policy === policy);
            console.log(`${id.padEnd(13)}${role.padEnd(11)}${cell(of('attackOnly'))}${cell(of('careful'))}`.trimEnd());
        }
    }
    console.log('\nhp: average health left at the end, counting a loss as 0. r: rounds.');
}

printTable(runStoryBalance(parseArgs(process.argv.slice(2))));
