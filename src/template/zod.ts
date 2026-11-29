import type { Param } from '../plan/schema.js';

/** Littéral de chaîne TypeScript sûr (guillemets, retours à la ligne échappés). */
export function str(value: string): string {
  return JSON.stringify(value);
}

function baseExpr(type: Param['type'] | NonNullable<Param['items']>, enumValues?: string[]): string {
  switch (type) {
    case 'string':
      return enumValues && enumValues.length > 0 ? `z.enum([${enumValues.map(str).join(', ')}])` : 'z.string()';
    case 'number':
      return 'z.number()';
    case 'integer':
      return 'z.number().int()';
    case 'boolean':
      return 'z.boolean()';
    case 'object':
      return 'z.record(z.string(), z.unknown())';
    case 'array':
      return 'z.array(z.unknown())';
  }
}

/** Expression Zod (code source) correspondant à un paramètre du plan. */
export function zodExpression(param: Param): string {
  let expr =
    param.type === 'array'
      ? `z.array(${baseExpr(param.items ?? 'string')})`
      : baseExpr(param.type, param.enum);
  if (!param.required) expr += '.optional()';
  return `${expr}.describe(${str(param.description)})`;
}

/** Valeur d'exemple (code source) pour un paramètre, utilisée dans les tests générés. */
export function sampleValue(param: Param): string {
  switch (param.type) {
    case 'string':
      return param.enum && param.enum[0] !== undefined ? str(param.enum[0]) : str(`exemple-${param.name}`);
    case 'number':
      return '1.5';
    case 'integer':
      return '1';
    case 'boolean':
      return 'true';
    case 'object':
      return '{ cle: "valeur" }';
    case 'array':
      return param.items === 'integer' || param.items === 'number' ? '[1]' : '["a"]';
  }
}
