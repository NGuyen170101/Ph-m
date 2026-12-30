# N Luật số (NLaws) — Engineering & Product Rules (`vN3.5.1`)

Tài liệu quy chuẩn bắt buộc cho toàn bộ codebase **N Luật số** (`apps/web`, `apps/api`, `packages/shared-types`, `database/migrations`) và app Android (`app-nlaws`). Mọi PR / bản vá sau này phải tuân thủ các nguyên tắc dưới đây.

---

## 1. Kiến trúc, Hạ tầng & Quy tắc Build / Đóng gói
- **Web**: Next.js 15 (`apps/web`), deploy tự động từ nhánh `main` lên Vercel (`https://nlaws.nnetwork.site`).
  - **Cấm import `lucide-react`** trong `apps/web` (không cài package này — dùng inline SVG).
- **API**: Fastify + TypeScript + PostgreSQL 16 + `pgvector` (`apps/api`), chạy trên Oracle Cloud VM (`/home/ubuntu/nlaws`), quản lý bằng PM2 (`nlaws-api`, health: `https://api.nlaws.nnetwork.site/health`).
- **Quy tắc đóng gói Zip**: Flat zip tính từ thư mục gốc repo, loại trừ hoàn toàn `.git/`, `.github/`, `node_modules/`, `.next/`, `dist/`, `__pycache__/`, `.env*`, `*.zip`.
- **Kiểm chứng trước khi phát hành**:
  - Tất cả file TS/TSX chỉnh sửa phải pass kiểm tra cú pháp & kiểu TypeScript (`tsc -p tsconfig.json` cho `@nlaws/shared-types` và `@nlaws/api`).
  - Toàn bộ unit test trong `apps/api/src/tests/` phải pass 100%.

---

## 2. Giao diện, Cuộn & N-MDS Design System
- **Cuộn Mobile & PC**:
  - Giữ gradient / aura nền neo cố định trên viewport PC (không trôi theo trang khi cuộn).
  - Không dùng `overflow-x: hidden` trên root gây kẹt cuộn/sticky (dùng `overflow-x-clip`), không khóa cuộn body trùng lặp (dùng ref-counted `acquireBodyScrollLock()`).
  - Kéo xuống để tải lại trang (**Pull-to-Refresh**) chỉ kích hoạt trong vùng an toàn phần đầu trang (`<= 168px` trên Web Mobile `HeaderPullToRefresh.tsx` và `<= 168dp` trên Android `HeaderOnlySwipeRefreshLayout`), tự động tắt Web pull-to-refresh khi chạy bên trong WebView `NLawsAndroid`.
- **Thiết kế N-MDS**:
  - Dùng token duy nhất `--nlaws-*`, hiệu ứng đàn hồi mượt, dùng điều hướng di động theo quy tắc vN3.4.
  - Popup/Modal dùng kính mờ cục bộ (frosted glass) kèm lớp phủ tối không làm mờ toàn trang.

---

## 3. Thuật toán Tự động Chọn Tier AI (`vN3.0` — `apps/api/src/services/aiRouterCore.ts`)
### 3.1. Phân quyền theo gói tài khoản (`apps/api/src/server.ts`)
- **Khách / Free**: luôn chạy `fast` (`gemini-helium`, backup `gemini-3.5-flash-lite`).
- **Pro**: mở khóa `fast` và `auto` (nếu chọn `deep` tự hạ về `auto`).
- **Pro Max & Admin/Staff**: mở khóa đầy đủ `fast` | `auto` | `deep`.
- **Compact Lite Overflow**: khi tài khoản (`USER` / `PRO` / `PRO_MAX`) hết hạn mức ngày → ép chạy `gemini-3.5-flash-lite`, giới hạn `768` output tokens, timeout `18s`, tắt Google Search.

### 3.2. Ngưỡng cắt Tier chế độ `auto` (`vN3.0`)
- **`>= 90đ` → `deep`** (`gemini-4-carbon`, thinking `high`, timeout `75s`)
- **`55 – 89đ` → `balanced`** (`gemini-4-neon`, thinking `medium`, timeout `48s`)
- **`< 55đ` → `fast`** (`gemini-helium`, thinking `low`, timeout `38s`)

