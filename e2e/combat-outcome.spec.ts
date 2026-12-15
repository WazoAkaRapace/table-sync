/**
 * Issue du combat — « ⏹ Fin » ouvre la feuille de choix du MD : un tap FERME
 * le combat avec cette issue (une requête) ; la marque reste sur la scène et
 * au registre ; le MD la reprend, l'efface ou la renseigne après coup ; le
 * joueur la lit, sans porte. Rencontres DÉDIÉES (créées, pilotées,
 * supprimées) : l'état seedé ne bouge pas.
 */
import { expect, type Page } from 'playwright/test';
import { gm } from './combat-state';
import { gmTest, playerTest, seed } from './fixtures';

interface Detail {
  encounter: {
    id: number;
    status: string;
    outcome: string | null;
    endedAt: string | null;
    combatants: { id: number; type: string }[];
  };
}

/** Une rencontre DÉDIÉE, ACTIVE, où le combattant du premier rang tient le tour. */
async function activeFight(created: number[], name: string): Promise<number> {
  const s = seed();
  const { encounter } = await gm<{ encounter: { id: number } }>(
    'POST',
    `/api/parties/${s.partyId}/encounters`,
    { name },
  );
  created.push(encounter.id);
  await gm('POST', `/api/encounters/${encounter.id}/combatants/player`, {
    characterIds: [s.guerrier.id],
  });
  const d = await gm<Detail>('GET', `/api/encounters/${encounter.id}`);
  for (const [rank, c] of d.encounter.combatants.entries()) {
    await gm('PATCH', `/api/encounters/${encounter.id}/combatants/${c.id}/initiative`, {
      initiative: 20 - rank,
    });
  }
  await gm('POST', `/api/encounters/${encounter.id}/next-turn`); // préparation → actif
  return encounter.id;
}

async function openFight(page: Page, id: number): Promise<void> {
  await page.goto(`/party/${seed().partyId}/combat?enc=${id}`);
  await expect(page.getByRole('navigation', { name: "Ordre d'initiative" })).toBeVisible();
}

/** La tuile d'une issue, par son libellé EXACT (la tuile porte aussi son aide). */
const tile = (page: Page, label: string) =>
  page.getByRole('dialog').getByText(label, { exact: true });

