#!/usr/bin/env node
'use strict';
// ============================================================
// analyze-selection.js — đọc kết quả headless-run có probe-selection.js, ra phán quyết
// Phase A và số liệu Phase B theo prereg.md (bản gốc + Sửa đổi A2/B2/A3, 2026-10-01)
// ============================================================
//   node .claude/analyze-selection.js DIR [--jobs jobs.json] [--window 21..30]
//        [--nsim 20000] [--explore-nsim 5000] [--genes all|main] [--code DIR_GAME]
//        [--out-json FILE] [--null-salt N] [--quiet]
//   node .claude/analyze-selection.js --selftest [--code DIR_GAME]
//
// Đọc mọi DIR/<id>.json (kết quả cuối, kể cả job 'failed' còn báo cáo) và DIR/<id>.partial.json
// khi chưa có tệp cuối, in bảng ra màn hình và ghi DIR/analysis.json — hoặc FILE nếu có
// --out-json, khi đó DIR chỉ được ĐỌC (dùng cho thư mục mà một lượt đo khác đang ghi). Dùng
// như module (require) thì không chạy gì, chỉ xuất các hàm cho bộ hiệu chuẩn
// (.claude/calib-selection.js).
//
// NGƯỠNG LÀ HẰNG SỐ Ở ĐÂY, không phải tham số dòng lệnh: chúng được viết ra TRƯỚC khi có
// số. --window và --nsim chỉ để chạy thử trên chuỗi ngắn hoặc cho nhanh; khác prereg thì
// mọi phán quyết mang nhãn LỆCH_PREREG.
//
// PHÁN QUYẾT PHASE A THEO SỬA ĐỔI A3: null THẢ GEN THEO PHẢ HỆ QUAN SÁT (gene-dropping).
// Giữ NGUYÊN phả hệ thật của từng chuỗi — người thắng, á quân, ô nào nhận suất orig/m1/m2/
// rand theo đúng thứ tự ô đã quan sát, ô nào nhận hạt anh hùng của ai, cấu trúc đời anh
// hùng của đúng ô ấy — rồi gieo lại RIÊNG gen đang thử bằng cơ chế game, xuất phát từ x(1)
// thật của bốn bộ lạc. Giả thuyết không: "gen này không ảnh hưởng ai thắng / ai thành kỷ
// lục". Dưới nó phả hệ độc lập với giá trị gen, nên đây là phân phối CÓ ĐIỀU KIỆN chính xác,
// kể cả khi người thắng lệch theo loại ô vì một gen KHÁC (đi nhờ). Bác bỏ nó nghĩa là chính
// gen ấy đổi được kết cục chọn lọc.
//
// Null A2 (người thắng/á quân bốc ĐỀU, bản trước của tệp này) vẫn chạy và in cạnh, nhãn
// "null cũ, nhạy với đi nhờ": nó kết luận "bị kéo" cho một gen TRUNG TÍNH mỗi khi người
// thắng lệch theo loại ô — với piety còn lệch CÓ HƯỚNG lên trên, vì range [0,1; 0,7] nằm
// lệch tâm trong bounds [0; 1] (phản biện thống kê đợt 2). Tiêu chí gốc (cùng dấu ở >= 80%
// hạt giống VÀ |trung vị Δ| > σ) in kèm, với tỉ lệ dương tính giả đo bằng CẢ HAI null.
//
// ĐÃ HIỆU CHUẨN — xem khối "HIỆU CHUẨN A3" ngay dưới PREREG (số đo và lệnh tái hiện).
// --selftest kiểm riêng hai mô hình null với đáp số giải tích / chuỗi dài.
//
// Năm điều dễ đọc sai, nên ghi thẳng vào đầu ra:
//   · Null A3 của gen chính sách là ĐÚNG cơ chế trên phả hệ quan sát (nextEraPolicies +
//     mutatePolicy + randomPolicy, kẹp theo bounds). Của braveness thì GẦN ĐÚNG: probe không
//     ghi id cha của từng anh hùng, nên quan hệ cha–con trong kỷ nguyên được SUY RA từ thứ tự
//     sinh/chết và fitness quan sát theo luật onHeroDeath; danh sách chỗ xấp xỉ nằm trong
//     analysis.json (phaseA.xapXiAnhHung).
//   · Phép kiểm cơ chế trên dữ liệu thật (mục "Kiểm cơ chế null") so mô hình với chính các
//     bước gieo gen probe đã ghi. Lệch ở đó thì p-value vô nghĩa, dù nó vẫn được in.
//   · Chiều LÊN/XUỐNG chỉ được đọc như hướng chọn lọc khi null A3 bác bỏ. Null A2 bác bỏ
//     một mình thì chỉ nói "người thắng không ngẫu nhiên", có thể vì gen khác.
//   · Null A3 giữ x(1) thật của bốn bộ lạc (theo A3) và giữ người thắng kỷ 1 trong phả hệ,
//     nên lần chọn ở bước 1 → 2 rơi vào CẢ quan sát lẫn null và không đo được. Phép thử
//     chỉ nhìn thấy chọn lọc ở các bước 2 → 3 … 29 → 30.
//   · Bước phả hệ mà probe không ghi đủ (thiếu seeded, loại ô lạ) được bốc ngẫu nhiên kiểu
//     A2 RIÊNG cho bước đó, đếm ở phaseA.phaHe và gắn cờ PHA_HE_THIEU lên phán quyết.
//   · Bảng 22 + 5 gen là THĂM DÒ (so sánh bội): ở 27 gen × 3 phép thử, vài ô p < 0,05
//     chỉ vì may là chuyện được chờ đợi. Holm chỉ áp cho năm phép thử chính.
// ============================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const PROBE = 'selection';
const REPO = path.resolve(__dirname, '..');
const PREREG = {
  window: [21, 30],
  seeds: 10,                 // A2 mục 1: hạt giống 1..10
  nSim: 20000,               // A2 mục 3
  alpha: 0.05,
  // PRNG của mô hình null. Cố định để hai lần chạy analyze trên cùng dữ liệu ra cùng p.
  nullSeed: 20261001,
  sigma: { piety: 0.072, braveness: 0.080 },
  gocSignFrac: 0.8,          // tiêu chí gốc của bản đánh giá, in kèm chứ không phán
  B1_rate: 0.10, B2_share: 0.60,
  B3_uncredited: 0.30, B3_single: 0.50, B3_frac: 0.25, B3_window: 1500,
  mandateGroup: 'G2_chua_ha_du_kinh_do',
  nullModel: 'A3_tha_gen_theo_pha_he_quan_sat',   // Sửa đổi A3: null phán quyết
  nullModelCu: 'A2_nguoi_thang_ngau_nhien'        // in để so, nhãn "null cũ, nhạy với đi nhờ"
};
const EXPLORE_NSIM = 5000;
const A2_LABEL = 'null cũ, nhạy với đi nhờ';

// ------------------------------------------------------------
// HIỆU CHUẨN A3 (2026-10-01) — .claude/calib-selection.js, bộ sinh VIẾT LẠI cơ chế game
// (không gọi hàm null nào ở đây), 10 hạt × 2 nhánh × 30 kỷ nguyên mỗi bộ, gọi thẳng phaseA()
// với nSim 1.000 cho null A3 và 500 cho null A2, hạt PRNG null trộn chỉ số bộ (salt = chỉ số
// bộ + 1). Số dưới đây chép từ `calib-selection.js sum`; chạy lại đúng lệnh ra đúng số (PRNG
// có hạt ở cả bộ sinh lẫn null). Ngoặc vuông là khoảng Wilson 95%.
//   · H0 CÓ đi nhờ (kịch bản h0-dinho, bộ 0..199): người thắng = bộ lạc có gen ẩn cao nhất,
//     nên dòng dõi người thắng là orig 39,8% · m1 33,0% · m2 25,6% · rand 1,6% (null A2 giả
//     định 25% mỗi loại); piety và braveness trung tính. Tỉ lệ "bị kéo" (p < 0,05):
//                          null A3 (phán)       null A2 (cũ)         tiêu chí gốc
//       piety T1 tắt       7,0% [4,2–11,4]      40,5% [33,9–47,4]    9,0%
//       piety T1 bật       5,0% [2,7–9,0]       41,0% [34,4–47,9]    8,5%
//       piety T2           3,0% [1,4–6,4]       34,0% [27,8–40,8]    7,5%
//       braveness T1 tắt   9,0% [5,8–13,8]      37,0% [30,6–43,9]    12,0%
//       braveness T1 bật   4,0% [2,0–7,7]       28,0% [22,2–34,6]    9,5%
//       gộp 5 phép thử     5,6% [4,3–7,2]       36,1% [33,2–39,1]
//     Ít nhất 1/5 phép thử: A3 25,0%, A2 85,5%; ít nhất 1/5 còn dưới 0,05 sau Holm: A3 8,0%
//     [5,0–12,6], A2 70,5%. z = (T − E_null)/sd_null của A3 có độ lệch chuẩn 0,92–1,08 qua
//     200 bộ (null đúng thì ≈ 1). Null A2 lệch CÓ HƯỚNG ở piety: T − E_A2 trung bình +0,31 và
//     +0,36 sd ở hai nhánh T1, đúng chiều phản biện đợt 2 dự báo.
//   · Kéo THẬT cỡ 1σ sau 20 kỷ nguyên (kịch bản keo, bộ 0..99; chỉ nhánh bật: người thắng
//     bốc theo exp(1,3·piety) → kéo 1,07σ, số mạng anh hùng hạ ∝ exp(3,7·(braveness − 0,5))
//     → kéo 1,04σ, đo bằng `tune keo` 40 bộ × 10 hạt). CÔNG SUẤT của null A3 ở 10 hạt giống:
//     piety T1 bật 69,0% [59,4–77,2] · piety T2 30,0% [21,9–39,6] · braveness T1 bật 40,0%
//     [30,9–49,8]. Hai phép thử nhánh tắt (không kéo) ra 5,0% và 5,0%. Null A2 ra 73% · 51% ·
//     49% ở ba phép thử có kéo nhưng cũng 33–34% ở hai phép thử không kéo, nên "công suất"
//     của nó phần lớn là dương tính giả.
//   Lệnh: với w = 0..9, `node .claude/calib-selection.js run h0-dinho --sets 20 --from $((w*20))
//   --nsim 1000 --nsim-a2 500 --out calib/h0-w$w.jsonl` và `... run keo --sets 10 --from
//   $((w*10)) ... --out calib/keo-w$w.jsonl`; rồi `node .claude/calib-selection.js sum calib/*.jsonl`.
// ------------------------------------------------------------
const MAIN_TESTS = [
  ['piety', 'thu1', 'off'], ['piety', 'thu1', 'on'], ['piety', 'thu2', null],
  ['braveness', 'thu1', 'off'], ['braveness', 'thu1', 'on']
];

// ------------------------------------------------------------
function parseArgs(argv) {
  const a = { dir: null, window: PREREG.window.slice(), quiet: false, jobs: null, code: null,
              nSim: PREREG.nSim, exploreNSim: EXPLORE_NSIM, genes: 'all', selftest: false,
              outJson: null, nullSalt: 0 };
  const int = (k, v) => { const n = Number(v); if (!(Number.isInteger(n) && n >= 100)) die(`${k} cần số nguyên >= 100`); return n; };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--window') {
      const m = String(argv[++i] || '').match(/^(\d+)\.\.(\d+)$/);
      if (!m) die('--window cần dạng a..b, ví dụ 21..30');
      a.window = [Number(m[1]), Number(m[2])];
      if (!(a.window[0] >= 2 && a.window[1] >= a.window[0])) die('--window: cần 2 <= a <= b (kỷ nguyên 1 là mốc x(1))');
    } else if (k === '--quiet') a.quiet = true;
    else if (k === '--jobs') a.jobs = argv[++i] || die('--jobs thiếu đường dẫn');
    else if (k === '--code') a.code = argv[++i] || die('--code thiếu đường dẫn');
    else if (k === '--nsim') a.nSim = int(k, argv[++i]);
    else if (k === '--explore-nsim') a.exploreNSim = int(k, argv[++i]);
    else if (k === '--genes') { a.genes = argv[++i]; if (a.genes !== 'all' && a.genes !== 'main') die('--genes: all hoặc main'); }
    else if (k === '--selftest') a.selftest = true;
    else if (k === '--out-json') a.outJson = argv[++i] || die('--out-json thiếu đường dẫn');
    else if (k === '--null-salt') {
      const n = Number(argv[++i]);
      if (!(Number.isInteger(n) && n >= 0)) die('--null-salt cần số nguyên >= 0');
      a.nullSalt = n;
    }
    else if (k === '-h' || k === '--help') {
      process.stdout.write('node .claude/analyze-selection.js DIR [--jobs jobs.json] [--window 21..30] [--nsim 20000]\n' +
        '     [--explore-nsim 5000] [--genes all|main] [--code DIR_GAME] [--out-json FILE] [--null-salt N] [--quiet]\n' +
        'node .claude/analyze-selection.js --selftest [--code DIR_GAME]\n');
      process.exit(0);
    } else if (!a.dir) a.dir = k;
    else die('không hiểu tham số ' + k);
  }
  if (!a.dir && !a.selftest) die('thiếu DIR');
  return a;
}
function die(m) { process.stderr.write('analyze-selection: ' + m + '\n'); process.exit(2); }

const isNum = (x) => typeof x === 'number' && isFinite(x);
const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
function median(a) {
  const v = a.filter(isNum).sort((x, y) => x - y);
  if (!v.length) return null;
  const h = v.length >> 1;
  return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2;
}
function sdOf(a) {
  const v = a.filter(isNum); if (v.length < 2) return null;
  const m = v.reduce((s, x) => s + x, 0) / v.length;
  return Math.sqrt(v.reduce((s, x) => s + (x - m) * (x - m), 0) / (v.length - 1));
}
const rd = (x, d) => isNum(x) ? +x.toFixed(d === undefined ? 4 : d) : null;
const pct = (n, d) => d > 0 ? +(100 * n / d).toFixed(1) : null;
const bump = (o, k, n) => { o[k] = (o[k] || 0) + (n === undefined ? 1 : n); };
const num0 = (x) => isNum(x) ? x : 0;

// ------------------------------------------------------------
// PRNG CÓ HẠT GIỐNG — cùng mulberry32 với drive.js. Gauss là Box–Muller như gauss() của
// game (02-state-util.js:204) nhưng giữ cả nhánh sin: cùng phân phối, nhanh gấp đôi.
// ------------------------------------------------------------
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function makeRng(seed) {
  const u = mulberry32(seed >>> 0);
  let spare = NaN;
  return {
    u,
    gauss() {
      if (spare === spare) { const s = spare; spare = NaN; return s; }
      let a = 0, b = 0;
      while (a === 0) a = u();
      while (b === 0) b = u();
      const r = Math.sqrt(-2 * Math.log(a)), th = 2 * Math.PI * b;
      spare = r * Math.sin(th);
      return r * Math.cos(th);
    }
  };
}
function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
// Hạt PRNG của từng lần chạy null. Null A2 giữ ĐÚNG hạt của bản trước (salt 0), để p của nó
// so được với các lần chạy cũ; null A3 có không gian hạt riêng. `salt` = 0 khi phân tích
// dữ liệu thật. KHI HIỆU CHUẨN thì salt = chỉ số bộ dữ liệu (--null-salt / opt.nullSalt):
// cùng một hạt cho mọi bộ nghĩa là mọi bộ dùng CHUNG một dãy số ngẫu nhiên của null, nên p
// của các bộ tương quan với nhau và tỉ lệ "bị kéo" đếm được trên 200 bộ có sai số lớn hơn
// sai số nhị thức mà người đọc sẽ ngầm dùng.
function seedFor(model, kind, g, salt) {
  let s = model === 'a2' ? (PREREG.nullSeed ^ fnv1a(kind + ':' + g)) : (PREREG.nullSeed ^ fnv1a('A3:' + kind + ':' + g));
  if (salt) s ^= fnv1a('salt:' + salt);
  return s >>> 0;
}

// ------------------------------------------------------------
// THÔNG SỐ GEN — range và hằng đột biến lấy từ meta probe (thứ ĐÃ chạy); bounds không có
// trong meta nên đọc js/04-genes.js của đúng cây mã đã chạy (env.root), bằng vm. Không
// chép tay số nào: chép tay là cách một bản null lệch với game mà không ai thấy.
// ------------------------------------------------------------
function loadGameSpec(root) {
  const out = { root, POLICY_SPEC: null, HERO_GENE_SPEC: null, polMut: null, heroMut: null, err: [] };
  const noop = () => {};
  const ctx = { console: { log: noop, warn: noop, error: noop, info: noop },
                localStorage: { getItem: () => null, setItem: noop }, navigator: { language: 'vi' }, document: {} };
  ctx.window = ctx;
  vm.createContext(ctx);
  const run = (f) => vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
  // 04-genes.js chỉ có literal ở top-level nên đứng một mình được; nạp nó trước để
  // một lỗi ở tệp config không kéo theo mất bounds.
  try {
    run('04-genes.js');
    const s = vm.runInContext('JSON.stringify({ P: POLICY_SPEC, H: HERO_GENE_SPEC })', ctx);
    const o = JSON.parse(s);
    out.POLICY_SPEC = o.P; out.HERO_GENE_SPEC = o.H;
  } catch (e) { out.err.push('04-genes.js: ' + e.message); }
  try {
    for (const f of ['00-i18n.js', '01a-config.js', '01b-config.js', '01c-config.js', '01d-config.js', '01e-config.js']) run(f);
    const s = vm.runInContext('JSON.stringify([CONFIG.ERA.POLICY_MUTATION, CONFIG.HERO.MUTATION])', ctx);
    [out.polMut, out.heroMut] = JSON.parse(s);
  } catch (e) { out.err.push('config: ' + e.message); }
  return out;
}

// Dấu vân mã — CHÉP ĐÚNG hàm codeFingerprint() của headless-run.js (tệp đó không xuất hàm,
// require nó là chạy cả bộ lái). Hai bản phải băm ra cùng một chuỗi hex cho cùng một gốc;
// kiểm bằng `node .claude/headless-run.js --print-hash --root GỐC` (2026-10-01: trùng ở repo
// và ở bản chụp snapA của Phase A, 8d96814ac014…). Dùng để chứng minh bounds đọc bằng vm ở
// gốc này đến từ ĐÚNG bản mã mà các chuỗi đã chạy.
function codeFingerprint(root) {
  let js = [];
  try {
    js = fs.readdirSync(path.join(root, 'js'))
      .filter(n => n.endsWith('.js') && !n.startsWith('.'))
      .filter(n => { try { return fs.statSync(path.join(root, 'js', n)).isFile(); } catch (e) { return false; } })
      .map(n => 'js/' + n);
  } catch (e) { /* không có js/ thì dấu vẫn tính, và sẽ khác mọi bản thật */ }
  const files = ['civilization.html', 'css/game.css'].concat(js).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const h = crypto.createHash('sha256');
  for (const rel of files) {
    let buf = null;
    try { buf = fs.readFileSync(path.join(root, rel)); } catch (e) { }
    h.update(`${rel}\0${buf ? buf.length : -1}\0`);
    if (buf) h.update(buf);
  }
  return h.digest('hex');
}

function pickCodeRoot(chains, opt, warn) {
  if (opt.code) return path.resolve(opt.code);
  const roots = [...new Set(chains.map(c => c.env && c.env.root).filter(Boolean))];
  if (roots.length > 1) warn.push(`các chuỗi chạy từ ${roots.length} gốc mã khác nhau: ${roots.join(' · ')} — bounds đọc từ gốc đầu tiên`);
  const r = roots[0];
  if (r && fs.existsSync(path.join(r, 'js', '04-genes.js'))) return r;
  if (r) warn.push(`gốc mã đã chạy ${r} không còn js/04-genes.js — bounds đọc từ ${REPO}, có thể KHÁC bản đã đo`);
  return REPO;
}

