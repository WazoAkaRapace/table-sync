// La scène — le combattant courant, grand, avec ses mesures et ses verbes.
// Extrait de CombatPage.tsx à l'identique (ratchet R1 : la page ne regrandit
// jamais).

import type { Combatant, EncounterDetail } from '@table-sync/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  cardColorDisplay,
  feelingDot,
  feelingPhraseKey,
  groupMemberNumber,
  hpVisible,
} from '../../combatDisplay';
import ConditionsEditor from '../../components/ConditionsEditor';
import { Glyph } from '../../components/Glyph';
import { BottomSheet, ConfirmButton, HpBar } from '../../components/ui';
import { CARD_COLORS, CARD_COLOR_NAMES, rollD20, signedBonus } from '../CombatPage-lib';
import DamageSheet from './DamageSheet';
import { OutcomePill } from './EncounterOutcome';

// ---------- The stage ----------

export default function StagePanel({
  encounter,
  combatant,
  isCurrentTurn,
  isGM,
  canSetInitiative,
  sheetPath,
  onPatch,
  onDelete,
  onSetInitiative,
  targetMode,
  onApplyDamage,
  onFocus,
  onOpenStatBlock,
  onEditOutcome,
  footer,
}: {
  encounter: EncounterDetail;
  combatant: Combatant;
  isCurrentTurn: boolean;
  isGM: boolean;
  canSetInitiative: boolean;
  sheetPath?: string;
  onPatch: (id: number, patch: Partial<Combatant>) => void;
  onDelete: (id: number) => void;
  onSetInitiative: (id: number, initiative: number) => void;
  targetMode: boolean;
  onApplyDamage: (id: number) => void;
  onFocus: (id: number | null) => void;
  onOpenStatBlock?: (slug: string) => void;
  /** Combat terminé : le MD reprend l'issue depuis sa pastille. */
  onEditOutcome: () => void;
  footer?: ReactNode;
}) {
  const { t } = useTranslation();
  const [showDamage, setShowDamage] = useState(false);
  const [showConditions, setShowConditions] = useState(false);
  const [showColor, setShowColor] = useState(false);
  const [initInput, setInitInput] = useState(
    combatant.initiative !== null ? String(combatant.initiative) : '',
  );
  // StagePanel remounts on focus change (keyed wrapper), so this only needs
  // to reconcile the input when a reload brings a new initiative for the
  // combatant already on stage.
  useEffect(() => {
    setInitInput(combatant.initiative !== null ? String(combatant.initiative) : '');
  }, [combatant.initiative]);

  const combatants = encounter.combatants;
  const groupMembers =
    combatant.groupId !== null ? combatants.filter((c) => c.groupId === combatant.groupId) : [];
  // Numéro STABLE par rang d'insertion (id) : la mort d'un membre du groupe ne
  // renumérote pas les survivants (le rail et ce panneau parlent le même dialecte).
  const memberLabel = (m: Combatant) => `${m.name} ${groupMemberNumber(combatants, m)}`;
  const status = encounter.status;
  const label = groupMembers.length > 1 ? memberLabel(combatant) : combatant.name;
  const hp = hpVisible(combatant);
  // Mask pill tooltip/aria: what players currently see + the reveal action,
  // with the group note when the toggle covers more than this combatant.
  const maskHint =
    (combatant.nameHidden ? t('combat.nom.masque.aide') : t('combat.nom.masquer.aide')) +
    (groupMembers.length > 1 ? t('combat.nom.masque.groupe') : '');

  const submitInitiative = () => {
    const v = parseInt(initInput, 10);
    if (!Number.isNaN(v)) onSetInitiative(combatant.id, Math.max(0, Math.min(40, v)));
  };

  return (
    <article className="card relative p-4 sm:p-5">
      {/* Header — who is on stage */}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {status === 'active' && (
              <span className="rounded-full bg-blood-600 px-2.5 py-1 font-mono text-xs font-semibold text-white">
                {t('combat.tour', { round: encounter.round })}
              </span>
            )}
            {status === 'setup' && (
              <span className="rounded-full bg-yellow-100 px-2.5 py-1 text-xs font-medium text-yellow-700">
                {t('combat.preparation')}
              </span>
            )}
            {status === 'ended' && (
              <span className="rounded-full bg-parchment-200 px-2.5 py-1 text-xs font-medium text-ink-500">
                {t('combat.terminee.tour', { round: encounter.round })}
              </span>
            )}
            {!isCurrentTurn && status === 'active' && (
              <span className="rounded-full bg-parchment-200 px-2 py-0.5 text-[11px] font-medium text-ink-500">
                {t('combat.hors.tour')}
              </span>
            )}
            {combatant.defeated && (
              <span className="text-sm font-medium text-ink-400 inline-flex items-center gap-1">
                <Glyph name="death" /> {t('combat.mort.vaincu')}
              </span>
            )}
            {/* Combat terminé : l'issue du combat, marque d'encre À CÔTÉ du
                pilier « Terminée » dès que la rangée a la place (lg+) ; sous
                lg la rangée la replie sous le pilier (basis-full) — pour le
                MD, la pastille est le contrôle. */}
            {status === 'ended' && (
              <span className="flex basis-full lg:basis-auto">
                <OutcomePill outcome={encounter.outcome} editable={isGM} onEdit={onEditOutcome} />
              </span>
            )}
          </div>
          {/* The name carries its own mask — the toggle sits beside what it hides. Ink
                idiom, never blood ; cibles 44px (min-h) comme les pastilles du groupe. */}
          <h2 className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-display text-2xl font-bold leading-tight sm:text-3xl">
            {sheetPath ? (
              <Link
                to={sheetPath}
                className="hover:text-blood-500 hover:underline"
                title={t('combat.ouvrir.la.fiche.du.personnage')}
              >
                {label}
              </Link>
            ) : (
              label
            )}
            {isGM && combatant.type === 'monster' && (
              <button
                type="button"
                onClick={() => onPatch(combatant.id, { nameHidden: !combatant.nameHidden })}
                aria-pressed={combatant.nameHidden}
                title={maskHint}
                aria-label={maskHint}
                className={
                  combatant.nameHidden
                    ? 'inline-flex min-h-[44px] items-center gap-1 rounded-full bg-ink-100 px-3 py-1.5 font-sans text-xs font-medium text-ink-600 transition-colors hover:bg-ink-300/50'
                    : 'inline-flex min-h-[44px] items-center gap-1 rounded-full border border-parchment-300 px-3 py-1.5 font-sans text-xs font-medium text-ink-400 transition-colors hover:border-ink-300 hover:text-ink-600'
                }
              >
                <span aria-hidden="true">
                  {combatant.nameHidden ? <Glyph name="hide" /> : <Glyph name="eye" />}
                </span>
                {combatant.nameHidden
                  ? t('combat.nom.masque.aux.joueurs')
                  : t('combat.nom.masquer.le.nom')}
              </button>
            )}
            {/* Camp d'un combattant NON PJ — l'idiome du masque : allié =
                pastille encre pleine (l'état imprimé), ennemi = bord discret ;
                tape = bascule, un groupe bascule EN BLOC (PATCH side). */}
            {isGM && combatant.type === 'monster' && (
              <button
                type="button"
                onClick={() =>
                  onPatch(combatant.id, { side: combatant.side === 'ally' ? 'enemy' : 'ally' })
                }
                aria-pressed={combatant.side === 'ally'}
                title={
                  combatant.side === 'ally'
                    ? t('combat.cote.allie.aide')
                    : t('combat.cote.ennemi.aide')
                }
                aria-label={`${t('combat.cote')} : ${
                  combatant.side === 'ally' ? t('combat.cote.allie') : t('combat.cote.ennemi')
                }`}
                className={
                  combatant.side === 'ally'
                    ? 'inline-flex min-h-[44px] items-center gap-1 rounded-full bg-ink-100 px-3 py-1.5 font-sans text-xs font-medium text-ink-600 transition-colors hover:bg-ink-300/50'
                    : 'inline-flex min-h-[44px] items-center gap-1 rounded-full border border-parchment-300 px-3 py-1.5 font-sans text-xs font-medium text-ink-400 transition-colors hover:border-ink-300 hover:text-ink-600'
                }
              >
                {combatant.side === 'ally' ? t('combat.cote.allie') : t('combat.cote.ennemi')}
              </button>
            )}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className="rounded-lg border border-parchment-200 bg-parchment-100 px-2 py-1 font-mono text-sm font-semibold text-ink-700"
            title={t('combat.initiative')}
          >
            {t('combat.init.badge', { value: combatant.initiative ?? '—' })}
          </span>
          {combatant.armorClass !== null && (
            <span
              className="flex items-center gap-1 rounded-lg border border-parchment-200 bg-parchment-100 px-2 py-1 font-mono text-sm font-semibold text-ink-700"
              title={t('combat.classe.d.armure')}
            >
              <span aria-hidden="true">
                <Glyph name="shield" />
              </span>
              {combatant.armorClass}
            </span>
          )}
        </div>
      </div>

      {/* Group member strip — switch focus within the group, apply chip damage */}
      {groupMembers.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {groupMembers.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => (targetMode ? onApplyDamage(m.id) : onFocus(m.id))}
              aria-label={
                targetMode
                  ? t('combat.appliquer.les.degats.a.label', { label: memberLabel(m) })
                  : t('combat.voir.label', { label: memberLabel(m) })
              }
              className={`relative flex min-h-[44px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                m.id === combatant.id
                  ? 'border-ink-500 bg-parchment-100 font-semibold'
                  : 'border-parchment-200 bg-parchment-50 hover:bg-parchment-100'
              } ${m.defeated ? 'opacity-55' : ''} ${targetMode ? 'combat-target' : ''}`}
            >
              <span className={m.defeated ? 'line-through' : ''}>{memberLabel(m)}</span>
              {hpVisible(m) && (
                <span className="font-mono text-[11px] text-ink-500">
                  {m.hitPoints}/{m.maxHitPoints}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Life — the biggest measure on the stage */}
      <div className="mt-4">
        {hp ? (
          <div className="flex items-center gap-2">
            <span className="shrink-0 text-sm text-ink-400" aria-hidden="true">
              <Glyph name="heart" />
            </span>
            <HpBar
              current={combatant.hitPoints ?? 0}
              max={combatant.maxHitPoints ?? 1}
              size="md"
              showText
              className="flex-1"
            />
          </div>
        ) : feelingPhraseKey(combatant) !== null ? (
          // Redacted monster HP reads as a vague table call, never a gauge
          <p className="flex items-center gap-2 text-sm italic text-ink-500">
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${feelingDot(combatant)}`}
            />
            {t(feelingPhraseKey(combatant) as string)}
          </p>
        ) : null}
      </div>

      {/* Conditions */}
      {combatant.conditions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {combatant.conditions.map((cond) => (
            <span
              key={cond.name}
              className="rounded bg-orange-100 px-2 py-0.5 text-xs text-orange-700"
              title={
                cond.duration == null
                  ? t('combat.jusqu.a.dissipation')
                  : t('combat.tours.restants', { duration: cond.duration })
              }
            >
              {cond.name}
              {cond.duration != null && <span className="ml-1 font-mono">{cond.duration}t</span>}
            </span>
          ))}
        </div>
      )}

      {/* Initiative entry — GM for anyone, player for their own. Also mid-fight:
          a PJ added after the start arrives without initiative and must still
          be able to enter it (the incumbent rows allowed the same). */}
      {(status === 'setup' || combatant.initiative === null) && (isGM || canSetInitiative) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-parchment-200 bg-parchment-50 p-2.5">
          <label
            className="text-sm font-medium text-ink-600"
            htmlFor={`stage-init-${combatant.id}`}
          >
            {t('combat.initiative')}
          </label>
          <input
            id={`stage-init-${combatant.id}`}
            type="number"
            value={initInput}
            onChange={(e) => setInitInput(e.target.value)}
            onBlur={submitInitiative}
            onKeyDown={(e) => e.key === 'Enter' && submitInitiative()}
            placeholder="—"
            className="input input-compact w-20 text-center"
            title={t('combat.saisir.l.initiative')}
          />
          {isGM && (
            <button
              type="button"
              onClick={() => onSetInitiative(combatant.id, rollD20(combatant.initiativeBonus))}
              className="btn-secondary text-sm"
              title={t('combat.lancer.l.initiative.d20.dex')}
            >
              <span className="inline-flex items-center gap-1">
                <Glyph name="dice" /> {t('combat.lancer')}
              </span>
            </button>
          )}
          <span className="text-xs text-ink-400">
            {groupMembers.length > 1
              ? t('combat.partagee.par.tout.le.groupe')
              : t('combat.bonus.dex', { bonus: signedBonus(combatant.initiativeBonus) })}
          </span>
        </div>
      )}

      {/* GM actions — combat-sized verbs */}
      {isGM && (
        <div
          className={`mt-4 grid grid-cols-2 gap-2 ${combatant.monsterSlug ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}
        >
          <button
            type="button"
            onClick={() => setShowDamage(true)}
            className="btn-secondary flex items-center justify-center gap-1 py-3 text-sm"
            title={t('combat.degats.soins.pv')}
          >
            <Glyph name="combat" /> {t('combat.degats')}
          </button>
          {!combatant.defeated && (
            <button
              type="button"
              onClick={() => setShowConditions(true)}
              className="btn-secondary flex items-center justify-center gap-1 py-3 text-sm"
              title={t('combat.conditions')}
            >
              <Glyph name="edit" /> <span>{t('combat.cond')}</span>
            </button>
          )}
          {combatant.monsterSlug && (
            <button
              type="button"
              onClick={() => onOpenStatBlock?.(combatant.monsterSlug!)}
              className="btn-secondary flex items-center justify-center gap-1 py-3 text-sm"
              title={t('combat.bloc.de.stats')}
            >
              <Glyph name="scroll" /> <span>{t('combat.stats')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowColor(true)}
            className="btn-secondary flex items-center justify-center gap-1 py-3 text-sm"
            title={t('combat.marque.de.couleur.relier.l.ecran')}
          >
            <Glyph name="draw" /> <span>{t('combat.marque')}</span>
          </button>
        </div>
      )}

      {/* GM remove */}
      {isGM && (
        <div className="mt-3 text-right">
          <ConfirmButton
            onConfirm={() => onDelete(combatant.id)}
            className="text-xs text-ink-400 hover:text-red-700"
            armedClassName="font-semibold text-red-700"
            title={
              groupMembers.length > 1
                ? t('combat.supprimer.le.groupe')
                : t('combat.retirer.du.combat')
            }
            ariaLabel={t('combat.retirer.label.groupmembers.length.1.du', {
              label: label,
              grp: groupMembers.length > 1 ? ` ${t('combat.et.son.groupe')}` : '',
            })}
            confirmChildren={t('combat.sur')}
          >
            {groupMembers.length > 1
              ? t('combat.retirer.le.groupe')
              : t('combat.retirer.du.combat')}
          </ConfirmButton>
        </div>
      )}

      {footer}

      {/* Damage / heal sheet */}
      <DamageSheet
        open={showDamage}
        onClose={() => setShowDamage(false)}
        combatant={combatant}
        label={label}
        onPatch={onPatch}
      />

      {/* Conditions editor */}
      <ConditionsEditor
        open={showConditions}
        onClose={() => setShowConditions(false)}
        conditions={combatant.conditions}
        onSave={(conds) => onPatch(combatant.id, { conditions: conds })}
        combatantName={label}
      />

      {/* Color mark picker */}
      <BottomSheet
        open={showColor}
        onClose={() => setShowColor(false)}
        title={t('combat.marque.de.couleur')}
        size="md"
        mobileOnly={false}
      >
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {CARD_COLORS.map((color) => {
            const isSelected = combatant.cardColor === color;
            return (
              <button
                type="button"
                key={color ?? 'default'}
                onClick={() => {
                  onPatch(combatant.id, { cardColor: color });
                  setShowColor(false);
                }}
                className={`h-12 rounded-lg border-2 transition-all ${
                  isSelected
                    ? 'border-blood-500 ring-2 ring-blood-300 ring-offset-2 ring-offset-raised'
                    : 'border-parchment-300 hover:border-parchment-400'
                } ${color === null ? 'bg-parchment-100' : ''}`}
                style={color ? { backgroundColor: cardColorDisplay(color) } : undefined}
                title={
                  color === null
                    ? t('combat.par.defaut')
                    : t(CARD_COLOR_NAMES[color] ?? 'combat.couleur.rouge')
                }
                aria-label={
                  color === null
                    ? t('combat.marque.par.defaut')
                    : t('combat.marque.couleur', {
                        couleur: t(CARD_COLOR_NAMES[color] ?? 'combat.couleur.rouge'),
                      })
                }
              >
                {color === null && (
                  <span className="text-xs text-ink-500">{t('combat.defaut')}</span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-ink-400">
          {t('combat.la.marque.apparait.sur.le.combattant')}
        </p>
      </BottomSheet>
    </article>
  );
}
