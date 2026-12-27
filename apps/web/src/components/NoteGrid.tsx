import type { CharacterNote } from '@table-sync/shared';
import { Glyph } from './Glyph';
import { EmptyState } from './ui';
import { SortableGrid } from './SortableGrid';
import { NoteCard } from './NoteCard';

/** La forme minimale d'une note dans la grille — celle de NoteCard ; chaque
 *  page passe son type complet (CharacterNote, DmNote), la grille reste
 *  générique sur le reste. */
type GridNote = Pick<CharacterNote, 'id' | 'title' | 'content' | 'updatedAt'>;

/** La grille de notes partagée — le bloc exact rendu par l'onglet Notes de la
 *  fiche ET le Carnet du MD : vide → EmptyState, sinon SortableGrid de
 *  NoteCards. Le réordonnancement, l'édition et la suppression restent portés
 *  par l'appelant (API propre à chaque page) ; `showHandle` suit l'état local
 *  (recherche active du Carnet → poignées masquées). */
export function NoteGrid<N extends GridNote>({
  notes,
  onReorder,
  onEdit,
  onRemove,
  emptyTitle,
  emptyHint,
  showHandle = true,
}: {
  notes: N[];
  onReorder: (nextIds: number[]) => void;
  onEdit: (note: N) => void;
  onRemove: (id: number) => void;
  emptyTitle: string;
  emptyHint: string;
  showHandle?: boolean;
}) {
  if (notes.length === 0) {
    return (
      <div className="card p-8">
        <EmptyState icon={<Glyph name="note" />} title={emptyTitle} hint={emptyHint} />
      </div>
    );
  }
  return (
    <SortableGrid
      ids={notes.map((n) => n.id)}
      onReorder={onReorder}
      labelOf={(id) => notes.find((n) => n.id === id)?.title ?? ''}
      className="grid gap-3 sm:grid-cols-2"
    >
      {notes.map((note) => (
        <NoteCard
          key={note.id}
          note={note}
          showHandle={showHandle}
          onEdit={() => onEdit(note)}
          onRemove={() => onRemove(note.id)}
        />
      ))}
    </SortableGrid>
  );
}
