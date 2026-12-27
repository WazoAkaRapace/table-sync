/**
 * Illustrations d'objets — vignette en châssis (ligne d'inventaire dépliée)
 * et visionneuse plein écran (table de lecture).
 *
 * Plan « objets-illustrations » : la vignette monte son <img> À L'OUVERTURE
 * de la ligne (zéro requête au replié), la visionneuse reçoit la MÊME URL →
 * hit de cache, ouverture instantanée. Portaled obligatoirement : le châssis
 * vit dans une .card au backdrop-blur, qui crée un bloc conteneur cassant
 * position: fixed (le piège documenté des bottom sheets).
 *
 * Contrat overlay maison (repris de Modal) : role="dialog" + aria-modal,
 * Échap ferme, focus rendu au châssis d'origine, scroll verrouillé. Fermer
 * par tape hors image UNIQUEMENT à 1× (pendant un pan/zoom la tape ne ferme
 * jamais). v1 une main : double-tape ↔ 2,5× ancré sur le point tapé + pan
 * borné ; desktop : double-clic, molette zoom continu 1×–5×, glisser = pan.
 *
 * Plan « annotations » : ouvert depuis une ligne ÉDITABLE (editableEntryId),
 * la visionneuse gagne une barre d'outils — dessiner au doigt, poser du
 * texte, en régler l'épaisseur / la taille au glisseur continu, poser des
 * tampons (mobiles, recadrables en direct), annuler, effacer, enregistrer.
 * Les annotations vivent en SESSION en
 * coordonnées normalisées [0..1] (indépendantes du zoom), le composite base
 * + annotations part en JPEG à l'enregistrement : l'exemplaire devient un
 * objet dérivé côté API (voir item-images.ts). Le dashboard MD ouvre sans
 * contexte éditable → lecture seule, pas de barre.
 */

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { itemImageUrl, useAccessJwt } from '../api';
import { Glyph } from './Glyph';
import { STAMPS, type StampKey } from './stamps';
import {
  type Annotation,
  type Tool,
  DEFAULT_STAMP_SIZE,
  DEFAULT_TEXT_SIZE,
  STROKE_COLORS,
  STROKE_WIDTHS,
} from './ItemImageViewer-annotations';
import { type View, VIEW_1X } from './ItemImageViewer-camera';
import { commitDraftNoteImpl, saveComposite } from './ItemImageViewer-persist';
import { useViewerGestures, useViewerKeyboard, useViewerWheel } from './ItemImageViewer-gestures';
import {
  AnnotationToolbar,
  GestureHints,
  NoteOverlays,
  PendingNoteInput,
  StampOverlays,
  ViewerChrome,
  ViewerImageArea,
} from './ItemImageViewer-overlays';

// ---------- Vignette en châssis (panneau déplié) ----------

/**
 * Plateau parchemin pleine largeur : <img> object-contain max-h-40, pastille
 * 🔍, états chargement (hauteur fixe h-40, aucun saut de layout) et échec
 * (Réessayer avec cache-buster). La tape ouvre la visionneuse plein écran.
 * `editableEntryId` (ligne d'inventaire éditable) ouvre la visionneuse en
 * mode annotation ; absent = lecture seule.
 */
