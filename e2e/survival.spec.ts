/**
 * Survie du guerrier (Kael) — suivi de PV courant/max, dégâts via l'UI avec
 * persistance après rechargement (PATCH débouncé → refetch), dés de vie et
 * boutons de repos.
 *
 * Les PV de départ sont LUS dans l'UI (pas codés 44) : la suite partage une
 * base, les specs doivent rester indépendantes de l'ordre et des retries.
 */
import { expect, type Locator, type Page } from 'playwright/test';
import { API_BASE } from './env';
import { fetchCharacter, playerTest, seed, sheetUrl } from './fixtures';

playerTest.describe('Survie (guerrier)', () => {
  playerTest.beforeEach(async ({ page }) => {
    await page.goto(sheetUrl(seed().guerrier.id));
    // La fiche s'ouvre par défaut sur Survie : le suivi PV est en tête.
    await expect(page.getByLabel('Points de vie actuels')).toBeVisible();
  });

  playerTest('le suivi PV affiche courant / max', async ({ page }) => {
    // Le max ne bouge jamais (seed : 44) ; le courant peut avoir été entamé
    // par une autre spec — on vérifie la présence et la cohérence 0 < cur ≤ max.
    const cur = Number(await page.getByLabel('Points de vie actuels').inputValue());
    const max = Number(await page.getByLabel('Points de vie maximum').inputValue());
    expect(max).toBe(44);
    expect(cur).toBeGreaterThan(0);
    expect(cur).toBeLessThanOrEqual(max);
  });

  playerTest('les dégâts appliqués persistent après rechargement', async ({ page }) => {
    const hpInput = page.getByLabel('Points de vie actuels');
    const before = Number(await hpInput.inputValue());
    const after = Math.max(0, before - 5);

    await page.getByRole('button', { name: 'Blesser de 5' }).first().click();
    // État local immédiat…
    await expect(hpInput).toHaveValue(String(after));

    // …puis le PATCH débouncé (1 s) atteint le serveur : on poll l'API
    // directement avant de recharger, pour ne pas courir après la persistance.
    await expect
      .poll(() => fetchCharacter(seed().guerrier.id), { timeout: 10_000 })
      .toHaveProperty('currentHp', after);

    await page.reload();
    await expect(hpInput).toHaveValue(String(after));
  });

  playerTest('dés de vie et boutons de repos sont présents', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Repos' })).toBeVisible();
    await expect(page.getByLabel('Dépenser un dé de vie')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Repos court' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Repos long' })).toBeVisible();
  });
});

playerTest.describe('Jets — modificateurs et sauvegardes en tête de Survie', () => {
  // Seed (global-setup.ts) : Kael, Guerrier niv. 5 — FOR 16, DEX 12, CON 16,
  // INT 9, SAG 12, CHA 10 ; bonus de maîtrise +3 ; aucune sauvegarde maîtrisée.
  const MODS = ['+3', '+1', '+3', '-1', '+1', '+0'];
  // FOR et CON maîtrisées (les sauvegardes de classe du guerrier) : +3 en plus.
  const SAVES_MASTERED = ['+6', '+1', '+6', '-1', '+1', '+0'];
  const strip = (page: Page) =>
    page.getByRole('table', { name: 'Modificateurs de caractéristique et jets de sauvegarde' });
  const rowCells = (page: Page, label: string) =>
    strip(page)
      .getByRole('row', { name: new RegExp(`^${label}`) })
      .locator('td');
  /** La figure de chaque cellule (le point ● et le texte de maîtrise mis à part). */
  const figures = (cells: Locator) =>
    cells.evaluateAll((tds) => tds.map((td) => (td.textContent ?? '').match(/[+-]\d+/)?.[0] ?? ''));
  const patchSaves = (saves: string[]) =>
    fetch(`${API_BASE}/api/characters/${seed().guerrier.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${seed().player.token}`,
      },
      body: JSON.stringify({ savingThrowProficiencies: saves }),
    });

  playerTest.beforeEach(async ({ page }) => {
    await page.goto(sheetUrl(seed().guerrier.id));
    await expect(page.getByRole('heading', { name: 'Jets', exact: true })).toBeVisible();
  });

  playerTest('la bande suit Vitalité, une colonne par caractéristique', async ({ page }) => {
    await expect(
      page.locator(
        '[data-tuto="survie-vitalite"] ~ [data-tuto="survie-jets"] ~ [data-tuto="survie-attaques"]',
      ),
    ).toHaveCount(1);
    await expect(strip(page).locator('thead th')).toHaveText([
      'Caractéristique',
      'FOR',
      'DEX',
      'CON',
      'INT',
      'SAG',
      'CHA',
    ]);
  });

  playerTest(
    'sans maîtrise, la sauvegarde égale le modificateur — et aucun point',
    async ({ page }) => {
      expect(await figures(rowCells(page, 'Mod.'))).toEqual(MODS);
      expect(await figures(rowCells(page, 'Sauv.'))).toEqual(MODS);
      await expect(strip(page).locator('tbody td span[aria-hidden="true"]')).toHaveCount(0);
    },
  );

  playerTest(
    'une sauvegarde maîtrisée porte le point et le bonus de maîtrise',
    async ({ page }) => {
      expect((await patchSaves(['strength', 'constitution'])).ok).toBe(true);
      try {
        await page.reload();
        await expect(page.getByRole('heading', { name: 'Jets', exact: true })).toBeVisible();
        expect(await figures(rowCells(page, 'Mod.'))).toEqual(MODS);
        expect(await figures(rowCells(page, 'Sauv.'))).toEqual(SAVES_MASTERED);
        const saves = strip(page)
          .getByRole('row', { name: /^Sauv\./ })
          .locator('td');
        await expect(saves.locator('span[aria-hidden="true"]')).toHaveCount(2);
        // La cellule dit aussi la maîtrise aux lecteurs d'écran.
        await expect(saves.first()).toContainText('maîtrise');
      } finally {
        // La base est partagée : Kael rend ses sauvegardes au seed — et un
        // refus du rendu se voit, au lieu de laisser les parcours suivants
        // hériter des maîtrises sans que rien le dise.
        expect((await patchSaves([])).ok).toBe(true);
      }
    },
  );

  playerTest('la porte ouvre l’onglet Compétences, en haut de page', async ({ page }) => {
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.getByRole('button', { name: 'Voir toutes les compétences' }).click();
    await expect(page.getByRole('heading', { name: 'Jets de sauvegarde' })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Le lien profond est consommé : l'URL ne garde pas le paramètre d'onglet.
    expect(new URL(page.url()).searchParams.get('tab')).toBeNull();
  });
});
