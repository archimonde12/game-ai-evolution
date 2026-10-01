# Phase 3.45 — sửa theo đánh giá v3.44

*Viết ngày 2026-10-01 trên nhánh `phase-3.45-sua-theo-danh-gia`, nối tiếp
[docs/danh-gia-v3.44.md](danh-gia-v3.44.md). Mọi con số ghi nguồn tại chỗ. Ngưỡng quyết định
của Phase A và Phase B được viết ra TRƯỚC khi chạy; nguyên văn cùng ba lần sửa đổi nằm ở
phụ lục.*

## 1. Tóm tắt

Phase này làm bốn phần mà bản đánh giá đề xuất: sửa trực tiếp hai lỗi đã ghi cùng Phase C
và Phase E, Phase B, Phase A, và thông báo nổi cho quyền năng. Phase D (kiểm kê cơ chế,
`tribeScore`) không nằm trong phạm vi.

Câu hỏi gốc của dự án nay đã có câu trả lời đầu tiên đo được. Khi Chúa Tể tự động tắt,
gen `piety` bị chọn lọc **kéo xuống** (p = 0,003, còn 0,015 sau hiệu chỉnh Holm cho năm
phép thử), so với một mô hình null giữ nguyên phả hệ thật. Khi Chúa Tể tự động bật thì
`piety` trôi (p = 0,055), nhưng hiệu giữa hai môi trường không có ý nghĩa thống kê
(p = 0,39). Ở tầng anh hùng, `braveness` trôi ở cả hai nhánh, với công suất phát hiện chỉ
khoảng 40% cho một cú kéo cỡ một bước đột biến.

Ván không có đoạn kết là chuyện thật chứ không phải phương sai: 148/300 kỷ nguyên hết giờ
(49,3%), cao xa ngưỡng 10%. Tuy vậy không lý do chặn nào đạt ngưỡng 60% để sửa: chưa tới
Thiên Triều chiếm 48%, chưa hạ đủ kinh đô chiếm 41,9%. Vì vậy Phase B kết thúc mà không đổi
luật nào. "Rò rỉ Thiên Mệnh 12/29" trên bảng NOW hoá ra là tạo tác của cách đếm, vì chỉ
3/449 kinh đô sập vì bị đánh là không ai nhận công.

Trong lúc làm, phép đo tìm ra ba lỗi mà bản đánh giá chưa thấy, và cả ba đã được sửa. Thứ
nhất, giao diện ghi vào trạng thái mô phỏng ở tick 0. Thứ hai, đồng hồ hồi chiêu của Chúa
Tể tự động kẹt từ kỷ nguyên 2. Thứ ba, phước mưa đổ 67,9% lương vào ruộng của kẻ thù.

## 2. Phạm vi và trạng thái

| Phần | Việc | Trạng thái |
|---|---|---|
| Sửa trực tiếp | Vế bụi quả của `grantBlessing` | Xong, mục 3 |
| Sửa trực tiếp | Bộ đo `setTimeout` đóng băng khi pane ẩn | Xong, mục 3 và 4 |
| Phase C | Lý do chặn Kỳ quan lên cột phải | Xong cho Kỳ quan. Phần huy hiệu ⛯ đọc tài nguyên bị bỏ theo đúng điều kiện dừng của Phase C, vì lượt đo 2026-09-04 cho cửa lên đời chỉ chặn 3/16 ván bế tắc |
| Phase E | Smoke test qua `file://` | Xong, mục 4 |
| Phase E | Xoá hai nhánh remote đã merge | **Chưa làm**: cần `git push --delete`, việc bạn tự chạy |
| Thông báo nổi | Toast cho quyền năng | Xong, mục 3 |
| Phase A | Chọn lọc so với nhiễu | Xong, mục 5 |
| Phase B | Ván không có đoạn kết | Xong bằng phép đo, không sửa luật, mục 6 |

## 3. Các bản sửa trong mã

Mỗi bản sửa đi qua ít nhất một người phản biện độc lập tự đo lại số. Nhiều con số dưới đây
là số SAU phản biện, vì phản biện đã bác bỏ một phần số đo của bản sửa đầu.

