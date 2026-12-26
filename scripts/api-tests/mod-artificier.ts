/**
 * Artificier — automatisations (2026-12) : liste de sorts de la classe, sorts
 * de spécialité toujours préparés, compteur de l’Objet de stockage de sort,
 * et les imprégnations d’objets — imprégner une ligne de SA fiche, plafond,
 * éligibilité, CA miroir du traqueur, objet prêté à un allié, retrait où
 * qu’il soit porté, passage au +2 au niveau 10, nettoyage des orphelins —
 * et la revue de code : armure custom au traqueur, allié prévenu au +2,
 * bouclier / armure, illustration propre, modèle supprimé, annotation — et
 * les objets CRÉÉS par une imprégnation sans cible d'inventaire (Réplique
 * d'objet magique, homoncule, bottes) : nommés par le joueur, comptés dans le
 * même plafond — et l'oubli d'une imprégnation connue, qui met fin à son objet.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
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
  eq(r.data.created.length, 0, 'aucun objet créé');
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
  /** La ligne d'inventaire qui porte un objet, chez un personnage. */
  const rowOf = (characterId: number, itemId: number): number =>
    srv.query(
      'SELECT id FROM inventory WHERE character_id = ? AND item_id = ?',
      characterId,
      itemId,
    ).id;
  const rowsOf = (characterId: number, itemId: number): number =>
    srv.query(
      'SELECT COUNT(*) AS c FROM inventory WHERE character_id = ? AND item_id = ?',
      characterId,
      itemId,
    ).c;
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
  eq(r.status, 400, 'imprégnation sans cible (homoncule) : sans nom d’objet → 400');
  // apiMsg retrouve sa clé EN : le message du helper et la table de traduction
  // s'écrivent avec la MÊME apostrophe (une courbe face à une droite servait
  // le français à un joueur anglais).
  r = await api(base, 'POST', `${INF}/imbue?lang=en`, {
    token: GM,
    body: { inventoryId: stick.id, infusionId: 'artificier-imp-serviteur-homoncule' },
  });
  eq(
    r.data.error,
    'Name the item this infusion creates',
    'message d’imprégnation servi en anglais',
  );
  r = await imbue(999999, 'artificier-imp-arme-amelioree');
  eq(r.status, 404, 'ligne d’inventaire inconnue → 404');
  // Un PATCH fractionnaire écrit une quantité de 0 SANS supprimer la ligne :
  // elle ne porte alors aucune unité à échanger — rien ne se crée.
  // (une dague à part : la pile d'épées sert aux blocs suivants)
  const dagger = seedId('Dagger');
  const vide = await add(arti.id, dagger, 1);
  r = await api(base, 'PATCH', `/api/inventory/${vide.id}`, {
    token: GM,
    body: { quantity: 0.5 },
  });
  eq(
    srv.query('SELECT quantity AS q FROM inventory WHERE id = ?', vide.id).q,
    0,
    'un PATCH fractionnaire laisse une ligne à 0 unité',
  );
  r = await imbue(vide.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 400, 'imprégner une ligne sans unité → 400');
  eq(r.data.error, 'Aucune unité à imprégner sur cette ligne', '…le message le dit');
  eq(
    srv.query('SELECT COUNT(*) AS c FROM items WHERE derived_from_item_id = ?', dagger).c,
    0,
    'aucun objet dérivé ne naît d’une ligne vide',
  );
  srv.exec('DELETE FROM inventory WHERE id = ?', vide.id);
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
  // Des notes posées sur l'exemplaire imprégné suivent ses unités au retour à
  // l'ordinaire : la pile d'accueil n'en a pas, elle les prend (la fusion de
  // deux lignes les perdait).
  const epeesBranAvant = rowsOf(fx.charBran.id, longsword);
  r = await api(base, 'PATCH', `/api/inventory/${rowOf(fx.charBran.id, swordObj.itemId)}`, {
    token: fx.player.token,
    body: { notes: 'Gravée par Niklaas' },
  });
  eq(r.status, 200, 'le porteur note son exemplaire imprégné');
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
  eq(
    srv.query(
      'SELECT COUNT(*) AS c FROM inventory WHERE character_id = ? AND item_id = ? AND notes = ?',
      fx.charBran.id,
      longsword,
      'Gravée par Niklaas',
    ).c,
    1,
    'les notes de l’exemplaire suivent ses unités dans la pile ordinaire',
  );
  eq(
    rowsOf(fx.charBran.id, longsword),
    epeesBranAvant,
    'les unités rentrent dans la pile ordinaire existante (fusion, pas une ligne à côté)',
  );
  srv.exec('UPDATE inventory SET notes = NULL WHERE character_id = ?', fx.charBran.id);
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
  // Le lien vers l'objet de base a disparu : rien vers quoi revenir — l'objet
  // redevient ordinaire SUR PLACE (un refus le laissait magique, sans personne
  // pour le libérer).
  srv.exec('UPDATE items SET derived_from_item_id = NULL WHERE id = ?', stickObj.itemId);
  r = await release(stickObj.itemId);
  eq(r.status, 200, 'objet de base disparu : le retrait réussit quand même');
  const redevenu = srv.query(
    'SELECT infusion_id, magic_bonus, name_fr FROM items WHERE id = ?',
    stickObj.itemId,
  );
  eq(redevenu.infusion_id, null, '…la marque d’imprégnation est retirée');
  eq(redevenu.magic_bonus, null, '…le bonus magique aussi');
  eq(redevenu.name_fr, itemName(wand), '…et le nom redevient celui de l’objet ordinaire');
  r = await state();
  eq(r.objects.length, 0, 'l’imprégnation libère sa place');
  srv.exec(
    'DELETE FROM inventory WHERE character_id = ? AND item_id = ?',
    arti.id,
    stickObj.itemId,
  );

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

  // ---------- revue : armure custom au traqueur, allié prévenu au niveau 10,
  // bouclier / armure, illustration propre, modèle supprimé, annotation ----------
  const chef = await createCharacter(base, GM, P, {
    name: 'Niklaas-ancien',
    classes: [{ classKey: 'Artificier', level: 9 }],
    dexterity: 12,
    intelligence: 16,
    maxHp: 20,
  });
  const INF9 = `/api/characters/${chef.id}/infusions`;
  const imbue9 = (inventoryId: number, infusionId: string) =>
    api(base, 'POST', `${INF9}/imbue`, { token: GM, body: { inventoryId, infusionId } });
  for (const id of [
    'artificier-imp-defense-amelioree',
    'artificier-imp-armure-resistante',
    'artificier-imp-bouclier-repulsif',
    'artificier-imp-arme-amelioree',
  ]) {
    await addFeature(chef.id, id, id);
  }
  // Armure CUSTOM à nom personnel : sa base ne se lit que par sa clé. Imprégnée,
  // sa CA de base devient NULL (convention des objets magiques) — la projection
  // du traqueur doit porter la clé, sinon l'armure sortait de sa CA.
  r = await api(base, 'POST', `/api/parties/${P}/items`, {
    token: GM,
    body: { name: 'Tenue d’essai', category: 'armor', baseArmor: 'Chain Shirt' },
  });
  eq(r.status, 201, 'armure custom créée depuis une base SRD');
  const tenue = r.data.item.id;
  const tenueRow = await add(chef.id, tenue);
  await api(base, 'PATCH', `/api/inventory/${tenueRow.id}`, {
    token: GM,
    body: { equipped: true },
  });
  const essai = await api(base, 'POST', `/api/parties/${P}/encounters`, {
    token: GM,
    body: { name: 'Essai des armures custom' },
  });
  const essaiId = essai.data.encounter.id;
  r = await api(base, 'POST', `/api/encounters/${essaiId}/combatants/player`, {
    token: GM,
    body: { characterIds: [chef.id] },
  });
  eq(r.status, 201, 'combatant ajouté');
  const chefCombatant = r.data.combatants[0].id;
  // Chemise de mailles (13) + DEX 12 (+1)
  eq(r.data.combatants[0].armorClass, 14, 'CA du combatant : armure custom portée');
  r = await imbue9(tenueRow.id, 'artificier-imp-defense-amelioree');
  eq(r.status, 200, 'imprégner l’armure custom');
  eq(
    srv.query(
      'SELECT ac_base FROM items WHERE infusion_id IS NOT NULL AND derived_from_item_id = ?',
      tenue,
    ).ac_base,
    null,
    'l’armure imprégnée suit la convention des objets magiques (CA de base nulle)',
  );
  eq(
    srv.query('SELECT armor_class AS ac FROM combatants WHERE id = ?', chefCombatant).ac,
    15,
    'CA du traqueur : l’armure custom imprégnée compte (13 + 1 DEX + 1 magie)',
  );

  // L'armure imprégnée prêtée à un allié qui combat : au passage au niveau 10
  // de l'artificier, son +1 devient +2 — la CA du combattant de l'ALLIÉ suit.
  const tenueInfusee = srv.query(
    'SELECT id FROM items WHERE infusion_id IS NOT NULL AND derived_from_item_id = ?',
    tenue,
  ).id;
  srv.exec(
    'UPDATE inventory SET equipped = 0 WHERE character_id = ? AND item_id IN (SELECT id FROM items WHERE category = ?)',
    fx.charBran.id,
    'armor',
  );
  r = await api(base, 'POST', `/api/characters/${chef.id}/transfer`, {
    token: GM,
    body: { toCharacterId: fx.charBran.id, inventoryId: rowOf(chef.id, tenueInfusee), quantity: 1 },
  });
  eq(r.status, 200, 'l’armure imprégnée est prêtée à Bran');
  r = await api(base, 'PATCH', `/api/inventory/${rowOf(fx.charBran.id, tenueInfusee)}`, {
    token: GM,
    body: { equipped: true },
  });
  eq(r.status, 200, 'Bran la porte');
  r = await api(base, 'POST', `/api/encounters/${essaiId}/combatants/player`, {
    token: GM,
    body: { characterIds: [fx.charBran.id] },
  });
  eq(r.status, 201, 'Bran entre dans la rencontre');
  const branCombatant = r.data.combatants[0].id;
  const acBran = (): number =>
    srv.query('SELECT armor_class AS ac FROM combatants WHERE id = ?', branCombatant).ac;
  const acAvant = acBran();
  eq(acAvant, r.data.combatants[0].armorClass, 'CA lue du combatant de Bran');
  eq(acAvant, shirtAc + 2 + 1, 'chemise de mailles +1, DEX 16 plafonnée à +2');
  r = await api(base, 'PATCH', `/api/characters/${chef.id}`, { token: GM, body: { level: 10 } });
  eq(r.status, 200, 'l’artificier passe au niveau 10');
  eq(acBran(), acAvant + 1, 'la CA du combattant de l’ALLIÉ suit le passage au +2');
  eq(
    srv.query('SELECT magic_bonus FROM items WHERE id = ?', tenueInfusee).magic_bonus,
    2,
    'l’objet prêté est bien passé à +2',
  );

  // Bouclier et armure : deux familles distinctes selon l'imprégnation.
  const shield = seedId('Shield');
  const bouclierRow = await add(chef.id, shield);
  r = await imbue9(bouclierRow.id, 'artificier-imp-armure-resistante');
  eq(r.status, 400, 'Armure résistante sur un bouclier → 400');
  eq(
    r.data.error,
    'Cette imprégnation exige une armure (pas un bouclier)',
    '…le message nomme la famille attendue',
  );
  const chemiseRow = await add(chef.id, chainShirt);
  r = await imbue9(chemiseRow.id, 'artificier-imp-bouclier-repulsif');
  eq(r.status, 400, 'Bouclier répulsif sur une armure → 400');
  eq(r.data.error, 'Cette imprégnation exige un bouclier', '…idem');
  r = await imbue9(bouclierRow.id, 'artificier-imp-bouclier-repulsif');
  eq(r.status, 200, 'Bouclier répulsif sur un bouclier');
  const bouclierInfuse = srv.query(
    'SELECT id FROM items WHERE infusion_id IS NOT NULL AND derived_from_item_id = ?',
    shield,
  ).id;

  // Un objet imprégné est un dérivé d'un autre genre : la réinitialisation
  // d'annotation (retour à l'objet de base) ne le concerne pas — son retrait
  // passe par la fiche de l'artificier (droits, CA du traqueur, événements).
  r = await api(base, 'POST', `/api/inventory/${rowOf(chef.id, bouclierInfuse)}/annotation/reset`, {
    token: GM,
  });
  eq(
    r.status,
    409,
    'réinitialiser l’annotation d’un objet imprégné → 409 (retrait par la fiche de l’artificier)',
  );

  // Illustration téléversée : l'objet imprégné a SON fichier (jamais celui du
  // modèle, que la suppression de celui-ci efface).
  const TINY_JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
  const RAW_IP = { 'x-real-ip': '203.0.113.250' };
  r = await api(base, 'POST', `/api/parties/${P}/items`, {
    token: GM,
    body: { name: 'Épée de cérémonie', category: 'weapon', baseWeapon: 'Longsword' },
  });
  const epeeCustom = r.data.item.id;
  const form = new FormData();
  form.append('image', new Blob([TINY_JPEG]), 'illustration.jpg');
  const put = await fetch(`${base}/api/items/${epeeCustom}/image`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${GM}`, ...RAW_IP },
    body: form,
  });
  eq(put.status, 200, 'le MD illustre l’arme custom');
  const epeeCustomRow = await add(chef.id, epeeCustom);
  r = await imbue9(epeeCustomRow.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 200, 'imprégner l’arme illustrée');
  const epeeInfusee = srv.query(
    'SELECT id FROM items WHERE infusion_id IS NOT NULL AND derived_from_item_id = ?',
    epeeCustom,
  ).id;
  r = await api(base, 'GET', `/api/characters/${chef.id}/inventory`, { token: GM });
  const entreeInfusee = r.data.entries.find((e: any) => e.item.id === epeeInfusee);
  eq(entreeInfusee.item.hasImage, true, 'l’objet imprégné garde l’illustration');
  const image = await fetch(`${base}/api/items/${epeeInfusee}/image?token=${GM}`, {
    headers: RAW_IP,
  });
  eq(image.status, 200, '…servie par SA propre route d’image');
  ok(
    existsSync(join(srv.imagesDir, `${epeeInfusee}.jpg`)) &&
      existsSync(join(srv.imagesDir, `${epeeCustom}.jpg`)),
    'deux fichiers distincts : le dérivé ne partage pas celui du modèle',
  );
  r = await api(base, 'POST', `${INF9}/release`, {
    token: GM,
    body: { itemId: epeeInfusee },
  });
  eq(r.status, 200, 'retirer l’imprégnation de l’arme illustrée');
  ok(
    !existsSync(join(srv.imagesDir, `${epeeInfusee}.jpg`)) &&
      existsSync(join(srv.imagesDir, `${epeeCustom}.jpg`)),
    'au retrait, le fichier du dérivé part — celui du modèle reste',
  );

  // Le MD supprime le modèle custom d'un objet imprégné encore porté : le
  // modèle part, rien vers quoi revenir — l'objet redevient ordinaire sur
  // place (bonus et « +N » retirés), son porteur garde son objet. (Une arme :
  // Défense améliorée est déjà posée sur la tenue prêtée — une imprégnation ne
  // porte que sur UN objet à la fois.)
  r = await api(base, 'POST', `/api/parties/${P}/items`, {
    token: GM,
    body: { name: 'Lame de la serpente', category: 'weapon', baseWeapon: 'Longsword' },
  });
  const lame = r.data.item.id;
  const lameRow = await add(chef.id, lame);
  r = await imbue9(lameRow.id, 'artificier-imp-arme-amelioree');
  eq(r.status, 200, 'imprégner le modèle custom');
  const lameInfusee = srv.query(
    'SELECT id FROM items WHERE infusion_id IS NOT NULL AND derived_from_item_id = ?',
    lame,
  ).id;
  const lameLigne = rowOf(chef.id, lameInfusee);
  r = await api(base, 'DELETE', `/api/items/${lame}`, { token: GM });
  eq(r.status, 204, 'le MD supprime le modèle custom');
  const lameApres = srv.query(
    'SELECT infusion_id, magic_bonus, derived_from_item_id, COALESCE(name_fr, name) AS n FROM items WHERE id = ?',
    lameInfusee,
  );
  eq(lameApres.infusion_id, null, 'la copie imprégnée redevient ordinaire : marque retirée');
  eq(lameApres.magic_bonus, null, '…bonus magique retiré');
  eq(lameApres.derived_from_item_id, null, '…lien de filiation tombé avec le modèle');
  eq(lameApres.n, 'Lame de la serpente', '…nom sans le « +2 »');
  eq(
    srv.query('SELECT quantity AS q FROM inventory WHERE id = ?', lameLigne).q,
    1,
    'le porteur garde son objet',
  );
  // Restent imprégnés : l'armure prêtée à Bran et le bouclier — l'épée a été
  // retirée, la lame a perdu son modèle.
  r = await api(base, 'GET', INF9, { token: GM });
  ok(
    r.data.objects.length === 2 &&
      r.data.objects.every((o: any) => o.infusionId !== 'artificier-imp-arme-amelioree'),
    'les objets imprégnés restants : l’armure prêtée et le bouclier, rien d’autre',
  );

  // ---------- objets créés : les imprégnations sans cible comptent dans le plafond ----------
  // RAW : l'objet reproduit, la gemme de l'homoncule et les bottes sont des
  // objets imprégnés — ils prennent une place. Aucune ligne d'inventaire à
  // imprégner : le joueur NOMME l'objet en posant l'imprégnation, et le nom
  // reste lu sur la ligne de trait qui la connaît (savoir quel objet cette
  // imprégnation a créé). Artificier 6 : 3 objets imprégnés.
  const faiseur = await createCharacter(base, GM, P, {
    name: 'Sable-Visse',
    classes: [{ classKey: 'Artificier', level: 6 }],
    dexterity: 12,
    intelligence: 16,
    maxHp: 20,
  });
  const INFF = `/api/characters/${faiseur.id}/infusions`;
  const place = (infusionId: string, object: unknown, token: string = GM) =>
    api(base, 'POST', `${INFF}/imbue`, { token, body: { infusionId, object } });
  const releaseLine = (featureId: number) =>
    api(base, 'POST', `${INFF}/release`, { token: GM, body: { featureId } });
  const stateF = async () => (await api(base, 'GET', INFF, { token: GM })).data;
  const featuresF = async (): Promise<any[]> =>
    (await api(base, 'GET', `/api/characters/${faiseur.id}/features`, { token: GM })).data.features;
  const REPLIQUE = 'artificier-imp-replique-d-objet-magique';
  const HOMONCULE = 'artificier-imp-serviteur-homoncule';
  const BOTTES = 'artificier-imp-bottes-du-sentier-sinueux';
  for (const id of [REPLIQUE, REPLIQUE, HOMONCULE, BOTTES, 'artificier-imp-arme-amelioree']) {
    await addFeature(faiseur.id, id, id);
  }
  const linesF = (): any[] =>
    srv.queryAll(
      'SELECT id, catalog_id FROM character_features WHERE character_id = ? ORDER BY id',
      faiseur.id,
    );
  const repliques = () => linesF().filter((l: any) => l.catalog_id === REPLIQUE);
  const ligneDe = (catalogId: string): number =>
    linesF().find((l: any) => l.catalog_id === catalogId).id;

  // Garde-fous : un nom, une imprégnation apprise et SANS cible, le niveau 2,
  // et le propriétaire (ou le MD).
  r = await place(HOMONCULE, '   ');
  eq(r.status, 400, 'objet créé : un nom blanc → 400');
  eq(r.data.error, 'Nommez l’objet créé par cette imprégnation', '…qui dit de nommer l’objet');
  r = await api(base, 'POST', `${INFF}/imbue?lang=en`, {
    token: GM,
    body: { infusionId: HOMONCULE, object: ' ' },
  });
  eq(r.data.error, 'Name the item this infusion creates', 'message servi en anglais');
  r = await place(HOMONCULE, 'x'.repeat(81));
  eq(r.status, 400, 'objet créé : plus de 80 caractères → 400 (schéma)');
  r = await place('artificier-imp-arme-amelioree', 'Épée courte +1');
  eq(r.status, 400, 'imprégnation à cible : un nom ne remplace pas l’objet → 400');
  eq(
    r.data.error,
    'Cette imprégnation s’applique à un objet de l’inventaire',
    '…qui redit vers l’objet de l’inventaire',
  );
  r = await place('artificier-imp-arme-boomerang', 'Hache de lancer');
  eq(r.status, 400, 'objet créé : imprégnation non apprise → 400');
  r = await place(HOMONCULE, 'Gemme d’onyx', fx.player.token);
  eq(r.status, 403, 'objet créé : membre non propriétaire → 403');
  await addFeature(novice.id, REPLIQUE, 'Réplique d’objet magique');
  r = await api(base, 'POST', `/api/characters/${novice.id}/infusions/imbue`, {
    token: GM,
    body: { infusionId: REPLIQUE, object: 'Épée courte +1' },
  });
  eq(r.status, 400, 'objet créé au niveau 1 → 400');

  // La pose : le nom nettoyé, lu sur la ligne de trait et dans l'état.
  r = await place(REPLIQUE, '  Épée courte +1  ');
  eq(r.status, 200, 'poser Réplique d’objet magique en nommant l’objet');
  eq(r.data.itemName, 'Épée courte +1', 'le nom servi est nettoyé');
  r = await place(HOMONCULE, 'Gemme d’onyx');
  eq(r.status, 200, 'poser Serviteur homoncule');
  let sf = await stateF();
  eq(sf.infusedMax, 3, '3 objets imprégnés au niveau 6');
  eq(sf.created.length, 2, 'deux objets créés');
  ok(
    sf.created.some(
      (c: any) =>
        c.featureId === repliques()[0].id &&
        c.infusionId === REPLIQUE &&
        c.object === 'Épée courte +1',
    ),
    'l’objet créé désigne la ligne de trait qui connaît l’imprégnation',
  );
  ok(
    sf.created.some((c: any) => c.object === 'Gemme d’onyx'),
    '…et la gemme de l’homoncule',
  );
  let rowsF = await featuresF();
  eq(
    rowsF.find((f: any) => f.id === repliques()[0].id).infusedObject,
    'Épée courte +1',
    'la ligne de trait porte le nom de l’objet créé',
  );
  eq(
    rowsF.find((f: any) => f.id === repliques()[1].id).infusedObject,
    null,
    'le second exemplaire de Réplique est encore libre',
  );
  r = await place(HOMONCULE, 'Gemme de jade');
  eq(r.status, 409, 'une imprégnation non répétable ne se pose qu’une fois → 409');

  // Le plafond est COMMUN : un objet de l'inventaire et un objet créé se
  // disputent les mêmes places (3 au niveau 6).
  const epeeF = await add(faiseur.id, longsword);
  r = await api(base, 'POST', `${INFF}/imbue`, {
    token: GM,
    body: { inventoryId: epeeF.id, infusionId: 'artificier-imp-arme-amelioree' },
  });
  eq(r.status, 200, 'l’objet de l’inventaire prend la troisième place');
  r = await place(REPLIQUE, 'Bourse merveilleuse');
  eq(r.status, 409, 'quatrième objet (créé) → 409');
  eq(r.data.error, 'Maximum d’objets imprégnés atteint', '…au plafond d’objets imprégnés');

  // Retrait par la ligne de trait : le nom repart, la place se libère.
  const ligneHomoncule = ligneDe(HOMONCULE);
  r = await releaseLine(ligneHomoncule);
  eq(r.status, 200, 'retirer l’objet créé de l’homoncule');
  eq(r.data.itemName, 'Gemme d’onyx', 'la réponse nomme l’objet repris');
  sf = await stateF();
  eq(sf.created.length, 1, 'un seul objet créé reste');
  eq(
    (await featuresF()).find((f: any) => f.id === ligneHomoncule).infusedObject,
    null,
    'la ligne de trait ne porte plus de nom',
  );
  r = await releaseLine(ligneHomoncule);
  eq(r.status, 404, 'retirer deux fois le même objet créé → 404');
  r = await releaseLine(repliques()[1].id);
  eq(r.status, 404, 'retirer un objet jamais posé → 404');
  r = await releaseLine(999999);
  eq(r.status, 404, 'retirer par une ligne inconnue → 404');

  // Chaque exemplaire appris d'une répétable se pose séparément.
  r = await place(REPLIQUE, 'Bourse merveilleuse');
  eq(r.status, 200, 'le second exemplaire de Réplique crée son propre objet');
  sf = await stateF();
  eq(sf.created.length, 2, 'deux objets créés : les deux répliques');
  const chemiseF = await add(faiseur.id, chainShirt);
  await addFeature(faiseur.id, 'artificier-imp-defense-amelioree', 'Défense améliorée');
  r = await api(base, 'POST', `${INFF}/imbue`, {
    token: GM,
    body: { inventoryId: chemiseF.id, infusionId: 'artificier-imp-defense-amelioree' },
  });
  eq(r.status, 409, '…et l’inventier voit le plafond pris par les objets créés → 409');

  // Supprimer la ligne de trait (retrait de l'imprégnation connue depuis la
  // grille) libère la place de son objet : rien ne reste posé sans ligne.
  r = await api(base, 'DELETE', `/api/character-features/${repliques()[0].id}`, { token: GM });
  eq(r.status, 204, 'supprimer la ligne d’une imprégnation qui a créé un objet');
  sf = await stateF();
  eq(sf.created.length, 1, 'la place de son objet est libérée');
  eq(sf.created[0].object, 'Bourse merveilleuse', '…l’autre réplique reste posée');
  eq(
    sf.known.filter((id: string) => id === REPLIQUE).length,
    1,
    '…et son exemplaire n’est plus connu',
  );

  // Une ligne qui cesse d'être une imprégnation (catalogue changé à la main)
  // n'entraîne plus son objet.
  r = await place(BOTTES, 'Bottes de cuir');
  eq(r.status, 200, 'poser Bottes du sentier sinueux');
  const ligneBottes = ligneDe(BOTTES);
  r = await api(base, 'PATCH', `/api/character-features/${ligneBottes}`, {
    token: GM,
    body: { catalogId: null },
  });
  eq(r.status, 200, 'la ligne cesse d’être une imprégnation connue');
  eq(r.data.feature.infusedObject, null, '…son objet créé ne reste pas posé');
  sf = await stateF();
  eq(sf.created.length, 1, 'une seule ligne d’objet créé demeure');

  // ---------- oublier une imprégnation connue : son objet s'en va ----------
  // La loi tient à la LIGNE de trait, pas au bouton « Oublier » : supprimer la
  // ligne (depuis la section des imprégnations ou la grille des traits) ou lui
  // changer de catalogue met fin à l'imprégnation — chaque objet qu'elle
  // imprégnait redevient ordinaire où qu'il est porté, et la CA du traqueur
  // suit. État : la réplique « Bourse merveilleuse » (créée) et l'épée
  // imprégnée d'Arme améliorée — 2 places sur 3.
  const entreesF = async (): Promise<any[]> =>
    (await api(base, 'GET', `/api/characters/${faiseur.id}/inventory`, { token: GM })).data.entries;
  const unitesDe = (characterId: number, itemId: number): number =>
    srv.query(
      'SELECT COALESCE(SUM(quantity), 0) AS q FROM inventory WHERE character_id = ? AND item_id = ?',
      characterId,
      itemId,
    ).q;
  r = await api(base, 'PATCH', `/api/inventory/${chemiseF.id}`, {
    token: GM,
    body: { equipped: true },
  });
  eq(r.status, 200, 'la cotte de mailles de l’artificier est portée');
  r = await api(base, 'POST', `/api/encounters/${enc.data.encounter.id}/combatants/player`, {
    token: GM,
    body: { characterIds: [faiseur.id] },
  });
  eq(r.status, 201, 'l’artificier rejoint la rencontre (CA du traqueur)');
  const combatantF = r.data.combatants[0].id;
  const acF = (): number =>
    srv.query('SELECT armor_class AS ac FROM combatants WHERE id = ?', combatantF).ac;
  eq(acF(), shirtAc + 1, 'CA du traqueur : armure + DEX');

  // L'épée imprégnée est prêtée à un allié : l'oubli la rend ordinaire CHEZ LUI.
  const epeeOubli = (await stateF()).objects.find(
    (o: any) => o.infusionId === 'artificier-imp-arme-amelioree',
  );
  ok(!!epeeOubli, 'l’épée imprégnée d’Arme améliorée est là');
  r = await api(base, 'POST', `/api/characters/${faiseur.id}/transfer`, {
    token: GM,
    body: {
      toCharacterId: fx.charBran.id,
      inventoryId: epeeOubli.holders[0].inventoryId,
      quantity: 1,
    },
  });
  eq(r.status, 200, 'l’épée imprégnée est prêtée à l’allié');
  const epeesAllie = unitesDe(fx.charBran.id, longsword);

  // L'armure portée prend la troisième place : CA du traqueur +1.
  r = await api(base, 'POST', `${INFF}/imbue`, {
    token: GM,
    body: { inventoryId: chemiseF.id, infusionId: 'artificier-imp-defense-amelioree' },
  });
  eq(r.status, 200, 'imprégner l’armure portée (troisième place)');
  eq(acF(), shirtAc + 2, 'CA du traqueur remirée : armure +1 portée');
  const chemiseOubli = (await stateF()).objects.find(
    (o: any) => o.infusionId === 'artificier-imp-defense-amelioree',
  );

  // Oublier une imprégnation dont l'objet est porté : l'ordinaire revient
  // porté, la CA du traqueur suit, la place se libère.
  r = await api(
    base,
    'DELETE',
    `/api/character-features/${ligneDe('artificier-imp-defense-amelioree')}`,
    {
      token: GM,
    },
  );
  eq(r.status, 204, 'oublier Défense améliorée (sa ligne de trait supprimée)');
  eq(acF(), shirtAc + 1, 'CA du traqueur de retour à l’armure ordinaire, dans la transaction');
  eq(
    srv.query('SELECT COUNT(*) AS c FROM items WHERE id = ?', chemiseOubli.itemId).c,
    0,
    'l’armure imprégnée disparaît',
  );
  const chemiseRetour = (await entreesF()).find((e: any) => e.item.id === chainShirt);
  ok(!!chemiseRetour, 'la cotte de mailles ordinaire est de retour dans l’inventaire');
  eq(chemiseRetour.equipped, true, '…et elle revient portée');
  sf = await stateF();
  ok(
    !sf.objects.some((o: any) => o.infusionId === 'artificier-imp-defense-amelioree'),
    'l’état ne liste plus l’objet oublié',
  );
  ok(!sf.known.includes('artificier-imp-defense-amelioree'), '…ni l’imprégnation connue');

  // Oublier l'imprégnation d'un objet PRÊTÉ : l'allié porte l'ordinaire.
  r = await api(
    base,
    'DELETE',
    `/api/character-features/${ligneDe('artificier-imp-arme-amelioree')}`,
    {
      token: GM,
    },
  );
  eq(r.status, 204, 'oublier Arme améliorée, dont l’épée est portée par un allié');
  eq(
    unitesDe(fx.charBran.id, longsword),
    epeesAllie + 1,
    'l’allié porte l’épée ordinaire à la place de l’imprégnée',
  );
  eq(
    srv.query('SELECT COUNT(*) AS c FROM items WHERE id = ?', epeeOubli.itemId).c,
    0,
    'l’épée imprégnée disparaît',
  );
  sf = await stateF();
  eq(sf.objects.length, 0, 'plus aucun objet imprégné : les places sont libres');
  eq(sf.created.length, 1, 'la réplique créée, elle, reste posée');

  // La place libérée se reprend : on réapprend, on réimprègne.
  await addFeature(faiseur.id, 'artificier-imp-arme-amelioree', 'Arme améliorée');
  const nouvelleEpee = await add(faiseur.id, longsword);
  r = await api(base, 'POST', `${INFF}/imbue`, {
    token: GM,
    body: { inventoryId: nouvelleEpee.id, infusionId: 'artificier-imp-arme-amelioree' },
  });
  eq(r.status, 200, 'la place de l’imprégnation oubliée se reprend');

  // Un changement de catalogue qui quitte l'imprégnation suit la même loi.
  r = await api(
    base,
    'PATCH',
    `/api/character-features/${ligneDe('artificier-imp-arme-amelioree')}`,
    {
      token: GM,
      body: { catalogId: null },
    },
  );
  eq(r.status, 200, 'la ligne cesse d’être une imprégnation connue');
  eq(
    unitesDe(faiseur.id, longsword),
    1,
    'l’épée redevient ordinaire dans l’inventaire de l’artificier',
  );
  sf = await stateF();
  eq(sf.objects.length, 0, 'aucun objet imprégné ne survit à son imprégnation oubliée');

  // Vers une AUTRE imprégnation : l'objet créé de l'ancienne ne change pas de
  // maître — il comptait pour la nouvelle et lui interdisait de poser le sien.
  r = await place(HOMONCULE, 'Gemme de jade');
  eq(r.status, 200, 'l’homoncule pose son objet');
  r = await api(base, 'PATCH', `/api/character-features/${ligneDe(HOMONCULE)}`, {
    token: GM,
    body: { catalogId: BOTTES },
  });
  eq(r.status, 200, 'la ligne passe d’une imprégnation à une autre');
  eq(r.data.feature.infusedObject, null, 'l’objet créé de l’ancienne ne suit pas');
  sf = await stateF();
  eq(sf.created.length, 1, 'sa place est libérée');

  // Deux lignes qui connaissent la MÊME imprégnation à cible (l'API générique
  // l'accepte) : la pose s'autorise tant qu'une ligne la connaît, l'imprégnation
  // ne s'achève donc qu'avec la dernière.
  await addFeature(faiseur.id, 'artificier-imp-arme-amelioree', 'Arme améliorée');
  await addFeature(faiseur.id, 'artificier-imp-arme-amelioree', 'Arme améliorée');
  const doubleEpee = await add(faiseur.id, longsword);
  r = await api(base, 'POST', `${INFF}/imbue`, {
    token: GM,
    body: { inventoryId: doubleEpee.id, infusionId: 'artificier-imp-arme-amelioree' },
  });
  eq(r.status, 200, 'imprégner pendant que deux lignes connaissent l’imprégnation');
  const lignesArme = (): any[] =>
    linesF().filter((l: any) => l.catalog_id === 'artificier-imp-arme-amelioree');
  eq(lignesArme().length, 2, 'deux lignes connaissent Arme améliorée');
  r = await api(base, 'DELETE', `/api/character-features/${lignesArme()[0].id}`, { token: GM });
  eq(r.status, 204, 'oublier un exemplaire');
  sf = await stateF();
  eq(sf.objects.length, 1, 'l’autre ligne connaît encore l’imprégnation : l’épée reste imprégnée');
  eq(
    sf.known.filter((id: string) => id === 'artificier-imp-arme-amelioree').length,
    1,
    '…et un exemplaire reste connu',
  );
  r = await api(base, 'DELETE', `/api/character-features/${lignesArme()[0].id}`, { token: GM });
  eq(r.status, 204, 'oublier le dernier exemplaire');
  sf = await stateF();
  eq(
    sf.objects.length,
    0,
    'la dernière ligne partie, l’imprégnation s’achève : l’épée redevient ordinaire',
  );
  eq(unitesDe(faiseur.id, longsword), 2, '…et l’ordinaire est de retour');
}
