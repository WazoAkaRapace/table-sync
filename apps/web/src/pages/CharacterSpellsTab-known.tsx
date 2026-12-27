// déplacement pur depuis CharacterSpellsTab.tsx (ratchet R1)
import type { Character, CharacterSpell, Spell, SpellSchool } from '@table-sync/shared';
import { preparedLimits } from '@table-sync/shared';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../components/Glyph';
import { SpellProse } from '../components/SpellProse';
import { ErrorMsg, Panel, SkeletonRegion } from '../components/ui';
import { classNameLabel, schoolLabel } from '../i18n/labels';
import { SCHOOL_DOT } from './CharacterSpellsTab-lib';
import {
  SpellMetaLine,
  SpellRowSkeleton,
  SpellStatBadges,
  TableSpellBadge,
} from './CharacterSpellsTab-details';

interface KnownProps {
  character: Character;
  charSpells: CharacterSpell[];
  limits: ReturnType<typeof preparedLimits>;
  listFilter: string;
  setListFilterAndPersist: (next: string) => void;
  preparedCountFor: (classKey: string) => number;
  loadError: boolean;
  loadingSpells: boolean;
  fetchCharSpells: () => Promise<void>;
  spellsByLevel: Array<{ level: number; spells: CharacterSpell[] }>;
  prepFilterClass: string | null;
  slots: number[];
  slotsUsed: number[];
  isCaster: boolean;
  isMultiClass: boolean;
  expandedId: number | null;
  setExpandedId: (id: number | null) => void;
  domainIds: Set<number>;
  flashRowId: number | null;
  confirmForgetId: number | null;
  armForget: (linkId: number) => void;
  cancelForget: () => void;
  removeSpell: (linkId: number) => Promise<void>;
  togglePrepared: (linkId: number, prepared: boolean) => Promise<void>;
  startCast: (spell: Spell, rowId: number | null) => void;
  isAtWillSpell: (cs: CharacterSpell) => boolean;
  modForSpell: (classSource: string | null) => number;
  level: number;
  profBonus: number;
  focusBonus: number;
  setCatalogOpen: (open: boolean) => void;
}

