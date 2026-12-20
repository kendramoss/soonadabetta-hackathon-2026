// The 3D injection moulding machine for the opening and closing shots (#268).
// Built from rounded parts with seams, vents, labels, hoses and a guard window, so it reads as a real
// machine rather than blocks. build() returns the parts main.js animates: the heater bands, the stack light.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';

const phys = (c, r = .45, m = .2, cc = .6) => new THREE.MeshPhysicalMaterial({ color: c, roughness: r, metalness: m, clearcoat: cc, clearcoatRoughness: .35 });
const std = (c, r = .5, m = .5) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });

/** Small canvas texture, drawn once. */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function floor(S) {
  // Sealed concrete: soft blotches and fine grain, with painted walkway lines in front of the machine.
  const tex = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#2a3038'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { const x = Math.random() * w, y = Math.random() * h, r = 20 + Math.random() * 90; const q = g.createRadialGradient(x, y, 0, x, y, r); const a = Math.random() * .05; q.addColorStop(0, Math.random() < .5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a * .6})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
    const d = g.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - .5) * 14; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } g.putImageData(d, 0, 0);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; for (let i = 0; i <= w; i += 256) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(12, 12);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ map: tex, roughness: .78, metalness: .05 }));
  f.rotation.x = -Math.PI / 2; f.receiveShadow = true; S.add(f);
  const paint = new THREE.MeshStandardMaterial({ color: '#d9a917', roughness: .6, metalness: 0 });
  for (const z of [1.75, 3.9]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(40, .09), paint); l.rotation.x = -Math.PI / 2; l.position.set(0, .003, z); l.receiveShadow = true; S.add(l); }
  // Hatched keep-clear box under the control panel.
  const hatch = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#d9a917'; g.fillRect(0, 0, w, h); g.fillStyle = '#16191e'; for (let x = -h; x < w; x += 36) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 18, h); g.lineTo(x + 18 + h, 0); g.lineTo(x + h, 0); g.fill(); } });
  const hb = new THREE.Mesh(new THREE.PlaneGeometry(1.4, .5), new THREE.MeshStandardMaterial({ map: hatch, roughness: .6, transparent: true, opacity: .8 }));
  hb.rotation.x = -Math.PI / 2; hb.position.set(.2, .004, 1.35); hb.receiveShadow = true; S.add(hb);
}

/**
 * One machine. detail false: the dim ones in the background, with the same outline and fewer parts.
 */
