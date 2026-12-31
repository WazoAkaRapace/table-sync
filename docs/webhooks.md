# Webhooks de table

Pont **hors application** piloté par le combat : le MD de chaque groupe règle
une ou plusieurs destinations (un pont DMX, Home Assistant, un petit script
sur un Raspberry Pi…) et l'API leur POSTE un JSON **signé** à chaque événement
— l'éclairage et le son de la table suivent les tours sans que personne touche
à l'app. Même famille que le push et les e-mails : fonctionnalité **éteinte
tant que l'hébergeur ne l'a pas ouverte**, envoi **fire-and-forget** (jamais
d'attente sur le chemin d'une requête de jeu).

L'API étant publiée sur Internet et appelant des URL fournies par un MD, le
système est **deny-by-default** : ce qui est appelé est ce qui est nommé dans
`WEBHOOK_ALLOWED_ORIGINS` — jamais « tout sauf le privé ».

## Les événements

| Clé | Quand | `data` |
|---|---|---|
| `combat.started` | la rencontre quitte la préparation | `{}` |
| `combat.ended` | transition vers « terminée » | `{ outcome }` — une issue de `COMBAT_OUTCOMES` (`epic_win`, `win`, `stop`, `flee`, `loss`, `terrible_loss`) ou `null` |
| `combat.reopened` | un combat terminé reprend | `{ status }` — `setup` ou `active` |
| `combat.turn.started` | **chaque** changement de tour (suivant, « j'ai fini », précédent, `turnIndex` posé à la main) — les monstres compris, contrairement au push | `{ combatant }` |
| `combat.round.started` | la manche boucle | `{}` |
| `combat.initiative.requested` | le MD ajoute des PJ à la rencontre | `{ characters: [{ id, name }] }` |
| `combat.hp.changed` | une écriture de PV au traqueur dont la valeur **réglée** change (absorption des PV temporaires et revert de forme sauvage compris) | `{ combatant, hp: { previous, current, max, delta } }` |
| `combat.downed` | debout → à terre (0 PV ou marqué vaincu) | `{ combatant, hp: { current, max }, defeated }` |
| `webhook.test` | le bouton « Tester » — **jamais abonnable** | `{ hook: { id, name } }` |

`combatant` (partagé par les événements de tour, de PV et de chute) :

```json
{ "id": 42, "type": "player", "side": "ally", "name": "Alya",
  "hidden": false, "characterId": 7 }
```

Un monstre au nom masqué part comme « Créature inconnue » avec `hidden: true` —
la MÊME rédaction que la vue joueur : le vrai nom ne quitte jamais le serveur
vers l'écran ou la destination.

Le catalogue vit dans `packages/shared/src/webhooks.ts`
(`COMBAT_WEBHOOK_EVENTS`) ; chaque webhook **choisit** les clés qu'il reçoit.
Règle de contrat pour un récepteur : **ignorer une clé inconnue** (une clé
nouvelle peut arriver sans préavis).

## Architecture

```
routes/combat/* ──(après l'écriture, à côté de notifyTurnPush)──▶ notifyCombatWebhook(enc, event, data)
                                                                       │ emitWebhookEvent(partyId, event, data)
                                                                       ▼
                                     webhooks/outbox.ts : UNE livraison par webhook actif abonné
                                       webhook_deliveries (SQLite)  ← la file survit au process
                                                                       │ pompe en processus : ≤ 8 en vol, ≤ 1 par webhook
                                                                       ▼
                                     webhooks/deliver.ts : POST JSON, redirections NON suivies, délai borné
                                                                       │
                                                                       ▼
                                              la destination du MD (pont de lumières, Home Assistant…)

routes/webhooks.ts (GM-only : liste · créer · modifier · rotation de clef · test · journal · supprimer)
                                                                       ▼
                        party_webhooks  ◀──  apps/web/src/pages/gm/WebhooksSection.tsx  (Table du MD › Réglages)
```

Module `apps/api/src/webhooks/` (frère de `push/` et `email/`) :

- `config.ts` — lit l'environnement UNE fois au boot (`webhooksEnabled`,
  `webhookAllowedOrigins`, `webhookTimeoutMs`) et dit son état dans les logs ;
