/*
 * Lecture d'un webhook et de ses livraisons — PUR, sans i18n ni navigateur :
 * les composants traduisent ce que ces helpers décident.
 */
import type { WebhookDeliveryView, WebhookError, WebhookView } from '@table-sync/shared';

/** Au-delà de ce nombre d'échecs de suite, la carte le dit en sang. */
const FAILING_AFTER = 3;

export type HookHealth = 'active' | 'failing' | 'paused';

export function healthOf(hook: WebhookView): HookHealth {
  if (!hook.enabled) return 'paused';
  return hook.consecutiveFailures >= FAILING_AFTER ? 'failing' : 'active';
}

/** L'URL sans son schéma — « hôte:port/chemin », ce que le MD reconnaît. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//, '');
}

/** Le dernier envoi qui a une issue — réussi ou non — lu sur la santé du webhook. */
export function lastOutcomeOf(hook: WebhookView): { ok: boolean; at: string } | null {
  const success = hook.lastSuccessAt ? Date.parse(hook.lastSuccessAt) : null;
  const failure = hook.lastFailureAt ? Date.parse(hook.lastFailureAt) : null;
  if (success === null && failure === null) return null;
  if (success !== null && (failure === null || success >= failure)) {
    return { ok: true, at: hook.lastSuccessAt as string };
  }
  return { ok: false, at: hook.lastFailureAt as string };
}

export type Outcome =
  | { kind: 'ok'; status: number; latencyMs: number | null }
  /** `error` null : un échec sans raison connue (la base a refusé le règlement de ses envois). */
  | { kind: 'error'; error: WebhookError | null; status: number | null }
  | { kind: 'expired' }
  | { kind: 'pending' };

/** Ce qu'il faut dire d'une livraison — le composant en fait une phrase. */
export function outcomeOf(delivery: WebhookDeliveryView): Outcome {
  if (delivery.status === 'pending') return { kind: 'pending' };
  if (delivery.status === 'expired') return { kind: 'expired' };
  if (delivery.status === 'sent') {
    return { kind: 'ok', status: delivery.responseStatus ?? 0, latencyMs: delivery.latencyMs };
  }
  return { kind: 'error', error: delivery.error, status: delivery.responseStatus };
}