### 3.3. Quy tắc chấm điểm `0–100` (chống thổi phồng vì độ dài câu hỏi)
- **Điểm nền theo 6 ý định pháp lý**: `DEBATE` (`86đ`), `AUDIT_REVIEW` (`84đ`), `DRAFTING` (`70đ` phức tạp / `56đ` tiêu chuẩn), `SITUATIONAL` (`42đ`), `CALCULATION` (`48đ` phức tạp / `24đ` đơn giản), `LOOKUP` (`18đ`).
- **Điểm cộng ngữ nghĩa thật**:
  - Từ khóa phân tích chuyên sâu / rủi ro / tranh tụng / IRAC / xung đột pháp luật / 4 tầng: `+24đ`.
  - Giao thoa `>= 2` lĩnh vực pháp luật: `+10đ` mỗi lĩnh vực thêm (tối đa `+20đ`).
  - Đa tình huống (`isMultiScenario`) hoặc `>= 3` nhánh: cộng `+24đ` / `+16đ` và lấy `max` với điểm tách nhánh.
  - Tình tiết cụ thể: số tiền/`%` (`+7đ`), các bên tranh chấp (`+7đ`).
  - **Chống thổi phồng độ dài**: chỉ cộng `+5đ` khi câu hỏi `>= 500` ký tự và KHÔNG phải `LOOKUP`; không cộng điểm độ dài cho câu `200–499` ký tự.
  - **Ngân sách token cao**: chỉ cộng `+6đ` khi `maxTokens >= 3600`, dài `>= 260` ký tự VÀ đã có ý định phức tạp hoặc đa lĩnh vực.
- **Điểm trừ tra cứu nhanh**: `-16đ` cho câu hỏi ngắn về mức phạt, lệ phí, ngày hiệu lực, định nghĩa.
- **Sàn `explicitTaskTier`**: `deep` → `90đ`, `balanced` → `58đ`.
- **Tự động hạ bậc hội thoại nối tiếp**: lượt hỏi tiếp theo ngắn (`<= 110` ký tự và `<= 22` từ, không có từ khóa nặng/đa tình huống) tự hạ `deep` → `balanced` (`<= 74đ`, `1350` tokens), `balanced` → `fast` (`<= 48đ`, `1050` tokens).
- **Ưu tiên Provider & Telemetry**: chế độ `auto` luôn ưu tiên Gemini trước, sau đó fallback OpenAI / Anthropic / DeepSeek / NhubCode; `rankProvidersWithTelemetry` tự đẩy provider cooldown, lỗi `>= 40%`, hoặc quá chậm (`> 25s` ở `fast`/`balanced`) xuống cuối hàng đợi.

---

## 4. Quy chuẩn Trình đọc & Thuật toán Phân tích Văn bản Pháp luật (Chuẩn mẫu TVPL & NĐ 30/2020)
Mọi cải tiến trình đọc phải áp dụng **đồng bộ cả Backend (`apps/api/src/services/legalTextParser.ts`) và Frontend (`apps/web/src/lib/legalTextParser.ts`, `LegalDocumentViewerClient.tsx`)** để văn bản đã lưu trong DB hiển thị chuẩn ngay mà không cần crawl lại.

1. **Quốc hiệu, Địa danh & Người ban hành**:
   - Nhận diện và hiển thị căn giữa, in đậm, in hoa chức danh người/cơ quan ban hành (`enactingAuthority`: `THỦ TƯỚNG CHÍNH PHỦ`, `BỘ TRƯỞNG BỘ ...`, `CHÍNH PHỦ`, `ỦY BAN NHÂN DÂN ...`) ngay dưới đường gạch trích yếu (ẩn với Luật/Bộ luật/Hiến pháp).
   - Tự phục hồi địa danh bị cắt chữ đầu (`Nội,` → `Hà Nội,`, `Chí Minh,` → `TP. Hồ Chí Minh,`).
2. **Nhận diện & hiển thị Điều (`ARTICLE`)**:
   - Không cắt ngang câu nội dung của Quyết định/Thông tư/Nghị quyết (`Điều 1. Phê duyệt Chiến lược ... đến năm 2045 ...:`) thành tiêu đề + thân bài; giữ **Điều X.** in đậm cùng dòng với câu đầu khi không có tiêu đề riêng.
   - Tách `QUYẾT ĐỊNH:` / `NGHỊ QUYẾT:` bị dính liền trước `Điều 1.` để không sót Điều.
