// La feuille dégâts / soins du MD. Extrait de CombatPage.tsx à l'identique
// (ratchet R1 : la page ne regrandit jamais).

import type { Combatant } from '@table-sync/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Glyph } from '../../components/Glyph';
import { BottomSheet } from '../../components/ui';

// ---------- Damage / heal sheet (GM) ----------

export default function DamageSheet({
  open,
  onClose,
  combatant,
  label,
  onPatch,
}: {
  open: boolean;
  onClose: () => void;
  combatant: Combatant;
  label: string;
  onPatch: (id: number, patch: Partial<Combatant>) => void;
}) {
  const { t } = useTranslation();
  const [damageInput, setDamageInput] = useState('');
  const [editHp, setEditHp] = useState('');
  const [editMaxHp, setEditMaxHp] = useState('');

  const applyDamage = (multiplier: number) => {
    const val = parseInt(damageInput, 10);
    if (Number.isNaN(val) || val <= 0) return;
    const max = combatant.maxHitPoints ?? 0;
    const cur = combatant.hitPoints ?? 0;
    const delta = Math.floor(val * multiplier);
    const newHp = Math.max(0, Math.min(max, cur - delta));
    onPatch(combatant.id, { hitPoints: newHp });
    setDamageInput('');
    onClose();
  };

  const applyHeal = () => {
    const val = parseInt(damageInput, 10);
    if (Number.isNaN(val) || val <= 0) return;
    const max = combatant.maxHitPoints ?? 0;
    const cur = combatant.hitPoints ?? 0;
    const newHp = Math.max(0, Math.min(max, cur + val));
    // Auto-revive when healing a defeated creature above 0 HP
    const patch: Partial<Combatant> = { hitPoints: newHp };
    if (newHp > 0 && combatant.defeated) patch.defeated = false;
    onPatch(combatant.id, patch);
    setDamageInput('');
    onClose();
  };

  /** Apply direct HP/max HP edit. Revives if HP > 0 and was defeated. */
  const applyDirectHp = () => {
    const patch: Partial<Combatant> = {};
    if (editMaxHp.trim() !== '') {
      patch.maxHitPoints = Math.max(1, parseInt(editMaxHp, 10));
    }
    if (editHp.trim() !== '') {
      const max = patch.maxHitPoints ?? combatant.maxHitPoints ?? 1;
      const hp = Math.max(0, Math.min(max, parseInt(editHp, 10)));
      patch.hitPoints = hp;
      // Auto-revive if HP > 0. At HP = 0 a PLAYER is dying, not defeated
      // (#148 — the server keeps them in the rotation); monsters still fall.
      if (hp > 0 && combatant.defeated) patch.defeated = false;
      if (hp === 0 && combatant.type !== 'player') patch.defeated = true;
    }
    if (Object.keys(patch).length === 0) return;
    onPatch(combatant.id, patch);
    setEditHp('');
    setEditMaxHp('');
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={onClose} title={label} mobileOnly={false} size="md">
      {combatant.hitPoints !== null && (
        <p className="mb-3 text-center font-mono text-lg font-semibold text-ink-700">
          {combatant.hitPoints}/{combatant.maxHitPoints} {t('combat.pv')}
        </p>
      )}
      <input
        type="number"
        value={damageInput}
        onChange={(e) => setDamageInput(e.target.value)}
        placeholder={t('combat.montant')}
        aria-label={t('combat.montant.degats.ou.soins')}
        className="input mb-3 w-full text-center text-lg"
        autoFocus
      />
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => applyDamage(1)}
          className="btn-secondary bg-red-100 py-3 text-sm text-red-700 hover:bg-red-200"
        >
          <Glyph name="combat" /> {t('combat.degats')}
        </button>
        <button
          type="button"
          onClick={() => applyDamage(0.5)}
          className="btn-secondary bg-orange-100 py-3 text-sm text-orange-700 hover:bg-orange-200"
          title={t('combat.resistance.demi.degats')}
        >
          <Glyph name="shield" /> {t('combat.resist')}
        </button>
        <button
          type="button"
          onClick={applyHeal}
          className="btn-secondary bg-green-100 py-3 text-sm text-green-700 hover:bg-green-200"
        >
          <Glyph name="heart" /> {t('combat.soins')}
        </button>
        <button
          type="button"
          onClick={() => {
            onPatch(combatant.id, { defeated: !combatant.defeated });
            onClose();
          }}
          className="btn-secondary py-3 text-sm"
        >
          {combatant.defeated ? (
            <span className="inline-flex items-center gap-1">
              <Glyph name="spark" /> {t('combat.reanimer')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <Glyph name="death" /> {t('combat.mort.vaincu')}
            </span>
          )}
        </button>
      </div>

      {/* Direct HP / Max HP edit */}
      <div className="mt-3 border-t border-parchment-200 pt-3">
        <p className="mb-2 text-xs text-ink-400">{t('combat.modification.directe')}</p>
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="mb-1 block text-xs text-ink-500" htmlFor={`hp-edit-${combatant.id}`}>
              {t('combat.pv.actuels')}
            </label>
            <input
              id={`hp-edit-${combatant.id}`}
              type="number"
              value={editHp}
              onChange={(e) => setEditHp(e.target.value)}
              placeholder={combatant.hitPoints !== null ? String(combatant.hitPoints) : '—'}
              className="input w-full text-center text-sm"
            />
          </div>
          <div className="flex-1">
            <label className="mb-1 block text-xs text-ink-500" htmlFor={`hp-max-${combatant.id}`}>
              {t('combat.pv.max')}
            </label>
            <input
              id={`hp-max-${combatant.id}`}
              type="number"
              value={editMaxHp}
              onChange={(e) => setEditMaxHp(e.target.value)}
              placeholder={combatant.maxHitPoints !== null ? String(combatant.maxHitPoints) : '—'}
              className="input w-full text-center text-sm"
            />
          </div>
          <button
            type="button"
            onClick={applyDirectHp}
            disabled={editHp.trim() === '' && editMaxHp.trim() === ''}
            className="btn-primary px-4 py-2 text-sm disabled:opacity-40"
          >
            OK
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
