import { readFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Plan } from '../plan/schema.js';
import { implPath, testPath } from '../template/render.js';
import type { Transport } from '../template/snippets.js';
import { errorMessage } from '../util/errors.js';
import { readProjectFiles } from '../template/read.js';
import { scanForSecrets, undeclaredEnvVars } from '../security/secrets.js';
import { runCommand, stripAnsi } from './run-command.js';

export type ValidationStep = 'security' | 'install' | 'contract' | 'build' | 'tests' | 'start';

export const STEP_LABELS: Record<ValidationStep, string> = {
  security: 'secrets et variables d\'environnement',
  install: 'installation des dépendances',
  contract: 'contrat des fichiers d\'outils',
  build: 'compilation TypeScript',
  tests: 'tests unitaires',
  start: 'démarrage et liste des outils',
};

export interface StepResult {
  step: ValidationStep;
  ok: boolean;
  durationMs: number;
  /** Détail des erreurs (sortie de commande, écarts constatés). */
  details: string;
}

export interface ValidationResult {
  ok: boolean;
  steps: StepResult[];
  /** Première étape en échec, s'il y en a une. */
  failed?: StepResult;
  /** Outils réellement exposés par le serveur (si l'étape « start » a été atteinte). */
  exposedTools?: string[];
}

export interface ValidateOptions {
  projectDir: string;
  plan: Plan;
  transport: Transport;
  /** Saute `npm install` (dépendances déjà installées et inchangées). */
  skipInstall?: boolean;
  /** Valeurs exactes qui ne doivent jamais apparaître dans le projet (ex. : la clé du générateur). */
  knownSecrets?: string[];
  /** Appelé au début de chaque étape (affichage de la progression). */
  onStep?: (step: ValidationStep) => void;
}

const TIMEOUTS: Record<ValidationStep, number> = {
  security: 5_000,
  install: 240_000,
  contract: 5_000,
  build: 120_000,
  tests: 120_000,
  start: 30_000,
};

/** Environnement transmis au code généré : sans la clé du générateur, ni couleurs. */
function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: '1', ...extra };
  delete env.ANTHROPIC_API_KEY;
  return env;
}

const NPM = 'npm';

/** Aucun secret en clair et toutes les variables lues sont déclarées (US-08). */
async function stepSecurity(dir: string, plan: Plan, knownSecrets: string[]): Promise<StepResult> {
  const started = Date.now();
  const files = await readProjectFiles(dir);
  const problems = [
    ...scanForSecrets(files, knownSecrets).map((f) => `${f.file}:${f.line} — ${f.rule} : ${f.excerpt}`),
    ...undeclaredEnvVars(files, plan).map(
      (u) => `${u.file} — variable ${u.name} lue mais non déclarée dans le plan / .env.example (utilisez une variable déclarée)`,
    ),
  ];
  return { step: 'security', ok: problems.length === 0, durationMs: Date.now() - started, details: problems.join('\n') };
}

async function stepInstall(dir: string): Promise<StepResult> {
  const r = await runCommand(NPM, ['install', '--no-audit', '--no-fund', '--loglevel=error'], {
    cwd: dir,
    timeoutMs: TIMEOUTS.install,
    env: childEnv(),
  });
  return { step: 'install', ok: r.ok, durationMs: r.durationMs, details: r.ok ? '' : stripAnsi(r.output) };
}

/**
 * Vérifie que chaque outil a son implémentation (`export async function run`) et un fichier
 * de tests contenant au moins un test (US-09).
 */
async function stepContract(dir: string, plan: Plan): Promise<StepResult> {
  const started = Date.now();
  const problems: string[] = [];
  for (const tool of plan.tools) {
    const impl = await readFile(path.join(dir, implPath(tool)), 'utf8').catch(() => null);
    if (impl === null) problems.push(`${implPath(tool)} : fichier manquant`);
    else if (!/export\s+(async\s+)?function\s+run\s*\(|export\s+const\s+run\s*=/.test(impl)) {
      problems.push(`${implPath(tool)} : doit exporter « export async function run(args: Args): Promise<ToolResult> »`);
    }
    const test = await readFile(path.join(dir, testPath(tool)), 'utf8').catch(() => null);
    if (test === null) problems.push(`${testPath(tool)} : fichier de tests manquant`);
    else if (!/\b(it|test)\s*\(/.test(test)) problems.push(`${testPath(tool)} : aucun test (it/test) trouvé`);
  }
  return { step: 'contract', ok: problems.length === 0, durationMs: Date.now() - started, details: problems.join('\n') };
}

async function stepBuild(dir: string): Promise<StepResult> {
  const r = await runCommand(NPM, ['run', 'build', '--silent'], { cwd: dir, timeoutMs: TIMEOUTS.build, env: childEnv() });
  return { step: 'build', ok: r.ok, durationMs: r.durationMs, details: r.ok ? '' : stripAnsi(r.output) };
}

async function stepTests(dir: string): Promise<StepResult> {
  const r = await runCommand(NPM, ['test', '--silent'], { cwd: dir, timeoutMs: TIMEOUTS.tests, env: childEnv() });
  return { step: 'tests', ok: r.ok, durationMs: r.durationMs, details: r.ok ? '' : stripAnsi(r.output) };
}

/** Trouve un port TCP libre sur 127.0.0.1. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      srv.close(() => (typeof address === 'object' && address ? resolve(address.port) : reject(new Error('port'))));
    });
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} : délai de ${ms} ms dépassé`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Liste les outils d'un serveur stdio. */
async function listToolsStdio(dir: string): Promise<string[]> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(dir, 'dist', 'index.js')],
    cwd: dir,
    env: childEnv() as Record<string, string>,
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr?.on('data', (c: Buffer) => (stderr += c.toString('utf8')));
  const client = new Client({ name: 'mcp-gen-validator', version: '0.1.0' });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    return tools.map((t) => t.name);
  } catch (err) {
    throw new Error(`${errorMessage(err)}${stderr ? `\nstderr du serveur :\n${stderr.slice(-4000)}` : ''}`);
  } finally {
    await client.close().catch(() => undefined);
  }
}