gmTest.describe('Issue du combat (MD)', () => {
  const created: number[] = [];

  gmTest.afterEach(async () => {
    for (const id of created.splice(0)) await gm('DELETE', `/api/encounters/${id}`);
  });

  gmTest('« ⏹ Fin » demande l’issue, et le tap ferme le combat avec elle', async ({ page }) => {
    const id = await activeFight(created, 'Issue — feuille de clôture');
    await openFight(page, id);

    // La feuille se ferme sans rien toucher : le combat continue.
    await page.getByRole('button', { name: '⏹ Fin' }).click();
    const sheet = page.getByRole('dialog', { name: 'Issue du combat' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('Issue — feuille de clôture')).toBeVisible();
    await expect(sheet.getByText('Tour 1')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    expect((await gm<Detail>('GET', `/api/encounters/${id}`)).encounter.status).toBe('active');

    // Six issues, du triomphe au désastre.
    await page.getByRole('button', { name: '⏹ Fin' }).click();
    const tiles = sheet.getByRole('group', { name: "Choisir l'issue du combat" });
    await expect(tiles.getByRole('button')).toHaveCount(6);
    await expect(tiles.getByRole('button').nth(0)).toContainText('Victoire épique');
    await expect(tiles.getByRole('button').nth(5)).toContainText('Défaite terrible');
    // Au choix, aucune tuile n'est « pressée » : le tap est l'action.
    await expect(tiles.locator('[aria-pressed="true"]')).toHaveCount(0);
    await tile(page, 'Victoire épique').click();
    await expect(sheet).toBeHidden();

    // La marque sur la scène, sous le pilier « Terminée » — et pour le MD,
    // la pastille est le contrôle.
    await expect(page.getByText('Terminée · tour 1').first()).toBeVisible();
    const pill = page.getByRole('button', { name: "Modifier l'issue : Victoire épique" });
    await expect(pill).toBeVisible();

    // Vérité API : clôturé AVEC son issue, horodaté — d'un seul mouvement.
    const d = await gm<Detail>('GET', `/api/encounters/${id}`);
    expect(d.encounter.status).toBe('ended');
    expect(d.encounter.outcome).toBe('epic_win');
    expect(d.encounter.endedAt).toBeTruthy();

    // La marque survit à un rechargement : le lien profond a été consommé, la
    // page revient au registre — l'historique porte l'issue, et la scène la
    // retrouve à l'ouverture.
    await page.reload();
    const row = page.getByRole('button', {
      name: 'Ouvrir la rencontre Issue — feuille de clôture',
    });
    await expect(row).toContainText('Terminée · Victoire épique · tour 1');
    await row.click();
    await expect(pill).toBeVisible();
  });

  gmTest('le registre garde l’issue, le MD la reprend ou l’efface', async ({ page }) => {
    const id = await activeFight(created, 'Issue — registre');
    await openFight(page, id);
    await page.getByRole('button', { name: '⏹ Fin' }).click();
    await tile(page, 'Fuite').click();
    const pill = page.getByRole('button', { name: "Modifier l'issue : Fuite" });
    await expect(pill).toBeVisible();

    // Le registre — l'historique — porte l'issue sur sa ligne terminée.
    await page.getByRole('button', { name: 'Retour' }).click();
    const row = page.getByRole('button', { name: 'Ouvrir la rencontre Issue — registre' });
    await expect(row).toContainText('Terminée · Fuite · tour 1');

    // Reprise : la feuille de correction montre l'issue courante, un tap la
    // remplace.
    await row.click();
    await pill.click();
    const sheet = page.getByRole('dialog', { name: "Modifier l'issue" });
    await expect(sheet.getByRole('button', { name: /Fuite/, pressed: true })).toBeVisible();
    await tile(page, 'Défaite').click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: "Modifier l'issue : Défaite" })).toBeVisible();
    expect((await gm<Detail>('GET', `/api/encounters/${id}`)).encounter.outcome).toBe('loss');

    // Effacer : la porte « Renseigner l'issue » reste offerte au MD.
    await page.getByRole('button', { name: "Modifier l'issue : Défaite" }).click();
    await sheet.getByRole('button', { name: "Effacer l'issue" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: "Renseigner l'issue du combat" })).toBeVisible();
    const cleared = await gm<Detail>('GET', `/api/encounters/${id}`);
    expect(cleared.encounter.outcome).toBeNull();
    expect(cleared.encounter.status).toBe('ended');
  });

  gmTest('« Terminer sans préciser » clôt sans issue, la porte reste ouverte', async ({ page }) => {
    const id = await activeFight(created, 'Issue — sans préciser');
    await openFight(page, id);
    await page.getByRole('button', { name: '⏹ Fin' }).click();
    const sheet = page.getByRole('dialog', { name: 'Issue du combat' });
    await sheet.getByRole('button', { name: 'Terminer sans préciser' }).click();
    await expect(sheet).toBeHidden();

    // Clos, horodaté, sans issue — et la porte de renseignement attend le MD.
    const d = await gm<Detail>('GET', `/api/encounters/${id}`);
    expect(d.encounter.status).toBe('ended');
    expect(d.encounter.outcome).toBeNull();
    expect(d.encounter.endedAt).toBeTruthy();
    const door = page.getByRole('button', { name: "Renseigner l'issue du combat" });
    await expect(door).toBeVisible();

    // Renseigner après coup : rien n'est pressé, rien à effacer.
    await door.click();
    const edit = page.getByRole('dialog', { name: "Modifier l'issue" });
    await expect(edit.locator('[aria-pressed="true"]')).toHaveCount(0);
    await expect(edit.getByRole('button', { name: "Effacer l'issue" })).toHaveCount(0);
    await tile(page, 'Sans suite').click();
    await expect(edit).toBeHidden();
    await expect(page.getByRole('button', { name: "Modifier l'issue : Sans suite" })).toBeVisible();
  });

  gmTest(
    'l’issue reste reprise quand le combat terminé est vidé de ses combattants',
    async ({ page }) => {
      const id = await activeFight(created, 'Issue — combat vidé');
      await gm('PATCH', `/api/encounters/${id}`, { status: 'ended', outcome: 'flee' });
      // Rien n'interdit de vider un combat terminé : son dernier combattant
      // se retire (un groupe part entier).
      const d = await gm<Detail>('GET', `/api/encounters/${id}`);
      await gm('DELETE', `/api/combatants/${d.encounter.combatants[0].id}`);
      const emptied = await gm<Detail>('GET', `/api/encounters/${id}`);
      expect(emptied.encounter.combatants).toHaveLength(0);

      // Plus de panneau de scène : le banc vide garde le pilier ET la marque —
      // la pastille reste le contrôle du MD.
      await openFight(page, id);
      await expect(page.getByText('Aucun combattant', { exact: true })).toBeVisible();
      await expect(page.getByText('Terminée · tour 1').first()).toBeVisible();
      const pill = page.getByRole('button', { name: "Modifier l'issue : Fuite" });
      await expect(pill).toBeVisible();
      await pill.click();
      await tile(page, 'Défaite').click();
      await expect(page.getByRole('button', { name: "Modifier l'issue : Défaite" })).toBeVisible();
      expect((await gm<Detail>('GET', `/api/encounters/${id}`)).encounter.outcome).toBe('loss');
    },
  );

  gmTest('une sauvegarde lente ne ferme pas une feuille rouverte', async ({ page }) => {
    const id = await activeFight(created, 'Issue — feuille rouverte');
    await openFight(page, id);
    // La sauvegarde de l'issue met du temps à répondre.
    await page.route(`**/api/encounters/${id}`, async (route) => {
      if (route.request().method() !== 'PATCH') return route.continue();
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.getByRole('button', { name: '⏹ Fin' }).click();
    const saved = page.waitForResponse(
      (res) => res.url().includes(`/api/encounters/${id}`) && res.request().method() === 'PATCH',
    );
    await tile(page, 'Victoire épique').click();

    // Pendant la requête : le MD ferme la feuille, puis la rouvre.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button', { name: '⏹ Fin' }).click();
    const reopened = page.getByRole('dialog', { name: 'Issue du combat' });
    await expect(reopened).toBeVisible();

    // La réponse arrive : le combat est clos avec l'issue choisie — et la
    // feuille ROUVERTE reste, ses choix se réactivent.
    expect((await saved).ok()).toBe(true);
    await expect(tile(page, 'Fuite')).toBeEnabled();
    await expect(reopened).toBeVisible();
    expect((await gm<Detail>('GET', `/api/encounters/${id}`)).encounter.outcome).toBe('epic_win');
  });
});

playerTest.describe('Issue du combat (joueur)', () => {
  const created: number[] = [];

  playerTest.afterEach(async () => {
    for (const id of created.splice(0)) await gm('DELETE', `/api/encounters/${id}`);
  });

  playerTest('le joueur lit l’issue, sans porte', async ({ page }) => {
    const withOutcome = await activeFight(created, 'Issue — vue joueur');
    await gm('PATCH', `/api/encounters/${withOutcome}`, { status: 'ended', outcome: 'epic_win' });
    await openFight(page, withOutcome);
    await expect(page.getByText('Victoire épique', { exact: true })).toBeVisible();
    await expect(page.getByText('Terminée · tour 1').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /issue/i })).toHaveCount(0);

    // Sans issue : le joueur n'a rien à lire — la porte de renseignement
    // n'appartient qu'au MD.
    const bare = await activeFight(created, 'Issue — vue joueur sans issue');
    await gm('PATCH', `/api/encounters/${bare}`, { status: 'ended' });
    await openFight(page, bare);
    await expect(page.getByText('Terminée · tour 1').first()).toBeVisible();
    await expect(page.getByText("Renseigner l'issue", { exact: true })).toHaveCount(0);
  });
});
