/**
 * Artificier — automatisations : imprégnations (sélection bornée, oubli d'une
 * imprégnation connue, objet de l'inventaire imprégné en sa version « +1 »,
 * objet créé nommé par le joueur pour celles sans cible d'inventaire,
 * retrait), sorts de spécialité toujours préparés, élixir expérimental (dé),
 * aperçus de la feuille d'incantation (Érudit alchimique, Arme à feu
 * arcanique, Objet de stockage de sort).
 *
 * Chromium (pas de @smoke). Auto-suffisant : chaque fiche d'artificier est
 * créée par REST dans son test — la base est partagée, workers: 1.
 */
import { expect, type Page } from 'playwright/test';
import { API_BASE } from './env';
import { openTab, playerTest, seed, sheetUrl } from './fixtures';

/** Appel REST authentifié (jeton de la joueuse — propriétaire des fiches créées). */
async function rest<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      // Sans corps, content-type: application/json serait rejeté par Fastify.
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      authorization: `Bearer ${seed().player.token}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`E2E : ${method} ${path} → ${res.status} ${await res.text().catch(() => '')}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Id catalogue par nom français exact (payloads mono-locale : le nom servi EST le nom FR). */
async function catalogId(kind: 'items' | 'spells', nameFr: string): Promise<number> {
  const res = await rest<{ [k: string]: Array<{ id: number; name: string }> }>(
    'GET',
    `/api/${kind}?search=${encodeURIComponent(nameFr)}&limit=25`,
  );
  const hit = res[kind].find((r) => r.name === nameFr);
  if (!hit) throw new Error(`E2E : « ${nameFr} » introuvable au catalogue ${kind}`);
  return hit.id;
}

interface ArtificierOptions {
  name: string;
  level: number;
  subclass: 'alchimiste' | 'artilleur';
  spells?: string[];
  items?: string[];
  /** Traits du catalogue posés : [catalog_id, titre, description?] — le texte
   *  voyage avec la ligne, comme l'ajout au catalogue (la feuille de Survie le lit). */
  features?: Array<[string, string, string?]>;
}

/** Fiche d'artificier dédiée (INT 16, mod +3) : sorts préparés, objets, traits. */
async function createArtificier(opts: ArtificierOptions): Promise<number> {
  const { character } = await rest<{ character: { id: number } }>(
    'POST',
    `/api/parties/${seed().partyId}/characters`,
    {
      name: opts.name,
      classes: [{ classKey: 'Artificier', level: opts.level, subclassKey: opts.subclass }],
      intelligence: 16,
      dexterity: 12,
      maxHp: 20,
      currentHp: 20,
    },
  );
  const id = character.id;
  for (const name of opts.spells ?? []) {
    await rest('POST', `/api/characters/${id}/spells`, {
      spellId: await catalogId('spells', name),
      prepared: true,
    });
  }
  for (const name of opts.items ?? []) {
    await rest('POST', `/api/characters/${id}/inventory`, {
      itemId: await catalogId('items', name),
      quantity: 1,
    });
  }
  for (const [catalog, title, description] of opts.features ?? []) {
    await rest('POST', `/api/characters/${id}/features`, {
      title,
      category: 'class',
      catalogId: catalog,
      ...(description ? { description } : {}),
    });
  }
  return id;
}

/** Onglet Traits → Catalogue de classe → la sous-section Imprégnations. */
async function openInfusions(page: Page) {
  await openTab(page, 'Traits');
  await page.getByRole('button', { name: 'Catalogue de classe' }).click();
  const section = page
    .locator('.border-gold-300')
    .filter({ has: page.getByRole('heading', { name: 'Imprégnations connues' }) });
  await expect(section).toBeVisible();
  return section;
}

