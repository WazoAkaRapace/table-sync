/*
 * Les appels des webhooks de table — la seule porte vers routes/webhooks.ts.
 * Toutes les routes sont GM-only : un joueur prend 403, la page le dit calmement.
 */
import type {
  CreateWebhookPayload,
  PatchWebhookPayload,
  WebhookDeliveryView,
  WebhookTestResult,
  WebhookView,
} from '@table-sync/shared';
import api from '../../api';

export interface PartyWebhooks {
  /** False quand WEBHOOK_ALLOWED_ORIGINS est vide côté serveur. */
  enabled: boolean;
  hooks: WebhookView[];
}

export async function fetchWebhooks(partyId: number): Promise<PartyWebhooks> {
  const res = await api.get<{ enabled: boolean; hooks: WebhookView[] }>(
    `/api/parties/${partyId}/webhooks`,
  );
  return { enabled: res.data.enabled, hooks: res.data.hooks };
}

/** La clef secrète ne paraît qu'ICI (et à la rotation) — jamais dans les lectures. */
export async function createWebhook(
  partyId: number,
  body: CreateWebhookPayload,
): Promise<{ hook: WebhookView; secret: string }> {
  const res = await api.post<{ hook: WebhookView; secret: string }>(
    `/api/parties/${partyId}/webhooks`,
    body,
  );
  return res.data;
}

export async function updateWebhook(
  partyId: number,
  id: number,
  body: PatchWebhookPayload,
): Promise<WebhookView> {
  const res = await api.patch<{ hook: WebhookView }>(
    `/api/parties/${partyId}/webhooks/${id}`,
    body,
  );
  return res.data.hook;
}

export async function deleteWebhook(partyId: number, id: number): Promise<void> {
  await api.delete(`/api/parties/${partyId}/webhooks/${id}`);
}

export async function rotateWebhookSecret(
  partyId: number,
  id: number,
): Promise<{ hook: WebhookView; secret: string }> {
  const res = await api.post<{ hook: WebhookView; secret: string }>(
    `/api/parties/${partyId}/webhooks/${id}/secret`,
  );
  return res.data;
}

export async function testWebhook(partyId: number, id: number): Promise<WebhookTestResult> {
  const res = await api.post<{ result: WebhookTestResult }>(
    `/api/parties/${partyId}/webhooks/${id}/test`,
  );
  return res.data.result;
}

export async function fetchDeliveries(partyId: number, id: number): Promise<WebhookDeliveryView[]> {
  const res = await api.get<{ deliveries: WebhookDeliveryView[] }>(
    `/api/parties/${partyId}/webhooks/${id}/deliveries`,
  );
  return res.data.deliveries;
}

/** Le message d'une API en échec, ou le repli de l'appelant. */
export function apiError(err: unknown, fallback: string): string {
  const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
  return typeof message === 'string' && message.length > 0 ? message : fallback;
}