export function KnownSpellsPanel({
  character,
  charSpells,
  limits,
  listFilter,
  setListFilterAndPersist,
  preparedCountFor,
  loadError,
  loadingSpells,
  fetchCharSpells,
  spellsByLevel,
  prepFilterClass,
  slots,
  slotsUsed,
  isCaster,
  isMultiClass,
  expandedId,
  setExpandedId,
  domainIds,
  flashRowId,
  confirmForgetId,
  armForget,
  cancelForget,
  removeSpell,
  togglePrepared,
  startCast,
  isAtWillSpell,
  modForSpell,
  level,
  profBonus,
  focusBonus,
  setCatalogOpen,
}: KnownProps) {
  const { t } = useTranslation();
  // Known spells
  return (
    <Panel className="min-w-0" tuto="sorts-connus">
      <div className="flex items-center justify-between">
        <h2 className="section-title flex items-center gap-2">
          {t('sorts.sorts.connus')}{' '}
          <span className="text-ink-400 text-sm font-normal">({charSpells.length})</span>
        </h2>
        {/* Mobile: open catalog as bottom sheet */}
        <button
          type="button"
          onClick={() => setCatalogOpen(true)}
          className="btn-primary text-sm px-3 py-1.5 lg:hidden"
        >
          {t('sorts.ajouter')}
        </button>
      </div>

      {limits.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setListFilterAndPersist('all')}
            aria-pressed={listFilter === 'all'}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              listFilter === 'all'
                ? 'bg-blood-600 text-white'
                : 'bg-parchment-100 text-ink-600 hover:bg-parchment-200'
            }`}
          >
            {t('sorts.tous')}
          </button>
          {limits.map((l) => {
            const count = preparedCountFor(l.classKey);
            const over = count > l.limit;
            const active = listFilter === `prep:${l.classKey}`;
            return (
              <button
                key={l.classKey}
                type="button"
                onClick={() => setListFilterAndPersist(active ? 'all' : `prep:${l.classKey}`)}
                aria-pressed={active}
                className={`px-3 py-1.5 rounded-full text-xs font-medium tabular-nums transition-colors ${
                  active
                    ? over
                      ? 'bg-red-600 text-white'
                      : 'bg-blood-600 text-white'
                    : over
                      ? 'bg-red-50 text-red-700 border border-red-300'
                      : 'bg-parchment-100 text-ink-600 hover:bg-parchment-200'
                }`}
                title={t('sorts.sorts.prepares.de.l.classkey.les', {
                  l_classKey: classNameLabel(l.classKey),
                })}
              >
                {limits.length > 1 ? `${classNameLabel(l.classKey)} ` : ''}
                {t('sorts.prepares.prepared.limit', { prepared: count, limit: l.limit })}
              </button>
            );
          })}
        </div>
      )}

      {loadError ? (
        <div className="space-y-2">
          <ErrorMsg message={t('sorts.impossible.de.charger.tes.sorts')} />
          <button
            type="button"
            onClick={() => fetchCharSpells()}
            className="btn-ghost text-blood-500 text-sm px-3 py-1.5"
          >
            {t('sorts.reessayer')}
          </button>
        </div>
      ) : loadingSpells ? (
        <SkeletonRegion label={t('sorts.chargement.des.sorts')} className="space-y-1.5">
          {[0, 1, 2].map((i) => (
            <SpellRowSkeleton key={i} />
          ))}
        </SkeletonRegion>
      ) : spellsByLevel.length === 0 ? (
        <p className="text-sm text-ink-400 italic">
          {prepFilterClass !== null ? (
            t('sorts.aucun.sort.prepare.touchez.une.etoile')
          ) : (
            <>
              {t('sorts.aucun.sort')}{' '}
              {typeof window !== 'undefined' && window.innerWidth >= 1024
                ? t('sorts.parcourez.le.grimoire')
                : t('sorts.cliquez.sur.ajouter.pour.parcourir.le.grimoire')}
            </>
          )}
        </p>
      ) : (
        <div className="space-y-3">
          {spellsByLevel.map((group) => {
            const maxSlots = slots[group.level - 1] ?? 0;
            const remaining = maxSlots - (slotsUsed[group.level - 1] ?? 0);
            return (
              <div key={group.level} data-tuto={group.level === 0 ? 'sorts-cantrips' : undefined}>
                <div className="flex items-baseline justify-between gap-2 mb-1.5">
                  <span className="text-xs font-semibold text-ink-400 uppercase tracking-wide">
                    {group.level === 0
                      ? t('sorts.tours.de.magie')
                      : t('sorts.niveau.level', { level: group.level })}
                  </span>
                  {group.level === 0
                    ? isCaster && (
                        <span className="text-[11px] text-ink-500">{t('sorts.a.volonte')}</span>
                      )
                    : maxSlots > 0 && (
                        <span className="text-[11px] text-ink-500">
                          <span className="font-mono">
                            {remaining} / {maxSlots}
                          </span>{' '}
                          {t('sorts.emplacements')}
                        </span>
                      )}
                </div>
                <ul className="space-y-1.5">
                  {group.spells.map((cs) => {
                    const spell = cs.spell;
                    const isExpanded = expandedId === cs.id;
                    const name = spell.name;
                    const isDomain = domainIds.has(spell.id);
                    const canRemove = !isDomain;
                    const isBonusAction = !!spell.castingTime?.includes('bonus');
                    return (
                      <li
                        key={cs.id}
                        className={`rounded-lg overflow-hidden ${flashRowId === cs.id ? 'row-flash' : ''}`}
                      >
                        <SwipeToReveal
                          reveal={canRemove}
                          onAction={() => removeSpell(cs.id)}
                          actionLabel={t('sorts.oublier.name', { name: name })}
                        >
                          <div className="bg-parchment-50 border border-parchment-200 rounded-lg flex items-center gap-1 pl-2 pr-1.5 py-1 min-h-[52px]">
                            <span
                              className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                                SCHOOL_DOT[spell.school] ?? 'bg-parchment-400'
                              }`}
                              title={schoolLabel(spell.school as SpellSchool) ?? spell.school}
                              aria-hidden="true"
                            />
                            {isDomain ? (
                              <span
                                className="w-11 h-11 flex items-center justify-center text-lg text-gold-600 shrink-0"
                                title={t('sorts.sort.de.domaine.toujours.prepare.ne')}
                                role="img"
                                aria-label={t('sorts.sort.de.domaine.toujours.prepare')}
                              >
                                ◆
                              </span>
                            ) : spell.level === 0 ? (
                              // Tour de magie : toujours lançable, jamais
                              // « préparé » (SRD) — indicateur ◆ or, hors limite.
                              <span
                                className="w-11 h-11 flex items-center justify-center text-lg text-gold-600 shrink-0"
                                title={t('sorts.tour.de.magie.toujours.prepare.ne')}
                                role="img"
                                aria-label={t('sorts.tour.de.magie.toujours.prepare')}
                              >
                                ◆
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => togglePrepared(cs.id, cs.prepared)}
                                className={`w-11 h-11 flex items-center justify-center text-lg shrink-0 ${
                                  cs.prepared
                                    ? 'text-gold-600 hover:text-gold-700'
                                    : 'text-ink-300 hover:text-ink-500'
                                }`}
                                aria-label={
                                  cs.prepared
                                    ? t('sorts.sort.prepare')
                                    : t('sorts.sort.non.prepare')
                                }
                                title={cs.prepared ? t('sorts.prepare') : t('sorts.non.prepare')}
                              >
                                {cs.prepared ? (
                                  <Glyph name="star" />
                                ) : (
                                  <Glyph name="star-outline" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : cs.id)}
                              className="min-w-0 flex-1 text-left px-1"
                              aria-expanded={isExpanded}
                            >
                              <span className="font-medium text-sm text-ink-800 block truncate">
                                {name}
                              </span>
                              {spell.source === 'custom' && <TableSpellBadge />}
                              <span className="flex items-center gap-1.5 text-xs text-ink-400 min-w-0">
                                {isMultiClass && cs.classSource && (
                                  <span className="shrink-0 text-[10px] uppercase tracking-wide text-ink-300">
                                    {classNameLabel(cs.classSource)}
                                  </span>
                                )}
                                {isAtWillSpell(cs) && (
                                  <span
                                    className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-gold-700"
                                    title={t('cast.a.volonte.manifestation')}
                                  >
                                    <Glyph name="spark-outline" /> {t('sorts.a.volonte')}
                                  </span>
                                )}
                                {spell.castingTime && (
                                  <span
                                    className={`truncate ${
                                      isBonusAction ? 'text-blood-500 font-semibold' : ''
                                    }`}
                                  >
                                    {spell.castingTime}
                                  </span>
                                )}
                                {spell.concentration && (
                                  <span
                                    className="shrink-0 text-indigo-500 text-[11px]"
                                    title={t('sorts.necessite.de.la.concentration')}
                                  >
                                    <Glyph name="concentration" />
                                  </span>
                                )}
                                {spell.ritual && (
                                  <span
                                    className="shrink-0 text-purple-600 text-[11px]"
                                    title={t('sorts.lancable.en.rituel')}
                                  >
                                    <Glyph name="alchemy" />
                                  </span>
                                )}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => startCast(spell, cs.id)}
                              className="w-11 h-11 shrink-0 rounded-xl bg-parchment-100 hover:bg-gold-100 border border-parchment-200 text-ink-500 hover:text-gold-600 flex items-center justify-center text-base transition-colors"
                              aria-label={t('sorts.lancer.name', { name: name })}
                              title={t('sorts.lancer.le.sort')}
                            >
                              <Glyph name="spark" />
                            </button>
                          </div>
                          {isExpanded && (
                            <div className="px-3 pb-3 pt-2 border-t border-parchment-200 text-xs text-ink-600 space-y-2 bg-parchment-50">
                              <SpellProse spell={spell} />
                              <SpellStatBadges
                                spell={spell}
                                castingMod={modForSpell(cs.classSource)}
                                profBonus={profBonus}
                                isCaster={isCaster}
                                charLevel={level}
                                character={character}
                                classSource={cs.classSource}
                                attackBonus={focusBonus}
                              />
                              <SpellMetaLine spell={spell} />
                              {canRemove && (
                                <div className="flex justify-end pt-1">
                                  {confirmForgetId === cs.id ? (
                                    <span className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={cancelForget}
                                        className="text-[11px] text-ink-400 hover:text-ink-600 px-1.5 py-1.5"
                                      >
                                        {t('sorts.annuler')}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => removeSpell(cs.id)}
                                        className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:brightness-90 text-white text-xs font-semibold pulse-warn"
                                      >
                                        {t('sorts.oublier.definitivement')}
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => armForget(cs.id)}
                                      className="text-[11px] text-blood-500 hover:underline px-1.5 py-1.5"
                                    >
                                      {t('sorts.oublier.ce.sort')}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </SwipeToReveal>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

// ---------- Swipe-to-reveal row action (mobile pattern) ----------

/**
 * Wraps a row so swiping it left reveals a destructive action on the right.
 * Uses pointer capture once horizontal travel exceeds ~8px, so drags work
 * anywhere on the row (including over its buttons) while plain taps and
 * vertical scrolling pass through untouched. Tapping an open row closes it.
 */
function SwipeToReveal({
  reveal,
  onAction,
  actionLabel,
  children,
}: {
  reveal: boolean;
  onAction: () => void;
  actionLabel: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const WIDTH = 76; // revealed action width in px
  const [dx, setDx] = useState(0);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x0: number; base: number; captured: boolean; pid: number } | null>(null);

  if (!reveal) return <>{children}</>;

  const swallowClick = (el: HTMLElement) => {
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    el.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => el.removeEventListener('click', swallow, true), 100);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    drag.current = { x0: e.clientX, base: open ? -WIDTH : 0, captured: false, pid: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pid !== e.pointerId) return;
    const delta = e.clientX - d.x0;
    if (!d.captured) {
      if (Math.abs(delta) < 8) return; // taps/vertical scrolls pass through
      d.captured = true;
      setDragging(true);
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {}
    }
    const base = Math.min(0, d.base + delta);
    setDx(Math.max(-WIDTH, base));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d || d.pid !== e.pointerId) return;
    const el = e.currentTarget as HTMLElement;
    if (d.captured) {
      const nowOpen = dx < -WIDTH / 2;
      setOpen(nowOpen);
      setDx(nowOpen ? -WIDTH : 0);
      swallowClick(el); // a drag must not trigger the row's buttons
    } else if (open) {
      // Plain tap on an open row closes it instead of activating content
      setOpen(false);
      setDx(0);
      swallowClick(el);
    }
  };

  return (
    <div className="relative rounded-lg overflow-hidden">
      {/* Drawer: the action travels with the row inside a clipped reveal
          zone — closed, it is fully outside the clip (zero pixels painted,
          no sub-pixel seam at any device pixel ratio). */}
      <div className="absolute inset-y-0 right-0 w-[76px] overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setDx(0);
            onAction();
          }}
          className={`w-full h-full bg-red-600 hover:brightness-90 text-white text-xs font-semibold flex flex-col items-center justify-center gap-0.5 ${dragging ? '' : 'transition-transform duration-200'}`}
          style={{ transform: `translateX(${WIDTH + dx}px)` }}
          aria-label={actionLabel}
          tabIndex={open ? 0 : -1}
        >
          <span className="text-base leading-none">
            <Glyph name="trash" />
          </span>
          {t('sorts.oublier')}
        </button>
      </div>
      {/* Row content — draggable anywhere */}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`relative touch-pan-y select-none ${dragging ? '' : 'transition-transform duration-200'}`}
        style={{ transform: `translateX(${dx}px)` }}
        title={t('sorts.glisser.vers.la.gauche.pour.oublier')}
      >
        {children}
      </div>
    </div>
  );
}
