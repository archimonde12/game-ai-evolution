'use strict';
// ============================================================
// cdp.js — khởi chạy Chrome headless và nói chuyện với nó qua DevTools Protocol
// ============================================================
// VÌ SAO CẦN. Mọi lượt đo tới bản 3.44 đều chạy trong Browser pane, và pane có hai
// cái bẫy không chữa được từ phía trang: rAF đứng khi pane ẩn, và chuỗi setTimeout
// của bộ đo bị ĐÓNG BĂNG sau vài phút ẩn (2026-09-02: tick đứng ở 18.310 qua hai lần
// kiểm cách nhau năm phút, 0 lỗi trong console). Phase A cần ~300 kỷ nguyên, tức
// hàng giờ máy, nên bộ đo phải chạy ngoài pane: một Chrome headless do Node lái.
//
// Không npm, không package.json (repo cố ý không có). Node 24 có sẵn WebSocket toàn
// cục, đủ để nói CDP mà không cần thư viện `ws` hay puppeteer.
//
// DÙNG (CommonJS):
//   const { launchChrome } = require('./cdp.js');
//   const b = await launchChrome();              // profile tạm tự tạo, tự xoá
//   await b.send('Runtime.evaluate', { expression: '1+1' });   // trang mặc định
//   const p = await b.newPage();                 // trang thứ hai, cùng một socket
//   await p.goto('file:///…/civilization.html');
//   const v = await p.evaluate('typeof simulationTick');
//   await b.close();                             // giết tiến trình + xoá profile tạm
//
// KHÔNG RÒ TIẾN TRÌNH. Ba lớp, vì mỗi lớp chỉ đỡ được một kiểu chết:
//   1. close() đóng êm (Browser.close), quá 3 giây thì SIGKILL cả nhóm tiến trình.
//   2. process.on('exit' | SIGINT | SIGTERM | SIGHUP) giết đồng bộ mọi Chrome còn sống
//      — đỡ Ctrl+C và ngoại lệ không bắt.
//   3. Một tiến trình `sh` canh cửa cho mỗi Chrome, đọc stdin nối với Node. Node chết
//      kiểu gì (kể cả SIGKILL, thứ không handler nào bắt được) thì ống cũng đóng, `read`
//      nhận EOF và `sh` giết cả nhóm tiến trình Chrome. Chrome chạy `detached` nên có
//      nhóm riêng: Ctrl+C ở terminal không bắn thẳng vào nó, và `kill -<pgid>` quét
//      luôn các tiến trình con (renderer, GPU) ở cùng nhóm.
// Đã thử thật (2026-10-01), không suy ra: mọi tiến trình con của Chrome 154 trên macOS
// mang cùng pgid với tiến trình chính; SIGINT vào headless-run đang chạy 2 job (22
// tiến trình Chrome) còn 0 sau 2 giây; SIGKILL vào Node thì canh cửa giết cả 22 trong
// vòng 0,5 giây; cả hai lần profile tạm đều bị xoá khỏi os.tmpdir().
//
// NGOẠI LỆ DUY NHẤT: chrome_crashpad_handler. Chrome tách nó ra bằng fork hai lần nên nó
// có ppid 1 và một pgid RIÊNG, mà vẫn thừa kế fd 2 của Chrome. Cả `kill -<pgid>` lẫn
// canh cửa đều không với tới nó, và cờ không tắt được nó: --disable-breakpad,
// --disable-crash-reporter, --disable-crashpad-for-testing đều vẫn ra một crashpad mỗi
// Chrome (Chrome 154, đo 2026-10-01). Tuổi thọ của nó sau close() là một KHOẢNG rộng,
// không phải một con số. Chrome sống 5 giây thì crashpad chết trong 0,4 s sau khi Chrome
// thoát (n=1). Chrome sống lâu hơn thì crashpad còn sống thêm từ 1,5 tới hơn 4 phút SAU
// close() (phản biện đợt 2, n=4), và không thấy khoảng ấy phụ thuộc vào việc Chrome để
// không hay chạy mô phỏng. Lần đo đầu, mỗi ca một lần, từng ra 3,5–4 phút khi để không
// 60 s và 1,2–1,7 phút khi chạy mô phỏng 130 s; phản biện đo lại ra quan hệ ngược chiều,
// nên cặp số ấy chỉ là nhiễu của cỡ mẫu 1, không phải quy luật.
// Bản cũ cho stderr của Chrome đi qua một ỐNG về Node, nên suốt quãng đó ống không gặp
// EOF và Node không thoát được. Crashpad cũng không phải kẻ duy nhất giữ ống: phản biện
// đợt 2 thấy hai tiến trình GoogleUpdater giữ đúng ống stderr của một Chrome chạy bản cũ
// (xem đoạn GoogleUpdater bên dưới). Đo ghép cặp, cùng lúc, cùng tải máy, cùng bộ job (hạt
// giống 4 × 2 kỷ nguyên × 30.000 tick + hạt giống 1 × 2.000 tick, --concurrency 2):
// bản cũ còn sống 90,3 s sau dòng KẾT THÚC cho tới khi bị SIGTERM, bản mới thoát sau
// 0,01 s. Trước đó các lượt của agent khác đã treo 11 phút 6 giây và 43 giây sau KẾT
// THÚC (đều phải SIGTERM); một script khác dùng cdp.js được báo là treo ~5 phút rồi tự
// thoát, khớp với tuổi thọ crashpad ở trên (chưa đo lại riêng ca đó). Vì vậy:
//   · stderr của Chrome ghi vào một TỆP riêng của lần khởi chạy, không qua ống: Node
//     không giữ đầu đọc nào, nên không tiến trình ngoài nhóm nào giữ được Node sống.
//   · close() quét lại nhóm tiến trình, rồi giết mọi tiến trình thuộc bó Chrome còn mở
//     tệp đó (`lsof -t`), tức crashpad. Canh cửa làm đúng việc ấy khi Node chết bất thường.
// Còn một vị khách thứ hai cũng thừa kế fd 2 và cũng ở ngoài nhóm: GoogleUpdater. Đo
// 2026-10-01: ở 1/3 lần khởi chạy, hai tiến trình GoogleUpdater (ppid 1) vẫn mở tệp
// stderr 0,3 s sau close(); ở một lượt khác, hai tiến trình như thế giữ fd 2 là ống của
// một Chrome headless chạy bản cũ và còn sống ít nhất 6 phút. Với ống cũ, chúng cũng đủ
// giữ Node sống. Chúng KHÔNG bị giết, vì nằm ngoài bó Chrome và là bộ cập nhật dùng
// chung với Chrome thật của người dùng; với tệp thì chúng vô hại.
//
// KHÔNG thêm --allow-file-access-from-files: người chơi bấm đúp không có cờ đó, và
// script cổ điển nạp từ file:// không cần nó (đo: classic=1 module=0). Thêm cờ là đo
// trên một trình duyệt khác với trình duyệt người chơi dùng.
// ============================================================

