// déplacement pur depuis ItemImageViewer.tsx (ratchet R1) — modèle
// d'annotation, composite d'enregistrement, saisie de note et effets
// chrome (focus/Échap, molette).

import { type Dispatch, type RefObject, type SetStateAction, useEffect } from 'react';
import type { TFunction } from 'i18next';
import type { QueryClient } from '@tanstack/react-query';
import api from '../api';
import { stampUrl, type StampKey } from './stamps';
import { useBodyScrollLock } from './ui';

export const MAX_ZOOM = 5;
export const DOUBLE_TAP_ZOOM = 2.5;

export interface View {
  scale: number;
  x: number;
  y: number;
}

export const VIEW_1X: View = { scale: 1, x: 0, y: 0 };

// ---------- Modèle d'annotation — déplacement verbatim ----------

export type Tool = 'navigate' | 'draw' | 'text' | 'stamp';

/** Annotations de session — coordonnées normalisées [0..1] sur l'image. */
export type StrokeAnnotation = {
  kind: 'stroke';
  points: Array<[number, number]>;
  color: string;
  width: number;
};
export type StampAnnotation = {
  kind: 'stamp';
  id: number;
  /** Centre du tampon (normalisé) — le rendu et le composite dessinent centré. */
  nx: number;
  ny: number;
  key: StampKey;
  /** Largeur du tampon en fraction de la largeur de l'image (carré). */
  size: number;
};
export type Annotation =
  | StrokeAnnotation
  | StampAnnotation
  | {
      kind: 'text';
      id: number;
      nx: number;
      ny: number;
      text: string;
      color: string;
      /** Cran de taille dans TEXT_SIZES — chaque note garde le sien. */
      size: number;
    };

/** Palette du plan : mêmes valeurs que les tokens @theme d'index.css. */
export const STROKE_COLORS = [
  { value: '#7a1f1f', i18n: 'image.couleur.rouge.sang' }, // blood-600
  { value: '#2a1f14', i18n: 'image.couleur.encre' }, // ink-900
  { value: '#b8975a', i18n: 'image.couleur.or' }, // gold-500
  { value: '#fdfaf3', i18n: 'image.couleur.ivoire' }, // parchment-50
];
export const STROKE_WIDTHS = [
  { value: 4, i18n: 'image.trait.fin' },
  { value: 9, i18n: 'image.trait.moyen' },
  { value: 16, i18n: 'image.trait.epais' },
];
/** Bornes du glisseur de taille de note : fraction de la largeur affichée.
    Petit = 4× plus petit que l'ancien cran « ÷32 » ; grand = l'ancien ÷14.
    Le glisseur est continu (step « any ») — la fraction exacte choisie
    voyage avec la note jusqu'au composite. */
export const TEXT_SIZE_MIN = 1 / 128;
export const TEXT_SIZE_MAX = 1 / 14;
export const DEFAULT_TEXT_SIZE = 1 / 22; // l'ancien cran moyen
/** Tailles de tampon : côté en fraction de la largeur de l'image — mêmes
    bornes que le glisseur (2 % = 4× l'ancien petit de 8 % ; max 20 % inchangé). */
export const STAMP_SIZE_MIN = 0.02;
export const STAMP_SIZE_MAX = 0.2;
export const DEFAULT_STAMP_SIZE = 0.13; // l'ancien cran moyen

/** Taille de texte relative à l'image affichée — `size` est la fraction
    choisie au glisseur ; proportionnelle pure, sans plancher : l'aperçu et
    le composite rendent exactement la même chose à n'importe quelle échelle. */
export function textFontSize(displayedWidth: number, size: number = DEFAULT_TEXT_SIZE): number {
  return Math.round(displayedWidth * size);
}

/**
 * Fond de lisibilité derrière une note : l'ivoire et l'or se perdent sur une
 * carte claire, l'encre et le sang sur une zone sombre. On mesure la
 * luminance du texte — clair → scrim encre translucide, foncé → parchemin
 * translucide. Utilisé PARTOUT (span de session ET composite enregistré)
 * pour que l'aperçu ressemble à l'enregistré.
 */
