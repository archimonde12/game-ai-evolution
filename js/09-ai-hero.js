'use strict';
// ============================================================
// 09-ai-hero.js
// ------------------------------------------------------------
// Não anh hùng — cấp độ quyết định cao nhất: cân sức tại chỗ, hào quang cho
// quân xung quanh, chọn đánh hang ổ hay đuổi tướng địch, rút lui, và di sản
// khi chết (fitness chọn lọc đời sau).
// Tách cơ học từ civilization.html một-file, dòng 4671–5246.
// Script CỔ ĐIỂN (không phải ES module): mọi khai báo top-level nằm chung
// một global scope như khi còn một file — nên không cần import/export. Đổi
// lại, THỨ TỰ thẻ <script> trong civilization.html là bắt buộc.
// ============================================================
// ============================================================
// Anh hùng
// ============================================================
// Khác lính ở đúng ba chỗ, và cả ba đều do GEN của riêng cá thể đó quyết định:
//   1. Biết SỢ  — tự đọc cục diện quanh mình rồi chọn đánh hay lui (gen braveness)
//   2. Biết CHỈ HUY — phủ hào quang tăng sát thương lên lính xung quanh (gen command)
//   3. Chọn mục tiêu theo THAM VỌNG — đập công trình hay săn người (gen ambition)
// Vì vậy hai anh hùng cùng một bộ lạc, cách nhau vài đời, có thể đánh trận theo
// hai kiểu hoàn toàn khác nhau — thứ chưa từng có ở lính hay dân thường.

// ĐƠN VỊ ĐO SỨC MẠNH DÙNG CHUNG cho mọi quyết định "đánh hay không" của anh hùng.
//
// Cung thủ tính 0,9 (đánh tốt nhưng giòn), máy bắn đá 0,6 (gần như vô hại với
// người). Không cào bằng theo isMilitary: anh hùng đọc cục diện để quyết sống
// chết, mà một đội hình toàn máy bắn đá thì KHÔNG nguy hiểm với anh ta, và đánh
// giá nó ngang bộ binh sẽ làm anh ta bỏ chạy vô cớ.
//
// Tách thành một bảng DÙNG CHUNG chứ không chép vào từng chỗ: bốn quyết định khác
// nhau (lui hay đánh, có đuổi không, có đi dọn hang không, hộ tống mạnh cỡ nào)
// mà cân bằng bốn cái cân khác nhau thì chúng sẽ mâu thuẫn nhau — anh hùng dám đi
// tới một cái hang rồi tới nơi lại thấy "yếu thế" và lui ngay, mãi mãi.
const COMBAT_WEIGHT = { hero: 2.5, soldier: 1, archer: 0.9, catapult: 0.6, knight: 1.9, horsearcher: 1.5 };
function combatWeight(o) {
  if (o.type === 'monster') return o.threat;
  const w = COMBAT_WEIGHT[o.type];
  return w === undefined ? 0.15 : w;
}

// Cân lực lượng trong tầm cảm nhận. Có tính cả công trình phòng thủ: lao thẳng
// vào ổ tháp canh là kiểu chết ngu ngốc nhất, mà nếu chỉ đếm quân thì anh hùng
// sẽ thấy khu vực đó "trống trải".
function heroLocalBalance(u) {
  const R = CONFIG.HERO.SENSE_R;
  const B = CONFIG.BUCKET_SIZE;
  const x0 = Math.floor((u.x - R) / B), x1 = Math.floor((u.x + R) / B);
  const y0 = Math.floor((u.y - R) / B), y1 = Math.floor((u.y + R) / B);
  let ally = 0, foe = 0;
  for (let ix = x0; ix <= x1; ix++) {
    for (let iy = y0; iy <= y1; iy++) {
      const arr = unitBuckets.get(ix + ',' + iy);
      if (!arr) continue;
      for (const o of arr) {
        if (o.hp <= 0) continue;
        if (dist(o.x, o.y, u.x, u.y) > R) continue;
        // Cung thủ tính 0,9 (đánh tốt nhưng giòn), máy bắn đá 0,6 (gần như vô hại
        // với người). Không cào bằng theo isMilitary: anh hùng đọc cục diện để
        // quyết sống chết, mà một đội hình toàn máy bắn đá thì KHÔNG nguy hiểm
        // với anh ta, và đánh giá nó ngang bộ binh sẽ làm anh ta bỏ chạy vô cớ.
        // Người đang đấu tay đôi không đánh được ai ngoài đối thủ của mình, nên
        // không tính vào cán cân, cùng luật vòng danh dự ở findNearestEnemyUnit.
        if (o.duel && o.tribeId !== u.tribeId) continue;
        const w = combatWeight(o);
        if (o.tribeId === u.tribeId) ally += w; else foe += w;
      }
    }
  }
  for (const b of buildings) {
    if (b.hp <= 0 || !b.done) continue;
    const spec = CONFIG.BUILD[b.type];
    if (!spec.range) continue;
    if (dist(b.x, b.y, u.x, u.y) > R + b.size) continue;
    const w = b.type === 'town' ? 2 : 1.5;
    if (b.tribeId === u.tribeId) ally += w; else foe += w;
  }
  return { ally, foe };
}

// Hào quang chỉ huy — đặt hạn dùng tới TICK SAU, không phải tick này. Lý do:
// các đơn vị được duyệt theo thứ tự mảng, nên một người lính đứng trước anh hùng
// trong mảng sẽ đánh XONG rồi hào quang mới được phủ; nếu hạn dùng chỉ đúng tick
// hiện tại thì nửa đạo quân được buff còn nửa kia không, tuỳ thứ tự ngẫu nhiên.
function applyHeroAura(u) {
  if (u.commandMult <= 1.001) return;
  const R = u.auraR;
  const B = CONFIG.BUCKET_SIZE;
  const x0 = Math.floor((u.x - R) / B), x1 = Math.floor((u.x + R) / B);
  const y0 = Math.floor((u.y - R) / B), y1 = Math.floor((u.y + R) / B);
  for (let ix = x0; ix <= x1; ix++) {
    for (let iy = y0; iy <= y1; iy++) {
      const arr = unitBuckets.get(ix + ',' + iy);
      if (!arr) continue;
      for (const o of arr) {
        if (o === u || o.tribeId !== u.tribeId || o.hp <= 0) continue;
        if (!isMilitary(o.type)) continue;
        if (dist(o.x, o.y, u.x, u.y) > R) continue;
        o.auraUntil = tick + 1;
        o.auraMult = u.commandMult;
      }
    }
  }
}

// Chọn giữa "đập công trình" và "chém người" theo gen tham vọng. Cùng một cặp
// mục tiêu, anh hùng tham vọng 0.9 sẽ đi thêm nửa bản đồ để phá trại lính, còn
// anh hùng tham vọng 0.1 quay lại giết người dân ngay cạnh mình.
function heroPickTarget(u, building, enemy) {
  if (!building) return enemy;
  if (!enemy) return building;
  const g = u.genes;
  const db = dist(u.x, u.y, building.x, building.y) * (1.6 - g.ambition * 1.3);
  const de = dist(u.x, u.y, enemy.x, enemy.y) * (0.7 + g.ambition * 0.9);
  return db <= de ? building : enemy;
}

