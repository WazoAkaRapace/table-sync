// Visionneuse d'objets — caméra : cadre (View), bornes de zoom et de
// pan, primitives de pince (ancrage puis application).

import { type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { TFunction } from 'i18next';

export const MAX_ZOOM = 5;
export const DOUBLE_TAP_ZOOM = 2.5;

export interface View {
  scale: number;
  x: number;
  y: number;
}

export const VIEW_1X: View = { scale: 1, x: 0, y: 0 };

// ---------- Pan/zoom borné + pince — déplacement verbatim ----------

export const clampPanImpl = (v: View, containRef: RefObject<{ w: number; h: number }>): View => {
  const { w, h } = containRef.current;
  const maxX = Math.max(0, (w * v.scale - window.innerWidth) / 2);
  const maxY = Math.max(0, (h * v.scale - window.innerHeight) / 2);
  return {
    scale: v.scale,
    x: Math.min(maxX, Math.max(-maxX, v.x)),
    y: Math.min(maxY, Math.max(-maxY, v.y)),
  };
};

/** Zoom vers `target`, ancré sur le point tapé (coordonnées viewport). */
export const zoomToImpl = (
  target: number,
  px: number,
  py: number,
  {
    setView,
    setAnnounce,
    t,
    clampPan,
  }: {
    setView: Dispatch<SetStateAction<View>>;
    setAnnounce: Dispatch<SetStateAction<string>>;
    t: TFunction;
    clampPan: (v: View) => View;
  },
): void => {
  const scale = Math.min(MAX_ZOOM, Math.max(1, target));
  setView((v) => {
    if (scale === 1) return VIEW_1X;
    const k = scale / v.scale;
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    // Le point de l'image sous le doigt au départ reste sous le doigt.
    return clampPan({
      scale,
      x: px - cx - (px - cx - v.x) * k,
      y: py - cy - (py - cy - v.y) * k,
    });
  });
  setAnnounce(
    scale === 1 ? t('image.taille.d.ecran') : t('image.zoom.pct', { n: Math.round(scale * 100) }),
  );
};

/** Pince à deux doigts : ancrage du geste capturé au départ. */
export interface PinchGesture {
  startDist: number;
  startScale: number;
  startMid: { x: number; y: number };
  startX: number;
  startY: number;
}

/** (Ré)ancre la pince sur les deux premiers doigts suivis, vue courante. */
export const anchorPinchImpl = (
  pointersRef: RefObject<Map<number, { x: number; y: number }>>,
  pinchRef: RefObject<PinchGesture | null>,
  viewRef: RefObject<View>,
): void => {
  const [a, b] = [...pointersRef.current.values()];
  pinchRef.current = {
    startDist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    startScale: viewRef.current.scale,
    startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    startX: viewRef.current.x,
    startY: viewRef.current.y,
  };
};

/**
 * Applique la pince : zoom continu (écart des doigts) + pan (glissé du
 * milieu), ancré sur le milieu ACTUEL — même formule que zoomTo (le point
 * de l'image sous le milieu y reste), composée avec le déplacement du
 * milieu depuis le départ du geste.
 */
export const applyPinchImpl = ({
  pinchRef,
  pointersRef,
  setView,
  clampPan,
}: {
  pinchRef: RefObject<PinchGesture | null>;
  pointersRef: RefObject<Map<number, { x: number; y: number }>>;
  setView: Dispatch<SetStateAction<View>>;
  clampPan: (v: View) => View;
}): void => {
  const pinch = pinchRef.current;
  if (!pinch) return;
  const pts = [...pointersRef.current.values()];
  if (pts.length < 2) return;
  const [a, b] = pts;
  const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const scale = Math.min(MAX_ZOOM, Math.max(1, pinch.startScale * (dist / pinch.startDist)));
  const k = scale / pinch.startScale;
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  const bx = pinch.startX + (mid.x - pinch.startMid.x);
  const by = pinch.startY + (mid.y - pinch.startMid.y);
  setView(
    clampPan({
      scale,
      x: mid.x - cx - (mid.x - cx - bx) * k,
      y: mid.y - cy - (mid.y - cy - by) * k,
    }),
  );
};

// ---------- Enregistrement : composite base + annotations → JPEG ----------

/** Dépendances du composite d'enregistrement — l'ancienne fermeture `save`
    du composant devenue fonction à dépendances explicites (corps
    déplacé verbatim). */