playerTest.describe('Artificier (imprégnations et spécialités)', () => {
  playerTest(
    'la sous-section imprégnations n’apparaît pas pour un non-artificier',
    async ({ page }) => {
      await page.goto(sheetUrl(seed().guerrier.id));
      await openTab(page, 'Traits');
      await page.getByRole('button', { name: 'Catalogue de classe' }).click();
      await expect(
        page.getByRole('combobox', { name: 'Classe du catalogue', exact: true }),
      ).toBeVisible();
      await expect(page.getByText('Imprégnations connues')).toHaveCount(0);
    },
  );

  playerTest(
    'sélection : deux compteurs, ajout, prérequis grisés avec raison',
    async ({ page }) => {
      // Artificier 3 : 4 imprégnations connues possibles, 2 objets imprégnables.
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Nadia Fizzwick',
            level: 3,
            subclass: 'alchimiste',
            spells: ['Mot de guérison', 'Trait de feu'],
          }),
        ),
      );
      await expect(page.getByText('Nadia Fizzwick').first()).toBeVisible();
      const section = await openInfusions(page);
      await expect(section.getByText('0/4 connues')).toBeVisible();
      await expect(section.getByText('0/2 objets imprégnés')).toBeVisible();

      await section.getByRole('button', { name: 'Apprendre Arme améliorée' }).click();
      await expect(section.getByText('1/4 connues')).toBeVisible();
      await expect(
        section.getByRole('button', { name: 'Imprégner un objet : Arme améliorée' }),
      ).toBeVisible();

      // Prérequis de niveau manquant (artificier 3 < 6) : rang désactivé + raison.
      await expect(
        section.getByRole('button', { name: 'Arme radiante — Niv. artificier 6 requis' }),
      ).toBeDisabled();
      await expect(section.getByText('Niv. artificier 6 requis').first()).toBeVisible();
    },
  );

  playerTest(
    'imprégner une épée : version +1 dans l’inventaire, puis retrait',
    async ({ page }) => {
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Basil Tinclink',
            level: 3,
            subclass: 'alchimiste',
            items: ['Épée longue'],
            features: [['artificier-imp-arme-amelioree', 'Arme améliorée']],
          }),
        ),
      );
      await expect(page.getByText('Basil Tinclink').first()).toBeVisible();
      const section = await openInfusions(page);

      // Une unité de l'inventaire devient sa version imprégnée.
      await section.getByRole('button', { name: 'Imprégner un objet : Arme améliorée' }).click();
      const modal = page.getByRole('dialog', { name: 'Imprégner un objet' });
      await expect(modal).toBeVisible();
      await modal.getByRole('button', { name: 'Imprégner un objet : Épée longue' }).click();
      await expect(modal).toHaveCount(0);
      await expect(section.getByText('1/2 objets imprégnés')).toBeVisible();
      await expect(section.getByText('Épée longue +1')).toBeVisible();
      await expect(section.getByText('porté par vous')).toBeVisible();

      // La fiche porte le nom « +1 » et le nom de l'imprégnation.
      await openTab(page, 'Inventaire');
      await expect(page.getByText('Épée longue +1', { exact: true })).toBeVisible();
      await expect(page.getByText('Arme améliorée', { exact: true })).toBeVisible();

      // Retrait : l'objet ordinaire revient, la place se libère.
      const reopened = await openInfusions(page);
      await reopened
        .getByRole('button', { name: /Retirer l.imprégnation de Épée longue \+1/ })
        .click();
      await expect(reopened.getByText('0/2 objets imprégnés')).toBeVisible();
      await openTab(page, 'Inventaire');
      await expect(page.getByText('Épée longue', { exact: true })).toBeVisible();
      await expect(page.getByText('Épée longue +1', { exact: true })).toHaveCount(0);
    },
  );

  playerTest(
    'réplique d’objet magique : l’objet créé se nomme, compte dans le plafond et se retire',
    async ({ page }) => {
      // Artificier 3 : 2 objets imprégnés. Une épée imprégnable (une place) et
      // Réplique d'objet magique apprise deux fois : chaque exemplaire crée son
      // objet — la fiche demande lequel, pour savoir ce que l'imprégnation a
      // créé, et l'objet compte comme les autres.
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Orla Grelot',
            level: 3,
            subclass: 'alchimiste',
            items: ['Épée longue'],
            features: [
              ['artificier-imp-arme-amelioree', 'Arme améliorée'],
              ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
              ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
            ],
          }),
        ),
      );
      await expect(page.getByText('Orla Grelot').first()).toBeVisible();
      const section = await openInfusions(page);
      await expect(section.getByText('0/2 objets imprégnés')).toBeVisible();

      // La modale demande l'objet créé ; vide, elle n'envoie rien.
      const nommer = section.getByRole('button', { name: /Nommer l.objet créé : Réplique/ });
      await nommer.click();
      const modal = page.getByRole('dialog', { name: 'Réplique d’objet magique' });
      await expect(modal).toBeVisible();
      await expect(modal.getByRole('button', { name: 'Imprégner', exact: true })).toBeDisabled();
      await modal.getByLabel('Objet créé').fill('Épée courte +1');
      await modal.getByRole('button', { name: 'Imprégner', exact: true }).click();
      await expect(modal).toHaveCount(0);
      await expect(section.getByText('Épée courte +1')).toBeVisible();
      await expect(section.getByText('1/2 objets imprégnés')).toBeVisible();

      // La place restante se partage : l'épée de l'inventaire la prend, le
      // second exemplaire de Réplique grise (plafond atteint).
      await section.getByRole('button', { name: 'Imprégner un objet : Arme améliorée' }).click();
      const choix = page.getByRole('dialog', { name: 'Imprégner un objet' });
      await choix.getByRole('button', { name: 'Imprégner un objet : Épée longue' }).click();
      await expect(choix).toHaveCount(0);
      await expect(section.getByText('2/2 objets imprégnés')).toBeVisible();
      // Grisé, le bouton porte la raison du plafond comme nom.
      await expect(
        section.getByRole('button', { name: /Maximum d.objets imprégnés atteint/ }),
      ).toBeDisabled();

      // Retrait de l'objet créé : son nom disparaît, la place revient.
      await section
        .getByRole('button', { name: /Retirer l.imprégnation de Épée courte \+1/ })
        .click();
      await expect(section.getByText('Épée courte +1')).toHaveCount(0);
      await expect(section.getByText('1/2 objets imprégnés')).toBeVisible();
      await expect(nommer).toBeEnabled();
    },
  );

  playerTest(
    'réplique au plafond d’imprégnations connues : le bouton dit pourquoi, une place libérée suffit (#400)',
    async ({ page }) => {
      // Artificier 3 : 4 imprégnations connues, toutes prises — Réplique une
      // fois. Chaque exemplaire appris compte comme une imprégnation connue
      // (règle) : la seconde copie demande une place libre. Au plafond, le
      // bouton n'était qu'un « ＋ » grisé, sa raison dans une info-bulle que le
      // doigt ne lit pas — « le bouton + ne semble rien faire ».
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Jori Volute',
            level: 3,
            subclass: 'alchimiste',
            features: [
              ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
              ['artificier-imp-arme-amelioree', 'Arme améliorée'],
              ['artificier-imp-defense-amelioree', 'Défense améliorée'],
              ['artificier-imp-serviteur-homoncule', 'Serviteur homoncule'],
            ],
          }),
        ),
      );
      await expect(page.getByText('Jori Volute').first()).toBeVisible();
      const section = await openInfusions(page);
      await expect(section.getByText('4/4 connues')).toBeVisible();
      // La rangée du catalogue (plusieurs boutons partagent le nom du plafond).
      const replique = section
        .locator('> div > div')
        .filter({ has: page.getByText('Réplique d’objet magique', { exact: true }) });

      // Le plafond se LIT : en clair sur le bouton, et le bandeau dit comment
      // libérer une place.
      const apprendre = replique.getByRole('button', {
        name: /Maximum d.imprégnations connues atteint/,
      });
      await expect(apprendre).toBeDisabled();
      await expect(apprendre).toHaveText('Plafond');
      await expect(section.getByText(/oubliez-en une pour en apprendre une autre/)).toBeVisible();

      // Une place libérée depuis la section (« Oublier », en deux temps) : le
      // catalogue reste ouvert et le bouton redevient « + Ajouter ».
      const homoncule = section
        .locator('> div > div')
        .filter({ has: page.getByText('Serviteur homoncule', { exact: true }) });
      const oublier = homoncule.getByRole('button', { name: /^Oublier Serviteur homoncule/ });
      await oublier.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await oublier.click();
      await oublier.click();
      await expect(section.getByText('3/4 connues')).toBeVisible();
      await expect(oublier).toHaveCount(0);
      const apprendreSecond = replique.getByRole('button', {
        name: 'Apprendre Réplique d’objet magique',
      });
      await expect(apprendreSecond).toBeEnabled();

      // La seconde copie s'apprend : un objet par exemplaire.
      await apprendreSecond.click();
      await expect(section.getByText('4/4 connues')).toBeVisible();
      await expect(replique.getByText('×2', { exact: true })).toBeVisible();
      for (const objet of ['Sac sans fond', 'Cape du monteur']) {
        await replique.getByRole('button', { name: /Nommer l.objet créé : Réplique/ }).click();
        const modal = page.getByRole('dialog', { name: 'Réplique d’objet magique' });
        await modal.getByLabel('Objet créé').fill(objet);
        await modal.getByRole('button', { name: 'Imprégner', exact: true }).click();
        await expect(modal).toHaveCount(0);
        await expect(replique.getByText(objet, { exact: true })).toBeVisible();
      }
      await expect(section.getByText('2/2 objets imprégnés')).toBeVisible();

      // Plafond d'objets, même loi : l'imprégnation connue qui ne peut plus se
      // poser dit pourquoi.
      const poser = section
        .getByRole('button', { name: /Maximum d.objets imprégnés atteint/ })
        .first();
      await expect(poser).toBeDisabled();
      await expect(poser).toHaveText('Plafond');
    },
  );

  playerTest(
    'oublier une imprégnation posée : l’objet redevient ordinaire et la place se libère',
    async ({ page }) => {
      // Artificier 3 qui connaît Arme améliorée et l'a posée sur son épée.
      // Oublier l'imprégnation y met fin : l'épée redevient ordinaire dans
      // l'inventaire, la place d'objet se libère, la ligne de trait disparaît —
      // la même loi que le × de la grille des traits.
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Tog Rivel',
            level: 3,
            subclass: 'artilleur',
            items: ['Épée longue'],
            features: [['artificier-imp-arme-amelioree', 'Arme améliorée']],
          }),
        ),
      );
      await expect(page.getByText('Tog Rivel').first()).toBeVisible();
      const section = await openInfusions(page);
      await section.getByRole('button', { name: 'Imprégner un objet : Arme améliorée' }).click();
      const choix = page.getByRole('dialog', { name: 'Imprégner un objet' });
      await choix.getByRole('button', { name: 'Imprégner un objet : Épée longue' }).click();
      await expect(choix).toHaveCount(0);
      await expect(section.getByText('1/2 objets imprégnés')).toBeVisible();

      // L'oubli dit ce qu'il emporte, puis se confirme.
      const oublier = section.getByRole('button', { name: /^Oublier Arme améliorée/ });
      await expect(oublier).toHaveAttribute('title', /Épée longue \+1/);
      await oublier.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await oublier.click();
      await expect(oublier).toHaveText('Oublier ?');
      await oublier.click();

      await expect(section.getByText('Épée longue +1')).toHaveCount(0);
      await expect(section.getByText('0/2 objets imprégnés')).toBeVisible();
      await expect(section.getByText('0/4 connues')).toBeVisible();
      await expect(section.getByRole('button', { name: 'Apprendre Arme améliorée' })).toBeEnabled();
      await expect(oublier).toHaveCount(0);
      // La ligne de trait a suivi, et l'inventaire porte l'ordinaire.
      await expect(page.getByRole('heading', { name: 'Arme améliorée', exact: true })).toHaveCount(
        0,
      );
      await openTab(page, 'Inventaire');
      await expect(page.getByText('Épée longue', { exact: true })).toBeVisible();
      await expect(page.getByText('Épée longue +1', { exact: true })).toHaveCount(0);
    },
  );

  playerTest(
    'oublier une réplique apprise deux fois : l’exemplaire libre part d’abord, l’objet nommé reste',
    async ({ page }) => {
      // Deux exemplaires de Réplique, un seul nommé : « Oublier » prend
      // d'abord l'exemplaire libre — un nom posé ne se perd pas par accident.
      // Le dernier exemplaire, lui, emporte son objet : l'info-bulle le dit.
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Mira Clous',
            level: 3,
            subclass: 'alchimiste',
            features: [
              ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
              ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
            ],
          }),
        ),
      );
      await expect(page.getByText('Mira Clous').first()).toBeVisible();
      const section = await openInfusions(page);
      const replique = section
        .locator('> div > div')
        .filter({ has: page.getByText('Réplique d’objet magique', { exact: true }) });
      await expect(replique.getByText('×2', { exact: true })).toBeVisible();

      await replique.getByRole('button', { name: /Nommer l.objet créé : Réplique/ }).click();
      const modal = page.getByRole('dialog', { name: 'Réplique d’objet magique' });
      await modal.getByLabel('Objet créé').fill('Sac sans fond');
      await modal.getByRole('button', { name: 'Imprégner', exact: true }).click();
      await expect(modal).toHaveCount(0);
      await expect(section.getByText('1/2 objets imprégnés')).toBeVisible();

      const oublier = replique.getByRole('button', { name: /^Oublier Réplique/ });
      await expect(oublier).toHaveAttribute('title', /^Libère une place d.imprégnation connue\.$/);
      await oublier.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await oublier.click();
      await oublier.click();
      await expect(replique.getByText('×2', { exact: true })).toHaveCount(0);
      await expect(replique.getByText('Sac sans fond', { exact: true })).toBeVisible();
      await expect(section.getByText('1/4 connues')).toBeVisible();
      await expect(section.getByText('1/2 objets imprégnés')).toBeVisible();

      await expect(oublier).toHaveAttribute('title', /Sac sans fond/);
      await oublier.click();
      await oublier.click();
      await expect(replique.getByText('Sac sans fond', { exact: true })).toHaveCount(0);
      await expect(section.getByText('0/4 connues')).toBeVisible();
      await expect(section.getByText('0/2 objets imprégnés')).toBeVisible();
      await expect(
        section.getByRole('button', { name: 'Apprendre Réplique d’objet magique' }),
      ).toBeEnabled();
      await expect(oublier).toHaveCount(0);
    },
  );

  playerTest(
    'l’oubli attend une lecture fiable des objets : en échec, la section propose de recharger',
    async ({ page }) => {
      // Deux Répliques dont seule la première porte un objet nommé. Si l'état
      // des objets ne se lit pas, rien ne dit quel exemplaire est libre :
      // « Oublier » attend plutôt que de prendre le premier venu — qui
      // emporterait le nom posé.
      const id = await createArtificier({
        name: 'Lio Renne',
        level: 3,
        subclass: 'alchimiste',
        features: [
          ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
          ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
        ],
      });
      await rest('POST', `/api/characters/${id}/infusions/imbue`, {
        infusionId: 'artificier-imp-replique-d-objet-magique',
        object: 'Sac sans fond',
      });
      await page.route('**/api/characters/*/infusions', (route) => route.abort());
      await page.goto(sheetUrl(id));
      await expect(page.getByText('Lio Renne').first()).toBeVisible();
      const section = await openInfusions(page);
      await expect(section.getByRole('alert')).toContainText(
        'Impossible de charger les imprégnations.',
      );
      await expect(section.getByRole('button', { name: /^Oublier/ })).toHaveCount(0);

      // La reprise lit l'état : l'exemplaire libre est identifiable, l'oubli revient.
      await page.unroute('**/api/characters/*/infusions');
      await section.getByRole('button', { name: 'Réessayer' }).click();
      const oublier = section.getByRole('button', { name: /^Oublier Réplique/ });
      await expect(oublier).toBeVisible();
      await expect(oublier).toHaveAttribute('title', /^Libère une place d.imprégnation connue\.$/);
    },
  );

  playerTest(
    'la fenêtre d’imprégnation propose de réessayer quand l’inventaire ne charge pas',
    async ({ page }) => {
      // Un échec de lecture n'est pas « aucun objet ne convient » : la fenêtre
      // dit l'échec et recharge sur place (elle restait sur « chargement »).
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Pim Verdan',
            level: 3,
            subclass: 'alchimiste',
            features: [['artificier-imp-arme-amelioree', 'Arme améliorée']],
          }),
        ),
      );
      await expect(page.getByText('Pim Verdan').first()).toBeVisible();
      const section = await openInfusions(page);
      await page.route('**/api/characters/*/inventory', (route) => route.abort());
      await section.getByRole('button', { name: 'Imprégner un objet : Arme améliorée' }).click();
      const choix = page.getByRole('dialog', { name: 'Imprégner un objet' });
      await expect(choix.getByRole('alert')).toContainText(/Impossible de charger l.inventaire\./);
      await page.unroute('**/api/characters/*/inventory');
      await choix.getByRole('button', { name: 'Réessayer' }).click();
      await expect(
        choix.getByText('Aucun objet de votre inventaire ne peut recevoir cette imprégnation.'),
      ).toBeVisible();
    },
  );

  playerTest(
    'anglais : une ouverture à froid sur l’inventaire nomme l’imprégnation en anglais',
    async ({ page }) => {
      // Imprégnation posée par REST, puis fiche ouverte À FROID sur
      // l'inventaire (« ?tab=inventory ») : ni l'onglet Traits ni Survie ne
      // montent, le dictionnaire des noms anglais se charge depuis l'inventaire.
      const id = await createArtificier({
        name: 'Wren Cogs',
        level: 3,
        subclass: 'alchimiste',
        items: ['Épée longue'],
        features: [['artificier-imp-arme-amelioree', 'Arme améliorée']],
      });
      const inv = await rest<{ entries: Array<{ id: number }> }>(
        'GET',
        `/api/characters/${id}/inventory`,
      );
      await rest('POST', `/api/characters/${id}/infusions/imbue`, {
        inventoryId: inv.entries[0].id,
        infusionId: 'artificier-imp-arme-amelioree',
      });
      await page.addInitScript(() => localStorage.setItem('dnd-inv-lang', 'en'));
      await page.goto(`${sheetUrl(id)}?tab=inventory`);
      await expect(page.getByText('Enhanced Weapon', { exact: true })).toBeVisible();
      await expect(page.getByText('Arme améliorée', { exact: true })).toHaveCount(0);
    },
  );

  playerTest('sorts de spécialité toujours préparés, hors limite', async ({ page }) => {
    // Alchimiste 3 : Mot de guérison (connu) et Rayon empoisonné (pas connu).
    await page.goto(
      sheetUrl(
        await createArtificier({
          name: 'Orla Verdin',
          level: 3,
          subclass: 'alchimiste',
          spells: ['Mot de guérison'],
        }),
      ),
    );
    await openTab(page, 'Sorts');
    const row = page.locator('li', { hasText: 'Rayon empoisonné' });
    await expect(row).toBeVisible();
    await expect(row.getByRole('img', { name: 'Sort de domaine toujours préparé' })).toBeVisible();
  });

  playerTest('élixir expérimental : le dé se lance et sert sa ligne', async ({ page }) => {
    await page.goto(
      sheetUrl(
        await createArtificier({
          name: 'Poppy Vernen',
          level: 3,
          subclass: 'alchimiste',
          features: [['alchimiste-elixir-experimental', 'Élixir expérimental']],
        }),
      ),
    );
    await openTab(page, 'Traits');
    await page.getByRole('button', { name: 'Lancer 1d6' }).click();
    await expect(page.getByText(/^[1-6] — /)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Relancer 1d6' })).toBeVisible();
  });

  playerTest('érudit alchimique (niv. 5) : +3 (INT) sur Trait de feu', async ({ page }) => {
    await page.goto(
      sheetUrl(
        await createArtificier({
          name: 'Alric Fume',
          level: 5,
          subclass: 'alchimiste',
          spells: ['Trait de feu'],
        }),
      ),
    );
    await openTab(page, 'Sorts');
    await page.getByRole('button', { name: 'Lancer Trait de feu' }).click();
    const cast = page.getByRole('dialog', { name: 'Lancer Trait de feu' });
    const chip = cast.getByTitle(/Érudit alchimique/);
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText('+3');
  });

  playerTest(
    'arme à feu arcanique (Artilleur 5) : +1d8 sur un sort d’artificier',
    async ({ page }) => {
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Vost Cog',
            level: 5,
            subclass: 'artilleur',
            spells: ['Trait de feu'],
          }),
        ),
      );
      await openTab(page, 'Sorts');
      await page.getByRole('button', { name: 'Lancer Trait de feu' }).click();
      const cast = page.getByRole('dialog', { name: 'Lancer Trait de feu' });
      const chip = cast.getByTitle(/Arme à feu arcanique/);
      await expect(chip).toBeVisible();
      await expect(chip).toHaveText('+1d8');
    },
  );

  playerTest(
    'objet de stockage de sort (niv. 11) : lancer gratuit au compteur du trait, deux lancers de suite',
    async ({ page }) => {
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Iri Boulon',
            level: 11,
            subclass: 'artilleur',
            spells: ['Soins'],
            features: [['artificier-objet-receptacle', 'Objet de stockage de sort']],
          }),
        ),
      );
      await openTab(page, 'Sorts');

      // Soins (niv. 1, 1 action) : l'option « sans emplacement » de l'objet, en tête.
      await page.getByRole('button', { name: 'Lancer Soins' }).click();
      const cast = page.getByRole('dialog', { name: 'Lancer Soins' });
      const restants = cast.getByText(/lancer(s)? gratuit(s)? restant(s)?/);
      await expect(restants).toHaveText('6 lancers gratuits restants — repos long');
      const freeOption = cast.getByRole('button', { name: /Gratuit/ }).first();
      await expect(freeOption).toBeVisible();
      await expect(freeOption).toContainText('objet de stockage');
      await cast.getByRole('button', { name: 'Lancer sans emplacement' }).click();
      await expect(cast).toHaveCount(0);

      // Sans quitter l'onglet, la feuille rouverte lit le compteur LOCAL : un
      // second lancer réécrivait la valeur lue au montage de l'onglet — rien
      // n'était décompté au-delà du premier.
      await page.getByRole('button', { name: 'Lancer Soins' }).click();
      await expect(restants).toHaveText('5 lancers gratuits restants — repos long');
      await cast.getByRole('button', { name: 'Lancer sans emplacement' }).click();
      await expect(cast).toHaveCount(0);
      await page.getByRole('button', { name: 'Lancer Soins' }).click();
      await expect(restants).toHaveText('4 lancers gratuits restants — repos long');
      await page.keyboard.press('Escape');
      await expect(cast).toHaveCount(0);

      // Le compteur du trait a suivi les deux lancers (6 = 2 × mod INT 3).
      await openTab(page, 'Traits');
      await expect(page.getByText('4 / 6').first()).toBeVisible();
    },
  );

  playerTest(
    'canon occulte : ses activations se listent sous son compteur en Survie, chacune s’ouvre en feuille',
    async ({ page }) => {
      // Artilleur 5 (INT 16 : DD 14, attaque avec un sort +6) : le canon et ses trois activations.
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Vost Canon',
            level: 5,
            subclass: 'artilleur',
            features: [
              [
                'artilleur-canon-occulte',
                'Canon occulte',
                'En action, créez un canon (CA 18, PV {{cannon_hp}}) activable en action bonus à 18 m. Un seul canon à la fois, recréable après un repos long.',
              ],
              [
                'artilleur-canon-lance-flammes',
                'Canon occulte : lance-flammes',
                'Action bonus : le canon exhale du feu dans un cône adjacent de 4,50 m — sauvegarde de Dextérité contre votre DD {{save_dc}}.',
              ],
              [
                'artilleur-canon-baliste',
                'Canon occulte : baliste de choc',
                'Action bonus : attaque à distance avec un sort ({{spell_attack}}) contre une cible à 36 m ou moins.',
              ],
              [
                'artilleur-canon-protecteur',
                'Canon occulte : protecteur',
                'Action bonus : 1d8 + {{int_mod:abs}} PV temporaires au canon et aux créatures choisies à 3 m.',
              ],
            ],
          }),
        ),
      );
      await expect(page.getByText('Vost Canon').first()).toBeVisible();
      await openTab(page, 'Survie');

      // Un seul compteur, celui du canon — ses activations n'en ont pas.
      const uses = page.getByRole('list', { name: 'Utilisations · 3' });
      await expect(uses).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Dépenser Canon occulte', exact: true }),
      ).toHaveCount(1);
      await expect(
        page.getByRole('button', {
          name: /^Dépenser (Canon occulte :|Lance-flammes|Baliste|Protecteur)/,
        }),
      ).toHaveCount(0);
      await expect(uses.getByText('Lance-flammes', { exact: true })).toBeVisible();
      await expect(uses.getByText('Baliste de choc', { exact: true })).toBeVisible();
      await expect(uses.getByText('Protecteur', { exact: true })).toBeVisible();

      // La feuille d'une activation : son texte au niveau du personnage, le
      // canon épinglé en tête.
      await uses.getByRole('button', { name: 'Lire Canon occulte : lance-flammes' }).click();
      const feuille = page.getByRole('dialog', { name: 'Lance-flammes' });
      await expect(feuille).toBeVisible();
      await expect(feuille.getByText(/cône adjacent de 4,50 m/)).toBeVisible();
      await expect(feuille.getByText(/DD 14/)).toBeVisible();
      await expect(feuille.getByTitle('Puise dans le compteur de Canon occulte')).toHaveText(
        /Canon occulte/,
      );
      await expect(feuille.getByText(/1\s*\/\s*1/)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(feuille).toBeHidden();

      await uses.getByRole('button', { name: 'Lire Canon occulte : baliste de choc' }).click();
      await expect(
        page.getByRole('dialog', { name: 'Baliste de choc' }).getByText(/\(\+6\)/),
      ).toBeVisible();
    },
  );

  playerTest(
    'élixir expérimental : la table des résultats se lit en feuille depuis Survie, le dé s’y lance',
    async ({ page }) => {
      await page.goto(
        sheetUrl(
          await createArtificier({
            name: 'Poppy Table',
            level: 3,
            subclass: 'alchimiste',
            features: [
              [
                'alchimiste-elixir-experimental',
                'Élixir expérimental',
                'À la fin d’un repos long, créez un élixir à effet aléatoire (lancez le dé de la table).',
              ],
            ],
          }),
        ),
      );
      await expect(page.getByText('Poppy Table').first()).toBeVisible();
      await openTab(page, 'Survie');

      // Le titre du compteur ouvre sa feuille : la table entière y est dépliée.
      await page.getByRole('button', { name: 'Lire Élixir expérimental' }).click();
      const feuille = page.getByRole('dialog', { name: 'Élixir expérimental' });
      await expect(feuille).toBeVisible();
      await expect(feuille.getByText('Table des résultats (1d6)')).toBeVisible();
      await expect(feuille.getByRole('listitem')).toHaveCount(6);
      await expect(feuille.getByText(/Soins : le buveur regagne 2d4 \+3 PV/)).toBeVisible();
      await expect(
        feuille.getByText(/Vol : le buveur gagne une vitesse de vol de 3 m/),
      ).toBeVisible();

      // Le dé se lance sans quitter la lecture ; la ligne tirée se met en évidence dans la table.
      await feuille.getByRole('button', { name: 'Lancer 1d6' }).click();
      await expect(feuille.getByText(/^[1-6] — /)).toBeVisible();
      await expect(feuille.locator('li.font-semibold')).toHaveCount(1);
    },
  );
});