const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME_BIN = process.env.CHROME_BIN ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const LSOF = '/usr/sbin/lsof';

// Gốc bó ứng dụng của một nhị phân Chrome: '/Applications/Google Chrome.app/' với bản
// macOS (crashpad nằm sâu trong Contents/Frameworks), thư mục chứa nhị phân với bản khác.
// Chỉ tiến trình chạy từ đây mới bị giết theo tệp stderr: một tiến trình lạ tình cờ mở
// tệp ấy (Spotlight chẳng hạn) không bao giờ bị đụng tới.
function bundleRoot(bin) {
  const i = bin.indexOf('.app/');
  return i >= 0 ? bin.slice(0, i + 5) : path.dirname(bin) + '/';
}

const BASE_FLAGS = [
  '--headless=new',
  '--remote-debugging-port=0',          // cổng do hệ điều hành chọn: N Chrome song song không giành cổng
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--use-mock-keychain',                // macOS: không bật hộp thoại Keychain giữa lượt đo đêm
  '--password-store=basic',
  '--disable-extensions',
  '--disable-component-update',
  '--disable-sync',
  '--disable-default-apps',
  '--mute-audio',
  '--disable-features=Translate,MediaRouter,OptimizationHints',
  // Khổ cửa sổ cố định: CANVAS_PX_W/H tính từ innerWidth (js/13-render-terrain.js),
  // để mọi lượt chạy dựng cùng một bố cục thay vì mặc định 800×600 của headless.
  '--window-size=1600,1000'
];

// Mọi Chrome còn sống của tiến trình Node này — để lớp 2 giết đồng bộ khi thoát.
const LIVE = new Set();

