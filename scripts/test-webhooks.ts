/**
 * Webhooks de table — règles PURES : politique de destination (la porte SSRF),
 * signature, enveloppe, décisions de la file à horloge injectée, sélection
 * des événements, et libellés i18n du catalogue (les clés d'événements sont
 * composées au runtime — `webhooks.events.<clé>` — le ratchet des clés ne les
 * voit pas : ici, chacune est comptée dans fr.json ET en.json).
 *
 * Les livraisons RÉELLES (récepteur en processus, HMAC revérifié, chaque
 * déclencheur de combat) vivent dans scripts/api-tests/mod-webhooks.ts.
 *
 * Run: npm run test-webhooks
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMBAT_WEBHOOK_EVENTS,
  WEBHOOK_ERRORS,
  WEBHOOK_TEST_EVENT,
  type WebhookError,
} from '../packages/shared/src/index.ts';
import {
  checkWebhookUrl,
  parseAllowedOrigins,
  parseOrigin,
} from '../apps/api/src/webhooks/policy.ts';
import { deliveryHeaders, signDelivery } from '../apps/api/src/webhooks/sign.ts';
import { EVENT_MOMENTS } from '../apps/web/src/pages/webhooks/webhookFormat.ts';
import {
  LOG_KEEP,
  MAX_ATTEMPTS,
  RETRY_DELAYS_MS,
  buildEnvelope,
  decideAfterAttempt,
  isStale,
  normalizeEventSelection,
  parseEvents,
  subscribersOf,
} from '../apps/api/src/webhooks/schedule.ts';

const HERE = dirname(fileURLToPath(import.meta.url));

function check(name: string, fn: () => void) {
  fn();
  console.log(`  ✓ ${name}`);
}

/** Une décision après une tentative, à l'instant `now` (ms) pour une livraison née à `createdAt`. */
function decide(init: {
  event?: string;
  createdAt?: number;
  now?: number;
  attempts?: number;
  ok?: boolean;
  error?: WebhookError | null;
  status?: number | null;
}) {
  const createdAt = init.createdAt ?? 0;
  return decideAfterAttempt({
    event: (init.event ?? 'combat.turn.started') as never,
    createdAt: new Date(createdAt).toISOString(),
    now: init.now ?? 0,
    attempts: init.attempts ?? 1,
    ok: init.ok ?? false,
    error: init.error ?? null,
    status: init.status ?? null,
  });
}

console.log('Webhooks de table — politique de destination');

check('la liste serveur se lit en origines normalisées, les entrées bogus sont rendues', () => {
  const parsed = parseAllowedOrigins(
    'https://Hooks.Zapier.com, http://192.168.1.50:8123/ , ,https://a.com:443, ftp://x, https://u:p@h.com, https://h.com/path',
  );
  assert.deepEqual([...parsed.origins].sort(), [
    'http://192.168.1.50:8123',
    'https://a.com',
    'https://hooks.zapier.com',
  ]);
  assert.deepEqual(parsed.rejected, ['ftp://x', 'https://u:p@h.com', 'https://h.com/path']);
  assert.equal(parseAllowedOrigins('').origins.size, 0);
  assert.equal(parseAllowedOrigins(' , ').rejected.length, 0);
});

check('un IPv4 exotique se ramène à sa forme pointée — pas de différentielle de parseur', () => {
  assert.equal(parseOrigin('http://0x7f.1:8123'), 'http://127.0.0.1:8123');
  assert.equal(parseOrigin('http://2130706433'), 'http://127.0.0.1');
  assert.equal(parseOrigin('http://127.1'), 'http://127.0.0.1');
  assert.equal(parseOrigin('http://[::1]:8123'), 'http://[::1]:8123');
  assert.equal(parseOrigin('https://EXAMPLE.com'), 'https://example.com');
});

check(
  'une entrée est une ORIGINE : ni schéma étranger, ni chemin, ni requête, ni fragment, ni identifiant',
  () => {
    for (const bad of [
      'example.com',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://h.com?x=1',
      'https://h.com#f',
      'https://u:p@h.com',
      'https://h.com/hook',
      'gopher://h.com',
      '//h.com',
      '',
    ]) {
      assert.equal(parseOrigin(bad), null, `doit être refusée : « ${bad} »`);
    }
    assert.equal(parseOrigin('https://h.com/'), 'https://h.com');
  },
);

const ALLOWED = new Set(['http://192.168.1.50:8123', 'https://hooks.zapier.com']);