- `policy.ts` — **pur** : la grammaire des origines autorisées et la vérification
  d'une URL proposée (`checkWebhookUrl`) ;
- `sign.ts` — **pur** : les en-têtes signés d'une livraison ;
- `schedule.ts` — **pur** : qui reçoit quoi (`subscribersOf`), la sélection
  d'événements, l'enveloppe, et ce qu'il advient d'une tentative
  (`decideAfterAttempt`, horloge injectée) ;
- `deliver.ts` — UNE tentative HTTP (`fetch` natif, aucune dépendance) ;
- `outbox.ts` — l'émetteur, la pompe, les relances, le « Tester ».

**Tables** (migration `0052`) :

- `party_webhooks` — un webhook par ligne : `party_id` (cascade), `name`,
  `url`, `secret`, `events` (JSON), `enabled`, `created_by`, la santé
  (`consecutive_failures`, `last_error`, `last_status`, `last_success_at`,
  `last_failure_at`). Index sur `party_id`.
- `webhook_deliveries` — la file ET le journal : `id` (UUID = `id` de
  l'enveloppe = en-tête `X-TableSync-Delivery`), `webhook_id` (cascade),
  `event`, `payload` (les octets EXACTS envoyés), `status`
  (`pending` | `sent` | `failed` | `expired`), `attempts`, `next_attempt_at`,
  `created_at`, `finished_at`, `response_status`, `latency_ms`, `error`,
  `response_excerpt` (≤ 256 caractères). Index sur `webhook_id` et
  `(status, next_attempt_at)`.

**La file** : chaque livraison connaît son sort à sa tentative (`decideAfterAttempt`) —

- 2xx → `sent` ;
- délai dépassé, hôte injoignable, 5xx, 429, 408 → **relance** à +1,5 s puis
  +4 s (3 tentatives au plus) ;
- redirection (jamais suivie), autre 4xx → `failed` tout de suite : une erreur
  de configuration ne se corrige pas en retentant ;
- plus de 10 s depuis l'événement → `expired` : **un effet en retard est un
  effet faux** — la table a déjà passé son tour ;
- une livraison de **test** ne se relance jamais : « Tester » rend compte de la
  première tentative.

**La pompe** (en processus) : huit places de vol, **une par webhook** — l'ordre
d'arrivée d'un webhook est l'ordre de ses événements, un coup avant une chute —
et chaque place se libère **seule** : une destination lente ne retient jamais
les livraisons des autres. Les webhooks en vol sont exclus **dans la requête**
qui prend la prochaine livraison : une file d'attente ne peut pas en cacher
une autre. Quatre règles, que les tests épinglent :

- **l'origine est revue à chaque livraison** — événement ou « Tester » — contre
  la liste serveur : un webhook créé sous une liste plus large ne survit pas à
  un redémarrage qui la resserre. Sa livraison échoue **sans un seul appel**
  (`revoked`, « destination révoquée par l'administrateur du serveur »),
  jusqu'à ce que le MD le repointe sur une origine autorisée ;
- **le compteur de tentatives s'écrit AVANT l'envoi** — un envoi compte, même
  si son règlement échoue ensuite, et une livraison au compteur épuisé n'est
  jamais renvoyée ;
- **un règlement refusé reporte** — la base refuse d'écrire le sort d'une
  livraison : elle reste `pending` et revient cinq secondes plus tard, jamais
  dans une boucle serrée qui renverrait l'effet à chaque tour de pompe ;
- **chaque tour rend la main** à la boucle d'événements : une file qui n'en
  finit pas ne bloque jamais l'API.

Au boot, les livraisons restées `pending` (process coupé en plein vol)
expirent. Chaque webhook garde les **30 dernières** livraisons (le journal se
lit sur la carte). La santé ne **désactive jamais** un webhook : des lumières
éteintes ne doivent pas tuer leur réglage en silence — c'est au MD de le
mettre en pause.

## Mise en route

### Côté hébergeur (variables d'environnement de l'API)

```
# Destinations que l'API a le droit d'appeler — des ORIGINES, séparées par des virgules.
# Absente ou vide : fonctionnalité ÉTEINTE (page informée, écritures refusées).
WEBHOOK_ALLOWED_ORIGINS=http://192.168.1.50:8123,https://hooks.example.com
# Délai d'une tentative, en ms (250–15 000, défaut 5 000).
WEBHOOK_TIMEOUT_MS=5000
```

Une entrée de `WEBHOOK_ALLOWED_ORIGINS` est une **origine** `http(s)://hôte[:port]`
et rien de plus : ni chemin, ni requête, ni fragment, ni identifiant. L'hébergeur
nomme l'hôte, le MD choisit le chemin de son webhook. Les deux côtés passent
par le même parseur WHATWG (`new URL().origin`) : `http://Hôte:80` et
`http://hote` sont la même origine, `http://0x7f.1:8123` comme
`http://2130706433:8123` se lisent `http://127.0.0.1:8123` — aucune
différentielle de parseur entre la validation et l'envoi. Une entrée mal
formée est **ignorée au boot avec un avertissement** dans les logs
(`docker compose logs api | grep webhooks`).

Un `http://` ne passe que pour une origine listée explicitement — un pont de
lumières sur le LAN n'a pas de certificat ; à l'inverse, lister une origine
`https://` n'autorise jamais son homologue `http://`.

**Sous Docker** (ce repo) : l'API tourne dans un conteneur, le réseau de la
destination est vu DEPUIS lui —

- `http://127.0.0.1:…` dans la liste désigne le **conteneur**, pas la machine
  hôte ; un récepteur qui tourne sur l'hôte se déclare avec l'IP LAN de
  l'hôte (`http://192.168.1.50:8123`) ou par `http://host.docker.internal:PORT`
  (natif sur Docker Desktop ; sous Linux, ajouter
  `extra_hosts: ["host.docker.internal:host-gateway"]` au service `api`) ;
- les noms mDNS (`.local`) **ne se résolvent pas** dans un conteneur : IP
  fixe ou vrai DNS ;
- l'hôte est comparé en entier — `localhost` ≠ `127.0.0.1`.

Les deux fichiers compose passent `WEBHOOK_ALLOWED_ORIGINS` et
`WEBHOOK_TIMEOUT_MS` depuis `.env`.

### Côté MD

Les webhooks se règlent dans la **Table du MD** (`/party/:id/gm`), onglet
**Réglages**, section « Webhooks de table », entre le renommage du groupe et la
zone de danger (l'ancienne adresse `/party/:id/webhooks` y redirige ; le groupe
n'a plus de porte). C'est un registre calme : une ligne par destination, l'encre
seule quand tout va bien — la couleur et les verbes n'entrent qu'avec l'état
qui demande le MD.

1. **Ouvrir Réglages** : la section dit combien de destinations sont actives
   (« 2 actifs sur 5 », « Aucun webhook ») ; quand l'hébergeur n'a rien
   autorisé, elle l'explique sans porter de blâme. Un lien en pied de registre
   ouvre ce guide.
2. **Ajouter un webhook** : un nom, l'URL de destination (son hôte doit être
   autorisé — sinon le refus s'affiche dans la feuille, juste au-dessus des
   boutons), les événements à envoyer, rangés par moment du combat (la scène
   s'ouvre, le tour tourne, les coups, la scène se ferme ; par défaut :
   démarrage, chaque tour, fin). « Enregistrer » reste en vue pendant que la
   feuille défile.
3. **La clef secrète s'affiche une seule fois** — copiée tout de suite dans le
   récepteur, elle ne se montre plus (la ligne n'en garde qu'un indice de
   quatre caractères). La feuille ne se referme que par « J'ai conservé la
   clef » : ni la croix, ni Échap, ni un clic à côté ne la font disparaître.
   Elle porte le lien vers les recettes de vérification (Node, Python, Home
   Assistant). « Regénérer la clef » en pose une neuve : l'ancienne cesse de
   signer à l'instant.
4. **Une ligne, au repos** : nom, destination, état. Une destination **jamais
   éprouvée**, **en échec** (sa raison en clair : délai dépassé, destination
   injoignable, redirection non suivie, HTTP 418, destination révoquée…) ou
   **révoquée** par l'hébergeur s'ouvre toute seule, son remède en tête de ses
   verbes ; une destination saine se lit en encre (« Dernier succès · il y a
   5 min ») et donne ses verbes au clic : Tester, Modifier, Mettre en pause,
   Regénérer la clef, Supprimer, Journal des envois. Une ligne sur laquelle le
   MD agit reste ouverte.
5. **Tester** : une livraison `webhook.test` part tout de suite — même webhook
   en pause, quelle que soit la sélection — et le toast dit le résultat
   (`200 · 84 ms`, ou la raison de l'échec en clair). Deux tests à moins de 2 s
   d'intervalle : « Test en cours, réessayez dans un instant ».
6. **Journal des envois** : les 30 dernières livraisons de ce webhook et ce
   qu'il en faut dire.

Plafond : **5 webhooks par groupe**. Nom ≤ 60 caractères, URL ≤ 2 048.

## Le contrat d'envoi

`POST <url du webhook>` — `Content-Type: application/json`, corps = l'enveloppe :

```json
{
  "id": "6f1c2d8e-0b3a-4c1f-9a57-2d4e6f8a0b1c",
  "event": "combat.turn.started",
  "createdAt": "2026-12-30T19:12:03.123Z",
  "party": { "id": 12, "name": "Les Héros de Chult" },
  "encounter": { "id": 7, "name": "Embuscade gobeline" },
  "round": 3,
  "data": { "combatant": { "id": 42, "type": "player", "side": "ally", "name": "Alya",
                           "hidden": false, "characterId": 7 } }
}
```

| En-tête | Valeur |
|---|---|
| `X-TableSync-Event` | la clé de l'événement (identique à `event` du corps) |
| `X-TableSync-Delivery` | l'UUID de la livraison (identique à `id` du corps) — **dédoublonnage** |
| `X-TableSync-Timestamp` | secondes Unix — à comparer à sa propre horloge |
| `X-TableSync-Signature` | `sha256=<hex>` = HMAC-SHA256(clef, `"<timestamp>.<corps>"`) — schéma de Stripe |
| `User-Agent` | `TableSync-Webhook/1.0 (+https://github.com/WazoAkaRapace/table-sync)` |

Ce que la destination doit à l'app :

- répondre **2xx vite** — dans le délai (`WEBHOOK_TIMEOUT_MS`) : une réponse
  lente est un échec, et au-delà de 10 s l'événement est périmé de toute façon ;
- ne pas rediriger : un 3xx est un échec définitif (`redirect`), jamais suivi ;
- vérifier la signature et l'horloge, et dédoublonner sur `X-TableSync-Delivery`
  (une relance, exceptionnelle, porte le MÊME identifiant) ;
- ignorer les clés d'événement inconnues.

La charge reste **minimale** : identifiants, noms, points de vie, issue. Jamais
d'e-mail, de notes ni de bloc de statistiques.

## Vérifier la signature (recettes)

Le calcul se fait sur les octets **EXACTS** du corps — avant tout
`JSON.parse`, jamais sur un objet ré-sérialisé.

**Node** (`node:http` nu, sans framework) :

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

function verified(req, rawBody, secret, toleranceSeconds = 300) {
  const timestamp = req.headers['x-tablesync-timestamp'];
  const sent = req.headers['x-tablesync-signature'];
  if (!timestamp || !sent) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > toleranceSeconds) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(sent);
  return a.length === b.length && timingSafeEqual(a, b);
}
```

Avec Express, monter `express.raw({ type: 'application/json' })` **avant**
`express.json()` pour garder `req.body` en octets.

**Python** (Flask) :

```python
import hashlib, hmac, time

def verified(request, secret, tolerance=300):
    ts = request.headers.get("X-TableSync-Timestamp", "")
    sent = request.headers.get("X-TableSync-Signature", "")
    if not ts or abs(time.time() - float(ts)) > tolerance:
        return False
    signed = ts.encode() + b"." + request.get_data()
    expected = "sha256=" + hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sent)
```

**Home Assistant** : ses templates ne recalculent pas un HMAC. Deux voies
honnêtes : n'autoriser que l'origine exacte de l'instance et la garder hors de
portée d'Internet (l'allowlist sert alors de seule barrière), ou — pour
vérifier de vrai — passer par un petit proxy sur le LAN qui applique la recette
Node ci-dessus avant de transférer. La clé d'événement est dans le **corps**
(`event`) : l'automatisation y branche directement.

**Récepteur minimal** (Node — le contrat, rien de plus) :

```js
import { createServer } from 'node:http';

const SECRET = process.env.TABLE_SYNC_SECRET;
createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    if (!verified(req, raw, SECRET)) return res.writeHead(401).end('signature invalide');
    const { event, data } = JSON.parse(raw);
    switch (event) {
      case 'combat.started':      lights('rouge'); break;
      case 'combat.turn.started': lights(data.combatant.side === 'ally' ? 'or' : 'sang'); break;
      case 'combat.downed':       lights('noir'); break;
      case 'combat.ended':        lights('parchemin'); break;
      // clé inconnue : on ignore — et on répond quand même
    }
    res.writeHead(200).end();
  });
}).listen(8123);
```

(`lights` est le tien — l'exemple montre ce qu'un récepteur reçoit et doit rendre.)

### Ajouter un déclencheur (la recette)

Trois gestes, le reste suit tout seul (abonnement, file, signature, journal) :

1. **Le catalogue** — une clé dans `COMBAT_WEBHOOK_EVENTS`
   (`packages/shared/src/webhooks.ts`) et ses deux libellés
   `webhooks.events.<clé>` / `.desc` dans `fr.json` **et** `en.json`
   (`npm run test-webhooks` refuse une clé sans libellé dans les deux langues).
2. **L'appel** — UNE ligne, **après** l'écriture, à côté du `notifyTurnPush` du
   même endroit :

   ```ts
   import { notifyCombatWebhook, webhookCombatant } from './shared.ts';

   notifyCombatWebhook(enc, 'combat.spell.cast', { combatant: webhookCombatant(c) });
   ```

   `notifyCombatWebhook` rend la main avant la moindre requête quand la
   fonctionnalité est éteinte ou qu'aucun webhook du groupe n'écoute ; on ne
   l'attend jamais, et un échec d'envoi ne remonte jamais à la route.
3. **Les tests** — la séquence dans `scripts/api-tests/mod-webhooks.ts` et,
   pour une règle nouvelle, une décision dans `scripts/test-webhooks.ts`.

Ce qu'un événement porte se décide UNE fois, ici : des identifiants et des
chiffres, jamais de prose de fiche. Un monstre masqué passe par
`webhookCombatant` (rédaction serveur) — ne jamais envoyer `c.name` brut.

## Sécurité

| Menace | Parade |
|---|---|
| **SSRF** (le LAN, la box, les panneaux d'admin, les métadonnées du cloud) | liste serveur `WEBHOOK_ALLOWED_ORIGINS`, absente = tout éteint ; l'URL du MD n'est acceptée que si son origine WHATWG y figure — pas de « tout sauf le privé » — et **revérifiée à chaque livraison** : une origine retirée de la liste n'est plus jamais appelée |
| **Contournement par redirection** | `redirect: 'manual'` : un 3xx est un échec (`redirect`), jamais suivi ; `credentials: 'omit'` |
| **Événements forgés ou rejoués** | clef secrète de 256 bits par webhook ; HMAC-SHA256 sur `"<timestamp>.<corps>"`, horloge et identifiant de livraison pour le récepteur |
| **Le MD d'un groupe A touche au groupe B** | chaque route passe par `partyGMParamOr403` (403 « Réservé au MD ») ; les lectures/écritures sur `:id` sont scopées `id AND party_id` → 404 « Webhook introuvable » : un MD d'ailleurs n'apprend rien |
| **Fuite de la clef ou de l'URL** | la clef ne sort QUE des réponses de création et de rotation (les lectures servent 4 caractères d'indice) ; ni l'URL ni la clef n'entrent dans les logs (identifiants seuls) ni dans les lignes de livraison ; le corps de la réponse est gardé en extrait ≤ 256 caractères |
| **Trop de données** | charge minimale ; monstres masqués rédigés « Créature inconnue » + `hidden: true` |
| **Emballement** | 5 webhooks par groupe · délai par tentative (`WEBHOOK_TIMEOUT_MS`) · TTL 10 s puis `expired` · 3 tentatives au plus, le compteur écrit **avant** chaque envoi · journal borné à 30 par webhook · « Tester » espacé de 2 s · le MD ne règle ni la méthode, ni les en-têtes, ni le type de contenu |

Compromis assumé : la clef est stockée **en clair** dans SQLite (un HMAC a
besoin de la clef elle-même, contrairement aux jetons de session qu'on ne
fait que vérifier). La base tient déjà les empreintes de mots de passe ; une
fuite ne permettrait que de forger des événements de lumières. Un
chiffrement au repos peut se poser plus tard.

## API

Toutes sous `/api`, **MD du groupe uniquement** (sinon 403 « Réservé au MD »),
schéma TypeBox pour les écritures, messages d'erreur en français traduits par
la table `EN` de `routes/messages.ts`.

| Route | Rôle |
|---|---|
| `GET /parties/:partyId/webhooks` | `{ enabled, hooks }` — servie fonctionnalité éteinte (`enabled: false` : la section dit pourquoi) |
| `POST /parties/:partyId/webhooks` | `{ name, url, events }` → 201 `{ hook, secret }` — la clef, une seule fois |
| `PATCH /parties/:partyId/webhooks/:id` | `{ name?, url?, events?, enabled? }` → `{ hook }` |
| `POST /parties/:partyId/webhooks/:id/secret` | → `{ hook, secret }` — rotation de la clef |
| `POST /parties/:partyId/webhooks/:id/test` | → `{ result: { ok, status, latencyMs, error } }` — 429 si un test vient de partir |
| `GET /parties/:partyId/webhooks/:id/deliveries` | `{ deliveries }` — les 30 dernières |
| `DELETE /parties/:partyId/webhooks/:id` | 204 |

`error` — dans le résultat d'un test comme dans une ligne du journal — vaut
`timeout` (délai dépassé), `network` (hôte injoignable), `redirect`
(redirection, jamais suivie), `http` (le statut est dans `status`), `revoked`
(origine retirée de la liste serveur : aucun appel n'est parti) ou `null`
(réussite, ou échec sans raison connue : la base a refusé le règlement de
tous ses envois). La liste en fait foi dans `WEBHOOK_ERRORS`
(`packages/shared/src/webhooks.ts`) : une raison nouvelle a son libellé
`webhooks.erreur.<raison>` dans `fr.json` **et** `en.json` — `npm run
test-webhooks` refuse une raison sans libellé.

Fonctionnalité éteinte : toutes les écritures (créer, modifier, tester,
supprimer comprise) répondent **503** « Les webhooks sont désactivés sur ce
serveur ». Chaque écriture de **configuration** (créer, modifier, rotation,
supprimer — pas le test) émet `party:change` avec l'action `'webhooks'` : la
section se rafraîchit sur les autres écrans du MD.

## Tests

- **`npm run test-webhooks`** (pur, `node:assert/strict`, étape CI) : la
  grammaire des origines, la matrice des URL refusées et leurs raisons
  (`0x7f.1`, `2130706433`, `[::1]`, identifiants, fragment, schéma…), un vecteur
  HMAC, l'enveloppe, les décisions de file à horloge injectée, la sélection
  des abonnés, et **chaque clé du catalogue a son libellé dans `fr.json` ET
  `en.json`** — chaque raison d'échec aussi ;
- **`npm run test-api`** (module `webhooks de table`) : cycle complet sur un
  vrai serveur, la destination étant un récepteur en processus
  (`scripts/api-tests/mock-webhook.ts`) — gardes (joueur, extérieur, MD
  d'ailleurs), matrice des refus, création/rotation (la clef n'est jamais
  dans une lecture), « Tester » avec **vérification réelle du HMAC**, toute la
  séquence des déclencheurs du combat (démarrage → tour → PV → à terre →
  manche → fin → rouvert), abonnement filtré, webhook en pause muet, un 500
  suivi d'un 200 **relancé**, redirection **non suivie**, délai dépassé, santé,
  journal borné, cascades (`PRAGMA foreign_key_list`), second boot sans
  `WEBHOOK_ALLOWED_ORIGINS` (`enabled: false` + 503). Et les règles de la
  pompe, chacune pour de vrai : **une destination lente n'en retient pas
  d'autre** (trois muets en vol alignent plus de pendues que la borne de
  lecture — le quatrième est livré pendant qu'ils attendent), **une origine
  révoquée n'est plus jamais appelée** (événement et « Tester » : `revoked`,
  sans un seul appel), **le compteur est écrit avant l'envoi** (épuisé sans
  règlement : clôturé, jamais renvoyé) et **un règlement refusé reporte** (un
  déclencheur SQLite refuse l'écriture : un seul envoi, la livraison revient
  une fois la base réconciliée).
- **`e2e/webhooks.spec.ts`** : la section de bout en bout au navigateur —
  l'ancienne adresse `/webhooks` redirige vers **Table du MD › Réglages**, la
  section y vit entre le renommage et la zone de danger et le groupe n'a plus
  de porte ; destination refusée dans la feuille, clef montrée une fois (avec
  le lien vers ce guide, comme le pied du registre), une destination jamais
  éprouvée s'ouvre toute seule, « Tester » vers un récepteur que LA SPEC
  démarre elle-même (port fixe `E2E_WEBHOOK_PORT`, 4741 — la seule origine que
  l'API de la stack est autorisée à appeler : `e2e/stack.ts` pose
  `WEBHOOK_ALLOWED_ORIGINS` à son démarrage) et **signature revérifiée avec la
  clef lue dans la feuille**, journal, pause/reprise, suppression en deux
  clics, et un joueur sans l'onglet Réglages ni la section. `e2e/env.ts` garde
  le port ; `e2e/scope/manifest.ts` rattache la spec à
  `pages/gm/WebhooksSection.tsx` (montée par le pupitre, hors de son chrome) et
  `routes/webhooks.ts`.
- **Manuel** (dev) : `WEBHOOK_ALLOWED_ORIGINS=http://127.0.0.1:9999 npm run dev`,
  un récepteur jetable sur le 9999, créer un webhook dans l'interface,
  « Tester », puis démarrer / avancer / blesser / terminer un combat et lire
  les envois arriver (vérifier la signature avec la recette ci-dessus) ; une
  URL hors liste est refusée, un 302 n'est pas suivi.