3. **Tiêu đề `PHẦN` / `CHƯƠNG` / `MỤC` & chống nhiễm bảng (`vN3.0`)**:
   - Vòng lặp gộp dòng IN HOA vào tiêu đề tuyệt đối KHÔNG được nuốt:
     - Mục chữ cái IN HOA (`A. QUY TRÌNH NỘI BỘ SỐ 02:`),
     - Mục La Mã (`I. `, `II. `),
     - Số hiệu văn bản / dữ liệu từ bảng (`4496/QĐ-`, `STT`, `|`).
   - Tự tách mục chữ cái IN HOA bị dính vào cuối tiêu đề `PHẦN` và nối lại số thứ tự bị cắt rời (`02:` → `A. QUY TRÌNH NỘI BỘ SỐ 02:`).
   - Tự tách 2 mục La Mã bị dính trên cùng 1 dòng (`I. Sơ đồ quy trình II. Phạm vi, đối tượng`).
4. **Trình bày Phụ lục**:
   - Dùng lookahead Unicode `(?=\s|$)` thay vì `\b` sau chữ tiếng Việt (`Thông tư`, `Chỉ thị`) để tách `(Kèm theo ...)` / `(Ban hành kèm theo ...)`.
   - Căn giữa in đậm `PHỤ LỤC I`, loại bỏ lặp nhãn ở đầu thân, căn giữa tên Phụ lục, in nghiêng căn giữa `(Kèm theo ...)`, tách và căn giữa `Chương I` + tên Chương bên trong Phụ lục.
5. **Khối Ký tên & Phụ lục kèm theo sau chữ ký (`vN3.0`)**:
   - Khối chữ ký (`KT. BỘ TRƯỞNG` / `THỨ TRƯỞNG` / họ tên người ký) tuyệt đối KHÔNG được nuốt nội dung Phụ lục / Danh mục / Bảng đứng ngay sau tên người ký (kể cả khi không có chữ `PHỤ LỤC`, VD: `THỦ TỤC HÀNH CHÍNH BỊ BÃI BỎ...`, `(Ban hành kèm theo Quyết định số ...)`).
   - Khi đã gặp tên người ký hoặc gặp `(Ban hành kèm theo ...)` / dòng IN HOA dài không phải chức danh ký → lập tức kết thúc khối chữ ký và tách phần sau sang khối văn bản kèm theo (chỉ căn giữa tiêu đề + dòng in nghiêng, phần thân/bảng căn trái).

---

## 5. Động cơ Tự học Pháp lý 5 Tầng (PR 9B)
- Migration: `database/migrations/vn06b_pr9b_self_learning_engine.sql` (`self_learning_events`, `self_learning_patterns`, `self_learning_feedback`).
- PII Gate bắt buộc trước khi lưu tương tác/mẫu học; không chặn luồng trả lời RAG (fire-and-forget).
- Truy xuất `blockedDocNumbers` từ chênh lệch giữa `rawAlignedCitations` và `alignedCitations` (không truy cập thuộc tính không tồn tại trên kết quả `auditAndSanitizeCitationsPostAnswer`).
- Quản trị mẫu học & telemetry tại `AdminAiTelemetryPanel.tsx` (`GET /api/v1/admin/self-learning/telemetry`, `POST /api/v1/admin/self-learning/patterns/:id/governance`).

## 6. Quy chuẩn áp dụng từ `vN3.1`

