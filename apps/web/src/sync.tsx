import type { User } from '@table-sync/shared';
import { useQueryClient } from '@tanstack/react-query';
import type React from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './auth';
import { fetchAccessToken, getAccessToken } from './api';

// ---------- Types ----------

export interface SyncEvent {
  type:
    | 'inventory:change'
    | 'character:change'
    | 'party:change'
    | 'combat:change'
    | 'campaign:change'
    | 'gma:change'
    | 'message:new';
  partyId: number;
  characterId?: number;
  toCharacterId?: number;
  /** Rencontré concerné (combat:change) — absent = changement à l'échelle du
   *  groupe (miroirs sheet→tracker). Permet aux combats parallèles de ne pas
   *  rafraîchir le détail d'une autre rencontre. */
  encounterId?: number;
  action?: string;
  itemName?: string;
  actorUserId?: number;
  /** message:new — user-targeted delivery (the recipient); never a party fan-out. */
  targetUserId?: number;
  /** message:new — did the sender write as the GM? Picks the banner's target page. */
  messageFromGM?: boolean;
  /** message:new — display names, so the receiving banner renders without a fetch. */
  messageCharacterName?: string;
  messageSenderName?: string;
  /** Concentration save required — only relevant to the character's owner. */
  concentration?: {
    characterId: number;
    characterName: string;
    damage: number;
    dc: number;
    ownerId?: number;
  };
}

type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';

// ---------- Heartbeat (sonde de vie applicative) ----------
// Le canal est unidirectionnel côté page (le client n'émet jamais après la
// poignée de main) : une coupure silencieuse — Wi-Fi tombé sans FIN, radio
// suspendue par l'OS, reprise d'une PWA iOS — laisse le socket « OPEN »
// pendant de longues minutes et la fiche cesse de suivre sans le dire. Le
// serveur annonce `heartbeat:true` dans son accusé 'connected' et répond
// {type:'pong'} aux {type:'ping'} (ping protocole en parallèle, invisible au
// JS). Sonde TOLÉRANTE au lien lent : seulement si le serveur la comprend,
// seulement quand le canal est calme, jamais en arrière-plan, et il faut 2
// manques consécutifs → fermeture forcée → le chemin de reconnexion (backoff
// + resync globale par invalidation) enchaîne tout seul.
const HEARTBEAT_CHECK_MS = 20_000; // cadence du contrôleur
const HEARTBEAT_IDLE_MS = 45_000; // silence requis avant de sonder
const HEARTBEAT_PONG_MS = 12_000; // fenêtre de réponse (latence haute)
const HEARTBEAT_MAX_MISSES = 2;

interface SyncState {
  status: ConnectionStatus;
  /** Horodatage (ms epoch) de la prochaine tentative de reconnexion planifiée,
   *  null quand rien n'est planifié (connecté, en connexion, ou hors session).
   *  L'indicateur d'en-tête affiche le délai restant pendant « Hors ligne ». */
  retryAt: number | null;
  /** Register a handler for sync events. Returns an unsubscribe function. */
  subscribe: (handler: (event: SyncEvent) => void) => () => void;
  /** Track local mutations for same-tab dedup. Call right before/after a mutation. */
  markLocalMutation: () => void;
}

const SyncContext = createContext<SyncState>({
  status: 'disconnected',
  retryAt: null,
  subscribe: () => () => {},
  markLocalMutation: () => {},
});

// ---------- Helpers ----------

