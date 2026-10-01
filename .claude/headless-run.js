#!/usr/bin/env node
'use strict';
// ============================================================
// headless-run.js — chạy N lượt mô phỏng trong Chrome headless, không cần Browser pane
// ============================================================
// VÌ SAO CẦN. Phase A cần khoảng 300 kỷ nguyên nối tiếp (5 hạt giống × 2 nhánh × 30
// kỷ nguyên), tức hàng giờ máy. Browser pane không gánh nổi việc đó: rAF đứng khi pane
// ẩn, chuỗi setTimeout của bộ đo cũ bị đóng băng (2026-09-02, tick đứng ở 18.310), một
// lệnh javascript_tool chết sau ~30 giây, và chỉ có MỘT trang chạy một lúc. Ở đây Node
// mở một hồ Chrome headless, mỗi job một trang, lái bằng .claude/drive.js qua CDP
// (.claude/cdp.js), và ghi kết quả xuống đĩa từng khúc một.
//
// CÁCH GỌI
//   node .claude/headless-run.js --jobs jobs.json --out DIR [--root DIR_GAME]
//        [--concurrency N] [--chunk 5000] [--chunk-timeout 600] [--retry-failed]
//        [--expect-hash HEX]
//   node .claude/headless-run.js --determinism [--out DIR] [--det-ticks 3000] [--expect-hash HEX]
//   node .claude/headless-run.js --bench [--out DIR] [--bench-ticks 10000] [--bench-par 7]
//   node .claude/headless-run.js --print-hash [--root DIR_GAME]
//
// DẤU VÂN MÃ. `commit` + `dirty` không đủ: chạy với --root trỏ vào một bản chép ngoài
// git thì commit = null cho mọi chuỗi, và ngay trong repo thì "dirty" không nói được
// HAI chuỗi có chạy cùng một bản hay không trong khi các agent khác đang sửa js/. Nên
// mỗi kết quả mang:
//   env.codeHash   sha256 của civilization.html, css/game.css và mọi js/*.js trong ROOT,
//                  sắp theo đường dẫn tương đối (so từng đơn vị mã, không theo locale);
//                  mỗi tệp đóng góp `đường-dẫn NUL độ-dài NUL` rồi nội dung, nên đổi
//                  tên, thêm hay bớt một tệp đều đổi dấu. env.codeFileHashes giữ 16 ký
//                  tự đầu sha256 của TỪNG tệp, để hai dấu khác nhau thì biết tệp nào lệch.
//   env.probeHash  { đường dẫn probe: sha256 } của đúng các byte đã tiêm vào trang.
//   env.driveHash  sha256 của .claude/drive.js (thứ thay Math.random), cùng lý do.
// Dấu được băm lại cho TỪNG job, ngay trước và ngay sau lúc nạp trang: khác dấu lúc
// BẮT ĐẦU thì progress.log có dòng CẢNH BÁO; khác nhau giữa trước và sau nạp thì trang
// có thể đã nạp lẫn hai bản, job hỏng với kind 'code' (không thử lại). Dòng BẮT ĐẦU của
// progress.log in codeHash đầy đủ. Dòng KẾT THÚC đếm số bản mã khác nhau giữa các job
// ĐÃ CHẠY mô phỏng ('ok' hoặc hỏng vì 'sim'), và đếm riêng số job bị từ chối vì mã:
// `mã đã chạy: N bản · bị từ chối: M`.
//   --expect-hash HEX  (12–64 ký tự hex, khớp tiền tố) codeHash của ROOT khác thì TỪ CHỐI
//                      chạy, thoát 2; job nào lúc nạp trang ra dấu khác cũng bị từ chối.
//                      Với --determinism, từng lượt chạy kiểm lại trước khi khởi chạy
//                      Chrome và trước khi nạp trang; lệch thì ném, thoát 1.
//   --print-hash       in dấu vân của ROOT rồi thoát 0, để lấy HEX cho --expect-hash từ
//                      một bản chụp trước khi giao lượt chạy dài. ROOT không có
//                      civilization.html thì thoát 2 (mọi chế độ khác cũng vậy).
// Đã thử 2026-10-01 (đợt 3) trên một bản chép của snapshot Phase A (codeHash 8d96814a…),
// với một tệp nạp trước (node -r) sửa THẬT civilization.html của bản chép đúng lúc lần
// băm thứ N, và giữ tối đa 2 Chrome sống cùng lúc:
//   · --print-hash vào thư mục rỗng: bản đợt 2 in dấu a1f9b3ed… và thoát 0, bản này thoát 2.
//   · --determinism, sửa ở lần băm thứ 2 (lượt A, trước khởi chạy): thoát 1, 0 Chrome.
//     Sửa ở lần băm thứ 5 (code0 của lượt đầu khởi chạy xong): thoát 1, tối đa 2 Chrome.
//     Đúng dấu, không sửa: thoát 0, tatDinh_7vs7 đúng ở cả hai kịch bản, 1 bản mã.
//   · 2 job, job 2 bị từ chối vì mã: bản đợt 2 in "mã: 2 bản — CÁC JOB KHÔNG CÙNG MÃ",
//     bản này in "mã đã chạy: 1 bản · bị từ chối: 1". Thêm job 3 chạy trên bản đã sửa thì
//     vẫn in "mã đã chạy: 2 bản — CÁC JOB KHÔNG CÙNG MÃ", cả khi chỉ đọc lại từ đĩa.
//
// jobs.json là một mảng:
//   [{ "id": "s1-on", "seed": 1, "eras": 30, "mode": "conquest", "autoGod": true,
//      "maxTicks": 30000, "config": { "WONDER.NEED_TOWNS": 1 },
//      "probes": [".claude/measure-backlog.js"] }]
// Đường dẫn probe tương đối được tìm lần lượt theo thư mục hiện tại, thư mục chứa
// jobs.json, rồi thư mục gốc của game; không thấy ở đâu thì job hỏng ngay từ đầu.
//
// RA ĐĨA (trong --out):
//   <id>.json          kết quả cuối, ghi NGUYÊN TỬ (tệp tạm rồi rename). Có tệp này thì
//                      lần chạy sau BỎ QUA job đó, nên ngắt giữa chừng rồi gọi lại là
//                      chạy tiếp. Job hỏng vì mô phỏng cũng ghi ra đây với status
//                      'failed' (cùng hạt giống thì hỏng lại y như vậy); --retry-failed
//                      để chạy lại chúng.
//   <id>.partial.json  ảnh chụp __drive.report() mỗi khi xong một kỷ nguyên hoặc mỗi
//                      60 giây. Sập giữa chừng vẫn còn số. Không dùng để chạy tiếp:
//                      job luôn chạy lại từ kỷ nguyên 1.
//   progress.log       một dòng mỗi khúc: giờ, job, kỷ nguyên, tick, ms/tick, heap. Dòng
//                      cuối là THOÁT, liệt kê handle nào còn giữ vòng lặp sự kiện ngay
//                      trước process.exit (bình thường: []).
//   Mã thoát 0 khi MỌI job trong jobs.json đều 'ok', tính cả job đã có từ lần trước.
//
// THOÁT TƯỜNG MINH. Ghi xong mọi kết quả và đóng mọi Chrome thì gọi process.exit(code),
// sau khi stdout/stderr đã xả (tối đa 3 s, phòng khi đầu đọc của ống bị chặn). Trước đây
// Node thoát "tự nhiên" và có lần sống thêm 11 phút sau KẾT THÚC: chrome_crashpad_handler
// giữ đầu ghi ống stderr của Chrome; gốc đã sửa trong .claude/cdp.js (stderr vào tệp),
// còn process.exit ở đây là lưới đỡ cho mọi handle rò kiểu ấy về sau, và dòng THOÁT
// cho biết nếu có thì nó là gì.
//
// Profile Chrome tạm nằm ở os.tmpdir()/civ-cdp-*, tự xoá khi đóng; xem .claude/cdp.js
// cho ba lớp chống rò tiến trình (Ctrl+C và cả SIGKILL vào Node đều đã thử).
//
// THỨ TỰ TRONG MỖI TRANG (đúng thứ tự này là chủ ý):
//   1. Page.addScriptToEvaluateOnNewDocument(drive.js): chạy TRƯỚC mọi thẻ script của
//      game, cài mulberry32 thay Math.random và window.__seed. drive.js vô hại lúc nạp
//      (chỉ gán lên window), nên tiêm nó sớm thì PRNG chỉ có MỘT bản nguồn.
//   2. Nạp file://ROOT/civilization.html — đúng đường người chơi bấm đúp, không máy chủ.
//   3. Lỗi lúc nạp (ngoại lệ, console.error, tài nguyên hỏng) => job hỏng, không chạy.
//   4. Tiêm các probe theo thứ tự trong job, rồi __drive.init, rồi __drive.step từng khúc.
//
// PHÂN LOẠI LỖI. 'load' và 'sim' là lỗi CỦA GAME: tất định theo hạt giống, không thử
// lại. 'code' là mã không đúng bản phải chạy (xem DẤU VÂN MÃ), cũng không thử lại.
// 'infra' (trang sập, quá giờ, mất kết nối) là lỗi của máy: thử lại tối đa 3 lần
// trên Chrome mới, lùi 15 s rồi 30 s, hỏng cả ba mới ghi 'failed'. Khởi chạy + nạp
// trang đi qua một cổng 2 chỗ, vì lỗi hạ tầng đo được đều rơi vào lúc 7 Chrome cùng
// khởi động trên một máy đang tải 1 phút ~140–240.
//
// TẤT ĐỊNH (đo 2026-10-01, --determinism và hai lượt lặp lại): cùng hạt giống thì
// trùng tới từng byte — 3.000 tick kỷ nguyên 1; 3 kỷ nguyên × 1.500 tick có autoGod;
// và 7 chuỗi × 3 kỷ nguyên (21 kỷ nguyên, có measure-backlog.js) chạy hai lần, lần
// đầu một mình hoặc 7 song song, ra cùng kỷ nguyên và cùng báo cáo __B. Hạt giống 7
// với 8 lệch ngay từ mốc 1.000 tick.
//
// GIÁ PHẢI TRẢ (đo 2026-10-01, máy 8 nhân / 16 GB, Chrome 154; máy DÙNG CHUNG với các
// phiên khác, tải 1 phút 60–240 suốt lúc đo, nên mọi số dưới đây là số của một máy bận):
//   · khởi động Chrome ~2,2 s + nạp trang ~0,7 s khi máy rảnh; 5–17 s khi 7 cái cùng lên.
//   · một mình: hạt giống 101 chạy 0,338 ms/tick trên 10.000 tick và 0,337 trên 30.000.
//   · 7 song song: cùng hạt giống 101, cùng khối việc, chậm 1,87× (10k tick) đến 2,11×
//     (30k tick), nên 7 job làm được lượng việc gấp ~3,3–3,7 lần một job một mình trong
//     cùng thời gian (7 / 2,11 và 7 / 1,87). Đừng so 6.369 tick/s cộng dồn của 7 job với
//     2.971 tick/s một mình: sáu hạt giống kia đông quân hơn nên mỗi tick đắt hơn, và tỉ
//     số 2,1× ấy trộn khối việc với tranh chấp.
//   · lát cắt thật của Phase A: 6 chuỗi × 3 kỷ nguyên chạy 7 song song, kèm
//     measure-backlog.js = 18 kỷ nguyên, 428.145 tick, 1,626 ms/tick trung bình, 23.786
//     tick mỗi kỷ nguyên, 110–165 s đồng hồ cho 3 kỷ nguyên mỗi chuỗi (~45 s/kỷ nguyên).
//     Suy ra Phase A (10 chuỗi × 30 kỷ nguyên, --concurrency 7) ~35–45 phút, CHƯA ĐO
//     trực tiếp: lát cắt chỉ phủ kỷ nguyên 1–3, kỷ nguyên đã tiến hoá có thể nặng hơn.
//   · RAM: RSS cả nhóm tiến trình một Chrome 0,8–1,3 GB (renderer ~0,8 GB), heap JS chỉ
//     5–53 MB và không lớn dần qua 3 kỷ nguyên. RSS macOS đếm trùng trang dùng chung,
//     nên 7 Chrome ≈ 6,3–6,5 GB là CẬN TRÊN; đừng đẩy --concurrency quá 7 trên 16 GB.
// ============================================================

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { launchChrome, killAllSync } = require('./cdp.js');

