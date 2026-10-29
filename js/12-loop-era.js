'use strict';
// ============================================================
// 12-loop-era.js
// ------------------------------------------------------------
// Vòng lặp mô phỏng một tick, điều kiện kết thúc kỷ nguyên + chọn lọc policy
// cho kỷ nguyên sau, danh sách thần lực và auto-god.
// Tách cơ học từ civilization.html một-file, dòng 6972–7466.
// Script CỔ ĐIỂN (không phải ES module): mọi khai báo top-level nằm chung
// một global scope như khi còn một file — nên không cần import/export. Đổi
// lại, THỨ TỰ thẻ <script> trong civilization.html là bắt buộc.
// ============================================================
// ============================================================
// Vòng mô phỏng
// ============================================================
function simulationTick() {
  tick++;

  // LỆCH PHA BỘ NÃO (Phase 3.42). Bốn bộ lạc vẫn suy nghĩ đúng một lần mỗi
  // BRAIN_INTERVAL tick, nhưng KHÔNG còn cùng một tick.
  //
  // Vì sao đáng một dòng phức tạp hơn: mọi lần dựng lại trường dẫn đường (về nhà /
  // tiến quân / phòng thủ) đều nằm TRONG tribeBrain, và các chu kỳ làm mới là 400 /
  // 300 / 200 — tất cả đều là bội của 20 và cùng pha từ tick 0. Nên tới hạn là bốn
  // bộ lạc cùng dựng trường trong đúng một tick. Đo được, không phải suy đoán: trong
  // 3.000 tick chỉ 23 tick có BFS, nhưng 7 tick trong số đó chứa 6-7 lần BFS và tốn
  // 129-139ms, trong khi tick trung vị tốn 0,2ms. Giật là CỤM, không phải nền.
  //
  // Khoảng lệch TÍNH RA chứ không viết tay 5: viết tay thì đổi BRAIN_INTERVAL hay
  // thêm bộ lạc thứ năm sẽ lặng lẽ dồn hai bộ lạc về chung một khe, và triệu chứng
  // là "thỉnh thoảng vẫn giật" — không có gì để lần. Nhiều bộ lạc hơn số tick thì
  // bước thành 0 và mọi thứ trở về nếp cũ, tức là chậm lại chứ không sai.
  //
  // Không có chỗ nào trong game cần bốn bộ não chạy cùng nhịp — chúng vốn đã chạy
  // nối tiếp trong một vòng lặp, nên bộ lạc sau vẫn luôn nhìn thế cờ mới hơn bộ lạc
  // trước. Cái đổi ở đây chỉ là "mới hơn một lượt" thành "mới hơn năm tick".
  const brainSkew = Math.floor(CONFIG.BRAIN_INTERVAL / Math.max(1, tribes.length));
  for (const t of tribes) {
    if (t.alive && (tick + t.id * brainSkew) % CONFIG.BRAIN_INTERVAL === 0) tribeBrain(t);
  }

  rebuildTribeBuildings();
  rebuildUnitBuckets();
  rebuildHeroIndex();
  tickDuels();

  if (CONFIG.MONSTER.ENABLED) for (const l of lairs) tickLair(l);

  if (gameMode === 'defend' && eraState === 'playing') {
    if (tick >= nextWaveTick) spawnWave();
    // Trường tiến công phải làm mới định kỳ: nhà cửa bị phá và xây thêm liên tục,
    // trường cũ sẽ dẫn cả sóng tới một đống phế tích.
    if (!monsterField || tick - monsterFieldTick > CONFIG.DEFEND.FIELD_REFRESH) computeMonsterField();
  }

  for (const u of units) {
    if (u.hp <= 0) continue;
    // Nọc nhện. `undefined > tick` là false nên đơn vị chưa từng bị cắn không tốn
    // gì ngoài một phép so sánh — không cần khởi tạo trường này cho cả nghìn đơn
    // vị của bốn bộ lạc chỉ để phục vụ một loài quái.
    if (u.venomUntil > tick) {
      u.hp -= u.venomDps;
      if ((tick + u.id) % 20 === 0) addFx({ type: 'spark', x: u.x, y: u.y, life: 7, maxLife: 7, color: '#8fae52' });
      // Chết vì độc vẫn phải vào sổ tử của bộ lạc. Nếu không, một bộ lạc bị nhện
      // bào mòn sẽ thấy quân số tụt mà cột "tổn thất" đứng yên — và `tribeScore`
      // đọc sai luôn cục diện.
      if (u.hp <= 0) {
        u.venomUntil = 0;
        if (u.tribeId >= 0 && tribes[u.tribeId]) tribes[u.tribeId].losses++;
        continue;
      }
    }
    // Quái vật xử lý TRƯỚC khi tra tribes[]: tribeId của chúng là -1, tra vào là
    // undefined và mọi thứ phía sau nổ.
    if (u.type === 'monster') { tickMonster(u); continue; }
    const tribe = tribes[u.tribeId];
    // QUÂN LƯƠNG chạy TRƯỚC mọi nhánh theo loại, và đó là cả bản thiết kế của nó:
    // bốn hàm tick bên dưới có hơn hai chục nhánh `return` sớm cộng lại, nên một
    // dòng đặt bên trong chúng sẽ chạy hoặc không chạy tuỳ hôm đó người lính đang
    // bận gì. `maxSupply` bằng 0 với dân thường nên họ chỉ trả một phép so sánh.
    if (u.maxSupply > 0) tickSupply(u, tribe);
    if (u.type === 'villager') tickVillager(u, tribe);
    else if (u.type === 'hero') tickHero(u, tribe);
    // Thầy lang phải tách ra TRƯỚC nhánh `else` cuối: nhánh đó là tickSoldier, và
    // một đơn vị attack = 0 chạy qua thang ưu tiên của lính sẽ đi tìm địch, đuổi
    // theo, áp sát rồi đứng đó gõ những cú 0 sát thương cho tới lúc chết.
    else if (u.type === 'medic') tickMedic(u, tribe);
    // QUÂN KỲ cũng phải tách ra trước nhánh `else` cuối, cùng đúng lý do vừa viết
    // cho thầy lang ngay trên: ô sát thương của nó bằng 0. Quên dòng này thì lá cờ
    // sẽ hăng hái đi tìm địch, áp sát, và đứng gõ những cú 0 sát thương cho tới
    // lúc chết — mà nó lẽ ra phải đứng hàng giữa cổ vũ.
    else if (u.type === 'standard') tickStandard(u, tribe);
    // ĐỘI HẬU CẦN — nhánh riêng, TRƯỚC `else` cuối, đúng cùng lý do đã phải viết
    // hai lần ở trên cho thầy lang và quân kỳ: nhánh cuối là tickSoldier, và một
    // đơn vị attack = 0 chạy qua thang ưu tiên của lính sẽ đi tìm địch, áp sát, rồi
    // đứng gõ những cú 0 sát thương cho tới lúc chết. Lần thứ ba cùng một hình dạng.
    else if (u.type === 'quarter') tickQuarter(u, tribe);
    else tickSoldier(u, tribe);
  }

  for (const b of buildings) {
    if (b.hp <= 0) continue;
    if (CONFIG.BUILD[b.type].range) tickDefender(b, tribes[b.tribeId]);
    // `if` riêng chứ không nối `else if` vào dòng trên: hai câu hỏi khác nhau ("có
    // bắn được không" / "có phải trại tiếp tế không"), và nối chúng thành một chuỗi
    // là dựng lại đúng cái bẫy mà chú thích UNIT_SPEC đã cảnh báo — thêm loại thứ N
    // vào một chuỗi `else if` thì loại mới lặng lẽ rơi vào nhánh sai.
    if (b.type === 'camp') tickCamp(b);
  }

  // TƯỜNG THÀNH: tự sửa mỗi tick, dựng lại vành thì thưa hơn nhiều.
  //
  // Hai nhịp khác nhau vì hai câu hỏi khác nhau. "Ô này lành lại chưa" phải hỏi
  // mỗi tick, nếu không thì REGEN 0,35 máu/tick trở thành một con số nói dối.
  // "Vành tường có phải dựng lại không" thì đổi vài lần mỗi kỷ nguyên (lên đời,
  // lập thêm đô, mất một đô) — hỏi nó mỗi tick là dựng một chuỗi chữ ký cho bốn
  // bộ lạc 12 lần mỗi giây để nhận về đúng cùng một câu trả lời.
  tickWalls();
  if (tick % 30 === 0) for (const t of tribes) ensureWalls(t);
  if (tick % 30 === 7) tickWorldBoss();   // lệch pha 7 để hai lượt quét không dồn vào một tick

  for (const t of tribes) {
    if (!t.alive) continue;
    tickTribeEconomy(t);
    tickResearch(t);
    if (t.starving) {
      // Đói -> tụt máu. Đây là cơ chế SỤP ĐỔ thật (không phải chỉ "chậm phát
      // triển"): một nền văn minh bành trướng quá tay có thể tự chết mà không
      // cần ai đánh. Lính chịu đủ, dân thường chịu một nửa (xem STARVE_DAMAGE).
      for (const u of units) {
        if (u.tribeId === t.id && u.hp > 0) {
          u.hp -= CONFIG.ECON.STARVE_DAMAGE * (u.type === 'villager' ? 0.5 : 1);
        }
      }
    }
  }

  // Dọn xác. Công trình phải đi qua destroyBuilding() TRƯỚC khi bị lọc bỏ — nếu
  // không, ruộng bị sét đánh/bị đốt sẽ để lại các ô lương thực mồ côi trên bản đồ
  // (dân vẫn tới thu hoạch được ở chỗ chẳng còn ruộng nào).
  if (units.some(u => u.hp <= 0)) {
    // Anh hùng phải được "kết sổ" TRƯỚC khi bị lọc khỏi mảng: cái chết của họ
    // chính là một thế hệ khép lại của vòng tiến hoá cấp cá thể. Lọc trước rồi
    // mới tìm thì tuổi thọ và chiến công của đời đó biến mất, và dòng dõi đứng im.
    for (const u of units) {
      if (u.hp > 0) continue;
      if (u.type === 'hero') onHeroDeath(u);
      else if (u.type === 'monster') onMonsterDeath(u);
    }
    units = units.filter(u => u.hp > 0);
  }
  if (lairs.length && lairs.some(l => l.hp <= 0)) lairs = lairs.filter(l => l.hp > 0);
  // Đồ rơi ra mà không ai nhặt thì tan biến — nếu không, cuối kỷ nguyên bản đồ
  // rải đầy vật phẩm mồ côi và anh hùng nào cũng full đồ mà chẳng cần mạo hiểm.
  if (groundItems.length && tick % 60 === 0) {
    groundItems = groundItems.filter(it => tick - it.born < CONFIG.ITEM.LIFETIME);
  }
  if (buildings.some(b => b.hp <= 0)) {
    for (const b of buildings) if (b.hp <= 0 && b.farmCells.length) destroyBuilding(b);
    buildings = buildings.filter(b => b.hp > 0);
  }

  // Tái tạo tài nguyên (bụi quả + ruộng)
  for (const c of regrowList) {
    if (c.amount < c.max) c.amount = Math.min(c.max, c.amount + c.regrow);
  }

  // Đức tin hồi. Mỗi Đền thờ đang đứng góp thêm — đây là sợi dây duy nhất nối
  // hành vi của bộ lạc với QUYỀN LỰC CỦA NGƯỜI XEM: thế giới càng sùng đạo thì
  // Chúa Tể càng can thiệp được nhiều.
  if (tick % CONFIG.GOD.FAITH_REGEN_TICKS === 0) {
    let holy = 0;
    for (const b of buildings) {
      if (!b.done || b.hp <= 0) continue;
      if (b.type === 'temple') holy += 0.4;
      else if (b.type === 'shrine') holy += 0.12;
    }
    faith = Math.min(CONFIG.GOD.FAITH_MAX, faith + 1 + holy);
  }

  // Thờ cúng: dâng tế + cất lời khẩn cầu. Chạy SAU vòng kinh tế để lời cầu đọc
  // đúng tình cảnh của tick này (đói hay chưa đói) chứ không phải của tick trước.
  // Nhịp chậm nhất của cơ chế thờ cúng là 300 tick, nên xét lại mỗi 8 tick là
  // thừa độ phân giải. Đây là loại chi phí dễ lọt lưới nhất: mỗi phần riêng lẻ
  // đều rẻ, nhưng "mỗi tick, cho mỗi bộ lạc" là một hệ số nhân âm thầm.
  if (tick % 8 === 0) for (const t of tribes) if (t.alive) tickWorship(t);
  if (tick % CONFIG.WORSHIP.FAVOUR_INTERVAL === 0) divineFavour();
  autoGodTick();

  updateWonderRace();

  // Kiểm tra diệt vong. Không dùng "còn nhà là còn sống": một bộ lạc mất sạch
  // dân nhưng còn 17 căn nhà thì chỉ là ĐỐNG PHẾ TÍCH — không ai đi kiếm ăn, mà
  // muốn ra dân mới thì phải có nhà chính VÀ đủ lương trả cho một người. Bản đầu
  // dùng luật cũ nên 3 bộ lạc xác sống kéo kỷ nguyên chạy vô nghĩa tới hết giờ.
  for (const t of tribes) {
    if (!t.alive) continue;
    const hasUnit = units.some(u => u.tribeId === t.id);
    const canRecover = buildings.some(b => b.tribeId === t.id && b.type === 'town' && b.done && b.hp > 0)
                       && t.res.food >= CONFIG.UNIT.VILLAGER.cost.food;
    if (!hasUnit && !canRecover || tickCapitalClock(t)) {
      t.alive = false;
      t.diedAtTick = tick;   // thước đo duy nhất của chế độ thủ thành
      t.warTarget = null;
      t.capitalLeft = 0;
      // Nhà cửa của bộ lạc đã diệt vong sụp thành phế tích và biến mất — nếu để
      // lại, lính các bộ lạc khác vẫn kéo tới "công thành" một kẻ đã chết.
      for (const b of buildings) if (b.tribeId === t.id) destroyBuilding(b);
      buildings = buildings.filter(b => b.hp > 0);
      logEvent(TL('☠ {tribe} DIỆT VONG', { tribe: t.name }), '#d05a44', true);
    }
  }

  // fx và thông báo nổi KHÔNG già đi ở đây nữa — chúng già theo thời gian THẬT
  // trong ageEffects(). Một tia chém sống 5 tick từng là 1/120 giây ở tốc độ cũ,
  // tức ngắn hơn một frame: cả một hệ hiệu ứng chiến đấu được vẽ ra mà gần như
  // chưa từng có ai nhìn thấy. Buộc tuổi thọ hiệu ứng vào đồng hồ mô phỏng là
  // chỗ sai gốc, vì hiệu ứng nói chuyện với MẮT, không nói chuyện với luật chơi.
  if (ruins.length && tick % 60 === 0) ruins = ruins.filter(r => tick - r.born < CONFIG.RUIN_LIFETIME);
  // Điểm nóng nguội dần: một trận đánh xong thì camera đạo diễn phải thôi bám nó.
  if (tick % 30 === 0 && hotspots.length) {
    for (const h of hotspots) h.weight *= 0.75;
    hotspots = hotspots.filter(h => h.weight > 0.5 && tick - h.tick < 900);
  }
  if (tick % CONFIG.TERRITORY.RECOMPUTE_INTERVAL === 0) computeTerritory();

  if (tick % CONFIG.CHART_SAMPLE_INTERVAL === 0) sampleHistory();

  checkEraEnd();
}

