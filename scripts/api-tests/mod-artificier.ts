/**
 * Artificier — automatisations (2026-12) : liste de sorts de la classe, sorts
 * de spécialité toujours préparés, compteur de l’Objet de stockage de sort,
 * et les imprégnations d’objets — imprégner une ligne de SA fiche, plafond,
 * éligibilité, CA miroir du traqueur, objet prêté à un allié, retrait où
 * qu’il soit porté, passage au +2 au niveau 10, nettoyage des orphelins.
 */
import { api, createCharacter, eq, type Fixtures, ok, type ServerHandle } from './harness.ts';

export async function run(base: string, fx: Fixtures, srv: ServerHandle): Promise<void> {
  const P = fx.partyId;
  const GM = fx.gm.token;
  const seedId = (name: string): number =>
    srv.query('SELECT id FROM items WHERE name = ? AND source = ?', name, 'srd').id;
  const itemName = (itemId: number): string =>
    srv.query('SELECT name_fr FROM items WHERE id = ?', itemId).name_fr;
  const addFeature = async (charId: number, catalogId: string, title: string) =>
    api(base, 'POST', `/api/characters/${charId}/features`, {
      token: GM,
      body: { title, catalogId },
    });

  // ---------- fixtures dédiées : artificier niveau 2, INT 16 (mod +3) ----------
  const arti = await createCharacter(base, GM, P, {
    name: 'Niklaas',
    classes: [{ classKey: 'Artificier', level: 2 }],
    dexterity: 12,
    intelligence: 16,
    maxHp: 20,
  });
  const INF = `/api/characters/${arti.id}/infusions`;
  const imbue = (inventoryId: number, infusionId: string, token: string = GM) =>
    api(base, 'POST', `${INF}/imbue`, { token, body: { inventoryId, infusionId } });
  const release = (itemId: number, token: string = GM) =>
    api(base, 'POST', `${INF}/release`, { token, body: { itemId } });
  const state = async () => (await api(base, 'GET', INF, { token: GM })).data;
  const entryOf = async (predicate: (e: any) => boolean): Promise<any> => {
    const res = await api(base, 'GET', `/api/characters/${arti.id}/inventory`, { token: GM });
    return res.data.entries.find(predicate);
  };

  // ---------- état initial (niveau 2 : 4 connues, 2 objets) ----------
  let r = await api(base, 'GET', INF, { token: GM });
  eq(r.status, 200, 'GET infusions (MD)');
  eq(r.data.artificierLevel, 2, 'niveau d’artificier lu des lignes de classe');
  eq(r.data.knownMax, 4, '4 imprégnations connues au niveau 2');
  eq(r.data.infusedMax, 2, '2 objets imprégnés au niveau 2');
  eq(r.data.known.length, 0, 'aucune imprégnation connue');
  eq(r.data.objects.length, 0, 'aucun objet imprégné');
  r = await api(base, 'GET', INF, { token: fx.player.token });
  eq(r.status, 403, 'lecture : membre non propriétaire → 403');
  r = await api(base, 'GET', INF, { token: fx.outsider.token });
  eq(r.status, 403, 'lecture : étranger → 403');
  r = await api(base, 'GET', `/api/characters/${fx.charAlya.id}/infusions`, { token: GM });
  eq(r.data.artificierLevel, 0, 'non-artificier : niveau d’artificier 0');
  eq(r.data.infusedMax, 0, 'non-artificier : aucun objet imprégnable');

  // ---------- schémas TypeBox ----------
  r = await api(base, 'POST', `${INF}/imbue`, { token: GM, body: { inventoryId: 1 } });
  eq(r.status, 400, 'schéma : infusionId manquant → 400');
  r = await api(base, 'POST', `${INF}/release`, { token: GM, body: {} });
  eq(r.status, 400, 'schéma : retrait sans itemId → 400');
  r = await imbue(999999, 'artificier-imp-inconnue');
  eq(r.status, 400, 'imprégnation hors catalogue → 400');
  r = await imbue(999999, 'artificier-imp-arme-amelioree');
  eq(r.status, 400, 'imprégnation non apprise → 400');

  // ---------- niveau 2 requis ----------
  const novice = await createCharacter(base, GM, P, {
    name: 'Apprenti-forgeron',
    classes: [{ classKey: 'Artificier', level: 1 }],
    intelligence: 8,
    maxHp: 10,
  });
  r = await addFeature(novice.id, 'artificier-imp-arme-amelioree', 'Arme améliorée');
  eq(r.status, 201, 'l’apprenti connaît Arme améliorée');
  r = await api(base, 'POST', `/api/characters/${novice.id}/infusions/imbue`, {
    token: GM,
    body: { inventoryId: 999999, infusionId: 'artificier-imp-arme-amelioree' },
  });
  eq(r.status, 400, 'imprégnation au niveau 1 → 400');

  // ---------- imprégnations connues (lignes de trait du catalogue) ----------
  const KNOWN = [
    ['artificier-imp-serviteur-homoncule', 'Serviteur homoncule'],
    ['artificier-imp-arme-amelioree', 'Arme améliorée'],
    ['artificier-imp-arme-boomerang', 'Arme boomerang'],
    ['artificier-imp-defense-amelioree', 'Défense améliorée'],
    ['artificier-imp-focaliseur-arcanique-ameliore', 'Focaliseur arcanique amélioré'],
    ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
    ['artificier-imp-replique-d-objet-magique', 'Réplique d’objet magique'],
  ] as const;
  for (const [catalogId, title] of KNOWN) {
    r = await addFeature(arti.id, catalogId, title);
    eq(r.status, 201, `imprégnation connue : ${title}`);
  }
  r = await state();
  eq(r.known.length, 7, 'les lignes de trait du catalogue sont les imprégnations connues');
  eq(
    r.known.filter((id: string) => id === 'artificier-imp-replique-d-objet-magique').length,
    2,
    'une imprégnation répétable se connaît plusieurs fois',
  );

  // ---------- objets de la fiche ----------
  const longsword = seedId('Longsword');
  const chainShirt = seedId('Chain Shirt');
  const wand = seedId('Wand');
  const add = async (charId: number, itemId: number, quantity = 1): Promise<any> => {
    const res = await api(base, 'POST', `/api/characters/${charId}/inventory`, {
      token: GM,
      body: { itemId, quantity },
    });
    eq(res.status, 201, 'ajout d’objet à la fiche');
    return res.data.entry;
  };
  const swords = await add(arti.id, longsword, 2);
  const shirt = await add(arti.id, chainShirt);
  const stick = await add(arti.id, wand);
  const magicWeapon = srv.query(
    "SELECT id FROM items WHERE category = 'weapon' AND (magic_bonus > 0 OR rarity <> 'none') ORDER BY id LIMIT 1",
  );

  // ---------- éligibilité ----------
  r = await imbue(shirt.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 400, 'Arme améliorée sur une armure → 400');
  r = await imbue(swords.id, 'artificier-imp-focaliseur-arcanique-ameliore');
  eq(r.status, 400, 'Focaliseur arcanique amélioré sur une épée → 400');
  r = await imbue(swords.id, 'artificier-imp-arme-boomerang');
  eq(r.status, 400, 'Arme boomerang sur une arme sans la propriété lancer → 400');
  r = await imbue(stick.id, 'artificier-imp-serviteur-homoncule');
  eq(r.status, 400, 'imprégnation sans objet (homoncule) → 400');
  r = await imbue(999999, 'artificier-imp-arme-amelioree');
  eq(r.status, 404, 'ligne d’inventaire inconnue → 404');
  const branSword = await add(fx.charBran.id, longsword);
  r = await imbue(branSword.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 404, 'une ligne d’une AUTRE fiche → 404');
  if (magicWeapon) {
    const magic = await add(arti.id, magicWeapon.id);
    r = await imbue(magic.id, 'artificier-imp-arme-amelioree');
    eq(r.status, 400, 'objet déjà magique → 400');
  }
  r = await imbue(swords.id, 'artificier-imp-arme-amelioree', fx.player.token);
  eq(r.status, 403, 'écriture : membre non propriétaire → 403');

  // ---------- CA miroir du traqueur : armure portée imprégnée ----------
  r = await api(base, 'PATCH', `/api/inventory/${shirt.id}`, {
    token: GM,
    body: { equipped: true },
  });
  eq(r.status, 200, 'cotte de mailles portée');
  const shirtAc = srv.query('SELECT ac_base FROM items WHERE id = ?', chainShirt).ac_base;
  const enc = await api(base, 'POST', `/api/parties/${P}/encounters`, {
    token: GM,
    body: { name: 'Essai des imprégnations' },
  });
  r = await api(base, 'POST', `/api/encounters/${enc.data.encounter.id}/combatants/player`, {
    token: GM,
    body: { characterIds: [arti.id] },
  });
  eq(r.status, 201, 'combatant ajouté');
  const combatantId = r.data.combatants[0].id;
  // Cotte de mailles + DEX 12 (+1)
  eq(r.data.combatants[0].armorClass, shirtAc + 1, 'CA du combatant : armure + DEX');
  const combatantAc = (): number =>
    srv.query('SELECT armor_class AS ac FROM combatants WHERE id = ?', combatantId).ac;

  r = await imbue(shirt.id, 'artificier-imp-defense-amelioree');
  eq(r.status, 200, 'imprégner l’armure portée');
  eq(r.data.itemName, `${itemName(chainShirt)} +1`, 'nom de l’objet imprégné (FR)');
  const worn = await entryOf((e) => e.item.infusionId === 'artificier-imp-defense-amelioree');
  ok(!!worn, 'l’objet imprégné vit dans l’inventaire');
  eq(worn.equipped, true, 'l’objet imprégné porte l’équipement de la ligne d’origine');
  eq(worn.item.magicBonus, 1, 'bonus magique +1');
  eq(worn.item.derivedFromItemId, chainShirt, 'objet dérivé de l’ordinaire');
  eq(worn.storageLocationId, shirt.storageLocationId, 'même emplacement');
  eq(combatantAc(), shirtAc + 2, 'CA du traqueur remirée : armure +1 portée');
  eq(
    srv.query('SELECT COUNT(*) AS c FROM inventory WHERE id = ?', shirt.id).c,
    0,
    'l’unité ordinaire a cédé sa place',
  );
  const infusedItem = srv.query('SELECT * FROM items WHERE id = ?', worn.itemId);
  eq(infusedItem.source, 'custom', 'objet imprégné : ligne custom (hors catalogue)');
  eq(
    infusedItem.ac_base,
    null,
    'CA de base nulle : le nom « +1 » porte le bonus (projection traqueur)',
  );
  r = await imbue(worn.id, 'artificier-imp-arme-boomerang');
  eq(r.status, 400, 'un objet déjà imprégné → 400');

  // ---------- imprégner une unité d’une pile ----------
  r = await imbue(swords.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 200, 'imprégner une épée de la pile de deux');
  eq(
    srv.query('SELECT quantity AS q FROM inventory WHERE id = ?', swords.id).q,
    1,
    'la pile ordinaire ne garde qu’une unité',
  );
  const infusedSword = await entryOf((e) => e.item.infusionId === 'artificier-imp-arme-amelioree');
  eq(infusedSword.quantity, 1, 'une unité imprégnée');
  eq(infusedSword.equipped, false, 'non portée comme la ligne d’origine');
  eq(infusedSword.item.baseWeapon, 'Longsword', 'l’objet imprégné garde sa clé d’arme');

  // ---------- doublons et plafond ----------
  r = await imbue(swords.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 409, 'la même imprégnation deux fois → 409');
  r = await imbue(stick.id, 'artificier-imp-focaliseur-arcanique-ameliore');
  eq(r.status, 409, 'plafond de 2 objets au niveau 2 → 409');
  r = await state();
  eq(r.objects.length, 2, 'deux objets imprégnés');
  ok(
    r.objects.every((o: any) => o.holders[0]?.characterId === arti.id),
    'chaque objet imprégné porte son porteur',
  );

  // ---------- objet prêté à un allié : suivi, puis retrait où qu’il soit ----------
  r = await api(base, 'POST', `/api/characters/${arti.id}/transfer`, {
    token: GM,
    body: { toCharacterId: fx.charBran.id, inventoryId: infusedSword.id, quantity: 1 },
  });
  eq(r.status, 200, 'l’objet imprégné se donne à un allié');
  r = await state();
  const swordObj = r.objects.find((o: any) => o.infusionId === 'artificier-imp-arme-amelioree');
  eq(swordObj.holders.length, 1, 'l’objet imprégné prêté reste suivi');
  eq(swordObj.holders[0].characterId, fx.charBran.id, '…chez son porteur');
  eq(swordObj.holders[0].characterName, 'Bran', 'nom du porteur');
  // La ligne prêtée a grossi à la main (stepper « + ») : chaque unité
  // imprégnée revient à l'ordinaire — aucune ne se perd.
  srv.exec(
    'UPDATE inventory SET quantity = quantity + 1 WHERE character_id = ? AND item_id = ?',
    fx.charBran.id,
    swordObj.itemId,
  );
  r = await release(swordObj.itemId);
  eq(r.status, 200, 'retirer l’imprégnation d’un objet prêté');
  eq(r.data.itemName, itemName(longsword), 'l’objet redevient ordinaire');
  eq(
    srv.query(
      'SELECT COALESCE(SUM(quantity), 0) AS q FROM inventory WHERE character_id = ? AND item_id = ?',
      fx.charBran.id,
      longsword,
    ).q,
    3,
    'l’allié porte l’objet ordinaire à la place (son épée + les 2 unités imprégnées)',
  );
  eq(
    srv.query('SELECT COUNT(*) AS c FROM items WHERE id = ?', swordObj.itemId).c,
    0,
    'l’objet imprégné disparaît',
  );
  r = await state();
  eq(r.objects.length, 1, 'l’imprégnation libère sa place');
  r = await release(longsword);
  eq(r.status, 404, 'retirer : objet non imprégné → 404');
  r = await release(longsword, fx.player.token);
  eq(r.status, 403, 'retrait : membre non propriétaire → 403');

  // ---------- retrait d’une armure portée ----------
  r = await state();
  r = await release(r.objects[0].itemId);
  eq(r.status, 200, 'retirer l’imprégnation de l’armure');
  eq(r.data.itemName, itemName(chainShirt), 'nom de l’objet ordinaire rendu');
  const back = await entryOf((e) => e.item.id === chainShirt);
  eq(back.equipped, true, 'l’armure ordinaire revient portée');
  eq(combatantAc(), shirtAc + 1, 'CA du traqueur de retour à l’armure ordinaire');

  // ---------- objet de base disparu ----------
  r = await imbue(stick.id, 'artificier-imp-focaliseur-arcanique-ameliore');
  eq(r.status, 200, 'imprégner la baguette');
  const stickObj = (await state()).objects[0];
  srv.exec('UPDATE items SET derived_from_item_id = NULL WHERE id = ?', stickObj.itemId);
  r = await release(stickObj.itemId);
  eq(r.status, 409, 'objet de base disparu → 409, imprégnation inchangée');
  eq(
    srv.query('SELECT COUNT(*) AS c FROM items WHERE id = ?', stickObj.itemId).c,
    1,
    'objet imprégné conservé',
  );
  srv.exec('UPDATE items SET derived_from_item_id = ? WHERE id = ?', wand, stickObj.itemId);
  r = await release(stickObj.itemId);
  eq(r.status, 200, 'base restaurée : retrait possible');

  // ---------- niveau 10 : +1 → +2 sur les objets imprégnés ----------
  r = await imbue(swords.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 200, 'ré-imprégner la dernière épée');
  const sword10 = await entryOf((e) => e.item.infusionId === 'artificier-imp-arme-amelioree');
  eq(sword10.item.magicBonus, 1, '+1 au niveau 2');
  r = await api(base, 'PATCH', `/api/characters/${arti.id}`, {
    token: GM,
    body: { classes: [{ classKey: 'Artificier', level: 10 }] },
  });
  eq(r.status, 200, 'passage au niveau 10');
  const sword10Row = srv.query(
    'SELECT name_fr, magic_bonus FROM items WHERE id = ?',
    sword10.itemId,
  );
  eq(sword10Row.magic_bonus, 2, 'au niveau 10 l’imprégnation améliorée passe à +2');
  eq(sword10Row.name_fr, `${itemName(longsword)} +2`, '…et son nom suit (un seul suffixe)');
  r = await state();
  eq(r.knownMax, 8, '8 imprégnations connues au niveau 10 (4/6/8/10/12)');
  eq(r.infusedMax, 4, '4 objets imprégnés au niveau 10');
  eq(r.objects[0].magicBonus, 2, 'l’état lit le bonus courant');

  // ---------- objet imprégné sorti de tout inventaire : place libérée ----------
  await api(base, 'DELETE', `/api/inventory/${sword10.id}`, { token: GM });
  eq(
    srv.query('SELECT COUNT(*) AS c FROM items WHERE id = ?', sword10.itemId).c,
    1,
    'l’objet imprégné reste en base avant le balayage',
  );
  r = await state();
  eq(r.objects.length, 0, 'objet jeté : sa place est libérée à la lecture');
  eq(
    srv.query('SELECT COUNT(*) AS c FROM items WHERE id = ?', sword10.itemId).c,
    0,
    '…et l’objet imprégné est balayé',
  );

  // ---------- traits du catalogue : Objets infusés sans compteur, Objet de
  // stockage de sort = max(2, 2 × mod INT) usages ----------
  r = await addFeature(arti.id, 'artificier-objets-infuses', 'Objets infusés');
  eq(r.data.feature.counterMax, null, 'Objets infusés : plus de compteur (suivi par les objets)');
  r = await addFeature(arti.id, 'artificier-objet-receptacle', 'Objet de stockage de sort');
  eq(r.data.feature.counterMax, 6, 'Objet de stockage de sort : max(2, 2 × 3) = 6 usages (INT 16)');
  eq(r.data.feature.counterCurrent, 6, 'compteur plein');
  r = await addFeature(novice.id, 'artificier-objet-receptacle', 'Objet de stockage de sort');
  eq(r.data.feature.counterMax, 2, 'INT 8 (mod −1) : plancher de 2 usages');

  // ---------- compagnons : un compteur, ses utilisations (compteur partagé) ----------
  // Les activations du canon et les actions du défenseur sont des utilisations
  // du catalogue (`pool`) : ni compteur propre ni rattachement stocké — le lien
  // se dérive du catalogue (groupFeaturePools, côté fiche).
  const canonnier = await createCharacter(base, GM, P, {
    name: 'Canon',
    classes: [{ classKey: 'Artificier', level: 15, subclassKey: 'artilleur' }],
    intelligence: 16,
    maxHp: 20,
  });
  r = await addFeature(canonnier.id, 'artilleur-canon-occulte', 'Canon occulte');
  eq(r.data.feature.counterMax, 2, 'canon occulte : 2 au niveau 15 (Position fortifiée)');
  r = await addFeature(
    canonnier.id,
    'artilleur-canon-lance-flammes',
    'Canon occulte : lance-flammes',
  );
  eq(r.data.feature.counterMax, null, 'une activation du canon : pas de compteur propre');
  eq(r.data.feature.poolOwnerId ?? null, null, '…ni de rattachement stocké (lien du catalogue)');
  const armurier = await createCharacter(base, GM, P, {
    name: 'Forgeron',
    classes: [{ classKey: 'Artificier', level: 5, subclassKey: 'forgeron-de-guerre' }],
    intelligence: 16,
    maxHp: 20,
  });
  r = await addFeature(
    armurier.id,
    'forgeron-defenseur-reparation',
    'Défenseur d’acier : réparation',
  );
  eq(r.data.feature.counterMax, 3, 'réparation du défenseur : 3 par repos long');
  r = await addFeature(
    armurier.id,
    'forgeron-defenseur-parade',
    'Défenseur d’acier : parade d’attaque',
  );
  eq(r.data.feature.counterMax, null, 'parade d’attaque : une utilisation, pas un compteur');
  // Maîtrise chimique : un lancer PAR sort (AideDD), donc deux compteurs de 1.
  r = await addFeature(arti.id, 'alchimiste-maitrise-chimique', 'Maîtrise chimique');
  eq(r.data.feature.counterMax, null, 'maîtrise chimique : capacité passive, sans compteur');
  r = await addFeature(
    arti.id,
    'alchimiste-maitrise-chimique-restauration',
    'Maîtrise chimique : restauration supérieure',
  );
  eq(r.data.feature.counterMax, 1, '…un compteur de 1 pour restauration supérieure');
  r = await addFeature(
    arti.id,
    'alchimiste-maitrise-chimique-guerison',
    'Maîtrise chimique : guérison',
  );
  eq(r.data.feature.counterMax, 1, '…un compteur de 1 pour guérison');

  // ---------- liste de sorts de la classe ----------
  r = await api(base, 'GET', '/api/spells?class=Artificier', { token: GM });
  eq(r.status, 200, 'catalogue filtré sur la classe Artificier');
  eq(r.data.total, 89, '89 sorts d’artificier au catalogue');
  ok(
    r.data.spells.every((s: any) => s.classes.includes('Artificier')),
    'chaque sort rendu porte la classe',
  );

  // ---------- sorts de spécialité toujours préparés ----------
  const rayName = srv.query("SELECT name_fr FROM spells WHERE name = 'Ray of sickness'").name_fr;
  const alchimiste = await createCharacter(base, GM, P, {
    name: 'Zia',
    classes: [{ classKey: 'Artificier', level: 3, subclassKey: 'alchimiste' }],
    intelligence: 16,
    maxHp: 20,
  });
  r = await api(base, 'GET', `/api/characters/${alchimiste.id}/domain-spells`, { token: GM });
  eq(r.status, 200, 'sorts de spécialité (artificier)');
  eq(r.data.spells.length, 2, 'Alchimiste 3 : les 2 sorts du palier 1');
  eq(r.data.spells[0].name, 'Mot de guérison', 'sort de spécialité rendu en français');
  eq(r.data.spells[0].domainLevel, 1, 'palier d’acquisition');
  eq(r.data.spells[0].sourceClass, 'Artificier', 'classe d’origine portée par le sort (mod INT)');
  ok(
    r.data.spells.some((s: any) => s.name === rayName),
    'Ray of sickness résolu par son nom anglais',
  );
  r = await api(base, 'GET', `/api/characters/${alchimiste.id}/domain-spells?lang=en`, {
    token: GM,
  });
  eq(r.data.spells[0].name, 'Healing Word', 'nom anglais servi en langue EN');

  // Hors spécialité : rien (artificier sans sous-classe)
  r = await api(base, 'GET', `${INF.replace('/infusions', '')}/domain-spells`, { token: GM });
  eq(r.data.spells.length, 0, 'sans sous-classe : aucun sort de spécialité');

  // Ancienne fiche (colonnes à plat, sans lignes de classe) : le repli lit
  // character_class + subclass.
  const ancienne = await createCharacter(base, GM, P, {
    name: 'Vieille-fiche',
    classes: [{ classKey: 'Artificier', level: 5, subclassKey: 'artilleur' }],
    intelligence: 14,
    maxHp: 20,
  });
  srv.exec('DELETE FROM character_classes WHERE character_id = ?', ancienne.id);
  r = await api(base, 'GET', `/api/characters/${ancienne.id}/domain-spells`, { token: GM });
  eq(r.data.spells.length, 4, 'repli colonnes à plat : Artilleur 5 = 4 sorts (paliers 1 et 3)');
  ok(
    r.data.spells.every((s: any) => s.sourceClass === 'Artificier'),
    'le repli porte aussi la classe d’origine',
  );

  // ---------- suppression de l’artificier : ses imprégnations finissent ----------
  // RAW : l’imprégnation finit à la mort de l’artificier. La clé posée par la
  // migration suit le schéma (SET NULL) — sans elle, la suppression échouait
  // sur la contrainte dès qu’un objet était imprégné.
  const defunt = await createCharacter(base, GM, P, {
    name: 'Fin-de-Regard',
    classes: [{ classKey: 'Artificier', level: 2 }],
    intelligence: 16,
    maxHp: 20,
  });
  await addFeature(defunt.id, 'artificier-imp-arme-amelioree', 'Arme améliorée');
  await addFeature(defunt.id, 'artificier-imp-defense-amelioree', 'Défense améliorée');
  const epeeDefunt = await add(defunt.id, longsword);
  const gardeDefunt = await add(defunt.id, chainShirt);
  r = await api(base, 'POST', `/api/characters/${defunt.id}/infusions/imbue`, {
    token: GM,
    body: { inventoryId: epeeDefunt.id, infusionId: 'artificier-imp-arme-amelioree' },
  });
  eq(r.status, 200, 'le défunt imprègne son épée');
  const epeeMagique = srv.query(
    'SELECT id FROM inventory WHERE character_id = ? AND item_id IN (SELECT id FROM items WHERE infusion_id IS NOT NULL)',
    defunt.id,
  ).id;
  r = await api(base, 'POST', `/api/characters/${defunt.id}/infusions/imbue`, {
    token: GM,
    body: { inventoryId: gardeDefunt.id, infusionId: 'artificier-imp-defense-amelioree' },
  });
  eq(r.status, 200, '…et sa chemise de mailles');
  r = await api(base, 'POST', `/api/characters/${defunt.id}/transfer`, {
    token: GM,
    body: { toCharacterId: fx.charBran.id, inventoryId: epeeMagique, quantity: 1 },
  });
  eq(r.status, 200, 'l’épée imprégnée est prêtée à un allié');
  const epeesDeBran = (): number =>
    srv.query(
      'SELECT COALESCE(SUM(quantity), 0) AS q FROM inventory WHERE character_id = ? AND item_id = ?',
      fx.charBran.id,
      longsword,
    ).q;
  const avant = epeesDeBran();
  r = await api(base, 'DELETE', `/api/characters/${defunt.id}`, { token: GM });
  eq(r.status, 204, 'supprimer un artificier qui a imprégné');
  eq(epeesDeBran(), avant + 1, 'l’allié reçoit la version ordinaire de l’épée prêtée');
  eq(
    srv.query(
      'SELECT COUNT(*) AS c FROM items WHERE infused_by = ? OR (infusion_id IS NOT NULL AND id IN (SELECT item_id FROM inventory))',
      defunt.id,
    ).c,
    0,
    'aucun objet imprégné ne survit à son artificier',
  );
  ok(
    srv
      .queryAll('PRAGMA foreign_key_list(items)')
      .some((fk: any) => fk.from === 'infused_by' && fk.on_delete === 'SET NULL'),
    'la clé infused_by porte ON DELETE SET NULL, comme le schéma',
  );
}