export function build(detail = true, accent = '#1f5fbf') {
  const G = new THREE.Group();
  const add = (geo, mat, x, y, z, p = G) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
  const rbox = (w, h, d, mat, x, y, z, r = .06, p = G) => add(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.2, h / 2.2, d / 2.2)), mat, x, y, z, p);
  const cyl = (r, l, mat, x, y, z, ax = 'x', r2 = r, seg = 48, p = G) => { const o = add(new THREE.CylinderGeometry(r2, r, l, seg), mat, x, y, z, p); if (ax == 'x') o.rotation.z = Math.PI / 2; if (ax == 'z') o.rotation.x = Math.PI / 2; return o; };
  const tube = (pts, r, mat, p = G) => { const c = new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(...q))); const o = new THREE.Mesh(new THREE.TubeGeometry(c, 64, r, 12), mat); o.castShadow = true; p.add(o); return o; };

  const paint = phys('#e6e9ed', .42, .05, .7); // machine white
  const blue = phys(accent, .38, .1, .8); // accent: brand blue on the hero machine, other colours behind
  const dark = phys('#20262e', .55, .3, .3);
  const steel = std('#b9c2cc', .22, .95);
  const chrome = std('#e4e9ee', .08, 1);
  const black = std('#0f1216', .7, .2);
  const rubber = std('#14171b', .85, 0);
  const glass = new THREE.MeshPhysicalMaterial({ color: '#a9c4dc', roughness: .06, metalness: 0, transparent: true, opacity: .16, clearcoat: 1, depthWrite: false });
  const brass = std('#c9a24a', .3, .9);
  const orange = std('#e5672a', .5, .1);

  // ── Base: one long cabinet with a recessed plinth, access panels, vents and levelling feet
  rbox(7.6, .86, 1.9, paint, 0, .58, 0, .08);
  rbox(7.42, .16, 1.76, black, 0, .1, 0, .03);
  rbox(7.72, .08, 2.0, dark, 0, 1.03, 0, .03); // top rail
  if (detail) {
    for (const x of [-3.5, 3.5]) for (const z of [-.8, .8]) cyl(.07, .12, steel, x, .04, z, 'y');
    for (let i = 0; i < 4; i++) {
      const x = -2.85 + i * 1.9;
      rbox(1.72, .6, .03, phys('#d9dde2', .45, .05, .6), x, .6, .955, .02);
      for (let k = 0; k < 7; k++) rbox(.5, .022, .02, black, x + .45, .44 + k * .04, .975, .008);
      cyl(.022, .02, steel, x - .74, .84, .975, 'z'); cyl(.022, .02, steel, x - .74, .36, .975, 'z'); // panel screws
    }
    // Warning label and nameplate on the base
    const warn = canvasTex(256, 224, (g, w, h) => { g.fillStyle = '#f2c230'; g.beginPath(); g.moveTo(w / 2, 10); g.lineTo(w - 12, h - 12); g.lineTo(12, h - 12); g.closePath(); g.fill(); g.lineWidth = 12; g.strokeStyle = '#111'; g.stroke(); g.fillStyle = '#111'; g.font = '800 130px sans-serif'; g.textAlign = 'center'; g.fillText('!', w / 2, h - 40); });
    add(new THREE.PlaneGeometry(.2, .175), new THREE.MeshStandardMaterial({ map: warn, transparent: true, roughness: .5 }), -3.55, .85, .972);
    const plate = canvasTex(512, 160, (g, w, h) => { g.fillStyle = '#c9ced4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1f5fbf'; g.fillRect(0, 0, w, 52); g.fillStyle = '#fff'; g.font = '800 36px sans-serif'; g.fillText('MOULDER-07', 18, 39); g.fillStyle = '#1b1f24'; g.font = '700 30px sans-serif'; g.fillText('CLAMP 220 t  ·  400 V 50 Hz', 18, 98); g.fillText('ILLUSTRATION ONLY', 18, 142); });
    add(new THREE.PlaneGeometry(.8, .25), new THREE.MeshStandardMaterial({ map: plate, roughness: .35, metalness: .6 }), 2.6, .86, .972);
  }

  // ── Clamp unit, inside a guard with a window: rear platen, toggle, moving platen, mould, fixed platen
  const platen = (x, w) => { rbox(w, 1.75, 1.6, dark, x, 2.0, 0, .05); if (detail) for (const y of [1.35, 2.65]) for (const z of [-.62, .62]) cyl(.16, w + .04, steel, x, y, z); };
  platen(-3.42, .42); platen(-.78, .46);
  rbox(.34, 1.55, 1.45, std('#3a434e', .4, .6), -1.95, 2.0, 0, .04); // moving platen
  for (const y of [1.35, 2.65]) for (const z of [-.62, .62]) cyl(.075, 3.5, chrome, -2.08, y, z); // tie bars, ends show past the guard
  if (detail) {
    for (const y of [1.35, 2.65]) for (const z of [-.62, .62]) for (const x of [-3.78, -.4]) { cyl(.12, .09, steel, x, y, z); cyl(.09, .05, chrome, x + (x < -2 ? -.06 : .06), y, z); } // tie bar nuts
    // Toggle links between rear and moving platen
    for (const s of [-1, 1]) {
      const a = add(new THREE.BoxGeometry(.75, .09, .14), steel, -2.95, 2.0 + s * .32, .25); a.rotation.z = s * .55;
      const b = add(new THREE.BoxGeometry(.75, .09, .14), steel, -2.4, 2.0 + s * .32, .25); b.rotation.z = -s * .55;
      cyl(.06, .2, chrome, -2.68, 2.0 + s * .52, .25, 'z');
    }
    cyl(.14, .9, chrome, -3.0, 2.0, -.2); // clamp cylinder rod
    // Mould halves with cooling lines
    rbox(.32, 1.05, 1.0, std('#7d8792', .3, .85), -1.6, 2.0, 0, .02);
    rbox(.32, 1.05, 1.0, std('#6c7682', .3, .85), -1.12, 2.0, 0, .02);
    for (let i = 0; i < 3; i++) { cyl(.03, .12, brass, -1.6, 1.7 + i * .3, .54, 'z'); cyl(.03, .12, brass, -1.12, 1.7 + i * .3, .54, 'z'); }
    tube([[-1.6, 1.7, .6], [-1.4, 1.55, .72], [-1.1, 1.3, .7], [-.95, 1.15, .55]], .025, std('#2a6fd6', .5, 0));
    tube([[-1.12, 2.3, .6], [-1.0, 2.5, .72], [-.9, 2.75, .62]], .025, std('#d6402a', .5, 0));
  }
  // Guard: frame, rear panel, front sliding door with a window, hazard strip, handle
  rbox(3.15, .1, 1.95, paint, -2.08, 2.96, 0, .03); // roof
  rbox(3.15, 1.85, .05, paint, -2.08, 2.02, -.97, .02); // back
  const door = new THREE.Group(); door.position.set(-2.08, 2.02, .97); G.add(door);
  rbox(3.1, 1.86, .06, blue, 0, 0, 0, .03, door).scale.set(1, 1, 1);
  const win = add(new THREE.PlaneGeometry(2.7, 1.25), glass, 0, .12, .035, door); win.castShadow = false; win.receiveShadow = false;
  // cut-out look: dark inner frame around the window
  for (const [w, h, x, y] of [[2.82, .06, 0, .78], [2.82, .06, 0, -.54], [.06, 1.38, -1.38, .12], [.06, 1.38, 1.38, .12]]) rbox(w, h, .05, dark, x, y, .04, .015, door);
  if (detail) {
    rbox(.07, .5, .09, chrome, 1.25, -.05, .08, .03, door); // handle
    const stripe = canvasTex(512, 32, (g, w, h) => { g.fillStyle = '#f2c230'; g.fillRect(0, 0, w, h); g.fillStyle = '#111'; for (let x = -h; x < w; x += 32) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.fill(); } });
    add(new THREE.PlaneGeometry(2.9, .09), new THREE.MeshStandardMaterial({ map: stripe, roughness: .6 }), 0, -.8, .036, door);
  }
  // Window is a hole: hide the blue panel behind it by drawing the panel as four strips instead.
  door.children[0].visible = false;
  for (const [w, h, x, y] of [[3.1, .29, 0, .79], [3.1, .4, 0, -.73], [.2, 1.25, -1.45, .12], [.2, 1.25, 1.45, .12]]) rbox(w, h, .06, blue, x, y, 0, .02, door);

  // ── Injection unit on its carriage: barrel, heater bands with wires, nozzle, hopper and dryer, drive housing
  if (detail) for (const z of [-.45, .45]) rbox(3.6, .07, .1, chrome, 1.25, 1.12, z, .02); // carriage rails
  rbox(3.3, .22, 1.1, dark, 1.2, 1.25, 0, .04); // carriage
  cyl(.2, 3.1, steel, .9, 2.05, 0); // barrel
  if (detail) cyl(.1, .3, chrome, -.62, 2.05, 0, 'x', .16); // nozzle
  const bands = [];
  // Heat map along the band: deep red-orange at the clamp rims, yellow-white in the middle, so the metal itself glows.
  const heat = canvasTex(8, 64, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#5a0d00'); q.addColorStop(.25, '#ff4a00'); q.addColorStop(.5, '#ffd27a'); q.addColorStop(.75, '#ff4a00'); q.addColorStop(1, '#5a0d00'); g.fillStyle = q; g.fillRect(0, 0, w, h); });
  const bandMat = () => new THREE.MeshStandardMaterial({ color: '#9aa3ad', roughness: .3, metalness: .9, emissive: '#ffffff', emissiveMap: heat, emissiveIntensity: 0 });
  for (let i = 0; i < 4; i++) {
    const m = bandMat(), x = -.1 + i * .62; const b = cyl(.32, .44, m, x, 2.05, 0); bands.push(b);
    if (detail) {
      for (const dx of [-.19, .19]) cyl(.335, .035, m, x + dx, 2.05, 0); // clamp rims
      rbox(.1, .08, .1, black, x, 2.05, .35, .02); // terminal box
      tube([[x, 2.05, .4], [x + .05, 1.75, .55], [x + .2, 1.45, .6], [x + .4, 1.35, .5]], .018, rubber);
    }
  }
  // Barrel cover, half-round, behind the bands
  if (detail) { const cov = add(new THREE.CylinderGeometry(.44, .44, 2.55, 48, 1, true, Math.PI / 2, Math.PI), phys('#c8cdd3', .35, .4, .6), .85, 2.05, 0); cov.rotation.z = Math.PI / 2; cov.material.side = THREE.DoubleSide; }
  // Feed throat, hopper with a sight glass, dryer on top
  rbox(.55, .5, .8, dark, 2.55, 2.1, 0, .04);
  const ss = std('#c3cad2', .32, .9); // brushed stainless
  cyl(.38, .42, ss, 2.55, 2.57, 0, 'y', .09); // cone
  cyl(.38, .62, ss, 2.55, 3.09, 0, 'y');
  for (const y of [2.8, 3.38]) cyl(.392, .03, steel, 2.55, y, 0, 'y');
  if (detail) {
    cyl(.4, .06, steel, 2.55, 3.36, 0, 'y');
    cyl(.4, .07, ss, 2.55, 3.43, 0, 'y'); // lid
    cyl(.18, .14, ss, 2.55, 3.53, 0, 'y', .22); // vent neck
    cyl(.24, .04, steel, 2.55, 3.61, 0, 'y');
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + .4; rbox(.05, .12, .04, steel, 2.55 + Math.cos(a) * .4, 3.38, Math.sin(a) * .4, .01); } // lid latches
    { rbox(.16, .4, .03, chrome, 2.55, 3.08, .38, .015); rbox(.1, .32, .02, new THREE.MeshPhysicalMaterial({ color: '#16263c', roughness: .05, clearcoat: 1, metalness: .2 }), 2.55, 3.08, .395, .01); } // sight glass with bezel
    tube([[2.55, 3.6, 0], [2.55, 3.82, -.04], [2.75, 4.0, -.35], [3.35, 3.75, -.85], [3.8, 2.6, -.95]], .03, std('#cfd5db', .5, 0)); // material feed line
  }
  // Drive housing at the back of the injection unit
  rbox(1.35, .8, 1.45, phys('#2d3640', .5, .3, .4), 3.05, 1.5, 0, .06); // lower housing, dark
  rbox(1.38, .38, 1.48, paint, 3.05, 2.08, 0, .06); // top cover
  if (detail) {
    for (let k = 0; k < 5; k++) rbox(.6, .022, .02, black, 3.2, 1.33 + k * .05, .735, .008);
    rbox(.38, .3, .14, std('#8a939d', .3, .9), 2.72, 1.55, .78, .02); // hydraulic manifold
    for (let k = 0; k < 3; k++) cyl(.035, .1, brass, 2.62 + k * .1, 1.5, .87, 'z');
    rbox(.7, .03, 1.5, blue, 3.05, 1.9, 0, .01); // accent line
    cyl(.24, .5, std('#2b5f9e', .45, .5), 3.05, 2.45, -.3, 'y'); // motor
    for (let k = 0; k < 8; k++) cyl(.255, .02, dark, 3.05, 2.27 + k * .05, -.3, 'y');
    // Hydraulic hoses from the base to the injection unit
    tube([[3.5, 1.05, .7], [3.85, 1.3, .9], [3.9, 1.9, .7], [3.65, 2.25, .2]], .05, rubber);
    tube([[3.55, 1.05, .5], [3.95, 1.35, .6], [4.0, 2.0, .3], [3.6, 2.3, -.05]], .05, rubber);
    tube([[-3.2, 1.05, .9], [-3.4, 1.4, 1.0], [-3.3, 2.0, .99]], .035, rubber);
  }

  // Lived-in details: a drip tray under the nozzle end, cable trunking along the back
  if (detail) {
    // Grime: a soft dark band along the bottom of the base, where boots and pallet trucks pass
    const grime = canvasTex(512, 64, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(30,26,20,0)'); q.addColorStop(1, 'rgba(30,26,20,.55)'); g.fillStyle = q; g.fillRect(0, 0, w, h); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(20,18,14,${Math.random() * .25})`; g.beginPath(); g.ellipse(Math.random() * w, h - Math.random() * 30, 2 + Math.random() * 14, 1 + Math.random() * 5, 0, 0, 7); g.fill(); } });
    add(new THREE.PlaneGeometry(7.5, .32), new THREE.MeshStandardMaterial({ map: grime, transparent: true, depthWrite: false, roughness: .9 }), 0, .32, .978).receiveShadow = false;
    // Machine number stencilled on the drive housing, as plants do
    const num = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#e8ebef'; g.font = '800 96px sans-serif'; g.textAlign = 'center'; g.fillText('M-07', w / 2, 100); });
    add(new THREE.PlaneGeometry(.46, .23), new THREE.MeshStandardMaterial({ map: num, transparent: true, roughness: .6 }), 3.32, 1.7, .728);
    rbox(6.8, .14, .14, std('#5b6470', .5, .6), .2, 1.15, -.98, .02); // trunking
  }

  // ── Control panel on a swing arm, in front of the fixed platen
  let screen = null;
  if (detail) {
    rbox(.12, .12, .55, steel, -.4, 2.75, 1.2, .03); // arm
    cyl(.06, .3, steel, -.4, 2.65, .95, 'y');
    const box = new THREE.Group(); box.position.set(-.4, 2.55, 1.5); box.rotation.y = .3; G.add(box);
    rbox(.82, .62, .14, phys('#3b4450', .45, .2, .5), 0, 0, 0, .04, box);
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 320; const tx = new THREE.CanvasTexture(sc); tx.colorSpace = THREE.SRGBColorSpace;
    screen = { g: sc.getContext('2d'), tx, last: '' };
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(.6, .375), new THREE.MeshBasicMaterial({ map: tx, toneMapped: false })); sm.position.set(-.06, .04, .072); box.add(sm);
    const es = cyl(.05, .05, std('#d1261d', .35, .1), .33, -.17, .09, 'z', .05, 32, box); // e-stop
    cyl(.07, .03, std('#f2c230', .5, 0), .33, -.17, .075, 'z', .07, 32, box);
    for (let k = 0; k < 3; k++) cyl(.025, .02, std(['#3ccf8e', '#f2c230', '#9aa5b1'][k], .4, .1), .33, .2 - k * .09, .08, 'z', .025, 24, box);
    void es;
  }

  // ── Stack light: green, amber, red segments on a pole
  const seg = (c) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: .3, metalness: 0, emissive: c, emissiveIntensity: 0 }); m.toneMapped = false; return m; }; // keeps lit segments their true colour
  const lights = { red: seg('#ff3b2a'), amber: seg('#ffb020'), green: seg('#2fd47f') };
  cyl(.035, .6, steel, 3.45, 2.55, -.45, 'y');
  if (detail) {
    cyl(.09, .04, dark, 3.45, 2.87, -.45, 'y');
    [lights.green, lights.amber, lights.red].forEach((m, i) => cyl(.08, .17, m, 3.45, 2.98 + i * .18, -.45, 'y', .08, 32));
    cyl(.085, .05, dark, 3.45, 3.47, -.45, 'y');
  } else cyl(.08, .5, lights.green, 3.45, 3.1, -.45, 'y');

  if (!detail) G.traverse((o) => { if (o.isMesh && o.material.color && o.material.emissiveIntensity !== undefined && !Object.values(lights).includes(o.material)) { o.material = o.material.clone(); o.material.color.multiplyScalar(.13); o.material.envMapIntensity = .4; if (o.material.clearcoat) o.material.clearcoat = .2; } });
  return { group: G, bands, lights, screen, detail };
}