// Hạn chờ cho mọi bước khởi động (cổng DevTools, tạo trang, gắn phiên). Máy rảnh thì
// cả chuỗi mất ~2,2 giây; nhưng đo 2026-10-01 lúc tải 1 phút ~240 trên 8 nhân (nhiều
// phiên cùng chạy Chrome headless), Target.createTarget quá 15 giây và
// DevToolsActivePort quá 20 giây, ba lần liền. Đêm chạy 300 kỷ nguyên thì chậm còn
// hơn chết, nên hạn để rộng: 90 giây.
const STARTUP_MS = Number(process.env.CDP_STARTUP_MS) || 90000;

class CDPError extends Error {
  constructor(msg, extra) { super(msg); this.name = 'CDPError'; Object.assign(this, extra || {}); }
}

// ------------------------------------------------------------
// Kết nối: MỘT WebSocket tới trình duyệt, nhiều phiên trang theo kiểu "flatten"
// ------------------------------------------------------------
// Một socket cho cả trình duyệt chứ không một socket mỗi trang: đóng trang không
// làm rơi kết nối, và sự kiện Target.* (trang sập, trang bị đóng) đi chung một đường.
class Connection {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();           // id -> {resolve, reject, timer, method}
    this.handlers = new Map();          // `${sessionId}|${method}` -> Set(cb)
    this.closed = false;
    ws.onmessage = (ev) => this._onMessage(ev.data);
    ws.onclose = () => this._onClose(new CDPError('CDP: WebSocket đã đóng'));
    ws.onerror = () => { /* onclose theo sau và mang lỗi đi */ };
  }

  _onMessage(data) {
    let msg;
    try { msg = JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString('utf8')); }
    catch (e) { return; }
    if (msg.id !== undefined) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (p.timer) clearTimeout(p.timer);
      if (msg.error) p.reject(new CDPError(`CDP ${p.method}: ${msg.error.message}`, { code: msg.error.code, data: msg.error.data }));
      else p.resolve(msg.result);
      return;
    }
    const sid = msg.sessionId || '';
    for (const key of [`${sid}|${msg.method}`, `${sid}|*`]) {
      const set = this.handlers.get(key);
      if (!set) continue;
      for (const cb of Array.from(set)) {
        try { cb(msg.params || {}, msg.method); }
        catch (e) { process.emitWarning(`cdp handler ${msg.method}: ${e && e.message}`); }
      }
    }
  }

  _onClose(err) {
    if (this.closed) return;
    this.closed = true;
    for (const [, p] of this.pending) { if (p.timer) clearTimeout(p.timer); p.reject(err); }
    this.pending.clear();
    const set = this.handlers.get('|__disconnected');
    if (set) for (const cb of Array.from(set)) { try { cb({}); } catch (e) { } }
  }

  send(method, params, sessionId, timeoutMs) {
    if (this.closed) return Promise.reject(new CDPError(`CDP ${method}: kết nối đã đóng`));
    const id = this.nextId++;
    const msg = { id, method, params: params || {} };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const p = { resolve, reject, method, timer: null };
      if (timeoutMs > 0) {
        p.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new CDPError(`CDP ${method}: quá ${timeoutMs} ms không trả lời`, { timeout: true }));
        }, timeoutMs);
      }
      this.pending.set(id, p);
      try { this.ws.send(JSON.stringify(msg)); }
      catch (e) { this.pending.delete(id); if (p.timer) clearTimeout(p.timer); reject(e); }
    });
  }

  on(method, cb, sessionId) {
    const key = `${sessionId || ''}|${method}`;
    let set = this.handlers.get(key);
    if (!set) this.handlers.set(key, (set = new Set()));
    set.add(cb);
    return () => set.delete(cb);
  }
}

// ------------------------------------------------------------
// Trang: một phiên CDP gắn với một target kiểu 'page'
// ------------------------------------------------------------
class Page {
  constructor(conn, targetId, sessionId) {
    this.conn = conn;
    this.targetId = targetId;
    this.sessionId = sessionId;
    this.closed = false;
  }
  send(method, params, timeoutMs) { return this.conn.send(method, params, this.sessionId, timeoutMs); }
  on(method, cb) { return this.conn.on(method, cb, this.sessionId); }