/** Démarre le serveur HTTP sur un port libre, liste ses outils, puis l'arrête. */
async function listToolsHttp(dir: string): Promise<string[]> {
  const port = await freePort();
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, [path.join(dir, 'dist', 'index.js')], {
    cwd: dir,
    env: childEnv({ PORT: String(port), HOST: '127.0.0.1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout.on('data', (c: Buffer) => (logs += c.toString('utf8')));
  child.stderr.on('data', (c: Buffer) => (logs += c.toString('utf8')));
  const exited = new Promise<never>((_, reject) =>
    child.once('exit', (code) => reject(new Error(`le serveur s'est arrêté (code ${code})`))),
  );
  exited.catch(() => undefined);
  try {
    // Attend que le port accepte les connexions.
    const deadline = Date.now() + 15_000;
    for (;;) {
      const ready = await new Promise<boolean>((resolve) => {
        const s = net.connect(port, '127.0.0.1', () => {
          s.end();
          resolve(true);
        });
        s.once('error', () => resolve(false));
      });
      if (ready) break;
      if (child.exitCode !== null) await exited;
      if (Date.now() > deadline) throw new Error('le serveur HTTP n\'écoute pas après 15 s');
      await new Promise((r) => setTimeout(r, 200));
    }
    const client = new Client({ name: 'mcp-gen-validator', version: '0.1.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    const { tools } = await client.listTools();
    await client.close().catch(() => undefined);
    return tools.map((t) => t.name);
  } catch (err) {
    throw new Error(`${errorMessage(err)}${logs ? `\nsortie du serveur :\n${logs.slice(-4000)}` : ''}`);
  } finally {
    child.kill();
  }
}

async function stepStart(dir: string, plan: Plan, transport: Transport): Promise<StepResult & { exposed?: string[] }> {
  const started = Date.now();
  try {
    const exposed = await withTimeout(
      transport === 'http' ? listToolsHttp(dir) : listToolsStdio(dir),
      TIMEOUTS.start,
      'démarrage du serveur',
    );
    const expected = plan.tools.map((t) => t.name);
    const missing = expected.filter((n) => !exposed.includes(n));
    const extra = exposed.filter((n) => !expected.includes(n));
    const problems = [
      ...(missing.length > 0 ? [`outils attendus mais non exposés : ${missing.join(', ')}`] : []),
      ...(extra.length > 0 ? [`outils exposés mais absents du plan : ${extra.join(', ')}`] : []),
    ];
    return { step: 'start', ok: problems.length === 0, durationMs: Date.now() - started, details: problems.join('\n'), exposed };
  } catch (err) {
    return { step: 'start', ok: false, durationMs: Date.now() - started, details: errorMessage(err) };
  }
}

/**
 * Valide un projet généré : installation, contrat, compilation, tests, démarrage
 * et comparaison des outils exposés avec le plan. S'arrête à la première étape en échec.
 */
export async function validateProject(options: ValidateOptions): Promise<ValidationResult> {
  const { projectDir: dir, plan, transport } = options;
  const steps: StepResult[] = [];
  const order: ValidationStep[] = options.skipInstall
    ? ['security', 'contract', 'build', 'tests', 'start']
    : ['security', 'install', 'contract', 'build', 'tests', 'start'];
  let exposedTools: string[] | undefined;

  for (const step of order) {
    options.onStep?.(step);
    let result: StepResult;
    switch (step) {
      case 'security':
        result = await stepSecurity(dir, plan, options.knownSecrets ?? []);
        break;
      case 'install':
        result = await stepInstall(dir);
        break;
      case 'contract':
        result = await stepContract(dir, plan);
        break;
      case 'build':
        result = await stepBuild(dir);
        break;
      case 'tests':
        result = await stepTests(dir);
        break;
      case 'start': {
        const r = await stepStart(dir, plan, transport);
        exposedTools = r.exposed;
        result = { step: r.step, ok: r.ok, durationMs: r.durationMs, details: r.details };
        break;
      }
    }
    steps.push(result);
    if (!result.ok) return { ok: false, steps, failed: result, exposedTools };
  }
  return { ok: true, steps, exposedTools };
}