function findNearestOwnSoldier(u) {
  let best = null, bestD = Infinity;
  for (const o of units) {
    if (o.tribeId !== u.tribeId || !isMilitary(o.type) || o.hp <= 0) continue;
    const d = dist(u.x, u.y, o.x, o.y);
    if (d < bestD) { bestD = d; best = o; }
  }
  return best;
}

// ============================================================
// ANH HÙNG BIẾT LƯỢNG SỨC — "đi một mình có ăn nổi cái này không"
// ============================================================
// Trước bản này, việc chọn mục tiêu của anh hùng chỉ hỏi ĐÚNG MỘT câu: "cái gì
// gần nhất". Bán kính dọn hang còn nới tới 60 ô theo gen `tham vọng`. Hậu quả đo
// được ở nửa đầu mỗi kỷ nguyên: một anh hùng đời 1 (chỉ số thời đại 1, chưa có
// món đồ nào) đi bộ ba mươi ô tới một hang gấu, đánh một mình, tụt xuống dưới
// ngưỡng máu, rút lui về nhà băng bó, rồi lặp lại. Nó không chết — nên chọn lọc
// cá thể cũng không đọc được gì — nó chỉ không bao giờ làm được việc gì.
//
// Ba cửa mới, và cả ba đều đo bằng CÙNG một thang (xem COMBAT_WEIGHT):
//   1. Sức của chính mình, tính theo máu hiện tại và sát thương thực.
//   2. Sức của quân nhà đang đứng quanh — "có ai đi cùng không".
//   3. Sức của cái hang: tổng threat lũ quái CÒN SỐNG thuộc hang đó + cấp hang.
// Biên an toàn do gen `dũng cảm` quyết định, nên đây không phải là làm anh hùng
// nhát đi: nó là làm cho gen `dũng cảm` CÓ NGHĨA. Trước đây mọi anh hùng đều lao
// vào mọi thứ như nhau rồi mới lui, tức là quyết định nằm ở ngưỡng máu chứ không
// nằm ở gen; giờ kẻ liều nhận những trận mà kẻ nhát bỏ qua.
function heroSelfWeight(u) {
  return COMBAT_WEIGHT.hero
       * (0.35 + 0.65 * clamp(u.hp / u.maxHp, 0, 1))
       * clamp(effAttack(u) / CONFIG.UNIT.HERO.attack, 0.5, 3);
}

// Quân nhà đang ở quanh anh hùng — CHỈ quân sự. Dân thường không đi đánh nhau,
// mà một anh hùng đứng giữa làng thì có bốn chục người dân quanh mình: đếm cả họ
// vào là ra kết luận "ta đông lắm" ở đúng nơi không có lấy một người lính.
function heroEscort(u, R) {
  const B = CONFIG.BUCKET_SIZE;
  const x0 = Math.floor((u.x - R) / B), x1 = Math.floor((u.x + R) / B);
  const y0 = Math.floor((u.y - R) / B), y1 = Math.floor((u.y + R) / B);
  let w = 0;
  for (let ix = x0; ix <= x1; ix++) {
    for (let iy = y0; iy <= y1; iy++) {
      const arr = unitBuckets.get(ix + ',' + iy);
      if (!arr) continue;
      for (const o of arr) {
        if (o === u || o.hp <= 0 || o.tribeId !== u.tribeId) continue;
        if (!isMilitary(o.type)) continue;
        if (dist(o.x, o.y, u.x, u.y) > R) continue;
        w += combatWeight(o);
      }
    }
  }
  return w;
}

// Bảng tình báo hang ổ, dựng ĐÚNG MỘT LẦN mỗi tick cho toàn bộ bản đồ.
//
// Kiểu ngây thơ là để mỗi anh hùng tự quét: 4 anh hùng × 9 hang × 300 đơn vị =
// hơn mười nghìn phép so sánh mỗi tick, và nó tăng theo TÍCH của ba con số đó —
// đúng thứ đã làm tụt khung hình ở Phase 3.3. Gộp lại thành một lượt duyệt duy
// nhất thì chi phí không phụ thuộc vào số anh hùng đang hỏi.
let lairIntelTick = -1, lairIntelMap = null;
const LAIR_HELP_R = 14;
function lairIntel() {
  if (lairIntelTick === tick) return lairIntelMap;
  lairIntelTick = tick;
  lairIntelMap = new Map();
  for (const l of lairs) {
    if (l.hp > 0) lairIntelMap.set(l.id, { threat: 1 + l.tier * 1.2, help: [0, 0, 0, 0] });
  }
  if (!lairIntelMap.size) return lairIntelMap;
  for (const o of units) {
    if (o.hp <= 0) continue;
    if (o.type === 'monster') {
      const e = lairIntelMap.get(o.lairId);
      if (e) e.threat += o.threat;
      continue;
    }
    if (o.tribeId < 0 || !isMilitary(o.type)) continue;
    for (const l of lairs) {
      if (l.hp <= 0) continue;
      if (dist(o.x, o.y, l.x, l.y) > LAIR_HELP_R) continue;
      const e = lairIntelMap.get(l.id);
      if (e) e.help[o.tribeId] += combatWeight(o);
    }
  }
  return lairIntelMap;
}

// Chọn hang để đi dọn — hoặc null nếu không hang nào đáng.
function heroPickLair(u, g, escort) {
  const intel = lairIntel();
  if (!intel.size) return null;
  const R = 20 + (g.greed + g.ambition) * 40;
  const self = heroSelfWeight(u);
  // 1,9 (nhát) .. 1,1 (liều). Trên 1 ở cả hai đầu vì quái được đánh trên SÂN NHÀ
  // của chúng: hang nhả thêm quái trong lúc đánh, nên ngang sức là thua.
  const margin = 1.9 - g.braveness * 0.8;
  let best = null, bestSc = -Infinity;
  for (const l of lairs) {
    if (l.hp <= 0) continue;
    const d = dist(u.x, u.y, l.x, l.y);
    if (d > R) continue;
    const e = intel.get(l.id);
    if (!e) continue;
    // Quân nhà ĐANG đứng ở hang đó tính vào cả hai vế: nó vừa là lực lượng thật,
    // vừa là lý do nên chọn hang này thay vì mở một mặt trận thứ hai một mình.
    const help = e.help[u.tribeId];
    if (self + escort + help < e.threat * margin) continue;
    const sc = help * 4 - d * 0.2;
    if (sc > bestSc) { bestSc = sc; best = l; }
  }
  return best;
}

// "Có đáng đuổi theo cái này không" cho lượt quét TẦM XA. Lượt quét sát sườn
// (bán kính 3) KHÔNG đi qua đây: bị chém thì luôn đánh trả, không lượng sức.
function heroDareChase(u, o, escort, g) {
  const w = combatWeight(o);
  if (w <= 1.2) return true;                 // dân, lính lẻ, sói — không cần cân nhắc
  const margin = 1.6 - g.braveness * 0.7;
  return heroSelfWeight(u) + escort >= w * margin;
}

