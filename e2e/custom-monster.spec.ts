/**
 * Monstres personnalisés (PR2 « Contenus personnalisés ») — parcours MD
 * complet : création depuis le pupitre (statblock hybride + aperçu embarqué),
 * recherche du bestiaire du traqueur (badge or « Monstre de la table »),
 * ajout ×3 en rencontre (PV roulés, groupe, masque « Créature inconnue »
 * côté joueur, vérifié sur l'état servi), bloc de stats depuis la carte,
 * édition entre séances, puis le garde-fou de suppression : bloquée pendant
 * la rencontre vivante (modal listant les rencontres), permise après `ended`.
 *
 * La création remplit aussi les champs arrivés en 2026-12 (vulnérabilités,
 * jets de sauvegarde, compétences expert, actions légendaires + nombre par
 * tour, actions d'antre, sous-type, télépathie) : asserted dans l'aperçu
 * embarqué, sur l'état servi, et sur l'édition hydratée (un PATCH partiel —
 * les PV seuls — garde le reste).
 *
 * La spec crée SA PROPRE rencontre par API (elle ne touche jamais la
 * rencontre seedée des autres specs) et la termine/relâche elle-même.
 */

import { expect } from 'playwright/test';
import { API_BASE } from './env';
import { gmTest, seed } from './fixtures';

const MONSTER_NAME = 'Zalkir, prêtre-serpent';

/** Crée une rencontre propre à la spec (jamais la rencontre seedée). */
async function createEncounter(name: string, token: string): Promise<number> {
  const res = await fetch(`${API_BASE}/api/parties/${seed().partyId}/encounters`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ name }),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`createEncounter → ${res.status}`);
  const { encounter } = (await res.json()) as { encounter: { id: number } };
  return encounter.id;
}

async function patchEncounter(id: number, body: object, token: string): Promise<void> {
  const res = await fetch(`${API_BASE}/api/encounters/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`patchEncounter → ${res.status}`);
}

/** Le monstre custom du groupe par son nom : la LISTE donne le slug, le
 *  DÉTAIL (bloc complet — sous-type, télépathie, jets…) l'état à asserter. */
async function fetchCustomMonster(name: string, token: string) {
  const list = await fetch(
    `${API_BASE}/api/monsters?partyId=${seed().partyId}&origin=custom&limit=100`,
    {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    },
  );
  if (!list.ok) throw new Error(`fetchCustomMonster « ${name} » → ${list.status}`);
  const { monsters } = (await list.json()) as { monsters: { name: string; slug: string }[] };
  const hit = monsters.find((m) => m.name === name);
  if (!hit) throw new Error(`« ${name} » introuvable dans les monstres custom`);
  const res = await fetch(`${API_BASE}/api/monsters/${hit.slug}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`fetchCustomMonster « ${name} » → ${res.status}`);
  return (await res.json()).monster;
}

