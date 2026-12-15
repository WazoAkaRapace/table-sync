/**
 * Verrou d'écran global : dès la connexion, l'app demande à l'OS de garder
 * l'écran allumé, sur toutes les pages — la tablette du MD posée face aux
 * joueurs vit des heures sans un tap. Activé par défaut, la préférence se
 * coupe depuis « Mon compte » (par compte, tous appareils) et prend à chaud.
 * La vraie veille dépend du matériel et du mode du navigateur : on la
 * remplace par un témoin qui journalise demandes ET libérations — on teste
 * QUI demande, QUAND, et qui libère, pas le matériel.
 */
import { expect, type Page } from 'playwright/test';
import { gmTest, seed } from './fixtures';

/** Témoin de veille : `__wakeCalls` (demandes) et `__wakeReleases` (libérations). */
async function stubWakeLock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: string[] = [];
    const releases: string[] = [];
    const w = window as unknown as { __wakeCalls: string[]; __wakeReleases: string[] };
    w.__wakeCalls = calls;
    w.__wakeReleases = releases;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: (type: string) => {
          calls.push(type);
          return Promise.resolve({
            released: false,
            release: () => {
              releases.push(type);
              return Promise.resolve();
            },
            addEventListener() {},
            removeEventListener() {},
          });
        },
      },
    });
  });
}

const wakeCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __wakeCalls: string[] }).__wakeCalls);
const wakeReleases = (page: Page) =>
  page.evaluate(() => (window as unknown as { __wakeReleases: string[] }).__wakeReleases);

/**
 * Remet la préférence sur « activée » quel que soit l'état laissé par un
 * essai précédent — elle vit au serveur et survit aux retries du test.
 */
async function ensureWakeLockEnabled(page: Page): Promise<void> {
  const section = page.locator('section', { has: page.locator('#account-wakelock-title') });
  await expect(section).toBeVisible();
  const turnOn = section.getByRole('button', { name: "Garder l'écran allumé", exact: true });
  if (await turnOn.isVisible().catch(() => false)) {
    await turnOn.click();
    await expect(
      section.getByRole('button', { name: "Ne plus garder l'écran allumé" }),
    ).toBeVisible();
  }
}

gmTest("verrou d'écran : demandé dès l'app, sans passer par l'écran de table", async ({ page }) => {
  await stubWakeLock(page);
  // Remise à « activée » d'abord : la préférence vit au serveur et un essai
  // précédent a pu la couper — le test prouve le comportement PAR DÉFAUT.
  await page.goto('/compte');
  await ensureWakeLockEnabled(page);
  await page.goto('/parties');
  await expect(page.getByRole('heading', { name: 'Mes groupes' })).toBeVisible();
  // Le veilleur global demande 'screen' dès l'arrivée du compte — aucune
  // visite de l'écran de table nécessaire.
  await expect.poll(() => wakeCalls(page)).toContain('screen');
});

gmTest("verrou d'écran : « Garder l'écran allumé » pilote le verrou à chaud", async ({ page }) => {
  await stubWakeLock(page);
  await page.goto('/compte');
  const section = page.locator('section', { has: page.locator('#account-wakelock-title') });
  await expect(section).toBeVisible();
  await ensureWakeLockEnabled(page);
  // Le verrou est demandé par défaut, avant même de toucher au réglage.
  await expect.poll(() => wakeCalls(page)).toContain('screen');
  expect(await wakeReleases(page)).toEqual([]);

  // ---------- Coupe : la libération part à chaud, sans recharger ----------
  await section.getByRole('button', { name: "Ne plus garder l'écran allumé" }).click();
  await expect(
    section.getByRole('button', { name: "Garder l'écran allumé", exact: true }),
  ).toBeVisible();
  await expect.poll(() => wakeReleases(page)).toContain('screen');
  // L'OS a rendu la main : plus aucune nouvelle demande, même quand la page
  // redevient visible (le veilleur a retiré son écoute avec l'effet).
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(300);
  expect(await wakeCalls(page)).toHaveLength(1);

  // ---------- Réactivation : une nouvelle demande, sans geste particulier ----------
  await section.getByRole('button', { name: "Garder l'écran allumé", exact: true }).click();
  await expect(
    section.getByRole('button', { name: "Ne plus garder l'écran allumé" }),
  ).toBeVisible();
  await expect.poll(async () => (await wakeCalls(page)).length).toBe(2);
});

gmTest("verrou d'écran : l'écran de table respecte la préférence coupée", async ({ page }) => {
  await stubWakeLock(page);
  // Préférence coupée AVANT d'ouvrir le kiosque (remise à « activée » d'abord :
  // l'état laissé par un essai précédent survit au retry).
  await page.goto('/compte');
  const section = page.locator('section', { has: page.locator('#account-wakelock-title') });
  await expect(section).toBeVisible();
  await ensureWakeLockEnabled(page);
  await section.getByRole('button', { name: "Ne plus garder l'écran allumé" }).click();
  await expect(
    section.getByRole('button', { name: "Garder l'écran allumé", exact: true }),
  ).toBeVisible();

  // Chargement à froid du kiosque : le veilleur y est monté aussi, mais le
  // compte a coupé la préférence — la liste des rencontres est lue, l'écran
  // démarre, et AUCUNE demande de verrou ne part.
  const listRead = page.waitForResponse(
    (r) => r.request().method() === 'GET' && /\/api\/parties\/\d+\/encounters/.test(r.url()),
    { timeout: 15_000 },
  );
  await page.goto(`/party/${seed().partyId}/combat/table`);
  await listRead;
  await page.waitForTimeout(1_500);
  expect(await wakeCalls(page)).toEqual([]);

  // ---------- Préférence réactivée : le même kiosque demande le verrou ----------
  await page.goto('/compte');
  const reactivate = page.locator('section', { has: page.locator('#account-wakelock-title') });
  await reactivate.getByRole('button', { name: "Garder l'écran allumé", exact: true }).click();
  const relist = page.waitForResponse(
    (r) => r.request().method() === 'GET' && /\/api\/parties\/\d+\/encounters/.test(r.url()),
    { timeout: 15_000 },
  );
  await page.goto(`/party/${seed().partyId}/combat/table`);
  await relist;
  await expect.poll(() => wakeCalls(page)).toContain('screen');
});
