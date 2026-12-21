# Custom question types

Add a validator and a control to an otherwise ordinary survey. Pass `types: [tag]` and `renderers: { tag: renderTag }` to DOM `mount`. In React, pass `types={[tag]}` and `renderers={{ tag: Tag }}` to `<Survey>`. Registrations belong to that survey. Both adapters reject built-in overrides and check for missing renderers and validators even on hidden questions.

The v1 schema and CLI accept only built-ins. Create a trusted definition in code and limit the `Question` assertion to your custom question. Never cast untrusted JSON to bypass validation.

## Try a tag

Leave “Skip the tag?” unanswered. Choose Next with an empty tag, then enter `coffee` to see the validator's message. Use `#coffee` to continue. Back restores the value. Choosing Yes hides the question and drops its answer. Each form submits locally.

### DOM form

<div id="dom"></div>
<output id="dom-result"></output>

### React form

<div id="react"></div>
<output id="react-result"></output>

## Connect the control

- `defineQuestionType` takes a unique type name and a validator. Return `null` for success or an array of messages. Only `answered` conditions can target custom answers.
- Each adapter exports `Renderer` and `RendererContext`. Read `question`, `value`, `errors` and `prefilled` from the context. Call `setAnswer(value)` with a JSON-compatible value. Both adapters provide the label, description, validation messages and navigation.
- DOM calls the factory when the question appears. Return a labelable, focusable `el`, synchronize it in `update(ctx)`, and implement `focus()` for the error summary. The adapter sets the control's id and accessibility attributes. A new control can be created after Back. Call `setAnswer` from event handlers. Calling it during creation or update throws.
- React renders a component. Spread `controlProps` onto its focusable input to connect the label, summary, prefill marker and error messages. Use a stable component and the same initial props for server rendering and hydration.

DOM checks the returned element and both methods at creation. A broken control aborts initial mount. On later pages or updates, the failed control shows an alert while the rest of the form continues to work. The next render retries the control.

## Run the example

Run `bun run site` and serve `build/site/` on localhost. This page runs both adapters. In a separate project after publication, install `@nejcm/surveysmith-core`, `@nejcm/surveysmith-dom`, `@nejcm/surveysmith-react`, React 19 and React DOM 19. For TypeScript add `@types/react@19` and `@types/react-dom@19`. Copy the two divs and outputs above into the host HTML, using the ids `dom`, `dom-result`, `react` and `react-result`, then bundle this entry.

[View source](custom.tsx)

For real storage, send the submission to a [server handler](server.md) configured with the same definition and `types`. Always validate again before saving.