/** HMI screen: barrel zone temperatures; zone 3 climbs with the overheat. */
export function drawScreen(s, heat) {
  if (!s) return;
  const temps = [218, 226, Math.round(231 + 37 * heat), 222], key = temps.join();
  if (key === s.last) return; s.last = key;
  const g = s.g; g.fillStyle = '#0b1622'; g.fillRect(0, 0, 512, 320);
  g.fillStyle = '#1f5fbf'; g.fillRect(0, 0, 512, 46); g.fillStyle = '#fff'; g.font = '700 26px sans-serif'; g.fillText('BARREL TEMPERATURE  °C', 16, 32);
  temps.forEach((t, i) => {
    const x = 20 + i * 122, hot = t > 250, hh = Math.min(1, (t - 150) / 130) * 170;
    g.fillStyle = '#1b2a3a'; g.fillRect(x, 70, 96, 170); g.fillStyle = hot ? '#ff5a2a' : '#3ccf8e'; g.fillRect(x, 240 - hh, 96, hh);
    g.fillStyle = hot ? '#ff8a66' : '#d9e3ee'; g.font = '700 34px sans-serif'; g.textAlign = 'center'; g.fillText(t, x + 48, 288); g.font = '500 18px sans-serif'; g.fillStyle = '#8fa1b5'; g.fillText('Z' + (i + 1), x + 48, 312); g.textAlign = 'left';
  });
  s.tx.needsUpdate = true;
}

