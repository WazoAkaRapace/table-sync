/*
 * Carnet du MD — logique pure de la page (déplacement verbatim depuis
 * DmNotebookPage.tsx) : onglets, types partagés (props des onglets), ordre
 * de lecture du registre des quêtes et pastilles d'état. Aucun JSX, aucune
 * dépendance réseau — partagé par la page et DmNotebookPage-calendar-quests.tsx.
 */

import type { CampaignPayload, DmQuestStatus } from '@table-sync/shared';

export type NotebookTab = 'notes' | 'quests' | 'calendar' | 'npcs';

export const TABS: NotebookTab[] = ['notes', 'quests', 'calendar', 'npcs'];

export type SetCampaign = (
  updater: (prev: CampaignPayload | null) => CampaignPayload | null,
) => void;

/** Ordre de lecture du registre des quêtes : en cours, préparation, puis le
 *  registre compact (terminées et échouées coulent ensemble). */
export function questTier(status: DmQuestStatus): number {
  if (status === 'active') return 0;
  if (status === 'preparation') return 1;
  return 2;
}

/** Pastilles d'état de quête — points CSS (rouge sang / clair / encré). */
export const QUEST_STATUS_DOT: Record<DmQuestStatus, string> = {
  active: 'bg-blood-600',
  preparation: 'bg-parchment-300 ring-1 ring-ink-400',
  done: 'bg-ink-500',
  failed: 'bg-ink-700',
};

export interface TabProps {
  campaign: CampaignPayload;
  partyId: string;
  reload: (silent?: boolean) => Promise<void>;
  onError: (msg: string) => void;
  setCampaign: SetCampaign;
}
