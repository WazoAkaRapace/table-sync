/**
 * Outbox des webhooks de table — la file de livraison et sa pompe.
 *
 * Contrat : FIRE-AND-FORGET. `emitWebhookEvent` s'appelle APRÈS l'écriture
 * métier (jamais dans sa transaction), ne lève jamais, n'est jamais awaité —
 * un webhook en panne ne peut pas rater un tour de combat. Chaque livraison
 * est une LIGNE (`webhook_deliveries`) : un arrêt au milieu d'un envoi ne la
 * perd pas, et ce journal est ce que le MD lit.
 *
 * La pompe vit dans le processus : déclenchée à l'insertion (setImmediate),
 * réarmée par un minuteur pour les relances. HUIT places de vol, UNE par
 * webhook — l'ordre d'arrivée d'un webhook est l'ordre de ses événements (un
 * coup avant une chute) — et chaque place se libère SEULE : une destination
 * lente ne retient jamais les livraisons des autres groupes. Une livraison
 * plus vieille que MAX_DELAY_MS expire : un effet joué en retard est un
 * effet faux.
 *
 * Robustesse : le compteur de tentatives est écrit AVANT l'envoi (un envoi
 * compte, même si son règlement échoue ensuite) ; un règlement que la base
 * refuse REPORTE la livraison au lieu de la rendre éligible aussitôt ; chaque
 * tour de pompe rend la main à la boucle d'événements.
 */
import { randomUUID } from 'node:crypto';
import {
  WEBHOOK_TEST_EVENT,
  type WebhookDeliveryStatus,
  type WebhookEnvelope,
  type WebhookError,
  type WebhookEventKey,
  type WebhookTestResult,
} from '@table-sync/shared';
import { and, asc, eq, inArray, isNull, lte, notInArray, or, sql } from 'drizzle-orm';
import { getDrizzle } from '../db/drizzle.ts';
import { encounters, parties, partyWebhooks, webhookDeliveries } from '../db/schema.ts';
import { webhookAllowedOrigins, webhooksEnabled, webhookTimeoutMs } from './config.ts';
import { deliverWebhook, type DeliveryOutcome } from './deliver.ts';
import { checkWebhookUrl } from './policy.ts';
import {
  CONCURRENCY,
  LOG_KEEP,
  MAX_ATTEMPTS,
  buildEnvelope,
  decideAfterAttempt,
  isStale,
  subscribersOf,
} from './schedule.ts';
import { deliveryHeaders } from './sign.ts';

type Drizzle = ReturnType<typeof getDrizzle>;

/** Ce qu'il faut d'un webhook pour lui livrer. */
export interface HookTarget {
  id: number;
  name: string;
  url: string;
  secret: string;
}

interface DueDelivery {
  id: string;
  webhookId: number;
  event: string;
  payload: string;
  attempts: number;
  createdAt: string;
}

/** « Tester » : une livraison toutes les TEST_THROTTLE_MS par webhook. */
export const TEST_THROTTLE_MS = 2_000;
/**
 * Un règlement que la base a refusé : la livraison redevient éligible après
 * ce délai — jamais aussitôt (elle serait renvoyée sans compter).
 */
const SETTLEMENT_RETRY_MS = 5_000;

const inflightHooks = new Set<number>();
let pumping = false;
/** Réveil de la pompe en attente : un coup de pied pendant qu'elle tourne. */
let wake: (() => void) | null = null;
let retryTimer: NodeJS.Timeout | null = null;
/** Livraisons dont le règlement a été refusé : échéance de leur retour en file. */
const settlementRetryAt = new Map<string, number>();
const testWaiters = new Map<
  string,
  { resolve: (result: WebhookTestResult) => void; timer: NodeJS.Timeout }
>();
const lastTestAt = new Map<number, number>();

// ---------- Émission ----------

export interface WebhookEmission {
  partyId: number;
  event: WebhookEventKey;
  data: unknown;
  /** Posé pour tout événement de combat : la rencontre et sa manche rejoignent l'enveloppe. */
  encounterId?: number;
}

