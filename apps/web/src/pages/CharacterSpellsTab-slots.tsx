// déplacement pur depuis CharacterSpellsTab.tsx (ratchet R1)
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

// ---------- Slot rail ----------

/** One pip per slot — filled = available, hollow = spent. Positional, never reordered. */
function SlotPips({ max, remaining }: { max: number; remaining: number }) {
  const pips = [];
  for (let i = 0; i < max; i++) {
    pips.push(
      <span
        key={i}
        className={`h-2.5 w-2.5 rounded-full transition-colors duration-500 ${
          i < remaining ? 'bg-night-700' : 'border border-parchment-400'
        }`}
      />,
    );
  }
  return (
    <span className="flex gap-1" aria-hidden="true">
      {pips}
    </span>
  );
}

/**
 * Horizontal rail of level beads (Arabic numerals 1-9), each with one pip per
 * slot — filled = available, hollow = spent (levels cap at 4 slots so the pips
 * always fit). Tapping a bead opens a compact correction stepper below the
 * rail; casting updates the pips through the normal slotsUsed prop flow.
 */
export function SlotRail({
  slots,
  slotsUsed,
  onSpend,
  onRestore,
  label = null,
  note = null,
  tone = 'default',
}: {
  /** Max slots per level 1-9 (index 0 = level 1). */
  slots: number[];
  slotsUsed: number[];
  onSpend: (level: number) => void;
  onRestore: (level: number) => void;
  /** Rail caption — shown only when the two pools coexist (multiclassage). */
  label?: string | null;
  note?: string | null;
  /** Pact pool rides the gold accent (or = magie). */
  tone?: 'default' | 'gold';
}) {
  const { t } = useTranslation();
  const [openLevel, setOpenLevel] = useState<number | null>(null);
  const levels = slots
    .map((max, i) => ({ level: i + 1, max, used: slotsUsed[i] ?? 0 }))
    .filter((l) => l.max > 0);
  const open = levels.find((l) => l.level === openLevel) ?? null;

  return (
    <div className="space-y-2">
      {(label || note) && (
        <div className="flex items-baseline justify-between gap-2">
          {label && (
            <span className="text-xs font-semibold text-ink-500 uppercase tracking-wide">
              {label}
            </span>
          )}
          {note && <span className="text-[11px] text-gold-600">{note}</span>}
        </div>
      )}
      {/* p-0.5 : le ring-1 (ancre pacte / niveau sélectionné) peint 1px HORS
          boîte — sans dégagement le scroll container (overflow-x-auto rogne
          aussi en Y) le tranche net en haut et aux extrémités. */}
      <div className="flex gap-1.5 overflow-x-auto p-0.5 scroll-smooth-touch">
        {levels.map(({ level: lvl, max, used }) => {
          const remaining = max - used;
          const drained = remaining === 0;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => setOpenLevel(openLevel === lvl ? null : lvl)}
              aria-pressed={openLevel === lvl}
              aria-label={t('sorts.niveau.lvl.remaining.emplacement.remaining.1', {
                lvl: lvl,
                remaining: remaining,
                s: remaining > 1 ? 's' : '',
                max: max,
              })}
              className={`shrink-0 min-w-[56px] min-h-[48px] px-2.5 py-1.5 rounded-xl flex flex-col items-center justify-center gap-1.5 transition-colors ${
                tone === 'gold' ? 'ring-1 ring-gold-300' : ''
              } ${
                openLevel === lvl
                  ? 'bg-parchment-200 ring-1 ring-parchment-400'
                  : 'bg-parchment-100 hover:bg-parchment-200'
              }`}
            >
              <span
                className={`text-sm font-semibold leading-none ${drained ? 'text-ink-300' : 'text-ink-700'}`}
              >
                {lvl}
              </span>
              <SlotPips max={max} remaining={remaining} />
            </button>
          );
        })}
      </div>
      {open && (
        <div className="flex items-center justify-between gap-2 bg-parchment-100 rounded-xl px-3 py-1.5">
          <span className="text-xs font-medium text-ink-600">
            {t('sorts.niveau.level', { level: open.level })} —{' '}
            <span className="font-mono">
              {open.max - open.used} / {open.max}
            </span>
          </span>
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onRestore(open.level)}
              disabled={open.used <= 0}
              className="w-9 h-9 rounded-lg bg-parchment-200 hover:bg-parchment-300 disabled:opacity-30 text-base font-medium flex items-center justify-center transition-colors"
              aria-label={t('sorts.restaurer.un.emplacement.de.niveau.open', {
                open_level: open.level,
              })}
            >
              −
            </button>
            <button
              type="button"
              onClick={() => onSpend(open.level)}
              disabled={open.max - open.used <= 0}
              className="w-9 h-9 rounded-lg bg-parchment-200 hover:bg-parchment-300 disabled:opacity-30 text-base font-medium flex items-center justify-center transition-colors"
              aria-label={t('sorts.depenser.un.emplacement.de.niveau.open', {
                open_level: open.level,
              })}
            >
              +
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