export function ItemVignette({
  itemId,
  name,
  imageRev,
  editableEntryId,
}: {
  itemId: number;
  name: string;
  /** Version du fichier (Item.imageRev) — l'URL change quand l'image change. */
  imageRev?: string | null;
  editableEntryId?: number;
}) {
  const { t } = useTranslation();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [bust, setBust] = useState(0);
  const [viewerOpen, setViewerOpen] = useState(false);
  // L'URL d'image porte le JWT en clair (?token=) : résolu depuis la mémoire,
  // échangé contre le cookie si la mémoire est vide (re-rend au retour).
  const jwt = useAccessJwt();
  // Réessayer (bust) prime sur la version servie : c'est un contournement
  // de cache, pas un contenu connu.
  const src = itemImageUrl(itemId, bust > 0 ? bust : (imageRev ?? undefined), jwt);

  const retry = () => {
    setFailed(false);
    setLoaded(false);
    setBust((n) => n + 1);
  };

  return (
    <div>
      {failed ? (
        // Échec : le plateau reste à hauteur fixe, le panneau reste utilisable.
        <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-lg border border-parchment-300 bg-raised p-1.5 shadow-sm">
          <span className="text-xs text-ink-400">{t('image.illustration.indisponible')}</span>
          <button type="button" onClick={retry} className="btn-ghost text-xs">
            {t('image.reessayer')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setViewerOpen(true)}
          className="block w-full cursor-zoom-in rounded-lg border border-parchment-300 bg-raised p-1.5 shadow-sm transition-transform active:scale-[0.98]"
          aria-label={t('image.agrandir.l.illustration.de.name', { name: name })}
        >
          <span className={`relative flex items-center justify-center ${loaded ? '' : 'h-40'}`}>
            {/* h-40 w-full avant le chargement : l'image garde une vraie boîte
                (loading="lazy" ne charge pas un élément sans boîte) et le
                plateau ne saute pas quand l'octet arrive. */}
            <img
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              className={
                loaded
                  ? 'mx-auto max-h-40 w-full rounded-sm object-contain'
                  : 'h-40 w-full rounded-sm object-contain'
              }
            />
            {!loaded && (
              <span className="absolute animate-pulse text-xs text-ink-400">
                {t('image.chargement.de.l.illustration')}
              </span>
            )}
            {loaded && (
              <span
                aria-hidden="true"
                className="absolute right-2.5 top-2.5 rounded-full bg-night-900/55 px-1.5 py-0.5 text-xs text-night-50"
              >
                <Glyph name="search" />
              </span>
            )}
          </span>
        </button>
      )}
      <p className="mt-1 text-center text-[11px] text-ink-400">{t('image.touche.pour.agrandir')}</p>
      {viewerOpen && (
        <ItemImageViewer
          name={name}
          src={src}
          onClose={() => setViewerOpen(false)}
          editableEntryId={editableEntryId}
        />
      )}
    </div>
  );
}

// ---------- Visionneuse plein écran ----------