/**
 * Un événement vient d'avoir lieu : une livraison par webhook actif du groupe
 * abonné à sa clé. Sans abonné, UNE requête indexée et rien d'autre ; la
 * fonctionnalité éteinte, aucune.
 */
export function emitWebhookEvent(emission: WebhookEmission): void {
  if (!webhooksEnabled) return;
  try {
    const drizzle = getDrizzle();
    const hooks = drizzle
      .select({
        id: partyWebhooks.id,
        url: partyWebhooks.url,
        secret: partyWebhooks.secret,
        events: partyWebhooks.events,
        enabled: partyWebhooks.enabled,
      })
      .from(partyWebhooks)
      .where(eq(partyWebhooks.partyId, emission.partyId))
      .all();
    const subscribers = subscribersOf(hooks, emission.event);
    if (subscribers.length === 0) return;
    const party = drizzle
      .select({ name: parties.name })
      .from(parties)
      .where(eq(parties.id, emission.partyId))
      .get();
    if (!party) return;
    const encounterId = emission.encounterId;
    const encounter =
      encounterId === undefined
        ? null
        : (drizzle
            .select({ name: encounters.name, round: encounters.round })
            .from(encounters)
            .where(eq(encounters.id, encounterId))
            .get() ?? null);
    const createdAt = new Date().toISOString();
    for (const hook of subscribers) {
      const envelope = buildEnvelope({
        id: randomUUID(),
        event: emission.event,
        createdAt,
        party: { id: emission.partyId, name: party.name },
        encounter:
          encounter && encounterId !== undefined ? { id: encounterId, name: encounter.name } : null,
        round: encounter?.round ?? null,
        data: emission.data,
      });
      enqueue(hook.id, envelope);
    }
    kick();
  } catch (err) {
    console.warn('[webhooks] émission :', (err as Error).message);
  }
}

/**
 * Insère une livraison due immédiatement et borne le journal du webhook.
 * L'UUID de l'enveloppe EST l'id de la ligne : le récepteur le lit dans
 * l'en-tête comme dans le corps, et la ligne se relit par lui.
 */
function enqueue(webhookId: number, envelope: WebhookEnvelope): string {
  const drizzle = getDrizzle();
  const now = new Date().toISOString();
  drizzle
    .insert(webhookDeliveries)
    .values({
      id: envelope.id,
      webhookId,
      event: envelope.event,
      payload: JSON.stringify(envelope),
      status: 'pending',
      attempts: 0,
      nextAttemptAt: now,
      createdAt: now,
    })
    .run();
  // Journal borné, par rowid : deux événements d'une même milliseconde
  // partagent un createdAt (« démarré » puis « tour »). SQLite veut un LIMIT
  // avant son OFFSET — 500 lignes périmées par passent suffisent largement.
  const stale = drizzle
    .select({ id: webhookDeliveries.id })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.webhookId, webhookId))
    .orderBy(sql`rowid desc`)
    .limit(500)
    .offset(LOG_KEEP)
    .all();
  if (stale.length > 0) {
    drizzle
      .delete(webhookDeliveries)
      .where(
        inArray(
          webhookDeliveries.id,
          stale.map((row) => row.id),
        ),
      )
      .run();
  }
  return envelope.id;
}

/**
 * Réveille la pompe. En marche, un coup de pied la sort de son attente si
 * elle attend : une livraison vient d'entrer et une place est peut-être libre.
 */
function kick(): void {
  if (!webhooksEnabled) return;
  if (pumping) {
    wake?.();
    return;
  }
  pumping = true;
  setImmediate(() => void runPump());
}

// ---------- Pompe ----------

/**
 * La plus ancienne livraison échue dont le webhook est libre — et qu'on
 * PREND : son webhook entre en vol. Null : rien à jouer pour l'instant.
 */
