#!/usr/bin/env node
'use strict';
// ============================================================
// calib-selection.js — hiệu chuẩn phán quyết Phase A của analyze-selection.js (Sửa đổi A3)
// ============================================================
//   node .claude/calib-selection.js run   KỊCH_BẢN --sets N [--from I] [--nsim 1000] [--nsim-a2 500] --out FILE.jsonl
//   node .claude/calib-selection.js tune  [--sets 40]      dò cường độ chọn lọc cho kéo ≈ 1σ
//   node .claude/calib-selection.js sum   FILE.jsonl [...]  gộp và in tỉ lệ "bị kéo"
//   KỊCH_BẢN: h0-dinho | h0-deu | keo
//
// Mỗi "bộ" = 10 hạt giống × 2 nhánh × 30 kỷ nguyên, đúng cỡ Sửa đổi A2. Bộ sinh ở tệp này
// VIẾT LẠI cơ chế gieo gen của game — nextEraPolicies (12-loop-era.js:445), randomPolicy /
// mutatePolicy / randomHeroGenes / mutateHeroGenes (04-genes.js:224-284), heroLine đầu kỷ
// (05-entities.js:202), onHeroDeath (09-ai-hero.js:586: kỷ lục `>` chặt, đời sau = đột biến
// kỷ lục) — theo bản mẫu của phản biện thống kê đợt 2 (scratchpad critic-stat/gen.js), với
// PRNG riêng (sfc32). Nó KHÔNG gọi hàm null nào của analyze-selection.js: hai cài đặt độc
// lập, lệch nhau thì tỉ lệ "bị kéo" dưới H0 lệch khỏi 5% và lộ ra ở đây. Phần dùng chung duy
// nhất là đường đọc dữ liệu (chainFromResult) và chính hàm analyze(), tức là thứ đang được
// hiệu chuẩn.
//
// Kịch bản:
//   h0-dinho  H0 của A3 CÓ đi nhờ: người thắng = bộ lạc có gen ẩn zHidden cao nhất (+ nhiễu
//             0,05), á quân = thứ nhì; zHidden đi theo phả hệ y như mọi gen, nên người thắng
//             lệch hẳn theo loại ô (orig/m1/m2/rand). Cấu trúc đời anh hùng của ô rand yếu hơn
//             (sinh muộn, ít đời, hay bị diệt). piety và braveness TRUNG TÍNH.
//   h0-deu    H0 không đi nhờ: người thắng/á quân bốc đều. Kiểm chéo.
//   keo       Chọn lọc THẬT, chỉ ở nhánh bật: người thắng và á quân bốc theo trọng số
//             exp(β·piety), và số mạng anh hùng hạ là Poisson(λ·exp(braveKill·(braveness −
//             0,5))), tức braveness đổi fitness qua đúng kênh của game. Nhánh tắt giữ
//             h0-dinho. β và braveKill lấy từ `tune` sao cho mean x(21..30) của nhánh bật
//             lệch ≈ 1σ so với cùng bộ sinh ở cường độ 0.
//
// Hạt null của analyze trộn chỉ số bộ (opt.nullSalt = chỉ số bộ + 1): dùng chung một hạt cho
// 200 bộ thì 200 p-value cùng ăn một dãy số ngẫu nhiên của null và tương quan với nhau.
// ============================================================

const fs = require('node:fs');
const path = require('node:path');
const A = require('./analyze-selection.js');