## Pièges connus

- **SQLite : `LIMIT` avant `OFFSET`** — l'élagage du journal (garder les 30
  dernières) garde les identifiants après
  `.orderBy(sql\`rowid desc\`).limit(500).offset(LOG_KEEP)` puis les supprime :
  un `OFFSET` sans `LIMIT` est une erreur de syntaxe (`near "offset"`), et le
  « Tester » répondait 500.
- **Un seul UUID par livraison** — `id` de la ligne = `id` de l'enveloppe =
  `X-TableSync-Delivery` : générer un second UUID à l'insertion faisait
  diverger l'en-tête et le corps, et un récepteur dédoublonnant sur l'un
  voyait l'autre.
- **L'apostrophe typographique des messages** : `messages.ts` indexe le texte
  FR EXACT — `Cette destination n’est pas autorisée sur ce serveur` porte un
  `’` ; une apostrophe droite dans la route laisse le message en français
  côté EN.
- **`TFunction` vient de `i18next`**, pas de `react-i18next` (qui ne le
  ré-exporte pas) : `import type { TFunction } from 'i18next'`.
- **La liste serveur se lit au boot** : changer `WEBHOOK_ALLOWED_ORIGINS`
  demande un redémarrage de l'API (conteneur compris) — d'où le port FIXE du
  récepteur e2e : l'API de la stack a son allowlist avant que la spec existe.
- **Les cascades** : supprimer un groupe supprime ses webhooks et leur
  journal ; supprimer le compte d'un MD emporte les webhooks qu'il a créés
  (`created_by` en cascade, comme le reste du schéma) — à savoir avant de
  supprimer un compte qui règle des lumières.
- **Le webhook en pause n'est muet que pour les événements** : « Tester » passe
  quelle que soit la sélection et l'état — c'est le seul envoi qu'il connaît
  en pause. Un test ne se relance jamais, et deux tests à moins de 2 s
  répondent 429.
- **Un déclencheur SQLite ne prend pas de paramètre lié** (`trigger cannot use
  variables`) : le test du règlement refusé insère l'identifiant du webhook en
  clair dans son `CREATE TRIGGER`, après avoir contrôlé qu'il est entier.
