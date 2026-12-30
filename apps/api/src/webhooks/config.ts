/**
 * Webhooks de table — configuration serveur, tout-ou-rien comme push/email.
 *
 * WEBHOOK_ALLOWED_ORIGINS liste les destinations que l'API peut appeler, en
 * origines `https://hôte[:port]` séparées par des virgules. Absente ou vide :
 * fonctionnalité ÉTEINTE — les routes répondent enabled:false / 503,
 * l'émetteur rend la main avant la moindre requête. C'est LA porte contre le
 * SSRF : l'API est publiée sur Internet et appelle des URL fournies par un
 * MD — jamais de « tout sauf le privé », ce qui est appelé est ce qui est
 * nommé. Un `http://` ne passe que pour une origine listée explicitement
 * (un pont de lumières sur le LAN n'a pas de certificat).
 *
 * WEBHOOK_TIMEOUT_MS borne chaque tentative (250–15 000, défaut 5 000).
 */
import { parseAllowedOrigins } from './policy.ts';

const parsed = parseAllowedOrigins(process.env.WEBHOOK_ALLOWED_ORIGINS || '');
for (const entry of parsed.rejected) {
  console.warn(
    `[webhooks] WEBHOOK_ALLOWED_ORIGINS : entrée ignorée (« ${entry} ») — attendu : une origine https://hôte[:port]`,
  );
}

/** Origines normalisées que l'API accepte d'appeler. */
export const webhookAllowedOrigins: ReadonlySet<string> = parsed.origins;

export const webhooksEnabled = webhookAllowedOrigins.size > 0;

// État tranché au boot : « est-ce que le conteneur a bien reçu sa liste ? »
// se vérifie d'un « docker compose logs api | grep webhooks ».
console.info(
  webhooksEnabled
    ? `[webhooks] ${webhookAllowedOrigins.size} destination(s) autorisée(s) — webhooks de table actifs`
    : '[webhooks] WEBHOOK_ALLOWED_ORIGINS absent — webhooks de table désactivés',
);

const RAW_TIMEOUT = Number(process.env.WEBHOOK_TIMEOUT_MS);
export const webhookTimeoutMs =
  Number.isFinite(RAW_TIMEOUT) && RAW_TIMEOUT >= 250 && RAW_TIMEOUT <= 15_000 ? RAW_TIMEOUT : 5_000;
