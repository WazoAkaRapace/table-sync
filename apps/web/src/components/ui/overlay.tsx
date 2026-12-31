import type React from 'react';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../Glyph';
import { useBodyScrollLock } from './useBodyScrollLock';

// ---------- Overlay contract ----------
// ONE primitive carries the whole dialog contract of the app (ARCHITECTURE.md
// « Le kit partagé », DESIGN.md « La feuille d'overlay ») :
//   · portal sur document.body (le backdrop-blur de .card casse un fixed
//     interne — règle AGENTS.md) ;
//   · scrim `modal-scrim` — LE fondu d'ouverture, partagé par toute fenêtre ;
//   · panneau `.card.overlay-sheet` quasi opaque, animé (`modal-enter` pour
//     les modales : glisse bas puis se pose, `sheet-enter` pour les feuilles) ;
//   · placement : 'center' = carte du bas sur mobile, CENTRÉE sur desktop
//     (l'idiome unique, sm:items-center) ; 'bottom' = feuille de travail
//     ancrée en bas à toutes les tailles (feuilles lg du MD) ;
//   · Échap, scroll-lock, FOCUS TRAP et RESTORE DU FOCUS — le contrat complet
//     partout : toute fenêtre ouverte se comporte comme les autres ;
//   · bouton ✕ 44 px porté par le kit (l'en-tête riche via `header` ne
//     réinvente jamais la croix) ; reduced-motion géré en CSS (index.css) ;
//   · `lockClose` : la croix, le scrim et Échap se taisent — la fenêtre ne se
//     referme que par son propre verbe (un secret qui ne se montre qu'une
//     fois ne se perd pas d'un clic à côté). Le focus trap reste.
// Modal et BottomSheet sont les DEUX variantes publiques — une nouvelle
// surface d'overlay passe par l'une d'elles, jamais par un portal fait main
// (gate `npm run check:ui-overlays`).

/** Focus trap + Échap + scroll lock + restore focus, un montage par ouverture. */
function useDialogContract(
  open: boolean,
  onClose: () => void,
  panelRef: React.RefObject<HTMLDivElement | null>,
  lockClose: boolean,
) {
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const lockCloseRef = useRef(lockClose);
  lockCloseRef.current = lockClose;
  useBodyScrollLock(open);

  // Focus enters the dialog ONLY when it opens (not on every re-render)
  useEffect(() => {
    if (!open) return;
    previousFocus.current = document.activeElement as HTMLElement;

    const panel = panelRef.current;
    if (panel) {
      // Prefer focusing the first input/select, not the ✕ button
      const focusable = panel.querySelector<HTMLElement>(
        'input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      (focusable ?? panel).focus();
    }
    return () => previousFocus.current?.focus();
  }, [open, panelRef]);

  // Keydown handler (Escape + Tab trap) — uses a ref so it doesn't re-bind
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!lockCloseRef.current) onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = panelRef.current.querySelectorAll<HTMLElement>(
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
  }, [open, panelRef]);
}

interface OverlayProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog (the visible title when `header` is absent). */
  title: string;
  /** Rich header content rendered in place of the plain h2 (glyph, meta…). */
  header?: React.ReactNode;
  /** Contenu du PANNEAU sous la rangée d'en-tête — la variante compose son
   *  corps scrollable (et son pied) ; Overlay ne possède que l'enveloppe. */
  children: React.ReactNode;
  /** 'center' = bas sur mobile, centré sur desktop ; 'bottom' = ancré en bas partout. */
  placement: 'center' | 'bottom';
  /** Cache tout l'overlay au-delà de lg (comportement historique du catalogue). */
  mobileOnly?: boolean;
  /** Classes du PANNEAU — la grammaire de la variante (voir Modal/BottomSheet). */
  panelClassName: string;
  /** Classes de la rangée d'en-tête (titre + croix) de la variante. */
  headRowClassName: string;
  /** Verrouille la fermeture : ni croix, ni scrim, ni Échap — la fenêtre ne se
   *  referme que par son propre verbe (un secret qui ne se montre qu'une fois
   *  ne se perd pas d'un clic à côté). Le focus trap reste. */
  lockClose?: boolean;
}

