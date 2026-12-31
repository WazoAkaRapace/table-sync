import type { PartyDetail } from '@table-sync/shared';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../auth';
import { GmaAssistantTab } from '../components/GmaAssistantTab';

import { ErrorMsg, SkeletonCard, SkeletonRegion, TabButton } from '../components/ui';
import { useResyncOnReconnect, useSyncEvent } from '../sync';

import { type Transaction } from './GmDashboardPage-lib';
import { CharactersTab } from './gm/CharactersTab';
import { MembersTab } from './gm/MembersTab';
import { DisbandPartySection, RenamePartySection } from './gm/PartySettingsSections';
import { TransactionsTab } from './gm/TransactionsTab';
import { WebhooksSection } from './gm/WebhooksSection';

type GmTab =
  | 'characters'
  | 'transactions'
  | 'custom'
  | 'customSpells'
  | 'customMonsters'
  | 'members'
  | 'assistant'
  | 'settings';

/**
 * Les onglets nommés dans l'URL (`/party/:id/gm?tab=settings`) — un lien profond
 * ne peut ouvrir qu'un onglet connu. Slugs en anglais, comme les ids d'onglets
 * du carnet : le ratchet i18n compte tout mot français écrit en dur.
 */
const TAB_BY_SLUG: Record<string, GmTab> = {
  characters: 'characters',
  journal: 'transactions',
  items: 'custom',
  spells: 'customSpells',
  monsters: 'customMonsters',
  members: 'members',
  assistant: 'assistant',
  settings: 'settings',
};

/** Le slug à écrire dans l'URL pour un onglet (la table inverse : huit slugs, huit onglets). */
const SLUG_BY_TAB = Object.fromEntries(
  Object.entries(TAB_BY_SLUG).map(([slug, tab]) => [tab, slug]),
) as Record<GmTab, string>;