// ============================================================
// ĐỒNG HỒ MẤT KINH ĐÔ (Phase 3.35) — xem CONFIG.CAPITAL
// ============================================================
// Trả về TRUE khi đồng hồ chạy hết, tức "bộ lạc này phải bị xử thua ngay bây giờ".
// Trả về boolean chứ không tự giết ở trong: khối diệt vong ở simulationTick đã có
// sẵn cả quy trình dọn dẹp (nhà sụp, warTarget, nhật ký), và có HAI đường vào cùng
// một cái chết thì hai đường đó phải gặp nhau ở đúng một chỗ. Bài học "một cờ phải
// đặt ở n chỗ thì sẽ có n-1 chỗ quên" — đã trả giá ở cờ `diedOfAge` của anh hùng.
//
// KHÔNG chạy ở chế độ Thủ Thành: ở đó thước đo là số tick sống sót và các bộ lạc
// không đánh nhau, nên mất kinh đô là do quái — một luật xử thua tự động sẽ cắt
// ngắn chính con số mà cả chế độ sinh ra để đo.
function tickCapitalClock(t) {
  if (gameMode === 'defend') { t.capitalLeft = 0; return false; }
  const C = CONFIG.CAPITAL;
  // Ba trạng thái, không phải hai — và cái thứ ba là chỗ dễ bỏ sót nhất: có kinh
  // đô XONG, có MÓNG kinh đô đang dựng, và không có gì cả.
  let done = false, working = false;
  for (const b of buildings) {
    if (b.tribeId !== t.id || b.type !== 'town' || b.hp <= 0) continue;
    if (b.done) { done = true; break; }
    // "Đang dựng" đo bằng dấu tay thợ chứ không bằng sự tồn tại của cái móng: một
    // móng đứng im 0% suốt 420 tick sẽ bị dỡ (xem abandonDeadSites), nhưng một
    // móng đã 30% mà thợ chết hết thì nằm lại vĩnh viễn — và nếu chỉ hỏi "có móng
    // không" thì nó ĐÓNG BĂNG đồng hồ vĩnh viễn, tức là luật này tự tạo ra một
    // cách chạy rông mới ngay trong lúc xoá cách cũ.
    if (tick - (b.tendedAt || 0) < 60) working = true;
  }
  if (done) {
    if (t.capitalLeft > 0) {
      logEvent(TL('🏯 {tribe} dựng xong kinh đô mới — thoát diệt vong', { tribe: t.name }), t.color, true);
      t.capitalLeft = 0;
    }
    return false;
  }
  if (!t.capitalLeft) {
    t.capitalLeft = C.GRACE;
    logEvent(TL('⏳ {tribe} MẤT KINH ĐÔ — {n} tick để dựng lại, hoặc diệt vong', { tribe: t.name, n: C.GRACE }), '#d05a44', true);
    addHotspot(t.home.x, t.home.y, C.CAMERA_W, TL('{tribe} mất kinh đô', { tribe: t.name }));
    return false;
  }
  // Đang có thợ đứng dựng thì đồng hồ ĐỨNG YÊN. Đếm ngược NGƯỢC (một biến `left`
  // giảm dần) thay vì lưu mốc bắt đầu rồi trừ, chính là để cái đóng băng này viết
  // được bằng một dòng "không làm gì". Lưu mốc thì "đóng băng" phải dịch mốc theo
  // mỗi tick, và mọi cách dịch đều lặng lẽ đổi số tick còn lại — bản đầu của hàm
  // này dịch mốc về WARN_AT và vô tình PHẠT kẻ vừa khởi công mất một nửa thời gian.
  if (working) return false;
  t.capitalLeft--;
  if (t.capitalLeft === C.WARN_AT) {
    logEvent(TL('⏳ {tribe} còn {n} tick để có lại kinh đô', { tribe: t.name, n: C.WARN_AT }), '#d05a44', true);
    addHotspot(t.home.x, t.home.y, C.CAMERA_W, TL('{tribe} sắp diệt vong', { tribe: t.name }));
  }
  return t.capitalLeft <= 0;
}

function sampleHistory() {
  history.ticks.push(tick);
  for (const t of tribes) {
    const pop = units.reduce((n, u) => n + (u.tribeId === t.id ? 1 : 0), 0);
    history.pop[t.id].push(pop);
    history.food[t.id].push(Math.round(t.res.food));
  }
  if (history.ticks.length > CONFIG.CHART_HISTORY) {
    history.ticks.shift();
    for (let i = 0; i < 4; i++) { history.pop[i].shift(); history.food[i].shift(); }
  }
}

function tribeScore(t) {
  const s = t.stats || computeTribeStats(t);
  if (!t.alive) return 0;
  return Math.round(
    s.villagers * 3 + s.soldiers * 5 +
    (s.bcount.town * 25 + s.bcount.house * 6 + s.bcount.farm * 8 + s.bcount.barracks * 15 + s.bcount.tower * 12 +
     s.bcount.workshop * 18 + s.bcount.shrine * 7 + s.bcount.temple * 20 + s.bcount.wonder * 120) +
    t.age * 60 + t.kills * 2 +
    (t.res.food + t.res.wood + t.res.gold + t.res.stone) / 40
  );
}