function Overlay({
  open,
  onClose,
  title,
  header,
  children,
  placement,
  mobileOnly = false,
  panelClassName,
  headRowClassName,
  lockClose = false,
}: OverlayProps) {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogContract(open, onClose, panelRef, lockClose);

  if (!open) return null;
  return createPortal(
    <div
      className={`modal-scrim fixed inset-0 z-50 flex items-end justify-center bg-black/40${
        placement === 'center' ? ' sm:items-center' : ''
      }${mobileOnly ? ' lg:hidden' : ''}`}
      role="presentation"
      onClick={lockClose ? undefined : onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={panelClassName}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className={headRowClassName}>
          {header ?? <h2 className="section-title min-w-0 flex-1 break-words">{title}</h2>}
          {/* Le titre se replie, il ne se coupe pas : « Nouveau monstre
              personnalisé » finissait en points de suspension sur un téléphone. */}
          {/* 44 px de cible : le glyphe seul avec son remplissage faisait 40. */}
          {!lockClose && (
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost shrink-0 text-ink-500 p-1 min-h-11 min-w-11"
              aria-label={t('common.close')}
            >
              <Glyph name="close" />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Modal ----------
// dialogue centré/feuille : carte du bas sur mobile, centrée sur desktop,
// focus trap + Échap + restore focus, panneau `.overlay-sheet` quasi opaque.

export function Modal({
  open,
  onClose,
  title,
  header,
  lockClose = false,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** En-tête riche à la place du h2 (glyphe, méta…) — la croix reste celle du kit. */
  header?: React.ReactNode;
  /** Verrouille la fermeture (croix, scrim, Échap) : voir le contrat d'Overlay. */
  lockClose?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Overlay
      open={open}
      onClose={onClose}
      title={title}
      header={header}
      lockClose={lockClose}
      placement="center"
      panelClassName="modal-enter card overlay-sheet w-full break-words sm:max-w-md max-h-[85vh] overflow-y-auto overscroll-contain rounded-b-none sm:rounded-b-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] outline-none"
      headRowClassName="mb-4 flex items-center justify-between gap-2"
    >
      {children}
    </Overlay>
  );
}

// ---------- Bottom sheet ----------
// feuille portaled (échappe à tout ancêtre transformé). `size` md = l'idiome
// centré sur desktop ; lg = feuille de travail du MD, ancrée en bas.
// `mobileOnly` garde le comportement historique lg:hidden du catalogue.

export function BottomSheet({
  open,
  onClose,
  title,
  header,
  children,
  footer,
  size = 'lg',
  mobileOnly = true,
  bodyClassName = '',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** En-tête riche à la place du h2 — la croix reste celle du kit. */
  header?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'md' | 'lg';
  mobileOnly?: boolean;
  bodyClassName?: string;
}) {
  return (
    <Overlay
      open={open}
      onClose={onClose}
      title={title}
      header={header}
      placement={size === 'md' ? 'center' : 'bottom'}
      mobileOnly={mobileOnly}
      panelClassName={`sheet-enter card overlay-sheet w-full ${size === 'md' ? 'max-w-md' : 'max-w-6xl'} max-h-[88vh] rounded-b-none flex flex-col pb-[env(safe-area-inset-bottom)] outline-none`}
      headRowClassName="flex items-center justify-between p-4 border-b border-parchment-200 shrink-0"
    >
      <div className={`overflow-y-auto overscroll-contain p-4 flex-1 ${bodyClassName}`}>
        {children}
      </div>
      {footer && (
        <div className="flex gap-2 p-4 border-t border-parchment-200 shrink-0">{footer}</div>
      )}
    </Overlay>
  );
}