/** Stack light state: green while running, red with amber when hot. */
export function setLights(L, heat, t) {
  const blink = Math.sin(t * 9) > 0 ? 1 : .25;
  for (const m of Object.values(L)) m.color.set('#1c1f23');
  L.green.emissiveIntensity = heat > .5 ? .06 : 1.1;
  L.red.emissiveIntensity = heat > .5 ? 1.2 * blink : .06;
  L.amber.emissiveIntensity = heat > .2 && heat <= .5 ? 1.1 : heat > .5 ? .35 : .06;
}

/** The hall: steel columns and strip lights in the dark, for depth. */
export function hall(S) {
  const steel = std('#3a4350', .5, .7), lamp = new THREE.MeshStandardMaterial({ color: '#fff', emissive: '#dfe9ff', emissiveIntensity: 1.6 });
  for (const x of [-12, -4, 4, 12]) for (const z of [-4, -13]) {
    const add = (w, h, d, dx, dz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), steel); o.position.set(x + dx, h / 2, z + dz); o.castShadow = o.receiveShadow = true; S.add(o); };
    add(.35, 9, .05, 0, -.15); add(.35, 9, .05, 0, .15); add(.05, 9, .3, 0, 0); // I-beam
  }
  const house = std('#4a5360', .5, .6);
  for (const z of [-8, -14]) for (const x of [-8, 0, 8]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(2.5, .16, .4), house); h.position.set(x, 6.2, z); S.add(h);
    const l = new THREE.Mesh(new THREE.BoxGeometry(2.3, .03, .26), lamp); l.position.set(x, 6.11, z); S.add(l);
    for (const dx of [-1, 1]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, 3, 6), house); c.position.set(x + dx, 7.7, z); S.add(c); }
  }
}
