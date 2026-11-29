/** Règles communes à la génération et à la réparation du code des outils. */
export const CODE_RULES = `Project conventions (TypeScript, ESM, Node >= 20, strict mode):
- You only write two files per tool: src/impl/<tool>.ts and tests/<tool>.test.ts. Everything else is generated and MUST NOT be changed.
- src/impl/<tool>.ts MUST export exactly: \`export async function run(args: Args): Promise<ToolResult>\`
  with \`import type { Args } from '../schemas/<tool>.js';\` and \`import type { ToolResult } from '../lib/types.js';\`.
- Relative imports use the ".js" extension (NodeNext resolution), e.g. '../lib/env.js'.
- Environment variables are read INSIDE run(), never at module top level, with requireEnv / optionalEnv from '../lib/env.js'.
- NEVER hard-code secrets, tokens, passwords or real credentials. NEVER log secrets. Do not write to stdout (console.log): it is reserved to the MCP protocol; use console.error if you really need a log.
- Only use Node.js built-ins (node:fs/promises, node:path, node:os, node:crypto, global fetch...) and the npm dependencies listed in the plan.
- On invalid input or failure, throw an Error with a clear, actionable message (the server turns it into an MCP error result).
- Return plain JSON-serializable data (object, array, string, number). Keep results reasonably small (truncate huge contents and say so).
- Path parameters that point to files must be resolved and, when a base directory env var exists, must stay inside it (prevent path traversal).
Test conventions (Vitest):
- \`import { describe, expect, it, vi } from 'vitest';\` and \`import { run } from '../src/impl/<tool>.js';\`.
- At least 2 tests per tool: a nominal case and an error/edge case.
- Tests MUST NOT use the network: mock fetch with \`vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(...), { status: 200 })))\`.
- Tests MUST NOT depend on the user's machine: create temporary files/dirs under os.tmpdir() (fs.mkdtemp) and clean them up.
- Set required environment variables in the test with \`vi.stubEnv('NAME', 'value')\` (fake values only).
- Tests must be deterministic and fast.`;

/** Exemple de référence montré au modèle (outil + test). */
export const EXAMPLE = `Example for a tool "read_text_file" with env var BASE_DIR:
--- src/impl/read_text_file.ts
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Args } from '../schemas/read_text_file.js';
import type { ToolResult } from '../lib/types.js';
import { requireEnv } from '../lib/env.js';

const MAX_CHARS = 50_000;

/** Lit un fichier texte situé dans BASE_DIR. */
export async function run(args: Args): Promise<ToolResult> {
  const base = path.resolve(requireEnv('BASE_DIR'));
  const target = path.resolve(base, args.path);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new Error('Chemin en dehors de BASE_DIR refusé.');
  }
  const content = await readFile(target, 'utf8');
  const truncated = content.length > MAX_CHARS;
  return { path: args.path, truncated, content: truncated ? content.slice(0, MAX_CHARS) : content };
}
--- tests/read_text_file.test.ts
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { run } from '../src/impl/read_text_file.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'read-text-'));
  vi.stubEnv('BASE_DIR', dir);
});
afterEach(async () => rm(dir, { recursive: true, force: true }));

describe('read_text_file', () => {
  it('lit un fichier', async () => {
    await writeFile(path.join(dir, 'a.txt'), 'bonjour');
    expect(await run({ path: 'a.txt' })).toEqual({ path: 'a.txt', truncated: false, content: 'bonjour' });
  });
  it('refuse de sortir de BASE_DIR', async () => {
    await expect(run({ path: '../secret.txt' })).rejects.toThrow(/BASE_DIR/);
  });
});`;
