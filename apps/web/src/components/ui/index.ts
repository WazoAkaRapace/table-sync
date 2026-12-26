// Barrel du kit — `components/ui` reste LE point d'import unique (64 sites).
// Les modules portent le code par famille : overlay (Modal/BottomSheet),
// display (surfaces de lecture), controls (entrées et boutons), feedback
// (états + toasts), skeletons (fantômes de chargement). Toute nouvelle
// primitive générique entre ici et dans ARCHITECTURE.md.
export { CategoryBadge, RarityBadge, WeightBadge } from '../ui-parts';
export {
  RegisterHead,
  Panel,
  StatTile,
  HpBar,
  Chip,
  CostBadge,
  EncumbranceBar,
  AuthCard,
  AccentLink,
} from './display';
export { StepButton, VitalButton, Fab, NumberField, TabButton, ConfirmButton } from './controls';
export { LoadingSpinner, ErrorMsg, EmptyState, ToastStack } from './feedback';
export type { Toast } from './feedback';
export {
  SkeletonBlock,
  SkeletonRegion,
  SkeletonCard,
  SkeletonRow,
  SkeletonRegister,
} from './skeletons';
export { Modal, BottomSheet } from './overlay';
export { FloatingBanner } from './banner';
export { useBodyScrollLock } from './useBodyScrollLock';
