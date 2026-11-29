import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { UserError, errorMessage } from '../util/errors.js';
import { emptyUsage, type LlmClient, type StructuredRequest, type TokenUsage } from './types.js';

/**
 * Client Claude basé sur le SDK officiel.
 *
 * La sortie structurée passe par un outil forcé (`tool_choice`) dont le schéma d'entrée
 * est le JSON Schema du type attendu. La réponse est ensuite validée par Zod ; en cas
 * d'écart, une seconde tentative est faite en renvoyant l'erreur au modèle.
 */
export class AnthropicClient implements LlmClient {
  private readonly client: Pick<Anthropic, 'messages'>;
  readonly usage: TokenUsage = emptyUsage();

  /**
   * @param client client déjà construit (injection pour les tests) ; par défaut, client officiel.
   */
  constructor(
    apiKey: string,
    private readonly model: string,
    client?: Pick<Anthropic, 'messages'>,
  ) {
    this.client = client ?? new Anthropic({ apiKey, maxRetries: 3 });
  }

  async generateStructured<T>(request: StructuredRequest<T>): Promise<T> {
    const inputSchema = z.toJSONSchema(request.schema, { target: 'draft-7', unrepresentable: 'any' }) as Record<
      string,
      unknown
    >;
    delete inputSchema.$schema;

    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: request.prompt }];

    for (let attempt = 1; attempt <= 2; attempt++) {
      const response = await this.call({
        model: this.model,
        max_tokens: request.maxTokens ?? 16_000,
        system: request.system,
        messages,
        tools: [
          {
            name: request.toolName,
            description: request.toolDescription,
            input_schema: { ...inputSchema, type: 'object' } as Anthropic.Tool.InputSchema,
          },
        ],
        tool_choice: { type: 'tool', name: request.toolName, disable_parallel_tool_use: true },
      });

      const block = response.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (!block) throw new Error(`Réponse du modèle sans appel d'outil (${request.purpose}).`);

      const parsed = request.schema.safeParse(block.input);
      if (parsed.success) return parsed.data;

      if (attempt === 2) {
        throw new Error(`Réponse du modèle invalide (${request.purpose}) : ${z.prettifyError(parsed.error)}`);
      }
      // Seconde chance : on renvoie l'erreur de validation au modèle.
      messages.push(
        { role: 'assistant', content: response.content as Anthropic.ContentBlockParam[] },
        {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: block.id,
              is_error: true,
              content: `Your input did not match the schema:\n${z.prettifyError(parsed.error)}\nCall the tool again with a corrected, complete input.`,
            },
          ],
        },
      );
    }
    throw new Error('unreachable');
  }

  /** Appel API avec traduction des erreurs courantes en messages lisibles (sans jamais afficher la clé). */
  private async call(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    try {
      const response = await this.client.messages.create(params);
      this.usage.calls++;
      this.usage.inputTokens += response.usage.input_tokens;
      this.usage.outputTokens += response.usage.output_tokens;
      return response;
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        throw new UserError('Clé API Anthropic refusée : vérifiez ANTHROPIC_API_KEY.');
      }
      if (err instanceof Anthropic.RateLimitError) {
        throw new UserError('Limite de débit ou quota Anthropic atteint : réessayez plus tard.');
      }
      if (err instanceof Anthropic.NotFoundError) {
        throw new UserError(`Modèle « ${params.model} » introuvable : vérifiez MCP_GEN_MODEL ou --model.`);
      }
      if (err instanceof Anthropic.APIConnectionError) {
        throw new UserError('Impossible de joindre l\'API Anthropic : vérifiez votre connexion internet.');
      }
      throw new Error(`Erreur de l'API Anthropic : ${errorMessage(err)}`);
    }
  }
}
