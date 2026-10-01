// ============================================================
// __B — BỘ ĐO BACKLOG (3 câu hỏi trong MỘT lượt chạy)
// ============================================================
// Dán cả tệp vào console của civilization.html. CHỈ ĐỌC mã nguồn: không sửa một
// dòng nào trong js/, css/, *.html.
//
//   K — số hạng KHO trong tribeScore có đổi được ai thắng / ai truyền gen không?
//   C — trong kỷ nguyên HẾT GIỜ, cửa nào đang chặn (Kỳ quan · lên đời)?
//   B — "thế bí ba bên" có thật không, và anh hùng có cơ hội gặp nhau không?
//
// KHUÔN: đúng hai hàm mà .claude/measure-headless.js gọi —
//   __B.probe()     mỗi 100 tick, TRƯỚC khi kiểm eraState
//   __B.closeEra()  ngay khi eraState === 'ended', TRƯỚC beginNextEra()
//   __B.report()    đọc kết quả bất cứ lúc nào
// KHÔNG tự dựng vòng lặp setTimeout: pane ẩn là chuỗi đó đóng băng. Vòng lặp
// NGOÀI (measure-headless.run) lái, tệp này chỉ nhận lời gọi.
//
// Ngoại lệ duy nhất so với "chỉ đọc": năm hàm toàn cục bị BỌC (simulationTick,
// destroyBuilding, pickWaveTarget, worldBossTarget, autoGodTick). Đây không phải
// vòng lặp — chúng chỉ đọc rồi gọi tiếp bản gốc, và đúng kỹ thuật mà
// measure-headless.js đã dùng với destroyBuilding. Mọi bản bọc tra
// `window.__B` LÚC GỌI chứ không đóng gói closure, nên dán lại tệp lần thứ hai
// vẫn ăn (bản cũ khoá bằng cờ `__hooked` sẽ ghi vào một M chết và báo cáo rỗng
// mà không ném lỗi nào).
// ============================================================
window.__B = (function () {

  // ---------- sổ ----------
  const M = {
    ver: 'B1', eras: [], cur: null, lastProbe: -1, auto: true,
    errN: 0, errs: [], driftTong: 0, selfFail: 0, mismatch: 0, nanScore: 0,
    // đếm TẠI CHỖ GỌI THẬT (không phải bóng mỗi 100 tick)
    live: { wave: { n: 0, flip: 0, noScore: 0 }, boss: { n: 0, flip: 0 },
            plague: { n: 0, flip: 0 }, weak: { n: 0, flip: 0 } },
    startedMode: null, startedAutoGod: null
  };
  window.__B_M = M;

  // Một lỗi lẻ KHÔNG được giết lượt đo 40 phút.
  function S(fn, dflt) {
    try { return fn(); } catch (e) {
      M.errN++;
      if (M.errs.length < 20) M.errs.push(String((e && e.message) || e));
      return dflt;
    }
  }
  const bump = (o, k, n) => { o[k] = (o[k] || 0) + (n === undefined ? 1 : n); };
  const num = (x) => (typeof x === 'number' && isFinite(x)) ? x : 0;   // NaN im lặng đã cắn 2 lần
  const pc = (n, d) => d > 0 ? +(100 * n / d).toFixed(1) : null;
  function med(a) {
    if (!a || !a.length) return null;
    const s = a.slice().filter(x => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y);
    if (!s.length) return null;
    const h = s.length >> 1;
    return +(s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2).toFixed(3);
  }

  // ---------- điểm: KHÔNG chép công thức, gọi chính hàm của game ----------
  // tribeScore() tự gọi computeTribeStats khi t.stats rỗng — mà hàm đó GHI vào
  // tribe.stats và tribe.peakPop. Nên mọi lối vào đều chặn trước bằng t.stats.
  const hasStats = (t) => !!(t && t.stats);
  // NaN IM LẶNG đã nuốt trọn cơ chế hai lần trong dự án này (territory NaN bug,
  // Phase 3.17). Một điểm NaN phải được ĐẾM RIÊNG, không được lặng lẽ hoá 0 rồi
  // đi báo động nhầm ở chỉ số drift.
  const fin = (x) => (typeof x === 'number' && isFinite(x)) ? x : (M.nanScore++, null);
  const khoPts = (t) => {
    if (!t || !t.res) return 0;
    return (num(t.res.food) + num(t.res.wood) + num(t.res.gold) + num(t.res.stone)) / 40;
  };

  function scoreFull(t) {
    if (!t) return 0;
    if (!t.alive) return 0;                 // js/12:300 — chết là 0, không cần gọi
    if (!hasStats(t)) return null;
    return S(() => fin(tribeScore(t)), null);
  }
  // Điểm PHẢN THỰC = chính tribeScore() với kho tạm bằng 0. Chép lại 9 hệ số là
  // dựng nguồn sự thật thứ hai, và nó lệch âm thầm ngay lần ai sửa một hệ số.
  function scoreNo(t) {
    if (!t) return 0;
    if (!t.alive) return 0;
    if (!hasStats(t)) return null;
    return S(() => {
      const r = t.res, s = { food: r.food, wood: r.wood, gold: r.gold, stone: r.stone };
      try { r.food = 0; r.wood = 0; r.gold = 0; r.stone = 0; return fin(tribeScore(t)); }
      finally { r.food = s.food; r.wood = s.wood; r.gold = s.gold; r.stone = s.stone; }
    }, null);
  }
  const defFull = (t) => (t.alive ? tick : num(t.diedAtTick)) * 100000 + num(scoreFull(t));
  const defNo   = (t) => (t.alive ? tick : num(t.diedAtTick)) * 100000 + num(scoreNo(t));
  // Array.sort của V8 ổn định -> hoà thì giữ thứ tự tribes[], y như game.
  const ord = (f, arr) => arr.slice().sort((a, b) => num(f(b)) - num(f(a)));
  const isDefend = () => gameMode === 'defend';
  const winOf = (ranked) => (!isDefend() && wonderWinnerTribe >= 0 && tribes[wonderWinnerTribe])
                            ? tribes[wonderWinnerTribe] : ranked[0];              // js/12:392 & :453
  const runOf = (ranked, w) => ranked.find(t => t !== w) || w;                     // js/12:454

  // ============================================================
  // BỌC HÀM — đếm ở CHỖ GỌI THẬT
  // ============================================================
  // Vì sao không đo bóng mỗi 100 tick: ở chinh phạt, pickWaveTarget và
  // worldBossTarget KHÔNG được gọi lần nào (sóng quái nằm sau cổng defend ở
  // js/12:47-50; Thiên Ma chỉ sinh qua nút bấm), còn autoGodTick thoát ở dòng
  // đầu vì `let autoGod = false`. Một tỉ lệ bóng 15,2% sẽ được đọc thành "kho
  // dồn sóng quái sang bộ lạc khác" trong khi số đợt sóng thật là 0.
  function hookOnce(name, mk) {
    const flag = '__B_hook_' + name;
    if (window[flag]) return;
    if (typeof window[name] !== 'function') return;
    window[flag] = true;
    const orig = window[name];
    window['__B_orig_' + name] = orig;
    window[name] = mk(orig);
  }

  hookOnce('simulationTick', (orig) => function () {
    const r = orig.apply(this, arguments);
    const B = window.__B;                       // tra LÚC GỌI -> dán lại tệp là ăn
    if (B && B._tickWork) { try { B._tickWork(); } catch (e) { } }
    return r;
  });

  hookOnce('destroyBuilding', (orig) => function (b) {
    const m = window.__B_M;
    try { if (b && b.type === 'town' && m && m.cur) m.cur.townDeaths++; } catch (e) { }
    return orig.apply(this, arguments);
  });

  hookOnce('pickWaveTarget', (orig) => function () {
    const real = orig.apply(this, arguments);
    const m = window.__B_M;
    if (m) S(() => {
      // sao y ĐÚNG bộ lọc js/10-monsters.js:869
      const pool = tribes.filter(t => t.alive && hasStats(t) &&
        buildings.some(b => b.tribeId === t.id && b.done && b.hp > 0));
      if (!pool.length) { m.live.wave.noScore++; return; }
      m.live.wave.n++;
      const shadow = ord(scoreNo, pool)[0];
      if (shadow && shadow.id !== real) m.live.wave.flip++;
    }, null);
    return real;
  });

  hookOnce('worldBossTarget', (orig) => function () {
    const real = orig.apply(this, arguments);
    const m = window.__B_M;
    if (m) S(() => {
      let best = null;                          // `>` chặt, quét theo thứ tự — y như js/12:817
      for (const t of tribes) {
        if (!t.alive || !hasStats(t)) continue;
        if (!best || num(scoreNo(t)) > num(scoreNo(best))) best = t;
      }
      if (!best) return;
      m.live.boss.n++;
      if (best !== real) m.live.boss.flip++;
    }, null);
    return real;
  });

  hookOnce('autoGodTick', (orig) => function () {
    const m = window.__B_M;
    if (m) S(() => {
      // Sao y ĐỦ mọi cổng sớm của js/12:996-1018, không chỉ tỉ số 2,2:
      if (!autoGod || eraState !== 'playing') return;
      const cauNguyen = faith >= CONFIG.WORSHIP.BLESS_COST &&
                        tribes.some(t => t.alive && t.prayer);
      if (cauNguyen) return;                                        // Nấc 1 return
      if (faith < autoGodThreshold || tick - lastAutoGodTick < AUTO_GOD_COOLDOWN) return;
      const alive = tribes.filter(t => t.alive && hasStats(t));
      if (alive.length < 2) return;
      const a = ord(scoreFull, alive), b = ord(scoreNo, alive);
      m.live.plague.n++;
      if ((num(scoreFull(a[0])) > num(scoreFull(a[1])) * 2.2) !==
          (num(scoreNo(b[0]))   > num(scoreNo(b[1]))   * 2.2)) m.live.plague.flip++;
      m.live.weak.n++;                                              // ai được Mưa Lành / Ban Phước
      if (a[a.length - 1] !== b[b.length - 1]) m.live.weak.flip++;
    }, null);
    return orig.apply(this, arguments);
  });

  // ============================================================
  // BUCKET KỶ NGUYÊN
  // ============================================================
  function newEra() {
    M.lastProbe = -1;
    M.cur = {
      // KHÔNG chụp `era` ở đây: era++ nằm trong beginNextEra (js/12:489), chạy SAU
      // closeEra. Chụp bây giờ thì nhãn lệch 1 từ kỷ nguyên thứ hai trở đi
      // (đo bản cũ: [1,1,2,3] trong khi __measure ra [1,2,3,4]).
      startTick: num(tick), townDeaths: 0,
      samples: 0, late: 0, skip: 0, noStats: 0, snapMiss: 0,
      // --- K ---
      shareSum: 0, shareN: 0,
      // --- C ---
      rung: {}, coarse: {}, coarseAlive: {}, aliveVotes: 0,
      board: {}, age: {}, ageAt: {}, bindRes: {}, shortRatio: {},
      // --- B ---
      bucket: {}, bucketLate: {}, warByBucket: {}, eligHist: {}, aliveHist: {},
      deadlock: 0, deadlockLate: 0, strict: 0, strictLate: 0, ratioHist: {},
      warFlagSum: 0, aggSum: 0, aggN: 0,
      duel: 0, duelLoose: 0, pairTicks: 0, duelLog: [], st: {}, snap: {}
    };
    return M.cur;
  }
  const cur = () => M.cur || newEra();

  // ============================================================
  // C — THANG LÊN ĐỜI (chạy SONG SONG ageBlock, vì ageBlock cố ý bỏ tài nguyên)
  // ============================================================
  const AGE_W      = () => CONFIG.AGE.UNLOCK_BUILD.wonder;
  const NEED_TOWNS = () => CONFIG.WONDER.NEED_TOWNS;
  const MIN_ARMY   = () => CONFIG.WAR_MIN_ARMY;

  function ownCount(t, type) {   // = s.bcount[type]: mọi công trình hp>0, KỂ CẢ móng
    let n = 0;
    for (const b of buildings) if (b.tribeId === t.id && b.type === type && b.hp > 0) n++;
    return n;
  }
  function towersDone(t) {       // = s.towersDone: chỉ cái ĐÃ XÂY XONG, đúng cổng lên đời
    let n = 0;
    for (const b of buildings) if (b.tribeId === t.id && b.type === 'tower' && b.hp > 0 && b.done) n++;
    return n;
  }
  // TỈ LỆ res/need, KHÔNG BAO GIỜ hiệu số: bộ lạc to gấp bốn sẽ nuốt mọi số tuyệt đối.
  function shortfall(t, cost, mult) {
    const out = [];
    for (const k in cost) {
      const need = num(cost[k]) * (mult || 1);
      if (need <= 0) continue;
      if (num(t.res[k]) < need) out.push({ k, r: +(num(t.res[k]) / need).toFixed(3) });
    }
    out.sort((a, b) => a.r - b.r);
    return out;
  }
  function noteRes(c, tag, list) {
    if (!list.length) return;
    const k = tag + ':' + list[0].k;                 // thứ KHAN NHẤT là thứ ràng buộc
    bump(c.bindRes, k);
    (c.shortRatio[k] = c.shortRatio[k] || []).push(list[0].r);
  }

  function ageRung(t, c) {
    const cost = CONFIG.AGE.COST[t.age + 1];
    if (!cost) return 'A9_bac_cuoi';
    const ab = ageBlock(t);
    if (ab === AGE_MAXED) return 'A9_bac_cuoi';      // so bằng DANH TÍNH, không bằng chuỗi đã dịch
    if (ab !== null) {
      // Câu THẬT ở js/11:997 là:
      //   if (s.bcount.tower < towerWant(tribe) && s.bcount.barracks > 0)
      // Thiếu vế doanh trại thì một bộ lạc bị san trại (chuyện thường ở đúng nhóm
      // ván hết giờ) bị xếp nhầm vào "đang xây", trong khi nó KHOÁ CỨNG khỏi đường
      // lên đời. Và phải so bằng bcount (kể cả móng), không phải tháp `done`.
      const haveT = ownCount(t, 'tower'), doneT = towersDone(t);
      if (ownCount(t, 'barracks') === 0) return 'A0_khong_co_trai_linh';
      // Bậc này gần như KHÔNG THỂ xảy ra và đó chính là con số đáng đo: towerWant
      // có sàn NEED_TOWERS[age+1] + 1 (js/11:404), nên hễ cổng còn đóng thì gen
      // LUÔN muốn thêm tháp. Giữ nó để cái 0 hiện ra thành phép đo, chứ không nấp
      // trong một giả định — và ĐỪNG đọc A3 = "gen không muốn xây".
      if (haveT >= S(() => towerWant(t), 0)) return 'A3_du_mong_khong_dat_them';
      const tc = S(() => buildCost(t, 'tower'), null);
      if (tc && !canAfford(t, tc)) { noteRes(c, 'thap', shortfall(t, tc, 1)); return 'A1_thap_thieu_tai_nguyen'; }
      if (freeBuilders(t) === 0) return 'A2_thap_khong_co_tho';
      if (haveT > doneT) return 'A4_thap_dang_xay';
      // Đủ tiền, đủ thợ, còn muốn thêm, mà KHÔNG có móng nào -> towerAnchor /
      // findBuildSpot đã trượt. Suy ra BẰNG PHÉP TRỪ; không gọi findBuildSpot vì
      // nó tiêu Math.random() (js/11:196) và sẽ làm lệch chính ván đang đo.
      return 'A4x_thap_khong_co_cho_dat';
    }
    // Tự kiểm: shortfall (bản dựng lại) phải khớp canAfford (hàm thật).
    const raw = shortfall(t, cost, 1);
    if ((raw.length === 0) !== !!S(() => canAfford(t, cost), raw.length === 0)) { c.selfFail = (c.selfFail || 0) + 1; M.selfFail++; }
    if (raw.length) { noteRes(c, 'doi', raw); return 'A5_thieu_gia_goc'; }        // tường CỨNG (js/11:1135)
    const cus = shortfall(t, cost, 1 + (1 - num(t.policy.ageRush)) * 1.2);
    if (cus.length) { noteRes(c, 'doi_dem', cus); return 'A6_du_gia_thieu_dem_gen'; }  // LỰA CHỌN của gen
    return 'A7_du_het_sap_len';
  }

  // ============================================================
  // C — THANG KỲ QUAN: mỗi mẫu bỏ ĐÚNG MỘT phiếu vào bậc CHẶN ĐẦU TIÊN
  // ============================================================
  function wonderRung(t, c) {
    if (!t.alive) return 'W0_da_bi_diet';            // giữ trong mẫu số BỐI CẢNH (lỗi 3.27)
    const wb = S(() => wonderBlock(t), null);
    // TỰ KIỂM HAI CHIỀU, tính TRƯỚC mọi return. Đặt sau ba return thì nó chỉ còn
    // có thể khác 0 ở chế độ thủ thành, tức là một hằng số 0 do cấu trúc.
    const open = t.age >= AGE_W() && num(t.townsRazed) >= NEED_TOWNS()
      && !buildings.some(b => b.type === 'wonder' && b.hp > 0 && b.tribeId !== t.id)
      && !isDefend();
    if (open !== (wb === null)) { c.mismatch = (c.mismatch || 0) + 1; M.mismatch++; }
    if (isDefend()) return 'W_thu_thanh';
    if (t.age < AGE_W()) { bump(c.ageAt, t.age); return 'W1_chua_toi_thien_trieu'; }
    if (num(t.townsRazed) < NEED_TOWNS()) return 'W2_chua_ha_du_kinh_do';
    if (buildings.some(b => b.type === 'wonder' && b.hp > 0 && b.tribeId !== t.id)) return 'W3_dich_dang_giu_ky_quan';
    if (ownCount(t, 'wonder') > 0) {
      const b = buildings.find(x => x.tribeId === t.id && x.type === 'wonder' && x.hp > 0);
      return (b && b.done) ? 'W8_dang_giu_dong_ho' : 'W7_dang_xay';
    }
    // Từ đây wonderBlock() đã mở. BA cửa còn lại nằm NGOÀI nó, ở js/11:1362.
    const s = t.stats;
    if (!s) return 'W_chua_co_stats';
    if (num(s.soldiers) < MIN_ARMY()) return 'W4_khong_du_quan';   // đọc ĐÚNG trường js/11:1366 đọc
    const cost = CONFIG.BUILD.wonder.cost;
    const raw = shortfall(t, cost, 1);
    if ((raw.length === 0) !== !!S(() => canAfford(t, cost), raw.length === 0)) { c.selfFail = (c.selfFail || 0) + 1; M.selfFail++; }
    if (raw.length) { noteRes(c, 'kq', raw); return 'W5_thieu_gia_goc'; }
    const cus = shortfall(t, cost, 1 + (1 - num(t.policy.wonderDrive)) * 0.8);
    if (cus.length) { noteRes(c, 'kq_dem', cus); return 'W6_du_gia_thieu_dem_gen'; }
    if (freeBuilders(t) === 0) return 'W9a_khong_co_tho';
    return 'W9b_khong_co_cho_dat';
  }

  const ORDER = ['W0_da_bi_diet', 'W1_chua_toi_thien_trieu', 'W2_chua_ha_du_kinh_do',
    'W3_dich_dang_giu_ky_quan', 'W4_khong_du_quan', 'W5_thieu_gia_goc',
    'W6_du_gia_thieu_dem_gen', 'W9a_khong_co_tho', 'W9b_khong_co_cho_dat',
    'W7_dang_xay', 'W8_dang_giu_dong_ho'];
  const COARSE = {
    W0_da_bi_diet: 'C0_da_bi_diet', W1_chua_toi_thien_trieu: 'C1_cua_len_doi',
    W2_chua_ha_du_kinh_do: 'C2_cua_thien_menh', W3_dich_dang_giu_ky_quan: 'C3_dich_giu',
    W4_khong_du_quan: 'C4_da_mo_chua_khoi_cong', W5_thieu_gia_goc: 'C4_da_mo_chua_khoi_cong',
    W6_du_gia_thieu_dem_gen: 'C4_da_mo_chua_khoi_cong', W9a_khong_co_tho: 'C4_da_mo_chua_khoi_cong',
    W9b_khong_co_cho_dat: 'C4_da_mo_chua_khoi_cong',
    W7_dang_xay: 'C5_dang_chay_dua', W8_dang_giu_dong_ho: 'C5_dang_chay_dua',
    W_thu_thanh: 'C7_thu_thanh', W_chua_co_stats: 'C8_chua_co_stats'
  };
  const HARD_CHAT  = ['A0_khong_co_trai_linh', 'A1_thap_thieu_tai_nguyen', 'A2_thap_khong_co_tho', 'A5_thieu_gia_goc'];
  const HARD_RONG  = HARD_CHAT.concat(['A4x_thap_khong_co_cho_dat']);

  // ============================================================
  // B — NGƯỠNG KHAI CHIẾN (sao y js/11:1686-1731, cả chuỗi else-if)
  // ============================================================
  const requiredOf = (t) => 1.8 - num(t.policy.aggression) * 1.3;   // js/11:1712
  const powOf = (c, t) => (c.snap[t.id] ? c.snap[t.id].power : (t.stats ? num(t.stats.power) : null));
  const sldOf = (c, t) => (c.snap[t.id] ? c.snap[t.id].soldiers : (t.stats ? num(t.stats.soldiers) : null));
  function strengthOf(c, a, d) {                                     // TỈ LỆ, js/11:1716
    const pa = powOf(c, a), pd = powOf(c, d);
    if (pa === null || pd === null) return null;
    return (pa + 1) / (pd + 1);
  }
  // Bộ lạc i có VÀO ĐƯỢC nhánh ngưỡng không. Hai nhánh Kỳ quan phía trên đặt
  // warTarget mà KHÔNG hỏi strength — đó là lý do không được suy "thế bí" từ
  // warTarget (nó còn bị 8 nơi khác đọc cho việc khác).
  function eligible(c, t) {
    if (isDefend()) return false;
    if (!t.alive || !hasStats(t)) return false;
    const ww = wonderWatch;
    if (ww && ww.tribeId === t.id) return false;                                   // nhánh A
    if (ww && ww.tribeId !== t.id && tribes[ww.tribeId] && tribes[ww.tribeId].alive
        && num(sldOf(c, t)) >= 3) return false;                                    // nhánh B
    return num(sldOf(c, t)) >= MIN_ARMY();                                         // nhánh C
  }

  // ============================================================
  // MỖI TICK — ảnh chụp power ĐÚNG nhịp bộ não, và cặp anh hùng
  // ============================================================
  // Vì sao phải mỗi tick: nhịp 100 tick KHÔNG đo nổi "kề nhau SUỐT 30 tick", và
  // `tick % 100 === 0` luôn đồng dư 0 theo mod BRAIN_INTERVAL = 20 nên độ cũ của
  // t.stats bị KHOÁ CỨNG theo id (0/5/10/15 tick) — thiên lệch HỆ THỐNG, không
  // phải nhiễu. Chụp ở đúng nhịp của từng bộ lạc thì cả bốn cùng 0 tick tuổi.
  const NEAR = 6, HOLD = 30, GAP = 5;

  function tickWork() {
    // TỰ NHỊP, nhưng KHÔNG phải một vòng lặp: hàm này chỉ chạy khi vòng lặp NGOÀI
    // (measure-headless.run) gọi simulationTick. Cần nó vì __measure giữ probe() và
    // closeEra() của nó trong closure — chúng KHÔNG nằm trên object trả về, nên
    // không bọc được, và __measure.start() sẽ không bao giờ gọi vào __B.
    // Thứ tự bên trong run(): simulationTick() [hook này chạy] -> probe của
    // __measure -> closeEra của __measure -> beginNextEra. Nên closeEra của __B
    // chạy TRƯỚC beginNextEra, tức `era` vẫn là kỷ nguyên vừa đóng.
    // Cả hai lời gọi đều CHỊU ĐƯỢC gọi lại: probe khoá theo tick, closeEra khoá
    // theo M.cur. Vòng lặp ngoài có gọi tay __B.probe()/__B.closeEra() cũng không
    // đếm hai lần.
    if (M.auto) {
      if (eraState === 'playing' && num(tick) % 100 === 0) probe();
      if (eraState === 'ended' && M.cur) { closeEra(); return; }
    }
    const c = cur();
    if (eraState !== 'playing') return;
    S(() => {
      const skew = Math.floor(CONFIG.BRAIN_INTERVAL / Math.max(1, tribes.length));
      for (const t of tribes) {
        if (!t.alive || !hasStats(t)) continue;
        if ((num(tick) + t.id * skew) % CONFIG.BRAIN_INTERVAL === 0) {
          c.snap[t.id] = { power: num(t.stats.power), soldiers: num(t.stats.soldiers),
                           agg: num(t.policy.aggression), at: num(tick) };
        }
      }
    }, null);
    S(() => {
      const H = [];
      for (const u of units) if (u.type === 'hero' && u.hp > 0 && u.tribeId >= 0) H.push(u);
      const live = {};
      for (let a = 0; a < H.length; a++) for (let b = a + 1; b < H.length; b++) {
        if (H[a].tribeId === H[b].tribeId) continue;             // phải là anh hùng ĐỊCH
        const k = Math.min(H[a].id, H[b].id) + '|' + Math.max(H[a].id, H[b].id);
        live[k] = 1;
        c.pairTicks++;                                            // MẪU SỐ PHƠI NHIỄM
        const near = Math.hypot(H[a].x - H[b].x, H[a].y - H[b].y) < NEAR;
        const s = c.st[k] || (c.st[k] = { hard: 0, cool: 0, span: 0, gap: 0, hitH: 0, hitS: 0 });
        // CHẶT: 30 tick liên tục. Phải RỜI NHAU đủ 30 tick mới được tính cuộc mới —
        // nếu mở cờ ngay ở tick chớp đầu tiên thì một lần gặp 900 tick hoá 12 cuộc.
        s.hard = near ? s.hard + 1 : 0;
        if (s.hard === HOLD && !s.hitH) {
          s.hitH = 1; c.duel++;
          c.duelLog.push({ tick: num(tick), cap: H[a].tribeId + 'v' + H[b].tribeId,
                           mt: [tgtKind(H[a], H[b]), tgtKind(H[b], H[a])].sort().join('/') });
        }
        s.cool = near ? 0 : s.cool + 1;
        if (s.cool >= HOLD) s.hitH = 0;
        // NỚI = cùng đại lượng, chỉ tha khoảng đứt <= GAP. (Bản cũ đếm TỔNG tick
        // kề nhau, nên "chặt 0 / nới 3" nói về hai thứ khác nhau.)
        if (near) { s.gap = 0; s.span++; }
        else if (++s.gap <= GAP) { s.span++; }
        else { s.span = 0; s.gap = 0; s.hitS = 0; }
        if (s.span >= HOLD && !s.hitS) { s.hitS = 1; c.duelLoose++; }
      }
      for (const k in c.st) if (!live[k]) delete c.st[k];
    }, null);
  }

  // Anh hùng đứng cạnh nhau CHƯA CHẮC đang đánh nhau. Công thành đi qua u.wallBump
  // (js/09:452 và :567 xoá sạch combatTarget rồi return), hang ổ không có trường
  // `type` (js/10:67) nên nó trượt xuống nhánh cuối và bị gọi nhầm là 'lính'.
  function tgtKind(u, foe) {
    return S(() => {
      if (u.wallBump && u.wallBump.hp > 0) return 'tường';
      const t = u.combatTarget;
      if (t) {
        if (t.isLair) return 'hang';
        if (CONFIG.BUILD[t.type]) return 'nhà';
        if (t.tribeId < 0) return 'quái';
        return t.id === foe.id ? 'ĐỐI THỦ' : 'lính';
      }
      const tr = tribes[u.tribeId];
      if (tr && tr.warTarget !== null && tr.warField &&
          num(tr.warField[u.y * CONFIG.GRID_WIDTH + u.x]) > 2) return 'hành quân';
      return 'trống';
    }, '?');
  }

  // ============================================================
  // PROBE — mỗi 100 tick
  // ============================================================
  function probe() {
    const c = cur();
    if (num(tick) === M.lastProbe) return;      // gọi hai lần cùng một tick thì bỏ
    M.lastProbe = num(tick);
    S(() => {
      const isLate = num(tick) >= CONFIG.ERA.MAX_TICKS * 2 / 3;
      c.samples++; if (isLate) c.late++;

      const alive = tribes.filter(t => t.alive);
      bump(c.aliveHist, alive.length);
      if (alive.length < 2) c.skip++;           // ĐẾM RIÊNG, không để bốc hơi (lỗi 3.27)
      let warNow = 0;
      for (const t of alive) {
        if (!hasStats(t)) { c.noStats++; }
        else { c.aggSum += num(t.policy.aggression); c.aggN++; }
        if (t.warTarget !== null) { c.warFlagSum++; warNow++; }
        if (!c.snap[t.id]) c.snapMiss++;
      }

      // ---------- K: tỉ lệ kho trong điểm (BỐI CẢNH, không dùng để kết luận) ----------
      for (const t of alive) {
        const f = scoreFull(t);
        if (f === null) continue;
        c.shareSum += khoPts(t) / Math.max(1, f); c.shareN++;
      }

      // ---------- C: thang chặn ----------
      let deepIdx = -1, deepC = null;
      for (const t of tribes) {
        const w = S(() => wonderRung(t, c), 'W_loi');
        bump(c.rung, w);
        const co = COARSE[w] || 'C9_loi_do';
        bump(c.coarse, co);                                   // 4 bộ lạc — BỐI CẢNH
        if (w === 'W1_chua_toi_thien_trieu') bump(c.age, S(() => ageRung(t, c), 'A_loi'));  // SỔ RIÊNG
        if (!t.alive) continue;
        c.aliveVotes++;                                       // MẪU SỐ CHẨN ĐOÁN
        bump(c.coarseAlive, co);
        const i = ORDER.indexOf(w);
        if (i > deepIdx) { deepIdx = i; deepC = co; }
      }
      // BÀN CỜ tới đâu — 1 phiếu/mẫu. Kỷ nguyên kết thúc khi MỘT bộ lạc thắng
      // (js/12:363), nên bậc SÂU NHẤT mới là cửa hẹp thật; ba bộ lạc thua kẹt ở
      // C1 là HỆ QUẢ của việc thua, không phải nguyên nhân của cái trần 30.000.
      if (deepC) bump(c.board, deepC);

      // ---------- B: thế bí ----------
      const A = alive.filter(t => hasStats(t) && c.snap[t.id]);
      let bestAll = 0, bestElig = 0, eligN = 0;
      for (const i of A) {
        const req = requiredOf(i);
        if (!(req > 0)) continue;
        const ok = eligible(c, i);
        if (ok) eligN++;
        for (const j of A) {
          if (i.id === j.id) continue;
          const st = strengthOf(c, i, j);
          if (st === null) continue;
          const r = st / req;                                 // >= 1 nghĩa là cặp NÀY đủ
          if (r > bestAll) bestAll = r;
          if (ok && r > bestElig) bestElig = r;
        }
      }
      bump(c.eligHist, eligN);
      const ww = wonderWatch;
      let k;
      if (A.length < 3)                                    k = 'T0_duoi_3_bo_lac';
      else if (ww && tribes[ww.tribeId] && tribes[ww.tribeId].alive)
                                                           k = 'T1_ky_quan_nguong_bi_bo_qua';
      else if (eligN === 0)                                k = 'T2_khong_ai_du_' + MIN_ARMY() + '_linh';
      else if (eligN === 1)                                k = 'T3_chi_1_ben_du_quan';
      else if (bestElig >= 1)                              k = 'T4_cua_MO';
      else                                                 k = 'T5_THE_BI';
      bump(c.bucket, k); if (isLate) bump(c.bucketLate, k);
      bump(c.warByBucket, k, warNow);                       // nhiễm chiến tranh, theo TỪNG thùng
      if (k === 'T5_THE_BI') {
        c.deadlock++; if (isLate) c.deadlockLate++;
        bump(c.ratioHist, (Math.floor(bestElig * 10) / 10).toFixed(1));
      }
      // Bản NGUYÊN VĂN tài liệu: >= 3 bộ lạc, mọi cặp dưới ngưỡng, bỏ qua quân số
      // và bỏ qua hai nhánh Kỳ quan. Đọc KÈM, không đọc thay.
      if (A.length >= 3 && bestAll < 1) { c.strict++; if (isLate) c.strictLate++; }
    }, null);
  }

  // ============================================================
  // CLOSE ERA — gọi khi eraState === 'ended', TRƯỚC beginNextEra()
  // ============================================================
  function closeEra() {
    const c = M.cur; if (!c) return;
    S(() => {
      c.era = num(era);          // era++ nằm trong beginNextEra -> giờ vẫn là kỷ nguyên vừa đóng
      c.endTick = num(tick);
      c.mode = gameMode;
      c.reason = (eraHistory[0] && eraHistory[0].reason) ? eraHistory[0].reason.kind : '?';
      // 'wonder' xét TRƯỚC đồng hồ: checkEraEnd kiểm wonderWinnerTribe trước trần
      // tick (js/12:363), nên một ván thắng Kỳ quan rơi đúng tick 30.000 vẫn là ván
      // ĐÃ giải quyết — xếp nó vào 'het_gio' là bơm 1.200 mẫu của một ván có kết cục
      // vào đúng nhóm đang đi tìm nguyên nhân bế tắc. Còn 'unify' đúng tick 30.000
      // thì VẪN là hết giờ (ý định gốc giữ nguyên).
      c.outcome = c.reason === 'wonder' ? 'thang_ky_quan'
                : c.reason === 'survive' ? 'thu_thanh'
                : c.endTick >= CONFIG.ERA.MAX_TICKS ? 'het_gio'
                : c.reason === 'unify' ? 'thang_chinh_phat' : 'khac';
      c.hetGio_lead = c.reason === 'lead';
      const aliveT = tribes.filter(t => t.alive);
      c.aliveN = aliveT.length;
      c.maxAge = tribes.reduce((m, t) => Math.max(m, num(t.age)), 0);
      c.townsRazed = tribes.reduce((s, t) => s + num(t.townsRazed), 0);

      // ---------- K: hai bảng xếp hạng ở ĐÚNG ba nơi mã quyết định ----------
      const defend = isDefend();
      const endF = ord(defend ? defFull : scoreFull, tribes);
      const endN = ord(defend ? defNo : scoreNo, tribes);
      const wF = winOf(endF), wN = winOf(endN);                    // endEra js/12:392
      const polF = ord(scoreFull, tribes), polN = ord(scoreNo, tribes);  // nextEraPolicies js/12:446
      const pwF = winOf(polF), pwN = winOf(polN);
      const rF = runOf(polF, pwF), rN = runOf(polN, pwN);          // js/12:454
      const gap = num(scoreNo(polN[0])) - num(scoreNo(polN[1]));
      const kdiff = Math.abs(khoPts(polN[0]) - khoPts(polN[1]));
      c.K = {
        diemQuyetDinh: !(!defend && wonderWinnerTribe >= 0),
        winFlip: wF !== wN, winF: wF && wF.name, winN: wN && wN.name,
        runFlip: rF !== rN, runF: rF && rF.name, runN: rN && rN.name,
        parentFlip: (pwF !== pwN) || (rF !== rN),
        gapNoKho: Math.round(gap), khoDiff: Math.round(kdiff),
        xuyt: (wF === wN) && kdiff > gap * 0.5,
        shareMean: c.shareN ? +(c.shareSum / c.shareN).toFixed(3) : null,
        bang: tribes.map(t => ({
          n: t.name, alive: t.alive, full: scoreFull(t), noKho: scoreNo(t),
          kho: Math.round(khoPts(t)),
          share: (scoreFull(t) ? +(khoPts(t) / Math.max(1, scoreFull(t))).toFixed(3) : null)
        }))
      };
      // res chỉ được phép chảy vào ĐÚNG một số hạng (js/12:306). Math.round bọc
      // TOÀN BỘ tổng nên lệch nằm trọn trong [-1,1]; hơn thế là có số hạng thứ hai
      // đọc res, và MỌI con số phía trên vô giá trị.
      let bad = 0;
      for (const t of tribes) {
        if (!t.alive || !hasStats(t)) continue;
        const f = scoreFull(t), n = scoreNo(t);
        if (f === null || n === null) continue;
        if (Math.abs((f - n) - khoPts(t)) > 1.001) bad++;
      }
      c.drift = bad; M.driftTong += bad;

      // ---------- C: cửa hẹp của RIÊNG kỷ nguyên này (n hiệu dụng = số kỷ nguyên) ----------
      let bk = null, bv = -1;
      for (const k in c.board) if (c.board[k] > bv) { bv = c.board[k]; bk = k; }
      c.cuaHep = bk; c.cuaHepN = bv;
      let deep = -1, dn = '';
      for (const k in c.rung) { const i = ORDER.indexOf(k); if (i > deep) { deep = i; dn = k; } }
      c.sauNhat = dn;

      // ---------- B: phán quyết BA GIÁ TRỊ ----------
      // Mẫu số phải là những mẫu mà NHÁNH NGƯỠNG CÒN SỐNG. Nếu chia cho toàn bộ
      // cửa sổ cuối thì MỘT lần đua Kỳ quan (móng 2460 + giữ 2600 tick = >= 51/100
      // mẫu) tự nó ép fracLate <= 0,49 bằng số học, và con số 30% cuối cùng đo
      // TẦN SUẤT ĐUA KỲ QUAN chứ không đo thế bí.
      const LIVE = ['T4_cua_MO', 'T5_THE_BI'];
      c.liveLate = LIVE.reduce((s, k) => s + num(c.bucketLate[k]), 0);
      c.liveAll = LIVE.reduce((s, k) => s + num(c.bucket[k]), 0);
      c.coverLate = c.late ? +(c.liveLate / c.late).toFixed(3) : 0;
      c.fracLate = c.liveLate ? +(c.deadlockLate / c.liveLate).toFixed(3) : null;
      c.fracAll = c.liveAll ? +(c.deadlock / c.liveAll).toFixed(3) : null;
      c.fracStrictLate = c.late ? +(c.strictLate / c.late).toFixed(3) : null;
      const chamTran = c.endTick >= CONFIG.ERA.MAX_TICKS;
      c.chamTran = chamTran;
      // null = KHÔNG ĐỦ DỮ LIỆU. Một tỉ lệ tính trên 12 mẫu không được ngồi cùng
      // bảng với một tỉ lệ tính trên 100 mẫu.
      c.verdictBi = !chamTran ? false : (c.coverLate < 0.3 ? null : c.fracLate >= 0.5);
      c.aggMean = c.aggN ? +(c.aggSum / c.aggN).toFixed(3) : null;
      c.warFlagMean = c.samples ? +(c.warFlagSum / c.samples).toFixed(2) : 0;
      c.duelPer10k = c.pairTicks ? +(10000 * c.duel / c.pairTicks).toFixed(2) : null;
      c.st = null; c.snap = null;
    }, null);
    M.eras.push(c);
    M.cur = null;
  }

  // ============================================================
  // REPORT
  // ============================================================
  function agg(list, key) {
    const o = {};
    for (const e of list) { const s = e[key]; for (const k in s) bump(o, k, s[k]); }
    return o;
  }
  function tbl(o, tot) {
    return Object.entries(o).sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ muc: k, n: v, mauSo: tot, pct: pc(v, tot) }));
  }
  const sum = (list, k) => list.reduce((s, e) => s + num(e[k]), 0);
  // Cơ chế KHÔNG chạy lần nào thì KHÔNG được in phần trăm nào cả.
  const kenh = (o) => o.n === 0
    ? { soLanGoi: 0, soLanDoi: 0, pct: null, ghiChu: 'CƠ CHẾ NÀY KHÔNG CHẠY LẦN NÀO — không kết luận gì' }
    : { soLanGoi: o.n, soLanDoi: o.flip, pct: pc(o.flip, o.n) };

  function report() {
    const E = M.eras;
    const TO = E.filter(e => e.outcome === 'het_gio');
    const CT = E.filter(e => e.chamTran);
    const nTribes = (tribes && tribes.length) || 4;

    // ---------- K ----------
    const gA = E.filter(e => e.K && e.K.diemQuyetDinh && e.aliveN >= 2);
    // aliveN === 2 VẪN lật được: ranked[0] và ranked[1] đều là bộ lạc SỐNG, kho
    // đảo chỗ hai bộ lạc ấy là đảo cả ngôi vô địch lẫn ngôi á quân. Chỉ aliveN<=1
    // mới thật sự không lay được (á quân là bộ lạc CHẾT, luôn 0 điểm, js/12:300).
    const gB = E.filter(e => e.K && e.aliveN >= 2);
    const gC = E.slice(0, Math.max(0, E.length - 1));
    const K = {
      _doc: 'Bỏ số hạng kho ra khỏi tribeScore thì thứ hạng có LẬT không. Chỉ số kết luận là SỐ LẦN LẬT, KHÔNG phải độ lớn của số hạng kho: bốn bộ lạc cùng giàu thì thứ tự không đổi.',
      driftTong: M.driftTong,
      diemNaN: M.nanScore,
      driftPhaiBang0: (M.driftTong === 0 && M.nanScore === 0) ? 'OK'
        : (M.nanScore > 0 ? 'HỎNG — tribeScore trả NaN ' + M.nanScore + ' lần (bảng tra thiếu khoá?), đọc lại trước khi tin bất kỳ số K nào'
                          : 'HỎNG — res chảy vào số hạng thứ hai ngoài dòng 306, mọi số K vô giá trị'),
      a_doiNguoiThang: {
        mauSo: gA.length, soCa: gA.filter(e => e.K.winFlip).length,
        pct: pc(gA.filter(e => e.K.winFlip).length, gA.length),
        pctTrenMoiKyNguyen: pc(gA.filter(e => e.K.winFlip).length, E.length),
        mauSoLaGi: 'kỷ nguyên KHÔNG thắng bằng Kỳ quan (dòng 392 đè lên bảng điểm) và còn >=2 bộ lạc sống'
      },
      b_doiAQuan: {
        mauSo: gB.length, soCa: gB.filter(e => e.K.runFlip).length,
        pct: pc(gB.filter(e => e.K.runFlip).length, gB.length),
        mauSoLaGi: 'kỷ nguyên còn >=2 bộ lạc sống. Á quân là cha của policy m2 (js/12:463) nên nó có hiệu lực CẢ ở kỷ nguyên thắng bằng Kỳ quan.'
      },
      c_doiCapChaMe: {
        mauSo: gC.length, soCa: gC.filter(e => e.K && e.K.parentFlip).length,
        pct: pc(gC.filter(e => e.K && e.K.parentFlip).length, gC.length),
        mauSoLaGi: 'kỷ nguyên đã gieo kỷ nguyên sau (bỏ kỷ nguyên cuối). Đổi cặp cha mẹ = đổi 3/4 bộ gen.'
      },
      xuytFlip: { soCa: E.filter(e => e.K && e.K.xuyt).length, mauSo: E.length,
                  ghiChu: 'khoDiff > 50% khoảng cách khi bỏ kho, nhưng chưa đủ để lật' },
      giuaKyNguyen: {
        _doc: 'Đếm TẠI CHỖ GỌI THẬT, mẫu số là SỐ LẦN GAME GỌI HÀM — không phải số lần lấy mẫu.',
        mucTieuSongQuai: kenh(M.live.wave),
        mucTieuThienMa: kenh(M.live.boss),
        cuaDichBenh: kenh(M.live.plague),
        keYeuNhat_MuaLanh_BanPhuoc: kenh(M.live.weak),
        songQuai_lanKhongDungDiem: M.live.wave.noScore,
        gameMode: (typeof gameMode !== 'undefined' ? gameMode : '?'),
        autoGodDangBat: (typeof autoGod !== 'undefined' ? autoGod : '?'),
        canhBao: 'Sóng quái chỉ tồn tại ở mode defend (js/12:47-50); Thiên Ma chỉ sinh qua nút bấm; autoGod mặc định false. Ở conquest cả ba ra soLanGoi 0 — đó MỚI là câu trả lời đúng.'
      },
      tiLeKhoTrongDiem_BOI_CANH: med(E.map(e => e.K && e.K.shareMean).filter(x => x != null)),
      tungKyNguyen: E.map(e => e.K ? ({
        e: e.era, ketCuc: e.outcome, song: e.aliveN,
        thang: e.K.winFlip ? (e.K.winF + ' -> ' + e.K.winN) : e.K.winF,
        aQuan: e.K.runFlip ? (e.K.runF + ' -> ' + e.K.runN) : e.K.runF,
        gapBoKho: e.K.gapNoKho, khoDiff: e.K.khoDiff, drift: e.drift
      }) : { e: e.era, loi: true })
    };

    // ---------- C ----------
    const denomCtx = TO.reduce((s, e) => s + e.samples * nTribes, 0);
    const denomAlive = sum(TO, 'aliveVotes');
    const coarseCtx = agg(TO, 'coarse'), coarseAlive = agg(TO, 'coarseAlive');
    const boardAll = agg(TO, 'board');
    // PHÁN QUYẾT chạy trên SỐ KỶ NGUYÊN, không trên mẫu: 300 mẫu liên tiếp trong
    // cùng một kỷ nguyên gần như là MỘT quan sát, n hiệu dụng là số kỷ nguyên.
    const cuaHepEra = {};
    for (const e of TO) if (e.cuaHep) bump(cuaHepEra, e.cuaHep);
    let topK = null, topV = -1;
    for (const k in cuaHepEra) if (cuaHepEra[k] > topV) { topV = cuaHepEra[k]; topK = k; }
    const ageBook = agg(TO, 'age');
    const ageTot = Object.values(ageBook).reduce((s, v) => s + v, 0);
    const hardChat = HARD_CHAT.reduce((s, k) => s + num(ageBook[k]), 0);
    const hardRong = HARD_RONG.reduce((s, k) => s + num(ageBook[k]), 0);
    // Trung vị CỦA CÁC TRUNG VỊ theo kỷ nguyên: một bộ lạc kẹt 250 mẫu không được
    // tự mình quyết con số.
    const ratioOut = {};
    const keys = {};
    for (const e of TO) for (const k in e.shortRatio) keys[k] = 1;
    for (const k in keys) {
      const perEra = [], all = [];
      for (const e of TO) if (e.shortRatio[k] && e.shortRatio[k].length) {
        perEra.push(med(e.shortRatio[k]));
        for (const v of e.shortRatio[k]) all.push(v);
      }
      ratioOut[k] = { nMau: all.length, nKyNguyen: perEra.length,
                      trungViCuaTrungVi: med(perEra), trungViGop: med(all) };
    }
    const C = {
      _doc: 'Mỗi mẫu bỏ ĐÚNG MỘT phiếu vào bậc CHẶN ĐẦU TIÊN, nên tổng luôn 100%. Chỉ tính kỷ nguyên HẾT GIỜ: một ván 8.000 tick không được cân ngang một ván 30.000 tick.',
      soKyNguyenHetGio: TO.length, mauSo_boLacTick: denomCtx, mauSo_chiBoLacSong: denomAlive,
      tuKiem_lechThangVsHamThat: M.mismatch,
      tuKiem_lechShortfallVsCanAfford: M.selfFail,
      tuKiemPhaiBang0: (M.mismatch === 0 && M.selfFail === 0) ? 'OK' : 'HỎNG — thang đã lệch khỏi luật, vứt lượt đo',
      PHAN_QUYET_60: topK && TO.length
        ? ((topV / TO.length >= 0.6)
            ? ('SUA — cửa hẹp ' + topK + ' dẫn đầu ' + topV + '/' + TO.length + ' kỷ nguyên (' + pc(topV, TO.length) + '%)')
            : ('KHONG SUA — cao nhất ' + topK + ' chỉ dẫn đầu ' + topV + '/' + TO.length + ' kỷ nguyên (' + pc(topV, TO.length) + '%)'))
        : 'CHUA DU DU LIEU',
      cuaHep_theoKyNguyen: tbl(cuaHepEra, TO.length),
      boiCanh_4boLac: tbl(coarseCtx, denomCtx),
      chanDoan_chiBoLacSong: tbl(coarseAlive, denomAlive),
      banCo_bacSauNhat_moiMau: tbl(boardAll, sum(TO, 'samples')),
      chiTiet_bacKyQuan: tbl(agg(TO, 'rung'), denomCtx),
      thangLenDoi_mauSoRIENG: tbl(ageBook, ageTot),
      C1_tuongCung: {
        chat: { tuSo: hardChat, mauSo: ageTot, pct: pc(hardChat, ageTot), gom: HARD_CHAT },
        rong: { tuSo: hardRong, mauSo: ageTot, pct: pc(hardRong, ageTot), gom: HARD_RONG },
        ghiChu: '< 50% => phần lớn là LỰA CHỌN của gen (A6 đệm ageRush), và hạ AGE.COST là nới một cổng vốn đã mở. ĐỪNG đọc A3 là "gen không muốn xây": towerWant có sàn NEED_TOWERS+1 nên A3 gần như bất khả thi theo số học.'
      },
      bacThoiDaiKetLai: agg(TO, 'ageAt'),
      tiLeThieu_TRUNG_VI: ratioOut,
      lanBiChanTheoTaiNguyen: agg(TO, 'bindRes'),
      nguongHaGia: 'Chỉ hạ giá một tài nguyên khi nó >= 60% số mẫu bị chặn ở ĐÚNG bậc đó VÀ trungViCuaTrungVi <= 0,7. r >= 0,9 nghĩa là CHẬM chứ không bị CHẶN.',
      soLuotBoQua_duoi2BoLac: sum(TO, 'skip'),
      kinhDoSapMoiLyDo_vs_congTrang: {
        townDeaths: sum(TO, 'townDeaths'), townsRazed: sum(TO, 'townsRazed'),
        ghiChu: 'townsRazed là CÔNG TRẠNG; townDeaths đếm mọi kinh đô sập kể cả do quái. Hai số lệch nhau là dấu hiệu.'
      }
    };

    // ---------- B ----------
    const bLate = agg(CT, 'bucketLate'), bAll = agg(CT, 'bucket');
    const bLateTot = Object.values(bLate).reduce((s, v) => s + v, 0);
    const bAllTot = Object.values(bAll).reduce((s, v) => s + v, 0);
    const warB = agg(CT, 'warByBucket');
    const biT = CT.filter(e => e.verdictBi === true);
    const biF = CT.filter(e => e.verdictBi === false);
    const biN = CT.filter(e => e.verdictBi === null);
    const lead = E.filter(e => e.hetGio_lead);
    const leadBi = lead.filter(e => e.verdictBi === true);
    const pairEras = E.filter(e => e.pairTicks > 0);
    const B = {
      _doc: 'Thế bí = còn >=3 bộ lạc, >=2 bên đủ quân, mà MỌI cặp có thứ tự đều dưới ngưỡng riêng của kẻ tấn công. Tính lại strength/required từ đầu, KHÔNG suy từ warTarget (trường đó bị 2 nhánh Kỳ quan ghi mà không hỏi strength, và 8 nơi khác đọc cho việc khác).',
      soKyNguyenChamTran: CT.length, soKyNguyenHetGio_lead: lead.length,
      QUYET_DINH: {
        biTrenChamTran: { tuSo: biT.length, mauSo: CT.length, pct: pc(biT.length, CT.length) },
        biTrenHetGio_lead: { tuSo: leadBi.length, mauSo: lead.length, pct: pc(leadBi.length, lead.length) },
        biTrenTatCaKyNguyen: { tuSo: biT.length, mauSo: E.length, pct: pc(biT.length, E.length) },
        khongDuDuLieu: biN.length, khongBi: biF.length,
        nguong: 30,
        dat: CT.length ? (100 * biT.length / CT.length >= 30) : null,
        ghiChu: 'khongDuDuLieu = cửa sổ cuối bị Kỳ quan / dưới 3 bộ lạc nuốt hơn 70% (coverLate < 0,3). Ba giá trị chứ không hai.'
      },
      thung_phanBaCuoi_chiKyNguyenChamTran: tbl(bLate, bLateTot),
      thung_caVan_chiKyNguyenChamTran: tbl(bAll, bAllTot),
      nhiemChienTranh_theoThung: Object.keys(bAll).map(k => ({
        thung: k, mau: bAll[k], trungBinhBoLacDangDanh: +(num(warB[k]) / Math.max(1, bAll[k])).toFixed(2)
      })),
      canhBaoNhiem: 'Thùng T5_THE_BI có trungBinhBoLacDangDanh >= 1 nghĩa là "thế bí" đang chứa những cuộc chiến còn dang dở (warTarget dính chặt trong khoảng 5-9 lính, js/11:1730) — con số quyết định không dùng được.',
      soBenDuQuan: tbl(agg(CT, 'eligHist'), sum(CT, 'samples')),
      soBoLacSong: tbl(agg(CT, 'aliveHist'), sum(CT, 'samples')),
      khoangCachToiNguong: Object.entries(agg(CT, 'ratioHist')).sort((a, b) => a[0] - b[0])
        .map(([k, v]) => ({ maxRatio: k, n: v })),
      docKhoangCach: 'Dồn ở 0,9-1,0 => cổng gần như đã mở, một cú hích nhỏ rẻ hơn hẳn hai gen ngoại giao (lỗi 3.24). Dồn ở 0,5-0,7 => tường thật.',
      banNguyenVanTaiLieu_pct: med(CT.map(e => e.fracStrictLate).filter(x => x != null)),
      aggressionTrungBinh_theoKyNguyen: E.map(e => ({ e: e.era, agg: e.aggMean })),
      doiChung_warTargetKhacNull: med(E.map(e => e.warFlagMean)),
      DAU_TAY_DOI: {
        mauSoPhoiNhiem_pairTicks: sum(E, 'pairTicks'),
        soKyNguyenCoCapAnhHungCungSong: pairEras.length,
        soKyNguyenKHONGcoCapNao: E.length - pairEras.length,
        trungViChat_chiKyNguyenCoCap: med(pairEras.map(e => e.duel)),
        trungViNoi_chiKyNguyenCoCap: med(pairEras.map(e => e.duelLoose)),
        trungVi_moi10kPairTick: med(pairEras.map(e => e.duelPer10k)),
        nguong: 1,
        dat: pairEras.length ? ((med(pairEras.map(e => e.duel)) || 0) >= 1) : null,
        mucTieuLucGapNhau: E.reduce((o, e) => { for (const d of (e.duelLog || [])) bump(o, d.mt); return o; }, {}),
        docMucTieu: 'Phần lớn là nhà/nhà, tường/tường hay hang/hang thì hai anh hùng chỉ TÌNH CỜ cùng công thành hoặc cùng đập hang — con số trên KHÔNG phải cơ hội đấu tay đôi (lỗi 3.35).',
        thamSo: { NEAR, HOLD, GAP }
      },
      tungKyNguyen: E.map(e => ({
        e: e.era, end: e.endTick, ly_do: e.reason, ketCuc: e.outcome, chamTran: e.chamTran,
        song: e.aliveN, doPhuCuoi: e.coverLate, biCuoi: e.fracLate, biCaVan: e.fracAll,
        ketLuanBi: e.verdictBi, cuaHep: e.cuaHep, sauNhat: e.sauNhat,
        tayDoi: e.duel, pairTicks: e.pairTicks, aggTB: e.aggMean
      }))
    };

    return {
      ver: M.ver,
      chay: { soKyNguyen: E.length, tongTick: sum(E, 'endTick'), mode: (typeof gameMode !== 'undefined' ? gameMode : '?'),
              autoGod: (typeof autoGod !== 'undefined' ? autoGod : '?'),
              soLoiDaNuot: M.errN, viDuLoi: M.errs.slice(0, 5) },
      ketCuc: {
        het_gio: E.filter(e => e.outcome === 'het_gio').length,
        thang_ky_quan: E.filter(e => e.outcome === 'thang_ky_quan').length,
        thang_chinh_phat: E.filter(e => e.outcome === 'thang_chinh_phat').length,
        thu_thanh: E.filter(e => e.outcome === 'thu_thanh').length,
        khac: E.filter(e => e.outcome === 'khac').length,
        mauSo: E.length
      },
      K_kho: K, C_cua: C, B_thebi: B
    };
  }

  newEra();
  return {
    probe, closeEra, newEra, report, _tickWork: tickWork,
    // Tắt tự nhịp nếu bạn tự lái vòng lặp và tự gọi probe/closeEra.
    auto(on) { M.auto = on !== false; return M.auto; },
    reset() { M.eras = []; M.cur = null; M.driftTong = 0; M.selfFail = 0; M.mismatch = 0;
              M.errN = 0; M.errs = []; M.nanScore = 0;
              M.live = { wave: { n: 0, flip: 0, noScore: 0 }, boss: { n: 0, flip: 0 },
                         plague: { n: 0, flip: 0 }, weak: { n: 0, flip: 0 } };
              newEra(); return 'da xoa'; },
    _raw: M
  };
})();