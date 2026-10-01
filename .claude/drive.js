// ============================================================
// drive.js — BỘ LÁI trong trang: một vòng lặp đồng bộ, không rAF, không setTimeout
// ============================================================
// VÌ SAO CẦN. Mô phỏng phải được đẩy bởi MỘT người duy nhất. Trong game có hai kẻ
// sẵn sàng đẩy: vòng rAF `frame()` (js/15-input-boot.js:450) và chuỗi autoEra gọi
// beginNextEra khi băng rôn kỷ nguyên hết giờ (js/15-input-boot.js:489). Bộ đo cũ
// (.claude/measure-headless.js) còn thêm kẻ thứ ba là chuỗi setTimeout — và chính
// chuỗi đó bị trình duyệt đóng băng khi pane ẩn lâu (lượt đo 2026-09-02, tick đứng
// ở 18.310). Ở đây chỉ còn một kẻ đẩy: __drive.step(), do Node (headless-run.js)
// hoặc người gõ console gọi từng khúc.
//
// DÙNG ĐƯỢC HAI NƠI:
//   · headless-run.js tiêm tệp này bằng Page.addScriptToEvaluateOnNewDocument, tức
//     TRƯỚC mọi thẻ script của game. Vì thế toàn bộ tệp nằm trong một IIFE và chỉ
//     gán lên `window`: một `const`/`let` ở top-level sẽ chiếm tên trong global
//     scope dùng chung, và nếu game cũng khai báo tên đó thì THẺ SCRIPT CỦA GAME
//     ném SyntaxError — vỡ im lặng đúng kiểu CLAUDE.md cảnh báo.
//   · Dán vào console của Browser pane SAU khi trang đã nạp. Khi đó PRNG được cài
//     muộn, vô hại: game không gọi Math.random lúc nạp (đã grep: chỉ có trong thân
//     hàm), và hạt giống luôn được đặt lại ngay trước enterGame.
//
//   __drive.init({ mode:'conquest', eras:3, autoGod:false, maxTicks:30000,
//                  config:{ 'WONDER.NEED_TOWNS': 1 }, seed:7 })
//   while (!__drive.step(5000).done) {}        // trong console: gọi từng khúc
//   __drive.report()
//
// init() lần hai trong CÙNG một trang không hoàn tác config của lần trước (CONFIG
// là một object sống, không có bản gốc để lùi về). headless-run.js vì thế mở một
// trang mới cho mỗi job; trong console thì nạp lại trang trước khi đổi nhánh A/B.
//
// PROBE. window.__probes là sổ đăng ký dùng chung; mỗi probe là
//   { name, newEra?(), probe?(), closeEra?(), report?() }
// probe() chạy mỗi 100 tick TRƯỚC khi xét eraState; closeEra() chạy khi kỷ nguyên
// vừa đóng, TRƯỚC beginNextEra, nên `era`, `tribes`, `eraHistory[0]` vẫn là của kỷ
// nguyên vừa đóng. Lỗi trong probe bị bắt và ĐẾM (không giết lượt chạy 40 phút),
// còn lỗi trong simulationTick thì nổi lên nguyên vẹn.
// ============================================================
(function () {
  'use strict';

  // ---------- PRNG có hạt giống ----------
  // Đúng mulberry32 của memory project_paired_seeded_ab, để số đo cũ và mới cùng
  // một dòng ngẫu nhiên khi cùng hạt giống. Trạng thái khởi đầu lấy từ Math.random
  // GỐC: một lượt không đặt hạt giống vẫn ngẫu nhiên thật, chứ không lặng lẽ thành
  // "hạt giống 1" cho mọi lượt.
  if (typeof window.__seed !== 'function') {
    const nativeRandom = Math.random;
    let s = (nativeRandom() * 4294967296) >>> 0;
    Math.random = function () {
      s |= 0; s = s + 0x6D2B79F5 | 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    window.__seed = function (n) { s = n >>> 0; return s; };
    window.__seed.native = nativeRandom;
  }

  window.__probes = window.__probes || [];

  // Lỗi probe: đếm hết, giữ 20 thông điệp đầu. Bốn mươi phút chạy không được chết
  // vì một probe đọc nhầm một trường, nhưng cũng không được báo cáo như thể sạch.
  const ERR_KEEP = 20;
  const D = {
    inited: false, done: false, opts: null, erasTarget: 0,
    eras: [], probeErrN: 0, probeErrs: [], fatal: null,
    eraT0: 0, eraMs: 0, eraTicks: 0, totalMs: 0, totalTicks: 0, configBefore: {}
  };

  function probeCall(p, fn) {
    if (typeof p[fn] !== 'function') return undefined;
    try { return p[fn](); }
    catch (e) {
      D.probeErrN++;
      if (D.probeErrs.length < ERR_KEEP) {
        D.probeErrs.push({ probe: p.name || '?', fn, tick: tick, era: era,
                           msg: String((e && e.message) || e) });
      }
      return undefined;
    }
  }
  function callAll(fn) { for (const p of window.__probes) probeCall(p, fn); }

  // ---------- shim cho .claude/measure-backlog.js ----------
  // __B tự bọc simulationTick và có chế độ TỰ NHỊP (auto): tự probe mỗi 100 tick và
  // tự closeEra khi thấy 'ended'. Bộ lái này lại gọi probe TRƯỚC khi xét eraState,
  // nên ở tick kết thúc kỷ nguyên (30.000 chia hết cho 100) hai nhịp sẽ giẫm nhau:
  // __B tự đóng sổ trong simulationTick, rồi lời gọi probe của bộ lái thấy M.cur
  // rỗng, cur() dựng một sổ MỚI, và closeEra ngay sau đó đẩy một kỷ nguyên RÁC vào
  // báo cáo. Nên khi bộ lái nhận __B thì tắt tự nhịp: bộ lái là nhịp duy nhất.
  function adoptBacklogProbe() {
    const B = window.__B;
    if (!B || typeof B.probe !== 'function') return false;
    if (window.__probes.some(p => p && p.__isBShim)) return true;
    if (typeof B.auto === 'function') B.auto(false);
    window.__probes.push({
      name: '__B', __isBShim: true,
      newEra: () => window.__B.newEra && window.__B.newEra(),
      probe: () => window.__B.probe(),
      closeEra: () => window.__B.closeEra(),
      report: () => window.__B.report()
    });
    return true;
  }

  // ---------- CONFIG theo đường dẫn chấm ----------
  // Sai đường dẫn thì NÉM: một khoá gõ nhầm mà lặng lẽ tạo trường mới thì cả lượt
  // A/B đo "bật" với "bật" và báo hiệu ứng bằng 0.
  function applyConfig(cfg) {
    const before = {};
    for (const key of Object.keys(cfg || {})) {
      if (key === 'ERA.MAX_TICKS') throw new Error('__drive: đặt trần kỷ nguyên bằng opts.maxTicks, không bằng config["ERA.MAX_TICKS"]');
      const parts = key.split('.');
      let o = CONFIG;
      for (let i = 0; i < parts.length - 1; i++) {
        if (o === null || typeof o !== 'object' || !Object.prototype.hasOwnProperty.call(o, parts[i])) {
          throw new Error('__drive: không có đường dẫn CONFIG.' + parts.slice(0, i + 1).join('.'));
        }
        o = o[parts[i]];
      }
      const last = parts[parts.length - 1];
      if (o === null || typeof o !== 'object' || !Object.prototype.hasOwnProperty.call(o, last)) {
        throw new Error('__drive: không có đường dẫn CONFIG.' + key);
      }
      const old = o[last], val = cfg[key];
      if (old !== null && val !== null && typeof old !== typeof val) {
        throw new Error('__drive: CONFIG.' + key + ' là ' + typeof old + ', không gán ' + typeof val + ' được');
      }
      before[key] = old;
      o[last] = val;
    }
    return before;
  }

  // Bẫy đã cắn 2026-09-04: ô tuneEraTicks (js/15-input-boot.js:737/741) ghi ngược
  // vào CONFIG.ERA.MAX_TICKS, nên DOM có thể đúng trong khi CONFIG sai, và 25 kỷ
  // nguyên liên tiếp kết thúc ở 2.500 tick trông y như kết quả thật. Kiểm thẳng
  // CONFIG ở mọi chỗ chuyển kỷ nguyên, và ném TO.
  function assertMaxTicks(where) {
    if (CONFIG.ERA.MAX_TICKS !== D.opts.maxTicks) {
      const msg = '__drive: CONFIG.ERA.MAX_TICKS = ' + CONFIG.ERA.MAX_TICKS +
        ' nhưng lượt chạy đặt ' + D.opts.maxTicks + ' (' + where + '). Có thứ đã ghi đè — xem ô tuneEraTicks.';
      D.fatal = { tick, era, msg };
      throw new Error(msg);
    }
  }

  function closeEraSummary() {
    const h = eraHistory[0];
    const reason = (h && h.reason) ? h.reason.kind : null;
    D.eras.push({
      era: era,
      endTick: tick,
      reason: reason,
      winner: h ? h.winner : null,
      ms: Math.round(D.eraMs),
      msPerTick: D.eraTicks ? +(D.eraMs / D.eraTicks).toFixed(4) : null,
      alive: tribes.filter(t => t.alive).length
    });
    D.eraMs = 0; D.eraTicks = 0;
  }

  // Dấu vân tay trạng thái cho phép thử tất định. KHÔNG được gọi Math.random ở đây:
  // đọc trạng thái mà tiêu một số ngẫu nhiên là tự làm lệch chính dòng đang so.
  function digest() {
    const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
    let sx = 0, sy = 0;
    let h = 0x811c9dc5;
    const mix = (v) => { h ^= (v | 0); h = Math.imul(h, 0x01000193) >>> 0; };
    for (const u of units) {
      sx += u.x; sy += u.y;
      mix(u.id); mix(Math.round(u.x * 1000)); mix(Math.round(u.y * 1000)); mix(Math.round((u.hp || 0) * 1000));
    }
    for (const b of buildings) { mix(b.id); mix(Math.round((b.hp || 0) * 1000)); }
    // Gen chính sách: chuỗi kỷ nguyên tất định thì bộ gen gieo qua nextEraPolicies
    // (xáo bằng Math.random, đột biến bằng gauss) cũng phải trùng tới từng chữ số.
    let ph = 0x811c9dc5;
    for (const t of tribes) {
      for (const k of Object.keys(t.policy || {}).sort()) {
        const v = t.policy[k];
        if (typeof v !== 'number') continue;
        ph ^= Math.round(v * 1e6) | 0; ph = Math.imul(ph, 0x01000193) >>> 0;
      }
    }
    return {
      tick, era, eraState,
      units: units.length, buildings: buildings.length,
      sumX: r3(sx), sumY: r3(sy),
      res: tribes.map(t => ({ food: r3(t.res.food), wood: r3(t.res.wood), gold: r3(t.res.gold), stone: r3(t.res.stone) })),
      eventLog: eventLog.length,
      nextId: typeof nextId === 'number' ? nextId : null,
      hash: h.toString(16),
      policyHash: ph.toString(16)
    };
  }

  window.__drive = {
    init(opts) {
      const o = Object.assign({ mode: 'conquest', eras: 1, autoGod: false, maxTicks: 30000, config: {}, seed: null }, opts || {});
      if (!(o.eras >= 1)) throw new Error('__drive: eras phải >= 1');
      if (!(o.maxTicks >= 1)) throw new Error('__drive: maxTicks phải >= 1');
      D.opts = o; D.erasTarget = o.eras;
      D.inited = false; D.done = false; D.eras = []; D.fatal = null;
      D.probeErrN = 0; D.probeErrs = [];
      D.eraMs = 0; D.eraTicks = 0; D.totalMs = 0; D.totalTicks = 0;

      adoptBacklogProbe();
      D.configBefore = applyConfig(o.config);
      CONFIG.ERA.MAX_TICKS = o.maxTicks;
      const box = document.getElementById('tuneEraTicks');
      if (box) box.value = String(o.maxTicks);     // DOM nói cùng một điều với CONFIG

      // Tắt rAF TRƯỚC enterGame: enterGame tự gọi requestAnimationFrame(frame) ở lần
      // đầu (js/15-input-boot.js:620). Headless VẪN chạy rAF ở 60Hz, nên để nó sống
      // thì (1) renderWorld ăn CPU của chính lượt đo, và (2) khi một kỷ nguyên kết
      // thúc, frame() đếm ngược băng rôn rồi gọi beginNextEra SAU LƯNG bộ lái — kỷ
      // nguyên mới bắt đầu mà probe chưa kịp closeEra.
      window.requestAnimationFrame = function () { return 0; };

      if (o.seed !== null && o.seed !== undefined) window.__seed(o.seed);
      enterGame(o.mode);
      running = false;                 // bộ lái là kẻ đẩy duy nhất
      autoGod = !!o.autoGod;           // `let` ở js/12-loop-era.js:991, không nằm trên window
      const chk = document.getElementById('chkAutoGod');
      if (chk) chk.checked = autoGod;
      assertMaxTicks('init');
      callAll('newEra');
      D.inited = true;
      return { mode: gameMode, era, tick, autoGod, maxTicks: CONFIG.ERA.MAX_TICKS, seed: o.seed,
               probes: window.__probes.map(p => p.name || '?') };
    },

    step(budget) {
      if (!D.inited) throw new Error('__drive: gọi init() trước');
      if (D.done) return { tick, era, erasDone: D.eras.length, done: true, ms: 0, ticks: 0 };
      assertMaxTicks('đầu khúc');
      const n0 = Math.max(1, budget | 0);
      const t0 = performance.now();
      let tSeg = t0, n = 0;
      while (n < n0) {
        if (eraState !== 'playing') {
          // Không bao giờ nên tới đây: khúc trước đã chuyển kỷ nguyên. Nếu tới thì
          // một kẻ đẩy khác đã chen vào (rAF chưa tắt, hay ai đó bấm nút).
          throw new Error('__drive: eraState = ' + eraState + ' ở đầu vòng — có kẻ đẩy thứ hai');
        }
        try { simulationTick(); }
        catch (e) {
          D.fatal = { tick, era, msg: String((e && e.message) || e), stack: e && e.stack ? String(e.stack).slice(0, 2000) : null };
          throw e;
        }
        n++; D.eraTicks++; D.totalTicks++;
        if (tick % 100 === 0) callAll('probe');
        if (eraState === 'ended') {
          const now = performance.now();
          D.eraMs += now - tSeg; tSeg = now;
          callAll('closeEra');
          closeEraSummary();
          if (D.eras.length >= D.erasTarget) { D.done = true; break; }
          beginNextEra();
          running = false;
          assertMaxTicks('sau beginNextEra');
          callAll('newEra');
          tSeg = performance.now();    // thời gian probe/chuyển kỷ không tính vào ms/tick
        }
      }
      const t1 = performance.now();
      if (!D.done) D.eraMs += t1 - tSeg;
      const ms = t1 - t0;
      D.totalMs += ms;
      return { tick, era, erasDone: D.eras.length, done: D.done, ms: Math.round(ms), ticks: n };
    },

    report() {
      const probes = {};
      for (const p of window.__probes) {
        const name = p.name || '?';
        if (typeof p.report !== 'function') { probes[name] = null; continue; }
        try { probes[name] = p.report(); }
        catch (e) { probes[name] = { loiReport: String((e && e.message) || e) }; }
      }
      const o = D.opts || {};
      return {
        meta: { seed: o.seed === undefined ? null : o.seed, mode: o.mode, autoGod: !!o.autoGod,
                maxTicks: o.maxTicks, config: o.config || {}, configBefore: D.configBefore,
                erasTarget: D.erasTarget },
        status: { tick, era, eraState, done: D.done, fatal: D.fatal,
                  totalTicks: D.totalTicks, totalMs: Math.round(D.totalMs),
                  msPerTick: D.totalTicks ? +(D.totalMs / D.totalTicks).toFixed(4) : null },
        eras: D.eras.slice(),
        probes,
        probeErrors: { count: D.probeErrN, first: D.probeErrs.slice() }
      };
    },

    digest,
    adoptBacklogProbe,
    _raw: D
  };
})();
