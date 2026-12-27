/**
 * Onglet « Survie » de la fiche — le panneau orchestrateur : vitalité (PV,
 * mort), jets, attaques, états, ressources de classe, repos, forme sauvage,
 * nourriture & eau, et les gestes de survie (consommer/remplir).
 *
 * Les sections volumineuses vivent dans leurs fichiers compagnons
 * (SurvivalAttacks, SurvivalChecks, SurvivalStates, SurvivalResources,
 * SurvivalRest, SurvivalWildShape) — déplacements verbatim, l'ordre des
 * sections du DOM est inchangé. Ce fichier garde le composant principal,
 * les états partagés entre sections (gestes de survie en vol, forme sauvage,
 * privation) et leurs callbacks.
 */
import { type WildShapeFormSummary } from '@table-sync/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { Glyph } from '../../components/Glyph';
import { Panel } from '../../components/ui';
import { conditionLabel } from '../../i18n/labels';
import { type SurvivalConsumeResult, type SurvivalPanelProps } from './survival-lib';
import { DeathSaveTracker } from './DeathSaveTracker';
import { DeprivationBox } from './DeprivationBox';
import { HpTracker } from './HpTracker';
import { SurvivalAttacks } from './SurvivalAttacks';
import { SurvivalChecks } from './SurvivalChecks';
import { SurvivalRest } from './SurvivalRest';
import { SurvivalStates } from './SurvivalStates';
import { SurvivalResources, useResourceFeatures } from './SurvivalResources';
import { SurvivalShapeHp, SurvivalShapePickerSheet, SurvivalWildShape } from './SurvivalWildShape';

// ---------- Survival panel (exhaustion, conditions, deprivation) ----------

