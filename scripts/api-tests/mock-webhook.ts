/**
 * Récepteur de webhooks en processus pour `npm run test-api` — la destination
 * que l'API est autorisée à appeler (WEBHOOK_ALLOWED_ORIGINS = son origine).
 *
 * Chaque chemin est un COMPORTEMENT : `/ok` répond 200 ; `/flaky` répond 500
 * une fois puis 200 (la relance) ; `/redirect` répond 302 vers `/target` (qui
 * ne doit JAMAIS être touché : les redirections ne se suivent pas) ; `/hang`
 * ne répond jamais (délai dépassé) ; `/slow` répond au bout de 2 s (délai
 * dépassé aussi, mais après une connexion réussie) ; `/teapot` répond 418
 * (erreur de configuration, jamais relancée) ; `/target` répond 200 et compte
 * ses touches. Tout le reste : 404.
 *
 * `state.requests` garde chaque requête AVEC ses octets exacts — les tests
 * revérifient la signature HMAC pour de vrai (clef connue d'eux seuls).
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';

export interface MockWebhookRequest {
  /** Chemin seul, sans la requête. */
  path: string;
  method: string;
  /** En-têtes en minuscules. */
  headers: Record<string, string>;
  /** Les octets EXACTS du corps, en utf8. */
  raw: string;
  /** Le corps parsé, null s'il n'est pas du JSON. */
  body: any;
  receivedAt: number;
}

export interface MockWebhookState {
  requests: MockWebhookRequest[];
  /** Touches par chemin, comportement compris (`/target` compris). */
  hits: Record<string, number>;
  reset: () => void;
}

export interface MockWebhookHandle {
  /** L'origine à passer à WEBHOOK_ALLOWED_ORIGINS (`http://127.0.0.1:PORT`). */
  origin: string;
  state: MockWebhookState;
  stop: () => Promise<void>;
}

const SLOW_MS = 2_000;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolveBody(''));
  });
}

export async function startMockWebhook(): Promise<MockWebhookHandle> {
  const requests: MockWebhookRequest[] = [];
  const hits: Record<string, number> = {};
  let flakyFailures = 1;
  const sockets = new Set<Socket>();

  const server: Server = createServer(async (req, res) => {
    const raw = await readBody(req);
    const url = new URL(req.url ?? '/', 'http://mock');
    const path = url.pathname;
    hits[path] = (hits[path] ?? 0) + 1;
    let body: any = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = null;
    }
    requests.push({
      path,
      method: req.method ?? '',
      headers: Object.fromEntries(
        Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : (v ?? '')]),
      ),
      raw,
      body,
      receivedAt: Date.now(),
    });

    const send = (status: number, payload: string, extra: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...extra });
      res.end(payload);
    };

    switch (path) {
      case '/ok':
      case '/all':
      case '/paused':
      case '/log':
        return send(200, '{"ok":true}');
      case '/flaky':
        if (flakyFailures > 0) {
          flakyFailures--;
          return send(500, '{"error":"pas de chance"}');
        }
        return send(200, '{"ok":true}');
      case '/redirect':
        return send(302, '', { location: '/target' });
      case '/target':
        return send(200, '{"ok":true}');
      case '/hang':
        // Ne répond jamais — le client coupe au délai ; la prise est fermée au stop.
        return;
      case '/slow': {
        const timer = setTimeout(() => send(200, '{"ok":true,"late":true}'), SLOW_MS);
        timer.unref?.();
        return;
      }
      case '/teapot':
        return send(418, '{"error":"je suis une théière"}');
      default:
        return send(404, '{"error":"pas de route"}');
    }
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });

  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const port = (server.address() as AddressInfo).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    state: {
      requests,
      hits,
      reset: () => {
        requests.length = 0;
        for (const key of Object.keys(hits)) delete hits[key];
        flakyFailures = 1;
      },
    },
    stop: () =>
      new Promise<void>((resolveStop) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolveStop());
        setTimeout(resolveStop, 1000).unref?.();
      }),
  };
}
