import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

// ---------- Steppers ----------
// The two steppers of the sheet. Sizes follow PRODUCT.md's ≥44px mobile
// touch target and the coin purse idiom (44px under the thumb, 36px where
// a mouse drives).

/** Small −/+ stepper on parchment (quantity, hit dice, class resources). */
export function StepButton({
  onClick,
  disabled,
  label,
  title,
  className = '',
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  /** Accessible name — what the step does (« Dépenser 1 dé de vie »). */
  label: string;
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-11 h-11 md:w-9 md:h-9 rounded-lg bg-parchment-200 hover:bg-parchment-300 disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium flex items-center justify-center transition-colors ${className}`}
      aria-label={label}
      title={title}
    >
      {children}
    </button>
  );
}

/** HP stepper square — `harm` (rouge) or `heal` (vert). `temp` is the blue
 *  temp-HP add. 44px; `fold="hide"` folds the ±5 away under 380px,
 *  `fold="swap"` narrows −1/+1 to −/+ (HpTracker's one-line rule). */
export function VitalButton({
  onClick,
  label,
  verb,
  temp = false,
  fold = 'none',
  className = '',
  children,
}: {
  onClick: () => void;
  label: string;
  verb: 'harm' | 'heal';
  /** Blue temp-HP variant (blue rule colors). */
  temp?: boolean;
  fold?: 'none' | 'hide' | 'swap';
  className?: string;
  children: React.ReactNode;
}) {
  const tone = temp
    ? 'bg-blue-100 hover:bg-blue-200 text-blue-700 text-sm font-medium'
    : verb === 'harm'
      ? 'bg-red-100 hover:bg-red-200 text-red-700 font-semibold'
      : 'bg-green-100 hover:bg-green-200 text-green-700 font-semibold';
  const foldCls =
    fold === 'hide' ? 'max-[379px]:hidden' : fold === 'swap' ? 'max-[379px]:hidden' : '';
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-11 h-11 ${foldCls} rounded-lg ${tone} flex items-center justify-center transition-colors ${className}`}
      aria-label={label}
    >
      {fold === 'swap' ? (
        <>
          <span className="max-[379px]:hidden">{children}</span>
          <span className="hidden max-[379px]:inline">{verb === 'harm' ? '−' : '+'}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

// ---------- Floating action button ----------

export function Fab({
  onClick,
  label,
  mobileOnly = false,
  raised = false,
  children = '+',
  dataTuto,
}: {
  onClick: () => void;
  label: string;
  mobileOnly?: boolean;
  raised?: boolean;
  children?: React.ReactNode;
  /** Cible de la visite guidée (attribut data-tuto). */
  dataTuto?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      data-tuto={dataTuto}
      className={`fab-enter fixed ${
        raised
          ? 'bottom-[calc(6rem+env(safe-area-inset-bottom))]'
          : 'bottom-[calc(1.25rem+env(safe-area-inset-bottom))]'
      } right-5 z-30 w-14 h-14 rounded-full bg-blood-600 text-white shadow-lg flex items-center justify-center text-2xl font-light hover:bg-blood-700 active:scale-95 transition-all ${
        mobileOnly ? 'lg:hidden' : ''
      }`}
    >
      {children}
    </button>
  );
}

// ---------- Numeric field ----------

// The number input every numeric field must use: while focused the box holds a
// free draft (clearing a default to retype it never snaps back mid-keystroke),
// every parsable entry commits clamped to [min, max], and a box left empty (or
// unparsable) rolls back to its last committed value on blur — never coerced
// to the min, never to 0. Hand-rolled `Number(value) || fallback` clamps have
// regressed more than once; route them here. Delta fields where an emptied box
// DOES mean "none" (coin transaction modal) opt into `emptyAsZero` — #107.
export function NumberField({
  value,
  onChange,
  min,
  max,
  zeroAsEmpty = false,
  emptyAsZero = false,
  onBlur,
  ...inputProps
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  /** Show a committed 0 as an empty box (coin purse display convention). */
  zeroAsEmpty?: boolean;
  /** Commit 0 as soon as the box is emptied instead of keeping the previous
   * value — for per-denomination deltas, where empty means "none". */
  emptyAsZero?: boolean;
} & Omit<React.ComponentPropsWithoutRef<'input'>, 'value' | 'onChange' | 'min' | 'max' | 'type'>) {
  // The draft holds the raw text while the user edits (possibly ''); null when
  // the box mirrors the committed value. An empty draft never reaches onChange,
  // so dropping it on blur restores the previous value for free.
  const [draft, setDraft] = useState<string | null>(null);

  const clamp = (n: number) => Math.min(max ?? n, Math.max(min ?? n, n));
  const display = draft ?? (zeroAsEmpty && value === 0 ? '' : String(value));

  return (
    <input
      {...inputProps}
      type="number"
      min={min}
      max={max}
      value={display}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        const n = Number(text);
        if (text !== '' && Number.isFinite(n)) onChange(clamp(n));
        else if (emptyAsZero) onChange(0);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}

// ---------- In-page tab bar ----------
// The app's tab row for tool pages (Table du MD, Carnet): underline blood on
// the active tab, ink at rest. Scrolls horizontally on narrow viewports
// (`overflow-x-auto no-scrollbar` is the caller's job on the container).

export function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-4 py-3 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
        active
          ? 'border-blood-500 text-blood-500'
          : 'border-transparent text-ink-400 hover:text-ink-700'
      }`}
    >
      {children}
    </button>
  );
}

// ---------- Two-step destructive confirm ----------
// First click arms (warn style + 4s auto-revert), second click fires onConfirm.
// Clicks never bubble to a parent card handler.

export function ConfirmButton({
  onConfirm,
  children,
  confirmChildren,
  className = '',
  armedClassName = '',
  title,
  ariaLabel,
  disabled = false,
}: {
  onConfirm: () => void;
  children: React.ReactNode;
  confirmChildren: React.ReactNode;
  className?: string;
  armedClassName?: string;
  title?: string;
  ariaLabel?: string;
  /** Un verbe en attente ne s'arme pas — et un bouton armé qui se grille se désarme. */
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const disarm = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setArmed(false);
  };

  // Grillé pendant l'armement : le second clic ne partira pas.
  useEffect(() => {
    if (disabled) disarm();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- disarm ne touche qu'à des setters
  }, [disabled]);

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled) return;
    if (!armed) {
      setArmed(true);
      timer.current = setTimeout(disarm, 4000);
      return;
    }
    disarm();
    onConfirm();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled}
      onBlur={armed ? disarm : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && armed) {
          e.stopPropagation();
          disarm();
        }
      }}
      className={`${className} ${armed ? `pulse-warn ${armedClassName}` : ''}`}
      title={title}
      aria-label={armed && ariaLabel ? `${ariaLabel}${t('ui.confirmer')}` : ariaLabel}
    >
      {armed ? confirmChildren : children}
    </button>
  );
}
