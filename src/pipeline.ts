import path from 'node:path';
import { generateToolCode } from './codegen/codegen.js';
import { MAX_REPAIR_ATTEMPTS, OPENAPI_WARNING_THRESHOLD } from './config.js';
import type { Io } from './io.js';
import { emptyUsage, type LlmClient, type TokenUsage } from './llm/types.js';
import { generateHttpToolFiles } from './openapi/codegen.js';
import { convertOpenApi, selectTools, type ConvertedOperation } from './openapi/convert.js';
import { filterOperations } from './openapi/filter.js';
import { readOpenApi } from './openapi/read.js';
import { formatPlan } from './plan/display.js';
import { planFromDescription } from './plan/planner.js';
import { PlanSchema, type Plan } from './plan/schema.js';
import { repairToolCode } from './repair/repair.js';
import { formatSummary, renderFailureReport, type GenerationOutcome } from './report/report.js';
import { readProjectFiles } from './template/read.js';
import { clearDir, isNonEmptyDir, renderSkeleton, writeFiles } from './template/render.js';
import { buildSnippets, type Transport } from './template/snippets.js';
import { UserError } from './util/errors.js';
import { slugFromDescription, toKebab } from './util/naming.js';
import { STEP_LABELS, validateProject } from './validate/validate.js';

/** L'utilisateur a refusé le plan : arrêt sans création de fichier. */
export class AbortedError extends Error {
  constructor(message = 'Génération annulée : aucun fichier n\'a été créé.') {
    super(message);
    this.name = 'AbortedError';
  }
}

export interface GenerateOptions {
  /** Nom du projet (kebab-case). Dérivé de la description ou du titre de la spec sinon. */
  name?: string;
  /** Dossier du projet. Par défaut : ./<nom>. */
  out?: string;
  /** Écrase un dossier existant non vide. */
  force?: boolean;
  /** Enchaîne sans demander de confirmation. */
  yes?: boolean;
  transport: Transport;
}

export interface PipelineDeps {
  io: Io;
  /** Crée le client IA (lève une UserError si la clé manque). Appelé au plus une fois. */
  createLlm: () => LlmClient;
  cwd: string;
  /** Valeurs à ne jamais retrouver dans le projet généré. */
  knownSecrets?: string[];
}

function resolveName(name: string | undefined, fallback: string): string {
  if (!name) return fallback;
  const kebab = toKebab(name);
  if (kebab !== name) throw new UserError(`Nom de projet invalide « ${name} » : utilisez le kebab-case, par ex. « ${kebab} ».`);
  return name;
}

/** Contrôle du dossier de sortie, avant tout appel à l'IA (US-06). */
async function prepareTarget(projectDir: string, force: boolean | undefined): Promise<void> {
  if ((await isNonEmptyDir(projectDir)) && !force) {
    throw new UserError(`Le dossier ${projectDir} existe déjà et n'est pas vide. Utilisez --force pour l'écraser, ou --out / --name.`);
  }
}

async function confirmPlan(io: Io, plan: Plan, yes: boolean | undefined): Promise<void> {
  io.block('Plan des outils', formatPlan(plan));
  if (yes) {
    io.info('Option --yes : génération sans confirmation.');
    return;
  }
  if (!(await io.confirm('Générer le MCP avec ce plan ?'))) throw new AbortedError();
}

/**
 * Valide le projet ; en cas d'échec, demande des corrections au LLM (3 tentatives au plus, US-12)
 * puis écrit le rapport d'échec si besoin (US-13).
 */
async function validateAndRepair(
  plan: Plan,
  projectDir: string,
  transport: Transport,
  deps: PipelineDeps,
  llm: LazyLlm,
  started: number,
): Promise<GenerationOutcome> {
  const { io } = deps;
  const onStep = (s: keyof typeof STEP_LABELS): void => io.step(`Validation : ${STEP_LABELS[s]}…`);
  const knownSecrets = deps.knownSecrets ?? [];
  let validation = await validateProject({ projectDir, plan, transport, onStep, knownSecrets });
  let repairAttempts = 0;
  const diagnoses: string[] = [];
  const repairable = plan.tools.some((t) => !t.http);

  while (!validation.ok && repairable && validation.failed && validation.failed.step !== 'install' && repairAttempts < MAX_REPAIR_ATTEMPTS) {
    repairAttempts++;
    io.warn(`Échec de l'étape « ${STEP_LABELS[validation.failed.step]} » : correction automatique ${repairAttempts}/${MAX_REPAIR_ATTEMPTS}…`);
    const current = await readProjectFiles(projectDir);
    const { files, diagnosis } = await repairToolCode(llm.get(), plan, current, validation.failed, repairAttempts);
    diagnoses.push(diagnosis);
    await writeFiles(projectDir, files);
    validation = await validateProject({ projectDir, plan, transport, onStep, knownSecrets, skipInstall: true });
  }

  const outcome: GenerationOutcome = {
    plan,
    projectDir,
    transport,
    validation,
    repairAttempts,
    diagnoses,
    durationMs: Date.now() - started,
    usage: llm.usage,
    snippets: buildSnippets(plan, projectDir, transport),
  };
  if (!validation.ok) await writeFiles(projectDir, { 'GENERATION-REPORT.md': renderFailureReport(outcome) });
  io.block(validation.ok ? 'Résultat' : 'Résultat (échec)', formatSummary(outcome));
  return outcome;
}

/** Client IA créé à la demande : aucune clé n'est exigée quand l'IA est inutile (OpenAPI sans filtre). */
class LazyLlm {
  private llm: LlmClient | undefined;
  constructor(private readonly create: () => LlmClient) {}
  get(): LlmClient {
    this.llm ??= this.create();
    return this.llm;
  }
  get usage(): TokenUsage {
    return this.llm ? { ...this.llm.usage } : emptyUsage();
  }
}

