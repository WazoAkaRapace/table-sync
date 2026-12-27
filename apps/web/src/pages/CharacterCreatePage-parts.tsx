// déplacement pur depuis CharacterCreatePage.tsx (ratchet 700) — briques UI du
// registre ; code et commentaires inchangés, le panneau de page les importe.
import type { ReactNode } from 'react';

/** The dotted run between a register label and its trailing value. */
export function DotLeader() {
  return (
    <span
      aria-hidden="true"
      className="mx-2 min-w-6 flex-1 self-center border-b border-dotted border-parchment-300"
    />
  );
}

/** Step heading — the register's numeral grammar (TocHeader dialect). */
export function StepHeader({ numeral, title }: { numeral: ReactNode; title: string }) {
  return (
    <div className="pb-3">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="w-8 shrink-0 text-right font-display text-base text-ink-300"
        >
          {numeral}
        </span>
        <h2 className="section-title">{title}</h2>
        <span
          aria-hidden="true"
          className="min-w-4 flex-1 self-center border-b border-parchment-200"
        />
      </div>
    </div>
  );
}

/** A register option row: inked with ● when chosen, teaching line beneath. */
export function OptionRow({
  selected,
  title,
  meta,
  sub,
  onChoose,
  indent = false,
}: {
  selected: boolean;
  title: string;
  meta?: string;
  /** Ligne secondaire (résumé mécanique sous la description). */
  sub?: string;
  onChoose: () => void;
  indent?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-pressed={selected}
      className={`w-full min-h-[3.25rem] rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
        indent ? 'ml-6 w-[calc(100%-1.5rem)]' : ''
      } ${
        selected
          ? 'border-blood-300 bg-blood-50'
          : 'border-parchment-200 bg-parchment-50 hover:border-parchment-300'
      }`}
    >
      <span className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={`w-3 shrink-0 text-xs text-blood-500 ${selected ? '' : 'invisible'}`}
        >
          ●
        </span>
        <span className="min-w-0 flex-1 text-sm font-medium text-ink-800">{title}</span>
      </span>
      {meta && <span className="mt-0.5 block pl-5 text-xs leading-snug text-ink-400">{meta}</span>}
      {sub && (
        <span className="mt-0.5 block pl-5 text-[11px] leading-snug text-ink-400/80 italic">
          {sub}
        </span>
      )}
    </button>
  );
}

/** Récap hero tile: one derived number with its teaching decomposition. */
export function StatTile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-xl border border-parchment-200 bg-parchment-50 px-2 py-3 text-center">
      <span className="block text-[11px] font-medium uppercase tracking-wide text-ink-400">
        {label}
      </span>
      <span className="mt-0.5 block font-display text-2xl font-bold tabular-nums text-ink-900">
        {value}
      </span>
      <span className="mt-1 block text-[11px] leading-tight text-ink-400">{note}</span>
    </div>
  );
}
