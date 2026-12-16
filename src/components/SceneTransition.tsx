export function SceneTransition({ active, label }: { active: boolean; label: string }) {
  return (
    <div className="scene-transition" data-active={active} role="status" aria-live="polite" aria-hidden={!active}>
      <span className="transition-light" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
