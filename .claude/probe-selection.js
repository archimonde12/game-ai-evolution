// ============================================================
// probe-selection.js — BỘ ĐO PHASE A (chọn lọc vs nhiễu) và DỮ LIỆU PHASE B
// ============================================================
// Tiêm SAU khi civilization.html nạp xong và TRƯỚC __drive.init (headless-run.js làm
// đúng thứ tự đó), hoặc dán vào console của Browser pane trước khi gọi __drive.init.
// Tệp đăng ký một probe theo giao diện window.__probes của .claude/drive.js:
//   newEra()   sau enterGame / beginNextEra — `era` lúc này ĐÃ là kỷ nguyên mới
//   probe()    mỗi 100 tick, TRƯỚC khi bộ lái xét eraState
//   closeEra() khi eraState === 'ended', TRƯỚC beginNextEra
//   report()   đọc bất cứ lúc nào (bản partial gọi giữa chừng)
//
// GHI GÌ, theo từng kỷ nguyên (đặc tả: docs/danh-gia-v3.44.md mục 7, ngưỡng đăng ký
// trước nguyên văn ở phụ lục docs/ket-qua-3.45.md):
//   A. Gen chính sách của 4 bộ lạc lúc BẮT ĐẦU kỷ nguyên (đủ 22 gen, giá trị gốc), bộ
//      gen nextEraPolicies gieo cho kỷ nguyên sau, và gen của MỌI anh hùng sinh ra trong
//      kỷ nguyên (đủ 5 gen, bộ lạc, tick sinh, tick chết, cách chết).
//   B. Kết cục: lý do, tick kết thúc, người thắng, tribeScore và thứ hạng lúc đóng sổ.
//   C. Phase B: lý do wonderBlock()/ageBlock() của RIÊNG bộ lạc dẫn đầu mỗi 100 tick;
//      sổ sát thương lên mọi công trình 'town'; mỗi kinh đô sập có ai được cộng
//      townsRazed không, và nếu không thì bộ lạc địch nào đã gây bao nhiêu phần maxHp.
//   D. Số lần thi triển quyền năng (thủ công / tự động) và số logEvent có cờ major.
//
// VÌ SAO chỉ bộ lạc dẫn đầu ở mục C: lượt đo 30 kỷ nguyên (memory
// project_backlog_measured_30eras) cho thấy gộp cả bốn bộ lạc làm ĐẢO kết luận "cửa
// lên đời" của Phase 3.44 — ba bộ lạc thua kẹt ở Đồ Sắt là HỆ QUẢ của việc thua, không
// phải lý do ván không có đoạn kết.
//
// BỌC HÀM — điều kiện bất biến: mọi bản bọc gọi bản gốc với đúng this/arguments, trả
// NGUYÊN giá trị của nó, không nuốt ngoại lệ của game (chỉ try/finally để hạ cờ), không
// gọi Math.random, và không gọi hàm nào GHI vào trạng thái. tribeScore() tự gọi
// computeTribeStats khi t.stats rỗng — hàm đó ghi tribe.stats và tribe.peakPop — nên
// mọi lời gọi tribeScore ở đây đều chặn trước bằng `t.stats`.
// Bản bọc tra window.__PS_M LÚC GỌI chứ không đóng gói closure: dán tệp lần hai thì
// cờ __PS_hook_* giữ nguyên bản bọc cũ, và bản bọc cũ tự ghi vào sổ mới.
// ============================================================
(function () {
  'use strict';

  const NAME = 'selection';
  const VER = 'PS1';
  const WINDOWS = [600, 1500, 3000];
  const KEEP_HIT_TICKS = 3000;          // sổ từng đòn chỉ cần dài bằng cửa sổ dài nhất
  const RLE_MAX = 400;
  const TPL_MAX = 80;

  // ---------- sổ ----------
  // Trạng thái SỐNG (Map, tham chiếu tới công trình) nằm ở M.live và KHÔNG bao giờ đi
  // vào báo cáo: một tham chiếu tới object của game trong report() là một vòng tham
  // chiếu khi CDP tuần tự hoá, và là một bản chụp lệch với thực tế ở lần đọc sau.
  const M = {
    ver: VER, meta: null, eras: [], cur: null, errN: 0, errs: [],
    inAuto: 0, inCast: 0, dealTown: null,
    gap: { log: 0, major: 0, heroBorn: 0, seeded: 0 },
    check: { eraLabel: 0, wonderMismatch: 0, unseenCollapse: 0, hitOnDead: 0, razedOnDead: 0,
             heroDeathUnknown: 0, lightningMiss: 0 },
    pendingSeeded: null,
    live: null
  };
  window.__PS_M = M;

  // Lỗi lẻ không được giết lượt chạy 40 phút, nhưng phải được ĐẾM: một probe hỏng im
  // lặng ra báo cáo trông y như một probe sạch.
  function S(fn, dflt, where) {
    try { return fn(); } catch (e) {
      const m = window.__PS_M;
      if (m) {
        m.errN++;
        if (m.errs.length < 20) m.errs.push((where || '?') + ' @' + (typeof tick === 'number' ? tick : '?') + ': ' + String((e && e.message) || e));
      }
      return dflt;
    }
  }
  const num = (x) => (typeof x === 'number' && isFinite(x)) ? x : 0;
  const r4 = (x) => Math.round(num(x) * 1e4) / 1e4;
  const r1 = (x) => Math.round(num(x) * 10) / 10;
  const bump = (o, k, n) => { o[k] = (o[k] || 0) + (n === undefined ? 1 : n); };

  function newLive() {
    return {
      heroIdx: new Map(),        // id anh hùng -> chỉ số trong cur.heroes
      ledger: new Map(),         // id kinh đô -> { b, owner, h:[[tick,src,dmg]], h0, tot:{src:[dmg,hits,first,last]} }
      collapsed: new WeakSet(),  // kinh đô đã ghi sập (chặn ghi hai lần)
      townSeen: new Map()        // id kinh đô -> object công trình (phép tự kiểm 'unseen')
    };
  }
  M.live = newLive();

  // ---------- gen ----------
  function polGenes(p) {
    const g = {};
    for (const k in POLICY_SPEC) g[k] = r4(p ? p[k] : NaN);
    return g;
  }
  function heroGenes(src) {
    const g = {};
    for (const k in HERO_GENE_SPEC) g[k] = r4(src ? src[k] : NaN);
    return g;
  }
  function specRanges(spec) {
    const o = {};
    for (const k in spec) o[k] = [spec[k].range[0], spec[k].range[1]];
    return o;
  }

  // ============================================================
  // BỌC HÀM
  // ============================================================
  function hookOnce(name, mk) {
    const flag = '__PS_hook_' + name;
    if (window[flag]) return 'da_boc';
    if (typeof window[name] !== 'function') return 'khong_co';
    window[flag] = true;
    const orig = window[name];
    window['__PS_orig_' + name] = orig;
    window[name] = mk(orig);
    return 'boc';
  }
  const hookState = {};

  // --- A: anh hùng sinh ra. spawnUnit là cửa DUY NHẤT tạo đơn vị (05-entities.js:874),
  // và gen anh hùng được gán bên trong nó (u.genes = line.genes), nên đọc SAU bản gốc.
  hookState.spawnUnit = hookOnce('spawnUnit', (orig) => function (tribe, type) {
    const u = orig.apply(this, arguments);
    if (type === 'hero') {
      const m = window.__PS_M;
      if (m) S(() => onHeroBorn(m, u), null, 'heroBorn');
    }
    return u;
  });

  // --- A: anh hùng chết. Đọc TRƯỚC bản gốc: onHeroDeath đột biến line.genes, và
  // `diedOfAge` là cờ duy nhất phân biệt chết già với tử trận (09-ai-hero.js:293).
  hookState.onHeroDeath = hookOnce('onHeroDeath', (orig) => function (u) {
    const m = window.__PS_M;
    if (m && u) S(() => onHeroDied(m, u), null, 'heroDied');
    return orig.apply(this, arguments);
  });

  // --- A: bộ gen gieo cho kỷ nguyên sau. Chạy SAU closeEra (bên trong beginNextEra),
  // nên ghi ngược vào kỷ nguyên vừa đóng.
  hookState.nextEraPolicies = hookOnce('nextEraPolicies', (orig) => function () {
    const m = window.__PS_M;
    const parents = m ? S(() => parentIds(), null, 'parents') : null;
    const out = orig.apply(this, arguments);
    if (m) S(() => onSeeded(m, out, parents), null, 'seeded');
    return out;
  });

  // --- C: sát thương lên kinh đô. dealDamage là cửa mà mọi đòn của quân và quái lên
  // công trình đi qua (08-ai-combat.js:98); tháp canh không bắn công trình, còn Sét Trời
  // trừ thẳng máu — bọc riêng ở GOD_POWERS bên dưới.
  hookState.dealDamage = hookOnce('dealDamage', (orig) => function (attacker, target, isBuilding) {
    const m = window.__PS_M;
    let pre = null;
    if (m && isBuilding && target && target.type === 'town' && !target.isWall && !target.isLair) {
      pre = S(() => preTownHit(attacker, target), null, 'preTownHit');
    }
    if (!pre) return orig.apply(this, arguments);
    const saved = m.dealTown;
    m.dealTown = target;
    let r;
    try { r = orig.apply(this, arguments); }
    finally { m.dealTown = saved; }
    S(() => postTownHit(m, pre, target, attacker), null, 'postTownHit');
    return r;
  });

  // --- C: kinh đô biến mất KHÔNG qua một đòn đánh: bộ lạc diệt vong (simulationTick
  // dọn mọi công trình của nó), hoặc móng kinh đô bị dỡ (abandonDeadSites). Ca qua
  // dealDamage đã ghi ở postTownHit nên bỏ qua bằng m.dealTown.
  hookState.destroyBuilding = hookOnce('destroyBuilding', (orig) => function (b) {
    const m = window.__PS_M;
    if (m && b && b.type === 'town' && m.dealTown !== b) S(() => onTownRemoved(m, b), null, 'townRemoved');
    return orig.apply(this, arguments);
  });

  // --- D: cờ nguồn thi triển. castPower là đường bấm tay (12-loop-era.js:1092),
  // autoGodTick là Chúa Tể tự động. Cả hai chỉ dựng cờ rồi gọi tiếp.
  hookState.castPower = hookOnce('castPower', (orig) => function () {
    const m = window.__PS_M;
    if (m) m.inCast++;
    try { return orig.apply(this, arguments); }
    finally { if (m) m.inCast--; }
  });
  hookState.autoGodTick = hookOnce('autoGodTick', (orig) => function () {
    const m = window.__PS_M;
    if (m) m.inAuto++;
    try { return orig.apply(this, arguments); }
    finally { if (m) m.inAuto--; }
  });

  // --- D: ban phước. Ba đường vào (11-tribe-brain.js:2059): divineFavour truyền
  // {auto:true}, autoGodTick nấc 1 gọi không opts, và nút đáp lời ở 15-input-boot.js.
  hookState.grantBlessing = hookOnce('grantBlessing', (orig) => function (tribe, kind, opts) {
    const m = window.__PS_M;
    if (m) S(() => {
      const c = m.cur; if (!c) return;
      const src = (opts && opts.auto) ? 'favour' : m.inAuto > 0 ? 'autoGod' : 'manual';
      const b = c.bless[src] || (c.bless[src] = {});
      bump(b, String(kind));
    }, null, 'bless');
    return orig.apply(this, arguments);
  });

  // --- D: dòng sử. Đếm, không đổi gì: tham số thứ ba `major` (02-state-util.js:263).
  hookState.logEvent = hookOnce('logEvent', (orig) => function (text, color, major) {
    const m = window.__PS_M;
    if (m) S(() => onLog(m, text, major), null, 'log');
    return orig.apply(this, arguments);
  });

  // --- D + C: sáu quyền năng. GOD_POWERS là `const` nên không bọc được tên, nhưng mỗi
  // phần tử là một object và autoGodTick/castPower đều tra `.apply` LÚC GỌI
  // (GOD_POWERS.find(...).apply), nên thay thuộc tính là đủ. Đánh dấu bằng WeakSet
  // chứ không gắn cờ lên object: bảng nút giao diện duyệt các object này.
  window.__PS_wrappedPowers = window.__PS_wrappedPowers || new WeakSet();
  hookState.GOD_POWERS = S(() => {
    let n = 0;
    for (const p of GOD_POWERS) {
      if (window.__PS_wrappedPowers.has(p)) continue;
      window.__PS_wrappedPowers.add(p);
      const orig = p.apply;
      const id = p.id;
      p.apply = function () {
        const m = window.__PS_M;
        const src = m ? (m.inAuto > 0 ? 'auto' : m.inCast > 0 ? 'manual' : 'other') : '?';
        const snap = (m && id === 'lightning') ? S(() => townSnap(), null, 'lightningSnap') : null;
        const r = orig.apply(this, arguments);
        if (m) S(() => {
          const c = m.cur; if (!c) return;
          const o = c.pow[id] || (c.pow[id] = { manual: 0, auto: 0, other: 0, refused: 0 });
          if (r === false) o.refused++; else o[src] = (o[src] || 0) + 1;
          if (snap) lightningAfter(m, snap);
        }, null, 'power');
        return r;
      };
      n++;
    }
    return n;
  }, -1, 'wrapPowers');

  // ============================================================
  // A — anh hùng và bộ gen gieo
  // ============================================================
  function onHeroBorn(m, u) {
    const c = m.cur;
    if (!c || !u) { m.gap.heroBorn++; return; }
    m.live.heroIdx.set(u.id, c.heroes.length);
    c.heroes.push({ id: u.id, t: u.tribeId, gen: u.heroGen, born: tick,
                    died: null, oldAge: null, life: null, fit: null, kills: null, razed: null,
                    g: heroGenes(u.genes) });
  }

  function onHeroDied(m, u) {
    const c = m.cur;
    const i = m.live.heroIdx.get(u.id);
    if (!c || i === undefined) { m.check.heroDeathUnknown++; return; }
    const h = c.heroes[i];
    const life = tick - u.born;
    h.died = tick;
    h.oldAge = !!u.diedOfAge;
    h.life = life;
    // heroFitness chỉ đọc (09-ai-hero.js:579) — cùng con số mà dòng dõi dùng để chọn `best`.
    h.fit = r4(heroFitness(u, life));
    h.kills = num(u.heroKills);
    h.razed = num(u.heroRazed);
  }

  // Bản sao ĐÚNG luật chọn cha mẹ của nextEraPolicies (12-loop-era.js:446-454), chỉ đọc.
  function parentIds() {
    const ranked = tribes.slice().sort((a, b) => scoreOf(b) - scoreOf(a));
    const w = (gameMode !== 'defend' && wonderWinnerTribe >= 0) ? tribes[wonderWinnerTribe] : ranked[0];
    const ru = ranked.find(t => t !== w) || w;
    return { winner: w ? w.id : null, runnerUp: ru ? ru.id : null };
  }

  function onSeeded(m, out, parents) {
    const rec = {
      parents,
      slots: (out || []).map(p => ({
        lin: p && p.__lineage ? { k: p.__lineage.kind, b: p.__lineage.base || null } : null,
        g: polGenes(p),
        hs: p && p.__heroSeed ? heroGenes(p.__heroSeed) : null
      }))
    };
    const last = m.eras[m.eras.length - 1];
    // nextEraPolicies chạy TRƯỚC era++ (12-loop-era.js:488-489), nên `era` vẫn là kỷ
    // nguyên vừa đóng. Lệch nhãn thì không ghi bừa vào kỷ nguyên khác.
    if (last && last.era === era && !last.seeded) last.seeded = rec;
    else { m.pendingSeeded = rec; m.gap.seeded++; }
  }

  // ============================================================
  // C — sổ sát thương kinh đô
  // ============================================================
  function srcKey(a) {
    if (!a) return '?';
    if (a.tribeId >= 0) return 't' + a.tribeId;
    if (a.worldBoss) return 'wb';
    return 'm';
  }
  const razedArr = () => tribes.map(t => num(t.townsRazed));

  function preTownHit(attacker, target) {
    return { hp: target.hp, razed: razedArr(), src: srcKey(attacker),
             mType: attacker && attacker.type === 'monster' ? (attacker.mType || null) : null };
  }

  function ledgerOf(m, b) {
    let L = m.live.ledger.get(b.id);
    if (!L) {
      L = { b, owner: b.tribeId, h: [], h0: 0, tot: {} };
      m.live.ledger.set(b.id, L);
    }
    return L;
  }

  function addHit(m, b, src, dmg) {
    if (!(dmg > 0)) return;
    const L = ledgerOf(m, b);
    const h = L.h;
    const last = h.length > L.h0 ? h[h.length - 1] : null;
    if (last && last[0] === tick && last[1] === src) last[2] += dmg;
    else h.push([tick, src, dmg]);
    while (L.h0 < h.length && h[L.h0][0] < tick - KEEP_HIT_TICKS) L.h0++;
    if (L.h0 > 2048) { h.splice(0, L.h0); L.h0 = 0; }
    const t = L.tot[src] || (L.tot[src] = [0, 0, tick, tick]);
    t[0] += dmg; t[1]++; t[3] = tick;
  }

  function postTownHit(m, pre, target, attacker) {
    const c = m.cur; if (!c) return;
    if (!(pre.hp > 0)) {
      // Đòn vào một kinh đô ĐÃ chết trong cùng tick (trước lượt lọc xác). dealDamage
      // vẫn chạy nhánh `hp <= 0` cho nó, nên nếu townsRazed tăng ở đây là ĐẾM HAI LẦN.
      m.check.hitOnDead++;
      const after = razedArr();
      if (after.some((v, i) => v > pre.razed[i])) m.check.razedOnDead++;
      return;
    }
    const eff = Math.max(0, Math.min(pre.hp, pre.hp - target.hp));
    addHit(m, target, pre.src, eff);
    if (target.hp <= 0) {
      const after = razedArr();
      let creditTo = null;
      for (let i = 0; i < after.length; i++) if (after[i] > pre.razed[i]) { creditTo = i; break; }
      const cause = pre.src === 'wb' ? 'worldboss' : pre.src === 'm' ? 'monster'
                  : (attacker && attacker.tribeId === target.tribeId) ? 'self' : 'tribe';
      recordCollapse(m, target, cause, pre.src, pre.mType, creditTo, pre.razed);
    }
  }

  // Sét Trời trừ thẳng b.hp (12-loop-era.js:616), không qua dealDamage.
  function townSnap() {
    const out = [];
    for (const b of buildings) if (b.type === 'town' && b.hp > 0) out.push([b, b.hp]);
    return { list: out, razed: razedArr() };
  }
  function lightningAfter(m, snap) {
    for (const [b, hp0] of snap.list) {
      if (b.hp >= hp0) continue;
      addHit(m, b, 'god', Math.max(0, Math.min(hp0, hp0 - b.hp)));
      if (b.hp <= 0) recordCollapse(m, b, 'lightning', 'god', null, null, snap.razed);
    }
  }

  function onTownRemoved(m, b) {
    if (m.live.collapsed.has(b)) return;
    const t = tribes[b.tribeId];
    const cause = (t && !t.alive) ? 'extinction' : (b.hp > 0 ? 'abandon' : 'other_hp0');
    recordCollapse(m, b, cause, null, null, null, razedArr());
  }

  // Một kinh đô sập: ai được cộng công, và trong 600/1.500/3.000 tick trước đó ai đã
  // gây bao nhiêu PHẦN maxHp. Phần maxHp chứ không phải số máu tuyệt đối: máu kinh đô
  // leo theo thời đại từ Phase 3.35, nên 900 máu ở Đồ Đá và ở Thiên Triều là hai thứ.
  function recordCollapse(m, b, cause, src, mType, creditTo, razedBefore) {
    const c = m.cur; if (!c) return;
    if (m.live.collapsed.has(b)) return;
    m.live.collapsed.add(b);
    const maxHp = num(b.maxHp) || 1;
    const L = m.live.ledger.get(b.id);
    const need = CONFIG.WONDER.NEED_TOWNS;
    const win = {}, top = {}, mon = {};
    for (const W of WINDOWS) {
      const by = {};
      if (L) for (let i = L.h0; i < L.h.length; i++) {
        const e = L.h[i];
        if (e[0] > tick - W) bump(by, e[1], e[2]);
      }
      const fr = {};
      for (const k in by) fr[k] = r4(by[k] / maxHp);
      win[W] = fr;
      let best = null, bv = 0;
      for (const k in by) {
        if (k[0] !== 't') continue;
        const id = +k.slice(1);
        if (id === b.tribeId) continue;                  // chỉ bộ lạc ĐỊCH
        if (by[k] > bv) { bv = by[k]; best = id; }
      }
      top[W] = best === null ? null
        : { id: best, frac: r4(bv / maxHp), mandate: num(razedBefore && razedBefore[best]) >= need };
      mon[W] = r4((num(by.m) + num(by.wb)) / maxHp);
    }
    c.collapses.push({
      t: tick, id: b.id, owner: b.tribeId, done: !!b.done, maxHp: Math.round(maxHp),
      cause, src, mType: mType || null,
      combat: cause === 'tribe' || cause === 'monster' || cause === 'worldboss' || cause === 'lightning' || cause === 'self',
      credited: creditTo !== null, creditTo,
      win, top, mon
    });
  }

  // Phép tự kiểm: một kinh đô biến khỏi bản đồ mà không đi qua bất kỳ bản bọc nào ở
  // trên nghĩa là có đường sát thương thứ ba chưa biết. Phải ra 0.
  function sweepTowns(m) {
    const seen = m.live.townSeen;
    for (const [id, b] of seen) {
      if (b.hp > 0) continue;
      seen.delete(id);
      if (!m.live.collapsed.has(b)) {
        m.check.unseenCollapse++;
        recordCollapse(m, b, 'unseen', null, null, null, razedArr());
      }
    }
    for (const b of buildings) if (b.type === 'town' && b.hp > 0 && !seen.has(b.id)) seen.set(b.id, b);
  }

  // ============================================================
  // C — cửa chặn của bộ lạc DẪN ĐẦU
  // ============================================================
  const scoreOf = (t) => (t && t.alive && t.stats) ? num(tribeScore(t)) : 0;

  function scarcest(t, cost, mult) {
    let k0 = null, r0 = Infinity;
    for (const k in cost) {
      const need = num(cost[k]) * (mult || 1);
      if (need <= 0) continue;
      const r = num(t.res[k]) / need;
      if (r < 1 && r < r0) { r0 = r; k0 = k; }
    }
    return k0;
  }

  // Thang Kỳ quan: bốn bậc đầu là ĐÚNG thứ tự của wonderBlock (11-tribe-brain.js:260),
  // các bậc sau là ba vế nằm NGOÀI nó ở chỗ đặt móng (11-tribe-brain.js:1365-1371).
  function wonderClass(t, c) {
    const wb = wonderBlock(t);
    let k;
    if (gameMode === 'defend') k = 'W_thu_thanh';
    else if (t.age < CONFIG.AGE.UNLOCK_BUILD.wonder) k = 'W1_chua_toi_thien_trieu';
    else if (num(t.townsRazed) < CONFIG.WONDER.NEED_TOWNS) k = 'W2_chua_ha_du_kinh_do';
    else if (buildings.some(b => b.type === 'wonder' && b.hp > 0 && b.tribeId !== t.id)) k = 'W3_dich_dang_giu_ky_quan';
    else {
      const own = buildings.find(b => b.type === 'wonder' && b.hp > 0 && b.tribeId === t.id);
      if (own) k = own.done ? 'W8_dang_giu_dong_ho' : 'W7_dang_xay';
      else if (num(t.stats && t.stats.soldiers) < CONFIG.WAR_MIN_ARMY) k = 'W4_khong_du_quan';
      else {
        const cost = CONFIG.BUILD.wonder.cost;
        const raw = scarcest(t, cost, 1);
        if (raw) { k = 'W5_thieu_gia_goc'; bump(c.lead.bind, 'W5:' + raw); }
        else {
          const cus = scarcest(t, cost, 1 + (1 - num(t.policy.wonderDrive)) * 0.8);
          if (cus) { k = 'W6_du_gia_thieu_dem_gen'; bump(c.lead.bind, 'W6:' + cus); }
          else k = 'W9_du_dieu_kien_cho_dat_mong';
        }
      }
    }
    const gateOpen = k !== 'W_thu_thanh' && k !== 'W1_chua_toi_thien_trieu' && k !== 'W2_chua_ha_du_kinh_do' && k !== 'W3_dich_dang_giu_ky_quan';
    if (gateOpen !== (wb === null)) { window.__PS_M.check.wonderMismatch++; c.lead.mismatch++; }
    return k;
  }

  // Thang lên đời: ageBlock chỉ trả lời cửa CỨNG (tháp canh); vế giá và đệm gen nằm ở
  // 11-tribe-brain.js:1135-1142. So AGE_MAXED bằng DANH TÍNH, không bằng chữ đã dịch.
  function ageClass(t, c) {
    const ab = ageBlock(t);
    if (ab === AGE_MAXED) return 'A9_bac_cuoi';
    if (ab !== null) return 'A1_thieu_thap_canh';
    const cost = CONFIG.AGE.COST[t.age + 1];
    if (!cost) return 'A9_bac_cuoi';
    const raw = scarcest(t, cost, 1);
    if (raw) { bump(c.lead.bind, 'A5:' + raw); return 'A5_thieu_gia_goc'; }
    const cus = scarcest(t, cost, 1 + (1 - num(t.policy.ageRush)) * 1.2);
    if (cus) { bump(c.lead.bind, 'A6:' + cus); return 'A6_du_gia_thieu_dem_gen'; }
    return 'A7_du_het_sap_len';
  }

  function leaderSample(c) {
    const L = c.lead;
    let best = null, bestS = -Infinity;
    for (const t of tribes) {
      if (!t.alive || !t.stats) continue;
      const s = tribeScore(t);
      if (typeof s !== 'number' || !isFinite(s)) { L.nan++; continue; }
      if (s > bestS) { bestS = s; best = t; }   // `>` chặt: hoà thì giữ thứ tự tribes[], như sort ổn định của game
    }
    if (!best) { L.none++; return; }
    const w = wonderClass(best, c);
    const a = ageClass(best, c);
    L.n++;
    bump(L.w, w); bump(L.a, a); bump(L.wa, w + '|' + a);
    const late = tick >= CONFIG.ERA.MAX_TICKS * 2 / 3;
    if (late) { L.nLate++; bump(L.wLate, w); }
    if (L.lastId !== null && L.lastId !== best.id) L.flips++;
    L.lastId = best.id;
    L.last = { t: tick, id: best.id, w, a, age: best.age, razed: num(best.townsRazed) };
    const prev = L.rle.length ? L.rle[L.rle.length - 1] : null;
    if (!prev || prev[1] !== best.id || prev[2] !== w || prev[3] !== a) {
      if (L.rle.length < RLE_MAX) L.rle.push([tick, best.id, w, a]); else L.rleCut++;
    }
  }

  // ============================================================
  // D — dòng sử
  // ============================================================
  function onLog(m, text, major) {
    const c = m.cur;
    if (!c) { m.gap.log++; if (major) m.gap.major++; return; }
    c.log.n++;
    if (!major) return;
    c.log.major++;
    const gap = tick - c.log.lastMajor;
    if (gap > c.log.maxGap) { c.log.maxGap = gap; c.log.maxGapAt = c.log.lastMajor; }
    c.log.lastMajor = tick;
    let k = (text && text.__t !== undefined) ? String(text.__t) : String(text);
    k = k.slice(0, 48);
    if (c.log.tpl[k] === undefined && Object.keys(c.log.tpl).length >= TPL_MAX) k = '__khac';
    bump(c.log.tpl, k);
  }

  // ============================================================
  // GIAO DIỆN PROBE
  // ============================================================
  function newEra() {
    const m = window.__PS_M;
    m.live = newLive();
    if (!m.meta) {
      m.meta = {
        ver: VER, mode: gameMode,
        polMut: CONFIG.ERA.POLICY_MUTATION, heroMut: CONFIG.HERO.MUTATION,
        polSpec: specRanges(POLICY_SPEC), heroSpec: specRanges(HERO_GENE_SPEC),
        needTowns: CONFIG.WONDER.NEED_TOWNS, warMinArmy: CONFIG.WAR_MIN_ARMY,
        wonderAge: CONFIG.AGE.UNLOCK_BUILD.wonder, maxTicks: CONFIG.ERA.MAX_TICKS,
        fitnessMode: CONFIG.HERO.FITNESS_MODE, heroMaxAge: CONFIG.HERO.MAX_AGE,
        windows: WINDOWS.slice(), hooks: hookState
      };
    }
    const c = {
      era, startTick: tick, autoGod: (typeof autoGod !== 'undefined') ? !!autoGod : null,
      maxTicks: CONFIG.ERA.MAX_TICKS,
      policies: [], heroLineStart: [], seeded: null,
      heroes: [],
      lead: { n: 0, nLate: 0, none: 0, nan: 0, mismatch: 0, flips: 0, lastId: null, last: null,
              w: {}, a: {}, wa: {}, wLate: {}, bind: {}, rle: [], rleCut: 0 },
      collapses: [],
      pow: {}, bless: {},
      log: { n: 0, major: 0, maxGap: 0, maxGapAt: null, lastMajor: tick, tpl: {} }
    };
    S(() => {
      for (const t of tribes) {
        c.policies.push({ t: t.id, lin: t.lineage ? { k: t.lineage.kind, b: t.lineage.base || null } : null,
                          g: polGenes(t.policy) });
        c.heroLineStart.push({ t: t.id, g: heroGenes(t.heroLine && t.heroLine.genes) });
      }
    }, null, 'newEra.policies');
    if (m.pendingSeeded) { c.seededBefore = m.pendingSeeded; m.pendingSeeded = null; }
    m.cur = c;
    S(() => sweepTowns(m), null, 'newEra.sweep');
    return c;
  }

  function probe() {
    const m = window.__PS_M;
    const c = m.cur; if (!c) return;
    if (c.lastProbe === tick) return;
    c.lastProbe = tick;
    S(() => leaderSample(c), null, 'leader');
    S(() => sweepTowns(m), null, 'sweep');
  }

  function closeEra() {
    const m = window.__PS_M;
    const c = m.cur; if (!c) return;
    S(() => sweepTowns(m), null, 'close.sweep');
    S(() => {
      if (c.era !== era) m.check.eraLabel++;
      const h = eraHistory[0];
      const hOk = !!(h && h.era === era);
      c.endTick = tick;
      c.reason = hOk && h.reason ? h.reason.kind : null;
      c.winnerName = hOk ? h.winner : null;
      c.winnerId = hOk ? tribes.findIndex(t => t.name === h.winner) : null;
      c.wonderWinner = wonderWinnerTribe;
      c.outcome = c.reason === 'wonder' ? 'thang_ky_quan'
                : c.reason === 'survive' ? 'thu_thanh'
                : c.endTick >= CONFIG.ERA.MAX_TICKS ? 'het_gio'
                : c.reason === 'unify' ? 'thang_chinh_phat' : 'khac';
      // endEra vừa gọi computeTribeStats cho cả bốn (12-loop-era.js:387), nên t.stats
      // là của ĐÚNG tick đóng sổ. Thứ hạng sắp ổn định y như endEra.
      const sc = tribes.map(t => t.alive ? (t.stats ? num(tribeScore(t)) : null) : 0);
      c.end = {
        score: sc,
        rank: tribes.map(t => t.id).sort((a, b) => num(sc[b]) - num(sc[a])),
        alive: tribes.map(t => !!t.alive),
        age: tribes.map(t => num(t.age)),
        townsRazed: tribes.map(t => num(t.townsRazed)),
        razed: tribes.map(t => num(t.razed)),
        kills: tribes.map(t => num(t.kills)),
        losses: tribes.map(t => num(t.losses)),
        piety: tribes.map(t => r1(t.piety)),
        offers: tribes.map(t => num(t.offers)),
        diedAt: tribes.map(t => t.alive ? null : num(t.diedAtTick))
      };
      for (const hr of c.heroes) if (hr.died === null) hr.aliveAtEnd = tick - hr.born;
    }, null, 'close.end');
    S(() => {
      // Sổ tổng theo từng kinh đô đã ăn đòn. Chi tiết từng đòn KHÔNG vào báo cáo: một
      // cuộc vây 3.000 tick là hàng nghìn dòng, còn câu hỏi của Phase B chỉ cần ba cửa
      // sổ đã tính sẵn ở recordCollapse.
      c.towns = [];
      for (const [id, L] of m.live.ledger) {
        const tot = {};
        for (const k in L.tot) tot[k] = [r1(L.tot[k][0]), L.tot[k][1], L.tot[k][2], L.tot[k][3]];
        c.towns.push({ id, owner: L.owner, done: !!L.b.done, maxHp: Math.round(num(L.b.maxHp)),
                       fell: m.live.collapsed.has(L.b), tot });
      }
      c.log.maxGapEnd = tick - c.log.lastMajor;
      delete c.lead.lastId;
      delete c.lastProbe;
    }, null, 'close.towns');
    m.eras.push(c);
    m.cur = null;
  }

  function report() {
    const m = window.__PS_M;
    const c = m.cur;
    return {
      ver: VER, meta: m.meta, errN: m.errN, errs: m.errs.slice(),
      check: Object.assign({}, m.check), gap: Object.assign({}, m.gap),
      eras: m.eras,
      // Kỷ nguyên đang chạy dở: CHỈ để đọc tiến độ, bộ phân tích không tính nó.
      dangChay: c ? { era: c.era, tick, heroes: c.heroes.length, samples: c.lead.n, collapses: c.collapses.length } : null
    };
  }

  const api = { name: NAME, newEra, probe, closeEra, report, _M: M };
  window.__PS = api;
  window.__probes = window.__probes || [];
  for (let i = window.__probes.length - 1; i >= 0; i--) {
    if (window.__probes[i] && window.__probes[i].name === NAME) window.__probes.splice(i, 1);
  }
  window.__probes.push(api);
})();