| Bản sửa | Trước | Sau | Cách đo |
|---|---|---|---|
| `grantBlessing` loại mưa đọc `resourceCells`, chỉ trên lãnh thổ của bộ lạc nhận phước (js/11-tribe-brain.js) | Chạm 0 bụi quả ở 79/79 lượt; 67,9% của 132.562 lương đổ vào ruộng địch; 7/79 lượt kẻ thù nhận trọn 100% | 1.095 bụi quả và 1.775 ô ruộng, 93.379 lương, 100% trên đất mình; ruộng nhà nhận đúng 42.509 lương như cũ | 79 lượt bộ lạc ở hạt 1–4 × 7 thời điểm, mỗi lượt chạy bản cũ và bản mới trên cùng trạng thái |
| `lastAutoGodTick` đặt lại ở `startEra` (js/05-entities.js) | Đồng hồ kẹt ở 12/12 kỷ nguyên 2–4; nấc 2–4 thi triển 1,83 lần/10.000 tick | Kẹt 0/12; 34,3 lần/10.000 tick | Hạt 1–4, autoGod bật, 4 kỷ nguyên nối tiếp |
| Mưa Lành tự động chỉ thi triển khi có ô để hồi sinh, qua một hàm đếm dùng chung `forEachRainCell` (js/12-loop-era.js) | 7/20 lần hồi sinh 0 ô, tức 112 Đức Tin bỏ không | 0/9 | Như trên, kỷ nguyên 1 |
| Toast quyền năng theo nơi gọi | 5/6 quyền năng không có toast | Bấm tay: cả năm có toast. Tự động: Dịch Bệnh và Mưa Lành có, Ban Phước xả Đức Tin thì không, vì nó chạy 33,2 lần/10.000 tick | Đếm `logEvent` major, hạt 1–4 |
| Toast báo kết quả thật | Sét Trời và Ban Phước chỉ báo hệ số ×pow, thứ đã có ở bảng gợi ý | Sét Trời báo số mạng, số công trình đổ và số ô tường riêng; Ban Phước báo bốn khoản tài nguyên đã cộng | Kho đo được khớp từng số với toast |
| `onWallBreached` nhận nguyên nhân `'god'` (js/05-entities.js) | Một phát sét vào cổng sinh tới 3 toast, 2 toast ghi sai tác giả "Quái vật" | Chỉ còn toast của sét | Hạt 2 và 3, ép sét vào cổng |
| Dòng "🏛 Đường tới Kỳ quan" ở đầu cột phải, hiện ở mọi tờ (js/14-ui-panels.js) | Lý do có mặt ở 0/3.753 mẫu bộ-lạc-tick | Chữ đang hiện, đúng nguyên văn `wonderBlock()`, ở 2.019/2.019 và 2.998/2.998 mẫu, cả tiếng Việt lẫn tiếng Anh | Chrome headless, tờ mặc định mở, hạt 1 và 2 |
| Giao diện đọc điểm qua `uiScore()`, không gọi `computeTribeStats` | Một lần dựng bảng ở tick 0 đổi cả người thắng lẫn tick kết thúc của kỷ nguyên 1 | Digest trùng từng byte với lượt không dựng giao diện ở 456/456 và 600/600 mốc | Hạt 1 và 2, dựng đủ năm tờ sau mỗi tick |
| Dòng Kỳ quan sau khi kỷ nguyên kết thúc | "còn 0 tick là thắng" suốt lúc thẻ kỷ nguyên hiện | "Kỳ quan đứng vững — đã thắng kỷ nguyên" | Hạt 1, kỷ nguyên 1 kết thúc ở tick 20.193 |
| `.claude/measure-headless.js` | Chuỗi `setTimeout` dừng im lặng khi pane ẩn | API đồng bộ `step()`; báo `dongBang` và `choStep` thành tiếng | Giả lập đóng băng và bỏ trống `step()` |

Lỗi giao diện ghi trạng thái là phát hiện đáng giá nhất của mục này, vì nó có từ trước
3.45. Mọi lượt đo cũ chạy trong Browser pane với giao diện đang dựng đều đo một quỹ đạo
khác với quỹ đạo của cùng hạt giống không có giao diện. Số đo cũ không sai vì thế, nhưng
chúng không tái hiện được theo hạt giống.

Cây cuối được kiểm là mô phỏng trùng bản mã mà Phase A đã đo. Kết quả trùng ở 12/12 kỷ
nguyên và 312/312 mốc digest, kể cả khi dựng giao diện mỗi 500 tick. Kiểm trên hạt 1–3 ×
autoGod bật/tắt × 2 kỷ nguyên. `I18N.report()` ra 0 khoá thiếu, và smoke đạt 20/20.

## 4. Công cụ mới