function buildWsUrl(): string {
  const apiBase = import.meta.env.VITE_API_URL || '';
  if (apiBase) {
    // Explicit API URL (e.g. Docker or production)
    const httpUrl = apiBase.replace(/^http/, 'ws');
    return `${httpUrl}/ws`;
  }
  // Dev: same origin (Vite proxy handles /ws)
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

// ---------- Provider ----------

/**
 * Expiration d'un JWT (payload `exp`, en secondes) → millisecondes, ou null
 * si illisible. Lire l'expiration côté client est gratuit : on ne rafraîchit
 * la session avant de (re)connecter le WS QUE si le jeton est réellement
 * expiré — rafraîchir à chaque reconnexion ferait tourner le refresh token
 * pour rien et ouvrirait la course multi-onglets (deux rotations simultanées
 * du même jeton = family kill côté serveur).
 */
function jwtExpiresAtMs(token: string): number | null {
  try {
    const payload = JSON.parse(
      atob(token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/') ?? ''),
    );
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function SyncProvider({ user, children }: { user: User | null; children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const statusRef = useRef<ConnectionStatus>('disconnected');
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectDelay = useRef(1000);
  const handlersRef = useRef<Set<(event: SyncEvent) => void>>(new Set());

  // Prochaine tentative planifiée (ms epoch) — publié aux consommateurs pour
  // l'affichage du délai restant. L'écriture d'état est conditionnée : un
  // timer par seconde de reconnect n'existe pas ici, seuls les TRANSFERTS
  // (planification, reprise, connexion) re-rendent.
  const [retryAt, setRetryAtState] = useState<number | null>(null);
  const retryAtRef = useRef<number | null>(null);

  const setRetryAt = useCallback((at: number | null) => {
    if (retryAtRef.current === at) return;
    retryAtRef.current = at;
    setRetryAtState(at);
  }, []);

  // Heartbeat : dernière trame entrante vue par le JS (événements, 'pong',
  // 'connected' — les pings protocole du serveur sont invisibles à la page),
  // état de la sonde en vol, et drapeau « le serveur répond aux sondes ».
  const lastInboundAt = useRef(0);
  const heartbeatMisses = useRef(0);
  const pongDeadline = useRef<number | null>(null);
  const serverHeartbeat = useRef(false);

  // Dernier jeton mémoire REFUSÉ par le serveur WS (close 4001) : la mémoire
  // reste en place (elle sert d'en-tête HTTP), mais la prochaine reconnexion
  // DOIT échanger un jeton neuf au lieu de re-présenter le refusé.
  const wsTokenRejected = useRef(false);

  // Debounce: coalesce rapid sync events into a bounded number of handler
  // dispatches. Events of the same kind (type + character + party) collapse
  // to the latest, but DIFFERENT kinds are all preserved — e.g. an HP edit
  // emits both character:change (sheet refresh) and combat:change (tracker
  // refresh), and dropping either would leave one view stale.
  const pendingEvents = useRef<SyncEvent[]>([]);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const updateStatus = useCallback((next: ConnectionStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  // Dernier `connectWithUsableToken` rendu — `connect` (mémoïsé) y référence
  // le chemin de reconnexion sans cercle de dépendances (le helper dépend
  // de `connect`, qui le référence à son tour).
  const reconnectRef = useRef<() => void>(() => {});

  const dispatchToHandlers = useCallback((event: SyncEvent) => {
    for (const handler of handlersRef.current) {
      try {
        handler(event);
      } catch {}
    }
  }, []);

  const connect = useCallback(
    (token: string) => {
      // Clean up existing connection
      if (wsRef.current) {
        wsRef.current.onclose = null; // prevent reconnect trigger
        wsRef.current.close();
        wsRef.current = null;
      }

      updateStatus('connecting');
      // Une tentative est EN COURS : plus de reprise planifiée à afficher.
      setRetryAt(null);
      // L'accusé 'connected' de CE socket dira si le serveur répond aux
      // sondes ; d'ici là, on ne sonde pas (vieux serveur = comportement d'avant).
      serverHeartbeat.current = false;
      pongDeadline.current = null;
      heartbeatMisses.current = 0;
      const url = buildWsUrl();
      // Auth via subprotocol header keeps the JWT out of URLs and proxy logs.
      const ws = new WebSocket(url, [token]);
      wsRef.current = ws;
      // GARDE ANTI-SOCKET-PÉRIMÉ : chaque handler vérifie qu'il est TOUJOURS
      // le socket courant avant d'agir. StrictMode (montage/démontage/remontage)
      // et la reconnexion backoff peuvent laisser un premier socket vivant dont
      // les closures capturent un état périmé (handlers vidés par le cleanup) :
      // il recevrait les événements AVANT le socket neuf et les avalerait en
      // silence (leçon e2e messages.spec : message:new reçu, bannière jamais
      // rendue). Toute émission d'un socket remplacé est ignorée ; le balayage
      // serveur (heartbeat) finit de tuer l'orphelin.
      const isCurrent = () => wsRef.current === ws;

      ws.onopen = () => {
        if (!isCurrent()) {
          try {
            ws.close();
          } catch {}
          return;
        }
        updateStatus('connected');
        reconnectDelay.current = 1000; // reset backoff
        lastInboundAt.current = Date.now();
        // Le jeton présenté est ACCEPTÉ : le drapeau de rejet (4001) ne
        // s'applique plus — les reconnexions suivantes pourront reprendre
        // la mémoire sans échange systématique.
        wsTokenRejected.current = false;
      };

      ws.onmessage = (e) => {
        try {
          const parsed = JSON.parse(e.data);
          lastInboundAt.current = Date.now();
          // Réponse de la sonde : le lien est vivant dans les deux sens.
          if (parsed?.type === 'pong') {
            heartbeatMisses.current = 0;
            pongDeadline.current = null;
            return;
          }
          // L'accusé de connexion annonce si le serveur répondra aux sondes.
          if (parsed?.type === 'connected') {
            serverHeartbeat.current = parsed.heartbeat === true;
          }
          const event = parsed as SyncEvent;
          // Concentration alerts are one-shot and must not be coalesced away
          // by the debounce below (a follow-up character:change would replace
          // them before the timer fires).
          if (event.concentration) {
            dispatchToHandlers(event);
            return;
          }
          // Collapse same-kind events; keep different kinds side by side
          const last = pendingEvents.current[pendingEvents.current.length - 1];
          const sameKind =
            last &&
            last.type === event.type &&
            last.characterId === event.characterId &&
            last.toCharacterId === event.toCharacterId &&
            last.partyId === event.partyId;
          if (sameKind) {
            pendingEvents.current[pendingEvents.current.length - 1] = event;
          } else {
            pendingEvents.current.push(event);
          }
          if (debounceTimer.current) return; // already scheduled, will pick up latest
          debounceTimer.current = setTimeout(() => {
            debounceTimer.current = null;
            const events = pendingEvents.current;
            pendingEvents.current = [];
            for (const ev of events) dispatchToHandlers(ev);
          }, 300);
        } catch {}
      };

      ws.onclose = (event: CloseEvent) => {
        if (!isCurrent()) return; // remplacé avant fermeture : sa mort ne déclenche rien
        // REFUS SERVEUR du jeton (poignée de main WS, ws.ts close(4001)) : le
        // JWT mémoire a l'air vivant localement (son `exp` n'est pas passé)
        // mais le serveur vient de le refuser — signature invalidée, secret
        // tourné, horloge décalée. Si la boucle le re-présente tel quel,
        // elle le re-présentera indéfiniment : « Synchronisé » ne revient
        // jamais, même à la déconnexion/reconnexion manuelle (seul un reload
        // vidait la mémoire — rapport tablette 2026-10). On marque le jeton
        // REJETÉ : la reconnexion suivante force l'échange GET /api/auth/token
        // (le jeton neuf est servi sur preuve du cookie), qui cascade dans
        // l'intercepteur 401 → refresh → nouveaux cookies si la session a
        // aussi vieilli, ou purge → /login si elle est morte pour de bon.
        // NB : on NE VIDE PAS la mémoire — ce JWT sert aussi d'en-tête HTTP,
        // où le serveur retombe seul sur le cookie s'il est périmé. Vider
        // ferait partir les requêtes de la page sans en-tête par simple
        // coïncidence temporelle avec le rejet WS (leçon CI : le test
        // password-reset perds son Authorization en course avec le 4001).
        if (event.code === 4001) {
          wsTokenRejected.current = true;
        }
        updateStatus('disconnected');
        wsRef.current = null;
        // Auto-reconnect with exponential backoff (1s → 2s → 4s → ... → 10s max)
        // + JITTER (×0,5–1,5) : après un restart serveur, toute la table ne
        // doit pas frapper la poignée de main WS dans la même seconde.
        if (reconnectDelay.current < 10000) {
          reconnectDelay.current = Math.min(reconnectDelay.current * 2, 10000);
        }
        const delay = reconnectDelay.current * (0.5 + Math.random());
        setRetryAt(Date.now() + delay);
        reconnectTimeout.current = setTimeout(() => {
          reconnectRef.current();
        }, delay);
      };

      ws.onerror = () => {
        // onclose will handle reconnect
      };
    },
    [dispatchToHandlers, updateStatus, setRetryAt],
  );

  // (Re)connexion avec un jeton UTILISABLE : la poignée de main WS exige un
  // JWT lisible (sous-protocole) que le cookie HttpOnly ne peut pas fournir —
  // la mémoire d'abord, et si elle est vide/périmée-proche (boot, onglet
  // ouvert > 24 h), l'échange GET /api/auth/token qui ne fait AUCUNE rotation
  // du refresh token (récupérer un cookie valide n'est pas un renouvellement
  // — rafraîchir à chaque reconnexion ouvrirait la course multi-onglets).
  // Échec d'échange : réseau coupé ou session morte (l'intercepteur 401 a
  // déjà purgé/redirecté dans ce dernier cas) — l'appelant (effet `user`)
  // planifie la reprise.

  const connectWithUsableToken = useCallback(async (): Promise<boolean> => {
    let token = getAccessToken();
    const exp = token ? jwtExpiresAtMs(token) : null;
    // Jeton refusé par le serveur WS (4001) : on ne le re-présente PAS —
    // échange forcé, même si son `exp` local paraît bon (le serveur a voté).
    if (!token || wsTokenRejected.current || (exp !== null && exp <= Date.now() + 30_000)) {
      const fresh = await fetchAccessToken(true);
      if (!fresh) return false;
      token = fresh;
    }
    connect(token);
    return true;
  }, [connect]);
  // Variante SYNCHRONE pour le premier montage : si le JWT mémoire est
  // utilisABLE (login dans CET onglet), on connecte sans le moindre await —
  // StrictMode (montage, cleanup, remontage) garde alors son invariant
  // d'origine : le cleanup ferme le socket AVANT que le remontage n'ouvre le
  // suivant, jamais deux sockets vivants. Seul le boot cookie (pas de JWT en
  // mémoire) passe par l'échange async.
  const connectSyncIfUsable = useCallback((): boolean => {
    const token = getAccessToken();
    const exp = token ? jwtExpiresAtMs(token) : null;
    if (!token || (exp !== null && exp <= Date.now() + 30_000)) return false;
    connect(token);
    return true;
  }, [connect]);
  reconnectRef.current = () => void connectWithUsableToken();

  // ---------- Heartbeat : sonde + fermeture forcée ----------
  // Lien mort détecté : on détache les handlers AVANT close() — sur un chemin
  // réellement mort, la poignée de main de fermeture n'est jamais acquittée
  // et le navigateur ne rend la main qu'à son propre timeout. On déclenche
  // donc nous-mêmes la reconnexion (same shape que le onclose naturel) ;
  // backoff remis à la base : c'est un échec DÉTECTÉ, pas subi.
  const forceHeartbeatClose = useCallback(() => {
    heartbeatMisses.current = 0;
    pongDeadline.current = null;
    const ws = wsRef.current;
    if (ws) {
      ws.onclose = null;
      ws.onerror = null;
      ws.onmessage = null;
      try {
        ws.close();
      } catch {
        /* déjà morte */
      }
      wsRef.current = null;
    }
    updateStatus('disconnected');
    reconnectDelay.current = 1000;
    const delay = 1000 * (0.5 + Math.random());
    setRetryAt(Date.now() + delay);
    reconnectTimeout.current = setTimeout(() => {
      reconnectRef.current();
    }, delay);
  }, [updateStatus, setRetryAt]);

  const sendProbe = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify({ type: 'ping' }));
      pongDeadline.current = Date.now() + HEARTBEAT_PONG_MS;
    } catch {
      // Émettre sur un socket mourante throw : ça compte comme un manque
      // immédiat — sinon la boucle sonderait à l'infini sans jamais trancher.
      heartbeatMisses.current++;
      if (heartbeatMisses.current >= HEARTBEAT_MAX_MISSES) forceHeartbeatClose();
    }
  }, [forceHeartbeatClose]);

  // Contrôleur : cadencé, il ne sonde que serveur compatible + onglet
  // visible + canal calme (ou en rattrapage juste après un manqué — le
  // silence n'est pas rafraîchi sans pong, la porte reste ouverte).
  useEffect(() => {
    const id = setInterval(() => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !serverHeartbeat.current) return;
      if (document.visibilityState !== 'visible') return; // l'arrière-plan ne sonde pas
      const now = Date.now();
      if (pongDeadline.current !== null) {
        if (now < pongDeadline.current) return; // une sonde est en vol
        pongDeadline.current = null; // manquée
        heartbeatMisses.current++;
        if (heartbeatMisses.current >= HEARTBEAT_MAX_MISSES) {
          forceHeartbeatClose();
          return;
        }
      }
      if (now - lastInboundAt.current >= HEARTBEAT_IDLE_MS) sendProbe();
    }, HEARTBEAT_CHECK_MS);
    return () => clearInterval(id);
  }, [sendProbe, forceHeartbeatClose]);

  // Resynchronisation à la (re)connexion : les événements WS tombés pendant
  // le trou sont perdus (pas de replay par design) — les requêtes ACTIVES se
  // réactualisent, chaque surface rattrape l'état manqué. CombatWidget le
  // faisait seul ; la fiche, le tracker et les messages en bénéficient aussi.
  const prevStatus = useRef<ConnectionStatus>('disconnected');
  useEffect(() => {
    if (prevStatus.current !== 'connected' && status === 'connected') {
      queryClient.invalidateQueries();
    }
    prevStatus.current = status;
  }, [status, queryClient]);

  // Reprise de premier plan : si le socket est tombé pendant l'arrière-plan
  // (l'OS coupe souvent les timers/sockets), on NE SUBIT PAS le backoff en
  // cours — reconnexion immédiate. La resync ci-dessus rattrape les manqués.
  // Socket encore « connecté » mais muet depuis la sieste : sonde immédiate
  // (reprise iOS/PWA — le demi-ouvert se démasque en une fenêtre de pong au
  // lieu d'attendre le contrôleur au ralenti).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (statusRef.current !== 'connected') {
        if (reconnectTimeout.current) {
          clearTimeout(reconnectTimeout.current);
          reconnectTimeout.current = null;
        }
        reconnectDelay.current = 1000;
        // Reprise immédiate au premier plan : la reprise planifiée s'efface
        // (reconnectRef → connect() publiera l'état suivant).
        setRetryAt(null);
        if (user) reconnectRef.current();
      } else if (
        serverHeartbeat.current &&
        wsRef.current?.readyState === WebSocket.OPEN &&
        Date.now() - lastInboundAt.current > HEARTBEAT_IDLE_MS
      ) {
        sendProbe();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [user, sendProbe, setRetryAt]);

  // Connect on login, disconnect on logout. Le montage passe aussi par le
  // helper : une session bootée avec un cookie ts_access valide échange
  // DIRECTEMENT contre le JWT mémoire (aucune rotation) ; un boot sans
  // réseau n'obtient rien à l'échange — on planifie alors la reprise par
  // backoff (le retour du réseau reprend ici : connexion + resync globale),
  // sauf session morte (cache user purgé par l'intercepteur, rien à reprendre).
  useEffect(() => {
    if (user) {
      // Chemin synchrone d'abord (login récent dans cet onglet) ; le boot
      // cookie seul tombe sur l'async (échange /api/auth/token).
      const connectedNow = connectSyncIfUsable();
      if (connectedNow) return;
      void connectWithUsableToken().then((connected) => {
        if (connected || !localStorage.getItem('dnd-inv-user')) return;
        if (reconnectDelay.current < 10000) {
          reconnectDelay.current = Math.min(reconnectDelay.current * 2, 10000);
        }
        const delay = reconnectDelay.current * (0.5 + Math.random());
        setRetryAt(Date.now() + delay);
        reconnectTimeout.current = setTimeout(() => {
          reconnectRef.current();
        }, delay);
      });
    } else {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      updateStatus('disconnected');
      setRetryAt(null);
    }

    return () => {
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
      // Le handle DOIT retomber à null : `onmessage` ne reprogramme le
      // debounce que s'il est nul. Un handle vidé mais non remis à zéro
      // avalait en silence TOUT événement suivant, jusqu'au rechargement —
      // atteint quand l'objet `user` est remplacé au boot (cache → /me) moins
      // de 300 ms après l'accusé `connected` du premier socket.
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
      setRetryAt(null);
    };
  }, [user, connectSyncIfUsable, connectWithUsableToken, updateStatus, setRetryAt]);

  const subscribe = useCallback((handler: (event: SyncEvent) => void) => {
    handlersRef.current.add(handler);
    return () => {
      handlersRef.current.delete(handler);
    };
  }, []);

  // markLocalMutation is kept for backward compatibility but is now a no-op.
  // Echo suppression is handled server-side (ws.ts skips the actor).
  const markLocalMutation = useCallback(() => {}, []);

  // Valeur mémoïsée : un objet inline recréait l'identité à chaque render du
  // provider — chaque flap de connexion re-renderait TOUS les consommateurs
  // (SyncopeIndicator, CombatWidget, fiche, tracker…).
  const contextValue = useMemo(
    () => ({ status, retryAt, subscribe, markLocalMutation }),
    [status, retryAt, subscribe, markLocalMutation],
  );

  return <SyncContext.Provider value={contextValue}>{children}</SyncContext.Provider>;
}

