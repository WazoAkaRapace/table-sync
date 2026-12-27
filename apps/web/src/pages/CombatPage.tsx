/**
 * LE THÉÂTRE DU TOUR — direction contract (seed ddd4a715, assigned surface candidate 3)
 * THESIS: The combat page is a stage with an initiative rail — the current
 * combatant owns the center, the whole field stays visible in one strip — and
 * the encounter list is a scribe's register with the live fight as the
 * expanded current entry. Refuses the equal-card pile where turn state drowns.
 * OWN-WORLD: register dialect for the list (double rule, filets, Roman
 * ordinals, blood on the live entry); stage + rail for the fight — blood
 * carries "now + primary action", rail states are printed marks (filled
 * current, struck defeated), HpBar for every life, mono for every measure.
 * STORY: The GM lands on the register, cannot miss the live fight, resumes
 * it, and runs the round from one screen — next turn, damage, conditions,
 * stat blocks — seconds per action, the field never leaving the viewport.
 * FIRST VIEWPORT: register — live entry expanded with its roster; or stage —
 * current combatant large under the blood-marked rail, Tour suivant at the
 * stage foot.
 * FORM: stage + rail over the established parchment world (light-only).
 * FINISH: unreviewed and undocumented is unfinished; this build ends with
 * the finish review, the verdict, and DESIGN.md
 */

import type {
  Combatant,
  CombatantSide,
  EncounterDetail,
  EncounterSummary,
  PartyDetail,
  PatchEncounterPayload,
} from '@table-sync/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../auth';
import AddMonsterModal from '../components/AddMonsterModal';
import AddNpcModal, { type AddNpcValues } from '../components/AddNpcModal';
import AddPlayerModal from '../components/AddPlayerModal';
import MonsterStatBlock from '../components/MonsterStatBlock';
import { ErrorMsg, Modal, SkeletonRegister, type Toast, ToastStack } from '../components/ui';
import { useHeaderOverride } from '../headerContext';
import { useResyncOnReconnect, useSyncEvent } from '../sync';
import { Glyph } from '../components/Glyph';
import CombatTheatre from './combat/CombatTheatre';
import EncounterRegister from './combat/EncounterRegister';
import NewEncounterForm from './combat/NewEncounterForm';
import { CombatOutcomeModal, useOutcomeSheet } from './combat/EncounterOutcome';