// gs = { lo, hi, blo, bhi, span, sd } cho một gen.
function buildSpec(chains, game, warn) {
  const m = (chains.find(c => c.P && c.P.meta) || {}).P;
  const meta = m && m.meta;
  for (const e of game.err) warn.push('nạp mã game bằng vm: ' + e);
  const polMut = meta ? meta.polMut : game.polMut;
  const heroMut = meta ? meta.heroMut : game.heroMut;
  if (!meta) warn.push('không chuỗi nào có meta probe — range và hằng đột biến lấy từ mã game, không phải từ lượt đã chạy');
  if (meta && isNum(game.polMut) && (game.polMut !== meta.polMut || game.heroMut !== meta.heroMut)) {
    warn.push(`hằng đột biến ở ${game.root} (${game.polMut}/${game.heroMut}) KHÁC meta probe (${meta.polMut}/${meta.heroMut}) — mã đang đọc không phải mã đã chạy`);
  }
  if (!isNum(polMut) || !isNum(heroMut)) return null;
  const mk = (metaSpec, jsSpec, mut, kind) => {
    const o = {};
    const names = metaSpec ? Object.keys(metaSpec) : Object.keys(jsSpec || {});
    for (const g of names) {
      const js = jsSpec && jsSpec[g];
      const range = metaSpec ? metaSpec[g] : js && js.range;
      if (!js || !js.bounds) { warn.push(`${kind}:${g}: không đọc được bounds từ mã game — bỏ gen này khỏi Phase A`); continue; }
      if (js.range && (js.range[0] !== range[0] || js.range[1] !== range[1])) {
        warn.push(`${kind}:${g}: range trong mã [${js.range}] KHÁC meta [${range}] — mã đang đọc không phải mã đã chạy`);
      }
      const span = range[1] - range[0];
      o[g] = { lo: range[0], hi: range[1], blo: js.bounds[0], bhi: js.bounds[1], span, sd: mut * span };
    }
    return o;
  };
  const pol = mk(meta && meta.polSpec, game.POLICY_SPEC, polMut, 'pol');
  const hero = mk(meta && meta.heroSpec, game.HERO_GENE_SPEC, heroMut, 'hero');
  // Bounds không có trong meta probe nên LUÔN đọc từ js/ của game.root. Băm gốc ấy theo
  // đúng codeFingerprint của headless-run và so với codeHash các chuỗi mang theo: khác thì
  // bounds có thể không phải bounds đã chạy (ví dụ --code trỏ vào repo đang được sửa trong
  // khi các chuỗi chạy trên một bản chụp).
  const rootHash = codeFingerprint(game.root);
  const runHashes = [...new Set(chains.map(c => c.env && c.env.codeHash).filter(Boolean))];
  let rootHashKhop = null;
  if (!runHashes.length) warn.push(`bounds đọc từ ${game.root} (codeHash ${rootHash.slice(0, 12)}) nhưng không chuỗi nào mang env.codeHash — không chứng minh được đó là bản mã đã chạy`);
  else {
    rootHashKhop = runHashes.length === 1 && runHashes[0] === rootHash;
    if (!rootHashKhop) warn.push(`bounds đọc từ ${game.root} có codeHash ${rootHash.slice(0, 12)} KHÁC codeHash các chuỗi (${runHashes.map(h => String(h).slice(0, 12)).join(' · ')}) — mã đang đọc không phải mã đã chạy`);
  }
  const kiem = {};
  for (const [g, gs, mut, label] of [['piety', pol.piety, polMut, 'ERA.POLICY_MUTATION'], ['braveness', hero.braveness, heroMut, 'HERO.MUTATION']]) {
    if (!gs) continue;
    kiem[g] = { prereg: PREREG.sigma[g], tuCONFIG: rd(gs.sd, 6), cachTinh: `${label} ${mut} × (${gs.hi} − ${gs.lo})` };
    kiem[g].khop = Math.abs(kiem[g].prereg - kiem[g].tuCONFIG) < 1e-9;
    if (!kiem[g].khop) warn.push(`σ ${g} từ CONFIG = ${kiem[g].tuCONFIG} KHÁC prereg ${kiem[g].prereg} — tiêu chí gốc vẫn dùng số prereg`);
  }
  for (const c of chains) {
    const mm = c.P && c.P.meta;
    if (mm && meta && (mm.polMut !== meta.polMut || mm.heroMut !== meta.heroMut)) warn.push(`${c.id}: hằng đột biến khác chuỗi đầu`);
  }
  return { pol, hero, polMut, heroMut, kiem, codeRoot: game.root, codeRootHash: rootHash, codeRootHashKhop: rootHashKhop,
           nguon: { range: meta ? 'meta probe' : 'js/ của ' + game.root, hangDotBien: meta ? 'meta probe' : 'js/ của ' + game.root, bounds: 'js/04-genes.js của ' + game.root } };
}

// ------------------------------------------------------------
// NẠP
// ------------------------------------------------------------
function codeHashOf(j) {
  const e = j && j.env;
  return (e && (e.codeHash || (e.code && e.code.hash))) || (j && j.codeHash) || null;
}

function load(dir) {
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json') && f !== 'analysis.json' && !f.includes('.tmp-'));
  const byId = new Map();
  const skipped = [];
  for (const f of files) {
    const partial = f.endsWith('.partial.json');
    const id = partial ? f.slice(0, -'.partial.json'.length) : f.slice(0, -'.json'.length);
    let j;
    try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); }
    catch (e) { skipped.push({ id, file: f, why: 'JSON hỏng: ' + e.message.slice(0, 80) }); continue; }
    if (!j || !j.report) {
      // determinism.json, bench.json... không phải job; job hỏng không có báo cáo thì có `status`.
      if (j && j.status) skipped.push({ id, file: f, why: `status '${j.status}' nhưng không có report${j.error ? ' (' + j.error.kind + ': ' + String(j.error.message).slice(0, 100) + ')' : ''}` });
      continue;
    }
    if (!j.report.probes || !(PROBE in j.report.probes)) { skipped.push({ id, file: f, why: `report không có probe '${PROBE}'` }); continue; }
    const prev = byId.get(id);
    // Tệp cuối thắng tệp partial: headless-run xoá partial khi ghi xong, nhưng một lần
    // chạy lại có thể để cả hai nằm cạnh nhau.
    if (!prev || (prev.partial && !partial)) byId.set(id, { j, partial, file: f });
  }
  const chains = [];
  for (const [id, { j, partial, file }] of byId) chains.push(chainFromResult(id, j, partial, file));
  chains.sort((a, b) => (a.seed - b.seed) || a.branch.localeCompare(b.branch));
  return { chains, skipped };
}

// probeHash là object { đường dẫn probe: sha256 }; gộp thành một chuỗi khoá ổn định để đếm.
function probeHashKey(ph) {
  if (!ph || typeof ph !== 'object') return null;
  const ks = Object.keys(ph).sort();
  return ks.length ? ks.map(k => path.basename(k) + '=' + String(ph[k]).slice(0, 16)).join(',') : null;
}

// Một tệp kết quả của headless-run → một chuỗi. Tách khỏi load() để bộ hiệu chuẩn dựng
// chuỗi từ object trong bộ nhớ bằng ĐÚNG đường đọc này.
function chainFromResult(id, j, partial, file) {
  const rep = j.report;
  const P = rep.probes[PROBE] || {};
  const meta = rep.meta || {};
  const env = j.env || {};
  return {
    id, file: file || null, source: partial ? 'partial' : (j.status === 'ok' ? 'final' : 'failed'),
    status: j.status, error: j.error || null,
    seed: meta.seed, branch: meta.autoGod ? 'on' : 'off', autoGod: !!meta.autoGod,
    maxTicks: meta.maxTicks, mode: meta.mode, erasTarget: meta.erasTarget,
    env: { commit: env.commit === undefined ? null : env.commit, dirty: env.dirty, dirtyFiles: env.dirtyFiles, root: env.root,
           codeHash: codeHashOf(j), probeHash: env.probeHash || null, probeHashKey: probeHashKey(env.probeHash),
           driveHash: env.driveHash || null },
    perf: j.perf || null,
    driveEras: rep.eras || [],
    probeErrors: rep.probeErrors ? rep.probeErrors.count : null,
    P, eras: (P.eras || []).slice().sort((a, b) => a.era - b.era)
  };
}

function readJobs(file) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { die(`--jobs ${file}: ${e.message}`); }
  if (!Array.isArray(raw)) die('--jobs: tệp phải là một mảng job');
  return raw.map(j => ({ id: j.id, seed: j.seed === undefined ? null : j.seed, autoGod: !!j.autoGod,
                         eras: j.eras === undefined ? 1 : j.eras, maxTicks: j.maxTicks === undefined ? 30000 : j.maxTicks,
                         mode: j.mode || 'conquest' }));
}

// ------------------------------------------------------------
// CHẤT LƯỢNG DỮ LIỆU
// ------------------------------------------------------------
function quality(chains, skipped, jobs) {
  const rows = [];
  const warn = [];
  for (const c of chains) {
    const hooks = (c.P.meta && c.P.meta.hooks) || {};
    const badHooks = Object.entries(hooks).filter(([k, v]) => v === 'khong_co' || v === -1 || v === 0).map(([k]) => k);
    const eraAuto = c.eras.filter(e => e.autoGod !== c.autoGod).length;
    const maxT = c.eras.filter(e => e.maxTicks !== c.maxTicks).length;
    const check = c.P.check || {};
    const checkBad = Object.entries(check).filter(([k, v]) => v > 0 && k !== 'hitOnDead');
    // Bộ lái và probe phải kể CÙNG một câu chuyện về từng kỷ nguyên.
    let driveMismatch = 0;
    for (const e of c.eras) {
      const d = c.driveEras.find(x => x.era === e.era);
      if (!d || d.endTick !== e.endTick || d.reason !== e.reason) driveMismatch++;
    }
    // Lỗi hồi chiêu autoGod kéo sang kỷ nguyên sau (phản biện đợt 1: hạt 1 thi triển tự
    // động 16 → 0 → 0 lần qua ba kỷ nguyên). Bản sửa đặt lại lastAutoGodTick mỗi kỷ
    // nguyên; một kỷ nguyên nhánh bật mà 0 lần tự động là dấu hiệu lỗi quay lại.
    const autoZero = c.autoGod ? c.eras.filter(e => Object.values(e.pow || {}).reduce((s, o) => s + num0(o && o.auto), 0) === 0) : [];
    rows.push({ id: c.id, seed: c.seed, nhanh: c.branch, nguon: c.source, kyNguyen: c.eras.length,
                mucTieu: c.erasTarget, probeErrors: c.probeErrors, errN: c.P.errN || 0,
                tuKiem: check, hookHong: badHooks, lechAutoGod: eraAuto, lechMaxTicks: maxT,
                lechBoLai: driveMismatch, autoBangKhong: autoZero.map(e => e.era),
                msPerTick: c.perf ? c.perf.msPerTick : null,
                commit: c.env ? (c.env.commit + (c.env.dirty ? '+dirty' : '')) : null,
                codeHash: c.env.codeHash || null, probeHash: c.env.probeHashKey || null, driveHash: c.env.driveHash || null });
    if (c.probeErrors || c.P.errN) warn.push(`${c.id}: probe nuốt ${c.probeErrors || 0} lỗi bộ lái + ${c.P.errN || 0} lỗi probe — ${JSON.stringify((c.P.errs || []).slice(0, 2))}`);
    if (badHooks.length) warn.push(`${c.id}: hook KHÔNG bọc được: ${badHooks.join(', ')} — số liệu phần đó vô giá trị`);
    if (eraAuto) warn.push(`${c.id}: ${eraAuto} kỷ nguyên có autoGod khác nhánh`);
    if (maxT) warn.push(`${c.id}: ${maxT} kỷ nguyên có MAX_TICKS khác ${c.maxTicks} (bẫy ô tuneEraTicks)`);
    if (c.maxTicks !== 30000) warn.push(`${c.id}: maxTicks = ${c.maxTicks}, prereg đặt 30.000`);
    if (checkBad.length) warn.push(`${c.id}: tự kiểm khác 0: ${JSON.stringify(Object.fromEntries(checkBad))}`);
    if (driveMismatch) warn.push(`${c.id}: ${driveMismatch} kỷ nguyên probe và bộ lái lệch nhau (endTick/lý do)`);
    if (autoZero.length) warn.push(`${c.id}: nhánh BẬT nhưng ${autoZero.length}/${c.eras.length} kỷ nguyên có tổng pow.*.auto = 0 (kỷ nguyên ${autoZero.map(e => e.era + '@' + e.endTick + 't').join(',')}) — dấu hiệu lỗi hồi chiêu autoGod quay lại`);
    if (c.source !== 'final') warn.push(`${c.id}: nguồn '${c.source}'${c.error ? ' (' + c.error.kind + ': ' + String(c.error.message).slice(0, 120) + ')' : ''}, ${c.eras.length}/${c.erasTarget} kỷ nguyên`);
  }
  const commits = new Set(rows.map(r => r.commit));
  if (commits.size > 1) warn.push(`các chuỗi chạy trên ${commits.size} commit khác nhau: ${[...commits].join(' · ')}`);

  // codeHash: bằng chứng duy nhất rằng 20 chuỗi đo CÙNG một bản mã. commit + cờ dirty
  // không đủ: chạy từ một bản chép ngoài git thì cả hai là null ở mọi chuỗi và trông
  // y như "khớp" (phản biện đợt 1, headless-run.js:145).
  const hashes = {};
  for (const r of rows) bump(hashes, r.codeHash || '(thiếu)');
  const missing = rows.filter(r => !r.codeHash).map(r => r.id);
  if (missing.length) warn.push(`THIẾU env.codeHash ở ${missing.length}/${rows.length} chuỗi (${missing.join(', ')}) — không chứng minh được các chuỗi đo cùng bản mã`);
  const distinct = Object.keys(hashes).filter(k => k !== '(thiếu)');
  if (distinct.length > 1) warn.push(`env.codeHash KHÁC NHAU giữa các chuỗi: ${Object.entries(hashes).map(([k, n]) => k + ' ×' + n).join(' · ')}`);

  // Cùng khuôn cho probe và bộ lái: probe là thứ ghi số, drive.js là thứ thay Math.random.
  // Hai chuỗi cùng codeHash mà khác probe thì không đo cùng một thứ; khác drive.js thì cùng
  // hạt giống không còn là cùng một ván.
  const extra = {};
  for (const [key, label] of [['probeHash', 'env.probeHash'], ['driveHash', 'env.driveHash']]) {
    const hs = {};
    for (const r of rows) bump(hs, r[key] || '(thiếu)');
    extra[key] = hs;
    const miss = rows.filter(r => !r[key]).map(r => r.id);
    if (miss.length) warn.push(`THIẾU ${label} ở ${miss.length}/${rows.length} chuỗi (${miss.join(', ')}) — không chứng minh được các chuỗi dùng cùng ${key === 'probeHash' ? 'probe' : 'bộ lái'}`);
    const dk = Object.keys(hs).filter(k => k !== '(thiếu)');
    if (dk.length > 1) warn.push(`${label} KHÁC NHAU giữa các chuỗi: ${Object.entries(hs).map(([k, n]) => String(k).slice(0, 40) + ' ×' + n).join(' · ')}`);
  }

  for (const s of skipped) warn.push(`bỏ qua tệp ${s.file}: ${s.why}`);
  const jobCheck = { soJob: null, thieu: [], ngoaiJobs: [], lech: [] };
  if (jobs) {
    jobCheck.soJob = jobs.length;
    const have = new Map(chains.map(c => [c.id, c]));
    for (const j of jobs) {
      const c = have.get(j.id);
      if (!c) {
        const sk = skipped.find(s => s.id === j.id);
        jobCheck.thieu.push(j.id);
        warn.push(`THIẾU BÁO CÁO: job ${j.id} (seed ${j.seed}, autoGod ${j.autoGod}) không có kết quả nào đọc được${sk ? ' — ' + sk.why : ' — không có tệp <id>.json lẫn <id>.partial.json'}`);
        continue;
      }
      const bad = [];
      if (c.seed !== j.seed) bad.push(`seed ${c.seed}≠${j.seed}`);
      if (c.autoGod !== j.autoGod) bad.push(`autoGod ${c.autoGod}≠${j.autoGod}`);
      if (c.maxTicks !== j.maxTicks) bad.push(`maxTicks ${c.maxTicks}≠${j.maxTicks}`);
      if (c.erasTarget !== j.eras) bad.push(`eras ${c.erasTarget}≠${j.eras}`);
      if (c.mode !== j.mode) bad.push(`mode ${c.mode}≠${j.mode}`);
      if (bad.length) { jobCheck.lech.push({ id: j.id, bad }); warn.push(`${j.id}: báo cáo lệch jobs.json: ${bad.join(', ')}`); }
    }
    const ids = new Set(jobs.map(j => j.id));
    for (const c of chains) if (!ids.has(c.id)) { jobCheck.ngoaiJobs.push(c.id); warn.push(`${c.id}: có báo cáo nhưng không có trong jobs.json — vẫn được tính`); }
  }
  return { rows, warn, codeHash: hashes, probeHash: extra.probeHash, driveHash: extra.driveHash, jobCheck };
}

// ------------------------------------------------------------
// KIỂM CƠ CHẾ NULL TRÊN DỮ LIỆU THẬT
// ------------------------------------------------------------
// Mô hình null giả định đúng năm điều về luật gieo gen. Probe ghi đủ dữ liệu để kiểm
// từng điều trên chính các kỷ nguyên đã chạy, nên kiểm ở đây chứ không tin vào việc đọc
// mã: (1) ô gieo i thành chính sách của bộ lạc i kỷ nguyên sau, (2) suất 'orig' là chính
// sách LÚC ĐẦU kỷ nguyên của người thắng — tức chính sách không đổi giữa kỷ nguyên, (3)
// bước đột biến chuẩn hoá có độ lệch chuẩn 1, (4) suất rand rải đều trong range, (5) hạt
// anh hùng là kỷ lục fitness theo luật `>` chặt trong số anh hùng ĐÃ CHẾT, và mỗi đời sau
// một cái chết là đột biến từ kỷ lục ấy.
function recordBest(heroes) {
  // Trả hạt giống anh hùng của MỘT bộ lạc lúc đóng kỷ nguyên theo đúng luật
  // onHeroDeath + bestHero: kỷ lục `>` chặt trong số anh hùng đã chết, không có ai chết
  // thì là gen đầu kỷ nguyên (line.genes chỉ đổi khi có người chết).
  const ev = [];
  heroes.forEach((h, k) => { ev.push([h.born, 1, k]); if (h.died !== null && h.died !== undefined) ev.push([h.died, 0, k]); });
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let best = null, bestFit = -Infinity;
  const afterDeath = [];   // [anh hùng sinh ngay sau một cái chết, gen kỷ lục lúc đó]
  let pending = null;
  for (const [t, isBirth, k] of ev) {
    const h = heroes[k];
    if (isBirth) { if (pending) { afterDeath.push([h, pending]); pending = null; } continue; }
    const f = num0(h.fit);
    if (best === null || f > bestFit) { best = h; bestFit = f; }
    pending = best;
  }
  return { best, afterDeath };
}

