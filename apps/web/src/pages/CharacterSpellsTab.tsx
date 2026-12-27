/**
 * Sorts tab — « Grimoire en ordre de bataille » :
 * bandeau de lanceur (DD/attaque/carac), rail d'emplacements à perles,
 * liste par niveau avec écho d'emplacements et filtre Préparés, grimoire.
 */

import {
  abilityModifier,
  type Character,
  type CharacterFeature,
  type CharacterSpell,
  classesOf,
  computeSpellcastingPools,
  findClass,
  formatModifier,
  infusedFocusAttackBonus,
  invocationIdsOf,
  preparedLimits,
  proficiencyBonus,
  spellSaveDC,
} from '@table-sync/shared';
import { Glyph } from '../components/Glyph';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import CastSpellSheet from '../components/CastSpellSheet';
import { BottomSheet } from '../components/ui';
import { abilityShort, classNameLabel } from '../i18n/labels';
import {
  fetchSpellEffects,
  type SpellEffectRow,
  type TargetableMember,
  toActiveAcEffects,
} from '../spellEffects';
import { useResyncOnReconnect } from '../sync';
import {
  atWillSpellSlugs,
  buildFreeCastMap,
  hasBonusSpellSource,
} from './character/spellcastingBonus';

import { type DomainSpell, PAGE_SIZE, type Props } from './CharacterSpellsTab-lib';
import { useSpellCasting } from './CharacterSpellsTab-cast';
import { SpellCatalog, useSpellCatalog } from './CharacterSpellsTab-catalog';
import { KnownSpellsPanel } from './CharacterSpellsTab-known';
import { SlotRail } from './CharacterSpellsTab-slots';