| Tệp | Việc | Số đo |
|---|---|---|
| `.claude/smoke.js` | Kiểm tĩnh thứ tự thẻ script, rồi mở game qua `file://` trong Chrome headless | 20 kiểm trong ~7 giây; `--self-test` bắt cả bốn lỗi cấy |
| `.claude/cdp.js` | Điều khiển Chrome qua DevTools Protocol bằng WebSocket có sẵn của Node 24 | 0 tiến trình mồ côi sau SIGINT lẫn SIGKILL |
| `.claude/headless-run.js` | Chạy nhiều Chrome song song, tất định theo hạt giống, ghi dấu vân mã | 0,338 ms/tick một mình; Phase A chạy 600 kỷ nguyên trong 1 giờ 44 phút với 6 Chrome |
| `.claude/drive.js` | Bộ lái trong trang và sổ đăng ký probe | |
| `.claude/probe-selection.js`, `.claude/analyze-selection.js` | Bộ đo và bộ phân tích của Phase A/B | Mọi phép tự kiểm của probe bằng 0 trên 600 kỷ nguyên |
| `.claude/calib-selection.js` | Bộ sinh dữ liệu giả độc lập để hiệu chuẩn bộ phân tích | |

Smoke test đo ra hai điều mà bản đánh giá chưa biết. Thứ nhất, mốc 200 tick mà bản đánh
giá đề xuất không đủ: anh hùng đầu tiên chỉ xuất hiện ở tick 514 tới 3.414 tuỳ hạt giống,
nên một thẻ `09-ai-hero.js` bị xoá lọt qua 200 tick. Smoke vì thế chạy tiếp tới 5.000 tick.
Thứ hai, khi `01e-config.js` nạp trước `01a`, ít nhất ba tệp đọc `CONFIG` lúc nạp
(`02-state-util.js:189`, `05-entities.js:400`, `13-render-terrain.js:27`), chứ không phải
hai như mục 5 của bản đánh giá.

Lớp tĩnh của smoke tồn tại vì có kiểu vỡ không sinh ngoại lệ nào. Khi cho `17-i18n-boot`
nạp trước `16-codex`, game chạy với 0 lỗi, nhưng năm trường của Thư khố không bao giờ được
dịch.

## 5. Phase A — chọn lọc có thắng nổi nhiễu không

### 5a. Thiết kế

Mười hạt giống × hai nhánh (Chúa Tể tự động tắt và bật) × 30 kỷ nguyên nối tiếp, chế độ
chinh phạt, trần 30.000 tick, tổng 600 kỷ nguyên và 14.782.209 tick. Cả 20 chuỗi chạy trên
cùng một bản mã, dấu `8d96814a`, và 0 lỗi probe.

Ngưỡng của bản đánh giá ("cùng dấu ở ≥ 4/5 cặp và lệch hơn một bước đột biến") đã được thay
trước khi chạy, vì phản biện thống kê chứng minh nó dương tính giả ở khoảng 17% số lần. Mỗi
kỷ nguyên có một suất chính sách ngẫu nhiên, nên gen tự hồi quy về giữa khoảng. Ngoài ra,
khi một gen KHÁC bị chọn lọc thì người thắng lệch theo loại ô, và gen đang thử đi nhờ phả
hệ. Phán quyết chính vì thế dùng **null thả gen theo phả hệ quan sát**. Null này giữ nguyên
phả hệ thật (ai thắng, ô nào nhận suất nào) và chỉ gieo lại gen đang thử bằng đúng cơ chế
đột biến của game. Trên dữ liệu giả có đi nhờ, null này dương tính giả 5,6%, còn null
"người thắng ngẫu nhiên" lên tới 36,1%.

### 5b. Năm phép thử chính

| Phép thử | T | Kỳ vọng null | p | p sau Holm | Phán quyết |
|---|---|---|---|---|---|
| `piety`, nhánh tắt | −0,109 | +0,012 | 0,003 | 0,015 | **Bị kéo xuống** |
| `piety`, nhánh bật | −0,057 | +0,016 | 0,055 | 0,219 | Trôi |
| `piety`, bật trừ tắt | +0,052 | +0,004 | 0,391 | 1 | Trôi |
| `braveness`, nhánh tắt | +0,001 | +0,019 | 0,741 | 1 | Trôi (gần đúng) |
| `braveness`, nhánh bật | +0,031 | +0,021 | 0,805 | 1 | Trôi (gần đúng) |

T là trung bình qua mười hạt giống của [trung bình kỷ nguyên 21–30 trừ kỷ nguyên 1]. Với
phép thử giữa hai nhánh, T là trung bình của hiệu từng cặp. Tiêu chí gốc của bản đánh giá
cho cùng kết luận ở cả năm dòng, với 8/10 hạt giống cùng dấu và trung vị −1,4σ cho `piety`
nhánh tắt.