function mechChecks(chains, spec) {
  const R = { gieoSangKySau: { n: 0, lech: 0 }, origLaNguoiThang: { n: 0, lech: 0 },
              zChinhSach: [], uRand: [], uRandNgoai: 0,
              hatAnhHung: { n: 0, lech: 0 }, zAnhHungQuaKy: [], uAnhHungRand: [], dauKyAnhHung: { n: 0, lech: 0 },
              zAnhHungTrongKy: [], nguoiThang: { n: 0, lech: 0 } };
  if (!spec) return null;
  const P = spec.pol, H = spec.hero;
  // Lọc theo CHA chứ không theo con: cha cách bounds >= 4σ thì xác suất con bị kẹp
  // < 3e-5, nên z không bị cắt đuôi. Lọc theo con (bỏ con nằm đúng trên bounds) thì cắt
  // mất đúng phần đuôi phía bounds — towerTarget có range[0] = bounds[0] = 0 nên lệch hẳn.
  const inside = (parent, gs) => parent > gs.blo + 4 * gs.sd && parent < gs.bhi - 4 * gs.sd;
  const same = (a, b, sp) => Object.keys(sp).every(g => !isNum(a && a[g]) || !isNum(b && b[g]) || Math.abs(a[g] - b[g]) < 1e-9);
  for (const c of chains) {
    const byEra = new Map(c.eras.map(e => [e.era, e]));
    for (const e of c.eras) {
      // (5b) trong kỷ nguyên: đời đầu mang đúng gen đầu kỷ, đời sau một cái chết = đột biến kỷ lục
      for (let t = 0; t < 4; t++) {
        const hs = (e.heroes || []).filter(h => h.t === t).sort((a, b) => a.born - b.born);
        const start = (e.heroLineStart || []).find(x => x.t === t);
        const rb = recordBest(hs);
        const firstDeath = hs.filter(h => isNum(h.died)).reduce((m, h) => Math.min(m, h.died), Infinity);
        for (const h of hs) if (h.born < firstDeath && start) {
          R.dauKyAnhHung.n++; if (!same(h.g, start.g, H)) R.dauKyAnhHung.lech++;
        }
        for (const [child, parent] of rb.afterDeath) for (const g in H) {
          const x = child.g[g], p = parent.g[g];
          if (isNum(x) && isNum(p) && inside(p, H[g])) R.zAnhHungTrongKy.push((x - p) / H[g].sd);
        }
      }
      const S = e.seeded;
      if (!S || !S.slots) continue;
      const nx = byEra.get(e.era + 1);
      if (nx) S.slots.forEach((s, i) => {
        R.gieoSangKySau.n++;
        const p = (nx.policies || []).find(x => x.t === i);
        if (!p || !same(s.g, p.g, P)) R.gieoSangKySau.lech++;
      });
      const W = S.parents && S.parents.winner, RU = S.parents && S.parents.runnerUp;
      if (isNum(e.winnerId) && isNum(W)) { R.nguoiThang.n++; if (e.winnerId !== W) R.nguoiThang.lech++; }
      const wp = (e.policies || []).find(p => p.t === W), rp = (e.policies || []).find(p => p.t === RU);
      const orig = S.slots.find(s => s.lin && s.lin.k === 'orig');
      if (orig && wp) { R.origLaNguoiThang.n++; if (!same(orig.g, wp.g, P)) R.origLaNguoiThang.lech++; }
      const muts = S.slots.filter(s => s.lin && s.lin.k === 'mut');
      const m1 = orig ? muts.find(s => s.lin.b === orig.lin.b) : null;
      const m2 = muts.find(s => s !== m1);
      for (const [child, par] of [[m1, wp], [m2, rp]]) {
        if (!child || !par) continue;
        for (const g in P) {
          const x = child.g[g], q = par.g[g];
          if (isNum(x) && isNum(q) && inside(q, P[g])) R.zChinhSach.push((x - q) / P[g].sd);
        }
      }
      for (const s of S.slots.filter(s => s.lin && s.lin.k === 'rand')) for (const g in P) {
        const u = (s.g[g] - P[g].lo) / P[g].span;
        if (!isNum(u)) continue;
        R.uRand.push(u); if (u < -1e-3 || u > 1 + 1e-3) R.uRandNgoai++;
      }
      // (5a) hạt anh hùng của ô orig/m1 = kỷ lục của người thắng, của m2 = của á quân
      const expect = (tid) => {
        const hs = (e.heroes || []).filter(h => h.t === tid).sort((a, b) => a.born - b.born);
        const rb = recordBest(hs);
        if (rb.best) return rb.best.g;
        const st = (e.heroLineStart || []).find(x => x.t === tid);
        return st ? st.g : null;
      };
      for (const [s, tid] of [[orig, W], [m1, W], [m2, RU]]) {
        if (!s || !s.hs) continue;
        const ex = expect(tid);
        if (!ex) continue;
        R.hatAnhHung.n++; if (!same(s.hs, ex, H)) R.hatAnhHung.lech++;
      }
      // gen anh hùng đầu kỷ sau = đột biến của hạt (hoặc rải đều nếu ô rand)
      if (nx) S.slots.forEach((s, i) => {
        const st = (nx.heroLineStart || []).find(x => x.t === i);
        if (!st) return;
        for (const g in H) {
          const x = st.g[g];
          if (!isNum(x)) continue;
          if (s.hs && isNum(s.hs[g])) { if (inside(s.hs[g], H[g])) R.zAnhHungQuaKy.push((x - s.hs[g]) / H[g].sd); }
          else R.uAnhHungRand.push((x - H[g].lo) / H[g].span);
        }
      });
    }
  }
  const zs = (a) => ({ n: a.length, tb: rd(mean(a), 3), dlc: rd(sdOf(a), 3) });
  const out = {
    _doc: 'z = (con − cha) / σ đột biến, chỉ tính khi cha cách bounds >= 4σ (con gần như không bao giờ bị kẹp, nên z phải là N(0,1) đúng). u = vị trí trong range, rải đều thì tb ≈ 0,5.',
    gieoSangKySau: R.gieoSangKySau, origLaNguoiThang: R.origLaNguoiThang,
    nguoiThang_gieoKhopEndEra: R.nguoiThang,
    hatAnhHung_kyLucFitness: R.hatAnhHung, dauKyAnhHung_genDauKy: R.dauKyAnhHung,
    zChinhSach: zs(R.zChinhSach), uRand: Object.assign(zs(R.uRand), { ngoaiRange: R.uRandNgoai }),
    zAnhHungQuaKy: zs(R.zAnhHungQuaKy), uAnhHungRand: zs(R.uAnhHungRand), zAnhHungTrongKy: zs(R.zAnhHungTrongKy)
  };
  const bad = [];
  for (const k of ['gieoSangKySau', 'origLaNguoiThang', 'nguoiThang_gieoKhopEndEra', 'hatAnhHung_kyLucFitness', 'dauKyAnhHung_genDauKy']) if (out[k].lech) bad.push(`${k} lệch ${out[k].lech}/${out[k].n}`);
  // Ngưỡng 4 sai số chuẩn, co theo cỡ mẫu: SE(tb) = 1/√n, SE(dlc) ≈ 1/√(2n) với z chuẩn,
  // SE(tb của u đều) = 1/√(12n). Ngưỡng cố định thì ở n = 70 (bộ thử 2 kỷ nguyên × 3.000
  // tick) báo động giả, còn ở n vài nghìn (Phase A thật) lại bỏ lọt σ lệch 10%.
  for (const k of ['zChinhSach', 'zAnhHungQuaKy', 'zAnhHungTrongKy']) {
    const z = out[k];
    if (z.n >= 30 && (Math.abs(z.dlc - 1) > 4 / Math.sqrt(2 * z.n) || Math.abs(z.tb) > 4 / Math.sqrt(z.n))) bad.push(`${k}: tb ${z.tb}, dlc ${z.dlc} (n=${z.n}) — kỳ vọng 0 và 1`);
  }
  for (const k of ['uRand', 'uAnhHungRand']) {
    const z = out[k];
    if (z.n >= 30 && Math.abs(z.tb - 0.5) > 4 / Math.sqrt(12 * z.n)) bad.push(`${k}: tb ${z.tb} (n=${z.n}) — rải đều thì 0,5`);
  }
  if (out.uRand.ngoaiRange) bad.push(`suất rand ra ngoài range ${out.uRand.ngoaiRange} lần`);
  out.loi = bad;
  return out;
}

// ------------------------------------------------------------
// MÔ HÌNH NULL
// ------------------------------------------------------------
const clampTo = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x;

// Một chuỗi gen chính sách dưới null. out[e] = trung bình 4 bộ lạc lúc ĐẦU kỷ nguyên e.
// Đúng nextEraPolicies (12-loop-era.js:445): giữ người thắng · đột biến người thắng ·
// đột biến á quân · randomPolicy; đột biến = kẹp(cha + gauss(MUT × span), bounds). Chỉ
// khác ở chỗ bốc người thắng/á quân ĐỀU (hai bộ lạc khác nhau). Bước xáo ô bỏ qua: người
// thắng kỷ sau cũng bốc đều trên bốn ô, nên vị trí ô không đổi phân phối.
function simPolicyChain(rng, x1pop, gs, nE, out) {
  const { u } = rng;
  let p0 = x1pop[0], p1 = x1pop[1], p2 = x1pop[2], p3 = x1pop[3];
  out[1] = (p0 + p1 + p2 + p3) / 4;
  const { lo, span, blo, bhi, sd } = gs;
  for (let e = 2; e <= nE; e++) {
    const w = (u() * 4) | 0;
    let r = (u() * 3) | 0; if (r >= w) r++;
    const pw = w === 0 ? p0 : w === 1 ? p1 : w === 2 ? p2 : p3;
    const pr = r === 0 ? p0 : r === 1 ? p1 : r === 2 ? p2 : p3;
    p0 = pw;
    p1 = clampTo(pw + rng.gauss() * sd, blo, bhi);
    p2 = clampTo(pr + rng.gauss() * sd, blo, bhi);
    p3 = lo + u() * span;
    out[e] = (p0 + p1 + p2 + p3) / 4;
  }
}

// Cấu trúc đời anh hùng của một chuỗi: st[e][ô] = Float64Array [loại, k, fit]* theo tick,
// loại 0 = sinh, 1 = chết anh hùng thứ k (thứ tự sinh trong ô). Lấy NGUYÊN từ dữ liệu.
function heroStructure(c) {
  const st = {};
  for (const e of c.eras) {
    st[e.era] = [0, 1, 2, 3].map(t => {
      const hs = (e.heroes || []).filter(h => h.t === t).sort((a, b) => a.born - b.born);
      const ev = [];
      hs.forEach((h, k) => {
        ev.push([h.born, 1, 0, k, 0]);
        if (isNum(h.died)) ev.push([h.died, 0, 1, k, num0(h.fit)]);
      });
      // Cùng tick: chết trước sinh (RESPAWN_DELAY 260 tick nên cùng ô không bao giờ trùng).
      ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const f = new Float64Array(ev.length * 3);
      ev.forEach((x, i) => { f[3 * i] = x[2]; f[3 * i + 1] = x[3]; f[3 * i + 2] = x[4]; });
      return f;
    });
  }
  return st;
}

// Một chuỗi gen anh hùng dưới null. outH[e] = trung bình mọi anh hùng SINH trong kỷ
// nguyên e; outT[e] = trung bình của trung bình từng bộ lạc (dòng độ nhạy).
// Trong kỷ nguyên: đúng onHeroDeath (09-ai-hero.js:586) — kỷ lục `>` chặt theo fitness,
// đời sau = đột biến kỷ lục. Fitness là con số QUAN SÁT của đúng anh hùng ở đúng chỗ ấy:
// dưới null gen không ảnh hưởng fitness, nên giữ nguyên chuỗi fitness và gieo gen mới
// độc lập với nó là một null có điều kiện hợp lệ. Giữa kỷ nguyên: đúng nextEraPolicies +
// startEra (05-entities.js:189) — keep và m1 lấy kỷ lục người thắng, m2 của á quân, rnd
// không hạt (randomHeroGenes), xáo ô, rồi đầu kỷ = đột biến hạt (hoặc rải đều).
function simHeroChain(rng, start4, gs, st, nE, outH, outT, pool, hg) {
  const { u } = rng;
  const { lo, span, blo, bhi, sd } = gs;
  const starts = [start4[0], start4[1], start4[2], start4[3]];
  const seeds = [0, 0, 0, 0];
  const slotSeed = [0, 0, 0, 0], slotHas = [true, true, true, false];
  for (let e = 1; e <= nE; e++) {
    let sum = 0, cnt = 0, tSum = 0, tCnt = 0;
    const se = st[e];
    for (let i = 0; i < 4; i++) {
      let ev = se ? se[i] : null;
      if (!ev) ev = pool[(u() * pool.length) | 0];
      let line = starts[i], hasBest = false, best = 0, bestFit = -Infinity, nb = 0, s = 0;
      for (let k = 0; k < ev.length; k += 3) {
        if (ev[k] === 0) { hg[nb++] = line; s += line; }
        else {
          const f = ev[k + 2];
          if (!hasBest || f > bestFit) { hasBest = true; best = hg[ev[k + 1]]; bestFit = f; }
          line = clampTo(best + rng.gauss() * sd, blo, bhi);
        }
      }
      if (nb) { sum += s; cnt += nb; tSum += s / nb; tCnt++; }
      seeds[i] = hasBest ? best : line;
    }
    outH[e] = cnt ? sum / cnt : NaN;
    outT[e] = tCnt ? tSum / tCnt : NaN;
    if (e === nE) break;
    const w = (u() * 4) | 0;
    let r = (u() * 3) | 0; if (r >= w) r++;
    slotSeed[0] = seeds[w]; slotSeed[1] = seeds[w]; slotSeed[2] = seeds[r];
    slotHas[0] = true; slotHas[1] = true; slotHas[2] = true; slotHas[3] = false;
    for (let i = 3; i > 0; i--) {
      const j = (u() * (i + 1)) | 0;
      const a = slotSeed[i]; slotSeed[i] = slotSeed[j]; slotSeed[j] = a;
      const b = slotHas[i]; slotHas[i] = slotHas[j]; slotHas[j] = b;
    }
    for (let i = 0; i < 4; i++) starts[i] = slotHas[i] ? clampTo(slotSeed[i] + rng.gauss() * sd, blo, bhi) : lo + u() * span;
  }
}

// ------------------------------------------------------------
// PHẢ HỆ QUAN SÁT (Sửa đổi A3)
// ------------------------------------------------------------
// Bước gieo e → e+1 của một chuỗi, dựng từ e.seeded mà probe ghi lúc nextEraPolicies chạy:
//   W, R      người thắng và á quân của kỷ nguyên e (seeded.parents — bản sao chỉ-đọc luật
//             chọn của nextEraPolicies, 12-loop-era.js:446-454)
//   src[i]    bộ lạc cha (chỉ số bộ lạc ở kỷ nguyên e) của ô i kỷ nguyên e+1; −1 = suất rand
//   mut[i]    true = suất đột biến (m1/m2), false = suất giữ nguyên (orig)
//   hsSrc[i]  bộ lạc có kỷ lục anh hùng làm hạt cho ô i; −1 = không hạt (randomHeroGenes)
// Ô i là ĐÚNG thứ tự ô sau bước xáo của game (slots[i] thành chính sách bộ lạc i kỷ sau —
// mục kiểm gieoSangKySau), nên KHÔNG xáo lại: cấu trúc đời anh hùng của bộ lạc i ở kỷ e+1
// đi cùng đúng cái hạt mà bộ lạc i đã nhận. Null A2 xáo lại ở bước này (simHeroChain), và
// đó là chỗ xấp xỉ phản biện đợt 2 chỉ ra.
// m1 tách khỏi m2 bằng `lin.b`: m1 mang base của người thắng (trùng orig), m2 base của á
// quân. W = R chỉ xảy ra khi `tribes` còn một phần tử (không bao giờ ở ván 4 bộ lạc), và khi
// đó cả hai suất có chung một cha nên gán nào cũng đúng. Hai base trùng mà W ≠ R là dữ liệu
// mâu thuẫn: gán theo khoảng cách gen (tổng z² trên mọi gen chính sách so với chính sách đầu
// kỷ của W và R) và đếm vào m1m2MoHo. Khi base phân biệt được, phép gán theo khoảng cách vẫn
// chạy để KIỂM: m1m2LechKhoangCach > 0 là dấu hiệu đọc sai lineage.
const isIdx = (x) => Number.isInteger(x) && x >= 0 && x < 4;
function extractPedigree(c, P) {
  const byEra = new Map(c.eras.map(e => [e.era, e]));
  let nE = 0;
  while (byEra.has(nE + 1)) nE++;
  const info = { id: c.id, nE, kyNguyenSauLoHong: c.eras.filter(e => e.era > nE).map(e => e.era), buoc: 0, buocThieu: [],
                 tuSeededBefore: 0, m1m2MoHo: 0, m1m2LechKhoangCach: 0, hsLech: 0, nguoiThangBangAQuan: 0, thuTuDoi: 0 };
  const steps = new Array(nE + 1).fill(null);
  for (let e = 1; e < nE; e++) {
    info.buoc++;
    const E = byEra.get(e), NX = byEra.get(e + 1);
    let S = E.seeded;
    // probe để bản gieo ở kỷ sau (seededBefore) khi nhãn kỷ nguyên lệch lúc ghi — vẫn là
    // đúng bản gieo của bước này, chỉ nằm sai chỗ.
    if (!S && NX && NX.seededBefore) { S = NX.seededBefore; info.tuSeededBefore++; }
    const fail = (why) => { steps[e] = { ok: false, why }; info.buocThieu.push(e + ':' + why); };
    if (!S || !Array.isArray(S.slots) || S.slots.length !== 4) { fail('thieu_seeded'); continue; }
    const W = S.parents ? S.parents.winner : null, R = S.parents ? S.parents.runnerUp : null;
    if (!isIdx(W) || !isIdx(R)) { fail('thieu_cha_me'); continue; }
    const orig = [], muts = [], rands = [];
    S.slots.forEach((s, i) => {
      const k = s && s.lin ? s.lin.k : null;
      if (k === 'orig') orig.push(i); else if (k === 'mut') muts.push(i); else if (k === 'rand') rands.push(i);
    });
    if (orig.length !== 1 || muts.length !== 2 || rands.length !== 1) { fail(`loai_o_${orig.length}/${muts.length}/${rands.length}`); continue; }
    const polOf = (t) => (E.policies || []).find(p => p.t === t);
    const cost = (slot, t) => {
      const q = polOf(t);
      if (!P || !q || !q.g || !slot.g) return 0;
      let s = 0;
      for (const g in P) {
        const x = slot.g[g], y = q.g[g];
        if (isNum(x) && isNum(y)) { const z = (x - y) / P[g].sd; s += Math.min(z * z, 25); }
      }
      return s;
    };
    const byDist = () => {
      const [a, b] = muts;
      return cost(S.slots[a], W) + cost(S.slots[b], R) <= cost(S.slots[a], R) + cost(S.slots[b], W) ? [a, b] : [b, a];
    };
    let m1, m2;
    if (W === R) { info.nguoiThangBangAQuan++; [m1, m2] = muts; }
    else {
      const ob = S.slots[orig[0]].lin.b;
      const hit = muts.filter(i => S.slots[i].lin.b === ob);
      if (hit.length === 1) {
        m1 = hit[0]; m2 = muts.find(i => i !== m1);
        if (P && byDist()[0] !== m1) info.m1m2LechKhoangCach++;
      } else { info.m1m2MoHo++; [m1, m2] = byDist(); }
    }
    const src = [0, 0, 0, 0], mut = [false, false, false, false], hsSrc = [-1, -1, -1, -1];
    src[orig[0]] = W; src[m1] = W; mut[m1] = true; src[m2] = R; mut[m2] = true; src[rands[0]] = -1;
    for (let i = 0; i < 4; i++) {
      // Hạt anh hùng theo DỮ LIỆU: probe ghi hs khi và chỉ khi ô có __heroSeed. Game gán hạt
      // cho orig/m1 (kỷ lục người thắng) và m2 (kỷ lục á quân), không gán cho rand.
      const has = !!S.slots[i].hs;
      if (has !== (src[i] >= 0)) info.hsLech++;
      hsSrc[i] = has ? (src[i] >= 0 ? src[i] : W) : -1;
    }
    steps[e] = { ok: true, W, R, src, mut, hsSrc };
  }
  // Số đời `gen` là bộ đếm line.gen của game (đặt lại về 0 ở startEra): anh hùng của một bộ
  // lạc sắp theo tick sinh phải mang 1, 2, 3… Hở số nghĩa là probe sót một lần sinh, và cấu
  // trúc đời dùng cho null thiếu đúng một đời.
  for (const e of c.eras) if (e.era <= nE) for (let t = 0; t < 4; t++) {
    const hs = (e.heroes || []).filter(h => h.t === t).sort((a, b) => a.born - b.born);
    if (hs.some((h, k) => isNum(h.gen) && h.gen !== k + 1)) info.thuTuDoi++;
  }
  return { nE, steps, info };
}

// Bước gieo dự phòng cho bước phả hệ THIẾU: bốc người thắng/á quân đều và xáo ô như game
// (12-loop-era.js:480). Ghi vào `st` có sẵn để vòng mô phỏng không cấp phát.
function randomStep(rng, st) {
  const { u } = rng;
  const W = (u() * 4) | 0;
  let R = (u() * 3) | 0; if (R >= W) R++;
  const s = st.src, m = st.mut;
  s[0] = W; m[0] = false; s[1] = W; m[1] = true; s[2] = R; m[2] = true; s[3] = -1; m[3] = false;
  for (let i = 3; i > 0; i--) {
    const j = (u() * (i + 1)) | 0;
    const a = s[i]; s[i] = s[j]; s[j] = a;
    const b = m[i]; m[i] = m[j]; m[j] = b;
  }
  for (let i = 0; i < 4; i++) st.hsSrc[i] = s[i];
  return st;
}
const newStepScratch = () => ({ ok: true, src: [0, 0, 0, 0], mut: [false, false, false, false], hsSrc: [0, 0, 0, 0] });

// Null A3, gen chính sách: thả gen theo phả hệ quan sát. out[e] = trung bình 4 bộ lạc lúc
// ĐẦU kỷ nguyên e. orig = sao y cha, m1/m2 = kẹp(cha + gauss(MUT × span), bounds), rand =
// rải đều trong range — đúng mutatePolicy/randomPolicy (04-genes.js:224-243). `cur`, `nxt`
// là Float64Array(4) dùng lại; giá trị mới tính hết từ `cur` rồi mới chép, vì hai ô có thể
// cùng một cha.
function simPolicyDrop(rng, x1pop, ped, gs, nE, out, cur, nxt, scratch) {
  const { u } = rng;
  const { lo, span, blo, bhi, sd } = gs;
  for (let i = 0; i < 4; i++) cur[i] = x1pop[i];
  out[1] = (cur[0] + cur[1] + cur[2] + cur[3]) / 4;
  for (let e = 1; e < nE; e++) {
    let st = ped.steps[e];
    if (!st || !st.ok) st = randomStep(rng, scratch);
    for (let i = 0; i < 4; i++) {
      const s = st.src[i];
      nxt[i] = s < 0 ? lo + u() * span : st.mut[i] ? clampTo(cur[s] + rng.gauss() * sd, blo, bhi) : cur[s];
    }
    for (let i = 0; i < 4; i++) cur[i] = nxt[i];
    out[e + 1] = (cur[0] + cur[1] + cur[2] + cur[3]) / 4;
  }
}

