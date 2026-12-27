// déplacement pur depuis CharacterSpellsTab.tsx (ratchet R1)
import {
  type Character,
  classesOf,
  DND_CLASSES,
  type Spell,
  SPELL_SCHOOL_LABELS_FR,
  type SpellSchool,
} from '@table-sync/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { Glyph } from '../components/Glyph';
import { SpellProse } from '../components/SpellProse';
import { ErrorMsg, SkeletonRegion } from '../components/ui';
import { classNameLabel, schoolLabel } from '../i18n/labels';
import { PAGE_SIZE, SCHOOL_DOT } from './CharacterSpellsTab-lib';
import {
  SpellMetaLine,
  SpellRowSkeleton,
  SpellStatBadges,
  TableSpellBadge,
} from './CharacterSpellsTab-details';

export function useSpellCatalog(
  character: Character,
  charId: number,
  firstCasting: { name: string } | null,
  fetchCharSpells: () => Promise<void>,
  onSaved: () => Promise<void>,
  onError: (msg: string) => void,
) {
  const { t } = useTranslation();
  // Catalog browser
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [catalogLevel, setCatalogLevel] = useState<string>('');
  const [catalogSchool, setCatalogSchool] = useState<string>('');
  // « Toutes les classes » par défaut : chercher par nom ne doit pas dépendre
  // des classes de la fiche (sinon un sort de Magicien cherché depuis la
  // fiche du Druide donne « aucun sort trouvé » sans explication).
  const [catalogClass, setCatalogClass] = useState<string>('');
  const [catalogSpells, setCatalogSpells] = useState<Spell[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogOffset, setCatalogOffset] = useState(0);
  const [addingSpellId, setAddingSpellId] = useState<number | null>(null);

  // Debounce search input (same pattern as items catalog)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(catalogSearch), 300);
    return () => clearTimeout(t);
  }, [catalogSearch]);

  // Fetch catalog with filters
  const fetchCatalog = useCallback(
    async (offset = 0) => {
      setCatalogLoading(true);
      setCatalogError(false);
      try {
        const params: Record<string, string | number> = { limit: PAGE_SIZE, offset };
        // Scope groupe (Q4a) : les sorts de la table fusionnent dans le catalogue.
        if (character.partyId) params.partyId = character.partyId;
        if (catalogClass) params.class = catalogClass;
        if (catalogLevel !== '') params.level = catalogLevel;
        if (catalogSchool) params.school = catalogSchool;
        if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
        const res = await api.get('/api/spells', { params });
        setCatalogSpells(res.data.spells);
        setCatalogTotal(res.data.total);
        setCatalogOffset(offset);
      } catch {
        setCatalogSpells([]);
        setCatalogTotal(0);
        setCatalogError(true);
      } finally {
        setCatalogLoading(false);
      }
    },
    [catalogClass, catalogLevel, catalogSchool, debouncedSearch, character.partyId],
  );

  // Only fetch when there's a search query or active filters — don't preload all spells
  const hasQuery = !!(
    debouncedSearch.trim() ||
    catalogLevel !== '' ||
    catalogSchool ||
    catalogClass
  );

  useEffect(() => {
    if (hasQuery) {
      fetchCatalog(0);
    } else {
      setCatalogSpells([]);
      setCatalogTotal(0);
    }
  }, [fetchCatalog, hasQuery]);

  const addSpell = async (spellId: number) => {
    setAddingSpellId(spellId);
    // Classe d'origine : le filtre actif du grimoire s'il désigne UNE classe
    // de la fiche, sinon la première classe incantatrice (multiclassage).
    const own = classesOf(character);
    const source =
      own.length === 1
        ? own[0].classKey
        : catalogClass && own.some((c) => c.classKey === catalogClass)
          ? catalogClass
          : (firstCasting?.name ?? own[0]?.classKey ?? null);
    try {
      await api.post(`/api/characters/${charId}/spells`, { spellId, classSource: source });
      await fetchCharSpells();
      await onSaved();
    } catch (err) {
      onError(
        err instanceof Error && err.message.includes('UNIQUE')
          ? t('sorts.sort.deja.connu')
          : t('sorts.erreur.lors.de.l.ajout.du.sort'),
      );
    } finally {
      setAddingSpellId(null);
    }
  };
  return {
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
  };
}

