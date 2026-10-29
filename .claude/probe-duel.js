// ============================================================
// probe-duel.js — bộ đo đấu tay đôi anh hùng (Phase 3.46)
// ============================================================
// Probe theo giao diện window.__probes của .claude/drive.js. CHỈ ĐỌC trạng thái
// game (không ghi vào object nào của game), không bọc hàm nào: mọi thứ cần đo đã nằm sẵn trong `duelHistory` (game tự
// ghi mỗi trận đã xong) và trong `tribe.heroLine.history` (mỗi đời anh hùng đã chết).
//
// Ghi theo từng kỷ nguyên:
//   · mọi trận đã xong: kết cục, độ dài, ai thách, ai thắng, dũng cảm và sức nặng
//     hai bên lúc vào trận, số đòn của quân ngoài bị vòng danh dự chặn;
//   · mọi đời anh hùng đã chết: tuổi thọ, chết già hay tử trận, số trận thắng,
//     fitness, dũng cảm;
//   · mỗi 100 tick: có trận nào đang diễn ra không (để tính phần thời gian có trận).
//
// Dùng: thêm đường dẫn tệp này vào `probes` của một job headless-run.
// ============================================================
(function () {
  const M = { eras: [], cur: null };
  // Đời anh hùng đã đọc. Giữ trong bộ đo chứ không đánh dấu lên object của game:
  // heroLine.history là trạng thái game sống qua kỷ nguyên, và bộ đo phải chỉ đọc.
  const seen = new WeakSet();

  function newEra() {
    M.cur = { era, samples: 0, activeSamples: 0 };
  }

  function probe() {
    const c = M.cur; if (!c) return;
    c.samples++;
    if (duels.some(d => !d.over)) c.activeSamples++;
  }

  function closeEra() {
    const c = M.cur; if (!c) return;
    c.endTick = tick;
    c.reason = eraHistory[0] && eraHistory[0].reason ? eraHistory[0].reason.kind : '?';
    c.duelEnabled = !!CONFIG.DUEL.ENABLED;
    c.duels = duelHistory.map(d => Object.assign({}, d));
    // Trận còn dang dở lúc kỷ nguyên đóng: ghi riêng, không trộn vào kết cục.
    c.openAtEnd = duels.filter(d => !d.over).length;
    c.heroDeaths = [];
    // heroLine.history là sổ cuộn 40 mục mỗi bộ lạc. Một bộ lạc chết hơn 40 đời trong
    // một kỷ nguyên thì phần đầu bị đè trước khi bộ đo kịp đọc: báo ra thay vì im lặng.
    c.historyFull = tribes.filter(t => t.heroLine && t.heroLine.history.length >= 40).map(t => t.id);
    for (const t of tribes) {
      for (const h of (t.heroLine && t.heroLine.history) || []) {
        // history là sổ cuộn 40 mục xuyên kỷ nguyên; chỉ lấy đời chết trong kỷ này
        // bằng cách đánh dấu đã đọc.
        if (seen.has(h)) continue;
        seen.add(h);
        c.heroDeaths.push({
          tribe: t.id, lifespan: h.lifespan, fitness: h.fitness,
          kills: h.kills, duels: h.duels || 0, brave: h.genes.braveness,
          vigor: h.genes.vigor,
          // MAX_AGE là cửa chết già duy nhất (09-ai-hero.js), nên tuổi thọ chạm trần
          // đúng nghĩa là chết già.
          age: h.lifespan >= CONFIG.HERO.MAX_AGE
        });
      }
    }
    M.eras.push(c);
    M.cur = null;
  }

  function report() {
    return { eras: M.eras };
  }

  window.__probes = window.__probes || [];
  window.__probes.push({ name: 'duel', newEra, probe, closeEra, report });
})();
