const controls = [...document.querySelectorAll('[data-connection]')];
const hint = document.getElementById('connectionHint');
for (const button of controls) {
  button.disabled = true;
  button.addEventListener('click', () => network.emit('connection-mode:set', {mode:button.dataset.connection}));
}
window.applyConnectionMode = data => {
  if (!data) return;
  for (const button of controls) {
    const mode = button.dataset.connection;
    button.disabled = data.network !== 'preview' && mode !== data.network;
    button.setAttribute('aria-pressed', String(mode === data.connectionMode));
  }
  if (data.connectionMode === 'online') {
    hint.textContent = data.network === 'preview'
      ? 'Online önizleme · Dışarıdan erişim için halka açık sunucu gerekli.'
      : 'Arkadaşların bu sunucunun bağlantısıyla katılabilir.';
  } else {
    hint.textContent = 'Aynı Wi-Fi’daki arkadaşlarına davet bağlantısını gönder.';
  }
};
window.applyConnectionMode(window.lobbyConnection);