export function useSync() {
  return useContext(SyncContext);
}

/**
 * Anti-double « propre écho ». `character:change` est ÉCHO-EXEMPT côté serveur
 * (le MD roule sur plusieurs écrans : l'événement DOIT atteindre ses autres
 * onglets), donc chaque mutation locale nous REVIENT par WS — et l'onglet
 * agissant, qui vient déjà de se rafraîchir, re-téléchargeait ses données
 * une seconde fois (l'écho passe le debounce de 300 ms APRÈS la fin du
 * premier refetch, jamais fusionné).
 *
 * `stamp()` s'appelle au moment de la mutation locale ; `isOwnEcho(event)`
 * distingue NOTRE écho (mutation < 2 s) de celui des autres écrans du même
 * utilisateur — eux n'ont pas tamponné et suivent toujours (contrat
 * multi-écrans). Un écho hors fenêtre (liaison très lente) re-valide :
 * idempotent, jamais perdu.
 */
export function useOwnEchoGuard() {
  const { user } = useAuth();
  const lastAt = useRef(0);
  return useMemo(
    () => ({
      stamp: () => {
        lastAt.current = Date.now();
      },
      isOwnEcho: (event: { actorUserId?: number }) =>
        !!user && event.actorUserId === user.id && Date.now() - lastAt.current < 2000,
    }),
    [user],
  );
}

