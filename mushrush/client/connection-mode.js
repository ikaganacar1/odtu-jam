const controls = [...document.querySelectorAll('[data-connection]')];
const hint = document.getElementById('connectionHint');
const supplied = new URLSearchParams(location.hash.slice(1)).get('lan-host');
if (supplied) {
  sessionStorage.setItem('mushrush-lan-host',supplied);
  history.replaceState(null,'',location.pathname+location.search);
}
const lanAddress = sessionStorage.getItem('mushrush-lan-host');
let lanTimeout;
function requestLan() {
  if (lanAddress) {
    network.emit('lan:handoff',{address:lanAddress});
    return;
  }
  clearTimeout(lanTimeout);
  hint.textContent = 'Lobide LAN sunucusu aranıyor…';
  network.emit('lan:request');
  lanTimeout = setTimeout(() => {
    hint.textContent = 'LAN sunucusu hazır değil. Aynı ağdaki bir cihazda LAN başlatıcısını aç.';
  },2600);
}
network.on('lan:request', () => {
  if (lanAddress) network.emit('lan:handoff',{address:lanAddress});
});
for (const button of controls) {
  button.disabled = true;
  button.addEventListener('click', () => {
    if (button.dataset.connection === 'lan' && window.lobbyConnection?.network === 'online') {
      requestLan();
      return;
    }
    network.emit('connection-mode:set',{mode:button.dataset.connection});
  });
}
window.applyConnectionMode = data => {
  if (!data) return;
  for (const button of controls) {
    const mode = button.dataset.connection;
    button.disabled = data.network === 'lan' && mode === 'online';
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

network.on('lan:error', () => { hint.textContent = 'Geçerli bir yerel MushRush adresi gir. LAN portu 3012 olmalı.'; });
network.on('lan:handoff', ({url}) => {
  clearTimeout(lanTimeout);
  window.location.assign(url);
});