const REPO = path.resolve(__dirname, '..');
// Hằng số game chép tay CÓ CHỦ Ý (bộ sinh phải độc lập với mọi thứ analyze đọc), rồi kiểm
// lại một lần với CONFIG thật lúc khởi động: lệch là dừng.
const POL_MUT = 0.12, HERO_MUT = 0.16;
const SPEC = { piety: { range: [0.1, 0.7], bounds: [0, 1] }, zHidden: { range: [0.1, 0.7], bounds: [0, 1] } };
const HSPEC = { braveness: { range: [0.25, 0.75], bounds: [0, 1] } };
const NAMES = ['Xích Long', 'Thanh Vân', 'Hoàng Kim', 'Tử Vi'];
const L = 30000;
// Cường độ của kịch bản `keo` — dò bằng `tune` (2026-10-01, 40 bộ × 10 hạt, nhánh bật, so
// với cùng bộ sinh ở cường độ 0): β 1 / 1,2 / 1,3 / 2 kéo piety 0,78 / 0,95 / 1,03 / 1,74σ;
// braveKill 3 / 4 kéo braveness 0,73 / 1,12σ; `tune keo` với đúng hai số dưới đây: piety
// 1,07σ, braveness 1,04σ.
const KEO = { beta: 1.3, braveKill: 3.7 };

function checkConstants() {
  const g = A.loadGameSpec(REPO);
  const bad = [];
  if (g.polMut !== POL_MUT) bad.push(`POLICY_MUTATION ${g.polMut} ≠ ${POL_MUT}`);
  if (g.heroMut !== HERO_MUT) bad.push(`HERO.MUTATION ${g.heroMut} ≠ ${HERO_MUT}`);
  const p = g.POLICY_SPEC && g.POLICY_SPEC.piety, h = g.HERO_GENE_SPEC && g.HERO_GENE_SPEC.braveness;
  if (!p || String(p.range) !== String(SPEC.piety.range) || String(p.bounds) !== String(SPEC.piety.bounds)) bad.push('piety range/bounds lệch game');
  if (!h || String(h.range) !== String(HSPEC.braveness.range) || String(h.bounds) !== String(HSPEC.braveness.bounds)) bad.push('braveness range/bounds lệch game');
  if (bad.length) { process.stderr.write('calib-selection: hằng số bộ sinh lệch game: ' + bad.join('; ') + '\n'); process.exit(2); }
}

// ---------- PRNG riêng: cyrb128 → sfc32 ----------
function cyrb(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0, k; i < str.length; i++) {
    k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067); h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213); h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}
function sfc32(seedStr) {
  let [a, b, c, d] = cyrb(seedStr);
  const f = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11); d = (d + 1) | 0; t = (t + d) | 0; c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) f();
  return f;
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const r4 = (x) => Math.round(x * 1e4) / 1e4;
function mkRand(R) {
  return {
    u: R,
    // gauss() của game: Box–Muller, chỉ nhánh cos (02-state-util.js:204)
    gauss(s) { let u = 0, v = 0; while (u === 0) u = R(); while (v === 0) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * s; },
    range(lo, hi) { return lo + R() * (hi - lo); },
    int(n) { return Math.floor(R() * n); },
    poisson(l) { const E = Math.exp(-l); let k = 0, p = 1; do { k++; p *= R(); } while (p > E); return k - 1; }
  };
}
const randomPolicy = (rr) => { const p = {}; for (const k in SPEC) p[k] = rr.range(SPEC[k].range[0], SPEC[k].range[1]); return p; };
const mutatePolicy = (rr, par) => {
  const p = {};
  for (const k in SPEC) { const s = SPEC[k], span = s.range[1] - s.range[0]; p[k] = clamp(par[k] + rr.gauss(POL_MUT * span), s.bounds[0], s.bounds[1]); }
  return p;
};
const randomHero = (rr) => { const g = {}; for (const k in HSPEC) g[k] = rr.range(HSPEC[k].range[0], HSPEC[k].range[1]); return g; };
const mutateHero = (rr, par) => {
  const g = {};
  for (const k in HSPEC) { const s = HSPEC[k], span = s.range[1] - s.range[0]; g[k] = clamp(par[k] + rr.gauss(HERO_MUT * span), s.bounds[0], s.bounds[1]); }
  return g;
};