function heroRetreat(u, tribe) {
  // ĐÁNH TRẢ KẺ ĐANG BÁM SÁT LƯNG. Bản cũ đặt `combatTarget = null` rồi return
  // vô điều kiện, nghĩa là một anh hùng đang lui thì đứng yên cho người ta chém
  // suốt cả quãng đường về — mà chính điều đó lại kéo máu xuống, và máu thấp là
  // điều kiện GIỮ anh ta trong trạng thái rút lui. Trạng thái tự nuôi lấy nguyên
  // nhân của nó: đó là hình dạng của mọi ca "kẹt" trong file này.
  //
  // Bán kính 1,5 = đúng tầm với cận chiến, không hơn. Rộng hơn thì "rút lui" biến
  // thành "vừa chạy vừa đuổi đánh" và cả gen `dũng cảm` mất hết ý nghĩa.
  const biter = findNearestEnemyUnit(u.x, u.y, u.tribeId, 1.5);
  u.combatTarget = biter || null;
  if (biter && u.cooldown === 0) {
    dealDamage(u, biter, false);
    u.cooldown = CONFIG.UNIT.ATTACK_COOLDOWN;
  }
  const d = dist(u.x, u.y, tribe.home.x, tribe.home.y);
  if (d > 4 && u.speed > 0) {
    const W = CONFIG.GRID_WIDTH;
    const fv = tribe.homeField ? tribe.homeField[u.y * W + u.x] : -1;
    if (fv > 0) stepDownField(u, tribe.homeField);
    else moveToward(u, tribe.home.x, tribe.home.y);
  }
  // Về được tới đất nhà thì băng bó. Chính cơ chế hồi máu này làm cho "hèn nhát"
  // trở thành một chiến lược SỐNG ĐƯỢC chứ không chỉ là trì hoãn cái chết — và
  // đó là điều kiện cần để chọn lọc cá thể có cái mà ưa chuộng.
  //
  // Hồi theo % máu tối đa (có sàn tuyệt đối) chứ không theo một lượng cố định —
  // xem CONFIG.HERO.HEAL_FRAC để biết vì sao con số cũ chính là nguyên nhân của
  // "anh hùng đứng im giữa sân nhà nửa đời người".
  if (d <= CONFIG.HERO.HEAL_RANGE && u.hp < u.maxHp) {
    if (!findNearestEnemyUnit(u.x, u.y, u.tribeId, CONFIG.HERO.HEAL_BLOCK_R)) {
      const rate = Math.max(CONFIG.HERO.HEAL_RATE, u.maxHp * CONFIG.HERO.HEAL_FRAC);
      u.hp = Math.min(u.maxHp, u.hp + rate);
    }
  }
}

// ============================================================
// ĐẤU TAY ĐÔI (Phase 3.46) — luật chơi và lý do nằm ở khối chú thích CONFIG.DUEL
// ============================================================
function duelFoe(u) {
  const d = u.duel;
  return d ? (d.a === u ? d.b : d.a) : null;
}

// "Tôi có dám thách người này không". Cùng thang đo với heroDareChase (COMBAT_WEIGHT
// qua heroSelfWeight) và cùng biên an toàn 1,6 − dũng cảm × 0,7, nhưng KHÔNG cộng
// quân hộ tống: trong vòng danh dự không ai đứng ra giúp, nên đếm họ vào là dám một
// trận mà khi vào trận thì không có họ. Gen dũng cảm 1 dám thách cả kẻ mạnh hơn mình
// 10%; gen 0 chỉ thách khi mạnh hơn 60%.
function duelDare(u, foe) {
  return heroSelfWeight(u) >= heroSelfWeight(foe) * (1.6 - u.genes.braveness * 0.7);
}

// Gọi một lần mỗi tick, sau rebuildHeroIndex và trước vòng duyệt đơn vị. Hai việc:
// huỷ những trận không còn đi tới đâu, rồi mở trận mới. Trận kết thúc bằng một cái
// chết thì KHÔNG khép ở đây mà ở onHeroDeath, vì đó là cửa duy nhất mọi cái chết của
// anh hùng đi qua, kể cả chết già, chết đói và nọc độc.
function tickDuels() {
  const D = CONFIG.DUEL;
  if (!D.ENABLED || gameMode === 'defend' || eraState !== 'playing') return;
  for (const d of duels) {
    if (d.over) continue;
    const dd = dist(d.a.x, d.a.y, d.b.x, d.b.y);
    if (dd <= 1.5) d.lastClose = tick;
    if (dd < d.bestD - 0.01) { d.bestD = dd; d.bestAt = tick; }
    if (tick - d.start > D.MAX_TICKS) endDuel(d, 'timeout', null, null);
    else if (tick - Math.max(d.lastClose, d.bestAt) > D.STUCK_TICKS) endDuel(d, 'stuck', null, null);
  }
  if (duels.length) duels = duels.filter(d => !d.over);

  // Mở trận mới. heroIndex có nhiều nhất bốn người nên duyệt mọi cặp chỉ là sáu phép
  // so mỗi tick.
  for (let i = 0; i < heroIndex.length; i++) {
    const a = heroIndex[i];
    if (!duelReady(a)) continue;
    for (let j = i + 1; j < heroIndex.length; j++) {
      const b = heroIndex[j];
      if (a.duel) break;
      if (b.tribeId === a.tribeId || !duelReady(b)) continue;
      if (dist(a.x, a.y, b.x, b.y) > D.CHALLENGE_R) continue;
      const aDares = duelDare(a, b), bDares = duelDare(b, a);
      if (!aDares && !bDares) continue;
      // Cả hai cùng dám thì người dũng cảm hơn lên tiếng trước. Chỉ đổi ai đứng tên
      // người thách trên dòng sử, không đổi luật của trận.
      const challenger = (aDares && (!bDares || a.genes.braveness >= b.genes.braveness)) ? a : b;
      startDuel(challenger, challenger === a ? b : a);
    }
  }
}

// Ngưỡng máu mà dưới nó anh hùng lui về. Một hàm cho hai chỗ đọc (tickHero quyết
// định lui, duelReady quyết định ai không bị thách), vì hai công thức viết tay sẽ có
// ngày lệch nhau.
function heroHpFloor(g) { return 0.6 - g.braveness * 0.45; }

// Đường từ chối duy nhất là "đang muốn lui", xem lý do ở CONFIG.DUEL.CHALLENGE_R.
// Cờ `retreating` là kết quả của tick TRƯỚC, nên chỉ đọc nó thì kẻ vừa bị chém xuống
// dưới ngưỡng máu của mình trong tick này vẫn bị thách, đúng lúc yếu nhất. Vì vậy hỏi
// thẳng ngưỡng máu, và loại cả người đang trên đường về trạm xá (`mending`).
function duelReady(u) {
  return u.hp > 0 && !u.duel && !u.retreating && !u.mending
      && u.hp / u.maxHp > heroHpFloor(u.genes)
      && tick >= u.duelBlockUntil && tribes[u.tribeId].alive;
}