  // Chờ MỘT sự kiện. Có hạn giờ, vì "chờ mãi" chính là kiểu treo mà bộ chạy đêm
  // không được phép có.
  once(method, timeoutMs, pred) {
    return new Promise((resolve, reject) => {
      let timer = null;
      const off = this.on(method, (params) => {
        if (pred && !pred(params)) return;
        off(); if (timer) clearTimeout(timer);
        resolve(params);
      });
      if (timeoutMs > 0) {
        timer = setTimeout(() => { off(); reject(new CDPError(`chờ ${method} quá ${timeoutMs} ms`, { timeout: true })); }, timeoutMs);
        // unref: khi goto() thắng bằng đường hỏi trạng thái, lời chờ sự kiện bị bỏ lại;
        // đồng hồ của nó không được phép giữ Node sống thêm 3 phút sau khi việc đã xong.
        timer.unref();
      }
    });
  }

  // Chờ trang nạp xong bằng HAI đường, cái nào tới trước thì thắng: sự kiện
  // loadEventFired, hoặc hỏi thẳng document.readyState mỗi giây. Đo 2026-10-01 ở tải
  // máy ~142 trên 8 nhân: một lần nạp bình thường 0,7 giây đã quá 60 giây mà không
  // có sự kiện nào về; hỏi trạng thái thì không phụ thuộc vào việc bắt kịp sự kiện.
  async goto(url, timeoutMs) {
    const t = timeoutMs || 180000;
    await this.send('Page.enable');
    let done = false, wake = null;
    const loaded = this.once('Page.loadEventFired', t);
    loaded.catch(() => { });                       // nếu navigate ném trước thì đừng để lời hứa này mồ côi
    const r = await this.send('Page.navigate', { url }, t);
    if (r && r.errorText) throw new CDPError(`không mở được ${url}: ${r.errorText}`);
    const poll = (async () => {
      const t0 = Date.now();
      while (!done && Date.now() - t0 < t) {
        // Nhịp ngủ huỷ được: loadEventFired thắng thì đánh thức ngay, đừng để một đồng hồ
        // 1 s mồ côi (đo: nó là thứ duy nhất trong dòng THOÁT của headless-run, Timeout×2
        // ở 1/2 lượt job 2.000 tick). KHÔNG unref: Chrome chết giữa lúc nạp thì đồng hồ
        // này là thứ giữ Node sống để báo lỗi, thay vì thoát im lặng với mã 0.
        await new Promise(res => { const tm = setTimeout(res, 1000); wake = () => { clearTimeout(tm); res(); }; });
        if (done) return;
        try {
          const v = await this.evaluate('document.readyState + "|" + location.href', { timeout: 30000 });
          if (v === 'complete|' + url) return;
        } catch (e) { /* trang đang chuyển, hỏi lại */ }
      }
      if (!done) throw new CDPError(`chờ ${url} nạp xong quá ${t} ms`, { timeout: true });
    })();
    try { await Promise.race([loaded, poll]); } finally { done = true; if (wake) wake(); }
  }

  // Trả GIÁ TRỊ (returnByValue). Ngoại lệ trong trang thành Error ở Node, mang theo
  // nguyên văn stack của trang — đó là thứ duy nhất để lần khi một lượt đêm hỏng.
  async evaluate(expression, opts) {
    const o = opts || {};
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: o.returnByValue !== false,
      awaitPromise: !!o.awaitPromise,
      userGesture: false
    }, o.timeout || 0);
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      const desc = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'ngoại lệ không tên';
      throw new CDPError(String(desc), { pageException: true, line: d.lineNumber, column: d.columnNumber });
    }
    return r.result ? r.result.value : undefined;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    try { await this.conn.send('Target.closeTarget', { targetId: this.targetId }, undefined, 5000); } catch (e) { }
  }
}

// ------------------------------------------------------------
// Trình duyệt
// ------------------------------------------------------------
class Browser {
  constructor(o) { Object.assign(this, o); this.closed = false; }

  // API tối thiểu theo yêu cầu: send/on đi vào TRANG MẶC ĐỊNH, browserSend đi vào
  // chính trình duyệt (Target.*, Browser.*).
  send(method, params, timeoutMs) { return this.page.send(method, params, timeoutMs); }
  on(method, cb) { return this.page.on(method, cb); }
  browserSend(method, params, timeoutMs) { return this.conn.send(method, params, undefined, timeoutMs); }
  onDisconnect(cb) { return this.conn.on('__disconnected', cb); }