Hai nhãn "gần đúng" có lý do riêng. Probe không ghi quan hệ cha–con của anh hùng, nên phả hệ
anh hùng phải suy ra từ thời điểm sinh, thời điểm chết và kỷ lục fitness. Ngoài ra, hai chuỗi
mỗi nhánh có một kỷ nguyên trong cửa sổ không sinh anh hùng nào.

### 5c. Đọc kết quả

Khi không ai đáp lời khẩn cầu, dâng tế chỉ tốn lương mà không đổi lại gì. Do đó `piety` bị
đào thải, và mức đào thải vượt hẳn nhiễu. Đây là bằng chứng đầu tiên trong Chúa Tể cho thấy
vòng chọn lọc tầng bộ lạc thật sự kéo được một gen.

Khi Chúa Tể tự động bật, phước lành bù lại cái giá ấy và `piety` thôi bị kéo. Tuy vậy, hiệu
giữa hai môi trường có p = 0,39. Vì vậy dữ liệu chưa cho phép nói "môi trường đổi hướng chọn
lọc", chỉ cho phép nói "ở môi trường tắt có chọn lọc, ở môi trường bật thì không phát hiện
được". Hai câu này khác nhau, và câu thứ nhất mới là câu ngã ba "bật Chúa Tể tự động mặc
định" cần.

Người thắng không ngẫu nhiên theo loại ô: ở nhánh tắt, suất giữ nguyên người thắng cũ thắng
39% trong khi null cho 25% (χ², p ≈ 0). Điều đó nói chọn lọc có thật trên tổ hợp gen, kể cả
khi phần lớn từng gen riêng lẻ vẫn trôi.

`braveness` trôi, nhưng không loại trừ được một cú kéo cỡ một bước đột biến, vì công suất
của phép thử ở mức ấy chỉ khoảng 40%.

### 5d. Thăm dò (81 phép thử, không dùng để kết luận)

Với 27 gen × 3 phép thử ở ngưỡng 5%, kỳ vọng khoảng 4 dương tính giả. Bảy phép thử bác bỏ
null thả gen, gồm `piety` ở trên. Đáng chú ý nhất là `militaryRatio`, bị kéo xuống ở cả hai
nhánh (p = 0,0018 và 0,0008). `expansion` bị kéo xuống ở nhánh bật và ở hiệu bật trừ tắt, `rangedRatio` bị kéo xuống ở nhánh bật, còn
`vigor` của anh hùng bị kéo xuống ở nhánh tắt. Không phép thử nào trong số này qua được hiệu
chỉnh Bonferroni cho 81 phép thử (ngưỡng 0,0006), nên chúng là ứng viên cho một lượt đo
riêng có đăng ký trước, chưa phải kết luận.

## 6. Phase B — ván không có đoạn kết

### 6a. Phán quyết theo đăng ký trước (nhánh tắt, 300 kỷ nguyên)

| Bước | Số đo | Ngưỡng | Kết quả |
|---|---|---|---|
| B1 tỉ lệ hết giờ | 148/300 = 49,3% | ≤ 10% thì là phương sai | Không phải phương sai |
| B2 cửa chặn bộ lạc dẫn đầu trong kỷ nguyên hết giờ | Chưa tới Thiên Triều 48% · chưa hạ đủ kinh đô 41,9% · đã mở 10,1% | Một lý do ≥ 60% mới sửa | **Không sửa** |
| B3 kinh đô sập không ai nhận công | 3/449 kinh đô sập vì bị đánh (0,7%) | ≥ 30% | Không làm bản sửa công trạng phụ |

Phase B vì thế đóng đúng như điều kiện dừng của bản đánh giá: "nếu không lý do nào đạt 60%
thì không nới gì cả". Ván hết giờ có hai nguyên nhân gần ngang nhau, nên nới một cánh cửa sẽ
chỉ chạm tới khoảng một nửa số ca. Đây đúng là bài học "nới một cái cổng vốn đã mở" mà dự án
đã trả giá ở Phase 3.24.

### 6b. "Rò rỉ Thiên Mệnh" là tạo tác của cách đếm

Lượt đo 2026-09-04 đếm 29 kinh đô sập mà chỉ 17 được ghi công, rồi kết luận 12 cái bị quái
phá. Lượt này phân loại cả 606 lần một kinh đô biến mất ở nhánh tắt:

| Nguyên nhân | Số lần |
|---|---|
| Bộ lạc địch đánh sập, có ghi công | 446 |
| Bộ lạc diệt vong, nhà bị dọn | 73 |
| Móng bị dỡ khi chưa xây xong | 84 |
| Quái đánh sập, không ai nhận công | 3 |

