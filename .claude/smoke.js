#!/usr/bin/env node
'use strict';
// ============================================================
// smoke.js — lưới an toàn: game còn MỞ ĐƯỢC và còn CHẠY ĐƯỢC không
// ============================================================
// VÌ SAO CẦN. Tới bản 3.44 repo có 0 tệp test, 0 CI, 0 git hook. Thứ tự 31 thẻ
// <script> trong civilization.html là bắt buộc (không có module thì không có đồ thị
// phụ thuộc), vậy mà nó chỉ được bảo vệ bằng văn xuôi trong CLAUDE.md và một khối
// chú thích HTML. Khi thứ tự sai, game vỡ theo hai kiểu, và kiểu nào cũng im lặng:
//   · Có ngoại lệ lúc nạp. Một ReferenceError dừng đúng tệp đó, phần còn lại vẫn nạp,
//     game trông như bình thường. Console của Browser pane không hiện lỗi này (bẫy
//     Phase 3.8, docs/danh-gia-v3.44.md mục 5). Ở đây Chrome headless được lái qua CDP
//     và Runtime.enable được bật TRƯỚC khi điều hướng, nên ngoại lệ lúc nạp đi thẳng
//     về Node. Lỗi cấy [2] của --self-test là bằng chứng: game vẫn chạy đủ 5.000 tick,
//     và thứ duy nhất lộ ra là một "Uncaught ReferenceError" ở js/05-entities.js.
//   · Không có ngoại lệ nào cả. Đo bằng lỗi cấy phụ của --self-test: cho 17-i18n-boot
//     nạp trước 16-codex thì lớp lúc chạy ĐẠT trọn vẹn, 0 lỗi, trong khi I18N chỉ đăng
//     ký 146 thay vì 151 trường cần dịch: đúng 5 trường của CODEX_TABS bị bỏ sót và vĩnh
//     viễn không đổi sang tiếng Anh. Kiểu vỡ này chỉ lớp tĩnh thấy, nên luật thứ tự
//     được viết thành DỮ LIỆU (ORDER_RULES), mỗi luật kèm lý do chép từ CLAUDE.md.
//
// HAI LỚP KIỂM
//   TĨNH      đọc civilization.html (bỏ chú thích HTML trước, vì chính khối chú thích
//             phía trên các thẻ có chữ type="module"): mọi thẻ là script cổ điển, không
//             async/defer, mọi src trỏ tới tệp có thật, mỗi js/*.js đúng một thẻ, thứ tự
//             theo ORDER_RULES. Thêm: liên kết .html trong index.html/evolution.html tồn tại.
//   LÚC CHẠY  mở file://ROOT/civilization.html đúng đường người chơi bấm đúp (không máy
//             chủ, không cờ --allow-file-access-from-files, không tiêm script trước khi
//             nạp). Gom Runtime.exceptionThrown, console.error/assert và Log.entryAdded mức
//             error. Sau khi nạp: typeof simulationTick/CONFIG/I18N; cài mulberry32 theo
//             --seed; enterGame('conquest'); running=false; simulationTick() trong
//             try/catch tới mốc --ticks rồi chạy tiếp tới mốc --deep-ticks; renderWorld()
//             một lần; rồi để vòng rAF frame() tự chạy 1 giây, vì frame() còn dựng các
//             bảng HTML mà renderWorld() không đụng tới.
//             index.html và evolution.html: nạp, chờ 1 giây, 0 ngoại lệ, 0 console.error.
//
// VÌ SAO CÓ MỐC SÂU 5.000 TICK. Bản đánh giá đặt 200 tick, và mốc ấy vẫn là một dòng kiểm
// riêng. Nhưng đo 2026-10-01 trên 8 hạt giống (1..8), anh hùng đầu tiên xuất hiện ở tick
// 564, 514, 1.064, 999, 779, 1.251, 1.069 và 3.414: tới tick 200 thì 0/8 hạt giống có anh
// hùng, nên toàn bộ js/09-ai-hero.js chưa chạy một dòng nào. Lỗi cấy [3] (xoá thẻ 09) vì
// thế lọt qua 200 tick và chỉ ném ở tick 564 với hạt giống 1. Theo độ phủ V8 (Profiler
// precise coverage), 200 tick chạy 251–260 trên ~543 hàm có tên trong js/, còn 5.000 tick
// chạy 340–388. Giá: 5.000 tick tốn 0,9–2,3 giây trên máy rảnh, so với ~0,06 giây của 200.
//
// CÁCH GỌI (Node 24, không npm; dùng lại .claude/cdp.js)
//   node .claude/smoke.js                       # cả hai lớp trên cây hiện tại, ~6–7 s
//   node .claude/smoke.js --only static         # chỉ lớp tĩnh, không mở Chrome, ~0,05 s
//   node .claude/smoke.js --root DIR            # kiểm một bản sao khác của game
//   node .claude/smoke.js --self-test [--tmp DIR] [--keep]
//        chép js/ css/ *.html vào thư mục tạm (mặc định os.tmpdir()), cấy từng lỗi một
//        vào một bản sao riêng ([1] đảo 01e lên trước 01a · [2] dòng top-level tham chiếu
//        biến chưa khai báo ở cuối js/05-entities.js · [3] xoá thẻ 09-ai-hero.js · [phụ]
//        17-i18n-boot trước 16-codex), chạy RIÊNG từng lớp trên từng bản sao, rồi in bảng
//        lớp nào bắt được lỗi nào. --keep giữ lại các bản sao để soi.
//   Tuỳ chọn khác: --ticks N (200) · --deep-ticks N (5000; 0 = bỏ mốc sâu) · --seed N (1)
//                  · --verbose (in cả lý do của các luật đạt)
//
// MÃ THOÁT: 0 khi mọi kiểm đều đạt (với --self-test: bản gốc đạt, mỗi lỗi cấy bị ít nhất
// một lớp bắt, và lỗi [2] bị lớp lúc chạy bắt). 1 khi có kiểm hỏng. 2 khi không chạy được
// kiểm (tham số sai, không thấy civilization.html, Chrome không khởi động).
//
// Trang nạp không xong hay tick không xong trong hạn giờ bị tính là HỎNG chứ không phải
// lỗi hạ tầng: một vòng lặp vô hạn ở top-level trông y hệt như vậy từ phía Node.
//
// CHƯA PHỦ: chỉ chạy tiếng Việt (profile mới, không có civ.lang), chỉ chế độ chinh phạt,
// không bấm nút nào. Lỗi chỉ hiện khi đổi sang tiếng Anh, ở thủ thành, hay sau tick 5.000
// thì lọt qua.
// ============================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');

