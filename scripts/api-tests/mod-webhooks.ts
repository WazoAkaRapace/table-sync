/**
 * Webhooks de table — configuration GM-only, politique de destination (SSRF),
 * livraisons RÉELLES vers le récepteur en processus (mock-webhook.ts) avec
 * signature HMAC revérifiée, chaque déclencheur de combat dans l'ordre, file
 * (relance, redirection jamais suivie, délai, 4xx définitif, une destination
 * lente n'en retient pas d'autre, le compteur écrit avant l'envoi, un règlement
 * refusé reporte), origine révoquée jamais rappelée, santé, journal borné,
 * cascade et chemin « fonctionnalité éteinte ». Couvre apps/api/src/
 * webhooks/* et routes/webhooks.ts ; les règles PURES sont épinglées par
 * scripts/test-webhooks.ts (horloge injectée).
 */
import { createHmac } from 'node:crypto';
import { COMBAT_WEBHOOK_EVENTS, WEBHOOK_MAX_PER_PARTY } from '@table-sync/shared';
import { MAX_ATTEMPTS } from '../../apps/api/src/webhooks/schedule.ts';
import {
  api,
  createParty,
  eq,
  type Fixtures,
  ok,
  type ServerHandle,
  registerUser,
  startServer,
} from './harness.ts';

const ALL = COMBAT_WEBHOOK_EVENTS;

function signatureOf(secret: string, timestamp: string, raw: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${raw}`).digest('hex')}`;
}

/** La requête du récepteur est-elle signée par cette clef, sur ses octets exacts ? */
function signedBy(req: { headers: Record<string, string>; raw: string }, secret: string): boolean {
  const timestamp = req.headers['x-tablesync-timestamp'];
  const signature = req.headers['x-tablesync-signature'];
  return !!timestamp && !!signature && signatureOf(secret, timestamp, req.raw) === signature;
}

async function waitFor(cond: () => boolean, what: string, ms = 6_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error(`assert failed: ${what} — rien n’est arrivé`);
    await new Promise((r) => setTimeout(r, 40));
  }
}

function hookView(r: any, id: number): any {
  const hook = r.data.hooks.find((h: any) => h.id === id);
  if (!hook) throw new Error(`assert failed: webhook ${id} absent de la liste`);
  return hook;
}

