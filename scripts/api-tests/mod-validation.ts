/**
 * Validation TypeBox des routes en écriture (phase 3 qualité backend) :
 * pilotes auth.ts, parties.ts, routes/combat/ et character-features.ts.
 *
 * Prouve le contrat INTANGIBLE de la conversion :
 *
 *  1. Les 400 « champ manquant / mal formé » gardent le MÊME statut et le
 *     MÊME message apiMsg FR qu'avant la conversion (les checks manuels des
 *     handlers restaient la spec ; les schémas rejettent désormais avant
 *     la route, la table de mapping validationMessage du setErrorHandler
 *     restitue le message métier exact).
 *  2. La version EN (Accept-Language) passe toujours par apiMsg.
 *  3. AUCUN message technique ajv EN (« must be object », « must have
 *     required property »…) ne fuit vers le joueur — les corps mal typés
 *     rendent le message FR de la route (asserts « schéma » : rouges avant
 *     la conversion, verts après).
 *  4. Les routes en écriture SANS corps (logout, refresh, open, resend — et
 *     les tours et suppressions du combat) acceptent toujours une requête
 *     sans body — leur schéma est délibérément permissif (NoBody).
 *  5. Le `null` d'une chaîne annulable atteint la route TEL QUEL (effacer
 *     la prose d'un objet, apprendre un sort sans classe d'origine) — un
 *     Type.Union le coercissait en chaîne vide ; les objets restent refusés.
 */
import { api, eq, type Fixtures, ok, registerUser, type ServerHandle } from './harness.ts';

