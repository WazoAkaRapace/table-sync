/**
 * Lanceur E2E périmétré — `npm run test:e2e`.
 *
 * Le périmètre vit dans e2e/scope/ et s'applique à TOUTE invocation de
 * Playwright (c'est la config qui écarte — `npx playwright test` compris). Ce
 * lanceur n'ajoute que quatre choses autour :
 *  — `--scope` : imprime la sélection et sort. Amorce du job CI (il saute
 *    l'installation des navigateurs quand aucune spec n'est à jouer) et
 *    « que jouerait mon tir ? » sans rien lancer ;
 *  — un tir périmétré qui ne sélectionne RIEN sort en 0 SANS lancer Playwright
 *    (qui répondrait « No tests found », code 1) — docs, site, journal seuls
 *    changent ;
 *  — `--all` : la suite entière (E2E_SCOPE=all), alias npm run test:e2e:all ;
 *  — DEUX COULOIRS en parallèle quand le tir s'y prête (voir plus bas).
 *
 * Tout le reste est transmis tel quel à `playwright test` :
 *   npm run test:e2e -- --list                    # ce que le périmètre jouerait
 *   npm run test:e2e -- --grep "fin de tour"
 *   npm run test:e2e -- e2e/spells.spec.ts        # cible explicite : périmètre contourné
 *
 * Les deux couloirs : l'écran de table (table-screen.spec.ts) pèse un tiers de
 * la suite et a SON groupe dans le seed — rien ne la lie aux autres specs. Dès
 * que le tir la joue ET autre chose, le lanceur démarre lui-même la stack
 * (e2e/stack.ts — elle doit survivre aux deux) et lance deux process
 * Playwright à la fois, un worker chacun :
 *   — couloir « table »  : la spec de l'écran de table, rien d'autre ;
 *   — couloir « main »   : tout le reste, dans l'ordre, comme un tir normal.
 * Chaque couloir reste SÉRIEL : le groupe seedé, que les autres specs se
 * partagent et dont elles attendent l'ordre, n'est jamais joué deux fois à la
 * fois. Un tir nu (`npx playwright test`, une cible explicite, `--grep`,
 * `--list`…) reste un seul process, comme avant. `E2E_PARALLEL=0` force un
 * seul process.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeScope, resolveScope } from '../e2e/scope/resolve.ts';
import { E2E_SERVERS, TABLE_SCREEN_SPEC, resetStackFiles } from '../e2e/stack.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(REPO_ROOT, 'node_modules', 'playwright', 'cli.js');

/** Options du lanceur — tout le reste va à Playwright. */
const OWN_FLAGS = new Set(['--scope', '--all']);

/** Le couloir « table » écrit ses rapports à part (ceux du couloir principal restent là où la CI les attend). */
const TABLE_OUTPUT = 'test-results-table';
const TABLE_REPORT = 'playwright-report-table';

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const scopeOnly = argv.includes('--scope');
  const env = { ...process.env };
  if (argv.includes('--all')) env.E2E_SCOPE = 'all';
  const forwarded = argv.filter((token) => !OWN_FLAGS.has(token));

  // Même lecture que la config : ['test', …] = la ligne de commande Playwright.
  const scope = resolveScope({ root: REPO_ROOT, env, argv: ['test', ...forwarded] });
  const { selection } = scope;

  if (scopeOnly) {
    console.log(describeScope(scope));
    const count = selection.mode === 'full' ? scope.total : selection.selected.length;
    console.log(`E2E_SCOPE count=${count} total=${scope.total}`);
    return 0;
  }

  // Rien à jouer : on n'amorce pas la stack pour un « No tests found ».
  if (selection.mode === 'scoped' && selection.selected.length === 0) {
    console.log(`\n${describeScope(scope)}\n`);
    console.log('Rien à jouer — suite entière : npm run test:e2e:all\n');
    return 0;
  }

  // Deux couloirs quand le tir s'y prête : l'écran de table ET autre chose, et
  // aucun argument Playwright à transmettre (un tir ciblé reste un process).
  const specs = selection.selected;
  const wantsTable = specs.some((spec) => TABLE_SCREEN_SPEC.test(spec));
  const wantsRest = specs.some((spec) => !TABLE_SCREEN_SPEC.test(spec));
  if (forwarded.length === 0 && wantsTable && wantsRest && env.E2E_PARALLEL !== '0') {
    return runLanes(env, specs.length - 1);
  }

  // Silencieux : la config de Playwright imprime le périmètre en tête de tir.
  const run = spawnSync(process.execPath, [CLI, 'test', ...forwarded], {
    stdio: 'inherit',
    env,
    cwd: REPO_ROOT,
  });
  return run.status ?? 1;
}

// ---------------------------------------------------------------------------
// Les deux couloirs sur une stack
// ---------------------------------------------------------------------------

/** Un serveur de la stack, tel que démarré ici (groupe de processus à lui : on l'arrête entier). */
interface Running {
  child: ChildProcess;
  url: string;
  label: string;
}