const REPO = path.resolve(__dirname, '..');

// ------------------------------------------------------------
// Luật thứ tự — viết thành dữ liệu
// ------------------------------------------------------------
// `o` là danh sách tên tệp (bỏ đuôi .js) theo đúng thứ tự thẻ trong civilization.html.
// Mỗi luật trả null khi đạt, hoặc một câu nói ĐÚNG chỗ sai. Lý do chép từ CLAUDE.md
// ("Ba điều không được vi phạm", mục 2) để người sửa thấy ngay vì sao luật tồn tại.
const isLang = (n) => /^00-lang-/.test(n);
const is13 = (n) => /^13[a-z]?-/.test(n);
const prefixNum = (n) => { const m = /^(\d\d)/.exec(n); return m ? Number(m[1]) : NaN; };
const CONFIG_PARTS = ['01a-config', '01b-config', '01c-config', '01d-config', '01e-config'];

function need(o, name) {
  const i = o.indexOf(name);
  if (i < 0) throw new Error(`không có thẻ nào cho ${name}.js`);
  return i;
}

const ORDER_RULES = [
  {
    id: 'i18n-dau',
    text: '00-i18n là thẻ đầu tiên',
    why: 'T() được gọi cả ở code top-level (cụm dựng nút quyền năng), nên I18N phải có trước mọi tệp khác.',
    check(o) { return o[0] === '00-i18n' ? null : `thẻ đầu tiên là ${o[0] || '(không có)'}`; }
  },
  {
    id: 'tu-dien',
    text: 'các tệp từ điển 00-lang-* liền sau 00-i18n và trước 01a',
    why: 'Từ điển ghi vào I18N.EN nên cần 00-i18n chạy trước; CLAUDE.md chốt chúng thành một khối "00-i18n + 3 tệp từ điển" đứng trước 01a..01e.',
    check(o) {
      const i0 = need(o, '00-i18n');
      const L = o.map((n, i) => isLang(n) ? i : -1).filter(i => i >= 0);
      if (L.length === 0) return 'không có tệp 00-lang-* nào';
      for (let k = 0; k < L.length; k++) {
        if (L[k] !== i0 + 1 + k) return `khối từ điển bị chen ngang: ${o[L[k]]} ở vị trí ${L[k] + 1}, ngay sau ${o[L[k] - 1]}`;
      }
      const a = need(o, '01a-config');
      if (L[L.length - 1] > a) return `${o[L[L.length - 1]]} đứng sau 01a-config`;
      return null;
    }
  },
  {
    id: 'config-a-e',
    text: '01a < 01b < 01c < 01d < 01e',
    why: 'Mỗi phần chỉ định nghĩa một mảnh CONFIG (CONFIG_A..CONFIG_E); 01e ghép cả năm bằng Object.assign() ở dòng cuối thành biến CONFIG thật.',
    check(o) {
      for (const n of CONFIG_PARTS) need(o, n);
      const real = CONFIG_PARTS.slice().sort((x, y) => o.indexOf(x) - o.indexOf(y));
      return real.join() === CONFIG_PARTS.join() ? null
        : `thứ tự thật: ${real.map(n => `${n} (vị trí ${o.indexOf(n) + 1})`).join(' < ')}`;
    }
  },
  {
    id: 'config-truoc-02',
    text: '01e-config trước mọi tệp 02+',
    why: 'Tệp nào đọc CONFIG ngay lúc tải cũng cần 01e đã chạy xong. Đo bằng --self-test [1]: ba tệp ném ngay lúc nạp (02-state-util.js:189, 05-entities.js:400 qua unitSpec() trong TRAIN_BY_SOURCE, 13-render-terrain.js:27), trong khi bản đánh giá 3.44 chỉ đếm 2 dòng. Mỗi tệp dừng ở dòng ném đầu tiên, nên đây là cận dưới.',
    check(o) {
      const e = need(o, '01e-config');
      const bad = o.filter((n, i) => prefixNum(n) >= 2 && i < e);
      return bad.length ? `${bad.join(', ')} đứng trước 01e-config` : null;
    }
  },
  {
    id: 'render-frame',
    text: '13g-render-frame sau mọi tệp 13* khác (CLAUDE.md: sáu tệp 13, 13b..13f)',
    why: '13g chứa renderWorld(), hàm gọi mọi hàm vẽ do 13, 13b..13f định nghĩa.',
    check(o) {
      const g = need(o, '13g-render-frame');
      const others = o.filter(n => is13(n) && n !== '13g-render-frame');
      const bad = others.filter(n => o.indexOf(n) > g);
      return bad.length ? `${bad.join(', ')} đứng sau 13g-render-frame` : null;
    }
  },
  {
    id: 'codex',
    text: '16-codex sau mọi tệp 13* và sau 15',
    why: 'Thư khố mượn withCanvas + hàm vẽ của nhóm 13*, và dùng UNIT_LABEL, el() của 15.',
    check(o) {
      const c = need(o, '16-codex');
      const bad = o.filter((n, i) => (is13(n) || prefixNum(n) === 15) && i > c);
      return bad.length ? `${bad.join(', ')} đứng sau 16-codex` : null;
    }
  },
  {
    id: 'boot-cuoi',
    text: '17-i18n-boot là thẻ cuối cùng',
    why: 'Nó quét CONFIG/UNIT_LABEL/GOD_POWERS/PRAYERS; gọi sớm một tệp là quét trúng nửa bảng, và nửa còn lại vĩnh viễn không đổi ngôn ngữ. Vỡ KHÔNG có ngoại lệ: đo bằng --self-test, nạp nó trước 16-codex thì lớp lúc chạy đạt mà 5 trường của CODEX_TABS không bao giờ được dịch.',
    check(o) { return o[o.length - 1] === '17-i18n-boot' ? null : `thẻ cuối là ${o[o.length - 1] || '(không có)'}`; }
  }
];

