import { describe, expect, it } from 'vitest';
import { entropy, scanForSecrets, undeclaredEnvVars } from '../../src/security/secrets.js';
import { vatPlan } from '../fixtures/plans.js';

describe('détection de secrets (US-08)', () => {
  it('détecte les clés connues sans les afficher en entier', () => {
    const key = `sk-ant-api03-${'A1b2C3d4'.repeat(5)}`;
    const findings = scanForSecrets({ 'src/impl/a.ts': `const k = "${key}";` });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.rule).toBe('Clé API Anthropic');
    expect(findings[0]?.excerpt).not.toContain(key);
  });
  it('détecte un jeton GitHub et une clé AWS', () => {
    const files = { 'src/x.ts': `const a = "ghp_${'a'.repeat(36)}";\nconst b = "AKIA${'B'.repeat(16)}";` };
    expect(scanForSecrets(files).map((f) => f.rule)).toEqual(['Jeton GitHub', "Clé d'accès AWS"]);
  });
  it('détecte une affectation suspecte à forte entropie', () => {
    const findings = scanForSecrets({ 'src/x.ts': 'const apiToken = "q8Zr2LmP0wXv7NcT4kHs";' });
    expect(findings[0]?.rule).toContain('apiToken');
  });
  it('ignore les valeurs factices et les lectures d\'environnement', () => {
    const files = {
      'tests/x.test.ts': "vi.stubEnv('API_TOKEN', 'test-token');\nconst password = 'fake-password-123456';",
      'src/x.ts': "const token = requireEnv('API_TOKEN');",
    };
    expect(scanForSecrets(files)).toEqual([]);
  });
  it('retrouve la clé exacte du générateur', () => {
    const findings = scanForSecrets({ 'README.md': 'clé : maCleSuperSecrete' }, ['maCleSuperSecrete']);
    expect(findings).toHaveLength(1);
  });
  it('calcule l\'entropie', () => {
    expect(entropy('aaaa')).toBe(0);
    expect(entropy('abcd')).toBe(2);
  });
});

describe('variables d\'environnement non déclarées', () => {
  it('signale les variables lues par le code mais absentes du plan', () => {
    const files = {
      'src/impl/a.ts': "const a = process.env.SECRET_X; const b = requireEnv('BASE_DIR'); const c = process.env['PORT'];",
      'tests/a.test.ts': "vi.stubEnv('AUTRE', 'x'); process.env.AUTRE;",
    };
    expect(undeclaredEnvVars(files, vatPlan)).toEqual([
      { file: 'src/impl/a.ts', name: 'SECRET_X' },
      { file: 'src/impl/a.ts', name: 'BASE_DIR' },
    ]);
  });
});