Bộ đếm cũ móc vào `destroyBuilding`, nên nó đếm cả dọn nhà khi diệt vong lẫn dỡ móng như
những lần sập. Mục đứng đầu hàng đợi NOW vì thế bị xoá.

Con số 75% Thiên Mệnh của lượt 2026-09-04 và con số 41,9% ở đây đo hai đơn vị khác nhau.
Lượt cũ lấy bậc sâu nhất mà bàn cờ chạm tới, còn lượt này lấy đúng bộ lạc dẫn đầu theo
`tribeScore`, tức kẻ thắng khi hết giờ. Đăng ký trước chọn đơn vị thứ hai vì bản đánh giá hỏi
"cái gì chặn bộ lạc sẽ thắng".

### 6c. Phương sai giữa các lượt 8 kỷ nguyên

Bản đánh giá lo rằng cùng một bản dựng cho 2,58 và 0,78 kinh đô bị hạ trên 10.000 tick. Với
300 kỷ nguyên của nhánh tắt, tỉ lệ chung là 0,66. Trong 230 cửa sổ 8 kỷ nguyên liên tiếp,
trung vị là 0,69, khoảng 5–95% là 0,31–1,32, và cao nhất là 1,92.

Vì vậy con số 0,78 nằm giữa phân bố, còn 2,58 nằm ngoài toàn bộ 230 cửa sổ. Nguyên nhân lệch
của lượt Phase 3.44 **chưa truy được**. Lỗi giao diện ghi trạng thái ở mục 3 chỉ đổi quỹ đạo
chứ không đổi phân bố, nên nó chưa đủ để giải thích. Kết cục 6/8 hết giờ của lượt 2026-09-02
thì bình thường: 27,8% số cửa sổ có từ 6 kỷ nguyên hết giờ trở lên.

### 6d. Nhánh bật (báo kèm, không thuộc đăng ký trước)

| Chỉ số | Tắt | Bật |
|---|---|---|
| Kỷ nguyên hết giờ | 148/300 (49,3%) | 222/300 (74%) |
| Kinh đô bị hạ / 10.000 tick | 0,66 | 0,29 |
| Cửa chặn hàng đầu trong kỷ nguyên hết giờ | Chưa tới Thiên Triều 48% | Chưa hạ đủ kinh đô 68,9% |

Theo cặp hạt giống, nhánh bật hết giờ nhiều hơn ở 8/10 cặp, ít hơn một kỷ nguyên ở 2/10 cặp,
và trung bình nhiều hơn 7,4 trên 30 kỷ nguyên. Cách đọc hợp với mã: nấc 2 gieo dịch lên kẻ
dẫn đầu khi nó bỏ xa kẻ thứ hai 2,2 lần, còn nấc 4 ban phước cho kẻ yếu nhất. Cả hai đều cân
bằng bàn cờ, và bàn cờ cân bằng thì ít kinh đô sập hơn.

Phát hiện này không thuộc đăng ký trước nên không dẫn tới bản sửa nào. Nó là dữ liệu cho ngã
ba "bật Chúa Tể tự động mặc định": nếu bật, ba phần tư số ván sẽ hết giờ.

### 6e. Nhịp ván

Bản đánh giá ghi khoảng lặng dài nhất giữa hai sự kiện là "chưa đo". Ở nhánh tắt, mỗi
10.000 tick có 162 dòng sử quan trọng, tức khoảng 11,7 thông báo nổi mỗi phút thật ở 12
tick/giây. Khoảng lặng dài nhất mỗi kỷ nguyên có trung vị 889,5 tick, tức 74 giây thật. Ở
nhánh bật, các số tương ứng là 223 dòng mỗi 10.000 tick và 529 tick.

## 7. Ngã ba lớn — điều kiện đã đo

| Hướng | Điều kiện trong bản đánh giá | Số đo | Kết luận |
|---|---|---|---|
| Gen mạng nơ-ron kiểu NEAT | Bị kéo ở ít nhất ba gen | Một gen qua phép thử chính (`piety`); ba gen khác chỉ ở mức thăm dò | Chưa đạt |
| Ngoại giao và liên minh | Thế bí ≥ 30% số ván bế tắc | 0/16 (lượt 2026-09-04) | Đã loại |
| Bật Chúa Tể tự động mặc định | `piety` bị kéo khi bật và trôi khi tắt | Ngược lại: bị kéo xuống khi tắt, trôi khi bật; hiệu không có ý nghĩa | Chưa đạt; thêm vào đó, bật thì 74% ván hết giờ |
| Hồi sinh `evolution.html` | Trôi ở cả hai tầng của Chúa Tể | Tầng bộ lạc có chọn lọc | Giữ đóng băng; smoke nạp nó với 0 lỗi |

