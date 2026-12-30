/**
 * Webhooks de table — routes GM-only (docs/webhooks.md fait foi).
 *
 * GET    /parties/:partyId/webhooks                  { enabled, hooks }
 * POST   /parties/:partyId/webhooks                  { hook, secret }  201 — la clef, une seule fois
 * PATCH  /parties/:partyId/webhooks/:id              { hook }
 * POST   /parties/:partyId/webhooks/:id/secret       { hook, secret }  rotation de la clef
 * POST   /parties/:partyId/webhooks/:id/test         { result }        une livraison de test, rendue au MD
 * GET    /parties/:partyId/webhooks/:id/deliveries   { deliveries }    les LOG_KEEP dernières
 * DELETE /parties/:partyId/webhooks/:id              204
 *
 * Toutes derrière partyGMParamOr403 : un joueur (même membre) prend 403, le
 * MD d'un AUTRE groupe aussi — et 404 sur `:id`, il n'apprend rien. La clef
 * secrète ne sort QUE des réponses de création et de rotation : les lectures
 * servent un indice de quatre caractères. La liste reste servie fonctionnalité
 * éteinte (`enabled:false` — la page du MD dit pourquoi) ; les écritures prennent 503.
 */
import {
  WEBHOOK_MAX_PER_PARTY,
  WEBHOOK_NAME_MAX_LENGTH,
  isCombatWebhookEvent,
  type CombatWebhookEvent,
  type CreateWebhookPayload,
  type PatchWebhookPayload,
  type WebhookDeliveryStatus,
  type WebhookDeliveryView,
  type WebhookError,
  type WebhookEventKey,
  type WebhookView,
} from '@table-sync/shared';
import { randomBytes } from 'node:crypto';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { getDrizzle } from '../db/drizzle.ts';
import { parties, partyWebhooks, webhookDeliveries } from '../db/schema.ts';
import { webhooksEnabled, webhookAllowedOrigins } from '../webhooks/config.ts';
import { testWebhook } from '../webhooks/outbox.ts';
import { checkWebhookUrl } from '../webhooks/policy.ts';
import { LOG_KEEP, normalizeEventSelection, parseEvents } from '../webhooks/schedule.ts';
import { bus } from '../sync/bus.ts';
import { CreateWebhookBody, NoBody, UpdateWebhookBody } from '../validation.ts';
import { partyGMParamOr403, requireUser } from './lib/membership.ts';
import { apiMsg } from './messages.ts';

type HookRow = typeof partyWebhooks.$inferSelect;
type DeliveryRow = typeof webhookDeliveries.$inferSelect;
type WebhookParams = { partyId: string; id: string };

const ERROR_CODES: ReadonlySet<string> = new Set(['timeout', 'network', 'redirect', 'http']);

function errorOf(value: string | null): WebhookError | null {
  return value !== null && ERROR_CODES.has(value) ? (value as WebhookError) : null;
}

function eventsOf(raw: string): CombatWebhookEvent[] {
  return parseEvents(raw).filter(isCombatWebhookEvent);
}

