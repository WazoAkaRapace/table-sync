import type React from 'react';
import { createPortal } from 'react-dom';

// ---------- Floating banner ----------
// La coquille commune des bannières flottantes sous l'en-tête (alerte de
// concentration, courrier entrant, mise à jour PWA) : portal document.body,
// centrée sous `--app-header-h`, largeur de lecture, entrée signée
// `band-rise` (coupée sous prefers-reduced-motion). Le CONTENU (carte
// colorée, boutons, glow) reste propre à chaque bannière — une nouvelle
// bannière compose celle-ci au lieu de re-portaliser sa propre coquille
// (gate `npm run check:ui-overlays`).

export function FloatingBanner({
  z = 50,
  role = 'status',
  id,
  animated = true,
  children,
}: {
  /** Étage d'empilement : 50 au-dessus des overlays, 40 sous (bannière PWA). */
  z?: 40 | 50;
  /** 'alert' = interruption annoncée avec insistance, 'status' = information. */
  role?: 'status' | 'alert';
  /** Ancre DOM (le sondage e2e cible #message-alert). */
  id?: string;
  /** L'entrée `band-rise` — une bannière n'apparaît jamais d'un coup. */
  animated?: boolean;
  children: React.ReactNode;
}) {
  // Portal pur (pas de feuille) : le fond reste vivant sous une bannière —
  // JAMAIS de verrou de scroll ici.
  return createPortal(
    <div
      id={id}
      role={role}
      className={`fixed top-[calc(var(--app-header-h)+env(safe-area-inset-top)+0.5rem)] left-1/2 -translate-x-1/2 ${
        z === 40 ? 'z-40' : 'z-50'
      } w-[min(92vw,26rem)] px-1 ${animated ? 'band-rise' : ''}`}
    >
      {children}
    </div>,
    document.body,
  );
}