  async newPage() {
    const { targetId } = await this.browserSend('Target.createTarget', { url: 'about:blank' }, STARTUP_MS);
    return this._attach(targetId);
  }

  async _attach(targetId) {
    const { sessionId } = await this.browserSend('Target.attachToTarget', { targetId, flatten: true }, STARTUP_MS);
    return new Page(this.conn, targetId, sessionId);
  }

  alive() { return !this.closed && !this.conn.closed && this.proc.exitCode === null && this.proc.signalCode === null; }

  async close() {
    if (this.closed) return;
    this.closed = true;
    // Đóng êm trước: Chrome tự dọn tiến trình con và nhả khoá profile.
    try { await this.browserSend('Browser.close', {}, 3000); } catch (e) { }
    if (!(await waitExit(this.proc, 3000))) {
      killGroup(this.proc.pid, 'SIGKILL');
      await waitExit(this.proc, 3000);
    }
    try { this.conn.ws.close(); } catch (e) { }
    // Lời gọi CDP nào còn treo thì trả lỗi ngay, đừng chờ sự kiện close của WebSocket:
    // đồng hồ hạn chờ của chúng (tới 600 s) không được sống lâu hơn chính trình duyệt.
    try { this.conn._onClose(new CDPError('CDP: trình duyệt đã đóng')); } catch (e) { }
    // Quét SAU khi tiến trình chính đã thoát và được Node gặt: lúc này pgid chỉ còn trỏ
    // tới đúng nhóm cũ (pid vừa gặt không cấp lại ngay được), nên `kill -<pgid>` chỉ
    // trúng tiến trình con nào của Chrome còn lì lại.
    killGroup(this.proc.pid, 'SIGKILL');
    await killErrFileHolders(this);
    finishCleanup(this);
  }
}

// Giết mọi tiến trình thuộc bó Chrome còn mở tệp stderr RIÊNG của lần khởi chạy này.
// Sau khi nhóm đã bị quét, thứ còn lại chỉ có thể là chrome_crashpad_handler (ở nhóm
// riêng, xem đầu tệp). Không có lsof hay lsof lỗi thì bỏ qua: Node vẫn không bị giữ,
// vì không có ống nào; chỉ là crashpad sẽ tự chết muộn vài phút.
function killErrFileHolders(b) {
  if (!b.errFile) return Promise.resolve(0);
  return new Promise((resolve) => {
    execFile(LSOF, ['-t', b.errFile], { encoding: 'utf8', timeout: 10000 }, (err, out) => {
      const pids = String(out || '').split('\n').map(Number).filter(p => p > 1 && p !== process.pid);
      if (!pids.length) return resolve(0);
      execFile('/bin/ps', ['-o', 'pid=,comm=', '-p', pids.join(',')], { encoding: 'utf8', timeout: 10000 }, (err2, ps) => {
        const root = bundleRoot(b.bin);
        let n = 0;
        for (const line of String(ps || '').split('\n')) {
          const m = line.trim().match(/^(\d+)\s+(.*)$/);
          if (!m || !m[2].startsWith(root)) continue;
          try { process.kill(Number(m[1]), 'SIGKILL'); n++; } catch (e) { }
        }
        b.reapedHolders = n;
        resolve(n);
      });
    });
  });
}

function waitExit(proc, ms) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => { proc.removeListener('exit', onExit); resolve(false); }, ms);
    function onExit() { clearTimeout(timer); resolve(true); }
    proc.once('exit', onExit);
  });
}

function killGroup(pid, sig) {
  if (!pid) return;
  try { process.kill(-pid, sig); } catch (e) { }     // cả nhóm (detached => pgid = pid)
  try { process.kill(pid, sig); } catch (e) { }      // phòng khi nhóm đã tan mà tiến trình chính còn
}