- Giữ thang điểm ở mục 3 cho câu hỏi hiện tại. Lịch sử của phiên, từ khóa bổ sung và trích đoạn truy xuất không được nâng tier.
- Chỉ dùng tình tiết người dùng đã cung cấp trong cùng vụ việc. Tách từng tình huống và từng mốc, ưu tiên đính chính mới nhất. Nếu thiếu dữ kiện quyết định, nêu giả định có điều kiện và hỏi tối đa hai câu.
- Tra đúng số hiệu, mã Điều và hiệu lực tại ngày sự kiện trong DB và đồ thị trước khi tìm nguồn mở. Chỉ bổ sung web khi được phép và còn thiếu căn cứ. Tôn trọng Compact Lite. Quan hệ phát hiện từ văn bản cần xác minh trước khi kết luận hết hiệu lực toàn bộ.
- Chỉ mẫu PR 9B lớp 3–4 đang hoạt động, đã được người quản trị duyệt và phù hợp với chủ đề mới được tác động đến từ khóa, thứ tự kết quả và danh sách loại trừ. Phải kiểm tra lại khi đọc cache.
- Dùng chung `packages/shared-types/src/legalStructure.ts` cho bảng, dấu phân cách trong ô, địa danh, cơ quan và dấu hiệu sửa đổi. Giữ nguyên văn bản khi thiếu dấu hiệu xác định cột. Áp dụng khi đọc cả dữ liệu cũ ở API và Web.
- Chỉ làm việc trên nhánh riêng và mở PR vào `main`. Giữ nguyên `.github/workflows/`. Chạy toàn bộ test, kiểm tra kiểu và xác nhận đúng commit Preview trên Vercel trước khi đề nghị merge. Không build Web trên Oracle VM.

### PR 9B · Đánh giá câu trả lời

- `POST /api/v1/ai/feedback` nhận `helpful` và `not_helpful`, tương thích các giá trị cũ `1` và `-1`. Gửi đánh giá không trừ lượt AI. Giới hạn riêng 15 lần/phút/IP với người dùng thông thường.
- Ghi chú tối đa 240 ký tự, lọc thông tin cá nhân trước khi lưu. Phản hồi `not_helpful` nằm trong `self_learning_events` lớp 4 với trạng thái `PENDING_REVIEW`. Chỉ Admin được duyệt hoặc bỏ qua ở `AdminAiTelemetryPanel.tsx`. Chỉ tính điểm âm của phiếu này sau khi duyệt. Việc kích hoạt bài học vẫn là thao tác riêng.

## vN3.2 — Idempotent Rule

- Trước khi triển khai từng hạng mục, kiểm tra trực tiếp mã nguồn trên nhánh `main` mới nhất, đường gọi thực tế và kết quả kiểm thử. Nếu tính năng từ vN3.1 hoặc trước đó đã hoàn thành, hoạt động đúng và test đạt, chỉ ghi một dòng “Đã có sẵn, giữ nguyên”. Không viết lại hoặc ghi đè. Chỉ sửa phần thiếu hoặc lỗi, kèm test hồi quy.
- Mẫu điền dùng chung schema, bản xem trước và dữ liệu xuất DOCX. Giữ mẫu do quản trị viên chỉnh sửa, kiểm tra căn cứ theo ngày sự kiện và hiển thị rõ khi thiếu dữ liệu. Chỉ dùng dữ kiện của đúng phiên, cho phép người dùng kiểm tra trước khi xuất.
- Phân biệt hiệu lực riêng và toàn bộ văn bản. Sửa đổi, bổ sung, đính chính không tự động kết thúc hiệu lực toàn văn. Giữ các ngưỡng 55 và 90, luồng đánh giá PR 9B và các giới hạn hiện hành.

### Migration SQL khi khởi động API

- Mọi migration SQL mới phải chạy lặp an toàn, bảo toàn dữ liệu cũ và được đăng ký theo thứ tự trong `apps/api/src/db/startupMigrations.ts` để API tự chạy trước khi nhận yêu cầu. Không tự quét và chạy lại các file SQL lịch sử.
- Mỗi file dùng một cặp `BEGIN;` và `COMMIT;` ngoài cùng. Khi khởi động, API quản lý giao dịch này trên một kết nối PostgreSQL, khóa chống chạy đồng thời, kiểm tra `schema_migrations` và chỉ ghi nhận sau khi cả SQL lẫn dữ liệu khởi tạo thành công.
- Khi lỗi, hoàn tác, ghi nguyên nhân đã lọc thông tin nhạy cảm và thử lại ở lần khởi động tiếp theo. Kiểm thử hai lần khởi động liên tiếp trên cùng DB thử nghiệm và kiểm tra dữ liệu quản trị không bị ghi đè.

### vN3.3 — Hợp đồng và Phòng hồ sơ vụ việc