gmTest.describe('Monstre personnalisé (MD)', () => {
  gmTest('création, ajout en rencontre, édition, garde-fou de suppression', async ({ page }) => {
    // ---------- 1. Création depuis le pupitre ----------
    await page.goto(`/party/${seed().partyId}/gm`);
    await page.getByRole('button', { name: 'Monstres custom' }).click();
    await expect(page.getByRole('button', { name: '+ Ajouter' })).toBeVisible();

    await page.getByRole('button', { name: '+ Ajouter' }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Nom').fill(MONSTER_NAME);
    await modal.getByLabel('CA', { exact: true }).fill('15');
    await modal.getByLabel('PV').fill('65');
    await modal.getByLabel('Dés de vie').fill('10d8+20');
    // PV moyens dérivés des dés : 10d8+20 → 65.
    await expect(modal.getByText('PV moyens : 65')).toBeVisible();
    // PX et bonus de maîtrise dérivés du FP (défaut 0 → 10 PX / bonus +2).
    // Exact : l'aperçu embarqué porte les MÊMES PX (« 0 (10 PX) ») — il y
    // affichait « (0 PX) ».
    await expect(modal.getByText('10 PX', { exact: true })).toBeVisible();
    await expect(modal.getByText('bonus +2')).toBeVisible();
    await expect(modal).toContainText('(10 PX)');
    // Sous-type : libre, affiché entre parenthèses sur la ligne de type.
    await modal.getByLabel('Sous-type').fill('métamorphe');
    await modal.getByLabel('Télépathie (m)').fill('18');
    // Jets de sauvegarde : la puce porte le bonus dérivé (CON 14 → +2, FP 0 →
    // maîtrise +2, soit « Con +4 ») — la maîtrise se choisit, le bonus se lit.
    await modal.getByLabel('Caractéristique con').fill('14');
    await modal.getByLabel('Caractéristique sag').fill('16');
    await modal.getByRole('button', { name: 'Con +4', exact: true }).click();
    await modal.getByRole('button', { name: 'Sag +5', exact: true }).click();
    // Compétences : cycle ○ → ● → ◉ (expert = maîtrise double, +3 + 2×2).
    await modal.getByRole('button', { name: 'Perspicacité non maîtrisée' }).click();
    await modal.getByRole('button', { name: 'Perspicacité +5', exact: true }).click();
    await expect(modal.getByRole('button', { name: 'Perspicacité expert' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    // Défenses : repliées par défaut (divulgation progressive) — sur un
    // brouillon vide, le résumé fermé dit « Aucune » ; on ouvre pour toucher
    // aux puces.
    await expect(modal.locator('summary').getByText('Aucune', { exact: true })).toBeVisible();
    await modal.locator('summary').click();
    // Vulnérabilités : les puces « froid » sont celles des vulnérabilités (la
    // rangée précède celles des résistances et immunités, même vocabulaire).
    await modal.getByRole('button', { name: 'froid', exact: true }).first().click();
    // Le résumé suit le draft à la lettre — fermé ou ouvert, rien de posé
    // n'est invisible.
    await expect(modal.locator('summary')).toContainText('Vulnérabilités aux dégâts : froid');
    // Une action en texte libre — les bonus parsés ne bloquent jamais.
    // (exact : « ＋ Action légendaire » contient aussi « ＋ Action ».)
    await modal.getByRole('button', { name: '＋ Action', exact: true }).click();
    await modal.getByLabel('Nom de l’action 1').fill('Cimeterre');
    await modal
      .getByLabel('Texte de Cimeterre')
      .fill('Attaque au corps à corps : +4 pour toucher, 5 (1d6+2) dégâts tranchants.');
    await modal.getByRole('button', { name: '＋ Action légendaire', exact: true }).click();
    await modal.getByLabel('Nom de l’action légendaire 1').fill('Frappe');
    await modal.getByLabel('Texte de Frappe').fill('Le prêtre fait une attaque au cimeterre.');
    await modal.getByLabel('Actions légendaires par tour').fill('3');
    await modal.getByRole('button', { name: '＋ Action d’antre', exact: true }).click();
    await modal.getByLabel('Nom de l’action d’antre 1').fill('Brouillard nauséabond');
    await modal
      .getByLabel('Texte de Brouillard nauséabond')
      .fill('Un brouillard emplit l’antre jusqu’à la fin du tour.');
    // Aperçu embarqué : le VRAI bloc de stats, recalculé à la frappe.
    await expect(modal.getByRole('heading', { name: MONSTER_NAME })).toBeVisible();
    await expect(modal).toContainText('Humanoïde (métamorphe) de taille Moyen');
    await expect(modal).toContainText('Con +4, Sag +5');
    // Clé stockée en minuscules, comme le bestiaire SRD (« perception »).
    await expect(modal).toContainText('perspicacité (expert)');
    await expect(modal).toContainText('télépathie 18 m');
    // Même libellé sur le formulaire ET le bloc de stats : l'aperçu est le
    // dernier dans le DOM (pied de modal).
    const previewText = (label: string) =>
      modal.getByText(label, { exact: true }).last().locator('..');
    await expect(previewText('Vulnérabilités aux dégâts')).toContainText('froid');
    // Le « 3 par tour » du bloc SRD en suffixe du titre des actions légendaires.
    await expect(previewText('Actions légendaires (3 par tour)')).toContainText('Frappe');
    await expect(previewText('Actions d’antre')).toContainText('Brouillard nauséabond');

    await modal.getByRole('button', { name: '+ Ajouter au bestiaire' }).click();
    await expect(modal).toBeHidden();
    const row = page.getByRole('listitem').filter({ hasText: MONSTER_NAME }).first();
    await expect(row).toBeVisible();
    await expect(row).toContainText('FP 0');

    // Vérification par l'état servi : slug serveur préfixé, dés transportés.
    const created = await fetchCustomMonster(MONSTER_NAME, seed().gm.token);
    expect(created.slug.startsWith('custom-zalkir')).toBe(true);
    expect(created.hitDice).toBe('10d8+20');
    expect(created.subtype).toBe('métamorphe');
    expect(created.telepathy).toBe(18);
    expect(created.savingThrows).toEqual(['Con +4', 'Sag +5']);
    expect(created.skills).toEqual([{ name: 'perspicacité', isExpert: true }]);
    expect(created.damageVulnerabilities).toEqual(['froid']);
    expect(created.legendaryActions.map((a: { name: string }) => a.name)).toEqual(['Frappe']);
    expect(created.legendaryActionsPerTurn).toBe(3);
    expect(created.lairActions.map((a: { name: string }) => a.name)).toEqual([
      'Brouillard nauséabond',
    ]);

    // ---------- 1bis. Chrome épinglé : index de sections + barre d'action ----------
    // Un NOUVEAU brouillon vierge (le monstre de la section 1 est déjà
    // enregistré) : Enregistrer/Annuler visibles sans défiler, la ligne
    // « À corriger » mène au champ fautif, les puces de sections posent leur
    // titre sous la nav épinglée. Le brouillon est abandonné (Annuler).
    await page.getByRole('button', { name: '+ Ajouter', exact: true }).first().click();
    const draftModal = page.getByRole('dialog');
    await expect(draftModal.getByLabel('Nom')).toBeFocused();
    // (a) panneau en haut : les deux boutons sont entièrement dans le panneau.
    const saveBtn = draftModal.getByRole('button', { name: '+ Ajouter au bestiaire' });
    const cancelBtn = draftModal.getByRole('button', { name: 'Annuler', exact: true });
    await expect(saveBtn).toBeVisible();
    const panelBox = (await draftModal.boundingBox())!;
    const saveBox = (await saveBtn.boundingBox())!;
    expect(saveBox.y).toBeGreaterThanOrEqual(panelBox.y);
    expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
    const cancelBox = (await cancelBtn.boundingBox())!;
    expect(cancelBox.y).toBeGreaterThanOrEqual(panelBox.y);
    expect(cancelBox.y + cancelBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height);
    // (b) brouillon vide : « À corriger : Nom » — un tap porte le focus au nom.
    const fixName = draftModal
      .getByRole('status')
      .getByRole('button', { name: 'À corriger : Nom', exact: true });
    await expect(fixName).toBeVisible();
    await fixName.click();
    await expect(draftModal.getByLabel('Nom')).toBeFocused();
    // (c) nom tapé : la ligne disparaît ; CA 45 : elle cite « CA » et la raison.
    await draftModal.getByLabel('Nom').fill('Test spec chrome');
    await expect(fixName).toBeHidden();
    await draftModal.getByLabel('CA', { exact: true }).fill('45');
    const fixCa = draftModal.getByRole('status').getByRole('button', {
      name: 'À corriger : CA — Un nombre entier entre 1 et 30',
      exact: true,
    });
    await expect(fixCa).toBeVisible();
    await draftModal.getByLabel('CA', { exact: true }).fill('15');
    // (c2) la ligne dit « entier » : 1,5 respecte les bornes mais est refusé.
    await draftModal.getByLabel('CA', { exact: true }).fill('1.5');
    await expect(fixCa).toBeVisible();
    await draftModal.getByLabel('CA', { exact: true }).fill('15');
    // (c4) « Dés de vie » garde le clavier TEXTE : sa formule tape « d » et « + »,
    // que le pavé numérique d'iOS ne porte pas — CA et PV gardent le pavé.
    await expect(draftModal.getByLabel('Dés de vie')).not.toHaveAttribute('inputmode', 'numeric');
    await expect(draftModal.getByLabel('CA', { exact: true })).toHaveAttribute(
      'inputmode',
      'numeric',
    );
    // (c3) l'ordre des problèmes est celui du FORMULAIRE : une caractéristique
    // fautive (plus haut) passe avant les actions légendaires par tour.
    await draftModal.getByLabel('Caractéristique for').fill('0');
    await draftModal.getByLabel('Actions légendaires par tour').fill('11');
    await expect(
      draftModal.getByRole('status').getByRole('button', { name: /^À corriger : FOR/ }),
    ).toBeVisible();
    await draftModal.getByLabel('Caractéristique for').fill('10');
    await draftModal.getByLabel('Actions légendaires par tour').fill('');
    await expect(draftModal.getByRole('status')).toBeHidden();
    // (d) la puce « Actions » pose le titre ≥ 8 px sous la nav épinglée.
    const nav = draftModal.getByRole('navigation', { name: 'Sections du formulaire' });
    await expect(nav.getByRole('button')).toHaveCount(12);
    await nav.getByRole('button', { name: 'Actions', exact: true }).click();
    const actionsHeading = draftModal.getByRole('heading', { name: 'Actions', exact: true });
    await expect(actionsHeading).toBeVisible();
    // Le saut porte le focus : Tab reprend dans la section, pas sur la puce suivante.
    await expect(actionsHeading).toBeFocused();
    await expect
      .poll(async () => {
        const navBox = await nav.boundingBox();
        const headBox = await actionsHeading.boundingBox();
        if (!navBox || !headBox) return -1;
        return headBox.y - (navBox.y + navBox.height);
      })
      .toBeGreaterThanOrEqual(8);
    // (e) « Défenses » ouvre la divulgation et la laisse ouverte, titre visible.
    await nav.getByRole('button', { name: 'Défenses', exact: true }).click();
    await expect(draftModal.getByRole('heading', { name: 'Défenses', exact: true })).toBeVisible();
    await expect(draftModal.locator('details')).toHaveJSProperty('open', true);
    // (f) au bout du scroll, Enregistrer reste épinglé dans le panneau.
    await draftModal.evaluate((panel) => {
      panel.scrollTop = panel.scrollHeight;
    });
    const pinnedBox = (await saveBtn.boundingBox())!;
    const endBox = (await draftModal.boundingBox())!;
    expect(pinnedBox.y).toBeGreaterThanOrEqual(endBox.y);
    expect(pinnedBox.y + pinnedBox.height).toBeLessThanOrEqual(endBox.y + endBox.height);
    await cancelBtn.click();
    await expect(draftModal).toBeHidden();

    // ---------- 2. Recherche du bestiaire du traqueur + ajout ×3 masqué ----------
    const encId = await createEncounter('Sanctuaire du serpent', seed().gm.token);
    // Le clerc de la joueuse rejoint la rencontre : une joueuse non-membre
    // n'a pas le droit de lire le détail (visibilité par combatant).
    const joinRes = await fetch(`${API_BASE}/api/encounters/${encId}/combatants/player`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${seed().gm.token}` },
      body: JSON.stringify({ characterIds: [seed().clerc.id] }),
      signal: AbortSignal.timeout(5000),
    });
    if (!joinRes.ok) throw new Error(`join player → ${joinRes.status}`);
    await page.goto(`/party/${seed().partyId}/combat?enc=${encId}`);
    await page.getByRole('button', { name: '+ Monstre' }).click();
    const search = page.getByPlaceholder('Rechercher un monstre… (gobelin, dragon,…)');

    await search.fill('Zalkir');
    // Badge or « Monstre de la table » en suffixe du nom — mêlé au SRD.
    const resultRow = page.getByRole('button').filter({ hasText: MONSTER_NAME });
    await expect(resultRow.first()).toBeVisible();
    await expect(resultRow.first()).toContainText('Monstre de la table');
    await resultRow.first().click();

    // Quantité ×3 + masque : gestes identiques aux SRD.
    await page.locator('#monster-count').fill('3');
    await page.getByText('Masquer le nom aux joueurs').click();
    await page.getByRole('button', { name: '+ Ajouter', exact: true }).click();

    // PV roulés par exemplaire : trois dentes Zalkir sur le banc.
    await expect(page.getByText(/Zalkir, prêtre-serpent/).first()).toBeVisible();
    const detail = (await (
      await fetch(`${API_BASE}/api/encounters/${encId}`, {
        headers: { authorization: `Bearer ${seed().gm.token}` },
        signal: AbortSignal.timeout(5000),
      })
    ).json()) as {
      encounter: { combatants: { id: number; monsterSlug: string; groupId: number }[] };
    };
    const zalkirs = detail.encounter.combatants.filter((c) => c.monsterSlug === created.slug);
    expect(zalkirs.length).toBe(3);
    expect(new Set(zalkirs.map((c) => c.groupId)).size).toBe(1);

    // Masque : côté joueur (état servi), le nom ET le slug sont redactés.
    const playerView = (await (
      await fetch(`${API_BASE}/api/encounters/${encId}`, {
        headers: { authorization: `Bearer ${seed().player.token}` },
        signal: AbortSignal.timeout(5000),
      })
    ).json()) as {
      encounter: { combatants: { type: string; name: string; monsterSlug: string | null }[] };
    };
    const seenMonsters = playerView.encounter.combatants.filter((c) => c.type === 'monster');
    expect(seenMonsters.length).toBeGreaterThanOrEqual(3);
    expect(seenMonsters.every((c) => c.name === 'Créature inconnue')).toBe(true);
    expect(seenMonsters.every((c) => c.monsterSlug === null)).toBe(true);

    // ---------- 3. Bloc de stats depuis la carte (badge or du titre) ----------
    // Mobile : la carte du combatant s'ouvre depuis le rail, le bloc suit.
    await page
      .getByRole('button', { name: /Zalkir/ })
      .first()
      .click();
    await page.getByRole('button', { name: 'Stats' }).first().click();
    // Le titre du bloc porte la pilule or « Monstre de la table » — le badge
    // n'existe nulle part ailleurs sur la page du traqueur.
    await expect(page.getByText('Monstre de la table').first()).toBeVisible();

    // ---------- 4. Édition entre séances (PATCH hydraté) ----------
    await page.goto(`/party/${seed().partyId}/gm`);
    await page.getByRole('button', { name: 'Monstres custom' }).click();
    await page
      .getByRole('listitem')
      .filter({ hasText: MONSTER_NAME })
      .first()
      .getByRole('button', { name: 'Modifier' })
      .click();
    await expect(page.getByRole('dialog').getByLabel('PV')).toHaveValue('65');
    // Hydratation des champs de 2026-12.
    const edit = page.getByRole('dialog');
    await expect(edit.getByLabel('Sous-type')).toHaveValue('métamorphe');
    await expect(edit.getByLabel('Télépathie (m)')).toHaveValue('18');
    await expect(edit.getByRole('button', { name: 'Con +4', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(edit.getByRole('button', { name: 'Perspicacité expert' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(edit.getByLabel('Actions légendaires par tour')).toHaveValue('3');
    await expect(edit.getByLabel('Nom de l’action d’antre 1')).toHaveValue('Brouillard nauséabond');
    // Résumé fermé : ce qui est posé reste lisible SANS ouvrir la section
    // (divulgation progressive — rien de posé n'est jamais invisible). Le
    // monstre de cette spec ne pose que « froid » en vulnérabilité.
    await expect(
      edit.locator('summary').getByText('Vulnérabilités aux dégâts : froid'),
    ).toBeVisible();
    await expect(edit.locator('details')).toHaveJSProperty('open', false);
    await edit.getByLabel('PV').fill('78');
    await edit.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    const edited = await fetchCustomMonster(MONSTER_NAME, seed().gm.token);
    expect(edited.hitPoints).toBe(78);
    // PATCH partiel : seul les PV changent, le reste survit à la re-validation.
    expect(edited.savingThrows).toEqual(['Con +4', 'Sag +5']);
    expect(edited.skills).toEqual([{ name: 'perspicacité', isExpert: true }]);
    expect(edited.subtype).toBe('métamorphe');
    expect(edited.telepathy).toBe(18);
    expect(edited.damageVulnerabilities).toEqual(['froid']);
    expect(edited.legendaryActions.map((a: { name: string }) => a.name)).toEqual(['Frappe']);
    expect(edited.legendaryActionsPerTurn).toBe(3);
    expect(edited.lairActions.map((a: { name: string }) => a.name)).toEqual([
      'Brouillard nauséabond',
    ]);

    // ---------- 5. Garde-fou de suppression ----------
    // La méta « Dans 1 rencontre » est visible en continu sur la carte.
    await expect(
      page.getByRole('listitem').filter({ hasText: MONSTER_NAME }).first(),
    ).toContainText('Dans 1 rencontre');
    // Confirmer la suppression → 409 → modal de conséquences listant la
    // rencontre vivante ; aucune porte de sortie force ici. (ConfirmButton :
    // premier tap armé, second tap sur le libellé « — confirmer ? ».)
    const confirm = page
      .getByRole('listitem')
      .filter({ hasText: MONSTER_NAME })
      .first()
      .getByRole('button', { name: new RegExp(`Supprimer « ${MONSTER_NAME} »`) });
    await confirm.click();
    await confirm.click(); // armé puis confirmé
    const consequences = page
      .getByRole('dialog')
      .filter({ hasText: `Supprimer « ${MONSTER_NAME} » ?` });
    await expect(consequences).toContainText('Utilisé par :');
    await expect(consequences).toContainText('Sanctuaire du serpent');
    await expect(consequences).toContainText(/Retire d’abord ce monstre/);
    await consequences.getByRole('button', { name: 'Annuler' }).click();

    // Rencontre terminée → la suppression passe (le snapshot survit).
    await patchEncounter(encId, { status: 'ended' }, seed().gm.token);
    await confirm.click();
    await confirm.click();
    await expect(page.getByRole('listitem').filter({ hasText: MONSTER_NAME })).toHaveCount(0);
    expect(created.slug.startsWith('custom-')).toBe(true);
  });

  gmTest(
    'le bloc de stats d’un monstre sans modificateur ne porte aucun « 0 »',
    async ({ page }) => {
      // Régression (captures 38–39, 2026-12) : un monstre ENREGISTRÉ sans
      // vulnérabilité, résistance ni immunité revient du serveur avec ses quatre
      // listes PRÉSENTES mais vides — et le bloc de stats rendait un « 0 »
      // littéral entre l'en-tête et les capacités (un `length ||` nu : React
      // rend le nombre 0, contrairement à false / null / undefined). L'aperçu du
      // formulaire ne le montrait pas : lui vide ces listes en null.
      const BARE_NAME = 'Sentinelle de pierre muette';
      const auth = { authorization: `Bearer ${seed().gm.token}` };
      const create = await fetch(`${API_BASE}/api/parties/${seed().partyId}/monsters`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify({
          nameFr: BARE_NAME,
          armorClass: 16,
          hitPoints: 30,
          challengeRating: 0,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!create.ok) throw new Error(`création « ${BARE_NAME} » → ${create.status}`);
      const slug = ((await create.json()) as { monster: { slug: string } }).monster.slug;
      // Le monstre existe : TOUT ce qui suit vit sous le nettoyage — une reprise
      // (retries) ne laisse jamais de doublon derrière elle, et le slug vient de
      // la réponse plutôt que d'une recherche par nom.
      let encId: number | undefined;
      let deleted: Response | undefined;
      try {
        // État servi : la condition du bug — quatre listes vides, jamais null.
        const served = await fetch(`${API_BASE}/api/monsters/${slug}`, {
          headers: auth,
          signal: AbortSignal.timeout(5000),
        });
        expect(served.ok).toBe(true);
        const bare = (await served.json()).monster;
        expect(bare.damageVulnerabilities).toEqual([]);
        expect(bare.damageResistances).toEqual([]);
        expect(bare.damageImmunities).toEqual([]);
        expect(bare.conditionImmunities).toEqual([]);

        // Sa propre rencontre (jamais la seedée), le monstre seul sur le banc.
        encId = await createEncounter('Sanctuaire muet', seed().gm.token);
        const add = await fetch(`${API_BASE}/api/encounters/${encId}/combatants/monster`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...auth },
          body: JSON.stringify({ monsterSlug: slug, count: 1 }),
          signal: AbortSignal.timeout(5000),
        });
        if (!add.ok) throw new Error(`ajout en rencontre → ${add.status}`);

        await page.goto(`/party/${seed().partyId}/combat?enc=${encId}`);
        // Seul dans sa rencontre : nom nu dans le rail.
        await page
          .getByRole('button', { name: new RegExp(`^${BARE_NAME},`) })
          .first()
          .click();
        await page.getByRole('button', { name: 'Stats' }).first().click();
        await expect(page.getByText('Monstre de la table').first()).toBeVisible();
        // Le corps du bloc de stats ne porte AUCUN nœud texte direct : tout y
        // vit dans un élément enfant. (null = repère introuvable : le test rate
        // fort plutôt que de passer à vide.)
        const bareText = await page
          .getByText('Puissance', { exact: true })
          .first()
          .evaluate((label) => {
            const body = label.closest('div.space-y-4');
            if (!body) return null;
            return [...body.childNodes].some(
              (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '',
            );
          });
        expect(bareText).toBe(false);
      } finally {
        // La spec relâche ce qu'elle a dressé : rencontre close (si elle a pu
        // naître), monstre retiré — chacun tenté quoi qu'il arrive de l'autre.
        try {
          if (encId !== undefined) {
            await patchEncounter(encId, { status: 'ended' }, seed().gm.token);
          }
        } finally {
          deleted = await fetch(`${API_BASE}/api/monsters/${slug}`, {
            method: 'DELETE',
            headers: auth,
            signal: AbortSignal.timeout(5000),
          });
        }
      }
      if (!deleted?.ok) throw new Error(`suppression « ${BARE_NAME} » → ${deleted?.status}`);
    },
  );
});
