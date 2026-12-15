import type { EncounterDetail, EncounterSummary } from '@table-sync/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../api';
import { useSyncEvent } from '../../sync';
import { pickTableEncounter } from './tableModel';
import { endedSource, tableVerdict, type TableVerdict } from './verdict/model';

/**
 * Sonde de sécurité derrière le WebSocket : un événement manqué (sieste de
 * la tablette, socket à moitié mort) ne laisse jamais l'écran figé sur un
 * combat terminé. La liste est ETag-cachée — 304 tant que rien ne bouge.
 */
const POLL_MS = 30_000;

/** Ce qu'une fiche peut changer que la table voit : la vie, un état, un repos. */
const SHEET_ACTIONS = new Set(['hp', 'condition', 'rest', 'stats']);
/** Erreur sur le détail : on le relit à ce rythme, sans attendre un événement. */
const ERROR_RETRY_MS = 5_000;

const listKey = (partyId: number) => ['table-encounters', partyId] as const;
const DETAIL_PREFIX = ['table-encounter'] as const;

async function fetchList(partyId: number): Promise<EncounterSummary[]> {
  // Vue « table » : la liste arrive SANS son roster. La liste ordinaire du MD
  // y porte le vrai nom d'un monstre masqué — et l'écran n'y lit que
  // l'identité, le statut et le nom de la rencontre.
  const res = await api.get(`/api/parties/${partyId}/encounters?view=table`);
  return (res.data.encounters ?? []) as EncounterSummary[];
}

async function fetchDetail(encounterId: number): Promise<EncounterDetail> {
  // Vue « table » : les monstres arrivent rédigés (noms masqués, vie → état
  // apparent), les personnages avec leurs chiffres — le vrai nom d'un monstre
  // masqué ne quitte jamais le serveur vers l'écran tourné vers les joueurs.
  const res = await api.get(`/api/encounters/${encounterId}?view=table`);
  return res.data.encounter as EncounterDetail;
}

/** Le verdict à l'écran — et, tel que l'écran l'a montré en dernier, le combat qu'il referme. */
export interface HeldVerdict {
  verdict: TableVerdict;
  /** Le combat FIGÉ : son dernier détail actif. Sous un verdict, plus rien ne bouge. */
  frozen: EncounterDetail;
}

/**
 * Le combat que l'écran de table suit, tout seul. La liste des rencontres
 * décide de QUI est affiché (uniquement une rencontre ACTIVE), le détail
 * arrive en vue table. Temps réel par `combat:change` (le MD pilote depuis
 * son portable : la rencontre nommée par l'événement prend l'écran), filet
 * par sonde, rattrapage à la reconnexion (invalidation globale) et au retour
 * au premier plan. Zéro interaction : on pose l'écran, chaque combat suit.
 *
 * LE VERDICT : quand le combat que l'écran MONTRAIT se termine (la liste ou
 * le détail le dit — voir `verdict/model.ts`), l'écran le garde FIGÉ tel
 * qu'il l'a montré et prononce son issue ; il le rend (`dismissVerdict`) une
 * fois le verdict refermé. La décision se prend PENDANT le rendu : l'écran ne
 * passe jamais par la couverture entre la dernière relève et son verdict.
 */
