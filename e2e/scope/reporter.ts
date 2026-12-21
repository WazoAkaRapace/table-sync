/**
 * Reporter de fin de tir — le rappel du périmètre (e2e/scope/).
 *
 * Un tir périmétré vert N'EST PAS la suite entière verte : la dernière ligne
 * d'un `playwright test` dit seulement « 12 passed ». Ce reporter ajoute, en
 * dernier, combien de specs n'ont pas été jouées et comment les jouer —
 * lisible dans le journal CI comme dans un terminal.
 *
 * Il relit la résolution mémorisée par le process principal (TS_E2E_SCOPE) :
 * la config est ré-importée ailleurs, mais un reporter n'existe QUE là.
 *
 * La config le désigne par CHEMIN (reporter: […, ['./e2e/scope/reporter.ts']])
 * et Playwright l'instancie lui-même : export par DÉFAUT d'une classe, sans
 * argument — une instance dans le tableau `reporter` est refusée.
 */
import type { FullResult, Reporter } from 'playwright/types/testReporter';
import { resolveScopeOnce, scopeReminder } from './resolve';

export default class ScopeReporter implements Reporter {
  onEnd(result: FullResult): void {
    // Une sélection vide sort avant Playwright ; un tir interrompu n'a pas
    // de bilan à brouiller.
    if (result.status === 'interrupted') return;
    const reminder = scopeReminder(resolveScopeOnce());
    if (reminder) console.log(`\n⚠ ${reminder}`);
  }
}