// ------------------------------------------------------------
// Tham số
// ------------------------------------------------------------
function parseArgs(argv) {
  const a = { root: REPO, ticks: 200, deepTicks: 5000, seed: 1, only: null, selfTest: false, tmp: null, keep: false, verbose: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => { if (i + 1 >= argv.length) usage(`${k} thiếu giá trị`); return argv[++i]; };
    const num = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 0) usage(`${k} cần số nguyên ≥ 0, nhận "${v}"`); return n; };
    switch (k) {
      case '--root': a.root = path.resolve(next()); break;
      case '--self-test': a.selfTest = true; break;
      case '--only': a.only = next(); if (!['static', 'runtime'].includes(a.only)) usage('--only nhận static hoặc runtime'); break;
      case '--ticks': a.ticks = num(next()); break;
      case '--deep-ticks': a.deepTicks = num(next()); break;
      case '--seed': a.seed = num(next()); break;
      case '--tmp': a.tmp = path.resolve(next()); break;
      case '--keep': a.keep = true; break;
      case '--verbose': a.verbose = true; break;
      case '-h': case '--help': process.stdout.write(USAGE); process.exit(0); break;
      default: usage(`không hiểu tham số ${k}`);
    }
  }
  return a;
}
const USAGE = `Dùng:
  node .claude/smoke.js [--root DIR] [--only static|runtime] [--ticks 200] [--deep-ticks 5000]
                        [--seed 1] [--verbose]
  node .claude/smoke.js --self-test [--root DIR] [--tmp DIR] [--keep]
Thoát 0 = đạt · 1 = hỏng · 2 = không chạy được kiểm.
`;
function usage(msg) { process.stderr.write(`smoke: ${msg}\n${USAGE}`); process.exit(2); }

class InfraError extends Error { }

// ------------------------------------------------------------
// Lớp TĨNH
// ------------------------------------------------------------
// Thay chú thích bằng khoảng trắng CÙNG độ dài, giữ nguyên dấu xuống dòng, để số dòng
// trong thông báo vẫn khớp với tệp thật.
function blankComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, (s) => s.replace(/[^\n]/g, ' '));
}
function parseAttrs(s) {
  const out = {};
  const re = /([^\s=\/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(s))) out[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : true;
  return out;
}
function scriptTags(html) {
  const clean = blankComments(html);
  const tags = [];
  const re = /<script\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(clean))) {
    tags.push({ attrs: parseAttrs(m[1]), line: clean.slice(0, m.index).split('\n').length, raw: m[0] });
  }
  return tags;
}
const JS_TYPES = new Set(['', 'text/javascript', 'application/javascript']);

