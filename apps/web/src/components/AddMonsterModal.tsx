/**
 * Modal for searching the bestiary and adding a monster (group) to an encounter.
 * Debounced search calls /api/monsters (DB-filtered). Shows a mini stat preview
 * on selection. Lets the GM set a count for grouped monsters, a display name
 * (« Frêne » sur un bloc de stats de Soldat — le payload accepte `name` depuis
 * l'origine) and the camp (SidePick — allié par le même geste).
 */

import type { CombatantSide, MonsterSummary } from '@table-sync/shared';
import { formatCR } from '@table-sync/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../api';
import { monsterSizeLabel, monsterTypeLabel } from '../i18n/labels';
import { Glyph } from './Glyph';
import MaskNameToggle from './MaskNameToggle';
import SidePick from './SidePick';
import { TableBadge } from './TableBadge';
import { Modal, NumberField, StepButton } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
  onAdd: (
    slug: string,
    count: number,
    name: string,
    nameHidden: boolean,
    side: CombatantSide,
  ) => void;
  /** Scope groupe : mêle le bestiaire SRD et les monstres de la table. */
  partyId?: string;
}

export default function AddMonsterModal({ open, onClose, onAdd, partyId }: Props) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<MonsterSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<MonsterSummary | null>(null);
  const [count, setCount] = useState(1);
  const [displayName, setDisplayName] = useState('');
  const [nameHidden, setNameHidden] = useState(false);
  const [side, setSide] = useState<CombatantSide>('enemy');

  // Debounced search
  useEffect(() => {
    if (!search.trim()) {
      setResults([]);
      return;
    }
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await api.get('/api/monsters', {
          params: { search: search.trim(), limit: 30, ...(partyId ? { partyId } : {}) },
        });
        setResults(res.data.monsters || []);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [search, partyId]);

  const pick = useCallback((m: MonsterSummary) => {
    setSelected(m);
    // Le nom affiché PART du nom du bestiaire : renommer est un geste, pas
    // une étape — le champ reste éditable (le payload `name` existe déjà).
    setDisplayName(m.name);
    setSide('enemy');
  }, []);

  const handleAdd = useCallback(() => {
    if (!selected) return;
    onAdd(selected.slug, count, displayName.trim() || selected.name, nameHidden, side);
    setSelected(null);
    setSearch('');
    setCount(1);
    setDisplayName('');
    setNameHidden(false);
    setSide('enemy');
    onClose();
  }, [selected, count, displayName, nameHidden, side, onAdd, onClose]);

  const handleClose = () => {
    setSelected(null);
    setSearch('');
    setCount(1);
    setDisplayName('');
    setNameHidden(false);
    setSide('enemy');
    onClose();
  };

  return (
    <Modal open={open} onClose={handleClose} title={t('ajmonstre.ajouter.un.monstre')}>
      {!selected ? (
        <>
          <input
            autoFocus
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              // Entrée = le premier résultat : le MD tape, tape, c'est posé —
              // la sélection au clavier suit la frappe, sans voltiger à la souris.
              if (e.key === 'Enter' && results.length > 0) {
                e.preventDefault();
                pick(results[0]);
              }
            }}
            placeholder={t('ajmonstre.rechercher.un.monstre.gobelin.dragon')}
            className="input w-full"
          />
          {loading && <p className="text-sm text-ink-400 mt-2">{t('ajmonstre.recherche')}</p>}
          {!loading && search.trim() && results.length === 0 && (
            <p className="text-sm text-ink-400 mt-2">{t('ajmonstre.aucun.monstre.trouve')}</p>
          )}
          <div className="mt-3 max-h-[50vh] overflow-y-auto space-y-1">
            {results.map((m) => (
              <button
                type="button"
                key={m.slug}
                onClick={() => pick(m)}
                className="w-full text-left p-3 rounded-lg border border-parchment-200 hover:border-blood-300 hover:bg-blood-50 transition-colors"
              >
                {/* Le nom tient SA ligne : pilule or et type vivent dessous.
                    Sur une ligne unique, la pilule shrink-0 écrasait le nom
                    (seul élément rétrécissable) jusqu'à le faire disparaître. */}
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                  <span className="flex shrink-0 items-center gap-3 whitespace-nowrap text-xs text-ink-500">
                    <span>
                      <Glyph name="shield" /> {m.armorClass}
                    </span>
                    <span>
                      <Glyph name="heart" /> {m.hitPoints}
                    </span>
                    <span>
                      {t('bestiaire.fp.court')} {formatCR(m.challengeRating)}
                    </span>
                  </span>
                </div>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-ink-400">
                  {m.origin === 'custom' && (
                    <TableBadge label={t('bestiaire.monstre.de.la.table')} />
                  )}
                  <span className="min-w-0 truncate">{monsterTypeLabel(m.type)}</span>
                </div>
              </button>
            ))}
          </div>
        </>
      ) : (
        // Entrée = Ajouter : le chemin clavier traverse tout le modal (nom,
        // quantité, camp) sans retourner à la souris — le modal PNJ fait pareil.
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAdd();
          }}
        >
          <div className="card p-4 bg-parchment-50">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                {/* Le nom du monstre se replie, il ne se coupe pas : c'est ce
                    que le MD vient de choisir, et un bloc de stats porte des
                    noms longs. */}
                <h3 className="section-title break-words">{selected.name}</h3>
                {/* Pilule or sur la ligne de méta — à côté du titre elle
                    l'écrasait de la même façon que dans les résultats. */}
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-500">
                  {selected.origin === 'custom' && (
                    <TableBadge label={t('bestiaire.monstre.de.la.table')} />
                  )}
                  <span className="min-w-0">
                    {monsterTypeLabel(selected.type)} · {monsterSizeLabel(selected.size)} ·{' '}
                    {t('bestiaire.fp.court')} {formatCR(selected.challengeRating)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="shrink-0 min-h-11 inline-flex items-center whitespace-nowrap text-ink-400 hover:text-ink-700 text-sm"
              >
                {t('ajmonstre.retour')}
              </button>
            </div>
            <div className="flex gap-4 mt-3 text-sm">
              {/* Les libellés courts du pupitre (« CA » / « PV », « AC » / « HP ») :
                  en dur, ils restaient français dans l'interface anglaise. */}
              <span className="px-2 py-1 rounded bg-blood-50 text-blood-500">
                <Glyph name="shield" /> {t('md.ca')} {selected.armorClass}
              </span>
              <span className="px-2 py-1 rounded bg-red-50 text-red-700">
                <Glyph name="heart" /> {t('md.pv')} {selected.hitPoints}
              </span>
            </div>
          </div>
          {/* Nom affiché : « Frêne » combat sur un bloc de stats de Soldat —
              le bloc garde son nom, les écrans portent le sien. */}
          <div className="mt-4">
            <label className="label" htmlFor="monster-display-name">
              {t('ajmonstre.nom.affiche')}
            </label>
            <input
              autoFocus
              type="text"
              id="monster-display-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={selected.name}
              className="input mt-1.5 w-full"
            />
          </div>
          <div className="mt-4">
            <label className="label" htmlFor="monster-count">
              {t('ajmonstre.quantite.groupe')}
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <StepButton
                onClick={() => setCount(Math.max(1, count - 1))}
                disabled={count <= 1}
                label={t('ajmonstre.un.de.moins')}
              >
                −
              </StepButton>
              {/* `.input` pose sa largeur HORS couches : `w-20` sur le champ ne
                  prenait jamais, il s'étirait jusqu'à la phrase — qui se coupait
                  en deux lignes. Le fourreau fixe la mesure. */}
              <span className="block w-20 shrink-0">
                <NumberField
                  id="monster-count"
                  min={1}
                  max={50}
                  value={count}
                  onChange={setCount}
                  className="input text-center"
                />
              </span>
              <StepButton
                onClick={() => setCount(Math.min(50, count + 1))}
                disabled={count >= 50}
                label={t('ajmonstre.un.de.plus')}
              >
                +
              </StepButton>
              <span className="text-sm text-ink-400 ml-2 whitespace-nowrap">
                {t('ajmonstre.groupe.de.monstres', { count })}
              </span>
            </div>
          </div>
          <div className="mt-4">
            <SidePick value={side} onChange={setSide} />
          </div>
          {/* GM mask — ink idiom (the register's « Caché » mark), not blood:
              a printed state, not an action */}
          <div className="mt-4">
            <MaskNameToggle checked={nameHidden} onChange={setNameHidden} />
          </div>
          <div className="flex gap-2 mt-4">
            <button type="button" onClick={handleClose} className="btn-secondary flex-1">
              {t('ajmonstre.annuler')}
            </button>
            <button type="submit" className="btn-primary flex-1">
              {t('ajmonstre.ajouter')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
