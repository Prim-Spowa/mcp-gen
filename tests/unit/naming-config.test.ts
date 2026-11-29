import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL, loadConfig } from '../../src/config.js';
import { UserError } from '../../src/util/errors.js';
import { slugFromDescription, toEnvName, toKebab, toSnake, uniqueName } from '../../src/util/naming.js';

describe('nommage', () => {
  it('dérive un nom de projet lisible depuis la description (US-06)', () => {
    expect(slugFromDescription("un MCP qui liste et lit les fichiers PDF d'un dossier donné")).toBe('liste-lit-fichiers-pdf-dossier-mcp');
    expect(slugFromDescription('Météo à Montpellier')).toBe('meteo-montpellier-mcp');
    expect(slugFromDescription('???')).toBe('mon-mcp');
  });
  it('borne la longueur du nom', () => {
    expect(slugFromDescription('a'.repeat(200)).length).toBeLessThanOrEqual(44);
  });
  it('convertit en snake_case et kebab-case', () => {
    expect(toSnake('findPetsByStatus')).toBe('find_pets_by_status');
    expect(toSnake('X-Request-ID')).toBe('x_request_id');
    expect(toSnake('2fa code')).toBe('t_2fa_code');
    expect(toKebab('Swagger Petstore - OpenAPI 3.0')).toBe('swagger-petstore-openapi-3-0');
    expect(toEnvName('base dir')).toBe('BASE_DIR');
  });
  it('garantit l\'unicité', () => {
    const taken = new Set<string>();
    expect(uniqueName('body', taken)).toBe('body');
    expect(uniqueName('body', taken)).toBe('body_2');
  });
});

describe('configuration (US-01)', () => {
  it('exige ANTHROPIC_API_KEY', () => {
    expect(() => loadConfig({})).toThrow(UserError);
    expect(() => loadConfig({ ANTHROPIC_API_KEY: '  ' })).toThrow(/ANTHROPIC_API_KEY/);
  });
  it('utilise le modèle par défaut, la variable puis l\'option', () => {
    expect(loadConfig({ ANTHROPIC_API_KEY: 'k' }).model).toBe(DEFAULT_MODEL);
    expect(loadConfig({ ANTHROPIC_API_KEY: 'k', MCP_GEN_MODEL: 'm1' }).model).toBe('m1');
    expect(loadConfig({ ANTHROPIC_API_KEY: 'k', MCP_GEN_MODEL: 'm1' }, 'm2').model).toBe('m2');
  });
});
