/**
 * Bandeau d'état — parties extraites (déplacements VERBATIM depuis
 * CharacterStateBand.tsx) : hooks d'état (effets de sort, éditeur PV/temp)
 * et sous-vues. Le composant principal et les exports restent dans
 * CharacterStateBand.tsx ; aucune logique nouvelle n'est écrite ici.
 */

import { type Character, type ConcentrationCheck } from '@table-sync/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../api';
import { conditionLabel } from '../i18n/labels';
import {
  bearerAcRows,
  castOnOthersRows,
  effectModLabel,
  fetchSpellEffects,
  type SpellEffectRow,
} from '../spellEffects';
import { Glyph } from './Glyph';
import { BottomSheet, VitalButton } from './ui';
import type { NavigateTarget, StateBandCombat } from './CharacterStateBand';

function useBandSpellEffects({
  character,
  onSaved,
  onError,
  onNotice,
  effectsVersion,
}: {
  character: Character;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  effectsVersion: number;
}) {
  const { t } = useTranslation();
  // ---------- Effets de sort sur la CA (v1) ----------
  // Une requête, cache état local — pas de react-query, cohérent avec le reste
  // du bandeau. Refetch sur onSaved (l'onglet Sorts vient de caster → PATCH +
  // POST effet → refreshInventory → la fiche redescend, la relance suit).
  const [spellEffects, setSpellEffects] = useState<SpellEffectRow[]>([]);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [liftingEffectId, setLiftingEffectId] = useState<number | null>(null);
  // v2 : id → nom des personnages du groupe — les lignes caster portent
  // targetCharacterId ; le nom vit côté client (roster léger, UNE requête).
  const [nameById, setNameById] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    let alive = true;
    api
      .get(`/api/parties/${character.partyId}/characters`)
      .then((res) => {
        if (!alive) return;
        const chars: Array<{ id: number; name: string; hidden?: boolean }> =
          res.data?.characters ?? [];
        setNameById(new Map(chars.filter((c) => !c.hidden).map((c) => [c.id, c.name])));
      })
      .catch(() => {
        /* silencieux : chips « → id » dégradées en nom inconnu */
      });
    return () => {
      alive = false;
    };
  }, [character.partyId]);
  const reloadEffects = useCallback(async () => {
    // Silencieux en échec (route absente / réseau) : pas de chips, pas
    // d'erreur — la fiche vit.
    setSpellEffects(await fetchSpellEffects(character.id));
  }, [character.id]);
  useEffect(() => {
    void reloadEffects();
  }, [reloadEffects]);
  const savedRef = useRef(onSaved);
  savedRef.current = onSaved;
  // La concentration peut tomber ailleurs (dégâts via traqueur, conditions) :
  // la fiche redescend → les chips suivent. Idem pour un cast depuis l'onglet
  // Sorts : les emplacements consommés (spellSlotsUsed) changent sur la fiche
  // redescendue — c'est le signal « un sort vient d'être lancé » y compris
  // pour un effet NON concentré (Armure de mage, Bouclier), sinon la chip ne
  // apparaît qu'au prochain changement de PV/concentration.
  useEffect(() => {
    void reloadEffects();
  }, [reloadEffects, character.currentHp, character.concentrating, character.spellSlotsUsed]);

  // Signal page (cast depuis l'onglet Sorts) : les effets ont changé SANS que
  // PV/concentration/emplacements ne bougent nécessairement — re-tire.
  useEffect(() => {
    if (effectsVersion > 0) void reloadEffects();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- signal volontaire : seul le numéro de version doit réveiller, reloadEffects est stable (useCallback [character.id]).
  }, [effectsVersion]);

  /** Lever un effet — DELETE ; le serveur retombe `concentrating` si plus
   *  rien ne le justifie (contrat Task 3). La ligne disparaît, la CA suit. */
  const liftEffect = async (row: SpellEffectRow) => {
    setLiftingEffectId(row.id);
    try {
      await api.delete(`/api/spell-effects/${row.id}`);
      await reloadEffects();
      await savedRef.current();
      onNotice(t('band.effets.leve', { name: row.spellName || t('band.effets.sort') }));
    } catch {
      onError(t('band.effets.erreur.de.levee'));
    } finally {
      setLiftingEffectId(null);
    }
  };

  // v2 ciblage : le GET renvoie les effets PORTÉS (bearer — ils comptent dans
  // la CA) ET les effets CASTÉS par ce personnage vers autrui (caster —
  // chips « → Kael »). Les lignes « Autre » étiquetées vivent côté lanceur
  // sans toucher sa CA.
  const bearerRows = useMemo(() => bearerAcRows(spellEffects), [spellEffects]);
  const castRows = useMemo(() => castOnOthersRows(spellEffects), [spellEffects]);
  /** Nom affiché d'une cible fiche — l'API ne joint pas le nom, le roster
   *  léger le donne (fallback : l'id, jamais vide). */
  const targetDisplayName = useCallback(
    (row: SpellEffectRow): string =>
      row.targetName ??
      (row.targetCharacterId != null
        ? (nameById.get(row.targetCharacterId) ?? `#${row.targetCharacterId}`)
        : ''),
    [nameById],
  );
  /** Nom du lanceur d'un effet porté (title « posé par X »). */
  const casterDisplayName = useCallback(
    (row: SpellEffectRow): string | null =>
      row.casterName ??
      (row.casterCharacterId != null ? (nameById.get(row.casterCharacterId) ?? null) : null),
    [nameById],
  );
  return {
    spellEffects,
    effectsOpen,
    setEffectsOpen,
    liftingEffectId,
    bearerRows,
    castRows,
    targetDisplayName,
    casterDisplayName,
    liftEffect,
  };
}

