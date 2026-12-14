/**
 * « J'ai fini mon tour » — le joueur clôt SON tour depuis sa fiche (carte
 * combat du dock) et depuis la vue combat (pied de scène joueur). L'état
 * d'entrée — Kael titulaire du tour — est amené par API au nom du MD ; la
 * spec ne pilote que le geste joueur côté UI.
 *
 * Les boutons portent l'aria-label « Terminer mon tour — … » (il prime sur
 * le texte visible pour les locateurs par rôle).
 */
import { expect } from 'playwright/test';
import { currentName, ensureKaelTurn, gm } from './combat-state';
import { playerTest, seed, sheetUrl } from './fixtures';

/** Bouton de fin de tour — aria-label complet partagé par les trois surfaces. */
const END_TURN = 'Terminer mon tour — passer au combattant suivant';

const encId = () => seed().encounterId;

/** La liste des rencontres du groupe, avec leur statut. */
async function partyEncounters(): Promise<Array<{ id: number; status: string }>> {
  const { encounters } = await gm<{ encounters: Array<{ id: number; status: string }> }>(
    'GET',
    `/api/parties/${seed().partyId}/encounters`,
  );
  return encounters;
}

playerTest.describe('Fin de tour joueur', () => {
  playerTest('la carte combat de la fiche clôt le tour', async ({ page }) => {
    await ensureKaelTurn();
    await page.goto(sheetUrl(seed().guerrier.id));

    // Votre tour : la carte annonciatrice devient carte d'action.
    const end = page.getByRole('button', { name: END_TURN });
    await expect(end).toBeVisible();
    await end.click();

    // La carte retombe à l'état calme (bouton parti) et le tour rendu au
    // gobelin — vérifié dans l'API ET sur le rail d'initiative (la carte
    // calme EST le rail : dent courante aria-current au sang).
    await expect(end).toBeHidden();
    await expect.poll(currentName, { timeout: 10_000 }).not.toBe(seed().guerrier.name);
    const rail = page.getByRole('navigation', { name: "Ordre d'initiative" });
    await expect(rail).toBeVisible();
    await expect(rail.locator('[aria-current="true"]').first()).toContainText('Gobelin');
  });

  playerTest('le pied de scène de la vue combat clôt le tour', async ({ page }) => {
    await ensureKaelTurn();
    await page.goto(`/party/${seed().partyId}/combat?enc=${encId()}`);

    const end = page.getByRole('button', { name: END_TURN });
    await expect(end).toBeVisible();
    await end.click();

    // Le pied joueur disparaît avec le tour ; la scène passe au gobelin.
    await expect(end).toBeHidden();
    await expect.poll(currentName, { timeout: 10_000 }).not.toBe(seed().guerrier.name);
  });

  playerTest(
    'un monstre placé avant tombe pendant son tour : il clôt toujours son tour',
    async ({ page }) => {
      // Soirée du 2026-12-14 (9 gobelins, 6 PJ) : le rang du tour est une POSITION
      // dans une liste qui se re-trie à chaque mort — lu seul, il glissait d'un
      // cran dès qu'un monstre placé AVANT le joueur tombait, et « J'ai fini mon
      // tour » se refusait (« Ce n'est pas ton tour »). La rencontre retient
      // désormais le combattant du tour (routes/lib/turn.ts).
      const s = seed();
      // Combat DÉDIÉ, la bande DEVANT Kael ; l'embuscade seedée passe en
      // préparation le temps de la spec (la fiche ne suit qu'un combat : le
      // sien) et revient telle quelle aux specs suivantes. Le montage ENTIER
      // vit sous le `try` : un échec en cours de route (une suspension, la
      // création du combat) laissait sinon l'embuscade en préparation aux
      // specs suivantes — et une relance ne la retrouverait pas, qui ne
      // retient que les rencontres actives.
      let created: number | null = null;
      const suspended: number[] = [];
      try {
        for (const e of await partyEncounters()) {
          if (e.status !== 'active') continue;
          await gm('PATCH', `/api/encounters/${e.id}`, { status: 'setup' });
          suspended.push(e.id);
        }
        const mine = (
          await gm<{ encounter: { id: number } }>('POST', `/api/parties/${s.partyId}/encounters`, {
            name: 'Embuscade renversée',
          })
        ).encounter.id;
        created = mine;
        const goblins = (
          await gm<{ combatants: Array<{ id: number }> }>(
            'POST',
            `/api/encounters/${mine}/combatants/monster`,
            { monsterSlug: 'gobelin', count: 2 },
          )
        ).combatants;
        await gm('POST', `/api/encounters/${mine}/combatants/player`, {
          characterId: s.guerrier.id,
        });
        await gm('PATCH', `/api/encounters/${mine}/combatants/${goblins[0].id}/initiative`, {
          initiative: 25,
        });
        type Row = { id: number; characterId: number | null };
        const { encounter: staged } = await gm<{ encounter: { combatants: Row[] } }>(
          'GET',
          `/api/encounters/${mine}`,
        );
        const kael = staged.combatants.find((c) => c.characterId === s.guerrier.id);
        if (!kael) throw new Error('E2E : Kael absent de son propre combat');
        await gm('PATCH', `/api/encounters/${mine}/combatants/${kael.id}/initiative`, {
          initiative: 20,
        });
        await gm('POST', `/api/encounters/${mine}/next-turn`); // la bande ouvre
        await gm('POST', `/api/encounters/${mine}/next-turn`); // → Kael

        await page.goto(sheetUrl(s.guerrier.id));
        const end = page.getByRole('button', { name: END_TURN });
        await expect(end).toBeVisible();

        // Le MD saisit le coup de Kael : un gobelin — placé AVANT lui dans
        // l'ordre — tombe. La fiche relit son combat par le direct : on attend
        // cette relecture, sinon la carte d'action n'aurait pas eu le temps de
        // partir et l'assertion qui suit ne prouverait rien.
        const reread = page.waitForResponse(
          (r) =>
            r.request().method() === 'GET' &&
            new URL(r.url()).pathname === `/api/encounters/${mine}`,
          { timeout: 15_000 },
        );
        await gm('PATCH', `/api/combatants/${goblins[0].id}`, { hitPoints: 0 });
        await reread;

        // Kael garde son tour : la carte d'action reste, le rail le dit courant.
        await expect(end).toBeVisible();
        const rail = page.getByRole('navigation', { name: "Ordre d'initiative" });
        await expect(rail.locator('[aria-current="true"]').first()).toContainText(s.guerrier.name);

        // Il clôt son tour : la bande reste la seule à jouer, la manche s'enroule.
        await end.click();
        await expect(end).toBeHidden();
        await expect
          .poll(async () => {
            const { encounter } = await gm<{
              encounter: {
                round: number;
                turnIndex: number;
                combatants: Array<{ id: number }>;
              };
            }>('GET', `/api/encounters/${mine}`);
            const cur = encounter.combatants[encounter.turnIndex];
            return `${encounter.round}:${cur?.id ?? '—'}`;
          })
          .toBe(`2:${goblins[1].id}`);
      } finally {
        // Chacun rend son état, quoi qu'il arrive aux autres : un combat qui
        // refuse de partir ne doit pas laisser l'embuscade en préparation.
        if (created !== null) await gm('DELETE', `/api/encounters/${created}`).catch(() => {});
        for (const id of suspended) {
          await gm('PATCH', `/api/encounters/${id}`, { status: 'active' }).catch(() => {});
        }
      }
    },
  );
});
