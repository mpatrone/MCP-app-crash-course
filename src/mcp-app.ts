import { App } from '@modelcontextprotocol/ext-apps';

const greetingEl = document.getElementById('greeting');
if (!greetingEl) {
    throw new Error('Greeting element not found');
}
const nameInput = document.getElementById('name-input') as HTMLInputElement;
if (!nameInput) {
    throw new Error('Name input element not found');
}
const form = document.getElementById('form') as HTMLFormElement;
if (!form) {
    throw new Error('Form element not found');
}

const app = new App({ name: 'Hello World App', version: '1.0.0' });
app.connect();

// Show ASCII art text as preformatted text. textContent avoids HTML injection.
const showGreeting = (result: { content?: Array<{ type: string; text?: string }> }) => {
    const text = result.content?.find((c) => c.type === 'text')?.text;
    if (!text) return false;
    const pre = document.createElement('pre');
    pre.style.fontFamily = 'monospace';
    pre.style.whiteSpace = 'pre';
    pre.textContent = text;
    greetingEl.replaceChildren(pre);
    return true;
};

// The host delivers the show_get_name result here, after the tool returns
// (i.e. after the form was submitted). Show the greeting, or the prompt if
// there is no text to show.
app.ontoolresult = (result) => {
    if (!showGreeting(result)) {
        greetingEl.textContent = 'Please enter your name below';
    }
};

form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    greetingEl.textContent = 'Sending...';

    // submit_name resolves the pending show_get_name call and returns the greeting
    const result = await app.callServerTool({
        name: 'submit_name',
        arguments: { name },
    });
    if (!showGreeting(result)) {
        greetingEl.textContent = 'No greeting returned. Please try again.';
    }
});