function takeOne(): DueDelivery | null {
  const nowMs = Date.now();
  const rows = getDrizzle()
    .select({
      id: webhookDeliveries.id,
      webhookId: webhookDeliveries.webhookId,
      event: webhookDeliveries.event,
      payload: webhookDeliveries.payload,
      attempts: webhookDeliveries.attempts,
      createdAt: webhookDeliveries.createdAt,
    })
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.status, 'pending'),
        or(
          isNull(webhookDeliveries.nextAttemptAt),
          lte(webhookDeliveries.nextAttemptAt, new Date(nowMs).toISOString()),
        ),
        // Les webhooks en vol sont exclus dans la requête même : la borne de
        // lecture (64 lignes) ne peut pas cacher, derrière la file d'un webhook
        // lent, la livraison d'un webhook libre.
        inflightHooks.size > 0
          ? notInArray(webhookDeliveries.webhookId, [...inflightHooks])
          : undefined,
      ),
    )
    .orderBy(asc(webhookDeliveries.createdAt))
    .limit(64)
    .all();
  for (const row of rows) {
    // Règlement refusé tout à l'heure : pas avant son échéance.
    if ((settlementRetryAt.get(row.id) ?? 0) > nowMs) continue;
    settlementRetryAt.delete(row.id);
    inflightHooks.add(row.webhookId);
    return row;
  }
  return null;
}

/**
 * Prend une livraison à sa charge : le compteur de tentatives est PERSISTÉ
 * avant l'envoi — un envoi compte, même si son règlement échoue ensuite, et
 * la limite de MAX_ATTEMPTS tient dans la base. Faux : plus rien à prendre.
 */
function claim(delivery: DueDelivery): boolean {
  const changed = getDrizzle()
    .update(webhookDeliveries)
    .set({ attempts: delivery.attempts + 1 })
    .where(and(eq(webhookDeliveries.id, delivery.id), eq(webhookDeliveries.status, 'pending')))
    .run();
  return Number(changed.changes) === 1;
}

function hookOf(webhookId: number): HookTarget | null {
  const row = getDrizzle()
    .select({
      id: partyWebhooks.id,
      name: partyWebhooks.name,
      url: partyWebhooks.url,
      secret: partyWebhooks.secret,
    })
    .from(partyWebhooks)
    .where(eq(partyWebhooks.id, webhookId))
    .get();
  return row ?? null;
}

async function runPump(): Promise<void> {
  try {
    const inFlight = new Set<Promise<void>>();
    for (;;) {
      // Chaque place libre prend la plus ancienne livraison dont le webhook est libre.
      while (inFlight.size < CONCURRENCY) {
        const next = takeOne();
        if (!next) break;
        const flight: Promise<void> = attempt(next).finally(() => {
          inFlight.delete(flight);
        });
        inFlight.add(flight);
      }
      if (inFlight.size === 0) break;
      // Une place se libère — ou un coup de pied annonce une nouvelle livraison.
      await new Promise<void>((release) => {
        wake = release;
        Promise.race(inFlight).then(release, release);
      });
      wake = null;
      // La pompe rend la main à la boucle d'événements entre deux tours :
      // même un règlement que la base refuse en boucle ne la prive jamais.
      await new Promise<void>((release) => setImmediate(release));
    }
  } catch (err) {
    console.warn('[webhooks] pompe :', (err as Error).message);
  } finally {
    wake = null;
    // Aucun await entre la dernière lecture vide et ce drapeau : une insertion
    // survenue depuis a forcément trouvé la pompe en marche et l'a réveillée —
    // ou elle sera relue au prochain coup de pied, ou par le minuteur des relances.
    pumping = false;
    armRetryTimer();
  }
}

