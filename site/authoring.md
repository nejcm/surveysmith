# Authoring with agents

A survey is a single YAML or JSON file, so a coding agent can write it from a plain description and check it with the CLI. Give your agent [llms.txt](../llms.txt), say who you are asking and what you want to learn, and it runs the loop below until validation passes.

From the checkout root, run `bun install --frozen-lockfile` and `bun run build`, then replace `surveysmith` in the commands below with `bun packages/cli/dist/cli.js`.

Start with [llms.txt](../llms.txt), the [schema](schema.md) and a [working definition](survey.json). Quote YAML labels and option values, including "yes", "no" and numbers. Keep IDs and option values stable across edits so existing responses stay interpretable.

1. Write `survey.yaml`. Run `surveysmith validate survey.yaml --json` and fix the reported paths until exit code 0.
2. Run `surveysmith lint survey.yaml` to catch usability issues. Warnings do not fail this command.
3. Run `surveysmith validate survey.yaml --out survey.json`. Keep both files and the printed definition hash together.
4. Run `bun run verify:survey survey.yaml` to render the survey in headless Chromium, answer the required questions by keyboard and check the submission.

## Respondent review

Run `surveysmith prompt survey.yaml --url https://your-survey.example/` with your actual survey URL. Only use prompts from trusted authors. The respondent's agent should work from local evidence, ask about opinions, show its evidence and return a prefilled URL for human review. Set `agent: ask` to require asking for a particular answer.

The fragment starts with `#prefill=`. Keep the link private since it can contain answers. The person reviews, edits and submits in the browser. The submission records original prefilled values in `meta.prefilled`. An answer to a question that depends on questions the person has not answered yet waits until their answers show it, and is not submitted if the question stays hidden.