export function ItemImageViewer({
  name,
  src,
  onClose,
  editableEntryId,
}: {
  name: string;
  src: string;
  onClose: () => void;
  /** Id de la ligne d'inventaire — présent = outils d'annotation (le MD ouvre en lecture seule). */
  editableEntryId?: number;
}) {
  const { t } = useTranslation();
  const editable = editableEntryId != null;
  const [view, setView] = useState<View>(VIEW_1X);
  const [loaded, setLoaded] = useState(false);
  const [announce, setAnnounce] = useState('');
  const [panning, setPanning] = useState(false);

  // ---------- Annotation (session) ----------
  const [tool, setTool] = useState<Tool>('navigate');
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [color, setColor] = useState(STROKE_COLORS[0].value);
  // Défaut au cran moyen : l'annotation doit se lire de l'autre bout de la table.
  const [strokeWidth, setStrokeWidth] = useState(STROKE_WIDTHS[1].value);
  const [textSize, setTextSize] = useState(DEFAULT_TEXT_SIZE);
  const [stampKey, setStampKey] = useState<StampKey>(STAMPS[0].key);
  const [stampSize, setStampSize] = useState(DEFAULT_STAMP_SIZE);
  // Tampon sélectionné (tape) : la pilule des tailles le recadre sur place.
  const [selectedStampId, setSelectedStampId] = useState<number | null>(null);
  // Note sélectionnée (tape) : même recadrage en direct que les tampons.
  const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
  const [pendingText, setPendingText] = useState<{
    nx: number;
    ny: number;
    sx: number;
    sy: number;
  } | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [discardConfirm, setDiscardConfirm] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const imageAreaRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const annotationsRef = useRef(annotations);
  annotationsRef.current = annotations;
  const pendingTextRef = useRef(pendingText);
  pendingTextRef.current = pendingText;
  // Identifiants stables des notes (clés React sans index d'array).
  const noteIdRef = useRef(0);
  const discardRef = useRef(discardConfirm);
  discardRef.current = discardConfirm;

  const queryClient = useQueryClient();

  // Contained (scale 1) rendered size — computed at load, bounds the pan.
  const containRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const save = () =>
    saveComposite({
      imgRef,
      annotationsRef,
      editableEntryId,
      saving,
      setSaving,
      setSaveError,
      queryClient,
      onCloseRef,
      t,
    });

  /** Fermeture demandée : jamais silencieuse avec des annotations en session. */
  const requestCloseRef = useRef<() => void>(() => {});
  requestCloseRef.current = () => {
    if (annotationsRef.current.length > 0) setDiscardConfirm(true);
    else onCloseRef.current();
  };

  function commitDraftNote(): void {
    commitDraftNoteImpl({
      pendingTextRef,
      setPendingText,
      draft,
      noteIdRef,
      setAnnotations,
      color,
      textSize,
      setDraft,
      setTool,
    });
  }

  const zoomed = view.scale > 1.01;

  const gestures = useViewerGestures({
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
  });

  useViewerWheel({
    rootRef,
    toolRef: gestures.toolRef,
    zoomToRef: gestures.zoomToRef,
    viewRef,
  });

  useViewerKeyboard({
    previousFocus,
    closeBtnRef,
    pendingTextRef,
    discardRef,
    setDiscardConfirm,
    requestCloseRef,
    rootRef,
  });

  // Rect affiché de l'image, relu À CHAQUE RENDU : origine du conteneur
  // clippant, base des projections et des tailles — jamais d'ancre périmée
  // (une capture figée vieillissait avec l'animation d'entrée et le zoom).
  const renderRect = editable ? gestures.liveImageRect() : null;

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t('image.illustration.name', { name: name })}
      className={`viewer-enter fixed inset-0 z-50 flex h-dvh touch-none select-none flex-col bg-black/85 ${
        tool === 'draw'
          ? 'cursor-crosshair'
          : tool === 'text'
            ? 'cursor-text'
            : tool === 'stamp'
              ? 'cursor-copy'
              : zoomed
                ? panning
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
                : 'cursor-zoom-in'
      }`}
      onPointerDown={gestures.onPointerDown}
      onPointerMove={gestures.onPointerMove}
      onPointerUp={gestures.onPointerUp}
      onPointerCancel={gestures.onPointerCancel}
      onMouseDown={gestures.onMouseDown}
    >
      <ViewerChrome name={name} closeBtnRef={closeBtnRef} requestCloseRef={requestCloseRef} />

      <ViewerImageArea
        src={src}
        view={view}
        imgRef={imgRef}
        imageAreaRef={imageAreaRef}
        containRef={containRef}
        setLoaded={setLoaded}
      />

      {/* Traits : canvas plein écran, clippé au rect de l'image (le zoom/pan
          déforme le rect — paintStrokes relit getBoundingClientRect à chaque
          repaint, les coordonnées normalisées restent stables). */}
      {editable && <canvas ref={canvasRef} className="pointer-events-none absolute inset-0" />}

      {editable && renderRect && (
        <StampOverlays
          annotations={annotations}
          renderRect={renderRect}
          projectToScreen={gestures.projectToScreen}
          selectedStampId={selectedStampId}
        />
      )}

      {editable && renderRect && (
        <NoteOverlays
          annotations={annotations}
          renderRect={renderRect}
          projectToScreen={gestures.projectToScreen}
          selectedNoteId={selectedNoteId}
        />
      )}

      {pendingText && (
        <PendingNoteInput
          pendingText={pendingText}
          draft={draft}
          setDraft={setDraft}
          setPendingText={setPendingText}
          commitDraftNote={commitDraftNote}
        />
      )}

      {editable && loaded && (
        <AnnotationToolbar
          tool={tool}
          annotations={annotations}
          color={color}
          strokeWidth={strokeWidth}
          stampKey={stampKey}
          stampSize={stampSize}
          textSize={textSize}
          saving={saving}
          saveError={saveError}
          discardConfirm={discardConfirm}
          selectedStampId={selectedStampId}
          selectedNoteId={selectedNoteId}
          onCloseRef={onCloseRef}
          save={save}
          setTool={setTool}
          setDiscardConfirm={setDiscardConfirm}
          setPendingText={setPendingText}
          setDraft={setDraft}
          setSelectedStampId={setSelectedStampId}
          setSelectedNoteId={setSelectedNoteId}
          setStrokeWidth={setStrokeWidth}
          setColor={setColor}
          setStampKey={setStampKey}
          setTextSize={setTextSize}
          setStampSize={setStampSize}
          setAnnotations={setAnnotations}
        />
      )}

      <GestureHints loaded={loaded} tool={tool} zoomed={zoomed} pendingText={pendingText} />

      {!loaded && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="animate-pulse text-sm text-night-50/70">{t('image.chargement')}</span>
        </div>
      )}
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>
    </div>,
    document.body,
  );
}