const HERE = __dirname;
const REPO = path.resolve(HERE, '..');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const DRIVE_RAW = fs.readFileSync(path.join(HERE, 'drive.js'));
const DRIVE_HASH = sha256(DRIVE_RAW);
const DRIVE_SRC = DRIVE_RAW.toString('utf8') + '\n//# sourceURL=civ-drive.js\n';

// ------------------------------------------------------------
// tham số dòng lệnh
// ------------------------------------------------------------
function parseArgs(argv) {
  const a = { root: REPO, chunk: 5000, chunkTimeout: 600, partialEvery: 60,
              detTicks: 3000, benchTicks: 10000, benchPar: 7, benchChunk: 1000 };
  const num = (k, v) => { const n = Number(v); if (!isFinite(n)) die(`--${k} cần một số, nhận "${v}"`); return n; };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => { if (i + 1 >= argv.length) die(`${k} thiếu giá trị`); return argv[++i]; };
    switch (k) {
      case '--jobs': a.jobs = next(); break;
      case '--out': a.out = next(); break;
      case '--root': a.root = path.resolve(next()); break;
      case '--concurrency': a.concurrency = num('concurrency', next()); break;
      case '--chunk': a.chunk = num('chunk', next()); break;
      case '--chunk-timeout': a.chunkTimeout = num('chunk-timeout', next()); break;
      case '--partial-every': a.partialEvery = num('partial-every', next()); break;
      case '--retry-failed': a.retryFailed = true; break;
      case '--verbose': a.verbose = true; break;
      case '--determinism': a.determinism = true; break;
      case '--det-ticks': a.detTicks = num('det-ticks', next()); break;
      case '--bench': a.bench = true; break;
      case '--bench-ticks': a.benchTicks = num('bench-ticks', next()); break;
      case '--bench-par': a.benchPar = num('bench-par', next()); break;
      case '--bench-chunk': a.benchChunk = num('bench-chunk', next()); break;
      case '--expect-hash': {
        const v = String(next()).trim().toLowerCase();
        if (!/^[0-9a-f]{12,64}$/.test(v)) die(`--expect-hash cần 12–64 ký tự hex, nhận "${v}"`);
        a.expectHash = v; break;
      }
      case '--print-hash': a.printHash = true; break;
      case '-h': case '--help': a.help = true; break;
      default: die(`không hiểu tham số ${k}`);
    }
  }
  return a;
}