function runStatic(root) {
  const checks = [];
  const add = (ok, text, detail, why) => checks.push({ ok, text, detail: detail || [], why });
  const htmlFile = path.join(root, 'civilization.html');
  const html = fs.readFileSync(htmlFile, 'utf8');
  const tags = scriptTags(html);
  const withSrc = tags.filter(t => typeof t.attrs.src === 'string');

  // 1. Script cổ điển, chạy đúng theo thứ tự thẻ.
  {
    const bad = [];
    for (const t of tags) {
      const type = t.attrs.type === undefined ? '' : String(t.attrs.type).trim().toLowerCase();
      if (type === 'module') bad.push(`dòng ${t.line}: type="module" — bị chặn khi mở bằng file:// (module nạp theo CORS, origin file: là opaque), và không có lỗi nào trong console`);
      else if (!JS_TYPES.has(type)) bad.push(`dòng ${t.line}: type="${t.attrs.type}" — trình duyệt không chạy thẻ này như JavaScript`);
      if (t.attrs.async !== undefined) bad.push(`dòng ${t.line}: async — thẻ chạy lúc tải xong chứ không theo thứ tự thẻ`);
      if (t.attrs.defer !== undefined) bad.push(`dòng ${t.line}: defer — thẻ chạy sau mọi thẻ thường, phá thứ tự bắt buộc`);
    }
    add(bad.length === 0, `${tags.length} thẻ <script> (${withSrc.length} có src) đều là script cổ điển: không type="module", không async/defer`, bad,
      'CLAUDE.md điều 1: người chơi mở game bằng file://, nơi module bị chặn (đo: classic=1 module=0).');
  }

  // 2. Mọi src trỏ tới tệp có thật trên đĩa.
  const srcFiles = [];
  {
    const bad = [];
    for (const t of withSrc) {
      const src = String(t.attrs.src);
      if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) { bad.push(`dòng ${t.line}: ${src} trỏ ra ngoài thư mục game — người chơi bấm đúp có thể không có mạng`); continue; }
      let rel;
      try { rel = decodeURI(src.split(/[?#]/)[0]); } catch (e) { rel = src; }
      const abs = path.resolve(root, rel);
      srcFiles.push({ abs, rel: path.relative(root, abs).split(path.sep).join('/'), line: t.line });
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) bad.push(`dòng ${t.line}: ${src} không tồn tại`);
    }
    add(bad.length === 0, 'mọi src trỏ tới tệp có thật', bad, 'Thẻ trỏ vào tệp không có thì trình duyệt chỉ ghi một dòng lỗi mạng rồi nạp tiếp.');
  }

  // 3. Mỗi js/*.js trên đĩa có đúng một thẻ.
  {
    const jsDir = path.join(root, 'js');
    const onDisk = fs.existsSync(jsDir) ? fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).sort() : [];
    const count = new Map();
    for (const s of srcFiles) count.set(s.rel, (count.get(s.rel) || 0) + 1);
    const bad = [];
    for (const f of onDisk) {
      const n = count.get(`js/${f}`) || 0;
      if (n === 0) bad.push(`js/${f} không có thẻ nào — mọi hàm trong tệp này không tồn tại lúc chạy`);
      else if (n > 1) bad.push(`js/${f} có ${n} thẻ — nạp hai lần thì const/let top-level bị khai báo lại (SyntaxError)`);
    }
    add(bad.length === 0, `${onDisk.length} tệp js/*.js, mỗi tệp đúng một thẻ`, bad, 'Không có module thì không có gì nhắc khi một tệp bị bỏ quên.');
  }

  // 4. Thứ tự.
  const order = srcFiles.filter(s => s.rel.startsWith('js/')).map(s => path.basename(s.rel, '.js'));
  for (const r of ORDER_RULES) {
    let msg;
    try { msg = r.check(order); } catch (e) { msg = e.message; }
    add(msg === null, `[thứ tự] ${r.text}`, msg === null ? [] : [msg], r.why);
  }

  // 5. Liên kết giữa các trang bìa: index.html là trang chọn trò, evolution.html trỏ ngược về nó.
  for (const page of ['index.html', 'evolution.html']) {
    const f = path.join(root, page);
    if (!fs.existsSync(f)) { add(false, `${page} tồn tại`, [`không thấy ${page}`]); continue; }
    const clean = blankComments(fs.readFileSync(f, 'utf8'));
    const bad = [];
    let n = 0;
    for (const m of clean.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#?]+\.html)[^"']*["']/gi)) {
      n++;
      if (/^[a-z]+:/i.test(m[1])) continue;
      if (!fs.existsSync(path.resolve(root, decodeURI(m[1])))) bad.push(`${page} trỏ tới ${m[1]}, tệp không tồn tại`);
    }
    add(bad.length === 0, `${page}: ${n} liên kết .html tương đối đều tồn tại`, bad);
  }
  return { ok: checks.every(c => c.ok), checks };
}

// ------------------------------------------------------------
// Lớp LÚC CHẠY
// ------------------------------------------------------------
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const fmt = (x, d) => Number(x).toFixed(d).replace('.', ',');

function shortWhere(url, line, root) {
  if (!url) return '';
  let p = url;
  try { if (url.startsWith('file:')) p = path.relative(root, fileURLToPath(url)); } catch (e) { }
  return line !== undefined && line !== null ? ` (${p}:${line + 1})` : ` (${p})`;
}

// Mở một trang, gom MỌI lỗi từ trước khi điều hướng. Mỗi lỗi được gắn tên pha đang
// diễn ra lúc nó về tới Node, để biết lỗi rơi vào lúc nạp, lúc tick hay lúc vẽ.
async function openWatched(browser, file, root) {
  const page = await browser.newPage();
  const w = { page, errs: [], phase: 'nạp', crashed: false, url: pathToFileURL(path.join(root, file)).href };
  const push = (kind, msg) => w.errs.push({ kind, phase: w.phase, msg });
  page.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    const desc = String((d.exception && (d.exception.description || d.exception.value)) || d.text || '?');
    push('ngoại lệ', desc.split('\n')[0] + shortWhere(d.url, d.lineNumber, root));
  });
  page.on('Runtime.consoleAPICalled', (p) => {
    if (p.type !== 'error' && p.type !== 'assert') return;
    const txt = (p.args || []).map(x => x.value !== undefined ? String(x.value) : (x.description || x.type)).join(' ');
    push(`console.${p.type}`, txt.split('\n')[0].slice(0, 300));
  });
  page.on('Log.entryAdded', (p) => {
    const e = p.entry || {};
    if (e.level !== 'error') return;
    push(`log/${e.source}`, String(e.text || '').slice(0, 300) + shortWhere(e.url, undefined, root));
  });
  page.on('Inspector.targetCrashed', () => { w.crashed = true; push('sập', 'renderer sập (Inspector.targetCrashed)'); });
  await page.send('Inspector.enable');
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Page.enable');
  const t0 = Date.now();
  try { await page.goto(w.url, 120000); w.loaded = true; }
  catch (e) { w.loaded = false; w.loadError = e.message; }
  w.loadMs = Date.now() - t0;
  return w;
}

