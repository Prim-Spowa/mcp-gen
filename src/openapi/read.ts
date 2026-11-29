import SwaggerParser from '@apidevtools/swagger-parser';
import { UserError, errorMessage } from '../util/errors.js';

/** Sous-ensemble typé (et volontairement permissif) d'une spec OpenAPI 3.x déréférencée. */
export interface OpenApiSchema {
  type?: string | string[];
  items?: OpenApiSchema;
  enum?: unknown[];
  description?: string;
  properties?: Record<string, OpenApiSchema>;
  required?: string[];
  oneOf?: OpenApiSchema[];
  anyOf?: OpenApiSchema[];
  allOf?: OpenApiSchema[];
}
export interface OpenApiParameter {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  description?: string;
  required?: boolean;
  schema?: OpenApiSchema;
}
export interface OpenApiOperation {
  operationId?: string;
  summary?: string;
  description?: string;
  deprecated?: boolean;
  parameters?: OpenApiParameter[];
  requestBody?: { description?: string; required?: boolean; content?: Record<string, { schema?: OpenApiSchema }> };
  security?: Array<Record<string, string[]>>;
}
export type OpenApiPathItem = Partial<Record<HttpMethodLower, OpenApiOperation>> & { parameters?: OpenApiParameter[] };
export type HttpMethodLower = 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head' | 'options';
export interface OpenApiSecurityScheme {
  type: 'http' | 'apiKey' | 'oauth2' | 'openIdConnect' | 'mutualTLS';
  scheme?: string;
  in?: 'header' | 'query' | 'cookie';
  name?: string;
}
export interface OpenApiDocument {
  openapi?: string;
  swagger?: string;
  info: { title: string; description?: string; version?: string };
  servers?: Array<{ url: string; variables?: Record<string, { default: string }> }>;
  paths?: Record<string, OpenApiPathItem>;
  components?: { securitySchemes?: Record<string, OpenApiSecurityScheme> };
  security?: Array<Record<string, string[]>>;
}

/** Indique si l'emplacement est une URL HTTP(S). */
export function isUrl(location: string): boolean {
  return /^https?:\/\//i.test(location);
}

/**
 * Lit, valide et déréférence une spec OpenAPI 3.0 / 3.1 (fichier local ou URL).
 * Aucun appel à l'IA n'est fait avant cette étape (US-17).
 *
 * @throws UserError si la spec est inaccessible, invalide ou en Swagger 2.0
 */
export async function readOpenApi(location: string): Promise<OpenApiDocument> {
  let api: OpenApiDocument;
  try {
    api = (await SwaggerParser.validate(location)) as unknown as OpenApiDocument;
  } catch (err) {
    const reason = errorMessage(err).split('\n').slice(0, 8).join('\n');
    throw new UserError(`Spec OpenAPI invalide ou inaccessible (${location}) :\n${reason}`);
  }
  if (api.swagger) {
    throw new UserError(
      'Les specs Swagger 2.0 ne sont pas prises en charge : convertissez-la en OpenAPI 3 (par ex. avec https://converter.swagger.io).',
    );
  }
  if (!api.openapi?.startsWith('3.')) throw new UserError(`Version OpenAPI non prise en charge : ${api.openapi ?? 'inconnue'}.`);
  return api;
}
