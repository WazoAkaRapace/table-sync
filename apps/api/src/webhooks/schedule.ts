/**
 * Règles PURE de la file des livraisons — qui reçoit quoi, et ce qu'il
 * advient d'une tentative. L'horloge est injectée : scripts/test-webhooks.ts
 * parcourt les décisions sans attendre une seconde réelle.
 */
import {
  COMBAT_WEBHOOK_EVENTS,
  isCombatWebhookEvent,
  WEBHOOK_TEST_EVENT,
  type CombatWebhookEvent,
  type WebhookEnvelope,
  type WebhookError,
  type WebhookEventKey,
} from '@table-sync/shared';

export const MAX_ATTEMPTS = 3;
/** Délai d'une relance — index = tentatives déjà faites. */
export const RETRY_DELAYS_MS = [1_500, 4_000];
/** Au-delà, une livraison n'est plus JOUABLE : un effet en retard est un effet faux. */
export const MAX_DELAY_MS = 10_000;
/** Livraisons en vol au plus, toutes destinations confondues. */
export const CONCURRENCY = 8;
/** Journal borné : les dernières livraisons conservées par webhook. */
export const LOG_KEEP = 30;
export const EXCERPT_MAX = 256;

export type Disposition = 'sent' | 'retry' | 'fail' | 'expire';

export interface AttemptInput {
  event: WebhookEventKey;
  /** ISO 8601 — l'âge de la livraison se compte depuis là. */
  createdAt: string;
  now: number;
  /** Tentatives déjà faites AVANT celle-ci. */
  attempts: number;
  ok: boolean;
  error: WebhookError | null;
  status: number | null;
}

export interface AttemptDecision {
  disposition: Disposition;
  /** Posé par `retry` seul. */
  nextAttemptAt?: string;
}

/**
 * Ce qu'il advient d'une livraison après une tentative. Repêchables : délai
 * dépassé, hôte injoignable, 5xx, 429, 408 — la destination a un problème
 * passager. Définitifs : redirection (jamais suivie), 4xx (erreur de
 * configuration, retenter ne changera rien), et toute livraison de test (le
 * bouton « Tester » rend compte de la PREMIÈRE tentative). Une relance qui
 * atterrirait au-delà du délai maximal expire tout de suite.
 */
export function decideAfterAttempt(input: AttemptInput): AttemptDecision {
  if (input.ok) return { disposition: 'sent' };
  const { attempts, error, status } = input;
  const retryable =
    error === 'timeout' ||
    error === 'network' ||
    (error === 'http' && status !== null && (status >= 500 || status === 429 || status === 408));
  if (input.event === WEBHOOK_TEST_EVENT || !retryable || attempts >= MAX_ATTEMPTS) {
    return { disposition: 'fail' };
  }
  const delay = RETRY_DELAYS_MS[attempts - 1] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1];
  const landAt = input.now + delay;
  if (landAt - Date.parse(input.createdAt) > MAX_DELAY_MS) return { disposition: 'expire' };
  return { disposition: 'retry', nextAttemptAt: new Date(landAt).toISOString() };
}

/** Une livraison en attente a-t-elle encore le temps d'être jouée ? */
export function isStale(createdAt: string, now: number): boolean {
  return now - Date.parse(createdAt) > MAX_DELAY_MS;
}

/** La sélection d'événements d'un webhook (JSON en base) — illisible vaut « aucun ». */
export function parseEvents(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    return [];
  }
}

/**
 * Une sélection proposée par le MD, validée : clés connues, dédoublonnées,
 * dans l'ordre du catalogue. Rend null si la liste est vide ou porte une clé
 * inconnue — l'API répond 400.
 */
export function normalizeEventSelection(input: unknown): CombatWebhookEvent[] | null {
  if (!Array.isArray(input)) return null;
  const chosen = new Set<string>();
  for (const value of input) {
    if (!isCombatWebhookEvent(value)) return null;
    chosen.add(value);
  }
  if (chosen.size === 0) return null;
  return COMBAT_WEBHOOK_EVENTS.filter((key) => chosen.has(key));
}

/** Les webhooks qui reçoivent un événement : abonnés à sa clé, et actifs. */
export function subscribersOf<T extends { events: string; enabled: number }>(
  hooks: T[],
  event: WebhookEventKey,
): T[] {
  return hooks.filter((h) => h.enabled === 1 && parseEvents(h.events).includes(event));
}

/** L'enveloppe POSTée — `encounter` et `round` ne portent que sur le combat. */
export function buildEnvelope(init: {
  id: string;
  event: WebhookEventKey;
  createdAt: string;
  party: { id: number; name: string };
  encounter?: { id: number; name: string } | null;
  round?: number | null;
  data: unknown;
}): WebhookEnvelope {
  return {
    id: init.id,
    event: init.event,
    createdAt: init.createdAt,
    party: { id: init.party.id, name: init.party.name },
    encounter: init.encounter ?? null,
    round: init.round ?? null,
    data: init.data,
  };
}