async function attempt(delivery: DueDelivery): Promise<void> {
  try {
    const hook = hookOf(delivery.webhookId);
    if (!hook) return;
    const now = Date.now();

    // L'hébergeur a retiré cette origine de sa liste : elle n'est plus jamais
    // appelée — ni par les événements, ni par « Tester » — quand bien même une
    // autre origine tiendrait la fonctionnalité ouverte.
    if (!checkWebhookUrl(hook.url, webhookAllowedOrigins).ok) {
      const revoked: DeliveryOutcome = {
        ok: false,
        status: null,
        latencyMs: null,
        error: 'revoked',
        excerpt: null,
      };
      finish(delivery, { status: 'failed', attempts: delivery.attempts, error: 'revoked' });
      recordFailure(getDrizzle(), hook.id, revoked);
      resolveTest(delivery.id, revoked);
      return;
    }
    if (isStale(delivery.createdAt, now)) {
      finish(delivery, { status: 'expired', attempts: delivery.attempts });
      return;
    }
    // Tous ses envois partis, jamais réglés (la base a refusé chaque écriture) :
    // on clôt sans renvoyer. L'issue des envois reste inconnue — erreur nulle.
    if (delivery.attempts >= MAX_ATTEMPTS) {
      finish(delivery, { status: 'failed', attempts: delivery.attempts });
      return;
    }
    if (!claim(delivery)) return;
    const attempts = delivery.attempts + 1;
    const outcome = await deliverWebhook(
      hook.url,
      deliveryHeaders({
        event: delivery.event,
        deliveryId: delivery.id,
        timestamp: String(Math.floor(now / 1000)),
        secret: hook.secret,
        body: delivery.payload,
      }),
      delivery.payload,
      webhookTimeoutMs,
    );
    const decision = decideAfterAttempt({
      event: delivery.event as WebhookEventKey,
      createdAt: delivery.createdAt,
      now: Date.now(),
      attempts,
      ok: outcome.ok,
      error: outcome.error,
      status: outcome.status,
    });
    const drizzle = getDrizzle();
    const settled = {
      attempts,
      responseStatus: outcome.status,
      latencyMs: outcome.latencyMs,
      responseExcerpt: outcome.excerpt,
    };
    switch (decision.disposition) {
      case 'sent':
        finish(delivery, { ...settled, status: 'sent' });
        recordSuccess(drizzle, hook.id, outcome.status);
        break;
      case 'retry':
        // Pas de compte rendu au « Tester » : une livraison de test ne relance jamais.
        drizzle
          .update(webhookDeliveries)
          .set({ attempts, nextAttemptAt: decision.nextAttemptAt })
          .where(eq(webhookDeliveries.id, delivery.id))
          .run();
        return;
      case 'expire':
      case 'fail':
        finish(delivery, {
          ...settled,
          status: decision.disposition === 'expire' ? 'expired' : 'failed',
          error: outcome.error,
        });
        recordFailure(drizzle, hook.id, outcome);
        break;
    }
    resolveTest(delivery.id, outcome);
  } catch (err) {
    // La base a refusé une écriture (règlement, santé, relance) : la livraison
    // NE redevient pas éligible aussitôt — on la reporte.
    settlementRetryAt.set(delivery.id, Date.now() + SETTLEMENT_RETRY_MS);
    console.warn(
      `[webhooks] livraison ${delivery.id} (webhook ${delivery.webhookId}) :`,
      (err as Error).message,
    );
  } finally {
    inflightHooks.delete(delivery.webhookId);
  }
}

interface Settlement {
  status: WebhookDeliveryStatus;
  attempts: number;
  responseStatus?: number | null;
  latencyMs?: number | null;
  responseExcerpt?: string | null;
  error?: WebhookError | null;
}

function finish(delivery: DueDelivery, result: Settlement): void {
  getDrizzle()
    .update(webhookDeliveries)
    .set({
      status: result.status,
      attempts: result.attempts,
      nextAttemptAt: null,
      finishedAt: new Date().toISOString(),
      responseStatus: result.responseStatus ?? null,
      latencyMs: result.latencyMs ?? null,
      responseExcerpt: result.responseExcerpt ?? null,
      error: result.error ?? null,
    })
    .where(eq(webhookDeliveries.id, delivery.id))
    .run();
}

function recordSuccess(drizzle: Drizzle, hook: number, status: number | null): void {
  drizzle
    .update(partyWebhooks)
    .set({
      consecutiveFailures: 0,
      lastError: null,
      lastStatus: status,
      lastSuccessAt: new Date().toISOString(),
    })
    .where(eq(partyWebhooks.id, hook))
    .run();
}

