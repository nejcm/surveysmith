# Custom question types

Define a validator with `defineQuestionType` and pass the same `types` list to the survey and submission validator. Return `null` on success or a list of errors. A name must be unique, including across built-ins. There is no global registration.

**A single custom question requires your own view for the whole survey.** Both `mount` and `<Survey>` reject the definition, even if the custom question is hidden. Passing `types` supplies validators to core. Neither adapter accepts a `renderers` option. React's `QUESTION_RENDERERS` and `rendererFor(type)` expose built-in components only.

The v1 schema, CLI and prefill parser support only built-ins. Use a programmatic definition and build the controls with `createSurvey` or `useSurvey`. The generated `Question` union covers built-ins, so the example narrows the type assertion to the trusted custom question. Never cast untrusted JSON to bypass validation.

## Try a tag

Enter `coffee` to see a rejection, then `#coffee` to submit locally. Both forms use the same validator.

### DOM form

<form id="dom" novalidate>
  <label>Topic tag <input name="topic" required></label>
  <button>Submit</button>
  <output></output>
</form>

### React form

<div id="react"></div>

## Reading state and errors

This example has one page. The submit handler sets the answer, calls `survey.next()` and reads `survey.getState()`. A validation failure keeps the page active. On success the state becomes terminal and the handler checks the submission before displaying the receipt. Reload to start over.

For more pages, render the initial snapshot from `getState()`, then call `const unsubscribe = survey.subscribe(render)`. Call `unsubscribe()` on teardown. React's `useSurvey` already subscribes and returns `{ survey, state }`. Render `state.page.questions` in order, use `state.canGoBack` for Back and `state.isLastPage` for the Submit label. Both `survey.back()` and `survey.next()` return void. Submit only after `state.status` becomes `complete` or `screen-out`.

`state.errors[id]` holds an array of issues when validation fails. An invalid required tag can produce both the validator's message and a `missing-required` message because only valid answers count. Prefer the custom `submission/invalid-value` message. Use either adapter's `errorMessage(issue)` for built-in errors such as `submission/missing-required`.

## Run the example

Run `bun run site` in this checkout and serve `build/site/` on localhost. This page runs both views. Keep scratch files under `site/` in this checkout to reuse its path mappings. In a separate project after publication, install `@surveysmith/core`, `@surveysmith/react`, React 19 and React DOM 19. For TypeScript add `@types/react@19` and `@types/react-dom@19` as dev dependencies. Put `<form id="dom" novalidate><label>Topic tag <input name="topic" required></label><button>Submit</button><output></output></form><div id="react"></div>` in the host HTML and bundle the following entry.

[View source](custom.tsx)

For real storage, send the submission to a [server handler](server.md) configured with the same definition and `types`. The server must validate again before saving. Only `answered` conditions can target custom answers.