export function useTableFight(partyId: number, enabled: boolean) {
  const queryClient = useQueryClient();
  /** La rencontre que le MD pilote en ce moment (dernier événement reçu). */
  const [lastChangedId, setLastChangedId] = useState<number | null>(null);
  /** La rencontre affichée — null = l'écran repose sur sa couverture. */
  const [shownId, setShownId] = useState<number | null>(null);
  const [held, setHeld] = useState<HeldVerdict | null>(null);
  /** La dernière clôture prononcée : un combat ne se prononce pas deux fois. */
  const [pronounced, setPronounced] = useState<string | null>(null);
  /** Le dernier détail ACTIF du combat affiché — ce que l'écran garde sous un verdict. */
  const shown = useRef<EncounterDetail | null>(null);

  const list = useQuery({
    queryKey: listKey(partyId),
    enabled,
    staleTime: 10_000,
    retry: 1,
    refetchInterval: POLL_MS,
    queryFn: () => fetchList(partyId),
  });

  // Qui afficher : décision pure (tableModel), réconciliée quand la liste ou
  // la dernière rencontre pilotée change.
  const encounters = list.data;
  useEffect(() => {
    if (!enabled || !encounters) return;
    const next = pickTableEncounter(encounters, lastChangedId, shownId)?.id ?? null;
    if (next !== shownId) setShownId(next);
  }, [enabled, encounters, lastChangedId, shownId]);

  const detail = useQuery({
    queryKey: [...DETAIL_PREFIX, shownId],
    enabled: enabled && shownId !== null,
    staleTime: 2_000,
    retry: 1,
    // Erreur (deux échecs) : l'écran reste sur sa couverture tant que le
    // combat n'est pas là — on le relit, sans attendre un événement ni un
    // retour au premier plan. Comme la sonde de la liste, cette relecture se
    // tait en arrière-plan.
    refetchInterval: (query) => (query.state.error ? ERROR_RETRY_MS : false),
    queryFn: () => fetchDetail(shownId as number),
  });

  // Le combat en direct : ACTIF, et que la liste ne dit pas déjà terminé
  // (elle confirme la fin la première la moitié du temps — le détail encore
  // en cache le disait actif). Dès que le serveur le dit fini, l'écran ne
  // rend PLUS ce combat-là : il le garde tel qu'il l'a montré.
  const shownDetail = detail.data ?? null;
  const listedEnded =
    encounters?.some((e) => e.id === shownDetail?.id && e.status === 'ended') ?? false;
  const live =
    enabled && shownId !== null && shownDetail?.status === 'active' && !listedEnded
      ? shownDetail
      : null;

  useEffect(() => {
    if (live) shown.current = live;
  }, [live]);

  // La fin du combat affiché : le verdict se décide ici, pendant le rendu —
  // un effet arriverait après la peinture, et l'écran passait une frame par
  // la couverture avant de prononcer. L'heure est celle de la réponse (le
  // rendu ne lit pas l'horloge).
  const current = live ?? shown.current;
  const pending = current
    ? tableVerdict(
        current.id,
        endedSource(current.id, encounters, list.dataUpdatedAt, shownDetail, detail.dataUpdatedAt),
      )
    : null;
  if (current && pending && pending.key !== pronounced) {
    setPronounced(pending.key);
    setHeld({ verdict: pending, frozen: current });
  }

  const refreshAll = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: listKey(partyId) });
    void queryClient.invalidateQueries({ queryKey: DETAIL_PREFIX });
  }, [queryClient, partyId]);

  useSyncEvent(
    (event) => {
      if (event.partyId !== partyId) return;
      if (event.type === 'combat:change') {
        if (event.encounterId != null) setLastChangedId(event.encounterId);
        refreshAll();
      } else if (event.type === 'character:change' && SHEET_ACTIONS.has(event.action ?? '')) {
        // La fiche d'un joueur a bougé : le combat se resynchronise (PV, états).
        void queryClient.invalidateQueries({ queryKey: DETAIL_PREFIX });
      }
    },
    [partyId, queryClient],
  );

  // Retour au premier plan (sieste finie, changement d'app) : l'OS coupe
  // souvent timers et sockets — on repart à zéro plutôt que d'attendre le
  // backoff ou la sonde.
  useEffect(() => {
    if (!enabled) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshAll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled, refreshAll]);

  /** Le verdict est refermé : l'écran rend le combat — à la couverture, ou au combat suivant. */
  const dismissVerdict = useCallback(() => setHeld(null), []);

  return {
    shownId,
    summary: encounters?.find((e) => e.id === shownId) ?? null,
    /** Le combat en direct — null dès que le serveur le dit terminé. */
    encounter: live,
    verdict: held,
    dismissVerdict,
  };
}
