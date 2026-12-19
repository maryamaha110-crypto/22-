/* data.js — العناصر والجزيئات (إحداثيات ثلاثية الأبعاد تعليمية مبسّطة) */
const MV = (function () {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const DEG = Math.PI / 180;

  /* بيانات العناصر — النظائر الأكثر وفرة */
  const ELEMENTS = {
    H:  { sym: 'H',  ar: 'الهيدروجين', en: 'Hydrogen', z: 1,  n: 0,  iso: 'H-1',
          cfg: '1s¹', shells: [1], sub: [{ n: 1, l: 's', e: 1 }], color: 0xf2f6ff, r: 0.30 },
    C:  { sym: 'C',  ar: 'الكربون', en: 'Carbon', z: 6,  n: 6,  iso: 'C-12',
          cfg: '1s² 2s² 2p²', shells: [2, 4],
          sub: [{ n: 1, l: 's', e: 2 }, { n: 2, l: 's', e: 2 }, { n: 2, l: 'p', e: 2 }], color: 0x8e96a3, r: 0.44 },
    N:  { sym: 'N',  ar: 'النيتروجين (الآزوت)', en: 'Nitrogen', z: 7,  n: 7,  iso: 'N-14',
          cfg: '1s² 2s² 2p³', shells: [2, 5],
          sub: [{ n: 1, l: 's', e: 2 }, { n: 2, l: 's', e: 2 }, { n: 2, l: 'p', e: 3 }], color: 0x3a62ff, r: 0.42 },
    O:  { sym: 'O',  ar: 'الأكسجين', en: 'Oxygen', z: 8,  n: 8,  iso: 'O-16',
          cfg: '1s² 2s² 2p⁴', shells: [2, 6],
          sub: [{ n: 1, l: 's', e: 2 }, { n: 2, l: 's', e: 2 }, { n: 2, l: 'p', e: 4 }], color: 0xff3b3b, r: 0.40 },
    Cl: { sym: 'Cl', ar: 'الكلور', en: 'Chlorine', z: 17, n: 18, iso: 'Cl-35',
          cfg: '1s² 2s² 2p⁶ 3s² 3p⁵', shells: [2, 8, 7],
          sub: [{ n: 1, l: 's', e: 2 }, { n: 2, l: 's', e: 2 }, { n: 2, l: 'p', e: 6 },
                { n: 3, l: 's', e: 2 }, { n: 3, l: 'p', e: 5 }], color: 0x25d84a, r: 0.58 }
  };
  const VALENCE = { C: 4, N: 3, O: 2, Cl: 1, H: 1 };

  function anyPerp(d) {
    const ref = Math.abs(d.x) < 0.9 ? V(1, 0, 0) : V(0, 1, 0);
    return new THREE.Vector3().crossVectors(d, ref).normalize();
  }

  class MolBuilder {
    constructor() { this.atoms = []; this.bonds = []; }
    add(el, x, y, z) {
      const pos = (x instanceof THREE.Vector3) ? x.clone() : V(x, y, z);
      this.atoms.push({ el, pos });
      return this.atoms.length - 1;
    }
    bond(a, b, o) { this.bonds.push({ a, b, o: o || 1 }); }

    /* حلقة بنزين: attach = موضع كربون الحلقة، dir = من الكربون نحو مركز الحلقة، normal = عمودي على مستوى الحلقة */
    ring(attach, dir, normal) {
      const c = attach.clone().addScaledVector(dir, 1.4);
      const idx = [];
      for (let k = 0; k < 6; k++) {
        const p = attach.clone().sub(c).applyAxisAngle(normal, k * Math.PI / 3).add(c);
        idx.push(this.add('C', p));
      }
      for (let k = 0; k < 6; k++) this.bond(idx[k], idx[(k + 1) % 6], k % 2 === 0 ? 2 : 1);
      return idx;
    }

    /* إكمال التكافؤ بذرات هيدروجين بزوايا مناسبة */
    addHydrogens() {
      const n = this.atoms.length;
      const nb = Array.from({ length: n }, () => []);
      const ord = new Array(n).fill(0);
      this.bonds.forEach(b => { nb[b.a].push(b.b); nb[b.b].push(b.a); ord[b.a] += b.o; ord[b.b] += b.o; });
      for (let i = 0; i < n; i++) {
        const at = this.atoms[i];
        const nh = VALENCE[at.el] - ord[i];
        if (nh <= 0 || at.el === 'H') continue;
        const us = nb[i].map(j => this.atoms[j].pos.clone().sub(at.pos).normalize());
        const s = us.reduce((a, u) => a.add(u), V(0, 0, 0));
        const d = s.length() > 1e-4 ? s.clone().multiplyScalar(-1).normalize() : anyPerp(us[0]);
        const len = at.el === 'C' ? 1.09 : 1.0;
        const dirs = [];
        if (us.length === 1) {
          if (nh === 3) {
            const e1 = anyPerp(d), e2 = new THREE.Vector3().crossVectors(d, e1).normalize();
            const th = 70.5 * DEG;
            for (let k = 0; k < 3; k++) {
              const ph = k * 120 * DEG;
              dirs.push(d.clone().multiplyScalar(Math.cos(th))
                .addScaledVector(e1, Math.sin(th) * Math.cos(ph))
                .addScaledVector(e2, Math.sin(th) * Math.sin(ph)));
            }
          } else if (nh === 1) {
            let e1 = new THREE.Vector3().crossVectors(us[0], V(0, 0, 1));
            e1 = e1.length() < 0.1 ? anyPerp(d) : e1.normalize();
            dirs.push(d.clone().multiplyScalar(Math.cos(75 * DEG)).addScaledVector(e1, Math.sin(75 * DEG)));
          }
        } else if (us.length === 2) {
          if (nh === 1) dirs.push(d);
          else if (nh === 2) {
            const a = new THREE.Vector3().crossVectors(us[0], us[1]).normalize();
            const t = 54.75 * DEG;
            dirs.push(d.clone().multiplyScalar(Math.cos(t)).addScaledVector(a, Math.sin(t)));
            dirs.push(d.clone().multiplyScalar(Math.cos(t)).addScaledVector(a, -Math.sin(t)));
          }
        } else if (us.length === 3 && nh === 1) dirs.push(d);
        dirs.forEach(dd => {
          const h = this.add('H', at.pos.clone().addScaledVector(dd.normalize(), len));
          this.bond(i, h, 1);
        });
      }
    }

    /* توسيط المجسم وحساب نصف القطر والصيغة */
    finish() {
      const box = new THREE.Box3();
      this.atoms.forEach(a => box.expandByPoint(a.pos));
      const c = box.getCenter(V(0, 0, 0));
      this.atoms.forEach(a => a.pos.sub(c));
      let R = 0;
      this.atoms.forEach(a => { R = Math.max(R, a.pos.length() + ELEMENTS[a.el].r); });
      this.radius = R;
      const counts = {};
      this.atoms.forEach(a => { counts[a.el] = (counts[a.el] || 0) + 1; });
      this.counts = counts;
      const order = ['C', 'H', 'Cl', 'N', 'O'];
      this.formula = order.filter(e => counts[e]).map(e => e + (counts[e] > 1 ? counts[e] : '')).join('');
      return this;
    }
  }

  const X = V(1, 0, 0), Z = V(0, 0, 1);

  function paracetamol() {            // C8H9NO2
    const m = new MolBuilder();
    const r = m.ring(V(1.4, 0, 0), V(-1, 0, 0), Z);
    const N = m.add('N', 2.8, 0, 0);       m.bond(r[0], N);
    const Cc = m.add('C', 3.5, 1.2, 0);    m.bond(N, Cc);
    const O1 = m.add('O', 2.88, 2.27, 0);  m.bond(Cc, O1, 2);
    const Me = m.add('C', 5.0, 1.2, 0);    m.bond(Cc, Me);
    const OH = m.add('O', -2.76, 0, 0);    m.bond(r[3], OH);
    return m;
  }

  function ibuprofen() {              // C13H18O2
    const m = new MolBuilder();
    const r = m.ring(V(1.4, 0, 0), V(-1, 0, 0), Z);
    const c1 = m.add('C', 2.9, 0, 0);        m.bond(r[0], c1);
    const c2 = m.add('C', 3.6, 1.2, 0.5);    m.bond(c1, c2);
    const c3 = m.add('C', 3.9, 2.3, -0.4);   m.bond(c2, c3);
    const c4 = m.add('C', 4.9, 1.0, 1.2);    m.bond(c2, c4);
    const a = m.add('C', -2.9, 0, 0);        m.bond(r[3], a);
    const me = m.add('C', -3.6, -1.2, 0.5);  m.bond(a, me);
    const cc = m.add('C', -3.6, 1.2, 0.5);   m.bond(a, cc);
    const o1 = m.add('O', -3.0, 2.3, 0.9);   m.bond(cc, o1, 2);
    const o2 = m.add('O', -5.0, 1.4, 0.5);   m.bond(cc, o2);
    return m;
  }

  function aspirin() {                // C9H8O4
    const m = new MolBuilder();
    const r = m.ring(V(1.4, 0, 0), V(-1, 0, 0), Z);
    const c = m.add('C', 2.9, 0, 0);         m.bond(r[0], c);
    const o1 = m.add('O', 3.52, -1.07, 0);   m.bond(c, o1, 2);
    const o2 = m.add('O', 3.6, 1.2, 0);      m.bond(c, o2);
    const oe = m.add('O', 1.38, 2.39, 0);    m.bond(r[1], oe);
    const ca = m.add('C', 2.3, 3.0, 0.7);    m.bond(oe, ca);
    const oa = m.add('O', 2.0, 4.2, 0.7);    m.bond(ca, oa, 2);
    const me = m.add('C', 3.6, 3.0, 1.4);    m.bond(ca, me);
    return m;
  }

  function cetirizine() {             // C21H25ClN2O3
    const m = new MolBuilder();
    const pip = [];
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3, z = (k % 2 === 0) ? -0.25 : 0.25;
      pip.push(m.add(k % 3 === 0 ? 'N' : 'C', 1.4 * Math.cos(a), 1.4 * Math.sin(a), z));
    }
    for (let k = 0; k < 6; k++) m.bond(pip[k], pip[(k + 1) % 6], 1);
    const chPos = V(2.87, 0, 0.05);
    const ch = m.add('C', chPos);            m.bond(pip[0], ch);
    const dirA = V(0.5, 0.85, 0.3).normalize(), dirB = V(0.5, -0.85, 0.3).normalize();
    const nA = new THREE.Vector3().crossVectors(dirA, X).normalize().applyAxisAngle(dirA, Math.PI / 3);
    const nB = new THREE.Vector3().crossVectors(dirB, X).normalize().applyAxisAngle(dirB, Math.PI / 2);
    const ra = m.ring(chPos.clone().addScaledVector(dirA, 1.52), dirA, nA);  m.bond(ch, ra[0]);
    const rb = m.ring(chPos.clone().addScaledVector(dirB, 1.52), dirB, nB);  m.bond(ch, rb[0]);
    const cl = m.add('Cl', m.atoms[ra[3]].pos.clone().addScaledVector(dirA, 1.74)); m.bond(ra[3], cl);
    // السلسلة: N–CH2–CH2–O–CH2–COOH
    const c1 = m.add('C', -2.65, -0.83, 0.25);  m.bond(pip[3], c1);
    const c2 = m.add('C', -3.9, 0, 0.25);       m.bond(c1, c2);
    const o  = m.add('O', -5.15, -0.83, 0.25);  m.bond(c2, o);
    const c3 = m.add('C', -6.4, 0, 0.25);       m.bond(o, c3);
    const cc = m.add('C', -7.65, -0.83, 0.25);  m.bond(c3, cc);
    const o1 = m.add('O', -8.75, -0.285, 0.25); m.bond(cc, o1, 2);
    const o2 = m.add('O', -7.57, -2.17, 0.25);  m.bond(cc, o2);
    return m;
  }

  const DRUGS = [
    { id: 'paracetamol', ar: 'الباراسيتامول', en: 'Paracetamol', formula: 'C8H9NO2',
      use: 'خافض للحرارة ومسكّن للألم', build: paracetamol },
    { id: 'ibuprofen', ar: 'الإيبوبروفين', en: 'Ibuprofen', formula: 'C13H18O2',
      use: 'مسكّن ومضاد للالتهاب', build: ibuprofen },
    { id: 'aspirin', ar: 'الأسبرين', en: 'Aspirin', formula: 'C9H8O4',
      use: 'مسكّن وخافض للحرارة ومضاد للالتهاب', build: aspirin },
    { id: 'cetirizine', ar: 'السيتريزين', en: 'Cetirizine', formula: 'C21H25ClN2O3',
      use: 'مضاد للهيستامين (علاج الحساسية)', build: cetirizine }
  ];

  function build(i) {
    const m = DRUGS[i].build();
    m.addHydrogens();
    return m.finish();
  }
  function formulaHTML(f) { return f.replace(/(\d+)/g, '<sub>$1</sub>'); }

  return { ELEMENTS, DRUGS, build, formulaHTML, MolBuilder };
})();
