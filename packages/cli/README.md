# @nejcm/surveysmith-cli

CLI for validating, linting, compiling, exporting and building respondent prompts for [surveysmith](https://nejcm.github.io/surveysmith/) YAML and JSON survey definitions.

## Install

```sh
npm install -D @nejcm/surveysmith-cli
```

## Usage

```sh
surveysmith validate survey.yaml --json
surveysmith lint survey.yaml
surveysmith validate survey.yaml --out survey.json
surveysmith export survey.json responses.jsonl --out responses.csv
surveysmith prompt survey.yaml --url https://your-survey.example/
```

## Documentation

- [Authoring with agents](https://nejcm.github.io/surveysmith/authoring.html)
- [CLI reference](https://github.com/nejcm/surveysmith/blob/main/docs/cli.md)
- [Schema v1](https://nejcm.github.io/surveysmith/schema.html)
- [Repository](https://github.com/nejcm/surveysmith)
