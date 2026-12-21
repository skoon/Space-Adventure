import { runBalance } from './combat-balance-lib.js';

function parseArgs(argv) {
    const args = { fights: 200, seed: 7 };
    for (let i = 0; i < argv.length; i += 2) {
        const key = argv[i];
        const value = Number(argv[i + 1]);
        if (!['--fights', '--seed'].includes(key) || !Number.isFinite(value)) {
            throw new Error(`Usage: node tools/combat-balance.js [--fights N] [--seed N] (got ${argv.slice(i, i + 2).join(' ')})`);
        }
        args[key.slice(2)] = value;
    }
    return args;
}

const pad = (value, width) => String(value).padEnd(width);

function printTable(rows) {
    console.log([pad('role', 10), pad('policy', 13), pad('group', 9), pad('win%', 7), pad('rounds', 7), 'timeouts'].join(' '));
    rows.forEach(r => console.log([
        pad(r.role, 10), pad(r.policy, 13), pad(r.group, 9),
        pad((r.winRate * 100).toFixed(1), 7), pad(r.avgRounds.toFixed(2), 7), r.timeouts
    ].join(' ')));
}

function printGap(rows) {
    console.log('\nreader minus attackBlock win rate (points), per class and group (bar: mean >= 15):');
    const rate = (role, policy, group) => rows.find(r => r.role === role && r.policy === policy && r.group === group).winRate;
    for (const role of [...new Set(rows.map(r => r.role))]) {
        const cells = [...new Set(rows.map(r => r.group))]
            .map(g => `${g} ${((rate(role, 'reader', g) - rate(role, 'attackBlock', g)) * 100).toFixed(1)}`);
        const groups = [...new Set(rows.map(r => r.group))];
        const mean = groups.reduce((sum, g) => sum + rate(role, 'reader', g) - rate(role, 'attackBlock', g), 0) / groups.length;
        console.log(`${pad(role, 10)} ${cells.join('   ')}   mean ${(mean * 100).toFixed(1)}`);
    }
}

const { fights, seed } = parseArgs(process.argv.slice(2));
const rows = runBalance({ fights, seed });
printTable(rows);
printGap(rows);
