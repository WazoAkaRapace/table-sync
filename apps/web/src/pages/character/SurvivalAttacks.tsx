/**
 * Panneau « Attaques » de Survie — options d'armes équipées (attaque, dégâts,
 * munitions propres à l'arme, châtiment divin), attaque furtive du Roublard,
 * frappe sans arme, et la feuille de dépense du châtiment divin (Paladin).
 *
 * Sorti de SurvivalPanel.tsx (ratchet de taille, 700 l.) par déplacements
 * verbatim : le mémo des stats d'armes équipées, le compteur de munitions par
 * genre (#143) et la logique du châtiment divin voyagent avec leur JSX. Le
 * composant ne possède aucun état réseau — les gestes (consommer une
 * munition) et les états partagés (survie en vol, bloc de stats de forme)
 * remontent au panneau via les props.
 */
import {
  classLevelOf,
  computeSpellcastingPools,
  computeUnarmedStats,
  computeWeaponStats,
  extraAttacksOf,
  fightingStylesOf,
  findClass,
  formatModifier,
  proficiencyBonus,
  sneakAttackDice,
  weaponAmmunitionKind,
  type Character,
  type InventoryEntry,
} from '@table-sync/shared';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import MonsterStatBlock from '../../components/MonsterStatBlock';
import { BottomSheet, Chip, Panel } from '../../components/ui';
import { abilityShort, damageType } from '../../i18n/labels';

interface SurvivalAttacksProps {
  character: Character;
  charId: number;
  entries: InventoryEntry[];
  canEdit: boolean;
  markLocalMutation: () => void;
  onSaved: () => Promise<void>;
  onError: (msg: string) => void;
  consume: (type: 'food' | 'water' | 'ammo', ammoKind?: string) => Promise<void>;
  survivalBusy: string | null;
  busyKey: (type: string, kind?: string) => string;
  /** Toast du châtiment divin réussi (l'écriture PATCH reste locale au bloc). */
  onNotice?: (msg: string) => void;
  shapeStatBlock: string | null;
  setShapeStatBlock: (slug: string | null) => void;
}

