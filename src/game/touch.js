// One captured pointer for aiming, another for breath. Other buttons are edge-triggered.
export function bindTouch(canvas, controls, actions) {
  let aim = null, breath = null, x = 0, y = 0;
  const breathButton = controls.querySelector('[data-action="breath"]');
  const release = (id) => {
    if (id === null) return;
    if (aim === id) aim = null;
    if (breath === id) {
      breath = null;
      actions.breath(false);
    }
  };
  const reset = () => {
    const a = aim, b = breath;
    release(a);
    release(b);
    if (a !== null && canvas.hasPointerCapture(a)) canvas.releasePointerCapture(a);
    if (b !== null && breathButton.hasPointerCapture(b)) breathButton.releasePointerCapture(b);
  };
  canvas.addEventListener('pointerdown', (event) => {
    if (!actions.active() || aim !== null || event.button !== 0) return;
    event.preventDefault();
    aim = event.pointerId;
    x = event.clientX; y = event.clientY;
    canvas.setPointerCapture(aim);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (aim !== event.pointerId || !actions.active()) return;
    actions.look(event.clientX - x, event.clientY - y);
    x = event.clientX; y = event.clientY;
  });
  for (const owner of [canvas, breathButton]) {
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      owner.addEventListener(type, (event) => release(event.pointerId));
    }
  }
  for (const button of controls.querySelectorAll('button[data-action]')) {
    const action = button.dataset.action;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !actions.enabled(action)) return;
      event.preventDefault();
      if (action !== 'breath') actions[action]();
      else if (breath === null) {
        breath = event.pointerId;
        button.setPointerCapture(breath);
        actions.breath(true);
      }
    });
    if (action !== 'breath') button.addEventListener('click', (event) => {
      if (event.detail === 0 && actions.enabled(action)) actions[action]();
    });
  }
  return { reset };
}
