// Visionneuse d'objets — moteur d'interaction : bookkeeping de pointeurs
// (pan, pince, traits, notes, tampons), aides de projection, gestionnaires
// du plateau plein écran et interactions clavier/molette.

import {
  type Dispatch,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
} from 'react';
import type { TFunction } from 'i18next';
import {
  type View,
  anchorPinchImpl,
  applyPinchImpl,
  clampPanImpl,
  DOUBLE_TAP_ZOOM,
  zoomToImpl,
} from './ItemImageViewer-camera';
import {
  type Annotation,
  type PendingTextPos,
  type StrokeAnnotation,
  type Tool,
  isAnnotationUI,
  noteIdFromTarget,
  stampIdFromTarget,
} from './ItemImageViewer-annotations';
import { useBodyScrollLock } from './ui';
import type { StampKey } from './stamps';

/** Dépendances du moteur d'interaction — refs et états du composant
    hôte ; les corps des gestionnaires sont des déplacements verbatim. */
interface ViewerGesturesDeps {
  annotationsRef: RefObject<Annotation[]>;
  pendingTextRef: RefObject<PendingTextPos | null>;
  noteIdRef: RefObject<number>;
  viewRef: RefObject<View>;
  imgRef: RefObject<HTMLImageElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  containRef: RefObject<{ w: number; h: number }>;
  requestCloseRef: RefObject<() => void>;
  setView: Dispatch<SetStateAction<View>>;
  setPanning: Dispatch<SetStateAction<boolean>>;
  setAnnounce: Dispatch<SetStateAction<string>>;
  setAnnotations: Dispatch<SetStateAction<Annotation[]>>;
  setPendingText: Dispatch<SetStateAction<PendingTextPos | null>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setSelectedNoteId: Dispatch<SetStateAction<number | null>>;
  setSelectedStampId: Dispatch<SetStateAction<number | null>>;
  t: TFunction;
  tool: Tool;
  loaded: boolean;
  view: View;
  zoomed: boolean;
  annotations: Annotation[];
  color: string;
  strokeWidth: number;
  textSize: number;
  stampKey: StampKey;
  stampSize: number;
  draft: string;
}

// ---------- Canvas overlay : rejoue traits + trait en cours ----------

/** Peint tous les traits, clippés au rect affiché de l'image (zoom compris). */
const paintStrokesImpl = ({
  canvasRef,
  imgRef,
  annotationsRef,
  activeStrokeRef,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  imgRef: RefObject<HTMLImageElement | null>;
  annotationsRef: RefObject<Annotation[]>;
  activeStrokeRef: RefObject<StrokeAnnotation | null>;
}): void => {
  const canvas = canvasRef.current;
  const img = imgRef.current;
  if (!canvas || !img) return;
  const rect = img.getBoundingClientRect();
  if (rect.width === 0) return;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const all = activeStrokeRef.current
    ? [...annotationsRef.current, activeStrokeRef.current]
    : annotationsRef.current;
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.left, rect.top, rect.width, rect.height);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const a of all) {
    if (a.kind !== 'stroke') continue;
    ctx.strokeStyle = a.color;
    ctx.fillStyle = a.color;
    ctx.lineWidth = Math.max(1.5, (a.width * rect.width) / 1000);
    const pts = a.points.map(
      ([nx, ny]) => [rect.left + nx * rect.width, rect.top + ny * rect.height] as const,
    );
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0][0], pts[0][1], ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.restore();
};

// ---------- Projections — déplacement verbatim ----------

