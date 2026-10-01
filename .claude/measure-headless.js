// ============================================================
// BỘ ĐO KHÔNG CẦN rAF — dán cả tệp này vào console của civilization.html
// ============================================================
// TỆP NÀY DÙNG ĐỂ LÀM GÌ. __measure là công cụ CONSOLE: dán vào Browser pane rồi
// đẩy bằng javascript_tool. Nó được giữ lại để tái hiện số của Phase 3.44
// (docs/danh-gia-v3.44.md) bằng đúng bộ đo đã sinh ra chúng. Lượt đo MỚI nên dùng
// .claude/drive.js (__drive) qua bộ điều phối .claude/headless-run.js. headless-run
// không nạp tệp này: nó tiêm drive.js rồi gọi __drive.step() qua CDP.
//
// Hai bộ lái khác nhau ở năm chỗ, và chỗ nào cũng đổi được con số đo ra:
//   · Hạt giống. __measure không đặt hạt giống, nên hai lượt là hai mẫu ngẫu nhiên
//     khác nhau. __drive cài mulberry32 và đặt hạt giống ngay trước enterGame.
//   · rAF. __measure chỉ giữ running = false, còn rAF vẫn sống: pane hiện thì frame()
//     vẫn gọi renderWorld mỗi khung hình. __drive thay requestAnimationFrame bằng
//     một hàm rỗng trước enterGame.
//   · Trần kỷ nguyên. __measure dùng CONFIG.ERA.MAX_TICKS có sẵn trong trang và chỉ
//     CẢNH BÁO khi nó lệch. __drive tự đặt trần từ opts.maxTicks và NÉM ngay khi lệch.
//   · Probe. __measure có sẵn một probe định dạng 3.44 (vây kinh đô, cửa chặn Kỳ
//     quan, kinh đô sập) và không nhận probe ngoài. __drive không có probe riêng: nó
//     nhận probe qua window.__probes và đếm lỗi probe thay vì chết.
//   · autoGod và CONFIG. __measure giữ nguyên trạng thái trang (ô chkAutoGod).
//     __drive đặt autoGod tường minh, mặc định false, và nhận config theo đường dẫn chấm.
// measure-backlog.js (__B) chạy được dưới cả hai. Dưới __measure nó tự nhịp nhờ bọc
// simulationTick; dưới __drive nó được nhận làm probe và tắt tự nhịp.
//
// Vì sao cần một bộ đo không rAF: rAF không đáng tin khi Browser pane bị ẩn. Các
// phiên trước đo ra rAF đứng hẳn; phiên 3.45 lại đo ra rAF chạy 121 lần trong 2 giây
// ở một tab nền có visibilityState = 'hidden'. Vì vậy bộ đo tự gọi simulationTick()
// trong vòng lặp, giữ `running = false` để rAF không tick chồng lên, và tự sang kỷ
// nguyên mới khi eraState thành 'ended'.
//
// Giá phải trả, đo ở lần dùng đầu (Phase 3.44): đầu kỷ nguyên 0,47 ms/tick, cuối
// kỷ nguyên 3,05 ms/tick (735 đơn vị / 241 công trình). Tám kỷ nguyên / 155.055
// tick tốn chừng 10 phút đồng hồ thật.
//
// AI ĐẨY VÒNG LẶP — sự thật đã đo (docs/danh-gia-v3.44.md, mục 10).
// Bản 3.44 nối các khúc 4.000 tick bằng setTimeout. Khi Browser pane bị ẩn, trình
// duyệt ĐÓNG BĂNG chuỗi ấy sau vài phút: số khúc dừng ở 34 và tick đứng yên ở
// 18.310 qua hai lần kiểm cách nhau năm phút, trong khi `bg.on` vẫn là true và
// console không có lỗi nào. Một phép đo dừng im lặng trông y hệt một phép đo đang
// chạy, nên bốn kỷ nguyên sau của lượt ấy phải chạy lại bằng vòng lặp đồng bộ.
//
// Vì vậy từ 3.45, start() mặc định KHÔNG dựng chuỗi nền nào. Bên NGOÀI trang đẩy
// vòng lặp bằng step(), thường là lệnh javascript_tool gọi lặp lại. Mỗi lần step()
// chạy đồng bộ một khúc rồi trả về tiến độ, nên không có gì chạy ngầm để mà bị đóng
// băng. Lệnh javascript_tool phải xong dưới 25 giây: 4.000 tick cuối kỷ nguyên tốn
// chừng 12 giây ở 3,05 ms/tick, nên mặc định khúc là 4.000, và tham số maxMs cắt
// khúc sớm khi máy chậm hơn mức đã đo. Chuỗi setTimeout vẫn còn cho lúc pane đang
// HIỆN, nhưng chỉ bật khi gọi tường minh.
//
// DỪNG IM LẶNG — report() phải tự nói ra, ở CẢ HAI chế độ. Tuổi tính từ lúc khúc
// cuối chạy xong, hoặc từ start() nếu chưa có khúc nào, rồi so với staleSec (mặc
// định 20 giây):
//   · chuỗi nền đang bật mà quá ngưỡng → dongBang: true, trình duyệt đã đóng băng nó.
//   · không có chuỗi nền mà quá ngưỡng → choStep: true, không ai gọi step(). Đây là
//     lỗi của người quen bản 3.44, nơi start() tự chạy: gọi start() rồi chờ, và bản
//     sửa đợt 1 vẫn trả dangChay: true mãi trong khi tick đứng ở 0.
// Cả hai cờ đều kéo dangChay về false và đặt chuỗi canhBao ở khoá ĐẦU TIÊN của báo
// cáo. Ngưỡng đo khoảng NGHỈ giữa hai khúc chứ không đo độ dài một khúc. Khi Claude
// đẩy bằng javascript_tool, một lượt nghĩ dài hơn 20 giây cũng bật choStep; cờ khi
// đó vẫn nói đúng là lúc ấy không có gì chạy, và tắt ngay ở lần step() kế.
//
// TRẦN KỶ NGUYÊN. Ô tuneEraTicks ghi ngược vào CONFIG.ERA.MAX_TICKS
// (js/15-input-boot.js:741), và lượt đo backlog 2026-09-02 từng chạy 25 kỷ nguyên ở
// 2.500 tick trong khi ô vẫn hiện 30000 (memory project_browser_autofill_gotcha).
// Bộ đo không tự đặt trần. Nó lấy CONFIG lúc start() làm mốc rồi ghi lại ba chỗ:
//   · lúc start(): ô nhập nói khác CONFIG thì cảnh báo ngay trong kết quả start().
//   · đầu mỗi run(), một lần cho mỗi kỷ nguyên có tick chạy trong khúc ấy, và lúc
//     closeEra(): trần khác mốc thì ghi vào đúng kỷ nguyên đó.
//   · report() khi lượt đo CHƯA xong, kể cả sau stop(): trần hiện tại khác mốc thì
//     báo khúc kế sẽ lệch.
// step() trả canhBaoMaxTicks khi khúc VỪA CHẠY có trần khác mốc; gọi step() sau khi
// đã xong (ran: 0) thì không báo gì. kyNguyenTranKhac ghi chuỗi trần theo thứ tự có
// hiệu lực, giữ cả lần trả về giá trị cũ: [4000 → 5000 → 4000].
// Mô phỏng chỉ tiến bên trong run(), và run() đồng bộ nên không sự kiện input nào
// chen vào giữa được. Vì vậy các điểm chụp ấy thấy MỌI trần mà một tick từng chạy
// với, còn một lần đổi rồi đổi lại giữa hai khúc thì đúng là vô hại. Lượt đo xong
// rồi thì trần sống không còn ảnh hưởng gì, nên report() thôi so với nó.
//
// Đã thử trong Chrome headless qua .claude/cdp.js (2026-10-01), hạt giống đặt bằng
// __seed của drive.js cùng nextId = 1 ngay trước start():
//   · start() với staleSec 2 rồi không step: sau 3 giây report() trả choStep: true,
//     dangChay: false, tick 0. Sau một step(500) rồi nghỉ 3 giây cũng vậy.
//   · hạt giống 9, 4 kỷ nguyên, trần 4.000. Đổi trần sang 5.000 hai lần, giữa kỷ
//     nguyên 2 và giữa kỷ nguyên 3 (lần sau tràn sang 1.000 tick đầu kỷ nguyên 4),
//     mỗi lần đều trả về 4.000: báo đúng kỷ nguyên 2, 3, 4 và không báo kỷ nguyên 1.
//     Đổi trần thành 9.999 sau khi xong thì không có cảnh báo mới.
//   · hạt giống 7, 8.000 tick: thế giới trùng từng byte (băm b3b18d0e, 3 cặp chạy
//     xen kẽ) dù có hay không có các điểm chụp trần, nên chúng chỉ đọc.
// Đợt 3 (cùng ngày), hạt giống 9, mốc 1.500, 2 kỷ nguyên, bản đợt 2 và bản này chạy
// cùng kịch bản trên một Chrome:
//   · trần 1.500 → 2.000 → 1.500 qua ba khúc 400 tick của kỷ nguyên 1: bản này ghi
//     [1500 → 2000 → 1500], bản đợt 2 ghi [1500 → 2000]. Kỷ nguyên 2 ghi đúng [1500].
//   · stop() rồi đặt trần 1.800: report() báo "trần hiện tại 1800 khác mốc"; bản đợt 2
//     im lặng. Trả về 1.500 trước khúc kế thì câu ấy biến mất.
//   · xong rồi đặt trần 9.999 và gọi step(): không còn canhBaoMaxTicks (bản đợt 2 báo
//     "khúc này chạy với 9999" dù ran: 0). Khúc chốt chạy 600 tick ở trần 1.600 thì
//     cả hai bản đều báo, và báo đúng.
//   · thế giới lúc xong (tick 1.500, kỷ nguyên 2): khi rAF là hàm rỗng, 4/4 lượt ra
//     băm c14d8e7d. Khi rAF còn sống, 6/8 lượt ra c14d8e7d và 2/8 lượt ra e1b48c5e,
//     mỗi bản đợt một lần. Cả hai lượt lệch đều thuộc kịch bản có nghỉ stop()/report()
//     giữa các khúc. Bộ đo chỉ đọc, nên đây là một nguồn bất định của việc lái bằng
//     trang khi rAF còn sống, CHƯA tìm ra gốc. headless-run lái bằng __drive, vốn thay
//     rAF bằng hàm rỗng, nên không dính.
//
// Dùng:
//   __measure.start('conquest', 8)          // dựng ván, CHƯA chạy tick nào
//   __measure.step(4000)                    // → { tick, era, erasDone, done, ... }
//   ...gọi step() lặp lại tới khi done === true, rồi __measure.report()
//
//   __measure.start('conquest', 8, { bg: true })   // chuỗi nền, chỉ khi pane hiện
//   __measure.report()                      // dongBang: true nếu chuỗi đã đứng
//   __measure.stop()                        // tắt chuỗi nền; step() đẩy tiếp từ chỗ dừng
// ============================================================
window.__measure = (function () {
  // Dán lại tệp khi bản trước còn chuỗi nền thì hai chuỗi cùng gọi simulationTick
  // và ghi vào hai sổ khác nhau, mà không ai báo lỗi.
  if (window.__measure && typeof window.__measure.stop === 'function') {
    try { window.__measure.stop(); } catch (e) { /* bản cũ hỏng thì bỏ qua */ }
  }

  const STALE_SEC = 20;      // không khúc nào chạy trong ngần này giây = không ai đẩy
  const CHUNK = 4000;

  const M = {
    eras: [], cur: null,
    started: false, stopped: false, err: null,
    driver: null,            // 'step' | 'nen' — ai đang đẩy vòng lặp
    steps: 0, lastAt: null, startedAt: null, staleSec: STALE_SEC,
    maxTicksRef: null,       // CONFIG.ERA.MAX_TICKS lúc start(): mốc để so mọi kỷ nguyên
    canhBaoStart: null,      // ô tuneEraTicks nói khác CONFIG ngay lúc start()
    bg: { on: false, target: 0, chunks: 0, chunk: CHUNK, timer: null }
  };

  // Mọi kinh đô sập đều đi qua destroyBuilding — kể cả do quái vật, tức là kể cả
  // những cái KHÔNG tính vào townsRazed của bộ lạc nào.
  // Bản bọc tra window.__measure LÚC GỌI chứ không đóng gói M: bản 3.44 khoá bằng
  // cờ `__measure_hooked` và giữ M của lần dán đầu, nên dán lại tệp thì townDeaths
  // ghi vào một sổ chết. Cờ mới mang tên khác để trang từng dán bản cũ vẫn được
  // gắn bản bọc này (bản cũ còn đó nhưng chỉ ghi vào sổ chết của nó).
  if (!window.__measure_hook_v2) {
    window.__measure_hook_v2 = true;
    const _db = destroyBuilding;
    window.destroyBuilding = function (b) {
      const m = window.__measure && window.__measure._raw;
      if (b && b.type === 'town' && m && m.cur) m.cur.townDeaths++;
      return _db.apply(this, arguments);
    };
  }

  // Kỷ nguyên KHÔNG ghi trần lúc mở. Lúc mở mà ghi thì một khúc dừng đúng ở tick
  // chuyển kỷ nguyên sẽ gán trần của khúc ấy cho kỷ nguyên mới. Khi trần được trả
  // về mốc trước khúc kế, kỷ nguyên mới bị báo lệch dù chưa chạy tick nào với trần
  // sai. Ca đã thử: hạt giống 9, kỷ nguyên 2 hết ở 5.000 đúng cuối khúc, trả trần
  // về 4.000, và chỉ kỷ nguyên 2 bị ghi.
  function newEra() {
    M.cur = { era, townDeaths: 0, probeSamples: 0, probeSiege: 0, minTownHp: 1, wonderSeen: 0, block: {},
              tranThay: [] };
  }

  // Ghi chuỗi trần theo thứ tự có hiệu lực trong kỷ nguyên, để báo cáo nói được
  // "4000 → 5000 → 4000" chứ không chỉ "có đổi". Chỉ bỏ giá trị trùng phần tử CUỐI:
  // bản đợt 2 khử trùng trên cả mảng (includes), nên lần trả trần về 4.000 bị nuốt và
  // báo cáo đọc thành "kết thúc ở 5.000". Khử trùng với phần tử cuối vẫn đủ chặn bản
  // ghi lặp của closeEra(): nó chạy ngay sau tick cuối, trong cùng khúc đã ghi trần ấy.
  function noteCap(c) {
    if (!c) return;
    const v = CONFIG.ERA.MAX_TICKS;
    if (c.tranThay[c.tranThay.length - 1] !== v) c.tranThay.push(v);
  }

  // Lấy mẫu mỗi 100 tick. `wonderBlock()` là hàm CỦA GAME, không phải bản dựng
  // lại — hỏi nó thì không thể lệch khỏi luật thật.
  function probe() {
    const c = M.cur; if (!c) return;
    c.probeSamples++;
    let siege = 0;
    for (const b of buildings) {
      if (b.type !== 'town' || b.hp <= 0 || !b.done) continue;
      const frac = b.hp / b.maxHp;
      if (frac < c.minTownHp) c.minTownHp = frac;
      for (const u of units) {
        if (u.hp <= 0 || u.tribeId === b.tribeId || u.tribeId < 0) continue;
        if (!isMilitary(u.type) && u.type !== 'hero') continue;
        if (Math.hypot(u.x - b.x, u.y - b.y) < 15) { siege = 1; break; }
      }
      if (siege) break;
    }
    c.probeSiege += siege;
    if (buildings.some(b => b.type === 'wonder')) c.wonderSeen = 1;
    for (const t of tribes) {
      if (!t.alive) continue;
      const b = wonderBlock(t);
      const k = b === null ? '(mở)' : String(b);
      c.block[k] = (c.block[k] || 0) + 1;
    }
  }

  function closeEra() {
    const c = M.cur; if (!c) return;
    c.endTick = tick;
    c.reason = (eraHistory[0] && eraHistory[0].reason) ? eraHistory[0].reason.kind : '?';
    c.tribes = tribes.map(t => ({ n: t.name, razed: t.razed, towns: t.townsRazed, alive: t.alive, age: t.age }));
    c.totalTownsRazed = tribes.reduce((s, t) => s + t.townsRazed, 0);
    c.mandateTribes = tribes.filter(t => t.townsRazed >= CONFIG.WONDER.NEED_TOWNS).length;
    noteCap(c);
    c.maxTicks = CONFIG.ERA.MAX_TICKS;     // trần lúc kỷ nguyên đóng, tức trần đã kết thúc nó nếu hết giờ
    M.eras.push(c);
    M.cur = null;
  }

  // Mọi kỷ nguyên (đã đóng, và cả kỷ nguyên đang chạy) từng có tick chạy với trần
  // khác mốc lúc start().
  function capMismatches() {
    if (M.maxTicksRef === null) return [];
    const all = M.cur ? M.eras.concat([M.cur]) : M.eras;
    return all.filter(c => c.tranThay.some(v => v !== M.maxTicksRef))
      .map(c => ({ e: c.era, tran: c.tranThay.slice(), dangChay: c === M.cur }));
  }

  const isDone = () => M.started && M.eras.length >= M.bg.target;

  // Đóng kỷ nguyên vừa hết rồi mở kỷ nguyên kế. Trả true khi đã đủ số kỷ nguyên
  // cần đo, và khi đó thế giới phải đứng yên ở kỷ nguyên cuối.
  // Không gọi beginNextEra thôi thì CHƯA đủ: endEra đặt eraBannerFrames = 260 và
  // frame() đếm lùi về 0 rồi tự gọi beginNextEra. Đo trong tab nền của Browser pane
  // (3.45): visibilityState = 'hidden' mà rAF vẫn chạy 121 lần trong 2 giây, và 5
  // giây sau khi lượt đo xong, ván đã sang kỷ nguyên 4 và tự chạy tiếp ở 12 tick/s.
  // Thứ tự simulationTick → probe → closeEra → beginNextEra là khuôn mà
  // .claude/measure-backlog.js dựa vào, nên không được đảo.
  function rollEra() {
    closeEra();
    if (M.eras.length >= M.bg.target) { eraBannerFrames = 0; return true; }
    beginNextEra();
    running = false;      // beginNextEra bật lại running; rAF không được tick chồng lên vòng lặp này
    newEra();
    return false;
  }

  function run(budget, maxMs) {
    // Pane hiện lại giữa hai lần step() thì rAF sẽ tick nếu running còn true.
    running = false;
    const t0 = performance.now();
    let n = 0, noted = null;
    if (eraState === 'ended' && rollEra()) { M.lastAt = Date.now(); return 0; }
    while (n < budget) {
      // Trần không đổi được giữa chừng một run() đồng bộ, nên chỉ cần ghi nó một lần
      // cho mỗi kỷ nguyên có tick chạy trong khúc này: ở tick đầu, và ở tick đầu sau
      // mỗi lần sang kỷ nguyên. Một phép so con trỏ mỗi tick là toàn bộ giá phải trả.
      if (M.cur !== noted) { noteCap(M.cur); noted = M.cur; }
      simulationTick(); n++;
      if (tick % 100 === 0) probe();
      if (eraState === 'ended' && rollEra()) break;
      if (maxMs && n % 100 === 0 && performance.now() - t0 > maxMs) break;
    }
    M.lastAt = Date.now();
    return n;
  }

  function stopBg() {
    M.bg.on = false;
    if (M.bg.timer !== null) { clearTimeout(M.bg.timer); M.bg.timer = null; }
  }

  // Một khúc của chuỗi nền. Lỗi trong khúc phải TẮT chuỗi và ghi lại: nếu để nó
  // ném ra khỏi setTimeout thì chuỗi chết mà bg.on vẫn true — đúng kiểu dừng im
  // lặng mà bản sửa này sinh ra để chặn.
  function bgChunk() {
    const B = M.bg;
    B.timer = null;
    if (!B.on) return;
    try { run(B.chunk); }
    catch (e) { M.err = errText(e); B.on = false; return; }
    B.chunks++;
    if (isDone()) { B.on = false; return; }
    B.timer = setTimeout(bgChunk, 0);
  }

  function errText(e) {
    return String((e && e.stack) || e).split('\n').slice(0, 3).join(' | ');
  }

  // Bên đẩy bằng step() đọc kết quả của step() chứ hiếm khi đọc report() giữa
  // chừng, nên trần lệch phải hiện ngay ở đây, trên đầu đối tượng.
  // Câu cảnh báo khẳng định "khúc này chạy với trần X", nên chỉ được in khi khúc có
  // chạy tick (ran > 0). Bản đợt 2 in cả khi step() được gọi SAU lúc xong (ran: 0),
  // tức báo một khúc chưa từng chạy. Khi chưa xong thì run() luôn chạy ít nhất một
  // tick, nên điều kiện này trùng với !isDone(). Hai điều kiện chỉ khác nhau ở khúc
  // CHỐT lượt đo: khúc ấy có chạy với trần đó thật, nên vẫn được báo.
  function progress(extra) {
    const p = {};
    if (extra && extra.ran > 0 && M.maxTicksRef !== null && CONFIG.ERA.MAX_TICKS !== M.maxTicksRef) {
      p.canhBaoMaxTicks = `khúc này chạy với CONFIG.ERA.MAX_TICKS = ${CONFIG.ERA.MAX_TICKS}, mốc lúc start() là ${M.maxTicksRef}`;
    }
    return Object.assign(p, { tick, era, erasDone: M.eras.length, target: M.bg.target, done: isDone() }, extra);
  }

  return {
    // opts: { bg: true } bật chuỗi setTimeout; { chunk } chỉnh khúc nền; { staleSec }
    // chỉnh ngưỡng "không ai đẩy" cho CẢ HAI chế độ.
    start(mode, eras, opts) {
      opts = opts || {};
      stopBg();
      enterGame(mode || 'conquest');
      running = false;
      M.eras = []; M.err = null; M.started = true; M.stopped = false;
      M.steps = 0; M.lastAt = null; M.startedAt = Date.now();
      M.staleSec = opts.staleSec > 0 ? opts.staleSec : STALE_SEC;
      M.maxTicksRef = CONFIG.ERA.MAX_TICKS;
      // Bẫy autofill xảy ra TRƯỚC start() thì mọi kỷ nguyên đều lệch cùng một kiểu,
      // nên so với mốc không bao giờ thấy. Chỗ duy nhất còn lộ ra là ô nhập: lượt
      // 2026-09-02 có ô hiện 30000 trong khi CONFIG là 2.500.
      M.canhBaoStart = null;
      const box = document.getElementById('tuneEraTicks');
      if (box && box.value !== '' && Number(box.value) !== CONFIG.ERA.MAX_TICKS) {
        M.canhBaoStart = `lúc start() ô tuneEraTicks hiện ${box.value} nhưng CONFIG.ERA.MAX_TICKS = ` +
          `${CONFIG.ERA.MAX_TICKS}; lượt đo chạy theo CONFIG`;
      }
      M.bg = { on: false, target: eras || 8, chunks: 0, chunk: opts.chunk || CHUNK, timer: null };
      M.driver = opts.bg ? 'nen' : 'step';
      newEra();
      if (opts.bg) {
        M.bg.on = true;
        M.bg.timer = setTimeout(bgChunk, 0);
      }
      const r = {};
      if (M.canhBaoStart) r.canhBaoMaxTicks = M.canhBaoStart;
      return Object.assign(r, { started: true, mode: gameMode, target: M.bg.target, bg: M.bg.on,
                                maxTicks: M.maxTicksRef, staleSec: M.staleSec });
    },

    // Chạy ĐỒNG BỘ tối đa `budget` tick (mặc định 4.000) rồi trả về. `maxMs` cắt
    // khúc sớm, kiểm mỗi 100 tick, để một lệnh gọi từ ngoài không vượt hạn của nó.
    step(budget, maxMs) {
      if (!M.started) throw new Error('__measure.step: chưa có lượt đo — gọi __measure.start(mode, eras) trước');
      if (M.bg.on) throw new Error('__measure.step: chuỗi nền đang bật, hai bên cùng đẩy sẽ chồng nhau — gọi __measure.stop() trước');
      // Dữ liệu sau một lỗi giữa chừng tick không đáng tin, nên không chạy tiếp lên nó.
      if (M.err) throw new Error('__measure.step: lượt đo đã hỏng (' + M.err + ') — gọi start() lại');
      if (isDone()) return progress({ ran: 0, ms: 0 });
      M.stopped = false;
      M.driver = 'step';
      const t0 = performance.now();
      let ran;
      try { ran = run(budget > 0 ? budget : CHUNK, maxMs); }
      catch (e) { M.err = errText(e); throw e; }
      M.steps++;
      return progress({ ran, ms: Math.round(performance.now() - t0) });
    },

    stop() {
      const wasBg = M.bg.on;
      stopBg();
      if (M.started && !isDone()) M.stopped = true;
      return { stopped: true, wasBg, erasDone: M.eras.length, tick };
    },

    report() {
      const E = M.eras;
      const ticks = E.reduce((s, e) => s + e.endTick, 0);
      const razed = E.reduce((s, e) => s + e.totalTownsRazed, 0);
      const agg = {}; let tot = 0;
      for (const e of E) for (const k in e.block) { agg[k] = (agg[k] || 0) + e.block[k]; tot += e.block[k]; }

      const B = M.bg;
      const done = isDone();
      const last = M.lastAt || M.startedAt;
      const age = last ? (Date.now() - last) / 1000 : null;
      const live = M.started && !done && !M.stopped && !M.err;
      const stale = live && age !== null && age > M.staleSec;
      const frozen = stale && B.on;
      // Không có chuỗi nền thì step() là lối duy nhất để tick nhích, bất kể ai đã
      // đẩy trước đó: sau stop() một chuỗi nền, driver vẫn ghi 'nen' tới lần step() đầu.
      const waiting = stale && !B.on;
      const soKhuc = B.chunks + M.steps;

      // canhBao luôn là khoá ĐẦU TIÊN, để in ra là thấy ngay, không lẫn vào giữa
      // một báo cáo trông bình thường.
      const r = {};
      if (frozen) {
        r.canhBao = `ĐÓNG BĂNG: chuỗi nền không chạy khúc nào trong ${Math.round(age)} giây ` +
          `(ngưỡng ${M.staleSec}), tick đứng ở ${tick}, kỷ nguyên ${era}. Số dưới đây chỉ là phần ĐÃ chạy. ` +
          `Đẩy tiếp: __measure.stop() rồi gọi __measure.step() lặp lại.`;
        r.dongBangGiay = Math.round(age);
      } else if (waiting) {
        r.canhBao = `chưa ai gọi step() trong ${Math.round(age)} giây — start() không tự chạy. ` +
          (soKhuc ? `Khúc cuối đã xong, tick đứng ở ${tick}, kỷ nguyên ${era}, sau ${soKhuc} khúc. `
                  : `Chưa chạy khúc nào kể từ start(), tick vẫn ở ${tick}. `) +
          `Ngưỡng ${M.staleSec} giây. Đẩy tiếp: gọi __measure.step() lặp lại tới khi done === true.`;
        r.choStepGiay = Math.round(age);
      }
      if (M.err) r.loi = M.err;

      const lech = capMismatches();
      const capMsgs = [];
      if (M.canhBaoStart) capMsgs.push(M.canhBaoStart);
      if (lech.length) {
        capMsgs.push(`kỷ nguyên chạy với trần khác mốc ${M.maxTicksRef}: ` +
          lech.map(x => `${x.e}${x.dangChay ? ' (đang chạy)' : ''} [${x.tran.join(' → ')}]`).join(', '));
      }
      // Không dùng `live`: sau stop() thì live là false, nhưng step() vẫn đẩy tiếp được
      // từ chỗ dừng, nên trần đã đổi vẫn là trần của khúc kế.
      if (M.started && !done && !M.err && CONFIG.ERA.MAX_TICKS !== M.maxTicksRef) {
        capMsgs.push(`trần hiện tại ${CONFIG.ERA.MAX_TICKS} khác mốc ${M.maxTicksRef}, khúc kế sẽ chạy với trần này`);
      }
      if (capMsgs.length) r.canhBaoMaxTicks = capMsgs.join('; ');

      return Object.assign(r, {
        dangChay: live && !stale,
        dongBang: frozen,
        choStep: waiting,
        daDung: M.stopped,
        xong: done,
        nguoiDay: M.driver,
        tickHienTai: tick, kyNguyenHienTai: era, mucTieu: B.target,
        maxTicks: M.maxTicksRef,               // mốc lúc start(), không phải giá trị sống
        kyNguyenTranKhac: lech,
        soKhuc,
        khucCuoiLuc: M.lastAt ? new Date(M.lastAt).toISOString() : null,
        giayTuKhucCuoi: age === null ? null : +age.toFixed(1),   // chưa có khúc nào thì tính từ start()
        trangAn: document.visibilityState === 'hidden',
        // ---- định dạng 3.44, giữ nguyên để so với docs/danh-gia-v3.44.md ----
        eras: E.length, ticks, townsRazed: razed,
        per10k: +(10000 * razed / Math.max(1, ticks)).toFixed(2),
        erasCoRaze: E.filter(e => e.totalTownsRazed > 0).length,
        erasThangBangKyQuan: E.filter(e => e.reason === 'wonder').length,
        tungKyNguyen: E.map(e => ({ e: e.era, end: e.endTick, reason: e.reason, towns: e.totalTownsRazed, wonder: e.wonderSeen })),
        chanCuaKyQuan: Object.entries(agg).sort((a, b) => b[1] - a[1])
          .map(([k, v]) => ({ ly_do: k, pct: +(100 * v / tot).toFixed(1) }))
      });
    },
    _raw: M
  };
})();