- API kiểm tra chủ hồ sơ trên mọi thao tác. Giữ riêng từng hồ sơ và tài khoản, chỉ nạp ngữ cảnh của hồ sơ đang mở. Không đưa dữ kiện hồ sơ vào bộ nhớ đệm chung, dữ liệu tự học hoặc tìm kiếm web.
- Free có tối đa 2 hồ sơ đang hoạt động và 2 lượt rà soát cơ bản mỗi ngày theo giờ Việt Nam. Pro, Pro Max, Admin và Staff không giới hạn số hồ sơ và được xuất Word Redline. Giữ hạn mức AI hiện hành.
- Đối chiếu căn cứ theo hiệu lực trong kho nội bộ, nêu rõ khi thiếu dữ liệu. Giữ toàn văn khi xuất Redline, chỉ đánh dấu thay đổi được chấp nhận và trình bày riêng bảng rủi ro. Migration `vn33_contract_redline_case_room.sql` tự chạy sau vN3.2.

### vN3.4 — Tra cứu, trình đọc và căn cứ theo ngày

- Kiểm tra main, chạy test nền và ghi “Đã có sẵn, giữ nguyên” khi hành vi đã đạt. Giữ N-MDS, URL, Auto Tier 55/90, phân quyền, quota, PII Gate, PR 9B và cách ly hồ sơ.
- Năm nhóm PC là Tra cứu, Hỏi AI, Soạn & Rà soát, Hồ sơ vụ việc, Công cụ. Mobile dùng Tra cứu, Hỏi AI, Soạn/Sửa, Hồ sơ, Thêm. Vùng bấm tối thiểu 44 px, dành chỗ cho safe area, composer và bàn phím. Không lưu dữ kiện nhạy cảm vào nháp dùng chung.
- Giữ nguyên bản gốc. API và Web dùng chung chuẩn hóa, quy tắc mục lục và ID điều khoản. Bảng thiếu cột hoặc hình thiếu nguồn phải cảnh báo. Không đoán chữ bằng AI, không ghi đè raw hoặc tự cào lại kho.
- Kiểm tra theo ngày Việt Nam, số hiệu, điều, khoản, điểm, đối tượng và chứng cứ. Tách ngày ký, ngày thông qua, thời điểm áp dụng và điều khoản chuyển tiếp. Cạnh suy đoán không làm văn bản hết hiệu lực. Chặn dùng lại cache khác ngày, phạm vi hoặc phiên bản kho. Thiếu chứng cứ thì yêu cầu xác minh.
- Sau build, chạy `node apps/api/scripts/audit-reader.mjs --batch=10 --checkpoint=reader.cursor` bằng môi trường kiểm thử chỉ đọc. Lưu JSONL riêng từng đợt. Dùng `--doc=399/2026/NĐ-CP` riêng để kiểm tra một số hiệu. Đối chiếu hash và danh sách nghi vấn với bản ký trước mọi quyết định phục hồi. Chỉ số projection đo dữ liệu đưa vào trình đọc, cần kiểm thử DOM riêng. Tăng READER_VERSION khi đổi quy tắc. Rollback bằng PR hoàn tác mã và xóa cache ứng dụng, giữ nguyên PG/R2.
- Không đụng workflow. Migration mới vẫn phải idempotent, chạy khi API boot theo PR #17 với giao dịch, khóa, ledger và rollback. Không SSH thủ công.

### vN3.4.1 — Tra cứu văn bản và bản án

- Trước khi sửa, kiểm tra main và chạy test nền. Ghi “Đã có sẵn, giữ nguyên” với phần đạt. Dùng cùng thanh tìm, thẻ, phân trang và phản hồi lỗi cho hai kho. Giữ bộ lọc, từ khóa và trang riêng khi đổi tab hoặc quay lại.
- Không gán hiệu lực VBPL cho bản án. Không dùng ngày cập nhật làm ngày tuyên, không coi một bản án dẫn án lệ là án lệ. Chỉ lập mục lục theo tiêu đề có thật và báo thiếu toàn văn khi kho chỉ có metadata. Phân biệt liên kết nhà cung cấp với bản gốc của tòa.
- Chỉ sửa trùng tiêu đề có chứng cứ cấu trúc. Không suy đoán ô bảng từ OCR. Cảnh báo tại vị trí mất cấu trúc và dẫn bản ký khi có nguồn. Đối chiếu thứ tự chữ, số lần lặp, mã điều và ô bảng qua từng lớp, giữ nguyên raw.
- Audit theo lô nhỏ, chỉ đọc và tách checkpoint theo phiên bản. Kết quả tìm kiếm rỗng không chứng minh thiếu dữ liệu. Kiểm tra số hiệu chuẩn hóa, trạng thái duyệt, nguồn, R2, cây điều khoản và chỉ mục trước khi đề nghị nhập qua CMS. Không tự động ghi đè hay thu thập lại toàn kho.
- Nghiệm thu riêng trên dữ liệu thử và production. Dùng ảnh trước/sau, ghi rõ PASS, FAIL hoặc NOT VERIFIED. Bản vá này không thay thuật toán AI, RAG, quyền sử dụng hoặc quota.

