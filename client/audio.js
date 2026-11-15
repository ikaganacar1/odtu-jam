(function () {
  const files = {
    Al: 'mantar-al', Bırak: 'mantari-yere-birak', Koy: 'kendi-kasana-mantar-koy',
    Çal: 'rakip-kasadan-mantar-cal', lost: 'kendi-kasandan-mantar-calindi',
    tick: 'lobi-geri-sayim', click: 'menu-dugmesine-bas', ready: 'lobide-hazir-ol',
  };
  let context;
  const extra = {dash:'dash', spawn:'mantarspawn', hit:'punch', victory:'victory', walk:'walk'};
  let volume = Math.min(1, Math.max(0, Number(localStorage.getItem('mantar-effect-volume') ?? 0.60) || 0));
  const buffers = new Map();
  let walkSource, walkGain, walkWanted = false;
  const slider = document.getElementById('effectVolume');
  slider.value = Math.round(volume * 100);
  slider.addEventListener('input', () => {
    volume = Number(slider.value) / 100;
    localStorage.setItem('mantar-effect-volume', volume);
    if (walkGain) walkGain.gain.value = volume * 0.0000001;
  });
  function unlock() {
    try {
      context ||= new (window.AudioContext || window.webkitAudioContext)();
      context.resume().catch(() => {});
      for (const [name, file] of Object.entries({...files,...extra})) {
        if (buffers.has(name)) continue;
        buffers.set(name, fetch(name in extra ? 'assets/sounds/' + file + '.m4a' : 'audio/' + file + '.mp3')
          .then(response => response.arrayBuffer()).then(bytes => context.decodeAudioData(bytes))
          .catch(() => null));
      }
    } catch (_) { /* The match remains playable without audio. */ }
  }
  addEventListener('pointerdown', unlock, { once: true });
  addEventListener('keydown', unlock, { once: true });
  window.gameSound = {
    walking(active) {
      if (active === walkWanted) return;
      walkWanted = active;
      if (!active) {
        walkSource?.stop();
        walkSource = null;
        return;
      }
      buffers.get('walk')?.then(buffer => {
        if (!buffer || !walkWanted || walkSource || context?.state !== 'running') return;
        walkSource = context.createBufferSource();
        walkGain = context.createGain();
        walkGain.gain.value = volume * 0.0000001;
        walkSource.buffer = buffer;
        walkSource.loop = true;
        walkSource.connect(walkGain).connect(context.destination);
        walkSource.start();
      });
    },
    play(name, strength = 1) {
      if (!volume || context?.state !== 'running') return;
      buffers.get(name)?.then(buffer => {
        if (!buffer || !volume) return;
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = buffer;
        gain.gain.value = volume * strength;
        source.connect(gain).connect(context.destination);
        source.start();
      });
    },
    tones(notes) {
      if (!volume || context?.state !== 'running') return;
      notes.forEach((frequency, i) => {
        const start = context.currentTime + i * 0.12;
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.type = 'triangle';
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume * 0.18), start + 0.016);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
        tone.connect(gain).connect(context.destination);
        tone.start(start);
        tone.stop(start + 0.145);
      });
    },
  };
})();