function die(msg) { process.stderr.write(`headless-run: ${msg}\n`); process.exit(2); }

// codeFingerprint() không bao giờ ném: tệp thiếu chỉ đóng góp độ dài -1. Vì vậy
// `--print-hash --root <gõ nhầm>` từng in một dấu trông hợp lệ, và dấu ấy được dán
// thẳng vào --expect-hash. Gốc không có civilization.html thì không chế độ nào chạy.
function requireRoot(root) {
  if (!fs.existsSync(path.join(root, 'civilization.html'))) die(`không có civilization.html trong ${root}`);
}

const USAGE = `Dùng:
  node .claude/headless-run.js --jobs jobs.json --out DIR [--root DIR_GAME]
       [--concurrency N] [--chunk 5000] [--chunk-timeout 600] [--partial-every 60]
       [--retry-failed] [--verbose] [--expect-hash HEX]
  node .claude/headless-run.js --determinism [--out DIR] [--det-ticks 3000] [--expect-hash HEX]
  node .claude/headless-run.js --bench [--out DIR] [--bench-ticks 10000] [--bench-par 7]
       [--bench-chunk 1000]
  node .claude/headless-run.js --print-hash [--root DIR_GAME]
`;

// ------------------------------------------------------------
// tiện ích đĩa
// ------------------------------------------------------------
function writeJsonAtomic(file, obj) {
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1));
  fs.renameSync(tmp, file);
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

// Dấu vân mã của ROOT (định nghĩa ở khối chú thích đầu tệp). Đọc ~1,9 MB, vài mili giây,
// nên băm lại cho từng job là rẻ.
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
  const per = {};
  for (const rel of files) {
    let buf = null;
    try { buf = fs.readFileSync(path.join(root, rel)); } catch (e) { }
    h.update(`${rel}\0${buf ? buf.length : -1}\0`);
    if (buf) h.update(buf);
    per[rel] = buf ? sha256(buf).slice(0, 16) : null;
  }
  return { codeHash: h.digest('hex'), codeFiles: files.length, codeFileHashes: per };
}

function provenance(root) {
  const out = Object.assign({ root, commit: null, dirty: null }, codeFingerprint(root), { driveHash: DRIVE_HASH });
  try {
    out.commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    // Chỉ phần game, không tính .claude/ hay docs/: thứ quyết định con số là js/css/html.
    const st = execFileSync('git', ['-C', root, 'status', '--porcelain', '--', 'js', 'css', 'civilization.html'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    out.dirty = st.trim().length > 0;
    out.dirtyFiles = st.trim() ? st.trim().split('\n').map(s => s.trim()) : [];
  } catch (e) { /* gốc game có thể không phải repo git */ }
  return out;
}

// Tổng RSS của cả nhóm tiến trình Chrome (trình duyệt + renderer + GPU), tính MB.
function groupRssMB(pgid) {
  try {
    const txt = execFileSync('ps', ['-axo', 'pgid=,rss='], { encoding: 'utf8' });
    let kb = 0;
    for (const line of txt.split('\n')) {
      const m = line.trim().split(/\s+/);
      if (m.length === 2 && Number(m[0]) === pgid) kb += Number(m[1]) || 0;
    }
    return Math.round(kb / 1024);
  } catch (e) { return null; }
}

// RSS theo loại tiến trình (--type=renderer/gpu-process/utility…), để biết phần nào
// của con số tổng là trang game và phần nào là vỏ Chrome. RSS trên macOS đếm trùng
// trang nhớ dùng chung giữa các tiến trình, nên tổng là CẬN TRÊN, không phải số thật.
function rssByType(pgid) {
  try {
    const txt = execFileSync('ps', ['-axo', 'pgid=,rss=,command='], { encoding: 'utf8', maxBuffer: 1 << 24 });
    const out = {};
    for (const line of txt.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
      if (!m || Number(m[1]) !== pgid) continue;
      const t = (m[3].match(/--type=([\w-]+)/) || [null, 'browser'])[1];
      out[t] = (out[t] || 0) + Math.round(Number(m[2]) / 1024);
    }
    return out;
  } catch (e) { return null; }
}

function resolveProbe(p, jobsDir, root) {
  if (path.isAbsolute(p)) return fs.existsSync(p) ? p : null;
  for (const base of [process.cwd(), jobsDir, root]) {
    if (!base) continue;
    const f = path.resolve(base, p);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// ------------------------------------------------------------
// mở game trong một trang
// ------------------------------------------------------------
class JobError extends Error {
  constructor(kind, msg, extra) { super(msg); this.kind = kind; Object.assign(this, extra || {}); }
}

const KEEP = 20;
function newErrBook() { return { exceptions: [], console: [], log: [], n: { exceptions: 0, console: 0, log: 0 } }; }
function pushErr(book, key, item) { book.n[key]++; if (book[key].length < KEEP) book[key].push(item); }
function errCount(book) { return book.n.exceptions + book.n.console + book.n.log; }

// Trả { page, errs, crashed } với game đã nạp xong, drive.js đã có mặt và probe đã tiêm.
async function openGame(browser, opts) {
  const page = await browser.newPage();
  const errs = newErrBook();
  const state = { crashed: false, crashReject: null };
  page.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails || {};
    pushErr(errs, 'exceptions', { msg: String((d.exception && d.exception.description) || d.text || '?').slice(0, 1500),
                                  url: d.url || null, line: d.lineNumber });
  });
  page.on('Runtime.consoleAPICalled', (p) => {
    if (p.type !== 'error' && p.type !== 'assert') return;
    const txt = (p.args || []).map(x => x.value !== undefined ? String(x.value) : (x.description || x.type)).join(' ');
    pushErr(errs, 'console', { type: p.type, msg: txt.slice(0, 1500) });
  });
  page.on('Log.entryAdded', (p) => {
    const e = p.entry || {};
    if (e.level !== 'error') return;
    pushErr(errs, 'log', { source: e.source, msg: String(e.text || '').slice(0, 1500), url: e.url || null });
  });
  const crashed = new Promise((_, reject) => { state.crashReject = reject; });
  crashed.catch(() => { });
  page.on('Inspector.targetCrashed', () => {
    state.crashed = true;
    state.crashReject(new JobError('infra', 'renderer sập (Inspector.targetCrashed) — thường là hết bộ nhớ'));
  });
  await page.send('Inspector.enable');
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Page.enable');
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: DRIVE_SRC });

  const url = pathToFileURL(path.join(opts.root, 'civilization.html')).href;
  await page.goto(url, 180000);

  // Bọc try/catch NGAY TRONG TRANG: khi 01e nạp trước 01a, dòng `const CONFIG = …`
  // ném giữa chừng và để lại một binding vĩnh viễn ở vùng chết tạm thời, nên đến cả
  // `typeof CONFIG` cũng ném. Không bọc thì phép kiểm sức khoẻ tự nó thành lỗi "hạ
  // tầng" và được thử lại, trong khi đây là lỗi của game, rõ như ban ngày.
  const probe = await page.evaluate(`(function () { const o = {};
    const t = (k, f) => { try { o[k] = f(); } catch (e) { o[k] = 'NÉM: ' + e.message; } };
    t('sim', () => typeof simulationTick); t('enter', () => typeof enterGame);
    t('next', () => typeof beginNextEra); t('drive', () => typeof window.__drive);
    t('seed', () => typeof window.__seed); t('max', () => CONFIG.ERA.MAX_TICKS);
    return o; })()`, { timeout: 60000 });
  if (errCount(errs) > 0 || probe.sim !== 'function' || probe.enter !== 'function' ||
      probe.next !== 'function' || probe.drive !== 'object' || probe.seed !== 'function') {
    throw new JobError('load', `trang nạp không sạch: ${JSON.stringify(probe)} · ${errCount(errs)} lỗi`, { pageErrors: errs, page });
  }

  // Nguồn probe do runJob đọc SẴN một lần: env.probeHash băm đúng các byte được tiêm.
  for (const pr of opts.probes || []) {
    const src = pr.src + `\n//# sourceURL=${path.basename(pr.file)}\n`;
    try { await page.evaluate(src, { timeout: 120000, returnByValue: false }); }
    catch (e) { throw new JobError(e.pageException ? 'load' : 'infra', `tiêm probe ${pr.file}: ${e.message}`, { pageErrors: errs, page }); }
  }
  return { page, errs, state, crashed, url };
}