### vN3.4.2 — Kiểm định pháp lý và hồ sơ

- Redline phân biệt giao dịch dân sự, thương mại và trường hợp luật chuyên ngành. Tách tiền phạt khỏi bồi thường. Nêu rõ giả định, phần nghĩa vụ bị vi phạm, ngoại lệ cần kiểm tra và ngày áp dụng. Không tự chấp nhận sửa đổi hoặc coi dự thảo đủ điều kiện ký.
- Đánh số căn cứ một lần trước khi tạo câu trả lời. Chỉ gửi nội dung đã qua kiểm tra cho người dùng. Không dùng metadata bản án để suy ra phán quyết. Tách URL nguồn và Viewer, giữ đúng điểm, khoản, điều, ngày sự kiện và trạng thái hiện tại.
- Lương theo ngày phải đi qua cây điều khoản của Reader, kiểm tra nguồn được duyệt, hiệu lực, hàng và hai đơn vị cùng bảng. Không dùng cache hay số liệu mặc định để lấp chỗ trống. Kết quả từ bộ dữ liệu thử nghiệm không chứng minh tình trạng CMS, R2 hoặc chỉ mục production.
- Giữ nguyên nhà cung cấp, model, ngưỡng Auto Tier 55/90, PII, quota và PR 9B. Chỉ đưa dữ liệu ví dụ vào form sau thao tác rõ ràng. Giữ hồ sơ cũ và cho phép người dùng chọn tài liệu trước khi phân tích.

### vN3.4.3 — Đánh giá chất lượng kho

- Tách cảnh báo theo quy tắc, dự đoán AI và nhãn do người duyệt chấm. Chạy thủ công 1–10 mẫu. Không dùng điểm tự tin làm độ chính xác, không coi lỗi dịch vụ, thiếu mẫu hoặc thiếu chứng cứ là khớp.
- Tách bộ giả lập, mẫu ngẫu nhiên và mẫu chọn theo cảnh báo. Chấm trước khi mở dự đoán. Chỉ chia sẻ JSON rút gọn, không đưa trích đoạn vào kho học hoặc log.
- Staff kiểm tra kho, đánh giá AI, nạp mới chờ duyệt và bổ sung bản nháp của mình. Admin phê duyệt, sửa kho, cách ly, vá và ghi đè. Kiểm tra ở API và trong giao dịch khi thay điều khoản. Dò trùng không ghi kho. Giữ nguyên workflow GitHub.
- Báo rõ phạm vi PG/R2 đã đọc. Không suy rộng kết quả mẫu thành toàn kho. Viewer giữ cả ô dài hơn hàng tiêu đề, cảnh báo chênh lệch và dẫn bản gốc. Xem [hướng dẫn vN3.4.3](docs/vn343/README.md).

### vN3.4.4 — Toàn vẹn dữ liệu và kiểm định

