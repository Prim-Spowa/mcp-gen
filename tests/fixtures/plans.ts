import type { Plan } from '../../src/plan/schema.js';

/** Plan de référence « calcul de TVA » (besoin n° 3 du jeu d'essai). */
export const vatPlan: Plan = {
  serverName: 'tva-mcp',
  description: 'Calcule les montants HT et TTC pour un taux de TVA donné.',
  tools: [
    {
      name: 'ht_to_ttc',
      description: 'Convertit un montant hors taxes en montant toutes taxes comprises.',
      params: [
        { name: 'amount', type: 'number', description: 'Montant HT', required: true },
        { name: 'rate', type: 'number', description: 'Taux de TVA en pourcentage (défaut 20)', required: false },
      ],
      readOnly: true,
      envVars: [],
      dataHandled: 'Aucune donnée lue ni envoyée : calcul local.',
    },
    {
      name: 'ttc_to_ht',
      description: 'Convertit un montant toutes taxes comprises en montant hors taxes.',
      params: [
        { name: 'amount', type: 'number', description: 'Montant TTC', required: true },
        { name: 'rate', type: 'number', description: 'Taux de TVA en pourcentage (défaut 20)', required: false },
      ],
      readOnly: true,
      envVars: [],
      dataHandled: 'Aucune donnée lue ni envoyée : calcul local.',
    },
  ],
  envVars: [],
  dependencies: [],
};

/** Implémentations et tests « comme les écrirait le LLM » pour le plan TVA. */
export const vatFiles = {
  ht_to_ttc: {
    impl: `import type { Args } from '../schemas/ht_to_ttc.js';
import type { ToolResult } from '../lib/types.js';

/** Convertit un montant HT en TTC. */
export async function run(args: Args): Promise<ToolResult> {
  const rate = args.rate ?? 20;
  if (rate < 0) throw new Error('Le taux doit être positif.');
  const ttc = Math.round(args.amount * (1 + rate / 100) * 100) / 100;
  return { ht: args.amount, rate, ttc };
}
`,
    test: `import { describe, expect, it } from 'vitest';
import { run } from '../src/impl/ht_to_ttc.js';

describe('ht_to_ttc', () => {
  it('applique 20 % par défaut', async () => {
    expect(await run({ amount: 100 })).toEqual({ ht: 100, rate: 20, ttc: 120 });
  });
  it('refuse un taux négatif', async () => {
    await expect(run({ amount: 100, rate: -1 })).rejects.toThrow();
  });
});
`,
  },
  ttc_to_ht: {
    impl: `import type { Args } from '../schemas/ttc_to_ht.js';
import type { ToolResult } from '../lib/types.js';

/** Convertit un montant TTC en HT. */
export async function run(args: Args): Promise<ToolResult> {
  const rate = args.rate ?? 20;
  const ht = Math.round((args.amount / (1 + rate / 100)) * 100) / 100;
  return { ttc: args.amount, rate, ht };
}
`,
    test: `import { expect, it } from 'vitest';
import { run } from '../src/impl/ttc_to_ht.js';

it('convertit 120 TTC en 100 HT', async () => {
  expect(await run({ amount: 120 })).toEqual({ ttc: 120, rate: 20, ht: 100 });
});
`,
  },
};