/** Démarre les serveurs et attend leur santé — l'ordre et les env de `webServer`. */
async function startStack(): Promise<Running[]> {
  const taken = (
    await Promise.all(
      E2E_SERVERS.map(async (server) => {
        try {
          return (await fetch(server.url, { signal: AbortSignal.timeout(1_500) })).ok;
        } catch {
          return false;
        }
      }),
    )
  ).findIndex((ok) => ok);
  if (taken >= 0) {
    throw new Error(
      `E2E : un serveur répond déjà sur ${E2E_SERVERS[taken].url} — arrête-le avant de lancer la suite (elle exigerait une stack neuve).`,
    );
  }

  const running: Running[] = E2E_SERVERS.map((server, i) => {
    const child = spawn(server.command, {
      shell: true,
      // Groupe à part : on tue tout (npx → node), pas seulement le shell.
      detached: true,
      cwd: resolve(REPO_ROOT, server.cwd),
      env: { ...process.env, ...server.env },
      // Même contrat que webServer : la sortie standard reste muette, les
      // erreurs passent (préfixées — deux serveurs écrivent dans le même flux).
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const label = `[stack ${i + 1}/${E2E_SERVERS.length}]`;
    let buffer = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) process.stderr.write(`${label} ${line}\n`);
    });
    return { child, url: server.url, label };
  });

  // En cas d'échec (serveur tombé, délai écoulé), rien ne reste tourner.
  try {
    await waitHealthy(running);
  } catch (err) {
    stopStack(running);
    throw err;
  }
  return running;
}

/** Attend que chaque serveur réponde sur son URL — et qu'aucun ne soit tombé en route. */
async function waitHealthy(running: Running[]): Promise<void> {
  const deadline = Date.now() + Math.max(...E2E_SERVERS.map((s) => s.timeoutMs));
  const waiting = new Set(running);
  while (waiting.size > 0) {
    for (const server of waiting) {
      if (server.child.exitCode !== null) {
        throw new Error(
          `E2E : ${server.label} s'est arrêté (code ${server.child.exitCode}) avant d'être prêt sur ${server.url}.`,
        );
      }
      try {
        if ((await fetch(server.url, { signal: AbortSignal.timeout(2_000) })).ok) {
          waiting.delete(server);
        }
      } catch {
        /* pas encore prêt */
      }
    }
    if (waiting.size === 0) return;
    if (Date.now() > deadline) {
      throw new Error(
        `E2E : la stack ne répond pas — ${[...waiting].map((s) => s.url).join(', ')} (délai écoulé).`,
      );
    }
    await new Promise((done) => setTimeout(done, 400));
  }
}

function stopStack(running: Running[]): void {
  for (const { child } of running) {
    if (child.exitCode !== null) continue;
    try {
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGTERM');
      else child.kill('SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

/** Un couloir : un process Playwright d'un worker, prévenu de son couloir et de la stack externe. */
function launchLane(lane: 'main' | 'table', env: NodeJS.ProcessEnv): ChildProcess {
  const laneEnv: NodeJS.ProcessEnv = { ...env, TS_E2E_LANE: lane, TS_E2E_EXTERNAL_STACK: '1' };
  const args = ['test'];
  if (lane === 'table') {
    // Ses rapports à part ; le couloir principal garde les reporters de la config.
    args.push('--reporter=list,html', `--output=${TABLE_OUTPUT}`);
    laneEnv.PLAYWRIGHT_HTML_REPORT = TABLE_REPORT;
    laneEnv.PLAYWRIGHT_HTML_OPEN = 'never';
  }
  return spawn(process.execPath, [CLI, ...args], {
    stdio: 'inherit',
    env: laneEnv,
    cwd: REPO_ROOT,
  });
}

const exitCodeOf = (child: ChildProcess): Promise<number> =>
  new Promise((done) => child.once('exit', (code) => done(code ?? 1)));

async function runLanes(env: NodeJS.ProcessEnv, mainSpecs: number): Promise<number> {
  console.log(
    `\nE2E — deux couloirs en parallèle sur une stack neuve : « table » (écran de table) + « main » (${mainSpecs} spec${mainSpecs > 1 ? 's' : ''}).\n`,
  );
  // Le contrat d'une base vierge, tenu par le lanceur (la config s'abstient).
  resetStackFiles();
  const stack = await startStack();

  const lanes: ChildProcess[] = [];
  // Ctrl-C : les couloirs l'ont reçu avec nous ; la stack, elle, est dans un
  // groupe à part — c'est ici qu'on l'arrête.
  const onInterrupt = (): void => {
    stopStack(stack);
    process.exit(130);
  };
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onInterrupt);

  let code: number;
  try {
    lanes.push(launchLane('main', env), launchLane('table', env));
    const codes = await Promise.all(lanes.map(exitCodeOf));
    code = codes.find((c) => c !== 0) ?? 0;
  } finally {
    for (const lane of lanes) if (lane.exitCode === null) lane.kill('SIGTERM');
    stopStack(stack);
    process.removeListener('SIGINT', onInterrupt);
    process.removeListener('SIGTERM', onInterrupt);
  }
  if (code !== 0) {
    console.log(
      `\nE2E — un couloir a échoué. Rapports : couloir principal dans playwright-report/, écran de table dans ${TABLE_REPORT}/.\n`,
    );
  }
  return code;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
