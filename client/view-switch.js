const buttons = [...document.querySelectorAll('#viewSwitch button')];
const keys = ['projectArena','arenaCameraYaw','rotateArenaCamera','renderArena'];
const arena = Object.fromEntries(keys.map(key => [key,window[key]]));

window.applyLobbyView = view => {
  const selected = view === '2d' ? '2d' : '3d';
  const active = selected === '3d' && Boolean(arena.renderArena);
  for (const key of keys) window[key] = active ? arena[key] : undefined;
  if (!active) document.getElementById('world').style.visibility = 'hidden';
  for (const button of buttons) button.setAttribute('aria-pressed',String(button.dataset.view === selected));
};
for (const button of buttons) {
  button.disabled = button.dataset.view === '3d' && !arena.renderArena;
  button.addEventListener('click', () => network.emit('view:set',{view:button.dataset.view}));
}
window.applyLobbyView(window.lobbyView);
