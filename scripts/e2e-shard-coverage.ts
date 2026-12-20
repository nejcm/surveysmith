import { ciBrowsers } from './ci-changes';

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
const perBrowser = ciBrowsers.map((browser) => [browser, listedTests(['--project', `${browser}-*`])] as const);
const covered = perBrowser.reduce((sum, [, count]) => sum + count, 0);
const summary = perBrowser.map(([browser, count]) => `${browser} ${count}`).join(', ');
if (covered !== all || perBrowser.some(([, count]) => count === 0)) {
  console.error(`CI e2e shards (${summary}) cover ${covered} of ${all} Playwright tests`);
  process.exit(1);
}
console.log(`CI e2e shards (${summary}) cover all ${all} Playwright tests`);
