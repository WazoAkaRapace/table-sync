// déplacement pur depuis ItemImageViewer.tsx (ratchet R1) — les surfaces
// JSX de la visionneuse : chrome flottant, zone image, superpositions
// tampons/notes, saisie de note, indice gestuel et barre d'outils
// d'annotation (chaque composant reçoit les états/setters du composant
// hôte en props, le JSX est déplacé verbatim).

import { useRef, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from './Glyph';
import { type StampKey, STAMPS, stampUrl } from './stamps';
import { ConfirmButton } from './ui';
import {
  type Annotation,
  type PendingTextPos,
  type Tool,
  noteBackdrop,
  noteDrawAnchor,
  STAMP_SIZE_MAX,
  STAMP_SIZE_MIN,
  STROKE_COLORS,
  STROKE_WIDTHS,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  textFontSize,
} from './ItemImageViewer-annotations';
import { type View } from './ItemImageViewer-camera';

export function ViewerChrome({
  name,
  closeBtnRef,
  requestCloseRef,
}: {
  name: string;
  closeBtnRef: RefObject<HTMLButtonElement | null>;
  requestCloseRef: RefObject<() => void>;
}) {
  const { t } = useTranslation();
  return (
    <>
      {/* Chrome flottant : le nom et ✕ posent SUR l'image, pas de bandeau.
          pointer-events-none sur le bandeau, auto sur ✕ — les tapes passent
          au travers vers l'image (la zone ne vole aucun pixel d'interaction). */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pl-4 pr-2">
        <span className="min-w-0 truncate font-display text-sm text-night-50">{name}</span>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={() => requestCloseRef.current()}
          aria-label={t('image.fermer')}
          className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-night-50 transition-colors hover:bg-white/10"
        >
          <Glyph name="close" />
        </button>
      </div>
    </>
  );
}

export function ViewerImageArea({
  src,
  view,
  imgRef,
  imageAreaRef,
  containRef,
  setLoaded,
}: {
  src: string;
  view: View;
  imgRef: RefObject<HTMLImageElement | null>;
  imageAreaRef: RefObject<HTMLDivElement | null>;
  containRef: RefObject<{ w: number; h: number }>;
  setLoaded: Dispatch<SetStateAction<boolean>>;
}) {
  return (
    <>
      {/* L'image possède l'écran — object-contain sur TOUT l'écran, zoom/pan
          sur l'img seule. Le conteneur est absolute inset-0 : l'apparition de
          la barre d'outils ne redimensionne PLUS la zone image (leçon
          2026-08-23 : en flux, la barre décalait l'image, l'ancre 1× des
          textes partait au mauvais endroit et le saut visuel cassait le zoom
          de travail). */}
      <div
        ref={imageAreaRef}
        className="viewer-image-enter absolute inset-0 flex items-center justify-center"
      >
        <img
          ref={imgRef}
          src={src}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            const ratio = img.naturalWidth / img.naturalHeight;
            let w = window.innerWidth;
            let h = w / ratio;
            if (h > window.innerHeight) {
              h = window.innerHeight;
              w = h * ratio;
            }
            containRef.current = { w, h };
            setLoaded(true);
          }}
          className="max-h-full max-w-full object-contain"
          style={{ transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }}
        />
      </div>
    </>
  );
}

export function StampOverlays({
  annotations,
  renderRect,
  projectToScreen,
  selectedStampId,
}: {
  annotations: Annotation[];
  renderRect: DOMRect;
  projectToScreen: (nx: number, ny: number) => { x: number; y: number } | null;
  selectedStampId: number | null;
}) {
  return (
    <>
      {/* Tampons posés : imgs ancrés sur le rect affiché relu à chaque rendu
          (suivent pan/zoom et l'animation d'entrée sans ancre périmée). */}
      {annotations.map((a) => {
        if (a.kind !== 'stamp') return null;
        const p = projectToScreen(a.nx, a.ny);
        if (!p) return null;
        const s = a.size * renderRect.width;
        const selected = selectedStampId === a.id;
        return (
          <img
            key={`stamp-${a.id}`}
            data-stamp-id={a.id}
            data-selected={selected || undefined}
            src={stampUrl(a.key)}
            alt=""
            draggable={false}
            className={`pointer-events-auto absolute touch-none ${
              selected ? 'rounded-lg ring-2 ring-gold-300' : 'cursor-move'
            }`}
            style={{
              left: p.x - s / 2,
              top: p.y - s / 2,
              width: s,
              height: s,
              // Même traitement d'ombre que les notes (textShadow) : le
              // tampon se détache des cartes chargées ; le composite
              // applique la même ombre pour que l'aperçu reste fidèle.
              filter: 'drop-shadow(0 2px 3px rgba(0, 0, 0, 0.5))',
            }}
          />
        );
      })}
    </>
  );
}