export default function CharacterSpellsTab({
  character,
  charId,
  onSaved,
  onError,
  onWarn,
  onEffectsChanged,
  currentEffectiveAc,
  heldItems,
}: Props) {
  const { t } = useTranslation();
  const [charSpells, setCharSpells] = useState<CharacterSpell[]>([]);
  const [loadingSpells, setLoadingSpells] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [domainSpells, setDomainSpells] = useState<DomainSpell[]>([]);
  // Traits du personnage (compteurs free-cast / Arcanum + ids de manifestations
  // pour les sorts à volonté) — même régime de chargement que les sorts.
  const [features, setFeatures] = useState<CharacterFeature[]>([]);

  // Expanded spell detail (by character_spell link id or catalog spell id)
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // List filter for prepared-spell classes: all spells or the combat-ready set.
  // #187 : le dernier choix du joueur est MÉMORISÉ (localStorage) — à
  // l'arrivée sur l'onglet, on restaure sa préférence ; première visite
  // seulement, le défaut est « Préparés » si la fiche en a (combat : liste
  // prête d'emblée). Repli : zéro sort préparé, classe sans préparation
  // (ex. Occultiste) ou préférence périmée (autre perso sans cette classe)
  // → « Tous ».
  const FILTER_STORAGE_KEY = 'dnd-inv-spells-filter';
  const [listFilter, setListFilter] = useState<string>(() => {
    try {
      return localStorage.getItem(FILTER_STORAGE_KEY) ?? 'all';
    } catch {
      return 'all';
    }
  });
  // Persiste le choix : chaque clic devient la nouvelle préférence.
  const setListFilterAndPersist = useCallback((next: string) => {
    setListFilter(next);
    try {
      localStorage.setItem(FILTER_STORAGE_KEY, next);
    } catch {
      /* quota/privacy mode : la préférence ne survit simplement pas */
    }
  }, []);
  // Le défaut « Préparés » ne s'applique qu'une fois, et SEULEMENT si aucune
  // préférence n'était stockée : après, la liste suit les clics du joueur.
  const defaultFilterApplied = useRef(localStorage.getItem(FILTER_STORAGE_KEY) !== null);

  // Post-cast feedback: row flash (row-flash animation, cleared after 1.3 s)
  const [flashRowId, setFlashRowId] = useState<number | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Two-step « Oublier » confirm (4 s auto-revert, same pattern as inventory)
  const [confirmForgetId, setConfirmForgetId] = useState<number | null>(null);
  const forgetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
      if (forgetTimer.current) clearTimeout(forgetTimer.current);
    },
    [],
  );

  const flashRow = (rowId: number | null) => {
    if (!rowId) return;
    setFlashRowId(rowId);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashRowId(null), 1300);
  };

  const armForget = (linkId: number) => {
    setConfirmForgetId(linkId);
    if (forgetTimer.current) clearTimeout(forgetTimer.current);
    forgetTimer.current = setTimeout(() => setConfirmForgetId(null), 4000);
  };

  const cancelForget = () => {
    setConfirmForgetId(null);
    if (forgetTimer.current) clearTimeout(forgetTimer.current);
  };

  // Objet imprégné tenu (Focaliseur arcanique amélioré) : bonus d'attaque avec un sort.
  const focusBonus = infusedFocusAttackBonus(heldItems ?? []);

  // Multiclassage (SRD 5.1) : deux pools — Incantation (table de
  // l'incantateur multiclassé) et Magie de pacte (Occultiste, recharge au
  // repos court). Une fiche mono-classe garde UN rail, sans étiquette.
  const pools = computeSpellcastingPools(character);
  const slots = pools.spellcasting;
  const pactSlots = pools.pact;
  const showSpellRail = slots.some((n) => n > 0);
  const showPactRail = pools.hasPact;
  const railsLabeled = showSpellRail && showPactRail;
  const isCaster = showSpellRail || showPactRail;

  const level = character.level ?? 1;
  const profBonus = proficiencyBonus(level);
  const slotsUsed = character.spellSlotsUsed ?? [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const pactUsed = character.pactSlotsUsed ?? [0, 0, 0, 0, 0, 0, 0, 0, 0];

  // Une ligne de lanceur par classe incantatrice : DD et attaque par classe
  // (chaque sort suit la caractéristique de SA classe — SRD multiclassage).
  const castingLines = classesOf(character)
    .map((entry) => {
      const info = findClass(entry.classKey);
      if (!info?.spellcastingAbility) return null;
      const score = (character[info.spellcastingAbility as keyof Character] as number) ?? 10;
      const mod = abilityModifier(score);
      return {
        name: info.name,
        ability: info.spellcastingAbility,
        mod,
        dc: spellSaveDC(mod, profBonus),
        atk: formatModifier(mod + profBonus + focusBonus),
      };
    })
    .filter((l): l is NonNullable<typeof l> => l !== null);
  const firstCasting = castingLines[0] ?? null;
  const castingMod = firstCasting?.mod ?? 0;
  const modForSpell = (classSource: string | null): number => {
    if (!classSource) return castingMod;
    return castingLines.find((l) => l.name === classSource)?.mod ?? castingMod;
  };
  const isMultiClass = classesOf(character).length > 1;

  // Limites de préparation PAR CLASSE (chacune comme si mono-classe — SRD
  // multiclassage) ; les sorts de domaine restent toujours préparés et hors
  // limite. Chaque segment du filtre porte le compteur de sa classe.
  const limits = preparedLimits(character);
  const domainIds = new Set(domainSpells.map((sp) => sp.id));
  const preparedCountFor = (classKey: string) =>
    charSpells.filter(
      (cs) =>
        // Tours de magie (niveau 0) : toujours lançables, jamais « préparés » —
        // ils ne consomment pas la limite (SRD). Comme les sorts de domaine.
        cs.spell.level > 0 &&
        cs.prepared &&
        !domainIds.has(cs.spell.id) &&
        cs.classSource === classKey,
    ).length;

  // Fetch character's known spells + features (manifestations : compteurs,
  // sorts à volonté) — une seule passe, même régime d'erreur calme.
  const fetchCharSpells = useCallback(async () => {
    setLoadError(false);
    try {
      const res = await api.get(`/api/characters/${charId}/spells`);
      // API returns { spells: CharacterSpell[] } — extract the array
      const data = res.data?.spells ?? res.data ?? [];
      setCharSpells(Array.isArray(data) ? data : []);
    } catch {
      setLoadError(true);
    } finally {
      setLoadingSpells(false);
    }
    try {
      const res = await api.get(`/api/characters/${charId}/features`);
      setFeatures(res.data?.features ?? []);
    } catch {
      setFeatures([]);
    }
  }, [charId]);

  useEffect(() => {
    fetchCharSpells();
  }, [fetchCharSpells]);
  // Rattrapage de reconnexion : onglet à état local — les sorts appris se
  // rechargent silencieusement après un trou de connexion.
  useResyncOnReconnect(fetchCharSpells);

  // #187 : première visite seulement (aucune préférence stockée) — défaut
  // « Préparés » si la fiche en a. Visites suivantes : la préférence
  // restaurée peut être PÉRIMÉE (autre perso, classe absente) — l'effet
  // la valide et rabat sur « Tous » si la classe n'existe plus ici.
  // Zéro préparé → repli « Tous » (l'astuce « Touchez une étoile… » n'a de
  // sens que si le joueur voit les ☆). Multiclassage : la classe qui a des
  // sorts préparés, sinon rien.
  useEffect(() => {
    if (loadingSpells || defaultFilterApplied.current) return;
    defaultFilterApplied.current = true;
    // Même sémantique que le compteur : un tour de magie n'est jamais
    // « préparé » (SRD) — il ne suffit pas à armer le filtre.
    const preparedClasses = new Set(
      charSpells.filter((cs) => cs.prepared && cs.spell.level > 0).map((cs) => cs.classSource),
    );
    const target = limits.find((l) => preparedClasses.has(l.classKey)) ?? null;
    // Préférence restaurée : ne la garde que si sa classe existe sur CE perso
    const restoredClass = listFilter.startsWith('prep:')
      ? listFilter.slice(5)
      : listFilter === 'all'
        ? 'all'
        : null;
    if (restoredClass !== null && restoredClass !== 'all') {
      if (!limits.some((l) => l.classKey === restoredClass)) setListFilterAndPersist('all');
    } else if (target) {
      setListFilterAndPersist(`prep:${target.classKey}`);
    }
    // limits est dérivé du personnage (props), charSpells/loadingSpells de
    // fetchCharSpells : au premier passage où la liste est prête, tout est
    // déjà résolu — les accès sont volontairement hors deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingSpells, charSpells]);

  // ---------- Effets de sort sur la CA (v1) ----------
  // Une requête au montage (cache état local, pas de react-query — même
  // régime que le reste de l'onglet). Refetch après un cast : le POST
  // d'effet vient de passer (ou échouer) et l'annonce « CA X → Y » de la
  // feuille suivante part de la CA réelle.
  const [spellEffects, setSpellEffects] = useState<SpellEffectRow[]>([]);
  const reloadEffects = useCallback(async () => {
    setSpellEffects(await fetchSpellEffects(charId));
  }, [charId]);
  useEffect(() => {
    void reloadEffects();
  }, [reloadEffects]);

  // ---------- Cibles du picker (v2 ciblage) ----------
  // Les membres non cachés du groupe avec leur CA effective : UNE requête
  // sur le roster-overview existant (le MD l'utilise déjà — il sert la CA
  // calculée de chaque fiche, effets de sort inclus) + le détail de groupe
  // pour les méta classe/niveau. Silencieux en échec : le picker retombe
  // sur « Moi » + « Autre », la feuille reste utilisable.
  const [targets, setTargets] = useState<TargetableMember[]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [overviewRes, partyRes] = await Promise.all([
          api.get(`/api/parties/${character.partyId}/roster-overview`),
          api.get(`/api/parties/${character.partyId}/characters`),
        ]);
        if (!alive) return;
        const overview: Array<{ characterId: number; ac: number | null }> =
          overviewRes.data?.overview ?? [];
        const acById = new Map(overview.map((o) => [o.characterId, o.ac]));
        const chars: Array<{
          id: number;
          name: string;
          hidden?: boolean;
          portraitUrl?: string | null;
          dexterity?: number | null;
          level?: number | null;
          characterClass?: string | null;
          classes?: Array<{ classKey: string; level: number }>;
        }> = partyRes.data?.characters ?? [];
        setTargets(
          chars
            .filter((c) => c.id !== charId && !c.hidden)
            .map((c) => ({
              id: c.id,
              name: c.name,
              portraitUrl: c.portraitUrl ?? null,
              meta:
                (c.classes && c.classes.length > 1
                  ? c.classes.map((e) => `${classNameLabel(e.classKey)} ${e.level}`).join(' / ')
                  : c.characterClass
                    ? `${classNameLabel(c.characterClass)} ${c.level ?? ''}`.trim()
                    : '') || '',
              ac: acById.get(c.id) ?? null,
              dexMod: abilityModifier(c.dexterity ?? 10),
            })),
        );
      } catch {
        if (alive) setTargets([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [character.partyId, charId]);

  // Always-prepared bonus spells: cleric domain, druid circle terrain,
  // paladin oath, artificer specialist (derived — refetched with the character)
  const hasBonusSource = hasBonusSpellSource(character);
  useEffect(() => {
    if (!hasBonusSource) {
      setDomainSpells([]);
      return;
    }
    let alive = true;
    api
      .get(`/api/characters/${charId}/domain-spells`)
      .then((res) => {
        if (alive) setDomainSpells(res.data.spells ?? []);
      })
      .catch(() => {
        if (alive) setDomainSpells([]);
      });
    return () => {
      alive = false;
    };
    // Note de dépendances (ex-suppression Biome) : character.level is a deliberate extra dep — domain spells are refetched on level-up.
  }, [hasBonusSource, charId, character.level]);

  // Catalog browser : état + requêtes déplacés verbatim dans le hook compagnon
  // (CharacterSpellsTab-catalog.tsx) — l’appel reste à la place de l’effet
  // debounce d’origine : l’ordre des effets est préservé.
  const {
    catalogOpen,
    setCatalogOpen,
    catalogSpells,
    catalogTotal,
    catalogLoading,
    catalogError,
    catalogOffset,
    catalogSearch,
    setCatalogSearch,
    catalogLevel,
    setCatalogLevel,
    catalogSchool,
    setCatalogSchool,
    catalogClass,
    setCatalogClass,
    addingSpellId,
    fetchCatalog,
    addSpell,
  } = useSpellCatalog(character, charId, firstCasting, fetchCharSpells, onSaved, onError);

  const removeSpell = async (linkId: number) => {
    cancelForget();
    try {
      await api.delete(`/api/character-spells/${linkId}`);
      if (expandedId === linkId) setExpandedId(null);
      await fetchCharSpells();
      await onSaved();
    } catch {
      onError(t('sorts.erreur.lors.de.la.suppression'));
    }
  };

  const togglePrepared = async (linkId: number, prepared: boolean) => {
    try {
      await api.patch(`/api/character-spells/${linkId}`, { prepared: !prepared });
      await fetchCharSpells();
    } catch {
      onError(t('sorts.erreur.de.mise.a.jour'));
    }
  };
  // Group spells by level — prepared spells first, then alphabetical.
  // Domain spells (not already in the spellbook) join as always-prepared rows.
  // « Préparés » keeps cantrips (always castable) plus prepared/domain spells.
  const knownIds = new Set(charSpells.map((cs) => cs.spell.id));
  const domainOnly: CharacterSpell[] = domainSpells
    .filter((sp) => !knownIds.has(sp.id))
    .map((sp) => ({
      id: 1_000_000 + sp.id, // synthetic link id, never in the DB
      characterId: Number(charId),
      spell: sp,
      prepared: true,
      // Classe d'origine portée par la route (domaine de clerc, cercle de
      // druide, serment de paladin) — sans elle, un bi-lanceur affichait le
      // mod de sa première classe (revue #272).
      classSource: sp.sourceClass ?? 'Clerc',
      source: null,
      sortOrder: 0,
      addedAt: '',
    }));
  const allRows = [...charSpells, ...domainOnly];
  // ---------- Lancers sans emplacement : manifestations occultes, Arcanum,
  // à volonté, capacités du catalogue (spécialité d'artificier, Objet de
  // stockage) — la carte se bâtit sur TOUTES les lignes, sorts toujours
  // préparés compris. ----------
  const invIds = invocationIdsOf(features);
  const atWillSlugs = atWillSpellSlugs(invIds);
  const freeCastMap = buildFreeCastMap(character, features, charSpells, allRows);
  // Badge « à volonté » sur une ligne du grimoire : manifestation connue.
  const isAtWillSpell = (cs: CharacterSpell) => atWillSlugs.has(cs.spell.srdIndex);
  // Filtre « Préparés » PAR CLASSE (multiclassage) : tours de magie, sorts de
  // domaine et sorts préparés de la classe choisie.
  const prepFilterClass = listFilter.startsWith('prep:') ? listFilter.slice(5) : null;
  const visibleRows =
    prepFilterClass !== null
      ? allRows.filter(
          (cs) =>
            cs.spell.level === 0 ||
            domainIds.has(cs.spell.id) ||
            (cs.prepared && (cs.classSource ?? firstCasting?.name) === prepFilterClass),
        )
      : allRows;
  const spellsByLevel = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
    .map((lvl) => ({
      level: lvl,
      spells: visibleRows
        .filter((cs) => cs.spell.level === lvl)
        .sort(
          (a, b) =>
            Number(b.prepared) - Number(a.prepared) ||
            (a.spell.name ?? a.spell.name).localeCompare(b.spell.name ?? b.spell.name, 'fr'),
        ),
    }))
    .filter((g) => g.spells.length > 0);

  // Casting + emplacements : déplacés verbatim dans le hook compagnon
  // (CharacterSpellsTab-cast.ts) — l’appel reste avant le retour hâtif
  // « non-lanceur » pour préserver l’ordre des hooks.
  const {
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
  } = useSpellCasting({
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
  });

  if (!isCaster && charSpells.length === 0) {
    return (
      <div className="card p-8 text-center space-y-3">
        <p className="text-4xl">
          <Glyph name="spark" />
        </p>
        <p className="text-ink-500">{t('sorts.cette.classe.ne.lance.pas.de')}</p>
        <p className="text-xs text-ink-400">{t('sorts.definissez.une.classe.de.lanceur.de')}</p>
      </div>
    );
  }

  // Shared catalog props
  const catalogProps = {
    spells: catalogSpells,
    total: catalogTotal,
    loading: catalogLoading,
    error: catalogError,
    offset: catalogOffset,
    search: catalogSearch,
    level: catalogLevel,
    school: catalogSchool,
    selectedClass: catalogClass,
    addingSpellId,
    knownSpellIds: new Set(charSpells.map((cs) => cs.spell.id)),
    // Source de classe des sorts connus : sans filtre, le catalogue affiche
    // le modificateur de la classe ENREGISTRÉE (pas de la 1re classe). Depuis
    // allRows pour inclure les sorts bonus synthétiques (revue #272).
    knownClassSources: new Map(allRows.map((cs) => [cs.spell.id, cs.classSource])),
    castingMod,
    profBonus,
    isCaster,
    character,
    modForClass: modForSpell,
    charLevel: level,
    attackBonus: focusBonus,
    onSearch: setCatalogSearch,
    onLevel: setCatalogLevel,
    onSchool: setCatalogSchool,
    onClass: setCatalogClass,
    onAdd: addSpell,
    onRetry: () => fetchCatalog(catalogOffset),
    onLoadMore: () => fetchCatalog(catalogOffset + PAGE_SIZE),
  };
  // Panneau « Sorts connus » : JSX déplacé verbatim dans le compagnon
  // CharacterSpellsTab-known.tsx — mêmes bindings, motif catalogProps.
  const knownProps = {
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
  };

  return (
    <div className="space-y-4">
      {/* Caster resources: save DC line + slot rail */}
      {isCaster && (
        <section className="card p-4 sm:p-5 space-y-2.5" data-tuto="sorts-emplacements">
          <div className="flex items-center justify-between gap-2">
            <h2 className="section-title">{t('sorts.emplacements.de.sort')}</h2>
            <button
              type="button"
              onClick={restoreAll}
              className="text-xs text-blood-500 hover:underline px-1.5 py-1.5 -mr-1.5"
            >
              {t('sorts.restaurer.tout')}
            </button>
          </div>
          {castingLines.length > 0 &&
            (castingLines.length === 1 ? (
              <p className="text-xs text-ink-500">
                {t('sorts.dd')}{' '}
                <span className="font-mono font-semibold">{castingLines[0].dc}</span> ·{' '}
                {t('sorts.attaque')}{' '}
                <span className="font-mono font-semibold">{castingLines[0].atk}</span> ·{' '}
                {abilityShort(castingLines[0].ability)}
              </p>
            ) : (
              <p className="text-xs text-ink-500 leading-relaxed">
                {castingLines
                  .map(
                    (l) =>
                      `${classNameLabel(l.name)} : ${t('sorts.dd')} ${l.dc} · ${t('sorts.att')} ${l.atk} · ${abilityShort(l.ability)}`,
                  )
                  .join(' — ')}
              </p>
            ))}
          {showSpellRail && (
            <SlotRail
              slots={slots}
              slotsUsed={slotsUsed}
              onSpend={spendSlot}
              onRestore={restoreSlot}
              label={railsLabeled ? t('sorts.incantation') : null}
            />
          )}
          {showPactRail && (
            <SlotRail
              slots={pactSlots}
              slotsUsed={pactUsed}
              onSpend={spendPact}
              onRestore={restorePact}
              label={railsLabeled ? t('sorts.magie.de.pacte') : null}
              tone="gold"
              note={t('sorts.recharge.au.repos.court')}
            />
          )}
        </section>
      )}

      {/* Two-column layout on desktop: known spells (left) + catalog (right) */}
      <div className="grid lg:grid-cols-[3fr_2fr] gap-4 items-start min-w-0">
        <KnownSpellsPanel {...knownProps} />

        {/* Desktop: catalog panel always visible on the right */}
        <section className="hidden lg:block space-y-3">
          <h2 className="section-title">{t('sorts.grimoire')}</h2>
          <div className="card p-4 space-y-3 max-h-[70vh] overflow-y-auto">
            <SpellCatalog {...catalogProps} />
          </div>
        </section>
      </div>

      {/* Mobile: catalog as bottom sheet */}
      <BottomSheet
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        title={t('sorts.grimoire')}
      >
        <SpellCatalog {...catalogProps} />
      </BottomSheet>

      {/* Cast sheet (portal — works above any stacking context) */}
      {castingSpell && (
        <CastSpellSheet
          spell={castingSpell}
          slots={slots}
          slotsUsed={slotsUsed}
          pactSlots={pactSlots}
          pactUsed={pactUsed}
          castingMod={modForSpell(
            // Toutes les rangées : les sorts de domaine portent un id
            // synthétique absent de charSpells (revue #272).
            allRows.find((cs) => cs.id === castingRowId)?.classSource ?? null,
          )}
          profBonus={profBonus}
          charLevel={level}
          character={character}
          invocationIds={invIds}
          freeCasts={freeCastMap}
          classSource={allRows.find((cs) => cs.id === castingRowId)?.classSource ?? null}
          attackBonus={focusBonus}
          activeAcEffects={
            character.armorClassOverride == null ? toActiveAcEffects(spellEffects) : undefined
          }
          currentEffectiveAc={currentEffectiveAc}
          dexMod={abilityModifier(character.dexterity ?? 10)}
          concentrating={!!character.concentrating}
          targets={targets}
          onClose={() => {
            setCastingSpell(null);
            setCastingRowId(null);
          }}
          onCast={castSpell}
        />
      )}
    </div>
  );
}