export function noteBackdrop(color: string): string {
  const lin = (hex: string) => {
    const c = Number.parseInt(hex, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum =
    0.2126 * lin(color.slice(1, 3)) +
    0.7152 * lin(color.slice(3, 5)) +
    0.0722 * lin(color.slice(5, 7));
  // Seuil 0,18 : l'or (≈0,33) part sur scrim sombre, le sang (≈0,05) sur parchemin.
  return lum >= 0.18 ? 'rgba(42,31,20,0.55)' : 'rgba(253,250,243,0.82)';
}

/**
 * Ancre de DESSIN d'une note (son coin haut-gauche) : le texte coule vers la
 * droite et le bas, donc une ancre posée sur le bord droit/bas — ou un peu
 * au-delà (tape dans la marge noire, glissé calé au bord) — engloutirait la
 * note tout entière du composite. On ramène l'ancre à un demi-glyphe DANS
 * l'image : la note s'écrit tronquée au bord, jamais disparue. Utilisée À
 * L'IDENTIQUE par l'aperçu de session et le composite enregistré — l'aperçu
 * reste fidèle à l'enregistré. `aspect` = largeur / hauteur de l'image
 * (identique en rect affiché et en pixels naturels : object-contain).
 */
export function noteDrawAnchor(
  nx: number,
  ny: number,
  size: number,
  aspect: number,
): { nx: number; ny: number } {
  // size est une fraction de la LARGEUR ; en fraction de HAUTEUR, un glyphe
  // vaut size × aspect.
  return {
    nx: Math.min(nx, 1 - size * 0.5),
    ny: Math.min(ny, 1 - size * aspect * 0.5),
  };
}

/** L'élément tapé appartient-il au chrome annotation (barre, palette, saisie) ? */
export function isAnnotationUI(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[data-annotation-ui]');
}

/** Id de la note posée visée (span draggable), sinon null. */
export function noteIdFromTarget(target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest('[data-note-id]');
  return el ? Number(el.getAttribute('data-note-id')) : null;
}

/** Id du tampon visé (img draggable), sinon null. */
export function stampIdFromTarget(target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest('[data-stamp-id]');
  return el ? Number(el.getAttribute('data-stamp-id')) : null;
}

/** Position écran de la saisie flottante (note posée au point tapé) — la
    forme de l'état local du composant, partagée avec les parts. */
export interface PendingTextPos {
  nx: number;
  ny: number;
  sx: number;
  sy: number;
}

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
interface SaveCompositeDeps {
  editableEntryId?: number;
  saving: boolean;
  annotationsRef: RefObject<Annotation[]>;
  imgRef: RefObject<HTMLImageElement | null>;
  setSaving: Dispatch<SetStateAction<boolean>>;
  setSaveError: Dispatch<SetStateAction<string>>;
  queryClient: QueryClient;
  onCloseRef: RefObject<() => void>;
  t: TFunction;
}

export const saveComposite = async ({
  editableEntryId,
  saving,
  annotationsRef,
  imgRef,
  setSaving,
  setSaveError,
  queryClient,
  onCloseRef,
  t,
}: SaveCompositeDeps): Promise<void> => {
  if (!editableEntryId || saving || annotationsRef.current.length === 0) return;
  const img = imgRef.current;
  if (!img?.naturalWidth) return;
  setSaving(true);
  setSaveError('');
  try {
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Tampons : décodage AVANT le tracé — un SVG demandé au vol qui ne serait
    // pas prêt se dessinerait à vide (bande manquante, leçon du fixture PNG).
    const stampImages = new Map<string, HTMLImageElement>();
    for (const a of annotationsRef.current) {
      if (a.kind === 'stamp' && !stampImages.has(a.key)) {
        const stampImg = new Image();
        stampImg.src = stampUrl(a.key);
        stampImages.set(a.key, stampImg);
      }
    }
    await Promise.all(
      [...stampImages.values()].map(
        (stampImg) =>
          new Promise<void>((resolve) => {
            if (stampImg.complete) resolve();
            else {
              stampImg.onload = () => resolve();
              stampImg.onerror = () => resolve();
            }
          }),
      ),
    );
    // La pile de --font-body (celle que les spans d'aperçu rendent
    // réellement) : les métriques du composite doivent être celles de
    // l'aperçu — une autre police changerait la largeur du texte, donc la
    // boîte, la troncature au bord et la position de chaque glyphe.
    const bodyFamily =
      getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim() ||
      'ui-serif, Georgia, serif';
    for (const a of annotationsRef.current) {
      if (a.kind === 'stroke') {
        ctx.strokeStyle = a.color;
        ctx.fillStyle = a.color;
        ctx.lineWidth = Math.max(1, (a.width * W) / 1000);
        if (a.points.length === 1) {
          ctx.beginPath();
          ctx.arc(a.points[0][0] * W, a.points[0][1] * H, ctx.lineWidth / 2, 0, Math.PI * 2);
          ctx.fill();
          continue;
        }
        ctx.beginPath();
        for (const [nx, ny] of a.points) ctx.lineTo(nx * W, ny * H);
        ctx.stroke();
      } else if (a.kind === 'stamp') {
        const stampImg = stampImages.get(a.key);
        if (stampImg) {
          const s = a.size * W;
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
          ctx.shadowBlur = 3;
          ctx.shadowOffsetY = 2;
          ctx.drawImage(stampImg, a.nx * W - s / 2, a.ny * H - s / 2, s, s);
          ctx.restore();
        }
      } else {
        const fontPx = textFontSize(W, a.size);
        ctx.font = `italic ${fontPx}px ${bodyFamily}`;
        // Ancre HAUT-GAUCHE à (nx, ny) — la même sémantique que l'aperçu
        // (span ancré top-left, fond DEPUIS l'ancre, texte décalé des
        // mêmes paddings) : la note enregistrée tombe pile où la note de
        // session s'affichait, à tout zoom. Borne noteDrawAnchor : posée
        // un peu hors cadre, la note s'écrit tronquée au bord.
        ctx.textBaseline = 'top';
        const anchor = noteDrawAnchor(a.nx, a.ny, a.size, W / H);
        const tx = anchor.nx * W;
        const ty = anchor.ny * H;
        const m = ctx.measureText(a.text);
        // Boîte du span d'aperçu, à l'identique : padding 0.3em/0.05em,
        // hauteur lineHeight 1 + 2 × padY, rayon 0.25em, ombre portée
        // (approximée — canvas ne porte qu'une ombre, l'aperçu deux).
        const padX = fontPx * 0.3;
        const padY = fontPx * 0.05;
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 2;
        ctx.shadowOffsetY = 1;
        ctx.fillStyle = noteBackdrop(a.color);
        ctx.beginPath();
        const rc = ctx as CanvasRenderingContext2D & {
          roundRect?: (x: number, y: number, w: number, h: number, r: number) => void;
        };
        if (typeof rc.roundRect === 'function') {
          rc.roundRect(tx, ty, m.width + padX * 2, fontPx + padY * 2, fontPx * 0.25);
        } else {
          ctx.rect(tx, ty, m.width + padX * 2, fontPx + padY * 2);
        }
        ctx.fill();
        ctx.fillStyle = a.color;
        ctx.fillText(a.text, tx + padX, ty + padY);
        ctx.restore();
      }
    }
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    if (!blob) throw new Error('encode');
    const form = new FormData();
    form.append('image', blob, 'annotation.jpg');
    // L'instance axios force JSON — laisser le navigateur poser la boundary
    // multipart (sinon FST_INVALID_MULTIPART, leçon GmDashboardPage).
    await api.post(`/api/inventory/${editableEntryId}/annotation`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // Upload sur liaison lente : hors du timeout axios par défaut (15 s).
      timeout: 120_000,
    });
    // La suppression d'écho WS saute l'auteur : on invalide soi-même la
    // feuille — la ligne re-render sur le dérivé (même libellé, glyphe intact).
    await queryClient.invalidateQueries({ queryKey: ['inventory'] });
    onCloseRef.current();
  } catch {
    // Jamais de perte silencieuse : les annotations restent en session.
    setSaveError(t('image.enregistrement.impossible'));
  } finally {
    setSaving(false);
  }
};

/** Entrée dans la saisie flottante : fige la note au point tapé. */
/** Dépendances de la saisie flottante : fige la note au point tapé
    (corps déplacé verbatim). */
interface CommitDraftNoteDeps {
  pendingTextRef: RefObject<PendingTextPos | null>;
  setPendingText: Dispatch<SetStateAction<PendingTextPos | null>>;
  draft: string;
  noteIdRef: RefObject<number>;
  setAnnotations: Dispatch<SetStateAction<Annotation[]>>;
  color: string;
  textSize: number;
  setDraft: Dispatch<SetStateAction<string>>;
  setTool: Dispatch<SetStateAction<Tool>>;
}

export const commitDraftNoteImpl = ({
  pendingTextRef,
  setPendingText,
  draft,
  noteIdRef,
  setAnnotations,
  color,
  textSize,
  setDraft,
  setTool,
}: CommitDraftNoteDeps): void => {
  const pending = pendingTextRef.current;
  if (!pending) return;
  // Verrou immédiat : le blur qui suit Entrée ne doit pas re-commiter la
  // même note (le ref ne se resynchronise qu'au prochain rendu).
  pendingTextRef.current = null;
  setPendingText(null);
  const text = draft.trim();
  if (text) {
    setAnnotations((list) => [
      ...list,
      {
        kind: 'text',
        id: ++noteIdRef.current,
        nx: pending.nx,
        ny: pending.ny,
        text,
        color,
        size: textSize,
      },
    ]);
  }
  setDraft('');
  setTool('navigate');
};

// Focus + scroll lock (hook partagé, empilable) + Échap + piège Tab
// (chrome annotation focusable).
/** Dépendances du focus/Échap/Tab — refs et états du composant hôte.
    Le scroll lock et l'effet voyagent tels quels. */
interface ViewerKeyboardDeps {
  previousFocus: RefObject<HTMLElement | null>;
  closeBtnRef: RefObject<HTMLButtonElement | null>;
  pendingTextRef: RefObject<PendingTextPos | null>;
  discardRef: RefObject<boolean>;
  setDiscardConfirm: Dispatch<SetStateAction<boolean>>;
  requestCloseRef: RefObject<() => void>;
  rootRef: RefObject<HTMLDivElement | null>;
}

export function useViewerKeyboard({
  previousFocus,
  closeBtnRef,
  pendingTextRef,
  discardRef,
  setDiscardConfirm,
  requestCloseRef,
  rootRef,
}: ViewerKeyboardDeps): void {
  useBodyScrollLock(true);
  useEffect(() => {
    previousFocus.current = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        // Saisie de texte ouverte : Échap l'annule (onKeyDown du champ), pas la vue.
        if (pendingTextRef.current) return;
        if (discardRef.current) {
          setDiscardConfirm(false);
          return;
        }
        requestCloseRef.current();
      } else if (e.key === 'Tab') {
        // Le chrome de la visionneuse est le seul focusable : on y boucle.
        e.preventDefault();
        const focusables = rootRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input',
        );
        if (!focusables || focusables.length === 0) {
          closeBtnRef.current?.focus();
          return;
        }
        const index = Array.prototype.indexOf.call(focusables, document.activeElement);
        const next = e.shiftKey
          ? focusables[(index - 1 + focusables.length) % focusables.length]
          : focusables[(index + 1) % focusables.length];
        next.focus();
      }
    };
    document.addEventListener('keydown', handleKey, true);
    return () => {
      document.removeEventListener('keydown', handleKey, true);
      previousFocus.current?.focus();
    };
  }, [
    previousFocus,
    closeBtnRef,
    pendingTextRef,
    discardRef,
    setDiscardConfirm,
    requestCloseRef,
    rootRef,
  ]);
}

// Desktop : molette = zoom continu (non-passif pour preventDefault).
// zoomTo vit dans un ref : le listener se bind une fois, sans closure périmée.
// En mode dessin/écrire, le zoom est FIGÉ au niveau courant : on dessine sur
// une zone stable, l'échelle ne glisse pas sous le doigt.
/** Dépendances de la molette — les refs du moteur d'interaction. */
interface ViewerWheelDeps {
  rootRef: RefObject<HTMLDivElement | null>;
  toolRef: RefObject<Tool>;
  zoomToRef: RefObject<(target: number, px: number, py: number) => void>;
  viewRef: RefObject<View>;
}

export function useViewerWheel({ rootRef, toolRef, zoomToRef, viewRef }: ViewerWheelDeps): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (toolRef.current !== 'navigate') return; // zoom figé en édition
      zoomToRef.current(viewRef.current.scale * factor(e.deltaY), e.clientX, e.clientY);
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [rootRef, toolRef, zoomToRef, viewRef]);
}

/** Facteur de zoom continu par cran de molette (isolé pour le listener unique). */
export function factor(deltaY: number): number {
  return Math.exp(-deltaY * 0.0015);
}
