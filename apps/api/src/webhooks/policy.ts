/**
 * Politique de destination d'un webhook — PURE (scripts/test-webhooks.ts
 * l'épingle). Une URL n'est acceptée que si son ORIGINE (schéma://hôte[:port])
 * figure dans la liste de l'hébergeur (WEBHOOK_ALLOWED_ORIGINS).
 *
 * Les deux côtés passent par le MÊME parseur WHATWG (`new URL`) : hôte en
 * minuscules, port par défaut effacé, IPv4 exotiques ramenés en pointés
 * (0x7f.1, 2130706433), IPv6 compressé — aucune différentielle de parseur
 * entre la validation et l'envoi (`fetch` utilise aussi WHATWG). Les
 * redirections ne sont JAMAIS suivies (deliver.ts) : une origine autorisée ne
 * peut pas faire bondir l'appel ailleurs.
 */

import { WEBHOOK_URL_MAX_LENGTH } from '@table-sync/shared';

/** Raison d'un refus — l'API la traduit en message (routes/webhooks.ts). */
export type UrlRejection = 'invalid' | 'too_long' | 'scheme' | 'userinfo' | 'fragment' | 'host';

export interface UrlCheck {
  ok: boolean;
  /** Origine normalisée quand l'URL est acceptée. */
  origin?: string;
  reason?: UrlRejection;
}

/**
 * Une entrée de la liste serveur : une ORIGINE `http(s)://hôte[:port]`, rien
 * de plus — ni chemin, ni requête, ni fragment, ni identifiant. L'hébergeur
 * nomme l'hôte, le MD choisit le chemin de son webhook. Rend l'origine
 * normalisée, null si l'entrée est mal formée (ignorée au boot avec un avertissement).
 */
export function parseOrigin(entry: string): string | null {
  let u: URL;
  try {
    u = new URL(entry);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  if (u.pathname !== '/' || u.search || u.hash) return null;
  return u.origin;
}

/** La liste serveur, en origines normalisées — les entrées invalides sont rendues pour le boot. */
export function parseAllowedOrigins(raw: string): { origins: Set<string>; rejected: string[] } {
  const origins = new Set<string>();
  const rejected: string[] = [];
  for (const piece of raw.split(',')) {
    const entry = piece.trim();
    if (entry === '') continue;
    const origin = parseOrigin(entry);
    if (origin === null) rejected.push(entry);
    else origins.add(origin);
  }
  return { origins, rejected };
}

/** Une URL de webhook proposée par un MD, contre la liste serveur. */
export function checkWebhookUrl(raw: string, allowed: ReadonlySet<string>): UrlCheck {
  if (typeof raw !== 'string' || raw.length === 0) return { ok: false, reason: 'invalid' };
  if (raw.length > WEBHOOK_URL_MAX_LENGTH) return { ok: false, reason: 'too_long' };
  // Espaces, tabulations, retours : `new URL` les tairait, la base les
  // garderait — on refuse plutôt que de stocker une autre URL que celle lue.
  if (/\s/.test(raw)) return { ok: false, reason: 'invalid' };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'scheme' };
  if (u.username || u.password) return { ok: false, reason: 'userinfo' };
  if (u.hash) return { ok: false, reason: 'fragment' };
  if (!allowed.has(u.origin)) return { ok: false, reason: 'host' };
  return { ok: true, origin: u.origin };
}