check("une URL de l'origine autorisée passe, chemin et requête libres", () => {
  const ok = checkWebhookUrl('http://192.168.1.50:8123/api/webhook/abc-123?x=1', ALLOWED);
  assert.equal(ok.ok, true);
  assert.equal(ok.origin, 'http://192.168.1.50:8123');
  assert.equal(checkWebhookUrl('https://hooks.zapier.com/hooks/catch/123/', ALLOWED).ok, true);
  // Casse et port par défaut : la même origine.
  assert.equal(checkWebhookUrl('https://HOOKS.zapier.com:443/x', ALLOWED).ok, true);
});

check('tout le reste est refusé — avec son motif', () => {
  const cases: Array<[string, string]> = [
    ['http://192.168.1.51:8123/x', 'host'],
    ['http://192.168.1.50/x', 'host'],
    ['https://evil.example.com/x', 'host'],
    ['http://192.168.1.50.evil.com:8123/x', 'host'],
    ['http://2130706433/x', 'host'],
    ['http://127.0.0.1:8123/x', 'host'],
    ['http://[::1]:8123/x', 'host'],
    ['https://hooks.zapier.com.evil.com/x', 'host'],
    ['http://user:pw@192.168.1.50:8123/x', 'userinfo'],
    ['http://192.168.1.50:8123@evil.com/x', 'userinfo'],
    ['http://192.168.1.50:8123/x#y', 'fragment'],
    ['ftp://192.168.1.50:8123/x', 'scheme'],
    ['file:///etc/passwd', 'scheme'],
    ['javascript:alert(1)', 'scheme'],
    ['ws://192.168.1.50:8123/x', 'scheme'],
    ['', 'invalid'],
    ['pas une url', 'invalid'],
    ['http://', 'invalid'],
    ['http://192.168.1.50:8123/x y', 'invalid'],
    ['http://192.168.1.50:8123/x\ny', 'invalid'],
    ['http://192.168.1.50:8123/' + 'a'.repeat(2048), 'too_long'],
  ];
  for (const [url, reason] of cases) {
    const verdict = checkWebhookUrl(url, ALLOWED);
    assert.equal(verdict.ok, false, `doit être refusée : ${JSON.stringify(url).slice(0, 60)}`);
    assert.equal(verdict.reason, reason, `motif pour ${JSON.stringify(url).slice(0, 60)}`);
  }
});

check('liste serveur vide : toute destination est refusée (fonctionnalité fermée)', () => {
  assert.equal(checkWebhookUrl('https://hooks.zapier.com/x', new Set()).reason, 'host');
});

console.log('Webhooks de table — signature et enveloppe');

check('HMAC-SHA256(clef, "<timestamp>.<corps>") — vecteur fixé', () => {
  assert.equal(
    signDelivery('sekret', '1700000000', '{"a":1}'),
    'sha256=10be3b6b2644ed2b13d525be7004b23fae6ab58a4646a0a4b89a0fb5ef23c7b8',
  );
  // Un octet de corps qui change change la signature ; le timestamp aussi.
  assert.notEqual(
    signDelivery('sekret', '1700000000', '{"a":2}'),
    signDelivery('sekret', '1700000000', '{"a":1}'),
  );
  assert.notEqual(
    signDelivery('sekret', '1700000001', '{"a":1}'),
    signDelivery('sekret', '1700000000', '{"a":1}'),
  );
  assert.notEqual(
    signDelivery('autre', '1700000000', '{"a":1}'),
    signDelivery('sekret', '1700000000', '{"a":1}'),
  );
});