## 8. Việc còn lại

| Việc | Vì sao | Nguồn |
|---|---|---|
| Xoá hai nhánh remote đã merge | Cần `git push --delete`, bạn tự chạy | Phase E |
| Chúa Tể tự động sinh thế bí | 74% hết giờ khi bật, nhiều hơn ở 8/10 cặp | Mục 6d |
| Toast tháp canh át mọi toast khác | 73–177 lần mỗi kỷ nguyên, là nguồn toast lớn nhất khi 12–25% thời gian thật đang quay chậm (autoGod bật) | Phản biện đợt 1 |
| Sét Trời và Dịch Bệnh không cộng vào `losses` | Người chết vì quyền năng không vào sổ tổn thất mà `tribeScore` đọc; chưa đo | Đọc mã |
| Nút "Kỷ nguyên mới" gọi `computeTribeStats` trước `beginNextEra` | Chọn lọc xếp hạng trên số liệu mới thay vì nhịp não cuối | js/15-input-boot.js:535 |
| Công thức `HOLD_TICKS - (tick - doneAt)` chép ở bốn chỗ | Bốn nguồn sự thật cho một con số | js/13g:269, js/14 ba chỗ |
| 14 nhãn gen trong bảng gen gập chưa có bản tiếng Anh | Có từ trước 3.45 | js/14-ui-panels.js `policyTable` |
| `lairIntelTick` không đặt lại mỗi kỷ nguyên | Có thể trả dữ liệu cũ ở tick đầu; chưa đo | js/09-ai-hero.js:177 |
| Ứng viên chọn lọc từ thăm dò: `militaryRatio`, `expansion`, `rangedRatio`, `vigor` | Cần một lượt đo riêng có đăng ký trước | Mục 5d |
| Phase D | Không nằm trong phạm vi lần này | Bản đánh giá mục 7 |

## Phụ lục — đăng ký trước, nguyên văn

Bản gốc viết trước khi dựng bộ đo. A2/B2 viết sau phản biện bộ đo, trước khi chạy. A3 viết
trước khi khởi chạy. A4 viết sau khi chạy xong nhưng trước khi ai mở kết quả gen.

### Đăng ký trước — Phase A và Phase B (viết 2026-10-01, TRƯỚC khi chạy)

Ngưỡng dưới đây viết ra trước khi có số. Không được sửa sau khi đã thấy kết quả;
nếu buộc phải đổi thì ghi cả bản cũ lẫn lý do đổi.

#### Phase A — chọn lọc có thắng nổi nhiễu không

Thiết kế: hạt giống 1..5 × nhánh {autoGod tắt, autoGod bật} × 30 kỷ nguyên NỐI TIẾP
(enterGame một lần, sau đó beginNextEra), chế độ chinh phạt, MAX_TICKS 30.000, mọi
CONFIG khác để mặc định. Mã đo là snapshot sau đợt sửa trực tiếp (đã gồm bản sửa
grantBlessing, CHƯA gồm bản sửa Phase B).

Đại lượng:
- Gen chính sách g: x_g(e) = trung bình của 4 bộ lạc, giá trị gen lúc BẮT ĐẦU kỷ nguyên e
  (đơn vị gốc của gen).
- Gen anh hùng braveness: h(e) = trung bình braveness của mọi anh hùng SINH RA trong kỷ nguyên e.
- σ = một bước đột biến: piety 0,12 × 0,6 = 0,072; braveness 0,16 × 0,5 = 0,080
  (CONFIG.ERA.POLICY_MUTATION × span của range, CONFIG.HERO.MUTATION × span).

Phép thử 1, trong từng nhánh: Δ_s = mean(x(21..30)) − x(1). Kết luận "bị kéo" khi Δ cùng
dấu ở ≥ 4/5 hạt giống VÀ |trung vị Δ| > σ. Ngược lại là "trôi".

Phép thử 2, giữa hai nhánh, gen piety: D_s = mean_bật(x(21..30)) − mean_tắt(x(21..30)).
Kết luận "môi trường Chúa Tể tự động kéo piety" khi D cùng dấu ở ≥ 4/5 cặp VÀ
|trung vị D| > σ.

Báo kèm, bắt buộc: xác suất ≥ 4/5 cùng dấu dưới giả thuyết không là 12/32 = 0,375, nên vế
dấu một mình là ngưỡng yếu; vế độ lớn mới là vế chặn. Cùng phép thử chạy cho cả 22 gen
chính sách và 5 gen anh hùng, ghi nhãn THĂM DÒ vì so sánh bội.

#### Phase B — ván phải có đoạn kết

