/**
 * Préparation du COULOIR « table » (scripts/run-e2e.ts, deux couloirs en
 * parallèle sur une stack).
 *
 * Rien à semer : la campagne ENTière — le groupe principal et le second groupe
 * de l'écran de table — est semée par la préparation du couloir principal
 * (global-setup.ts), qui tourne pendant que celle-ci attend. La spec de
 * l'écran de table a seulement besoin de savoir quand « e2e/.seed-table.json »
 * existe : écrit en DERNIER par global-setup.ts, il dit que tout l'est.
 *
 * Lancé seul (`npx playwright test e2e/table-screen.spec.ts`), le couloir
 * n'existe pas : la config garde global-setup.ts.
 */
import { access } from 'node:fs/promises';
import path from 'node:path';

const seedPath = path.resolve(process.cwd(), 'e2e', '.seed-table.json');

export default async function globalSetup(): Promise<void> {
  const deadline = Date.now() + 180_000;
  for (;;) {
    try {
      await access(seedPath);
      return;
    } catch {
      /* pas encore écrit */
    }
    if (Date.now() > deadline) {
      throw new Error(
        `E2E (couloir table) : ${seedPath} jamais écrit — la préparation du couloir principal (e2e/global-setup.ts) a-t-elle échoué ?`,
      );
    }
    await new Promise((done) => setTimeout(done, 250));
  }
}
