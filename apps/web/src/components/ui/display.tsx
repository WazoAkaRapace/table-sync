import type { CostUnit, EncumbranceState } from '@table-sync/shared';
import type React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import i18next from '../../i18n';
import { coinLabel, encumbranceLabel } from '../../i18n/labels';

// ---------- Register head ----------
// The ruled page's head: centered volume title (font-display), meta line,
// then the ledger's double head rule. This is the grammar every register,
// tool page and reading view opens with (see DESIGN.md « La surface réglée »).
// `rise={false}` when an ancestor already carries `register-rise` (virgin
// pages rise as one block); `tight` shrinks the bottom pad of the reading
// view; `announce` promotes the meta to a live region (Carnet's day counter).

export function RegisterHead({
  title,
  meta,
  overline,
  children,
  rise = true,
  tight = false,
  announce = false,
  metaClassName = 'mt-1.5 text-sm text-ink-400',
}: {
  title: React.ReactNode;
  /** Meta line under the title — plain text, or chips (flex variant via metaClassName). */
  meta?: React.ReactNode;
  /** Small uppercase eyebrow above the title (Chronicle's « Séance N »). */
  overline?: React.ReactNode;
  /** Extra header content after the meta (Combat's creation door). */
  children?: React.ReactNode;
  rise?: boolean;
  tight?: boolean;
  announce?: boolean;
  metaClassName?: string;
}) {
  return (
    <>
      <header
        className={`${rise ? 'register-rise ' : ''}text-center ${tight ? 'pb-5' : 'pb-6'} pt-2`}
      >
        {overline && <p className="text-xs uppercase tracking-[0.2em] text-ink-300">{overline}</p>}
        <h1 className="font-display text-2xl font-bold sm:text-3xl">{title}</h1>
        {meta && (
          <p className={metaClassName} role={announce ? 'status' : undefined}>
            {meta}
          </p>
        )}
        {children}
      </header>
      {/* Ledger double head rule — thick parchment-400, thin parchment-300 */}
      <div aria-hidden="true">
        <div className="border-t-2 border-parchment-400" />
        <div className="mt-[3px] border-t border-parchment-300" />
      </div>
    </>
  );
}

// ---------- Working panel ----------
// The sheet's standard work surface: a `.card` with the app's canonical
// padding and rhythm. Every stats/skills/spells/survival/description section
// is one; `title` renders the section-title heading, `tuto` targets the
// guided tour (data-tuto).

export function Panel({
  title,
  tuto,
  className = '',
  children,
}: {
  title?: React.ReactNode;
  tuto?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`card p-4 sm:p-5 space-y-3 ${className}`} data-tuto={tuto}>
      {title && <h2 className="section-title">{title}</h2>}
      {children}
    </section>
  );
}

// ---------- Auth card & accent link ----------
// The five door pages (login, register, verify, forgot, reset) share one
// centered seal card; `AccentLink` is their in-copy blood link.

export function AuthCard({
  title,
  subtitle,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh flex items-center justify-center px-4">
      <div className="card w-full max-w-sm p-6 sm:p-8">
        <div className="text-center mb-6">
          <img src="/icon-seal.svg" alt="" aria-hidden="true" className="w-20 h-20 mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold text-blood-500">{title}</h1>
          {subtitle && <p className="text-ink-400 text-sm mt-1">{subtitle}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** In-copy blood link of the door pages — the accent verb inside a gray
 *  sentence. Keep the hit area comfortable: it sits in running text. */
export function AccentLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="text-blood-500 font-medium hover:underline inline-flex min-h-11 items-center"
    >
      {children}
    </Link>
  );
}

// ---------- Stat tile ----------
// The tinted square of the stats tab: parchment-100 box, xs label over the
// figure. `onClick` makes the figure a door (Portage max → its sheet).

export function StatTile({
  label,
  tuto,
  className = '',
  children,
}: {
  label: React.ReactNode;
  /** Guided-tour anchor (data-tuto). */
  tuto?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`bg-parchment-100 rounded-xl p-3 text-center ${className}`} data-tuto={tuto}>
      <div className="text-xs font-medium text-ink-500 mb-1">{label}</div>
      {children}
    </div>
  );
}

// ---------- Hit-points bar ----------
// Severity tiers shared by every HP display: dead (≤0) dark red, then red /
// amber below 25% / 50%, green above. The fill sits on a parchment track;
// `showText` overlays the numeric value inside the bar.