const errsIn = (w, phase) => w.errs.filter(e => e.phase === phase);
// Biểu thức chạy TRONG trang: ba dòng đầu của stack, bỏ tiền tố file:///…/ để đường dẫn
// còn dạng js/05-entities.js:60 như mọi thông báo khác.
const PAGE_STACK = "String((e && e.stack) || e).split(location.href.replace(/[^\\/]*$/, '')).join('').split('\\n').slice(0, 3).map(x => x.trim()).join(' | ')";
const fmtErr = (e) => `${e.kind}: ${e.msg}`;

async function evalSafe(w, expr, timeout) {
  try { return { ok: true, v: await w.page.evaluate(expr, { timeout }) }; }
  catch (e) { return { ok: false, err: e.timeout ? `quá ${timeout / 1000} s không xong (vòng lặp vô hạn, hoặc máy quá tải)` : e.message }; }
}

async function launch() {
  const { launchChrome } = require('./cdp.js');
  let last;
  // Hai lần: cdp.js đã có hạn chờ 90 s mỗi bước, nhưng lúc máy tải 1 phút ~140–240 một
  // lần khởi động vẫn có thể hỏng (đo 2026-10-01, ghi trong cdp.js).
  for (let k = 0; k < 2; k++) {
    try { return await launchChrome(); }
    catch (e) { last = e; await sleep(3000); }
  }
  throw new InfraError(`Chrome không khởi động được: ${last && last.message}`);
}