// Null A3, gen anh hùng. Trong kỷ nguyên: y hệt simHeroChain (onHeroDeath — kỷ lục `>` chặt
// theo fitness QUAN SÁT, đời sau = đột biến kỷ lục), trên cấu trúc đời của đúng bộ lạc ấy.
// Giữa kỷ nguyên: ô i nhận hạt là kỷ lục (hoặc gen dòng nếu không ai chết) của bộ lạc
// hsSrc[i] theo phả hệ quan sát, rồi đầu kỷ = đột biến hạt (startEra, 05-entities.js:202),
// không hạt thì rải đều (randomHeroGenes).
const EMPTY_EV = new Float64Array(0);
function simHeroDrop(rng, start4, ped, gs, st, nE, outH, outT, hg, cur, seeds, scratch) {
  const { u } = rng;
  const { lo, span, blo, bhi, sd } = gs;
  for (let i = 0; i < 4; i++) cur[i] = start4[i];
  for (let e = 1; e <= nE; e++) {
    let sum = 0, cnt = 0, tSum = 0, tCnt = 0;
    const se = st[e];
    for (let i = 0; i < 4; i++) {
      const ev = se ? se[i] : EMPTY_EV;
      let line = cur[i], hasBest = false, best = 0, bestFit = -Infinity, nb = 0, s = 0;
      for (let k = 0; k < ev.length; k += 3) {
        if (ev[k] === 0) { hg[nb++] = line; s += line; }
        else {
          const f = ev[k + 2];
          if (!hasBest || f > bestFit) { hasBest = true; best = hg[ev[k + 1]]; bestFit = f; }
          line = clampTo(best + rng.gauss() * sd, blo, bhi);
        }
      }
      if (nb) { sum += s; cnt += nb; tSum += s / nb; tCnt++; }
      seeds[i] = hasBest ? best : line;
    }
    outH[e] = cnt ? sum / cnt : NaN;
    outT[e] = tCnt ? tSum / tCnt : NaN;
    if (e === nE) break;
    let step = ped.steps[e];
    if (!step || !step.ok) step = randomStep(rng, scratch);
    for (let i = 0; i < 4; i++) {
      const s = step.hsSrc[i];
      cur[i] = s < 0 ? lo + u() * span : clampTo(seeds[s] + rng.gauss() * sd, blo, bhi);
    }
  }
}

// ------------------------------------------------------------
// PHẢ HỆ ANH HÙNG TRONG KỶ NGUYÊN, BIÊN DỊCH SẴN
// ------------------------------------------------------------
// Fitness là con số QUAN SÁT, nên ai thành kỷ lục ở mỗi cái chết đã cố định trước khi null
// bốc số nào. Vì vậy quan hệ cha–con suy ra từ (tick sinh, tick chết, fitness) dịch được một
// lần thành một cây "giá trị dòng": L[0] = gen đầu kỷ, cái chết thứ j sinh ra
// L[j] = kẹp(L[src[j]] + gauss), với src[j] = dòng của anh hùng đang giữ kỷ lục lúc ấy; mọi
// anh hùng sinh giữa cái chết j và j+1 mang CHUNG L[j] (game gán cùng một object line.genes),
// cnt[j] đếm họ. Hạt cuối kỷ = L[seedLine]. Phân phối y hệt vòng sự kiện của simHeroDrop
// (selftest (9) so hai bản); chỉ khác ở chỗ:
//   · kỷ nguyên không nằm trong cửa sổ và không phải kỷ 1 thì không ai đọc h(e), nên chỉ cần
//     các dòng trên ĐƯỜNG tổ tiên của seedLine (`path`) — thường 2–4 dòng thay vì 15–20;
//   · không còn vòng qua từng lần sinh: tổng gen = Σ cnt[j]·L[j].
function compileHeroStructure(st, nE, fullEras) {
  const out = new Array(nE + 1);
  let maxD = 0;
  for (let e = 1; e <= nE; e++) {
    const full = fullEras.has(e);
    out[e] = [0, 1, 2, 3].map(t => {
      const ev = st[e] && st[e][t] ? st[e][t] : EMPTY_EV;
      const nH = ev.length / 3;
      const lineOf = new Int32Array(nH + 1);
      const src = [0], cnt = [0];
      let cur = 0, bestLine = -1, bestFit = -Infinity, nb = 0;
      for (let k = 0; k < ev.length; k += 3) {
        // Chỉ số anh hùng = THỨ TỰ SINH (đếm nb), y như vòng sự kiện ghi hg[nb++]; không đọc
        // trường k của sự kiện sinh. heroStructure ghi k = thứ tự sinh nên hai cách trùng
        // nhau trên dữ liệu thật, nhưng một cấu trúc dựng tay (selftest) có thể để k = 0.
        if (ev[k] === 0) { lineOf[nb] = cur; cnt[cur]++; nb++; }
        else {
          const f = ev[k + 2];
          if (bestLine < 0 || f > bestFit) { bestLine = lineOf[ev[k + 1]]; bestFit = f; }
          src.push(bestLine); cnt.push(0); cur = src.length - 1;
        }
      }
      const D = src.length - 1;
      maxD = Math.max(maxD, D);
      const seedLine = bestLine >= 0 ? bestLine : cur;
      const path = [];
      for (let x = seedLine; x > 0; x = src[x]) path.push(x);
      path.reverse();
      return { full, D, nb, src: Int32Array.from(src), cnt: Float64Array.from(cnt), seedLine, path: Int32Array.from(path) };
    });
  }
  out.maxD = maxD;
  return out;
}

// Null A3, gen anh hùng, trên cấu trúc đã biên dịch. outH/outT chỉ có nghĩa ở kỷ `full`.
function simHeroDropC(rng, start4, ped, gs, hc, nE, outH, outT, Lb, cur, seeds, scratch) {
  const { u } = rng;
  const { lo, span, blo, bhi, sd } = gs;
  for (let i = 0; i < 4; i++) cur[i] = start4[i];
  for (let e = 1; e <= nE; e++) {
    const ce = hc[e];
    let sum = 0, cnt = 0, tSum = 0, tCnt = 0;
    for (let i = 0; i < 4; i++) {
      const c = ce[i];
      Lb[0] = cur[i];
      const src = c.src;
      if (c.full) {
        let s = c.cnt[0] * Lb[0];
        for (let j = 1; j <= c.D; j++) { const v = clampTo(Lb[src[j]] + rng.gauss() * sd, blo, bhi); Lb[j] = v; s += c.cnt[j] * v; }
        if (c.nb) { sum += s; cnt += c.nb; tSum += s / c.nb; tCnt++; }
      } else {
        const p = c.path;
        for (let q = 0; q < p.length; q++) { const x = p[q]; Lb[x] = clampTo(Lb[src[x]] + rng.gauss() * sd, blo, bhi); }
      }
      seeds[i] = Lb[c.seedLine];
    }
    outH[e] = cnt ? sum / cnt : NaN;
    outT[e] = tCnt ? tSum / tCnt : NaN;
    if (e === nE) break;
    let step = ped.steps[e];
    if (!step || !step.ok) step = randomStep(rng, scratch);
    for (let i = 0; i < 4; i++) {
      const s = step.hsSrc[i];
      cur[i] = s < 0 ? lo + u() * span : clampTo(seeds[s] + rng.gauss() * sd, blo, bhi);
    }
  }
}

// Chỗ xấp xỉ của null A3 cho gen anh hùng — vào analysis.json (phaseA.xapXiAnhHung).
const HERO_APPROX = [
  'Quan hệ cha–con TRONG kỷ nguyên không được probe ghi thẳng: probe ghi số đời `gen`, tick sinh, tick chết và fitness của từng anh hùng, không ghi id cha. Null A3 SUY RA quan hệ ấy theo đúng luật onHeroDeath (09-ai-hero.js:586): mọi đời sinh trước cái chết đầu tiên mang gen đầu kỷ, mỗi đời sau mang đột biến của kỷ lục fitness (luật `>` chặt) tính tới cái chết gần nhất. Phép suy khớp game khi mục kiểm cơ chế ra hatAnhHung_kyLucFitness và dauKyAnhHung_genDauKy lệch 0, probe ra check.heroDeathUnknown = 0 và phaHe.thuTuDoi = 0. Fitness probe làm tròn 4 chữ số, nhưng ở cả hai FITNESS_MODE nó là bội của 0,0025 (lifespan/100 + 0,5·kills hoặc 2·kills + 20·razed + lifespan/400) nên làm tròn không đổi thứ tự hay số hoà.',
  'Null A3 ĐIỀU KIỆN trên cấu trúc đời quan sát (số đời mỗi bộ lạc, tick sinh/chết, fitness), nên giả thuyết không của braveness gồm cả "gen không đổi SỐ ĐỜI". Nếu gen làm anh hùng chết sớm hơn mà không đổi ai thành kỷ lục, h(e) — cân mỗi anh hùng như nhau — vẫn lệch khỏi null, vì dòng ấy sinh nhiều đời hơn. Dòng độ nhạy "trung bình của trung bình từng bộ lạc" in cạnh để tách phần do trọng số.',
  'Gen probe ghi đã làm tròn 4 chữ số; null chạy ở độ chính xác đầy đủ từ x(1) đã làm tròn (sai lệch ≤ 5e-5, dưới 0,1% của σ).',
  'Bước phả hệ mà probe không ghi đủ (phaHe.buocThieu) được bốc người thắng/á quân đều và xáo ô kiểu A2, RIÊNG cho bước đó. Dữ liệu đủ thì nhánh này không chạy; có chạy thì phán quyết mang cờ PHA_HE_THIEU.'
];
// Chỗ xấp xỉ của null A2 (null cũ) cho gen anh hùng — giữ để đọc kèm bảng so sánh.
const HERO_APPROX_A2 = [
  'Người thắng/á quân bốc ĐỀU, không theo phả hệ: gen trung tính đi nhờ một dòng dõi thắng liền vì gen khác vẫn ra "bị kéo".',
  'Bước xáo ô xáo NGẪU NHIÊN hạt anh hùng giữa bốn ô, trong khi cấu trúc đời của ô i là của bộ lạc i quan sát: cấu trúc đời không đi cùng loại hạt mà bộ lạc ấy thật sự nhận (phản biện đợt 2).',
  'Người thắng/á quân của gen anh hùng bốc độc lập với người thắng/á quân của gen chính sách (game dùng chung một lần bốc).',
  'Ô bộ lạc thiếu cấu trúc (chuỗi dở dang) bốc ngẫu nhiên một cấu trúc khác cùng nhánh.',
  'Cấu trúc đời trong kỷ nguyên và fitness lấy nguyên từ dữ liệu, như null A3.'
];

// ------------------------------------------------------------
// PHASE A
// ------------------------------------------------------------
function trajPol(c, g, maxEra) {
  const out = {};
  for (const e of c.eras) if (!(e.era > maxEra)) out[e.era] = mean((e.policies || []).map(p => p.g && p.g[g]));
  return out;
}
function trajHero(c, g, maxEra) {
  const h = {}, t = {};
  for (const e of c.eras) {
    if (e.era > maxEra) continue;
    const hs = e.heroes || [];
    h[e.era] = mean(hs.map(x => x.g && x.g[g]));
    const per = [0, 1, 2, 3].map(i => mean(hs.filter(x => x.t === i).map(x => x.g && x.g[g])));
    t[e.era] = mean(per);
  }
  return { h, t };
}
function winMeanObj(tr, w) {
  const eras = [];
  for (let e = w[0]; e <= w[1]; e++) if (isNum(tr[e])) eras.push(e);
  return { m: eras.length ? eras.reduce((s, e) => s + tr[e], 0) / eras.length : null, eras };
}
function winMeanArr(a, eras) {
  let s = 0, n = 0;
  for (const e of eras) { const v = a[e]; if (v === v) { s += v; n++; } }
  return n ? s / n : NaN;
}

// Một "mục" = một chuỗi (hạt giống × nhánh) cho một gen: số quan sát + thứ null cần.
// Gen anh hùng mang thêm `alt` = cùng phép đo theo trung bình của trung bình từng bộ lạc;
// null của nó đọc từ CHÍNH lần mô phỏng của thống kê chính (không bốc thêm số ngẫu nhiên
// nào), nên dòng độ nhạy không đổi p của phép thử chính và gần như không tốn thêm giờ.
function obsOfTraj(tr, win) {
  const wm = winMeanObj(tr, win);
  const x1 = tr[1];
  const d = (isNum(x1) && isNum(wm.m)) ? wm.m - x1 : null;
  return d === null ? null : { x1, w: wm.m, d, winEras: wm.eras, EdSum: 0, EwSum: 0 };
}
// `peds`: Map id chuỗi → phả hệ quan sát. Kỷ nguyên nằm SAU một lỗ hổng (kỷ nguyên thiếu
// giữa chuỗi) bị bỏ khỏi cả quan sát lẫn null: không có bước gieo nối tới chúng.
function buildItems(chains, kind, g, win, peds) {
  const items = { off: [], on: [] };
  for (const c of chains) {
    const e1 = c.eras.find(e => e.era === 1);
    if (!e1) continue;
    const ped = peds.get(c.id);
    const maxEra = ped ? ped.nE : Infinity;
    let o, alt = null, x1pop = null, start4 = null, st = null;
    if (kind === 'pol') {
      o = obsOfTraj(trajPol(c, g, maxEra), win);
      x1pop = [0, 1, 2, 3].map(i => { const p = (e1.policies || []).find(x => x.t === i); return p && p.g ? p.g[g] : NaN; });
      if (!x1pop.every(isNum)) continue;
    } else {
      const th = trajHero(c, g, maxEra);
      o = obsOfTraj(th.h, win);
      alt = obsOfTraj(th.t, win);
      start4 = [0, 1, 2, 3].map(i => { const s = (e1.heroLineStart || []).find(x => x.t === i); return s && s.g ? s.g[g] : NaN; });
      if (!start4.every(isNum)) continue;
      st = heroStructure(c);
    }
    if (!o) continue;
    const nE = Math.max(1, ...o.winEras, ...(alt ? alt.winEras : []));
    const hc = st ? compileHeroStructure(st, nE, new Set([1, ...o.winEras, ...(alt ? alt.winEras : [])])) : null;
    items[c.branch].push(Object.assign(o, { id: c.id, seed: c.seed, nE, x1pop, start4, st, hc, alt, ped }));
  }
  return items;
}

function gocVerdict(ds, sigma) {
  const n = ds.length;
  let pos = 0, neg = 0;
  for (const d of ds) { if (d > 0) pos++; else if (d < 0) neg++; }
  const need = Math.ceil(n * PREREG.gocSignFrac - 1e-9);
  const med = median(ds);
  return { n, pos, neg, need, med, hit: n > 0 && Math.max(pos, neg) >= need && isNum(med) && Math.abs(med) > sigma };
}

// Chạy MỘT mô hình null cho một gen. model 'a3' = thả gen theo phả hệ quan sát (phán
// quyết), 'a2' = người thắng/á quân bốc đều (null cũ, in để so). Trả về thống kê null của T1
// (mỗi nhánh), T2, cờ tiêu chí gốc trên từng lần mô phỏng (để đo tỉ lệ dương tính giả của
// nó) và kỳ vọng null của từng chuỗi. Không ghi gì vào `items`: hai mô hình chạy trên CÙNG
// một danh sách mục.
function runNull(model, kind, gs, items, nSim, seed, sigma) {
  const rng = makeRng(seed);
  const nE = Math.max(1, ...items.off.map(i => i.nE), ...items.on.map(i => i.nE));
  const buf = new Float64Array(nE + 1), bufT = new Float64Array(nE + 1);
  const pools = {};
  if (kind === 'hero' && model === 'a2') for (const br of ['off', 'on']) {
    pools[br] = [];
    for (const it of items[br]) for (const k in it.st) for (const f of it.st[k]) pools[br].push(f);
    if (!pools[br].length) pools[br].push(new Float64Array(0));
  }
  let maxBirths = 16;
  if (kind === 'hero') for (const br of ['off', 'on']) for (const it of items[br]) for (const k in it.st) for (const f of it.st[k]) maxBirths = Math.max(maxBirths, f.length / 3);
  const hg = new Float64Array(Math.max(4096, maxBirths + 1));
  let maxD = 1;
  if (kind === 'hero') for (const br of ['off', 'on']) for (const it of items[br]) if (it.hc) maxD = Math.max(maxD, it.hc.maxD);
  const Lb = new Float64Array(maxD + 1);
  const cur = new Float64Array(4), nxt = new Float64Array(4), seeds = new Float64Array(4), scratch = newStepScratch();
  const seeds2 = items.off.map(i => i.seed).filter(s => items.on.some(j => j.seed === s));
  const idx = { off: new Map(items.off.map((it, k) => [it.seed, k])), on: new Map(items.on.map((it, k) => [it.seed, k])) };
  const wNow = { off: new Float64Array(items.off.length), on: new Float64Array(items.on.length) };
  const acc = {};
  for (const br of ['off', 'on']) {
    const n = items[br].length;
    acc[br] = { Ed: new Float64Array(n), Ew: new Float64Array(n), EdA: new Float64Array(n), EwA: new Float64Array(n) };
  }
  const T1 = { off: new Float64Array(nSim), on: new Float64Array(nSim) };
  const T2 = new Float64Array(nSim);
  const goc = { off: 0, on: 0, t2: 0, either: 0 };
  const altOn = kind === 'hero';
  const T1alt = { off: new Float64Array(nSim), on: new Float64Array(nSim) }, gocAlt = { off: 0, on: 0 };
  for (let r = 0; r < nSim; r++) {
    let hitAny = false;
    for (const br of ['off', 'on']) {
      const list = items[br];
      if (!list.length) continue;
      const a = acc[br];
      const ds = new Array(list.length);
      let sd = 0;
      const dsA = [];
      for (let k = 0; k < list.length; k++) {
        const it = list[k];
        if (kind === 'pol') {
          if (model === 'a3') simPolicyDrop(rng, it.x1pop, it.ped, gs, it.nE, buf, cur, nxt, scratch);
          else simPolicyChain(rng, it.x1pop, gs, it.nE, buf);
        } else if (model === 'a3') simHeroDropC(rng, it.start4, it.ped, gs, it.hc, it.nE, buf, bufT, Lb, cur, seeds, scratch);
        else simHeroChain(rng, it.start4, gs, it.st, it.nE, buf, bufT, pools[br], hg);
        const w = winMeanArr(buf, it.winEras);
        const d = w - buf[1];
        wNow[br][k] = w; a.Ed[k] += d; a.Ew[k] += w;
        ds[k] = d; sd += d;
        if (altOn && it.alt) {
          const wa = winMeanArr(bufT, it.alt.winEras), da = wa - bufT[1];
          a.EdA[k] += da; a.EwA[k] += wa; dsA.push(da);
        }
      }
      T1[br][r] = sd / list.length;
      const gv = gocVerdict(ds, sigma);
      if (gv.hit) { goc[br]++; hitAny = true; }
      if (dsA.length) {
        T1alt[br][r] = dsA.reduce((x, y) => x + y, 0) / dsA.length;
        if (gocVerdict(dsA, sigma).hit) gocAlt[br]++;
      }
    }
    if (hitAny) goc.either++;
    if (seeds2.length) {
      const D = seeds2.map(s => wNow.on[idx.on.get(s)] - wNow.off[idx.off.get(s)]);
      T2[r] = D.reduce((x, y) => x + y, 0) / D.length;
      if (gocVerdict(D, sigma).hit) goc.t2++;
    }
  }
  const E = {};
  for (const br of ['off', 'on']) {
    const a = acc[br];
    E[br] = { Ed: Array.from(a.Ed, v => v / nSim), Ew: Array.from(a.Ew, v => v / nSim),
              EdA: Array.from(a.EdA, v => v / nSim), EwA: Array.from(a.EwA, v => v / nSim) };
  }
  return { model, T1, T2, goc, seeds2, nSim, T1alt: altOn ? T1alt : null, gocAlt, E, idx };
}