function recordFailure(drizzle: Drizzle, hook: number, outcome: DeliveryOutcome): void {
  drizzle
    .update(partyWebhooks)
    .set({
      consecutiveFailures: sql`${partyWebhooks.consecutiveFailures} + 1`,
      lastError: outcome.error,
      ...(outcome.status !== null ? { lastStatus: outcome.status } : {}),
      lastFailureAt: new Date().toISOString(),
    })
    .where(eq(partyWebhooks.id, hook))
    .run();
}

/** Relances et reports : un minuteur (détaché) pour la prochaine échéance, rien sinon. */
function armRetryTimer(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (!webhooksEnabled) return;
  // L'échéance de chaque pendue : sa relance en base, OU son report en mémoire
  // si la base a refusé son règlement — la PLUS TARDIVE des deux fait foi.
  let earliest = Infinity;
  for (const row of getDrizzle()
    .select({ id: webhookDeliveries.id, nextAttemptAt: webhookDeliveries.nextAttemptAt })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.status, 'pending'))
    .all()) {
    const at = Math.max(
      row.nextAttemptAt ? Date.parse(row.nextAttemptAt) : 0,
      settlementRetryAt.get(row.id) ?? 0,
    );
    earliest = Math.min(earliest, at);
  }
  if (!Number.isFinite(earliest)) return;
  retryTimer = setTimeout(
    () => {
      retryTimer = null;
      kick();
    },
    Math.max(0, earliest - Date.now()),
  );
  retryTimer.unref();
}

/**
 * Au boot : les pendues d'un arrêt précédent ont vieilli — trop tard pour un
 * effet, elles expirent ; puis la pompe passe (il ne reste rien à jouer).
 */
export function startWebhooks(): void {
  if (!webhooksEnabled) return;
  try {
    getDrizzle()
      .update(webhookDeliveries)
      .set({ status: 'expired', nextAttemptAt: null, finishedAt: new Date().toISOString() })
      .where(eq(webhookDeliveries.status, 'pending'))
      .run();
    kick();
  } catch (err) {
    console.warn('[webhooks] démarrage :', (err as Error).message);
  }
}

export function stopWebhooks(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

// ---------- Test ----------

export type TestRequest = Promise<WebhookTestResult> | 'throttled' | null;

/**
 * Le bouton « Tester » : une livraison `webhook.test` passe en tête de file —
 * quelle que soit la sélection, même en pause — et sa PREMIÈRE tentative est
 * rendue au MD. Rend `null` fonctionnalité éteinte, `'throttled'` si un test
 * vient de partir pour ce webhook.
 */
export function testWebhook(hook: HookTarget, party: { id: number; name: string }): TestRequest {
  if (!webhooksEnabled) return null;
  const now = Date.now();
  if (now - (lastTestAt.get(hook.id) ?? 0) < TEST_THROTTLE_MS) return 'throttled';
  lastTestAt.set(hook.id, now);
  const envelope = buildEnvelope({
    id: randomUUID(),
    event: WEBHOOK_TEST_EVENT,
    createdAt: new Date(now).toISOString(),
    party,
    data: { hook: { id: hook.id, name: hook.name } },
  });
  const deliveryId = enqueue(hook.id, envelope);
  return new Promise<WebhookTestResult>((resolve) => {
    const timer = setTimeout(() => {
      testWaiters.delete(deliveryId);
      resolve({ ok: false, status: null, latencyMs: null, error: 'timeout' });
    }, webhookTimeoutMs + 1_500);
    timer.unref();
    testWaiters.set(deliveryId, { resolve, timer });
    kick();
  });
}

function resolveTest(deliveryId: string, outcome: DeliveryOutcome): void {
  const waiter = testWaiters.get(deliveryId);
  if (!waiter) return;
  testWaiters.delete(deliveryId);
  clearTimeout(waiter.timer);
  waiter.resolve({
    ok: outcome.ok,
    status: outcome.status,
    latencyMs: outcome.latencyMs,
    error: outcome.error,
  });
}
