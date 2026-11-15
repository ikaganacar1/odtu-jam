import * as T from './vendor/three.module.js';
import {characterModel} from './character-kenney.js?v=18';

async function renderPortraits() {
  const cards = [...document.querySelectorAll('#characterPicker [data-character]')];
  if (!cards.length) return;
  const hero = document.getElementById("lobbyHero");
  const refreshHero = () => {
    const chosen = cards.find(card => card.getAttribute("aria-pressed") === "true") ?? cards[0];
    const portrait = chosen.querySelector("img").src;
    if (hero && hero.src !== portrait) hero.src = portrait;
  };
  const observer = new MutationObserver(refreshHero);
  for (const card of cards) observer.observe(card,{attributes:true,attributeFilter:["aria-pressed"]});
  refreshHero();
  const renderer = new T.WebGLRenderer({alpha:true, antialias:true});
  try {
    renderer.setSize(320, 376);
    const scene = new T.Scene();
    const camera = new T.OrthographicCamera(-1.57, 1.57, 1.84, -1.84, 0.1, 30);
    camera.position.set(0, 1.47, 8);
    scene.add(new T.HemisphereLight(0xffffff, 0xaaa397, 2.35));
    const key = new T.DirectionalLight(0xfff2dc, 1.45);
    key.position.set(-3, 5, 5);
    scene.add(key);
    const paint = color => new T.MeshStandardMaterial({color, roughness:0.88});
    for (const card of cards) {
      const group = await Promise.race([
        new Promise(resolve => {
          const model = characterModel(Number(card.dataset.character),paint,() => resolve(model));
        }),
        new Promise(resolve => setTimeout(() => resolve(null),4000)),
      ]);
      if (!group) continue;
      group.rotation.y = Math.PI;
      scene.add(group);
      renderer.render(scene,camera);
      card.querySelector('img').src = renderer.domElement.toDataURL('image/png');
      refreshHero();
      scene.remove(group);
    }
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
renderPortraits().catch(() => {});