async function checkCivilization(browser, root, opts, add) {
  const w = await openWatched(browser, 'civilization.html', root);
  if (!w.loaded) {
    add(false, 'civilization.html nạp xong', [w.loadError].concat(w.errs.map(fmtErr)));
    await w.page.close();
    return;
  }
  await sleep(300);   // lỗi từ setTimeout(0) lúc nạp vẫn tính là lỗi nạp

  // Bọc từng phép typeof trong try ngay trong trang: khi 01e nạp trước 01a, dòng
  // `const CONFIG = …` ném giữa chừng và để CONFIG nằm vĩnh viễn ở vùng chết tạm thời,
  // nên đến cả `typeof CONFIG` cũng ném.
  const g = await evalSafe(w, `(function () { const o = {};
    const t = (k, f) => { try { o[k] = f(); } catch (e) { o[k] = 'NÉM ' + e.name + ': ' + e.message; } };
    t('simulationTick', () => typeof simulationTick); t('CONFIG', () => typeof CONFIG);
    t('I18N', () => typeof I18N); t('enterGame', () => typeof enterGame);
    t('renderWorld', () => typeof renderWorld); t('frameCount', () => typeof frameCount);
    return o; })()`, 30000);
  const loadErrs = errsIn(w, 'nạp');
  add(loadErrs.length === 0, `civilization.html nạp qua file:// trong ${fmt(w.loadMs / 1000, 1)} s: ${loadErrs.length} lỗi`,
    loadErrs.map(fmtErr));
  const want = { simulationTick: 'function', CONFIG: 'object', I18N: 'object', enterGame: 'function' };
  const gv = g.ok ? g.v : {};
  const miss = g.ok ? Object.keys(want).filter(k => gv[k] !== want[k]).map(k => `typeof ${k} = ${gv[k]}, cần ${want[k]}`) : [g.err];
  add(miss.length === 0, `typeof simulationTick=${gv.simulationTick} · CONFIG=${gv.CONFIG} · I18N=${gv.I18N} · enterGame=${gv.enterGame}`, miss);
  if (miss.length) { await w.page.close(); return; }

  // Hạt giống + enterGame + running=false + mọi tick trong CÙNG một lệnh: giữa hai lệnh
  // CDP, vòng rAF (enterGame vừa khởi động nó) có thể chen vào và tiêu Math.random, làm
  // kết quả phụ thuộc đồng hồ. Gộp lại thì lỗi tái hiện được bằng đúng --seed đó.
  // Hai mốc trong một vòng: --ticks (200, con số bản đánh giá đặt) rồi chạy tiếp tới
  // --deep-ticks. Mốc sâu tồn tại vì 200 tick chưa chạm tới anh hùng (xem đầu tệp).
  w.phase = 'tick';
  const deep = Math.max(opts.ticks, opts.deepTicks);
  const s = await evalSafe(w, `(function () {
    const out = { stage: 'hạt giống', ticks: 0, hero: null, at: null };
    const snap = () => ({ ticks: out.ticks, ms: performance.now() - t0, tick: tick, eraState: eraState,
      tribes: tribes.length, units: units.length, buildings: buildings.length });
    let t0 = 0;
    try {
      let s = ${opts.seed} >>> 0;
      Math.random = function () {
        s |= 0; s = s + 0x6D2B79F5 | 0;
        let t = Math.imul(s ^ s >>> 15, 1 | s);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
      out.stage = "enterGame('conquest')";
      enterGame('conquest');
      running = false;
      out.stage = 'simulationTick()';
      t0 = performance.now();
      for (let i = 0; i < ${deep}; i++) {
        simulationTick(); out.ticks++;
        if (out.hero === null && units.some(u => u.type === 'hero')) out.hero = tick;
        if (out.ticks === ${opts.ticks}) out.at = snap();
        if (eraState !== 'playing') break;
      }
      if (!out.at) out.at = snap();
      out.end = snap();
      out.ok = true;
    } catch (e) { out.ok = false; out.error = ${PAGE_STACK}; }
    return out;
  })()`, 300000);
  {
    const v = s.ok ? s.v : { ok: false, error: s.err, ticks: 0, stage: 'lệnh CDP' };
    const extra = errsIn(w, 'tick');
    const why = v.ok ? null : `ném ở ${v.stage}, sau ${v.ticks} tick: ${v.error}`;
    const stats = (a) => `${fmt(a.ms / Math.max(1, a.ticks), 2)} ms/tick · tick ${a.tick} · ${a.tribes} bộ lạc · ${a.units} đơn vị · ${a.buildings} công trình` +
      (a.eraState !== 'playing' ? ` · kỷ nguyên đã kết thúc (${a.eraState})` : '');
    // Mốc 1: hỏng nếu lỗi rơi vào trước tick thứ --ticks.
    const failA = !v.ok && v.ticks < opts.ticks;
    add(!failA && extra.length === 0,
      `enterGame('conquest') + ${opts.ticks} simulationTick() (hạt giống ${opts.seed})` + (v.at ? `: ${stats(v.at)}` : ''),
      (failA ? [why] : []).concat(extra.map(fmtErr)));
    if (deep > opts.ticks && (v.ok || !failA)) {
      add(v.ok, `chạy tiếp tới ${deep} tick: ` + (v.ok
        ? `${stats(v.end)} · anh hùng đầu tiên ở tick ${v.hero === null ? '(chưa có)' : v.hero}`
        : `ném sau ${v.ticks} tick`), v.ok ? [] : [why]);
    }
    if (!v.ok) { await w.page.close(); return; }
  }

  // Lỗi vẽ là thứ người chơi thấy đầu tiên.
  w.phase = 'renderWorld';
  if (gv.renderWorld === 'function') {
    const r = await evalSafe(w, `(function () { try { renderWorld(); return null; }
      catch (e) { return ${PAGE_STACK}; } })()`, 60000);
    const err = r.ok ? r.v : r.err;
    const extra = errsIn(w, 'renderWorld');
    add(!err && extra.length === 0, 'renderWorld() một lần', (err ? [err] : []).concat(extra.map(fmtErr)));
  } else {
    add(false, 'renderWorld() một lần', [`typeof renderWorld = ${gv.renderWorld}`]);
  }

  // frame() do chính trang tự gọi qua rAF (headless vẫn chạy rAF ở ~60 Hz). running=false
  // nên nó không tick, nhưng vẫn vẽ khung hình và cứ 6 khung dựng lại các bảng HTML.
  // Một ngoại lệ trong frame() cắt đứt chuỗi rAF, nên số khung đứng yên cũng là dấu hiệu.
  w.phase = 'frame';
  const f0 = await evalSafe(w, 'frameCount', 10000);
  await sleep(1000);
  const f1 = await evalSafe(w, 'frameCount', 10000);
  {
    const extra = errsIn(w, 'frame');
    const frames = f0.ok && f1.ok ? f1.v - f0.v : null;
    const detail = extra.map(fmtErr);
    if (frames === null) detail.push(`không đọc được frameCount: ${f0.err || f1.err}`);
    // Không có khung nào mà cũng không có lỗi thì CHƯA ĐO được vòng vẽ, không phải hỏng:
    // in ra để người đọc biết, nhưng không đánh rớt (rAF có thể bị máy bận bóp nghẹt).
    add(extra.length === 0 && frames !== null, `frame() tự chạy 1 s với running=false: ${frames === null ? '?' : frames} khung` +
      (frames === 0 ? ' (CHƯA ĐO được vòng vẽ: rAF không chạy)' : ''), detail);
  }
  if (w.crashed) add(false, 'renderer còn sống', ['renderer sập']);
  await w.page.close();
}

