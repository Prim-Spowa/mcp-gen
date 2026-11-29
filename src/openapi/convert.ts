import type { Auth, EnvVar, HttpBinding, Param, Plan, Tool } from '../plan/schema.js';
import { toKebab, toSnake, uniqueName } from '../util/naming.js';
import type {
  HttpMethodLower,
  OpenApiDocument,
  OpenApiOperation,
  OpenApiParameter,
  OpenApiSchema,
  OpenApiSecurityScheme,
} from './read.js';
import { isUrl } from './read.js';

const METHODS: HttpMethodLower[] = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
/** En-têtes gérés par le client HTTP généré : jamais exposés comme paramètres. */
const MANAGED_HEADERS = new Set(['authorization', 'accept', 'content-type', 'content-length']);

/** Opération OpenAPI convertie en outil, avec les informations utiles au filtrage. */
export interface ConvertedOperation {
  tool: Tool;
  method: string;
  path: string;
  summary: string;
}

export interface ConversionResult {
  plan: Plan;
  operations: ConvertedOperation[];
  /** Remarques non bloquantes (paramètres ignorés, URL de base à compléter…). */
  warnings: string[];
}

/** Premier type non nul d'un schéma (OpenAPI 3.1 autorise `type: ['string', 'null']`). */
function schemaType(schema: OpenApiSchema | undefined): string | undefined {
  if (!schema) return undefined;
  if (Array.isArray(schema.type)) return schema.type.find((t) => t !== 'null');
  if (schema.type) return schema.type;
  if (schema.properties) return 'object';
  const variant = schema.oneOf?.[0] ?? schema.anyOf?.[0] ?? schema.allOf?.[0];
  return variant ? schemaType(variant) : undefined;
}

function toParamType(type: string | undefined): Param['type'] {
  switch (type) {
    case 'integer':
    case 'number':
    case 'boolean':
    case 'array':
    case 'object':
    case 'string':
      return type;
    default:
      return 'string';
  }
}

function toItemType(type: string | undefined): NonNullable<Param['items']> {
  const t = toParamType(type);
  return t === 'array' ? 'object' : t;
}

function convertParameter(p: OpenApiParameter, name: string): Param {
  const type = toParamType(schemaType(p.schema));
  const param: Param = {
    name,
    type,
    description: p.description?.trim() || `Paramètre « ${p.name} » (${p.in})`,
    required: p.in === 'path' ? true : Boolean(p.required),
  };
  if (type === 'array') param.items = toItemType(schemaType(p.schema?.items));
  const enumValues = p.schema?.enum?.filter((v): v is string => typeof v === 'string');
  if (type === 'string' && enumValues && enumValues.length > 0) param.enum = enumValues;
  return param;
}

/** Décrit brièvement le contenu d'un corps JSON pour le client IA. */
function describeBody(schema: OpenApiSchema | undefined, base: string): string {
  const target = schemaType(schema) === 'array' ? schema?.items : schema;
  const props = target?.properties ? Object.keys(target.properties) : [];
  if (props.length === 0) return base;
  const required = new Set(target?.required ?? []);
  const list = props.slice(0, 20).map((p) => (required.has(p) ? `${p} (obligatoire)` : p));
  return `${base}. Propriétés : ${list.join(', ')}${props.length > 20 ? '…' : ''}.`;
}

