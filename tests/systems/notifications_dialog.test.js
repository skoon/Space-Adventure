import { showDialog, hideDialog } from '../../systems/ui/notifications.js';
import { initDialogueUI, showDialogue } from '../../systems/ui/dialogue-ui.js';

describe('showDialog options in the narrative overlay', () => {
    const overlay = () => document.getElementById('dialogueOverlay');
    const title = () => document.getElementById('dialogueTitleText').textContent;
    const button = (text) => [...document.querySelectorAll('#dialogueChoicesList button')].find(b => b.textContent === text);

    beforeEach(() => {
        jest.useFakeTimers();
        document.body.innerHTML = `
            <div id="dialogueOverlay" style="display: none;">
                <div class="dialogue-container"></div>
                <div id="dialogueNpcName"></div>
                <div id="dialogueTitleText"></div>
                <div id="dialogueTextBody"></div>
                <div id="dialogueChoicesList"></div>
            </div>`;
        initDialogueUI({ state: { character: null }, ui: { updateUI: jest.fn(), setScene: jest.fn(), clearScene: jest.fn() } });
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    test('an option whose action opens nothing runs it and closes the dialogue', () => {
        const action = jest.fn();
        showDialog('Captain Vance', 'Report in.', [{ text: 'Done', action }]);
        expect(overlay().style.display).toBe('flex');

        button('Done').click();

        expect(action).toHaveBeenCalledTimes(1);
        expect(overlay().style.display).toBe('none');
    });

    test('the enemy a dialog is about gets the portrait, whoever the text names', () => {
        showDialog('The Scout', 'It circles the signal source.', [{ text: 'Engage' }], { enemy: 'Xenobot' });
        expect(document.getElementById('dialogueNpcName').textContent).toBe('Xenobot');
    });

    test('an option with no action closes the dialogue', () => {
        showDialog('Captain Vance', 'Report in.', [{ text: 'Close' }]);
        button('Close').click();
        expect(overlay().style.display).toBe('none');
    });

    test('a hideDialog option closes the dialogue', () => {
        showDialog('Captain Vance', 'Report in.', [{ text: 'Close', action: hideDialog }]);
        button('Close').click();
        expect(overlay().style.display).toBe('none');
    });

    test('an option whose action opens the next dialogue leaves that dialogue open', () => {
        showDialog('Captain Vance', 'Report in.', [{ text: 'Next', action: () => showDialogue('Envoy Nesta', 'Over here.') }]);

        button('Next').click();

        expect(overlay().style.display).toBe('flex');
        expect(title()).toBe('ENVOY NESTA');
    });

    test('an option whose action opens the next dialogue through showDialog leaves that dialogue open', () => {
        const second = jest.fn();
        showDialog('Captain Vance', 'Report in.', [{
            text: 'Next',
            action: () => showDialog('Envoy Nesta', 'Over here.', [{ text: 'Reply', action: second }])
        }]);

        button('Next').click();
        expect(overlay().style.display).toBe('flex');
        expect(title()).toBe('ENVOY NESTA');

        button('Reply').click();
        expect(second).toHaveBeenCalledTimes(1);
        expect(overlay().style.display).toBe('none');
    });
});
