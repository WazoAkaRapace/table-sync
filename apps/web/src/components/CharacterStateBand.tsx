/**
 * Bandeau d'état — the player sheet's pinned state masthead.
 *
 * THESIS: la fiche s'ouvre sur l'état, pas sur le sac — PV, CA, tour, sorts et
 *   encombrement restent visibles au-dessus de chaque onglet ; le dock garde
 *   le moment fort du combat (glow + slash), le bandeau reste discret.
 * OWN-WORLD: surface réglée posée à même le parchemin (filets, pas de carte
 *   flottante) ; valeurs mesurées en mono, identité en Cinzel, couleurs de
 *   règle uniquement pour l'état de règle.
 * STORY: le joueur qui lève son téléphone sait en un coup d'œil où il en est —
 *   PV, CA, à qui le tour, initiative attendue, concentration — et agit en un
 *   geste quand c'est son tour.
 * FIRST VIEWPORT: bandeau épinglé sous l'en-tête : identité, phrase d'état
 *   (PV + CA + sorts + états), ligne de combat, encombrement compact.
 * FORM: anatomie d'état persistante sur des onglets réordonnés jeu d'abord
 *   (jet de surface 45afc21e).
 * FINISH: unreviewed and undocumented is unfinished; this build ends with the
 * finish review, the verdict, and DESIGN.md.
 */

import {
  abilityModifier,
  type Character,
  type ConcentrationCheck,
  classesOf,
  computeAC,
  computeSpellcastingPools,
  type EncumbranceState,
  fightingStylesOf,
  type InventoryEntry,
} from '@table-sync/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { appLang } from '../i18n';
import { classNameLabel, conditionLabel } from '../i18n/labels';
import { effectModLabel, toActiveAcEffects } from '../spellEffects';
import { Glyph } from './Glyph';
import { Chip, EncumbranceBar, HpBar } from './ui';
import {
  BandEffectsSheet,
  BandHpEditor,
  CombatLine,
  useBandHpEditor,
  useBandSpellEffects,
} from './CharacterStateBand-parts';

/** Combat snapshot relevant to the band (subset of the page's hubCombat). */
export interface StateBandCombat {
  encounterId: number;
  partyId: number;
  status: string;
  round: number;
  needsInitiative: boolean;
  isMyTurn: boolean;
  currentCombatantName: string | null;
}

export type NavigateTarget = 'survival' | 'spells' | 'stats';

interface Props {
  character: Character;
  /** ALL inventory entries (not location-filtered) — AC is whole-character truth. */
  entries: InventoryEntry[];
  encumbrance: EncumbranceState;
  canEdit: boolean;
  combat: StateBandCombat | null;
  /** Deep link to the encounter (desktop initiative path). */
  combatHref: string | null;
  onNavigate: (tab: NavigateTarget) => void;
  /** Mobile: expand the dock card's inline initiative input. */
  onOpenInitiative: () => void;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  /** Damage while concentrating — the page surfaces the CON-save popup. */
  onConcentrationCheck: (check: ConcentrationCheck) => void;
  /**
   * Signal « effets de sort changés » (cast depuis l'onglet Sorts) : nos
   * effets vivent en état LOCAL hors react-query, et l'écho WS du propre
   * cast est supprimé par l'anti-écho — ce compteur est le seul réveil.
   * Les LEVÉES locales (liftEffect) rechargent déjà d'elles-mêmes.
   */
  effectsVersion: number;
}

