/**
 * Forme sauvage du Druide (≥ 2) — trois faces d'un même domaine, sorties de
 * SurvivalPanel.tsx (ratchet de taille, 700 l.) par déplacements verbatim :
 *
 *  - SurvivalShapeHp : les PV de la bête suivis dans le panneau Vitalité
 *    pendant la forme (écritures routées côté serveur vers wild_shape_hp) ;
 *  - SurvivalWildShape : la carte d'état (utilisations, durée, bloc de stats,
 *    prendre/revenir de forme) ;
 *  - SurvivalShapePickerSheet : le bestiaire filtrable en feuille.
 *
 * Les états du domaine (liste des formes, recherche, filtre « vues », bloc de
 * stats ouvert) restent la propriété du panneau — ils sont lus à trois
 * endroits — et descendent en props ; aucun état réseau n'est possédé ici.
 */
import {
  findClass,
  wildShapeDurationHours,
  wildShapeMaxCR,
  type Character,
  type WildShapeFormSummary,
} from '@table-sync/shared';
import { type Dispatch, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { BottomSheet, HpBar, VitalButton } from '../../components/ui';
import { monsterSizeLabel } from '../../i18n/labels';

interface SurvivalShapeHpProps {
  character: Character;
  charId: number;
  shapeForms: WildShapeFormSummary[];
  shapeHpDraft: string | null;
  setShapeHpDraft: Dispatch<SetStateAction<string | null>>;
  markLocalMutation: () => void;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
}

/** PV de la forme suivis dans Vitalité tant que le héros est transformé. */
export function SurvivalShapeHp({
  character,
  charId,
  shapeForms,
  shapeHpDraft,
  setShapeHpDraft,
  markLocalMutation,
  onSaved,
  onError,
}: SurvivalShapeHpProps) {
  const { t } = useTranslation();
  const shapeHp = character.wildShapeHp ?? 0;
  const shapeMax = character.wildShapeMaxHp ?? 1;
  const commitShapeHp = async () => {
    if (shapeHpDraft === null) return;
    const parsed = Number(shapeHpDraft);
    setShapeHpDraft(null);
    // Empty (or unparsable) → rollback to the displayed value, no write.
    if (shapeHpDraft.trim() === '' || !Number.isFinite(parsed)) return;
    // Same ceiling as the regular HP tracker: typed values obey the max.
    const n = Math.min(Math.max(0, Math.round(parsed)), shapeMax);
    if (n === shapeHp) return;
    markLocalMutation();
    try {
      await api.patch(`/api/characters/${charId}`, { currentHp: n });
      await onSaved();
    } catch {
      onError(t('survie.erreur'));
    }
  };
  // Shaped steppers patch immediately — shape HP never triggers a concentration check.
  const stepShapeHp = async (delta: number) => {
    const n = Math.max(0, shapeHp + delta);
    if (n === shapeHp) return;
    markLocalMutation();
    try {
      await api.patch(`/api/characters/${charId}`, { currentHp: n });
      await onSaved();
    } catch {
      onError(t('survie.erreur'));
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-green-800 text-center">
        <Glyph name="paw" />{' '}
        <strong className="text-green-900">
          {shapeForms.find((f) => f.slug === character.wildShapeSlug)?.name ??
            character.wildShapeSlug}
        </strong>{' '}
        · {wildShapeDurationHours(character.level ?? 2)} h max
      </p>
      <div className="flex items-center justify-center gap-1 flex-wrap">
        <VitalButton
          onClick={() => stepShapeHp(-5)}
          verb="harm"
          fold="hide"
          label={t('survie.blesser.la.forme.de.5')}
        >
          −5
        </VitalButton>
        <VitalButton
          onClick={() => stepShapeHp(-1)}
          verb="harm"
          fold="swap"
          label={t('survie.blesser.la.forme.de.1')}
        >
          −1
        </VitalButton>
        <input
          type="number"
          className="w-16 text-center text-lg font-bold font-mono bg-raised border border-green-200 rounded-lg py-1 focus:outline-none focus:border-green-600 text-green-900"
          value={shapeHpDraft ?? String(shapeHp)}
          onChange={(e) => setShapeHpDraft(e.target.value)}
          onBlur={commitShapeHp}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          aria-label={t('survie.points.de.vie.de.la.forme')}
        />
        <VitalButton
          onClick={() => stepShapeHp(1)}
          verb="heal"
          fold="swap"
          label={t('survie.soigner.la.forme.de.1')}
        >
          +1
        </VitalButton>
        <VitalButton
          onClick={() => stepShapeHp(5)}
          verb="heal"
          fold="hide"
          label={t('survie.soigner.la.forme.de.5')}
        >
          +5
        </VitalButton>
        <span className="text-sm font-semibold font-mono text-green-700">/ {shapeMax}</span>
      </div>
      <HpBar
        current={shapeHp}
        max={shapeMax}
        size="sm"
        trackClassName="bg-green-100 border border-green-200"
      />
      <p className="text-[10px] text-green-700 italic text-center">
        {t('survie.a.0.pv.retour.automatique.a')}
      </p>
    </div>
  );
}

interface SurvivalWildShapeProps {
  character: Character;
  charId: number;
  shapeForms: WildShapeFormSummary[];
  setShapeStatBlock: Dispatch<SetStateAction<string | null>>;
  openShapePicker: () => Promise<void>;
  revertShape: () => Promise<void>;
  markLocalMutation: () => void;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
}

/** Carte « Forme sauvage » — rend null hors Druide niv. 2+ (garde d'origine). */
export function SurvivalWildShape({
  character,
  charId,
  shapeForms,
  setShapeStatBlock,
  openShapePicker,
  revertShape,
  markLocalMutation,
  onSaved,
  onError,
}: SurvivalWildShapeProps) {
  const { t } = useTranslation();
  return (
    <>
      {/* ---------- 7. Forme sauvage (Druide ≥ 2) ---------- */}
      {findClass(character.characterClass)?.name === 'Druide' &&
        (character.level ?? 1) >= 2 &&
        (() => {
          const shaped = !!character.wildShapeSlug;
          return (
            <section className="card p-4 sm:p-5 space-y-2" data-tuto="survie-forme">
              <div className="flex items-center justify-between gap-2">
                <h2 className="section-title">
                  <Glyph name="paw" /> {t('survie.forme.sauvage')}
                </h2>
                {/* NOTE (ex-Biome useSemanticElements): fieldset would add its own border/margin styling and break the compact pips row. */}
                <span
                  className="flex items-center gap-0.5"
                  role="group"
                  aria-label={t('survie.utilisations.de.forme.sauvage')}
                >
                  {[1, 2].map((n) => (
                    <button
                      type="button"
                      key={n}
                      onClick={async () => {
                        if ((character.wildShapeUses ?? 2) === n) return;
                        markLocalMutation();
                        try {
                          await api.patch(`/api/characters/${charId}`, { wildShapeUses: n });
                          await onSaved();
                        } catch {
                          onError(t('survie.erreur.de.mise.a.jour'));
                        }
                      }}
                      className={`text-base leading-none px-0.5 transition-opacity ${(character.wildShapeUses ?? 2) >= n ? 'opacity-100' : 'opacity-25 hover:opacity-60'}`}
                      aria-pressed={(character.wildShapeUses ?? 2) >= n}
                      aria-label={t('survie.n.utilisation.n.1.s.de', {
                        n: n,
                        s: n > 1 ? 's' : '',
                      })}
                      title={t('survie.regler.a.n.utilisation.n.1', {
                        n: n,
                        s: n > 1 ? 's' : '',
                      })}
                    >
                      <Glyph name="paw" />
                    </button>
                  ))}
                </span>
              </div>
              {shaped ? (
                <>
                  <div className="text-xs text-ink-600 flex items-center gap-1.5 flex-wrap">
                    <span>
                      {t('survie.forme.actuelle')}{' '}
                      <strong className="text-ink-900">
                        {shapeForms.find((f) => f.slug === character.wildShapeSlug)?.name ??
                          character.wildShapeSlug}
                      </strong>{' '}
                      · {wildShapeDurationHours(character.level ?? 2)} h max
                    </span>
                    <button
                      type="button"
                      onClick={() => setShapeStatBlock(character.wildShapeSlug)}
                      className="w-7 h-7 rounded-lg bg-parchment-100 hover:bg-gold-100 text-ink-500 hover:text-gold-600 border border-parchment-200 text-sm flex items-center justify-center transition-colors"
                      aria-label={t('survie.voir.le.bloc.de.stats.de', {
                        f_name:
                          shapeForms.find((f) => f.slug === character.wildShapeSlug)?.name ??
                          character.wildShapeSlug,
                      })}
                      title={t('survie.bloc.de.stats.de.la.forme')}
                    >
                      <Glyph name="scroll" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={revertShape}
                    className="btn-secondary text-xs w-full py-1.5"
                  >
                    {t('survie.revenir.a.la.forme.normale.action')}
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs text-ink-600">
                    {t('survie.betes.jusqu.a.dd.cr', {
                      cr: (() => {
                        const cr = wildShapeMaxCR(character.level ?? 2, character.druidCircle);
                        return cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : cr;
                      })(),
                    })}
                    {character.druidCircle !== 'lune' &&
                      (character.level ?? 2) < 4 &&
                      t('survie.pas.de.nage')}
                    {character.druidCircle !== 'lune' &&
                      (character.level ?? 2) < 8 &&
                      t('survie.pas.de.vol')}
                    {(character.level ?? 2) >= 4 &&
                      character.druidCircle !== 'lune' &&
                      t('survie.nage.seule')}
                    {(character.level ?? 2) >= 8 &&
                      character.druidCircle !== 'lune' &&
                      t('survie.vol.seul')}
                    {t('survie.pv.tires.aux.des.de.la.forme')}
                  </p>
                  {character.druidCircle === 'lune' && (
                    <p className="text-[10px] text-ink-500">
                      <Glyph name="moon" /> {t('survie.lune.note')}
                      {(character.level ?? 2) >= 10 && t('survie.lune.formes.elementaires')}
                      {(character.level ?? 2) >= 6 && t('survie.lune.attaques.magiques')}.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={openShapePicker}
                    disabled={(character.wildShapeUses ?? 2) <= 0}
                    className="btn-primary text-xs w-full py-1.5 disabled:opacity-40"
                  >
                    <Glyph name="paw" /> {t('survie.prendre.une.forme')}
                  </button>
                </>
              )}
            </section>
          );
        })()}
    </>
  );
}

interface SurvivalShapePickerSheetProps {
  shapePickerOpen: boolean;
  setShapePickerOpen: Dispatch<SetStateAction<boolean>>;
  shapeSearch: string;
  setShapeSearch: Dispatch<SetStateAction<string>>;
  shapeSeenOnly: boolean;
  setShapeSeenOnly: Dispatch<SetStateAction<boolean>>;
  shapeForms: WildShapeFormSummary[];
  takeShape: (slug: string) => Promise<void>;
  toggleShapeSeen: (slug: string, seen: boolean) => Promise<void>;
  setShapeStatBlock: Dispatch<SetStateAction<string | null>>;
}

/** Feuille « Choisir une forme » — bestiaire du druide (Échap + scroll-lock). */
export function SurvivalShapePickerSheet({
  shapePickerOpen,
  setShapePickerOpen,
  shapeSearch,
  setShapeSearch,
  shapeSeenOnly,
  setShapeSeenOnly,
  shapeForms,
  takeShape,
  toggleShapeSeen,
  setShapeStatBlock,
}: SurvivalShapePickerSheetProps) {
  const { t } = useTranslation();
  return (
    <>
      {/* --- Choisir une forme — bestiaire du druide (BottomSheet partagé : Échap + scroll-lock) --- */}
      <BottomSheet
        open={shapePickerOpen}
        onClose={() => setShapePickerOpen(false)}
        title={t('survie.choisir.une.forme')}
        mobileOnly={false}
        size="md"
      >
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              className="input flex-1"
              placeholder={t('survie.rechercher.une.bete')}
              value={shapeSearch}
              onChange={(e) => setShapeSearch(e.target.value)}
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShapeSeenOnly((v) => !v)}
              className={`shrink-0 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                shapeSeenOnly
                  ? 'bg-green-100 text-green-800 border-green-300'
                  : 'bg-parchment-100 text-ink-500 border-parchment-300'
              }`}
              aria-pressed={shapeSeenOnly}
              title={t('survie.filtrer.sur.les.betes.deja.vues')}
            >
              <Glyph name="eye" /> {t('survie.vues')}
            </button>
          </div>
          <div className="space-y-1.5">
            {shapeForms
              .filter(
                (f) =>
                  (!shapeSeenOnly || f.seen) &&
                  (!shapeSearch.trim() || f.name.toLowerCase().includes(shapeSearch.toLowerCase())),
              )
              .map((f) => (
                <div
                  key={f.slug}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-parchment-200 ${f.seen ? 'bg-parchment-50' : 'bg-parchment-50/40'} transition-colors`}
                >
                  <button
                    type="button"
                    onClick={() => f.seen && takeShape(f.slug)}
                    disabled={!f.seen}
                    className={`min-w-0 flex-1 text-left ${f.seen ? 'hover:opacity-80' : 'cursor-not-allowed'}`}
                    title={f.seen ? t('survie.prendre.cette.forme') : t('survie.bete.non.vue')}
                  >
                    <span
                      className={`text-sm font-medium block truncate ${f.seen ? 'text-ink-800' : 'text-ink-400'}`}
                    >
                      {f.name}
                    </span>
                    <span className="text-[10px] text-ink-400">
                      {t('survie.dd.cr', {
                        cr:
                          f.challengeRating === 0.125
                            ? '1/8'
                            : f.challengeRating === 0.25
                              ? '1/4'
                              : f.challengeRating === 0.5
                                ? '1/2'
                                : f.challengeRating,
                      })}
                      {f.size ? ` · ${monsterSizeLabel(f.size)}` : ''}
                      {f.fly ? t('survie.forme.vol') : ''}
                      {f.swim ? t('survie.forme.nage') : ''}
                      {!f.seen && t('survie.forme.non.vue')}
                    </span>
                  </button>
                  <span className="text-xs text-ink-500 shrink-0 text-right">
                    <Glyph name="heart" /> {f.hitPoints ?? '—'}
                    <br />
                    <Glyph name="shield" /> {f.armorClass ?? '—'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShapeStatBlock(f.slug)}
                    className="shrink-0 w-8 h-8 rounded-lg bg-parchment-100 hover:bg-gold-100 text-ink-500 hover:text-gold-600 border border-parchment-200 text-sm flex items-center justify-center transition-colors"
                    aria-label={t('survie.voir.le.bloc.de.stats.de', { f_name: f.name })}
                    title={t('survie.bloc.de.stats')}
                  >
                    <Glyph name="scroll" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleShapeSeen(f.slug, !!f.seen)}
                    className={`shrink-0 w-8 h-8 rounded-lg text-base flex items-center justify-center transition-colors ${
                      f.seen
                        ? 'bg-green-100 text-green-700 hover:bg-green-200'
                        : 'bg-parchment-200 text-ink-400 hover:bg-parchment-300'
                    }`}
                    aria-label={
                      f.seen
                        ? t('survie.marquer.nom.comme.non.vue', { name: f.name })
                        : t('survie.marquer.nom.comme.vue', { name: f.name })
                    }
                    aria-pressed={f.seen}
                    title={
                      f.seen
                        ? t('survie.deja.vue.cliquer.pour.retirer')
                        : t('survie.marquer.comme.vue')
                    }
                  >
                    {f.seen ? <Glyph name="eye" /> : <Glyph name="hide" />}
                  </button>
                </div>
              ))}
            {shapeForms.length === 0 && (
              <p className="text-sm text-ink-400 italic text-center py-4">
                {t('survie.aucune.forme.disponible.a.ce.niveau')}
              </p>
            )}
            {shapeForms.length > 0 && shapeForms.every((f) => !f.seen) && shapeSeenOnly && (
              <p className="text-xs text-ink-400 italic text-center py-3">
                {t('survie.aucune.bete.marquee.comme.vue.desactivez')}
              </p>
            )}
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