// Một kỷ nguyên của bốn dòng anh hùng. Cấu trúc đời (số đời, tuổi thọ, bộ lạc bị diệt)
// phụ thuộc LOẠI ô khi sc.heroKind; fitness phụ thuộc braveness chỉ khi sc.braveSel.
function heroEra(rr, sc, lineStart, kinds, nextId) {
  const heroes = [], lines = [];
  for (let t = 0; t < 4; t++) {
    let line = lineStart[t], best = null, bestFit = -Infinity;
    const weak = !!(sc.heroKind && kinds[t] === 'rand');
    let elim = Infinity;
    if (weak) { if (rr.u() < 0.7) elim = rr.range(3000, 12000); }
    else if (rr.u() < 0.12) elim = rr.range(8000, 30000);
    let tk = weak ? rr.range(2500, 6000) : rr.range(400, 2400);
    let gen = 0;
    while (tk < Math.min(L, elim)) {
      gen++;
      const h = { id: nextId.v++, t, gen, born: Math.round(tk), died: null, oldAge: null, life: null, fit: null, kills: null, razed: null,
                  g: { braveness: r4(line.braveness) }, _g: line };
      heroes.push(h);
      const old = rr.u() < (weak ? 0.25 : 0.55);
      const life = old ? 1800 : Math.round(rr.range(150, 1799));
      // braveKill: anh hùng dũng cảm hạ nhiều mạng hơn (kênh chọn lọc giống game: fitness
      // 'personal' = lifespan/100 + 0,5·kills).
      const lam = (weak ? 0.3 : 0.7) * (sc.braveKill ? Math.exp(sc.braveKill * (line.braveness - 0.5)) : 1);
      const kills = rr.poisson(lam);
      const bonus = sc.braveSel ? sc.braveSel * (line.braveness - 0.5) : 0;
      const dieAt = tk + life;
      if (dieAt >= Math.min(L, elim)) {
        if (elim < L && dieAt >= elim) {   // bộ lạc diệt vong: anh hùng ngã cùng
          const lf = Math.max(1, Math.round(elim - tk));
          h.died = Math.round(elim); h.oldAge = false; h.life = lf; h.fit = r4(lf / 100 + 0.5 * kills + bonus); h.kills = kills; h.razed = 0;
          if (best === null || h.fit > bestFit) { best = h._g; bestFit = h.fit; }
          line = mutateHero(rr, best);
        } else h.aliveAtEnd = L - h.born;
        break;
      }
      h.died = Math.round(dieAt); h.oldAge = old; h.life = life; h.fit = r4(life / 100 + 0.5 * kills + bonus); h.kills = kills; h.razed = 0;
      if (best === null || h.fit > bestFit) { best = h._g; bestFit = h.fit; }
      line = mutateHero(rr, best);
      tk = dieAt + 260 + rr.range(0, 300);
    }
    lines.push({ best, line });
  }
  for (const h of heroes) delete h._g;
  return { heroes, seedOf: (t) => (lines[t].best ? lines[t].best : lines[t].line) };
}

function pickParents(rr, sc, pol) {
  const idx = [0, 1, 2, 3];
  const weighted = (ws, excl) => {
    let s = 0; for (let i = 0; i < 4; i++) if (i !== excl) s += ws[i];
    let x = rr.u() * s;
    for (let i = 0; i < 4; i++) { if (i === excl) continue; x -= ws[i]; if (x <= 0) return i; }
    for (let i = 3; i >= 0; i--) if (i !== excl) return i;
  };
  if (sc.mode === 'uniform') { const W = rr.int(4); let R = rr.int(3); if (R >= W) R++; return [W, R]; }
  if (sc.mode === 'hitch') {
    const s = idx.map(i => pol[i].zHidden + rr.gauss(sc.noise));
    const o = idx.slice().sort((a, b) => s[b] - s[a]);
    return [o[0], o[1]];
  }
  if (sc.mode === 'select') {
    const ws = idx.map(i => Math.exp(sc.beta * pol[i].piety));
    const W = weighted(ws, -1);
    return [W, weighted(ws, W)];
  }
  throw new Error('mode ' + sc.mode);
}

