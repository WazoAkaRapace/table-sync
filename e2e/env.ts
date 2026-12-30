/**
 * Constantes partagées entre playwright.config.ts (racine) et le setup E2E.
 *
 * Ports fixes mais surchargeables par env (`E2E_API_PORT`, `E2E_WEB_PORT`) :
 * la config Playwright a besoin d'un baseURL statique, on ne peut pas laisser
 * le stack négocier des ports libres comme le fait scripts/generate-screenshots.ts.
 */
export const E2E_API_PORT = Number(process.env.E2E_API_PORT ?? 4740);
export const E2E_WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5175);

export const API_BASE = `http://127.0.0.1:${E2E_API_PORT}`;
export const WEB_BASE = `http://127.0.0.1:${E2E_WEB_PORT}`;

/**
 * Le récepteur de webhooks de `e2e/webhooks.spec.ts` — port FIXE pour la même
 * raison que les deux autres : l'API lit ses destinations autorisées
 * (`WEBHOOK_ALLOWED_ORIGINS`) au démarrage de la stack, avant que la spec
 * existe. La spec écoute sur cette origine, l'API de la stack n'appelle qu'elle.
 */
export const E2E_WEBHOOK_PORT = Number(process.env.E2E_WEBHOOK_PORT ?? 4741);
export const WEBHOOK_ORIGIN = `http://127.0.0.1:${E2E_WEBHOOK_PORT}`;
