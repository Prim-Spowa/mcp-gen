import { describe, expect, it } from 'vitest';
import { formatPlan } from '../../src/plan/display.js';
import { planFromDescription } from '../../src/plan/planner.js';
import { LlmPlanSchema, PlanSchema } from '../../src/plan/schema.js';
import { FakeLlm } from '../../src/llm/fake.js';
import { vatPlan } from '../fixtures/plans.js';

describe('schéma du plan', () => {
  it('accepte un plan valide', () => {
    expect(PlanSchema.parse(vatPlan)).toEqual(vatPlan);
  });
  it('refuse les noms d\'outils en double ou mal formés', () => {
    const dup = { ...vatPlan, tools: [vatPlan.tools[0], vatPlan.tools[0]] };
    expect(PlanSchema.safeParse(dup).success).toBe(false);
    const bad = { ...vatPlan, tools: [{ ...vatPlan.tools[0]!, name: 'HtToTtc' }] };
    expect(PlanSchema.safeParse(bad).success).toBe(false);
  });
  it('refuse une variable d\'environnement non déclarée', () => {
    const plan = { ...vatPlan, tools: [{ ...vatPlan.tools[0]!, envVars: ['API_KEY'] }] };
    const r = PlanSchema.safeParse(plan);
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain('API_KEY');
  });
  it('refuse un plan sans outil', () => {
    expect(PlanSchema.safeParse({ ...vatPlan, tools: [] }).success).toBe(false);
  });
});

describe('planificateur (US-03, US-04)', () => {
  it('impose le nom de projet choisi et valide la réponse du modèle', async () => {
    const llm = new FakeLlm({ plan: () => ({ ...vatPlan, serverName: 'autre-nom' }) });
    const plan = await planFromDescription(llm, 'calcul de TVA', 'tva-mcp');
    expect(plan.serverName).toBe('tva-mcp');
    expect(llm.requests[0]?.schema).toBe(LlmPlanSchema);
    expect(llm.requests[0]?.prompt).toContain('calcul de TVA');
  });
  it('rejette une réponse non conforme', async () => {
    const llm = new FakeLlm({ plan: () => ({ serverName: 'x' }) });
    await expect(planFromDescription(llm, 'calcul de TVA', 'tva-mcp')).rejects.toThrow();
  });
  it('affiche un plan lisible', () => {
    const text = formatPlan({
      ...vatPlan,
      envVars: [{ name: 'API_TOKEN', description: 'Jeton', secret: true, required: true }],
      tools: [{ ...vatPlan.tools[0]!, envVars: ['API_TOKEN'] }],
    });
    expect(text).toContain('ht_to_ttc');
    expect(text).toContain('amount: number, rate?: number');
    expect(text).toContain('API_TOKEN 🔒 secret');
  });
});
