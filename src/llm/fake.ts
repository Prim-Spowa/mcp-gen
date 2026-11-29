import { emptyUsage, type LlmClient, type StructuredRequest, type TokenUsage } from './types.js';

/** Fonction qui fabrique la réponse simulée à partir de la requête. */
export type FakeResponder = (request: StructuredRequest<unknown>) => unknown | Promise<unknown>;

/**
 * Faux modèle pour les tests : chaque `purpose` (plan, codegen, repair, filter…)
 * est associé à un « répondeur ». La réponse est validée par le même schéma Zod
 * que pour le vrai modèle, ce qui garantit que les tests restent réalistes.
 */
export class FakeLlm implements LlmClient {
  readonly usage: TokenUsage = emptyUsage();
  /** Historique des requêtes reçues, pour les assertions. */
  readonly requests: StructuredRequest<unknown>[] = [];

  constructor(private readonly responders: Record<string, FakeResponder>) {}

  async generateStructured<T>(request: StructuredRequest<T>): Promise<T> {
    this.requests.push(request as StructuredRequest<unknown>);
    const responder = this.responders[request.purpose];
    if (!responder) throw new Error(`FakeLlm : aucun répondeur pour « ${request.purpose} »`);
    const raw = await responder(request as StructuredRequest<unknown>);
    this.usage.calls++;
    this.usage.inputTokens += Math.ceil((request.system.length + request.prompt.length) / 4);
    this.usage.outputTokens += Math.ceil(JSON.stringify(raw).length / 4);
    return request.schema.parse(raw);
  }
}
