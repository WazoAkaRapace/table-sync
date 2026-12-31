/*
 * Lecture d'un webhook et de ses livraisons — PUR, sans i18n ni navigateur :
 * les composants traduisent ce que ces helpers décident.
 */
import type {
  CombatWebhookEvent,
  WebhookDeliveryView,
  WebhookError,
  WebhookView,
} from '@table-sync/shared';

/** Au-delà de ce nombre d'échecs de suite, la santé le crie (pastille rouge). */
const FAILING_AFTER = 3;

/**
 * Les moments du combat, dans l'ordre où ils arrivent — la feuille de réglage
 * range les événements par là, jamais par clé (« terminé » avant « tour » ne
 * se lit pas). Chaque clé du catalogue a son moment : `npm run test-webhooks`
 * refuse un moment qui en perd une.
 */
export const EVENT_MOMENTS: ReadonlyArray<{ key: string; events: readonly CombatWebhookEvent[] }> =
  [
    { key: 'ouverture', events: ['combat.started', 'combat.initiative.requested'] },
    { key: 'tour', events: ['combat.turn.started', 'combat.round.started'] },
    { key: 'coups', events: ['combat.hp.changed', 'combat.downed'] },
    { key: 'fermeture', events: ['combat.ended', 'combat.reopened'] },
  ];

/** La place d'un événement dans l'ordre des moments — l'API range une sélection par clé, l'écran par moment. */
const MOMENT_RANK = new Map<string, number>(
  EVENT_MOMENTS.flatMap((moment) => [...moment.events]).map((key, index) => [key, index]),
);

/** Les événements d'un webhook, dans l'ordre où ils arrivent au combat (le même ordre que la feuille de réglage). */
export function byMoment(events: readonly CombatWebhookEvent[]): CombatWebhookEvent[] {
  return [...events].sort((a, b) => (MOMENT_RANK.get(a) ?? 0) - (MOMENT_RANK.get(b) ?? 0));
}

/**
 * L'état d'une destination — ce que sa ligne dit au repos. Une destination
 * saine se lit en encre, sans pastille ; la couleur n'entre qu'avec un état
 * qui demande le MD.
 */
export type LineState = 'healthy' | 'untested' | 'paused' | 'failing' | 'revoked';

/** Un état qui demande le MD : sa ligne s'ouvre TOUTE SEULE, son remède en tête. */
export function wantsAttention(state: LineState): boolean {
  return state === 'untested' || state === 'failing' || state === 'revoked';
}

export function lineStateOf(hook: WebhookView): LineState {
  // La pause est un choix du MD : elle couvre l'historique, on ne le lui rejoue pas.
  if (!hook.enabled) return 'paused';
  const outcome = lastOutcomeOf(hook);
  if (outcome === null) return 'untested';
  if (outcome.ok) return 'healthy';
  return hook.lastError === 'revoked' ? 'revoked' : 'failing';
}

/** True quand les échecs de suite ont dépassé le seuil : la pastille le dit. */
export function failingLoudly(hook: WebhookView): boolean {
  return hook.consecutiveFailures >= FAILING_AFTER;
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
