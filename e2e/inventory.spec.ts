/**
 * Inventaire du guerrier (Kael) — charge de la fiche, puces de dégâts
 * calculées par le moteur de règles partagé, et pipeline
 * mutation react-query → invalidation → refetch via le bouton quantité +.
 */

import type { Page } from 'playwright/test';
import { expect } from 'playwright/test';
import { openTab, playerTest, seed, sheetUrl } from './fixtures';

/** Déploie un groupe de catégories replié de l'inventaire (en-têtes sans espaces : « ▼Arme(3)… kg »). */
async function expandCategory(page: Page, label: string) {
  const header = page
    .locator('button[aria-expanded="false"]')
    .filter({ hasText: new RegExp(`${label}\\s*\\(\\s*\\d+\\s*\\)`) })
    .first();
  await header.click();
}

playerTest.describe('Inventaire (guerrier)', () => {
  playerTest.beforeEach(async ({ page }) => {
    await page.goto(sheetUrl(seed().guerrier.id));
    await expect(page.getByText(seed().guerrier.name).first()).toBeVisible();
    await openTab(page, 'Inventaire');
    // L'onglet est monté quand la bourse (en tête d'inventaire) apparaît.
    await expect(page.getByRole('button', { name: /Bourse/ })).toBeVisible();
  });

  playerTest('la bourse affiche l’or du personnage', async ({ page }) => {
    // Seed : 31 PO pour Kael.
    await expect(page.getByRole('button', { name: /Bourse \(31 PO/ })).toBeVisible();
  });

  playerTest('la bourse encaisse, dépense et rend la monnaie', async ({ page }) => {
    // Départ : 31 PO (laissé par le test précédent). Le parcours du changeur :
    // encaisser, dépenser avec casse de pièce, fonds insuffisants.
    const bourseCard = page.locator('[data-tuto="inv-bourse"]');
    const modal = page.getByRole('dialog');

    // On déploie la carte une bonne fois — elle reste ouverte entre les passages.
    await bourseCard.getByRole('button', { name: /Bourse \(/ }).click();

    // --- Encaisser 2 PO : 31 → 33 PO ---
    await bourseCard.getByRole('button', { name: '＋ Encaisser' }).click();
    await modal.getByLabel('Quantité de PO').fill('2');
    await modal.getByRole('button', { name: 'Encaisser 2 PO' }).click();
    await expect(page.getByRole('button', { name: /Bourse \(33 PO/ })).toBeVisible();

    // --- Dépenser 5 PA sans menue monnaie : 1 PO cassée en 10 PA ---
    await bourseCard.getByRole('button', { name: '− Dépenser' }).click();
    await modal.getByLabel('Quantité de PA').fill('5');
    // Le grand livre montre la bourse réelle, pas une conversion canonique.
    await expect(modal.getByText('32 PO · 5 PA')).toBeVisible();
    await expect(modal.getByText(/1 PO cassée en 10 PA/)).toBeVisible();
    await modal.getByRole('button', { name: 'Dépenser 5 PA' }).click();
    await expect(page.getByRole('button', { name: /Bourse \(32 PO/ })).toBeVisible();

    // --- Fonds insuffisants : le manque s'affiche, le CTA se verrouille ---
    await bourseCard.getByRole('button', { name: '− Dépenser' }).click();
    await modal.getByLabel('Quantité de PP').fill('999');
    await expect(modal.getByText(/Il manque/)).toBeVisible();
    await expect(modal.getByRole('button', { name: /^Dépenser/ })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();

    // --- Vider un champ le compte comme 0 (#107) : renoncer aux PA sans
    // décaisser — le brouillon ne garde PAS la valeur effacée ---
    await bourseCard.getByRole('button', { name: '− Dépenser' }).click();
    await modal.getByLabel('Quantité de PA').fill('10');
    await modal.getByLabel('Quantité de PO').fill('1');
    await expect(modal.getByRole('button', { name: 'Dépenser 1 PO · 10 PA' })).toBeVisible();
    // Le joueur efface les PA au complet — la dépense retombe à 1 PO.
    await modal.getByLabel('Quantité de PA').fill('');
    await expect(modal.getByRole('button', { name: 'Dépenser 1 PO', exact: true })).toBeVisible();
    await expect(modal.getByText('31 PO · 5 PA')).toBeVisible(); // grand livre « Après »
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();

    // --- Corriger : remet la bourse au seed (31 PO) pour les specs suivantes ---
    await bourseCard.getByRole('button', { name: '− Dépenser' }).click();
    await modal.getByRole('button', { name: 'Corriger', exact: true }).click();
    await expect(modal.getByLabel('Quantité de PO')).toHaveValue('32'); // draft pré-rempli
    await modal.getByLabel('Quantité de PA').fill('0');
    await modal.getByLabel('Quantité de PO').fill('31');
    await modal.getByRole('button', { name: 'Corriger la bourse' }).click();
    await expect(page.getByRole('button', { name: /Bourse \(31 PO/ })).toBeVisible();
  });

  playerTest('les boutons ± de la bourse ajustent une pièce à la fois', async ({ page }) => {
    // Départ : 31 PO (remis par le test précédent). Moins à gauche, plus à
    // droite — un ajustement direct d'une pièce, sans passer par le modal.
    const bourseCard = page.locator('[data-tuto="inv-bourse"]');
    await bourseCard.getByRole('button', { name: /Bourse \(/ }).click();

    // Poche vide : le moins de PC (0 au seed) est verrouillé.
    await expect(bourseCard.getByRole('button', { name: 'Diminuer PC' })).toBeDisabled();

    // ＋ PO : 31 → 32, le chiffre suit sans recharger.
    await bourseCard.getByRole('button', { name: 'Augmenter PO' }).click();
    await expect(page.getByRole('button', { name: /Bourse \(32 PO/ })).toBeVisible();

    // − PO : retour à 31 pour les specs suivantes.
    await bourseCard.getByRole('button', { name: 'Diminuer PO' }).click();
    await expect(page.getByRole('button', { name: /Bourse \(31 PO/ })).toBeVisible();
  });

  playerTest('une arme déploie ses dégâts calculés (FOR 16 → 1d8+3)', async ({ page }) => {
    await expandCategory(page, 'Arme');
    const rowButton = page.getByRole('button', { name: 'Épée longue, 1 exemplaire' });
    await rowButton.click(); // déploie description + puces 🎯 ⚔
    // Les puces vivent dans le panneau déplié (frère du bouton, même <li>).
    const row = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('button', { name: 'Épée longue, 1 exemplaire' }) });
    await expect(row).toContainText('1d8+3');
  });

  playerTest('le bouton + incrémente la quantité côté serveur', async ({ page }) => {
    await expandCategory(page, 'Objet magique');
    await expect(
      page.getByRole('button', { name: /Potion de soin, \d+ exemplaires/ }),
    ).toBeVisible();

    // Valeur de départ lue dans l'UI (retry-safe : la ligne repart de l'état
    // laissé par la tentative précédente).
    const qtyInput = page.getByLabel('Quantité de Potion de soin').filter({ visible: true });
    const before = Number(await qtyInput.inputValue());

    // Le stepper existe en double dans le DOM (mobile + desktop masqué) —
    // on ne clique que l'instance visible au viewport 390.
    const plus = page
      .getByRole('button', { name: 'Augmenter Potion de soin' })
      .filter({ visible: true });
    await plus.click();

    // Le champ ne repasse par la valeur servie qu'après le PATCH →
    // invalidation → refetch : preuve du aller-retour, pas d'un état local.
    await expect(qtyInput).toHaveValue(String(before + 1));
  });

  playerTest(
    'déplacer un objet vers un contenant l’affiche UNE seule fois (#359)',
    async ({ page }) => {
      const charId = seed().guerrier.id;
      const auth = { authorization: `Bearer ${seed().player.token}` };

      // Contenant dédié créé par API (le test ne compte pas sur un conteneur
      // du seed) — la suppression finale renvoie le contenu au porté, donc un
      // re-jeu du spec repart toujours d'une Potion sur le porté.
      const created = await page.request.post(`/api/characters/${charId}/locations`, {
        headers: auth,
        data: { name: 'Coffre #359', type: 'container', capacityKg: 50, ownWeightKg: 5 },
      });
      expect(created.status()).toBe(201);
      const chestId = (await created.json()).location.id as number;

      await page.goto(sheetUrl(charId));
      await openTab(page, 'Inventaire');
      await expect(page.getByRole('button', { name: /Bourse/ })).toBeVisible();

      // Déplier la rangée Potion de soin et viser le conteneur. La quantité
      // est lue DANS l'UI : la spec « bouton + » ci-dessus peut l'avoir
      // incrémentée (un seul monde seedé pour toute la campagne de specs).
      await expandCategory(page, 'Objet magique');
      const qtyBefore = Number(
        await page.getByLabel('Quantité de Potion de soin').filter({ visible: true }).inputValue(),
      );
      await page.getByRole('button', { name: `Potion de soin, ${qtyBefore} exemplaires` }).click();
      const moveSelect = page.getByLabel('Déplacer Potion de soin vers un autre emplacement');
      await moveSelect.selectOption({ label: 'Coffre #359' });

      // Déménagement COMPLET (toutes les unités) → la ligne source disparaît
      // côté serveur. Sans removedSourceId dans la réponse, l'entrée restait
      // dans le cache sous le porté : objet affiché en double jusqu'au
      // rechargement (l'écho WS de l'acteur est supprimé).
      const qtyInput = page.getByLabel(`Quantité à déplacer (max ${qtyBefore})`);
      await qtyInput.fill(String(qtyBefore));
      await page.getByRole('button', { name: 'Déplacer', exact: true }).click();

      // Onglet Porté : plus aucune Potion (la ligne d'origine a bien été
      // retirée du cache, pas seulement cachée par le filtre d'onglet).
      await expect(
        page.getByRole('button', { name: /Potion de soin, \d+ exemplaires?/ }),
      ).toHaveCount(0);

      // Onglet du conteneur : exactement UNE pile rassemblant toutes les unités.
      await page
        .getByRole('button', { name: /Coffre #359/ })
        .first()
        .click();
      await expandCategory(page, 'Objet magique');
      await expect(
        page.getByRole('button', { name: `Potion de soin, ${qtyBefore} exemplaires` }),
      ).toHaveCount(1);

      // Ménage pour les specs suivantes : le conteneur (et sa pile) retourne
      // au porté — le seed de la Potion reste intact.
      await page.request.delete(`/api/locations/${chestId}`, { headers: auth });
    },
  );
});