export async function run(base: string, fx: Fixtures, srv: ServerHandle): Promise<void> {
  // ---------- auth : 400 i18n inchangés (avant ET après conversion) ----------
  let r = await api(base, 'POST', '/api/auth/login', { body: {} });
  eq(r.status, 400, 'login vide → 400');
  eq(r.data.error, 'nom d’utilisateur et mot de passe requis', 'login vide : message FR inchangé');

  r = await api(base, 'POST', '/api/auth/login', {
    body: {},
    headers: { 'accept-language': 'en' },
  });
  eq(r.status, 400, 'login vide (EN) → 400');
  eq(r.data.error, 'username and password required', 'login vide : apiMsg EN toujours actif');

  r = await api(base, 'POST', '/api/auth/register', { body: { username: 'x' } });
  eq(r.status, 400, 'register incomplet → 400');
  eq(
    r.data.error,
    'nom d’utilisateur, mot de passe, nom affiché et adresse e-mail requis',
    'register incomplet : message FR inchangé',
  );

  r = await api(base, 'POST', '/api/auth/forgot-password', { body: {} });
  eq(r.status, 400, 'forgot sans e-mail → 400');
  eq(r.data.error, 'adresse e-mail requise', 'forgot sans e-mail : message FR inchangé');

  r = await api(base, 'POST', '/api/auth/reset-password', { body: { token: 'x' } });
  eq(r.status, 400, 'reset incomplet → 400');
  eq(r.data.error, 'jeton et nouveau mot de passe requis', 'reset incomplet : message FR inchangé');

  r = await api(base, 'POST', '/api/auth/verify-email', { body: {} });
  eq(r.status, 400, 'verify sans jeton → 400');
  eq(r.data.error, 'jeton de vérification requis', 'verify sans jeton : message FR inchangé');

  r = await api(base, 'POST', '/api/auth/password', { token: fx.gm.token, body: {} });
  eq(r.status, 400, 'password incomplet → 400');
  eq(
    r.data.error,
    'mot de passe actuel et nouveau mot de passe requis',
    'password incomplet : message FR inchangé',
  );

  // ---------- PATCH /me : 400 métier inchangés ----------
  r = await api(base, 'PATCH', '/api/auth/me', { token: fx.gm.token, body: {} });
  eq(r.status, 400, 'patch me vide → 400');
  eq(r.data.error, 'aucun champ à mettre à jour', 'patch me vide : message FR inchangé');

  r = await api(base, 'PATCH', '/api/auth/me', {
    token: fx.gm.token,
    body: { tutorialTabsDone: 'nope' },
  });
  eq(r.status, 400, 'patch me tutorialTabsDone non-tableau → 400');
  eq(
    r.data.error,
    'liste d’onglets de tutoriel invalide',
    'tutorialTabsDone : message FR inchangé',
  );

  r = await api(base, 'PATCH', '/api/auth/me', {
    token: fx.gm.token,
    body: { email: { pas: 'une adresse' } },
  });
  eq(r.status, 400, 'patch me e-mail non-chaîne → 400');
  eq(r.data.error, 'adresse e-mail invalide', 'e-mail non-chaîne : message FR inchangé');

  // ---------- parties : 400 métier inchangés ----------
  r = await api(base, 'POST', '/api/parties', { token: fx.gm.token, body: {} });
  eq(r.status, 400, 'create party sans nom → 400');
  eq(r.data.error, 'name is required', 'create party sans nom : message inchangé');

  r = await api(base, 'POST', '/api/parties/join', { token: fx.gm.token, body: {} });
  eq(r.status, 400, 'join sans code → 400');
  eq(r.data.error, 'inviteCode is required', 'join sans code : message inchangé');

  r = await api(base, 'POST', `/api/parties/${fx.partyId}/bans`, {
    token: fx.gm.token,
    body: { userId: 'abc' },
  });
  eq(r.status, 400, 'ban userId non numérique → 400');
  eq(r.data.error, 'userId is required', 'ban userId non numérique : message inchangé');

  r = await api(base, 'PATCH', `/api/parties/${fx.partyId}`, {
    token: fx.gm.token,
    body: { encumbranceMode: 'weird' },
  });
  eq(r.status, 400, 'patch party mode invalide → 400');
  eq(r.data.error, 'invalid encumbranceMode', 'patch party mode invalide : message inchangé');

  // ---------- routes en écriture sans corps :toujours acceptées ----------
  r = await api(base, 'POST', '/api/auth/logout', { token: fx.gm.token });
  eq(r.status, 204, 'logout sans body → 204');

  r = await api(base, 'POST', '/api/auth/refresh');
  eq(r.status, 400, 'refresh sans cookie ni body → 400');
  eq(
    r.data.error,
    'jeton de rafraîchissement requis',
    'refresh : preuve attendue par cookie — le message métier prime (schéma permissif)',
  );

  r = await api(base, 'POST', `/api/parties/${fx.partyId}/open`, { token: fx.gm.token });
  eq(r.status, 200, 'open sans body → 200');
  eq(r.data.ok, true, 'open sans body : {ok:true}');

  // resend : utilisateur FRAIS (adresse non vérifiée) — le module emails a
  // pu vérifier l'adresse des fixtures entre-temps, et un compte vérifié
  // répond légitimement 400 « aucune adresse e-mail à vérifier ».
  const fresh = await registerUser(base, 'valresend');
  r = await api(base, 'POST', '/api/auth/verify-email/resend', { token: fresh.token });
  eq(r.status, 200, 'resend sans body → 200 (compte non vérifié, e-mails mockés)');

  // ---------- corps mal typés : AUCUNE fuite ajv EN vers le joueur ----------
  // (asserts « schéma » : rouges avant la conversion TypeBox, verts après —
  // le mapping validationMessage du setErrorHandler restitue le message
  // métier FR, jamais « must be object » / « must be string » d'ajv.)
  r = await api(base, 'POST', '/api/auth/login', {
    body: { username: { piège: 1 }, password: 'password123' },
  });
  eq(r.status, 400, 'login username objet → 400 (schéma)');
  eq(
    JSON.stringify(Object.keys(r.data)),
    '["error"]',
    'corps 400 de validation = { error } uniquement (pas de payload ajv)',
  );
  eq(
    r.data.error,
    'nom d’utilisateur et mot de passe requis',
    'login username objet : message FR métier, zéro fuite ajv',
  );

  r = await api(base, 'POST', '/api/auth/register', {
    body: {
      username: { piège: 1 },
      password: 'password123',
      displayName: 'X',
      email: 'x@example.com',
    },
  });
  eq(r.status, 400, 'register username objet → 400 (schéma, était 201 silencieux avant)');
  eq(
    r.data.error,
    'nom d’utilisateur, mot de passe, nom affiché et adresse e-mail requis',
    'register username objet : message FR métier, zéro fuite ajv',
  );

  r = await api(base, 'POST', '/api/parties/join', {
    token: fx.gm.token,
    body: { inviteCode: { piège: 1 } },
  });
  eq(r.status, 400, 'join inviteCode objet → 400 (schéma, était 404 avant)');
  eq(
    r.data.error,
    'inviteCode is required',
    'join inviteCode objet : message métier, zéro fuite ajv',
  );

  r = await api(base, 'PATCH', '/api/auth/me', {
    token: fx.gm.token,
    body: { displayName: { piège: 1 } },
  });
  eq(r.status, 400, 'patch me displayName objet → 400 (schéma, était 200 avant)');
  eq(
    r.data.error,
    'le nom affiché doit contenir entre 1 et 40 caractères',
    'displayName objet : message FR métier, zéro fuite ajv',
  );

  ok(
    !JSON.stringify(r.data).match(/must be|required property|ajv/i),
    'aucun fragment de message technique ajv dans la réponse',
  );

  // ---------- combat : mêmes 400 métier, zéro fuite ajv ----------
  // Rencontre DÉDIÉE au module : rien ne survit à la passe.
  const enc = (
    await api(base, 'POST', `/api/parties/${fx.partyId}/encounters`, {
      token: fx.gm.token,
      body: { name: 'Validation combat' },
    })
  ).data.encounter;
  const slug = srv.query('SELECT slug FROM monsters WHERE hit_dice IS NOT NULL LIMIT 1').slug;
  /**
   * Un refus parle comme la route : 400, { error } seul, le message métier
   * FR — jamais le wording anglais d'ajv. `body` undefined : sans corps.
   */
  const refused = async (
    method: 'POST' | 'PATCH',
    path: string,
    body: unknown,
    message: string,
    what: string,
  ): Promise<void> => {
    const res = await api(base, method, path, { token: fx.gm.token, body });
    eq(res.status, 400, `${what} → 400`);
    eq(JSON.stringify(Object.keys(res.data)), '["error"]', `${what} : { error } uniquement`);
    eq(res.data.error, message, `${what} : message métier FR, zéro fuite ajv`);
  };
  try {
    // Création : nom manquant, corps absent, nom objet (était un 500).
    const create = `/api/parties/${fx.partyId}/encounters`;
    await refused('POST', create, {}, 'Le nom est requis', 'create sans nom');
    await refused('POST', create, undefined, 'Le nom est requis', 'create sans corps');
    await refused('POST', create, { name: { piège: 1 } }, 'Le nom est requis', 'create nom objet');
    r = await api(base, 'POST', create, {
      token: fx.gm.token,
      body: {},
      headers: { 'accept-language': 'en' },
    });
    eq(r.data.error, 'Name is required', 'create sans nom (EN) : apiMsg EN');

    // PATCH rencontre : « no fields to update » sans corps, le statut mal
    // typé rend le message de la route — et round, champ permissif, reste
    // vérifié par elle (la chaîne '2' ne passe pas la coercion).
    const patchEnc = `/api/encounters/${enc.id}`;
    await refused(
      'PATCH',
      patchEnc,
      { name: { piège: 1 } },
      'requête invalide',
      'patch rencontre nom objet',
    );
    await refused(
      'PATCH',
      patchEnc,
      { status: { piège: 1 } },
      "Statut invalide ('setup' | 'active' | 'ended')",
      'patch rencontre statut objet',
    );
    r = await api(base, 'PATCH', patchEnc, {
      token: fx.gm.token,
      body: { status: { piège: 1 } },
      headers: { 'accept-language': 'en' },
    });
    eq(
      r.data.error,
      "Invalid status ('setup' | 'active' | 'ended')",
      'patch rencontre statut objet (EN)',
    );
    // L'issue du combat : un objet est refusé par le schéma (NullableString),
    // un nombre est coercé en chaîne puis refusé par la route — les deux
    // parlent le métier, jamais le wording ajv.
    await refused(
      'PATCH',
      patchEnc,
      { outcome: { piège: 1 } },
      'requête invalide',
      'patch rencontre issue objet',
    );
    await refused(
      'PATCH',
      patchEnc,
      { outcome: 12 },
      "Issue invalide ('epic_win' | 'win' | 'stop' | 'flee' | 'loss' | 'terrible_loss')",
      'patch rencontre issue nombre',
    );
    await refused('PATCH', patchEnc, [], 'no fields to update', 'patch rencontre tableau');
    await refused(
      'PATCH',
      patchEnc,
      undefined,
      'no fields to update',
      'patch rencontre sans corps',
    );
    await refused(
      'PATCH',
      patchEnc,
      { round: '2' },
      'round doit être un entier ≥ 0',
      'round chaîne',
    );
    r = await api(base, 'PATCH', patchEnc, { token: fx.gm.token, body: { round: 3 } });
    eq(r.status, 200, 'round entier accepté');

    // Ajout de monstres.
    const addMob = `/api/encounters/${enc.id}/combatants/monster`;
    await refused('POST', addMob, undefined, 'monsterSlug requis', 'monstre sans corps');
    await refused(
      'POST',
      addMob,
      { monsterSlug: { piège: 1 } },
      'monsterSlug requis',
      'monstre slug objet',
    );
    await refused(
      'POST',
      addMob,
      { monsterSlug: slug, count: 'abc' },
      'requête invalide',
      'monstre count texte',
    );
    await refused(
      'POST',
      addMob,
      { monsterSlug: slug, nameHidden: 'nope' },
      'requête invalide',
      'monstre masque texte',
    );
    r = await api(base, 'POST', addMob, {
      token: fx.gm.token,
      body: { monsterSlug: slug, count: 2, nameHidden: true },
    });
    eq(r.status, 201, 'monstre valide accepté');
    eq(r.data.combatants.length, 2, 'deux monstres');
    eq(r.data.combatants[0].nameHidden, true, 'le masque passe tel quel');
    const mobs: Array<{ id: number }> = r.data.combatants;

    // Ajout de joueurs.
    const addPc = `/api/encounters/${enc.id}/combatants/player`;
    await refused(
      'POST',
      addPc,
      { characterIds: 'abc' },
      'characterId requis',
      'joueurs liste texte',
    );
    await refused(
      'POST',
      addPc,
      { characterId: { piège: 1 } },
      'characterId requis',
      'joueur id objet',
    );
    await refused('POST', addPc, {}, 'characterId requis', 'joueurs à vide');

    // Initiative : un nombre manquant ou texte devient un 400 (la route
    // écrivait NaN, donc NULL) ; une chaîne numérique passe, comme l'arrondi
    // de la route l'acceptait.
    const init = `/api/encounters/${enc.id}/combatants/${mobs[0].id}/initiative`;
    await refused(
      'PATCH',
      init,
      { initiative: 'abc' },
      'initiative doit être un nombre',
      'initiative texte',
    );
    await refused(
      'PATCH',
      init,
      undefined,
      'initiative doit être un nombre',
      'initiative sans corps',
    );
    r = await api(base, 'PATCH', init, {
      token: fx.gm.token,
      body: { initiative: 'abc' },
      headers: { 'accept-language': 'en' },
    });
    eq(r.data.error, 'initiative must be a number', 'initiative texte (EN)');
    r = await api(base, 'PATCH', init, { token: fx.gm.token, body: { initiative: '15' } });
    eq(r.status, 200, 'initiative chaîne numérique acceptée');
    eq(
      srv.query('SELECT initiative AS i FROM combatants WHERE id = ?', mobs[0].id).i,
      15,
      'initiative stockée',
    );

    // PATCH combattant.
    const mob = `/api/combatants/${mobs[0].id}`;
    await refused('PATCH', mob, { hitPoints: { piège: 1 } }, 'PV invalides', 'PV objet');
    await refused('PATCH', mob, { armorClass: 'abc' }, 'CA invalide', 'CA texte');
    await refused('PATCH', mob, { defeated: 'nope' }, 'requête invalide', 'vaincu texte');
    await refused(
      'PATCH',
      mob,
      { conditions: [{ duration: 3 }] },
      'requête invalide',
      'condition sans nom',
    );
    await refused('PATCH', mob, undefined, 'no fields to update', 'patch combattant sans corps');
    // Les champs annulables gardent leur null, les PV négatifs passent.
    r = await api(base, 'PATCH', mob, {
      token: fx.gm.token,
      body: { conditions: [{ name: 'Étourdi', duration: null }], cardColor: null, hitPoints: -2 },
    });
    eq(r.status, 200, 'durée null, couleur null et PV négatifs acceptés');
    eq(
      r.data.combatant.conditions[0].duration,
      null,
      'une durée null (« jusqu’à dissipation ») reste null',
    );
    eq(r.data.combatant.cardColor, null, 'une couleur null reste null');
    eq(
      srv.query('SELECT card_color AS c FROM combatants WHERE id = ?', mobs[0].id).c,
      null,
      'couleur null en base',
    );

    // Routes sans corps : la requête atteint toujours la route.
    r = await api(base, 'POST', `/api/encounters/${enc.id}/next-turn`, { token: fx.gm.token });
    eq(r.status, 200, 'next-turn sans corps → 200');
    r = await api(base, 'POST', `/api/encounters/${enc.id}/prev-turn`, { token: fx.gm.token });
    eq(r.status, 400, 'prev-turn sans corps → 400 de la route');
    eq(r.data.error, "Plus d'historique de tour", 'prev-turn : le message métier de la route');
    r = await api(base, 'DELETE', `/api/combatants/${mobs[1].id}`, { token: fx.gm.token });
    eq(r.status, 204, 'DELETE combattant sans corps → 204');
    r = await api(base, 'DELETE', `/api/encounters/${enc.id}`, { token: fx.gm.token });
    eq(r.status, 204, 'DELETE rencontre sans corps → 204');
  } finally {
    await api(base, 'DELETE', `/api/encounters/${enc.id}`, { token: fx.gm.token });
  }

  // ---------- chaînes annulables : le null d'effacement atteint la route ----------
  // Mesuré (2026-12-15) : un Type.Union([String, Null]) coercit le null en
  // chaîne vide — « effacer la prose » d'un objet écrivait '' et le
  // `classSource: null` de l'apprentissage d'un sort se voyait refuser.
  const item = (
    await api(base, 'POST', `/api/parties/${fx.partyId}/items`, {
      token: fx.gm.token,
      body: { name: 'Validation prose', category: 'custom', description: 'Une prose.' },
    })
  ).data.item;
  try {
    r = await api(base, 'PATCH', `/api/items/${item.id}`, {
      token: fx.gm.token,
      body: { description: null },
    });
    eq(r.status, 200, 'effacer la prose : PATCH description null');
    eq(
      srv.query('SELECT description AS d FROM items WHERE id = ?', item.id).d,
      null,
      '« effacer la prose » écrit NULL, plus une chaîne vide',
    );
    r = await api(base, 'GET', `/api/items/${item.id}`, { token: fx.gm.token });
    eq(r.data.item.description, null, 'la prose effacée est servie null');
    // Les scalaires sont coercés, pas les objets : ceux-ci restent refusés.
    await refused(
      'PATCH',
      `/api/items/${item.id}`,
      { description: { piège: 1 } },
      'requête invalide',
      'description objet',
    );
  } finally {
    await api(base, 'DELETE', `/api/items/${item.id}`, { token: fx.gm.token });
  }

  // `classSource: null` vaut la classe d'origine par défaut, comme une clé absente.
  const cantrips: Array<{ id: number }> = srv.queryAll(
    'SELECT id FROM spells WHERE level = 0 AND party_id IS NULL ORDER BY id LIMIT 2',
  );
  const learned: number[] = [];
  const originOf = (spellId: number) =>
    srv.query(
      'SELECT class_source AS c FROM character_spells WHERE character_id = ? AND spell_id = ?',
      fx.charAlya.id,
      spellId,
    ).c;
  try {
    r = await api(base, 'POST', `/api/characters/${fx.charAlya.id}/spells`, {
      token: fx.gm.token,
      body: { spellId: cantrips[0].id },
    });
    eq(r.status, 201, 'apprentissage sans classe d’origine');
    learned.push(cantrips[0].id);
    r = await api(base, 'POST', `/api/characters/${fx.charAlya.id}/spells`, {
      token: fx.gm.token,
      body: { spellId: cantrips[1].id, classSource: null },
    });
    eq(r.status, 201, 'apprentissage avec classSource null');
    learned.push(cantrips[1].id);
    eq(
      originOf(cantrips[1].id),
      originOf(cantrips[0].id),
      'classSource null vaut la classe d’origine par défaut',
    );
  } finally {
    for (const spellId of learned) {
      const link = srv.query(
        'SELECT id FROM character_spells WHERE character_id = ? AND spell_id = ?',
        fx.charAlya.id,
        spellId,
      );
      if (link) {
        await api(base, 'DELETE', `/api/character-spells/${link.id}`, { token: fx.gm.token });
      }
    }
  }

  // L'adresse e-mail ne se retire pas : le null des vieux bundles reste refusé.
  r = await api(base, 'PATCH', '/api/auth/me', { token: fx.gm.token, body: { email: null } });
  eq(r.status, 400, 'PATCH me email null → 400');
  eq(r.data.error, 'l’adresse e-mail ne peut pas être retirée', 'email null : message FR inchangé');

  // Traits (ressources partagées) : mêmes 400 qu'avant leur schéma — un titre
  // manquant, un corps absent, un titre objet rendent le message de la route ;
  // un titre objet en PATCH était un 500 (la base refuse de lier un objet).
  const addFeat = `/api/characters/${fx.charAlya.id}/features`;
  await refused('POST', addFeat, {}, 'title is required', 'trait sans titre');
  await refused('POST', addFeat, undefined, 'title is required', 'trait sans corps');
  await refused('POST', addFeat, { title: { piège: 1 } }, 'title is required', 'trait titre objet');
  await refused(
    'POST',
    addFeat,
    { title: 'Trait', description: { piège: 1 } },
    'requête invalide',
    'trait description objet',
  );
  // Les null des champs annulables et des compteurs atteignent la route tels quels.
  r = await api(base, 'POST', addFeat, {
    token: fx.gm.token,
    body: { title: 'Trait validé', description: null, counterMax: null, poolOwnerId: null },
  });
  eq(r.status, 201, 'trait valide accepté');
  eq(r.data.feature.description, null, 'trait : description null reste null');
  eq(r.data.feature.counterMax, null, 'trait : counterMax null reste null, pas 0');
  const patchFeat = `/api/character-features/${r.data.feature.id}`;
  await refused('PATCH', patchFeat, undefined, 'no fields to update', 'patch trait sans corps');
  await refused(
    'PATCH',
    patchFeat,
    { title: { piège: 1 } },
    'requête invalide',
    'patch trait titre objet',
  );
  r = await api(base, 'PATCH', patchFeat, {
    token: fx.gm.token,
    body: { description: null, counterMax: null, counterCurrent: null, poolOwnerId: null },
  });
  eq(r.status, 200, 'patch trait : les null arrivent intacts');
  r = await api(base, 'DELETE', patchFeat, { token: fx.gm.token });
  eq(r.status, 204, 'DELETE trait sans corps → 204');
}