export default function CharacterStateBand({
  character,
  entries,
  encumbrance,
  canEdit,
  combat,
  combatHref,
  onNavigate,
  onOpenInitiative,
  onSaved,
  onError,
  onNotice,
  onConcentrationCheck,
  effectsVersion,
}: Props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  // Inline name editing (moved from the old header card)
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const hp = useBandHpEditor({ character, onSaved, onError, onNotice, onConcentrationCheck });
  const { displayHp, displayTemp, hpMax, shaped } = hp;

  // Pinned twin: when the static band scrolls out from under the app header,
  // a compact fixed overlay takes over. The in-flow band NEVER changes height
  // on scroll — a shrinking in-flow band fights the browser's scroll anchoring
  // (the height delta pulls scrollY back below the collapse threshold and the
  // page oscillates, trapping the scroll).
  const [pinned, setPinned] = useState(false);
  const bandEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = bandEndRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setPinned(!entry.isIntersecting), {
      rootMargin: '-64px 0px 0px 0px', // below the 56px app header, one breath
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const level = character.level ?? 1;

  // CA — same computation as the Caractéristiques tab (source localisée).
  // Mémoïsée : computeAC balaie tout l'inventaire (résolutions d'armures
  // magiques incluses) et tournait à CHAQUE render du bandeau — le moindre
  // état local de la page la déclenchait.
  const dexMod = useMemo(() => abilityModifier(character.dexterity ?? 10), [character]);

  const fx = useBandSpellEffects({ character, onSaved, onError, onNotice, effectsVersion });
  const { spellEffects, bearerRows, castRows, setEffectsOpen, targetDisplayName } = fx;

  const activeEffects = useMemo(() => toActiveAcEffects(bearerRows), [bearerRows]);
  const acResult = useMemo(
    () =>
      computeAC(
        entries,
        dexMod,
        fightingStylesOf(character).has('defense'),
        character,
        appLang(),
        activeEffects,
      ),
    [entries, character, dexMod, activeEffects],
  );
  const hasAcOverride =
    character.armorClassOverride !== null && character.armorClassOverride !== undefined;
  const effectiveAC = hasAcOverride ? character.armorClassOverride : acResult.ac;

  // Emplacements : les DEUX pools (multiclassage — le pacte recharge au repos
  // court et vit sa vie à côté de l'incantation).
  const pools = useMemo(() => computeSpellcastingPools(character), [character]);
  const slotsUsed = character.spellSlotsUsed ?? [];
  const pactUsed = character.pactSlotsUsed ?? [];
  const slotRows = pools.spellcasting
    .map((max, i) => ({
      level: i + 1,
      max,
      left: Math.max(0, max - (slotsUsed[i] ?? 0)),
      pact: false,
    }))
    .filter((s) => s.max > 0);
  const pactRows = pools.pact
    .map((max, i) => ({
      level: i + 1,
      max,
      left: Math.max(0, max - (pactUsed[i] ?? 0)),
      pact: true,
    }))
    .filter((s) => s.max > 0);
  const allSlotRows = [...slotRows, ...pactRows];
  const slotsLeft = allSlotRows.reduce((s, r) => s + r.left, 0);
  const slotsTotal = allSlotRows.reduce((s, r) => s + r.max, 0);
  const isCaster = slotsTotal > 0;

  const conditions = character.conditions ?? [];
  const exhaustion = character.exhaustion ?? 0;
  const stateCount =
    conditions.length +
    (exhaustion > 0 ? 1 : 0) +
    (character.raging ? 1 : 0) +
    (character.foodDays > 0 ? 1 : 0) +
    (character.waterDays > 0 ? 1 : 0);

  const commitName = async () => {
    const trimmed = nameDraft.trim();
    setEditingName(false);
    if (!trimmed || trimmed === character.name) return;
    try {
      await api.patch(`/api/characters/${character.id}`, { name: trimmed });
      onNotice(t('band.nom.mis.a.jour'));
      await onSaved();
    } catch {
      onError(t('band.erreur.de.mise.a.jour'));
    }
  };

  return (
    <>
      <section
        aria-label={t('band.etat.du.personnage')}
        data-tuto="band"
        className="-mx-4 px-4 sm:mx-0 sm:px-0 border-b border-parchment-200"
      >
        <div className="py-2 sm:py-2.5 space-y-1.5">
          {/* Identity + vitals — one line on desktop, stacked on mobile */}
          <div className="lg:flex lg:items-center lg:gap-5">
            <div className="flex items-center gap-2 min-w-0 lg:flex-1">
              {character.portraitUrl && (
                <img
                  src={character.portraitUrl}
                  alt=""
                  className="rounded-full object-cover border-2 border-parchment-300 shrink-0 w-9 h-9"
                />
              )}
              <div className="min-w-0 flex-1">
                <h1 className="font-display text-lg sm:text-xl font-bold truncate flex items-center gap-2">
                  {editingName ? (
                    <input
                      type="text"
                      className="font-display text-lg font-bold bg-transparent border-b-2 border-blood-500 outline-none min-w-0 flex-1"
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      onBlur={commitName}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditingName(false);
                      }}
                      autoFocus
                      aria-label={t('band.nom.du.personnage')}
                    />
                  ) : canEdit ? (
                    <button
                      type="button"
                      onClick={() => {
                        setNameDraft(character.name);
                        setEditingName(true);
                      }}
                      className="hover:text-blood-500 transition-colors truncate inline-flex items-center min-h-11"
                      title={t('band.cliquer.pour.renommer')}
                    >
                      {character.name}
                    </button>
                  ) : (
                    <span className="truncate">{character.name}</span>
                  )}
                </h1>
                <p className="text-xs text-ink-500 truncate flex items-center gap-1.5">
                  <span>
                    {classesOf(character).length > 1
                      ? `${classesOf(character)
                          .map((c) => `${classNameLabel(c.classKey)} ${c.level}`)
                          .join(' / ')}`
                      : character.characterClass
                        ? `${classNameLabel(character.characterClass)} ${t('band.niv.level', {
                            level,
                          })}`
                        : t('band.classe.a.definir')}
                    {character.race ? ` · ${character.race}` : ''}
                  </span>
                  {character.concentrating && (
                    <button
                      type="button"
                      onClick={() => onNavigate('survival')}
                      className="shrink-0 hover:scale-110 transition-transform"
                      aria-label={t('band.en.concentration.ouvrir.la.survie')}
                      title={t('band.concentration.en.cours')}
                    >
                      <Glyph name="concentration" />
                    </button>
                  )}
                  {character.raging && (
                    <button
                      type="button"
                      onClick={() => onNavigate('survival')}
                      className="shrink-0 hover:scale-110 transition-transform"
                      aria-label={t('band.en.rage.ouvrir.la.survie')}
                      title={t('band.rage.en.cours')}
                    >
                      <Glyph name="fire" />
                    </button>
                  )}
                  {character.inspiration && (
                    <span
                      className="shrink-0"
                      title={t('band.inspiration')}
                      aria-label={t('band.inspiration.acquise')}
                      role="img"
                    >
                      <Glyph name="spark" />
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Vitals sentence */}
            <div className="flex items-center gap-1.5 mt-1 lg:mt-0 lg:justify-end">
              <span
                className="flex-1 min-w-0 lg:w-56 lg:flex-none"
                title={
                  shaped
                    ? t('band.pv.de.la.forme.animale', {
                        hp: character.currentHp,
                        maxHp: character.maxHp,
                      })
                    : `${t('band.points.de.vie.displayhp.hpmax', { displayHp, hpMax })}${
                        displayTemp > 0 ? t('band.plus.n.temporaires', { displayTemp }) : ''
                      }`
                }
              >
                <HpBar current={displayHp} max={hpMax} temp={displayTemp} size="sm" showText />
              </span>
              {displayTemp > 0 && (
                <Chip tone="blue" title={t('band.pv.temporaires')}>
                  +{displayTemp}
                </Chip>
              )}
              {shaped && (
                <Chip
                  tone="green"
                  title={t('band.pv.reels.du.personnage.character.currenthp', {
                    character_currentHp: character.currentHp,
                    character_maxHp: character.maxHp,
                  })}
                >
                  <Glyph name="wolf" /> {character.currentHp}
                </Chip>
              )}
              {character.currentHp <= 0 && (character.tempHp ?? 0) <= 0 && (
                <Chip tone="red" title={t('band.0.pv.jets.de.sauvegarde.contre')}>
                  {t('band.a.terre')}
                </Chip>
              )}
              {canEdit ? (
                <button
                  type="button"
                  onClick={() =>
                    bearerRows.length > 0 ? setEffectsOpen(true) : onNavigate('stats')
                  }
                  className={`font-mono text-sm font-semibold text-ink-800 bg-parchment-100 border rounded-md px-2 py-1 hover:border-blood-400 transition-colors inline-flex items-center min-h-11 ${
                    bearerRows.length > 0
                      ? 'border-gold-400 ring-1 ring-gold-300 hover:border-gold-500'
                      : 'border-parchment-200'
                  }`}
                  title={
                    bearerRows.length > 0
                      ? t('band.ca.effets.actifs.title', { count: bearerRows.length })
                      : character.armorClassOverride
                        ? t('band.ca.manuelle')
                        : acResult.source
                  }
                  aria-label={t('band.classe.d.armure.effectiveac.ouvrir.les', {
                    effectiveAC,
                  })}
                >
                  <Glyph name="shield" /> {effectiveAC}
                </button>
              ) : (
                <span
                  className={`font-mono text-sm font-semibold text-ink-800 bg-parchment-100 border rounded-md px-2 py-1 ${
                    bearerRows.length > 0
                      ? 'border-gold-400 ring-1 ring-gold-300'
                      : 'border-parchment-200'
                  }`}
                  title={character.armorClassOverride ? t('band.ca.manuelle') : acResult.source}
                >
                  <Glyph name="shield" /> {effectiveAC}
                </span>
              )}
              {slotsTotal > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('spells')}
                  className="font-mono text-sm font-semibold text-gold-700 bg-gold-100/70 border border-gold-300 rounded-md px-2 py-1 hover:border-gold-500 transition-colors inline-flex items-center min-h-11"
                  title={t('band.slotsleft.emplacements.de.sort.disponibles.sur', {
                    slotsLeft: slotsLeft,
                    slotsTotal: slotsTotal,
                  })}
                  aria-label={t('band.slotsleft.emplacements.de.sort.sur.slotstotal', {
                    slotsLeft: slotsLeft,
                    slotsTotal: slotsTotal,
                  })}
                >
                  <Glyph name="spark" /> {slotsLeft}/{slotsTotal}
                </button>
              )}
              {stateCount > 0 && (
                <Chip tone="amber">{t('band.etats.count', { count: stateCount })}</Chip>
              )}
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="shrink-0 w-11 h-11 rounded-lg text-ink-500 hover:bg-parchment-100 transition-colors flex items-center justify-center"
                aria-expanded={expanded}
                aria-label={t('band.details.de.l.etat.du.personnage')}
              >
                {expanded ? '⌃' : '⌄'}
              </button>
            </div>
          </div>

          {/* Combat line — the static copy is the live region (status changes
              announce themselves); the pinned twin stays silent to avoid double
              announcements. Hidden at lg+: the header combat strip (CombatWidget)
              owns the wide-screen combat line — one instrument per surface. */}
          <CombatLine
            combat={combat}
            combatHref={combatHref}
            onNavigate={onNavigate}
            onOpenInitiative={onOpenInitiative}
            isCaster={isCaster}
            live
            className="lg:hidden"
          />

          {/* Encumbrance — the derived display; its multiplier input lives in
            the Caractéristiques tab (Statistiques dérivées). Consequences
            appear only when a tier is breached. */}
          <EncumbranceBar encumbrance={encumbrance} compact />

          {/* Chips d'effets de sort actifs — or = magie. L'override manuel
              GAGNE : chips affichées mais contribution non appliquée (la CA
              affichée reste la CA manuelle), avertissement orange règle.
              v2 : les effets posés SUR AUTRUI par ce personnage s'ajoutent
              en chips « → cible » (role caster) — les chips « Autre » ne
              portent AUCUN delta CA (pense-bête, pas de fiche). */}
          {(bearerRows.length > 0 || castRows.length > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(() => {
                // Chips d'effets IDENTIQUES dans les deux branches (éditable =
                // enveloppées dans le bouton d'ouverture, sinon posées nues) —
                // une seule fabrication, zéro clone.
                const effectChips = (
                  <>
                    {bearerRows.map((row) => (
                      <Chip
                        key={row.id}
                        tone="gold"
                        title={
                          row.expiresOnTurnEnd
                            ? t('band.effet.chip.title.ephemere', {
                                name: row.spellName,
                                mod: effectModLabel(row),
                              })
                            : t('band.effet.chip.title', {
                                name: row.spellName,
                                mod: effectModLabel(row),
                              })
                        }
                      >
                        {effectModLabel(row)} · {row.spellName || t('band.effets.sort')}
                      </Chip>
                    ))}
                    {castRows.map((row) =>
                      row.targetLabel ? (
                        <Chip
                          key={row.id}
                          tone="gold"
                          title={t('band.effet.chip.caster.autre.title', {
                            name: row.spellName,
                            target: row.targetLabel,
                          })}
                        >
                          {row.spellName || t('band.effets.sort')} → {row.targetLabel}
                        </Chip>
                      ) : (
                        <Chip
                          key={row.id}
                          tone="gold"
                          title={t('band.effet.chip.caster.title', {
                            name: row.spellName,
                            mod: effectModLabel(row),
                            target: targetDisplayName(row),
                          })}
                        >
                          {effectModLabel(row)} · {row.spellName || t('band.effets.sort')} →{' '}
                          {targetDisplayName(row)}
                        </Chip>
                      ),
                    )}
                  </>
                );
                return canEdit ? (
                  <button
                    type="button"
                    onClick={() => setEffectsOpen(true)}
                    className="flex flex-wrap items-center gap-1.5 text-left min-h-11 py-1"
                    aria-label={t('band.ca.effets.actifs.count', {
                      count: bearerRows.length + castRows.length,
                    })}
                  >
                    {effectChips}
                  </button>
                ) : (
                  effectChips
                );
              })()}
              {hasAcOverride && (
                <Chip tone="orange" title={t('band.ca.manuelle.effet.non.applique.title')}>
                  {t('band.ca.manuelle.effet.non.applique')}
                </Chip>
              )}
            </div>
          )}

          {/* Expanded detail: states, slots, quick HP + temp edit */}
          {expanded && (
            <div className="border-t border-parchment-200 pt-2 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {conditions.length === 0 && exhaustion === 0 && stateCount === 0 && (
                  <span className="text-xs text-ink-500">{t('band.aucun.etat.actif')}</span>
                )}
                {conditions.map((c) => (
                  <Chip key={c} tone="amber">
                    {conditionLabel(c)}
                  </Chip>
                ))}
                {exhaustion > 0 && (
                  <Chip tone="red" title={t('band.epuisement.malus.cumules.onglet.survie')}>
                    {t('band.epuisement.level', { level: exhaustion })}
                  </Chip>
                )}
                {character.raging && (
                  <Chip tone="red" title={t('band.rage.en.cours')}>
                    <Glyph name="fire" /> {t('band.rage')}
                  </Chip>
                )}
                {character.foodDays > 0 && (
                  <Chip tone="amber" title={t('band.jours.sans.nourriture')}>
                    {t('band.j.sans.nourriture', { days: character.foodDays })}
                  </Chip>
                )}
                {character.waterDays > 0 && (
                  <Chip tone="red" title={t('band.jours.sans.eau')}>
                    {t('band.j.sans.eau', { days: character.waterDays })}
                  </Chip>
                )}
                {character.inspiration && <Chip tone="gold">{t('band.inspiration')}</Chip>}
                {canEdit && stateCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('survival')}
                    className="btn-ghost text-xs px-2 py-1"
                  >
                    {t('band.gerer.les.etats')}
                  </button>
                )}
              </div>
              {slotRows.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-ink-600">{t('band.emplacements')}</span>
                  {allSlotRows.map((r) => (
                    <span
                      key={r.pact ? `p${r.level}` : `s${r.level}`}
                      className={`text-[11px] font-mono px-1.5 py-0.5 rounded border ${
                        r.pact
                          ? 'bg-gold-100 border-gold-300 text-gold-700'
                          : 'bg-parchment-100 border-parchment-200 text-ink-600'
                      }`}
                      title={t('band.r.pact.magie.de.pacte.niveau', {
                        r_pact: r.pact ? t('sorts.magie.de.pacte') : t('sorts.incantation'),
                        r_level: r.level,
                        r_left: r.left,
                        r_max: r.max,
                      })}
                    >
                      {r.pact ? <Glyph name="moon" /> : 'N'}
                      {r.level} {r.left}/{r.max}
                    </span>
                  ))}
                </div>
              )}
              {canEdit && <BandHpEditor hp={hp} />}
            </div>
          )}
        </div>
        {/* Sentinel watched by the IntersectionObserver above: when it slides
          under the app header, the pinned twin takes over. */}
        <div ref={bandEndRef} aria-hidden="true" />
      </section>

      {/* Mini-feuille des effets de sort actifs — portaled par BottomSheet
          (createPortal document.body : le backdrop-blur de .card casserait
          un fixed interne). « Lever » par ligne ≥ 44 px, aria verbal. */}
      <BandEffectsSheet fx={fx} canEdit={canEdit} hasAcOverride={hasAcOverride} />

      {/* Pinned twin — compact fixed overlay; the flow above never resizes. */}
      {pinned && (
        <div className="band-drop fixed top-[calc(var(--app-header-h)+env(safe-area-inset-top))] inset-x-0 z-20">
          <div className="max-w-6xl mx-auto px-4">
            <section
              aria-label={t('band.etat.du.personnage.epingle')}
              className="-mx-4 px-4 sm:mx-0 sm:px-0 bg-parchment-50/95 backdrop-blur border-b border-parchment-200 shadow-md"
            >
              <div className="py-1.5 space-y-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  {character.portraitUrl && (
                    <img
                      src={character.portraitUrl}
                      alt=""
                      className="rounded-full object-cover border-2 border-parchment-300 shrink-0 w-6 h-6"
                    />
                  )}
                  <span className="font-display text-base font-bold truncate min-w-0">
                    {character.name}
                  </span>
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    <span
                      className="w-24 sm:w-28 shrink-0"
                      title={t('band.points.de.vie.displayhp.hpmax', {
                        displayHp: displayHp,
                        hpMax: hpMax,
                      })}
                    >
                      <HpBar
                        current={displayHp}
                        max={hpMax}
                        temp={displayTemp}
                        size="xs"
                        showText
                      />
                    </span>
                    <span
                      className={`font-mono text-sm font-semibold text-ink-800 bg-parchment-100 border rounded-md px-2 py-1 ${
                        spellEffects.length > 0
                          ? 'border-gold-400 ring-1 ring-gold-300'
                          : 'border-parchment-200'
                      }`}
                    >
                      <Glyph name="shield" /> {effectiveAC}
                    </span>
                    {slotsTotal > 0 && (
                      <span className="font-mono text-sm font-semibold text-gold-700 bg-gold-100/70 border border-gold-300 rounded-md px-2 py-1">
                        <Glyph name="spark" /> {slotsLeft}/{slotsTotal}
                      </span>
                    )}
                    {stateCount > 0 && (
                      <Chip tone="amber">{t('band.etats.count', { count: stateCount })}</Chip>
                    )}
                  </div>
                </div>
                <CombatLine
                  combat={combat}
                  combatHref={combatHref}
                  onNavigate={onNavigate}
                  onOpenInitiative={onOpenInitiative}
                  isCaster={isCaster}
                  className="lg:hidden"
                />
              </div>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
