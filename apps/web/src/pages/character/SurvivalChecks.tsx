/**
 * Panneau « Jets » de Survie — les six modificateurs de caractéristique et
 * leurs jets de sauvegarde, lus d'un regard, et la porte vers l'onglet
 * Compétences. Lecture seule : les MÊMES chiffres que Compétences, calculés
 * par le même moteur (modificateur, maîtrise, aura de protection) — les deux
 * onglets ne peuvent pas se contredire.
 *
 * Une colonne par caractéristique, une rangée par figure (« Mod. »,
 * « Sauv. ») : une vraie table, lue telle quelle par un lecteur d'écran
 * (« Sauvegarde, Sagesse, maîtrise, +7 »). Le disque de sang POSÉ SOUS une
 * sauvegarde maîtrisée, sur l'axe de sa colonne, est la marque de maîtrise
 * de toute la fiche — ici sans légende, la rangée dit déjà ce qu'elle porte.
 */
import {
  auraOfProtectionBonus,
  auraOfProtectionRadius,
  DND_ABILITIES,
  abilityModifier,
  type Character,
  formatModifier,
  proficiencyBonus,
} from '@table-sync/shared';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../../components/Glyph';
import { Panel } from '../../components/ui';
import { abilityShort } from '../../i18n/labels';
import { abilityScore, saveProficiency } from '../CharacterSkillsTab-lib';

// Micro-étiquettes de la table (DESIGN.md « Micro-étiquette ») et chiffres :
// gras tabulaire sans mono, comme les tuiles de sauvegarde de Compétences —
// 14 px sous 360 px, 16 px sur téléphone (trois signes tiennent dans la
// colonne), 18 px dès sm.
const LABEL = 'text-[11px] font-semibold uppercase tracking-wide';
// Étiquette de rangée : posée sur la ligne de texte de la porte (12 px du
// bord de la carte — 1 px de filet, 4 px d'espacement, 7 px de retrait ; sous
// 360 px l'espacement des colonnes tombe à 2 px, le retrait remonte à 9).
const ROW_LABEL = `pl-[7px] max-[359px]:pl-[9px] text-left whitespace-nowrap ${LABEL} text-ink-400`;
const FIGURE_TEXT = 'font-bold tabular-nums text-ink-800 text-base sm:text-lg max-[359px]:text-sm';
// Largeur MESURÉE du plateau empilé sous lg, partagée par la porte : posée
// sous le plateau, elle porte son plafond — jamais plus large que ce qu'elle
// ouvre (sans lui, sa flèche pendait dans la carte vide, d'une tablette en
// portrait jusqu'à la borne de lg).
const STACKED_MAX = 'sm:max-w-xl';

export function SurvivalChecks({ character }: { character: Character }) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const level = character.level ?? 1;
  const profBonus = proficiencyBonus(level);
  // Paladin niv. 6+ : l'aura de protection porte sur toutes les sauvegardes
  const aura = auraOfProtectionBonus(character);
  const columns = DND_ABILITIES.map((abi) => {
    const mod = abilityModifier(abilityScore(character, abi.key));
    const proficient = saveProficiency(character, abi.key);
    return {
      key: abi.key,
      short: abilityShort(abi.key),
      mod,
      proficient,
      save: mod + (proficient ? profBonus : 0) + aura,
    };
  });

  // La porte emprunte le lien profond `?tab=` de la fiche (CharacterInventoryPage) :
  // le chemin d'une notification push — changement d'onglet ET retour en haut de
  // page, comme le dock — sans faire grandir la page, qui est au plafond de son
  // ratchet de taille (R1). La fiche retire le paramètre après l'avoir lu.
  const openSkills = () => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'skills');
    setSearchParams(next, { replace: true });
  };

  return (
    <Panel
      title={
        <>
          <Glyph name="target" /> {t('survie.jets')}
        </>
      }
      tuto="survie-jets"
    >
      {aura > 0 && (
        <p className="inline-flex items-center gap-1 rounded-lg border border-gold-400/40 bg-gold-400/10 px-2.5 py-1.5 text-xs text-gold-700">
          <Glyph name="shield" />{' '}
          {t('skills.aura.de.protection', {
            bonus: aura,
            radius: auraOfProtectionRadius(character),
          })}
        </p>
      )}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div
          className={`rounded-xl border border-parchment-200 bg-parchment-50 ${STACKED_MAX} lg:max-w-lg lg:flex-1`}
        >
          {/* Table à colonnes FIXES : la colonne des étiquettes, puis six
              colonnes ÉGALES — le disque d'une sauvegarde maîtrisée ne pèse
              jamais sur la largeur de sa colonne. */}
          <table className="w-full table-fixed border-separate text-center border-spacing-x-1 max-[359px]:border-spacing-x-0.5">
            <caption className="sr-only">{t('survie.jets.table')}</caption>
            <thead>
              <tr>
                <th scope="col" className={`w-12 pt-2 pb-1 ${LABEL} text-ink-400 sm:w-20`}>
                  <span className="sr-only">{t('survie.jets.caracteristique')}</span>
                </th>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={`pt-2 pb-1 ${LABEL} text-ink-500 max-[359px]:text-[10px] max-[359px]:tracking-normal`}
                  >
                    {col.short}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" className={`pb-1 ${ROW_LABEL}`}>
                  {t('survie.jets.modificateur')}
                </th>
                {columns.map((col) => (
                  <td key={col.key} className={`pb-1 text-center ${FIGURE_TEXT}`}>
                    {formatModifier(col.mod)}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row" className={`pb-2 ${ROW_LABEL}`}>
                  {t('survie.jets.sauvegarde')}
                </th>
                {columns.map((col) => (
                  <td key={col.key} className="pb-2 text-center">
                    {/* Les chiffres seuls se centrent sur l'axe de la colonne —
                        tête, modificateur et sauvegarde partagent un axe. La
                        marque de maîtrise est HORS FLUX, SOUS le chiffre et sur
                        ce même axe : elle ne pèse jamais sur la largeur de la
                        colonne (à 320 px, deux sauvegardes à trois signes
                        voisines n'ont que 5 px entre elles — un disque suspendu
                        à gauche de l'une chevauchait l'autre), et posée sous
                        son chiffre elle ne peut pas se lire comme la fin du
                        chiffre voisin. Elle loge dans le remplissage bas de la
                        rangée : le panneau ne grandit pas. */}
                    <span className={`relative inline-block ${FIGURE_TEXT}`}>
                      {col.proficient && (
                        <>
                          <span
                            aria-hidden="true"
                            className="absolute -bottom-[3px] left-1/2 inline-block size-1.5 -translate-x-1/2 rounded-full bg-blood-500"
                          />
                          <span className="sr-only">{t('survie.jets.maitrise')} </span>
                        </>
                      )}
                      {formatModifier(col.save)}
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
        <button
          type="button"
          onClick={openSkills}
          className={`btn-ghost group flex min-h-11 w-full shrink-0 items-center justify-between gap-2 text-ink-600 hover:text-ink-900 ${STACKED_MAX} lg:ml-auto lg:w-auto`}
        >
          {t('survie.jets.voir.toutes.les.competences')}
          <span
            aria-hidden="true"
            className="text-ink-300 transition-colors group-hover:text-blood-600"
          >
            →
          </span>
        </button>
      </div>
    </Panel>
  );
}
