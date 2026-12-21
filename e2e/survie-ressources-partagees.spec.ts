/**
 * Ressources partagées — « un compteur, plusieurs utilisations ».
 *
 * Survie : sous un compteur, les traits qui le dépensent (règle du catalogue
 * « Conduit divin : … » ou rattachement à la main) sont listés, et un appui
 * ouvre leur texte en feuille sans quitter l'onglet. Traits : le rattachement
 * manuel, ses pastilles, et l'ajout au catalogue qui emporte son compteur.
 */
import { expect } from 'playwright/test';
import type { Page } from 'playwright/test';

import { gmTest, openTab, seed, sheetUrl } from './fixtures';

type FeatureRow = { id: number };

/** Un personnage seedé par REST, avec un helper pour poser ses traits. */
async function seedCharacter(page: Page, data: Record<string, unknown>) {
  const s = seed();
  const headers = { Authorization: `Bearer ${s.gm.token}` };
  const res = await page.request.post(`/api/parties/${s.partyId}/characters`, { data, headers });
  const cid = (await res.json()).character.id as number;
  const post = async (body: Record<string, unknown>): Promise<FeatureRow> =>
    (
      await (
        await page.request.post(`/api/characters/${cid}/features`, { data: body, headers })
      ).json()
    ).feature;
  const list = async (): Promise<Array<FeatureRow & Record<string, unknown>>> =>
    (await (await page.request.get(`/api/characters/${cid}/features`, { headers })).json())
      .features;
  return { cid, post, list };
}

/**
 * Le bloc « compteur + ses utilisations » : le parent de l'ancêtre le plus
 * profond de la liste (ce plus profond n'enveloppe que la liste elle-même).
 */
function poolBlock(page: Page, listName: RegExp) {
  return page
    .locator('div')
    .filter({ has: page.getByRole('list', { name: listName }) })
    .last()
    .locator('..');
}

