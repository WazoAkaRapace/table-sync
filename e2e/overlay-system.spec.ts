/**
 * Le contrat overlay (gate check:ui-overlays) — épinglage e2e.
 *
 * UNE grammaire d'ouverture pour toute fenêtre de l'app : scrim fondu
 * (`modal-scrim`), carte du bas sur mobile, CENTRÉE sur desktop (les feuilles
 * `md` comme les modales — l'idiome unifié de feat/ui-overlay-system), Échap
 * qui ferme, focus piégé puis restitué. Sujets : la feuille Portage max
 * (BottomSheet md de l'onglet Stats) et la feuille d'incantation (Modal de
 * l'onglet Sorts) — deux variantes du contrat, un seul comportement.
 */
import { expect, Page } from 'playwright/test';
import { openTab, playerTest, seed, sheetUrl } from './fixtures';

/** Le centre du panneau dialog vs le centre du viewport (tolérance 20 px). */
async function expectCentered(page: Page, name: string) {
  const vp = page.viewportSize() ?? { width: 0, height: 0 };
  const box = await page.getByRole('dialog', { name }).boundingBox();
  expect(box).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  expect(Math.abs(cx - vp.width / 2)).toBeLessThanOrEqual(20);
  expect(Math.abs(cy - vp.height / 2)).toBeLessThanOrEqual(20);
}

/** Le scrim du contrat porte LE fondu d'ouverture (pas un noir qui saute). */
async function expectScrimAnimated(page: Page) {
  const animation = await page
    .locator('.modal-scrim')
    .first()
    .evaluate((el) => getComputedStyle(el).animationName);
  expect(animation).toBe('scrim-in');
}

playerTest.describe('Contrat overlay (feuilles et modales)', () => {
  playerTest(
    'feuille md : bas sur mobile, centrée sur desktop, scrim fondu, Échap',
    async ({ page }) => {
      await page.goto(sheetUrl(seed().player.id));
      await openTab(page, 'Caractéristiques');
      await page.getByRole('button', { name: 'Modifier le multiplicateur de portage' }).click();
      const sheet = page.getByRole('dialog', { name: 'Portage maximum' });
      await expect(sheet).toBeVisible();
      await expectScrimAnimated(page);

      // Mobile (390×844) : la carte vit dans la moitié BASSE (idiome du bas).
      const box = await sheet.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.y + box!.height / 2).toBeGreaterThan(844 / 2);

      // Desktop : la MÊME feuille ouverte se recentre (un seul idiome).
      await page.setViewportSize({ width: 1280, height: 800 });
      await expectCentered(page, 'Portage maximum');

      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
    },
  );

  playerTest(
    'modale : centrée sur desktop, focus piégé puis restitué à la fermeture',
    async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(sheetUrl(seed().player.id));
      await openTab(page, 'Sorts');
      const opener = page.getByRole('button', { name: 'Lancer Flamme sacrée' });
      await opener.click();
      const cast = page.getByRole('dialog', { name: 'Lancer Flamme sacrée' });
      await expect(cast).toBeVisible();
      await expectScrimAnimated(page);
      await expectCentered(page, 'Lancer Flamme sacrée');

      // Le piège : trois Tab plus loin, le focus vit ENCORE dans la fenêtre.
      for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
      const inside = await cast.evaluate((el) => el.contains(document.activeElement));
      expect(inside).toBe(true);

      // Échap ferme et RESTITUE le focus au déclencheur.
      await page.keyboard.press('Escape');
      await expect(cast).toHaveCount(0);
      await expect(opener).toBeFocused();
    },
  );
});
