import { storyXp, excludedMainStory, PATHS } from './story-xp-lib.js';

const pad = (value, width) => String(value).padEnd(width);

console.log([pad('path', 10), pad('act', 5), pad('branch', 8), pad('xp', 7), 'level'].join(' '));
for (const path of PATHS) {
    storyXp(path).forEach(r => console.log([
        pad(path, 10), pad(r.act, 5), pad(r.branch ?? '-', 8), pad(r.xpGuaranteed, 7), r.levelReached
    ].join(' ')));
}

console.log('\nMain-story quests not counted:');
excludedMainStory().forEach(q => console.log(`  ${pad(q.id, 12)} ${q.reason}`));
