/* app.js — المجهر الافتراضي: جزيء ← ذرة ← نواة / سحابة إلكترونية */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  function fatal(msg) { const f = $('fatal'); if (f) { f.hidden = false; if (msg) f.querySelector('p').textContent = msg; } }
  if (typeof THREE === 'undefined' || typeof MV === 'undefined') { fatal(); return; }

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const EL = MV.ELEMENTS;

  /* ───────── المصيّر والمشهد ───────── */
  const canvas = $('c');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); }
  catch (e) { fatal(); return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x030d24, 0.011);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 500);
  scene.add(camera);
  scene.add(new THREE.AmbientLight(0x7c9cff, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 1.0); key.position.set(4, 6, 5); camera.add(key);
  const rim = new THREE.PointLight(0x2f8bff, 1.3, 80); rim.position.set(-6, -3, 2); camera.add(rim);

  function radialTex(stops) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    stops.forEach(s => gr.addColorStop(s[0], s[1]));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  const dotTex = radialTex([[0, 'rgba(255,255,255,1)'], [.35, 'rgba(255,255,255,.55)'], [1, 'rgba(255,255,255,0)']]);
  const glowTex = radialTex([[0, 'rgba(255,255,255,.95)'], [.4, 'rgba(255,255,255,.25)'], [1, 'rgba(255,255,255,0)']]);

  /* نجوم الخلفية */
  const stars = (function () {
    const n = 900, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 70 + Math.random() * 90, u = Math.random() * 2 - 1, t = Math.random() * 6.283, s = Math.sqrt(1 - u * u);
      p[i * 3] = r * s * Math.cos(t); p[i * 3 + 1] = r * u; p[i * 3 + 2] = r * s * Math.sin(t);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.2, map: dotTex, color: 0x7fb2ff, transparent: true, opacity: .7, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    scene.add(pts); return pts;
  })();

  /* أرضية المختبر المستقبلية */
  let floor = null;
  function buildFloor(R) {
    if (floor) { scene.remove(floor); floor.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
    floor = new THREE.Group();
    const y = -(R + 2.2);
    const grid = new THREE.GridHelper(90, 45, 0x2f7bff, 0x123a78);
    grid.material.transparent = true; grid.material.opacity = .5; grid.position.y = y; floor.add(grid);
    const ring = new THREE.Mesh(new THREE.RingGeometry(R + .6, R + .72, 96), new THREE.MeshBasicMaterial({ color: 0x4cc3ff, transparent: true, opacity: .6, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = y + .01; floor.add(ring);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(R + 1.5, R + 1.54, 96), new THREE.MeshBasicMaterial({ color: 0x2f7bff, transparent: true, opacity: .45, side: THREE.DoubleSide }));
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = y + .01; floor.add(ring2);
    floor.userData.mats = [[grid.material, .5], [ring.material, .6], [ring2.material, .45]];
    scene.add(floor);
  }

  /* ───────── الكاميرا والتحكم ───────── */
  const cam = { target: V(0, 0, 0), theta: .6, phi: 1.2, dist: 16, minD: 3, maxD: 60, goal: null };
  const fovHalf = () => Math.atan(Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect));
  const fitDist = R => R / Math.sin(fovHalf());
  function applyCam() {
    cam.phi = clamp(cam.phi, .12, Math.PI - .12);
    cam.dist = clamp(cam.dist, cam.minD, cam.maxD);
    const s = Math.sin(cam.phi);
    camera.position.set(cam.target.x + cam.dist * s * Math.sin(cam.theta), cam.target.y + cam.dist * Math.cos(cam.phi), cam.target.z + cam.dist * s * Math.cos(cam.theta));
    camera.lookAt(cam.target);
  }

  /* ───────── الحالة ───────── */
  let mode = 'start';          // start | molecule | zooming | atom | game
  let view = 'shells';         // shells | nucleus | cloud (داخل وضع الذرة)
  let busy = false, anim = null, time = 0, lastInteract = 0;
  let curDrug = 0, mol = null, selected = null, hovered = -1, soloSub = null;
  const fx = { other: 1, sel: 1, atom: 0, scale: .1 };
  const fv = { shells: 1, cloud: 0 }, tgt = { shells: 1, cloud: 0 };
  let molCamBack = null;
  let atomModel = null;

  /* ───────── بناء الجزيء ───────── */
  const molGroup = new THREE.Group(); scene.add(molGroup);
  const geoSphere = new THREE.SphereGeometry(1, 28, 18);
  const geoCyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  let molMeshes = [], molFadeList = [], molLabels = [];
  const symTexCache = {};
  function symTex(sym) {
    if (symTexCache[sym]) return symTexCache[sym];
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.font = '800 78px Tajawal, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 10; g.strokeStyle = 'rgba(0,10,40,.85)'; g.strokeText(sym, 64, 68);
    g.fillStyle = '#fff'; g.fillText(sym, 64, 68);
    return (symTexCache[sym] = new THREE.CanvasTexture(c));
  }
  function disposeGroup(g) {
    g.traverse(o => {
      if (o.geometry && o.geometry !== geoSphere && o.geometry !== geoCyl) o.geometry.dispose();
      if (o.material) { if (o.material.map && !Object.values(symTexCache).includes(o.material.map) && o.material.map !== dotTex && o.material.map !== glowTex) o.material.map.dispose(); o.material.dispose(); }
    });
    while (g.children.length) g.remove(g.children[0]);
  }
  function addCyl(p, q, rad, mat) {
    const d = q.clone().sub(p), len = d.length();
    const m = new THREE.Mesh(geoCyl, mat);
    m.position.copy(p).addScaledVector(d, .5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    m.scale.set(rad, len, rad);
    molGroup.add(m);
  }
  function loadDrug(i) {
    curDrug = i; selected = null; hovered = -1;
    disposeGroup(molGroup);
    mol = MV.build(i);
    molMeshes = []; molFadeList = []; molLabels = [];
    mol.atoms.forEach((a, idx) => {
      const E = EL[a.el];
      const mat = new THREE.MeshStandardMaterial({ color: E.color, roughness: .36, metalness: .08, transparent: true, emissive: E.color, emissiveIntensity: 0 });
      const mesh = new THREE.Mesh(geoSphere, mat);
      mesh.scale.setScalar(E.r); mesh.position.copy(a.pos); mesh.userData.idx = idx;
      molGroup.add(mesh); molMeshes.push(mesh); molFadeList.push({ mat, idx });
      if (a.el !== 'H') {
        const sm = new THREE.SpriteMaterial({ map: symTex(a.el), transparent: true, depthWrite: false, fog: false });
        const sp = new THREE.Sprite(sm); sp.scale.setScalar(E.r * 1.25);
        molGroup.add(sp); molLabels.push({ sp, idx }); molFadeList.push({ mat: sm, idx });
      }
    });
    const bondMats = {};
    const bm = el => bondMats[el] || (bondMats[el] = (function () {
      const m = new THREE.MeshStandardMaterial({ color: EL[el].color, roughness: .5, metalness: .05, transparent: true });
      molFadeList.push({ mat: m, idx: -1 }); return m;
    })());
    mol.bonds.forEach(b => {
      const A = mol.atoms[b.a], B = mol.atoms[b.b], pa = A.pos, pb = B.pos;
      const dir = pb.clone().sub(pa).normalize();
      const mid = pa.clone().add(pb).multiplyScalar(.5);
      let offs = [V(0, 0, 0)], rad = .1;
      if (b.o === 2) {
        rad = .062;
        let nbr = null;
        for (const o of mol.bonds) {
          if (o === b) continue;
          if (o.a === b.a) nbr = o.b; else if (o.b === b.a) nbr = o.a; else if (o.a === b.b) nbr = o.b; else if (o.b === b.b) nbr = o.a;
          if (nbr !== null) break;
        }
        let side;
        if (nbr !== null) {
          const nvec = mol.atoms[nbr].pos.clone().sub(pa);
          const nrm = new THREE.Vector3().crossVectors(dir, nvec).normalize();
          side = new THREE.Vector3().crossVectors(nrm, dir).normalize();
        } else side = new THREE.Vector3().crossVectors(dir, V(0, 0, 1)).normalize();
        offs = [side.clone().multiplyScalar(.12), side.clone().multiplyScalar(-.12)];
      }
      offs.forEach(o => {
        addCyl(pa.clone().add(o), mid.clone().add(o), rad, bm(A.el));
        addCyl(mid.clone().add(o), pb.clone().add(o), rad, bm(B.el));
      });
    });
    buildFloor(mol.radius);
    cam.minD = 3; cam.maxD = fitDist(mol.radius) * 3 + 10;
    molCamBack = null;
  }
  const molDist = () => fitDist(mol.radius + .8) * (narrow() ? 1.28 : 1.12);

  /* ───────── نموذج الذرة ───────── */
  const RADII = [1.7, 2.9, 4.1];
  const SUBCOL = { '1s': 0x8fe3ff, '2s': 0x3fa0ff, '2p': 0x8a96ff, '3s': 0x59d6ff, '3p': 0xb7b0ff };
  const colHex = h => '#' + h.toString(16).padStart(6, '0');
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function gammaR(k, theta) { let s = 0; for (let i = 0; i < k; i++) s -= Math.log(1 - Math.random()); return s * theta; }
  function pOccupancy(e) { const o = [0, 0, 0]; for (let i = 0; i < e; i++) o[i % 3]++; return o; }

  let labelDefs = [];
  function addLabel(text, cls, getPos, visFn) {
    const el = document.createElement('div'); el.className = 'lb ' + (cls || ''); el.textContent = text;
    $('labels').appendChild(el); labelDefs.push({ el, getPos, visFn });
  }
  function clearLabels() { labelDefs.forEach(l => l.el.remove()); labelDefs = []; }
  function disposeAtomModel() {
    if (!atomModel) return;
    scene.remove(atomModel); disposeGroup(atomModel); atomModel = null; clearLabels();
  }

  function makeAtomModel(sym, pos, showLabels) {
    disposeAtomModel();
    const E = EL[sym], g = new THREE.Group();
    g.position.copy(pos);
    const ud = g.userData = { sym, ringMats: [], elecMats: [], glowMats: [], cloud: [], nucMats: [], electrons: [], rings: [] };

    /* النواة: بروتونات + نيوترونات */
    const A = E.z + E.n, pr = .2, nucR = Math.max(pr * 1.2, pr * Math.cbrt(A / .55));
    const nuc = new THREE.Group(); g.add(nuc);
    const types = []; for (let i = 0; i < E.z; i++) types.push('p'); for (let i = 0; i < E.n; i++) types.push('n');
    const rnd = rng(E.z * 977 + 13);
    for (let i = types.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = types[i]; types[i] = types[j]; types[j] = t; }
    const pMat = new THREE.MeshStandardMaterial({ color: 0xff5d5d, emissive: 0x6a1010, roughness: .35, transparent: true });
    const nMat = new THREE.MeshStandardMaterial({ color: 0xa9bddc, emissive: 0x24344f, roughness: .4, transparent: true });
    ud.nucMats.push(pMat, nMat);
    const nGeo = new THREE.SphereGeometry(pr, 16, 12);
    const gold = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < A; i++) {
      const rr = A === 1 ? 0 : (nucR - pr) * Math.cbrt((i + .5) / A);
      const yy = A === 1 ? 0 : 1 - 2 * (i + .5) / A, rad = Math.sqrt(Math.max(0, 1 - yy * yy)), th = i * gold;
      const m = new THREE.Mesh(nGeo, types[i] === 'p' ? pMat : nMat);
      m.position.set(rr * rad * Math.cos(th), rr * yy, rr * rad * Math.sin(th));
      nuc.add(m);
    }
    const nGlowM = new THREE.SpriteMaterial({ map: glowTex, color: 0xff8f8f, transparent: true, opacity: .4, depthWrite: false, blending: THREE.AdditiveBlending });
    const nGlow = new THREE.Sprite(nGlowM); nGlow.scale.setScalar(nucR * 5); g.add(nGlow);
    ud.nucMats.push(nGlowM); ud.nucGlowBase = .4;
    const nucHit = new THREE.Mesh(new THREE.SphereGeometry(nucR * 1.6, 12, 8), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    nucHit.material.visible = false; g.add(nucHit);

    /* مستويات الطاقة (نموذج بور المبسّط) */
    const shellG = new THREE.Group(); g.add(shellG);
    const tilts = [[.35, 0], [1.15, .5], [-.9, 1.1]];
    const eMat = new THREE.MeshBasicMaterial({ color: 0x7fdcff, transparent: true });
    const gMat = new THREE.SpriteMaterial({ map: glowTex, color: 0x4cc3ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    ud.elecMats.push(eMat); ud.glowMats.push(gMat);
    const eGeo = new THREE.SphereGeometry(.1, 14, 10);
    E.shells.forEach((cnt, s) => {
      const R = RADII[s], rg = new THREE.Group(); rg.rotation.set(tilts[s][0], tilts[s][1], 0);
      const rm = new THREE.MeshBasicMaterial({ color: 0x4cc3ff, transparent: true });
      ud.ringMats.push(rm);
      rg.add(new THREE.Mesh(new THREE.TorusGeometry(R, .014, 6, 120), rm));
      const mk = new THREE.Object3D(); mk.position.set(0, R, 0); rg.add(mk);
      for (let i = 0; i < cnt; i++) {
        const em = new THREE.Mesh(eGeo, eMat); em.add(new THREE.Sprite(gMat)); em.children[0].scale.setScalar(.6);
        rg.add(em); ud.electrons.push({ mesh: em, a0: i * 2 * Math.PI / cnt, R, speed: 1.3 / Math.pow(s + 1, 1.35) });
      }
      ud.rings.push({ mk, n: s + 1, cnt });
      shellG.add(rg);
    });
    ud.shellG = shellG;

    /* السحابة الإلكترونية: نقاط احتمالية */
    const cloudG = new THREE.Group(); g.add(cloudG); ud.cloudG = cloudG;
    E.sub.forEach(sb => {
      const R = RADII[sb.n - 1], key = sb.n + sb.l, per = sb.l === 's' ? 700 : 560;
      const pos = [];
      const pushP = (r, d) => pos.push(d.x * r, d.y * r, d.z * r);
      const randDir = () => { const u = Math.random() * 2 - 1, t = Math.random() * 6.2832, s = Math.sqrt(1 - u * u); return V(s * Math.cos(t), u, s * Math.sin(t)); };
      if (sb.l === 's') {
        for (let i = 0; i < sb.e * per; i++) pushP(Math.min(gammaR(3, R / 2.7), R * 1.6), randDir());
      } else {
        const occ = pOccupancy(sb.e), axes = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)];
        occ.forEach((c, k) => {
          for (let i = 0; i < c * per; i++) {
            let d, guard = 0;
            do { d = randDir(); guard++; } while (Math.pow(d.dot(axes[k]), 2) < Math.random() && guard < 60);
            pushP(Math.min(gammaR(4, R / 3.4), R * 1.7), d);
          }
        });
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      const mat = new THREE.PointsMaterial({ size: .1, map: dotTex, color: SUBCOL[key], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      const pts = new THREE.Points(geo, mat); pts.userData.sub = key; cloudG.add(pts);
      ud.cloud.push({ mat, sub: key });
    });
    const Rout = RADII[E.shells.length - 1];
    const cloudHit = new THREE.Mesh(new THREE.SphereGeometry(Rout * 1.15, 16, 12), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    cloudHit.material.visible = false; g.add(cloudHit);
    ud.nucHit = nucHit; ud.cloudHit = cloudHit; ud.Rout = Rout; ud.nucR = nucR; ud.nuc = nuc;

    g.scale.setScalar(.1); g.visible = false;
    scene.add(g); atomModel = g;

    if (showLabels) {
      addLabel('النواة · Nucleus', 'n', o => { o.copy(g.position); return o; }, () => fx.atom > .7 && fv.shells > .6 && mode === 'atom');
      ud.rings.forEach(r => addLabel('n=' + r.n + ' · ' + r.cnt + 'e⁻', '', o => r.mk.getWorldPosition(o), () => fx.atom > .7 && fv.shells > .6 && mode === 'atom'));
    }
  }
  function atomDists() {
    const ud = atomModel.userData;
    return { shells: fitDist(ud.Rout + .7) * (narrow() ? 1.3 : 1.12), cloud: fitDist(ud.Rout * 1.5) * (narrow() ? 1.25 : 1.1), nucleus: Math.max(1.5, ud.nucR * 4.4) };
  }

  /* ───────── حركة وانتقالات ───────── */
  function tween(dur, update, done) { anim = { t0: performance.now(), dur, update, done }; }
  function setMag(v) {
    const s = v >= 1e9 ? '×10' + String(Math.round(Math.log10(v))).replace(/\d/g, d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]) : '×' + Math.round(v).toLocaleString('en-US');
    $('magv').textContent = s;
  }
  function zoomToAtom(idx) {
    if (busy || mode !== 'molecule' || !mol) return;
    const a = mol.atoms[idx]; selected = idx;
    makeAtomModel(a.el, a.pos, true);
    busy = true; mode = 'zooming'; view = 'shells'; soloSub = null;
    fv.shells = tgt.shells = 1; fv.cloud = tgt.cloud = 0;
    molCamBack = { theta: cam.theta, phi: cam.phi };
    const f = { t: cam.target.clone(), d: cam.dist }, toD = atomDists().shells;
    cam.goal = null; setStep(3); setHint(''); renderPanel(); syncButtons();
    $('reticle').classList.add('on');
    tween(2900, (k) => {
      const e = ease(k);
      cam.target.lerpVectors(f.t, a.pos, e);
      cam.dist = Math.exp(lerp(Math.log(f.d), Math.log(toD), e));
      fx.other = 1 - smooth(.12, .65, k);
      fx.sel = 1 - smooth(.5, .95, k);
      fx.atom = smooth(.42, .95, k);
      fx.scale = Math.exp(lerp(Math.log(.1), 0, smooth(.2, 1, k)));
      setMag(Math.pow(10, 7 * e));
    }, () => {
      busy = false; mode = 'atom'; cam.minD = 1.2; cam.maxD = 45; fx.other = 0; fx.sel = 0; fx.atom = 1; fx.scale = 1;
      setStep(4); setHint('اضغطي على النواة أو على السحابة الإلكترونية للاستكشاف'); renderPanel(); syncButtons();
    });
  }
  function backToMolecule() {
    if (busy || (mode !== 'atom' && mode !== 'game')) return;
    if (mode === 'game') { resetScene(); return; }
    busy = true; mode = 'zooming'; syncButtons(); setHint('');
    const f = { t: cam.target.clone(), d: cam.dist, s: fx.scale };
    cam.goal = null; cam.minD = 3; cam.maxD = fitDist(mol.radius) * 3 + 10;
    const toD = molDist();
    tween(2300, (k) => {
      const e = ease(k);
      cam.target.lerpVectors(f.t, V(0, 0, 0), e);
      cam.dist = Math.exp(lerp(Math.log(Math.max(f.d, .5)), Math.log(toD), e));
      fx.atom = 1 - smooth(.35, .85, k);
      fx.sel = smooth(.35, .85, k);
      fx.other = smooth(.3, .95, k);
      fx.scale = Math.exp(lerp(Math.log(f.s), Math.log(.1), smooth(0, .9, k)));
      setMag(Math.pow(10, 7 * (1 - e)));
      fv.shells += (1 - fv.shells) * .1;
    }, () => {
      busy = false; mode = 'molecule'; fx.other = 1; fx.sel = 1; fx.atom = 0;
      disposeAtomModel(); view = 'shells'; $('reticle').classList.remove('on'); setMag(1);
      setStep(2); setHint(HINT_MOL); renderPanel(); syncButtons();
    });
  }
  function setAtomView(v) {
    if (mode !== 'atom' || busy || !atomModel) { if (mode === 'molecule') toast('اختاري ذرة أولًا لتكبيرها'); return; }
    view = v; const d = atomDists();
    if (v === 'shells') { tgt.shells = 1; tgt.cloud = 0; cam.goal = d.shells; setStep(4); setHint('اضغطي على النواة أو على السحابة الإلكترونية للاستكشاف'); setMag(1e7); }
    if (v === 'nucleus') { tgt.shells = 0; tgt.cloud = 0; cam.goal = d.nucleus; setStep(4); setHint('النواة: بروتونات (أحمر) ونيوترونات (رمادي مزرق)'); setMag(1e11); }
    if (v === 'cloud') { tgt.shells = .1; tgt.cloud = 1; cam.goal = d.cloud; setStep(5); setHint('السحابة الإلكترونية: مناطق احتمال وجود الإلكترونات'); setMag(1e7); }
    soloSub = null; renderPanel(); syncButtons();
  }
  function zoomMore() {
    if (mode === 'molecule') {
      if (selected === null) { toast('اضغطي على ذرة في الجزيء أولًا'); return; }
      zoomToAtom(selected); return;
    }
    if (mode === 'atom' || mode === 'game') { cam.goal = clamp((cam.goal || cam.dist) * .72, cam.minD, cam.maxD); lastInteract = performance.now(); if (cam.goal <= cam.minD + .01) toast('وصلتِ إلى أقصى تكبير'); }
  }
  function resetScene() {
    anim = null; busy = false;
    disposeAtomModel();
    mode = 'molecule'; view = 'shells'; selected = null; soloSub = null;
    fx.other = 1; fx.sel = 1; fx.atom = 0; fx.scale = .1; fv.shells = tgt.shells = 1; fv.cloud = tgt.cloud = 0;
    cam.target.set(0, 0, 0); cam.theta = .6; cam.phi = 1.2; cam.goal = null; cam.minD = 3; cam.maxD = fitDist(mol.radius) * 3 + 10;
    cam.dist = molDist(); $('reticle').classList.remove('on'); setMag(1);
    setStep(2); setHint(HINT_MOL); renderPanel(); syncButtons(); resize();
  }

  /* ───────── لعبة «من أنا؟» ───────── */
  const game = { score: 0, total: 0, target: null, clues: {}, answered: false, last: null };
  const GAME_EL = ['H', 'C', 'N', 'O', 'Cl'];
  function startGame() {
    if (busy || mode === 'start') return;
    let pick; do { pick = GAME_EL[Math.floor(Math.random() * GAME_EL.length)]; } while (pick === game.last && GAME_EL.length > 1);
    game.target = game.last = pick; game.clues = {}; game.answered = false;
    makeAtomModel(pick, V(0, 0, 0), true);
    const wasMol = (mode === 'molecule');
    busy = true; mode = 'game'; view = 'shells'; soloSub = null;
    fv.shells = tgt.shells = 1; fv.cloud = tgt.cloud = 0;
    cam.minD = 1.2; cam.maxD = 45;
    const f = { o: fx.other, s: fx.sel, t: cam.target.clone() };
    cam.goal = null; const d = atomDists().shells; if (wasMol) cam.dist = Math.max(cam.dist, d); cam.goal = d;
    $('reticle').classList.add('on'); setHint('استكشفي النموذج بالتدوير والتكبير ثم خمّني العنصر'); setStep(5);
    fx.atom = 0; fx.scale = 1; renderPanel(); syncButtons();
    tween(900, k => { fx.other = f.o * (1 - k); fx.sel = f.s * (1 - k); fx.atom = k; cam.target.lerpVectors(f.t, V(0, 0, 0), k); setMag(1e7 * k + 1); },
      () => { busy = false; fx.other = 0; fx.sel = 0; fx.atom = 1; setMag(1e7); });
  }
  function answerGame(sym) {
    if (game.answered) return;
    game.answered = true; game.total++;
    const ok = sym === game.target; if (ok) game.score++;
    game.picked = sym; renderPanel();
  }

  /* ───────── لوحة المعلومات ───────── */
  const HINT_MOL = 'اضغطي على أي ذرة لتكبيرها • اسحبي للتدوير • اقرصي أو مرّري للتقريب';
  function setHint(t) { $('hint').textContent = t; $('hint').style.display = t ? '' : 'none'; }
  const STEP_NAMES = ['اختيار الدواء', 'اختيار الذرة', 'التكبير المجهري', 'استكشاف الذرة', 'استكشاف الإلكترونات'];
  function setStep(n) {
    [...$('steps').children].forEach((li, i) => { li.className = i + 1 === n ? 'on' : (i + 1 < n ? 'done' : ''); });
    $('stepname').textContent = STEP_NAMES[n - 1] || '';
  }
  function atomCore(E) {
    return '<div class="elhead"><div class="sym" dir="ltr">' + E.sym + '</div><div><b>' + E.ar + '</b><span>' + E.en + '</span></div></div>' +
      '<dl class="grid">' +
      '<div><dt>العدد الذري Atomic number</dt><dd>' + E.z + '</dd></div>' +
      '<div><dt>البروتونات Protons</dt><dd>' + E.z + '</dd></div>' +
      '<div><dt>الإلكترونات (ذرة متعادلة)</dt><dd>' + E.z + '</dd></div>' +
      '<div><dt>النيوترونات Neutrons</dt><dd>' + E.n + ' <small dir="ltr">(' + E.iso + ')</small></dd></div>' +
      '<div class="wide"><dt>التوزيع الإلكتروني Electron configuration</dt><dd dir="ltr">' + E.cfg + '</dd></div>' +
      '<div class="wide"><dt>الإلكترونات في المستويات الرئيسية</dt><dd dir="ltr">' + E.shells.join(' · ') + '</dd></div></dl>';
  }
  function renderPanel() {
    const body = $('pbody'), title = $('ptitle');
    let h = '';
    if (mode === 'start' || mode === 'molecule') {
      const d = MV.DRUGS[curDrug];
      title.textContent = d.ar + ' · ' + d.en;
      const order = ['C', 'H', 'N', 'O', 'Cl'].filter(e => mol.counts[e]);
      h = '<p><span dir="ltr" style="font-weight:800;font-size:16px">' + MV.formulaHTML(d.formula) + '</span> <span class="sub">— ' + d.use + '</span></p>' +
        '<div class="tags">' + order.map(e => '<span class="tag"><span class="dot" style="background:' + colHex(EL[e].color) + '"></span>' + e + ' × ' + mol.counts[e] + '</span>').join('') + '</div>' +
        '<p>المجسّم أعلاه نموذج كرات وعصيّ (Ball-and-stick) لجزيء الدواء. اضغطي على أي ذرة لتنتقل الكاميرا إليها وتظهر مكوّناتها.</p>' +
        '<p class="note">الإحداثيات تقريبية لأغراض التعليم، وروابط البنزين تُرسم بنمط كيكوليه (روابط مفردة ومزدوجة متناوبة).</p>';
    } else if (mode === 'zooming') {
      title.textContent = 'جارٍ التكبير المجهري…';
      h = '<p>تتحرك الكاميرا نحو الذرة المحددة، ويتكبّر المشهد من مستوى الجزيء إلى مستوى الذرة.</p>';
    } else if (mode === 'atom') {
      const E = EL[atomModel.userData.sym]; title.textContent = E.ar + ' · ' + E.en;
      h = atomCore(E);
      if (view === 'shells') {
        h += '<p>تدور الإلكترونات (أزرق فاتح) حول النواة في مستويات الطاقة <span dir="ltr">n = 1, 2, 3</span>. اضغطي على <b>النواة</b> أو <b>السحابة</b> لاستكشافهما.</p>';
      } else if (view === 'nucleus') {
        h += '<div class="tags"><span class="tag"><span class="dot" style="background:#ff5d5d"></span>بروتون (+) × ' + E.z + '</span><span class="tag"><span class="dot" style="background:#a9bddc"></span>نيوترون (0) × ' + E.n + '</span></div>' +
          '<p>تتركز تقريبًا كتلة الذرة كلها في النواة، وهي أصغر من الذرة بعشرات الآلاف من المرات.' + (E.n === 0 ? ' نواة الهيدروجين-1 بروتون واحد فقط بلا نيوترونات.' : '') + '</p>';
      } else {
        h += '<div class="tags">' + E.sub.map(sb => { const k = sb.n + sb.l; return '<button type="button" class="tag' + (soloSub === k ? ' on' : '') + '" data-sub="' + k + '"><span class="dot" style="background:' + colHex(SUBCOL[k]) + '"></span>' + k + '<sup>' + sb.e + '</sup></button>'; }).join('') + '</div>' +
          '<p class="sub">اضغطي على مستوى فرعي لإبرازه (واضغطي ثانية لإظهار الكل).</p>' +
          '<p><b>s</b>: توزيع كروي حول النواة. ' + (E.sub.some(s => s.l === 'p') ? '<b>p</b>: فصّان على شكل دمبل في ثلاثة اتجاهات <span dir="ltr">(px, py, pz)</span>.' : 'لا توجد مستويات فرعية p في هذه الذرة.') + '</p>' +
          '<p>السحابة الإلكترونية تمثل <b>مناطق احتمال</b> وجود الإلكترونات، وليست مسارات ثابتة.</p>';
      }
      h += '<p class="note">تمثيل تعليمي مبسّط وليس تصويرًا حرفيًا للذرة؛ الأحجام غير مرسومة بمقياس حقيقي. عدد النيوترونات لأكثر النظائر وفرة (' + E.iso + ').</p>';
    } else if (mode === 'game') {
      const E = EL[game.target]; title.textContent = 'لعبة «من أنا؟» · Who am I?';
      const c = game.clues;
      const clue = (k, label, val) => c[k] ? '<span class="clue shown">' + label + ': <b dir="ltr">' + val + '</b></span>' : '<button type="button" class="clue" data-clue="' + k + '">كشف: ' + label + '</button>';
      h = '<p>هذه ذرة مجهولة. عدّي الإلكترونات في مستوياتها واستعيني بالدلائل ثم اختاري العنصر.</p>' +
        '<div>' + clue('p', 'عدد البروتونات', E.z) + clue('e', 'عدد الإلكترونات', E.z) + clue('c', 'التوزيع الإلكتروني', E.cfg) + '</div>' +
        '<div class="choices">' + GAME_EL.map(s => {
          let cls = ''; if (game.answered) { if (s === game.target) cls = 'ok'; else if (s === game.picked) cls = 'no'; }
          return '<button type="button" data-ans="' + s + '" class="' + cls + '"' + (game.answered ? ' disabled' : '') + '>' + EL[s].ar.split(' ')[0] + '<br><span dir="ltr">' + s + '</span></button>';
        }).join('') + '</div>';
      if (game.answered) {
        h += '<div class="fb">' + (game.picked === game.target ? '✓ أحسنتِ! هذه ذرة ' : '✗ ليست الإجابة. هذه ذرة ') + E.ar + ' (' + E.en + ') — Z = ' + E.z + '</div>' +
          '<button type="button" class="btn" data-next="1" style="width:100%">ذرة جديدة</button>';
      }
      h += '<p class="note">النتيجة: <b>' + game.score + '</b> / ' + game.total + ' &nbsp; <button type="button" class="tag" data-exit="1">إنهاء اللعبة</button></p>';
    }
    body.innerHTML = h;
    requestAnimationFrame(updateViewOffset);
  }
  $('phead').addEventListener('click', () => { $('panel').classList.toggle('collapsed'); requestAnimationFrame(updateViewOffset); });
  $('pbody').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.sub) { soloSub = soloSub === t.dataset.sub ? null : t.dataset.sub; renderPanel(); }
    else if (t.dataset.clue) { game.clues[t.dataset.clue] = true; renderPanel(); }
    else if (t.dataset.ans) answerGame(t.dataset.ans);
    else if (t.dataset.next) startGame();
    else if (t.dataset.exit) resetScene();
  });

  /* ───────── الأزرار وشريط الأدوية ───────── */
  function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2300); }
  function syncButtons() {
    const inAtom = mode === 'atom';
    $('btnBack').classList.toggle('dim', !(mode === 'atom' || mode === 'game'));
    $('btnNucleus').classList.toggle('on', inAtom && view === 'nucleus');
    $('btnCloud').classList.toggle('on', inAtom && view === 'cloud');
    $('btnNucleus').classList.toggle('dim', !inAtom);
    $('btnCloud').classList.toggle('dim', !inAtom);
    $('btnZoom').classList.toggle('dim', mode === 'zooming');
    $('btnGame').classList.toggle('on', mode === 'game');
  }
  $('btnBack').onclick = () => { if (mode === 'atom' || mode === 'game') backToMolecule(); else toast('أنتِ الآن في مستوى الجزيء'); };
  $('btnZoom').onclick = zoomMore;
  $('btnNucleus').onclick = () => { if (mode === 'atom') setAtomView(view === 'nucleus' ? 'shells' : 'nucleus'); else toast('كبّري ذرة أولًا ثم استكشفي نواتها'); };
  $('btnCloud').onclick = () => { if (mode === 'atom') setAtomView(view === 'cloud' ? 'shells' : 'cloud'); else toast('كبّري ذرة أولًا ثم استكشفي سحابتها'); };
  $('btnReset').onclick = resetScene;
  $('btnGame').onclick = () => { if (mode === 'game') { resetScene(); } else startGame(); };

  function selectDrug(i, fromStart) {
    if (busy) return;
    if (mode === 'atom' || mode === 'game') resetScene();
    loadDrug(i);
    cam.target.set(0, 0, 0); cam.dist = molDist(); cam.goal = null;
    mode = 'molecule'; setStep(2); setHint(HINT_MOL); renderPanel(); syncButtons();
    [...$('drugbar').children].forEach((c, k) => c.classList.toggle('on', k === i));
    if (fromStart) $('start').classList.add('off');
    resize();
  }
  MV.DRUGS.forEach((d, i) => {
    const c = document.createElement('button'); c.type = 'button'; c.className = 'chip';
    c.innerHTML = d.ar + '<small>' + d.en + '</small>'; c.onclick = () => selectDrug(i); $('drugbar').appendChild(c);
    const k = document.createElement('button'); k.type = 'button'; k.className = 'dcard';
    k.innerHTML = '<b>' + d.ar + '</b><span>' + d.en + '</span><em>' + MV.formulaHTML(d.formula) + '</em>';
    k.onclick = () => selectDrug(i, true); $('startCards').appendChild(k);
  });

  /* ───────── المؤشرات واللمس ───────── */
  const ptrs = new Map(); let down = null, pinch0 = 0;
  const ray = new THREE.Raycaster();
  function ctrlOK() { return mode === 'molecule' || mode === 'atom' || mode === 'game' || mode === 'start'; }
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, multi: ptrs.size > 1 };
    if (ptrs.size === 2) { const p = [...ptrs.values()]; pinch0 = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); down.multi = true; }
    lastInteract = performance.now(); canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse') hoverAt(e); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (down) down.moved += Math.abs(dx) + Math.abs(dy);
    lastInteract = performance.now();
    if (!ctrlOK()) return;
    if (ptrs.size === 1) { cam.theta -= dx * .0085; cam.phi -= dy * .0085; }
    else if (ptrs.size === 2) {
      const q = [...ptrs.values()], d = Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y);
      if (pinch0 > 0 && d > 0) { cam.dist *= pinch0 / d; cam.goal = null; }
      pinch0 = d;
    }
  });
  function endPtr(e) {
    const had = ptrs.delete(e.pointerId);
    canvas.style.cursor = hovered >= 0 ? 'pointer' : 'grab';
    if (had && down && !down.multi && down.moved < 7 && performance.now() - down.t < 600 && e.type === 'pointerup') clickAt(e);
    if (ptrs.size === 0) down = null;
  }
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('wheel', e => { e.preventDefault(); if (!ctrlOK()) return; cam.dist *= Math.exp(e.deltaY * .0012); cam.goal = null; lastInteract = performance.now(); }, { passive: false });

  function setRay(e) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  }
  function hoverAt(e) {
    if (mode !== 'molecule') { hovered = -1; return; }
    setRay(e); const h = ray.intersectObjects(molMeshes, false)[0];
    hovered = h ? h.object.userData.idx : -1; canvas.style.cursor = hovered >= 0 ? 'pointer' : 'grab';
  }
  function clickAt(e) {
    setRay(e);
    if (mode === 'molecule') {
      const h = ray.intersectObjects(molMeshes, false)[0];
      if (h) zoomToAtom(h.object.userData.idx);
    } else if (mode === 'atom' && atomModel) {
      const ud = atomModel.userData, hits = ray.intersectObjects([ud.nucHit, ud.cloudHit], false);
      if (!hits.length) return;
      if (hits.some(x => x.object === ud.nucHit)) setAtomView(view === 'nucleus' ? 'shells' : 'nucleus');
      else setAtomView(view === 'cloud' ? 'shells' : 'cloud');
    }
  }

  /* ───────── تخطيط وحجم ───────── */
  const narrow = () => window.innerWidth < 820;
  function updateViewOffset() {
    const w = window.innerWidth, h = window.innerHeight;
    const top = $('hud').offsetHeight + 4;
    const pan = $('panel'), collapsed = pan.classList.contains('collapsed');
    const bottom = $('controls').offsetHeight + $('hint').offsetHeight + 16 + (narrow() ? pan.offsetHeight : 0);
    const x = (!narrow() && !collapsed) ? pan.offsetWidth / 2 : 0;
    camera.setViewOffset(w, h, x, (bottom - top) / 2, w, h);
  }
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); updateViewOffset();
    if (!anim && mol) {
      if (mode === 'molecule' || mode === 'start') cam.goal = molDist();
      else if ((mode === 'atom' || mode === 'game') && atomModel) { const d = atomDists(); cam.goal = view === 'nucleus' ? d.nucleus : view === 'cloud' ? d.cloud : d.shells; }
    }
  }
  window.addEventListener('resize', resize);

  /* ───────── حلقة الرسم ───────── */
  const tmp = V(0, 0, 0), tmp2 = V(0, 0, 0);
  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now; time += dt;
    if (anim) {
      const raw = clamp((now - anim.t0) / anim.dur, 0, 1);
      anim.update(raw);
      if (raw >= 1) { const d = anim.done; anim = null; if (d) d(); }
    }
    if (cam.goal !== null) {
      cam.dist += (cam.goal - cam.dist) * (1 - Math.pow(.004, dt));
      if (Math.abs(cam.goal - cam.dist) < .01) cam.goal = null;
    }
    const idle = now - lastInteract > 3200 && ptrs.size === 0;
    if (idle && !busy) {
      if (mode === 'molecule' || mode === 'start') cam.theta += dt * .22;
      else if ((mode === 'atom' || mode === 'game') && view !== 'nucleus') cam.theta += dt * .1;
    }
    stars.rotation.y += dt * .004;

    /* قيم العرض المتدرجة */
    const k = 1 - Math.pow(.003, dt);
    fv.shells += (tgt.shells - fv.shells) * k; fv.cloud += (tgt.cloud - fv.cloud) * k;

    applyCam();
    updateMolecule();
    updateAtom(dt);
    if (floor) {
      floor.visible = fx.other > .01;
      floor.userData.mats.forEach(m => { m[0].opacity = m[1] * fx.other; });
      floor.children[1].rotation.z += dt * .1;
    }
    updateLabels();
    renderer.render(scene, camera);
  }
  function updateMolecule() {
    molGroup.visible = fx.other > .004 || fx.sel > .004;
    if (!molGroup.visible) return;
    molFadeList.forEach(f => { f.mat.opacity = f.idx === selected ? fx.sel : fx.other; });
    molMeshes.forEach((m, i) => {
      let t = 0;
      if (mode === 'molecule') { if (i === hovered) t = .55; else if (i === selected) t = .22 + .12 * Math.sin(time * 4); }
      m.material.emissiveIntensity += (t - m.material.emissiveIntensity) * .25;
    });
    molLabels.forEach(l => {
      tmp.copy(camera.position).sub(mol.atoms[l.idx].pos).normalize();
      l.sp.position.copy(mol.atoms[l.idx].pos).addScaledVector(tmp, EL[mol.atoms[l.idx].el].r * 1.05);
    });
  }
  function updateAtom(dt) {
    if (!atomModel) return;
    const g = atomModel, ud = g.userData, A = fx.atom;
    g.visible = A > .003; if (!g.visible) return;
    g.scale.setScalar(fx.scale);
    ud.nucMats.forEach(m => { m.opacity = (m.isSpriteMaterial ? ud.nucGlowBase : 1) * A; });
    ud.nuc.rotation.y += dt * (view === 'nucleus' ? .5 : .25);
    ud.shellG.visible = fv.shells > .01;
    if (ud.shellG.visible) {
      ud.ringMats.forEach(m => { m.opacity = .4 * fv.shells * A; });
      ud.elecMats.forEach(m => { m.opacity = fv.shells * A; });
      ud.glowMats.forEach(m => { m.opacity = .9 * fv.shells * A; });
      ud.electrons.forEach(e => { const a = e.a0 + time * e.speed; e.mesh.position.set(e.R * Math.cos(a), e.R * Math.sin(a), 0); });
    }
    ud.cloudG.visible = fv.cloud > .01;
    if (ud.cloudG.visible) {
      ud.cloud.forEach(c => { c.mat.opacity = .9 * fv.cloud * A * (soloSub ? (soloSub === c.sub ? 1 : .08) : 1); });
      ud.cloudG.rotation.y += dt * .12; ud.cloudG.rotation.x = Math.sin(time * .2) * .12;
    }
  }
  function updateLabels() {
    const w = window.innerWidth, h = window.innerHeight;
    labelDefs.forEach(l => {
      if (!l.visFn()) { l.el.style.opacity = 0; return; }
      l.getPos(tmp2); tmp2.project(camera);
      if (tmp2.z > 1) { l.el.style.opacity = 0; return; }
      l.el.style.opacity = 1;
      l.el.style.transform = 'translate(' + ((tmp2.x * .5 + .5) * w) + 'px,' + ((-tmp2.y * .5 + .5) * h) + 'px) translate(-50%,-130%)';
    });
    if (mode !== 'molecule' && mode !== 'start') {
      tmp2.copy(cam.target).project(camera);
      $('reticle').style.transform = 'translate(' + ((tmp2.x * .5 + .5) * w) + 'px,' + ((-tmp2.y * .5 + .5) * h) + 'px) translate(-50%,-50%)';
    } else {
      $('reticle').style.transform = 'translate(' + w / 2 + 'px,' + h / 2 + 'px) translate(-50%,-50%)';
    }
  }

  /* ───────── البدء ───────── */
  loadDrug(0);
  cam.dist = molDist();
  setStep(1); setHint(''); renderPanel(); syncButtons();
  [...$('drugbar').children].forEach((c, k) => c.classList.toggle('on', k === 0));
  resize(); cam.dist = molDist();
  requestAnimationFrame(frame);
  window.__mv = { get mode() { return mode; }, zoomToAtom, setAtomView, startGame };
})();