gmTest(
  'survie: ressources partagées — les utilisations sous le compteur, leur texte en feuille',
  async ({ page }) => {
    // Clerc niv. 6 : Conduit divin vaut 2. Deux utilisations du catalogue,
    // une rattachée à la main, et un compteur sans texte.
    const { cid, post, list } = await seedCharacter(page, {
      name: 'Aelith Partagée',
      characterClass: 'Clerc',
      level: 6,
    });
    // Même payload que l'ajout au catalogue : le texte du trait voyage avec sa ligne.
    const conduit = await post({
      title: 'Conduit divin',
      category: 'class',
      description:
        'Vous canalisez l’énergie divine (Renvoi des morts-vivants ou l’option de votre domaine, DD {{save_dc}}).',
      catalogId: 'clerc-canalisation-divine',
    });
    await post({
      title: 'Renvoi des morts-vivants',
      category: 'class',
      description:
        'Action : chaque mort-vivant à 9 m vous voyant sauvegarde de Sagesse ({{save_dc}}).',
      catalogId: 'clerc-renvoi-morts-vivants',
    });
    await post({
      title: 'Conduit divin : radiance de l’aube',
      category: 'class',
      description:
        'Action : dissipe les ténèbres magiques à 9 m et inflige 2d10 + {{level}} dégâts radiants aux hostiles à 9 m (CON, moitié).',
      catalogId: 'lumiere-conduit-radiance',
    });
    await post({
      title: 'Rite de l’aube',
      category: 'custom',
      description: 'Rite maison : un éclat d’aube.',
      poolOwnerId: conduit.id,
    });
    // Une utilisation sans texte se liste, mais ne s'ouvre pas
    await post({ title: 'Rite muet', category: 'custom', poolOwnerId: conduit.id });
    await post({ title: 'Sceau muet', category: 'custom', counterMax: 4, resetType: 'long' });

    await page.goto(sheetUrl(cid));
    await openTab(page, 'Survie');

    // Un seul compteur pour tout Conduit divin : ses utilisations n'en ont pas
    const block = poolBlock(page, /Utilisations · 4/);
    await expect(block.getByText(/2\s*\/\s*2/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^Dépenser (Conduit divin|Sceau muet)$/ }),
    ).toHaveCount(2);
    await expect(
      page.getByRole('button', { name: /^Dépenser (Conduit divin :|Renvoi|Rite)/ }),
    ).toHaveCount(0);

    // … et elles se listent dessous, sans répéter « Conduit divin : »
    const uses = page.getByRole('list', { name: 'Utilisations · 4' });
    await expect(uses.getByRole('listitem')).toHaveCount(4);
    await expect(uses.getByRole('button', { name: 'Lire Renvoi des morts-vivants' })).toBeVisible();
    await expect(uses.getByRole('button', { name: 'Lire Rite de l’aube' })).toBeVisible();
    await expect(uses.getByText('Radiance de l’aube', { exact: true })).toBeVisible();
    await expect(uses.getByText(/Conduit divin : radiance/)).toHaveCount(0);

    // Sans texte, ni le compteur ni l'utilisation ne s'ouvrent
    await expect(page.getByRole('button', { name: 'Lire Sceau muet' })).toHaveCount(0);
    await expect(page.getByText('Sceau muet', { exact: true })).toBeVisible();
    await expect(uses.getByText('Rite muet', { exact: true })).toBeVisible();
    await expect(uses.getByRole('button', { name: 'Lire Rite muet' })).toHaveCount(0);

    // Feuille d'une utilisation : son texte rendu au niveau du personnage,
    // et en tête le compteur qu'elle dépense
    const radiance = uses.getByRole('button', { name: 'Lire Conduit divin : radiance de l’aube' });
    await radiance.click();
    const sheet = page.getByRole('dialog', { name: 'Radiance de l’aube' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(/dissipe les ténèbres magiques/)).toBeVisible();
    await expect(sheet.getByText(/2d10 \+ 6 dégâts radiants/)).toBeVisible();
    await expect(sheet.getByTitle('Puise dans le compteur de Conduit divin')).toHaveText(
      /Conduit divin/,
    );
    await expect(sheet.getByText(/2\s*\/\s*2/)).toBeVisible();
    await expect(sheet.getByText('Repos court ou long')).toBeVisible();
    // Échap referme, le focus revient à la rangée tapée
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(radiance).toBeFocused();

    // Le titre du compteur ouvre son propre texte, avec son compteur en tête
    await page.getByRole('button', { name: 'Lire Conduit divin', exact: true }).click();
    const ownerSheet = page.getByRole('dialog', { name: 'Conduit divin', exact: true });
    await expect(ownerSheet).toBeVisible();
    await expect(ownerSheet.getByText(/canalisez l’énergie divine/)).toBeVisible();
    await expect(ownerSheet.getByText(/2\s*\/\s*2/)).toBeVisible();
    await expect(ownerSheet.getByText('Conduit divin', { exact: true })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(ownerSheet).toBeHidden();

    // Dépenser depuis le compteur : la feuille d'une utilisation suit
    await page.getByRole('button', { name: 'Dépenser Conduit divin', exact: true }).click();
    await expect(block.getByText(/1\s*\/\s*2/)).toBeVisible();
    await uses.getByRole('button', { name: 'Lire Rite de l’aube' }).click();
    const rite = page.getByRole('dialog', { name: 'Rite de l’aube' });
    await expect(rite.getByText('Rite maison : un éclat d’aube.')).toBeVisible();
    await expect(rite.getByText(/1\s*\/\s*2/)).toBeVisible();
    await page.getByRole('button', { name: 'Fermer', exact: true }).click();
    await expect(rite).toBeHidden();

    const rows = await list();
    expect(rows.find((f) => f.id === conduit.id)?.counterCurrent).toBe(1);
  },
);

gmTest(
  'traits: ressources partagées — rattachement manuel à un compteur, puis détachement',
  async ({ page }) => {
    const { cid, post } = await seedCharacter(page, {
      name: 'Vetra Faveur',
      characterClass: 'Guerrier',
      level: 3,
    });
    await post({ title: 'Points de faveur', category: 'custom', counterMax: 3, resetType: 'long' });
    await post({
      title: 'Faveur accrue',
      category: 'custom',
      description: 'Dépense un point pour un avantage.',
    });

    await page.goto(sheetUrl(cid));
    await openTab(page, 'Traits');
    // Deux traits autonomes : rien ne puise nulle part
    await expect(page.getByTitle(/Puise dans le compteur de/)).toHaveCount(0);

    // Rattachement depuis l'édition du trait : plus de compteur propre
    await page.getByRole('button', { name: 'Modifier Faveur accrue' }).click();
    const modal = page.getByRole('dialog', { name: 'Modifier le trait' });
    await modal.getByLabel('Compteur partagé').selectOption({ label: 'Points de faveur' });
    await expect(modal.getByText('Compteur de charges (optionnel)')).toHaveCount(0);
    await expect(modal.getByText(/il se range sous le compteur choisi/)).toBeVisible();
    await modal.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(modal).toBeHidden();

    // Les deux cartes le disent
    await expect(page.getByTitle('Puise dans le compteur de Points de faveur')).toBeVisible();
    await expect(page.getByText('1 utilisation', { exact: true })).toBeVisible();

    // Survie range l'utilisation sous le compteur
    await openTab(page, 'Survie');
    const uses = page.getByRole('list', { name: 'Utilisation · 1' });
    await expect(uses.getByRole('button', { name: 'Lire Faveur accrue' })).toBeVisible();
    await uses.getByRole('button', { name: 'Lire Faveur accrue' }).click();
    const sheet = page.getByRole('dialog', { name: 'Faveur accrue' });
    await expect(sheet.getByText('Dépense un point pour un avantage.')).toBeVisible();
    await expect(sheet.getByText(/3\s*\/\s*3/)).toBeVisible();
    await page.keyboard.press('Escape');

    // Détachement : le trait redevient autonome, Survie ne le liste plus
    await openTab(page, 'Traits');
    await page.getByRole('button', { name: 'Modifier Faveur accrue' }).click();
    await modal.getByLabel('Compteur partagé').selectOption({ index: 0 });
    await modal.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(modal).toBeHidden();
    await expect(page.getByTitle(/Puise dans le compteur de/)).toHaveCount(0);
    await expect(modal.getByText('Compteur de charges (optionnel)')).toHaveCount(0);
    await openTab(page, 'Survie');
    await expect(page.getByRole('button', { name: 'Lire Faveur accrue' })).toHaveCount(0);
    await expect(page.getByRole('list', { name: /Utilisation/ })).toHaveCount(0);
  },
);

gmTest(
  'traits: catalogue — ajouter une utilisation emporte son compteur, qui la range en Survie',
  async ({ page }) => {
    const { cid, list } = await seedCharacter(page, {
      name: 'Soeur Aube',
      characterClass: 'Clerc',
      level: 6,
    });

    await page.goto(sheetUrl(cid));
    await openTab(page, 'Traits');
    await page.getByRole('button', { name: /Catalogue de classe/ }).click();

    // La ligne du catalogue nomme le compteur qu'elle dépense
    const row = page.getByRole('button', { name: /Renvoi des morts-vivants/ });
    await row.click();
    await expect(page.getByText('Puise dans : Conduit divin')).toBeVisible();
    await row.locator('..').getByRole('button', { name: '+ Ajouter' }).click();

    // Deux lignes posées : l'utilisation ET son compteur
    await expect(page.getByText('ajouté', { exact: true })).toHaveCount(2);
    const ids = (await list()).map((f) => f.catalogId);
    expect(ids).toEqual(
      expect.arrayContaining(['clerc-canalisation-divine', 'clerc-renvoi-morts-vivants']),
    );

    // Survie : un compteur, une utilisation dessous
    await openTab(page, 'Survie');
    const uses = page.getByRole('list', { name: 'Utilisation · 1' });
    await expect(uses.getByRole('button', { name: 'Lire Renvoi des morts-vivants' })).toBeVisible();
    await expect(poolBlock(page, /Utilisation · 1/).getByText(/2\s*\/\s*2/)).toBeVisible();
  },
);