// Chạy mỗi tick. Dựng lại wonderWatch TỪ ĐẦU thay vì bảo trì nó bằng tay ở các
// điểm sự kiện — nhờ vậy "Kỳ quan bị phá", "bộ lạc chủ diệt vong", "hai Kỳ quan
// cùng tồn tại" đều đúng mà không có dòng nào viết riêng cho từng trường hợp.
// Đây là bài học đắt nhất của Phase 3.1 và 3.3: bản sao trạng thái thì phải đồng
// bộ ở MỌI đường ra, còn dẫn xuất thì không bao giờ lệch.
// ---- Phase 3.35: ĐỒNG HỒ BẮT ĐẦU CHẠY TỪ LÚC ĐẶT MÓNG ----
//
// Trước bản này `wonderWatch` chỉ nhìn thấy Kỳ quan ĐÃ KHÁNH THÀNH. Đo 4 kỷ nguyên:
// từ móng tới khánh thành là 110-125 tick, nên "cả bàn cờ phải phản ứng" luôn bắt
// đầu SAU khi toà nhà đã đứng vững — và ba bộ lạc kia nhận được đúng một mệnh lệnh
// duy nhất: đi phá một công trình 2.600 máu tự hồi máu. Cửa sổ mà kẻ dẫn đầu phải
// phơi mình ra, thứ cả cơ chế sinh ra để tạo, chưa từng tồn tại.
//
// Giờ `phase` phân biệt hai đoạn của cùng một cuộc đua:
//   · 'building' — móng đã đặt, chưa xong. Cả bàn cờ ĐÃ tuyên chiến (tribeBrain
//     đọc `wonderWatch.tribeId`), quân dồn thẳng vào công trường (warField gieo
//     mầm từ đúng toà nhà đó), nhưng chưa có đồng hồ thắng nào chạy.
//   · 'holding' — đã khánh thành, HOLD_TICKS bắt đầu đếm.
// Một trường thay vì hai biến toàn cục, vì mọi chỗ đọc đều cần biết CẢ HAI điều
// (ai đang xây, và đã tới đoạn nào) — tách ra là mở đường cho hai nguồn sự thật.
//
// Ưu tiên: toà ĐÃ KHÁNH THÀNH luôn thắng toà đang xây, và trong cùng một nhóm thì
// toà tới trước thắng. Không có luật này thì một bộ lạc đặt móng thứ hai ở góc bản
// đồ có thể kéo cả bàn cờ rời khỏi cái Kỳ quan đang đếm ngược tới chiến thắng.
function updateWonderRace() {
  if (gameMode === 'defend') { wonderWatch = null; return; }
  let lead = null, site = null;
  for (const b of buildings) {
    if (b.type !== 'wonder' || b.hp <= 0) continue;
    if (!tribes[b.tribeId] || !tribes[b.tribeId].alive) continue;
    if (!b.done) {
      // Móng sớm nhất — cùng một luật "kẻ tới trước" với nhánh khánh thành.
      if (!site || b.id < site.id) site = b;
      continue;
    }
    if (b.hp < b.maxHp) b.hp = Math.min(b.maxHp, b.hp + CONFIG.WONDER.HEAL);
    // Toà nào khánh thành TRƯỚC thì đồng hồ của nó gần điểm thắng hơn — đó mới là
    // toà mà cả bàn cờ phải phản ứng.
    if (!lead || b.wonderDoneAt < lead.wonderDoneAt) lead = b;
  }
  if (lead) {
    wonderWatch = { buildingId: lead.id, tribeId: lead.tribeId, doneAt: lead.wonderDoneAt, phase: 'holding', progress: 1 };
    if (tick - lead.wonderDoneAt >= CONFIG.WONDER.HOLD_TICKS) wonderWinnerTribe = lead.tribeId;
  } else if (site) {
    wonderWatch = { buildingId: site.id, tribeId: site.tribeId, doneAt: null, phase: 'building',
                    progress: clamp(site.progress / site.buildTicks, 0, 1) };
  } else {
    wonderWatch = null;
  }
}

function checkEraEnd() {
  if (eraState !== 'playing') return;
  // Thắng bằng Kỳ quan cắt ngang mọi luật khác — kể cả khi ba bộ lạc kia vẫn còn
  // sống khoẻ. Đó chính là điểm của nó.
  if (wonderWinnerTribe >= 0) { endEra(); return; }
  const alive = tribes.filter(t => t.alive);
  // Thủ thành: bộ lạc KHÔNG đánh nhau, nên "còn đúng 1 bên sống" không phải là
  // kết thúc — đó là chuyện bình thường và ván vẫn tiếp diễn. Ván chỉ hết khi
  // quái vật quét sạch tất cả. Điểm số chính là số tick sống được.
  if (gameMode === 'defend') {
    if (alive.length === 0 || tick >= CONFIG.ERA.MAX_TICKS) endEra();
    return;
  }
  if (alive.length <= 1 || tick >= CONFIG.ERA.MAX_TICKS) endEra();
}

// Ở chế độ thủ thành, thước đo là THỜI GIAN SỐNG SÓT, không phải bảng điểm xây
// dựng. Nhân 100.000 để tick sống sót áp đảo tuyệt đối; tribeScore chỉ còn là
// tiêu chí phụ khi hai bộ lạc cùng trụ tới lúc hết giờ.
function defendScore(t) {
  return (t.alive ? tick : t.diedAtTick) * 100000 + tribeScore(t);
}

function endEra() {
  eraState = 'ended';
  const defend = gameMode === 'defend';
  for (const t of tribes) computeTribeStats(t);
  const ranked = tribes.slice().sort((a, b) => defend ? defendScore(b) - defendScore(a) : tribeScore(b) - tribeScore(a));
  // Thắng bằng Kỳ quan ĐÈ LÊN bảng điểm: kẻ giữ được Kỳ quan là người thắng kể cả
  // khi điểm xây dựng của họ thua. Nếu vẫn xếp theo điểm thì cả cơ chế chỉ còn là
  // một cách kết thúc sớm, chứ không phải một con đường chiến thắng thứ hai.
  const winner = (!defend && wonderWinnerTribe >= 0) ? tribes[wonderWinnerTribe] : ranked[0];
  const survived = winner.alive ? tick : winner.diedAtTick;
  if (defend && tick > survivalRecord) survivalRecord = tick;
  // LÝ DO THẮNG cất thành {kind, ...} chứ không thành câu, vì eraHistory giữ nó
  // lại và bảng Biên niên sử đọc ra hàng chục kỷ nguyên sau. Ghép sẵn thành câu
  // thì mỗi dòng sử mang ngôn ngữ của lúc nó được ghi, và sau vài lần bấm L thì
  // bảng biên niên là một bản song ngữ lẫn lộn không ai đọc được. Xem reasonText().
  const reason = defend
    ? { kind: 'survive', ticks: survived, waves: waveNumber }
    : wonderWinnerTribe >= 0 ? { kind: 'wonder' }
    : tribes.filter(t => t.alive).length <= 1 ? { kind: 'unify' } : { kind: 'lead' };

  eraHistory.unshift({
    era, winner: winner.name, color: winner.color, reason, tick,
    score: tribeScore(winner), age: winner.age,
    policy: Object.assign({}, winner.policy)
  });
  if (eraHistory.length > 12) eraHistory.pop();
  logEvent(defend
    ? TL('★ Kỷ nguyên {era} kết thúc — cả bốn bộ lạc bị quét sạch ở tick {tick} (đợt {wave}). Trụ lâu nhất: {tribe}, {ticks} tick.',
        { era, tick, wave: waveNumber, tribe: winner.name, ticks: survived })
    : TL('★ Kỷ nguyên {era} kết thúc — {tribe} {reason}', { era, tribe: winner.name, reason: () => reasonText(reason) }), '#d8a544');

  // Anh hùng đáng nhớ nhất kỷ nguyên — xét cả những người đã chết lẫn người còn
  // đứng lúc màn hạ. Một dòng biên niên sử kiểu này làm cả kỷ nguyên có nhân vật
  // chính, thay vì chỉ có một bảng điểm.
  let fame = null;
  const consider = (name, t, kills, razed, lifespan) => {
    const sc = kills + razed * 8;
    if (sc > 0 && (!fame || sc > fame.sc)) fame = { sc, name, t, kills, razed, lifespan };
  };
  for (const t of tribes) {
    for (const r of t.heroLine.history) {
      consider(T('{dynasty} đời {gen}', { dynasty: t.heroLine.dynasty, gen: r.gen }), t, r.kills, r.razed, r.lifespan);
    }
  }
  for (const u of units) {
    if (u.type === 'hero') consider(u.name, tribes[u.tribeId], u.heroKills, u.heroRazed, tick - u.born);
  }
  if (fame) {
    logEvent(TL('🏅 Anh hùng lừng danh nhất: {hero} ({tribe}) — {kills} mạng, {razed} công trình, sống {life} tick',
      { hero: fame.name, tribe: fame.t.name, kills: fame.kills, razed: fame.razed, life: fame.lifespan }), fame.t.color, true);
  }

  showEraCard(winner, reason);
  eraBannerFrames = CONFIG.ERA.BANNER_FRAMES;
  running = false;
}

