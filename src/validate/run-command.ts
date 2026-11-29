import { spawn } from 'node:child_process';

export interface CommandResult {
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  /** stdout + stderr entrelacés, tronqués aux derniers `maxOutput` caractères. */
  output: string;
  durationMs: number;
}

export interface CommandOptions {
  cwd: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  maxOutput?: number;
}

/**
 * Lance une commande sans shell (sauf sous Windows, où `npm` est un script `.cmd`),
 * avec un délai maximal et une sortie bornée, pour pouvoir la transmettre au LLM.
 */
export function runCommand(command: string, args: string[], options: CommandOptions): Promise<CommandResult> {
  const maxOutput = options.maxOutput ?? 12_000;
  const started = Date.now();
  return new Promise((resolve) => {
    let output = '';
    let timedOut = false;
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const append = (chunk: Buffer): void => {
      output += chunk.toString('utf8');
      if (output.length > maxOutput * 2) output = output.slice(-maxOutput);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, options.timeoutMs);
    const finish = (exitCode: number | null, extra = ''): void => {
      clearTimeout(timer);
      const text = (output + extra).slice(-maxOutput);
      resolve({ ok: exitCode === 0 && !timedOut, exitCode, timedOut, output: text, durationMs: Date.now() - started });
    };
    child.on('error', (err) => finish(null, `\n${err.message}`));
    child.on('close', (code) => finish(code, timedOut ? `\n[délai dépassé après ${options.timeoutMs} ms]` : ''));
  });
}

/** Retire les séquences de couleur ANSI d'une sortie de terminal. */
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}