export function NoteOverlays({
  annotations,
  renderRect,
  projectToScreen,
  selectedNoteId,
}: {
  annotations: Annotation[];
  renderRect: DOMRect;
  projectToScreen: (nx: number, ny: number) => { x: number; y: number } | null;
  selectedNoteId: number | null;
}) {
  return (
    <>
      {/* Notes posées : clippées au rect affiché de l'image — même idiome que
          les traits sur le canvas. L'ancre passe par noteDrawAnchor (la même
          borne que le composite) : une note posée sur le bord, ou un peu hors
          cadre, s'affiche tronquée à l'aperçu — ce qui tombera dans le JPEG. */}
      <div
        className="pointer-events-none absolute overflow-hidden"
        style={{
          left: renderRect.left,
          top: renderRect.top,
          width: renderRect.width,
          height: renderRect.height,
        }}
      >
        {annotations.map((a) => {
          if (a.kind !== 'text') return null;
          const anchor = noteDrawAnchor(a.nx, a.ny, a.size, renderRect.width / renderRect.height);
          const p = projectToScreen(anchor.nx, anchor.ny);
          if (!p) return null;
          const size = textFontSize(renderRect.width, a.size);
          const selected = selectedNoteId === a.id;
          return (
            <span
              key={`note-${a.id}`}
              data-note-id={a.id}
              data-selected={selected || undefined}
              className={`pointer-events-auto absolute touch-none font-body italic ${
                selected ? 'rounded-lg ring-2 ring-gold-300' : 'cursor-move'
              }`}
              style={{
                // Ancre = coin HAUT-GAUCHE au point projeté, à tout zoom :
                // `top: p.y - size` faisait flotter la note une hauteur de
                // texte AU-DESSUS du point tapé — elle « glissait » pendant
                // le dézoom (taille ∝ zoom) et ne se posait qu'à 1×.
                // Coordonnées relatives au conteneur clippant.
                left: p.x - renderRect.left,
                top: p.y - renderRect.top,
                // Une seule ligne, coupée au bord par le conteneur : le
                // composite ne replie jamais (fillText trace une ligne),
                // l'aperçu ne doit pas replier davantage.
                whiteSpace: 'nowrap',
                lineHeight: 1,
                color: a.color,
                fontSize: size,
                backgroundColor: noteBackdrop(a.color),
                borderRadius: '0.25em',
                padding: '0.05em 0.3em',
                textShadow: '0 1px 2px rgba(0,0,0,0.55), 0 0 3px rgba(0,0,0,0.35)',
              }}
            >
              {a.text}
            </span>
          );
        })}
      </div>
    </>
  );
}

export function PendingNoteInput({
  pendingText,
  draft,
  setDraft,
  setPendingText,
  commitDraftNote,
}: {
  pendingText: PendingTextPos;
  draft: string;
  setDraft: Dispatch<SetStateAction<string>>;
  setPendingText: Dispatch<SetStateAction<PendingTextPos | null>>;
  commitDraftNote: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {/* Saisie flottante au point tapé (au-dessus du clavier mobile) */}
      <input
        data-annotation-ui
        autoFocus
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={t('image.ecris.ta.note')}
        aria-label={t('image.texte.de.la.note')}
        className="fixed z-10 w-44 select-text rounded-lg border border-gold-400 bg-raised px-2 py-1.5 text-sm text-ink-900 shadow-xl"
        style={{
          left: Math.min(pendingText.sx, window.innerWidth - 180),
          top: Math.max(pendingText.sy - 44, 56),
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitDraftNote();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            setPendingText(null);
            setDraft('');
          }
        }}
        onBlur={() => commitDraftNote()}
      />
    </>
  );
}