// Một chuỗi nE kỷ nguyên, bản ghi đúng định dạng probe-selection.js.
function genChain(sc, key, seed, branch, nE) {
  const rr = mkRand(sfc32(`${key}|${seed}|${branch}`));
  const rr1 = mkRand(sfc32(`${key}|${seed}|era1`));     // kỷ nguyên 1 chung cho hai nhánh
  const bs = sc.branches && sc.branches[branch] ? Object.assign({}, sc, sc.branches[branch]) : sc;
  let pol = [0, 1, 2, 3].map(() => randomPolicy(rr1));
  let lineStart = [0, 1, 2, 3].map(() => randomHero(rr1));
  let kinds = ['founder', 'founder', 'founder', 'founder'];
  let lins = kinds.map(() => ({ k: 'founder', b: null }));
  const eras = [], nextId = { v: 1 };
  for (let e = 1; e <= nE; e++) {
    const H = heroEra(rr, bs, lineStart, kinds, nextId);
    const [W, RU] = pickParents(rr, bs, pol);
    const rec = {
      era: e, startTick: 0, autoGod: branch === 'on', maxTicks: L,
      policies: pol.map((p, t) => ({ t, lin: lins[t], g: { piety: r4(p.piety), zHidden: r4(p.zHidden) } })),
      heroLineStart: lineStart.map((g, t) => ({ t, g: { braveness: r4(g.braveness) } })),
      seeded: null, heroes: H.heroes, lead: { n: 0, w: {}, a: {} }, collapses: [],
      pow: branch === 'on' ? { rain: { manual: 0, auto: 3, other: 0, refused: 0 } } : {}, bless: {}, log: null,
      endTick: L, reason: 'lead', winnerName: NAMES[W], winnerId: W, wonderWinner: -1, outcome: 'het_gio'
    };
    eras.push(rec);
    if (e === nE) break;
    const label = `K${e}·${NAMES[W]}`;
    const sW = H.seedOf(W), sR = H.seedOf(RU);
    const out = [
      { p: Object.assign({}, pol[W]), lin: { k: 'orig', b: label }, kind: 'orig', hs: sW },
      { p: mutatePolicy(rr, pol[W]), lin: { k: 'mut', b: label }, kind: 'mut1', hs: sW },
      { p: mutatePolicy(rr, pol[RU]), lin: { k: 'mut', b: `K${e}·${NAMES[RU]}` }, kind: 'mut2', hs: sR },
      { p: randomPolicy(rr), lin: { k: 'rand', b: null }, kind: 'rand', hs: null }
    ];
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rr.u() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    rec.seeded = { parents: { winner: W, runnerUp: RU },
      slots: out.map(s => ({ lin: s.lin, g: { piety: r4(s.p.piety), zHidden: r4(s.p.zHidden) }, hs: s.hs ? { braveness: r4(s.hs.braveness) } : null })) };
    pol = out.map(s => s.p);
    kinds = out.map(s => s.kind);
    lins = out.map(s => s.lin);
    lineStart = out.map(s => s.hs ? mutateHero(rr, s.hs) : randomHero(rr));
  }
  return eras;
}

// Một bộ dữ liệu → mảng chuỗi, qua JSON và chainFromResult như một tệp thật.
let CODE_HASH = null;
function dataset(sc, key, nSeeds, nE) {
  if (!CODE_HASH) CODE_HASH = A.codeFingerprint(REPO);
  const chains = [];
  for (let s = 1; s <= nSeeds; s++) for (const br of ['off', 'on']) {
    const eras = genChain(sc, key, s, br, nE);
    const id = `C-s${s}-${br}`;
    const j = {
      id, status: 'ok', env: { root: REPO, commit: 'tong-hop', dirty: false, codeHash: CODE_HASH,
                               probeHash: { 'probe-selection.js': 'tong-hop' }, driveHash: 'tong-hop' },
      perf: { msPerTick: 0 },
      report: {
        meta: { seed: s, mode: 'conquest', autoGod: br === 'on', maxTicks: L, config: {}, erasTarget: nE },
        eras: eras.map(e => ({ era: e.era, endTick: e.endTick, reason: e.reason, winner: e.winnerName })),
        probes: { selection: {
          ver: 'PS1', errN: 0, errs: [], check: { heroDeathUnknown: 0 }, gap: {},
          meta: { ver: 'PS1', mode: 'conquest', polMut: POL_MUT, heroMut: HERO_MUT,
                  polSpec: { piety: SPEC.piety.range }, heroSpec: { braveness: HSPEC.braveness.range },
                  hooks: { spawnUnit: 'boc', onHeroDeath: 'boc', nextEraPolicies: 'boc' } },
          eras } },
        probeErrors: { count: 0 }
      }
    };
    chains.push(A.chainFromResult(id, JSON.parse(JSON.stringify(j)), false, id + '.json'));
  }
  chains.sort((a, b) => (a.seed - b.seed) || a.branch.localeCompare(b.branch));
  return chains;
}

