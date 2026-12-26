import type React from 'react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../Glyph';

// ---------- Overlay contract ----------
// (C2 merge target: ONE primitive carrying portal + animated scrim +
//  placement + Escape + scroll lock + focus trap + restore focus.)

// ---------- Modal with focus trap ----------

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Move focus into modal ONLY when it opens (not on every re-render)
  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement;

    const modal = modalRef.current;
    if (modal) {
      // Prefer focusing the first input/select, not the ✕ button
      const focusable = modal.querySelector<HTMLElement>(
        'input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      focusable?.focus();
    }

    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      previousFocus.current?.focus();
    };
  }, [open]);

  // Keydown handler (Escape + Tab trap) — uses a ref so it doesn't re-bind
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open]);

  if (!open) return null;
  return (
    <div
      className="modal-scrim fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={modalRef}
        className="modal-enter card overlay-sheet w-full break-words sm:max-w-md max-h-[85vh] overflow-y-auto overscroll-contain rounded-b-none sm:rounded-b-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          {/* Le titre se replie, il ne se coupe pas : « Nouveau monstre
              personnalisé » finissait en points de suspension sur un téléphone. */}
          <h2 className="section-title min-w-0 flex-1 break-words">{title}</h2>
          {/* 44 px de cible : le glyphe seul avec son remplissage faisait 40. */}
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost shrink-0 text-ink-500 p-1 min-h-11 min-w-11"
            aria-label={t('common.close')}
          >
            <Glyph name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------- Bottom sheet ----------
// Portaled so it escapes any transformed ancestor. `mobileOnly` keeps the
// historical lg:hidden catalog behavior; desktop-capable sheets opt out.

export function BottomSheet({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'lg',
  mobileOnly = true,
  bodyClassName = '',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'md' | 'lg';
  mobileOnly?: boolean;
  bodyClassName?: string;
}) {
  const { t } = useTranslation();
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center bg-black/40 ${mobileOnly ? 'lg:hidden' : ''}`}
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className={`sheet-enter card overlay-sheet w-full ${size === 'md' ? 'max-w-md' : 'max-w-6xl'} max-h-[88vh] rounded-b-none flex flex-col pb-[env(safe-area-inset-bottom)]`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-center justify-between p-4 border-b border-parchment-200 shrink-0">
          <h2 className="section-title">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost text-ink-500 p-1"
            aria-label={t('common.close')}
          >
            <Glyph name="close" />
          </button>
        </div>
        <div className={`overflow-y-auto overscroll-contain p-4 flex-1 ${bodyClassName}`}>
          {children}
        </div>
        {footer && (
          <div className="flex gap-2 p-4 border-t border-parchment-200 shrink-0">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
