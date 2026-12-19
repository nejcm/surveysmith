# Schema v1

[Download the JSON Schema](../schema/v1.json) for YAML 1.2 and JSON definitions. Its stable identifier is `https://nejcm.github.io/surveysmith/schema/v1.json`. Use the local file until the first Pages deployment.

Set the optional root `$schema` in JSON to that URL. In YAML, put `# yaml-language-server: $schema=https://nejcm.github.io/surveysmith/schema/v1.json` on the first line. Keep `schemaVersion: 1` in both formats. Editing the root `$schema` alone leaves the definition hash unchanged.

The schema checks shape and allowed fields. Run `surveysmith validate survey.yaml` too, for semantic checks such as duplicate IDs, invalid references and unreachable sections.

[Configuration](config.md) · [Custom types outside the schema](custom.md)
