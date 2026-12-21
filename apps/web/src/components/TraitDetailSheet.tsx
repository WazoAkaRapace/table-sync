/**
 * Feuille de lecture d'un trait — la description d'une utilisation de
 * ressource partagée (ou du porteur du compteur), telle que Survie l'ouvre
 * d'un appui. La feuille masque le compteur : son contexte reste épinglé en
 * tête (compteur parent, restant / max, recharge). Présentation pure —
 * l'appelant fournit les textes déjà traduits et rendus.
 */
import type { ReactNode } from 'react';
import { Glyph } from './Glyph';
import { BottomSheet, Chip } from './ui';

/** Contexte du compteur, épinglé en tête de feuille. */
export interface TraitDetailPool {
  /** « 2 / 3 » (unité PV comprise) — valeur mesurée, en mono. */
  count: string;
  /** Recharge effective, déjà traduite. */
  recharge: string;
  /** L'Imposition des mains est une réserve de PV : glyphe cœur. */
  isPvPool: boolean;
  /**
   * Pastille du compteur parent (son nom + l'info-bulle « puise dans… ») —
   * absente quand la feuille lit le porteur depuis son propre titre : le
   * titre de la feuille le dit déjà.
   */
  chip: { title: string; tooltip: string } | null;
}

interface Props {
  open: boolean;
  title: string;
  /** Ligne de compteur ; null = rien d'épinglé. */
  pool: TraitDetailPool | null;
  /** Description rendue (variables de modèle remplacées). */
  description: string;
  /** Complément de lecture sous le texte — la table aléatoire d'une capacité. */
  children?: ReactNode;
  onClose: () => void;
}

export function TraitDetailSheet({ open, title, pool, description, children, onClose }: Props) {
  if (!open) return null;
  const glyph = pool?.isPvPool ? 'heart' : 'spark';

  return (
    <BottomSheet open={open} onClose={onClose} title={title} size="md" mobileOnly={false}>
      <div className="space-y-4">
        {pool && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {pool.chip ? (
              <Chip tone="gold" soft className="gap-1.5" title={pool.chip.tooltip}>
                <Glyph name={glyph} /> {pool.chip.title}
              </Chip>
            ) : (
              // Le porteur lu depuis son titre : son nom est le titre de la
              // feuille — le glyphe ancre la ligne sans le répéter.
              <Glyph name={glyph} className="shrink-0 text-gold-600" />
            )}
            <span className="font-mono text-sm text-ink-800 tabular-nums">{pool.count}</span>
            <span className="text-sm text-ink-500">{pool.recharge}</span>
          </div>
        )}
        <p className="max-w-[70ch] text-sm leading-relaxed text-ink-700 whitespace-pre-line">
          {description}
        </p>
        {children}
      </div>
    </BottomSheet>
  );
}