function useBandHpEditor({
  character,
  onSaved,
  onError,
  onNotice,
  onConcentrationCheck,
}: {
  character: Character;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onConcentrationCheck: (check: ConcentrationCheck) => void;
}) {
  const { t } = useTranslation();
  // HP quick-edit draft (steppers commit directly)
  const [hpDraft, setHpDraft] = useState<string | null>(null);
  // Temp-HP quick-edit draft — same typed-commit grammar as the PV box
  const [tempDraft, setTempDraft] = useState<string | null>(null);
  // Rapid stepper clicks coalesce into ONE patch so the concentration check
  // sees the total damage (DD = max(10, ½ dégâts totaux)), not per-click bits.
  // Damage eats temp HP first — the queued patch may carry both fields.
  const [hpPending, setHpPending] = useState<number | null>(null);
  const [tempPending, setTempPending] = useState<number | null>(null);
  const hpPendingRef = useRef<number | null>(null);
  const tempPendingRef = useRef<number | null>(null);
  const hpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Wild shape: the bar shows the shape's HP; real HP rides beside as a chip
  const shaped =
    !!character.wildShapeSlug &&
    (character.wildShapeMaxHp ?? 0) > 0 &&
    character.wildShapeHp !== null;
  const hpNow = shaped ? (character.wildShapeHp ?? 0) : character.currentHp;
  const hpMax = shaped ? (character.wildShapeMaxHp ?? 1) : character.maxHp;
  /** Optimistic display value — the queued edit wins until the server catches up. */
  const displayHp = hpPending ?? hpNow;
  /** Same optimism for temp HP (queued absorption during damage bursts). */
  const displayTemp = shaped ? 0 : (tempPending ?? character.tempHp ?? 0);
  // While shaped the server routes currentHp to the shape's bar — one endpoint,
  // two truths. Typed values obey the max (same ceiling as the Survie tracker).
  // `temp` rides the same request when damage spilled past the temp HP; a null
  // `n` is a temp-only gain (the expanded temp stepper).
  const patchHp = async (n: number | null, temp?: number) => {
    setHpDraft(null);
    setTempDraft(null);
    const clamped = n === null ? null : Math.max(0, Math.min(hpMax, Math.round(n)));
    const nextTemp = temp === undefined ? undefined : Math.max(0, Math.round(temp));
    if ((clamped === null || clamped === hpNow) && nextTemp === undefined) {
      setHpPending(null);
      setTempPending(null);
      return;
    }
    try {
      const payload: Record<string, number> = {};
      if (clamped !== null) payload.currentHp = clamped;
      if (nextTemp !== undefined) payload.tempHp = nextTemp;
      const res = await api.patch(`/api/characters/${character.id}`, payload);
      // Losing HP while concentrating requires a CON save — surface it immediately.
      if (res?.data?.concentrationCheck) onConcentrationCheck(res.data.concentrationCheck);
      if (res?.data?.concentrationBroken) {
        onNotice(
          t('survie.concentration.rompue.condition', {
            condition: conditionLabel(res.data.concentrationBroken),
          }),
        );
      }
      await onSaved();
    } catch {
      onError(t('band.erreur.de.mise.a.jour'));
    } finally {
      setHpPending(null);
      setTempPending(null);
    }
  };

  // Debounce window for stepper clicks: every click inside it joins the same
  // damage event. One patch → one concentration check on the total.
  const HP_DEBOUNCE_MS = 700;

  const flushHp = () => {
    if (hpTimerRef.current) {
      clearTimeout(hpTimerRef.current);
      hpTimerRef.current = null;
    }
    const target = hpPendingRef.current;
    const temp = tempPendingRef.current;
    hpPendingRef.current = null;
    tempPendingRef.current = null;
    if (target === null && temp === null) return;
    void patchHp(target, temp ?? undefined);
  };

  const queueHp = (target: number, temp?: number) => {
    const clamped = Math.max(0, Math.min(hpMax, Math.round(target)));
    hpPendingRef.current = clamped;
    setHpPending(clamped);
    if (temp !== undefined) {
      tempPendingRef.current = Math.max(0, Math.round(temp));
      setTempPending(tempPendingRef.current);
    }
    if (hpTimerRef.current) clearTimeout(hpTimerRef.current);
    hpTimerRef.current = setTimeout(() => {
      hpTimerRef.current = null;
      flushHp();
    }, HP_DEBOUNCE_MS);
  };

  // Temp GAINS queue on the same debounce window: a click burst coalesces into
  // one patch, and a damage burst arriving mid-flight absorbs from the queued
  // temp value (damageHp reads tempPendingRef while the timer runs).
  const queueTemp = (value: number) => {
    const n = Math.max(0, Math.round(value));
    tempPendingRef.current = n;
    setTempPending(n);
    if (hpTimerRef.current) clearTimeout(hpTimerRef.current);
    hpTimerRef.current = setTimeout(() => {
      hpTimerRef.current = null;
      flushHp();
    }, HP_DEBOUNCE_MS);
  };

  // Damage from the band eats temp HP first (SRD), mirroring the Survie tab's
  // hero: the absorbed part rides the same queued patch as the real loss.
  const damageHp = (amount: number) => {
    const temp = shaped ? 0 : (character.tempHp ?? 0);
    // During a click burst, keep absorbing from the already-queued temp value.
    const tempNow = hpTimerRef.current ? (tempPendingRef.current ?? temp) : temp;
    const absorbed = Math.min(tempNow, amount);
    queueHp((hpPending ?? hpNow) - (amount - absorbed), tempNow - absorbed);
  };

  // Explicit commit (typed value) sends immediately, carrying any queued total.
  // An emptied box rolls back instead — Number('') is 0, which would drop the
  // character to 0 PV on an accidental clear.
  const commitHpDraft = () => {
    if (hpDraft === null) return;
    const val = Number(hpDraft);
    setHpDraft(null);
    if (hpDraft.trim() !== '' && Number.isFinite(val)) {
      queueHp(val);
      flushHp();
    }
  };

  // Explicit commit (typed temp value) — same contract as the PV box: emptied
  // rolls back instead of dropping the temp to 0.
  const commitTempDraft = () => {
    if (tempDraft === null) return;
    const val = Number(tempDraft);
    setTempDraft(null);
    if (tempDraft.trim() !== '' && Number.isFinite(val)) {
      queueTemp(val);
      flushHp();
    }
  };

  // A pending edit must never be lost to navigation — flush it on unmount
  // through the latest patchHp closure.
  const patchHpRef = useRef(patchHp);
  useEffect(() => {
    patchHpRef.current = patchHp;
  });
  useEffect(
    () => () => {
      if (hpTimerRef.current) clearTimeout(hpTimerRef.current);
      const target = hpPendingRef.current;
      const temp = tempPendingRef.current;
      hpPendingRef.current = null;
      tempPendingRef.current = null;
      if (target !== null || temp !== null) void patchHpRef.current(target, temp ?? undefined);
    },
    [],
  );
  const hpInputId = `band-hp-${character.id}`;
  const tempInputId = `band-temp-hp-${character.id}`;
  return {
    hpDraft,
    setHpDraft,
    tempDraft,
    setTempDraft,
    shaped,
    hpMax,
    displayHp,
    displayTemp,
    damageHp,
    queueHp,
    queueTemp,
    commitHpDraft,
    commitTempDraft,
    hpInputId,
    tempInputId,
  };
}

