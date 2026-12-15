/**
 * Préférences booléennes du compte portées par PATCH /api/auth/me. La
 * vérité quelconque du payload (« vrai », 1, « »…) est tranchée ICI en
 * 1/0, pas dans le schéma TypeBox — même convention pour les deux
 * drapeaux : « couper » l'emporte sur tout le reste, « false » rétablit.
 */
import type { UpdateProfilePayload } from '@table-sync/shared';

export function profileFlagValues(body: UpdateProfilePayload): {
  tutorialDisabled?: number;
  wakeLockDisabled?: number;
} {
  const values: { tutorialDisabled?: number; wakeLockDisabled?: number } = {};
  if (body.tutorialDisabled !== undefined) {
    // Coupe/rétablit TOUT déclenchement de visite pour le compte, tous
    // appareils. Réactiver ne rejoue rien d'elle-même (la visite ne
    // redémarre que via « Réinitialiser »).
    values.tutorialDisabled = body.tutorialDisabled ? 1 : 0;
  }
  if (body.wakeLockDisabled !== undefined) {
    // Coupe/rétablit la demande de verrou d'écran pour le compte, tous
    // appareils (« Garder l'écran allumé », Mon compte). Pris en compte à
    // chaud par l'app : couper libère le verrou tenu, réactiver le
    // redemande au prochain écran visible — sans reconnexion.
    values.wakeLockDisabled = body.wakeLockDisabled ? 1 : 0;
  }
  return values;
}