export function SurvivalPanel({
  character,
  charId,
  entries,
  canEdit,
  markLocalMutation,
  onSaved,
  onApplied,
  onError,
  onNotice,
  onConcentrationCheck,
}: SurvivalPanelProps) {
  const { t } = useTranslation();
  const [foodDays, setFoodDays] = useState(character.foodDays);
  const [waterDays, setWaterDays] = useState(character.waterDays);
  const [shapePickerOpen, setShapePickerOpen] = useState(false);
  const [shapeForms, setShapeForms] = useState<WildShapeFormSummary[]>([]);
  const [shapeSearch, setShapeSearch] = useState('');
  const [shapeSeenOnly, setShapeSeenOnly] = useState(true);
  const [shapeStatBlock, setShapeStatBlock] = useState<string | null>(null);
  const [shapeHpDraft, setShapeHpDraft] = useState<string | null>(null);

  // Ressources : traits à compteur + utilisations de leur réserve — panneau,
  // chargement et pas d'un pips sortis dans SurvivalResources.tsx (ratchet R1)
  const resources = useResourceFeatures({
    charId,
    character,
    markLocalMutation,
    onSaved,
    onError,
  });

  // Count available food/water from tagged inventory items
  // Water: skip items marked 'empty' in notes
  const foodCount = entries.reduce((sum, e) => {
    return sum + (e.item.survivalTags?.includes('food') ? e.quantity : 0);
  }, 0);
  const fullWaterCount = entries.reduce((sum, e) => {
    if (!e.item.survivalTags?.includes('water')) return sum;
    if (e.notes?.includes('empty')) return sum;
    return sum + e.quantity;
  }, 0);
  const emptyWaterCount = entries.reduce((sum, e) => {
    if (!e.item.survivalTags?.includes('water')) return sum;
    if (e.notes?.includes('empty')) return sum + e.quantity;
    return sum;
  }, 0);

  // Geste de survie en vol : le REF garde la porte (un double-tap dans la
  // même frame ne passe pas deux fois — l'état React n'est pas encore rendu),
  // l'État ne sert que le visuel désactivé du bouton.
  const survivalInFlight = useRef<string | null>(null);
  const [survivalBusy, setSurvivalBusy] = useState<string | null>(null);
  const busyKey = (type: string, kind?: string) => `${type}:${kind ?? ''}`;

  // Le toast affirme le geste et son reste (registre verbalisé) ; les bornes
  // — dernière unité, erreur — parlent leur propre phrase.
  const announceConsume = (r: SurvivalConsumeResult | undefined) => {
    if (!r) return;
    const name = r.name ?? '';
    const remaining = r.remaining ?? 0;
    if (r.type === 'ammo') {
      onNotice?.(
        remaining > 0
          ? t('survie.toast.tir', { name, remaining })
          : t('survie.toast.tir.vide', { name }),
      );
    } else if (r.type === 'food') {
      onNotice?.(
        remaining > 0
          ? t('survie.toast.manger', { name, remaining })
          : t('survie.toast.manger.vide', { name }),
      );
    } else if (r.type === 'water') {
      onNotice?.(
        remaining > 0 ? t('survie.toast.boire', { name, remaining }) : t('survie.toast.boire.vide'),
      );
    }
  };

  const consume = async (type: 'food' | 'water' | 'ammo', ammoKind?: string) => {
    const key = busyKey(type, ammoKind);
    if (survivalInFlight.current === key) return;
    survivalInFlight.current = key;
    setSurvivalBusy(key);
    markLocalMutation();
    try {
      const res = await api.post(`/api/characters/${charId}/consume`, {
        type,
        ...(ammoKind ? { ammo: ammoKind } : {}),
      });
      const r: SurvivalConsumeResult | undefined = res.data;
      if (r?.changes?.length && onApplied) onApplied(r);
      else await onSaved();
      announceConsume(r);
    } catch (err: any) {
      onError(err.response?.data?.error || t('survie.erreur'));
    } finally {
      survivalInFlight.current = null;
      setSurvivalBusy(null);
    }
  };

  const refillWater = async () => {
    const key = busyKey('refill');
    if (survivalInFlight.current === key) return;
    survivalInFlight.current = key;
    setSurvivalBusy(key);
    markLocalMutation();
    try {
      const res = await api.post(`/api/characters/${charId}/refill`);
      const r: SurvivalConsumeResult = { ...res.data, type: 'refill' };
      if (r.changes?.length && onApplied) onApplied(r);
      else await onSaved();
      const n = r.refilled ?? 0;
      onNotice?.(n === 1 ? t('survie.toast.remplir.une') : t('survie.toast.remplir', { count: n }));
    } catch (err: any) {
      onError(err.response?.data?.error || t('survie.erreur'));
    } finally {
      survivalInFlight.current = null;
      setSurvivalBusy(null);
    }
  };

  useEffect(() => {
    setFoodDays(character.foodDays);
  }, [character.foodDays]);
  useEffect(() => {
    setWaterDays(character.waterDays);
  }, [character.waterDays]);

  const patchCharacter = async (payload: Record<string, unknown>, errorMsg: string) => {
    markLocalMutation();
    try {
      const res = await api.patch(`/api/characters/${charId}`, payload);
      // Applying an incapacitating condition breaks concentration — tell the player.
      if (res?.data?.concentrationBroken) {
        onNotice?.(
          t('survie.concentration.rompue.condition', {
            condition: conditionLabel(res.data.concentrationBroken),
          }),
        );
      }
      await onSaved();
    } catch (err: any) {
      onError(err.response?.data?.error || errorMsg);
    }
  };

  const openShapePicker = async () => {
    try {
      const res = await api.get(`/api/characters/${charId}/wild-shape/forms`);
      setShapeForms(res.data.forms ?? []);
      setShapeSearch('');
      setShapePickerOpen(true);
    } catch {
      onError(t('survie.erreur.du.bestiaire'));
    }
  };

  const toggleShapeSeen = async (slug: string, seen: boolean) => {
    markLocalMutation();
    try {
      const current = character.wildShapeSeen ?? [];
      const next = seen ? current.filter((x) => x !== slug) : [...current, slug];
      await api.patch(`/api/characters/${charId}`, { wildShapeSeen: next });
      setShapeForms((prev) => prev.map((f) => (f.slug === slug ? { ...f, seen: !seen } : f)));
      await onSaved();
    } catch {
      onError(t('survie.erreur.de.mise.a.jour'));
    }
  };

  const takeShape = async (slug: string) => {
    markLocalMutation();
    try {
      await api.post(`/api/characters/${charId}/wild-shape`, { slug });
      setShapePickerOpen(false);
      await onSaved();
    } catch (err: any) {
      onError(err.response?.data?.error || t('survie.erreur.de.transformation'));
    }
  };

  const revertShape = async () => {
    markLocalMutation();
    try {
      await api.post(`/api/characters/${charId}/wild-shape/revert`);
      await onSaved();
    } catch (err: any) {
      onError(err.response?.data?.error || t('survie.erreur.de.retour.a.la.normale'));
    }
  };

  const stepDays = async (kind: 'foodDays' | 'waterDays', delta: number) => {
    const next = Math.max(0, (kind === 'foodDays' ? foodDays : waterDays) + delta);
    if (kind === 'foodDays') setFoodDays(next);
    else setWaterDays(next);
    await patchCharacter({ [kind]: next }, t('survie.erreur.de.mise.a.jour'));
  };

  // --- Issue #189 : Rage du barbare — consommer une charge pose l'état ---
  // Entering = one charge spent + `raging` on the sheet (same request is NOT
  // possible across two tables — sequential calls, state last so the sheet
  // reflects the rage even if the counter write raced). Breaking the rage is
  // a free bonus action: no charge back.
  const [rageBusy, setRageBusy] = useState(false);
  const rageFeature = resources.resourceFeatures.find(
    (f) => f.catalogId === 'barbare-rage' || f.title.toLowerCase() === 'rage',
  );
  const rageCharges = rageFeature
    ? (rageFeature.counterCurrent ?? rageFeature.counterMax ?? 0)
    : null;
  const canEnterRage = canEdit && !character.raging && (rageCharges === null || rageCharges > 0); // null = pas de trait Rage posé : le MD/joueur peut quand même suivre l'état
  const toggleRage = async () => {
    if (rageBusy) return;
    setRageBusy(true);
    resources.ownEcho.stamp();
    markLocalMutation();
    try {
      if (!character.raging && rageFeature && (rageFeature.counterCurrent ?? 0) > 0) {
        const left = (rageFeature.counterCurrent ?? 0) - 1;
        await api.patch(`/api/character-features/${rageFeature.id}`, {
          counterCurrent: left,
        });
        resources.setCounter(rageFeature.id, left);
      }
      await api.patch(`/api/characters/${charId}`, { raging: !character.raging });
      await onSaved();
    } catch {
      onError(t('survie.erreur.de.mise.a.jour'));
    } finally {
      setRageBusy(false);
    }
  };

  return (
    <>
      {/* ---------- 1. Vitalité — PV et mort (la mesure) ---------- */}
      <Panel
        title={
          <>
            <Glyph name="heart" /> {t('survie.vitalite')}
          </>
        }
        tuto="survie-vitalite"
      >
        {/* While shaped, the hero tracks the beast's HP (routed server-side to wild_shape_hp) */}
        {character.wildShapeSlug ? (
          <SurvivalShapeHp
            character={character}
            charId={charId}
            shapeForms={shapeForms}
            shapeHpDraft={shapeHpDraft}
            setShapeHpDraft={setShapeHpDraft}
            markLocalMutation={markLocalMutation}
            onSaved={onSaved}
            onError={onError}
          />
        ) : (
          <HpTracker
            character={character}
            charId={charId}
            markLocalMutation={markLocalMutation}
            onSaved={onSaved}
            onError={onError}
            onConcentrationCheck={onConcentrationCheck}
          />
        )}
        {/* Death saves live with the HP they belong to — the panel opens only
          when BOTH pools are empty: temp HP remaining means the hit hasn't
          put the character down yet. */}
        {character.currentHp <= 0 && (character.tempHp ?? 0) <= 0 && (
          <DeathSaveTracker
            character={character}
            charId={charId}
            canEdit={canEdit}
            markLocalMutation={markLocalMutation}
            onSaved={onSaved}
            onError={onError}
          />
        )}
      </Panel>

      {/* ---------- 2. Jets — modificateurs et sauvegardes, la porte de Compétences ---------- */}
      <SurvivalChecks character={character} />
      <SurvivalAttacks
        character={character}
        charId={charId}
        entries={entries}
        canEdit={canEdit}
        markLocalMutation={markLocalMutation}
        onSaved={onSaved}
        onError={onError}
        consume={consume}
        survivalBusy={survivalBusy}
        busyKey={busyKey}
        onNotice={onNotice}
        shapeStatBlock={shapeStatBlock}
        setShapeStatBlock={setShapeStatBlock}
      />

      <SurvivalStates
        character={character}
        charId={charId}
        patchCharacter={patchCharacter}
        markLocalMutation={markLocalMutation}
        onSaved={onSaved}
        onError={onError}
      />

      {/* ---------- 5. Ressources — traits avec compteur + utilisations de leur réserve ---------- */}
      <SurvivalResources
        character={character}
        canEdit={canEdit}
        resourceFeatures={resources.resourceFeatures}
        poolUses={resources.poolUses}
        onStep={resources.stepResource}
        rage={{
          feature: rageFeature,
          busy: rageBusy,
          canEnter: canEnterRage,
          onToggle: toggleRage,
        }}
      />

      <SurvivalRest
        character={character}
        charId={charId}
        canEdit={canEdit}
        markLocalMutation={markLocalMutation}
        onSaved={onSaved}
        onError={onError}
        onNotice={onNotice}
        resources={resources}
      />

      <SurvivalWildShape
        character={character}
        charId={charId}
        shapeForms={shapeForms}
        setShapeStatBlock={setShapeStatBlock}
        openShapePicker={openShapePicker}
        revertShape={revertShape}
        markLocalMutation={markLocalMutation}
        onSaved={onSaved}
        onError={onError}
      />

      {/* ---------- 8. Nourriture & eau ---------- */}
      <Panel
        title={
          <>
            <Glyph name="food" /> {t('survie.nourriture.et.eau')}
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <DeprivationBox
              label={t('survie.sans.nourriture')}
              days={foodDays}
              icon={<Glyph name="food" />}
              onStep={(d) => stepDays('foodDays', d)}
            />
            {foodCount > 0 && canEdit && (
              <button
                type="button"
                onClick={() => consume('food')}
                disabled={survivalBusy === busyKey('food')}
                aria-busy={survivalBusy === busyKey('food')}
                className="btn-secondary min-h-11 w-full"
              >
                <Glyph name="food" /> {t('survie.manger.rations', { count: foodCount })}
              </button>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <DeprivationBox
              label={t('survie.sans.eau')}
              days={waterDays}
              icon={<Glyph name="water" />}
              onStep={(d) => stepDays('waterDays', d)}
            />
            {fullWaterCount > 0 && canEdit && (
              <button
                type="button"
                onClick={() => consume('water')}
                disabled={survivalBusy === busyKey('water')}
                aria-busy={survivalBusy === busyKey('water')}
                className="btn-secondary min-h-11 w-full"
              >
                <Glyph name="water" /> {t('survie.boire.pleines', { count: fullWaterCount })}
              </button>
            )}
            {emptyWaterCount > 0 && canEdit && (
              <button
                type="button"
                onClick={refillWater}
                disabled={survivalBusy === busyKey('refill')}
                aria-busy={survivalBusy === busyKey('refill')}
                className="btn-secondary min-h-11 w-full"
              >
                {t('survie.remplir.vides', { count: emptyWaterCount })}
              </button>
            )}
          </div>
        </div>
      </Panel>

      <SurvivalShapePickerSheet
        shapePickerOpen={shapePickerOpen}
        setShapePickerOpen={setShapePickerOpen}
        shapeSearch={shapeSearch}
        setShapeSearch={setShapeSearch}
        shapeSeenOnly={shapeSeenOnly}
        setShapeSeenOnly={setShapeSeenOnly}
        shapeForms={shapeForms}
        takeShape={takeShape}
        toggleShapeSeen={toggleShapeSeen}
        setShapeStatBlock={setShapeStatBlock}
      />
    </>
  );
}
