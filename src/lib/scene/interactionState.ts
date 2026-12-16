export interface SceneInteractionState {
  phase: 'idle' | 'hover' | 'approaching' | 'ready' | 'blocked';
  name: string;
  actionLabel: string;
}
export const IDLE_INTERACTION: SceneInteractionState = {
  phase: 'idle', name: '', actionLabel: '',
};