export function GestureHints({
  loaded,
  tool,
  zoomed,
  pendingText,
}: {
  loaded: boolean;
  tool: Tool;
  zoomed: boolean;
  pendingText: PendingTextPos | null;
}) {
  const { t } = useTranslation();
  return (
    <>
      {/* Indice gestuel : flottant bas, sous la barre quand elle existe —
          jamais en flux (l'image ne doit pas être repoussée). */}
      <div className="pointer-events-none absolute inset-x-0 bottom-1 z-0 pb-[env(safe-area-inset-bottom)] pt-2 text-center">
        {loaded && tool === 'navigate' && !zoomed && (
          <p className="text-[11px] text-night-50/70">{t('image.touche.deux.fois.pour.zoomer')}</p>
        )}
        {loaded && tool === 'draw' && (
          <p className="text-[11px] text-night-50/70">{t('image.trace.ton.doigt.sur.l.image')}</p>
        )}
        {loaded && tool === 'text' && !pendingText && (
          <p className="text-[11px] text-night-50/70">{t('image.touche.l.image.pour.poser.un')}</p>
        )}
        {loaded && tool === 'stamp' && (
          <p className="text-[11px] text-night-50/70">
            {t('image.touche.la.carte.pour.poser.un.tampon')}
          </p>
        )}
      </div>
    </>
  );
}

/** Dépendances de la barre d'outils — états et setters du composant
    hôte ; le JSX est déplacé verbatim. */
type AnnotationToolbarProps = {
  tool: Tool;
  annotations: Annotation[];
  color: string;
  strokeWidth: number;
  stampKey: StampKey;
  stampSize: number;
  textSize: number;
  saving: boolean;
  saveError: string;
  discardConfirm: boolean;
  selectedStampId: number | null;
  selectedNoteId: number | null;
  onCloseRef: RefObject<() => void>;
  save: () => void;
  setTool: Dispatch<SetStateAction<Tool>>;
  setDiscardConfirm: Dispatch<SetStateAction<boolean>>;
  setPendingText: Dispatch<SetStateAction<PendingTextPos | null>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setSelectedStampId: Dispatch<SetStateAction<number | null>>;
  setSelectedNoteId: Dispatch<SetStateAction<number | null>>;
  setStrokeWidth: Dispatch<SetStateAction<number>>;
  setColor: Dispatch<SetStateAction<string>>;
  setStampKey: Dispatch<SetStateAction<StampKey>>;
  setTextSize: Dispatch<SetStateAction<number>>;
  setStampSize: Dispatch<SetStateAction<number>>;
  setAnnotations: Dispatch<SetStateAction<Annotation[]>>;
};

