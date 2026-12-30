/**
 * Webhooks de table — contrat partagé entre l'API (émetteur, routes GM) et le
 * web (page de configuration). docs/webhooks.md fait foi.
 *
 * Un webhook est une destination URL que le MD d'un groupe configure ; l'API
 * lui POSTe une enveloppe JSON signée à chaque événement auquel il est
 * abonné — d'abord le combat, pour piloter dehors de l'app des lumières, du
 * son, des scènes (Home Assistant, passerelle DMX…).
 *
 * Le catalogue ci-dessous est la SEULE liste des événements abonnable. Une
 * nouvelle clé = une entrée ici + UN appel `notifyCombatWebhook` côté API +
 * son libellé `webhooks.events.<clé>` dans fr.json ET en.json — la clé est
 * composée au runtime, le ratchet i18n ne la voit pas, scripts/test-webhooks.ts
 * l'épingle. L'ORDRE est celui de la liste dans l'interface.
 */

/** Événements de combat auxquels un webhook peut s'abonner. */
export const COMBAT_WEBHOOK_EVENTS = [
  'combat.started',
  'combat.ended',
  'combat.reopened',
  'combat.turn.started',
  'combat.round.started',
  'combat.initiative.requested',
  'combat.hp.changed',
  'combat.downed',
] as const;

export type CombatWebhookEvent = (typeof COMBAT_WEBHOOK_EVENTS)[number];

/**
 * Livraison du bouton « Tester » — jamais abonnable : elle passe quelle que
 * soit la sélection du webhook, même en pause.
 */
export const WEBHOOK_TEST_EVENT = 'webhook.test';

export type WebhookEventKey = CombatWebhookEvent | typeof WEBHOOK_TEST_EVENT;

export function isCombatWebhookEvent(value: unknown): value is CombatWebhookEvent {
  return typeof value === 'string' && (COMBAT_WEBHOOK_EVENTS as readonly string[]).includes(value);
}

/** Plafond de webhooks par groupe — un effet de table n'en demande pas plus. */
export const WEBHOOK_MAX_PER_PARTY = 5;
export const WEBHOOK_NAME_MAX_LENGTH = 60;
export const WEBHOOK_URL_MAX_LENGTH = 2048;

/**
 * Un combattant vu d'un webhook : l'identité suffit aux effets (couleur par
 * camp, nom à afficher). Un monstre au nom masqué part sous
 * HIDDEN_COMBATANT_NAME avec `hidden: true` — la même rédaction que la vue
 * joueur ; le vrai nom ne quitte pas le serveur.
 */
export interface WebhookCombatant {
  id: number;
  type: 'player' | 'monster';
  side: 'ally' | 'enemy';
  name: string;
  hidden: boolean;
  /** Le personnage pour un PJ, null sinon. */
  characterId: number | null;
}

export interface WebhookHp {
  previous: number;
  current: number;
  max: number;
  /** `current - previous` : négatif pour des dégâts, positif pour des soins. */
  delta: number;
}

/** Enveloppe POSTée à chaque livraison — `data` dépend de l'événement. */
export interface WebhookEnvelope<T = unknown> {
  /** UUID de la livraison : dédoublonneur côté récepteur. */
  id: string;
  event: WebhookEventKey;
  /** ISO 8601 UTC. */
  createdAt: string;
  party: { id: number; name: string };
  /** Null hors combat (livraison de test). */
  encounter: { id: number; name: string } | null;
  round: number | null;
  data: T;
}

/**
 * Échec d'une livraison. Un échec HTTP porte `http` et son statut à côté ;
 * `timeout` (délai dépassé), `network` (hote injoignable, connexion refusée,
 * TLS), `redirect` (une redirection n'est JAMAIS suivie), `revoked` (l'hôte a
 * retiré cette origine de sa liste : elle n'est plus jamais appelée).
 */
export const WEBHOOK_ERRORS = ['timeout', 'network', 'redirect', 'http', 'revoked'] as const;

export type WebhookError = (typeof WEBHOOK_ERRORS)[number];

export type WebhookDeliveryStatus = 'pending' | 'sent' | 'failed' | 'expired';

/** Un webhook tel que servi au MD — JAMAIS la clef secrète (indice seul). */
export interface WebhookView {
  id: number;
  name: string;
  url: string;
  events: CombatWebhookEvent[];
  enabled: boolean;
  /** Les quatre derniers caractères de la clef — reconnaître une clef règlée. */
  secretHint: string;
  consecutiveFailures: number;
  lastError: WebhookError | null;
  /** Dernier statut HTTP reçu, quelle que soit l'issue. */
  lastStatus: number | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryView {
  id: string;
  event: WebhookEventKey;
  status: WebhookDeliveryStatus;
  attempts: number;
  createdAt: string;
  finishedAt: string | null;
  responseStatus: number | null;
  latencyMs: number | null;
  error: WebhookError | null;
  /** Extrait du corps de la réponse (≤ 256 caractères) — diagnostic seul. */
  responseExcerpt: string | null;
}

export interface WebhookTestResult {
  ok: boolean;
  status: number | null;
  latencyMs: number | null;
  error: WebhookError | null;
}

// ---------- Corps de requête ----------

/** POST /api/parties/:partyId/webhooks */
export interface CreateWebhookPayload {
  name: string;
  url: string;
  events: CombatWebhookEvent[];
}

/** PATCH /api/parties/:partyId/webhooks/:id */
export interface PatchWebhookPayload {
  name?: string;
  url?: string;
  events?: CombatWebhookEvent[];
  enabled?: boolean;
}
