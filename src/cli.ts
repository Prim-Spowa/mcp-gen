#!/usr/bin/env node
/**
 * Point d'entrée de la CLI `mcp-gen`.
 *
 *   mcp-gen new "<besoin>"              génère un MCP depuis un texte libre
 *   mcp-gen from-openapi <fichier|url>  génère un MCP depuis une spec OpenAPI
 */
import * as p from '@clack/prompts';
import { Command, InvalidArgumentError, Option } from 'commander';
import { TerminalIo } from './cli-io.js';
import { loadConfig } from './config.js';
import { AnthropicClient } from './llm/anthropic.js';
import { AbortedError, generateFromOpenApi, generateFromText, type GenerateOptions, type PipelineDeps } from './pipeline.js';
import type { GenerationOutcome } from './report/report.js';
import type { Transport } from './template/snippets.js';
import { ExitCode, UserError, errorMessage } from './util/errors.js';

interface CommonFlags {
  name?: string;
  out?: string;
  force?: boolean;
  yes?: boolean;
  transport: Transport;
  model?: string;
}

function deps(model: string | undefined): PipelineDeps {
  const io = new TerminalIo();
  return {
    io,
    cwd: process.cwd(),
    createLlm: () => {
      const config = loadConfig(process.env, model);
      return new AnthropicClient(config.apiKey, config.model);
    },
    knownSecrets: process.env.ANTHROPIC_API_KEY ? [process.env.ANTHROPIC_API_KEY] : [],
  };
}

function toOptions(flags: CommonFlags): GenerateOptions {
  if (!flags.yes && !process.stdin.isTTY) {
    throw new UserError('Terminal non interactif : ajoutez --yes pour générer sans confirmation.');
  }
  return { name: flags.name, out: flags.out, force: flags.force, yes: flags.yes, transport: flags.transport };
}

/** Exécute une commande et convertit son issue en code de sortie. */
async function run(task: () => Promise<GenerationOutcome>): Promise<void> {
  p.intro('mcp-gen');
  try {
    const outcome = await task();
    if (outcome.validation.ok) {
      p.outro(`MCP prêt dans ${outcome.projectDir}`);
      process.exitCode = ExitCode.Success;
    } else {
      p.outro(`MCP NON VALIDÉ — voir ${outcome.projectDir}/GENERATION-REPORT.md`);
      process.exitCode = ExitCode.ValidationFailed;
    }
  } catch (err) {
    if (err instanceof AbortedError) {
      p.cancel(err.message);
      process.exitCode = ExitCode.Aborted;
    } else if (err instanceof UserError) {
      p.log.error(err.message);
      p.outro('Génération interrompue.');
      process.exitCode = ExitCode.UserError;
    } else {
      p.log.error(`Erreur inattendue : ${errorMessage(err)}`);
      if (process.env.MCP_GEN_DEBUG && err instanceof Error) console.error(err.stack);
      process.exitCode = ExitCode.Unexpected;
    }
  }
}

function parseName(value: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(value)) throw new InvalidArgumentError('kebab-case attendu, ex. « mon-mcp ».');
  return value;
}

function withCommonOptions(cmd: Command): Command {
  return cmd
    .option('-n, --name <nom>', 'nom du projet (kebab-case)', parseName)
    .option('-o, --out <dossier>', 'dossier du projet (défaut : ./<nom>)')
    .addOption(new Option('-t, --transport <transport>', 'transport du serveur').choices(['stdio', 'http']).default('stdio'))
    .option('-y, --yes', 'générer sans demander de confirmation')
    .option('-f, --force', 'écraser le dossier du projet s\'il existe')
    .option('-m, --model <modèle>', 'modèle Claude (défaut : MCP_GEN_MODEL ou claude-sonnet-5-5)');
}

const program = new Command()
  .name('mcp-gen')
  .description('Génère des serveurs MCP TypeScript prêts à brancher sur Claude.')
  .version('0.1.0');

withCommonOptions(
  program
    .command('new')
    .description('générer un MCP à partir d\'une description de votre besoin')
    .argument('<besoin>', 'description du besoin, entre guillemets'),
).action(async (need: string, flags: CommonFlags) => {
  await run(() => generateFromText(need, toOptions(flags), deps(flags.model)));
});

withCommonOptions(
  program
    .command('from-openapi')
    .description('générer un MCP à partir d\'une spec OpenAPI 3 (fichier ou URL)')
    .argument('<spec>', 'chemin ou URL de la spec OpenAPI')
    .option('-i, --instruction <consigne>', 'consigne de filtrage, ex. « uniquement les opérations de lecture »'),
).action(async (spec: string, flags: CommonFlags & { instruction?: string }) => {
  await run(() => generateFromOpenApi(spec, { ...toOptions(flags), instruction: flags.instruction }, deps(flags.model)));
});

await program.parseAsync();
