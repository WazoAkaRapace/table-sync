/**
 * In-process event bus for real-time sync.
 *
 * Mutation routes call emitChange() after a successful DB write.
 * The WebSocket server (ws.ts) listens to these events and pushes them
 * to all connected clients in the affected party.
 *
 * Since the app is single-process (one better-sqlite3 instance), an
 * in-process EventEmitter is sufficient — no Redis needed.
 */
import { EventEmitter } from 'node:events';
import type { ConcentrationCheck } from '@table-sync/shared';

export interface SyncEvent {
  type:
    | 'inventory:change'
    | 'character:change'
    | 'party:change'
    | 'combat:change'
    | 'campaign:change'
    | 'gma:change'
    | 'message:new';
  partyId: number;
  characterId?: number;
  toCharacterId?: number; // for transfers
  /**
   * Rencontré concerné — les combats PARALLÈLES ne doivent pas rafraîchir le
   * détail d'une autre rencontre. Absent (miroirs sheet→tracker) = changement
   * de combat à l'échelle du groupe, comportement d'avant.
   */
  encounterId?: number;
  action?:
    | 'add'
    | 'remove'
    | 'transfer'
    | 'adjust'
    | 'coins'
    | 'stats'
    // Données PRIVÉES de la fiche (notes/sorts/traits) : invisibles du roster
    // — les pages qui ne rendent que le résumé peuvent ignorer.
    | 'sheet'
    // Registre PNJ (distinction d'avec 'custom-item' : l'onglet Objets custom
    // du MD ne se recharge plus sur une écriture PNJ, et réciproquement)
    | 'npcs'
    | 'custom-item'
    // Monstres personnalisés — onglet « Monstres custom » du pupitre MD et
    // recherche bestiaire du traqueur (distinct de 'custom-item'/'npcs' :
    // chaque onglet ne se réveille que sur ses propres écritures)
    | 'custom-monster'
    // Sorts personnalisés — onglet « Sorts custom » du pupitre MD et grimoire
    // joueur (distinct de 'custom-monster'/'custom-item' : chaque onglet ne
    // se réveille que sur ses propres écritures)
    | 'custom-spell'
    // Imprégnations d'artificier — un objet de la fiche devient (ou cesse
    // d'être) sa version imprégnée : la fiche re-télécharge son inventaire
    | 'infuse'
    | 'release'
    | 'join'
    | 'remove'
    | 'ban'
    | 'unban'
    | 'disband'
    | 'initiative'
    | 'turn'
    | 'hp'
    | 'condition'
    | 'link'
    | 'unlink'
    | 'init'
    | 'sync'
    | 'rest'
    | 'new'
    | 'read'
    // PNJ repérés — a GMA entity was imported/linked/pulled/unlinked
    | 'entity'
    // Carnet du MD — 'clock' couvre jour/saison/météo (avance et correction)
    | 'clock'
    | 'note'
    | 'quest'
    | 'countdown'
    // Carnet du MD — édition directe d'un jour archivé (météo/note)
    | 'calendar'
    // Renommage du groupe (registre /parties)
    | 'rename'
    // CA de combatant resynchronisée depuis la fiche (character-spell-effects)
    | 'ac'
    // Webhooks de table — écriture sur la configuration du MD (routes/webhooks.ts)
    | 'webhooks'
    | 'delete';
  itemName?: string;
  actorUserId?: number;
  /** Membership action target (remove/ban/unban) — ws.ts delivers to them directly. */
  targetUserId?: number;
  /** message:new — the recipient of the secret correspondence update. Delivery
   *  is user-targeted and NEVER fans out to the party: even the event shape
   *  (which character got a message) is nobody else's business. */
  messageCharacterId?: number;
  /** message:new — did the sender write as the GM? Picks the client banner's target. */
  messageFromGM?: boolean;
  /** message:new — display names, so the receiving banner renders without a fetch. */
  messageCharacterName?: string;
  messageSenderName?: string;
  /** Concentration save required — pushed to the character's owner (damage taken while concentrating). */
  concentration?: ConcentrationCheck;
}

class SyncBus extends EventEmitter {
  emitChange(event: SyncEvent): void {
    this.emit('change', event);
  }
}

// Singleton — one bus per process
export const bus = new SyncBus();
bus.setMaxListeners(100); // one per connected WS client