import { rollD20 } from './CombatPage-lib';
export default function CombatPage() {
  const { t } = useTranslation();
  const { partyId } = useParams();
  const { user } = useAuth();
  const [party, setParty] = useState<PartyDetail | null>(null);
  const [encounters, setEncounters] = useState<EncounterSummary[]>([]);
  const [activeEncounter, setActiveEncounter] = useState<EncounterDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAddMonster, setShowAddMonster] = useState(false);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [showAddNpc, setShowAddNpc] = useState(false);
  const [showNewEncounter, setShowNewEncounter] = useState(false);
  // La feuille d'issue du MD : clôture (⏹ Fin) ou correction depuis la pastille.
  const outcome = useOutcomeSheet();
  const closeOutcome = outcome.close; // identité stable : dépendance de backToList

  // Stage focus: which combatant the stage shows. Null = follow the turn.
  const [focusId, setFocusId] = useState<number | null>(null);
  const [rollingInit, setRollingInit] = useState(false);

  // Damage chip: the rolled damage waiting to be applied. Tapping a combatant
  // card while armed applies floor(value × half?0.5:1) and consumes the chip.
  const [damageChip, setDamageChip] = useState<{
    value: number;
    source: string;
    half: boolean;
  } | null>(null);
  const [applyMode, setApplyMode] = useState(false);

  // Stat block: docked side panel on desktop, bottom-sheet modal on mobile.
  const [statPanelSlug, setStatPanelSlug] = useState<string | null>(null);
  const [statModalSlug, setStatModalSlug] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Toasts for combat mutations (optimistic rollback, applied damage…)
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const pushToast = useCallback((message: string, kind: Toast['kind'] = 'success') => {
    const id = ++toastId.current;
    setToasts((ts) => [...ts, { id, message, kind }]);
    setTimeout(
      () => setToasts((ts) => ts.filter((t) => t.id !== id)),
      kind === 'error' ? 6000 : 2500,
    );
  }, []);

  const currentPartyId = Number(partyId);
  const isGM = party?.members.some((m) => m.userId === user?.id && m.role === 'gm') ?? false;

  // Override app Nav header: when inside an encounter, show its name + back to
  // list. Players also get a shortcut back to their own character sheet.
  const backToList = useCallback(() => {
    setFocusId(null);
    setStatPanelSlug(null);
    setStatModalSlug(null);
    closeOutcome();
    setActiveEncounter(null);
  }, [closeOutcome]);
  // "Ma fiche" targets the ACTIVE sheet: hidden (secret prep) characters are
  // skipped — the shortcut always returns to a character the table can see.
  const myCharacter = party?.characters.find((c) => c.ownerId === user?.id && !c.hidden) ?? null;
  const sheetAction = useMemo(
    () =>
      myCharacter && partyId
        ? {
            label: t('desc.ma.fiche'),
            short: <Glyph name="mage" />,
            to: `/party/${partyId}/character/${myCharacter.id}`,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dep narrowed to myCharacter?.id so the memoized action object keeps a stable identity across party refreshes; t rides along for language switches.
    [myCharacter?.id, partyId, t],
  );
  useHeaderOverride(
    activeEncounter ? activeEncounter.name : t('combat.combat'),
    activeEncounter ? backToList : null,
    sheetAction,
  );

  // Garde de course (pattern loadSeq de CombatWidget) : sur liaison latente,
  // une réponse GET retardée ne doit pas écraser un état plus récent — chaque
  // appel prend un jeton, seule la dernière réponse gagne.
  const loadSeq = useRef(0);
  const encounterSeq = useRef(0);

  const seqLoad = useCallback(
    async (silent: boolean, run: (seq: number) => Promise<void>) => {
      if (!partyId) return;
      const seq = ++loadSeq.current;
      if (!silent) setLoading(true);
      try {
        await run(seq);
        if (seq !== loadSeq.current) return;
        setError('');
      } catch (err: any) {
        if (seq !== loadSeq.current) return;
        setError(err.response?.data?.error || t('combat.erreur'));
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [partyId, t],
  );

  const load = useCallback(
    async (silent = false) =>
      seqLoad(silent, async (seq) => {
        const [partyRes, encRes] = await Promise.all([
          api.get(`/api/parties/${partyId}`),
          api.get(`/api/parties/${partyId}/encounters`),
        ]);
        if (seq !== loadSeq.current) return;
        setParty(partyRes.data);
        setEncounters(encRes.data.encounters || []);
      }),
    [partyId, seqLoad],
  );

  // Rencontres SEULES : un tour de combat, une initiative ou des PV ne
  // bougent NI le roster ni les membres — le détail de groupe (~150 Ko) ne
  // doit pas redescendre à CHAQUE combat:change du tracker.
  const loadEncounters = useCallback(
    async (silent = false) =>
      seqLoad(silent, async (seq) => {
        const encRes = await api.get(`/api/parties/${partyId}/encounters`);
        if (seq !== loadSeq.current) return;
        setEncounters(encRes.data.encounters || []);
      }),
    [partyId, seqLoad],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Real-time sync — combat:change is exempt from echo suppression on purpose
  // (one user can be GM in a tab and player in another), so own changes also
  // arrive here; a silent reload reconciles with what we already applied.
  // CHIRURGICAL (vocabulaire v2) : l'événement porte la RENCONTRE — en combat
  // parallèle, le détail de la rencontre ouverte ne se re-télécharge que si
  // c'est ELLE qui a bougé ; la liste se rafraîchit toujours (ajouts, fins de
  // combat, initiative), le détail de groupe jamais (il suit character:change
  // via le rechargement complet au pire). Miroirs sheet→tracker sans
  // rencontre : liste + détail ouvert (comportement d'avant).
  // Rattrapage de reconnexion : page à état local — rechargement complet
  // silencieux (roster + rencontres + détail ouvert via load).
  useResyncOnReconnect(() => {
    void load(true);
    if (activeEncounter) void loadEncounter(activeEncounter.id, true);
  });

  useSyncEvent(
    (event) => {
      if (event.partyId !== currentPartyId) return;
      if (event.type === 'combat:change') {
        loadEncounters(true);
        if (
          activeEncounter &&
          (event.encounterId === undefined || event.encounterId === activeEncounter.id)
        ) {
          loadEncounter(activeEncounter.id, true);
        }
        return;
      }
      // Roster vivant (liste « ajouter des PJ ») : fiches créées/supprimées,
      // membres — les autres actions n'écrivent rien de rendu par le tracker.
      if (
        event.type === 'party:change' &&
        (event.action === 'stats' ||
          event.action === 'join' ||
          event.action === 'remove' ||
          event.action === 'ban' ||
          event.action === 'unban')
      ) {
        load(true);
      }
    },
    [currentPartyId, activeEncounter?.id],
  );

  const loadEncounter = useCallback(
    async (id: number, silent = false) => {
      const seq = ++encounterSeq.current;
      try {
        const res = await api.get(`/api/encounters/${id}`);
        if (seq !== encounterSeq.current) return;
        setActiveEncounter(res.data.encounter);
      } catch {
        if (seq !== encounterSeq.current) return;
        // Silent refreshes keep the stale view; a failed explicit open must say so.
        if (!silent) setError(t('combat.impossible.de.charger.la.rencontre'));
      }
    },
    [t],
  );

  const selectEncounter = async (id: number) => {
    setFocusId(null);
    setDamageChip(null);
    setApplyMode(false);
    // A docked stat block belongs to its encounter — never carry it across.
    setStatPanelSlug(null);
    setStatModalSlug(null);
    await loadEncounter(id);
  };

  // Deep link: /combat?enc=ID opens the encounter directly
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || loading || encounters.length === 0) return;
    const encParam = searchParams.get('enc');
    if (encParam) {
      const id = Number(encParam);
      if (encounters.some((e) => e.id === id)) {
        deepLinked.current = true;
        selectEncounter(id);
        searchParams.delete('enc');
        setSearchParams(searchParams, { replace: true });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectEncounter is omitted on purpose — it is recreated every render and the deepLinked ref guards against double loads.
  }, [searchParams, setSearchParams, loading, encounters]);

  const createEncounter = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const res = await api.post(`/api/parties/${partyId}/encounters`, { name: trimmed });
      setShowNewEncounter(false);
      await load(true);
      await selectEncounter(res.data.encounter.id);
    } catch (err: any) {
      setError(err.response?.data?.error || t('combat.erreur'));
    }
  };

  // Renvoie false quand le serveur refuse : l'appelant garde alors sa feuille
  // ouverte (le toast, lui, parle déjà).
  const patchEncounter = async (patch: PatchEncounterPayload): Promise<boolean> => {
    if (!activeEncounter) return false;
    try {
      await api.patch(`/api/encounters/${activeEncounter.id}`, patch);
      // Response omits combatants — reload the full detail.
      await loadEncounter(activeEncounter.id, true);
      return true;
    } catch (err: any) {
      pushToast(err.response?.data?.error || t('combat.erreur'), 'error');
      return false;
    }
  };

  const nextTurn = async () => {
    if (!activeEncounter) return;
    try {
      // The server recomputes turn order, round and condition expiry — the
      // response skips combatants, so reload the full detail once.
      setFocusId(null);
      await api.post(`/api/encounters/${activeEncounter.id}/next-turn`);
      await loadEncounter(activeEncounter.id, true);
    } catch (err: any) {
      pushToast(err.response?.data?.error || t('combat.erreur'), 'error');
    }
  };

  // #169 — undo the LAST advance (single-step history server-side): restores
  // the pre-advance turn/round AND the conditions that advance expired or
  // decremented. PV/defeated/initiative stay as they are (table reality).
  const prevTurn = async () => {
    if (!activeEncounter) return;
    try {
      setFocusId(null);
      await api.post(`/api/encounters/${activeEncounter.id}/prev-turn`);
      pushToast(t('combat.retour.au.tour.precedent.conditions'), 'success');
      await loadEncounter(activeEncounter.id, true);
    } catch (err: any) {
      pushToast(err.response?.data?.error || t('combat.erreur'), 'error');
    }
  };

  // Player-side close: same advance as nextTurn, but the server allows it only
  // from the owner of a combatant holding the current turn.
  const [endingTurn, setEndingTurn] = useState(false);
  const endMyTurn = async () => {
    if (!activeEncounter || endingTurn) return;
    setEndingTurn(true);
    setFocusId(null);
    try {
      await api.post(`/api/encounters/${activeEncounter.id}/end-my-turn`);
      await loadEncounter(activeEncounter.id, true);
    } catch {
      // Most likely the MD advanced the same turn a beat earlier — resync
      // quietly so the stage shows whose turn it actually is.
      pushToast(t('combat.le.tour.a.deja.change'), 'error');
      await loadEncounter(activeEncounter.id, true);
    } finally {
      setEndingTurn(false);
    }
  };

  /** GM convenience in setup: roll every missing initiative (one per group). */
  const rollAllInitiatives = async () => {
    if (!activeEncounter) return;
    setRollingInit(true);
    try {
      const seenGroups = new Set<number>();
      for (const c of activeEncounter.combatants) {
        if (c.initiative !== null || c.defeated) continue;
        if (c.groupId !== null) {
          if (seenGroups.has(c.groupId)) continue;
          seenGroups.add(c.groupId);
        }
        await api.patch(`/api/encounters/${activeEncounter.id}/combatants/${c.id}/initiative`, {
          initiative: rollD20(c.initiativeBonus),
        });
      }
      await loadEncounter(activeEncounter.id, true);
    } catch (err: any) {
      pushToast(err.response?.data?.error || t('combat.erreur'), 'error');
    } finally {
      setRollingInit(false);
    }
  };

  const addMonster = async (
    slug: string,
    count: number,
    name: string,
    nameHidden: boolean,
    side: CombatantSide,
  ) => {
    if (!activeEncounter) return;
    try {
      await api.post(`/api/encounters/${activeEncounter.id}/combatants/monster`, {
        monsterSlug: slug,
        count,
        name,
        nameHidden,
        side,
      });
      await loadEncounter(activeEncounter.id);
    } catch (err: any) {
      setError(err.response?.data?.error || t('combat.erreur'));
    }
  };

  // Participant sans bloc de statistiques : nom, CA et PV posés à la main.
  // Renvoie le succès : le modal ne se referme (et n'efface la saisie) qu'à
  // la réussite, et l'échec se voit en toast — `setError` ne rend rien dans
  // une rencontre ouverte.
  const addNpc = async (values: AddNpcValues): Promise<boolean> => {
    if (!activeEncounter) return false;
    try {
      await api.post(`/api/encounters/${activeEncounter.id}/combatants/npc`, values);
      await loadEncounter(activeEncounter.id);
      return true;
    } catch (err: any) {
      pushToast(err.response?.data?.error || t('combat.erreur'), 'error');
      return false;
    }
  };

  const addPlayers = async (characterIds: number[]) => {
    if (!activeEncounter || characterIds.length === 0) return;
    try {
      await api.post(`/api/encounters/${activeEncounter.id}/combatants/player`, { characterIds });
      await loadEncounter(activeEncounter.id);
      setShowAddPlayer(false);
    } catch (err: any) {
      setError(err.response?.data?.error || t('combat.erreur'));
    }
  };

  const patchCombatant = async (id: number, patch: Partial<Combatant>) => {
    if (!activeEncounter) return;
    // Optimistic: apply locally now, reconcile with the server's combatant,
    // roll back visually if the patch fails.
    const snapshot = activeEncounter;
    setActiveEncounter({
      ...snapshot,
      combatants: snapshot.combatants.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
    try {
      const res = await api.patch(`/api/combatants/${id}`, patch);
      const updated: Combatant | undefined = res.data?.combatant;
      if (updated) {
        setActiveEncounter((enc) =>
          enc
            ? { ...enc, combatants: enc.combatants.map((c) => (c.id === id ? updated : c)) }
            : enc,
        );
      }
    } catch (err: any) {
      setActiveEncounter(snapshot);
      pushToast(err.response?.data?.error || t('combat.echec.de.la.mise.a.jour'), 'error');
    }
  };

  const setInitiative = async (id: number, initiative: number) => {
    if (!activeEncounter) return;
    try {
      await api.patch(`/api/encounters/${activeEncounter.id}/combatants/${id}/initiative`, {
        initiative,
      });
      await loadEncounter(activeEncounter.id);
    } catch (err: any) {
      setError(err.response?.data?.error || t('combat.erreur'));
    }
  };

  const deleteCombatant = async (id: number) => {
    try {
      await api.delete(`/api/combatants/${id}`);
      if (activeEncounter) {
        if (focusId === id) setFocusId(null);
        await loadEncounter(activeEncounter.id);
      }
    } catch (err: any) {
      setError(err.response?.data?.error || t('combat.erreur'));
    }
  };

  const deleteEncounter = async (id: number) => {
    try {
      await api.delete(`/api/encounters/${id}`);
      if (activeEncounter?.id === id) setActiveEncounter(null);
      await load(true);
    } catch (err: any) {
      pushToast(err.response?.data?.error || t('combat.erreur'), 'error');
    }
  };

  // ---------- Damage chip flow ----------

  /** A damage roll in a stat block (panel or modal) creates a fresh chip. */
  const handleDamageRolled = useCallback((total: number, source: string) => {
    setDamageChip({ value: total, source, half: false });
    setApplyMode(false);
  }, []);

  /** Tap the chip → arm; tap again → disarm. */
  const toggleChip = () => setApplyMode((a) => !a);

  const applyDamageTo = (combatantId: number) => {
    if (!damageChip || !activeEncounter) return;
    const target = activeEncounter.combatants.find((c) => c.id === combatantId);
    if (!target) return;
    const dealt = Math.floor(damageChip.value * (damageChip.half ? 0.5 : 1));
    const max = target.maxHitPoints ?? 0;
    const cur = target.hitPoints ?? 0;
    const newHp = Math.max(0, Math.min(max, cur - dealt));
    setDamageChip(null);
    setApplyMode(false);
    patchCombatant(combatantId, { hitPoints: newHp });
  };

  const cancelChip = useCallback(() => {
    setDamageChip(null);
    setApplyMode(false);
  }, []);

  // Escape cancels apply mode
  useEffect(() => {
    if (!applyMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelChip();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [applyMode, cancelChip]);

  /** Stat blocks dock on desktop, open as modal on mobile. */
  const openStatBlock = useCallback(
    (slug: string) => {
      if (isDesktop) setStatPanelSlug(slug);
      else setStatModalSlug(slug);
    },
    [isDesktop],
  );

  if (loading) return <SkeletonRegister label={t('combat.ouverture.du.registre')} />;
  if (error && !party) return <ErrorMsg message={error} />;
  if (!party) return <ErrorMsg message={t('combat.groupe.introuvable')} />;

  const availableChars = party.characters.filter(
    (c) => !c.hidden && !activeEncounter?.combatants.some((com) => com.characterId === c.id),
  );

  return (
    <div className={activeEncounter ? 'w-full' : 'mx-auto w-full max-w-3xl'}>
      {error && !activeEncounter && <ErrorMsg message={error} />}

      {!activeEncounter && (
        <EncounterRegister
          encounters={encounters}
          isGM={isGM}
          partyId={currentPartyId}
          onOpen={selectEncounter}
          onDelete={deleteEncounter}
          onCreate={createEncounter}
          onOpenModal={() => setShowNewEncounter(true)}
        />
      )}

      {activeEncounter && (
        <CombatTheatre
          encounter={activeEncounter}
          party={party}
          userId={user?.id ?? 0}
          isGM={isGM}
          focusId={focusId}
          onFocus={setFocusId}
          onPatch={patchCombatant}
          onDelete={deleteCombatant}
          onSetInitiative={setInitiative}
          onRollAll={rollAllInitiatives}
          rollingInit={rollingInit}
          onNextTurn={nextTurn}
          onPrevTurn={prevTurn}
          onEndMyTurn={endMyTurn}
          endMyTurnBusy={endingTurn}
          onEnd={() => outcome.open('end')}
          onEditOutcome={() => outcome.open('edit')}
          onAddMonster={() => setShowAddMonster(true)}
          onAddNpc={() => setShowAddNpc(true)}
          onAddPlayer={() => setShowAddPlayer(true)}
          canAddPlayer={availableChars.length > 0}
          statDock={
            statPanelSlug ? (
              <MonsterStatBlock
                open
                variant="panel"
                slug={statPanelSlug}
                onClose={() => setStatPanelSlug(null)}
                onDamageRolled={handleDamageRolled}
              />
            ) : (
              <div className="card p-6 text-center text-sm text-ink-400">
                {t('combat.bloc.de.stats')}
                <p className="mt-1 text-xs">{t('combat.touchez.sur.un.monstre.pour.l')}</p>
              </div>
            )
          }
          damageChip={damageChip}
          applyMode={applyMode}
          onToggleChip={toggleChip}
          onToggleHalf={() => setDamageChip((c) => (c ? { ...c, half: !c.half } : c))}
          onCancelChip={cancelChip}
          onApplyDamage={applyDamageTo}
          onOpenStatBlock={isGM ? openStatBlock : undefined}
        />
      )}

      {/* Mobile stat-block modal */}
      <MonsterStatBlock
        open={statModalSlug !== null}
        slug={statModalSlug}
        onClose={() => setStatModalSlug(null)}
        onDamageRolled={handleDamageRolled}
      />

      {/* New encounter modal (register head action) */}
      <Modal
        open={showNewEncounter}
        onClose={() => setShowNewEncounter(false)}
        title={t('combat.nouvelle.rencontre')}
      >
        <NewEncounterForm onCreate={createEncounter} />
      </Modal>

      {/* Issue du combat — la feuille du MD : clôture (⏹ Fin) ou correction (pastille) */}
      {outcome.sheet && activeEncounter && (
        <CombatOutcomeModal
          mode={outcome.sheet.mode}
          encounter={activeEncounter}
          busy={outcome.busy}
          onPick={(choice) => outcome.pick(choice, patchEncounter)}
          onClose={outcome.close}
        />
      )}

      {/* Add monster modal — scopé au groupe : SRD + monstres de la table */}
      <AddMonsterModal
        open={showAddMonster}
        onClose={() => setShowAddMonster(false)}
        onAdd={addMonster}
        partyId={partyId}
      />

      {/* Add player modal */}
      <AddPlayerModal
        open={showAddPlayer}
        onClose={() => setShowAddPlayer(false)}
        characters={availableChars}
        onAdd={addPlayers}
      />

      {/* Add NPC modal — participant sans bloc de stats */}
      <AddNpcModal open={showAddNpc} onClose={() => setShowAddNpc(false)} onAdd={addNpc} />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))}
      />
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════
// LE REGISTRE DES RENCONTRES vit dans pages/combat/EncounterRegister.tsx
// (ratchet R1 : extrait à l'identique, la page ne regrandit jamais).
// ══════════════════════════════════════════════════════════════════════════

// LE THÉÂTRE DU TOUR vit dans pages/combat/CombatTheatre.tsx — le rail
// (InitiativeRail.tsx), la scène (StagePanel.tsx), la puce de dégâts
// (DamageChipDock.tsx) et la feuille de dégâts (DamageSheet.tsx) — extraits
// à l'identique (ratchet R1 : la page ne regrandit jamais).
