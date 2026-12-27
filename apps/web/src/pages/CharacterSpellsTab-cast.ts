// déplacement pur depuis CharacterSpellsTab.tsx (ratchet R1)
import { type CharacterFeature, SPELL_AC_EFFECTS, type Spell } from '@table-sync/shared';
import { type Dispatch, type SetStateAction, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import type { CastTarget } from '../components/TargetPickerSheet';
import type { buildFreeCastMap } from './character/spellcastingBonus';

type FreeCastMap = ReturnType<typeof buildFreeCastMap>;

interface CastingDeps {
  charId: number;
  slots: number[];
  slotsUsed: number[];
  pactSlots: number[];
  pactUsed: number[];
  freeCastMap: FreeCastMap;
  flashRow: (rowId: number | null) => void;
  reloadEffects: () => Promise<void>;
  setFeatures: Dispatch<SetStateAction<CharacterFeature[]>>;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
  onWarn: (msg: string) => void;
  onEffectsChanged?: () => void;
}

export function useSpellCasting({
  charId,
  slots,
  slotsUsed,
  pactSlots,
  pactUsed,
  freeCastMap,
  flashRow,
  reloadEffects,
  setFeatures,
  onSaved,
  onError,
  onWarn,
  onEffectsChanged,
}: CastingDeps) {
  const { t } = useTranslation();
  // Casting: the spell currently in the cast sheet, and the row it came from
  // (row id drives the post-cast flash)
  const [castingSpell, setCastingSpell] = useState<Spell | null>(null);
  const [castingRowId, setCastingRowId] = useState<number | null>(null);

  const spendSlot = async (spellLevel: number) => {
    // spellLevel is 1-9 (index 0 = level 1)
    const idx = spellLevel - 1;
    const used = [...slotsUsed];
    if (used[idx] >= slots[idx]) return;
    used[idx] = used[idx] + 1;
    try {
      await api.patch(`/api/characters/${charId}`, { spellSlotsUsed: used });
      await onSaved();
    } catch {
      onError(t('sorts.erreur.de.mise.a.jour'));
    }
  };

  const restoreSlot = async (spellLevel: number) => {
    const idx = spellLevel - 1;
    const used = [...slotsUsed];
    if (used[idx] <= 0) return;
    used[idx] = used[idx] - 1;
    try {
      await api.patch(`/api/characters/${charId}`, { spellSlotsUsed: used });
      await onSaved();
    } catch {
      onError(t('sorts.erreur.de.mise.a.jour'));
    }
  };

  const spendPact = async (level: number) => {
    const idx = level - 1;
    const used = [...pactUsed];
    if (used[idx] >= pactSlots[idx]) return;
    used[idx] = used[idx] + 1;
    try {
      await api.patch(`/api/characters/${charId}`, { pactSlotsUsed: used });
      await onSaved();
    } catch {
      onError(t('sorts.erreur.de.mise.a.jour'));
    }
  };

  const restorePact = async (level: number) => {
    const idx = level - 1;
    const used = [...pactUsed];
    if (used[idx] <= 0) return;
    used[idx] = used[idx] - 1;
    try {
      await api.patch(`/api/characters/${charId}`, { pactSlotsUsed: used });
      await onSaved();
    } catch {
      onError(t('sorts.erreur.de.mise.a.jour'));
    }
  };

  const restoreAll = async () => {
    try {
      await api.patch(`/api/characters/${charId}`, {
        spellSlotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        pactSlotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      });
      await onSaved();
    } catch {
      onError(t('sorts.erreur.de.mise.a.jour'));
    }
  };

  /**
   * Cast a spell: consume the CHOSEN slot (level + pool — SRD magie de pacte :
   * les deux pools sont interchangeables et c'est le joueur qui choisit) or
   * none for a ritual/cantrip/free cast, and for concentration spells take
   * over the concentration flag (breaking any spell already concentrated on).
   * 'free' = manifestation à volonté / compteur free-cast / Arcanum : AUCUN
   * emplacement touché, le compteur du trait se décrémente (PATCH
   * character-features) — le catalogue calcule et propose, ne force rien.
   * On success the cast row flashes; on network error the sheet stays open.
   */
  const castSpell = async (
    castLevel: number,
    ritual = false,
    pool?: 'spellcasting' | 'pact' | 'free',
    target?: CastTarget,
  ) => {
    if (!castingSpell) return;
    const rowId = castingRowId;
    const fields: Record<string, unknown> = {};
    if (castLevel > 0 && !ritual && pool !== 'free') {
      const spendSpellcasting = () => {
        if (slotsUsed[castLevel - 1] >= (slots[castLevel - 1] ?? 0)) return false;
        const used = [...slotsUsed];
        used[castLevel - 1] = used[castLevel - 1] + 1;
        fields.spellSlotsUsed = used;
        return true;
      };
      const spendPact = () => {
        const pi = pactSlots.findIndex((max, i) => i + 1 >= castLevel && pactUsed[i] < max);
        if (pi < 0) return false;
        const used = [...pactUsed];
        used[pi] = used[pi] + 1;
        fields.pactSlotsUsed = used;
        return true;
      };
      // Pool explicite depuis la feuille d'incantation ; sans précision
      // (appels hérités) : incantation d'abord, pacte en repli.
      const okSpend =
        pool === 'pact'
          ? spendPact()
          : pool === 'spellcasting'
            ? spendSpellcasting()
            : spendSpellcasting() || spendPact();
      if (!okSpend) return;
    }
    if (castingSpell.concentration) fields.concentrating = true;
    let ok = true;
    if (Object.keys(fields).length > 0) {
      try {
        await api.patch(`/api/characters/${charId}`, fields);
        await onSaved();
      } catch {
        ok = false;
        onError(t('sorts.erreur.lors.du.lancement'));
      }
    }
    // Lancer gratuit au compteur d'un trait (manifestation free-cast / Arcanum)
    // : décrément PATCH character-features — APRÈS le PATCH personnage pour ne
    // compter le trait qu'une fois le sort réellement lancé.
    const freeCast = pool === 'free' ? freeCastMap[castingSpell.srdIndex] : undefined;
    if (ok && freeCast && freeCast.label !== 'at-will' && freeCast.featureId > 0) {
      try {
        await api.patch(`/api/character-features/${freeCast.featureId}`, {
          counterCurrent: freeCast.counterCurrent - 1,
        });
        // Le compteur LOCAL suit tout de suite : sans cela, un second lancer
        // sans quitter l'onglet réécrivait la valeur lue au montage — les
        // utilisations suivantes n'étaient plus décomptées. En cas d'échec du
        // PATCH, l'ancienne valeur reste.
        setFeatures((fs) =>
          fs.map((f) =>
            f.id === freeCast.featureId
              ? { ...f, counterCurrent: Math.max(0, freeCast.counterCurrent - 1) }
              : f,
          ),
        );
      } catch {
        // Le sort est lancé ; l'échec du compteur n'annule rien — la fiche
        // survit à un compteur optimiste (correction manuelle possible).
      }
    }
    // Effet CA (v1 + ciblage v2) : le sort posé est un des 6 — POST
    // /spell-effects APRÈS le PATCH (l'emplacement est consommé d'abord :
    // l'échec du POST ne doit pas l'avoir été pour rien). Cible : la
    // sélection du picker (targetCharacterId pour une fiche, targetLabel
    // pour « Autre », rien = self — v1 compatible). Un échec de POST
    // N'ANNULE RIEN : toast orange règle « effet non posé — lève/pose à la
    // main », sans rollback.
    if (ok && SPELL_AC_EFFECTS[castingSpell.srdIndex] && !ritual) {
      try {
        const payload: Record<string, unknown> = { spellId: castingSpell.id };
        if (target?.kind === 'character') payload.targetCharacterId = target.id;
        else if (target?.kind === 'label') payload.targetLabel = target.label;
        await api.post(`/api/characters/${charId}/spell-effects`, payload);
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status !== 409) {
          // 409 = effet déjà actif (double-cast) : rien à poser, pas d'alerte.
          onWarn(t('sorts.effet.ca.non.pose'));
        }
      } finally {
        await reloadEffects();
        // Réveille le bandeau d'état (CA locale) : son propre écho WS est
        // supprimé par l'anti-écho — sans ce signal il reste sur l'ancienne
        // CA jusqu'à un rechargement (succès ET 409 : l'effet est actif).
        onEffectsChanged?.();
      }
    }
    if (ok) {
      flashRow(rowId);
      setCastingSpell(null);
      setCastingRowId(null);
    }
  };

  const startCast = (spell: Spell, rowId: number | null) => {
    setCastingSpell(spell);
    setCastingRowId(rowId);
  };
  return {
    castingSpell,
    castingRowId,
    setCastingSpell,
    setCastingRowId,
    spendSlot,
    restoreSlot,
    spendPact,
    restorePact,
    restoreAll,
    castSpell,
    startCast,
  };
}