/** Choisit le schéma d'authentification à générer. */
function pickAuth(api: OpenApiDocument, warnings: string[]): { auth: Auth; schemeName?: string } {
  const schemes = api.components?.securitySchemes ?? {};
  const names = Object.keys(schemes);
  if (names.length === 0) return { auth: { type: 'none' } };

  const usage = new Map<string, number>();
  for (const req of api.security ?? []) for (const n of Object.keys(req)) usage.set(n, (usage.get(n) ?? 0) + 100);
  for (const item of Object.values(api.paths ?? {})) {
    for (const m of METHODS) for (const req of item[m]?.security ?? []) for (const n of Object.keys(req)) usage.set(n, (usage.get(n) ?? 0) + 1);
  }
  const ranked = [...names].sort((a, b) => (usage.get(b) ?? 0) - (usage.get(a) ?? 0));
  const name = ranked[0] as string;
  const scheme = schemes[name] as OpenApiSecurityScheme;
  if (names.length > 1) warnings.push(`Plusieurs schémas d'authentification déclarés : « ${name} » est utilisé.`);

  if (scheme.type === 'http' && scheme.scheme?.toLowerCase() === 'basic') return { auth: { type: 'basic' }, schemeName: name };
  if (scheme.type === 'apiKey' && scheme.name && (scheme.in === 'header' || scheme.in === 'query')) {
    return { auth: { type: 'apiKey', in: scheme.in, name: scheme.name }, schemeName: name };
  }
  if (scheme.type === 'apiKey') warnings.push(`Clé d'API en cookie non prise en charge (« ${name} ») : authentification ignorée.`);
  if (scheme.type === 'http' || scheme.type === 'oauth2' || scheme.type === 'openIdConnect') {
    if (scheme.type !== 'http') warnings.push(`« ${name} » (${scheme.type}) : fournissez un jeton d'accès déjà obtenu dans API_TOKEN.`);
    return { auth: { type: 'bearer' }, schemeName: name };
  }
  return { auth: { type: 'none' } };
}

/** URL de base : `servers[0]`, variables remplacées, URL relative résolue si la spec vient d'une URL. */
function baseUrl(api: OpenApiDocument, location: string, warnings: string[]): string | undefined {
  const server = api.servers?.[0];
  if (!server) {
    warnings.push('Aucun « servers » dans la spec : renseignez API_BASE_URL.');
    return undefined;
  }
  let url = server.url.replace(/\{([^}]+)\}/g, (_, v: string) => server.variables?.[v]?.default ?? `{${v}}`);
  if (!/^https?:\/\//i.test(url)) {
    if (isUrl(location)) url = new URL(url, location).toString();
    else {
      warnings.push(`URL de serveur relative (« ${url} ») : complétez API_BASE_URL avec le domaine de l'API.`);
      url = `https://VOTRE-DOMAINE${url.startsWith('/') ? '' : '/'}${url}`;
    }
  }
  return url.replace(/\/+$/, '');
}

function authEnvVars(auth: Auth, title: string): EnvVar[] {
  switch (auth.type) {
    case 'none':
      return [];
    case 'basic':
      return [
        { name: 'API_USERNAME', description: `Identifiant de l'API ${title}`, secret: false, required: true },
        { name: 'API_PASSWORD', description: `Mot de passe de l'API ${title}`, secret: true, required: true },
      ];
    case 'bearer':
      return [{ name: 'API_TOKEN', description: `Jeton d'accès (Bearer) de l'API ${title}`, secret: true, required: true }];
    case 'apiKey':
      return [
        {
          name: 'API_TOKEN',
          description: `Clé d'API ${title} (envoyée en ${auth.in === 'header' ? 'en-tête' : 'paramètre'} « ${auth.name} »)`,
          secret: true,
          required: true,
        },
      ];
  }
}

