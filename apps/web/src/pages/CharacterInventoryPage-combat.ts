// déplacement pur depuis CharacterInventoryPage.tsx (ratchet R1) — le paquet
// combat de la fiche (carte hub, rail d'initiative, fin de tour). Corps
// VERBATIM (mêmes commentaires, mêmes clés i18n) ; seule la colle change.
import type { CharacterInventory } from '@table-sync/shared';
import { computeAC, abilityModifier, fightingStylesOf } from '@table-sync/shared';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from 'i18next';
import api from '../api';
import { invalidateCombat, useActiveEncounters } from '../combatLive';
import { appLang } from '../i18n';
import { combatVibrate, useTurnSlash } from '../components/TurnSlash';
import { useSyncEvent } from '../sync';
import type { useAuth } from '../auth';
import type { HubCombat } from './CharacterInventoryPage-lib';

type PushToast = (message: string, kind?: 'success' | 'error' | 'warn') => void;

export function useSheetCombat(params: {
  queryClient: QueryClient;
  partyId: string | undefined;
  charId: string | undefined;
  user: ReturnType<typeof useAuth>['user'];
  data: CharacterInventory | null;
  pushToast: PushToast;
  t: TFunction;
}) {
  const { queryClient, partyId, charId, user, data, pushToast, t } = params;

  const [hubInitOpen, setHubInitOpen] = useState(false);

  // ---------- Combat indicator hooks ----------
  // MUST stay above the render guards: hooks after a conditional return
  // change the hook count between renders and crash React (#310).
  // combat:change invalide le cache PARTAGÉ ['combat-encounters'] (hub mobile
  // + bandeau d'en-tête dédupliqués — un événement = une seule cascade
  // liste+détails, en parallèle, staleTime 5 s contre les rafales).
  useSyncEvent(
    (event) => {
      if (event.partyId === Number(partyId) && event.type === 'combat:change') {
        invalidateCombat(queryClient, partyId);
      }
    },
    [partyId, queryClient],
  );

  const hubEncountersQuery = useActiveEncounters(Number(partyId) || null, !!user);
  const hubCombat: HubCombat | null = useMemo(() => {
    const character = data?.character;
    // La carte de combat vit sur la fiche de son PROPRIÉTAIRE (le bandeau
    // d'en-tête fait pareil — CombatWidget.checkIsMyCharacter) : le MD ou un
    // autre joueur qui visite la fiche n'a pas le pouce du joueur, et le
    // serveur refuserait de toute façon son « J'ai fini mon tour ».
    if (!character || character.ownerId !== user?.id) return null;
    const dexMod = Math.floor(((character.dexterity ?? 10) - 10) / 2);
    for (const detail of hubEncountersQuery.data ?? []) {
      const mine = detail.combatants.find((c: any) => c.characterId === Number(charId));
      if (!mine) continue;
      const current = detail.combatants[detail.turnIndex];
      return {
        encounterId: detail.id,
        partyId: detail.partyId,
        status: detail.status,
        round: detail.round,
        needsInitiative: mine.initiative === null,
        isMyTurn: detail.status === 'active' && current?.id === mine.id,
        currentCombatantName: current?.name ?? null,
        myCombatantId: mine.id,
        initiativeBonus: mine.initiativeBonus ?? dexMod,
        detail,
      };
    }
    return null;
  }, [hubEncountersQuery.data, data?.character, charId, user?.id]);

  // "Your turn" screen-wide blood-cut (document-level singleton — fires once
  // whoever detects the transition: dock card, hub or desktop strip)
  useTurnSlash(!!hubCombat?.isMyTurn);

  // Fin de combat : le rail ne s'efface pas d'un coup (retour test 2026-10 —
  // saut de mise en page brutal). Il reste monté ~700 ms (railExit) : les
  // dents s'envolent vers le haut (.rail-exiting) PENDANT que le fourreau
  // referme sa hauteur — puis tout disparaît ensemble.
  // LE VERROU VIT PENDANT LE RENDU (pattern React « ajuster l'état au
  // rendu ») : quand hubCombat tombe, le re-rendu est immédiat et le rail
  // ne quitte JAMAIS l'arbre — aucune peinture sans lui, pas de remontage
  // (band-rise ne rejoue pas, les dents d'ORIGINE portent l'animation de
  // sortie). Un effet après peinture (useEffect) laissait une frame sans
  // rail puis remontait : vu comme une disparition sèche (retour test).
  const [railExit, setRailExit] = useState<HubCombat | null>(null);
  const lastHubRef = useRef<HubCombat | null>(null);
  if (hubCombat) {
    lastHubRef.current = hubCombat;
    if (railExit) setRailExit(null); // un nouveau combat interrompt une sortie en cours
  } else if (lastHubRef.current && !railExit) {
    setRailExit(lastHubRef.current);
    lastHubRef.current = null;
  }
  useEffect(() => {
    if (!railExit) return;
    const t = setTimeout(() => setRailExit(null), 700);
    return () => clearTimeout(t);
  }, [railExit]);
  const railWrapRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!railExit) return;
    const el = railWrapRef.current;
    if (!el) return;
    el.style.height = `${el.scrollHeight}px`;
    // Reflow FORCÉ (technique FLIP) : la hauteur de départ doit être computée
    // avant la transition — sans elle, le rAF peut fondre les deux écritures
    // dans le même recalcul de style et la hauteur SAUTE à 0 (constaté en
    // test : fourreau refermé d'un coup, dents animées mais clippées).
    void el.offsetHeight;
    el.style.transition = 'height 620ms cubic-bezier(0.16, 1, 0.3, 1), border-color 620ms ease-out';
    el.style.height = '0px';
    el.style.borderBottomColor = 'transparent';
  }, [railExit]);

  // CA effective SANS les effets de sort (override manuel inclus — il gagne) :
  // base de l'annonce « CA X → Y » de la feuille d'incantation. Le bandeau
  // recalcule AVEC les effets pour sa propre tuile (source localisée).
  // DOIT rester au-dessus des gardes de rendu : un hook après un return
  // conditionnel change le compte de hooks entre renders et crashe React
  // (même leçon que #310 — la fiche passait de « chargement » à « chargée »
  // et le useMemo apparaissait en cours de route).
  const baseAcNoEffects = useMemo(
    () =>
      data?.character?.armorClassOverride ??
      (data
        ? computeAC(
            data.entries,
            abilityModifier(data.character.dexterity ?? 10),
            fightingStylesOf(data.character).has('defense'),
            data.character,
            appLang(),
          ).ac
        : null),
    [data],
  );

  // Haptic cue the moment the initiative prompt appears
  const needsInitNow = !!hubCombat?.needsInitiative;
  const prevDockNeedsInit = useRef(false);
  useEffect(() => {
    const rising = needsInitNow && !prevDockNeedsInit.current;
    prevDockNeedsInit.current = needsInitNow;
    if (rising) combatVibrate([80, 40, 80]);
  }, [needsInitNow]);

  // "J'ai fini mon tour" — the owner of the current combatant advances the
  // turn from the sheet (thumb zone, no reach for the MD's tracker). One tap,
  // no confirm: the button only exists while the turn is actually theirs and
  // the server re-checks ownership anyway.
  const [endingTurn, setEndingTurn] = useState(false);
  const endMyTurn = async () => {
    if (!hubCombat || endingTurn) return;
    setEndingTurn(true);
    try {
      await api.post(`/api/encounters/${hubCombat.encounterId}/end-my-turn`);
      // combat:change is echo-EXEMPT (a user can be GM in one tab and player
      // in another), so the sync listener already invalidates the shared cache; this
      // manual invalidation covers the event losing the race.
      invalidateCombat(queryClient, partyId);
    } catch {
      // Most likely the MD advanced the same turn a beat earlier
      pushToast(t('inv.le.tour.a.deja.change'), 'error');
      invalidateCombat(queryClient, partyId);
    } finally {
      setEndingTurn(false);
    }
  };

  return {
    hubCombat,
    railExit,
    railWrapRef,
    baseAcNoEffects,
    endingTurn,
    endMyTurn,
    hubInitOpen,
    setHubInitOpen,
  };
}