function startDuel(ch, foe) {
  const d = {
    a: ch, b: foe, start: tick, end: -1, over: false,
    bestD: dist(ch.x, ch.y, foe.x, foe.y), bestAt: tick, lastClose: -1,
    // Bản chụp lúc vào trận, cho bộ đo: hai bộ gen dũng cảm và hai sức nặng theo
    // đúng thang mà duelDare đã dùng để quyết.
    brave: [ch.genes.braveness, foe.genes.braveness],
    weight: [heroSelfWeight(ch), heroSelfWeight(foe)],
    hp: [ch.hp / ch.maxHp, foe.hp / foe.maxHp],
    age: [tick - ch.born, tick - foe.born],
    blocked: 0
  };
  ch.duel = d; foe.duel = d;
  ch.retreating = false; foe.retreating = false;
  ch.combatTarget = foe; foe.combatTarget = ch;
  duels.push(d);
  const ta = tribes[ch.tribeId], tb = tribes[foe.tribeId];
  logEvent(TL('⚔ {a} ({ta}) thách {b} ({tb}) đấu tay đôi — quân hai bên không chen vào', { a: ch.name, ta: ta.name, b: foe.name, tb: tb.name }), ta.color, true);
  addHotspot((ch.x + foe.x) / 2, (ch.y + foe.y) / 2, 12, TL('Tay đôi: {a} đấu {b}', { a: ch.name, b: foe.name }));
}

// outcome: 'kill' (một người chết dưới tay người kia) · 'cut' (chết vì thứ khác) ·
// 'both' (cả hai cùng chết trong một tick) · 'timeout' · 'stuck'.
function endDuel(d, outcome, winner, loser) {
  const D = CONFIG.DUEL;
  d.over = true;
  d.end = tick;
  d.outcome = outcome;
  for (const h of [d.a, d.b]) {
    h.duel = null;
    h.duelBlockUntil = tick + D.COOLDOWN;
    if (h.combatTarget === d.a || h.combatTarget === d.b) h.combatTarget = null;
  }
  // DANH VỌNG THEO RỦI RO. Bản đầu cộng một khoản phẳng cho mọi trận thắng, và phản
  // biện chỉ ra nó thưởng cho đúng lối chơi ngược với ý đồ: người thách thắng 16/19
  // trận vì duelDare chỉ cho thách khi mình đủ mạnh, nên một dòng dõi chỉ thách kẻ
  // đã kiệt máu nhận trọn danh vọng mà gần như không rủi ro gì. Nhân với bình phương tỉ
  // số sức nặng lúc vào trận (kẻ thua / kẻ thắng, trần 1): thắng một trận ngang sức
  // được trọn RENOWN, thắng kẻ yếu bằng nửa mình chỉ được một phần tư, còn kẻ yếu hạ
  // được kẻ mạnh thì luôn được trọn. Đổi lại cộng phẳng thì gen dũng cảm có thể bị
  // kéo XUỐNG dưới chế độ 'personal', vì rủi ro tăng theo gen còn phần thưởng thì không.
  let renown = 0;
  if (outcome === 'kill') {
    const wi = winner === d.a ? 0 : 1;
    const ratio = clamp(d.weight[1 - wi] / Math.max(1e-6, d.weight[wi]), 0, 1);
    renown = D.RENOWN * ratio * ratio;
  }
  if (duelHistory.length < D.HISTORY_MAX) {
    duelHistory.push({
      start: d.start, end: d.end, outcome,
      tribes: [d.a.tribeId, d.b.tribeId], heroes: [d.a.name, d.b.name],
      brave: d.brave, weight: d.weight, hp: d.hp, age: d.age, blocked: d.blocked,
      winner: winner ? winner.tribeId : -1, renown
    });
  }
  if (outcome === 'kill') {
    winner.duelWins++;
    winner.duelRenown += renown;
    const tw = tribes[winner.tribeId], tl = tribes[loser.tribeId];
    logEvent(TL('🗡 {w} ({tw}) hạ {l} ({tl}) trong trận tay đôi', { w: winner.name, tw: tw.name, l: loser.name, tl: tl.name }), tw.color, true);
    addHotspot(winner.x, winner.y, 10, TL('{w} thắng tay đôi', { w: winner.name }));
    // Sĩ khí cho quân nhà đứng xem. Duyệt cả mảng units chứ không qua lưới thùng: mỗi
    // kỷ nguyên chỉ có vài trận, nên rẻ hơn mọi phép tối ưu sẽ tốn để viết ra.
    const until = tick + D.MORALE_TICKS;
    for (const o of units) {
      if (o.tribeId !== winner.tribeId || o.hp <= 0) continue;
      if (o !== winner && !isMilitary(o.type)) continue;
      if (dist(o.x, o.y, winner.x, winner.y) <= D.MORALE_R) o.moraleUntil = until;
    }
  } else {
    const msg = outcome === 'cut' ? TL('Trận tay đôi {a} – {b} bị cắt ngang', { a: d.a.name, b: d.b.name })
              : outcome === 'both' ? TL('{a} và {b} cùng gục trong trận tay đôi', { a: d.a.name, b: d.b.name })
              : TL('Trận tay đôi {a} – {b} bất phân thắng bại', { a: d.a.name, b: d.b.name });
    logEvent(msg, '#b1a58c', outcome === 'both');
  }
}

// Một tick của người đang đấu: nhắm đúng một người, không lui, không nhặt đồ, không
// về cứu nhà. "Tới chết" nghĩa là mọi nhánh khác của tickHero tạm tắt.
function heroDuelStep(u) {
  const foe = duelFoe(u);
  // Đối thủ có thể đã về 0 máu ngay trong tick này (chết già, nọc độc, bị quái chém)
  // trước lượt của mình. Chém vào xác thì dealDamage ghi mình là người kết liễu, và
  // một cái chết vì tuổi già thành một trận thắng có danh vọng. Đứng yên: trận sẽ
  // được khép ở onHeroDeath cuối tick.
  if (!foe || foe.hp <= 0) return;
  // Người đang đấu không làm việc công thành. Không xoá dấu này thì bashWall ở đầu
  // tick sau sẽ đục tường địch trong lúc vòng danh dự giữ tháp canh im lặng.
  u.wallBump = null;
  u.retreating = false;
  u.combatTarget = foe;
  if (cheb(u.x, u.y, foe.x, foe.y) <= 1) {
    if (u.cooldown === 0) {
      dealDamage(u, foe, false);
      u.cooldown = CONFIG.UNIT.ATTACK_COOLDOWN;
    }
  } else if (u.speed > 0) {
    moveToward(u, foe.x, foe.y);
  }
}