function nullSummary(arr) {
  const n = arr.length;
  let s = 0; for (let i = 0; i < n; i++) s += arr[i];
  const E = s / n;
  let v = 0; for (let i = 0; i < n; i++) v += (arr[i] - E) * (arr[i] - E);
  const sorted = Float64Array.from(arr).sort();
  const q = (p) => sorted[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
  return { E, sd: Math.sqrt(v / (n - 1)), q025: q(0.025), q500: q(0.5), q975: q(0.975) };
}
function pTwoSided(arr, E, obs) {
  const thr = Math.abs(obs - E) - 1e-12;
  let k = 0;
  for (let i = 0; i < arr.length; i++) if (Math.abs(arr[i] - E) >= thr) k++;
  return k / arr.length;
}

function testResult(label, obsList, Tobs, Tnull, gocHits, nSim, sigma, fullWin, seedsNeeded) {
  const ns = nullSummary(Tnull);
  const p = pTwoSided(Tnull, ns.E, Tobs);
  const gv = gocVerdict(obsList.map(x => x.v), sigma);
  const du = obsList.length === seedsNeeded && obsList.every(x => x.nWin === fullWin);
  const tam = p < PREREG.alpha ? ('BI_KEO_' + (Tobs > ns.E ? 'LEN' : 'XUONG')) : 'TROI';
  return {
    test: label, n: obsList.length, T: rd(Tobs, 5), E_null: rd(ns.E, 5), sd_null: rd(ns.sd, 5),
    khoang95_null: [rd(ns.q025, 4), rd(ns.q975, 4)],
    z: ns.sd > 0 ? rd((Tobs - ns.E) / ns.sd, 2) : null, p: rd(p, 5), nSim,
    phanQuyet: du ? tam : 'CHUA_DU_MAU', tamTinh: du ? null : tam,
    ghiChu: du ? null : `cần ${seedsNeeded} hạt giống × đủ ${fullWin} kỷ nguyên cửa sổ; có ${obsList.length} hạt giống, cửa sổ [${obsList.map(x => x.nWin).join(',')}]`,
    tieuChiGoc: {
      _doc: `cùng dấu ở >= ${Math.round(PREREG.gocSignFrac * 100)}% hạt giống VÀ |trung vị| > σ; CHỈ in kèm, không phán`,
      cungDau: Math.max(gv.pos, gv.neg), duong: gv.pos, am: gv.neg, nguongDau: gv.need,
      trungVi: rd(gv.med), sigma: rd(sigma, 6), trungViTrenSigma: isNum(gv.med) ? rd(gv.med / sigma, 2) : null,
      ket: gv.hit ? 'BI_KEO_' + (gv.med > 0 ? 'LEN' : 'XUONG') : 'TROI',
      duongTinhGia_null: rd(gocHits / nSim, 4)
    },
    tungHat: obsList.map(x => ({ seed: x.seed, x1: rd(x.x1), cuaSo: rd(x.w), v: rd(x.v), Ev_null: rd(x.Ev, 4), nCuaSo: x.nWin }))
  };
}

// Ra bộ phép thử (T1 mỗi nhánh, T2, độ nhạy) của MỘT mô hình null đã chạy.
function testsOf(nul, items, kind, g, sigma, fullWin, tag) {
  const nSim = nul.nSim;
  const out = { thu1: {}, thu2: null };
  for (const br of ['off', 'on']) {
    const list = items[br];
    if (!list.length) { out.thu1[br] = null; continue; }
    const obs = list.map((it, k) => ({ seed: it.seed, x1: it.x1, w: it.w, v: it.d, nWin: it.winEras.length, Ev: nul.E[br].Ed[k] }));
    const Tobs = list.reduce((s, it) => s + it.d, 0) / list.length;
    out.thu1[br] = testResult(`${kind}:${g} T1 ${br}${tag}`, obs, Tobs, nul.T1[br], nul.goc[br], nSim, sigma, fullWin, PREREG.seeds);
  }
  if (nul.T1alt) {
    out.doNhay_trungBinhBoLac = { _doc: 'h(e) = trung bình của trung bình từng bộ lạc; cùng lần mô phỏng null với phép thử chính. In kèm, không phán.', thu1: {} };
    for (const br of ['off', 'on']) {
      const ks = items[br].map((it, k) => k).filter(k => items[br][k].alt);
      if (!ks.length) { out.doNhay_trungBinhBoLac.thu1[br] = null; continue; }
      // Null của T1alt cũng chỉ gộp các mục có `alt`, nên hai bên cùng một tập chuỗi.
      const obs = ks.map(k => { const it = items[br][k]; return { seed: it.seed, x1: it.alt.x1, w: it.alt.w, v: it.alt.d, nWin: it.alt.winEras.length, Ev: nul.E[br].EdA[k] }; });
      const Tobs = obs.reduce((s, x) => s + x.v, 0) / obs.length;
      out.doNhay_trungBinhBoLac.thu1[br] = testResult(`${kind}:${g} T1 ${br} (trung bình bộ lạc)${tag}`, obs, Tobs, nul.T1alt[br], nul.gocAlt[br], nSim, sigma, fullWin, PREREG.seeds);
    }
  }
  out.thu1_itNhatMotNhanh_tieuChiGoc_duongTinhGia = rd(nul.goc.either / nSim, 4);
  if (nul.seeds2.length) {
    const list = nul.seeds2.map(s => {
      const ka = nul.idx.on.get(s), kb = nul.idx.off.get(s);
      const a = items.on[ka], b = items.off[kb];
      return { seed: s, x1: b.x1, w: a.w, v: a.w - b.w, nWin: Math.min(a.winEras.length, b.winEras.length),
               Ev: nul.E.on.Ew[ka] - nul.E.off.Ew[kb] };
    });
    const Tobs = list.reduce((s, x) => s + x.v, 0) / list.length;
    out.thu2 = testResult(`${kind}:${g} T2 bật−tắt${tag}`, list, Tobs, nul.T2, nul.goc.t2, nSim, sigma, fullWin, PREREG.seeds);
  }
  return out;
}

// Một gen: null A3 (phán quyết) với nSim lần, null A2 (so sánh) với nSimA2 lần (0 = bỏ).
function analyzeGene(chains, spec, kind, g, win, nSim, peds, opt) {
  opt = opt || {};
  const gs = kind === 'pol' ? spec.pol[g] : spec.hero[g];
  if (!gs) return null;
  const sigma = (PREREG.sigma[g] !== undefined) ? PREREG.sigma[g] : gs.sd;
  const fullWin = win[1] - win[0] + 1;
  const items = buildItems(chains, kind, g, win, peds);
  if (!items.off.length && !items.on.length) return { kind, gen: g, khongCoDuLieu: true, thu1: { off: null, on: null }, thu2: null };
  // T2 so hai nhánh của CÙNG hạt giống, nên x(1) của hai nhánh phải trùng (kỷ nguyên 1
  // sinh từ hạt giống trước khi autoGod kịp làm gì). Lệch thì null A3 vẫn đúng cho từng
  // nhánh, nhưng D_s trộn cả khác biệt xuất phát.
  const x1Lech = [];
  for (const a of items.on) {
    const b = items.off.find(x => x.seed === a.seed);
    if (!b) continue;
    const p = kind === 'pol' ? [a.x1pop, b.x1pop] : [a.start4, b.start4];
    if (p[0].some((v, i) => Math.abs(v - p[1][i]) > 1e-9)) x1Lech.push(a.seed);
  }
  const salt = opt.nullSalt || 0;
  const n3 = runNull('a3', kind, gs, items, nSim, seedFor('a3', kind, g, salt), sigma);
  const res = Object.assign({ kind, gen: g, nullModel: PREREG.nullModel, sigma: rd(sigma, 6), sdDotBien: rd(gs.sd, 6), x1LechGiuaHaiNhanh: x1Lech },
                            testsOf(n3, items, kind, g, sigma, fullWin, ''));
  const nA2 = opt.nSimA2 === undefined ? nSim : opt.nSimA2;
  if (nA2 > 0) {
    const n2 = runNull('a2', kind, gs, items, nA2, seedFor('a2', kind, g, salt), sigma);
    res.nullA2 = Object.assign({ nhan: A2_LABEL, nullModel: PREREG.nullModelCu, nSim: nA2 }, testsOf(n2, items, kind, g, sigma, fullWin, ' [A2]'));
  }
  return res;
}

// ------------------------------------------------------------
// BỐI CẢNH: người thắng có ngẫu nhiên theo DÒNG DÕI không?
// ------------------------------------------------------------
// Null của A2 là "người thắng bốc đều". Nó bác bỏ không chỉ khi gen này được chọn, mà cả
// khi người thắng KHÔNG ngẫu nhiên vì một gen KHÁC: một dòng dõi thắng liền nhiều kỷ
// nguyên kéo theo mọi gen của nó, nên gen trung tính trôi xa hơn null cho phép (đi nhờ,
// hitchhiking). Đo trên dữ liệu tổng hợp (scratchpad a2/calib.js alt, 20 bộ × 10 hạt,
// nSim 2.000): người thắng = bộ lạc piety cao nhất, braveness hoàn toàn trung tính, vẫn ra
// "bị kéo" ở 6/20 bộ mỗi nhánh, cả hai chiều. Bảng này cho người đọc biết điều kiện đó có
// đang xảy ra không: dưới null A2, người thắng kỷ e mang dòng dõi orig · đột biến người
// thắng cũ · đột biến á quân cũ · rand với xác suất 1/4 mỗi loại. Null A3 giữ nguyên phả hệ
// nên không nhạy với điều này; bảng còn lại để giải thích vì sao hai null có thể trái nhau.
function chi2sf3(x) {
  // P(χ²(3) >= x) = erfc(√(x/2)) + √(2x/π)·e^(−x/2); erfc theo Abramowitz–Stegun 7.1.26 (sai số < 1,5e-7).
  const z = Math.sqrt(x / 2), t = 1 / (1 + 0.3275911 * z);
  const erfc = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) * Math.exp(-z * z);
  return Math.min(1, erfc + Math.sqrt(2 * x / Math.PI) * Math.exp(-x / 2));
}
function winnerLineage(chains) {
  const out = {};
  for (const br of ['off', 'on']) {
    const n = { orig: 0, m1: 0, m2: 0, rand: 0 }, khac = {};
    for (const c of chains.filter(x => x.branch === br)) for (const e of c.eras) {
      if (e.era < 2) continue;
      // Kỷ nguyên cuối của chuỗi không có `seeded` (không ai gọi nextEraPolicies sau nó), nên
      // lấy người thắng endEra đã công bố — cùng luật (Kỳ quan đè bảng điểm).
      const W = e.seeded && e.seeded.parents ? e.seeded.parents.winner : (isNum(e.winnerId) && e.winnerId >= 0 ? e.winnerId : null);
      if (W === null) continue;
      const w = (e.policies || []).find(p => p.t === W);
      const lin = w && w.lin;
      if (!lin) { bump(khac, 'thieu'); continue; }
      if (lin.k === 'rand') n.rand++;
      else if (lin.k === 'orig') n.orig++;
      else if (lin.k === 'mut') {
        const o = (e.policies || []).find(p => p.lin && p.lin.k === 'orig');
        if (o && o.lin.b === lin.b) n.m1++; else n.m2++;
      } else bump(khac, lin.k);
    }
    const N = n.orig + n.m1 + n.m2 + n.rand;
    const x2 = N ? Object.values(n).reduce((s, k) => s + (k - N / 4) * (k - N / 4) / (N / 4), 0) : null;
    out[br] = { n: N, dem: n, pct: Object.fromEntries(Object.entries(n).map(([k, v]) => [k, pct(v, N)])), khac,
                chi2: rd(x2, 2), p_chi2_3bac: N ? rd(chi2sf3(x2), 5) : null,
                ketLuan: !N ? 'KHONG_CO_DU_LIEU' : chi2sf3(x2) < PREREG.alpha ? 'NGUOI_THANG_KHONG_NGAU_NHIEN — gen trung tính có thể ra "bị kéo" vì đi nhờ' : 'khong_bac_bo_nguoi_thang_ngau_nhien' };
  }
  return out;
}

function holm(ps) {
  // ps: [{key, p}] → pHolm theo thứ tự gốc
  const idx = ps.map((x, i) => i).filter(i => isNum(ps[i].p)).sort((a, b) => ps[a].p - ps[b].p);
  const m = idx.length;
  const adj = new Array(ps.length).fill(null);
  let run = 0;
  idx.forEach((i, k) => { run = Math.max(run, Math.min(1, (m - k) * ps[i].p)); adj[i] = run; });
  return adj;
}

// Dòng Holm tách BA trường hợp, vì "không qua Holm" của một p thô 0,4 và của một p thô 0,02
// là hai chuyện khác nhau mà một câu chung che mất.
function holmText(p, pH) {
  if (!isNum(p)) return null;
  if (p >= PREREG.alpha) return { ma: 'P_THO_DA_GE_005', chu: 'p thô đã ≥ 0,05 — Holm không đổi phán quyết' };
  if (!(pH < PREREG.alpha)) return { ma: 'MAT_SAU_HOLM', chu: 'p thô < 0,05 nhưng KHÔNG còn dưới 0,05 sau Holm' };
  return { ma: 'VAN_DUOI_005', chu: 'VẪN dưới 0,05 sau Holm' };
}

function pedSummary(peds, chains) {
  const out = { _doc: 'Phả hệ quan sát dùng cho null A3. buocThieu: bước gieo probe không ghi đủ → null bốc kiểu A2 riêng bước đó. m1m2MoHo: hai suất đột biến cùng base mà W ≠ R → gán theo khoảng cách gen. m1m2LechKhoangCach: base phân biệt được nhưng khoảng cách gen gán ngược. hsLech: có/không hạt anh hùng không khớp loại ô. thuTuDoi: số (bộ lạc, kỷ nguyên) có số đời gen bị hở.',
                buoc: 0, buocThieu: 0, tuSeededBefore: 0, m1m2MoHo: 0, m1m2LechKhoangCach: 0, hsLech: 0, nguoiThangBangAQuan: 0, thuTuDoi: 0,
                heroDeathUnknown: 0, chuoi: [] };
  // Phả hệ anh hùng TRONG kỷ nguyên, suy ra (xem compileHeroStructure): mỗi (bộ lạc, kỷ
  // nguyên) có bao nhiêu đời, bao nhiêu cái chết, và hạt cuối kỷ cách gen đầu kỷ bao nhiêu
  // thế hệ đột biến. Số này cho người đọc biết null anh hùng dựa trên cây sâu tới đâu.
  const ah = { boLacKyNguyen: 0, doi: 0, chet: 0, khongAiChet: 0, doSauHat: 0, doSauHatMax: 0 };
  for (const c of chains) {
    const p = peds.get(c.id);
    if (!p) continue;
    const i = p.info;
    for (const k of ['buoc', 'tuSeededBefore', 'm1m2MoHo', 'm1m2LechKhoangCach', 'hsLech', 'nguoiThangBangAQuan', 'thuTuDoi']) out[k] += i[k];
    out.buocThieu += i.buocThieu.length;
    out.heroDeathUnknown += num0(c.P.check && c.P.check.heroDeathUnknown);
    out.chuoi.push({ id: c.id, kyNguyenLienTuc: i.nE, kyNguyenSauLoHong: i.kyNguyenSauLoHong, buocThieu: i.buocThieu });
    if (p.nE >= 1) {
      const hc = compileHeroStructure(heroStructure(c), p.nE, new Set());
      for (let e = 1; e <= p.nE; e++) for (const x of hc[e]) {
        ah.boLacKyNguyen++; ah.doi += x.nb; ah.chet += x.D; if (!x.D) ah.khongAiChet++;
        ah.doSauHat += x.path.length; ah.doSauHatMax = Math.max(ah.doSauHatMax, x.path.length);
      }
    }
  }
  const n = ah.boLacKyNguyen;
  out.anhHungTrongKy = { _doc: 'Mỗi (bộ lạc, kỷ nguyên): số đời sinh, số cái chết probe bắt được, và độ sâu của hạt cuối kỷ = số lần đột biến nối gen đầu kỷ tới kỷ lục cuối kỷ (0 = không ai chết, hạt là gen đầu kỷ).',
    boLacKyNguyen: n, doiTrungBinh: rd(n ? ah.doi / n : null, 2), chetTrungBinh: rd(n ? ah.chet / n : null, 2),
    khongAiChet: ah.khongAiChet, doSauHatTrungBinh: rd(n ? ah.doSauHat / n : null, 2), doSauHatMax: ah.doSauHatMax };
  out.thieu = out.buocThieu > 0;
  return out;
}

function phaseA(chains, spec, opt, warn) {
  const win = opt.window;
  const polGenes = opt.genes === 'main' ? ['piety'] : Object.keys(spec.pol);
  const heroGenes = opt.genes === 'main' ? ['braveness'] : Object.keys(spec.hero);
  const thamDo = {};
  const t0 = Date.now();
  const peds = new Map(chains.map(c => [c.id, extractPedigree(c, spec.pol)]));
  const phaHe = pedSummary(peds, chains);
  if (warn) {
    if (phaHe.buocThieu) warn.push(`phả hệ: ${phaHe.buocThieu}/${phaHe.buoc} bước gieo probe không ghi đủ — null A3 bốc kiểu A2 riêng các bước đó, phán quyết mang cờ PHA_HE_THIEU`);
    for (const ch of phaHe.chuoi) if (ch.kyNguyenSauLoHong.length) warn.push(`${ch.id}: thiếu kỷ nguyên ${ch.kyNguyenLienTuc + 1}, bỏ ${ch.kyNguyenSauLoHong.length} kỷ nguyên nằm sau lỗ hổng khỏi Phase A`);
    if (phaHe.m1m2MoHo) warn.push(`phả hệ: ${phaHe.m1m2MoHo} bước có hai suất đột biến cùng base mà W ≠ R — gán m1/m2 theo khoảng cách gen`);
    // Phép gán theo khoảng cách chỉ đáng tin khi có nhiều gen: với 22 gen chính sách, hai
    // suất đột biến của W và R cách nhau cỡ 44 đơn vị z² nên gán ngược là chuyện hiếm (< 1%,
    // ước lượng khi R là đột biến một bước của W); với bộ dữ liệu tổng hợp chỉ 2 gen thì gán
    // ngược ~24% bước (đo 2026-10-01, edge test). Ngưỡng 5% vì thế là ngưỡng cho dữ liệu thật.
    if (phaHe.m1m2LechKhoangCach > 0.05 * phaHe.buoc) warn.push(`phả hệ: ${phaHe.m1m2LechKhoangCach}/${phaHe.buoc} bước gán m1/m2 theo base NGƯỢC với khoảng cách gen (> 5%) — kiểm cách đọc lineage (với ít gen thì phép gán theo khoảng cách tự nó nhiễu)`);
    if (phaHe.hsLech) warn.push(`phả hệ: ${phaHe.hsLech} ô có/không hạt anh hùng không khớp loại ô (game: orig/m1/m2 có hạt, rand không)`);
    if (phaHe.thuTuDoi) warn.push(`phả hệ anh hùng: ${phaHe.thuTuDoi} (bộ lạc, kỷ nguyên) có số đời bị hở — probe sót lần sinh, cấu trúc đời của null thiếu đời`);
    if (phaHe.heroDeathUnknown) warn.push(`phả hệ anh hùng: probe đếm ${phaHe.heroDeathUnknown} cái chết anh hùng không rõ là ai — kỷ lục suy ra có thể sai`);
  }
  for (const [kind, list] of [['pol', polGenes], ['hero', heroGenes]]) for (const g of list) {
    const isMain = (kind === 'pol' && g === 'piety') || (kind === 'hero' && g === 'braveness');
    const n = isMain ? opt.nSim : opt.exploreNSim;
    const r = analyzeGene(chains, spec, kind, g, win, n, peds, { nullSalt: opt.nullSalt, nSimA2: opt.nSimA2 === undefined ? n : opt.nSimA2 });
    if (r) { r.nSim = n; thamDo[g] = r; }
    if (r && r.x1LechGiuaHaiNhanh && r.x1LechGiuaHaiNhanh.length && warn) warn.push(`${kind}:${g}: x(1) KHÁC giữa hai nhánh ở hạt ${r.x1LechGiuaHaiNhanh.join(',')} — T2 trộn cả khác biệt xuất phát`);
  }
  const P = thamDo.piety, B = thamDo.braveness;
  // Dòng độ nhạy: h(e) theo prereg cân MỖI ANH HÙNG như nhau, nên bộ lạc thay đời nhanh
  // nặng ký hơn và Δ có thể đổi chỉ vì nhịp thay đời đổi. Trung bình của trung bình từng
  // bộ lạc gỡ trọng số đó. In kèm, không phán.
  const doNhay = B && B.doNhay_trungBinhBoLac ? B.doNhay_trungBinhBoLac : null;
  const pick = (r, t, br) => !r || r.khongCoDuLieu ? null : t === 'thu2' ? r.thu2 : r.thu1[br];
  const pickA2 = (r, t, br) => !r || !r.nullA2 ? null : t === 'thu2' ? r.nullA2.thu2 : r.nullA2.thu1[br];
  const chinh = MAIN_TESTS.map(([g, t, br]) => {
    const r = g === 'piety' ? P : B;
    const ket = pick(r, t, br);
    if (ket && phaHe.thieu) ket.phanQuyet = ket.phanQuyet + ' [PHA_HE_THIEU]';
    return { key: `${g}_${t}${br ? '_' + br : ''}`, gen: g, phep: t, nhanh: br, ket, ketA2: pickA2(r, t, br),
             nhan: g === 'braveness' ? 'GAN_DUNG' : 'CHINH_XAC' };
  });
  const adj = holm(chinh.map(c => ({ p: c.ket ? c.ket.p : null })));
  const adj2 = holm(chinh.map(c => ({ p: c.ketA2 ? c.ketA2.p : null })));
  chinh.forEach((c, i) => {
    if (c.ket) {
      c.pHolm = rd(adj[i], 5);
      c.quaHolm = isNum(adj[i]) && adj[i] < PREREG.alpha;
      c.holm = holmText(c.ket.p, adj[i]);
    }
    if (c.ketA2) { c.pHolmA2 = rd(adj2[i], 5); c.holmA2 = holmText(c.ketA2.p, adj2[i]); }
  });
  return { nullModel: PREREG.nullModel, nullModelCu: PREREG.nullModelCu, nhanNullCu: A2_LABEL,
           cuaSo: win, cuaSoDu: win[1] - win[0] + 1, nSim: opt.nSim, exploreNSim: opt.exploreNSim,
           nullSeed: PREREG.nullSeed, nullSalt: opt.nullSalt || 0, giay: rd((Date.now() - t0) / 1000, 1),
           chinh, doNhay_braveness_trungBinhBoLac: doNhay, dongDoiNguoiThang: winnerLineage(chains),
           phaHe, xapXiAnhHung: HERO_APPROX, HERO_APPROX, xapXiAnhHung_nullA2: HERO_APPROX_A2, thamDo };
}