// Phần dọn chung cho close() và cho lối thoát đồng bộ: xoá profile, giết canh cửa.
// Ở lối close() êm, Chrome ĐÃ thoát hẳn nên canh cửa bị giết luôn, để nó không bao
// giờ bắn `kill -<pgid>` vào một nhóm mà hệ điều hành đã kịp cấp lại cho tiến trình
// khác. Ở lối thoát đồng bộ thì GIỮ canh cửa: Chrome vừa ăn SIGKILL, tiến trình con
// có thể còn ghi vào profile thêm vài mili giây, và lần `rm -rf` của canh cửa (chạy
// sau khi Node đã thoát hẳn) là cơ hội thứ hai để profile tạm không nằm lại trên đĩa.
// Tệp stderr thì ngược lại: ở lối thoát đồng bộ nó được GIỮ cho canh cửa, vì lối đó không
// chờ được lsof, và canh cửa chỉ tìm ra crashpad qua đúng đường dẫn tệp ấy.
function finishCleanup(b, keepReaper) {
  if (!keepReaper && b.reaper && b.reaper.exitCode === null) { try { b.reaper.kill('SIGKILL'); } catch (e) { } }
  if (b.ownsProfile && b.profile) {
    try { fs.rmSync(b.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { }
  }
  if (b.errFile && !keepReaper) { try { fs.rmSync(b.errFile, { force: true }); } catch (e) { } }
  LIVE.delete(b);
}

function killAllSync() {
  for (const b of Array.from(LIVE)) {
    b.closed = true;
    killGroup(b.proc && b.proc.pid, 'SIGKILL');
    finishCleanup(b, true);
  }
}

let hooksInstalled = false;
function installExitHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  process.on('exit', killAllSync);
  const SIGNO = { SIGINT: 2, SIGTERM: 15, SIGHUP: 1 };
  for (const sig of Object.keys(SIGNO)) {
    process.on(sig, () => {
      killAllSync();
      // Nếu người gọi cũng nghe tín hiệu này thì để họ quyết thoát lúc nào (họ có
      // thể còn muốn ghi một dòng vào progress.log). Không ai nghe thì tự thoát,
      // vì gắn một handler là đã TẮT hành vi thoát mặc định của Node.
      if (process.listenerCount(sig) <= 1) process.exit(128 + SIGNO[sig]);
    });
  }
}

async function waitForDevToolsPort(profile, proc, stderrTail, timeoutMs) {
  const file = path.join(profile, 'DevToolsActivePort');
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (proc.exitCode !== null || proc.signalCode !== null) {
      throw new CDPError(`Chrome thoát trước khi mở cổng (code=${proc.exitCode}, signal=${proc.signalCode}). stderr: ${stderrTail().slice(-800)}`);
    }
    try {
      const txt = fs.readFileSync(file, 'utf8');
      const lines = txt.split('\n').map(s => s.trim()).filter(Boolean);
      if (lines.length >= 2) return { port: Number(lines[0]), wsPath: lines[1] };
    } catch (e) { /* tệp chưa có */ }
    await new Promise(r => setTimeout(r, 50));
  }
  throw new CDPError(`không thấy DevToolsActivePort sau ${timeoutMs} ms. stderr: ${stderrTail().slice(-800)}`);
}

function openSocketOnce(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { try { ws.close(); } catch (e) { } reject(new CDPError(`WebSocket ${url} quá ${timeoutMs} ms`)); }, timeoutMs);
    ws.onopen = () => { clearTimeout(timer); resolve(ws); };
    ws.onerror = (ev) => {
      clearTimeout(timer);
      const why = (ev && (ev.message || (ev.error && (ev.error.message + (ev.error.cause ? ' / ' + ev.error.cause.message : ''))))) || 'lỗi kết nối';
      reject(new CDPError(`WebSocket ${url}: ${why}`));
    };
  });
}

// Thử lại vài lần: đo 2026-10-01, một Chrome vừa ghi DevToolsActivePort lúc máy tải
// ~142 vẫn từ chối lần bắt tay đầu tiên. Hỏng cả năm lần mới là hỏng thật.
async function openSocket(url, timeoutMs) {
  let last = null;
  for (let k = 0; k < 5; k++) {
    try { return await openSocketOnce(url, timeoutMs); }
    catch (e) { last = e; await new Promise(r => setTimeout(r, 300 * (k + 1))); }
  }
  throw last;
}