Dữ liệu lấy từ nhánh autoGod tắt của Phase A (150 kỷ nguyên); nhánh bật báo riêng.

1. Nếu tỉ lệ hết giờ của nhánh tắt ≤ 10% thì 6/8 của lượt 2026-09-02 là phương sai, đóng
   phase bằng số, không sửa gì.
2. Cửa chặn của bộ lạc DẪN ĐẦU (theo tribeScore) trong kỷ nguyên hết giờ: chỉ sửa khi một lý
   do chiếm ≥ 60% số kỷ nguyên hết giờ.
3. Nếu lý do ấy là Thiên Mệnh: bản sửa "công trạng phụ" (kinh đô bị quái phá thì công trạng
   về bộ lạc địch đã đánh nó) chỉ được làm khi ≥ 30% số kinh đô sập không ai nhận công,
   VÀ trong số đó ≥ 50% có MỘT bộ lạc địch gây ≥ 25% maxHp trong 1.500 tick trước khi sập.
   Không đạt thì không làm bản sửa này.

A/B của bản sửa (nếu có): 6 hạt giống × 2 nhánh (bật/tắt bằng một hằng số CONFIG) × 8 kỷ
nguyên nối tiếp. Chỉ số chính theo từng cặp là số kỷ nguyên hết giờ trên 8. Giữ bản sửa khi
nhánh sửa ít hơn ở ≥ 4/6 cặp VÀ nhiều hơn ở ≤ 1/6 cặp. Chỉ số phụ: kinh đô bị hạ trên
10.000 tick, số kỷ nguyên thắng bằng Kỳ quan.

---

#### Sửa đổi A2 (viết 2026-10-01, vẫn TRƯỚC khi có dữ liệu Phase A thật)

Bản trên giữ nguyên văn. Sửa đổi này thay phần PHÁN QUYẾT của Phase A, vì phản biện bộ đo
đã mô phỏng giả thuyết không (người thắng chọn ngẫu nhiên, 20.000 lần × 5 hạt giống) và
đo ra: Phép thử 1 kết luận "bị kéo" ở 17,3% số lần mỗi nhánh, 29,8% ở ít nhất một nhánh;
Phép thử 2 ở 17,1%; riêng vế độ lớn đã qua ở 28,2%. Nguyên nhân: mỗi kỷ nguyên có một suất
randomPolicy, nên x(21..30) hồi quy về giữa khoảng gen và Δ = x(21..30) − x(1) tương quan
−0,70 với x(1). So với x(1) thô là so với một mốc mà chính luật chơi kéo ra xa.

1. Cỡ mẫu: hạt giống 1..10 thay vì 1..5 (20 chuỗi × 30 kỷ nguyên). Thông lượng đo được
   (~45 giây mỗi kỷ nguyên mỗi chuỗi khi 7 chuỗi song song) cho phép điều này.
2. Mô hình null: tái hiện ĐÚNG cơ chế nextEraPolicies (giữ nguyên người thắng, đột biến
   người thắng, đột biến á quân, một randomPolicy; đột biến gauss(POLICY_MUTATION × span),
   kẹp theo bounds; randomPolicy rải đều trong range) nhưng người thắng và á quân chọn
   NGẪU NHIÊN, xuất phát từ đúng 4 chính sách thật ở kỷ nguyên 1 của từng hạt giống.
3. Phán quyết chính:
   - Phép thử 1 (mỗi nhánh): thống kê T1 = trung bình qua hạt giống của
     [mean(x(21..30)) − x(1)]. p = tỉ lệ mô phỏng null có |T1_null − E[T1_null]| ≥
     |T1_quan_sát − E[T1_null]|, 20.000 lần. "Bị kéo" khi p < 0,05.
   - Phép thử 2 (piety, giữa hai nhánh): T2 = trung bình qua cặp của D_s; null mô phỏng hai
     nhánh độc lập từ cùng x(1). "Môi trường kéo piety" khi p < 0,05.
   - Năm phép thử chính: piety T1 tắt, piety T1 bật, piety T2, braveness T1 tắt, braveness
     T1 bật. In kèm p đã hiệu chỉnh Holm cho năm phép thử.
4. Tiêu chí gốc của bản đánh giá (cùng dấu ≥ 80% số hạt giống VÀ |trung vị| > σ) vẫn được
   in cạnh phán quyết, kèm tỉ lệ dương tính giả của nó đo bằng chính mô hình null.
