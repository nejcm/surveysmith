# Custom question types

Define a validator with `defineQuestionType` and pass the same `types` list to the survey and submission validator. Return `null` on success or a list of errors. A name must be unique, including across built-ins. There is no global registration.

The v1 schema, CLI, prefill parser, `mount` and `<Survey>` support only built-ins. Use a programmatic definition and your own view with `createSurvey` or `useSurvey`. The generated `Question` union covers built-ins, so the example narrows the type assertion to the trusted custom question. Never cast untrusted JSON to bypass validation.

## Try a tag

Enter `coffee` to see a rejection, then `#coffee` to submit locally. Both forms use the same validator.

### DOM form

<form id="dom">
  <label>Topic tag <input name="topic" required></label>
  <button>Submit</button>
  <output></output>
</form>

### React form

<div id="react"></div>

## Run the example

Run `bun run site` in this checkout and serve `build/site/` on localhost. This page runs both views. To use it separately, install core, the React adapter, React 19 and React DOM 19. Put `<form id="dom"><label>Topic tag <input name="topic" required></label><button>Submit</button><output></output></form><div id="react"></div>` in the host HTML and bundle the following entry.

[View source](custom.tsx)

For real storage, send the submission to a [server handler](server.md) configured with the same definition and `types`. The server must validate again before saving. Only `answered` conditions can target custom answers.
