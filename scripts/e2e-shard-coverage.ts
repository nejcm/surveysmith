const engines = process.argv.slice(2);
if (engines.length === 0) {
  console.error('usage: bun scripts/e2e-shard-coverage.ts <engine>...');
  process.exit(2);
}

function listedTests(projectArgs: string[]): number {
  const result = Bun.spawnSync(['bunx', 'playwright', 'test', '--list', ...projectArgs], { stderr: 'pipe' });
  const output = result.stdout.toString();
  const total = /^Total: (\d+) tests? in/m.exec(output);
  if (result.exitCode !== 0 || !total) {
    console.error(
      `playwright --list ${projectArgs.join(' ')} failed (exit ${result.exitCode})\n${result.stderr}${output}`,
    );
    process.exit(1);
  }
  return Number(total[1]);
}

const all = listedTests([]);
const covered = listedTests(engines.flatMap((engine) => ['--project', `${engine}-*`]));
if (covered !== all) {
  console.error(`CI e2e shards (${engines.join(', ')}) cover ${covered} of ${all} Playwright tests`);
  process.exit(1);
}
console.log(`CI e2e shards (${engines.join(', ')}) cover all ${all} Playwright tests`);