export function AnnotationToolbar({
  tool,
  annotations,
  color,
  strokeWidth,
  stampKey,
  stampSize,
  textSize,
  saving,
  saveError,
  discardConfirm,
  selectedStampId,
  selectedNoteId,
  onCloseRef,
  save,
  setTool,
  setDiscardConfirm,
  setPendingText,
  setDraft,
  setSelectedStampId,
  setSelectedNoteId,
  setStrokeWidth,
  setColor,
  setStampKey,
  setTextSize,
  setStampSize,
  setAnnotations,
}: AnnotationToolbarProps) {
  const { t } = useTranslation();
  // Glissé-défilement de la galerie de tampons : le touch-none de la racine
  // désactive le pan natif, la pilule gère le sien à la main.
  const galleryDragRef = useRef<{
    pointerId: number;
    startX: number;
    startScroll: number;
    moved: boolean;
  } | null>(null);

  const toolButton = (toolId: Tool, label: string, glyph: ReactNode) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={tool === toolId}
      onClick={() => {
        setTool(toolId);
        setPendingText(null);
        setDraft('');
        setSelectedStampId(null);
        setSelectedNoteId(null);
      }}
      className={`flex h-11 w-11 items-center justify-center rounded-full text-lg text-night-50 transition-colors hover:bg-white/10 ${
        tool === toolId ? 'bg-white/20' : ''
      }`}
    >
      {glyph}
    </button>
  );

  // Taille effective du glisseur tampon : celle du tampon sélectionné (le
  // recadrage suit le glissement en direct), sinon la taille du prochain posé.
  const selectedStamp =
    selectedStampId == null
      ? undefined
      : annotations.find(
          (x): x is Extract<Annotation, { kind: 'stamp' }> =>
            x.kind === 'stamp' && x.id === selectedStampId,
        );
  const stampSizeValue = selectedStamp?.size ?? stampSize;

  const applyStampSize = (value: number) => {
    setStampSize(value);
    if (selectedStampId != null) {
      setAnnotations((list) =>
        list.map((x) =>
          x.kind === 'stamp' && x.id === selectedStampId ? { ...x, size: value } : x,
        ),
      );
    }
  };

  // Même contrat pour les notes : le glisseur recadre la note sélectionnée en
  // direct, sinon il règle la prochaine pose.
  const selectedNote =
    selectedNoteId == null
      ? undefined
      : annotations.find(
          (x): x is Extract<Annotation, { kind: 'text' }> =>
            x.kind === 'text' && x.id === selectedNoteId,
        );
  const textSizeValue = selectedNote?.size ?? textSize;

  const applyTextSize = (value: number) => {
    setTextSize(value);
    if (selectedNoteId != null) {
      setAnnotations((list) =>
        list.map((x) => (x.kind === 'text' && x.id === selectedNoteId ? { ...x, size: value } : x)),
      );
    }
  };

  return (
    <>
      {/* Barre d'outils annotation — uniquement depuis une ligne éditable.
          Flottante basse (absolute), au-dessus de la ligne d'indice : elle ne
          prend PLUS de place en flux — l'image ne bouge pas quand elle
          apparaît. */}
      <div
        data-annotation-ui
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 px-2 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        {discardConfirm && (
          <p
            role="alert"
            className="pointer-events-auto rounded-full bg-night-900/85 px-4 py-2 text-sm text-night-50 backdrop-blur"
          >
            {t('image.annotations.non.enregistrees')}{' '}
            <button
              type="button"
              onClick={() => onCloseRef.current()}
              className="font-semibold text-gold-300 underline"
            >
              {t('image.quitter.quand.meme')}
            </button>{' '}
            {t('image.ou')}{' '}
            <button
              type="button"
              onClick={() => setDiscardConfirm(false)}
              className="font-semibold text-night-50 underline"
            >
              {t('image.rester')}
            </button>
          </p>
        )}
        {tool === 'stamp' && (
          <>
            {/* Galerie des tampons : défilante (8 boutons de 44px ne tiennent
                  pas dans 320px), chaque SVG garde sa teinte conçue. Le
                  touch-none de la racine tue le défilement natif → glissé
                  géré à la main (les pointer events arrivent toujours), et un
                  glissé avale le clic qui suit pour ne pas sélectionner. */}
            <div
              className="pointer-events-auto flex max-w-[calc(100vw-1rem)] items-center gap-1 overflow-x-auto rounded-full bg-night-900/70 p-1.5 backdrop-blur [scrollbar-width:none]"
              onPointerDown={(e) => {
                galleryDragRef.current = {
                  pointerId: e.pointerId,
                  startX: e.clientX,
                  startScroll: e.currentTarget.scrollLeft,
                  moved: false,
                };
              }}
              onPointerMove={(e) => {
                const g = galleryDragRef.current;
                if (!g || g.pointerId !== e.pointerId || e.buttons === 0) return;
                const dx = e.clientX - g.startX;
                if (!g.moved && Math.abs(dx) > 5) g.moved = true;
                if (g.moved) e.currentTarget.scrollLeft = g.startScroll - dx;
              }}
              onPointerUp={() => {
                // Le ref survit à la remontée : le clic (qui part APRÈS) est
                // avale dans onClickCapture si le geste a défilé.
              }}
              onPointerCancel={() => {
                galleryDragRef.current = null;
              }}
              onClickCapture={(e) => {
                if (galleryDragRef.current?.moved) {
                  e.preventDefault();
                  e.stopPropagation();
                  galleryDragRef.current.moved = false;
                }
              }}
            >
              {STAMPS.map((s) => (
                <button
                  type="button"
                  key={s.key}
                  aria-label={t(s.i18n)}
                  aria-pressed={stampKey === s.key}
                  onClick={() => setStampKey(s.key)}
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                    stampKey === s.key ? 'bg-white/20' : ''
                  }`}
                >
                  <img src={stampUrl(s.key)} alt="" draggable={false} className="h-7 w-7" />
                </button>
              ))}
            </div>
            {/* Taille : glisseur continu — recadre le tampon sélectionné en
                  direct pendant le glissement, sinon règle le prochain posé.
                  Bornes en ‰ de la largeur ; carrés en guise de mini/maxi. */}
            <div className="pointer-events-auto flex h-11 w-60 items-center gap-3 rounded-full bg-night-900/70 px-4 backdrop-blur">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-[2px] bg-night-50/70" />
              <input
                type="range"
                min={STAMP_SIZE_MIN}
                max={STAMP_SIZE_MAX}
                step="any"
                value={stampSizeValue}
                onChange={(e) => applyStampSize(Number(e.target.value))}
                aria-label={t('image.taille.tampon')}
                aria-valuetext={`${Math.round(stampSizeValue * 100)} %`}
                className="h-11 flex-1 accent-gold-300"
              />
              <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-[3px] bg-night-50" />
            </div>
          </>
        )}
        {(tool === 'draw' || tool === 'text') && (
          <>
            {/* Épaisseur du pinceau : 3 crans discrets, mêmes 44px états
                  pressés que le reste de la barre. */}
            {tool === 'draw' && (
              <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-night-900/70 p-1.5 backdrop-blur">
                {STROKE_WIDTHS.map((w) => (
                  <button
                    type="button"
                    key={w.value}
                    aria-label={t(w.i18n)}
                    aria-pressed={strokeWidth === w.value}
                    onClick={() => setStrokeWidth(w.value)}
                    className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${
                      strokeWidth === w.value ? 'bg-white/20' : ''
                    }`}
                  >
                    <span
                      className="w-5 rounded-full bg-night-50"
                      style={{ height: Math.max(3, w.value) }}
                    />
                  </button>
                ))}
              </div>
            )}
            {/* Taille du texte : glisseur continu — recadre la note
                  sélectionnée en direct pendant le glissement, sinon règle la
                  prochaine pose. T en guise de mini/maxi, or sur la piste pour
                  rester dans le monde. */}
            {tool === 'text' && (
              <div className="pointer-events-auto flex h-11 w-60 items-center gap-3 rounded-full bg-night-900/70 px-4 backdrop-blur">
                <span
                  aria-hidden="true"
                  className="font-display text-[11px] leading-none text-night-50/70"
                >
                  T
                </span>
                <input
                  type="range"
                  min={TEXT_SIZE_MIN}
                  max={TEXT_SIZE_MAX}
                  step="any"
                  value={textSizeValue}
                  onChange={(e) => applyTextSize(Number(e.target.value))}
                  aria-label={t('image.taille.texte')}
                  aria-valuetext={`${Math.round(textSizeValue * 100)} %`}
                  className="h-11 flex-1 accent-gold-300"
                />
                <span
                  aria-hidden="true"
                  className="font-display text-xl leading-none text-night-50"
                >
                  T
                </span>
              </div>
            )}
            <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-night-900/70 p-1.5 backdrop-blur">
              {STROKE_COLORS.map((c) => (
                <button
                  type="button"
                  key={c.value}
                  aria-label={t('image.couleur.c.label', { c_label: t(c.i18n) })}
                  aria-pressed={color === c.value}
                  onClick={() => setColor(c.value)}
                  className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-white/10"
                >
                  <span
                    className={`h-6 w-6 rounded-full border ${
                      color === c.value
                        ? 'border-gold-300 ring-2 ring-gold-300/60'
                        : 'border-white/30'
                    }`}
                    style={{ backgroundColor: c.value }}
                  />
                </button>
              ))}
            </div>
          </>
        )}
        <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-night-900/70 p-1.5 backdrop-blur">
          {toolButton('navigate', t('image.outil.naviguer'), <Glyph name="hand" />)}
          {toolButton('draw', t('image.outil.dessiner'), <Glyph name="draw" />)}
          {toolButton('text', t('image.outil.ecrire'), 'T')}
          {toolButton('stamp', t('image.outil.tampons'), <Glyph name="pin" />)}
          <button
            type="button"
            aria-label={t('image.annuler.la.derniere.annotation')}
            disabled={annotations.length === 0}
            onClick={() => setAnnotations((list) => list.slice(0, -1))}
            className="flex h-11 w-11 items-center justify-center rounded-full text-lg text-night-50 transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            ↩︎
          </button>
          <ConfirmButton
            onConfirm={() => setAnnotations([])}
            ariaLabel={t('image.effacer.les.annotations')}
            confirmChildren={<span className="text-xs">{t('image.effacer.confirm')}</span>}
            className="flex h-11 min-w-11 items-center justify-center rounded-full px-1 text-base text-night-50 transition-colors hover:bg-white/10"
            armedClassName="bg-red-600"
          >
            <Glyph name="trash" />
          </ConfirmButton>
          <button
            type="button"
            onClick={save}
            disabled={annotations.length === 0 || saving}
            className="h-11 rounded-full bg-blood-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blood-700 disabled:opacity-40"
          >
            {saving ? t('image.enregistrement') : t('image.enregistrer')}
          </button>
        </div>
        {saveError && (
          <p role="alert" className="text-xs text-red-300">
            {saveError}
          </p>
        )}
      </div>
    </>
  );
}