export async function run(base: string, fx: Fixtures, srv: ServerHandle): Promise<void> {
  const P = fx.partyId;
  const M = srv.webhooks;
  const ORIGIN = M.origin;
  const url = (path: string) => `${ORIGIN}${path}`;
  const to = (path: string) => M.state.requests.filter((req) => req.path === path);
  const gm = { token: fx.gm.token };
  const hooksPath = `/api/parties/${P}/webhooks`;
  M.state.reset();

  // Le nom du groupe se LIT — les modules partagent UN monde fixture, et
  // mod-auth-parties rebaptise le sien sans le rendre.
  const partyName = (await api(base, 'GET', `/api/parties/${P}`, gm)).data.party.name as string;
  ok(partyName.length > 0, 'le groupe a un nom');

  // ---------- gardes : le MD du groupe, personne d’autre ----------
  let r = await api(base, 'GET', hooksPath, { token: fx.player.token });
  eq(r.status, 403, 'webhooks joueur → 403');
  r = await api(base, 'GET', hooksPath, { token: fx.outsider.token });
  eq(r.status, 403, 'webhooks hors groupe → 403');
  r = await api(base, 'GET', '/api/parties/999999/webhooks', gm);
  eq(r.status, 403, 'webhooks groupe inconnu → 403');
  r = await api(base, 'GET', '/api/parties/xyz/webhooks', gm);
  eq(r.status, 403, 'webhooks groupe non numérique → 403');
  r = await api(base, 'POST', hooksPath, {
    token: fx.player.token,
    body: { name: 'X', url: url('/ok'), events: ['combat.started'] },
  });
  eq(r.status, 403, 'création joueur → 403');

  // ---------- liste vide, fonctionnalité active sur ce boot ----------
  r = await api(base, 'GET', hooksPath, gm);
  eq(r.status, 200, 'liste MD');
  eq(r.data.enabled, true, 'webhooks actifs (liste serveur posée au boot)');
  eq(r.data.hooks.length, 0, 'aucun webhook au départ');

  // ---------- politique de destination : rien d’autre que l’origine autorisée ----------
  const rejected: Array<[string, string]> = [
    ['ftp://127.0.0.1/x', 'URL de webhook invalide'],
    ['pas une url', 'URL de webhook invalide'],
    ['', 'URL de webhook invalide'],
    [`${url('/ok')}#fragment`, 'URL de webhook invalide'],
    [
      `http://user:pass@127.0.0.1${url('/ok').slice('http://127.0.0.1'.length)}`,
      'URL de webhook invalide',
    ],
    ['http://127.0.0.1:1/ok', 'Cette destination n’est pas autorisée sur ce serveur'],
    ['https://example.com/hook', 'Cette destination n’est pas autorisée sur ce serveur'],
    [
      'http://169.254.169.254/latest/meta-data',
      'Cette destination n’est pas autorisée sur ce serveur',
    ],
    [
      `http://[::1]:${new URL(ORIGIN).port}/ok`,
      'Cette destination n’est pas autorisée sur ce serveur',
    ],
    // Même hôte réel, autre nom : l’origine est une chaîne, pas une résolution.
    [
      `http://localhost:${new URL(ORIGIN).port}/ok`,
      'Cette destination n’est pas autorisée sur ce serveur',
    ],
  ];
  for (const [bad, message] of rejected) {
    r = await api(base, 'POST', hooksPath, {
      token: fx.gm.token,
      body: { name: 'Refusé', url: bad, events: ['combat.started'] },
    });
    eq(r.status, 400, `URL refusée : ${bad}`);
    eq(r.data.error, message, `motif de refus : ${bad}`);
  }
  // La version anglaise du refus (la table EN indexe le texte FR exact).
  r = await api(base, 'POST', hooksPath, {
    token: fx.gm.token,
    headers: { 'accept-language': 'en' },
    body: { name: 'Refusé', url: 'https://example.com/hook', events: ['combat.started'] },
  });
  eq(r.data.error, 'This destination is not allowed on this server', 'refus traduit en anglais');

  // ---------- validations de valeur ----------
  const badBodies: Array<[Record<string, unknown>, string]> = [
    // Champ absent : le schéma TypeBox répond avant la route (message traduit).
    [{ url: url('/ok'), events: ['combat.started'] }, 'nom, URL et événements requis'],
    [{ name: 'Sans URL', events: ['combat.started'] }, 'nom, URL et événements requis'],
    [{ name: '', url: url('/ok'), events: ['combat.started'] }, 'nom de webhook invalide'],
    [
      { name: 'x'.repeat(61), url: url('/ok'), events: ['combat.started'] },
      'nom de webhook invalide',
    ],
    [{ name: 'Sans événement', url: url('/ok'), events: [] }, 'sélectionnez au moins un événement'],
    [
      { name: 'Inconnu', url: url('/ok'), events: ['combat.started', 'combat.pas.un.evenement'] },
      'événement inconnu',
    ],
    // La livraison de test n’est pas abonnable.
    [{ name: 'Test', url: url('/ok'), events: ['webhook.test'] }, 'événement inconnu'],
  ];
  for (const [body, message] of badBodies) {
    r = await api(base, 'POST', hooksPath, { token: fx.gm.token, body });
    eq(r.status, 400, `corps refusé : ${JSON.stringify(body).slice(0, 60)}`);
    eq(r.data.error, message, `motif : ${message}`);
  }
  r = await api(base, 'POST', hooksPath, {
    token: fx.gm.token,
    body: { name: 'X', url: url('/ok') },
  });
  eq(r.status, 400, 'événements absents → 400 (schéma)');
  r = await api(base, 'GET', hooksPath, gm);
  eq(r.data.hooks.length, 0, 'aucun webhook créé par les refus');

  // ---------- création : la clef paraît ICI, une seule fois ----------
  r = await api(base, 'POST', hooksPath, {
    token: fx.gm.token,
    body: {
      name: 'Lumières',
      url: url('/ok'),
      // Doublon et ordre libre : la sélection rangée suit le catalogue.
      events: [
        'combat.downed',
        'combat.started',
        'combat.turn.started',
        'combat.hp.changed',
        'combat.started',
      ],
    },
  });
  eq(r.status, 201, 'création');
  const secretA: string = r.data.secret;
  const hookA = r.data.hook;
  eq(secretA.length, 43, 'clef de 256 bits en base64url');
  eq(hookA.name, 'Lumières');
  eq(
    JSON.stringify(hookA.events),
    JSON.stringify(['combat.started', 'combat.turn.started', 'combat.hp.changed', 'combat.downed']),
    'sélection dédoublonnée, ordre du catalogue',
  );
  eq(hookA.enabled, true, 'actif à la création');
  eq(hookA.secretHint, secretA.slice(-4), 'indice = quatre derniers caractères');
  ok(!('secret' in hookA), 'la vue ne porte jamais la clef');
  eq(hookA.consecutiveFailures, 0);

  r = await api(base, 'GET', hooksPath, gm);
  ok(!('secret' in r.data.hooks[0]), 'le GET ne rend jamais la clef');
  eq(r.data.hooks[0].secretHint, secretA.slice(-4));

  // ---------- un webhook « tout », un en pause : le filtre se lira sur eux ----------
  r = await api(base, 'POST', hooksPath, {
    token: fx.gm.token,
    body: { name: 'Tout', url: url('/all'), events: [...ALL] },
  });
  eq(r.status, 201, 'création « Tout »');
  const secretAll: string = r.data.secret;
  const hookAll = r.data.hook.id;
  r = await api(base, 'POST', hooksPath, {
    token: fx.gm.token,
    body: { name: 'En pause', url: url('/paused'), events: [...ALL] },
  });
  eq(r.status, 201, 'création « En pause »');
  const hookPaused = r.data.hook.id;
  r = await api(base, 'PATCH', `${hooksPath}/${hookPaused}`, {
    token: fx.gm.token,
    body: { enabled: false },
  });
  eq(r.status, 200, 'mise en pause');
  eq(r.data.hook.enabled, false, 'en pause');
  // `enabled` reste un vrai booléen : la chaîne « false » ne devient pas un vrai.
  r = await api(base, 'PATCH', `${hooksPath}/${hookPaused}`, {
    token: fx.gm.token,
    body: { enabled: 'false' },
  });
  eq(r.status, 400, 'enabled « false » (chaîne) → 400');
  r = await api(base, 'PATCH', `${hooksPath}/${hookPaused}`, { token: fx.gm.token, body: {} });
  eq(r.status, 400, 'PATCH vide → 400');

  // ---------- MD d’un AUTRE groupe : 403 sur la liste, 404 sur nos ids ----------
  const other = await createParty(base, fx.outsider.token, 'Autre table');
  r = await api(base, 'GET', `/api/parties/${other.id}/webhooks`, { token: fx.outsider.token });
  eq(r.status, 200, 'liste de SA table');
  eq(r.data.hooks.length, 0, 'sa table n’a pas nos webhooks');
  r = await api(base, 'PATCH', `/api/parties/${other.id}/webhooks/${hookA.id}`, {
    token: fx.outsider.token,
    body: { name: 'Volé' },
  });
  eq(r.status, 404, 'PATCH du webhook d’un autre groupe → 404');
  r = await api(base, 'DELETE', `/api/parties/${other.id}/webhooks/${hookA.id}`, {
    token: fx.outsider.token,
  });
  eq(r.status, 404, 'DELETE du webhook d’un autre groupe → 404');
  r = await api(base, 'GET', `/api/parties/${other.id}/webhooks/${hookA.id}/deliveries`, {
    token: fx.outsider.token,
  });
  eq(r.status, 404, 'journal du webhook d’un autre groupe → 404');
  r = await api(base, 'POST', `/api/parties/${other.id}/webhooks/${hookA.id}/secret`, {
    token: fx.outsider.token,
  });
  eq(r.status, 404, 'rotation du webhook d’un autre groupe → 404');
  r = await api(base, 'GET', `/api/parties/${other.id}/webhooks`, gm);
  eq(r.status, 403, 'notre MD sur SA table → 403');
  r = await api(base, 'GET', `${hooksPath}/${hookA.id}/deliveries`, { token: fx.player.token });
  eq(r.status, 403, 'journal joueur → 403');

  // ---------- « Tester » : une livraison signée, rendue au MD ----------
  r = await api(base, 'POST', `${hooksPath}/${hookA.id}/test`, gm);
  eq(r.status, 200, 'test');
  eq(r.data.result.ok, true, 'test réussi');
  eq(r.data.result.status, 200);
  eq(r.data.result.error, null);
  ok(
    typeof r.data.result.latencyMs === 'number' && r.data.result.latencyMs >= 0,
    'latence mesurée',
  );
  const test = to('/ok');
  eq(test.length, 1, 'une requête reçue');
  eq(test[0].method, 'POST', 'POST');
  eq(test[0].headers['content-type'], 'application/json', 'JSON');
  ok(test[0].headers['user-agent']?.startsWith('TableSync-Webhook/'), 'User-Agent signé');
  eq(test[0].headers['x-tablesync-event'], 'webhook.test');
  ok(signedBy(test[0], secretA), 'signature HMAC vérifiée sur les octets exacts');
  ok(!signedBy(test[0], 'une-autre-clef'), 'une autre clef ne vérifie pas');
  eq(test[0].body.event, 'webhook.test');
  eq(test[0].body.party.id, P, 'le groupe voyage dans l’enveloppe');
  eq(test[0].body.party.name, partyName, 'le nom du groupe voyage dans l’enveloppe');
  eq(test[0].body.encounter, null, 'pas de rencontre hors combat');
  eq(test[0].body.round, null);
  eq(test[0].body.data.hook.id, hookA.id);
  ok(typeof test[0].body.id === 'string' && test[0].body.id.length === 36, 'UUID de livraison');
  ok(
    Math.abs(Date.now() - Date.parse(test[0].body.createdAt)) < 30_000,
    'createdAt ISO, maintenant',
  );
  eq(test[0].headers['x-tablesync-delivery'], test[0].body.id, 'l’UUID voyage aussi en en-tête');
  ok(
    Math.abs(Date.now() / 1000 - Number(test[0].headers['x-tablesync-timestamp'])) < 60,
    'timestamp en secondes',
  );
  // Deux tests à la suite : le second est trop pressé.
  r = await api(base, 'POST', `${hooksPath}/${hookA.id}/test`, gm);
  eq(r.status, 429, 'test trop rapproché → 429');
  r = await api(base, 'GET', `${hooksPath}/${hookA.id}/deliveries`, gm);
  eq(r.data.deliveries.length, 1, 'journal : la livraison de test');
  eq(r.data.deliveries[0].event, 'webhook.test');
  eq(r.data.deliveries[0].status, 'sent');
  eq(r.data.deliveries[0].responseStatus, 200);
  eq(r.data.deliveries[0].attempts, 1);
  eq(r.data.deliveries[0].error, null);
  eq(
    hookView(await api(base, 'GET', hooksPath, gm), hookA.id).lastSuccessAt !== null,
    true,
    'dernier succès posé',
  );
  // Un webhook en pause se teste quand même : le bouton est une volonté du MD.
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  r = await api(base, 'POST', `${hooksPath}/${hookPaused}/test`, gm);
  eq(r.data.result.status, 200, 'test d’un webhook en pause');
  eq(to('/paused').length, 1, '…livré quand même');

  // ---------- plafond ----------
  const capIds: number[] = [];
  for (let i = 0; i < WEBHOOK_MAX_PER_PARTY - 3; i++) {
    r = await api(base, 'POST', hooksPath, {
      token: fx.gm.token,
      body: { name: `Satellite ${i}`, url: url('/ok'), events: ['combat.ended'] },
    });
    eq(r.status, 201, `webhook de remplissage ${i}`);
    capIds.push(r.data.hook.id);
  }
  r = await api(base, 'POST', hooksPath, {
    token: fx.gm.token,
    body: { name: 'De trop', url: url('/ok'), events: ['combat.ended'] },
  });
  eq(r.status, 400, 'plafond → 400');
  eq(r.data.error, 'Plafond atteint : 5 webhooks par groupe', 'message du plafond');
  for (const id of capIds) {
    r = await api(base, 'DELETE', `${hooksPath}/${id}`, gm);
    eq(r.status, 204, `suppression ${id}`);
  }
  r = await api(base, 'GET', hooksPath, gm);
  eq(r.data.hooks.length, 3, 'trois webhooks restent');

  // ---------- les déclencheurs de combat, dans l’ordre ----------
  M.state.reset();
  const expectedAll: string[] = [];
  const expectAll = async (events: string[]): Promise<void> => {
    expectedAll.push(...events);
    await waitFor(
      () => to('/all').length >= expectedAll.length,
      `livraisons /all (${expectedAll.length})`,
    );
  };
  const eventsOn = (path: string): string[] => to(path).map((req) => req.body.event);
  const assertSigned = (path: string, secret: string): void => {
    for (const req of to(path))
      ok(signedBy(req, secret), `${path} : signature vérifiée (${req.body.event})`);
  };

  r = await api(base, 'POST', `/api/parties/${P}/encounters`, {
    token: fx.gm.token,
    body: { name: 'Piège à webhooks' },
  });
  eq(r.status, 201, 'rencontre créée');
  const E = r.data.encounter.id;
  const goblin =
    srv.query(
      "SELECT slug FROM monsters WHERE name_fr LIKE '%obelin%' AND hit_dice IS NOT NULL LIMIT 1",
    ) ?? srv.query('SELECT slug FROM monsters WHERE hit_dice IS NOT NULL LIMIT 1');
  r = await api(base, 'POST', `/api/encounters/${E}/combatants/monster`, {
    token: fx.gm.token,
    body: { monsterSlug: goblin.slug, count: 1 },
  });
  eq(r.status, 201, 'gobelin ajouté');
  const gob = r.data.combatants[0];
  // L’ajout d’un PJ : « lance ton initiative » — UN événement pour l’ajout.
  r = await api(base, 'POST', `/api/encounters/${E}/combatants/player`, {
    token: fx.gm.token,
    body: { characterIds: [fx.charAlya.id] },
  });
  eq(r.status, 201, 'Alya rejoint');
  const alya = r.data.combatants[0];
  await expectAll(['combat.initiative.requested']);
  const initReq = to('/all')[0].body;
  eq(initReq.encounter.id, E);
  eq(initReq.encounter.name, 'Piège à webhooks');
  eq(initReq.round, 0, 'pas encore de manche');
  eq(
    JSON.stringify(initReq.data.characters),
    JSON.stringify([{ id: fx.charAlya.id, name: alya.name }]),
    'les personnages ajoutés, nom compris',
  );

  // L’ordre : le gobelin (20) devant Alya (10).
  for (const [cid, initiative] of [
    [gob.id, 20],
    [alya.id, 10],
  ] as Array<[number, number]>) {
    r = await api(base, 'PATCH', `/api/encounters/${E}/combatants/${cid}/initiative`, {
      token: fx.gm.token,
      body: { initiative },
    });
    eq(r.status, 200, `initiative ${initiative}`);
  }

  // Démarrage : le combat s’ouvre, puis le premier tour — un monstre en tête.
  r = await api(base, 'POST', `/api/encounters/${E}/next-turn`, gm);
  eq(r.status, 200, 'démarrage');
  await expectAll(['combat.started', 'combat.turn.started']);
  let last = to('/all').at(-1).body;
  eq(last.round, 1);
  eq(last.data.combatant.type, 'monster', 'le tour du monstre part aussi');
  eq(last.data.combatant.side, 'enemy');
  eq(last.data.combatant.hidden, false);
  eq(last.data.combatant.name, gob.name, 'le vrai nom d’un monstre non masqué');
  eq(last.data.combatant.characterId, null);

  r = await api(base, 'POST', `/api/encounters/${E}/next-turn`, gm);
  eq(r.status, 200, 'avance');
  await expectAll(['combat.turn.started']);
  last = to('/all').at(-1).body;
  eq(last.data.combatant.type, 'player');
  eq(last.data.combatant.characterId, fx.charAlya.id);
  eq(last.data.combatant.side, 'ally');

  // PV : lu sur la ligne relue — un coup, puis la chute. L’état de départ se
  // RÉARME : les modules partagent leurs personnages, Alya a pu perdre des PV
  // (ou tomber) ailleurs — pleine forme ici, le coup part d’une valeur sue.
  const alyaMax = alya.maxHitPoints as number;
  if ((alya.hitPoints as number) !== alyaMax) {
    r = await api(base, 'PATCH', `/api/combatants/${alya.id}`, {
      token: fx.gm.token,
      body: { hitPoints: alyaMax },
    });
    eq(r.status, 200, 'PV rendus');
    await expectAll(['combat.hp.changed']);
  }
  const wounded = Math.floor(alyaMax / 2);
  r = await api(base, 'PATCH', `/api/combatants/${alya.id}`, {
    token: fx.gm.token,
    body: { hitPoints: wounded },
  });
  eq(r.status, 200, 'coup');
  await expectAll(['combat.hp.changed']);
  last = to('/all').at(-1).body;
  eq(
    JSON.stringify(last.data.hp),
    JSON.stringify({ previous: alyaMax, current: wounded, max: alyaMax, delta: wounded - alyaMax }),
    'delta de dégâts',
  );
  r = await api(base, 'PATCH', `/api/combatants/${alya.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 0 },
  });
  eq(r.status, 200, 'chute');
  await expectAll(['combat.hp.changed', 'combat.downed']);
  last = to('/all').at(-1).body;
  eq(last.data.defeated, false, 'un PJ à 0 PV est mourant, pas vaincu');
  eq(last.data.hp.current, 0);
  // Une écriture qui ne change rien ne dit rien.
  r = await api(base, 'PATCH', `/api/combatants/${alya.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 0 },
  });
  eq(r.status, 200, 'PV inchangés');
  await new Promise((resolve) => setTimeout(resolve, 300));
  eq(to('/all').length, expectedAll.length, 'aucune livraison pour un PV inchangé');

  // Le gobelin se masque : ses prochains tirs partent sous « Créature inconnue ».
  r = await api(base, 'PATCH', `/api/combatants/${gob.id}`, {
    token: fx.gm.token,
    body: { nameHidden: true },
  });
  eq(r.status, 200, 'masque');
  // La boucle : la manche tourne, puis le tour du gobelin masqué.
  r = await api(base, 'POST', `/api/encounters/${E}/next-turn`, gm);
  eq(r.status, 200, 'boucle');
  await expectAll(['combat.round.started', 'combat.turn.started']);
  const wrap = to('/all').at(-2).body;
  eq(wrap.round, 2, 'la nouvelle manche');
  last = to('/all').at(-1).body;
  eq(last.data.combatant.name, 'Créature inconnue', 'nom masqué : la rédaction joueur');
  eq(last.data.combatant.hidden, true);

  // Retour en arrière : le tour revient au gobelin — le webhook, lui, parle.
  r = await api(base, 'POST', `/api/encounters/${E}/next-turn`, gm);
  await expectAll(['combat.turn.started']);
  r = await api(base, 'POST', `/api/encounters/${E}/prev-turn`, gm);
  eq(r.status, 200, 'prev-turn');
  await expectAll(['combat.turn.started']);
  eq(to('/all').at(-1).body.data.combatant.id, gob.id, 'prev-turn : le tour du gobelin revient');

  // Tour placé à la main par le MD.
  r = await api(base, 'PATCH', `/api/encounters/${E}`, {
    token: fx.gm.token,
    body: { turnIndex: 0 },
  });
  eq(r.status, 200, 'turnIndex à la main');
  await expectAll(['combat.turn.started']);
  eq(to('/all').at(-1).body.data.combatant.id, gob.id, 'le premier de l’ordre');

  // Un renfort : l’événement repart, pour lui.
  r = await api(base, 'POST', `/api/encounters/${E}/combatants/player`, {
    token: fx.gm.token,
    body: { characterIds: [fx.charBran.id] },
  });
  eq(r.status, 201, 'Bran renfort');
  await expectAll(['combat.initiative.requested']);
  eq(
    JSON.stringify(to('/all').at(-1).body.data.characters),
    JSON.stringify([{ id: fx.charBran.id, name: r.data.combatants[0].name }]),
    'le renfort, nom compris',
  );

  // Fin, retouche d’issue (rien), réouverture.
  r = await api(base, 'PATCH', `/api/encounters/${E}`, {
    token: fx.gm.token,
    body: { status: 'ended', outcome: 'win' },
  });
  eq(r.status, 200, 'fin');
  await expectAll(['combat.ended']);
  last = to('/all').at(-1).body;
  eq(last.data.outcome, 'win');
  eq(last.round, 2);
  r = await api(base, 'PATCH', `/api/encounters/${E}`, {
    token: fx.gm.token,
    body: { outcome: 'loss' },
  });
  eq(r.status, 200, 'retouche d’issue');
  await new Promise((resolve) => setTimeout(resolve, 300));
  eq(to('/all').length, expectedAll.length, 'une retouche d’issue ne rejoue rien');
  r = await api(base, 'PATCH', `/api/encounters/${E}`, {
    token: fx.gm.token,
    body: { status: 'active' },
  });
  eq(r.status, 200, 'réouverture');
  await expectAll(['combat.reopened']);
  eq(to('/all').at(-1).body.data.status, 'active');

  // Le « tout » a tout reçu, signé ; « Lumières » n’a que son abonnement ;
  // le webhook en pause n’a rien reçu.
  eq(
    JSON.stringify(eventsOn('/all')),
    JSON.stringify(expectedAll),
    'séquence complète du webhook « tout »',
  );
  assertSigned('/all', secretAll);
  const expectedA = expectedAll.filter((e) =>
    ['combat.started', 'combat.turn.started', 'combat.hp.changed', 'combat.downed'].includes(e),
  );
  eq(
    JSON.stringify(eventsOn('/ok')),
    JSON.stringify(expectedA),
    '« Lumières » : sa sélection seule',
  );
  assertSigned('/ok', secretA);
  eq(to('/paused').length, 0, 'le webhook en pause n’a rien reçu du combat');

  // ---------- échecs : relance, redirection jamais suivie, 4xx définitif, délai ----------
  for (const id of [hookAll, hookPaused]) {
    r = await api(base, 'DELETE', `${hooksPath}/${id}`, gm);
    eq(r.status, 204, 'ménage');
  }
  eq(
    srv.query('SELECT COUNT(*) AS n FROM webhook_deliveries WHERE webhook_id = ?', hookAll).n,
    0,
    'les livraisons partent avec leur webhook',
  );
  const create = async (name: string, path: string, events: string[] = ['combat.hp.changed']) => {
    const res = await api(base, 'POST', hooksPath, {
      token: fx.gm.token,
      body: { name, url: url(path), events },
    });
    eq(res.status, 201, `création ${name}`);
    return res.data.hook.id as number;
  };
  const hookFlaky = await create('Instable', '/flaky');
  const hookRedirect = await create('Déménagé', '/redirect');
  const hookTeapot = await create('Théière', '/teapot');
  const hookHang = await create('Mué', '/hang', ['combat.ended']);
  M.state.reset();
  const hitGob = async (hp: number) => {
    r = await api(base, 'PATCH', `/api/combatants/${gob.id}`, {
      token: fx.gm.token,
      body: { hitPoints: hp },
    });
    eq(r.status, 200, `PV gobelin ${hp}`);
  };
  await hitGob((gob.hitPoints ?? 10) - 1);
  await waitFor(() => to('/flaky').length >= 2, 'relance après un 500');
  await waitFor(
    () => to('/redirect').length >= 1 && to('/teapot').length >= 1,
    'échecs définitifs',
  );
  eq(to('/flaky').length, 2, 'un 500 puis la relance');
  await waitFor(
    () =>
      srv.query('SELECT status AS s FROM webhook_deliveries WHERE webhook_id = ?', hookFlaky).s ===
      'sent',
    'la relance passe',
  );
  let row = srv.query(
    'SELECT attempts, status, response_status, error FROM webhook_deliveries WHERE webhook_id = ?',
    hookFlaky,
  );
  eq(row.attempts, 2, 'deux tentatives');
  eq(row.status, 'sent');
  eq(row.error, null);
  ok(M.state.hits['/target'] === undefined, 'une redirection n’est JAMAIS suivie');
  row = srv.query(
    'SELECT attempts, status, response_status, error FROM webhook_deliveries WHERE webhook_id = ?',
    hookRedirect,
  );
  eq(
    JSON.stringify([row.attempts, row.status, row.response_status, row.error]),
    JSON.stringify([1, 'failed', 302, 'redirect']),
  );
  row = srv.query(
    'SELECT attempts, status, response_status, error, response_excerpt FROM webhook_deliveries WHERE webhook_id = ?',
    hookTeapot,
  );
  eq(
    JSON.stringify([row.attempts, row.status, row.response_status, row.error]),
    JSON.stringify([1, 'failed', 418, 'http']),
    'un 4xx ne relance pas',
  );
  ok(String(row.response_excerpt).includes('théière'), 'extrait de la réponse conservé');
  r = await api(base, 'GET', hooksPath, gm);
  let view = hookView(r, hookRedirect);
  eq(view.consecutiveFailures, 1, 'un échec de suite');
  eq(view.lastError, 'redirect');
  eq(view.lastStatus, 302);
  ok(view.lastFailureAt !== null && view.lastSuccessAt === null, 'la santé se lit');
  view = hookView(r, hookTeapot);
  eq(view.lastError, 'http');
  eq(view.lastStatus, 418);
  // Délai dépassé : « Tester » un muet rend compte de SA première tentative.
  r = await api(base, 'POST', `${hooksPath}/${hookHang}/test`, gm);
  eq(r.data.result.ok, false);
  eq(r.data.result.error, 'timeout', 'délai dépassé');
  eq(r.data.result.status, null);
  row = srv.query(
    'SELECT attempts, status, error FROM webhook_deliveries WHERE webhook_id = ?',
    hookHang,
  );
  eq(
    JSON.stringify([row.attempts, row.status, row.error]),
    JSON.stringify([1, 'failed', 'timeout']),
    'un test ne relance jamais',
  );
  // La santé se répare : nouvelle destination, un test, plus aucune erreur de suite.
  r = await api(base, 'PATCH', `${hooksPath}/${hookRedirect}`, {
    token: fx.gm.token,
    body: { url: url('/ok') },
  });
  eq(r.status, 200, 'nouvelle destination');
  r = await api(base, 'PATCH', `${hooksPath}/${hookRedirect}`, {
    token: fx.gm.token,
    body: { url: 'https://ailleurs.example.com/hook' },
  });
  eq(r.status, 400, 'PATCH vers une origine non autorisée → 400');
  r = await api(base, 'POST', `${hooksPath}/${hookRedirect}/test`, gm);
  eq(r.data.result.ok, true);
  view = hookView(await api(base, 'GET', hooksPath, gm), hookRedirect);
  eq(view.consecutiveFailures, 0, 'un succès remet les compteurs à zéro');
  eq(view.lastError, null);
  ok(view.lastSuccessAt !== null);

  const hpOfGob = (): number =>
    srv.query('SELECT hit_points AS hp FROM combatants WHERE id = ?', gob.id).hp as number;
  /** Une écriture de PV qui CHANGE la valeur — un `combat.hp.changed`, jamais un écrit muet. */
  const nudgeGob = async () => hitGob(hpOfGob() === 8 ? 7 : 8);
  // Leur histoire est lue : quatre places se libèrent (plafond de 5 par groupe).
  for (const id of [hookFlaky, hookRedirect, hookTeapot, hookHang]) {
    r = await api(base, 'DELETE', `${hooksPath}/${id}`, gm);
    eq(r.status, 204, 'ménage instable / déménagé / théière / muet');
  }

  // ---------- une destination lente ne retient pas les autres ----------
  // Huit places de vol, UNE par webhook, et chacune se libère SEULE : pendant
  // que « Lent » attend sa réponse (le muet : délai de 800 ms sur ce boot),
  // « Vif » reçoit SON événement aussitôt — pas quand le plus lent a fini.
  // Et pas seulement à profondeur 1 : trois muets alignent PLUS de livraisons
  // en attente que la borne de lecture de la pompe (64 lignes) — les webhooks
  // en vol sont exclus DANS la requête, sinon la livraison du vif se cachait
  // derrière une pile qu'on saute en JS.
  const hookSlow = await create('Lent', '/hang');
  const hookFast = await create('Vif', '/log', ['combat.downed']);
  const hookMute2 = await create('Muet 2', '/hang');
  const hookMute3 = await create('Muet 3', '/hang');
  const hung = [hookSlow, hookMute2, hookMute3];
  M.state.reset();
  await nudgeGob();
  await waitFor(() => to('/hang').length >= 3, 'les trois muets sont en vol');
  // 23 événements × 3 muets = 69 pendues : sous la borne du journal (30 par
  // webhook), au-delà de celle de la pompe.
  for (let i = 0; i < 22; i++) await nudgeGob();
  ok(
    srv.query(
      `SELECT COUNT(*) AS n FROM webhook_deliveries WHERE status = 'pending' AND webhook_id IN (${hung.map(() => '?').join(', ')})`,
      ...hung,
    ).n >= 64,
    'les muets alignent plus de pendues que la borne de lecture',
  );
  r = await api(base, 'PATCH', `/api/combatants/${gob.id}`, {
    token: fx.gm.token,
    body: { hitPoints: 0 },
  });
  eq(r.status, 200, 'le gobelin tombe pendant que les muets attendent');
  await waitFor(() => to('/log').length >= 1, 'le vif est livré PENDANT que les muets attendent');
  const fast = to('/log')[0];
  const fastLag = fast.receivedAt - Date.parse(fast.body.createdAt);
  ok(fastLag < 400, `livré en ${fastLag} ms, sans attendre les muets (délai de ce boot : 800 ms)`);
  eq(
    srv.query('SELECT status AS s FROM webhook_deliveries WHERE webhook_id = ?', hookSlow).s,
    'pending',
    'le lent attendait TOUJOURS sa réponse',
  );
  for (const id of [...hung, hookFast]) {
    r = await api(base, 'DELETE', `${hooksPath}/${id}`, gm);
    eq(r.status, 204, 'ménage lent / vif / muets');
  }

  // ---------- une origine révoquée n’est plus jamais appelée ----------
  // L’hébergeur retire une origine de WEBHOOK_ALLOWED_ORIGINS puis redémarre :
  // les webhooks qui la pointaient gardent l’URL d’alors en base. La liste ne
  // se lit pas qu’à la création — chaque livraison la revérifie, « Tester »
  // compris. Ici l’URL passe hors allowlist directement en base (la liste du
  // boot est fixe).
  const hookRevoked = await create('Révoqué', '/ok');
  srv.exec('UPDATE party_webhooks SET url = ? WHERE id = ?', [
    'http://127.0.0.1:1/revoked',
    hookRevoked,
  ]);
  r = await api(base, 'POST', `${hooksPath}/${hookRevoked}/test`, gm);
  eq(r.status, 200, '« Tester » une destination révoquée répond');
  eq(r.data.result.ok, false, '…un échec');
  eq(
    r.data.result.error,
    'revoked',
    '…dit pour ce qu’il est : origine révoquée, pas hôte injoignable',
  );
  await nudgeGob();
  await waitFor(
    () =>
      srv.query(
        "SELECT COUNT(*) AS n FROM webhook_deliveries WHERE webhook_id = ? AND event = 'combat.hp.changed' AND status = 'failed' AND error = 'revoked'",
        hookRevoked,
      ).n === 1,
    'l’événement est clôturé sans partir',
  );
  view = hookView(await api(base, 'GET', hooksPath, gm), hookRevoked);
  eq(view.lastError, 'revoked', 'la santé le dit');
  eq(view.enabled, true, 'jamais d’auto-disable : le MD décide');
  r = await api(base, 'DELETE', `${hooksPath}/${hookRevoked}`, gm);
  eq(r.status, 204, 'ménage révoqué');

  // ---------- le compteur de tentatives est écrit AVANT l’envoi ----------
  // Épuisé sans règlement (la base a refusé chaque écriture) : on clôt sans
  // renvoyer. La ligne est mise dans cet état à la main.
  const hookCount = await create('Compteur', '/log');
  r = await api(base, 'POST', `${hooksPath}/${hookCount}/test`, gm);
  eq(r.data.result.ok, true, 'un premier envoi, réglé');
  srv.exec(
    "UPDATE webhook_deliveries SET status = 'pending', attempts = ?, next_attempt_at = ?, finished_at = NULL WHERE webhook_id = ?",
    [MAX_ATTEMPTS, new Date().toISOString(), hookCount],
  );
  M.state.reset();
  await nudgeGob();
  await waitFor(() => to('/log').length >= 1, 'le nouvel événement part');
  await new Promise((resolve) => setTimeout(resolve, 300));
  eq(
    to('/log').length,
    1,
    'la ligne épuisée n’est PAS renvoyée : un seul envoi, celui du nouvel événement',
  );
  row = srv.query(
    "SELECT attempts, status, error FROM webhook_deliveries WHERE webhook_id = ? AND event = 'webhook.test'",
    hookCount,
  );
  eq(
    JSON.stringify([row.attempts, row.status, row.error]),
    JSON.stringify([MAX_ATTEMPTS, 'failed', null]),
    'clôturée sans renvoyer, sans inventer de raison',
  );
  // Règlement refusé par la base — pour de vrai : un déclencheur SQLite rejette
  // l’écriture du statut de CE webhook. L’envoi compte (il est écrit avant de
  // partir), et la livraison est REPORTÉE, jamais renvoyée aussitôt. (Le corps
  // d’un déclencheur ne prend pas de paramètre lié : l’identifiant, entier,
  // y est inséré en clair.)
  ok(Number.isInteger(hookCount), 'l’identifiant du webhook est un entier');
  srv.exec(
    `CREATE TRIGGER webhook_refuse_settlement BEFORE UPDATE OF status ON webhook_deliveries WHEN NEW.webhook_id = ${hookCount} BEGIN SELECT RAISE(ABORT, 'règlement refusé'); END`,
  );
  M.state.reset();
  await nudgeGob();
  await waitFor(() => to('/log').length >= 1, 'l’envoi part');
  await new Promise((resolve) => setTimeout(resolve, 1_200));
  eq(to('/log').length, 1, 'un envoi, pas deux : un règlement refusé ne le renvoie pas');
  const lastOfCount = () =>
    srv.query(
      "SELECT attempts, status FROM webhook_deliveries WHERE webhook_id = ? AND event = 'combat.hp.changed' ORDER BY rowid DESC LIMIT 1",
      hookCount,
    );
  row = lastOfCount();
  eq(
    JSON.stringify([row.attempts, row.status]),
    JSON.stringify([1, 'pending']),
    'sa tentative COMPTE déjà — écrite avant l’envoi',
  );
  srv.exec('DROP TRIGGER webhook_refuse_settlement');
  await waitFor(
    () => lastOfCount().status === 'sent',
    'après son report, la livraison reprend et se règle',
    9_000,
  );
  eq(lastOfCount().attempts, 2, 'la reprise est une DEUXIÈME tentative, comptée');
  eq(to('/log').length, 2, 'deux envois en tout');
  r = await api(base, 'DELETE', `${hooksPath}/${hookCount}`, gm);
  eq(r.status, 204, 'ménage compteur');

  // ---------- rotation de la clef : l’ancienne ne signe plus ----------
  r = await api(base, 'POST', `${hooksPath}/${hookA.id}/secret`, gm);
  eq(r.status, 200, 'rotation');
  const secretA2: string = r.data.secret;
  ok(secretA2 !== secretA, 'une nouvelle clef');
  eq(r.data.hook.secretHint, secretA2.slice(-4), 'l’indice suit');
  await new Promise((resolve) => setTimeout(resolve, 2_100));
  M.state.reset();
  r = await api(base, 'POST', `${hooksPath}/${hookA.id}/test`, gm);
  eq(r.data.result.ok, true);
  ok(signedBy(to('/ok')[0], secretA2), 'signée par la nouvelle clef');
  ok(!signedBy(to('/ok')[0], secretA), 'plus par l’ancienne');

  // ---------- journal borné : LOG_KEEP lignes par webhook, la plus récente en tête ----------
  const hookLog = await create('Journal', '/log');
  M.state.reset();
  for (let i = 0; i < 32; i++) await hitGob(i % 2 === 0 ? 9 : 8);
  await waitFor(() => to('/log').length >= 32, 'les 32 coups');
  await waitFor(
    () =>
      srv.query('SELECT COUNT(*) AS n FROM webhook_deliveries WHERE webhook_id = ?', hookLog).n ===
      30,
    'journal borné à 30',
  );
  r = await api(base, 'GET', `${hooksPath}/${hookLog}/deliveries`, gm);
  eq(r.data.deliveries.length, 30, '30 lignes servies');
  ok(!('payload' in r.data.deliveries[0]), 'le journal ne rend jamais le corps envoyé');
  const first = r.data.deliveries[0];
  const lastRow = r.data.deliveries[29];
  ok(Date.parse(first.createdAt) >= Date.parse(lastRow.createdAt), 'la plus récente en tête');

  // ---------- clés étrangères : la cascade est écrite, pas seulement déclarée ----------
  const fks = srv.queryAll('PRAGMA foreign_key_list(webhook_deliveries)');
  const fkWebhook = fks.find((fk: any) => fk.from === 'webhook_id');
  eq(fkWebhook?.on_delete, 'CASCADE', 'webhook_deliveries.webhook_id ON DELETE CASCADE');
  const fksHooks = srv.queryAll('PRAGMA foreign_key_list(party_webhooks)');
  eq(
    fksHooks.find((fk: any) => fk.from === 'party_id')?.on_delete,
    'CASCADE',
    'party_webhooks.party_id ON DELETE CASCADE',
  );
  // Supprimer la table emporte ses webhooks et leurs livraisons.
  r = await api(base, 'POST', `/api/parties/${other.id}/webhooks`, {
    token: fx.outsider.token,
    body: { name: 'De l’autre table', url: url('/ok'), events: ['combat.ended'] },
  });
  eq(r.status, 201, 'webhook de l’autre table');
  const otherHook = r.data.hook.id;
  r = await api(base, 'DELETE', `/api/parties/${other.id}`, { token: fx.outsider.token });
  eq(r.status, 204, 'l’autre table se dissout');
  eq(
    srv.query('SELECT COUNT(*) AS n FROM party_webhooks WHERE id = ?', otherHook).n,
    0,
    'le webhook part avec la table',
  );

  // ---------- fonctionnalité éteinte : liste servie, écritures 503 ----------
  const off = await startServer({ withoutWebhooks: true });
  try {
    const who = await registerUser(off.base, 'webhook-off');
    const table = await createParty(off.base, who.token, 'Table sans webhooks');
    const path = `/api/parties/${table.id}/webhooks`;
    r = await api(off.base, 'GET', path, { token: who.token });
    eq(r.status, 200, 'liste servie fonctionnalité éteinte');
    eq(r.data.enabled, false, 'enabled:false');
    r = await api(off.base, 'POST', path, {
      token: who.token,
      body: { name: 'X', url: 'https://example.com/hook', events: ['combat.started'] },
    });
    eq(r.status, 503, 'création → 503');
    eq(r.data.error, 'Les webhooks sont désactivés sur ce serveur');
    r = await api(off.base, 'POST', path, {
      token: who.token,
      headers: { 'accept-language': 'en' },
      body: { name: 'X', url: 'https://example.com/hook', events: ['combat.started'] },
    });
    eq(r.data.error, 'Webhooks are disabled on this server', '503 traduit en anglais');
    // Un joueur prend toujours 403 avant toute question de configuration.
    r = await api(off.base, 'GET', path, { token: fx.player.token });
    eq(r.status, 403, 'joueur → 403 même serveur éteint');
  } finally {
    await off.stop();
  }
}
