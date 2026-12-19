import { readFileSync, writeFileSync } from 'node:fs';

// Keep the published declarations flat even though tsc mirrors the source directories.
const declarations = {
  'commands/export': 'export-command',
  'commands/lint': 'lint-command',
  'commands/prompt': 'prompt-command',
  'export/export-file': 'export-file',
  'validate/lint-file': 'lint-file',
  'validate/loader': 'loader',
  'validate/structure': 'structure',
  'validate/validate-file': 'validate-file',
};

for (const [source, dest] of Object.entries(declarations)) {
  const declaration = readFileSync(`dist/${source}.d.ts`, 'utf8');
  writeFileSync(`dist/${dest}.d.ts`, declaration.replaceAll("from '../", "from './"));
}
writeFileSync('dist/.npmignore', 'commands/\nexport/\nvalidate/\n');
