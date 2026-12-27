import { useEffect } from 'react';

/** Verrou du scroll de fond, EMPILABLE : à la fermeture on RESTAURE l'état
 *  précédent au lieu de déverrouiller en bloc — une fenêtre ouverte au-dessus
 *  d'une autre (picker dans la feuille d'incantation, feuille de sort au-dessus
 *  du bloc de stats, visionneuse au-dessus d'une modale) ne déverrouille pas
 *  le fond tant que la première est encore ouverte. Le contrat overlay du kit
 *  et la visionneuse d'images le partagent. */
export function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [active]);
}