function trajTable(chains) {
  const out = {};
  for (const c of chains) {
    const p = trajPol(c, 'piety'), b = trajHero(c, 'braveness');
    const nh = {};
    for (const e of c.eras) nh[e.era] = (e.heroes || []).length;
    out[c.id] = { seed: c.seed, nhanh: c.branch,
      piety: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, rd(v, 3)])),
      braveness: Object.fromEntries(Object.entries(b.h).map(([k, v]) => [k, rd(v, 3)])),
      braveness_trungBinhBoLac: Object.fromEntries(Object.entries(b.t).map(([k, v]) => [k, rd(v, 3)])),
      soAnhHung: nh };
  }
  return out;
}

// ------------------------------------------------------------
// PHASE B
// ------------------------------------------------------------
// B2 phân loại theo ĐÚNG bốn nhánh của wonderBlock() (11-tribe-brain.js:260): ba cửa cứng
// và "mở". Lớp chi tiết W4–W9 của probe tách "mở" ra sáu mảnh, và tách như thế có thể giữ
// mọi mảnh dưới 60% trong khi tổng của chúng vượt 60% (phản biện đợt 1). Nên mảnh chi tiết
// chỉ in để thăm dò.
const wGroup = (w) => !w ? null
  : w === 'W_thu_thanh' ? 'G0_thu_thanh'
  : w.startsWith('W1_') ? 'G1_chua_toi_thien_trieu'
  : w.startsWith('W2_') ? 'G2_chua_ha_du_kinh_do'
  : w.startsWith('W3_') ? 'G3_bo_lac_khac_giu_ky_quan'
  : /^W[4-9]_/.test(w) ? 'G4_mo' : 'G?_' + w;
// Lớp thô kiểu measure-backlog (C4 = mở mà chưa khởi công, C5 = đang xây/đang giữ) — để
// đặt cạnh mốc 12/16 Thiên Mệnh cũ. Lệch cách đếm cũ ở chỗ: chỉ bộ lạc DẪN ĐẦU.
const wCoarse = (w) => {
  const g = wGroup(w);
  if (g !== 'G4_mo') return g;
  return /^W[78]_/.test(w) ? 'C5_dang_xay_hoac_giu' : 'C4_mo_chua_khoi_cong';
};
function regroup(counts, f) { const o = {}; for (const [k, v] of Object.entries(counts || {})) bump(o, f(k), v); return o; }
function modeOf(o) {
  let k = null, v = -1, ties = [];
  for (const [kk, vv] of Object.entries(o || {})) {
    if (vv > v) { v = vv; k = kk; ties = [kk]; } else if (vv === v) ties.push(kk);
  }
  return { k, v, ties };
}
// Hoà phiếu trong một kỷ nguyên: chia đều 1 kỷ nguyên cho các lý do hoà, thay vì để thứ
// tự khoá của object chọn hộ.
function tally(eras, pickCounts) {
  const o = {}; let ties = 0;
  for (const e of eras) {
    const m = modeOf(pickCounts(e));
    if (!m.k) continue;
    if (m.ties.length > 1) ties++;
    for (const k of m.ties) bump(o, k, 1 / m.ties.length);
  }
  return { o, ties };
}
const rank = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ lyDo: k, kyNguyen: rd(v, 2), pct: pct(v, n) }));
const tick10k = (eras) => eras.reduce((s, e) => s + (e.endTick || 0), 0);

function b3Verdict(base, label) {
  const W = String(PREREG.B3_window);
  const unc = base.filter(x => !x.credited);
  const single = unc.filter(x => x.top && x.top[W] && x.top[W].frac >= PREREG.B3_frac);
  const v1 = base.length ? unc.length / base.length : null;
  const v2 = unc.length ? single.length / unc.length : null;
  const ok1 = isNum(v1) && v1 >= PREREG.B3_uncredited, ok2 = isNum(v2) && v2 >= PREREG.B3_single;
  return { mauSo: label,
    ve1: { tuSo: unc.length, mauSo: base.length, pct: pct(unc.length, base.length), nguong: PREREG.B3_uncredited * 100, dat: ok1 },
    ve2: { tuSo: single.length, mauSo: unc.length, pct: pct(single.length, unc.length), nguong: PREREG.B3_single * 100, dat: ok2 },
    ket: !base.length ? 'KHONG_LAM (mẫu số 0)' : (ok1 && ok2 ? 'LAM' : 'KHONG_LAM') };
}

function phaseB(chains, warnOut) {
  const out = {};
  for (const br of ['off', 'on']) {
    const cs = chains.filter(c => c.branch === br);
    const eras = cs.flatMap(c => c.eras.map(e => Object.assign({ _id: c.id, _seed: c.seed }, e)));
    const TO = eras.filter(e => e.outcome === 'het_gio');
    const ketCuc = {};
    for (const e of eras) bump(ketCuc, e.outcome || '?');
    const lw = (e) => (e.lead || {}).w;

    // ---- B2: cửa chặn của bộ lạc dẫn đầu trong kỷ nguyên hết giờ ----
    const G = tally(TO, e => regroup(lw(e), wGroup));
    const Glast = tally(TO, e => { const L = e.lead || {}; return L.last ? { [wGroup(L.last.w)]: 1 } : {}; });
    const Glate = tally(TO, e => regroup((e.lead || {}).wLate, wGroup));
    const Wd = tally(TO, e => lw(e));
    const Cd = tally(TO, e => regroup(lw(e), wCoarse));
    const top = modeOf(G.o);
    const topShare = TO.length && top.k ? top.v / TO.length : null;
    // Mảnh W theo MẪU gộp (không theo phiếu kỷ nguyên): phiếu kỷ nguyên cho mảnh lớn nhất
    // trọn 1 phiếu dù nó chỉ chiếm một phần ba số mẫu của kỷ nguyên đó.
    const pooled = {}; let pooledN = 0;
    for (const e of TO) for (const [k, v] of Object.entries(lw(e) || {})) { bump(pooled, k, v); pooledN += v; }
    const tungKy = TO.map(e => {
      const L = e.lead || {};
      const gm = modeOf(regroup(L.w, wGroup)), wm = modeOf(L.w);
      return { id: e._id, era: e.era, mau: L.n, nhom: gm.k, phanMau: L.n ? rd(gm.v / L.n, 3) : null,
               hoa: gm.ties.length > 1 ? gm.ties : undefined, chiTiet: wm.k, mauCuoi: L.last ? L.last.w : null,
               mauCuoiTick: L.last ? L.last.t : null, doiLanDanDau: L.flips, lechWonderBlock: L.mismatch };
    });
    const B2 = {
      _doc: 'Mỗi kỷ nguyên hết giờ góp 1 phiếu cho nhóm wonderBlock() chiếm nhiều mẫu nhất của bộ lạc dẫn đầu (mẫu mỗi 100 tick); hoà thì chia đều phiếu.',
      soKyNguyenHetGio: TO.length,
      theoNhom: rank(G.o, TO.length), theoNhom_mauCuoi: rank(Glast.o, TO.length), theoNhom_motPhanBaCuoi: rank(Glate.o, TO.length),
      soKyNguyenHoaPhieu: G.ties,
      thamDo_chiTietW: rank(Wd.o, TO.length),
      thamDo_chiTietW_theoMau: Object.entries(pooled).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ lop: k, mau: v, pct: pct(v, pooledN) })),
      thamDo_lopTho_C4C5: rank(Cd.o, TO.length),
      thamDo_ghiChu: 'Lớp thô C4/C5 đặt cạnh mốc 12/16 Thiên Mệnh cũ, nhưng cách đếm lệch measure-backlog: chỉ bộ lạc DẪN ĐẦU, không phải bộ lạc tiến sâu nhất.',
      nhomDauBang: top.k, phan: rd(topShare, 3),
      phanQuyet: !TO.length ? 'KHONG_CO_KY_NGUYEN_HET_GIO'
        : (topShare >= PREREG.B2_share ? `SUA — ${top.k} chiếm ${rd(top.v, 2)}/${TO.length} kỷ nguyên hết giờ` : `KHONG_SUA — cao nhất ${top.k} chỉ ${rd(top.v, 2)}/${TO.length}`),
      tungKyNguyen: tungKy
    };

    // ---- B3: kinh đô sập không ai nhận công ----
    const all = eras.flatMap(e => (e.collapses || []).map(x => Object.assign({ _id: e._id, era: e.era }, x)));
    const combat = all.filter(x => x.combat);
    const W = String(PREREG.B3_window);
    const byCause = {}, byCauseUnc = {};
    for (const x of all) bump(byCause, x.cause);
    const unc = combat.filter(x => !x.credited);
    for (const x of unc) bump(byCauseUnc, x.cause);
    const single = unc.filter(x => x.top && x.top[W] && x.top[W].frac >= PREREG.B3_frac);
    const chinh = b3Verdict(combat, 'kinh đô sập vì BỊ ĐÁNH (mẫu số chính)');
    const phu = b3Verdict(all, 'mọi kinh đô biến mất (cách đếm 12/29 cũ)');
    const doneOnly = combat.filter(x => x.done), doneUnc = doneOnly.filter(x => !x.credited);
    const B3 = {
      _doc: 'Mẫu số chính = kinh đô sập vì BỊ ĐÁNH (quân, quái, Thiên Ma, Sét Trời, tự bắn nhà mình). Diệt vong và dỡ móng tách riêng vì không có ai để nhận công.',
      tatCaBienMat: all.length, theoNguyenNhan: byCause,
      sapViBiDanh: combat.length, khongAiNhanCong: unc.length, khongAiNhanCong_theoNguyenNhan: byCauseUnc,
      theoMauSoChinh: chinh, theoMauSoMoiKinhDo: phu,
      haiMauSoTraiNhau: chinh.ket !== phu.ket,
      trongVe2_keDanhNhieuNhatCHUAcoThienMenh: { tuSo: single.filter(x => !x.top[W].mandate).length, mauSo: single.length,
        ghiChu: 'Kẻ đã có Thiên Mệnh mà nhận thêm công thì không mở khoá gì mới — bản sửa chỉ đổi được ván ở những ca này.' },
      chiKinhDoDaXongMong: { sap: doneOnly.length, khongNhanCong: doneUnc.length, pct: pct(doneUnc.length, doneOnly.length) },
      cuaSo: Object.fromEntries(['600', '1500', '3000'].map(w => [w, {
        motBoLacDich_ge25pct: unc.filter(x => x.top && x.top[w] && x.top[w].frac >= PREREG.B3_frac).length,
        quai_trungVi: rd(median(unc.map(x => x.mon && x.mon[w])), 3),
        boLacDich_trungVi: rd(median(unc.map(x => x.top && x.top[w] ? x.top[w].frac : 0)), 3)
      }])),
      chiTiet_khongNhanCong: unc.map(x => ({ id: x._id, era: x.era, t: x.t, chu: x.owner, xong: x.done, nguyenNhan: x.cause,
        quai: x.mType, top1500: x.top ? x.top[W] : null, quai1500: x.mon ? x.mon[W] : null }))
    };
    // Tập con kỷ nguyên HẾT GIỜ: bối cảnh, không phải mẫu số của prereg.
    const toKeys = new Set(TO.map(e => e._id + '#' + e.era));
    const cTO = combat.filter(x => toKeys.has(x._id + '#' + x.era));
    B3.chiKyNguyenHetGio = { sapViBiDanh: cTO.length, khongAiNhanCong: cTO.filter(x => !x.credited).length,
                             pct: pct(cTO.filter(x => !x.credited).length, cTO.length) };
    B3.apDung = (B2.nhomDauBang === PREREG.mandateGroup && isNum(topShare) && topShare >= PREREG.B2_share);
    const ketText = (v) => v.ket === 'LAM' ? 'LAM_BAN_SUA_CONG_TRANG_PHU' : `KHONG_LAM — vế 1 ${v.ve1.dat ? 'đạt' : 'trượt'}, vế 2 ${v.ve2.dat ? 'đạt' : 'trượt'}`;
    B3.phanQuyet = !B3.apDung
      ? `KHONG_AP_DUNG — B2 không ra ${PREREG.mandateGroup} ≥ 60% (${B2.nhomDauBang || '—'} ${B2.phan === null ? '' : (B2.phan * 100).toFixed(1) + '%'}); số liệu vẫn in để đọc`
      : !combat.length ? 'KHONG_LAM — 0 kinh đô sập vì bị đánh, không có công trạng nào để chia lại'
      : ketText(chinh);
    B3.phanQuyet_mauSoMoiKinhDo = ketText(phu);
    if (B3.haiMauSoTraiNhau) {
      const m = `nhánh ${br}: B3 theo mẫu số chính ra ${chinh.ket}, theo "mọi kinh đô biến mất" ra ${phu.ket} — hai cách đếm TRÁI NHAU; phán quyết theo mẫu số chính`;
      B3.canhBao = m;
      warnOut.push(m);
    }
    // Prereg quyết Phase B bằng nhánh TẮT; nhánh bật chỉ để đọc kèm.
    if (br === 'on') {
      B2.phanQuyet = 'BAO_KEM (prereg quyết bằng nhánh tắt) — ' + B2.phanQuyet;
      B3.phanQuyet = 'BAO_KEM (prereg quyết bằng nhánh tắt) — ' + B3.phanQuyet;
    }

    // ---- quyền năng và dòng sử ----
    const T = tick10k(eras);
    const pw = {}, bl = {}, tpl = {};
    let major = 0, logN = 0;
    for (const e of eras) {
      for (const [id, o] of Object.entries(e.pow || {})) for (const [s, n] of Object.entries(o)) bump(pw, id + ':' + s, n);
      for (const [s, o] of Object.entries(e.bless || {})) for (const [k, n] of Object.entries(o)) bump(bl, s + ':' + k, n);
      if (e.log) { major += e.log.major || 0; logN += e.log.n || 0; for (const [k, n] of Object.entries(e.log.tpl || {})) bump(tpl, k, n); }
    }
    const per = (n) => T ? rd(10000 * n / T, 2) : null;
    const QN = {
      tongTick: T,
      quyenNang_moi10k: Object.fromEntries(Object.entries(pw).filter(([k, n]) => n > 0 && !k.endsWith(':refused')).map(([k, n]) => [k, per(n)])),
      quyenNang_tuChoi: Object.fromEntries(Object.entries(pw).filter(([k, n]) => n > 0 && k.endsWith(':refused')).map(([k, n]) => [k, n])),
      banPhuoc_moi10k: Object.fromEntries(Object.entries(bl).map(([k, n]) => [k, per(n)])),
      dongSuMajor_moi10k: per(major), dongSu_moi10k: per(logN),
      khoangLangMajorDaiNhat_trungVi: median(eras.map(e => e.log ? Math.max(e.log.maxGap || 0, e.log.maxGapEnd || 0) : null)),
      major_theoMau_top12: Object.entries(tpl).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => ({ mau: k, n }))
    };

    const expect = PREREG.seeds * 30;
    const B1 = { hetGio: TO.length, mauSo: eras.length, pct: pct(TO.length, eras.length),
      phanQuyet: br !== 'off' ? 'CHI_BAO_KEM (prereg lấy nhánh tắt)'
        : (!eras.length ? 'KHONG_CO_DU_LIEU' : (TO.length / eras.length <= PREREG.B1_rate ? 'DONG_PHASE — 6/8 cũ là phương sai' : 'TIEP — tỉ lệ hết giờ > 10%')),
      ghiChu: eras.length < expect ? `Sửa đổi A2 dự kiến ${expect} kỷ nguyên mỗi nhánh (${PREREG.seeds} hạt × 30), có ${eras.length}` : null };
    // Bước 1 của prereg đứng TRƯỚC bước 2: tỉ lệ hết giờ <= 10% thì đóng phase, và mọi
    // phán quyết phía sau chỉ còn là số để đọc.
    if (String(B1.phanQuyet).startsWith('DONG_PHASE')) {
      B2.phanQuyet = 'KHONG_AP_DUNG (B1 đóng phase) — ' + B2.phanQuyet;
      B3.apDung = false;
      B3.phanQuyet = 'KHONG_AP_DUNG (B1 đóng phase)';
    }
    out[br] = { soChuoi: cs.length, soKyNguyen: eras.length, ketCuc, B1, B2, B3, QN };
  }
  return out;
}

function perPair(chains) {
  const seeds = [...new Set(chains.map(c => c.seed))].sort((a, b) => a - b);
  return seeds.map(s => {
    const row = { seed: s };
    for (const br of ['off', 'on']) {
      const c = chains.find(x => x.seed === s && x.branch === br);
      if (!c) { row[br] = null; continue; }
      const eras = c.eras;
      const T = tick10k(eras);
      let pw = 0, maj = 0, bl = 0, auto = 0;
      for (const e of eras) {
        for (const o of Object.values(e.pow || {})) { pw += (o.manual || 0) + (o.auto || 0) + (o.other || 0); auto += o.auto || 0; }
        for (const o of Object.values(e.bless || {})) for (const n of Object.values(o)) bl += n;
        maj += e.log ? e.log.major || 0 : 0;
      }
      const col = eras.flatMap(e => e.collapses || []).filter(x => x.combat);
      row[br] = {
        kyNguyen: eras.length, hetGio: eras.filter(e => e.outcome === 'het_gio').length,
        kyQuan: eras.filter(e => e.outcome === 'thang_ky_quan').length,
        thongNhat: eras.filter(e => e.outcome === 'thang_chinh_phat').length,
        quyenNang_moi10k: T ? rd(10000 * pw / T, 2) : null, tuDong_moi10k: T ? rd(10000 * auto / T, 2) : null,
        banPhuoc_moi10k: T ? rd(10000 * bl / T, 2) : null,
        major_moi10k: T ? rd(10000 * maj / T, 2) : null,
        kinhDoSap: col.length, khongNhanCong: col.filter(x => !x.credited).length,
        anhHung: eras.reduce((s, e) => s + (e.heroes || []).length, 0)
      };
    }
    return row;
  });
}

// ------------------------------------------------------------
// IN
// ------------------------------------------------------------
function fmtTest(v, a2) {
  if (!v) return '—';
  const g = v.tieuChiGoc;
  return `${v.phanQuyet}${v.tamTinh ? ' (tạm tính: ' + v.tamTinh + ')' : ''} · T=${v.T} vs E_null=${v.E_null} (sd ${v.sd_null}, z ${v.z}) · p=${v.p}` +
    `${v.ghiChu ? ' · ' + v.ghiChu : ''}\n` +
    `        tiêu chí gốc: ${g.ket} · cùng dấu ${g.cungDau}/${v.n} (cần ${g.nguongDau}) · trung vị ${g.trungVi} = ${g.trungViTrenSigma}σ · dương tính giả dưới null thả gen ${(g.duongTinhGia_null * 100).toFixed(1)}%` +
    (a2 ? `, dưới null A2 ${(a2.tieuChiGoc.duongTinhGia_null * 100).toFixed(1)}%` : '');
}

