# surveysmith

Write one definition for your form and your server, by hand or with a coding agent. Modular by design, you can render it with the DOM adapter in plain JavaScript (no framework needed), use the React 19 package for easier integration in React apps, or build your own UI on the headless core. Then send validated answers to your own storage.

[Build your first survey](quick-start.md) or [explore the 15 question types](config.md#question-types).

## Try a branch

Choose **Yes** to reveal a follow-up. Switch to **No** and submit to see which answers survive the branch. Nothing leaves this page.

<div id="demo"></div>
<output id="receipt"></output>

[Read the definition](config.md#example) · [Style the form](styling.md) · [Check submissions](server.md)

## Hand it to your agent

A survey is one YAML or JSON file, so a coding agent can write it from a plain description. Paste a prompt like this into your agent:

> Read https://nejcm.github.io/surveysmith/llms.txt. Create a surveysmith survey that asks our event attendees about the venue, the talks and the food. Validate and lint it until both pass, then mount it with the DOM adapter and add a submit endpoint.

The agent follows [llms.txt](../llms.txt): it writes the definition, fixes each issue `surveysmith validate` reports by its stable code, and keeps the printed hash with the JSON. To go live, the [server handler](server.md) runs on any Fetch-standard runtime, and the sample Cloudflare Worker with D1 storage includes step-by-step deploy instructions. See [Authoring with agents](authoring.md) for the full loop.