// Bọc một lời gọi trong trang: ngoại lệ của trang => 'sim', còn lại => 'infra'.
async function inPage(ctx, expr, timeoutMs, kindOnPageError) {
  try {
    return await Promise.race([ctx.page.evaluate(expr, { timeout: timeoutMs }), ctx.crashed]);
  } catch (e) {
    if (e instanceof JobError) throw e;
    if (e.pageException) throw new JobError(kindOnPageError || 'sim', e.message);
    throw new JobError('infra', e.message, { timeout: !!e.timeout });
  }
}

// ------------------------------------------------------------
// một job
// ------------------------------------------------------------
function normJob(j, i) {
  if (!j || typeof j !== 'object') die(`job #${i} không phải object`);
  if (typeof j.id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(j.id)) die(`job #${i}: id phải khớp [A-Za-z0-9._-]+, nhận ${JSON.stringify(j.id)}`);
  const o = {
    id: j.id,
    seed: (j.seed === undefined || j.seed === null) ? null : Number(j.seed),
    eras: j.eras === undefined ? 1 : Number(j.eras),
    mode: j.mode || 'conquest',
    autoGod: !!j.autoGod,
    maxTicks: j.maxTicks === undefined ? 30000 : Number(j.maxTicks),
    config: j.config || {},
    probes: j.probes || []
  };
  if (o.seed !== null && !Number.isFinite(o.seed)) die(`job ${o.id}: seed không phải số`);
  if (!(Number.isInteger(o.eras) && o.eras >= 1)) die(`job ${o.id}: eras phải là số nguyên >= 1`);
  if (!(Number.isInteger(o.maxTicks) && o.maxTicks >= 1)) die(`job ${o.id}: maxTicks phải là số nguyên >= 1`);
  if (o.mode !== 'conquest' && o.mode !== 'defend') die(`job ${o.id}: mode phải là conquest hoặc defend`);
  if (!Array.isArray(o.probes)) die(`job ${o.id}: probes phải là mảng`);
  return o;
}

async function runJob(browser, job, g) {
  const startedAt = new Date();
  const outFile = path.join(g.out, `${job.id}.json`);
  const partFile = path.join(g.out, `${job.id}.partial.json`);
  const base = {
    id: job.id, job,
    env: Object.assign({}, g.prov, { chrome: browser.version && browser.version.product, node: process.version,
                                     cpus: os.cpus().length, concurrency: g.concurrency, chunk: g.chunk }),
    startedAt: startedAt.toISOString()
  };
  let ctx = null, last = null, lastPartialAt = Date.now(), lastErasDone = 0, simMs = 0, ticks = 0;
  const finish = async (status, error) => {
    let report = null;
    if (ctx && !ctx.state.crashed && browser.alive()) {
      try { report = await ctx.page.evaluate('__drive.report()', { timeout: 60000 }); } catch (e) { }
    }
    const fin = new Date();
    const heap = ctx ? await heapMB(ctx.page) : null;
    // Khúc ném lỗi không trả số về Node, nên vị trí lỗi và số tick đã chạy lấy từ
    // chính bộ lái: D.fatal ghi tick/kỷ nguyên ngay trước khi ném.
    const st = report && report.status;
    if (error && !error.at && st && st.fatal) error.at = { tick: st.fatal.tick, era: st.fatal.era };
    if (st && st.totalTicks > ticks) ticks = st.totalTicks;
    return Object.assign(base, {
      status, error: error || null,
      finishedAt: fin.toISOString(), wallSec: +((fin - startedAt) / 1000).toFixed(1),
      perf: { ticks, simMs: Math.round(simMs), msPerTick: ticks ? +(simMs / ticks).toFixed(4) : null,
              heapMB: heap, rssMB: groupRssMB(browser.pid) },
      pageErrors: ctx ? ctx.errs : null,
      report
    });
  };

  try {
    const probes = job.probeFiles.map(f => { const buf = fs.readFileSync(f); return { file: f, src: buf.toString('utf8'), hash: sha256(buf) }; });
    base.env.probeHash = Object.fromEntries(probes.map(p => [p.file, p.hash]));
    const fp = codeFingerprint(g.root);
    Object.assign(base.env, fp);
    if (g.expectHash && !fp.codeHash.startsWith(g.expectHash)) {
      throw new JobError('code', `codeHash ${fp.codeHash} không khớp --expect-hash ${g.expectHash}: từ chối chạy job này`);
    }
    if (fp.codeHash !== g.prov.codeHash) {
      progress(g, `job=${job.id}\tCẢNH BÁO\tmã đã đổi từ lúc BẮT ĐẦU: codeHash ${fp.codeHash} ≠ ${g.prov.codeHash}`);
    }
    const open = () => openGame(browser, { root: g.root, probes });
    ctx = g.gate ? await g.gate(open) : await open();
    base.env.url = ctx.url;
    // Băm lại SAU khi nạp: tệp đổi đúng trong lúc Chrome đang đọc thì trang có thể mang
    // nửa bản cũ nửa bản mới, và không dấu nào trong hai dấu mô tả được nó.
    const fp2 = codeFingerprint(g.root);
    if (fp2.codeHash !== fp.codeHash) {
      throw new JobError('code', `mã đổi ĐÚNG lúc nạp trang (codeHash ${fp.codeHash} -> ${fp2.codeHash}): trang có thể đã nạp lẫn hai bản`);
    }
    const initOpts = { mode: job.mode, eras: job.eras, autoGod: job.autoGod, maxTicks: job.maxTicks,
                       config: job.config, seed: job.seed };
    base.init = await inPage(ctx, `__drive.init(${JSON.stringify(initOpts)})`, 60000, 'sim');
    for (;;) {
      if (g.stopping) throw new JobError('infra', 'dừng theo tín hiệu');
      last = await inPage(ctx, `__drive.step(${g.chunk})`, g.chunkTimeout * 1000, 'sim');
      simMs += last.ms; ticks += last.ticks;
      const heap = await heapMB(ctx.page);
      progress(g, `job=${job.id}\tera=${last.era}\terasDone=${last.erasDone}/${job.eras}\ttick=${last.tick}` +
        `\tms/tick=${last.ticks ? (last.ms / last.ticks).toFixed(3) : '-'}\theapMB=${heap}` +
        (ctx.errs.n.exceptions ? `\tpageExceptions=${ctx.errs.n.exceptions}` : ''));
      if (last.done) break;
      if (last.erasDone !== lastErasDone || Date.now() - lastPartialAt > g.partialEvery * 1000) {
        lastErasDone = last.erasDone; lastPartialAt = Date.now();
        try {
          const rep = await inPage(ctx, '__drive.report()', 60000, 'sim');
          writeJsonAtomic(partFile, Object.assign({}, base, { status: 'partial', at: new Date().toISOString(), report: rep }));
        } catch (e) { if (e.kind === 'infra') throw e; progress(g, `job=${job.id}\tpartial lỗi: ${e.message}`); }
      }
    }
    const res = await finish('ok');
    writeJsonAtomic(outFile, res);
    try { fs.unlinkSync(partFile); } catch (e) { }
    return res;
  } catch (e) {
    const kind = e.kind || 'infra';
    if (kind === 'infra') throw Object.assign(e, { kind });
    if (e.pageErrors && !ctx) ctx = { page: e.page, errs: e.pageErrors, state: { crashed: false } };
    const res = await finish('failed', { kind, message: e.message, at: null });
    writeJsonAtomic(outFile, res);
    // Tệp cuối đã mang báo cáo tới đúng tick hỏng; giữ bản partial cũ hơn chỉ thêm
    // một nguồn số thứ hai lệch với nó.
    if (res.report) { try { fs.unlinkSync(partFile); } catch (e2) { } }
    return res;
  } finally {
    if (ctx && ctx.page) { try { await ctx.page.close(); } catch (e) { } }
  }
}