export function HpBar({
  current,
  max,
  temp = 0,
  size = 'xs',
  showText = false,
  trackClassName = 'bg-parchment-200',
  className = '',
}: {
  current: number;
  max: number;
  /** Temporary HP — drawn as a blue segment beyond current, capped by the track. */
  temp?: number;
  size?: 'xs' | 'sm' | 'md';
  showText?: boolean;
  trackClassName?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const pct = Math.max(0, Math.min(100, max > 0 ? (current / max) * 100 : 0));
  // Temp segment extends past the fill; when the bar is full (or nearly), it
  // caps the END of the fill instead — full HP + a temp buffer stays visible.
  const tempPct = temp > 0 ? Math.max(0, Math.min(100, max > 0 ? (temp / max) * 100 : 0)) : 0;
  const tempLeft = tempPct > 0 ? Math.min(pct, 100 - tempPct) : 0;
  const tier =
    current <= 0
      ? 'bg-red-700'
      : pct <= 25
        ? 'bg-red-500'
        : pct <= 50
          ? 'bg-yellow-500'
          : 'bg-green-500';
  const height = size === 'md' ? 'h-5' : size === 'sm' ? 'h-4' : 'h-2';
  return (
    <div
      className={`relative ${height} ${trackClassName} rounded-full overflow-hidden ${className}`}
      role="progressbar"
      aria-valuenow={current}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuetext={`${t('ui.hpbar.aria', { current, max })}${
        temp > 0 ? t('ui.hpbar.temp', { temp }) : ''
      }`}
    >
      <div className={`h-full ${tier} transition-all`} style={{ width: `${pct}%` }} />
      {tempPct > 0 && (
        <div
          className="absolute top-0 h-full bg-blue-500 transition-all"
          style={{ left: `${tempLeft}%`, width: `${tempPct}%` }}
        />
      )}
      {showText && (
        <span className="hpbar-text absolute inset-0 flex items-center justify-center text-xs font-mono font-semibold">
          {current}/{max}
        </span>
      )}
    </div>
  );
}

// ---------- Tone chip ----------
// Small inline stat chip (attack, damage, concentration…): tinted surface,
// darker text of the same hue, 1px border. `soft` is the de-emphasized
// variant used for secondary readings of the same stat.

const CHIP_TONES = {
  orange: {
    solid: 'bg-orange-50 text-orange-800 border-orange-200',
    soft: 'bg-orange-50/60 text-orange-700 border-orange-200',
  },
  red: {
    solid: 'bg-red-50 text-red-800 border-red-200',
    soft: 'bg-red-50/60 text-red-700 border-red-200',
  },
  blood: {
    solid: 'bg-blood-50 text-blood-800 border-blood-200',
    soft: 'bg-blood-50/60 text-blood-500 border-blood-200',
  },
  green: {
    solid: 'bg-green-50 text-green-800 border-green-200',
    soft: 'bg-green-50/60 text-green-700 border-green-200',
  },
  blue: {
    solid: 'bg-blue-50 text-blue-800 border-blue-200',
    soft: 'bg-blue-50/60 text-blue-700 border-blue-200',
  },
  amber: {
    solid: 'bg-amber-50 text-amber-800 border-amber-300',
    soft: 'bg-amber-50/60 text-amber-700 border-amber-300',
  },
  gold: {
    solid: 'bg-gold-100 text-gold-700 border-gold-300',
    soft: 'bg-gold-100/60 text-gold-700 border-gold-300',
  },
  indigo: {
    solid: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    soft: 'bg-indigo-50/60 text-indigo-700 border-indigo-200',
  },
} as const;

export function Chip({
  tone = 'orange',
  soft = false,
  title,
  className = '',
  children,
}: {
  tone?: keyof typeof CHIP_TONES;
  soft?: boolean;
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const toneCls = CHIP_TONES[tone][soft ? 'soft' : 'solid'];
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border ${toneCls} ${className}`}
      title={title}
    >
      {children}
    </span>
  );
}

export function CostBadge({ qty, unit }: { qty: number | null; unit: CostUnit | null }) {
  if (!qty || !unit) return null;
  return (
    <span className="text-xs text-ink-500">
      {qty} {coinLabel(unit)}
    </span>
  );
}

export function EncumbranceBar({
  encumbrance,
  compact = false,
}: {
  encumbrance: EncumbranceState;
  /** Slim one-line variant for the state band: bar + reading + tier label. */
  compact?: boolean;
}) {
  const { totalWeightKg, coinWeightKg, encumberedKg, heavilyEncumberedKg, maxCarryKg, tier, pct } =
    encumbrance;
  const { t } = useTranslation();
  const barColor = `bar-${tier}`;
  const encPos = Math.min(100, (encumberedKg / maxCarryKg) * 100);
  const heavyPos = Math.min(100, (heavilyEncumberedKg / maxCarryKg) * 100);
  const itemWeightKg = totalWeightKg - coinWeightKg;

  if (compact) {
    return (
      <div
        className="space-y-1"
        role="progressbar"
        aria-valuenow={Math.round(totalWeightKg * 100) / 100}
        aria-valuemin={0}
        aria-valuemax={maxCarryKg}
        aria-valuetext={t('ui.encumbrance.aria', {
          weight: totalWeightKg.toFixed(1),
          max: maxCarryKg,
          tier: encumbranceLabel(tier),
        })}
      >
        <div className="flex items-center gap-2">
          <div className="relative h-1.5 flex-1 bg-parchment-200 rounded-full overflow-hidden">
            <div
              className={`h-full ${barColor} transition-all duration-300 rounded-full`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
            {encPos > 0 && encPos < 100 && (
              <div
                className="absolute top-0 h-full w-0.5 bg-yellow-700/40"
                style={{ left: `${encPos}%` }}
              />
            )}
            {heavyPos > 0 && heavyPos < 100 && (
              <div
                className="absolute top-0 h-full w-0.5 bg-orange-700/40"
                style={{ left: `${heavyPos}%` }}
              />
            )}
          </div>
          <span className="text-[11px] font-mono text-ink-600 shrink-0">
            {totalWeightKg.toFixed(1)} / {maxCarryKg} kg
          </span>
          <span className={`text-[11px] font-medium shrink-0 ${tierColor(tier)}`}>
            {encumbranceLabel(tier)}
          </span>
        </div>
        {tier !== 'unencumbered' && (
          <div className={`text-[11px] px-2 py-1 rounded-lg ${tierBadge(tier)}`}>
            {tierConsequence(tier)}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="space-y-1.5"
      role="progressbar"
      aria-valuenow={Math.round(totalWeightKg * 100) / 100}
      aria-valuemin={0}
      aria-valuemax={maxCarryKg}
      aria-valuetext={`${totalWeightKg.toFixed(1)} kg sur ${maxCarryKg} kg, ${encumbranceLabel(tier)}`}
    >
      <div className="flex items-baseline justify-between">
        <span className="font-display text-sm font-semibold text-ink-900">
          {totalWeightKg.toFixed(1)} / {maxCarryKg} kg
        </span>
        <span className={`text-xs font-medium ${tierColor(tier)}`}>{encumbranceLabel(tier)}</span>
      </div>
      <div className="relative h-3 bg-parchment-200 rounded-full overflow-hidden">
        <div
          className={`h-full ${barColor} transition-all duration-300 rounded-full`}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
        {encPos > 0 && encPos < 100 && (
          <div
            className="absolute top-0 h-full w-0.5 bg-yellow-700/40"
            style={{ left: `${encPos}%` }}
          />
        )}
        {heavyPos > 0 && heavyPos < 100 && (
          <div
            className="absolute top-0 h-full w-0.5 bg-orange-700/40"
            style={{ left: `${heavyPos}%` }}
          />
        )}
      </div>
      <div className="flex justify-between text-xs text-ink-400">
        <span>{t('ui.encombre', { kg: encumberedKg })}</span>
        <span>{t('ui.lourd', { kg: heavilyEncumberedKg })}</span>
        <span>{t('ui.max', { kg: maxCarryKg })}</span>
      </div>
      {coinWeightKg > 0.001 && (
        <div className="text-xs text-ink-400">
          {t('ui.objets.monnaie', {
            items: itemWeightKg.toFixed(1),
            coins: coinWeightKg.toFixed(1),
          })}
        </div>
      )}
      {tier !== 'unencumbered' && (
        <div className={`text-xs mt-1 px-2 py-1 rounded-lg ${tierBadge(tier)}`}>
          {tierConsequence(tier)}
        </div>
      )}
    </div>
  );
}

function tierColor(tier: EncumbranceState['tier']): string {
  switch (tier) {
    case 'unencumbered':
      return 'text-green-700';
    case 'encumbered':
      return 'text-yellow-700';
    case 'heavilyEncumbered':
      return 'text-orange-700';
    case 'overburdened':
      return 'text-red-700 font-semibold';
  }
}

function tierBadge(tier: EncumbranceState['tier']): string {
  switch (tier) {
    case 'encumbered':
      return 'bg-yellow-50 text-yellow-800 border border-yellow-200';
    case 'heavilyEncumbered':
      return 'bg-orange-50 text-orange-800 border border-orange-200';
    case 'overburdened':
      return 'bg-red-50 text-red-800 border border-red-200 font-semibold';
    default:
      return '';
  }
}

function tierConsequence(tier: EncumbranceState['tier']): string {
  switch (tier) {
    case 'encumbered':
      return i18next.t('ui.vitesse.reduite.de.3.m');
    case 'heavilyEncumbered':
      return i18next.t('ui.vitesse.reduite.de.6.m');
    case 'overburdened':
      return i18next.t('ui.immobilise');
    default:
      return '';
  }
}