- Đọc main, chạy test nền và áp dụng Idempotent Rule. Giữ nguyên workflow kéo văn bản, Oracle, provider, ba tier, PII, quota và phân quyền gói.
- PostgreSQL DATE là ngày lịch. Kiểm tra biên giờ Việt Nam và UTC, loại văn bản hết hiệu lực bằng chứng cứ đúng phạm vi, không suy từ năm hay tạo số liệu thiếu. Khóa kiểm thử bốn câu nguyên văn trong vn344Production.test.mjs.
- Số hiệu có thể trùng giữa Luật và Nghị quyết. Dừng ghi đè khi xung đột. Chưa chuyển khóa nếu thiếu kiểm kê DB, R2, liên kết, sao lưu và thử rollback.
- Quét kho chỉ đọc. Cố định danh sách trước khi chấm, tách ca đã biết, không lấy mẫu lại. Thiếu bản ký, vị trí hay DOM phải báo chưa xác minh. Không dùng test cục bộ hoặc điểm AI để chứng nhận toàn kho.
- Staff chỉ đọc, quét, đánh giá, tạo và bổ sung nháp của mình. Admin thực hiện thay đổi kho. Duyệt lô phải xem trước, kiểm tra lại phiên bản trong giao dịch, ghi nhật ký và hoàn tác có điều kiện. Không tự sửa dữ liệu production.
- Hướng dẫn, số liệu và giới hạn của bản này nằm trong docs/vn344/README.md.

### vN3.4.5 — Quét kho và duyệt metadata

- Cố định mẫu trước khi quét. Chỉ đọc kho nguồn, lưu tiến độ ở bảng riêng. Tách trạng thái đọc PostgreSQL, R2, cảnh báo máy và kết quả đối chiếu của người duyệt. Thiếu chứng cứ phải giữ trạng thái chưa xác minh.
- Staff được quét và đối chiếu. Chỉ Admin được xem trước, duyệt từng đề xuất và hoàn tác nếu phiên bản còn khớp. Không đổi số hiệu, toàn văn, R2 hoặc quan hệ pháp lý bằng công cụ này.
- API tự chạy migration vn345_repository_review.sql. Hướng dẫn nằm trong docs/vn345/README.md ở gốc kho.

### vN3.4.6 · Bản gốc và căn cứ theo nhận định

- Phân biệt dữ liệu do nhà cung cấp khai báo, tệp có danh tính khớp, bản chữ đã đối chiếu và quyết định của Admin. Bảo toàn số hiệu bản ký. Dừng gán nguồn khi xung đột loại, số, cơ quan, ngày hoặc mã băm.
- Tách bố cục nguồn, dữ liệu công bố và chữ tìm kiếm. Chỉ dùng URL/tệp được phép. Không nâng phiên bản công bố theo Last-Modified của R2. Ảnh, chữ ký và vùng chưa xác minh không được suy diễn thành căn cứ.
- Đối chiếu từng nhận định với căn cứ tại ngày áp dụng. Giữ ngoại lệ, chủ thể và đơn vị. Kiểm tra lại mã băm căn cứ khi đọc cache. Nội dung phản hồi trực tiếp phải cùng bản với nội dung cuối.
- Tái sử dụng phiên quét, mẫu đóng băng và quy trình duyệt hiện có. Xem hướng dẫn vận hành và giới hạn trong docs/vn346/README.md.

### vN3.4.6a · Khôi phục lập luận AI và đối chiếu từng nhận định

- Bảo toàn toàn bộ quy tắc AI trước đây về tư duy bốn nhịp, IRAC, phản biện, dữ kiện quyết định, Human-like Legal Reasoning, Agentic Legal Research, Parallel Multi-Branch RAG, PR 9B năm tầng và Verified Knowledge Cache. Giữ nguyên Auto Tier 55/90, provider, model, chế độ trả lời, PII Gate, phân quyền, quota, billing và cách ly hồ sơ.
- Ưu tiên lĩnh vực khi xếp hạng. Theo dõi số lượng và lý do loại theo từng bước, không ghi nội dung riêng tư. Kiểm tra danh tính, quyền công bố, phiên bản và hiệu lực tại ngày áp dụng trước khi đánh số căn cứ. Phân biệt dữ liệu truy xuất, căn cứ thực dùng và tham khảo. Tra cứu không tự nhập luật.
- Trả lời trực tiếp theo điều kiện, giữ diễn giải và phân tích đã kiểm chứng. Bỏ yêu cầu mỗi dòng chép nguyên văn. Trích dẫn nguyên văn phải khớp nguồn. Giữ điều kiện, ngoại lệ, phủ định, chủ thể, định lượng và đơn vị. Đối chiếu từng tiền đề. Chỉ khôi phục hoặc giới hạn phần thiếu chứng cứ.
- Thẻ chỉ trỏ tới căn cứ cùng phiên bản và phạm vi. Không tự tạo đường dẫn cho nguồn thiếu. Đồng nhất phản hồi cuối, stream, lịch sử, sao chép và Markdown. Không để bản nháp chưa đối chiếu vào bộ nhớ học. Xác minh phiên bản bộ kiểm tra, ngày áp dụng và mã băm trước khi đọc cache.
- Kiểm thử cục bộ trước. Báo rõ dữ liệu mô phỏng, preview và production. Chỉ thử hai câu production sau khi chủ dự án duyệt. Giữ nguyên Reader, quy trình kiểm định và dữ liệu production trong bản P0 này.