/** Point normalisé [0..1] du pointeur sur l'image affichée (rect zoomé). */
const normalizePointImpl = (
  clientX: number,
  clientY: number,
  imgRef: RefObject<HTMLImageElement | null>,
): [number, number] | null => {
  const rect = imgRef.current?.getBoundingClientRect();
  if (!rect || rect.width === 0 || rect.height === 0) return null;
  return [(clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height];
};

/**
 * Rect AFFICHÉ de l'image, relu au moment de l'appel — l'ancre unique de
 * tout le placement (traits sur le canvas, conteneur clippant, projection
 * des notes et tampons). Le rect VIVENT inclut déjà pan/zoom : une note à
 * (nx, ny) se projette à left + nx × width, sans répliquer la formule de
 * transform. Relire à chaque rendu (et jamais « une fois pour toutes »)
 * est le contrat : une ancre capturée pendant l'animation d'entrée — ou
 * entre deux changements de vue — projetait tout le chrome d'annotation
 * avec quelques pour-cent de décalage (leçon CI : traits et notes
 * vieillissaient différemment du rect réel).
 */
const liveImageRectImpl = (imgRef: RefObject<HTMLImageElement | null>): DOMRect | null => {
  const rect = imgRef.current?.getBoundingClientRect();
  return rect && rect.width > 0 ? rect : null;
};

/** Écran ← image normalisée, via le rect affiché relu à l'appel. */
const projectToScreenImpl = (
  nx: number,
  ny: number,
  imgRef: RefObject<HTMLImageElement | null>,
): { x: number; y: number } | null => {
  const rect = liveImageRectImpl(imgRef);
  if (!rect) return null;
  return { x: rect.left + nx * rect.width, y: rect.top + ny * rect.height };
};

// ---------- Hook : pointeurs, pince, traits, notes, tampons ----------

export function useViewerGestures({
  annotationsRef,
  pendingTextRef,
  noteIdRef,
  viewRef,
  imgRef,
  canvasRef,
  containRef,
  requestCloseRef,
  setView,
  setPanning,
  setAnnounce,
  setAnnotations,
  setPendingText,
  setDraft,
  setSelectedNoteId,
  setSelectedStampId,
  t,
  tool,
  loaded,
  view,
  zoomed,
  annotations,
  color,
  strokeWidth,
  textSize,
  stampKey,
  stampSize,
  draft,
}: ViewerGesturesDeps) {
  // Pointer bookkeeping (souris + tactile unifiés).
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const movedRef = useRef(false);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  // Note posée en cours de déplacement : on mémorise l'ÉCART entre le pointeur
  // et l'ancre de la note au départ — la note suit le DELTA du pointeur sans
  // sauter sous le doigt (l'ancre n'est pas le milieu de la note).
  const dragNoteRef = useRef<{
    id: number;
    pointerNx: number;
    pointerNy: number;
    noteNx: number;
    noteNy: number;
  } | null>(null);
  // Tampon attrapé : même ancrage que la note, mais la remontée sans vrai
  // mouvement compte comme une tape → sélection (le glissé reste un déplacement).
  const dragStampRef = useRef<{
    id: number;
    pointerNx: number;
    pointerNy: number;
    stampNx: number;
    stampNy: number;
  } | null>(null);

  // ---------- Pince à deux doigts (zoom + pan natifs) ----------
  // Pointeurs suivis (hors chrome d'annotation) + ancrage du geste capturé au
  // départ (et réancré si un doigt surnuméraire part). Le `touch-none` de la
  // racine garantit que ces pointeurs arrivent SANS intervention du navigateur.
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
    startMid: { x: number; y: number };
    startX: number;
    startY: number;
  } | null>(null);

  const activeStrokeRef = useRef<StrokeAnnotation | null>(null);

  const paintStrokes = () =>
    paintStrokesImpl({ canvasRef, imgRef, annotationsRef, activeStrokeRef });

  const clampPan = (v: View): View => clampPanImpl(v, containRef);

  const zoomTo = (target: number, px: number, py: number) =>
    zoomToImpl(target, px, py, { setView, setAnnounce, t, clampPan });

  const normalizePoint = (clientX: number, clientY: number): [number, number] | null =>
    normalizePointImpl(clientX, clientY, imgRef);

  const liveImageRect = (): DOMRect | null => liveImageRectImpl(imgRef);

  const projectToScreen = (nx: number, ny: number): { x: number; y: number } | null =>
    projectToScreenImpl(nx, ny, imgRef);

  const anchorPinch = () => anchorPinchImpl(pointersRef, pinchRef, viewRef);

  const applyPinch = () => applyPinchImpl({ pinchRef, pointersRef, setView, clampPan });

  const toolRef = useRef(tool);
  toolRef.current = tool;
  const zoomToRef = useRef(zoomTo);
  zoomToRef.current = zoomTo;

  useEffect(() => {
    paintStrokes();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paintStrokes lit les refs ; le lister relancerait l'effet à chaque rendu (voir la note ci-dessous).
  }, [annotations, view, loaded, tool]);
  // Note de dépendances (ex-suppression Biome) : repaint piloté par les états qui bougent le rendu (annotations, vue, chargement, outil) ; paintStrokes se recrée à chaque rendu et lit les refs — l'ajouter relancerait l'effet en boucle.

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (isAnnotationUI(e.target)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size >= 2) {
      // Deux doigts : pince, quel que soit l'outil (un doigt dessine,
      // deux naviguent — gestes d'annotation standard). Un trait en
      // cours est figé tel quel ; le pan simple est coupé ; la remontée
      // ne devra jamais compter pour une tape.
      const stroke = activeStrokeRef.current;
      if (stroke) {
        activeStrokeRef.current = null;
        setAnnotations((list) => [...list, stroke]);
      }
      dragRef.current = null;
      dragNoteRef.current = null;
      dragStampRef.current = null;
      setPanning(false);
      movedRef.current = true;
      anchorPinch();
      return;
    }
    // Note posée visée : déplacement à la main (avant enregistrement),
    // depuis n'importe quel outil — la note suit le pointeur SANS sauter :
    // on part de l'écart pointeur↔ancre au moment de l'attrape.
    const noteId = noteIdFromTarget(e.target);
    if (noteId != null) {
      const note = annotationsRef.current.find(
        (x): x is Extract<Annotation, { kind: 'text' }> => x.kind === 'text' && x.id === noteId,
      );
      const p = normalizePoint(e.clientX, e.clientY);
      if (note && p) {
        dragNoteRef.current = {
          id: noteId,
          pointerNx: p[0],
          pointerNy: p[1],
          noteNx: note.nx,
          noteNy: note.ny,
        };
        // Comme les tampons : la remontée SANS mouvement compte comme une
        // tape → sélection ; un vrai glissé reste un déplacement.
        movedRef.current = false;
      }
      return;
    }
    // Tampon attrapé : même glissé ancré que les notes, mais la remontée
    // SANS mouvement compte comme une tape → sélection (recadrage).
    const stampId = stampIdFromTarget(e.target);
    if (stampId != null) {
      const stamp = annotationsRef.current.find(
        (x): x is Extract<Annotation, { kind: 'stamp' }> => x.kind === 'stamp' && x.id === stampId,
      );
      const p = normalizePoint(e.clientX, e.clientY);
      if (stamp && p) {
        dragStampRef.current = {
          id: stampId,
          pointerNx: p[0],
          pointerNy: p[1],
          stampNx: stamp.nx,
          stampNy: stamp.ny,
        };
        movedRef.current = false;
      }
      return;
    }
    if (tool === 'draw' && loaded) {
      const p = normalizePoint(e.clientX, e.clientY);
      if (p) {
        activeStrokeRef.current = { kind: 'stroke', points: [p], color, width: strokeWidth };
        paintStrokes();
      }
      return;
    }
    dragRef.current = { x: e.clientX, y: e.clientY, tx: view.x, ty: view.y };
    movedRef.current = false;
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pinchRef.current) {
      applyPinch();
      return;
    }
    // Note en déplacement : delta normalisé du pointeur appliqué à l'ancre
    // de départ (borné à l'image) — insensible au zoom comme à l'échelle du
    // rect, le composite gardera exactement la pose affichée. Le geste ne
    // devient un déplacement qu'après un vrai mouvement : sinon la remontée
    // sera une tape de sélection (même contrat que les tampons).
    const dragNote = dragNoteRef.current;
    if (dragNote != null) {
      const p = normalizePoint(e.clientX, e.clientY);
      if (p) {
        const dx = p[0] - dragNote.pointerNx;
        const dy = p[1] - dragNote.pointerNy;
        if (!movedRef.current && Math.hypot(dx, dy) > 0.01) movedRef.current = true;
        if (movedRef.current) {
          const nx = Math.min(1, Math.max(0, dragNote.noteNx + dx));
          const ny = Math.min(1, Math.max(0, dragNote.noteNy + dy));
          setAnnotations((list) =>
            list.map((x) => (x.kind === 'text' && x.id === dragNote.id ? { ...x, nx, ny } : x)),
          );
        }
      }
      return;
    }
    // Tampon en déplacement : même ancrage que la note, mais le geste ne
    // devient un déplacement qu'après un vrai mouvement — sinon la remontée
    // sera une tape de sélection. Le centre reste dans l'image (marge =
    // demi-tampon) : l'aperçu et le composite montrent la même pose.
    const dragStamp = dragStampRef.current;
    if (dragStamp != null) {
      const p = normalizePoint(e.clientX, e.clientY);
      if (p) {
        const dx = p[0] - dragStamp.pointerNx;
        const dy = p[1] - dragStamp.pointerNy;
        if (!movedRef.current && Math.hypot(dx, dy) > 0.01) movedRef.current = true;
        if (movedRef.current) {
          const stamp = annotationsRef.current.find(
            (x): x is Extract<Annotation, { kind: 'stamp' }> =>
              x.kind === 'stamp' && x.id === dragStamp.id,
          );
          const half = stamp ? stamp.size / 2 : 0;
          const nx = Math.min(1 - half, Math.max(half, dragStamp.stampNx + dx));
          const ny = Math.min(1 - half, Math.max(half, dragStamp.stampNy + dy));
          setAnnotations((list) =>
            list.map((x) => (x.kind === 'stamp' && x.id === dragStamp.id ? { ...x, nx, ny } : x)),
          );
        }
      }
      return;
    }
    const active = activeStrokeRef.current;
    if (active) {
      const p = normalizePoint(e.clientX, e.clientY);
      const last = active.points[active.points.length - 1];
      if (p && Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.004) {
        active.points.push(p);
        paintStrokes();
      }
      return;
    }
    if (tool !== 'navigate') {
      // Tampons : mesurer le glissé — on ne pose PAS un tampon quand la
      // remontée termine un geste de déplacement raté (le pan est coupé).
      if (tool === 'stamp' && dragRef.current && !movedRef.current) {
        const d = dragRef.current;
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) movedRef.current = true;
      }
      return; // dessin/écrire/tampons : le pan est coupé
    }
    const d = dragRef.current;
    if (!d || !zoomed) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!movedRef.current && Math.hypot(dx, dy) > 6) {
      movedRef.current = true;
      setPanning(true);
    }
    if (!movedRef.current) return;
    setView((v) => clampPan({ scale: v.scale, x: d.tx + dx, y: d.ty + dy }));
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    const dragNote = dragNoteRef.current;
    dragNoteRef.current = null;
    const dragStamp = dragStampRef.current;
    dragStampRef.current = null;
    if (dragNote != null) {
      // Tape (sans vrai glissé) sur une note, en mode écriture : bascule
      // de la sélection — le glisseur recadre la note en direct. Hors
      // mode écriture, le geste est simplement consommé.
      if (!movedRef.current && toolRef.current === 'text') {
        setSelectedNoteId((cur) => (cur === dragNote.id ? null : dragNote.id));
      }
      return; // attrapée : jamais une pose, un zoom ni une fermeture
    }
    if (dragStamp != null) {
      // Tape (sans vrai glissé) sur un tampon, en mode tampons : bascule
      // de la sélection — la pilule des tailles le recadre sur place.
      // Hors mode tampons, le geste est simplement consommé.
      if (!movedRef.current && toolRef.current === 'stamp') {
        setSelectedStampId((cur) => (cur === dragStamp.id ? null : dragStamp.id));
      }
      return; // attrapé : jamais une pose, un zoom ni une fermeture
    }
    if (pinchRef.current) {
      if (pointersRef.current.size >= 2) {
        anchorPinch(); // un doigt surnuméraire parti : réancrer sur les restants
        return;
      }
      pinchRef.current = null;
      setAnnounce(
        viewRef.current.scale <= 1.01
          ? t('image.taille.d.ecran')
          : t('image.zoom.pct', { n: Math.round(viewRef.current.scale * 100) }),
      );
      // Un doigt reste : il devient un pan (en navigation) depuis l'état
      // courant — jamais une tape, le geste est déjà consommé.
      if (
        pointersRef.current.size === 1 &&
        toolRef.current === 'navigate' &&
        viewRef.current.scale > 1.01
      ) {
        const [p] = [...pointersRef.current.values()];
        dragRef.current = { x: p.x, y: p.y, tx: viewRef.current.x, ty: viewRef.current.y };
        movedRef.current = true;
      }
      return;
    }
    if (activeStrokeRef.current) {
      const stroke = activeStrokeRef.current;
      activeStrokeRef.current = null;
      setAnnotations((list) => [...list, stroke]);
      return;
    }
    const d = dragRef.current;
    dragRef.current = null;
    setPanning(false);
    if (!d) return;
    if (movedRef.current) return; // c'était un pan, pas une tape
    if (tool === 'text' && loaded) {
      // Relocalisation : figer d'abord une note à moitié tapée (même
      // ajout que commitDraftNote, sans quitter le mode texte).
      if (pendingTextRef.current && draft.trim()) {
        const pending = pendingTextRef.current;
        const text = draft.trim();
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
      const p = normalizePoint(e.clientX, e.clientY);
      if (p) {
        // Le ref est mis à jour immédiatement : les événements souris de
        // compat de CETTE tape arrivent juste après (voir onMouseDown).
        // Tape bornée à l'image (même contrat que le glissé) : une tape
        // dans la marge noire pose la note AU BORD, et noteDrawAnchor
        // l'écrit tronquée au lieu de la laisser disparaître.
        pendingTextRef.current = {
          nx: Math.min(1, Math.max(0, p[0])),
          ny: Math.min(1, Math.max(0, p[1])),
          sx: e.clientX,
          sy: e.clientY,
        };
        setPendingText(pendingTextRef.current);
        setDraft('');
      }
      return;
    }
    if (tool === 'stamp' && loaded) {
      // Pose : le tampon courant se centre sur le point tapé, taille
      // courante — et le mode reste actif (on en pose plusieurs de suite).
      if (e.target !== imgRef.current) return; // pose sur l'image uniquement
      if (movedRef.current) return; // c'était un glissé raté, pas une tape
      const p = normalizePoint(e.clientX, e.clientY);
      if (p) {
        const half = stampSize / 2;
        setAnnotations((list) => [
          ...list,
          {
            kind: 'stamp',
            id: ++noteIdRef.current,
            nx: Math.min(1 - half, Math.max(half, p[0])),
            ny: Math.min(1 - half, Math.max(half, p[1])),
            key: stampKey,
            size: stampSize,
          },
        ]);
      }
      return;
    }
    if (tool !== 'navigate') return; // pas de fermeture/zoom hors navigateur
    const onBackdrop = e.target === e.currentTarget;
    const now = performance.now();
    const last = lastTapRef.current;
    lastTapRef.current = { t: now, x: e.clientX, y: e.clientY };
    const isDouble = !!(
      last &&
      now - last.t <= 300 &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40
    );
    if (isDouble && !onBackdrop) {
      lastTapRef.current = null;
      zoomTo(zoomed ? 1 : DOUBLE_TAP_ZOOM, e.clientX, e.clientY);
      return;
    }
    // Fermeture par tape hors image — uniquement au repos 1×.
    if (onBackdrop && !zoomed) requestCloseRef.current();
  };

  const onPointerCancel = (e: PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    dragNoteRef.current = null;
    dragStampRef.current = null;
    if (pinchRef.current) {
      if (pointersRef.current.size >= 2) anchorPinch();
      else pinchRef.current = null;
      return;
    }
    if (activeStrokeRef.current) {
      const stroke = activeStrokeRef.current;
      activeStrokeRef.current = null;
      setAnnotations((list) => [...list, stroke]);
    }
    dragRef.current = null;
    setPanning(false);
  };

  const onMouseDown = (e: MouseEvent<HTMLDivElement>) => {
    // Piège mobile : les événements souris de COMPATIBILITÉ d'une tape
    // arrivent APRÈS son pointerup — donc APRÈS l'ouverture du champ de
    // note. Ce mousedown parasite vole le focus (blur → note vide → champ
    // refermé aussitôt). Annuler son action par défaut (le déplacement de
    // focus) tant qu'une saisie est ouverte ; le chrome d'annotation et
    // le reste de l'interaction passent par les pointer events.
    if (pendingTextRef.current && !isAnnotationUI(e.target)) e.preventDefault();
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onMouseDown,
    toolRef,
    zoomToRef,
    liveImageRect,
    projectToScreen,
  };
}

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