const SCEN = {
  'h0-dinho': { mode: 'hitch', noise: 0.05, heroKind: true },
  'h0-deu': { mode: 'uniform' },
  keo: { mode: 'hitch', noise: 0.05, heroKind: true, branches: { on: { mode: 'select', beta: KEO.beta, braveKill: KEO.braveKill } } }
};

// Gọi thẳng phaseA() — hàm ra phán quyết, cùng null và cùng Holm mà analyze() dùng — với spec
// dựng MỘT lần (bộ sinh có cùng meta cho mọi bộ). Bỏ Phase B, quỹ đạo và bảng theo cặp vì
// chúng không đổi p nào; kiểm cơ chế null (mechChecks) chạy ở mỗi bộ thứ 10 để bắt lệch giữa
// bộ sinh và mô hình mà không trả giá ở mọi bộ.
let SPEC_CACHE = null;
function runSets(name, from, n, nSim, nSimA2, outFile) {
  const sc = SCEN[name];
  if (!sc) throw new Error('kịch bản lạ: ' + name);
  for (let i = from; i < from + n; i++) {
    const t0 = Date.now();
    const chains = dataset(sc, `calib|${name}|${i}`, 10, 30);
    const warn = [];
    if (!SPEC_CACHE) SPEC_CACHE = A.buildSpec(chains, A.loadGameSpec(REPO), warn);
    const coChe = i % 10 === 0 ? A.mechChecks(chains, SPEC_CACHE) : null;
    const PA = A.phaseA(chains, SPEC_CACHE, { window: [21, 30], nSim, exploreNSim: nSim, nSimA2, genes: 'main', nullSalt: i + 1 }, warn);
    const row = { kb: name, i, giay: +((Date.now() - t0) / 1000).toFixed(1), nSim, nSimA2, loiCoChe: coChe ? coChe.loi : null,
                  phaHeThieu: PA.phaHe.buocThieu, dongDoi: { off: PA.dongDoiNguoiThang.off.dem, on: PA.dongDoiNguoiThang.on.dem },
                  t: {} };
    for (const c of PA.chinh) {
      row.t[c.key] = c.ket ? { p: c.ket.p, pH: c.pHolm, T: c.ket.T, E: c.ket.E_null, sd: c.ket.sd_null, goc: c.ket.tieuChiGoc.ket !== 'TROI',
                               p2: c.ketA2 ? c.ketA2.p : null, pH2: c.pHolmA2, E2: c.ketA2 ? c.ketA2.E_null : null } : null;
    }
    fs.appendFileSync(outFile, JSON.stringify(row) + '\n');
  }
}

