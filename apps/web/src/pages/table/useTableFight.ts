import type { EncounterDetail, EncounterSummary } from '@table-sync/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import { useSyncEvent } from '../../sync';
import { pickTableEncounter } from './tableModel';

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

/**
 * Le combat que l'écran de table suit, tout seul. La liste des rencontres
 * décide de QUI est affiché (uniquement une rencontre ACTIVE), le détail
 * arrive en vue table. Temps réel par `combat:change` (le MD pilote depuis
 * son portable : la rencontre nommée par l'événement prend l'écran), filet
 * par sonde, rattrapage à la reconnexion (invalidation globale) et au retour
 * au premier plan. Zéro interaction : on pose l'écran, chaque combat suit.
 */
export function useTableFight(partyId: number, enabled: boolean) {
  const queryClient = useQueryClient();
  /** La rencontre que le MD pilote en ce moment (dernier événement reçu). */
  const [lastChangedId, setLastChangedId] = useState<number | null>(null);
  /** La rencontre affichée — null = l'écran repose sur sa couverture. */
  const [shownId, setShownId] = useState<number | null>(null);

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

  return {
    shownId,
    summary: encounters?.find((e) => e.id === shownId) ?? null,
    encounter: detail.data ?? null,
  };
}
