import { vatFiles } from './plans.js';

/** Réponse « codegen » simulée correcte pour le plan TVA. */
export const codegenFixture = {
  files: [
    { tool: 'ht_to_ttc', ...vatFiles.ht_to_ttc },
    { tool: 'ttc_to_ht', ...vatFiles.ttc_to_ht },
  ],
};
