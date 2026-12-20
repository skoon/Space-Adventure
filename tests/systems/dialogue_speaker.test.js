import { initDialogueUI, showDialogue } from '../../systems/ui/dialogue-ui.js';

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
});