/**
 * Génère un MCP depuis un besoin en texte libre (US-03 à US-13).
 */
export async function generateFromText(description: string, options: GenerateOptions, deps: PipelineDeps): Promise<GenerationOutcome> {
  const started = Date.now();
  const need = description.trim();
  if (need.length < 10) throw new UserError('Décrivez votre besoin en une phrase au moins (10 caractères minimum).');

  const llm = new LazyLlm(deps.createLlm);
  llm.get(); // US-01 : la clé est vérifiée avant toute autre action.

  const name = resolveName(options.name, slugFromDescription(need));
  const projectDir = path.resolve(deps.cwd, options.out ?? name);
  await prepareTarget(projectDir, options.force);

  deps.io.step('Conception du plan des outils…');
  const plan = PlanSchema.parse(await planFromDescription(llm.get(), need, name));
  await confirmPlan(deps.io, plan, options.yes);

  if (options.force) await clearDir(projectDir);
  deps.io.step('Création du squelette du projet…');
  const skeleton = await renderSkeleton(plan, options.transport, projectDir);
  await writeFiles(projectDir, skeleton);

  deps.io.step(`Écriture du code de ${plan.tools.length} outil(s)…`);
  await writeFiles(projectDir, await generateToolCode(llm.get(), plan, skeleton));

  deps.io.info('Le code généré va être installé, compilé, testé et démarré sur cette machine pour validation.');
  return validateAndRepair(plan, projectDir, options.transport, deps, llm, started);
}

export interface OpenApiOptions extends GenerateOptions {
  /** Consigne de filtrage en texte libre (ex. : « uniquement les opérations de lecture »). */
  instruction?: string;
}

async function chooseOperations(
  operations: ConvertedOperation[],
  options: OpenApiOptions,
  deps: PipelineDeps,
  llm: LazyLlm,
): Promise<string[]> {
  const { io } = deps;
  const all = operations.map((o) => o.tool.name);

  const applyInstruction = async (instruction: string): Promise<string[]> => {
    io.step('Filtrage des opérations selon la consigne…');
    const { keep, reason } = await filterOperations(llm.get(), operations, instruction);
    io.info(`${keep.length} opération(s) retenue(s) sur ${operations.length} : ${reason}`);
    return keep;
  };

  if (options.instruction?.trim()) return applyInstruction(options.instruction.trim());

  if (operations.length > OPENAPI_WARNING_THRESHOLD) {
    io.warn(
      `La spec contient ${operations.length} opérations (seuil : ${OPENAPI_WARNING_THRESHOLD}). Un MCP avec autant d'outils est plus lent, plus coûteux et moins précis.`,
    );
    if (options.yes) {
      io.info('Option --yes : toutes les opérations sont conservées.');
      return all;
    }
    const choice = await io.select('Que voulez-vous faire ?', [
      { value: 'all', label: 'Tout garder' },
      { value: 'instruction', label: 'Filtrer avec une consigne', hint: 'ex. « uniquement la lecture des commandes »' },
      { value: 'manual', label: 'Sélectionner les opérations à la main' },
    ] as const);
    if (choice === 'instruction') return applyInstruction(await io.text('Consigne de filtrage :', 'uniquement les opérations de lecture'));
    if (choice === 'manual') {
      return io.multiselect(
        'Opérations à exposer :',
        operations.map((o) => ({ value: o.tool.name, label: o.tool.name, hint: `${o.method} ${o.path}` })),
      );
    }
  }
  return all;
}

/**
 * Génère un MCP depuis une spec OpenAPI (US-14 à US-17). La conversion et le code des outils
 * sont déterministes ; l'IA n'est sollicitée que pour un éventuel filtrage par consigne.
 */
export async function generateFromOpenApi(location: string, options: OpenApiOptions, deps: PipelineDeps): Promise<GenerationOutcome> {
  const started = Date.now();
  const llm = new LazyLlm(deps.createLlm);
  if (options.instruction?.trim()) llm.get(); // clé vérifiée d'emblée si l'IA sera nécessaire

  const source = /^https?:\/\//i.test(location) ? location : path.resolve(deps.cwd, location);
  deps.io.step(`Lecture de la spec OpenAPI ${location}…`);
  const api = await readOpenApi(source);
  const converted = convertOpenApi(api, source);
  const name = resolveName(options.name, converted.plan.serverName);
  const projectDir = path.resolve(deps.cwd, options.out ?? name);
  await prepareTarget(projectDir, options.force);

  if (converted.operations.length === 0) throw new UserError('La spec ne contient aucune opération.');
  deps.io.info(`${converted.operations.length} opération(s) trouvée(s) dans « ${api.info.title} ».`);
  for (const w of converted.warnings) deps.io.warn(w);

  const keep = await chooseOperations(converted.operations, options, deps, llm);
  if (keep.length === 0) throw new UserError('Aucune opération retenue : rien à générer.');
  const plan = PlanSchema.parse(selectTools({ ...converted.plan, serverName: name }, keep));
  await confirmPlan(deps.io, plan, options.yes);

  if (options.force) await clearDir(projectDir);
  deps.io.step('Création du projet…');
  const skeleton = await renderSkeleton(plan, options.transport, projectDir);
  await writeFiles(projectDir, { ...skeleton, ...generateHttpToolFiles(plan) });

  deps.io.info('Le code généré va être installé, compilé, testé et démarré sur cette machine pour validation.');
  return validateAndRepair(plan, projectDir, options.transport, deps, llm, started);
}