// index.html và evolution.html: tự chứa, không dùng js/. Chỉ cần nạp sạch.
async function checkPlainPage(browser, root, file, add, liveExpr) {
  const w = await openWatched(browser, file, root);
  if (!w.loaded) { add(false, `${file} nạp xong`, [w.loadError].concat(w.errs.map(fmtErr))); await w.page.close(); return; }
  const a = liveExpr ? await evalSafe(w, liveExpr, 10000) : null;
  await sleep(1000);   // để vòng rAF của trang chạy vài chục khung
  const b = liveExpr ? await evalSafe(w, liveExpr, 10000) : null;
  const live = a && b && a.ok && b.ok ? ` · ${liveExpr} ${a.v} → ${b.v} sau 1 s` : '';
  add(w.errs.length === 0, `${file} nạp qua file:// trong ${fmt(w.loadMs / 1000, 1)} s, chờ 1 s: ${w.errs.length} lỗi${live}`, w.errs.map(fmtErr));
  await w.page.close();
}

async function runRuntime(root, opts) {
  const checks = [];
  const add = (ok, text, detail) => checks.push({ ok, text, detail: detail || [] });
  const browser = await launch();
  let chrome = '?';
  try {
    chrome = (browser.version && browser.version.product) || '?';
    await checkCivilization(browser, root, opts, add);
    await checkPlainPage(browser, root, 'index.html', add, null);
    // `tick` là biến top-level của evolution.html: tăng nghĩa là vòng lặp còn sống.
    await checkPlainPage(browser, root, 'evolution.html', add, 'tick');
  } finally {
    await browser.close();
  }
  return { ok: checks.every(c => c.ok), checks, chrome };
}

// ------------------------------------------------------------
// In kết quả
// ------------------------------------------------------------
function printLayer(title, res, verbose) {
  console.log(`── ${title}`);
  for (const c of res.checks) {
    console.log(`  ${c.ok ? 'ĐẠT ' : 'HỎNG'}  ${c.text}`);
    for (const d of c.detail.slice(0, 8)) console.log(`          ↳ ${d}`);
    if (c.detail.length > 8) console.log(`          ↳ … và ${c.detail.length - 8} dòng nữa`);
    if (c.why && (!c.ok || verbose)) console.log(`          lý do: ${c.why}`);
  }
}

async function runOnce(args) {
  if (!fs.existsSync(path.join(args.root, 'civilization.html'))) usage(`không thấy civilization.html trong ${args.root}`);
  console.log(`smoke · ${args.root}`);
  const results = [];
  if (args.only !== 'runtime') {
    const r = runStatic(args.root);
    printLayer('Lớp TĨNH · civilization.html', r, args.verbose);
    results.push(r);
  }
  if (args.only !== 'static') {
    const t0 = Date.now();
    const r = await runRuntime(args.root, args);
    printLayer(`Lớp LÚC CHẠY · ${r.chrome} headless · file:// · ${fmt((Date.now() - t0) / 1000, 1)} s`, r, args.verbose);
    results.push(r);
  }
  const all = results.flatMap(r => r.checks);
  const ok = all.every(c => c.ok);
  console.log(`KẾT QUẢ: ${ok ? 'ĐẠT' : 'HỎNG'} · ${all.filter(c => c.ok).length}/${all.length} kiểm đạt`);
  return ok ? 0 : 1;
}