function BandHpEditor({ hp }: { hp: ReturnType<typeof useBandHpEditor> }) {
  const { shaped, hpDraft, setHpDraft, commitHpDraft, displayHp, hpMax, damageHp, queueHp } = hp;
  const { tempDraft, setTempDraft, commitTempDraft, displayTemp, queueTemp } = hp;
  const { hpInputId, tempInputId } = hp;
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-y-2 lg:flex-nowrap lg:gap-x-5">
      <div className="flex items-center gap-1.5">
        <label htmlFor={hpInputId} className="text-xs font-medium text-ink-600 shrink-0">
          {shaped ? t('band.pv.forme') : t('band.pv')}
        </label>
        <VitalButton onClick={() => damageHp(5)} verb="harm" label={t('band.blesser.de.5')}>
          −5
        </VitalButton>
        <VitalButton onClick={() => damageHp(1)} verb="harm" label={t('band.blesser.de.1')}>
          −1
        </VitalButton>
        <input
          id={hpInputId}
          type="number"
          inputMode="numeric"
          min={0}
          max={hpMax}
          className="input input-compact font-mono w-16 text-center"
          value={hpDraft ?? String(displayHp)}
          onChange={(e) => setHpDraft(e.target.value)}
          onBlur={commitHpDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        <VitalButton
          onClick={() => queueHp(displayHp + 1)}
          verb="heal"
          label={t('band.soigner.de.1')}
        >
          +1
        </VitalButton>
        <VitalButton
          onClick={() => queueHp(displayHp + 5)}
          verb="heal"
          label={t('band.soigner.de.5')}
        >
          +5
        </VitalButton>
      </div>

      {/* Filet between the statement and the temp group — desktop only */}
      <span className="hidden lg:block w-px h-7 bg-parchment-300" aria-hidden="true" />

      {/* PV temporaires — gains only; the Blesser buttons above eat
                      temp first (SRD), same grammar as the Survie tracker.
                      Hidden while shaped: temp rides the real HP, not the shape. */}
      {!shaped && (
        <div className="flex items-center gap-1.5">
          <label htmlFor={tempInputId} className="text-xs font-medium text-ink-600 shrink-0">
            {t('hp.pv.temp')}
          </label>
          <input
            id={tempInputId}
            type="number"
            inputMode="numeric"
            min={0}
            className="input input-compact font-mono w-14 text-center"
            value={tempDraft ?? String(displayTemp)}
            onChange={(e) => setTempDraft(e.target.value)}
            onBlur={commitTempDraft}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
          />
          <VitalButton
            temp
            onClick={() => queueTemp(displayTemp + 1)}
            verb="heal"
            label={t('hp.ajouter.1.pv.temp')}
          >
            +
          </VitalButton>
        </div>
      )}
    </div>
  );
}

