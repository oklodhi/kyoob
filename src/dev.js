// Kyoob developer tools. Only in the developer build. It uses its own save keys.
import { RARE_EVENTS } from './content.js';

const K = () => window.__kyoob;
const panel = document.createElement('div');
panel.id = 'devPanel';
panel.style.cssText = 'position:fixed;right:8px;top:120px;z-index:50;display:flex;flex-direction:column;gap:4px;max-height:70vh;overflow:auto;font:12px system-ui;';
const btn = (label, fn) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.style.cssText = 'padding:6px 10px;border-radius:10px;background:rgba(20,10,40,.75);color:#fff;border:0;text-align:left;';
  b.onclick = () => { fn(); K().drain(); };
  panel.appendChild(b);
};
const toggle = document.createElement('button');
toggle.textContent = 'DEV';
toggle.style.cssText = 'position:fixed;right:8px;top:80px;z-index:51;padding:6px 10px;border-radius:10px;background:#ff4a8a;color:#fff;border:0;font:700 12px system-ui;';
toggle.onclick = () => { panel.hidden = !panel.hidden; };
panel.hidden = true;
document.body.append(toggle, panel);

btn('Dig to 89%', () => K().S.devDigTo(K().state, 0.89));
btn('Dig to 90%', () => K().S.devDigTo(K().state, 0.9));
btn('+1M shards', () => { K().state.persist.shards += 1e6; });
btn('+1000 gems', () => K().S.addGems(K().state, 1000));
btn('Next world', () => { const s = K().state; if (!s.level.endOffered) K().S.devDigTo(s, 0.9); K().S.nextWorld(s); });
btn('Jump +5 worlds', () => { const s = K().state; for (let i = 0; i < 5; i++) { K().S.devDigTo(s, 0.9); K().S.nextWorld(s); } });
for (const ev of RARE_EVENTS) btn(`Event: ${ev.name}`, () => { const s = K().state; s.level.eventsDone[ev.id] = false; K().S.fireEvent(s, ev); });
btn('Guarded chest', () => { const s = K().state; const c = s._w.chests.find((x) => !x.opened); if (c) { c.scenario = 'guarded'; K().S.devBreak(s, c.cell); } });
btn('Potion chest', () => { const s = K().state; const c = s._w.chests.find((x) => !x.opened); if (c) { c.scenario = 'potion'; K().S.devBreak(s, c.cell); } });
btn('Discover all', () => { const s = K().state; for (let i = 0; i < 42; i++) K().S.discover(s, i, i % 6); });
btn('Day / night', () => { const st = K().state.meta.settings; st.sky = st.sky === 'night' ? 'day' : 'night'; K().ui.h.setting('sky', st.sky); });
btn('Weather: next', () => { const kinds = ['clear', 'rain', 'snow', 'petals', 'fireflies', 'embers', 'ash', 'motes', 'starfall', 'bubbles', 'dust']; const r = K().renderer; r.setWeather(kinds[(kinds.indexOf(r.weather) + 1) % kinds.length]); });
// W3: a lightning strike now on the face that faces the camera (the sim's own strike path).
btn('Lightning', () => {
  const R = K().renderer, cam = R.camera.position.clone().normalize(), n = cam.clone();
  let f = 0, best = -2;
  for (let k = 0; k < 6; k++) { n.set(0, 0, 0).setComponent(k >> 1, k & 1 ? 1 : -1).applyQuaternion(R.planet.quaternion); const d = n.dot(cam); if (d > best) { best = d; f = k; } }
  K().S.devStrike(K().state, f, Math.random() - 0.5, Math.random() - 0.5);
});
btn('Ambient now', () => K().setAmbient(true));
btn('FPS overlay', () => { K().fpsOn = !K().fpsOn; K().showFps(K().fpsOn); });
btn('Reset dev save', () => { for (const k of Object.keys(localStorage)) if (k.startsWith('kyoob.dev.')) localStorage.removeItem(k); location.reload(); });