// Chọn lọc giữa các kỷ nguyên: policy của bộ lạc thắng được giữ nguyên 1 bản +
// nhân bản đột biến 2 bản, cộng 1 bản hoàn toàn ngẫu nhiên. Bản random giữ cho
// quần thể chiến lược không bị hội tụ sớm về 1 kiểu chơi duy nhất (mất đa dạng
// = không còn tiến hoá được nữa).
function nextEraPolicies() {
  const ranked = tribes.slice().sort((a, b) => tribeScore(b) - tribeScore(a));
  // PHẢI dùng đúng người thắng mà endEra đã công bố. Nếu chỗ này vẫn xếp thuần
  // theo tribeScore thì một bộ lạc thắng bằng Kỳ quan sẽ được xướng tên trên thẻ
  // tổng kết nhưng KHÔNG được truyền lại chiến lược — tức là con đường chiến thắng
  // mới hoàn toàn vô hình đối với chọn lọc, và gen wonderDrive sẽ chỉ trôi tự do
  // y như `aggression` ở chế độ thủ thành. Lỗi kiểu này không làm gì hỏng ngay:
  // nó chỉ lặng lẽ khiến cả cơ chế không tiến hoá được, suốt hàng chục kỷ nguyên.
  const winner = (gameMode !== 'defend' && wonderWinnerTribe >= 0) ? tribes[wonderWinnerTribe] : ranked[0];
  const runnerUp = ranked.find(t => t !== winner) || winner;
  const label = `K${era}·${winner.name}`;
  const out = [];
  // DÒNG DÕI ghi thành {base, kind} chứ không phải một chuỗi đã ghép sẵn: phần
  // `base` là tên riêng (K3·Xích Long) nên không dịch, còn `kind` là một trong
  // bốn từ có bản dịch. Ghép sẵn ở đây thì cả chuỗi bị đông cứng vào state lúc
  // gieo kỷ nguyên, và đổi ngôn ngữ giữa ván sẽ để lại "(đột biến)" trên một
  // giao diện tiếng Anh cho tới hết kỷ nguyên. Xem lineageText().
  const keep = Object.assign({}, winner.policy); keep.__lineage = { base: label, kind: 'orig' };
  const m1 = mutatePolicy(winner.policy); m1.__lineage = { base: label, kind: 'mut' };
  const m2 = mutatePolicy(runnerUp.policy); m2.__lineage = { base: `K${era}·${runnerUp.name}`, kind: 'mut' };
  const rnd = randomPolicy(); rnd.__lineage = { kind: 'rand' };

  // Gen anh hùng cũng được thừa kế qua kỷ nguyên, nhưng KHÁC policy ở một điểm:
  // không có bản "nguyên bản" nào cả — startEra luôn đột biến từ hạt giống. Vì
  // dòng dõi anh hùng còn tự leo đồi cả chục đời NGAY TRONG kỷ nguyên mới, giữ
  // nguyên si điểm xuất phát chẳng thêm thông tin gì, mà lại làm cả bốn bộ lạc
  // khởi hành từ một điểm giống hệt nhau.
  const bestHero = (t) => (t.heroLine.best ? t.heroLine.best.genes : t.heroLine.genes);
  keep.__heroSeed = bestHero(winner);
  m1.__heroSeed = bestHero(winner);
  m2.__heroSeed = bestHero(runnerUp);
  // rnd cố ý KHÔNG có hạt giống -> gen anh hùng ngẫu nhiên hoàn toàn, giữ đa dạng.

  out.push(keep, m1, m2, rnd);
  // Xáo vị trí để "bộ lạc thắng" không luôn nằm ở slot màu cũ.
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function beginNextEra() {
  const policies = nextEraPolicies();
  era++;
  hideEraCard();
  startEra(policies);
  running = true;
  setPauseUI(true);
}

// ============================================================
// Quyền năng chúa tể
// ============================================================
// ============================================================
// CÂN BẰNG LẠI, PHASE 3.30 — và thước đo dùng để cân
// ============================================================
// Đức Tin vào ~1 điểm mỗi 20 tick cộng 2 điểm mỗi lần dâng tế, trần 100. Nghĩa là
// người xem ra quyết định "tiêu vào đâu" khoảng mỗi 400-600 tick. Bảng giá cũ
// (15/20/25/30/35) trải quá hẹp trên một cái ví như thế: chênh lệch 15 so với 35
// không đủ để một lựa chọn nào thật sự PHẢI nhịn cho lựa chọn khác.
//
// Thước đo dùng ở đây là "một điểm Đức Tin đổi được bao nhiêu", và ba nhóm phải
// nằm ở ba bậc rõ rệt:
//   · SỬA CẢNH VẬT (Mưa Lành, Rừng Mọc) — rẻ, hiệu lực dàn đều, không đổi ai
//     đang thắng. Đây là nút bấm thường xuyên.
//   · ĐÁNH VÀO MỘT BỘ LẠC (Sét Trời, Dịch Bệnh, Ban Phước) — trung bình, đổi
//     ngay cán cân giữa hai bên nhưng thế giới trở lại hình dạng cũ sau đó.
//   · ĐỔI CẢ VÁN CỜ (Thiên Ma) — đắt gần trọn cái ví, và nó để lại một VẬT THỂ
//     trên bản đồ chứ không phải một hiệu ứng.
// Ban Phước là thứ bị chỉnh mạnh nhất: 35 Đức Tin đổi lấy 750 tài nguyên là món
// hời nhất bảng theo mọi cách tính, nên nó lên 42 và phần thưởng đổi thành phần —
// bớt vàng, thêm ĐÁ, thứ mà bức tường mới vừa biến thành nút thắt thật.
// ============================================================
// HỆ SỐ THEO ĐỒNG HỒ KỶ NGUYÊN — MỘT hàm cho cả Thiên Ma lẫn năm quyền năng kia
// ============================================================
// Hai cái ramp có hai bộ hằng số riêng (chúng phải khác nhau: một cái đo sức một con
// quái, một cái đo sức một cú click) nhưng chỉ được có MỘT công thức. Bản 3.32 đã
// trả giá cho bài học ngược lại — "hai công thức cùng tả một đường cong" cắn hai lần
// trong cùng một hình vẽ — và ở đây rủi ro còn cao hơn vì con số không nằm im trong
// CONFIG mà phụ thuộc `tick`, nên hai đường tính sẽ lệch nhau ngay tại tick đầu tiên
// có ai đó sửa một hằng số.
//
// `atTick` cho phép hỏi "nếu bấm BÂY GIỜ thì thế nào" — bảng hint hỏi câu đó mỗi lần
// người xem rê chuột lên nút, và nó phải hỏi được mà không cần hiệu ứng nào tồn tại.
function eraRamp(R, atTick) {
  const t = clamp((atTick === undefined ? tick : atTick) / R.PEAK_TICK, 0, 1);
  return R.START + (R.PEAK - R.START) * t;
}

// Hệ số của NĂM quyền năng thường. Tách thành hàm riêng chứ không gọi thẳng eraRamp ở
// tám chỗ dùng: chỗ gọi không được phép biết nó đọc bảng nào.
function godPower(atTick) { return eraRamp(CONFIG.GOD.RAMP, atTick); }

// Bán kính đi theo CĂN của hệ số — xem chú thích CONFIG.GOD.RAMP để biết vì sao
// (diện tích phải lớn lên đúng bằng hệ số, không phải bằng bình phương của nó).
function godRadius(base, pow) { return base * Math.sqrt(pow); }

// Bộ chỉ số ĐÃ NHÂN của từng quyền năng. Ba hàm nhỏ chứ không phải ba biểu thức
// chép ở sáu chỗ (hint · apply · nhật ký của mỗi quyền năng): đó chính là cách bảng
// hint của Thiên Ma từng quảng cáo 5.200 máu cho một con quái 9.000 máu.
function godStrike(atTick) {
  const S = CONFIG.GOD.STRIKE, pow = godPower(atTick);
  return { pow, unit: Math.round(S.unit * pow), build: Math.round(S.build * pow), r: godRadius(S.r, pow) };
}
function godGift(atTick) {
  const G = CONFIG.GOD.GIFT, pow = godPower(atTick);
  return { pow, food: Math.round(G.food * pow), wood: Math.round(G.wood * pow),
           stone: Math.round(G.stone * pow), gold: Math.round(G.gold * pow) };
}
function godPlagueFrac(atTick) {
  const P = CONFIG.GOD.PLAGUE_FRAC;
  const t = clamp((atTick === undefined ? tick : atTick) / CONFIG.GOD.RAMP.PEAK_TICK, 0, 1);
  return P[0] + (P[1] - P[0]) * t;
}
function rainRadius(atTick) { return godRadius(18, godPower(atTick)); }

// Duyệt những ô lương thực mà Mưa Lành rơi ở (x, y) LÚC NÀY sẽ hồi sinh: còn trên
// bản đồ, chưa đầy, nằm trong bán kính. `visit` trả về true thì dừng sớm. Hàm trả
// về số ô đã duyệt.
// Hai nơi hỏi câu này: `apply` để hồi sinh, và nấc 3 của autoGodTick để biết có ô
// nào không. Trước Phase 3.45 nấc 3 thi triển mà không hỏi, nên 7/20 lần Mưa Lành tự
// động ở kỷ nguyên 1 (hạt giống 1–4, chinh phạt) hồi sinh 0 ô và tiêu 16 Đức Tin vào
// đất trống. Điều kiện nằm ở một chỗ: chép nó sang nấc 3 thì hai bản sẽ lệch nhau ở
// lần đầu tiên có người sửa một vế, và lỗi đất trống quay lại mà không có dòng nào báo.
// Cửa nấc 3 không cần đệm kết quả: nó chỉ hỏi sau cửa ngưỡng Đức Tin và hồi chiêu, và
// chỉ khi kẻ yếu nhất đang đói, nên đo ra 13 lần hỏi (3 lần ra 0 ô) trong 16 kỷ nguyên
// / 426.690 tick. Cả 23 lần gọi hàm này, tính cả apply, tốn tổng 3,9–4,4 ms (hai
// lượt đo cùng hạt giống).
function forEachRainCell(x, y, visit) {
  const R = rainRadius();
  let n = 0;
  for (const c of resourceCells.values()) {
    if (c.type !== 'food' || c.amount >= c.max) continue;
    if (dist(c.x, c.y, x, y) > R) continue;
    n++;
    if (visit(c) === true) break;
  }
  return n;
}

// Tham số thứ tư `major` của apply() quyết định dòng sử có thành THÔNG BÁO NỔI giữa
// bản đồ (kèm 1,1 giây quay chậm khi ≤ 90 tick/s) hay chỉ nằm trong cột nhật ký.
// Trước Phase 3.45 cả năm quyền năng dưới đây đều ghi không cờ, nên một cú bấm Sét
// Trời chỉ để lại một vòng lửa, còn kết quả thì nằm ở cột phải mà người xem không nhìn.
//
// NƠI GỌI bật cờ chứ không phải quyền năng, vì cùng một quyền năng có thể là một cú
// bấm hoặc một lần Chúa Tể tự động xả Đức Tin. Đo bằng mulberry32, hạt giống 1–4,
// chinh phạt, autoGod bật, 4 kỷ nguyên nối tiếp mỗi hạt (16 kỷ nguyên, 426.690 tick),
// sau bản sửa đồng hồ hồi chiêu ở startEra. Toast tính ở 12 tick/s, mỗi logEvent major
// là một toast, và phút thật đã gồm phần quay chậm:
//   - Ban Phước tự động (nấc "Đức Tin sắp tràn") là 1.381/1.429 lần tự thi triển, có ở
//     16/16 kỷ nguyên, 18,0–38,0 lần/10k tick, tức một lần mỗi 26–54 giây thật. Gắn cờ
//     cho nó thì toast mỗi phút thật tăng từ 11,1–18,4 lên 12,8–19,8, và phần thời gian
//     quay chậm tăng từ 17,5–28,5% lên 20,3–30,8%, cho một sự kiện mà chính autoGodTick
//     ghi là "không có việc gấp nào".
//   - Dịch Bệnh tự động 38 lần ở 2/16 kỷ nguyên, Mưa Lành tự động 10 lần ở 4/16. Cả hai
//     đổi cục diện và đã có điểm nóng camera, nên được gắn cờ. Chúng thêm 0–0,15 toast
//     mỗi phút thật ở 15/16 kỷ nguyên; kỷ nguyên còn lại (hạt 1, kỷ nguyên 4) có 35 lần
//     Dịch Bệnh và thêm 0,58, xem chú thích ở nấc 2.
//   - Sét Trời và Rừng Mọc: 0 lần, vì autoGodTick không có nhánh nào gọi chúng.
// Trước bản sửa đồng hồ, kỷ nguyên 2–4 gần như không có lần tự thi triển nào (51 lần
// trong 279.284 tick), nên các con số đo lúc đồng hồ còn kẹt chỉ phản ánh kỷ nguyên 1.
// Với autoGod tắt (mặc định) thì quyền năng chỉ chạy khi bấm, nên cờ không đổi nhịp
// toast của người xem thụ động (7,4–9,9/phút thật, quay chậm 11,8–16,0%, hạt giống 1–4,
// kỷ nguyên 1): mỗi toast thêm vào là phản hồi cho đúng một cú bấm. Đáp lời khẩn cầu
// (grantBlessing) đã có cờ từ trước và giữ nguyên, vì nó khép lại một lời cầu mà người
// xem đã thấy mở ra trên bản đồ.
const GOD_POWERS = [
  {
    id: 'lightning', label: '⚡ Sét Trời', name: 'Sét Trời', tone: 'harm', cost: 24,
    // GETTER, không phải chuỗi dựng sẵn lúc nạp file: từ bản này con số đổi theo
    // `tick`, nên một chuỗi tính một lần ở tick 0 sẽ quảng cáo con số của tick 0
    // suốt cả kỷ nguyên — đúng cái lỗi nhãn-lệch-số đã cắn ở nút Thiên Ma.
    get hint() {
      const S = godStrike();
      return T('Click 1 điểm: gây {unit} sát thương lên mọi quân và {build} lên nhà cửa trong bán kính {r} ô '
        + '(không phân biệt phe). MẠNH DẦN THEO THỜI GIAN — hiện ×{pow}, đỉnh ×{peak} ở tick {peakTick}.',
        { unit: S.unit, build: S.build, r: S.r.toFixed(1), pow: S.pow.toFixed(2),
          peak: CONFIG.GOD.RAMP.PEAK, peakTick: locNum(CONFIG.GOD.RAMP.PEAK_TICK) });
    },
    // 45 -> 75. Ở mức cũ, một phát sét vào giữa đạo quân Thiên Triều không giết
    // nổi một người nào (bộ binh đời 5 có hơn 100 máu): người xem trả 25 Đức Tin
    // để nhìn một vòng lửa rồi mọi thứ tiếp diễn y nguyên. 75 thì nó dọn sạch
    // dân thường và hạ được lính đang bị thương — đủ để phát sét là một QUYẾT
    // ĐỊNH, chưa đủ để nó thay thế một trận đánh. Từ 3.34, 75 là con số ở hệ số
    // 1,0 (tick ~4.700) chứ không còn là con số của cả kỷ nguyên.
    // Đếm cái phát sét THẬT SỰ hạ được, để dòng sử báo kết quả chứ không chỉ báo hệ số.
    // Bản cũ ghi "(×1,00)" — một con số người xem đã đọc ở bảng hint trước khi bấm, nên
    // toast chẳng xác nhận được gì. Mọi số khác quanh Sét Trời là số học từ bảng máu;
    // đây là chỗ duy nhất đếm được số mạng trong ván thật.
    apply(x, y, tribe, major) {
      const S = godStrike();
      let dead = 0, razed = 0;
      for (const u of units) {
        if (dist(u.x, u.y, x, y) > S.r) continue;
        if (u.hp > 0 && u.hp <= S.unit) dead++;
        u.hp -= S.unit;
      }
      for (const b of buildings) {
        if (dist(b.x, b.y, x, y) > S.r + b.size) continue;
        if (b.hp > 0 && b.hp <= S.build) razed++;
        b.hp -= S.build;
      }
      // TƯỜNG cũng phải chịu sét. Nó không nằm trong `buildings` (xem wallCells), nên
      // vòng ngay trên bỏ sót nó — cùng cái sót đã làm máy bắn đá không bắn được
      // tường. Một tia sét chẻ đôi thành luỹ là hình ảnh mà quyền năng này hứa hẹn.
      //
      // Hạ máu rồi PHẢI gọi onWallBreached khi nó về 0, chứ không được trừ suông như
      // vòng `buildings` ngay trên. Hai loại vật này dọn xác ở hai chỗ khác nhau:
      // công trình chết được vòng lọc cuối tick nhặt, còn ô tường thì KHÔNG bị xoá
      // khỏi Map bao giờ — thứ đánh dấu nó đang thủng là `downUntil`, và chỉ
      // onWallBreached đặt trường đó. Trừ suông thì `downUntil` giữ giá trị cũ (đã
      // qua), nên vòng tự vá ở tickWalls thấy `tick >= w.downUntil` NGAY TICK SAU và
      // dựng lại bức tường tức thì: người xem thấy sét đánh trúng thành, thành không
      // đổ, và không có một dòng lỗi nào để lần theo.
      const wr = Math.ceil(S.r);
      let wallHit = 0, wallDown = 0;
      for (let dx = -wr; dx <= wr; dx++) for (let dy = -wr; dy <= wr; dy++) {
        const w = wallCells.get((x + dx) + ',' + (y + dy));
        if (!w || w.hp <= 0 || dist(w.x, w.y, x, y) > S.r) continue;
        w.hp -= S.build;
        w.hitTick = tick;
        wallHit++;
        // 'god': onWallBreached làm đủ phần trạng thái nhưng không ghi dòng "Quái vật…",
        // vì dòng sử ngay dưới đã đếm số ô thủng (xem chú thích ở onWallBreached).
        if (w.hp <= 0) { onWallBreached(w, null, 'god'); wallDown++; }
      }
      addFx({ type: 'bolt', x, y, life: 14, maxLife: 14, seed: tick % 97 });
      addFx({ type: 'boom', x, y, life: 22, maxLife: 22, r: S.r });
      addHotspot(x, y, 8, TL('Sét của Chúa Tể'));
      // Ô tường đếm RIÊNG, không cộng vào "công trình đổ": ô tường thủng tự dựng lại
      // sau WALL.RUBBLE tick, còn công trình đổ thì mất hẳn. Khi sét trúng tường thì
      // câu mở đầu bằng bức tường, vì câu mở bằng "0 mạng, 0 công trình đổ" sẽ được
      // đọc thành một phát hụt, trong khi đòn vừa rơi trọn vào tường thành.
      // Hệ số ×pow không còn trong câu: người bấm đã đọc nó ở bảng hint ngay trước đó.
      logEvent(wallHit
        ? TL('⚡ Sét đánh vào tường thành: {hit} ô trúng, {down} ô thủng · {dead} mạng · {razed} công trình đổ',
            { hit: wallHit, down: wallDown, dead, razed })
        : TL('⚡ Chúa Tể giáng sét: {dead} mạng, {razed} công trình đổ', { dead, razed }),
        '#d8a544', major);
    }
  },
  {
    id: 'rain', label: '🌧 Mưa Lành', name: 'Mưa Lành', tone: 'grow', cost: 16,
    get hint() {
      const pow = godPower();
      return T('Click 1 điểm: mọi bụi quả và ô ruộng CÒN SỐNG trong bán kính {r} ô đầy lại tức thì. '
        + 'Ô đã bị hái CẠN thì đã biến mất khỏi bản đồ — mưa không gọi lại được, nên đây là quyền năng '
        + 'phải bấm TRƯỚC khi ruộng quả tàn. Bán kính mạnh dần theo thời gian (hiện ×{pow}).',
        { r: rainRadius().toFixed(1), pow: pow.toFixed(2) });
    },
    // ĐỌC resourceCells, KHÔNG đọc regrowList — và đây là một lỗi im lặng đã sống
    // suốt từ Phase 3.25. `regrowList` chỉ chứa ô có `regrow > 0`, mà bản 3.25 đặt
    // MAP.BERRY_REGROW = 0 để làm lương thực hữu hạn: từ tick ấy trở đi, KHÔNG MỘT
    // BỤI QUẢ NÀO còn nằm trong danh sách này. Quyền năng vẫn chạy, vẫn ghi nhật ký,
    // vẫn quảng cáo "bụi quả/ruộng" trong bảng hint — và suốt hai bản nó chỉ chạm
    // được vào ruộng, thứ vốn đã tự đầy lại. Một cơ chế đúng cú pháp, chạy được, và
    // không ai từng thấy nó làm cái nó nói.
    //
    // Sau khi sửa thì đây là quyền năng CHỐNG lại chính luật hữu hạn của 3.25, nên
    // nó phải có một giới hạn ĂN KHỚP với luật đó: ô hái cạn bị removeResource xoá
    // hẳn khỏi bản đồ, nên mưa không hồi sinh được cái đã mất. Đó không phải một
    // ngoại lệ kỹ thuật — nó là cả sức nặng của quyền năng này: một cơn mưa đúng lúc
    // giữ được cả cánh đồng, một cơn mưa muộn thì rơi xuống đất trống.
    apply(x, y, tribe, major) {
      let gained = 0;
      const n = forEachRainCell(x, y, (c) => { gained += c.max - c.amount; c.amount = c.max; });
      addFx({ type: 'boom', x, y, life: 26, maxLife: 26, r: rainRadius() });
      logEvent(TL('🌧 Mưa lành hồi sinh {n} ô lương thực (+{gain} lương)', { n, gain: Math.round(gained) }), '#63b4ad', major);
    }
  },
  {
    id: 'forest', label: '🌲 Rừng Mọc', name: 'Rừng Mọc', tone: 'grow', cost: 12,
    get hint() {
      const pow = godPower();
      return T('Click 1 điểm: mọc thêm 1 khu rừng (gỗ mới, đồng thời chặn đường + chặn tầm nhìn) '
        + 'bán kính {r} ô. Mạnh dần theo thời gian (hiện ×{pow}) — về cuối kỷ nguyên đủ rộng để bịt '
        + 'một hướng tiến quân.', { r: godRadius(7, pow).toFixed(1), pow: pow.toFixed(2) });
    },
    apply(x, y, tribe, major) {
      const R = godRadius(7, godPower());
      let n = 0;
      scatterCluster(x, y, R, 2, 0.6, (px, py) => { if (addResource(px, py, 'wood', CONFIG.MAP.WOOD_PER_TREE)) n++; });
      logEvent(TL('🌲 Chúa Tể gieo {n} gốc cây', { n }), '#5aa07c', major);
    }
  },
  {
    id: 'bless', label: '✨ Ban Phước', name: 'Ban Phước', tone: 'gift', cost: 42, needTribe: true,
    get hint() {
      const g = godGift();
      return T('Click 1 quân/nhà: bộ lạc đó nhận +{food} lương, +{wood} gỗ, +{stone} đá, +{gold} vàng. '
        + 'Mạnh dần theo thời gian (hiện ×{pow}) — một cái kho cuối kỷ nguyên lớn gấp hàng chục lần cái kho '
        + 'đầu kỷ nguyên, nên một món quà đứng yên là một món quà tan biến.',
        { food: g.food, wood: g.wood, stone: g.stone, gold: g.gold, pow: g.pow.toFixed(2) });
    },
    // Dòng sử ghi bốn khoản ĐÃ CỘNG vào kho thay cho hệ số ×pow: hệ số là con số người
    // bấm vừa đọc ở bảng hint, còn bốn khoản này là thứ bộ lạc thật sự nhận. Kho không
    // có trần nên khoản đã cộng đúng bằng godGift(); nếu sau này kho có trần thì phải
    // đếm chênh lệch trước/sau ở đây, không được báo lại con số danh nghĩa.
    apply(x, y, tribe, major) {
      const g = godGift();
      tribe.res.food += g.food; tribe.res.wood += g.wood; tribe.res.stone += g.stone; tribe.res.gold += g.gold;
      logEvent(TL('✨ {tribe} nhận thiên ân: +{food} lương, +{wood} gỗ, +{stone} đá, +{gold} vàng',
        { tribe: tribe.name, food: g.food, wood: g.wood, stone: g.stone, gold: g.gold }), tribe.color, major);
    }
  },
  {
    id: 'plague', label: '☠ Dịch Bệnh', name: 'Dịch Bệnh', tone: 'harm', cost: 34, needTribe: true,
    get hint() {
      return T('Click 1 quân/nhà: mọi quân của bộ lạc đó mất {now}% máu tối đa. Nặng dần theo thời gian '
        + '({lo}% đầu kỷ nguyên → {hi}% ở tick {peakTick}).',
        { now: Math.round(godPlagueFrac() * 100), lo: Math.round(CONFIG.GOD.PLAGUE_FRAC[0] * 100),
          hi: Math.round(CONFIG.GOD.PLAGUE_FRAC[1] * 100), peakTick: locNum(CONFIG.GOD.RAMP.PEAK_TICK) });
    },
    // TỈ LỆ, nên nó KHÔNG nhân hệ số godPower — xem chú thích CONFIG.GOD.RAMP: một
    // phân số của máu tối đa đã tự leo theo thế giới rồi, nhân thêm lần nữa là leo
    // hai lần và tới cuối kỷ nguyên nó sẽ vượt 100%, tức là một cú click xoá sạch
    // quân đội của một bộ lạc. Đường ramp riêng, hẹp hơn nhiều, nội suy thẳng giữa
    // hai đầu PLAGUE_FRAC: 30% -> 62%. Ở đầu dải nó là một đòn làm suy yếu, ở cuối
    // dải nó vẫn không giết ai đang đầy máu — nó chỉ khiến trận đánh kế tiếp thua.
    apply(x, y, tribe, major) {
      const frac = godPlagueFrac();
      let n = 0;
      for (const u of units) if (u.tribeId === tribe.id) { u.hp -= u.maxHp * frac; n++; }
      logEvent(TL('☠ Dịch bệnh càn quét {tribe} ({n} người, −{pct}% máu)', { tribe: tribe.name, n, pct: Math.round(frac * 100) }), tribe.color, major);
    }
  },
  {
    id: 'worldboss', label: '🐉 Thiên Ma', name: 'Thiên Ma', tone: 'harm', cost: 75,
    // Dòng này ĐỌC TỪ CONFIG chứ không chép tay, và nó phải thế vì bản chép tay đã
    // lệch một lần rồi: nó quảng cáo "5.200 máu" suốt từ 3.30 trong khi con quái
    // thật có 9.000 — bộ số bị nâng ở chính bản đó mà cái nhãn thì không ai sửa.
    // Một lời quảng cáo sai về quyền năng đắt nhất là thứ khiến người xem không bao
    // giờ bấm nút thứ hai.
    // GETTER, không phải một chuỗi dựng sẵn lúc nạp file — và đây là hệ quả trực
    // tiếp của việc con quái nay mạnh dần theo tick. Một chuỗi tính một lần ở tick 0
    // sẽ quảng cáo con số của tick 0 suốt cả kỷ nguyên, tức là đúng cái lỗi chép tay
    // vừa nói ở trên, chỉ khác là lần này nó tự sinh ra chứ không phải do ai quên sửa.
    // `setGodHint(p.hint)` đọc thuộc tính đúng lúc bấm nút, nên chỗ gọi không phải đổi.
    get hint() {
      const S = worldBossScaled();
      const gate = worldBossGate();
      if (gate) return gate;
      return T('Thả một con THIÊN MA ở chính giữa bản đồ (click đâu cũng vậy). NÓ MẠNH DẦN THEO THỜI GIAN — '
        + 'thả lúc này: bậc {rank}, {hp} máu · đòn {atk} (đỉnh ở tick {peakTick}). Đập tường thành như một cỗ '
        + 'máy bắn đá, hành quân tới bộ lạc ĐANG DẪN ĐẦU. Bộ lạc nào ra đòn cuối nhận {food} lương · {wood} gỗ · '
        + '{stone} đá · {gold} vàng, một THÁNH VẬT cấp {tier} và MỘT CẤP NGHIÊN CỨU miễn phí; Chúa Tể được hoàn '
        + '{refund} Đức Tin. Chỉ một con trên bản đồ cùng lúc.',
        { rank: S.rank, hp: locNum(S.hp), atk: Math.round(S.attack),
          peakTick: locNum(CONFIG.WORLD_BOSS.RAMP.PEAK_TICK), food: S.loot.food, wood: S.loot.wood,
          stone: S.loot.stone, gold: S.loot.gold, tier: CONFIG.ITEM.LEVEL_TAG[CONFIG.ITEM.MAX_LEVEL],
          refund: CONFIG.WORLD_BOSS.FAITH_REFUND });
    },
    // `return`, KHÔNG phải gọi rồi bỏ. Thiếu đúng từ khoá này thì cả cơ chế hoàn tiền
    // ở castPower là mã chết — và nó ĐÃ là mã chết từ 3.30 tới giờ: castPower kiểm
    // `apply(...) === false`, mà `apply() { spawnWorldBoss(); }` luôn trả undefined,
    // nên mọi cú click bị từ chối ("đã có một con trên bản đồ rồi") vẫn rút trọn 75
    // Đức Tin. Đo được ở đây: thả boss lúc chưa tới Hoàng Kim → hint hiện đúng câu từ
    // chối, con quái không sinh ra, và Đức Tin vẫn tụt 100 → 25.
    // Chú thích ở castPower mô tả đúng hành vi mong muốn và đã mô tả suốt bốn bản —
    // đúng cái hình dạng "một chú thích đúng nằm cạnh một dòng mã không làm điều nó
    // nói" mà 3.31 đã ghi lại là còn tệ hơn im lặng.
    apply() { return spawnWorldBoss(); }
  }
];

// ============================================================
// THIÊN MA — vòng đời
// ============================================================
// Nó dùng lại NGUYÊN đường ống "quái đi cướp" (raidTribe + assault): bước xuống
// `homeField` của bộ lạc bị nhắm, tầm phát hiện hẹp nên nó hành quân chứ không
// đi săn dọc đường. Không viết một AI thứ hai, và đó là lý do cơ chế này rẻ —
// mọi thứ quanh một con quái đang hành quân đã có sẵn và đã được đo.
//
// KHÁC ở đúng một chỗ: `raidUntil` để vô tận. Quái đi cướp bình thường hết hạn
// rồi lê xác về hang; Thiên Ma không có hang để về (lairId -1), nên nếu để nó hết
// hạn thì nó sẽ đứng chôn chân giữa bản đồ — đúng cái ngõ cụt "quái không còn
// mục tiêu nào" đã phải chữa bằng huntSurvivors ở bản trước.
function worldBossAlive() {
  for (const u of units) if (u.type === 'monster' && u.worldBoss && u.hp > 0) return u;
  return null;
}

// Cửa mở của Thiên Ma: phải có ÍT NHẤT MỘT bộ lạc tới CONFIG.WORLD_BOSS.MIN_AGE.
// Trả về null khi cửa đã mở, hoặc một câu giải thích khi chưa — MỘT hàm cho cả ba
// chỗ cần biết (bảng hint, nút bấm, lúc thi hành). Trả CÂU chứ không trả boolean vì
// hai trong ba chỗ đó phải nói ra LÝ DO: một cái nút mờ đi mà không nói vì sao thì
// với người xem nó là một cái nút hỏng, đúng bài học đã ghi cho điều kiện Thiên mệnh
// của Kỳ quan ("một điều kiện không đọc ra được thì với người xem nó không tồn tại").
function worldBossGate() {
  const need = CONFIG.WORLD_BOSS.MIN_AGE;
  let best = 0;
  for (const t of tribes) if (t.alive && (t.age || 1) > best) best = t.age || 1;
  if (best >= need) return null;
  return T('🔒 CHƯA MỞ — Thiên Ma chỉ giáng thế khi thế giới đã đủ lớn để chịu nó: cần ít nhất MỘT bộ lạc '
       + 'tới {need}. Cao nhất hiện giờ là {best}.',
       { need: CONFIG.AGE.NAMES[need], best: CONFIG.AGE.NAMES[best] || '—' });
}

// ============================================================
// HỆ SỐ SỨC MẠNH THEO ĐỒNG HỒ KỶ NGUYÊN
// ============================================================
// MỘT hàm, và mọi thứ về con quái đọc qua nó: bảng hint, dòng nhật ký, chỉ số lúc
// sinh, kho báu lúc chết. Bốn chỗ ấy đã từng lệch nhau một lần rồi ("5.200 máu" ở
// hint trong khi bảng có 9.000), và ở đây nguy cơ còn cao hơn hẳn vì con số không
// còn nằm trong CONFIG mà phụ thuộc `tick` — chép tay công thức ở chỗ thứ hai thì
// hai chỗ sẽ lệch nhau ngay tại tick đầu tiên có ai đó sửa một hằng số.
//
// `atTick` cho phép hỏi "nếu thả BÂY GIỜ thì thế nào" mà không cần con quái tồn tại
// (bảng hint hỏi câu đó mỗi lần người xem rê chuột lên nút).
function worldBossPower(atTick) {
  return eraRamp(CONFIG.WORLD_BOSS.RAMP, atTick);
}

function worldBossRank(pow) {
  const RANKS = CONFIG.WORLD_BOSS.RANKS;
  let name = RANKS[0].name;
  for (const r of RANKS) if (pow >= r.at) name = r.name;
  return name;
}

// Bộ chỉ số ĐÃ NHÂN. Trả về cả `pow` để chỗ gọi không phải tính lại — nếu phải tính
// lại thì đã có hai đường tính, đúng cái vừa nói ở trên.
function worldBossScaled(atTick) {
  const spec = CONFIG.MONSTER.TYPES.worldboss;
  const L = CONFIG.WORLD_BOSS.LOOT;
  const pow = worldBossPower(atTick);
  return {
    pow, rank: worldBossRank(pow),
    hp: Math.round(spec.hp * pow),
    attack: spec.attack * pow,
    // Cỡ vẽ leo CHẬM hơn chỉ số nhiều (0,82 + 0,18·pow, tức 0,93 -> 1,13 giữa hai
    // đầu dải). Cố ý: sprite đã chiếm 4,2 ô, và cho nó leo theo đúng hệ số máu thì
    // con quái đỉnh sẽ rộng 7,3 ô — to hơn chân đế Kỳ quan, đúng cái lỗi "hai hệ số
    // phóng to nhân nhau" vừa phải sửa ở máy bắn đá tại 3.32. Ở đây tôi chỉ cần
    // MẮT ĐỌC RA nó to hơn khi đứng cạnh một con của kỷ nguyên trước, và 1,21 lần
    // là đủ cho việc đó.
    scale: 0.82 + 0.18 * pow,
    loot: {
      food:  Math.round(L.food  * pow), wood:  Math.round(L.wood  * pow),
      stone: Math.round(L.stone * pow), gold:  Math.round(L.gold  * pow)
    }
  };
}

// Bộ lạc bị nhắm = bộ lạc ĐANG DẪN ĐẦU. Xem chú thích CONFIG.WORLD_BOSS để biết
// vì sao không phải bộ lạc gần nhất và không phải ngẫu nhiên.
function worldBossTarget() {
  let best = null;
  for (const t of tribes) {
    if (!t.alive) continue;
    if (!best || tribeScore(t) > tribeScore(best)) best = t;
  }
  return best;
}

function spawnWorldBoss() {
  // Cửa thời đại kiểm ở ĐÂY chứ không chỉ ở nút bấm: `apply` là cửa duy nhất mà mọi
  // đường thả đi qua, còn cái nút chỉ là một trong số đó. Trả về false thì castPower
  // KHÔNG trừ Đức Tin (xem chú thích ở castPower — thứ tự ấy được viết ra chính vì
  // Thiên Ma là quyền năng đầu tiên biết từ chối, và giờ nó có hai lý do để từ chối).
  const gate = worldBossGate();
  if (gate) { setGodHint(gate); return false; }
  if (worldBossAlive()) { setGodHint(T('Đã có một Thiên Ma trên bản đồ rồi.')); return false; }
  const cx = Math.floor(CONFIG.GRID_WIDTH / 2), cy = Math.floor(CONFIG.GRID_HEIGHT / 2);
  // Hang giả cấp 1 — cùng thủ thuật mà splitMonster đang dùng, nên chỉ số lấy
  // thẳng từ bảng TYPES với statMult 1,0 chứ không bị nhân theo cấp hang nào.
  const u = spawnMonster({ id: -1, x: cx, y: cy, tier: 1, spawnedTotal: 0 }, 'worldboss');
  u.lairId = -1; u.lairX = cx; u.lairY = cy; u.roam = 9999;
  u.worldBoss = true;
  u.assault = true;
  u.raidUntil = Infinity;
  u.bossRetargetAt = 0;
  // HỆ SỐ ĐÔNG CỨNG NGAY TẠI ĐÂY, vào chính cá thể — không phải một phép nhân đọc
  // lại `tick` mỗi lần dùng. Con quái phải giữ nguyên sức mạnh của cái ngày nó được
  // thả xuống; đọc lại đồng hồ thì một trận đánh kéo dài 900 tick sẽ có con quái
  // KHOẺ DẦN LÊN trong lúc đang bị vây, và không một dòng nào trên màn hình nói ra
  // điều đó. Đây cùng luật với `u.ageBonus` của anh hùng: hệ số thời điểm ra đời.
  const S = worldBossScaled();
  u.bossPow = S.pow;
  u.bossRank = S.rank;
  u.maxHp = S.hp; u.hp = S.hp;
  u.attack = S.attack;
  u.threat = CONFIG.MONSTER.TYPES.worldboss.threat * S.pow;
  // `scale` là trường mà spawnMonster KHÔNG đặt — nó vốn chỉ có ở con sinh ra từ
  // phân đôi. Cả hai chỗ đọc nó đã viết sẵn `|| 1` (drawMonster và spriteBox), nên
  // hình vẽ và hộp bấm cùng phóng to theo đúng một con số. Đây là chỗ mà bài học
  // Phase 3.19 ("ba thứ neo vào ô lưới cùng vỡ khi sprite tràn ra khỏi ô") đã được
  // trả trước: đường ống có sẵn, chỉ cần không dựng một đường thứ hai.
  u.scale = S.scale;
  const t = worldBossTarget();
  u.raidTribe = t ? t.id : -1;
  addFx({ type: 'boom', x: cx, y: cy, life: 40, maxLife: 40, r: 6 });
  addHotspot(cx, cy, 26, TL('THIÊN MA {rank} giáng thế', { rank: () => worldBossRank(S.pow) }));
  logEvent(t ? TL('🐉 THIÊN MA — {rank}, {hp} máu — giáng thế giữa bản đồ, nó đi về phía {tribe}!',
                 { rank: () => worldBossRank(S.pow), hp: () => locNum(S.hp), tribe: t.name })
             : TL('🐉 THIÊN MA — {rank}, {hp} máu — giáng thế giữa bản đồ!', { rank: () => worldBossRank(S.pow), hp: () => locNum(S.hp) }),
           '#b783cc', true);
  return true;
}

// Nhắm lại định kỳ. Chạy trong vòng tick chính, KHÔNG trong tickMonster: nếu để
// trong tickMonster thì nó chỉ chạy khi con quái còn sống và còn được duyệt, mà
// đúng lúc bộ lạc bị nhắm diệt vong là lúc con quái rơi vào nhánh "không có
// trường" và thoát sớm — nhắm lại sẽ không bao giờ tới lượt.
function tickWorldBoss() {
  const u = worldBossAlive();
  if (!u) return;
  const dead = u.raidTribe < 0 || !tribes[u.raidTribe] || !tribes[u.raidTribe].alive;
  if (!dead && tick < u.bossRetargetAt) return;
  u.bossRetargetAt = tick + CONFIG.WORLD_BOSS.RETARGET;
  const t = worldBossTarget();
  if (!t) { u.raidTribe = -1; return; }
  if (t.id === u.raidTribe) return;
  u.raidTribe = t.id;
  u.combatTarget = null;
  logEvent(TL('🐉 Thiên Ma đổi hướng — nó nhắm vào {tribe}', { tribe: t.name }), '#b783cc');
}

// Ra đòn cuối thì được kho báu. Gọi từ dealDamage — cửa duy nhất mà mọi cái chết
// đi qua, đúng chỗ đã dùng cho feedLair và heroRazed. Gọi ở onMonsterDeath thì
// mất người gây ra: hàm đó chạy ở lượt lọc xác cuối tick và không biết ai giết.
function onWorldBossSlain(u, tribeId) {
  faith = Math.min(CONFIG.GOD.FAITH_MAX, faith + CONFIG.WORLD_BOSS.FAITH_REFUND);
  addFx({ type: 'boom', x: u.x, y: u.y, life: 44, maxLife: 44, r: 7 });
  addHotspot(u.x, u.y, 26, TL('THIÊN MA gục ngã'));
  const t = tribeId >= 0 ? tribes[tribeId] : null;
  if (!t) {
    logEvent(TL('🐉 THIÊN MA gục ngã — không bộ lạc nào nhận được kho báu.'), '#b783cc', true);
    return;
  }
  // KHO BÁU ĐỌC HỆ SỐ CỦA CHÍNH CON QUÁI VỪA CHẾT (`u.bossPow`), không gọi lại
  // worldBossScaled(). Hai con số đó khác nhau đúng bằng quãng thời gian nó sống:
  // một con thả ở tick 6.000 mà chết ở tick 9.000 sẽ trả thưởng theo mức 9.000 nếu
  // hỏi lại đồng hồ — tức là bộ lạc được thưởng cho một con quái mạnh hơn con nó
  // vừa đánh. Cùng đúng lý do đã đông cứng hệ số vào cá thể lúc thả.
  const L = CONFIG.WORLD_BOSS.LOOT;
  const pow = u.bossPow || 1;
  const loot = {
    food:  Math.round(L.food  * pow), wood:  Math.round(L.wood  * pow),
    stone: Math.round(L.stone * pow), gold:  Math.round(L.gold  * pow)
  };
  t.res.food += loot.food; t.res.wood += loot.wood; t.res.stone += loot.stone; t.res.gold += loot.gold;
  const up = grantBossSpoilUpgrade(t);
  logEvent(TL('🐉 {tribe} HẠ ĐƯỢC THIÊN MA {rank} — {food} lương · {wood} gỗ · {stone} đá · {gold} vàng về tay họ!',
    { tribe: t.name, rank: () => worldBossRank(u.bossPow || 1), food: loot.food, wood: loot.wood, stone: loot.stone, gold: loot.gold }), t.color, true);
  // Dòng thứ hai, và nó KHÔNG gộp vào dòng trên: hai phần thưởng này chạm vào hai
  // thứ khác hẳn nhau (một cái vào kho, một cái vào cả đạo quân đang đứng), nên gộp
  // lại thành một câu dài là làm mất phần đắt hơn trong hai phần.
  if (up) logEvent(TL('{icon} Chiến lợi phẩm mở ra một bí thuật — {tribe} nhận ngay {line} cấp {lv}',
    { icon: up.icon, tribe: t.name, line: () => CONFIG.UPGRADE.LINES[up.key].label, lv: up.level }), t.color, true);
}

// ============================================================
// MỘT CẤP NGHIÊN CỨU MIỄN PHÍ cho kẻ hạ được Thiên Ma
// ============================================================
// Vì sao đây là phần đáng giá nhất trong ba phần kho báu, dù nó không có một con
// số nào trong bảng LOOT: nâng cấp là thứ DUY NHẤT trong game áp dụng ngay lập tức
// cho cả đạo quân đang sống, kể cả người đang đứng giữa trận (xem applyUpgrade).
// Kho thì tiêu hết trong vài trăm tick, Thánh vật thì rơi lại trên đất theo người
// cầm nó — còn một cấp nâng cấp thì ở lại tới hết kỷ nguyên.
//
// Hai nhánh, theo đúng thứ tự:
//   · ĐANG NGHIÊN CỨU DỞ -> hoàn thành NGAY. Đây là nhánh đúng về mặt kể chuyện
//     (bí thuật cướp được ghép vào đúng cái đang làm dở) và cũng là nhánh trả
//     thưởng đậm nhất, vì bộ lạc đã trả tiền rồi mà chưa nhận hàng.
//   · KHÔNG nghiên cứu gì -> cộng một cấp vào nhánh ĐANG CAO NHẤT trong số nhánh
//     đủ điều kiện. Cố ý không chọn nhánh thấp nhất: bộ lạc đã tự bỏ phiếu bằng
//     tài nguyên cho hướng đi của mình rồi, và phần thưởng phải khuếch đại lựa
//     chọn đó chứ không được lặng lẽ lái nó sang hướng khác.
// Không đủ điều kiện nhánh nào (chưa có công trình chủ quản, hoặc mọi nhánh đã
// trần) thì trả về null và chỉ mất đúng dòng nhật ký thứ hai — không có nhánh dự
// phòng nào cộng bừa, vì "được thưởng một cấp của nhánh mình không xây nổi" là một
// phần thưởng vô hình.
function grantBossSpoilUpgrade(t) {
  if (t.research) {
    const r = t.research;
    t.research = null;
    applyUpgrade(t, r.line, r.level);
    return Object.assign({ level: r.level, key: r.line }, CONFIG.UPGRADE.LINES[r.line]);
  }
  let best = null;
  for (const k of UPGRADE_LINES) {
    if (!upgradeAvailable(t, k)) continue;
    if (!best || t.upgrades[k] > t.upgrades[best]) best = k;
  }
  if (!best) return null;
  const level = t.upgrades[best] + 1;
  applyUpgrade(t, best, level);
  return Object.assign({ level, key: best }, CONFIG.UPGRADE.LINES[best]);
}

function tribeAt(x, y) {
  let best = null, bestD = 6;
  for (const u of units) {
    if (u.tribeId < 0) continue;   // quái vật không có bộ lạc để ban phước/gieo dịch
    const d = dist(u.x, u.y, x, y);
    if (d < bestD) { bestD = d; best = tribes[u.tribeId]; }
  }
  for (const b of buildings) {
    const d = dist(b.x, b.y, x, y) - b.size;
    if (d < bestD) { bestD = d; best = tribes[b.tribeId]; }
  }
  return best;
}

// ============================================================
// CHÚA TỂ TỰ ĐỘNG
// ============================================================
// Bật lên thì Đức Tin được tiêu theo một chính sách CỐ ĐỊNH và đọc được, thay vì
// nằm im tới khi chạm trần 100 rồi lãng phí phần hồi tiếp theo.
//
// Chính sách gồm ba nấc, xếp theo đúng thứ tự ưu tiên:
//   1. ĐÁP LỜI KẺ THÀNH TÂM NHẤT — rẻ nhất và đúng tinh thần nhất.
//   2. GHÌM KẺ DẪN ĐẦU khi nó bỏ xa quá — giữ cho kỷ nguyên còn kịch tính.
//   3. CỨU KẺ SẮP CHẾT — không để một bộ lạc bị xoá khỏi bàn cờ ở tick 3.000.
//
// Vì sao đáng có, ngoài chuyện tiện: nó biến Chúa Tể thành một ÁP LỰC CHỌN LỌC
// ỔN ĐỊNH. Với một người xem thật, gen `piety` chịu một bề mặt chọn lọc thất
// thường (có hôm bạn ban phước, có hôm bạn đi pha cà phê). Với chính sách tự động,
// bề mặt đó cố định và đo được — nên câu hỏi "tín ngưỡng có tiến hoá không" mới
// có thể trả lời bằng số. Bật/tắt nó chính là một phép A/B của cả một áp lực
// chọn lọc, giống hệt cách chế độ thủ thành từng làm với gen `aggression`.
let autoGod = false;
let autoGodThreshold = 60;    // dưới ngưỡng này thì chỉ đáp lời cầu, không tiêu vào quyền năng
let lastAutoGodTick = -9999;
const AUTO_GOD_COOLDOWN = 240;

function autoGodTick() {
  if (!autoGod || eraState !== 'playing') return;

  // --- Nấc 1: đáp lời khẩn cầu, ưu tiên bộ lạc THÀNH TÂM NHẤT ---
  if (faith >= CONFIG.WORSHIP.BLESS_COST) {
    let best = null;
    for (const t of tribes) {
      if (!t.alive || !t.prayer) continue;
      if (!best || t.piety > best.piety) best = t;
    }
    if (best) {
      faith -= CONFIG.WORSHIP.BLESS_COST;
      grantBlessing(best, best.prayer.kind);
      return;
    }
  }

  if (faith < autoGodThreshold || tick - lastAutoGodTick < AUTO_GOD_COOLDOWN) return;

  const alive = tribes.filter(t => t.alive);
  if (alive.length < 2) return;
  const ranked = alive.slice().sort((a, b) => tribeScore(b) - tribeScore(a));
  const lead = ranked[0], second = ranked[1], last = ranked[ranked.length - 1];

  // --- Nấc 2: kẻ dẫn đầu bỏ xa hơn 2,2 lần -> gieo dịch ---
  const plague = GOD_POWERS.find(p => p.id === 'plague');
  if (tribeScore(lead) > tribeScore(second) * 2.2 && faith >= plague.cost && gameMode !== 'defend') {
    faith -= plague.cost;
    // Thông báo nổi (major). Đo (hạt giống 1–4 × 4 kỷ nguyên nối tiếp, 426.690 tick):
    // 38 lần, chỉ ở 2/16 kỷ nguyên. Hạt 1 kỷ nguyên 1 có 3 lần (tick 11.260–11.740),
    // mỗi lần trúng 110–126 người của kẻ dẫn đầu.
    //
    // Hạt 1 kỷ nguyên 4 có 35 lần, và chúng dồn thành một TRÀNG chứ không rải đều. Hai
    // lần đầu (tick 20.688 và 21.420) trúng 158–161 người. 33 lần còn lại, từ tick
    // 21.900 tới 29.900, chỉ trúng 8–35 người và nằm gọn trong 760 giây thật. Từ tick
    // 22.440 nấc này chạy ở đúng sàn hồi chiêu: 30/31 khoảng cách giữa hai lần liền
    // nhau bằng đúng AUTO_GOD_COOLDOWN = 240 tick, khoảng còn lại là 260. Trên cả 34
    // khoảng của kỷ nguyên thì 30/34 bằng 240, trung vị 23 giây thật. Vì vậy từ tick
    // 22.440 người xem gặp một toast Dịch Bệnh mỗi ~23 giây thật cho tới hết kỷ
    // nguyên. Con số "trung bình 85 giây một lần" của bản trước là 2.971 giây thật của
    // cả kỷ nguyên chia cho 35, và nó che tràng này vì 20.000 tick đầu không có lần nào.
    //
    // Vế "bỏ xa 2,2 lần" là một tỉ số và không hỏi kẻ dẫn đầu còn lớn hay không, nên
    // nó vẫn đúng khi kẻ dẫn đầu chỉ còn vài chục người. Xem chú thích trên GOD_POWERS.
    // Tái hiện kỷ nguyên 1 và 4 ở trên: .claude/headless-run.js, hạt 1 (mulberry32),
    // chinh phạt, autoGod bật, 4 kỷ nguyên nối tiếp, probe bọc plague.apply và
    // logEvent. Giây thật tính ở 12 tick/s, và mỗi logEvent major thêm 1,1 giây quay
    // chậm ở 0,3 lần tốc độ (02-state-util.js logEvent, 15-input-boot.js frame).
    plague.apply(lead.home.x, lead.home.y, lead, true);
    addHotspot(lead.home.x, lead.home.y, 7, TL('Dịch bệnh giáng xuống {tribe}', { tribe: lead.name }));
    lastAutoGodTick = tick;
    return;
  }

  // --- Nấc 3: cứu kẻ yếu nhất ---
  // Chỉ mưa khi có ít nhất một ô để hồi sinh, hỏi bằng đúng hàm mà rain.apply dùng.
  // Không có ô nào thì rơi xuống nấc 4, vì 16 Đức Tin đổ xuống đất trống không cứu ai.
  // Đo ở kỷ nguyên 1, hạt giống 1–4: Mưa Lành tự động từ 20 lần (7 lần 0 ô) còn 9 lần
  // (0 lần 0 ô). Phần Đức Tin để dành chảy sang nấc 4 (Ban Phước tự động 292 → 304),
  // KHÔNG sang nấc 1: số lời cầu được đáp 203 → 201. Cả hai bản đều không có lời cầu
  // nào tắt mà chưa được đáp (0/692 trước, 0/829 sau, 16 kỷ nguyên mỗi bản), tức nấc 1
  // thiếu lời cầu chứ không thiếu Đức Tin.
  const rain = GOD_POWERS.find(p => p.id === 'rain');
  if (last.starving && faith >= rain.cost
      && forEachRainCell(last.home.x, last.home.y, () => true) > 0) {
    faith -= rain.cost;
    rain.apply(last.home.x, last.home.y, null, true);   // cứu một bộ lạc đang đói: major như Dịch Bệnh
    addHotspot(last.home.x, last.home.y, 5, TL('Mưa lành cho {tribe}', { tribe: last.name }));
    lastAutoGodTick = tick;
    return;
  }
  if (faith >= CONFIG.GOD.FAITH_MAX - 4) {
    // Đức Tin sắp tràn: phần hồi tiếp theo sẽ mất trắng vì bị chặn trần, nên tiêu
    // là đúng dù không có việc gấp nào.
    // KHÔNG gắn major. Nấc này chạy 18,0–38,0 lần/10k tick ở cả 16/16 kỷ nguyên đo
    // (hạt giống 1–4 × 4 kỷ nguyên), tức gắn cờ là một toast mỗi 26–54 giây thật cho
    // một lần xả Đức Tin chứ không phải một biến cố.
    const bless = GOD_POWERS.find(p => p.id === 'bless');
    if (faith >= bless.cost) {
      faith -= bless.cost;
      bless.apply(last.home.x, last.home.y, last, false);
      lastAutoGodTick = tick;
    }
  }
}

function castPower(id, gx, gy) {
  const power = GOD_POWERS.find(p => p.id === id);
  if (!power || faith < power.cost) return false;
  const x = Math.round(gx), y = Math.round(gy);
  let tribe = null;
  if (power.needTribe) {
    tribe = tribeAt(x, y);
    if (!tribe) { setGodHint(T('Không có bộ lạc nào ở chỗ đó — click vào 1 quân hoặc 1 toà nhà.')); return false; }
  }
  // TRỪ ĐỨC TIN SAU KHI apply THÀNH CÔNG, không phải trước. Thiên Ma là quyền năng
  // đầu tiên có thể TỪ CHỐI thi hành (đã có một con trên bản đồ rồi), và với thứ
  // tự cũ thì cú click bị từ chối vẫn rút trọn 75 Đức Tin — người xem mất gần cả
  // cái ví để đổi lấy một dòng nhắc. `apply` của bốn quyền năng cũ không trả về gì
  // (undefined), nên chỉ `=== false` mới tính là từ chối.
  // `true` = thông báo nổi: dòng sử có con số kết quả là phản hồi cho chính cú bấm,
  // và nó phải hiện ra chỗ người bấm đang nhìn là khung hình, không phải cột phải.
  if (power.apply(x, y, tribe, true) === false) return false;
  faith -= power.cost;
  return true;
}