5. braveness: mô hình null phải tái hiện cơ chế gen anh hùng (heroSeed từ anh hùng tốt nhất
   của người thắng/á quân, suất ngẫu nhiên không có hạt giống, chọn bố mẹ trong kỷ nguyên).
   Nếu không tái hiện chính xác được thì phán quyết braveness mang nhãn GẦN ĐÚNG kèm danh
   sách chỗ xấp xỉ.

#### Sửa đổi B2 (cùng lúc)

- B2 phân loại theo đúng các nhóm mà wonderBlock() trả về (chưa tới Thiên Triều · chưa hạ
  đủ kinh đô địch · bộ lạc khác giữ Kỳ quan · mở). Lớp chi tiết W4–W9 chỉ in để thăm dò.
- B3 vế 1: mẫu số chính là kinh đô sập VÌ BỊ ĐÁNH. In thêm phán quyết theo mẫu số "mọi kinh
  đô biến mất" (cách đếm 12/29 cũ); hai cách trái nhau thì in cảnh báo, phán quyết theo
  mẫu số chính.
- Môi trường nhánh bật: chạy SAU bản sửa lastAutoGodTick (đặt lại mỗi kỷ nguyên) và bản sửa
  Mưa Lành tự động không thi triển khi không có ô nào để hồi sinh, vì cả hai là lỗi làm
  nhánh "bật" không phải môi trường mà thiết kế mô tả.

#### Sửa đổi A3 (viết 2026-10-01, TRƯỚC khi khởi chạy Phase A thật)

Phản biện thống kê đợt 2 chỉ ra rằng null "người thắng ngẫu nhiên" của A2 vẫn kết luận
"bị kéo" cho một gen TRUNG TÍNH mỗi khi người thắng lệch theo loại ô (orig/mut/rand), tức là
khi một gen KHÁC bị chọn lọc và gen đang thử chỉ đi nhờ phả hệ. Với piety, việc đi nhờ còn
lệch CÓ HƯỚNG lên trên vì range [0,1; 0,7] nằm lệch tâm trong bounds [0; 1].

Thay mục 2 của A2: mô hình null là THẢ GEN THEO PHẢ HỆ QUAN SÁT (gene-dropping). Giữ nguyên
phả hệ thật của từng chuỗi (người thắng, á quân, ô nào nhận suất orig/m1/m2/rand, ô nào nhận
hạt giống anh hùng nào, cấu trúc đời anh hùng của đúng ô ấy), rồi gieo lại riêng gen đang thử
bằng đúng cơ chế game (mutatePolicy/randomPolicy/mutateHeroGenes). Giả thuyết không là "gen
này không ảnh hưởng ai thắng / ai thành kỷ lục"; dưới giả thuyết ấy phả hệ độc lập với giá
trị gen, nên đây là phân phối có điều kiện chính xác. Bác bỏ nó nghĩa là chính gen ấy đổi
được kết cục chọn lọc, không phải chỉ trôi theo gen khác.

Thống kê T1, T2, ngưỡng p < 0,05, Holm cho năm phép thử và cỡ mẫu 10 hạt giống giữ như A2.
Null A2 (người thắng ngẫu nhiên) vẫn được in để so, gắn nhãn "null cũ, nhạy với đi nhờ".
Chiều LÊN/XUỐNG chỉ được đọc như hướng chọn lọc khi null thả gen bác bỏ.

#### Sửa đổi A4 (viết 2026-10-01, sau khi Phase A chạy xong nhưng TRƯỚC khi bất kỳ ai mở kết quả gen)

Trạng thái lúc viết: 20/20 chuỗi đã xong; người viết mới chỉ thấy số kỷ nguyên hết giờ mỗi
chuỗi (dữ liệu Phase B), chưa thấy bất kỳ con số nào về piety hay braveness. Agent phân tích
chạy analyze một lần trên phaseA/ để kiểm đường đọc tệp và xoá đầu ra mà không đọc.

Phản biện thống kê đợt 3 đo ra: h(e) cân mỗi đời anh hùng như nhau, nên nếu braveness làm
anh hùng chết sớm thì dòng dũng cảm sinh nhiều đời hơn và T1 braveness lệch LÊN khoảng +0,3 sd
null kể cả khi chọn lọc ròng bằng 0. Luật đọc thêm: chiều của braveness chỉ được đọc là hướng
chọn lọc khi dòng độ nhạy "trung bình của trung bình từng bộ lạc" nằm CÙNG phía E_null và
cũng có p < 0,05. Hai dòng trái phía thì phán quyết braveness là "bác bỏ null nhưng không đọc
được chiều". Công suất của A3 ở mức đi nhờ mạnh chỉ 18–28% cho một cú kéo 1σ, nên kết luận
"trôi" phải ghi kèm "không loại trừ được kéo cỡ 1σ".
