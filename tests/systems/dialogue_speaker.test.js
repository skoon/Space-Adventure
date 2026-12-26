import { initDialogueUI, showDialogue } from '../../systems/ui/dialogue-ui.js';
import { initViewscreen, paintThumb } from '../../systems/ui/viewscreen.js';
import { initCodex, isCodexUnlocked } from '../../systems/codex.js';
import { ENCOUNTERS } from '../../data/encounters.js';
import { npcQuestLines } from '../../data/npc_reactions.js';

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
});
