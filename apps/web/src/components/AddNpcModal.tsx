/**
 * Modal « Ajouter un PNJ » — un participant SANS bloc de statistiques : un
 * nom, une CA et des PV posés à la main (count > 1 forme un groupe). Le
 * dialecte du modal monstre : Modal standard, StepButton pour la quantité,
 * SidePick pour le camp (allié par défaut — un participant improvisé voyage
 * souvent avec le groupe), masque de nom partagé.
 */

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CombatantSide } from '@table-sync/shared';
import MaskNameToggle from './MaskNameToggle';
import SidePick from './SidePick';
import { Modal, NumberField, StepButton } from './ui';

export interface AddNpcValues {
  name: string;
  armorClass: number;
  maxHitPoints: number;
  count: number;
  nameHidden: boolean;
  side: CombatantSide;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** Renvoie le succès : la saisie ne s'efface qu'à la réussite du POST. */
  onAdd: (values: AddNpcValues) => Promise<boolean>;
}

export default function AddNpcModal({ open, onClose, onAdd }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [armorClass, setArmorClass] = useState(10);
  const [maxHitPoints, setMaxHitPoints] = useState(1);
  const [count, setCount] = useState(1);
  const [nameHidden, setNameHidden] = useState(false);
  const [side, setSide] = useState<CombatantSide>('ally');

  // Rentrer des PV à la main : la case vide ne doit pas rester à 1 au blur —
  // on repart du dernier engagement valide (idiome NumberField, sans emptyAsZero).
  useEffect(() => {
    if (!open) {
      setName('');
      setArmorClass(10);
      setMaxHitPoints(1);
      setCount(1);
      setNameHidden(false);
      setSide('ally');
    }
  }, [open]);

  const canAdd = name.trim().length > 0 && maxHitPoints >= 1;
  const [busy, setBusy] = useState(false);

  // La saisie ne s'efface qu'à la RÉUSSITE : un POST qui échoue laisse le
  // modal ouvert (le toast de la page porte la raison).
  const handleAdd = async () => {
    if (!canAdd || busy) return;
    setBusy(true);
    const ok = await onAdd({
      name: name.trim(),
      armorClass,
      maxHitPoints,
      count,
      nameHidden,
      side,
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={t('ajpnj.ajouter.un.pnj')}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAdd();
        }}
        className="space-y-4"
      >
        <div>
          <label className="label" htmlFor="npc-name">
            {t('ajpnj.nom')}
          </label>
          <input
            autoFocus
            type="text"
            id="npc-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('ajpnj.nom.exemple')}
            className="input mt-1.5 w-full"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="npc-ac">
              {t('ajpnj.ca')}
            </label>
            <NumberField
              id="npc-ac"
              min={0}
              max={40}
              value={armorClass}
              onChange={setArmorClass}
              className="input mt-1.5 w-full text-center"
            />
          </div>
          <div>
            <label className="label" htmlFor="npc-hp">
              {t('ajpnj.pv')}
            </label>
            <NumberField
              id="npc-hp"
              min={1}
              max={999}
              value={maxHitPoints}
              onChange={setMaxHitPoints}
              className="input mt-1.5 w-full text-center"
            />
          </div>
        </div>

        <div>
          <label className="label" htmlFor="npc-count">
            {t('ajmonstre.quantite.groupe')}
          </label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <StepButton
              onClick={() => setCount(Math.max(1, count - 1))}
              disabled={count <= 1}
              label={t('ajmonstre.un.de.moins')}
            >
              −
            </StepButton>
            {/* Même mesure que le modal monstre : `.input` pose sa largeur hors
                couches, `w-20` sur le champ ne prenait jamais. */}
            <span className="block w-20 shrink-0">
              <NumberField
                id="npc-count"
                min={1}
                max={50}
                value={count}
                onChange={setCount}
                className="input text-center"
              />
            </span>
            <StepButton
              onClick={() => setCount(Math.min(50, count + 1))}
              disabled={count >= 50}
              label={t('ajmonstre.un.de.plus')}
            >
              +
            </StepButton>
            <span className="text-sm text-ink-400 ml-2 whitespace-nowrap">
              {t('ajpnj.groupe.de.participants', { count })}
            </span>
          </div>
        </div>

        <SidePick value={side} onChange={setSide} />

        <MaskNameToggle checked={nameHidden} onChange={setNameHidden} />

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="btn-secondary flex-1">
            {t('ajmonstre.annuler')}
          </button>
          <button
            type="submit"
            disabled={!canAdd || busy}
            className="btn-primary flex-1 disabled:opacity-50"
          >
            {t('ajmonstre.ajouter')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
