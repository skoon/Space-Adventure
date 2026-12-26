import { initDialogueUI, showDialogue } from '../../systems/ui/dialogue-ui.js';
import { initViewscreen, paintThumb } from '../../systems/ui/viewscreen.js';
import { initCodex, isCodexUnlocked } from '../../systems/codex.js';
import { leadEnemyName } from '../../systems/combat/encounter.js';
import { ENCOUNTERS, RANDOM_GROUPS } from '../../data/encounters.js';
import { npcQuestLines } from '../../data/npc_reactions.js';
import { quests } from '../../data/quests.js';

describe('Dialogue speaker identification', () => {
    let setScene;

    beforeEach(() => {
        jest.useFakeTimers();
        document.body.innerHTML = '<div id="dialogueOverlay"><div class="dialogue-container"></div></div>';
        setScene = jest.fn();
        initDialogueUI({ state: { character: null }, ui: { updateUI: jest.fn(), setScene } });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    function speakerFor(title, text) {
        showDialogue(title, text);
        return setScene.mock.calls[0][0].id;
    }

    describe('keywords embedded inside other words do not pick a portrait', () => {
        test.each([
            ['again', 'Station Report', 'The patrol swept the docks again.'],
            ['certain', 'Station Report', 'I am certain the shipment is late.'],
            ['remain', 'Station Report', 'Remain calm and keep your hands visible.'],
            ['said', 'Station Report', 'The dockhand said nothing more.'],
            ['captain', 'Interrogating the Smuggler', 'The captain leans across the table.'],
            ['corsair', 'Ambush in the Hangar!', 'A corsair crew blocks the exit.'],
            ['advance', 'Station Report', 'Hostile forces advance on the outpost.']
        ])('"%s" falls back to the generic liaison', (_word, title, text) => {
            expect(speakerFor(title, text)).toBe('generic');
        });
    });

    describe('whole-word keywords still identify the speaker', () => {
        test.each([
            ['AI', 'Ship Status', 'The ship AI flickers online.', 'ai'],
            ['S.A.M.', 'Ship Status', 'S.A.M. reports hull integrity at 40%.', 'ai'],
            ['computer', 'Ship Status', 'The computer chirps a warning.', 'ai'],
            ['Vance', 'Captain Vance', 'Stand down, pilot.', 'vance'],
            ["Vance's", 'Briefing', "Vance's orders were clear.", 'vance'],
            ['Dr. Lyra', 'Dr. Lyra', 'The samples are ready.', 'lyra'],
            ['Apex', 'Apex', 'You owe me credits.', 'apex'],
            ['Envoy Nesta', 'Envoy Nesta', 'Keep flying.', 'nesta'],
            ['Dr. Elyse Thorne', 'Dr. Elyse Thorne', 'Fascinating.', 'thorne'],
            ["Jax 'Sparky' Mercer", "Jax 'Sparky' Mercer", 'Hand me that spanner.', 'mercer'],
            ['Summit Delegates', 'Summit Delegates', 'The council is in session.', 'delegates'],
            ['Data Mainframe', 'Data Mainframe', 'Access granted.', 'terminal'],
            ['plural keyword', 'Council Chamber', 'The delegates confer in hushed tones.', 'delegates']
        ])('"%s" identifies the expected speaker', (_label, title, text, expected) => {
            expect(speakerFor(title, text)).toBe(expected);
        });
    });

    test('keyword priority order is preserved (named NPC beats AI)', () => {
        expect(speakerFor('Captain Vance', 'Ask the AI for a status report.')).toBe('vance');
    });

    describe('whoever the title names speaks, whoever else the line mentions', () => {
        const reported = npcQuestLines.mercer.gambleDone.variants.find(v => v.showIf.flag === 'sparky_reported').text;

        test.each([
            ["Jax 'Sparky' Mercer", reported, 'mercer'],
            ['Envoy Nesta', 'Vance will not like this.', 'nesta'],
            ['Dr. Elyse Thorne', 'Nesta sent her crew again.', 'thorne']
        ])('%s', (title, text, expected) => {
            expect(speakerFor(title, text)).toBe(expected);
        });
    });
});

describe('Enemies who speak', () => {
    let setScene;
    const shown = (id) => document.getElementById(id).textContent;
    const portrait = () => document.querySelector('#dialogueAvatar img');

    beforeEach(() => {
        jest.useFakeTimers();
        document.body.innerHTML = `<div id="dialogueOverlay"><div class="dialogue-container"></div><div id="dialogueNpcPanel"></div>
            <div id="dialogueAvatar"></div><div id="dialogueNpcName"></div><div id="dialogueNpcFaction"></div><div id="dialogueNpcMood"></div></div>`;
        initViewscreen({});
        setScene = jest.fn();
        initDialogueUI({ state: { character: null }, ui: { updateUI: jest.fn(), setScene, paintThumb } });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test.each([
        ['Overlord Xylar', 'bosses/overlord_xylar-thumb.webp'],
        ['Corsair Reaver', 'enemies/corsair_raider-thumb.webp'],
        ['Vault Security', 'enemies/security_sentinel-thumb.webp']
    ])('%s has their own name, portrait and a hostile mood', (name, art) => {
        showDialogue(name, 'You should not have come here.');
        expect(shown('dialogueNpcName')).toBe(name);
        expect(portrait().getAttribute('src')).toContain(art);
        expect(shown('dialogueNpcMood')).toContain('HOSTILE');
        expect(shown('dialogueNpcFaction')).not.toBe('INDEPENDENT');
    });

    test('Xylar keeps his face when his line names Vance', () => {
        showDialogue('Overlord Xylar', 'Tell Vance I am dead.');
        expect(shown('dialogueNpcName')).toBe('Overlord Xylar');
    });

    test('hearing Xylar does not unlock his codex entry; meeting Vance unlocks his', () => {
        initCodex({ state: {} });
        showDialogue('Overlord Xylar', 'Kneel.');
        showDialogue('Captain Vance', 'Stand down, pilot.');
        expect(isCodexUnlocked('overlord_xylar')).toBe(false);
        expect(isCodexUnlocked('vance')).toBe(true);
    });

    test('the viewscreen keeps the scene of the fight', () => {
        showDialogue('Overlord Xylar', 'Kneel.');
        expect(setScene).not.toHaveBeenCalled();
    });

    const spoken = Object.values(ENCOUNTERS).flatMap(({ id, intro, onLose }) =>
        [['opens', intro], ['is lost', onLose]].filter(([, line]) => line?.speaker).map(([when, line]) => [id, when, line]));

    test.each(spoken)('%s: whoever speaks when the fight %s is not the generic liaison', (_id, _when, line) => {
        showDialogue(line.speaker, line.text);
        expect(shown('dialogueNpcName')).not.toBe('Sector Liaison');
        expect(portrait()).not.toBeNull();
    });

    describe('a speaker the dialog names', () => {
        test('beats whoever the title and the text mention', () => {
            showDialogue('Report to Vance', 'Nesta is waiting too.', [], { speaker: 'Thorne' });
            expect(shown('dialogueNpcName')).toBe('Dr. Elyse Thorne');
        });

        test('can be an enemy', () => {
            showDialogue('Interrogation', 'He says nothing about Vance.', [], { speaker: 'Smuggler Captain' });
            expect(shown('dialogueNpcName')).toBe('Smuggler Captain');
            expect(shown('dialogueNpcFaction')).toBe('VOID CORSAIRS');
            expect(shown('dialogueNpcMood')).toContain('HOSTILE');
            expect(portrait().getAttribute('src')).toContain('enemies/corsair_raider-thumb.webp');
        });

        test('throws when nobody goes by that name', () => {
            expect(() => showDialogue('Report', 'Text.', [], { speaker: 'Nobody' })).toThrow('Nobody');
        });
    });

    describe('quest scenes', () => {
        const isForcedFight = step => step.choices.length === 1 && Boolean(step.choices[0].triggerCombat);
        const steps = Object.values(quests).flatMap(q => (q.steps || []).map((step, i) => ({ id: `${q.id} step ${i}`, step })));
        const scenes = steps.filter(({ step }) => step.type === 'choice' && !isForcedFight(step))
            .map(({ id, step }) => [id, step.dialogTitle, step.dialogText, step.speaker]);
        const reports = steps.filter(({ step }) => step.dialog)
            .map(({ id, step }) => [id, step.dialog.title, step.dialog.text, step.dialog.speaker]);

        test.each(scenes)('%s "%s" shows someone who belongs there', (_id, title, text, speaker) => {
            showDialogue(title, text, [], { speaker });
            expect(shown('dialogueNpcName')).not.toBe('Sector Liaison');
            expect(portrait()).not.toBeNull();
        });

        const AI = 'Ship AI (S.A.M.)';
        test.each([
            ['Repairs Needed', AI],
            ['Geopolitical Choice', AI],
            ['Who to Deliver?', AI],
            ['Faction Alliance', AI],
            ['Moving Forward', AI],
            ['Interrogating the Smuggler', 'Smuggler Captain'],
            ['Bypassing the Customs Vault', 'Envoy Nesta'],
            ['Overclocking the Core', 'Dr. Elyse Thorne'],
            ['Neutral Ending: Unified Coalition', 'Summit Delegates'],
            ['Epilogue reached', AI]
        ])('"%s" shows %s for every class', (wanted, expected) => {
            const versions = [...scenes, ...reports].filter(([, title]) => title === wanted);
            expect(versions).toHaveLength(4);
            versions.forEach(([, title, text, speaker]) => {
                showDialogue(title, text, [], { speaker });
                expect(shown('dialogueNpcName')).toBe(expected);
            });
        });
    });

    describe('fight briefings', () => {
        const NO_ART = ['Federation Patrol Cruiser'];
        const brief = (enemy, title = 'Encounter', text = 'Hostiles ahead.') => showDialogue(title, text, [], { enemy });
        const faction = () => document.getElementById('dialogueNpcFaction');

        const offered = Object.values(ENCOUNTERS).filter(def => def.briefing).map(def => [def.id, def.title, def.briefing, leadEnemyName(def)]);
        const met = Object.entries(RANDOM_GROUPS).filter(([place]) => place !== 'derelict').flatMap(([, groups]) => groups)
            .map(group => [group.id, 'Encounter', `You come across hostiles: ${group.enemies.join(', ')}.`, leadEnemyName(group)]);

        test.each([...offered, ...met])('%s shows who leads the fight', (_id, title, text, enemy) => {
            brief(enemy, title, text);
            expect(shown('dialogueNpcName')).toBe(enemy);
            expect(shown('dialogueNpcMood')).toContain('HOSTILE');
            if (NO_ART.includes(enemy)) expect(shown('dialogueAvatar').trim()).not.toBe('');
            else expect(portrait()).not.toBeNull();
        });

        test('a boss uses the boss art', () => {
            brief('The Great Sandworm');
            expect(portrait().getAttribute('src')).toContain('enemies/sand_worm-thumb.webp');
        });

        test('corsairs and patrols show their faction; a creature has none, and the next speaker gets theirs back', () => {
            brief('Void Corsair Reaver');
            expect(faction().textContent).toBe('VOID CORSAIRS');
            brief('Federation Patrol Cruiser');
            expect(faction().textContent).toBe('FEDERATION');
            brief('Plasmavore');
            expect(faction().style.display).toBe('none');
            showDialogue('Captain Vance', 'Stand down, pilot.');
            expect(faction().style.display).toBe('');
            expect(faction().textContent).toBe('FEDERATION');
        });
    });
});
