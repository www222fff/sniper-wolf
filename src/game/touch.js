// Each held control owns its pointer, so moving, aiming and firing stay independent.
export function bindTouch(canvas, controls, actions) {
  const held = new Map();
  const stick = controls.querySelector('.stick'), knob = stick.firstElementChild;
  const scope = controls.querySelector('[data-action="scope"]');
  const breathButton = controls.querySelector('[data-action="breath"]');
  const fireButton = controls.querySelector('[data-action="fire"]');
  let aim = null;
  function release(id) {
    const state = held.get(id);
    if (!state) return;
    held.delete(id);
    if (aim === id) aim = null;
    if (state.role === 'move') {
      knob.style.transform = '';
      actions.move(0, 0);
    }
    if (state.role === 'scope' || state.role === 'breath') actions[state.role](false);
    if (state.owner.hasPointerCapture(id)) state.owner.releasePointerCapture(id);
  }
  function moveStick(state, event) {
    const dx = (event.clientX - state.cx) / state.radius, dy = (event.clientY - state.cy) / state.radius;
    const length = Math.hypot(dx, dy), scale = 1 / Math.max(1, length);
    const amount = length > 0.06 ? Math.min(1, (length - 0.06) / 0.94) / length : 0;
    knob.style.transform = `translate(${dx * scale * state.radius}px, ${dy * scale * state.radius}px)`;
    actions.move(dx * amount, -dy * amount);
  }
  function capture(owner, role, event) {
    if (event.button !== 0 || !actions.active() || held.has(event.pointerId)) return;
    for (const state of held.values()) if (state.role === role) return;
    event.preventDefault();
    const state = { owner, role, x: event.clientX, y: event.clientY };
    held.set(event.pointerId, state);
    owner.setPointerCapture(event.pointerId);
    if (role === 'look') aim = event.pointerId;
    if (role === 'move') {
      const { x, y, width, height } = owner.getBoundingClientRect();
      Object.assign(state, { cx: x + width / 2, cy: y + height / 2, radius: width * 0.32 });
      moveStick(state, event);
    }
    if (role === 'scope') {
      state.scope = scope.getBoundingClientRect();
      state.fire = fireButton.getBoundingClientRect();
      actions.scope(true);
    }
    if (role === 'breath') actions.breath(true);
  }
  function move(event) {
    const state = held.get(event.pointerId);
    if (!state || !actions.active()) return;
    if (state.role === 'move') { moveStick(state, event); return; }
    const x = event.clientX, y = event.clientY, dx = x - state.x, dy = y - state.y;
    state.x = x; state.y = y;
    if (state.role === 'scope') {
      // Sliding across the button row fires without swinging the camera. Drag above the row to aim.
      const { scope: s, fire: f } = state;
      const inRow = x >= s.left && x <= f.right && y >= Math.min(s.top, f.top) && y <= Math.max(s.bottom, f.bottom);
      const over = inRow && document.elementFromPoint(x, y) === fireButton;
      if (over && !state.overFire) actions.fire();
      state.overFire = over;
      if (!inRow && aim === null) actions.look(dx, dy);
    } else if (aim === event.pointerId) actions.look(dx, dy);
  }
  for (const [owner, role] of [[canvas, 'look'], [stick, 'move'], [scope, 'scope'], [breathButton, 'breath']]) {
    owner.addEventListener('pointerdown', (event) => capture(owner, role, event));
    owner.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      owner.addEventListener(type, (event) => release(event.pointerId));
    }
    owner.addEventListener('contextmenu', (event) => event.preventDefault());
  }
  for (const button of controls.querySelectorAll('button[data-action]')) {
    const action = button.dataset.action;
    if (action === 'scope' || action === 'breath') continue;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !actions.enabled(action)) return;
      event.preventDefault();
      actions[action]();
    });
    button.addEventListener('click', (event) => {
      if (event.detail === 0 && actions.enabled(action)) actions[action]();
    });
  }
  return { reset() { for (const id of held.keys()) release(id); } };
}