function convertOperation(
  api: OpenApiDocument,
  method: HttpMethodLower,
  path: string,
  op: OpenApiOperation,
  pathParams: OpenApiParameter[],
  toolNames: Set<string>,
  envNames: string[],
  warnings: string[],
): ConvertedOperation {
  const METHOD = method.toUpperCase();
  const name = uniqueName(toSnake(op.operationId ?? `${method} ${path.replace(/[{}]/g, '')}`), toolNames);

  // Paramètres de l'opération prioritaires sur ceux du chemin (même nom + emplacement).
  const merged = new Map<string, OpenApiParameter>();
  for (const p of [...pathParams, ...(op.parameters ?? [])]) merged.set(`${p.in}:${p.name}`, p);

  const params: Param[] = [];
  const bindings: HttpBinding['params'] = [];
  const paramNames = new Set<string>();
  for (const p of merged.values()) {
    if (p.in === 'cookie') {
      warnings.push(`${name} : paramètre cookie « ${p.name} » ignoré.`);
      continue;
    }
    if (p.in === 'header' && MANAGED_HEADERS.has(p.name.toLowerCase())) continue;
    const pname = uniqueName(toSnake(p.name), paramNames);
    params.push(convertParameter(p, pname));
    bindings.push({ name: pname, original: p.name, in: p.in });
  }

  const content = op.requestBody?.content;
  if (content && Object.keys(content).length > 0) {
    const jsonType = Object.keys(content).find((c) => /json/i.test(c));
    const contentType = jsonType ?? (Object.keys(content)[0] as string);
    const schema = content[contentType]?.schema;
    const bname = uniqueName('body', paramNames);
    const base = op.requestBody?.description?.trim() || 'Corps de la requête';
    if (jsonType) {
      const isArray = schemaType(schema) === 'array';
      params.push({
        name: bname,
        type: isArray ? 'array' : 'object',
        ...(isArray ? { items: toItemType(schemaType(schema?.items)) } : {}),
        description: describeBody(schema, `${base} (JSON)`),
        required: Boolean(op.requestBody?.required),
      });
      bindings.push({ name: bname, original: 'body', in: 'body' });
    } else {
      params.push({ name: bname, type: 'string', description: `${base} (contenu brut, ${contentType})`, required: Boolean(op.requestBody?.required) });
      bindings.push({ name: bname, original: 'body', in: 'body', contentType });
    }
  }

  const summary = op.summary?.trim() || op.description?.trim().split('\n')[0] || `${METHOD} ${path}`;
  const details = op.description?.trim() && op.description.trim() !== summary ? `\n\n${op.description.trim()}` : '';
  const tool: Tool = {
    name,
    description: `${summary}${details}\n\nAppel : ${METHOD} ${path}${op.deprecated ? ' (opération dépréciée)' : ''}`.slice(0, 2000),
    params,
    readOnly: ['GET', 'HEAD', 'OPTIONS'].includes(METHOD),
    envVars: envNames,
    dataHandled: `Envoie les paramètres fournis à l'API « ${api.info.title} » (${METHOD} ${path}) et renvoie sa réponse au client MCP.`,
    http: { method: METHOD as HttpBinding['method'], path, params: bindings },
  };
  return { tool, method: METHOD, path, summary };
}

/**
 * Convertit de façon déterministe chaque opération de la spec en outil MCP (US-14) :
 * nom issu de `operationId`, description issue de `summary` / `description`,
 * paramètres path / query / header et corps de requête.
 */
export function convertOpenApi(api: OpenApiDocument, location: string, serverName?: string): ConversionResult {
  const warnings: string[] = [];
  const title = api.info.title || 'API';
  const { auth } = pickAuth(api, warnings);
  const example = baseUrl(api, location, warnings);

  const envVars: EnvVar[] = [
    {
      name: 'API_BASE_URL',
      description: `URL de base de l'API ${title}`,
      secret: false,
      required: true,
      ...(example ? { example } : {}),
    },
    ...authEnvVars(auth, title),
  ];
  const envNames = envVars.map((e) => e.name);

  const toolNames = new Set<string>();
  const operations: ConvertedOperation[] = [];
  for (const [path, item] of Object.entries(api.paths ?? {})) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      operations.push(convertOperation(api, method, path, op, item.parameters ?? [], toolNames, envNames, warnings));
    }
  }

  const kebab = toKebab(title);
  const firstParagraph = api.info.description?.trim().split(/\n\s*\n/)[0]?.trim();
  const plan: Plan = {
    serverName: serverName ?? (kebab.endsWith('mcp') ? kebab : `${kebab}-mcp`).slice(0, 60),
    description: firstParagraph && firstParagraph.length >= 10 ? firstParagraph : `Serveur MCP pour l'API ${title}.`,
    tools: operations.map((o) => o.tool),
    envVars,
    dependencies: [],
    auth,
  };
  return { plan, operations, warnings };
}

/** Restreint le plan aux outils sélectionnés (ordre d'origine conservé). */
export function selectTools(plan: Plan, keep: readonly string[]): Plan {
  const set = new Set(keep);
  return { ...plan, tools: plan.tools.filter((t) => set.has(t.name)) };
}