function tickHero(u, tribe) {
  if (u.cooldown > 0) u.cooldown--;
  if (!u.duel) bashWall(u);   // xem 08-ai-combat: anh hùng đâm phải tường thì cũng phải đục được
  u.siegeHold = false;   // xoá dấu đầu mỗi tick — xem chú thích cùng dòng ở tickSoldier

  // Chết già. Đặt ở đầu hàm và đi qua hp = 0 như mọi cái chết khác, để vòng dọn
  // xác trong simulationTick gọi onHeroDeath() đúng một lần — không tự gọi ở đây,
  // nếu không dòng dõi sẽ được ghi sổ hai lần cho cùng một người.
  if (tick - u.born >= CONFIG.HERO.MAX_AGE) {
    u.hp = 0;
    // CỜ NGUYÊN NHÂN CHẾT, đặt ở ĐÂY và chỉ ở đây. Từ Phase 3.34 cả gia sản của một
    // dòng dõi treo trên đúng một bit này (xem onHeroDeath), nên nó phải được đặt ở
    // chỗ DUY NHẤT biết chắc câu trả lời. Mặc định là `undefined` = tử trận: mọi
    // đường chết khác đều đi qua dealDamage, và không đường nào trong số đó cần biết
    // gì về anh hùng — đó chính là lý do cờ này mang giá trị "chết già" chứ không
    // mang giá trị "tử trận". Một cờ phải được đặt ở n chỗ thì sẽ có n-1 chỗ quên.
    u.diedOfAge = true;
    logEvent(TL('🕯 Anh hùng {hero} của {tribe} qua đời vì tuổi già', { hero: u.name, tribe: tribe.name }), tribe.color, true);
    return;
  }

  // Tốc độ phân số, đường cái, thể lực, nọc Mãng Xà — cùng một cửa với mọi thứ
  // biết đi (xem tickSpeed). Nọc rắn cắn đau nhất ở đây về mặt cơ chế: quyết định
  // đánh-hay-lui của anh hùng giả định anh ta rút được (xem `retreating`), và một
  // quyết định đúng ở lúc ra quyết định có thể sai ở lúc thi hành. Thể lực nay là
  // nguồn thứ hai của đúng cái rủi ro đó — sức chứa 260 ô là lớn nhất bảng, nhưng
  // anh hùng cũng là kẻ chạy nhiều nhất bản đồ.
  u.speed = tickSpeed(u, u.speedMult);

  applyHeroAura(u);

  // Đặt SAU chết già và hào quang, TRƯỚC mọi thứ khác: người đang đấu vẫn già đi và
  // vẫn cổ vũ quân nhà, nhưng không còn quyết định gì ngoài trận đấu.
  if (u.duel) { heroDuelStep(u); return; }

  const g = u.genes;
  const bal = heroLocalBalance(u);
  const ratio = (bal.ally + 1) / (bal.foe + 1);
  const hpFrac = u.hp / u.maxHp;
  // Hộ tống: tính MỘT LẦN mỗi tick rồi dùng cho cả ba quyết định lượng sức bên
  // dưới (đuổi, dọn hang, và — gián tiếp — bám lấy quân nhà khi rảnh). Ba chỗ mà
  // tự đếm lại thì vừa tốn ba lượt quét lưới, vừa mở đường cho ba con số lệch nhau.
  const escort = heroEscort(u, 12);
  // braveness = 1 -> dám đánh cả khi yếu hơn 5 lần, đánh tới lúc còn 15% máu.
  // braveness = 0 -> phải áp đảo 1.7 lần mới đánh, và lui ngay khi xuống 60% máu.
  const needRatio = 1.7 - g.braveness * 1.5;
  const hpFloor = heroHpFloor(g);

  // Trễ (hysteresis) hai chiều: đã lui thì phải khoẻ hơn HẲN ngưỡng mới quay lại.
  // Không có nó, anh hùng đứng đúng ranh giới sẽ tiến-lui liên tục mỗi tick và
  // trông như bị co giật giữa chiến trường.
  //
  // BA cửa ra thay vì một, và hai cửa mới đều được thêm sau khi đo cùng một triệu
  // chứng: "anh hùng rút lui mãi không quay lại". Cửa cũ đòi ĐỒNG THỜI hồi đủ máu
  // và cục diện đã lật — hai điều kiện mà chính việc rút lui có thể làm cho vĩnh
  // viễn sai (không đánh thì cục diện không lật; bị vây thì không hồi được máu).
  const homeD = dist(u.x, u.y, tribe.home.x, tribe.home.y);
  if (u.retreating) {
    if (hpFrac > hpFloor + 0.3 && ratio >= needRatio) {
      u.retreating = false;
    } else if (homeD <= CONFIG.HERO.HEAL_RANGE + 2 && hpFrac >= 0.9) {
      // CÙNG ĐƯỜNG Ở SÂN NHÀ. Đứng ngay cạnh kinh đô, máu gần đầy, mà vẫn "lui"
      // thì lui đi đâu nữa? Ở đây có tháp canh, có kinh đô bắn trả, có cả quân
      // mình — nếu không đánh ở chỗ này thì không có chỗ nào đáng đánh hơn. Đây
      // là cửa chữa đúng cảnh người xem thấy: tướng đứng giữa làng đang cháy.
      u.retreating = false;
    } else if (tick - u.retreatSince > CONFIG.HERO.MAX_RETREAT) {
      // Hết kiên nhẫn — đường bỏ cuộc bắt buộc, cùng luật với dân đi hái và lính
      // truy đuổi. Khoá không cho lui lại ngay, nếu không thì tick sau điều kiện
      // vào lại vẫn đúng y nguyên và việc "bỏ cuộc" không đổi được gì cả.
      u.retreating = false;
      u.retreatBlockUntil = tick + CONFIG.HERO.RETREAT_COOLDOWN;
    }
  } else if (bal.foe > 0 && (ratio < needRatio || hpFrac <= hpFloor)
             && tick >= u.retreatBlockUntil) {
    u.retreating = true;
    u.retreatSince = tick;
  }
  if (u.retreating) { heroRetreat(u, tribe); return; }

  tryPickUpItems(u);

  let target = u.combatTarget;
  // `target.duel`: bỏ mục tiêu đã nhắm từ trước khi nó bước vào một trận tay đôi
  // (vòng danh dự, xem findNearestEnemyUnit). Người đang đấu đã rẽ nhánh ở trên.
  if (!target || target.hp <= 0 || target.duel) target = null;

  // Báo động trọng yếu huỷ mục tiêu đang đánh dở — y hệt lính, xem khối chú thích
  // dài ở đầu tickSoldier. Với anh hùng thì nó còn cần hơn: anh hùng bám mục tiêu
  // DAI hơn lính (bán kính dọn hang tới 60 ô theo gen `tham vọng`), nên xác suất
  // anh ta tình cờ rảnh tay đúng lúc Kỳ quan bị đánh gần như bằng không.
  const alarmB = defendPick(u, tribe);
  const critical = alarmB && defenseWeight(alarmB) >= CONFIG.DEFENSE.CRITICAL;
  if (critical && target) {
    if (target.size !== undefined) {
      if (!(target.maxHp && target.hp <= target.maxHp * FINISH_HP_FRAC)) target = null;
    } else if (cheb(u.x, u.y, target.x, target.y) > 3) {
      target = null;
    }
  }

  // Y hệt lính: đang đập hang mà quái vây quanh thì quay ra chém quái trước. Anh
  // hùng cần điều này hơn cả lính — nó đi một mình, đắt, và là thứ cả một vòng
  // tiến hoá riêng đang chọn lọc, nên chết vì đứng gõ cửa hang là mất mát kép.
  target = preemptBuildingTarget(u, target, 3);
  if (!target) target = findNearestEnemyUnit(u.x, u.y, u.tribeId, 3);

  // NHÀ ĐANG BỊ ĐÁNH -> về cứu. Đặt TRÊN cả việc đi nhặt đồ, và đó là chỗ quan
  // trọng nhất của cả khối này: nhánh nhặt đồ bên dưới `return` ngay, nên bất cứ
  // thứ gì xếp sau nó đều không chạy khi có một món đồ nằm trong bán kính tham
  // lam. Xếp sai một nấc ở đây là anh hùng đi lượm kiếm trong lúc Kỳ quan sập.
  let defendSpot = null;
  if (!target && alarmB) {
    if (dist(u.x, u.y, alarmB.x, alarmB.y) <= CONFIG.DEFENSE.ENGAGE_R) {
      target = findNearestEnemyUnit(alarmB.x, alarmB.y, u.tribeId, CONFIG.DEFENSE.ENGAGE_R);
    }
    if (!target) defendSpot = alarmB;
  }

  // Đi nhặt đồ. Đặt SAU "địch sát sườn" và TRƯỚC mọi thứ khác: không ai cúi xuống
  // nhặt kiếm khi đang bị chém, nhưng một món đồ cách 30 ô thì đáng bỏ dở việc
  // hành quân. Bán kính chịu đi vòng do gen `tham lam` quyết định — và đó chính
  // là chỗ gen này phải trả giá: đường đi lấy đồ dẫn ra xa quân nhà.
  // `|| canFuse(u)` — hòm đầy KHÔNG còn là dấu chấm hết. Còn nung được một cặp thì
  // vẫn còn chỗ cho món tiếp theo, nên vẫn đáng đi lấy. Không có nửa vế này thì cơ
  // chế hợp nhất tồn tại mà anh hùng không bao giờ chủ động dùng tới nó: nó chỉ
  // kích hoạt khi tình cờ có món rơi trong bán kính 2,5 ô.
  if (!target && !defendSpot && tick >= u.itemGiveUpUntil
      && (u.items.length < CONFIG.ITEM.MAX_HELD || canFuse(u))) {
    // Sàn bán kính nhặt nâng 6->10: "cúi nhặt chiến lợi phẩm" là việc anh hùng nào
    // cũng làm, không cần gen `tham lam` cao. Greed vẫn giữ nguyên ĐỘ TRẢI của nó
    // (10..54 thay vì 6..52) nên nó vẫn là gen quyết định có đi đường VÒNG XA vì đồ
    // hay không — cái đánh đổi mà gen này tồn tại để có.
    const it = findNearestGroundItem(u.x, u.y, 10 + g.greed * 44);
    if (it) {
      // PHẢI có đường bỏ cuộc. Anh hùng đi tới vật phẩm bằng pathfinding THAM LAM
      // (không có flow field cho đồ rơi vãi), nên một món đồ bên kia hồ sẽ khiến
      // anh hùng ép mặt vào bờ nước tới hết đời — và vì nhánh này `return` ngay,
      // nó chặn luôn mọi việc khác: không đánh, không về, không dọn hang. Đo thật
      // ở bản đầu: anh hùng đứng im 6.000 tick với 0 mạng, 0 vật phẩm.
      // Đo theo KỶ LỤC, không theo tick trước — xem noProgress để biết vì sao.
      // Bản cũ ở đây so `d` với `d` của tick liền trước, tức đúng con lỗi đã làm
      // chết bốn chỗ kia, chỉ khác tên biến (`itemStuck`, không phải `stuck`) nên
      // nó sống sót qua lần rà đầu tiên. Và đây là chỗ ĐẮT NHẤT để mắc nó: nhánh
      // `return` ngay bên dưới chặn mọi việc khác, nên một anh hùng dao động cạnh
      // món đồ không nhặt được thì không đánh, không lui, không dọn hang — nó chỉ
      // giật qua giật lại giữa đồng cho tới hết đời, đúng thứ nhìn ra màn hình là
      // "tướng bị kẹt".
      const d = dist(u.x, u.y, it.x, it.y);
      if (u.itemSeekId !== it.id) { u.itemSeekId = it.id; u.itemBestD = d; u.itemStuck = 0; }
      else if (d < u.itemBestD - 0.01) { u.itemBestD = d; u.itemStuck = 0; }
      else u.itemStuck++;
      if (u.itemStuck > 45) {
        u.itemStuck = 0;
        u.itemSeekId = null;
        u.itemGiveUpUntil = tick + 700;
      } else {
        if (u.speed > 0) moveToward(u, it.x, it.y);
        u.combatTarget = null;
        return;
      }
    }
  }

  if (!target && !defendSpot) {
    const intruder = homeIntruder(tribe);
    if (intruder) target = intruder;
  }

  // BINH PHÁP CÔNG THÀNH — cùng nấc, cùng chỗ trong thang ưu tiên như bước 2e của
  // lính: TRÊN hành quân, DƯỚI địch sát sườn và lệnh cứu nhà.
  //
  // Bản đầu chỉ gắn luật này vào nhánh "đuổi theo mục tiêu ở xa" ở cuối hàm, và
  // phép đo bác ngay: anh hùng vẫn 0 đòn vào cánh cửa / 162 đòn vào thân tường sau
  // 15.000 tick — y hệt bản chưa sửa. Lý do là nhánh HÀNH QUÂN ngay dưới đây `return`
  // trước khi tới đó, và chính stepDownField trong nhánh ấy mới là thứ dí anh hùng
  // vào tường (nó đặt `u.wallBump`, rồi bashWall ở đầu tick sau đục đúng ô đó). Cùng
  // một hình dạng đã cắn ba lần trong tệp 08: một nấc viết đúng nhưng đặt SAU cái
  // nấc luôn thắng nó thì không bao giờ chạy.
  if (!target && !defendSpot && u.speed > 0 && tribe.warTarget !== null && tribe.warField
      && meleeSiegeDoctrine(u, tribe, null)) {
    u.combatTarget = null;
    return;
  }

  // Hành quân chinh phạt: y hệt lính — trường dẫn đường chỉ dùng để ĐI, mục tiêu
  // luôn nhận lại TẠI CHỖ khi tới nơi. Đây là cái bẫy đã ba lần làm chết mô phỏng
  // (trường luôn dẫn tới cái gần nhất, còn mục tiêu ghi nhớ lại là một cái khác).
  if (!target && !defendSpot && tribe.warTarget !== null && tribe.warField
      && tribe.warFieldTarget === tribe.warTarget) {
    const W = CONFIG.GRID_WIDTH;
    const fv = tribe.warField[u.y * W + u.x];
    if (fv > 2) {
      // Anh hùng cũng phải giữ hàng — và với anh ta thì nó QUAN TRỌNG HƠN cả với
      // lính. Anh hùng đi nhanh nhất trong quân (gen `vigor`, cộng thêm Ngựa
      // chiến), nên ở bản cũ anh ta luôn là kẻ tới trước, một mình, giữa toàn bộ
      // quân địch. Hào quang chỉ huy — lý do tồn tại của gen `command` — buff
      // đúng số không người, vì không có ai kịp theo.
      //
      // Ngưỡng chờ của anh hùng nới thêm theo `braveness`: kẻ liều vẫn được phép
      // dẫn trước xa hơn kẻ nhát. Đây là chỗ gen cấp CÁ THỂ và gen cấp BỘ LẠC
      // cùng viết vào một quyết định — và chúng có thể mâu thuẫn nhau, đúng thứ
      // multi-level selection mà cả cơ chế anh hùng sinh ra để cho xem.
      if (u.speed > 0) {
        const line = tribe.armyLine;
        const lead = 4 + (1 - tribe.policy.discipline) * 26 + g.braveness * 10;
        if (line > 0 && fv < line - lead) stepUpField(u, tribe.warField);
        else stepDownField(u, tribe.warField);
      }
      u.combatTarget = null;
      return;
    }
    target = heroPickTarget(u,
      findNearestEnemyBuilding(u.x, u.y, u.tribeId, tribe.warTarget),
      findNearestEnemyUnitOfTribe(u.x, u.y, tribe.warTarget));
  }

  // `tick >= u.chaseBlockedUntil` — anh hùng thiếu đúng một dòng này so với lính, và
  // đó là nửa còn lại của lỗi "kẹt ở góc". Nhánh dưới cùng hàm ĐÃ biết bỏ mục tiêu khi
  // `u.stuck > 30`, nhưng bỏ xong thì tick ngay sau đó hai lượt quét này nhặt lại ĐÚNG
  // cái mục tiêu vừa bỏ — nó vẫn là thứ gần nhất theo đường chim bay, kể cả khi nó nằm
  // bên kia hồ. Việc "bỏ cuộc" vì thế không đổi được gì cả. Lính đã có nghỉ truy đuổi
  // 240 tick từ lâu (xem tickSoldier); anh hùng thì không, và anh hùng lại là đơn vị
  // duy nhất có speed 2 nên cũng là đơn vị duy nhất không tự trượt ra khỏi bờ nước được.
  // Hai thiếu sót gặp nhau thành một anh hùng đứng ép mặt vào hồ tới hết kỷ nguyên.
  //
  // KHÔNG chặn lượt quét bán kính 3 ở đầu hàm: bị chém sát sườn thì luôn đánh trả,
  // nghỉ truy đuổi không bao giờ có nghĩa là đứng yên cho người ta giết.
  // Lượt quét TẦM XA giờ có lượng sức: chỉ đuổi thứ mình ăn nổi. Không có cửa này
  // thì một anh hùng đời 1 thấy con gấu cách 16 ô là đi, và cả nửa đầu kỷ nguyên
  // của anh ta là một vòng lặp đánh-lui-băng bó-đánh lại. Xem heroDareChase.
  if (!target && !defendSpot && tick >= u.chaseBlockedUntil) {
    const foe = findNearestEnemyUnit(u.x, u.y, u.tribeId, CONFIG.UNIT.SOLDIER_VISION + 4);
    if (foe && heroDareChase(u, foe, escort, g)) target = foe;
  }

  // Dọn hang ổ — xếp SAU lượt quét đơn vị ở trên để anh hùng giết đám quái canh
  // hang trước rồi mới đập hang, chứ không đứng gõ cửa hang giữa một bầy sói.
  // Và giờ chọn hang theo SỨC, ưu tiên hang quân nhà đã có mặt (xem heroPickLair).
  if (!target && !defendSpot && tick >= u.chaseBlockedUntil) {
    const lair = heroPickLair(u, g, escort);
    if (lair) target = lair;
  }

  u.combatTarget = target;

  if (!target) {
    // Đang được triệu về cứu nhà thì đi thẳng về đó — trên cả trạm xá, y như lính.
    if (defendSpot) {
      if (dist(u.x, u.y, defendSpot.x, defendSpot.y) > defendSpot.size + 1.5) {
        marchToDefend(u, tribe, defendSpot);
      }
      return;
    }
    // Kiệt sức thì về trạm xá, y như lính. Anh hùng vốn đã tự hồi máu khi đứng
    // trên đất nhà (HERO.HEAL_RATE), nhưng nhà y tế nhanh gấp đôi và không đòi
    // phải về tận kinh đô — với một đơn vị mà cái chết khép lại cả một thế hệ
    // tiến hoá, rút ngắn quãng đường về là thứ đáng giá nhất.
    if (seekMedic(u, tribe)) return;
    // Thời bình thì bám lấy quân mình chứ không đứng riêng một góc: hào quang chỉ
    // huy chỉ có giá trị khi có người đứng trong đó.
    const mate = findNearestOwnSoldier(u);
    const gx = mate ? mate.x : tribe.rally.x;
    const gy = mate ? mate.y : tribe.rally.y;
    // Qua walkHome chứ không moveToward thẳng: y hệt lỗi ba cung thủ kẹt trước dải
    // rừng, chỉ khác là anh hùng đi một mình nên nhìn ra màn hình còn rõ hơn. Khi ở
    // xa nhà thì trường dẫn về nhà — mà quân mình cũng đang tập kết ở đó — nên nó
    // không mâu thuẫn với ý đồ "bám lấy quân mình" của nhánh này.
    if (dist(u.x, u.y, gx, gy) > 4 && u.speed > 0) walkHome(u, tribe, gx, gy);
    return;
  }

  const isBuilding = target.size !== undefined;
  const reach = isBuilding ? target.size : 1;
  if (cheb(u.x, u.y, target.x, target.y) <= reach) {
    u.stuck = 0;
    if (u.cooldown === 0) {
      dealDamage(u, target, isBuilding);
      u.cooldown = CONFIG.UNIT.ATTACK_COOLDOWN;
    }
  } else if (u.speed > 0) {
    // BINH PHÁP CÔNG THÀNH — y hệt lính, và anh hùng cần nó hơn ai hết. Đo trước
    // bản này: 98,7% sát thương lên tường của anh hùng rơi vào THÂN TƯỜNG, chỉ 1%
    // vào cánh cửa — tức là trong khi cả đạo quân đã kéo tới cổng, người được nhìn
    // nhiều nhất trên bản đồ vẫn đứng đấm một chỗ ngẫu nhiên trên vành thành, một
    // mình, trong tầm tháp canh. Đó là một cảnh SAI, và nó sai đúng ở chỗ dễ thấy
    // nhất: hào quang chỉ huy của anh ta lúc đó không phủ lên một ai.
    //
    // Cùng một hàm với lính chứ không phải một bản riêng cho anh hùng — hai bản
    // thì một bản sẽ được sửa còn bản kia thì không, đúng lý do đã ghi cho
    // wallOnPathTo. `effRange` của anh hùng bằng 0 nên nó đi đúng nhánh cận chiến,
    // kể cả vế ĐỢI CỖ MÁY: một anh hùng biết đợi máy bắn đá cũng là một anh hùng
    // sống thêm được một kỷ nguyên, và tuổi thọ là một nửa hàm fitness của anh ta
    // (xem heroFitness) — nên đây không phải một luật đi mượn, nó ăn thẳng vào
    // vòng tiến hoá thứ hai.
    if (tribe.warTarget !== null && tribe.warField
        && meleeSiegeDoctrine(u, tribe, target)) { u.combatTarget = null; return; }
    moveToward(u, target.x, target.y);
    if (noProgress(u, target.id, dist(u.x, u.y, target.x, target.y), 30)) {
      u.stuck = 0;
      u.combatTarget = null;
      u.chaseBlockedUntil = tick + 240;   // nghỉ truy đuổi, y hệt lính — xem chú thích trên
    }
  }
}

