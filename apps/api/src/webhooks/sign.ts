/**
 * Signature des livraisons — PURE. Chaque POST porte :
 *   X-TableSync-Event      la clé de l'événement
 *   X-TableSync-Delivery   l'UUID de la livraison (dédoublonnage)
 *   X-TableSync-Timestamp  secondes Unix
 *   X-TableSync-Signature  « sha256=<hex> » = HMAC-SHA256(clef, "<timestamp>.<corps>")
 * Le récepteur qui vérifie recalcule sur les octets EXACTS du corps (recettes
 * dans docs/webhooks.md) et rejette un timestamp trop loin du sien. Le schéma
 * est celui de Stripe — connu, une ligne dans tous les langages.
 */
import { createHmac } from 'node:crypto';

export const EVENT_HEADER = 'X-TableSync-Event';
export const DELIVERY_HEADER = 'X-TableSync-Delivery';
export const TIMESTAMP_HEADER = 'X-TableSync-Timestamp';
export const SIGNATURE_HEADER = 'X-TableSync-Signature';

export const WEBHOOK_USER_AGENT =
  'TableSync-Webhook/1.0 (+https://github.com/WazoAkaRapace/table-sync)';

/** La valeur de l'en-tête de signature pour un corps et un timestamp donnés. */
export function signDelivery(secret: string, timestamp: string, body: string): string {
  const mac = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `sha256=${mac}`;
}

export interface SignedDelivery {
  event: string;
  deliveryId: string;
  timestamp: string;
  secret: string;
  body: string;
}

/** Les en-têtes d'une livraison — toujours les mêmes, le MD n'en règle aucun. */
export function deliveryHeaders(input: SignedDelivery): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'User-Agent': WEBHOOK_USER_AGENT,
    [EVENT_HEADER]: input.event,
    [DELIVERY_HEADER]: input.deliveryId,
    [TIMESTAMP_HEADER]: input.timestamp,
    [SIGNATURE_HEADER]: signDelivery(input.secret, input.timestamp, input.body),
  };
}