function BandEffectsSheet({
  fx,
  canEdit,
  hasAcOverride,
}: {
  fx: ReturnType<typeof useBandSpellEffects>;
  canEdit: boolean;
  hasAcOverride: boolean;
}) {
  const { effectsOpen, setEffectsOpen, liftingEffectId, liftEffect, bearerRows } = fx;
  const { castRows, casterDisplayName, targetDisplayName } = fx;
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={effectsOpen && canEdit}
      onClose={() => setEffectsOpen(false)}
      title={t('band.effets.titre')}
      mobileOnly={false}
      size="md"
    >
      <div className="space-y-2">
        {hasAcOverride && (
          <p className="rounded-lg bg-orange-50 border border-orange-300 px-3 py-2 text-sm text-orange-800">
            <Glyph name="warn" /> {t('band.ca.manuelle.effet.non.applique')}
          </p>
        )}
        {bearerRows.length === 0 && castRows.length === 0 && (
          <p className="text-sm text-ink-500">{t('band.effets.aucun')}</p>
        )}
        {bearerRows.map((row) => (
          <div
            key={row.id}
            className="flex items-center justify-between gap-2 bg-parchment-50 border border-parchment-200 rounded-lg px-3 min-h-[52px]"
            title={
              casterDisplayName(row)
                ? t('band.effets.pose.par', { name: casterDisplayName(row) ?? '' })
                : undefined
            }
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-ink-800 truncate">
                {row.spellName || t('band.effets.sort')}
              </p>
              <p className="text-xs text-gold-700 font-mono">
                <Glyph name="shield-cross" /> {effectModLabel(row)}
                {row.tiedToConcentration ? ` · ${t('band.effets.concentre')}` : ''}
                {casterDisplayName(row)
                  ? ` · ${t('band.effets.pose.par.court', { name: casterDisplayName(row) ?? '' })}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => liftEffect(row)}
              disabled={liftingEffectId !== null}
              className="shrink-0 min-h-11 px-3 py-2 rounded-lg bg-parchment-200 hover:bg-parchment-300 text-sm font-medium text-ink-700 disabled:opacity-40 transition-colors"
              aria-label={t('band.effets.lever.name', {
                name: row.spellName || t('band.effets.sort'),
              })}
            >
              {liftingEffectId === row.id ? '…' : t('band.effets.lever')}
            </button>
          </div>
        ))}

        {/* v2 : effets posés sur autrui — le lanceur voit ses sorts actifs
              chez les autres ; LEVER retombe `concentrating` si plus rien. */}
        {castRows.length > 0 && (
          <div className="pt-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-500 mb-1.5">
              {t('band.effets.sur.autrui')}
            </p>
            <div className="space-y-2">
              {castRows.map((row) => {
                const who = row.targetLabel ?? targetDisplayName(row);
                return (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 bg-gold-50 border border-gold-200 rounded-lg px-3 min-h-[52px]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-800 truncate">
                        {row.spellName || t('band.effets.sort')} → {who}
                      </p>
                      <p className="text-xs text-gold-700 font-mono">
                        {row.targetLabel ? (
                          t('band.effets.sans.ca')
                        ) : (
                          <>
                            <Glyph name="shield-cross" /> {effectModLabel(row)}
                          </>
                        )}
                        {row.tiedToConcentration
                          ? ` · ${t('band.effets.concentre')}`
                          : row.effectKind === 'ac_set_formula'
                            ? ` · ${t('band.effets.a.lever.main')}`
                            : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => liftEffect(row)}
                      disabled={liftingEffectId !== null}
                      className="shrink-0 min-h-11 px-3 py-2 rounded-lg bg-parchment-200 hover:bg-parchment-300 text-sm font-medium text-ink-700 disabled:opacity-40 transition-colors"
                      aria-label={t('band.effets.lever.name', {
                        name: `${row.spellName || t('band.effets.sort')} → ${who}`,
                      })}
                    >
                      {liftingEffectId === row.id ? '…' : t('band.effets.lever')}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {hasAcOverride && bearerRows.length > 0 && (
          <p className="text-xs text-ink-400 leading-relaxed">{t('band.ca.manuelle.note')}</p>
        )}
      </div>
    </BottomSheet>
  );
}

/** The combat line shared by the static band (live region) and its pinned twin. */
function CombatLine({
  combat,
  combatHref,
  onNavigate,
  onOpenInitiative,
  isCaster,
  live = false,
  className,
}: {
  combat: StateBandCombat | null;
  combatHref: string | null;
  onNavigate: (tab: NavigateTarget) => void;
  onOpenInitiative: () => void;
  isCaster: boolean;
  live?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!combat) return null;
  return (
    <div
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
      className={className}
    >
      {combat.needsInitiative ? (
        <div className="band-rise flex gap-2">
          <button
            type="button"
            onClick={onOpenInitiative}
            className="btn-primary w-full min-h-11 py-2 lg:hidden"
          >
            {t('band.lance.ton.initiative')}
          </button>
          {combatHref && (
            <Link
              to={combatHref}
              className="btn-primary hidden lg:flex justify-center flex-1 min-h-11 py-2"
            >
              {t('band.initiative.ouvrir.le.combat')}
            </Link>
          )}
        </div>
      ) : combat.isMyTurn ? (
        // The dock card already announces "À toi de jouer" loudly; the band
        // answers with two equal, quiet shortcuts (sr-only keeps the
        // live-region announcement).
        <div
          className={`band-rise grid gap-2 lg:flex lg:w-fit ${isCaster ? 'grid-cols-2' : 'grid-cols-1'}`}
        >
          <span className="sr-only">{t('band.a.toi.de.jouer')}</span>
          <button
            type="button"
            onClick={() => onNavigate('survival')}
            className="btn-secondary min-h-11 py-2"
            aria-label={t('band.attaquer.ouvrir.les.attaques')}
          >
            {t('band.attaquer')}
          </button>
          {isCaster && (
            <button
              type="button"
              onClick={() => onNavigate('spells')}
              className="btn-secondary min-h-11 py-2"
              aria-label={t('band.lancer.un.sort.ouvrir.les.sorts')}
            >
              {t('band.lancer.un.sort')}
            </button>
          )}
        </div>
      ) : (
        // État calme : plus de texte à l'écran — le rail d'initiative juste
        // sous le bandeau porte l'ordre (retour test 2026-10). La phrase
        // reste en sr-only dans la région vivante : le passage de tour
        // continue de s'annoncer aux lecteurs d'écran.
        <p className="sr-only">
          {combat.status === 'active' && combat.currentCombatantName
            ? t('band.tour.de.nom.manche.round', {
                name: combat.currentCombatantName,
                round: combat.round,
              })
            : t('band.combat.en.preparation')}
        </p>
      )}
    </div>
  );
}

export { BandEffectsSheet, BandHpEditor, CombatLine, useBandHpEditor, useBandSpellEffects };
