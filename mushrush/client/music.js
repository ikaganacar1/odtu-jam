const music = new Audio('audio/mushroom-loop.mp3');
music.loop = true;
music.preload = 'auto';
const musicSlider = document.getElementById('musicVolume');
music.volume = Math.min(1, Math.max(0, Number(localStorage.getItem('mantar-music-volume') ?? 0.16) || 0));
if (musicSlider) {
  musicSlider.value = Math.round(music.volume * 100);
  musicSlider.addEventListener('input', () => {
    music.volume = Number(musicSlider.value) / 100;
    localStorage.setItem('mantar-music-volume', music.volume);
  });
}
function startMusic() {
  if (music.paused) music.play().catch(() => {});
}
startMusic();
document.addEventListener('pointerdown', startMusic, {capture:true, passive:true});
document.addEventListener('keydown', startMusic, {capture:true});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) startMusic();
});
