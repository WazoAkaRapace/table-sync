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
 * réarmée par un minuteur pour les relances. Au plus CONCURRENCY livraisons
 * en vol, UNE par webhook — l'ordre d'arrivée d'un webhook est l'ordre de ses
 * événements (un coup avant une chute). Une livraison plus vieille que
 * MAX_DELAY_MS expire : un effet joué en retard est un effet faux.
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
import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { getDrizzle } from '../db/drizzle.ts';
import { encounters, parties, partyWebhooks, webhookDeliveries } from '../db/schema.ts';
import { webhooksEnabled, webhookTimeoutMs } from './config.ts';
import { deliverWebhook, type DeliveryOutcome } from './deliver.ts';
import {
  CONCURRENCY,
  LOG_KEEP,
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

const inflightHooks = new Set<number>();
let pumping = false;
let retryTimer: NodeJS.Timeout | null = null;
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

/** Réveille la pompe — les appels se fondent tant qu'elle tourne. */
function kick(): void {
  if (!webhooksEnabled || pumping) return;
  pumping = true;
  setImmediate(runPump);
}

// ---------- Pompe ----------

/** Les livraisons échues dont le webhook est libre, la plus ancienne d'abord. */
function takeDue(): DueDelivery[] {
  const now = new Date().toISOString();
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
        or(isNull(webhookDeliveries.nextAttemptAt), lte(webhookDeliveries.nextAttemptAt, now)),
      ),
    )
    .orderBy(asc(webhookDeliveries.createdAt))
    .limit(64)
    .all();
  const due: DueDelivery[] = [];
  for (const row of rows) {
    if (due.length >= CONCURRENCY) break;
    if (inflightHooks.has(row.webhookId)) continue;
    inflightHooks.add(row.webhookId);
    due.push(row);
  }
  return due;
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
    for (;;) {
      const batch = takeDue();
      if (batch.length === 0) break;
      await Promise.all(batch.map(attempt));
    }
  } catch (err) {
    console.warn('[webhooks] pompe :', (err as Error).message);
  } finally {
    // Aucun await entre la dernière lecture vide et ce drapeau : une
    // insertion survenue depuis a forcément trouvé la pompe en marche et sera
    // relue au prochain coup de pied — ou par le minuteur des relances.
    pumping = false;
    armRetryTimer();
  }
}

async function attempt(delivery: DueDelivery): Promise<void> {
  try {
    const hook = hookOf(delivery.webhookId);
    if (!hook) return;
    const now = Date.now();
    if (isStale(delivery.createdAt, now)) {
      finish(delivery, { status: 'expired', attempts: delivery.attempts });
      return;
    }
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
    const attempts = delivery.attempts + 1;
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

function recordSuccess(drizzle: Drizzle, hookId: number, status: number | null): void {
  drizzle
    .update(partyWebhooks)
    .set({
      consecutiveFailures: 0,
      lastError: null,
      lastStatus: status,
      lastSuccessAt: new Date().toISOString(),
    })
    .where(eq(partyWebhooks.id, hookId))
    .run();
}

function recordFailure(drizzle: Drizzle, hookId: number, outcome: DeliveryOutcome): void {
  drizzle
    .update(partyWebhooks)
    .set({
      consecutiveFailures: sql`${partyWebhooks.consecutiveFailures} + 1`,
      lastError: outcome.error,
      ...(outcome.status !== null ? { lastStatus: outcome.status } : {}),
      lastFailureAt: new Date().toISOString(),
    })
    .where(eq(partyWebhooks.id, hookId))
    .run();
}

/** Relances : un minuteur (détaché) pour la prochaine échéance, rien sinon. */
function armRetryTimer(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (!webhooksEnabled) return;
  const next = getDrizzle()
    .select({ nextAttemptAt: webhookDeliveries.nextAttemptAt })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.status, 'pending'))
    .orderBy(asc(webhookDeliveries.nextAttemptAt))
    .limit(1)
    .get();
  if (!next?.nextAttemptAt) return;
  const wait = Math.max(0, Date.parse(next.nextAttemptAt) - Date.now());
  retryTimer = setTimeout(() => {
    retryTimer = null;
    kick();
  }, wait);
  retryTimer.unref();
}

/**
 * Au boot : les pendues d'un arrêt précédent ont vieilli — trop tard pour un
 * effet, elles expirient ; puis la pompe passe (il ne reste rien à jouer).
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