// Dò cường độ: kéo = mean x(21..30) của kịch bản có chọn lọc trừ của cùng bộ sinh không chọn
// lọc, trung bình trên nSets × 10 hạt giống (nhánh bật). Mục tiêu ≈ σ (piety 0,072,
// braveness 0,080), tức "kéo cỡ một bước đột biến sau 20 kỷ nguyên".
function tune(nSets, which) {
  const winMean = (eras, f) => { let s = 0, n = 0; for (const e of eras) if (e.era >= 21 && e.era <= 30) { const v = f(e); if (v === v) { s += v; n++; } } return s / n; };
  const pol = (e) => e.policies.reduce((a, p) => a + p.g.piety, 0) / 4;
  const hero = (e) => e.heroes.length ? e.heroes.reduce((a, h) => a + h.g.braveness, 0) / e.heroes.length : NaN;
  const base = (sc) => {
    let sp = 0, sh = 0, n = 0;
    for (let i = 0; i < nSets; i++) for (let s = 1; s <= 10; s++) {
      const eras = genChain(sc, `tune|${i}`, s, 'on', 30);
      sp += winMean(eras, pol); sh += winMean(eras, hero); n++;
    }
    return [sp / n, sh / n];
  };
  // Mốc là ĐÚNG nhánh bật của `keo` với cường độ 0 (người thắng bốc theo exp(0·piety) = đều),
  // nên hiệu số chỉ là phần do chọn lọc, không lẫn phần đi nhờ.
  const [p0, h0] = base({ mode: 'select', beta: 0, heroKind: true });
  process.stdout.write(`cường độ 0 (người thắng đều): mean piety(21..30) ${p0.toFixed(4)} · braveness ${h0.toFixed(4)} · ${nSets} bộ × 10 hạt, nhánh bật\n`);
  if (which === 'keo') {
    const [p, h] = base({ mode: 'select', beta: KEO.beta, heroKind: true, braveKill: KEO.braveKill });
    process.stdout.write(`  KEO β=${KEO.beta}, braveKill=${KEO.braveKill}: piety kéo ${((p - p0) / 0.072).toFixed(2)}σ · braveness kéo ${((h - h0) / 0.080).toFixed(2)}σ\n`);
    return;
  }
  if (which !== 'brave') for (const beta of [1, 1.1, 1.2, 1.3, 2]) {
    const [p] = base({ mode: 'select', beta, heroKind: true });
    process.stdout.write(`  β=${beta}: piety kéo ${(p - p0).toFixed(4)} = ${((p - p0) / 0.072).toFixed(2)}σ\n`);
  }
  // braveSel (cộng thẳng vào fitness) KHÔNG dùng: phần lớn anh hùng chết già với cùng
  // fitness 18 + 0,5·kills, nên chỉ một khoản cộng 0,02 đã làm mọi ca hoà nghiêng về người
  // dũng cảm hơn và kéo 1,46σ (đo 2026-10-01). braveKill đi qua số mạng hạ, như game.
  if (which !== 'piety') for (const bk of [2, 3, 4, 5, 6]) {
    const [, h] = base({ mode: 'select', beta: 0, heroKind: true, braveKill: bk });
    process.stdout.write(`  braveKill=${bk}: braveness kéo ${(h - h0).toFixed(4)} = ${((h - h0) / 0.080).toFixed(2)}σ\n`);
  }
}

