// Visionneuse d'objets — modèle d'annotation : types (trait, tampon,
// texte, pinceau), palette, tailles et aides d'ancrage DOM des notes.

import type { StampKey } from './stamps';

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
