/**
 * Manifestations occultes — sous-section du catalogue de classe.
 *
 * Visible dès que le personnage EST occultiste (pas seulement quand le
 * catalogue affiche la classe). Compteur borné au niveau d'occultiste,
 * prérequis de niveau/pacte grisés avec la raison — orange règle, or magie.
 */
import {
  type Character,
  classLevelOf,
  eldritchInvocationsCount,
  renderFeatureTemplate,
} from '@table-sync/shared';
import {
  type PactBoon,
  WARLOCK_INVOCATIONS,
  type WarlockInvocation,
} from '@table-sync/shared/warlockInvocations';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { defDesc, defName } from '../CharacterFeaturesTab-lib';
import { AddedTag, LockBadge, PickButton, PicksRow, PicksSection } from './CatalogPicks';

export function InvocationsSection({
  character,
  addedCatalogIds,
  onAdd,
}: {
  character: Character;
  /** Ids de catalogue des traits du personnage — une manifestation connue = une ligne. */
  addedCatalogIds: Set<string>;
  onAdd: (inv: WarlockInvocation) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);

  const warlockLevel = classLevelOf(character, 'Occultiste');
  const invocationMax = eldritchInvocationsCount(warlockLevel);
  const knownInvocationIds = new Set(
    WARLOCK_INVOCATIONS.map((i) => i.id).filter((id) => addedCatalogIds.has(id)),
  );
  const invocationKnown = knownInvocationIds.size;
  // Faveur de pacte posée (prérequis pacte des manifestations) — les traits
  // mutex occultiste-faveur-* existants servent de vérité.
  const hasBoon = (boon: PactBoon) => addedCatalogIds.has(`occultiste-faveur-${boon}`);

  const addRow = async (inv: WarlockInvocation) => {
    setAddingId(inv.id);
    try {
      await onAdd(inv);
    } finally {
      setAddingId(null);
    }
  };

  return (
    <PicksSection
      title={t('traits.manifestations.occultes')}
      counters={
        <span data-tuto="manifestations-compteur">
          {t('traits.manifestations.compteur', {
            known: invocationKnown,
            max: invocationMax,
          })}
        </span>
      }
      notice={invocationKnown >= invocationMax ? t('traits.manifestations.plafond') : undefined}
    >
      {[...WARLOCK_INVOCATIONS]
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        .map((inv) => {
          const added = knownInvocationIds.has(inv.id);
          const levelLocked = inv.prereqLevel !== undefined && warlockLevel < inv.prereqLevel;
          const pactLocked = inv.prereqPact !== undefined && !hasBoon(inv.prereqPact);
          const locked = !added && (levelLocked || pactLocked);
          const atCap = !added && !locked && invocationKnown >= invocationMax;
          // Deux badges, deux raisons : une manifestation verrouillée par le
          // niveau ET par le pacte montrait deux fois la même (le pacte
          // manquant ne se lisait plus).
          const levelReason = levelLocked
            ? t('traits.manifestations.raison.niveau', { level: inv.prereqLevel })
            : null;
          const pactReason =
            pactLocked && inv.prereqPact
              ? t('traits.manifestations.raison.pacte', {
                  pact: t(`traits.manifestations.pacte.${inv.prereqPact}`),
                })
              : null;
          const reason = levelReason ?? pactReason ?? t('traits.manifestations.plafond');
          return (
            <PicksRow
              key={inv.id}
              name={defName(inv)}
              expanded={expandedId === inv.id}
              onToggle={() => setExpandedId(expandedId === inv.id ? null : inv.id)}
              badges={
                <>
                  {levelReason && <LockBadge title={levelReason}>{levelReason}</LockBadge>}
                  {pactReason && <LockBadge title={pactReason}>{pactReason}</LockBadge>}
                </>
              }
              action={
                added ? (
                  <AddedTag />
                ) : (
                  <PickButton
                    locked={locked}
                    lockTitle={reason}
                    lockedAriaLabel={t('traits.manifestations.raison.full', {
                      name: defName(inv),
                      raison: reason,
                    })}
                    atCap={atCap}
                    capTitle={t('traits.manifestations.plafond')}
                    busy={addingId === inv.id}
                    onAdd={() => void addRow(inv)}
                    addTitle={t('traits.manifestations.ajouter')}
                    addAriaLabel={t('traits.manifestations.ajouter.name', { name: defName(inv) })}
                  />
                )
              }
              detail={renderFeatureTemplate(defDesc(inv), character)}
            />
          );
        })}
    </PicksSection>
  );
}