function summarize(files) {
  const rows = [];
  for (const f of files) for (const line of fs.readFileSync(f, 'utf8').split('\n')) if (line.trim()) rows.push(JSON.parse(line));
  const by = {};
  for (const r of rows) (by[r.kb] = by[r.kb] || []).push(r);
  const ci = (k, n) => {   // khoảng Wilson 95%
    if (!n) return '—';
    const p = k / n, z = 1.96, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
    return `${(100 * p).toFixed(1)}% [${Math.max(0, 100 * (c - h)).toFixed(1)}–${Math.min(100, 100 * (c + h)).toFixed(1)}]`;
  };
  for (const [kb, rs] of Object.entries(by)) {
    const n = rs.length;
    const keys = Object.keys(rs[0].t);
    process.stdout.write(`== ${kb}: ${n} bộ · lỗi cơ chế ${rs.filter(r => r.loiCoChe && r.loiCoChe.length).length} · bước phả hệ thiếu ${rs.reduce((a, r) => a + r.phaHeThieu, 0)} · trung bình ${(rs.reduce((a, r) => a + r.giay, 0) / n).toFixed(1)} s/bộ\n`);
    const dd = { orig: 0, m1: 0, m2: 0, rand: 0 };
    for (const r of rs) for (const br of ['off', 'on']) for (const k in dd) dd[k] += r.dongDoi[br][k] || 0;
    const tot = Object.values(dd).reduce((a, b) => a + b, 0);
    process.stdout.write(`   dòng dõi người thắng (gộp hai nhánh): ${Object.entries(dd).map(([k, v]) => `${k} ${(100 * v / tot).toFixed(1)}%`).join(' · ')}\n`);
    let any3 = 0, any2 = 0, holm3 = 0, holm2 = 0, pool3 = 0, pool2 = 0, poolN = 0;
    for (const k of keys) {
      const v = rs.map(r => r.t[k]).filter(Boolean);
      const k3 = v.filter(x => x.p < 0.05).length, k2 = v.filter(x => x.p2 < 0.05).length, kg = v.filter(x => x.goc).length;
      // z = (T − E_null)/sd_null của từng bộ. Null đúng thì z có trung bình ≈ 0 và độ lệch
      // chuẩn ≈ 1 qua các bộ; sd(z) > 1 rõ rệt là null hẹp hơn thực tế (kết luận dễ dãi).
      const zs = v.map(x => (x.T - x.E) / x.sd), z2 = v.map(x => (x.T - x.E2) / x.sd);
      const zbar = zs.reduce((a, b) => a + b, 0) / zs.length;
      const zsd = Math.sqrt(zs.reduce((a, b) => a + (b - zbar) * (b - zbar), 0) / Math.max(1, zs.length - 1));
      const z2bar = z2.reduce((a, b) => a + b, 0) / z2.length;
      process.stdout.write(`   ${k.padEnd(20)} A3 ${ci(k3, v.length).padEnd(22)} | A2 ${ci(k2, v.length).padEnd(22)} | tiêu chí gốc ${ci(kg, v.length).padEnd(22)} | z A3 tb ${zbar.toFixed(2)} dlc ${zsd.toFixed(2)} · (T−E_A2)/sd_A3 tb ${z2bar.toFixed(2)}\n`);
      pool3 += k3; pool2 += k2; poolN += v.length;
    }
    for (const r of rs) {
      const v = Object.values(r.t).filter(Boolean);
      if (v.some(x => x.p < 0.05)) any3++;
      if (v.some(x => x.p2 < 0.05)) any2++;
      if (v.some(x => x.pH < 0.05)) holm3++;
      if (v.some(x => x.pH2 < 0.05)) holm2++;
    }
    process.stdout.write(`   gộp 5 phép thử: A3 ${ci(pool3, poolN)} · A2 ${ci(pool2, poolN)}\n`);
    process.stdout.write(`   ít nhất 1/5 p<0,05: A3 ${ci(any3, n)} · A2 ${ci(any2, n)} | ít nhất 1/5 qua Holm: A3 ${ci(holm3, n)} · A2 ${ci(holm2, n)}\n`);
  }
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const opt = { sets: 200, from: 0, nsim: 1000, nsimA2: 500, out: null };
  const rest = [];
  for (let i = 1; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--sets') opt.sets = Number(argv[++i]);
    else if (k === '--from') opt.from = Number(argv[++i]);
    else if (k === '--nsim') opt.nsim = Number(argv[++i]);
    else if (k === '--nsim-a2') opt.nsimA2 = Number(argv[++i]);
    else if (k === '--out') opt.out = argv[++i];
    else rest.push(k);
  }
  if (cmd === 'run') {
    checkConstants();
    if (!rest[0] || !opt.out) { process.stderr.write('cần KỊCH_BẢN và --out FILE.jsonl\n'); process.exit(2); }
    runSets(rest[0], opt.from, opt.sets, opt.nsim, opt.nsimA2, path.resolve(opt.out));
  } else if (cmd === 'tune') { checkConstants(); tune(opt.sets === 200 ? 40 : opt.sets, rest[0] || 'all'); }
  else if (cmd === 'sum') summarize(rest);
  else { process.stderr.write('lệnh: run | tune | sum\n'); process.exit(2); }
}

if (require.main === module) main();
module.exports = { genChain, dataset, SCEN, sfc32, mkRand };