function printAll(R, quiet) {
  const L = [];
  const p = (s) => L.push(s);
  p(`== analyze-selection ${R.at} · thư mục ${R.dir}`);
  for (const [key, label] of [['codeHash', 'codeHash'], ['probeHash', 'probeHash'], ['driveHash', 'driveHash']]) {
    const hk = Object.entries(R.chatLuong[key] || {});
    p(`${label}: ${hk.map(([k, n]) => `${key === 'codeHash' ? k : String(k).slice(0, 40)} (${n} chuỗi)`).join(' · ') || '—'}${hk.length === 1 && !hk[0][0].startsWith('(') ? '' : '   <-- KHÔNG đồng nhất hoặc thiếu'}`);
  }
  if (R.sigma) p(`bounds đọc từ ${R.sigma.codeRoot} · codeHash gốc ấy ${String(R.sigma.codeRootHash).slice(0, 12)} → ${R.sigma.codeRootHashKhop === null ? 'không có codeHash chuỗi để so' : R.sigma.codeRootHashKhop ? 'khớp các chuỗi' : 'KHÁC các chuỗi'}`);
  p(`cửa sổ ${R.phaseA ? R.phaseA.cuaSo.join('..') : '-'} · nSim ${R.opt.nSim} (thăm dò ${R.opt.exploreNSim}) · hạt PRNG null ${PREREG.nullSeed}${R.opt.nullSalt ? ' trộn salt ' + R.opt.nullSalt : ''}` +
    `${R.lechPrereg.length ? '  [LỆCH_PREREG: ' + R.lechPrereg.join('; ') + ' — phán quyết dưới đây KHÔNG phải phán quyết đăng ký trước]' : ''}`);
  p('');
  p('-- Dữ liệu --');
  if (R.chatLuong.jobCheck.soJob !== null) p(`  jobs.json: ${R.chatLuong.jobCheck.soJob} job · thiếu báo cáo ${R.chatLuong.jobCheck.thieu.length}${R.chatLuong.jobCheck.thieu.length ? ': ' + R.chatLuong.jobCheck.thieu.join(', ') : ''}`);
  for (const r of R.chatLuong.rows) {
    p(`  ${r.id.padEnd(12)} seed=${r.seed} ${r.nhanh.padEnd(3)} ${r.nguon.padEnd(7)} ${r.kyNguyen}/${r.mucTieu} kỷ nguyên · probeErr=${r.probeErrors}+${r.errN} · ms/tick=${r.msPerTick} · ${r.commit} · hash ${r.codeHash ? String(r.codeHash).slice(0, 12) : '—'}`);
  }
  for (const w of R.chatLuong.warn) p('  ! ' + w);
  if (!R.chatLuong.warn.length) p('  (không có cảnh báo)');
  p('');
  if (R.coChe) {
    const m = R.coChe;
    p(`-- Kiểm cơ chế null trên dữ liệu thật (bounds đọc từ ${R.sigma ? R.sigma.codeRoot : '?'}) --`);
    p(`  ô gieo → chính sách kỷ sau: lệch ${m.gieoSangKySau.lech}/${m.gieoSangKySau.n} · suất 'orig' = chính sách đầu kỷ của người thắng: lệch ${m.origLaNguoiThang.lech}/${m.origLaNguoiThang.n} · người thắng gieo = người thắng endEra: lệch ${m.nguoiThang_gieoKhopEndEra.lech}/${m.nguoiThang_gieoKhopEndEra.n}`);
    p(`  đột biến chính sách z: n=${m.zChinhSach.n}, tb ${m.zChinhSach.tb}, dlc ${m.zChinhSach.dlc} · suất rand u: n=${m.uRand.n}, tb ${m.uRand.tb}, ngoài range ${m.uRand.ngoaiRange}`);
    p(`  hạt anh hùng = kỷ lục fitness (luật '>' chặt): lệch ${m.hatAnhHung_kyLucFitness.lech}/${m.hatAnhHung_kyLucFitness.n} · đời trước cái chết đầu = gen đầu kỷ: lệch ${m.dauKyAnhHung_genDauKy.lech}/${m.dauKyAnhHung_genDauKy.n}`);
    p(`  đột biến anh hùng z qua kỷ: n=${m.zAnhHungQuaKy.n}, tb ${m.zAnhHungQuaKy.tb}, dlc ${m.zAnhHungQuaKy.dlc} · trong kỷ: n=${m.zAnhHungTrongKy.n}, tb ${m.zAnhHungTrongKy.tb}, dlc ${m.zAnhHungTrongKy.dlc} · ô rand u tb ${m.uAnhHungRand.tb} (n=${m.uAnhHungRand.n})`);
    p(m.loi.length ? '  ! MÔ HÌNH NULL LỆCH GAME: ' + m.loi.join(' · ') + ' — p-value bên dưới không đáng tin' : '  → mô hình null khớp mọi bước gieo gen đã ghi');
    p('');
  }
  if (R.sigma) {
    p('-- σ một bước đột biến (dùng cho tiêu chí gốc) --');
    for (const g of ['piety', 'braveness']) {
      const k = R.sigma.kiem[g]; if (!k) continue;
      p(`  ${g}: prereg ${k.prereg} · CONFIG ${k.tuCONFIG} (${k.cachTinh}) → ${k.khop ? 'khớp' : 'KHÁC'}`);
    }
    p('');
  }
  if (R.quyDao && !quiet) {
    p('-- Quỹ đạo piety (gen bộ lạc, trung bình 4 bộ lạc đầu kỷ nguyên) và braveness (anh hùng sinh trong kỷ nguyên) --');
    for (const [id, t] of Object.entries(R.quyDao)) {
      const eras = Object.keys(t.piety).map(Number).sort((a, b) => a - b);
      p(`  ${id} piety     : ${eras.map(e => t.piety[e] === null ? '  -  ' : t.piety[e].toFixed(3)).join(' ')}`);
      p(`  ${id} braveness : ${eras.map(e => t.braveness[e] === null ? '  -  ' : t.braveness[e].toFixed(3)).join(' ')}   (anh hùng/kỷ: ${eras.map(e => t.soAnhHung[e]).join(',')})`);
    }
    p('');
  }
  if (R.phaseA) {
    const A = R.phaseA;
    const ph = A.phaHe;
    p(`-- Phả hệ quan sát (đầu vào của null A3) --`);
    p(`  bước gieo ${ph.buoc} · thiếu ${ph.buocThieu} · lấy từ seededBefore ${ph.tuSeededBefore} · m1/m2 mơ hồ ${ph.m1m2MoHo} · m1/m2 theo base ngược khoảng cách gen ${ph.m1m2LechKhoangCach} · hạt anh hùng lệch loại ô ${ph.hsLech} · số đời hở ${ph.thuTuDoi} · chết anh hùng không rõ ${ph.heroDeathUnknown}`);
    const ak = ph.anhHungTrongKy;
    if (ak) p(`  anh hùng trong kỷ (cha–con SUY RA từ sinh/chết/fitness): ${ak.boLacKyNguyen} (bộ lạc, kỷ nguyên) · ${ak.doiTrungBinh} đời và ${ak.chetTrungBinh} cái chết mỗi ô · ${ak.khongAiChet} ô không ai chết · hạt cuối kỷ sâu ${ak.doSauHatTrungBinh} lần đột biến (tối đa ${ak.doSauHatMax})`);
    p('');
    p(`-- PHASE A · năm phép thử CHÍNH (Sửa đổi A3: p hai phía so với null THẢ GEN THEO PHẢ HỆ QUAN SÁT, "bị kéo" khi p < ${PREREG.alpha}) --`);
    for (const c of A.chinh) {
      p(`  ${c.key.padEnd(22)} [${c.nhan}] ${fmtTest(c.ket, c.ketA2)}`);
      if (c.ket) {
        p(`        Holm (5 phép thử, null A3): p=${c.pHolm} → ${c.holm ? c.holm.chu : '—'}`);
        p(`        theo hạt (v = Δ hoặc D, Ev = kỳ vọng null A3): ${c.ket.tungHat.map(x => `${x.seed}:${x.v}/${x.Ev_null}`).join(' ')}`);
      }
      if (c.ketA2) {
        const v = c.ketA2;
        p(`        [${A2_LABEL}] ${v.tamTinh || v.phanQuyet} · E_null=${v.E_null} (sd ${v.sd_null}, z ${v.z}) · p=${v.p} · Holm p=${c.pHolmA2} → ${c.holmA2 ? c.holmA2.chu : '—'}`);
      }
    }
    const piety = A.thamDo.piety;
    if (piety && !piety.khongCoDuLieu) p(`  tiêu chí gốc, Thử 1 piety "bị kéo" ở ít nhất một trong hai nhánh: dưới null thả gen ${(piety.thu1_itNhatMotNhanh_tieuChiGoc_duongTinhGia * 100).toFixed(1)}%` +
      (piety.nullA2 ? `, dưới null A2 ${(piety.nullA2.thu1_itNhatMotNhanh_tieuChiGoc_duongTinhGia * 100).toFixed(1)}%` : ''));
    const dn = A.doNhay_braveness_trungBinhBoLac;
    if (dn) {
      p('  Độ nhạy braveness — trung bình của trung bình từng bộ lạc, cùng lần mô phỏng null A3 (không phán):');
      for (const br of ['off', 'on']) if (dn.thu1[br]) p(`        T1 ${br}: ${dn.thu1[br].tamTinh || dn.thu1[br].phanQuyet} · T=${dn.thu1[br].T} vs E_null=${dn.thu1[br].E_null} · p=${dn.thu1[br].p}`);
    }
    p(`  braveness mang nhãn GẦN ĐÚNG — chỗ xấp xỉ: analysis.json → phaseA.HERO_APPROX (${A.HERO_APPROX.length} mục; của null A2: phaseA.xapXiAnhHung_nullA2). Mô phỏng null mất ${A.giay} s.`);
    p('  Chiều LÊN/XUỐNG chỉ đọc như hướng chọn lọc khi null A3 bác bỏ; null A2 bác bỏ một mình chỉ nói "người thắng không ngẫu nhiên".');
    p('  Bối cảnh — dòng dõi của người thắng (null A2: orig · m1 đột biến người thắng cũ · m2 đột biến á quân cũ · rand, mỗi loại 25%):');
    for (const br of ['off', 'on']) {
      const d = A.dongDoiNguoiThang[br];
      p(`        ${br}: n=${d.n} · ${Object.entries(d.dem).map(([k, v]) => `${k} ${v} (${d.pct[k]}%)`).join(' · ')} · χ²=${d.chi2}, p=${d.p_chi2_3bac} → ${d.ketLuan}`);
    }
    p('');
    if (!quiet) {
      p(`-- PHASE A · THĂM DÒ (so sánh bội, ${Object.keys(A.thamDo).length} gen × 3 phép thử; không dùng để kết luận). null A3: phán · p · (p null A2) · [tiêu chí gốc] --`);
      for (const [g, r] of Object.entries(A.thamDo)) {
        if (r.khongCoDuLieu) { p(`  ${(r.kind + ':' + g).padEnd(19)} không có dữ liệu`); continue; }
        const s = (v, v2) => !v ? '—'.padEnd(38) : `${(v.tamTinh || v.phanQuyet).replace(' [PHA_HE_THIEU]', '').padEnd(13)} p=${String(v.p).padEnd(7)} (${v2 ? String(v2.p).padEnd(7) : '—'.padEnd(7)}) [${v.tieuChiGoc.ket === 'TROI' ? 'trôi' : 'kéo'}]`;
        const a2 = r.nullA2 || { thu1: {}, thu2: null };
        p(`  ${(r.kind + ':' + g).padEnd(19)} tắt ${s(r.thu1.off, a2.thu1.off)} | bật ${s(r.thu1.on, a2.thu1.on)} | bật−tắt ${s(r.thu2, a2.thu2)}  (nSim ${r.nSim})`);
      }
      p('');
    }
  }
  if (R.phaseB) {
    for (const br of ['off', 'on']) {
      const B = R.phaseB[br];
      if (!B) continue;
      p(`-- PHASE B · nhánh ${br === 'off' ? 'TẮT (prereg)' : 'BẬT (báo kèm)'} · ${B.soChuoi} chuỗi, ${B.soKyNguyen} kỷ nguyên · kết cục ${JSON.stringify(B.ketCuc)}`);
      p(`  B1 hết giờ ${B.B1.hetGio}/${B.B1.mauSo} = ${B.B1.pct}% → ${B.B1.phanQuyet}${B.B1.ghiChu ? ' · ' + B.B1.ghiChu : ''}`);
      const r = (a) => a.map(x => x.lyDo + ' ' + x.kyNguyen + ' (' + x.pct + '%)').join(' · ') || '—';
      p(`  B2 nhóm wonderBlock() của bộ lạc dẫn đầu, kỷ nguyên hết giờ: ${r(B.B2.theoNhom)} · hoà phiếu ${B.B2.soKyNguyenHoaPhieu}`);
      p(`     mẫu cuối: ${r(B.B2.theoNhom_mauCuoi)} · một phần ba cuối: ${r(B.B2.theoNhom_motPhanBaCuoi)}`);
      p(`     → ${B.B2.phanQuyet}`);
      if (!quiet) {
        p(`     thăm dò, lớp chi tiết W (phiếu kỷ nguyên): ${r(B.B2.thamDo_chiTietW)}`);
        p(`     thăm dò, lớp chi tiết W (mẫu gộp): ${B.B2.thamDo_chiTietW_theoMau.map(x => x.lop + ' ' + x.pct + '%').join(' · ') || '—'}`);
        p(`     thăm dò, lớp thô C4/C5 (chỉ bộ lạc dẫn đầu, lệch cách đếm measure-backlog): ${r(B.B2.thamDo_lopTho_C4C5)}`);
      }
      const b3 = B.B3;
      p(`  B3 kinh đô biến mất ${b3.tatCaBienMat} ${JSON.stringify(b3.theoNguyenNhan)}; sập vì bị đánh ${b3.sapViBiDanh}, không ai nhận công ${b3.khongAiNhanCong}`);
      for (const v of [b3.theoMauSoChinh, b3.theoMauSoMoiKinhDo]) {
        p(`     [${v.mauSo}] vế 1: ${v.ve1.tuSo}/${v.ve1.mauSo} = ${v.ve1.pct}% (ngưỡng 30%) ${v.ve1.dat ? 'ĐẠT' : 'trượt'} · vế 2: ${v.ve2.tuSo}/${v.ve2.mauSo} = ${v.ve2.pct}% (ngưỡng 50%) ${v.ve2.dat ? 'ĐẠT' : 'trượt'} → ${v.ket}`);
      }
      if (b3.haiMauSoTraiNhau) p('     ! HAI MẪU SỐ TRÁI NHAU — phán quyết theo mẫu số chính');
      p(`     trong vế 2, kẻ đánh chưa có Thiên Mệnh ${b3.trongVe2_keDanhNhieuNhatCHUAcoThienMenh.tuSo}; chỉ kỷ nguyên hết giờ: sập vì bị đánh ${b3.chiKyNguyenHetGio.sapViBiDanh}, không ai nhận công ${b3.chiKyNguyenHetGio.khongAiNhanCong}`);
      p(`     → ${b3.phanQuyet}`);
      const q = B.QN;
      p(`  Quyền năng /10k tick: ${JSON.stringify(q.quyenNang_moi10k)} · ban phước /10k: ${JSON.stringify(q.banPhuoc_moi10k)}`);
      p(`  Dòng sử major /10k tick: ${q.dongSuMajor_moi10k} (mọi dòng ${q.dongSu_moi10k}) · khoảng lặng major dài nhất, trung vị ${q.khoangLangMajorDaiNhat_trungVi} tick`);
      p('');
    }
  }
  p('-- Theo từng cặp hạt giống --');
  for (const r of R.theoCap) {
    const f = (x) => x ? `${x.kyNguyen}k hết giờ ${x.hetGio} KQ ${x.kyQuan} TN ${x.thongNhat} · QN ${x.quyenNang_moi10k}/10k (tự động ${x.tuDong_moi10k}) · phước ${x.banPhuoc_moi10k}/10k · major ${x.major_moi10k}/10k · đô sập ${x.kinhDoSap} (vô chủ ${x.khongNhanCong}) · anh hùng ${x.anhHung}` : '—';
    p(`  seed ${r.seed} tắt: ${f(r.off)}`);
    p(`  seed ${r.seed} bật: ${f(r.on)}`);
  }
  return L.join('\n');
}

// ------------------------------------------------------------
// PHÂN TÍCH (dùng chung cho dòng lệnh và bộ hiệu chuẩn)
// ------------------------------------------------------------
function analyze(chains, skipped, opt) {
  const q = quality(chains, skipped || [], opt.jobs || null);
  const game = loadGameSpec(pickCodeRoot(chains, opt, q.warn));
  const spec = buildSpec(chains, game, q.warn);
  const lech = [];
  if (opt.window[0] !== PREREG.window[0] || opt.window[1] !== PREREG.window[1]) lech.push(`cửa sổ ${opt.window.join('..')} ≠ ${PREREG.window.join('..')}`);
  if (opt.nSim !== PREREG.nSim) lech.push(`nSim ${opt.nSim} ≠ ${PREREG.nSim}`);
  const coChe = spec ? mechChecks(chains, spec) : null;
  if (coChe && coChe.loi.length) q.warn.push('mô hình null lệch game trên dữ liệu thật: ' + coChe.loi.join(' · '));
  if (opt.nullSalt) lech.push(`hạt null trộn salt ${opt.nullSalt} (chế độ hiệu chuẩn)`);
  const phB = phaseB(chains, q.warn);
  const phA = spec ? phaseA(chains, spec, opt, q.warn) : null;
  return {
    at: new Date().toISOString(), dir: opt.dir || null, prereg: PREREG, lechPrereg: lech,
    opt: { window: opt.window, nSim: opt.nSim, exploreNSim: opt.exploreNSim, genes: opt.genes, nullSalt: opt.nullSalt || 0 },
    chatLuong: q,
    sigma: spec ? { kiem: spec.kiem, codeRoot: spec.codeRoot, codeRootHash: spec.codeRootHash, codeRootHashKhop: spec.codeRootHashKhop,
                    nguon: spec.nguon, polMut: spec.polMut, heroMut: spec.heroMut } : null,
    coChe,
    quyDao: trajTable(chains),
    phaseA: phA,
    phaseB: phB,
    theoCap: perPair(chains)
  };
}