/** La vue du MD — jamais la clef : quatre caractères d'indice suffisent à reconnaître celle réglée. */
function mapWebhook(row: HookRow): WebhookView {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    events: eventsOf(row.events),
    enabled: row.enabled === 1,
    secretHint: row.secret.slice(-4),
    consecutiveFailures: row.consecutiveFailures,
    lastError: errorOf(row.lastError),
    lastStatus: row.lastStatus,
    lastSuccessAt: row.lastSuccessAt,
    lastFailureAt: row.lastFailureAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapDelivery(row: DeliveryRow): WebhookDeliveryView {
  return {
    id: row.id,
    event: row.event as WebhookEventKey,
    status: row.status as WebhookDeliveryStatus,
    attempts: row.attempts,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
    responseStatus: row.responseStatus,
    latencyMs: row.latencyMs,
    error: errorOf(row.error),
    responseExcerpt: row.responseExcerpt,
  };
}

/** 256 bits, base64url — 43 caractères, copiables tels quels dans le récepteur. */
function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

/** Préambule commun : requireUser, garde MD du groupe (403 « Réservé au MD »). Rend null après réponse. */
function gmCtx(
  req: FastifyRequest,
  reply: FastifyReply,
): { userId: number; partyId: number } | null {
  const userId = requireUser(req, reply);
  if (userId === null) return null;
  const partyId = partyGMParamOr403(
    req as FastifyRequest<{ Params: WebhookParams }>,
    reply,
    userId,
    'Réservé au MD',
  );
  if (partyId === undefined) return null;
  return { userId, partyId };
}

/** La porte 503 des écritures quand la liste serveur est vide. */
function off(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply
    .code(503)
    .send({ error: apiMsg(req, 'Les webhooks sont désactivés sur ce serveur') });
}

/** Le webhook `:id` de CE groupe — null → 404 « Webhook introuvable » : un MD d'ailleurs n'apprend rien. */
function hookOf(partyId: number, rawId: string): HookRow | null {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return null;
  return (
    getDrizzle()
      .select()
      .from(partyWebhooks)
      .where(and(eq(partyWebhooks.id, id), eq(partyWebhooks.partyId, partyId)))
      .get() ?? null
  );
}

function hookNotFound(req: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply.code(404).send({ error: apiMsg(req, 'Webhook introuvable') });
}

function announce(partyId: number, userId: number): void {
  bus.emitChange({ type: 'party:change', partyId, action: 'webhooks', actorUserId: userId });
}

// ---------- Règles de valeur (messages métier, jamais ajv) ----------

function nameProblem(name: unknown): string | null {
  if (typeof name !== 'string') return 'nom de webhook invalide';
  const trimmed = name.trim();
  return trimmed.length === 0 || trimmed.length > WEBHOOK_NAME_MAX_LENGTH
    ? 'nom de webhook invalide'
    : null;
}

/** L'URL doit être bien formée ET son origine figurer dans la liste serveur. */
function urlProblem(url: unknown): string | null {
  if (typeof url !== 'string') return 'URL de webhook invalide';
  const check = checkWebhookUrl(url.trim(), webhookAllowedOrigins);
  if (check.ok) return null;
  return check.reason === 'host'
    ? 'Cette destination n’est pas autorisée sur ce serveur'
    : 'URL de webhook invalide';
}

function eventsProblem(events: unknown): string | null {
  if (!Array.isArray(events) || events.length === 0) return 'sélectionnez au moins un événement';
  return normalizeEventSelection(events) === null ? 'événement inconnu' : null;
}

export async function webhookRoutes(app: FastifyInstance) {
  // ===== List (GM only) — servie fonctionnalité éteinte : la page dit pourquoi =====
  app.get('/parties/:partyId/webhooks', async (req, reply) => {
    const ctx = gmCtx(req, reply);
    if (ctx === null) return;
    const rows = getDrizzle()
      .select()
      .from(partyWebhooks)
      .where(eq(partyWebhooks.partyId, ctx.partyId))
      .orderBy(asc(partyWebhooks.id))
      .all();
    return reply.send({ enabled: webhooksEnabled, hooks: rows.map(mapWebhook) });
  });

  // ===== Create — la clef secrète n'apparaît que dans CETTE réponse =====
  app.post(
    '/parties/:partyId/webhooks',
    { schema: { body: CreateWebhookBody } },
    async (req: FastifyRequest<{ Params: WebhookParams; Body: CreateWebhookPayload }>, reply) => {
      const ctx = gmCtx(req, reply);
      if (ctx === null) return;
      if (!webhooksEnabled) return off(req, reply);
      const body = req.body ?? {};
      const problem = nameProblem(body.name) ?? urlProblem(body.url) ?? eventsProblem(body.events);
      if (problem !== null) return reply.code(400).send({ error: apiMsg(req, problem) });

      const drizzle = getDrizzle();
      const total =
        drizzle
          .select({ total: count() })
          .from(partyWebhooks)
          .where(eq(partyWebhooks.partyId, ctx.partyId))
          .all()[0]?.total ?? 0;
      if (total >= WEBHOOK_MAX_PER_PARTY) {
        return reply.code(400).send({
          error: apiMsg(req, `Plafond atteint : ${WEBHOOK_MAX_PER_PARTY} webhooks par groupe`),
        });
      }

      const events = normalizeEventSelection(body.events) ?? [];
      const secret = newSecret();
      const now = new Date().toISOString();
      const row = drizzle
        .insert(partyWebhooks)
        .values({
          partyId: ctx.partyId,
          name: (body.name as string).trim(),
          url: (body.url as string).trim(),
          secret,
          events: JSON.stringify(events),
          enabled: 1,
          createdBy: ctx.userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
      announce(ctx.partyId, ctx.userId);
      return reply.code(201).send({ hook: mapWebhook(row), secret });
    },
  );

  // ===== Update (name, url, events, enabled) =====
  app.patch(
    '/parties/:partyId/webhooks/:id',
    { schema: { body: UpdateWebhookBody } },
    async (req: FastifyRequest<{ Params: WebhookParams; Body: PatchWebhookPayload }>, reply) => {
      const ctx = gmCtx(req, reply);
      if (ctx === null) return;
      if (!webhooksEnabled) return off(req, reply);
      const hook = hookOf(ctx.partyId, req.params.id);
      if (hook === null) return hookNotFound(req, reply);

      const body = req.body ?? {};
      const values: Partial<Pick<HookRow, 'name' | 'url' | 'events' | 'enabled' | 'updatedAt'>> =
        {};
      if (body.name !== undefined) {
        const problem = nameProblem(body.name);
        if (problem !== null) return reply.code(400).send({ error: apiMsg(req, problem) });
        values.name = body.name.trim();
      }
      if (body.url !== undefined) {
        const problem = urlProblem(body.url);
        if (problem !== null) return reply.code(400).send({ error: apiMsg(req, problem) });
        values.url = body.url.trim();
      }
      if (body.events !== undefined) {
        const problem = eventsProblem(body.events);
        if (problem !== null) return reply.code(400).send({ error: apiMsg(req, problem) });
        values.events = JSON.stringify(normalizeEventSelection(body.events));
      }
      if (body.enabled !== undefined) {
        // Type.Unknown() côté schéma : la chaîne « false » ne devient pas un vrai.
        if (typeof body.enabled !== 'boolean') {
          return reply.code(400).send({ error: apiMsg(req, 'requête invalide') });
        }
        values.enabled = body.enabled ? 1 : 0;
      }
      if (Object.keys(values).length === 0) {
        return reply.code(400).send({ error: apiMsg(req, 'no fields to update') });
      }
      values.updatedAt = new Date().toISOString();

      const drizzle = getDrizzle();
      drizzle.update(partyWebhooks).set(values).where(eq(partyWebhooks.id, hook.id)).run();
      const row = drizzle.select().from(partyWebhooks).where(eq(partyWebhooks.id, hook.id)).get();
      if (!row) return hookNotFound(req, reply);
      announce(ctx.partyId, ctx.userId);
      return reply.send({ hook: mapWebhook(row) });
    },
  );

  // ===== Rotate the secret — la nouvelle clef n'apparaît que dans CETTE réponse =====
  app.post(
    '/parties/:partyId/webhooks/:id/secret',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: WebhookParams }>, reply) => {
      const ctx = gmCtx(req, reply);
      if (ctx === null) return;
      if (!webhooksEnabled) return off(req, reply);
      const hook = hookOf(ctx.partyId, req.params.id);
      if (hook === null) return hookNotFound(req, reply);

      const secret = newSecret();
      const drizzle = getDrizzle();
      drizzle
        .update(partyWebhooks)
        .set({ secret, updatedAt: new Date().toISOString() })
        .where(eq(partyWebhooks.id, hook.id))
        .run();
      const row = drizzle.select().from(partyWebhooks).where(eq(partyWebhooks.id, hook.id)).get();
      if (!row) return hookNotFound(req, reply);
      announce(ctx.partyId, ctx.userId);
      return reply.send({ hook: mapWebhook(row), secret });
    },
  );

  // ===== Test — une livraison de test, sa première tentative rendue au MD =====
  app.post(
    '/parties/:partyId/webhooks/:id/test',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: WebhookParams }>, reply) => {
      const ctx = gmCtx(req, reply);
      if (ctx === null) return;
      if (!webhooksEnabled) return off(req, reply);
      const hook = hookOf(ctx.partyId, req.params.id);
      if (hook === null) return hookNotFound(req, reply);

      const party = getDrizzle()
        .select({ name: parties.name })
        .from(parties)
        .where(eq(parties.id, ctx.partyId))
        .get();
      const request = testWebhook(
        { id: hook.id, name: hook.name, url: hook.url, secret: hook.secret },
        { id: ctx.partyId, name: party?.name ?? '' },
      );
      if (request === null) return off(req, reply);
      if (request === 'throttled') {
        return reply
          .code(429)
          .send({ error: apiMsg(req, 'Test en cours, réessayez dans un instant') });
      }
      return reply.send({ result: await request });
    },
  );

  // ===== Delivery log — les LOG_KEEP dernières, la plus récente en tête =====
  app.get(
    '/parties/:partyId/webhooks/:id/deliveries',
    async (req: FastifyRequest<{ Params: WebhookParams }>, reply) => {
      const ctx = gmCtx(req, reply);
      if (ctx === null) return;
      const hook = hookOf(ctx.partyId, req.params.id);
      if (hook === null) return hookNotFound(req, reply);
      const rows = getDrizzle()
        .select()
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.webhookId, hook.id))
        .orderBy(sql`rowid desc`)
        .limit(LOG_KEEP)
        .all();
      return reply.send({ deliveries: rows.map(mapDelivery) });
    },
  );

  // ===== Delete (ses livraisons partent avec lui — FK cascade) =====
  app.delete(
    '/parties/:partyId/webhooks/:id',
    { schema: { body: NoBody } },
    async (req: FastifyRequest<{ Params: WebhookParams }>, reply) => {
      const ctx = gmCtx(req, reply);
      if (ctx === null) return;
      if (!webhooksEnabled) return off(req, reply);
      const hook = hookOf(ctx.partyId, req.params.id);
      if (hook === null) return hookNotFound(req, reply);
      getDrizzle().delete(partyWebhooks).where(eq(partyWebhooks.id, hook.id)).run();
      announce(ctx.partyId, ctx.userId);
      return reply.code(204).send();
    },
  );
}