export function SurvivalAttacks({
  character,
  charId,
  entries,
  canEdit,
  markLocalMutation,
  onSaved,
  onError,
  consume,
  survivalBusy,
  busyKey,
  onNotice,
  shapeStatBlock,
  setShapeStatBlock,
}: SurvivalAttacksProps) {
  const { t } = useTranslation();
  // Stats d'armes équipées mémoïsées : computeWeaponStats (résolution
  // d'armes magiques = tri + regex sur la table SRD) tournait pour chaque
  // arme équipée à CHAQUE render du panneau — c'est l'onglet par défaut.
  const equippedStats = useMemo(
    () =>
      entries
        .filter((e) => e.equipped && e.item.category === 'weapon')
        .map((e) => ({ e, stats: computeWeaponStats(e.item, character) })),
    [entries, character],
  );

  // Châtiment divin (Paladin) : arme de mêlée choisie + niveau d'emplacement
  const [smiteOpen, setSmiteOpen] = useState(false);
  const [smiteBusy, setSmiteBusy] = useState(false);

  // #143 : munitions du genre demandé — chaque arme équipée ne voit que SON
  // consommable (arc → flèches, arbalète → carreaux), compté sur le tag de
  // genre posé par le seed (valeur de WEAPON_AMMUNITION).
  const ammoOf = (kind: string) => {
    const matching = entries.filter((e) => e.item.survivalTags?.includes(kind));
    return {
      count: matching.reduce((sum, e) => sum + e.quantity, 0),
      name: matching.find((e) => e.quantity > 0)?.item.name ?? t('survie.munitions'),
    };
  };

  // --- Châtiment divin (Paladin) : consomme un emplacement de sort ---
  const smiteMaxSlots = computeSpellcastingPools(character).spellcasting;
  const smiteUsed = character.spellSlotsUsed ?? [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const smiteAvailable = smiteMaxSlots
    .map((max, i) => ({
      level: i + 1,
      max,
      used: smiteUsed[i] ?? 0,
      left: max - (smiteUsed[i] ?? 0),
    }))
    .filter((s) => s.left > 0 && s.level >= 1 && s.level <= 5);
  const doSmite = async (slotLevel: number) => {
    const next = [...smiteUsed];
    next[slotLevel - 1] = (next[slotLevel - 1] ?? 0) + 1;
    setSmiteBusy(true);
    markLocalMutation();
    try {
      await api.patch(`/api/characters/${charId}`, { spellSlotsUsed: next });
      const dice = 1 + slotLevel + 1; // 2d8 au niv. 1, +1d8 par niveau au-delà
      onNotice?.(t('survie.chatiment.divin.toast', { dice, slotLevel }));
      setSmiteOpen(false);
      await onSaved();
    } catch {
      onError(t('survie.erreur.lors.du.chatiment.divin'));
    } finally {
      setSmiteBusy(false);
    }
  };

  return (
    <>
      {/* ---------- 3. Attaques — options équipées, furtive, sans arme ---------- */}
      <Panel
        title={
          <>
            <Glyph name="combat" /> {t('survie.attaques')}
          </>
        }
        tuto="survie-attaques"
      >
        {(() => {
          if (equippedStats.length === 0) return null;
          return (
            <div className="space-y-1.5">
              {equippedStats.map(({ e, stats }) => {
                const itemName = e.item.name;
                if (!stats) {
                  return (
                    <div
                      key={e.id}
                      className="flex items-center justify-between bg-parchment-50 rounded-lg px-3 py-2 border border-parchment-200"
                    >
                      <span className="text-sm font-medium text-ink-800 truncate">{itemName}</span>
                      <span className="text-xs text-ink-400">{t('survie.arme.non.resolue')}</span>
                    </div>
                  );
                }
                // Forgeron de guerre : une arme magique frappe avec l’Intelligence.
                const abilityLabel = abilityShort(stats.ability);
                const profBonus = proficiencyBonus(character.level ?? 1);
                // Attaque supplémentaire : NON cumulative (SRD multiclassage) — max
                const nAttacks = extraAttacksOf(character);
                const archery = fightingStylesOf(character).has('archery') && stats.ranged ? 2 : 0;
                const breakdown =
                  `d20 ${formatModifier(stats.attackBonus - (stats.proficient ? profBonus : 0) - stats.magicBonus - archery)} (${abilityLabel})` +
                  (stats.proficient ? ` + ${profBonus} ${t('survie.breakdown.maitrise')}` : '') +
                  (archery > 0 ? ` + ${archery} ${t('survie.breakdown.archerie')}` : '') +
                  (stats.magicBonus > 0
                    ? ` + ${stats.magicBonus} ${t('survie.breakdown.magique')}`
                    : '');
                return (
                  <div
                    key={e.id}
                    className="bg-parchment-50 rounded-lg px-3 py-2 border border-parchment-200 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink-800 truncate">{itemName}</span>
                      {!stats.proficient && (
                        <span className="text-[10px] font-semibold text-amber-600 shrink-0 inline-flex items-center gap-0.5">
                          <Glyph name="warn" /> {t('survie.non.qualifie')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Chip
                        tone={stats.proficient ? 'blood' : 'amber'}
                        title={t('survie.attaque.breakdown', { breakdown: breakdown })}
                      >
                        <Glyph name="target" /> {formatModifier(stats.attackBonus)}
                      </Chip>
                      {nAttacks > 1 && (
                        <Chip
                          tone="blood"
                          className="font-semibold"
                          title={t('survie.nattacks.attaques.par.action.d.attaque', {
                            nAttacks: nAttacks,
                          })}
                        >
                          ×{nAttacks}
                        </Chip>
                      )}
                      {stats.damageStr && (
                        <Chip
                          tone="orange"
                          title={t('survie.degats.stats.damagestr.abilitylabel', {
                            stats_damageStr: stats.damageStr,
                            abilityLabel: abilityLabel,
                          })}
                        >
                          <Glyph name="combat" /> {stats.damageStr}
                          {stats.damageTypeFr ? ` ${damageType(stats.damageTypeFr)}` : ''}
                        </Chip>
                      )}
                      {stats.versatileDamageStr && (
                        <Chip tone="orange" soft title={t('survie.degats.a.deux.mains')}>
                          {stats.versatileDamageStr}
                          {t('survie.deux.mains')}
                        </Chip>
                      )}
                      {stats.magicBonus > 0 && (
                        <Chip tone="gold" className="font-semibold">
                          <Glyph name="spark" /> +{stats.magicBonus}
                        </Chip>
                      )}
                      {stats.critRange < 20 && (
                        <Chip
                          tone="blood"
                          soft
                          title={t('survie.critique.ameliore.champion.touche.critique.sur', {
                            stats_critRange: stats.critRange,
                          })}
                        >
                          <Glyph name="water" /> crit {stats.critRange}-20
                        </Chip>
                      )}
                      {(() => {
                        // #143 : l'arme équipée porte SON compteur de munitions —
                        // un arc voit les flèches, une arbalète les carreaux.
                        const kind = weaponAmmunitionKind(e.item);
                        if (!kind) return null;
                        const { count, name } = ammoOf(kind);
                        return (
                          <>
                            <Chip
                              tone={count > 0 ? 'orange' : 'amber'}
                              title={t('survie.munitions.de.l.arme', {
                                name: name,
                                count: count,
                              })}
                            >
                              <Glyph name="bow" /> ×{count}
                            </Chip>
                            {count > 0 && canEdit && (
                              <button
                                type="button"
                                onClick={() => consume('ammo', kind)}
                                disabled={survivalBusy === busyKey('ammo', kind)}
                                aria-busy={survivalBusy === busyKey('ammo', kind)}
                                className="btn-secondary min-h-11"
                                title={t('survie.tirer.une.munition', { name, count })}
                                aria-label={t('survie.tirer.une.munition', { name, count })}
                              >
                                <Glyph name="bow" /> {t('survie.tirer')}
                              </button>
                            )}
                          </>
                        );
                      })()}
                      {findClass(character.characterClass)?.name === 'Paladin' &&
                        (character.level ?? 1) >= 2 &&
                        !stats.ranged &&
                        canEdit && (
                          <button
                            type="button"
                            onClick={() => setSmiteOpen(true)}
                            className="text-[11px] px-2 py-1 rounded-md border border-purple-300 bg-purple-50 text-purple-800 hover:border-purple-500 transition-colors"
                            title={t('survie.depenser.un.emplacement.de.sort.2d8')}
                          >
                            <Glyph name="spark" /> {t('survie.chatiment.divin')}
                          </button>
                        )}
                      {stats.presumedBase && (
                        <span className="text-[10px] text-ink-400 italic">
                          {t('survie.base.presumee')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
        {/* Unarmed strike — always available */}
        {classLevelOf(character, 'Roublard') > 0 &&
          (() => {
            const hasFinesseWeapon = entries.some(
              (e) =>
                e.equipped &&
                e.item.category === 'weapon' &&
                (e.item.properties?.includes('finesse') ||
                  e.item.properties?.includes('ammunition')),
            );
            return (
              <div className="bg-parchment-50 rounded-lg px-3 py-2 border border-parchment-200 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink-800 truncate flex items-center gap-1">
                    <Glyph name="death" /> {t('survie.attaque.furtive')}
                  </span>
                  {!hasFinesseWeapon && (
                    <span className="text-[10px] text-ink-400 shrink-0">
                      {t('survie.arme.de.finesse.ou.a.distance')}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip tone="orange" title={t('survie.une.fois.par.tour.avec.avantage')}>
                    <Glyph name="combat" />{' '}
                    {t('survie.sneak.degats', {
                      dice: sneakAttackDice(classLevelOf(character, 'Roublard')),
                    })}
                  </Chip>
                  <span className="text-[10px] text-ink-400">{t('survie.une.fois.par.tour')}</span>
                </div>
              </div>
            );
          })()}
        <MonsterStatBlock
          open={!!shapeStatBlock}
          slug={shapeStatBlock}
          onClose={() => setShapeStatBlock(null)}
        />

        {(() => {
          const u = computeUnarmedStats(character);
          const abilityLabel =
            u.ability === 'dexterity' ? abilityShort('dexterity') : abilityShort('strength');
          return (
            <div className="bg-parchment-50 rounded-lg px-3 py-2 border border-parchment-200 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink-800 truncate">
                  <Glyph name="hand" /> {t('survie.frappe.sans.arme')}
                </span>
                {u.monk && (
                  <span className="text-[10px] font-semibold text-indigo-600 shrink-0">
                    {t('survie.arts.martiaux')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip
                  tone="blood"
                  title={t('survie.attaque.d20.formatmodifier.u.attackb.abilitylabel', {
                    formatModifier: formatModifier(
                      u.attackBonus - proficiencyBonus(character.level ?? 1),
                    ),
                    abilityLabel: abilityLabel,
                    proficiencyBonus: proficiencyBonus(character.level ?? 1),
                  })}
                >
                  <Glyph name="target" /> {formatModifier(u.attackBonus)}
                </Chip>
                <Chip
                  tone="orange"
                  title={t('survie.degats.u.damagestr.abilitylabel', {
                    u_damageStr: u.damageStr,
                    abilityLabel: abilityLabel,
                  })}
                >
                  <Glyph name="combat" /> {u.damageStr} {damageType(u.damageTypeFr)}
                </Chip>
                {u.bonusActionAttack && (
                  <Chip tone="indigo" title={t('survie.arts.martiaux.une.frappe.sans.arme')}>
                    <Glyph name="spark" /> {t('survie.action.bonus')}
                  </Chip>
                )}
              </div>
            </div>
          );
        })()}
      </Panel>

      {/* --- Sheet Châtiment divin (Paladin) --- */}
      <BottomSheet
        open={smiteOpen}
        onClose={() => setSmiteOpen(false)}
        title={t('survie.chatiment.divin')}
        mobileOnly={false}
        size="md"
      >
        <div className="space-y-3 text-sm text-ink-700">
          <p>
            {t('survie.quand.tu.touches.avec.une.arme')}
            <strong className="text-purple-800">{t('survie.2d8.degats.radiants')}</strong>
            {t('survie.1d8.par.niveau.d.emplacement.au')}
          </p>
          {smiteAvailable.length === 0 ? (
            <p className="text-ink-400 italic">
              {t('survie.aucun.emplacement.disponible.repos.long.requis')}
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {smiteAvailable.map((s) => (
                <button
                  type="button"
                  key={s.level}
                  onClick={() => doSmite(s.level)}
                  disabled={smiteBusy}
                  className="rounded-lg border border-purple-200 bg-purple-50 hover:border-purple-400 px-3 py-2.5 text-left transition-colors disabled:opacity-50"
                >
                  <span className="block font-semibold text-purple-900">
                    {t('survie.emplacement.de.niv.level', { level: s.level })}
                  </span>
                  <span className="block text-xs text-purple-700">
                    {t('survie.d8.radiants.restants', { dice: 2 + s.level, count: s.left })}
                  </span>
                  <span className="block text-[10px] text-purple-500">
                    {t('survie.d8.vs.morts.vivants.fielons', { dice: 3 + s.level })}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </BottomSheet>
    </>
  );
}
