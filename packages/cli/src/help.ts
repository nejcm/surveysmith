export function helpText(): string {
  return [
    'Usage: surveysmith validate <file> [--json] [--out <file>]',
    '       surveysmith lint <file> [--json]',
    '       surveysmith export <definition> <responses.jsonl> [--out <file.csv>] [--exclude <ids>] [--no-meta]',
    '       surveysmith --help',
    '       surveysmith --version',
    '',
    'Commands:',
    '  validate <file>   Validate a survey YAML or JSON definition',
    '  lint <file>       Lint a valid survey definition for warnings',
    '  export <definition> <responses.jsonl>  Export JSON Lines responses to CSV',
    '',
    'Options:',
    '  --json            Print diagnostics as JSON (validate, lint)',
    '  --out <file>      Write normalized JSON (validate) or CSV (export)',
    '  --exclude <ids>   Comma-separated question, hidden or meta fields to omit from CSV',
    '  --no-meta         Omit all meta columns from CSV',
    '  --help            Show this help',
    '  --version         Show the version',
    '',
  ].join('\n');
}