// ---------- Spell catalog browser ----------

export function SpellCatalog({
  spells,
  total,
  loading,
  error,
  offset,
  search,
  level,
  school,
  selectedClass,
  addingSpellId,
  knownSpellIds,
  castingMod,
  profBonus,
  isCaster,
  charLevel,
  attackBonus,
  character,
  modForClass,
  knownClassSources,
  onSearch,
  onLevel,
  onSchool,
  onClass,
  onAdd,
  onRetry,
  onLoadMore,
}: {
  spells: Spell[];
  total: number;
  loading: boolean;
  error: boolean;
  offset: number;
  search: string;
  level: string;
  school: string;
  selectedClass: string;
  addingSpellId: number | null;
  knownSpellIds: Set<number>;
  castingMod: number;
  profBonus: number;
  isCaster: boolean;
  charLevel: number;
  /** Bonus d'attaque des objets imprégnés tenus (Focaliseur arcanique amélioré). */
  attackBonus: number;
  character: Character;
  /** Modificateur d'incantation d'une classe du personnage (repli : premier
   *  lanceur) — aligne DD/attaque des badges sur la classe du filtre. */
  modForClass: (cls: string) => number;
  /** Source de classe enregistrée des sorts connus (sans filtre sélectionné,
   *  les badges d'un sort connu suivent SA classe, revue #272). */
  knownClassSources: Map<number, string | null>;
  onSearch: (v: string) => void;
  onLevel: (v: string) => void;
  onSchool: (v: string) => void;
  onClass: (v: string) => void;
  onAdd: (id: number) => void;
  onRetry: () => void;
  onLoadMore: () => void;
}) {
  const { t } = useTranslation();
  const [expandedSpellId, setExpandedSpellId] = useState<number | null>(null);

  return (
    <div className="space-y-3">
      {/* Filters */}
      <div className="space-y-2">
        <input
          type="text"
          className="input"
          placeholder={t('sorts.rechercher.un.sort')}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
        />
        <select
          className="input py-1.5 text-sm w-full"
          value={selectedClass}
          onChange={(e) => onClass(e.target.value)}
          aria-label={t('sorts.filtrer.par.classe')}
        >
          <option value="">{t('sorts.toutes.classes')}</option>
          {DND_CLASSES.map((c) => (
            <option key={c.name} value={c.name}>
              {classNameLabel(c.name)}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <select
            className="input py-1.5 text-sm flex-1"
            value={level}
            onChange={(e) => onLevel(e.target.value)}
            aria-label={t('sorts.filtrer.par.niveau')}
          >
            <option value="">{t('sorts.tous.niveaux')}</option>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => (
              <option key={l} value={String(l)}>
                {l === 0 ? t('sorts.tours.de.magie') : t('sorts.niveau.level', { level: l })}
              </option>
            ))}
          </select>
          <select
            className="input py-1.5 text-sm flex-1"
            value={school}
            onChange={(e) => onSchool(e.target.value)}
            aria-label={t('sorts.filtrer.par.ecole')}
          >
            <option value="">{t('sorts.toutes.ecoles')}</option>
            {Object.entries(SPELL_SCHOOL_LABELS_FR).map(([key]) => (
              <option key={key} value={key}>
                {schoolLabel(key as SpellSchool)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Results */}
      {error ? (
        <div className="space-y-2 py-2">
          <ErrorMsg message={t('sorts.impossible.de.charger.le.grimoire')} />
          <button
            type="button"
            onClick={onRetry}
            className="btn-ghost text-blood-500 text-sm px-3 py-1.5"
          >
            {t('sorts.reessayer')}
          </button>
        </div>
      ) : loading ? (
        <SkeletonRegion label={t('sorts.chargement.du.grimoire')} className="space-y-1.5">
          {[0, 1, 2].map((i) => (
            <SpellRowSkeleton key={i} />
          ))}
        </SkeletonRegion>
      ) : spells.length === 0 ? (
        search.trim() || level !== '' || school ? (
          <p className="text-sm text-ink-400 italic text-center py-4">
            {t('sorts.aucun.sort.trouve')}
          </p>
        ) : (
          <div className="text-center py-8 space-y-1">
            <p className="text-3xl">
              <Glyph name="note" />
            </p>
            <p className="text-sm text-ink-400">{t('sorts.recherchez.un.sort')}</p>
            <p className="text-xs text-ink-400">{t('sorts.tapez.le.nom.d.un.sort')}</p>
          </div>
        )
      ) : (
        <>
          <p className="text-xs text-ink-400">{t('sorts.total.sort.s', { total: total })}</p>
          <ul className="space-y-1.5">
            {spells.map((spell) => {
              const isExpanded = expandedSpellId === spell.id;
              const isKnown = knownSpellIds.has(spell.id);
              const name = spell.name;
              return (
                <li
                  key={spell.id}
                  className="bg-parchment-50 rounded-lg border border-parchment-200 overflow-hidden"
                >
                  <div className="flex items-center gap-1 pl-2 pr-1.5 py-1 min-h-[48px]">
                    <span
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        SCHOOL_DOT[spell.school] ?? 'bg-parchment-400'
                      }`}
                      title={schoolLabel(spell.school as SpellSchool) ?? spell.school}
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      onClick={() => setExpandedSpellId(isExpanded ? null : spell.id)}
                      className="min-w-0 flex-1 text-left px-1"
                      aria-expanded={isExpanded}
                    >
                      <span className="font-medium text-sm text-ink-800 block truncate">
                        {name}
                      </span>
                      {spell.source === 'custom' && <TableSpellBadge />}
                      <span className="flex items-center gap-1.5 text-xs text-ink-400 min-w-0">
                        <span className="shrink-0">
                          {spell.level === 0
                            ? t('sorts.tour')
                            : t('sorts.niv.level', { level: spell.level })}
                        </span>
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
                      onClick={() => onAdd(spell.id)}
                      disabled={isKnown || addingSpellId === spell.id}
                      aria-label={isKnown ? t('sorts.sort.deja.connu') : undefined}
                      className="text-xs px-2.5 py-2 rounded-lg bg-blood-600 text-white hover:bg-blood-700 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition-colors"
                    >
                      {isKnown ? (
                        <Glyph name="check" />
                      ) : addingSpellId === spell.id ? (
                        '…'
                      ) : (
                        t('sorts.ajouter')
                      )}
                    </button>
                  </div>
                  {isExpanded && (
                    <div className="px-3 pb-3 pt-2 border-t border-parchment-200 text-xs text-ink-600 space-y-2 bg-parchment-50">
                      <SpellProse spell={spell} />
                      {(() => {
                        // Sans filtre, un sort CONNU garde sa classe
                        // enregistrée (bi-lanceur : bon modificateur).
                        const known = knownClassSources.get(spell.id) ?? null;
                        const cls = selectedClass || known;
                        return (
                          <SpellStatBadges
                            spell={spell}
                            castingMod={cls ? modForClass(cls) : castingMod}
                            profBonus={profBonus}
                            isCaster={isCaster}
                            charLevel={charLevel}
                            character={character}
                            classSource={cls}
                            attackBonus={attackBonus}
                          />
                        );
                      })()}
                      <SpellMetaLine spell={spell} />
                      {spell.classes.length > 0 && (
                        <p className="text-ink-400">
                          {t('sorts.classes')} {spell.classes.map(classNameLabel).join(', ')}
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {offset + PAGE_SIZE < total && (
            <button
              type="button"
              onClick={onLoadMore}
              className="btn-ghost text-ink-700 w-full text-sm py-2"
            >
              {t('sorts.charger.plus', { remaining: total - offset - PAGE_SIZE })}
            </button>
          )}
        </>
      )}
    </div>
  );
}
