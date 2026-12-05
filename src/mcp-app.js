import { App } from "@modelcontextprotocol/ext-apps";
const greetingEl = document.getElementById("greeting");
if (!greetingEl) {
    throw new Error("Greeting element not found");
}
const nameInput = document.getElementById("name-input");
if (!nameInput) {
    throw new Error("Name input element not found");
}
const form = document.getElementById("form");
if (!form) {
    throw new Error("Form element not found");
}
const app = new App({ name: "Hello World App", version: "1.0.0" });
app.connect();
// Handle initial tool result call by prompting the user
app.ontoolresult = () => {
    greetingEl.textContent = "Please enter your name below";
};
form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name)
        return;
    greetingEl.textContent = "Sending...";
    //call the server tool with the users name
    const result = await app.callServerTool({
        name: "greet",
        arguments: {
            name
        }
    });
    const text = result.content?.find((c) => c.type === "text")?.text;
    if (text) {
        greetingEl.innerHTML = `<pre style="font-family: monospace;white-space: pre;">${escapeHtml(text)}</pre>`;
    }
});
function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}