export default function GmDashboardPage() {
  const { t } = useTranslation();
  const { partyId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [party, setParty] = useState<PartyDetail | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // L'onglet vit dans l'URL et en dérive : un lien profond (`?tab=settings`,
  // l'ancienne page Webhooks) l'ouvre, et chaque clic y écrit — un rechargement
  // ou une adresse partagée rouvre l'onglet AFFICHÉ, pas celui de l'arrivée.
  const tabSlug = searchParams.get('tab');
  // hasOwn, pas la vérité de la valeur : `?tab=constructor` ne doit rien ouvrir.
  const tab: GmTab =
    tabSlug && Object.prototype.hasOwnProperty.call(TAB_BY_SLUG, tabSlug)
      ? TAB_BY_SLUG[tabSlug]
      : 'characters';
  const selectTab = (next: GmTab) => {
    // `replace` : un onglet n'ajoute pas d'entrée d'historique, comme avant.
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        params.set('tab', SLUG_BY_TAB[next]);
        return params;
      },
      { replace: true },
    );
  };

  const load = useCallback(
    async (silent = false) => {
      if (!partyId) return;
      if (!silent) setLoading(true);
      try {
        const [partyRes, txRes] = await Promise.all([
          api.get(`/api/parties/${partyId}`),
          api.get(`/api/parties/${partyId}/transactions`),
        ]);
        setParty(partyRes.data);
        setTransactions(txRes.data.transactions);
        // Un chargement réussi efface l'erreur du précédent : sans cela
        // « Réessayer » retrouvait l'écran d'erreur.
        setError('');
      } catch (err: any) {
        // Un rafraîchissement SILENCIEUX garde ce que la page montre déjà :
        // une liaison qui trébuche pendant qu'un MD tient la clef d'un webhook
        // (affichée une seule fois) ou une saisie ouverte ne doit pas démonter
        // la section. Seul un chargement demandé dit son erreur.
        if (!silent) setError(err.response?.data?.error || t('md.erreur'));
      } finally {
        setLoading(false);
      }
    },
    [partyId, t],
  );

  // Journal SEUL : les écritures d'inventaire (ajustement, don, bourse)
  // écrivent des transactions mais ne bougent NI le roster NI les réglages —
  // ne re-téléchargeons pas le détail de groupe (~150 Ko) pour ça.
  const loadTransactions = useCallback(async () => {
    if (!partyId) return;
    try {
      const txRes = await api.get(`/api/parties/${partyId}/transactions`);
      setTransactions(txRes.data.transactions);
    } catch {
      /* silencieux — le journal garde ses données */
    }
  }, [partyId]);

  useEffect(() => {
    load();
  }, [load]);

  // Real-time sync — CHIRURGICAL (vocabulaire v2) : ce dashboard ne vit que
  // de personnages/inventaire/journal. character:change 'sheet' (notes/sorts/
  // traits, privés) ne touche ni le roster ni le journal → ignoré ; les
  // écritures d'inventaire ne rafraîchissent que le JOURNAL ; 'coins' écrit
  // des transactions sans bouger le résumé. Sur character:change ciblé, seule
  // la fiche du personnage changé est aussi rafraîchie (bump → CharactersTab).
  const currentPartyId = Number(partyId);
  // Rattrapage de reconnexion : page à état local, les événements du trou ne
  // seront jamais rejoués — rechargement silencieux de ce que la page rend.
  useResyncOnReconnect(() => void load(true));
  const [syncedCharacter, setSyncedCharacter] = useState<{ id: number; n: number } | null>(null);
  useSyncEvent(
    (event) => {
      if (event.partyId !== currentPartyId) return;
      if (
        event.type === 'character:change' &&
        event.characterId != null &&
        !event.action?.includes('delete')
      ) {
        if (event.action === 'sheet') return; // données privées de fiche
        if (event.action === 'coins') {
          loadTransactions();
          return;
        }
        load(true); // silent — roster stats (HP, niveaux, repos)
        setSyncedCharacter({ id: event.characterId, n: (syncedCharacter?.n ?? 0) + 1 });
        return;
      }
      if (event.type === 'party:change') {
        // Seuls les événements qui bougent le ROSTER ou les RÉGLAGES : les
        // actions 'custom-item'/'npcs' n'écrivent ni transactions ni membres
        // (l'onglet Objets custom a son propre écouteur sur 'custom-item').
        if (
          event.action === 'stats' ||
          event.action === 'join' ||
          event.action === 'remove' ||
          event.action === 'ban' ||
          event.action === 'unban'
        ) {
          load(true);
        }
        return;
      }
      if (event.type === 'inventory:change') {
        // Chaque geste d'inventaire écrit au journal ET peut bouger la CA /
        // le poids d'une carte (équipement, ration) — la vue d'ensemble est
        // ETaguée, la re-validation inchangée repart en 304.
        loadTransactions();
        if (event.characterId != null) {
          setSyncedCharacter({ id: event.characterId, n: (syncedCharacter?.n ?? 0) + 1 });
        }
      }
    },
    [currentPartyId, syncedCharacter],
  );

  if (loading)
    return (
      // Fantôme de l'onglet Personnages (défaut) : la grille de cartes.
      <SkeletonRegion
        label={t('md.chargement')}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        {[0, 1, 2].map((n) => (
          <SkeletonCard key={n} lines={3} />
        ))}
      </SkeletonRegion>
    );
  if (error) return <ErrorMsg message={error} onRetry={() => void load()} />;
  if (!party) return <ErrorMsg message={t('md.groupe.introuvable')} />;

  // Zone de danger — tab Réglages visible au MD seulement (l'API vérifie aussi)
  const isGm = party.members.some((m) => m.userId === user?.id && m.role === 'gm');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <span className="text-sm text-ink-400">{party.party.name}</span>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 overflow-x-auto no-scrollbar border-b border-parchment-200">
        <TabButton active={tab === 'characters'} onClick={() => selectTab('characters')}>
          {t('md.personnages.n', { count: party.characters.length })}
        </TabButton>
        <TabButton active={tab === 'transactions'} onClick={() => selectTab('transactions')}>
          {t('md.journal.n', { count: transactions.length })}
        </TabButton>
        <TabButton active={tab === 'custom'} onClick={() => selectTab('custom')}>
          {t('md.objets.custom')}
        </TabButton>
        <TabButton active={tab === 'customSpells'} onClick={() => selectTab('customSpells')}>
          {t('md.sorts.custom')}
        </TabButton>
        <TabButton active={tab === 'customMonsters'} onClick={() => selectTab('customMonsters')}>
          {t('md.monstres.custom')}
        </TabButton>
        <TabButton active={tab === 'members'} onClick={() => selectTab('members')}>
          {t('md.joueurs.n', { count: party.members.length })}
        </TabButton>
        <TabButton active={tab === 'assistant'} onClick={() => selectTab('assistant')}>
          GM Assistant
        </TabButton>
        {isGm && (
          <TabButton active={tab === 'settings'} onClick={() => selectTab('settings')}>
            {t('md.reglages')}
          </TabButton>
        )}
      </div>

      {tab === 'characters' && (
        <CharactersTab
          characters={party.characters}
          partyId={partyId!}
          onReload={load}
          syncedCharacter={tab === 'characters' ? syncedCharacter : null}
        />
      )}

      {tab === 'transactions' && <TransactionsTab transactions={transactions} />}

      {tab === 'custom' && <CustomItemsTab partyId={partyId!} party={party} />}

      {tab === 'customSpells' && <CustomSpellsTab partyId={partyId!} />}

      {tab === 'customMonsters' && <CustomMonstersTab partyId={partyId!} />}

      {tab === 'members' && (
        <MembersTab
          members={party.members}
          banned={party.banned}
          characters={party.characters}
          partyId={partyId!}
          onReload={load}
        />
      )}

      {tab === 'assistant' && (
        <GmaAssistantTab
          partyId={partyId!}
          partyName={party.party.name}
          characters={party.characters}
        />
      )}

      {tab === 'settings' && isGm && (
        <>
          <RenamePartySection
            key={party.party.id + ':' + party.party.name}
            partyId={partyId!}
            name={party.party.name}
            onRenamed={() => load(true)}
          />
          {/* Les effets de la table se règlent ICI, avant la porte qui ne se rouvre pas. */}
          <WebhooksSection partyId={partyId!} />
          <DisbandPartySection
            partyId={partyId!}
            name={party.party.name}
            onDone={() => navigate('/parties')}
          />
        </>
      )}
    </div>
  );
}

import { CustomItemsTab } from './gm/CustomItemsTab';
import { CustomMonstersTab } from './gm/CustomMonstersTab';
import { CustomSpellsTab } from './gm/CustomSpellsTab';
