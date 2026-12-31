/**
 * Une tentative de livraison — le SEUL endroit qui ouvre une connexion vers
 * une destination de webhook. Tout ce que le MD ne règle pas est fixé ici :
 * POST, en-têtes de signature (sign.ts), JSON, aucune redirection suivie,
 * aucun cookie, délai borné, corps de la réponse à peine effleuré.
 */

import type { WebhookError } from '@table-sync/shared';
import { EXCERPT_MAX } from './schedule.ts';

export interface DeliveryOutcome {
  ok: boolean;
  /** Statut HTTP reçu, null si la connexion n'a pas abouti. */
  status: number | null;
  latencyMs: number | null;
  error: WebhookError | null;
  /** Début du corps de la réponse — diagnostic seul. */
  excerpt: string | null;
}

/** Au plus un premier bloc de 1 Kio décodé : l'extrait ne lit pas plus. */
const EXCERPT_BYTES = 1024;

async function readExcerpt(body: ReadableStream<Uint8Array> | null): Promise<string | null> {
  if (!body) return null;
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  try {
    while (out.length < EXCERPT_MAX) {
      const { done, value } = await reader.read();
      if (done) break;
      out += decoder.decode(value.subarray(0, EXCERPT_BYTES), { stream: true });
    }
  } catch {
    // Corps illisible ou coupé par le délai : le statut suffit au diagnostic.
  } finally {
    // Libère la connexion — le reste du corps n'est jamais lu.
    reader.cancel().catch(() => {});
  }
  const flat = out.replace(/\s+/g, ' ').trim();
  return flat.length > 0 ? flat.slice(0, EXCERPT_MAX) : null;
}

export async function deliverWebhook(
  url: string,
  headers: Record<string, string>,
  body: string,
  timeoutMs: number,
): Promise<DeliveryOutcome> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
      credentials: 'omit',
    });
    const latencyMs = Date.now() - started;
    const excerpt = await readExcerpt(res.body);
    if (res.status >= 200 && res.status < 300) {
      return { ok: true, status: res.status, latencyMs, error: null, excerpt };
    }
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, status: res.status, latencyMs, error: 'redirect', excerpt };
    }
    return { ok: false, status: res.status, latencyMs, error: 'http', excerpt };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const name = (err as { name?: string } | null)?.name;
    const timedOut = name === 'TimeoutError' || name === 'AbortError';
    return {
      ok: false,
      status: null,
      latencyMs,
      error: timedOut ? 'timeout' : 'network',
      excerpt: null,
    };
  }
}