### vN3.4.6a P0.3 · Model-First Legal Assistant (Khôi phục trí thông minh NLaws AI)

- **Model là bộ não; kho NLaws là nguồn bổ sung và kiểm chứng:** Luôn cho phép gọi model đối với mọi câu hỏi thuộc quyền tài khoản kể cả khi retrieval rỗng hoặc nguồn RAG lỗi/timeout; không phụ thuộc truy cập live `vbpl.vn` (chỉ bật khi `NLAWS_ENABLE_LIVE_VBPL=1`).
- **Ba trạng thái trả lời bắt buộc (`groundingMode`):** `FULL_CORPUS` (đủ căn cứ, gắn thẻ Điều/Khoản/Điểm đã đối chiếu), `PARTIAL_CORPUS` (trả lời trọn vẹn, phân biệt phần đã xác minh với phần cần kiểm tra thêm), `MODEL_REASONING` (kho trống vẫn phân tích, đưa hướng giải quyết và giới hạn, không gắn tag giả hay bịa số hiệu/link), cộng `PROVIDER_FALLBACK` (chỉ dùng căn cứ kho dự phòng + báo lỗi dịch vụ rõ ràng khi model thực sự không phản hồi). Nghiêm cấm thay toàn bộ câu trả lời hợp lệ bằng một dòng “Chưa đủ căn cứ để kết luận”.
- **Hậu kiểm theo nhận định (`auditModelFirstAnswer`, `validatorVersion = 'vn346a.p03'`):** Giữ nguyên tiêu đề, diễn giải, lập luận đa tiền đề, khuyến nghị và câu hỏi làm rõ; chỉ chặn/loại bỏ nhận định sai nghiêm trọng (trích dẫn giả, sai số hiệu/phạm vi Điều Khoản, văn bản hết hiệu lực bị khẳng định đang áp dụng, đảo cực cấm/cho phép, xóa ngoại lệ bắt buộc, mâu thuẫn định lượng luật định, HTML/URL không an toàn).
- **Bảo toàn hệ thống:** Giữ nguyên 3 tier AI, provider/model, ngưỡng Auto 55/90, PII Gate, ACL, quota, cache (chỉ cache `FULL_CORPUS` sạch lỗi), PR 9B (chỉ học từ `FULL_CORPUS` sạch lỗi), Reader và workflow.

---

## P1 Native Legal Reader (vN3.5.1)
- Giao diện đọc văn bản công khai chỉ gồm 2 chế độ: **Toàn văn** (`word`) | **Cây văn bản** (`tree`). Không hiển thị công khai tab Bản gốc, nút Mở PDF nguồn, danh sách ảnh nguyên trang `/legal-pages/*.webp` hoặc nút chuyển hướng ra ngoài.
- Endpoint `GET /api/v1/documents/:id/original` và `GET /api/v1/documents/:id/fidelity-audit` bắt buộc xác thực Staff/Admin (trả `403 FORBIDDEN` cho người dùng thường/công khai).
- Khối bảng/công thức/biểu mẫu chưa tái tạo chắc chắn phải hiển thị trung thực **"Nội dung đang được kiểm định"** ngay tại chỗ, không bịa nội dung và không xóa cảnh báo.
- Kiểm định 5 tầng (`nativeReaderAudit.ts`): Text, Structure, Table/Media, Metadata/Validity, Render với kết luận nghiêm ngặt `PASS | FAIL | NOT_VERIFIED`.
- Phong cách trả lời AI: lồng căn cứ tự nhiên trực tiếp trong từng ý (*"Căn cứ vào ... thì ..."* hoặc đặt căn cứ ở cuối câu); mục **Căn cứ pháp lý:** đặt ở cuối cùng chỉ để tổng hợp ngắn gọn.