check("les en-têtes d'une livraison : les six, toujours les mêmes", () => {
  const headers = deliveryHeaders({
    event: 'combat.started',
    deliveryId: '11111111-1111-4111-8111-111111111111',
    timestamp: '1700000000',
    secret: 'sekret',
    body: '{}',
  });
  assert.deepEqual(Object.keys(headers).sort(), [
    'Content-Type',
    'User-Agent',
    'X-TableSync-Delivery',
    'X-TableSync-Event',
    'X-TableSync-Signature',
    'X-TableSync-Timestamp',
  ]);
  assert.equal(headers['Content-Type'], 'application/json');
  assert.equal(headers['X-TableSync-Event'], 'combat.started');
  assert.equal(headers['X-TableSync-Delivery'], '11111111-1111-4111-8111-111111111111');
  assert.equal(headers['X-TableSync-Timestamp'], '1700000000');
  assert.equal(headers['X-TableSync-Signature'], signDelivery('sekret', '1700000000', '{}'));
  assert.match(headers['User-Agent'], /^TableSync-Webhook\//);
});

check("l'enveloppe porte le contexte du combat, ou rien hors combat", () => {
  const inCombat = buildEnvelope({
    id: 'x',
    event: 'combat.turn.started',
    createdAt: '2026-12-30T19:12:03.123Z',
    party: { id: 12, name: 'Les Héros de Chult' },
    encounter: { id: 7, name: 'Embuscade gobeline' },
    round: 3,
    data: { combatant: { id: 1 } },
  });
  assert.deepEqual(inCombat, {
    id: 'x',
    event: 'combat.turn.started',
    createdAt: '2026-12-30T19:12:03.123Z',
    party: { id: 12, name: 'Les Héros de Chult' },
    encounter: { id: 7, name: 'Embuscade gobeline' },
    round: 3,
    data: { combatant: { id: 1 } },
  });
  const test = buildEnvelope({
    id: 'y',
    event: WEBHOOK_TEST_EVENT,
    createdAt: '2026-12-30T19:12:03.123Z',
    party: { id: 12, name: 'Les Héros de Chult' },
    data: {},
  });
  assert.equal(test.encounter, null);
  assert.equal(test.round, null);
});

console.log('Webhooks de table — décisions de la file');

check("une réussite est envoyée, quoi qu'il arrive", () => {
  assert.equal(decide({ ok: true, status: 200 }).disposition, 'sent');
});

check('délai, réseau, 5xx, 429 et 408 se relancent — aux délais fixés', () => {
  const retryable: Array<[WebhookError, number | null]> = [
    ['timeout', null],
    ['network', null],
    ['http', 500],
    ['http', 502],
    ['http', 503],
    ['http', 429],
    ['http', 408],
  ];
  for (const [error, status] of retryable) {
    const first = decide({ error, status, attempts: 1, now: 1000, createdAt: 0 });
    assert.equal(first.disposition, 'retry', `${error} ${status} se relance`);
    assert.equal(first.nextAttemptAt, new Date(1000 + RETRY_DELAYS_MS[0]).toISOString());
    const second = decide({ error, status, attempts: 2, now: 3000, createdAt: 0 });
    assert.equal(second.disposition, 'retry');
    assert.equal(second.nextAttemptAt, new Date(3000 + RETRY_DELAYS_MS[1]).toISOString());
  }
});

check('redirection, 4xx et épuisement des tentatives échouent définitivement', () => {
  for (const [error, status] of [
    ['redirect', 302],
    ['redirect', 301],
    ['http', 404],
    ['http', 410],
    ['http', 418],
    ['http', 400],
    ['http', 401],
  ] as Array<[WebhookError, number]>) {
    assert.equal(decide({ error, status, attempts: 1 }).disposition, 'fail', `${error} ${status}`);
  }
  assert.equal(decide({ error: 'timeout', attempts: MAX_ATTEMPTS }).disposition, 'fail');
  assert.equal(decide({ error: 'network', attempts: MAX_ATTEMPTS + 5 }).disposition, 'fail');
});

check('une livraison de test ne relance jamais : le MD lit sa PREMIÈRE tentative', () => {
  assert.equal(
    decide({ event: WEBHOOK_TEST_EVENT, error: 'timeout', attempts: 1 }).disposition,
    'fail',
  );
  assert.equal(
    decide({ event: WEBHOOK_TEST_EVENT, error: 'http', status: 503 }).disposition,
    'fail',
  );
  assert.equal(decide({ event: WEBHOOK_TEST_EVENT, ok: true }).disposition, 'sent');
});

check('une relance qui atterrirait trop tard expire tout de suite', () => {
  // Née à 0 ; à 9 s un délai se relancerait à 10,5 s : au-delà du délai maximal.
  assert.equal(
    decide({ error: 'timeout', attempts: 1, now: 9_000, createdAt: 0 }).disposition,
    'expire',
  );
  // À 8 s, elle atterrit à 9,5 s : ça passe.
  assert.equal(
    decide({ error: 'timeout', attempts: 1, now: 8_000, createdAt: 0 }).disposition,
    'retry',
  );
  // Une erreur définitive reste définitive, même tardive.
  assert.equal(
    decide({ error: 'redirect', attempts: 1, now: 9_500, createdAt: 0 }).disposition,
    'fail',
  );
});

check("une livraison plus vieille que le délai maximal n'est plus jouable", () => {
  assert.equal(isStale(new Date(0).toISOString(), 10_000), false);
  assert.equal(isStale(new Date(0).toISOString(), 10_001), true);
});

console.log('Webhooks de table — sélection et catalogue');

check("une sélection se range dans l'ordre du catalogue, dédoublonnée", () => {
  assert.deepEqual(normalizeEventSelection(['combat.downed', 'combat.started', 'combat.downed']), [
    'combat.started',
    'combat.downed',
  ]);
  assert.deepEqual(normalizeEventSelection([...COMBAT_WEBHOOK_EVENTS]), [...COMBAT_WEBHOOK_EVENTS]);
});

check('une sélection vide, non tabulaire, inconnue ou de test est refusée', () => {
  assert.equal(normalizeEventSelection([]), null);
  assert.equal(normalizeEventSelection('combat.started'), null);
  assert.equal(normalizeEventSelection(undefined), null);
  assert.equal(normalizeEventSelection(['combat.started', 'combat.pas.un.evenement']), null);
  assert.equal(normalizeEventSelection([WEBHOOK_TEST_EVENT]), null);
  assert.equal(normalizeEventSelection([42]), null);
});

check('seuls les webhooks ACTIFS abonnés à la clé reçoivent', () => {
  const hooks = [
    { id: 1, events: JSON.stringify(['combat.started']), enabled: 1 },
    { id: 2, events: JSON.stringify(['combat.started', 'combat.ended']), enabled: 0 },
    { id: 3, events: JSON.stringify(['combat.ended']), enabled: 1 },
    { id: 4, events: '{pas du json', enabled: 1 },
  ];
  assert.deepEqual(
    subscribersOf(hooks, 'combat.started').map((h) => h.id),
    [1],
  );
  assert.deepEqual(
    subscribersOf(hooks, 'combat.ended').map((h) => h.id),
    [3],
  );
  assert.deepEqual(subscribersOf(hooks, WEBHOOK_TEST_EVENT), []);
  assert.deepEqual(parseEvents('{pas du json'), []);
  assert.deepEqual(parseEvents(null), []);
  assert.deepEqual(parseEvents('{"a":1}'), []);
});

check('le catalogue : clés uniques, préfixe combat., la livraison de test hors catalogue', () => {
  assert.equal(new Set(COMBAT_WEBHOOK_EVENTS).size, COMBAT_WEBHOOK_EVENTS.length);
  for (const key of COMBAT_WEBHOOK_EVENTS) assert.match(key, /^combat\.[a-z.]+$/);
  assert.ok(!(COMBAT_WEBHOOK_EVENTS as readonly string[]).includes(WEBHOOK_TEST_EVENT));
  assert.ok(LOG_KEEP >= 10 && MAX_ATTEMPTS >= 1 && RETRY_DELAYS_MS.length === MAX_ATTEMPTS - 1);
});

check(
  'la feuille de réglage range chaque événement sous un moment du combat — aucun perdu, aucun deux fois',
  () => {
    // Les moments vivent côté web (pur, sans JSX) : une clé du catalogue qui
    // n'y trouverait pas sa place disparaîtrait de la feuille sans un mot.
    const flat = EVENT_MOMENTS.flatMap((moment) => [...moment.events]);
    assert.deepEqual([...flat].sort(), [...COMBAT_WEBHOOK_EVENTS].sort());
    assert.equal(new Set(flat).size, flat.length);
    assert.equal(new Set(EVENT_MOMENTS.map((moment) => moment.key)).size, EVENT_MOMENTS.length);
  },
);

const LOCALES = ['fr', 'en'] as const;
const localeFile = (locale: (typeof LOCALES)[number]): Record<string, unknown> =>
  JSON.parse(readFileSync(resolve(HERE, `../apps/web/src/i18n/locales/${locale}.json`), 'utf8'));

/** La clé existe, en texte non vide, dans CHAQUE langue. */
function assertLabel(key: string): void {
  for (const locale of LOCALES) {
    const label = localeFile(locale)[key];
    assert.ok(
      typeof label === 'string' && label.length > 0,
      `${locale} : libellé manquant pour ${key}`,
    );
  }
}

check('chaque événement a son libellé et sa description dans fr.json ET en.json', () => {
  for (const key of [...COMBAT_WEBHOOK_EVENTS, WEBHOOK_TEST_EVENT]) {
    assertLabel(`webhooks.events.${key}`);
    assertLabel(`webhooks.events.${key}.desc`);
  }
});

check(
  'chaque raison d’échec a son libellé dans fr.json ET en.json — l’issue inconnue aussi',
  () => {
    assert.ok(WEBHOOK_ERRORS.includes('revoked'));
    for (const error of [...WEBHOOK_ERRORS, 'inconnue']) assertLabel(`webhooks.erreur.${error}`);
  },
);

console.log('Tous les tests passent.');