// ------------------------------------------------------------
// --self-test: script phải ĐẠT trên bản gốc và HỎNG trên từng lỗi cấy
// ------------------------------------------------------------
// Mỗi phép cấy kiểm rằng nó THẬT SỰ đổi tệp: một phép thay chuỗi không khớp sẽ để lại
// bản sao y hệt bản gốc, và khi đó "smoke đạt" là đạt trên một lỗi chưa từng được cấy.
function replaceOnce(file, from, to) {
  const s = fs.readFileSync(file, 'utf8');
  if (!s.includes(from)) throw new Error(`cấy lỗi thất bại: không thấy ${JSON.stringify(from)} trong ${file}`);
  const out = s.replace(from, to);
  if (out === s) throw new Error(`cấy lỗi thất bại: ${file} không đổi`);
  fs.writeFileSync(file, out);
}
const TAG = (n) => `<script src="js/${n}.js"></script>`;
const MUTANTS = [
  { id: 'goc', label: 'bản gốc (bản sao cây hiện tại)', mutate: null },
  { id: 'cay-1', label: '[1] đảo thẻ 01e-config.js lên trước 01a',
    mutate(root) {
      const f = path.join(root, 'civilization.html');
      replaceOnce(f, TAG('01e-config') + '\n', '');
      replaceOnce(f, TAG('01a-config'), TAG('01e-config') + '\n' + TAG('01a-config'));
    } },
  { id: 'cay-2', label: '[2] dòng top-level tham chiếu biến chưa khai báo, cuối js/05-entities.js',
    mustRuntime: true,
    mutate(root) {
      fs.appendFileSync(path.join(root, 'js', '05-entities.js'),
        '\n// smoke --self-test: tham chiếu top-level tới một biến chưa khai báo\n__smokeBienChuaKhaiBao.dem += 1;\n');
    } },
  { id: 'cay-3', label: '[3] xoá thẻ script của 09-ai-hero.js',
    mutate(root) { replaceOnce(path.join(root, 'civilization.html'), TAG('09-ai-hero') + '\n', ''); } },
  // Phép cấy phụ, ngoài ba phép bản đánh giá đòi: kiểu vỡ mà chú thích đầu tệp nói là
  // không có ngoại lệ nào. Giữ nó ở đây để lời nói ấy luôn có phép đo đi kèm.
  { id: 'cay-4', label: '[phụ] 17-i18n-boot nạp trước 16-codex',
    mutate(root) {
      const f = path.join(root, 'civilization.html');
      replaceOnce(f, TAG('17-i18n-boot') + '\n', '');
      replaceOnce(f, TAG('16-codex'), TAG('17-i18n-boot') + '\n' + TAG('16-codex'));
    } }
];

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const d of ['js', 'css']) fs.cpSync(path.join(src, d), path.join(dst, d), { recursive: true });
  for (const f of fs.readdirSync(src)) if (f.endsWith('.html')) fs.copyFileSync(path.join(src, f), path.join(dst, f));
}

function firstFail(res) {
  const c = res.checks.find(x => !x.ok);
  if (!c) return '';
  return c.text + (c.detail[0] ? ` → ${c.detail[0]}` : '');
}

async function selfTest(args) {
  if (!fs.existsSync(path.join(args.root, 'civilization.html'))) usage(`không thấy civilization.html trong ${args.root}`);
  const tmpRoot = args.tmp || os.tmpdir();
  fs.mkdirSync(tmpRoot, { recursive: true });
  const base = fs.mkdtempSync(path.join(tmpRoot, 'civ-smoke-self-'));
  console.log(`smoke --self-test · nguồn ${args.root}`);
  console.log(`  bản sao trong ${base}`);
  const rows = [];
  try {
    for (const m of MUTANTS) {
      const dir = path.join(base, m.id);
      copyTree(args.root, dir);
      if (m.mutate) m.mutate(dir);
      const t0 = Date.now();
      const st = runStatic(dir);
      const rt = await runRuntime(dir, args);
      rows.push({ m, st, rt, s: (Date.now() - t0) / 1000 });
      console.log(`\n${m.label}  (${fmt((Date.now() - t0) / 1000, 1)} s)`);
      printLayer('Lớp TĨNH', st, false);
      printLayer('Lớp LÚC CHẠY', rt, false);
    }
  } finally {
    if (!args.keep) fs.rmSync(base, { recursive: true, force: true });
  }

  // Bảng tổng: lớp nào bắt được lỗi nào.
  const mark = (r) => r.ok ? 'đạt' : 'HỎNG';
  console.log('\n── Bảng tổng (HỎNG ở dòng lỗi cấy nghĩa là lớp đó BẮT được lỗi)');
  console.log('  bản sao   tĩnh   lúc chạy   cần                       kết luận');
  let pass = true;
  for (const { m, st, rt } of rows) {
    let need, ok;
    if (!m.mutate) { need = 'cả hai lớp đạt'; ok = st.ok && rt.ok; }
    else if (m.mustRuntime) { need = 'lớp lúc chạy phải bắt'; ok = !rt.ok; }
    else { need = 'ít nhất một lớp bắt'; ok = !st.ok || !rt.ok; }
    pass = pass && ok;
    console.log(`  ${m.id.padEnd(8)}  ${mark(st).padEnd(5)}  ${mark(rt).padEnd(9)}  ${need.padEnd(24)}  ${ok ? 'ĐÚNG' : 'SAI'}`);
  }
  for (const { m, st, rt } of rows) {
    if (!m.mutate) continue;
    console.log(`  ${m.id}: tĩnh ${st.ok ? 'KHÔNG bắt được' : 'bắt ở «' + firstFail(st) + '»'}`);
    console.log(`  ${' '.repeat(m.id.length)}  lúc chạy ${rt.ok ? 'KHÔNG bắt được' : 'bắt ở «' + firstFail(rt) + '»'}`);
  }
  console.log(`KẾT QUẢ --self-test: ${pass ? 'ĐẠT' : 'HỎNG'}`);
  return pass ? 0 : 1;
}

// ------------------------------------------------------------
async function main() {
  const args = parseArgs(process.argv.slice(2));
  try {
    process.exitCode = args.selfTest ? await selfTest(args) : await runOnce(args);
  } catch (e) {
    if (e instanceof InfraError) { process.stderr.write(`smoke: KHÔNG CHẠY ĐƯỢC KIỂM — ${e.message}\n`); process.exitCode = 2; }
    else { process.stderr.write(`smoke: lỗi của chính smoke.js — ${e && e.stack || e}\n`); process.exitCode = 2; }
  }
}
main();
