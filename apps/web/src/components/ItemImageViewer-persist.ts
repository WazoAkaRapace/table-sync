// Visionneuse d'objets — enregistrement : envoi du composite
// image+annotations à l'API et validation d'une note en brouillon.

import { type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import type { QueryClient } from '@tanstack/react-query';
import api from '../api';
import { stampUrl } from './stamps';
import {
  type Annotation,
  type PendingTextPos,
  type Tool,
  noteBackdrop,
  noteDrawAnchor,
  textFontSize,
} from './ItemImageViewer-annotations';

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