// ------------------------------------------------------------
// --selftest: kiểm mô hình null với đáp số tính được
// ------------------------------------------------------------
// (1) Chính sách, KHÔNG kẹp: E[x(e)] = c + (x̄(1) − c)·0,75^(e−1), c = trung điểm range —
//     giải tích, vì mỗi kỷ nguyên ba suất giữ kỳ vọng của một bộ lạc bốc đều và suất
//     thứ tư có kỳ vọng c.
// (2) Chính sách, CÓ kẹp (bounds thật): trung bình phân phối mean(x(21..30)) phải trùng
//     trung bình dừng đo bằng một chuỗi rất dài.
// (3) Anh hùng, KHÔNG kẹp: gen là martingale trong kỷ nguyên (đột biến trung bình 0, ai
//     thành kỷ lục không phụ thuộc gen), nên E[h(e)] = c + (m(1) − c)·0,75^(e−1) với e >= 2,
//     m(1) = trung bình gen đầu kỷ 1 của bốn bộ lạc.
// (4) Anh hùng, CÓ kẹp: range và bounds braveness đối xứng quanh 0,5 nên trung bình dừng
//     là 0,5; đo bằng chuỗi dài.
// (5) Tỉ lệ dương tính giả của TIÊU CHÍ GỐC khi x(1) bốc đều trong range như randomPolicy
//     (cùng thiết lập với phản biện đợt 1, nhưng 10 hạt giống theo A2): in số, không phán.
function selftest(opt) {
  const game = loadGameSpec(opt.code ? path.resolve(opt.code) : REPO);
  if (game.err.length) die('nạp mã game: ' + game.err.join('; '));
  const P = game.POLICY_SPEC.piety, H = game.HERO_GENE_SPEC.braveness;
  const mk = (s, mut, unbounded) => ({ lo: s.range[0], hi: s.range[1], span: s.range[1] - s.range[0],
    blo: unbounded ? -Infinity : s.bounds[0], bhi: unbounded ? Infinity : s.bounds[1], sd: mut * (s.range[1] - s.range[0]) });
  const gpU = mk(P, game.polMut, true), gpB = mk(P, game.polMut, false);
  const ghU = mk(H, game.heroMut, true), ghB = mk(H, game.heroMut, false);
  const lines = [];
  let allOk = true;
  const check = (name, got, want, se) => {
    const z = (got - want) / se;
    const ok = Math.abs(z) <= 4;
    allOk = allOk && ok;
    lines.push(`  ${ok ? 'ĐẠT ' : 'TRƯỢT'} ${name}: mô phỏng ${got.toFixed(5)} vs đáp số ${want.toFixed(5)} (sai ${(got - want).toFixed(5)}, ${z.toFixed(2)} SE)`);
  };
  const W = PREREG.window, NE = 30;
  const winEras = []; for (let e = W[0]; e <= W[1]; e++) winEras.push(e);
  const geo = (e) => Math.pow(0.75, e - 1);
  const winGeo = winEras.reduce((s, e) => s + geo(e), 0) / winEras.length;

  // (1)
  {
    const rng = makeRng(101), M = 200000, x1 = [0.62, 0.66, 0.64, 0.68], c = (gpU.lo + gpU.hi) / 2, m1 = 0.65;
    const buf = new Float64Array(NE + 1);
    const at = [2, 3, 5, 10], s = {}, s2 = {};
    for (const k of [...at, 'w']) { s[k] = 0; s2[k] = 0; }
    for (let i = 0; i < M; i++) {
      simPolicyChain(rng, x1, gpU, NE, buf);
      for (const e of at) { s[e] += buf[e]; s2[e] += buf[e] * buf[e]; }
      const w = winMeanArr(buf, winEras); s.w += w; s2.w += w * w;
    }
    for (const k of [...at, 'w']) {
      const m = s[k] / M, se = Math.sqrt((s2[k] / M - m * m) / M);
      check(`(1) chính sách không kẹp, ${k === 'w' ? 'mean x(21..30)' : 'E[x(' + k + ')]'}`, m, c + (m1 - c) * (k === 'w' ? winGeo : geo(k)), se);
    }
  }
  // (2)
  {
    const rng = makeRng(202), M = 100000, x1 = [0.02, 0.05, 0.08, 0.11];
    const buf = new Float64Array(NE + 1);
    let s = 0, s2 = 0;
    for (let i = 0; i < M; i++) { simPolicyChain(rng, x1, gpB, NE, buf); const w = winMeanArr(buf, winEras); s += w; s2 += w * w; }
    const m = s / M, se = Math.sqrt((s2 / M - m * m) / M);
    // Chuỗi dài: 4.000.000 kỷ nguyên liền một mạch (simPolicyChain chỉ trả trung bình nên
    // không nối khúc được — vòng dưới là cùng luật, giữ đủ bốn bộ lạc). Sai số chuẩn theo
    // 400 lô để khử tự tương quan giữa các kỷ nguyên liền nhau.
    const L = 4000000, B = 400, per = L / B;
    const batch = [];
    const r2 = makeRng(203);
    {
      const { u } = r2; const { lo, span, blo, bhi, sd } = gpB;
      const pop = new Float64Array([0.4, 0.4, 0.4, 0.4]);
      let acc = 0, n = 0;
      for (let e = 1; e <= L + 1000; e++) {
        const w = (u() * 4) | 0; let r = (u() * 3) | 0; if (r >= w) r++;
        const pw = pop[w], pr = pop[r];
        pop[0] = pw; pop[1] = clampTo(pw + r2.gauss() * sd, blo, bhi); pop[2] = clampTo(pr + r2.gauss() * sd, blo, bhi); pop[3] = lo + u() * span;
        if (e > 1000) { acc += (pop[0] + pop[1] + pop[2] + pop[3]) / 4; n++; if (n === per) { batch.push(acc / per); acc = 0; n = 0; } }
      }
    }
    const lm = mean(batch), lse = sdOf(batch) / Math.sqrt(batch.length);
    // Cửa sổ còn nhớ x(1) ở mức (x̄(1) − c)·winGeo; cộng phần đó vào đáp số (bỏ qua ảnh hưởng của kẹp lên phần nhớ — nhỏ hơn 1e-4).
    const resid = (0.065 - 0.4) * winGeo;
    check('(2) chính sách có kẹp, mean x(21..30) vs trung bình dừng (chuỗi 4.000.000 kỷ nguyên) + phần nhớ x(1)', m, lm + resid, Math.sqrt(se * se + lse * lse));
    lines.push(`        trung bình dừng piety có kẹp = ${lm.toFixed(5)} (trung điểm range ${(gpB.lo + gpB.hi) / 2}); phần nhớ x(1) ở cửa sổ ${resid.toFixed(5)}`);
  }
  // Cấu trúc đời tổng hợp cho (3)(4): mỗi ô 12 đời, fitness cố định không theo gen, đời cuối sống tới hết kỷ.
  const mkStruct = (nE, rng) => {
    const st = {};
    for (let e = 1; e <= nE; e++) st[e] = [0, 1, 2, 3].map(() => {
      const n = 6 + ((rng.u() * 10) | 0);
      const f = [];
      for (let k = 0; k < n; k++) { f.push(0, 0, 0); if (k < n - 1) f.push(1, k, Math.round(rng.u() * 30)); }
      return Float64Array.from(f);
    });
    return st;
  };
  // (3)
  {
    const rng = makeRng(303), M = 100000, start = [0.80, 0.86, 0.78, 0.84], c = (ghU.lo + ghU.hi) / 2, m1 = 0.82;
    const st = mkStruct(NE, makeRng(304));
    const bh = new Float64Array(NE + 1), bt = new Float64Array(NE + 1), hg = new Float64Array(4096);
    const at = [2, 3, 5, 10], s = {}, s2 = {};
    for (const k of [...at, 'w']) { s[k] = 0; s2[k] = 0; }
    for (let i = 0; i < M; i++) {
      simHeroChain(rng, start, ghU, st, NE, bh, bt, [new Float64Array(0)], hg);
      for (const e of at) { s[e] += bh[e]; s2[e] += bh[e] * bh[e]; }
      const w = winMeanArr(bh, winEras); s.w += w; s2.w += w * w;
    }
    for (const k of [...at, 'w']) {
      const m = s[k] / M, se = Math.sqrt((s2[k] / M - m * m) / M);
      check(`(3) anh hùng không kẹp, ${k === 'w' ? 'mean h(21..30)' : 'E[h(' + k + ')]'}`, m, c + (m1 - c) * (k === 'w' ? winGeo : geo(k)), se);
    }
  }
  // (4)
  {
    const rng = makeRng(404), M = 40000, start = [0.5, 0.5, 0.5, 0.5];
    const st = mkStruct(NE, makeRng(405));
    const bh = new Float64Array(NE + 1), bt = new Float64Array(NE + 1), hg = new Float64Array(4096);
    let s = 0, s2 = 0;
    for (let i = 0; i < M; i++) { simHeroChain(rng, start, ghB, st, NE, bh, bt, [new Float64Array(0)], hg); const w = winMeanArr(bh, winEras); s += w; s2 += w * w; }
    const m = s / M, se = Math.sqrt((s2 / M - m * m) / M);
    check('(4) anh hùng có kẹp, mean h(21..30) vs 0,5 (đối xứng)', m, 0.5, se);
  }
  // (6)(7) Null A3 trên một phả hệ tổng hợp có đáp số: không kẹp thì đột biến giữ kỳ vọng
  // của cha, suất rand có kỳ vọng c = trung điểm range, và ai thành kỷ lục không phụ thuộc
  // gen — nên kỳ vọng của từng ô là một phép truy hồi TUYẾN TÍNH theo phả hệ:
  //   E_i(e+1) = E_src(e) nếu ô i có cha, = c nếu suất rand;
  // bước thiếu (ok:false, bốc kiểu A2) cho mọi ô (3·Ē(e) + c)/4 với Ē = trung bình bốn bộ lạc.
  // Anh hùng: mỗi đời sinh trong kỷ e có kỳ vọng E_t(e) của ô mình, nên
  //   E[h(e)] = Σ_t n_t·E_t(e) / Σ_t n_t (n_t = số đời sinh của ô t), và hạt = E_t(e).
  {
    const pr = makeRng(606);
    const mkPed = (nE) => {
      const steps = new Array(nE + 1).fill(null);
      for (let e = 1; e < nE; e++) steps[e] = e === 5 ? { ok: false, why: 'thu' } : Object.assign({}, randomStep(pr, newStepScratch()));
      for (let e = 1; e < nE; e++) if (steps[e].ok) steps[e] = { ok: true, W: steps[e].src[0], src: steps[e].src.slice(), mut: steps[e].mut.slice(), hsSrc: steps[e].hsSrc.slice() };
      return { nE, steps };
    };
    const ped = mkPed(NE);
    const expect = (start, c, births) => {
      // births: null = chính sách (trung bình 4 ô đều), mảng = trọng số đời theo [e][t]
      let E = start.slice();
      const out = new Array(NE + 1);
      for (let e = 1; e <= NE; e++) {
        if (!births) out[e] = (E[0] + E[1] + E[2] + E[3]) / 4;
        else { let s = 0, n = 0; for (let t = 0; t < 4; t++) { s += births[e][t] * E[t]; n += births[e][t]; } out[e] = n ? s / n : NaN; }
        if (e === NE) break;
        const st = ped.steps[e];
        const Eb = (E[0] + E[1] + E[2] + E[3]) / 4;
        E = [0, 1, 2, 3].map(i => !st.ok ? (3 * Eb + c) / 4 : (births ? st.hsSrc[i] : st.src[i]) < 0 ? c : E[births ? st.hsSrc[i] : st.src[i]]);
      }
      return out;
    };
    // (6) chính sách
    {
      const rng = makeRng(607), M = 200000, x1 = [0.62, 0.30, 0.64, 0.12], c = (gpU.lo + gpU.hi) / 2;
      const buf = new Float64Array(NE + 1), cur = new Float64Array(4), nxt = new Float64Array(4), sc = newStepScratch();
      const ex = expect(x1, c, null);
      const at = [2, 3, 6, 10], s = {}, s2 = {};
      for (const k of [...at, 'w']) { s[k] = 0; s2[k] = 0; }
      for (let i = 0; i < M; i++) {
        simPolicyDrop(rng, x1, ped, gpU, NE, buf, cur, nxt, sc);
        for (const e of at) { s[e] += buf[e]; s2[e] += buf[e] * buf[e]; }
        const w = winMeanArr(buf, winEras); s.w += w; s2.w += w * w;
      }
      const exW = winEras.reduce((a, e) => a + ex[e], 0) / winEras.length;
      for (const k of [...at, 'w']) {
        const m = s[k] / M, se = Math.sqrt(Math.max(1e-30, s2[k] / M - m * m) / M);
        check(`(6) null A3 chính sách không kẹp, ${k === 'w' ? 'mean x(21..30)' : 'E[x(' + k + ')]'} (bước 5 thiếu phả hệ)`, m, k === 'w' ? exW : ex[k], se);
      }
    }
    // (7) anh hùng
    {
      const rng = makeRng(707), M = 60000, start = [0.80, 0.40, 0.65, 0.20], c = (ghU.lo + ghU.hi) / 2;
      const st = mkStruct(NE, makeRng(708));
      // một ô không có đời nào ở kỷ 4: đường "bộ lạc không sinh anh hùng" phải giữ hạt = gen đầu kỷ
      st[4][2] = new Float64Array(0);
      const births = {};
      for (let e = 1; e <= NE; e++) births[e] = [0, 1, 2, 3].map(t => { let n = 0; for (let k = 0; k < st[e][t].length; k += 3) if (st[e][t][k] === 0) n++; return n; });
      const ex = expect(start, c, births);
      const bh = new Float64Array(NE + 1), bt = new Float64Array(NE + 1), hg = new Float64Array(4096);
      const cur = new Float64Array(4), seeds = new Float64Array(4), sc = newStepScratch();
      const at = [2, 4, 6, 10], s = {}, s2 = {};
      for (const k of [...at, 'w']) { s[k] = 0; s2[k] = 0; }
      for (let i = 0; i < M; i++) {
        simHeroDrop(rng, start, ped, ghU, st, NE, bh, bt, hg, cur, seeds, sc);
        for (const e of at) { s[e] += bh[e]; s2[e] += bh[e] * bh[e]; }
        const w = winMeanArr(bh, winEras); s.w += w; s2.w += w * w;
      }
      const exW = winEras.reduce((a, e) => a + ex[e], 0) / winEras.length;
      for (const k of [...at, 'w']) {
        const m = s[k] / M, se = Math.sqrt(Math.max(1e-30, s2[k] / M - m * m) / M);
        check(`(7) null A3 anh hùng không kẹp, ${k === 'w' ? 'mean h(21..30)' : 'E[h(' + k + ')]'}`, m, k === 'w' ? exW : ex[k], se);
      }
    }
    // (9) Bản biên dịch (simHeroDropC, thứ runNull dùng) và vòng sự kiện thẳng (simHeroDrop)
    // phải cho CÙNG phân phối của thống kê cửa sổ, CÓ kẹp (bounds thật, gen đầu sát biên):
    // so trung bình và độ lệch chuẩn của mean h(21..30) − h(1) qua 40.000 lần mỗi bản.
    {
      const st = mkStruct(NE, makeRng(909));
      st[7][1] = new Float64Array(0);
      const start = [0.05, 0.93, 0.5, 0.3];
      const hc = compileHeroStructure(st, NE, new Set([1, ...winEras]));
      const M = 40000;
      const stats = (fn, seed) => {
        const rng = makeRng(seed);
        const bh = new Float64Array(NE + 1), bt = new Float64Array(NE + 1), hg = new Float64Array(4096), Lb = new Float64Array(hc.maxD + 1);
        const cur = new Float64Array(4), seeds = new Float64Array(4), sc = newStepScratch();
        let s = 0, s2 = 0;
        for (let i = 0; i < M; i++) {
          if (fn === 'C') simHeroDropC(rng, start, ped, ghB, hc, NE, bh, bt, Lb, cur, seeds, sc);
          else simHeroDrop(rng, start, ped, ghB, st, NE, bh, bt, hg, cur, seeds, sc);
          const d = winMeanArr(bh, winEras) - bh[1];
          s += d; s2 += d * d;
        }
        const m = s / M;
        return { m, sd: Math.sqrt(s2 / M - m * m) };
      };
      const a = stats('C', 910), b = stats('loop', 911);
      check('(9) null A3 anh hùng có kẹp: trung bình mean h(21..30) − h(1), bản biên dịch vs vòng sự kiện', a.m, b.m, Math.sqrt(2) * b.sd / Math.sqrt(M));
      // SE của độ lệch chuẩn mẫu ≈ sd/√(2M) cho phân phối gần chuẩn
      check('(9) null A3 anh hùng có kẹp: độ lệch chuẩn, bản biên dịch vs vòng sự kiện', a.sd, b.sd, Math.sqrt(2) * b.sd / Math.sqrt(2 * M));
    }
    // (8) Phả hệ dựng từ một bản ghi seeded: đúng ô, đúng cha, đúng hạt, kể cả ca m2 đứng
    // TRƯỚC m1 trong mảng ô và ca hai base trùng (W ≠ R) phải gán bằng khoảng cách gen.
    {
      const pol = (t, v) => ({ t, g: { piety: v, aggression: v } });
      const mkSlots = (bW, bR) => [
        { lin: { k: 'rand', b: null }, g: { piety: 0.33, aggression: 0.33 }, hs: null },
        { lin: { k: 'mut', b: bR }, g: { piety: 0.81, aggression: 0.79 }, hs: { braveness: 0.5 } },   // gần R = 0,8
        { lin: { k: 'orig', b: bW }, g: { piety: 0.2, aggression: 0.2 }, hs: { braveness: 0.4 } },
        { lin: { k: 'mut', b: bW }, g: { piety: 0.22, aggression: 0.19 }, hs: { braveness: 0.4 } }    // gần W = 0,2
      ];
      const Pspec = { piety: { sd: 0.072 }, aggression: { sd: 0.084 } };
      const mkChain = (slots) => ({ id: 'tu-kiem', eras: [
        { era: 1, policies: [pol(0, 0.5), pol(1, 0.2), pol(2, 0.8), pol(3, 0.6)], heroes: [], seeded: { parents: { winner: 1, runnerUp: 2 }, slots } },
        { era: 2, policies: [], heroes: [] }] });
      const a = extractPedigree(mkChain(mkSlots('K1·Thanh Vân', 'K1·Hoàng Kim')), Pspec);
      const b = extractPedigree(mkChain(mkSlots('K1·Thanh Vân', 'K1·Thanh Vân')), Pspec);
      const want = { src: [-1, 2, 1, 1], mut: [false, true, false, true], hsSrc: [-1, 2, 1, 1] };
      for (const [name, p, moHo] of [['base phân biệt', a, 0], ['hai base trùng', b, 1]]) {
        const s1 = p.steps[1];
        const ok = s1 && s1.ok && JSON.stringify([s1.src, s1.mut, s1.hsSrc]) === JSON.stringify([want.src, want.mut, want.hsSrc]) &&
                   p.info.m1m2MoHo === moHo && p.info.m1m2LechKhoangCach === 0 && p.info.hsLech === 0;
        allOk = allOk && ok;
        lines.push(`  ${ok ? 'ĐẠT ' : 'TRƯỢT'} (8) phả hệ từ seeded, ${name}: src ${JSON.stringify(s1 && s1.src)} mut ${JSON.stringify(s1 && s1.mut)} hạt ${JSON.stringify(s1 && s1.hsSrc)} · mơ hồ ${p.info.m1m2MoHo}`);
      }
    }
  }
  // (5)
  {
    const rng = makeRng(505), N = 20000, S = PREREG.seeds;
    const buf = new Float64Array(NE + 1);
    let t1 = 0, either = 0, t2 = 0, sign = 0, mag = 0;
    const sigma = PREREG.sigma.piety;
    for (let i = 0; i < N; i++) {
      const dOff = [], dOn = [], D = [];
      for (let k = 0; k < S; k++) {
        const init = [0, 1, 2, 3].map(() => gpB.lo + rng.u() * gpB.span);
        simPolicyChain(rng, init, gpB, NE, buf); const wa = winMeanArr(buf, winEras), x1 = buf[1];
        simPolicyChain(rng, init, gpB, NE, buf); const wb = winMeanArr(buf, winEras);
        dOff.push(wa - x1); dOn.push(wb - x1); D.push(wb - wa);
      }
      const a = gocVerdict(dOff, sigma), b = gocVerdict(dOn, sigma);
      if (a.hit) t1++; if (a.hit || b.hit) either++;
      if (gocVerdict(D, sigma).hit) t2++;
      if (Math.max(a.pos, a.neg) >= a.need) sign++;
      if (Math.abs(a.med) > sigma) mag++;
    }
    lines.push(`  (5) tiêu chí gốc dưới null, x(1) bốc đều, ${S} hạt giống, ${N} lần (PRNG hạt 505): Thử 1 một nhánh ${(100 * t1 / N).toFixed(1)}% · ít nhất một nhánh ${(100 * either / N).toFixed(1)}% · Thử 2 ${(100 * t2 / N).toFixed(1)}% · riêng vế dấu ${(100 * sign / N).toFixed(1)}% · riêng vế độ lớn ${(100 * mag / N).toFixed(1)}%`);
  }
  process.stdout.write(`== analyze-selection --selftest · mã game ${game.root} · piety σ ${gpB.sd} · braveness σ ${ghB.sd}\n` + lines.join('\n') + `\n${allOk ? 'ĐẠT' : 'TRƯỢT'}\n`);
  return allOk;
}

// ------------------------------------------------------------
function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.selftest) process.exit(selftest(a) ? 0 : 1);
  const dir = path.resolve(a.dir);
  const { chains, skipped } = load(dir);
  const jobs = a.jobs ? readJobs(path.resolve(a.jobs)) : null;
  if (!chains.length) {
    for (const s of skipped) process.stderr.write(`  bỏ qua ${s.file}: ${s.why}\n`);
    if (jobs) process.stderr.write(`  thiếu báo cáo: ${jobs.map(j => j.id).join(', ')}\n`);
    die(`không có tệp kết quả nào mang probe '${PROBE}' trong ${dir}`);
  }
  const R = analyze(chains, skipped, Object.assign({}, a, { dir, jobs }));
  const outFile = a.outJson ? path.resolve(a.outJson) : path.join(dir, 'analysis.json');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(R, null, 1));
  process.stdout.write(printAll(R, a.quiet) + '\n');
  process.stdout.write(`\n(ghi ${outFile})\n`);
}

if (require.main === module) main();
else module.exports = { PREREG, MAIN_TESTS, makeRng, mulberry32, loadGameSpec, buildSpec, simPolicyChain, simHeroChain,
                        simPolicyDrop, simHeroDrop, simHeroDropC, compileHeroStructure, extractPedigree, randomStep, codeFingerprint, chainFromResult, load,
                        heroStructure, analyzeGene, phaseA, phaseB, analyze, printAll, gocVerdict, holm, holmText, recordBest, mechChecks };
