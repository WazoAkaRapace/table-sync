/**
 * Participants sans bloc de stats & camps : « + PNJ » ouvre le formulaire
 * rapide (nom, CA, PV, camp pré-posé à Allié), le camp se bascule depuis la
 * scène (pastille encre, tape = bascule), et le modal monstre porte le nom
 * affiché — « Renard » combat sur un bloc de stats de gobelin.
 *
 * Rencontre DÉDIÉE (jamais la rencontre seedée) : les specs suivantes
 * partagent le même monde — aucune mutation de « Embuscade gobeline ».
 */
import { expect } from 'playwright/test';
import { gmTest, seed } from './fixtures';

gmTest.describe('PNJ sans bloc & camps', () => {
  gmTest('le formulaire rapide pose un PNJ allié, la scène bascule son camp', async ({ page }) => {
    const s = seed();
    const auth = { Authorization: `Bearer ${s.gm.token}` };

    const enc = await page.request.post(`/api/parties/${s.partyId}/encounters`, {
      data: { name: 'PNJ & camps (e2e)' },
      headers: auth,
    });
    expect(enc.status()).toBe(201);
    const { encounter } = (await enc.json()) as { encounter: { id: number } };

    await page.goto(`/party/${s.partyId}/combat?enc=${encounter.id}`);

    // Banc de préparation : « + PNJ » ouvre le formulaire rapide
    await page.getByRole('button', { name: '+ PNJ' }).click();
    const dialog = page.getByRole('dialog');
    // exact : « Masquer le nom aux joueurs » contient aussi « nom »
    await dialog.getByLabel('Nom', { exact: true }).fill('Frêne');
    await dialog.getByLabel('PV max', { exact: true }).fill('22');
    await dialog.getByLabel('CA', { exact: true }).fill('14');
    // Le camp part à Allié — un participant improvisé voyage avec le groupe
    await expect(dialog.getByRole('button', { name: 'Allié' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await dialog.getByRole('button', { name: '+ Ajouter' }).click();

    // Le rail porte le participant ; un tap le met en scène
    const rail = page.getByRole('navigation', { name: "Ordre d'initiative" });
    await expect(rail.getByRole('button', { name: /Frêne/ })).toBeVisible();
    await rail.getByRole('button', { name: /Frêne/ }).click();

    // La scène porte la pastille de camp (contrôle du MD) : tape = bascule
    const pill = page.getByRole('button', { name: 'Camp : Allié' });
    await expect(pill).toBeVisible();
    // La pastille bascule d'abord CÔTÉ CLIENT (état optimiste) : son libellé ne
    // dit rien du serveur, et la lecture qui suit courait contre le PATCH —
    // qui répondait encore « ally » sur une machine rapide. On attend sa
    // réponse avant de lire.
    const flipped = page.waitForResponse(
      (r) => r.request().method() === 'PATCH' && r.url().includes('/api/combatants/'),
    );
    await pill.click();
    await expect(page.getByRole('button', { name: 'Camp : Ennemi' })).toBeVisible();
    expect((await flipped).status()).toBe(200);

    // Le serveur a bien écrit le camp
    const detail = await page.request.get(`/api/encounters/${encounter.id}`, { headers: auth });
    const { encounter: full } = (await detail.json()) as {
      encounter: { combatants: { name: string; side: string; monsterSlug: string | null }[] };
    };
    const frene = full.combatants.find((c) => c.name === 'Frêne');
    expect(frene).toBeTruthy();
    expect(frene?.side).toBe('enemy');
    expect(frene?.monsterSlug).toBeNull();
  });

  gmTest('un ajout du bestiaire se renomme et change de camp au même geste', async ({ page }) => {
    const s = seed();
    const auth = { Authorization: `Bearer ${s.gm.token}` };

    const enc = await page.request.post(`/api/parties/${s.partyId}/encounters`, {
      data: { name: 'Renommage (e2e)' },
      headers: auth,
    });
    const { encounter } = (await enc.json()) as { encounter: { id: number } };

    await page.goto(`/party/${s.partyId}/combat?enc=${encounter.id}`);
    await page.getByRole('button', { name: '+ Monstre' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('Rechercher un monstre… (gobelin, dragon,…)').fill('gobelin');
    await dialog
      .getByRole('button', { name: /Gobelin/ })
      .first()
      .click();

    // Le nom affiché PART du nom du bestiaire — le MD le remplace
    const nameField = dialog.getByLabel('Nom affiché');
    await expect(nameField).toHaveValue(/Gobelin/i);
    await nameField.fill('Renard');
    await dialog.getByRole('button', { name: 'Allié' }).click();
    await dialog.getByRole('button', { name: '+ Ajouter' }).click();

    const rail = page.getByRole('navigation', { name: "Ordre d'initiative" });
    await expect(rail.getByRole('button', { name: /Renard/ })).toBeVisible();

    const detail = await page.request.get(`/api/encounters/${encounter.id}`, { headers: auth });
    const { encounter: full } = (await detail.json()) as {
      encounter: { combatants: { name: string; side: string; monsterSlug: string | null }[] };
    };
    const renard = full.combatants.find((c) => c.name === 'Renard');
    expect(renard).toBeTruthy();
    expect(renard?.side).toBe('ally');
    expect(renard?.monsterSlug).toBe('gobelin');
  });
});