// Fitness của một CÁ THỂ anh hùng — hai cách tính, và cả trò chơi trí tuệ nằm
// ở chỗ chúng không cùng chỉ về một hướng.
// Danh vọng tay đôi cộng như nhau ở cả hai chế độ (xem CONFIG.DUEL.RENOWN).
function heroFitness(u, lifespan) {
  const renown = u.duelRenown || 0;
  if (CONFIG.HERO.FITNESS_MODE === 'tribe') {
    return u.heroKills * 2 + u.heroRazed * 20 + lifespan / 400 + renown;
  }
  return lifespan / 100 + u.heroKills * 0.5 + renown;
}

function onHeroDeath(u) {
  const tribe = tribes[u.tribeId];
  // Khép trận tay đôi TRƯỚC khi tính fitness của người chết: fitness của người thua
  // không đổi, nhưng nếu cả hai cùng chết trong một tick thì người được duyệt sau phải
  // thấy trận đã đóng, nếu không anh ta sẽ được ghi là người thắng một trận mà chính
  // mình cũng không sống sót.
  if (u.duel && !u.duel.over) {
    const foe = duelFoe(u);
    if (foe.hp <= 0) endDuel(u.duel, 'both', null, null);
    else if (u.duelKilledBy === foe && !u.diedOfAge) endDuel(u.duel, 'kill', foe, u);
    else endDuel(u.duel, 'cut', null, null);
  }
  const line = tribe.heroLine;
  const lifespan = tick - u.born;
  const fitness = heroFitness(u, lifespan);

  line.history.push({ gen: u.heroGen, genes: u.genes, fitness, lifespan, kills: u.heroKills, razed: u.heroRazed, duels: u.duelWins || 0 });
  if (line.history.length > 40) line.history.shift();
  line.braveTrend.push(u.genes.braveness);
  if (line.braveTrend.length > 60) line.braveTrend.shift();

  if (!line.best || fitness > line.best.fitness) {
    line.best = { genes: u.genes, fitness, gen: u.heroGen };
  }
  line.genes = mutateHeroGenes(line.best.genes);
  tribe.heroCooldownUntil = tick + CONFIG.HERO.RESPAWN_DELAY;
  addHotspot(u.x, u.y, 6, TL('{hero} ngã xuống', { hero: u.name }));

  // ============================================================
  // GIA SẢN CỦA MỘT ĐỜI ANH HÙNG — chia theo CÁCH CHẾT (Phase 3.34)
  // ============================================================
  // Luật cũ (Phase 3.13) hỏi NGÃ Ở ĐÂU: thánh vật ngã trên đất nhà thì về đền, mọi
  // thứ khác rơi tại chỗ. Luật mới hỏi NGÃ VÌ SAO, và đổi trục như thế không phải
  // để cho khác — nó đổi vì trục cũ hỏi một câu mà người chơi không tác động được.
  // Anh hùng gục ở đâu là hệ quả của việc trận đánh cuối cùng diễn ra ở đâu; còn
  // "chết già hay tử trận" thì đúng là cái mà gen `braveness` đang quyết định từng
  // tick một. Nói cách khác: trục mới nối thẳng phần thưởng vào chính cái gen mà
  // vòng tiến hoá thứ hai đang chọn lọc, trục cũ thì không.
  //
  //   · CHẾT GIÀ  → TRỌN BỘ sang đời sau. Người kế nhiệm ra lò với đúng cái hòm của
  //     tổ tiên. Đây là phần thưởng cho một dòng dõi biết lượng sức: sống hết tuổi
  //     thọ nghĩa là chưa lần nào đánh một trận không thắng nổi.
  //   · TỬ TRẬN   → MẤT MỘT NỬA, rơi vãi ngay tại chỗ ngã xuống thành chiến lợi
  //     phẩm tranh chấp. Nửa còn lại vẫn về gia bảo: kể cả một cái chết tồi cũng
  //     không xoá sạch công của cả một đời, nếu không thì mọi dòng dõi hung hăng sẽ
  //     vĩnh viễn bắt đầu lại từ hòm rỗng và cả hệ thống vật phẩm tắt ngóm ở nửa
  //     sau kỷ nguyên — đúng cái ngõ cụt mà 6 ngăn hòm đã phải sửa ở Phase 3.17.
  //
  // LÀM TRÒN NGẪU NHIÊN, không phải floor cũng không phải ceil. Với hòm 1 món thì
  // floor mất 0 (tử trận không mất gì) còn ceil mất 1 (mất sạch) — cả hai đều sai
  // hẳn so với "mất 50%", và hòm 1-2 món là ca THƯỜNG GẶP nhất (đo ở 3.17: 0 món
  // 42,2% · 1 món 29,1% · 2 món 11,7%). `floor(n/2 + random)` cho kỳ vọng đúng
  // bằng n/2 ở MỌI n, nên luật đọc lên đúng như nó chạy.
  const lost = u.diedOfAge ? 0 : Math.floor(u.items.length / 2 + Math.random());
  // Xáo trước khi cắt: cắt theo thứ tự trong hòm thì món nhặt sớm nhất luôn là món
  // mất đầu tiên, mà món nhặt sớm nhất cũng là món có nhiều thời gian hợp nhất lên
  // cấp nhất — tức là cái nửa bị mất sẽ có hệ thống nặng hơn cái nửa giữ lại.
  const bag = u.items.slice();
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  let kept = 0;
  for (let i = 0; i < bag.length; i++) {
    const it = bag[i];
    // Cấp đi THEO MÓN vào gia bảo: một Thánh vật III mà đời sau nhận lại thành cấp 1
    // thì cả công nung của người trước bị xoá đúng ở chỗ cơ chế này sinh ra để KHÔNG
    // xoá. Trần MAX_HELD vẫn giữ — quá trần thì rơi xuống đất như phần bị mất.
    if (i >= lost && tribe.heirloom.length < CONFIG.ITEM.MAX_HELD) {
      tribe.heirloom.push({ key: it.key, lv: it.lv || 1 });
      kept++;
    } else {
      dropItem(u.x + Math.round(randRange(-2, 2)), u.y + Math.round(randRange(-2, 2)), it.key, it.lv);
    }
  }
  if (u.items.length) {
    logEvent(u.diedOfAge
      ? TL('🎁 {kept} món của {hero} vào kho gia bảo {tribe} — người kế nhiệm nhận trọn bộ', { kept, hero: u.name, tribe: tribe.name })
      : TL('⚱ {hero} tử trận: {lost} món thất lạc tại chỗ, {kept} món về kho gia bảo', { hero: u.name, lost: u.items.length - kept, kept }),
      tribe.color, true);
  }
}

