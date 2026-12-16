/** 将入场、转场和控件已消费的按键留给它们，避免背景散开或视角重置。 */
export function canUseSceneShortcuts(event: KeyboardEvent, root: HTMLElement | null) {
  if (!root || event.defaultPrevented || root.dataset.arrival !== 'open' ||
      root.dataset.preparationPending === 'true' ||
      root.querySelector('.cabin-entry-message')) return false;
  return !(event.target instanceof Element && event.target.closest(
    'button, input, textarea, select, a[href], [role="textbox"], [contenteditable]:not([contenteditable="false"])',
  ));
}