async function heapMB(page) {
  try { const h = await page.send('Runtime.getHeapUsage', {}, 5000); return Math.round(h.usedSize / 1048576); }
  catch (e) { return null; }
}

function progress(g, line) {
  const s = `${new Date().toISOString()}\t${line}\n`;
  if (g.out) fs.appendFileSync(path.join(g.out, 'progress.log'), s);
  if (g.echo) process.stdout.write(s);
}

// ------------------------------------------------------------
// hồ Chrome
// ------------------------------------------------------------
// Cổng khởi động: tối đa 2 Chrome cùng lúc được ở pha khởi chạy + nạp trang. Lý do
// đo được (2026-10-01): bảy Chrome khởi động cùng một giây đẩy tải 1 phút từ 93 lên
// 191 trên 8 nhân, và đúng lúc đó một job hỏng hai lần liền ở pha nạp (quá 60 giây
// không có loadEventFired, rồi WebSocket từ chối bắt tay). Pha mô phỏng thì không
// qua cổng: nó là phần việc thật, càng song song càng tốt.
function makeGate(cap) {
  let used = 0;
  const wait = [];
  return async function gate(fn) {
    if (used >= cap) await new Promise(r => wait.push(r));
    used++;
    try { return await fn(); }
    finally { used--; const nx = wait.shift(); if (nx) nx(); }
  };
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const INFRA_TRIES = 3;
// Cùng một cổng cho --determinism và --bench: chúng cũng mở 3–7 Chrome một lúc.
const START_GATE = makeGate(2);

async function runPool(items, n, fn) {
  let next = 0;
  await Promise.all(Array.from({ length: n }, async (_, w) => {
    for (;;) {
      const k = next++;
      if (k >= items.length) return;
      await fn(items[k], w);
    }
  }));
}

async function runJobs(a) {
  if (!a.jobs || !a.out) die('cần --jobs và --out\n' + USAGE);
  const jobsFile = path.resolve(a.jobs);
  const jobsDir = path.dirname(jobsFile);
  const raw = readJson(jobsFile);
  if (!Array.isArray(raw)) die('jobs.json phải là một mảng');
  const jobs = raw.map(normJob);
  const ids = new Set();
  for (const j of jobs) {
    if (ids.has(j.id)) die(`id trùng: ${j.id}`);
    ids.add(j.id);
    j.probeFiles = j.probes.map(p => resolveProbe(p, jobsDir, a.root) || die(`job ${j.id}: không tìm thấy probe ${p}`));
  }
  const out = path.resolve(a.out);
  fs.mkdirSync(out, { recursive: true });

  const todo = jobs.filter(j => {
    const f = path.join(out, `${j.id}.json`);
    if (!fs.existsSync(f)) return true;
    if (!a.retryFailed) return false;
    try { return readJson(f).status !== 'ok'; } catch (e) { return true; }
  });
  const conc = Math.max(1, Math.min(a.concurrency || (os.cpus().length - 1), todo.length || 1));
  const g = { out, root: a.root, chunk: a.chunk, chunkTimeout: a.chunkTimeout, partialEvery: a.partialEvery,
              concurrency: conc, prov: provenance(a.root), stopping: false, echo: !!a.verbose, expectHash: a.expectHash };
  EXIT_LOG = g;
  if (a.expectHash && !g.prov.codeHash.startsWith(a.expectHash)) {
    progress(g, `TỪ CHỐI\tcodeHash=${g.prov.codeHash} không khớp --expect-hash ${a.expectHash}\troot=${a.root}`);
    die(`codeHash của ${a.root} là ${g.prov.codeHash}, không khớp --expect-hash ${a.expectHash}: từ chối chạy`);
  }
  progress(g, `BẮT ĐẦU\t${todo.length}/${jobs.length} job cần chạy\tconcurrency=${conc}\tchunk=${a.chunk}` +
    `\tcodeHash=${g.prov.codeHash}\tcodeFiles=${g.prov.codeFiles}\tdriveHash=${DRIVE_HASH.slice(0, 16)}` +
    `${a.expectHash ? '\texpectHash=khớp' : ''}\tcommit=${g.prov.commit}${g.prov.dirty ? '+dirty' : ''}\troot=${a.root}`);
  console.log(`headless-run: ${todo.length}/${jobs.length} job cần chạy, ${conc} Chrome song song, codeHash ${g.prov.codeHash.slice(0, 16)}…, kết quả vào ${out}`);

  const onSig = (sig) => {
    g.stopping = true;
    try { progress(g, `DỪNG\tnhận ${sig}; job dở dang còn ở <id>.partial.json, gọi lại lệnh để chạy tiếp`); } catch (e) { }
    killAllSync();
    process.exit(sig === 'SIGINT' ? 130 : 143);
  };
  process.on('SIGINT', onSig); process.on('SIGTERM', onSig);

  const browsers = new Array(conc).fill(null);
  const summary = [];
  g.gate = makeGate(2);
  await runPool(todo, conc, async (job, w) => {
    let res = null;
    for (let attempt = 1; attempt <= INFRA_TRIES && !res; attempt++) {
      try {
        if (!browsers[w] || !browsers[w].alive()) {
          if (browsers[w]) { try { await browsers[w].close(); } catch (e) { } }
          browsers[w] = await g.gate(() => launchChrome());
        }
        progress(g, `job=${job.id}\tBẮT ĐẦU\tlần ${attempt}\tchrome pid=${browsers[w].pid}`);
        res = await runJob(browsers[w], job, g);
      } catch (e) {
        progress(g, `job=${job.id}\tLỖI HẠ TẦNG lần ${attempt}/${INFRA_TRIES}: ${e.message}`);
        if (browsers[w]) { try { await browsers[w].close(); } catch (e2) { } browsers[w] = null; }
        // Lùi xa dần (15 s, 30 s): lỗi hạ tầng đo được đều rơi vào lúc máy quá tải,
        // thử lại ngay thì chỉ gặp lại đúng cơn quá tải đó.
        if (attempt < INFRA_TRIES) await sleep(15000 * attempt);
        if (attempt === INFRA_TRIES) {
          res = Object.assign({ id: job.id, job, status: 'failed', error: { kind: 'infra', message: e.message },
                                finishedAt: new Date().toISOString() }, { env: g.prov });
          writeJsonAtomic(path.join(out, `${job.id}.json`), res);
        }
      }
    }
    const eras = res.report ? res.report.eras.length : 0;
    progress(g, `job=${job.id}\tXONG\t${res.status}${res.error ? ' (' + res.error.kind + ': ' + res.error.message.slice(0, 200) + ')' : ''}` +
      `\teras=${eras}\tms/tick=${res.perf ? res.perf.msPerTick : '-'}\twall=${res.wallSec || '-'}s`);
    summary.push({ id: job.id, status: res.status, eras, ticks: res.perf ? res.perf.ticks : 0,
                   msPerTick: res.perf ? res.perf.msPerTick : null, wallSec: res.wallSec || null,
                   code: res.env && res.env.codeHash ? res.env.codeHash.slice(0, 12) : null,
                   kind: res.error ? res.error.kind : null,
                   error: res.error ? `${res.error.kind}: ${res.error.message.slice(0, 160)}` : null });
  });
  // Đóng song song: mỗi close() có thể mất tới ~3 s chờ thoát êm, xếp hàng thì 7 Chrome
  // là ~20 s chết ở cuối lượt.
  await Promise.all(browsers.map(b => (b ? b.close().catch(() => { }) : null)));
  // Bảng cuối gồm CẢ job bị bỏ qua vì đã có kết quả: chạy lại một thư mục có job
  // hỏng mà thoát 0 chỉ vì lần này không có gì để chạy là báo "sạch" sai sự thật.
  const ran = new Set(summary.map(s => s.id));
  for (const j of jobs) {
    if (ran.has(j.id)) continue;
    let r = null;
    try { r = readJson(path.join(out, `${j.id}.json`)); } catch (e) { }
    summary.push({ id: j.id, status: r ? `${r.status} (đã có)` : 'thiếu', eras: r && r.report ? r.report.eras.length : 0,
                   ticks: r && r.perf ? r.perf.ticks : 0, msPerTick: r && r.perf ? r.perf.msPerTick : null,
                   wallSec: r ? r.wallSec || null : null,
                   code: r && r.env && r.env.codeHash ? r.env.codeHash.slice(0, 12) : null,
                   kind: r && r.error ? r.error.kind : null,
                   error: r && r.error ? `${r.error.kind}: ${String(r.error.message).slice(0, 160)}` : null });
  }
  const bad = summary.filter(s => !String(s.status).startsWith('ok'));
  // Đếm bản mã trên MỌI job có kết quả, kể cả job đã có từ lần gọi trước: một thư mục
  // chạy tiếp qua hai lần gọi có thể đã trộn hai bản mã mà không lần nào tự thấy.
  // Chỉ đếm job ĐÃ CHẠY mô phỏng: 'ok', hoặc hỏng vì 'sim'. Job bị từ chối vì mã
  // ('code') mang codeHash của bản bị từ chối. Bản đợt 2 đếm cả nó, nên một lần
  // --expect-hash chặn đúng việc lại in "CÁC JOB KHÔNG CÙNG MÃ" như thể kết quả đã trộn
  // hai bản. 'load' và 'infra' cũng không có số nào để trộn, nên cũng không đếm.
  const daChay = summary.filter(s => String(s.status).startsWith('ok') || s.kind === 'sim');
  const tuChoi = summary.filter(s => s.kind === 'code').length;
  const codes = new Set(daChay.map(s => s.code).filter(Boolean));
  progress(g, `KẾT THÚC\t${summary.length - bad.length} ok · ${bad.length} hỏng (tính cả job đã có từ trước)` +
    `\tmã đã chạy: ${codes.size} bản${codes.size > 1 ? ' — CÁC JOB KHÔNG CÙNG MÃ: ' + [...codes].join(', ') : ''}` +
    ` · bị từ chối: ${tuChoi}`);
  console.table(summary);
  return bad.length === 0 ? 0 : 1;
}

// ------------------------------------------------------------
// --determinism: cùng hạt giống hai lần phải ra một trạng thái; khác hạt giống phải khác
// ------------------------------------------------------------
// Ba lượt chạy trên BA Chrome riêng, song song: hai lượt hạt giống 7 không chia sẻ
// tiến trình, heap hay bộ đệm nào, nên "giống nhau" không thể là do dùng chung trạng
// thái. Dấu vân tay chụp ở ba mốc để nếu lệch thì biết lệch từ khoảng nào. Hai kịch
// bản chạy NỐI NHAU, nên mỗi lúc chỉ có 3 Chrome: máy 8 nhân dùng chung với các phiên
// khác, và 6 Chrome một lúc là quá phần. Mỗi lượt ghi codeHash lúc nạp trang: hai lượt
// hạt giống 7 mà nạp hai bản mã khác nhau thì "lệch" không nói gì về tính tất định.
//
// Hai kịch bản, vì Phase A chạy CHUỖI kỷ nguyên chứ không chạy kỷ nguyên 1 lẻ:
//   1. mot_ky_nguyen  — 3.000 tick đầu kỷ nguyên 1, autoGod tắt (đúng phép thử gốc).
//   2. chuoi_ky_nguyen — 3 kỷ nguyên × 1.500 tick nối bằng beginNextEra, autoGod BẬT:
//      phủ thêm nextEraPolicies (xáo + đột biến), startEra lần hai, và autoGodTick —
//      ba đường mà kịch bản 1 không chạm tới.
// --expect-hash ở main() chỉ kiểm MỘT lần lúc khởi động, còn sáu lượt chạy nạp trang ở
// nhiều thời điểm khác nhau: kịch bản 2 chỉ bắt đầu khi kịch bản 1 đã xong. Bản đợt 2
// không kiểm lại, nên mã bị sửa giữa chừng vẫn được chạy, và lỗi chỉ lộ ra qua
// maCacLuot.soBan ở cuối, sau khi đã tốn trọn lượt chạy. Nay mỗi lượt kiểm hai
// lần: trước khi khởi chạy Chrome (lệch thì không tốn một Chrome nào), và ngay trước
// lúc nạp trang (code0). code1 === code0 nối tiếp bảo đảm ấy qua lúc nạp.
function wantHash(a, h, who) {
  if (a.expectHash && !h.startsWith(a.expectHash)) {
    throw new Error(`${who}: codeHash ${h} không khớp --expect-hash ${a.expectHash}, từ chối chạy lượt này`);
  }
  return h;
}

async function detRun(a, sc, r) {
  const who = `${sc.name}/${r.label}`;
  wantHash(a, codeFingerprint(a.root).codeHash, who);
  const b = await START_GATE(() => launchChrome());
  try {
    const code0 = wantHash(a, codeFingerprint(a.root).codeHash, who);
    const ctx = await START_GATE(() => openGame(b, { root: a.root, probes: [] }));
    const code1 = codeFingerprint(a.root).codeHash;
    if (code1 !== code0) throw new Error(`${sc.name}/${r.label}: mã đổi đúng lúc nạp trang (${code0} -> ${code1})`);
    await inPage(ctx, `__drive.init(${JSON.stringify(Object.assign({}, sc.init, { seed: r.seed }))})`, 60000);
    const digests = [];
    if (sc.marks) {
      for (const m of sc.marks) {
        const cur = await inPage(ctx, 'tick', 5000);
        const st = await inPage(ctx, `__drive.step(${m - cur})`, 600000);
        if (st.tick !== m) throw new Error(`${sc.name}/${r.label}: muốn tick ${m}, tới ${st.tick} (kỷ nguyên kết thúc sớm?)`);
        digests.push(await inPage(ctx, '__drive.digest()', 10000));
      }
    } else {
      for (;;) { const st = await inPage(ctx, '__drive.step(5000)', 600000); if (st.done) break; }
      digests.push(await inPage(ctx, '__drive.digest()', 10000));
      digests.push({ eras: (await inPage(ctx, '__drive.report()', 60000)).eras.map(e => ({ era: e.era, endTick: e.endTick, reason: e.reason, winner: e.winner })) });
    }
    return Object.assign({}, r, { codeHash: code0, digests, pageErrors: errCount(ctx.errs) });
  } finally { await b.close(); }
}

async function runDeterminism(a) {
  const T = Math.max(3, a.detTicks | 0);
  const scenarios = [
    { name: 'mot_ky_nguyen', init: { mode: 'conquest', eras: 1, maxTicks: 30000, autoGod: false },
      marks: [Math.round(T / 3), Math.round(2 * T / 3), T] },
    { name: 'chuoi_ky_nguyen', init: { mode: 'conquest', eras: 3, maxTicks: 1500, autoGod: true } }
  ];
  const plan = [{ label: 'A', seed: 7 }, { label: 'B', seed: 7 }, { label: 'C', seed: 8 }];
  const t0 = Date.now();
  const all = [];
  for (const sc of scenarios) all.push(await Promise.all(plan.map(r => detRun(a, sc, r))));
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const firstDiff = (x, y, sc) => {
    for (let i = 0; i < x.digests.length; i++) {
      if (!same(x.digests[i], y.digests[i])) {
        const keys = Object.keys(x.digests[i]).filter(k => !same(x.digests[i][k], y.digests[i][k]));
        return { moc: sc.marks ? sc.marks[i] : (i === 0 ? 'cuoi_chuoi' : 'tom_tat_ky_nguyen'), keys };
      }
    }
    return null;
  };
  const res = { at: new Date().toISOString(), prov: provenance(a.root), kichBan: {} };
  const codes = new Set(all.flat().map(r => r.codeHash));
  res.maCacLuot = { soBan: codes.size, codeHash: [...codes] };
  let ok = codes.size === 1;
  scenarios.forEach((sc, i) => {
    const [A, B, C] = all[i];
    const ab = firstDiff(A, B, sc), ac = firstDiff(A, C, sc);
    res.kichBan[sc.name] = { init: sc.init, marks: sc.marks || null,
      tatDinh_7vs7: ab === null, lechDauTien_7vs7: ab,
      hatGiongCoTacDung_7vs8: ac !== null, lechDauTien_7vs8: ac,
      loiTrang: A.pageErrors + B.pageErrors + C.pageErrors,
      cuoi: { A: A.digests[A.digests.length - (sc.marks ? 1 : 2)], C: C.digests[C.digests.length - (sc.marks ? 1 : 2)] },
      runs: [A, B, C] };
    ok = ok && ab === null && ac !== null;
  });
  res.wallSec = +((Date.now() - t0) / 1000).toFixed(1);
  if (a.out) { fs.mkdirSync(a.out, { recursive: true }); writeJsonAtomic(path.join(path.resolve(a.out), 'determinism.json'), res); }
  console.log(JSON.stringify(res, (k, v) => (k === 'runs' ? undefined : v), 1));
  return ok ? 0 : 1;
}

// ------------------------------------------------------------
// --bench: ms/tick một mình vs N job song song
// ------------------------------------------------------------
// Ghép cặp ngay trong phép đo hiệu năng: hạt giống 101 chạy một mình, rồi chạy lại
// TRONG nhóm N job song song. Mô phỏng tất định nên hai lần làm ĐÚNG cùng một khối
// việc, và chênh lệch ms/tick chỉ còn là tranh chấp CPU/bộ nhớ, không phải ván này
// đông quân hơn ván kia.
async function benchOne(seed, a) {
  const tL = Date.now();
  const b = await START_GATE(() => launchChrome());
  try {
    const ctx = await START_GATE(() => openGame(b, { root: a.root, probes: [] }));
    await inPage(ctx, `__drive.init(${JSON.stringify({ mode: 'conquest', eras: 999, maxTicks: 30000, seed })})`, 60000);
    const startSec = +((Date.now() - tL) / 1000).toFixed(1);
    const chunks = [];
    let done = 0, ms = 0;
    while (done < a.benchTicks) {
      const st = await inPage(ctx, `__drive.step(${Math.min(a.benchChunk, a.benchTicks - done)})`, 600000);
      done += st.ticks; ms += st.ms;
      chunks.push({ era: st.era, tick: st.tick, ms: st.ms, ticks: st.ticks });
    }
    const units = await inPage(ctx, 'units.length', 5000);
    const heap = await heapMB(ctx.page);
    return { seed, ticks: done, ms, msPerTick: +(ms / done).toFixed(4), startSec, units, heapMB: heap,
             rssMB: groupRssMB(b.pid), rssTheoLoai: rssByType(b.pid), chunks };
  } finally { await b.close(); }
}

async function runBench(a) {
  const par = Math.max(1, a.benchPar | 0);
  // Tải nền TRƯỚC khi đo: máy dùng chung với các phiên khác, và một con số ms/tick
  // đo lúc máy đang bận việc khác phải mang theo bằng chứng đó.
  const loadBefore = os.loadavg().map(x => +x.toFixed(2));
  const t0 = Date.now();
  console.log(`bench: hạt giống 101 một mình, ${a.benchTicks} tick…`);
  const solo = await benchOne(101, a);
  const soloWall = (Date.now() - t0) / 1000;
  console.log(`  một mình: ${solo.msPerTick} ms/tick, ${soloWall.toFixed(1)} s đồng hồ`);
  console.log(`bench: ${par} job song song (hạt giống 101..${100 + par}), ${a.benchTicks} tick mỗi job…`);
  const t1 = Date.now();
  const group = await Promise.all(Array.from({ length: par }, (_, i) => benchOne(101 + i, a)));
  const parWall = (Date.now() - t1) / 1000;
  const same = group[0];
  const totalTicks = group.reduce((s, r) => s + r.ticks, 0);
  const res = {
    at: new Date().toISOString(), prov: provenance(a.root), cpus: os.cpus().length,
    loadavgTruoc: loadBefore, loadavgSau: os.loadavg().map(x => +x.toFixed(2)), benchTicks: a.benchTicks, par,
    motMinh: { seed: 101, msPerTick: solo.msPerTick, wallSec: +soloWall.toFixed(1), khoiDongSec: solo.startSec,
               units: solo.units, heapMB: solo.heapMB, rssMB: solo.rssMB, rssTheoLoai: solo.rssTheoLoai,
               tickMoiGiay_moPhong: Math.round(solo.ticks / (solo.ms / 1000)) },
    songSong: {
      wallSec: +parWall.toFixed(1),
      seed101_msPerTick: same.msPerTick,
      chamDi_cungHatGiong: +(same.msPerTick / solo.msPerTick).toFixed(2),
      msPerTick_tungJob: group.map(r => ({ seed: r.seed, msPerTick: r.msPerTick, khoiDongSec: r.startSec, units: r.units, rssMB: r.rssMB, heapMB: r.heapMB })),
      // Hai con số khác nhau, đừng đọc lẫn: cái đầu chia cho đồng hồ TƯỜNG nên gồm cả
      // N lần khởi động Chrome cùng lúc; cái sau cộng tốc độ mô phỏng thuần của từng job.
      tongTickMoiGiay_gomKhoiDong: Math.round(totalTicks / parWall),
      tongTickMoiGiay_moPhong: Math.round(group.reduce((s, r) => s + r.ticks / (r.ms / 1000), 0)),
      tongRssMB: group.reduce((s, r) => s + (r.rssMB || 0), 0)
    },
    chiTiet: { solo: solo.chunks, songSong: group.map(r => ({ seed: r.seed, chunks: r.chunks })) }
  };
  if (a.out) { fs.mkdirSync(a.out, { recursive: true }); writeJsonAtomic(path.join(path.resolve(a.out), 'bench.json'), res); }
  console.log(JSON.stringify(res, (k, v) => (k === 'chiTiet' ? undefined : v), 1));
  return 0;
}

// ------------------------------------------------------------
// ------------------------------------------------------------
// thoát
// ------------------------------------------------------------
let EXIT_LOG = null;   // g của runJobs: dòng THOÁT vào đúng progress.log của lượt chạy

// Những handle CÒN giữ vòng lặp sự kiện (ref) ngay trước process.exit, trừ stdio của
// chính Node. Bình thường là []. Bản cũ ở đúng chỗ này còn một Socket: ống stderr của
// Chrome mà chrome_crashpad_handler giữ đầu ghi (xem .claude/cdp.js).
function heldHandles() {
  const out = [];
  try {
    for (const h of process._getActiveHandles()) {
      if (h === process.stdout || h === process.stderr || (h && h._isStdio)) continue;
      if (h && h.spawnfile && (h.exitCode !== null || h.signalCode !== null)) continue;   // đã thoát, chỉ còn đóng dở
      let ref = true;
      try {
        if (h._handle && typeof h._handle.hasRef === 'function') ref = h._handle.hasRef();
        else if (typeof h.hasRef === 'function') ref = h.hasRef();
      } catch (e) { }
      if (!ref) continue;
      const n = (h && h.constructor && h.constructor.name) || typeof h;
      out.push(h.spawnfile ? `${n}(${path.basename(h.spawnfile)} pid=${h.pid})`
        : h.remotePort ? `${n}(${h.remoteAddress}:${h.remotePort})` : n);
    }
    const timers = process.getActiveResourcesInfo().filter(t => t === 'Timeout').length;
    if (timers) out.push(`Timeout×${timers}`);
  } catch (e) { out.push(`không đọc được: ${e.message}`); }
  return out;
}

function exitClean(code) {
  // Hai lượt setImmediate trước khi liệt kê: handle vừa đóng (ống của lệnh lsof mà
  // close() vừa chờ xong) chỉ rời danh sách ở pha close-callback của vòng lặp kế tiếp.
  // Liệt kê ngay thì dòng THOÁT báo cả những thứ đang đóng dở, vốn không giữ được ai.
  setImmediate(() => setImmediate(() => exitNow(code)));
}

function exitNow(code) {
  try { if (EXIT_LOG) progress(EXIT_LOG, `THOÁT\tcode=${code}\tcònGiữ=${JSON.stringify(heldHandles())}`); } catch (e) { }
  // stdout là ống (vd. `| tail`) thì ghi là bất đồng bộ trên macOS: thoát ngay có thể cắt
  // mất bảng tổng kết. Chờ hai lệnh ghi rỗng xả xong, nhưng không quá 3 s.
  const t = setTimeout(() => process.exit(code), 3000);
  let left = 2;
  const one = () => { if (--left === 0) { clearTimeout(t); process.exit(code); } };
  try { process.stdout.write('', one); } catch (e) { one(); }
  try { process.stderr.write('', one); } catch (e) { one(); }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) { process.stdout.write(USAGE); return 0; }
  // Kiểm trước mọi chế độ: với gốc sai, --determinism và --bench chỉ hỏng ở bước nạp
  // trang, tức sau khi đã khởi chạy Chrome.
  requireRoot(a.root);
  if (a.printHash) {
    const fp = codeFingerprint(a.root);
    process.stdout.write(JSON.stringify(Object.assign({ root: a.root }, fp, { driveHash: DRIVE_HASH }), null, 1) + '\n');
    return 0;
  }
  if (!a.jobs && a.expectHash) {
    const h = codeFingerprint(a.root).codeHash;
    if (!h.startsWith(a.expectHash)) die(`codeHash của ${a.root} là ${h}, không khớp --expect-hash ${a.expectHash}: từ chối chạy`);
  }
  if (a.determinism) return runDeterminism(a);
  if (a.bench) return runBench(a);
  return runJobs(a);
}

main().then(exitClean,
  (e) => { process.stderr.write(`headless-run: ${e && e.stack || e}\n`); killAllSync(); exitClean(1); });