// ------------------------------------------------------------
// launchChrome({ userDataDir?, args?, bin?, tmpRoot?, timeoutMs? })
// ------------------------------------------------------------
// userDataDir bỏ trống => tạo profile tạm và XOÁ khi đóng. Truyền vào => profile là
// của người gọi, chỉ dùng chứ không xoá.
async function launchChrome(opts) {
  const o = opts || {};
  installExitHooks();
  const ownsProfile = !o.userDataDir;
  const profile = o.userDataDir || fs.mkdtempSync(path.join(o.tmpRoot || os.tmpdir(), 'civ-cdp-'));
  fs.mkdirSync(profile, { recursive: true });
  try { fs.unlinkSync(path.join(profile, 'DevToolsActivePort')); } catch (e) { }

  const bin = o.bin || CHROME_BIN;
  const args = BASE_FLAGS.concat([`--user-data-dir=${profile}`], o.args || [], ['about:blank']);
  // stderr vào TỆP, không vào ống (xem đầu tệp: ống bị crashpad giữ thì Node treo). Tệp
  // nằm CẠNH profile chứ không trong nó, để lối thoát đồng bộ xoá profile xong canh cửa
  // vẫn còn đường dẫn mà lần ra crashpad.
  const errFile = ownsProfile ? `${profile}.stderr.log`
    : path.join(o.tmpRoot || os.tmpdir(), `civ-cdp-stderr-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.log`);
  const errFd = fs.openSync(errFile, 'w');
  let proc;
  try { proc = spawn(bin, args, { detached: true, stdio: ['ignore', 'ignore', errFd] }); }
  finally { fs.closeSync(errFd); }          // Chrome giữ bản sao của fd; Node không giữ gì
  const errTail = () => {
    try { const buf = fs.readFileSync(errFile); return buf.subarray(Math.max(0, buf.length - 8000)).toString('utf8'); }
    catch (e) { return ''; }
  };
  const spawnErr = new Promise((_, reject) => proc.once('error', (e) => reject(new CDPError(`không chạy được ${bin}: ${e.message}`))));
  spawnErr.catch(() => { });

  // Lớp 3: canh cửa. `read` chỉ trả về khi stdin đóng, tức khi Node chết. Giết nhóm Chrome,
  // rồi giết thứ còn mở tệp stderr mà chạy từ bó Chrome (crashpad), rồi mới xoá tệp.
  const reaper = spawn('/bin/sh', ['-c',
    'while read -r _; do :; done; kill -KILL -"$PGID" 2>/dev/null; kill -KILL "$PGID" 2>/dev/null; ' +
    'for p in $(lsof -t "$ERRLOG" 2>/dev/null); do ' +
    '  case "$(ps -o comm= -p "$p" 2>/dev/null)" in "$ROOT"*) kill -KILL "$p" 2>/dev/null;; esac; done; ' +
    'rm -f "$ERRLOG"; [ -n "$PROFILE" ] && rm -rf "$PROFILE"'],
    { detached: true, stdio: ['pipe', 'ignore', 'ignore'],
      env: { PATH: '/bin:/usr/bin:/usr/sbin', PGID: String(proc.pid), PROFILE: ownsProfile ? profile : '',
             ERRLOG: errFile, ROOT: bundleRoot(bin) } });
  reaper.unref();
  if (reaper.stdin && reaper.stdin.unref) reaper.stdin.unref();   // canh cửa không được giữ Node sống
  reaper.on('error', () => { });

  const b = new Browser({ proc, pid: proc.pid, profile, ownsProfile, errFile, reaper, bin, conn: null, page: null });
  LIVE.add(b);
  try {
    const { port, wsPath } = await Promise.race([
      waitForDevToolsPort(profile, proc, errTail, o.timeoutMs || STARTUP_MS), spawnErr]);
    b.port = port;
    b.wsUrl = `ws://127.0.0.1:${port}${wsPath}`;
    b.conn = new Connection(await openSocket(b.wsUrl, 30000));
    b.version = await b.browserSend('Browser.getVersion', {}, STARTUP_MS);
    const { targetInfos } = await b.browserSend('Target.getTargets', {}, STARTUP_MS);
    const first = targetInfos.find(t => t.type === 'page');
    b.page = first ? await b._attach(first.targetId) : await b.newPage();
    b.stderrTail = errTail;
    return b;
  } catch (e) {
    const tail = errTail();
    if (b.conn) { try { b.conn.ws.close(); } catch (e2) { } try { b.conn._onClose(new CDPError('CDP: khởi chạy hỏng')); } catch (e2) { } }
    killGroup(proc.pid, 'SIGKILL');
    await waitExit(proc, 3000);
    await killErrFileHolders(b);
    finishCleanup(b);
    if (tail && !String(e.message).includes('stderr:')) e.message += ` · stderr Chrome: ${tail.slice(-400)}`;
    throw e;
  }
}

module.exports = { launchChrome, killAllSync, CDPError, CHROME_BIN, BASE_FLAGS };