/**
 * Rattrapage de reconnexion pour les pages à état LOCAL (useState + load) :
 * l'invalidation globale de SyncProvider ne réveille que react-query — ces
 * pages (groupe, tableau MD, tracker, PNJ, carnet) n'entendent AUCUN événement
 * de rattrapage et restaient figées sur les données d'avant le trou jusqu'au
 * prochain événement du groupe. Ce crochet déclenche le callback sur la MÊME
 * transition disconnected → connected (pas au montage initial : le chargement
 * de la page s'en charge déjà, on ne double-chargerait que pour rien).
 */
export function useResyncOnReconnect(resync: () => void) {
  const { status } = useSync();
  const resyncRef = useRef(resync);
  resyncRef.current = resync;
  const prev = useRef<ConnectionStatus | null>(null);
  useEffect(() => {
    if (prev.current === null) {
      prev.current = status; // première observation : jamais de rattrapage
      return;
    }
    if (prev.current !== 'connected' && status === 'connected') resyncRef.current();
    prev.current = status;
  }, [status]);
}

/** Convenience hook: subscribe to sync events filtered by partyId/characterId. */
export function useSyncEvent(handler: (event: SyncEvent) => void, deps: React.DependencyList = []) {
  const { subscribe } = useSync();
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    return subscribe((event) => handlerRef.current(event));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscribe, ...deps]);
}
