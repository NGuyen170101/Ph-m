# NLaws — Quy Chuẩn Kỹ Thuật, Đào Tạo AI & Triển Khai (Bắt Buộc Tuân Thủ)

> **Nguyên tắc cốt lõi:** *"Tối ưu – Chính xác – Hiệu năng – Không lỗi vặt – Không phá cái đã hoạt động tốt."*
> Mọi phiên nâng cấp, sửa lỗi hoặc đào tạo AI trên NLaws đều phải đọc và tuân thủ đầy đủ tài liệu này trước khi chỉnh sửa mã nguồn.

---

## 1. Hạ tầng & Quy trình Deploy (Không được nhầm lẫn)

- **Frontend (`apps/web` — Next.js 15 + Tailwind CSS + `.dark` class):**
  - Deploy trên **Vercel** (`nlaws.nnetwork.site`), tự động build khi push lên GitHub.
- **Backend API (`apps/api` — Fastify + PostgreSQL 16 với pgvector + Cloudflare R2):**
  - Chạy trên **Oracle Cloud Free Tier VM** tại thư mục `~/nlaws`, quản lý tiến trình bằng **PM2** (`nlaws-api`).
  - Lệnh cập nhật chuẩn trên SSH (đã lưu tại `~/up.sh`):
    ```bash
    cd ~/nlaws && git pull && npm --workspace @nlaws/shared-types run build && npm --workspace @nlaws/api run build && pm2 restart nlaws-api --update-env
    ```
  - **Cấm** chạy `npm run build` cho `apps/web` trên máy ảo Oracle Free Tier (tránh tràn RAM/OOM).
  - Lệnh kiểm tra nhanh sau khi chạy `~/up.sh`: `pm2 logs nlaws-api --lines 20 --nostream` và `curl -s http://localhost:4000/health`.
  - **Tự động deploy qua GitHub Actions (`.github/workflows/deploy-oracle.yml`):** dùng `appleboy/ssh-action@v1.2.0` với 3 GitHub Secrets (`ORACLE_HOST`, `ORACLE_USER`, `ORACLE_SSH_KEY`), chỉ trigger khi thay đổi `apps/api/**`, `packages/shared-types/**`, `package.json`, `package-lock.json` (kèm `workflow_dispatch`), tự nạp `NVM_DIR`/`PATH`, chạy `bash ~/up.sh` và kiểm tra `curl -fsS http://localhost:4000/health`. Bản mẫu lưu tại `docs/github-actions/deploy-oracle.yml` (zip luôn loại trừ `.github/` để không đè workflow trên GitHub).

---

## 2. Kiến trúc NLaws AI & Quy tắc Trích dẫn Chính xác (từ `v204.2`)

### 2.1. Agentic Legal Research (`apps/api/src/services/agenticLegalResearchService.ts` + `aiPhase3Service.ts`)
- Trước khi sinh câu trả lời (`auto` / `deep`), AI phải lập kế hoạch tra cứu và gọi 3 công cụ xác định trên kho NLaws:
  1. `searchNlawsCorpusTool`: tìm văn bản theo từ khóa/số hiệu chuẩn hóa.
  2. `readNlawsArticlesTool`: đọc nguyên văn các Điều trọng tâm trực tiếp từ DB.
  3. `checkDocumentValidityTool`: kiểm tra hiệu lực theo 4 tầng (`evaluateValidityAtDate`).
- Văn bản đã tìm thấy trong DB phải được đưa vào `agenticFoundDocKeys` để **không bao giờ** bị gán nhầm là "nguồn web bên ngoài" hay bị lọc mất.

### 2.2. Chuẩn hóa Số hiệu & Chống cướp Điều luật (`apps/api/src/services/ragRetrievalService.ts`)
- `normalizeDocNumberKey`: chuẩn hóa đồng nhất `81/2025/NQ-UBTVQH15 === 81/2025/UBTVQH15` và `202/2025/NQ-QH15 === 202/2025/QH15`, nhưng **tuyệt đối tách biệt** hậu tố khác loại (`QH15` ≠ `NĐ-CP` ≠ `QĐ-TTg`).
- `expandVietnameseLegalAbbreviations`: luôn mở rộng chữ viết tắt luật Việt Nam (`BLTTDS`, `BLDS`, `BLHS`, `BLTTHS`, `BLLĐ`, `LTTHC`, `LDN`, `LĐĐ`, `LTM`, `LHN&GĐ`, `LTCTAND`...) trong cả `isArticleCitedForDocument` và `doesPhraseMatchDoc`.
- **Khóa cứng `isSoleMatchedDoc`:** chỉ được `true` khi `matchedDocsInAnswer.length === 1 && citedDocNumbersCompactSet.size <= 1 && citedLawNamesNorm.length <= 1`. Khi câu trả lời viện dẫn từ 2 văn bản trở lên, một văn bản đơn lẻ trong DB **tuyệt đối không được cướp Điều** của văn bản khác (VD: `34/2024/QH15` không được cướp `Điều 35/37/38/39` của `BLTTDS 2015`).
- **Luật sửa đổi, bổ sung (`resolveDisplayProvisionCode`):** các điều trích dẫn sửa đổi trong luật sửa đổi (VD: `85/2025/QH15` sửa `Điều 35 BLTTDS`) phải hiển thị nhãn `Sửa đổi Điều 35`, ưu tiên thấp hơn `Điều 35` của luật gốc `92/2015/QH13`.
- **Đa dạng văn bản (Doc-Diversity-First) & Landmark Fallback:** `maxCitations` mặc định `10`; luôn giữ ít nhất 1 thẻ cho mỗi văn bản đích danh AI viện dẫn (bổ sung thẻ chuẩn `OFFICIAL_LANDMARK_DOC_META` cho các văn bản mốc như `202/2025/QH15`, `81/2025/UBTVQH15`, `85/2025/QH15`, `198/2025/QH15`, `190/2025/QH15`).

### 2.3. Giao diện Trích dẫn 1-1 (`MarkdownRenderer.tsx` + `RagCitationsWorkbenchPanel.tsx`)
- Hỗ trợ token cấu trúc `[cite:DOC:REF]` (`[cite:92/2015/QH13:D35]` → bấm nhảy chính xác 1-1 vào `Điều 35` của `92/2015/QH13`).
- `resolveClauseBoundCitation` giữ toàn bộ số hiệu trong cùng mệnh đề và tự ánh xạ chữ viết tắt chuẩn (`BLTTDS` → `92/2015/QH13`, `BLDS` → `91/2015/QH13`, `BLHS` → `100/2015/QH13`, `BLTTHS` → `101/2015/QH13`, `BLLĐ` → `45/2019/QH14`, `LTTHC` → `93/2015/QH13`).
- Khung `TRÍCH DẪN & CĂN CỨ` **tuyệt đối không fallback im lặng về `citations[0]`** khi không khớp điều luật; ưu tiên khớp đúng `articleCode` + `docNumber` chuẩn hóa, fallback sang `webSources` khớp số hiệu, hoặc hiện banner chưa đối chiếu kèm link tra cứu.

### 2.4. Parser & Viewer (`legalTextParser.ts` + `LegalDocumentViewerClient.tsx`)
- Chặn tách nhầm `Điều N.` không nằm trong ngoặc kép ngay sau câu dẫn `"Sửa đổi, bổ sung Điều N như sau:"` thành node `ARTICLE` cấp gốc.
- Client rescuer quét nhiều vòng cứu các Điều nối tiếp bị nuốt trong newline, inline và trong node `CHAPTER`/`SECTION` (tránh lỗi thiếu `259/260 Điều`).
- **Phân biệt lỗi dữ liệu gốc vs. lỗi parser trước khi sửa code:** Khi gặp văn bản thiếu Điều (`N-1/N`), kiểm tra trực tiếp JSON từ `GET /api/v1/documents/:id` xem chữ `Điều X` có tồn tại trong DB/R2 không; chỉ sửa parser/rescuer khi chuỗi đó có trong DB nhưng bị tách sót.

---

## 3. Cách "dạy" thêm bài học mới cho NLaws AI

Khi phát hiện một văn bản mới ban hành (VD: Nghị quyết/Luật 2026) hoặc một cặp số hiệu dễ nhầm lẫn:
1. Thêm bài học vào `apps/api/src/services/citationLearningGuardService.ts` (`preferredDocNumbers` & `excludedDocNumbers`).
2. Nếu là văn bản nền tảng quan trọng chưa có toàn văn trong DB, thêm metadata chính thống vào `OFFICIAL_LANDMARK_DOC_META` trong `apps/api/src/services/ragRetrievalService.ts`.
3. Viết thêm 1 test thực thi thật vào `apps/api/src/tests/v204AgenticAndParserRuntime.test.mjs` để khóa vĩnh viễn không tái phạm.

---

## 4. Checklist Bắt Buộc Trước Khi Xuất Bản Mọi Phiên Bản Mới

1. **Kiểm tra chặt kiểu TypeScript (`tsc` compatibility):**
   - Đối chiếu mọi field/union/arity với `packages/shared-types/src/*` (`LegalDocument`, `ValidityStatus`, `WebGroundingSource`) và các service (`PointInTimeValidityReport`, `SystemLogSource`, `callGeminiGrounded`, `extractFocusedProvisionExcerpt`).
   - Không chỉ tin `esbuild` (vì `esbuild` bỏ qua type-check trong khi Oracle VM chạy `tsc -p tsconfig.json`).
2. **Cấm lỗi Regex trong Template Literal:**
   - Mọi `new RegExp(\`...\`)` phải escape hai dấu gạch chéo ngược (`\\s`, `\\d`, `\\b`, `\\w`, `\\S`). Tuyệt đối không viết `\s`, `\d`, `\b` đơn trong template literal.
3. **Chạy đủ toàn bộ 10 bộ test API (121+ tests, 0 fail):**
   - Bắt buộc bao gồm `v204AgenticAndParserRuntime.test.mjs` (test thực thi thực tế các module TypeScript).
4. **Đóng gói FLAT Zip sạch:**
   - `package.json` nằm ngay ở gốc zip.
   - Loại bỏ `.git/`, `.github/`, `node_modules/`, `.next/`, `dist/`, `.turbo/`, `.env*`.
   - Không để lộ khóa bí mật hoặc giá trị biến môi trường.

---

## 5. Tính năng đã xác minh từ `v205.0` & Quy tắc Tự động Ghi nhớ

- **Vá Điều khoản khuyết 1-chạm (`legalDataAuditService.ts`, `adminRoutes.ts`, `AdminDataAuditPanel.tsx`):**
  - Endpoint `POST /api/v1/admin/data-audit/patch-missing-article` dùng `buildMissingArticlePatchPlan` + `patchMissingArticleInDb` để tách cây Điều/Khoản/Điểm và chèn đúng vị trí `order_index` giữa Điều `N−1` và `N+1`, tự dịch chỉ mục các nút phía sau và gọi `markDocumentManuallyUpdated` làm mới cache DB/R2 (hỗ trợ tự đồng bộ bảng `legal_provisions` nếu văn bản đang chỉ lưu trên R2).
- **Tối ưu Mobile & Điều hướng nhanh Trình đọc Luật (`LegalDocumentViewerClient.tsx`, `globals.css`):**
  - Áp dụng `content-visibility: auto` (`.nlaws-cv-chapter` và `.nlaws-cv-item`) cho cả chế độ Cây và chế độ Trang giấy Word/A4.
  - Cụm điều hướng nổi gồm nút `# Điều` (nhảy nhanh theo số Điều), nút `↑` lên đầu trang, nút `Mục lục` kèm `%` tiến độ đọc và bộ lọc `Tất cả / Chương-Mục / Điều`.
- **Quy tắc tự động đồng bộ ghi nhớ (Bắt buộc):**
  - Mọi quy tắc kỹ thuật mới, thay đổi hạ tầng/setup, endpoint hoặc nâng cấp quan trọng đã được xác minh chạy tốt (không lỗi) đều phải được **tự động bổ sung song song** vào `docs/AI_ENGINEERING_RULES.md` và bộ nhớ dài hạn của trợ lý AI, tuyệt đối không ghi các phần chưa xác minh hoặc đang lỗi.
- **Tái dựng bảng PDF bị rã dòng & Tự cứu lỗi tách chữ `Đi ều N.` (`v205.1`):**
  - `LegalDocumentViewerClient.tsx` (`parseWordRichBlocks` + `tryParseBrokenPdfLegalTable`): tự nhận diện bảng bắt đầu bằng `STT`/`TT` có tiêu đề IN HOA bị PDF ngắt dòng (`TÊN` + `QUY HOẠCH`, `VĂN` + `BẢN QUY ĐỊNH`) và các dòng dữ liệu bị dính liền trước trích dẫn văn bản QPPL (`Luật ...`, `Nghị định ...`), render thành bảng HTML đầy đủ viền ở cả chế độ **Cây** và chế độ **Trang giấy Word/A4**.
  - `repository.ts` (`normalizeVietnameseHomoglyphs` + `SWALLOWED_INLINE_ARTICLE_RE` + `breakInlineSwallowedArticles`) và client rescuer: tự sửa lỗi tách chữ PDF `Đi ều N.` → `Điều N.` và tách Điều kế tiếp bị dính sau số hiệu văn bản (VD: `31/2024/QH15 Đi ều 244.` trong Luật Đất đai 2024 → tự cứu đủ `260/260 Điều`).
- **Chống R2 OCR lỗi ghi đè bản PostgreSQL sạch & chuẩn hóa OCR số Điều (`v205.1` — case Luật Cạnh tranh `23/2018/QH14`):**
  - Trong `fetchSingleLegalDocument` (`repository.ts`), khi `r2IsNewerThanPg = true`, **tuyệt đối không** cho bản R2 ghi đè bản PostgreSQL sạch nếu `pgArticleCount >= 5` và `r2ArticleCount < Math.max(pgArticleCount - 2, Math.floor(pgArticleCount * 0.92))` (chặn lỗi bản R2 OCR 30 Điều đè lên bản Supabase 118 Điều).
  - `normalizeVietnameseHomoglyphs` (`repository.ts`) và `parseVietnameseLegalText` (`legalTextParser.ts`) tự nối các lỗi OCR tách chữ/số trong tiêu đề Điều (`Đi ều 244.` → `Điều 244.`, `Điều 2 4 .` → `Điều 24.`, `Điều 11 7 .` → `Điều 117.`), đồng thời `healSwallowedArticlesInProvisionTree` tách Điều bị dính vào `heading` của `CHAPTER`/`SECTION` và `flattenTocEntries` cắt sạch tiêu đề Chương dài trong Mục lục.
- **Khóa chống lọc sót `MISSING_ARTICLES` (`v205.2` — case BLTTHS `101/2015/QH13`):**
  - `detectMissingArticles` (`legalDataAuditService.ts`) loại bỏ ngưỡng `maxNum <= len*2 + 25` vốn làm bỏ sót Bộ luật/Luật thiếu trên 50% số Điều; bắt cụt đuôi cho `BO_LUAT`/`LUAT` ngay cả khi kết thúc bằng dấu chấm nếu thiếu `Điều khoản thi hành`; và đối chiếu mốc tổng số Điều chính thức (`KNOWN_OFFICIAL_ARTICLE_COUNTS`: `101/2015/QH13` = 510, `91/2015/QH13` = 689, `92/2015/QH13` = 517, `100/2015/QH13` = 426, `93/2015/QH13` = 372, `45/2019/QH14` = 220, `31/2024/QH15` = 260, `23/2018/QH14` = 118, `59/2020/QH14` = 218).
- **Tự tách Điều đầu Chương bị nuốt cùng dòng (`v205.3` — case Luật Doanh nghiệp `59/2020/QH14` `206→218 Điều`):**
  - `healSwallowedArticlesInProvisionTree` (`repository.ts`) bổ sung `SWALLOWED_CHAPTER_ANY_ARTICLE_RE` để tách cả các `Điều N.` dính cùng dòng sau tên Chương/Mục trong `content` của `PART`/`CHAPTER`/`SECTION` (VD: `NHỮNG QUY ĐỊNH CHUNG Điều 1. Phạm vi điều chỉnh...`).

- **`v205.4` — Root-Clean BLTTHS `Điều 413` & Luật Đất đai `Điều 244(x2)` Dedup**: Sửa lỗi `matchStart` trong `healSwallowedArticlesInProvisionTree` (`apps/api/src/db/repository.ts`): luôn cắt từ vị trí chữ `Điều/ĐIỀU/Ðiều` bằng `m[0].search(...)` thay vì `m[1]` (tránh trường hợp `SWALLOWED_LINE_ARTICLE_RE` có `m[1]` là số Điều làm cắt mất chữ `Điều ` ở `Chương XXVIII` → cứu trọn `Điều 413` BLTTHS `101/2015/QH13` lên `510/510`). Bổ sung `deduplicateRescuedArticlesAgainstOriginals` loại bỏ nút `ARTICLE` tổng hợp (`:h:`/`:hh:`) nếu nút `ARTICLE` gốc cùng số Điều đã tồn tại trong DB (vừa dọn sạch đuôi `Đi ều 244.` khỏi Khoản 4 Điều 243, vừa đưa Luật Đất đai `31/2024/QH15` về đúng `260/260`). Test: **122/122 PASS**.

- **`v205.5` — Admin Data Audit chuẩn xác ngang SSH & Nút `Làm sạch DB gốc (1 bấm)`**: Nâng cấp `runFullRepositoryDataAudit` (`apps/api/src/services/legalDataAuditService.ts`): (1) ưu tiên quét sâu Cloudflare R2 cho toàn bộ 9 Bộ luật/Luật trọng điểm + `HIEN_PHAP`/`BO_LUAT`/`LUAT` trước `NGHI_DINH`/`THONG_TU` (tối đa 80 VB R2, chuẩn hóa `normalizeVietnameseHomoglyphs`) giúp Admin Audit bắt trúng cả `91/2015/QH13` (R2, thiếu 5 Điều `18, 155, 367, 414, 417`); (2) đối soát song song `Raw DB` vs `Live sau tự vá` (`storageSource`, `rawArticleCount`, `healedArticleCount`, `expectedArticleCount`, `duplicateArticleCodes`, `canAutoHealDb`), phát hiện cả VB thừa nút dẫn chiếu giả trong PG như `31/2024/QH15` (`275 → 260`); (3) bổ sung `healDocumentProvisionsInDb` + `POST /api/v1/admin/data-audit/heal-db` + nút **`Làm sạch DB gốc (1 bấm)`** trong `AdminDataAuditPanel.tsx` (có chốt chặn an toàn >=85% Điều duy nhất, transaction `BEGIN..COMMIT`, ghi `audit_logs`). Test: **123/123 PASS**.

- **`v205.6` — Quét sâu 100% toàn kho (PG + toàn bộ R2) chạy ngầm & Làm sạch DB gốc hàng loạt**: Bổ sung `startFullRepositoryDeepAuditJob`, `getLastFullDeepAuditResult`, `healDocumentsBatchInDb` (`apps/api/src/services/legalDataAuditService.ts`) + 3 endpoint (`POST /api/v1/admin/data-audit/deep-scan`, `GET /api/v1/admin/data-audit/deep-scan/latest`, `POST /api/v1/admin/data-audit/heal-db-batch`). Streaming từng lô 12 file Cloudflare R2 trên toàn bộ >9.000 VB (không giữ `fullBodyText` trong RAM, đảm bảo RAM < 30MB an toàn tuyệt đối cho Oracle Free Tier), hiển thị tiến độ thời gian thực qua `AdminLiveProgressCard`, lưu cache kết quả quét sâu mới nhất và bổ sung nút **`Quét sâu 100% toàn kho (PG + R2)`** + **`Làm sạch DB gốc hàng loạt`** trong `AdminDataAuditPanel.tsx`. Test: **124/124 PASS**.

- **`v205.7` — Tăng tốc 100× `Làm sạch DB gốc` (Chunked Multi-Row INSERT) & Loại báo giả Luật sửa đổi**: Chuyển vòng lặp chèn từng dòng trong `healDocumentProvisionsInDb` (`apps/api/src/services/legalDataAuditService.ts`) sang multi-row chunked `INSERT` (`CHUNK_SIZE = 200` nút/query) → giảm `100/2015/QH13` (4.808 nút) từ ~3 phút xuống **< 1 giây**, hết hẳn tình trạng treo `Đang làm sạch...`. Bỏ qua cảnh báo thiếu Điều giả cho các văn bản *sửa đổi, bổ sung một số điều* (`isAmendingDoc`: `67/2020/QH14`, `12/2017/QH14`, `62/2020/QH14`, `07/2022/QH15`, `61/2014/QH13`, `71/2014/QH13`, `48/2014/QH13`). Test: **125/125 PASS**.

### Nguyên tắc bắt buộc: Đóng gói 1 bản chạy luôn (Zero Piecemeal Hotfix)
- **Không xuất bản vá vặt liên tiếp**: Trước khi đóng gói bất kỳ bản `.zip` nào, bắt buộc rà đủ 3 chốt chặn:
  1. **Kiểu trả về TypeScript thật**: Đọc đúng chữ ký hàm nguồn trước khi gọi (VD: `fetchSingleLegalDocument` trả về `{ document: LegalDocument | null; isDemoDataset: boolean }`; `actor` trong `adminRoutes.ts` dùng `actor.actorId` / `actor.displayLabel`).
  2. **Hiệu năng SQL số lượng lớn**: Tuyệt đối không dùng vòng lặp `INSERT` từng dòng cho bảng `legal_provisions` (có thể tới 4.800+ nút/VB) — luôn dùng multi-row chunked `INSERT` (`CHUNK_SIZE = 200`) để hoàn thành < 1 giây, không timeout Supabase.
  3. **Edge-case văn bản pháp luật Việt Nam**: Luôn kiểm soát báo giả cho *Luật/Nghị định/Thông tư sửa đổi, bổ sung một số điều*, *Quy chế kèm theo* đánh số lại từ Điều 1, và phân biệt `Điều 16` với `Điều 16a`.

- **`v205.8` — Khử triệt để nút Điều trùng lặp (`693 → 689 Điều`) & Chống lặp tiêu đề Phần/Chương (`PHẦN THỨ SÁU — ĐIỀU KHOẢN THI HÀNH`)**: Nâng cấp `healFalsePositiveArticlesInProvisionTree` (`apps/api/src/db/repository.ts`) và `healFalsePositiveArticlesOnClient` (`apps/web/src/components/LegalDocumentViewerClient.tsx`) với bộ chấm điểm chất lượng 2 lượt theo khóa chính xác (`parseArticleKey`: tách riêng `Điều 18` vs `Điều 18a`, bảo toàn `Phụ lục`): ưu tiên giữ nút có tiêu đề sạch (+500), không synthetic (+100), có khoản/điểm con, phạt bản rỗng tiêu đề bị dính `"Điều N."` trong nội dung (-250) và xóa sạch bản trùng thay vì nhồi text sang Điều trước. Đồng thời chặn client rescuer tạo bản trùng khi `expectedNext` đã tồn tại, mở `canAutoHealDb` ngay cả khi dư 1 Điều (`rawArtCount > healedTotal`), xóa toàn bộ bản trùng khi `overwriteIfExists` trong `buildMissingArticlePatchPlan`, và thêm `dedupeStructuralCodeAndHeading` khử lặp đuôi tiêu đề ở cả Mục lục, Dạng cây lẫn Dạng Word A4 (`PHẦN THỨ SÁU ĐIỀU KHOẢN THI HÀNH — ĐIỀU KHOẢN THI HÀNH` → `PHẦN THỨ SÁU — ĐIỀU KHOẢN THI HÀNH`).
  - **Bù & hiển thị "Căn cứ ban hành" toàn kho (`v205.8`)**: Gỡ bỏ rào cản `AND EXISTS (SELECT 1 FROM legal_provisions ...)` từng làm bộ bù Căn cứ bỏ qua 8.978 VB trên R2 (kẹt ở 0.9%) và bỏ qua các VB đã có nút `Phần mở đầu` nhưng bị thiếu dòng `Căn cứ...` (như `31/2024/QH15`). Chuẩn hóa `extractPreambleFromLegalText` + `extractWordPreambleLines` để tự nối dòng bị ngắt cứng giữa câu (`"Quốc hội ban hành Luật Đất\nđai."` → 1 đoạn chuẩn NĐ 30), giữ nguyên `Phần mở đầu` đã bù trong PG khi đọc ruột từ R2 (`repository.ts`), và nâng trần chạy lô từ 80 lên **500 VB / lượt**.

- **v205.9 Verified Audit Hardening**: Generalized `isAmendingDoc` (catches `Thông tư/Pháp lệnh số ... sửa đổi, bổ sung, bãi bỏ một số điều`, `bãi bỏ một số điều/văn bản`, `đính chính`), enabled Live-Healed SSH-parity verification for **both PG and R2** `MISSING_ARTICLES` items in `startFullRepositoryDeepAuditJob` (auto-dropping R2 false alarms when live parser+healer achieves 0 missing/0 dupes and recomputing summary), fixed stuck `Đang quét sâu 100%...` button in `AdminDataAuditPanel.tsx` (`setDeepAuditJob(finishedJob)` in `onComplete`), and added 1-click `Copy DS số hiệu` for filtered items.

- **v205.10 (Thuật toán gốc Kiểm toán R2 + Chống HTTP 429 + So khớp Tên–Ruột chuẩn lập pháp):**
  - `r2DocumentService.ts`: Phân biệt rõ `RATE_LIMITED` (HTTP 429), tự động retry/backoff (tối đa 2 lượt, tôn trọng `Retry-After`), và export `parseRawTextToProvisionTree` để parse cây điều khoản ngay trong RAM không gọi lại mạng R2.
  - `legalDataAuditService.ts`: (1) `startFullRepositoryDeepAuditJob` tự điều tốc chống 429 (`batchSize = 8 → 4`, pause `50ms → 400ms` + cooldown `1500ms`, log minh bạch `khớp / 404 / 429 / lỗi mạng`) và chạy đối soát Live-Healed (`parseRawTextToProvisionTree` + `healSwallowedArticlesInProvisionTree`) ngay trong RAM trên toàn bộ R2 (0 gọi lại R2 lần 2, loại bỏ triệt để hiện tượng `Live sau tự vá: 0 Điều`); (2) `extractRepresentativeBodySample` trích đúng cửa sổ `Chương I / Điều 1–3` (1.800 ký tự) thay vì 500 ký tự phần Căn cứ; (3) `evaluateTitleBodyMatch` chuẩn hóa biến thể chính tả `i/y` (`sỹ/sĩ`, `kỹ/kĩ`...), bỏ phạt tụt `× 0.45` khi tỷ lệ khớp gốc `>= 50%`, nhận diện đúng `docNumber` trong ruột và luật sửa nhiều luật; (4) `isAmendingOrRepealingTitle` nhận diện tổng quát mọi tiêu đề sửa đổi/bổ sung/bãi bỏ/đính chính/thay thế (kể cả `Luật Sửa đổi Luật ...`).
  - `AdminDataAuditPanel.tsx`: Sửa tràn mép phải hàng nút thao tác trên mobile (`w-full lg:w-auto lg:shrink-0`).

### v205.11 (2026-12-22) — Sửa triệt để lỗi mất dòng "Căn cứ Hiến pháp..." & Giải mã HTML DLPL
- **`apps/web/src/components/LegalDocumentViewerClient.tsx` (`extractWordPreambleLines`) & `apps/api/src/services/preambleBackfillService.ts` (`isNoisePreambleHeaderLine`)**: Sửa regex lọc Quốc hiệu không còn dùng cờ `/i` mở rộng chưa neo dòng (trước đây khớp nhầm `Cộng hòa xã hội chủ nghĩa Việt Nam` bên trong dòng `Căn cứ Hiến pháp nước Cộng hòa xã hội chủ nghĩa Việt Nam;` khiến mất dòng Căn cứ Hiến pháp trên toàn bộ Luật/Bộ luật). Bảo vệ tuyệt đối mọi dòng bắt đầu bằng `Căn cứ / Theo đề nghị / Xét đề nghị` và câu `ban hành`; chỉ lọc Quốc hiệu IN HOA đứng riêng 1 dòng.
- **`apps/api/src/services/ingestion/dlplAdapter.ts` (`stripDlplHtmlToLegalText`)**: Giải mã đầy đủ HTML entities tiếng Việt (thập phân `&#7896;`, hex `&#x...;`, Latin-1 `&Aacute;`, `&Ograve;`... + NFC), bỏ thẻ inline (`<span>`, `<b>`, `<i>`...) không chèn dấu cách tránh tách chữ (`Sửa đ ổ i`), và trải phẳng bảng bố cục Quốc hiệu/Chữ ký thay vì sinh bảng Markdown `| --- |`.
- **`apps/web/src/components/layout/AppShell.tsx`**: Nâng phiên bản hiển thị lên `v205.11`.
- **Animate UI + Lucian UX/UI Balance (`BlurReveal.tsx`, `LegalIcons.tsx`, `globals.css`, `AppShell.tsx`)**: Thêm primitive `Blur` / `Blurs` native trên `motion/react` (spring stiffness 200 / damping 20, đồng bộ `MotionProvider` tempo, giữ nguyên nét rõ dưới `prefers-reduced-motion`) và vi tương tác `animate-on-hover` cho bộ icon Lucide (`NavModuleIcon`, `IconBell`). Áp dụng chọn lọc cho tiêu đề mô-đun, danh sách thẻ tìm kiếm và khối Quốc hiệu đầu văn bản, giữ nguyên 100% hệ thống `Lucian*` hiện có.
- **Tối giản thanh nổi đọc văn bản (`LegalDocumentViewerClient.tsx`)**: Gỡ bỏ 3 widget nổi trùng lặp che chữ khi đọc trên mobile (`LucianGooeyMenu` nút `+`, `LucianReadingProgress` góc trái dưới, và nút `ScrollToTopButton` thứ 2); chỉ giữ đúng 1 cụm gọn duy nhất ở góc dưới phải (`↑` + `# Điều` + `≡ Mục lục %`) sát đáy `bottom-5`.

### v205.12 (2026-12-22) — Lucian + Animate UI Polish, Dead-Code Cleanup & Hot News Studio Remake
- **Lucian UI/UX + Animate UI**: Upgraded `LegalNewsPortalSection.tsx` (`LucianTabs`, `Blurs` staggered reveal, `LucianThinkingShimmer`, `LucianEmptyState`), `AdminNewsPanel.tsx` (`LucianTabs` 4-mode switcher + `LucianCopyButton`), and `SearchModule.tsx` (`Blur` Hero entrance).
- **Codebase Cleanup & Perf**: Removed 5 verified dead files (`LucianGooeyMenu.{tsx,css}`, `LucianReadingProgress.{tsx,css}`, `apps/api/src/services/workspaceService.ts`), removed duplicate unused `buildPageRange()` helpers, parallelized `syncAutoLegalNewsFeeds()` (`Promise.allSettled`), and fixed `sanitizeArticleMarkdown()` regex that previously stripped standalone `&` in prose.
- **Hot News & Viral Legal Studio Remake**: Expanded `RSS_SOURCES` to 8 feeds (5 official legal newspapers + Dân Trí + Tin nóng 60s & Đời sống MXH + Theanh28 / Xu hướng Viral & Luật). Remade `generateHotSearchLegalArticle()` with 4 modes (`QUOTE_AND_COMMENT`, `REWRITE_ORIGINAL`, `VIRAL_SHORT_60S`, `SEO_LEGAL_GUIDE`), editorial tones, direct source article/URL/raw-text paste support, and 1-click "Sinh bài Hot" from any fetched article.

### v205.13 (2026-12-22) — Global Button/Tag Tactile Polish & DLPL Extended Legal Hub (Nhóm 1, 2, 3 + Biểu mẫu - Hợp đồng)
- **Global Button/Tag Standardization (`apps/web/src/app/globals.css`)**: Deduplicated `.nlaws-pressable`, applied GPU-only smooth transition and subtle tactile press (`scale3d(0.975, 0.975, 1)`) globally across all interactive `<button>` elements with `prefers-reduced-motion` guard.
- **DLPL Extended Datasets Backend (`apps/api/src/services/dlplDatasetsService.ts` + `legalToolsRoutes.ts`)**: Added 2-tier RAM (15m) + PostgreSQL (`dlpl_dataset_cache`, 24h search/detail, 7d catalog) cached integration for DLPL Group 1 (79 Law Fields, Law Types, Document Relation Types, Statuses), Group 2 (Judgments / Bản án), Group 3 (Administrative Procedures / TTHC), and Forms & Contracts (`/v1/forms`), using `stripDlplHtmlToLegalText` for clean Vietnamese rendering.
- **DLPL Legal Hub UI (`apps/web/src/components/DlplLegalHubPanel.tsx`)**: Added collapsible 4-tab hub (`LucianTabs`, `Blurs`, `LucianThinkingShimmer`, `LucianEmptyState`, `LucianPagination`, `LucianCopyButton`, `ModalPortal` detail viewer) wired into `SearchModule.tsx` and as a dedicated `Kho Biểu mẫu & HĐ` sub-tab in `StandardDraftTemplatesPanel.tsx`.

- **v205.14**: Hotfix TypeScript build Vercel trên `DlplLegalHubPanel.tsx` (bổ sung prop bắt buộc `open` + `onClose` cho `ModalPortal`).

- **v205.15**: Nâng cấp `dlplDatasetsService.ts` sang kiến trúc **Local-First PostgreSQL vĩnh viễn** (`dlpl_datasets` + Write-Through Harvest + giãn nhịp chống 429 + `/api/v1/tools/dlpl/stats`), nối trực tiếp Biểu mẫu/Hợp đồng + Bản án + TTHC từ PostgreSQL nội bộ vào RAG AI Tư vấn (`askRagAssistant`) & AI Soạn thảo (`generateLegalDraft`) với 0 gọi mạng ngoài, bổ sung script đồng bộ vĩnh viễn `apps/api/scripts/dlpl-sync-datasets.mjs`.

- **v205.16**: Chuẩn hóa endpoint DLPL thật (`judgments` dùng `/v1/legal-documents?database=ban-an`, `procedures` dùng `/v1/administrative-procedures`, `forms` dùng `/v1/forms` có từ khóa mặc định tránh 422), lọc sạch chuỗi `NULL` & mã `legal_basis` dạng số, và gộp gọn 4 nhóm vào đúng phân hệ tự nhiên (Biểu mẫu vào Modal Kho mẫu Soạn thảo AI kèm nút Soạn ngay bằng AI, TTHC vào Thủ tục HC & ĐKDN, Bản án vào tab 2 Tìm kiếm & Thư viện VB, Danh mục 79 lĩnh vực + Loại quan hệ vào Sơ đồ quan hệ văn bản).

- **v205.17**: Xóa bỏ hoàn toàn dòng stub `(Tin được tổng hợp tự động từ...)`; nâng cấp bộ bóc toàn văn báo chí Việt Nam (giữ đầy đủ đoạn văn, tiêu đề mục `h2/h3` và ảnh minh họa gốc cho VietNamNet, VnExpress, Dân Trí, Tuổi Trẻ, Thanh Niên, Pháp Luật TP.HCM), tự động nâng cấp bài cũ ngay khi người dùng mở đọc (`getLegalNewsById`), và thêm 3 chế độ kéo tin trong Admin (`AUTO_SMART`, `FULL_ORIGINAL`, `AI_REWRITE`).

### v205.19 (2026-12-22)
- **Kho mẫu Soạn thảo AI**: Đổi nút thành `Kho mẫu`; tab modal thành `Mẫu NLaws` | `Biểu mẫu & HĐ mở rộng`; xóa tag xanh `Kho nội bộ / Cache tức thì`; xóa nút `Xem chi tiết` trên biểu mẫu và giữ duy nhất nút `Soạn ngay`.
- **Chống đơ cuộn Modal di động (Pull-to-Refresh)**: `ModalPortal.tsx` + `globals.css` khóa đồng thời `html` và `body` (`nlaws-modal-locked`, `overscroll-behavior-y: none`, `overflow: hidden`) + `overscroll-contain touch-pan-y` trên các khung cuộn.
- **Tinh gọn giao diện A/D (`SearchModule.tsx`)**: Bỏ 2 dropdown & hàng chip gợi ý trùng lặp trong khung tìm kiếm; chuyển Sắp xếp & Số lượng/trang vào ngăn `Bộ lọc` (`AnimatedCollapse`) gọn chuẩn Lucian + Animate.
- **Báo điện tử Pháp luật (`LegalNewsPortalSection.tsx` & `legalNewsService.ts`)**: Giải mã triệt để thực thể HTML tiếng Việt (`&ocirc;`, `&atilde;`, `&#7915;`...) cả khi ghi lẫn khi đọc; thay nút cam thu gọn bằng dải trượt ngang giới thiệu các bản tin nổi bật.

### vN02q – vN02r (2026-12-23 – 2026-12-24) — Chuẩn hóa Giao diện Đọc Luật, Chú thích VBHN & Popover Neo
- **Thanh công cụ & Tab chuẩn N-MDS (`LucianTabs.tsx`, `LucianTabs.css`, `LegalDocumentViewerClient.tsx`)**:
  - Bổ sung `size="xs"` (`26px` mobile / `28px` desktop, giữ nguyên pill trượt GPU) để gom thanh công cụ trình đọc luật về đúng 1 hàng gọn.
  - Gỡ lớp phủ gradient trắng `.u039-shell::before / ::after` và chuyển viền bo tròn + nền sang `.u039-shell` (`overflow: hidden`) đồng bộ toàn dự án.
- **Khối Chú thích VBHN (`FormalFootnotesBlock`) & Chống tách nhầm Điều**:
  - Tách riêng khối chú thích cuối văn bản toàn chiều rộng sau Footer 2 cột (kể cả khi có hoặc không có `Phụ lục / Báo cáo` phía sau), làm sạch `parseClosingFooterContent()`, bổ sung bộ gộp chú thích hậu-footer cho bản ghi cũ (VD: `190/2026/VBHN-LQ-VPQH`) và `mergeWrappedFootnoteLines()` để nối các dòng bị ngắt giữa câu trong chú thích (VD: `[3] Điểm / này được sửa đổi...`).
  - Đồng bộ `apps/api/src/services/legalTextParser.ts` và `apps/web/src/lib/legalTextParser.ts` để chú thích và câu trích dẫn không bị parse nhầm thành `Điều` mới hoặc cụm `QUY ĐỊNH / NHƯ SAU:`.
- **Khôi phục Popover neo theo phần tử trên Mobile (`InteractionMotionUI.tsx`)**:
  - `MotionAnchoredPopover` dùng cơ chế neo và tự kẹp theo khung nhìn (tự tính width/left/height và tự lật trên/dưới trên mobile), loại bỏ ép chuyển thành bottom-sheet cho các nút `?`, `⚙️` và popover tương tự.

### vN02s (2026-12-24) — Nâng cấp Gemini API & Embeddings RAG (Zero Breaking Changes)
- **Embeddings & pgvector (`apps/api/src/services/semanticSearchService.ts`)**:
  - Loại bỏ model đã ngừng hỗ trợ `text-embedding-004`; giữ mặc định `gemini-embedding-001` (768 chiều) để không làm lệch không gian vector pgvector hiện hữu.
  - Bổ sung chuẩn hóa `l2Normalize()` bắt buộc cho mọi vector `< 3072` chiều, hỗ trợ định dạng prompt cho `gemini-embedding-2`, và chuyển API key từ query string sang header `x-goog-api-key`.
- **Chuỗi model LLM & Bảo mật API key (`ragRetrievalService.ts`, `documentFileExtractor.ts`, `multiProviderLlm.ts`)**:
  - Giữ nguyên ưu tiên `process.env.GEMINI_MODEL`; cập nhật chuỗi mặc định/dự phòng `gemini-helium` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`; truyền API key qua header `x-goog-api-key`.

### vN02t – vN02v (2026-12-24) — Tuân thủ Pháp lý, Bảo mật `vibe-check` & CSP Nonce động (Next.js 15 + Vercel)
- **Tuân thủ pháp lý & Nghị định 13 / Luật BVDLCN 2025 (`vN02t`)**:
  - Bổ sung trang `/chinh-sach-cookie` (`apps/web/src/app/chinh-sach-cookie/page.tsx`), `/chinh-sach-hoan-tien` (`apps/web/src/app/chinh-sach-hoan-tien/page.tsx`) và `CookieConsentBanner.tsx` (gắn trong `apps/web/src/app/layout.tsx`).
  - Bổ sung checkbox đồng ý Chính sách bảo mật / Điều khoản / Cookie mặc định chưa tick (opt-in bắt buộc) khi đăng ký trong `apps/web/src/components/AuthPortalModal.tsx`.
  - Bổ sung `Content-Security-Policy` và `Cross-Origin-Resource-Policy` trên backend API (`apps/api/src/server.ts`).
- **Bảo mật Header & CSP Nonce động không phá Hydration (`vN02u` → `vN02v`)**:
  - `apps/web/src/middleware.ts`: sinh nonce mật mã 128-bit theo từng request bằng Web Crypto (`crypto.getRandomValues`), cấp `script-src 'self' 'nonce-${nonce}'` (không `'unsafe-inline'`, không `'unsafe-eval'`), siết danh sách tên miền tường minh cho `connect-src` và `img-src` (gồm API `api.nlaws.nnetwork.site`, `*.nnetwork.site`, `nlaws-api.onrender.com`, `api.github.com`, mã QR `api.qrserver.com`, `img.vietqr.io`, R2 `*.r2.dev`, Google Fonts và các CDN báo pháp luật — cấm `https:` / `wss:` tự do).
  - `apps/web/src/app/layout.tsx`: đọc `x-nonce` qua `await headers()` và gắn `nonce={nonce}` cho `CHUNK_RECOVERY_SCRIPT` và `THEME_INIT_SCRIPT`.
  - `apps/web/next.config.mjs`, `apps/web/vercel.json` và `vercel.json` (thư mục gốc): tắt `poweredByHeader`, cấu hình tường minh `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` cho cả `/_next/static/(.*)` và `/(.*)` (không đặt CSP tĩnh trong `next.config.mjs`/`vercel.json` để tránh trùng lặp với CSP nonce từ `middleware.ts`).
  - **Quy tắc kiểm tra bảo mật live**: Sau mỗi lần deploy hạ tầng/header mới, chạy `python3 skills/vibe-check/scripts/check.py https://nlaws.nnetwork.site --api https://api.nlaws.nnetwork.site/health` để xác nhận sạch `FAIL`/`WARN`.

### vN03 (2026-12-24) — Cột mốc Ổn định Bảo mật & Pháp lý Toàn diện + Sạch Console 0 Lỗi
- **Vá dứt điểm `Uncaught SyntaxError: Invalid regular expression flags` (`apps/web/src/app/layout.tsx`)**: Thay regex `/_next\/static\/chunks\//` trong chuỗi template literal `CHUNK_RECOVERY_SCRIPT` (vốn bị nuốt dấu `\` thành `/_next/static/chunks//`) bằng `String(src).indexOf('/_next/static/chunks/')!==-1` để Console trình duyệt sạch 0 lỗi đỏ và cơ chế tự phục hồi chunk hoạt động đúng.
- **Xác minh thực tế 4/4 hạng mục bảo mật & pháp lý đạt chuẩn trên live (`nlaws.nnetwork.site` & `api.nlaws.nnetwork.site`)**:
  1. **Header & CSP Nonce (`vibe-check` + `curl`)**: Trang chính (`HTTP 200`) cấp `Content-Security-Policy` dùng `script-src 'self' 'nonce-...'` không `'unsafe-inline'`, khóa danh sách tên miền cho `connect-src` và `img-src`, đủ `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `HSTS` (`includeSubDomains; preload`), `Referrer-Policy`, `Permissions-Policy`; file tĩnh `/_next/static/*` trả đủ `X-Content-Type-Options: nosniff` (lưu ý bấm **Purge Everything** trên Cloudflare khi cập nhật header cho file tĩnh `immutable`).
  2. **Hạ tầng Oracle VM (`149.118.44.87`)**: Cổng PostgreSQL `5432` và ICMP Ping đã khóa kín (`TcpTestSucceeded: False`), Vercel Firewall tự bật challenge chống quét bot.
  3. **Kiểm toán IDOR & Phân quyền Admin thực tế (2 tài khoản USER độc lập)**: Tài khoản B gọi `DELETE /api/v1/workspace/folders/:id` của A bị chặn **`404 NOT_FOUND`** (cô lập theo `owner_username` trong `nlaws_user_state`), gọi `GET /api/v1/admin/overview` bị chặn **`401 UNAUTHORIZED`**.
  4. **Lịch sử Git & Thư viện npm**: `git log --all --full-history -- ".env" ".env.*" "*.env"` trống hoàn toàn (0 lộ `.env`). Ghi nhớ quy tắc: **tuyệt đối không chạy `npm audit fix --force`** để tránh ép nâng breaking change (`next@16`, `unpdf@3`, `zod@4`).

### Checklist Bắt Buộc Khi Đổi Tên Miền Hoặc Đổi VPS Oracle Cloud
- **Khi đổi tên miền (domain mới):**
  1. Cập nhật tên miền mới trong `connect-src` và `img-src` của `apps/web/src/middleware.ts`, biến môi trường CORS/URL trên `.env` của Oracle VM, biến môi trường Vercel, và webhook/return URL trên PayOS.
  2. Chạy lại `python3 skills/vibe-check/scripts/check.py https://<ten-mien-moi> --api https://api.<ten-mien-moi>/health` để xác nhận SSL, HTTPS redirect, CORS và CSP nonce; bấm **Purge Everything** trên Cloudflare nếu file tĩnh `/_next/static/*` còn dính cache cũ.
- **Khi đổi VPS mới trên Oracle Cloud:**
  1. Cập nhật IP mới vào bản ghi DNS `api.*` trên Cloudflare và 2 GitHub Secrets (`ORACLE_HOST`, `ORACLE_SSH_KEY`).
  2. Kiểm tra khóa kín cổng nội bộ trên IP mới bằng PowerShell (`Test-NetConnection -ComputerName <IP_MOI> -Port 5432` và `-Port 4000` — bắt buộc ra `False` / `failed`) và gọi `https://api.<ten-mien>/health` xác nhận `200 OK`.
- **Không cần test lại** (trừ khi sửa code auth/backend): IDOR (`404`), phân quyền Admin (`401`), lịch sử Git `.env` và `CHUNK_RECOVERY_SCRIPT`.

### vN03.1 (2026-12-24) — Chuẩn Hóa Hoạt Ảnh Đàn Hồi, Nẩy (Elastic Spring) Đồng Bộ PC & Mobile
- **Token đàn hồi dùng chung (`apps/web/src/styles/nlaws-design-system.css` & `apps/web/src/app/globals.css`)**:
  - Bổ sung hệ token đàn hồi thống nhất: `--nlaws-spring-pill: cubic-bezier(0.32, 1.24, 0.42, 1)`, `--nlaws-spring-tabs: cubic-bezier(0.32, 1.22, 0.42, 1)`, `--nlaws-spring-snappy: cubic-bezier(0.28, 1.26, 0.44, 1)`.
  - Nhịp thời lượng tối ưu riêng theo thiết bị nhưng giữ nguyên độ nẩy đàn hồi tương đương giữa PC và Mobile: `--nmds-dur-pill: 380ms` (PC) / `310ms` (Mobile `<= 767px`), `--nmds-dur-press: 250ms` (PC) / `215ms` (Mobile).
- **Toàn bộ thanh trượt viên thuốc (`LucianTabs.css`, `.nlaws-sliding-pill`)**:
  - `.u039-pill` (`LucianTabs`) nâng cấp từ `--nlaws-ease-out` phẳng sang trượt + co giãn cả `transform` lẫn `width` theo `--nlaws-spring-pill` (`will-change: transform, width; backface-visibility: hidden`), kèm độ nẩy nhấn `:active` trên `.u039-tab`.
  - `.nlaws-sliding-pill` (Topbar, Sidebar, Mobile Bottom Dock) đồng bộ `var(--nmds-dur-pill) var(--nlaws-spring-tabs)`.
- **Nút ấn, công tắc gạt & spring `motion/react` (`globals.css`, `apps/web/src/lib/motionTokens.ts`)**:
  - Nâng cấp `button`, `.nlaws-pressable` (bọc `:hover` trong `@media (hover: hover) and (pointer: fine)` để không dính hover trên màn hình cảm ứng nhưng giữ nguyên độ nẩy `:active`) và toàn bộ công tắc `[role="switch"] > span` sang `--nlaws-spring-snappy`.
  - Hiệu chỉnh vật lý lò xo `motion/react` (`motionTokens.ts`) về hệ số cản đàn hồi tự nhiên ($\zeta \approx 0.62 - 0.64$): `micro.spring` (`stiffness: 520, damping: 24, mass: 0.72`), `navigation.spring` (`stiffness: 420, damping: 24, mass: 0.85`), `highlight` (`stiffness: 440, damping: 25, mass: 0.85`), bảo toàn nguyên vẹn độ nẩy trên Mobile thông qua `scaleTransitionByTempo`.


## Cập nhật vN03.2 (2 Gói Trả Phí Pro / Pro Max & Định Tuyến Gemini 3 Tầng)
- **Kiến trúc 2 gói trả phí + Free (`subscriptionService.ts`, `aiQuotaService.ts`, `billingRoutes.ts`, `UpgradeProModal.tsx`, `LucianPlanComparison.tsx`)**:
  - `FREE` (0đ): chạy `gemini-helium` làm động cơ chính (chỉ lùi `gemini-3.5-flash-lite` khi lỗi/429), bám sát kho luật VN có trích dẫn điều khoản, khuyến nghị `AI_DAILY_QUOTA_USER=25` lượt/ngày trên production.
  - `PRO` (`99.000đ/tháng` | `990.000đ/năm`, mặc định `80 lượt/ngày`): mở khóa chế độ `Tự động` (`gemini-4-neon` + `gemini-helium`), cùng toàn bộ bộ công cụ hành nghề mà app AI phổ thông không có (Rà soát hợp đồng Redline + xuất `.docx` chuẩn NĐ 30, Ẩn danh PII, Tranh luận 4 tầng, Diff, Case Room, Cloud không giới hạn).
  - `PRO_MAX` (`249.000đ/tháng` | `2.490.000đ/năm`, mặc định `200 lượt/ngày`): mở khóa chế độ `Chuyên sâu` (`gemini-4-carbon`) cho hồ sơ tranh chấp phức tạp & hợp đồng dài, cộng dồn ngày khi nâng cấp từ `PRO` lên `PRO_MAX`.
- **Định tuyến 1 khóa `GEMINI_API_KEY` chuẩn 3 tầng (`multiProviderLlm.ts`, `ragRetrievalService.ts`, `server.ts`)**:
  - `getGeminiModelCandidatesForTier(tier)` tách biệt hoàn toàn chuỗi model theo từng tầng (`fast`: `gemini-helium` → `gemini-3.5-flash-lite`; `balanced`: `gemini-4-neon` → `gemini-helium` → `gemini-3.5-flash-lite`; `deep`: `gemini-4-carbon` → `gemini-4-neon` → `gemini-helium` → `gemini-3.5-flash-lite`), không để `lastWorkingModel` của tầng này ghi đè tầng khác.
  - Timeout và `maxOutputTokens` tự giãn theo thinking models (`fast`: 24s, `balanced`: 48s / min 3072 tokens, `deep`: 75s / min 4096 tokens).
  - Tất cả giá gói, hạn mức ngày và tên model đều có thể ghi đè qua `.env` (`apps/api/.env.example`) mà không cần sửa code.
- **Chế độ rút gọn tự động cho mọi gói đã đăng nhập (`Free`, `Pro`, `Pro Max`)**: Khi dùng hết hạn mức ngày (25 lượt AI tiêu chuẩn / 80 lượt AI nâng cao / 200 lượt AI cao cấp), hệ thống không chặn cứng 429 mà tự chuyển sang **`gemini-3.5-flash-lite` chế độ rút gọn (`compactMode: true`, `maxOutputTokens <= 768`)** kèm thanh thông báo `compactNotice` trên `RagAssistantModule` & `LucianQuotaMeter`.
- **Bảo mật key Free Tier**: `GEMINI_FREE_FALLBACK_API_KEY` (tùy chọn) **chỉ được phép dùng cho phần tràn rút gọn của gói Free (`USER`)**; gói `Pro` và `Pro Max` luôn chạy trên `GEMINI_API_KEY` trả phí.
- Đã kiểm chứng 9/9 test (`BILL1–BILL6`, `SEC1–SEC3`).

## Cập nhật vN03.3 (Tối Ưu Toàn Diện Backend Oracle VM, Frontend 4G, Editorial N-MDS & 4 Ngách LegalTech VN)
- **Phiên bản:** Tăng tuần tự từ `vN03.2` lên `vN03.3` (`AppShell.tsx`, `apps/web/src/app/van-ban/[slug]/page.tsx`). Bảo toàn nguyên tắc **“Tối ưu, không cắt bỏ”**, Dynamic CSP Nonce (`middleware.ts` + `layout.tsx`), toàn bộ khóa `nlaws_*`, định tuyến Gemini 3 tầng và chính sách giá / quota tiếng Việt.
- **1. Hiệu năng & Độ ổn định Backend (`apps/api` trên Oracle VM 2 OCPU / 12 GB RAM):**
  - **Xếp hạng tìm kiếm & `local-grounded-rag-v1` (`ragRetrievalService.ts`, `searchService.ts`, `aiPhase3Service.ts`):** Bổ sung `isAdminProcedureAnnouncementTitle()` để hạ điểm Quyết định công bố TTHC (`tieBreaker -= 130` trừ khi truy vấn số hiệu hoặc TTHC); áp dụng `getLegalHierarchyBonus()` ưu tiên thứ bậc `Hiến pháp > Bộ luật > Luật > Văn bản hợp nhất > Pháp lệnh > Nghị quyết > Nghị định > Thông tư > Quyết định`; bổ sung `isDefinitionQuery()` / `extractDefinitionTargetPhrase()` ưu tiên điều `"Giải thích từ ngữ"` thay vì `Điều 1` với câu hỏi `"... là gì"`; nâng cấp `local-grounded-rag-v1` dùng `focusedExcerpt || excerpt` kèm `heading`.
  - **Chống treo stream Anthropic (`multiProviderLlm.ts`):** `callAnthropicMessages` tự dừng đọc SSE ngay khi gặp `message_stop` hoặc `[DONE]` (`reader.cancel()`), xả phần `buffer` còn lại và trả về `fullText` đã nhận nếu timeout/abort giữa chừng mà không đặt cooldown sai.
  - **Chống rác log & tối ưu PostgreSQL (`pool.ts`, `repository.ts`, `semanticSearchService.ts`, `vbplExtractorService.ts`, `systemLogBufferService.ts`):** Negative cache 15 phút (512 URL) + rate-limit log 60s và gộp log `WARN` lặp `(×N)` cho `[VBPL-Ingestion] NOT_FOUND_404`; pool cấu hình linh hoạt (`DB_POOL_MAX`, `idleTimeoutMillis: 30000`, `DB_STATEMENT_TIMEOUT_MS=15000`, TCP `keepAlive`); tách `UNION` cho `dbSearchMatchingProvisions` để dùng GIN `idx_provisions_content_trgm` kèm LRU cache 60s và `LIMIT 5` trong `dbGetAdminOverview`; bulk `UNNEST` upsert + LRU cache 5 phút cho vector truy vấn trong `semanticSearchService.ts`.
- **2. Hiệu năng & Tốc độ Frontend (`apps/web`):**
  - **Lazy-load (`next/dynamic`):** `UpgradeProModal`, `MaintenanceOverlay`, `FormatStandardizerPanel`, `WordDocumentPreview`, `DlplLegalHubPanel`, `LegalNewsPortalSection`, `LucianDatePicker`, `LegalMemoryEducationDrawer`; trì hoãn mount `AuthPortalModal` / `UpgradeProModal` cho tới lần mở đầu tiên; lazy-import `printWordDocumentAsPdf`.
  - **Giảm re-render thừa, giữ nguyên hoạt ảnh GPU-only:** Gộp delta SSE trong `RagAssistantModule` theo `requestAnimationFrame`; tách `MemoizedRagTurnCard` + callback ổn định; memo `LucianTabs` (dedup DOM write `--x`/`--w`); tách `MemoizedSearchHitCard` + `appliedHighlight` và hoist mảng options tĩnh cho `LucianSelect`.
- **3. Thẩm mỹ Editorial & Hệ thống `--nlaws-*` (N-MDS):**
  - Đồng bộ Light/Dark qua `--nlaws-*` trong `nlaws-design-system.css` & `LucianSelect.css` (bỏ ghi đè `--ux-*` cục bộ), bọc `:hover` trong `@media (hover: hover) and (pointer: fine)` để không dính hover trên màn hình cảm ứng; khắc phục nút tải `.docx` trên Dark Mode (`nlaws-cta-primary`); làm sạch thẻ trích dẫn trong `RagCitationsWorkbenchPanel` với nút xem toàn văn tức thì; bảo toàn `AnimatedLegalIcon`, `MorphingStatusText` và toàn bộ spring token.
- **4. Cạnh tranh & 4 Ngách LegalTech Việt Nam:**
  - Bổ sung dải 6 năng lực khác biệt (`9.447+ VBPL & Đồ thị hiệu lực`, `So sánh phiên bản Diff`, `Tự ẩn danh dữ liệu PII`, `Redline HĐ & .docx NĐ 30`, `Tranh biện 4 lớp`, `Phòng hồ sơ vụ việc`), dải 3 tác vụ tập trung trên `SearchModule`, và bộ 4 ngách tình huống nhanh (`Hợp đồng & Công nợ SME`, `Lao động & Sa thải`, `Đất đai · Thừa kế · HNGĐ`, `Thuế · Hóa đơn · Xử phạt`) kèm CTA luồng mẫu trực tiếp.
  - Điểm chạm nâng cấp Pro / Pro Max tinh tế đúng ngữ cảnh (sau bản nháp, khi mở Redline / PII / Gemini 4 Neon / 4 Carbon), giữ nguyên bảng giá `99.000đ/tháng` | `249.000đ/tháng` và copy quota tiếng Việt.
- **5. Kiểm chứng:**
  - `tsc --noEmit` (`apps/api` & `apps/web`): **0 lỗi**.
  - `esbuild` syntax check trên toàn bộ 19 file `.ts`/`.tsx` đã sửa: **0 lỗi**.
  - `node --test apps/api/src/tests/billingAndPro.test.mjs apps/api/src/tests/securityAndQuota.test.mjs`: **9/9 PASS** (`BILL1–BILL6`, `SEC1–SEC3`; bổ sung fallback tìm `node_modules/.bin/esbuild` nội bộ khi không có `/opt/react-compiler`).
  - Toàn bộ bộ test API (249 tests): **0 hồi quy mới** so với `main` (174 pass / 60 fail / 15 skip so với baseline `main` 172 pass / 62 fail / 15 skip).

## Cập nhật vN03.4 (Nâng Cấp Trí Tuệ Pháp Lý Toàn Diện — 5 Pull Request)
- **Phiên bản:** Tăng tuần tự từ `vN03.3` lên `vN03.4` (`apps/web/src/components/layout/AppShell.tsx`, `apps/web/src/app/van-ban/[slug]/page.tsx`). Bảo toàn 100% nguyên tắc **"Tối ưu, không cắt bỏ"**, Dynamic CSP Nonce (`middleware.ts` + `layout.tsx`), các khóa nội bộ `nlaws_*`, định tuyến Gemini 3 tầng (`fast`/`balanced`/`deep`), 2 gói trả phí `PRO` / `PRO_MAX`, chế độ tràn rút gọn Compact Lite cho mọi gói đăng nhập, cách ly `GEMINI_FREE_FALLBACK_API_KEY` chỉ cho `USER` (Free), và hoạt ảnh đàn hồi N-MDS.
- **PR 1 — Verified Knowledge Cache & 6-Group PII Guard (`vn03_4_pr1_canonical_qa_cache.sql`, `piiRedactorService.ts`, `ragAnswerCacheService.ts`, `server.ts`):**
  - Bảng `canonical_legal_qa_cache` (PostgreSQL 16 + `pgvector(768)` + chỉ mục GIN trên `cited_doc_numbers` + HNSW trên `embedding`), lưu câu hỏi/trả lời đã xác thực căn cứ và `validity_snapshot JSONB`.
  - Bộ lọc PII bắt buộc `scrubCanonicalLegalPii()` + `assertZeroResidualPii()` quét sạch 6 nhóm (`HO_TEN`, `CCCD`/CMND/Hộ chiếu, `SDT`/`EMAIL`, `DIA_CHI`, `STK`/`MST`, `TEN_CONG_TY`) theo cơ chế **fail-closed** (`isSafeForCanonicalCache = false` khi nghi sót danh tính cá nhân đặc thù).
  - `probeCanonicalLegalQaCache()` chạy ở `preHandler` của `/api/v1/ai/rag` và `/api/v1/ai/rag/stream`: khi **HIT** (khớp băm hoặc cosine `>= 0.90` + `hasCompatibleLegalAnchors` + hậu kiểm hiệu lực trực tiếp `legal_documents` / `document_relations`), trả kết quả ngay với header `X-NLaws-Canonical-Cache: HIT` và `X-NLaws-AI-Quota-Consumed: 0` (không gọi `consumeAiDailyQuota`).
- **PR 2 — Human-like Legal Reasoning & Adaptive Model Router (`aiRouterCore.ts`, `multiProviderLlm.ts`, `ragRetrievalService.ts`, `aiPhase3Service.ts`):**
  - Phân loại sâu 6 ý định pháp lý `classifyFineLegalIntent()` (`LOOKUP`, `CALCULATION`, `SITUATIONAL`, `DRAFTING`, `AUDIT_REVIEW`, `DEBATE`).
  - Tự hạ 1 bậc tầng model & thu gọn token cho lượt follow-up ngắn (`conversationDepth >= 1`, `resolveTierExecutionBudget()`), tôn trọng tuyệt đối lựa chọn thủ công `manual_fast`/`manual_deep` và chuỗi 3 tầng Gemini.
  - Mở rộng `callGeminiGrounded` hỗ trợ đủ `'fast' | 'balanced' | 'deep'` + `conversationDepth`, ưu tiên căn cứ `CON_HIEU_LUC`, chuẩn hóa mạch tư duy luật sư 4 nhịp kèm `detectMissingDecisiveFacts()` (chỉ hỏi gạn tối đa 1–2 dữ kiện xoay chuyển kết luận).
- **PR 3 — Smart Legal Chunking/Reader & NĐ 30/2020 DOCX Post-check (`legalChunkingService.ts`, `documentFileExtractor.ts`, `vnFormatStandardService.ts`, `docxExporter.ts`, `StandardDraftTemplatesPanel.tsx`):**
  - Chuẩn hóa văn bản trích xuất từ PDF/DOCX/OCR (`NFC`, `Ð/ð → Đ/đ`, hàn gắn từ khóa cấu trúc tách rời, nối dòng gãy, khôi phục bảng Markdown) và tách đoạn 6 cấp `Phần → Chương → Mục → Điều → Khoản → Điểm` giữ trọn `breadcrumb`.
  - Lớp hậu kiểm `runNd30DraftPostCheckAndHeal()` và chốt chặn `sanitizeAndVerifyBeforeDocxExport()` trước khi đóng gói OOXML `.docx`: dọn sạch Markdown thô/thẻ ẩn `[[CITE:...]]`, chuẩn hóa placeholder về `[...............]`, tự thêm số `0` ngày `01–09` / tháng `01–02`, và tự bù thành phần bắt buộc NĐ 30/2020 (TT 68 / HD 05).
  - `StandardDraftTemplatesPanel.tsx` hiển thị trạng thái hậu kiểm và tự gọi `fetchDlplDatasetDetailApi('forms', rec.id)` khi biểu mẫu mở rộng chưa có sẵn toàn văn.
- **PR 4 — Precision Redline Audit 9.447+ VBPL (`contractRedlineService.ts`, `apiClient.ts`, `ContractRedlinePanel.tsx`):**
  - Đối chiếu trực tiếp viện dẫn hợp đồng với kho 9.447+ VBPL nội bộ (`auditContractCitationsAgainstCorpus`), bắt chính xác văn bản hết hiệu lực/thay thế và sai số hiệu/khóa Quốc hội.
  - Bộ phát hiện điều khoản trái luật/vô hiệu (`VOID_OR_ILLEGAL_CLAUSE`: thanh toán ngoại tệ nội địa, chọn song song Trọng tài + Tòa án, thử việc sai trần BLLĐ, phạt > 8% LTM, lãi > 20%/năm BLDS...) và mâu thuẫn nội bộ (`INTERNAL_CONTRADICTION`: tổng các đợt thanh toán ≠ 100%, mâu thuẫn thời hạn...).
  - Bổ sung bộ lọc nhóm lỗi & nhãn xác nhận đối chiếu kho VBPL trên `ContractRedlinePanel.tsx` chuẩn N-MDS Light/Dark.
- **PR 5 — 64 Core Legal Templates & 2-Layer Locked Lazy-Fill Cache (`seed-core-legal-templates.mjs`, `dlplDatasetsService.ts`, `AppShell.tsx`, `van-ban/[slug]/page.tsx`):**
  - Script idempotent `apps/api/scripts/seed-core-legal-templates.mjs` (hỗ trợ `--dry-run`, `--verify`) nạp **64 mẫu hợp đồng & đơn từ lõi** chia đều **16 mẫu × 4 ngách** (`nlaws_core_form_01`..`nlaws_core_form_64`, tái sử dụng schema `dlpl_datasets`, transaction multi-row upsert `ON CONFLICT (kind, id) DO UPDATE`, 100% chuẩn NĐ 30/2020 & luật hiện hành 2024–2026).
  - Cơ chế Lazy-Fill Cache **2 lớp khóa chống trùng** (`lazyFillFormContentWithLock` trong `dlplDatasetsService.ts`) cho các tiêu đề biểu mẫu trống `content_text` (`< 120` ký tự): (1) khóa RAM singleflight `inFlightFormLazyFill` theo `id`; (2) khóa PostgreSQL advisory lock `pg_try_advisory_lock(hashtext('nlaws_form_fill:' || $1))` trên kết nối session riêng có `pg_advisory_unlock` trong `finally`, sinh qua `callGeminiGrounded` tầng `fast` + hậu kiểm `runNd30DraftPostCheckAndHeal` (kèm khung deterministic NĐ 30 dự phòng `buildDeterministicNd30FormFallback`), ghi điều kiện `length(trim(content_text)) < 120`.
  - **Ngắt hoàn toàn** lệnh gọi mạng ngoài `/v1/forms/{id}` của DLPL trong `getDlplDatasetDetail('forms', id)` để bảo vệ hạn mức DLPL Starter.
- **Kiểm chứng chốt cổng phát hành `vN03.4`:**
  - `node --check apps/api/scripts/seed-core-legal-templates.mjs` & `--dry-run`: **PASS 64/64** mẫu lõi (4 ngách × 16 mẫu).
  - `npm run build -w @nlaws/shared-types`, `npx tsc -p apps/api/tsconfig.json --noEmit`, `npx tsc -p apps/web/tsconfig.json --noEmit`: **0 lỗi**.
  - `npx esbuild` (`dlplDatasetsService.ts`, `AppShell.tsx`, `van-ban/[slug]/page.tsx`): **0 lỗi**.
  - 10/10 bộ unit test bắt buộc (`billingAndPro`, `securityAndQuota`, `v204AgenticAndParserRuntime`, `vnFormatStandard`, `phase3Redline`, `vn034CanonicalCacheAndPii`, `vn034SmartRoutingAndReasoning`, `vn034ChunkingAndDocxPostCheck`, `vn034PrecisionRedlineAudit`, `vn034TemplatesAndLazyFill`): **67/67 PASS (0 fail, 0 skip)** — đồng thời bổ sung fallback `node_modules/.bin/esbuild` nội bộ trong `v204AgenticAndParserRuntime.test.mjs` theo tiền lệ PR 3 & PR 4.
- **PR 6 — Đồng bộ Thương hiệu NLaws, Ẩn Model Gốc, Chống Chớp Skeleton, Cô lập Watchlist v2 & Nâng cấp Trình đọc Văn bản Pháp luật:**
  - **Đồng bộ nhãn AI & ẩn model gốc Public UI (`uiBranding.ts`, `subscriptionService.ts`, `aiQuotaService.ts`, `AppShell.tsx`, `StandardDraftTemplatesPanel.tsx`, `RagAssistantModule.tsx`, `UpgradeProModal.tsx`, `LucianPlanComparison.tsx`, `LucianQuotaMeter.tsx`):** Thống nhất bộ chọn tốc độ/chiều sâu AI trên toàn hệ thống thành `Nhanh` · `Tự động` · `Chuyên sâu`; đổi toàn bộ hiển thị trợ lý sang `NLaws` / `Trợ lý NLaws` (giữ nguyên `N Luật số`, khóa nội bộ `nlaws_*`, tiền tố chuyển khoản `NLUATSO`); ánh xạ công khai `Helium → NLaws (Basic)`, `Neon → NLaws (Advanced)`, `Carbon → NLaws (Quality)`, `Lite/Compact → NLaws (Lite)` (chỉ giữ tên model gốc trong khu vực Admin). Bảo toàn nguyên văn hạn mức `lượt AI tiêu chuẩn` / `lượt AI nâng cao` / `lượt AI cao cấp` và phiên bản `vN03.4`.
  - **Chống chớp Loading Skeleton & Tối ưu Mobile Quick Cards (`page.tsx`, `SearchModule.tsx`, `WorkspaceModule.tsx`, `DocumentReviewModule.tsx`, `ProvisionLookup.tsx`, `ValidityChecker.tsx`, `DlplLegalHubPanel.tsx`, `LegalCalculatorsModule.tsx`, `CloudSyncBootstrap.tsx`):** Gỡ `key={authSession?.user.username || 'GUEST'}` quanh `KeepAlivePanel`; chỉ xóa session khi HTTP `401`/`403`; thêm `ssr: false` + fallback cục bộ cho `dynamic(...)`; chạy stale-while-revalidate (giữ nội dung cũ khi làm mới); loại bỏ `replaceState`/`pushState` thừa làm re-sync Next.js App Router; thu gọn 3 thẻ tính năng nhanh trên mobile thành cụm thẻ lật tab/vuốt ngang (`LucianTabs size="xs"`).
  - **Cô lập Watchlist v2 theo tài khoản (`legalWatchlist.ts`, `legalSyncClient.ts`, `LegalWatchlistBar.tsx`, `CaseFoldersPanel.tsx`, `LegalDocumentViewerClient.tsx`):** Tách khóa `localStorage` theo phạm vi `nlaws_legal_watchlist_v2:<scope>` (`GUEST` rỗng mặc định, không seed mẫu); khi đăng nhập/đổi tài khoản chỉ hiển thị watchlist server của đúng tài khoản đó (chỉ gộp `GUEST` nếu khách vừa bấm lưu trong phiên hiện tại qua cờ `sessionStorage`, sau đó xóa sạch); đăng xuất chuyển ngay về `GUEST` sạch kèm guard `syncEpoch` chống ghi đè đua nhau.
  - **Nâng cấp Parser & Trình đọc văn bản QPPL (`apps/web/src/lib/legalTextParser.ts`, `apps/api/src/services/legalTextParser.ts`, `LegalDocumentViewerClient.tsx`, `WordDocumentPreview.tsx`, `van-ban/[slug]/page.tsx`, `globals.css`):** Tự động tách dòng "Căn cứ ban hành" (`splitPreambleBasisLines`), dựng bảng 2 cột cho danh mục `Mẫu ...` dính dòng (`parseAppendixFormDirectory`), chuẩn hóa CSS dot-leader chống rớt chấm & tràn ngang (`normalizeDotLeaderText`, `parseDotLeaderLine`, `.nlaws-dot-leader*`), dựng khối 2 cột Quốc hiệu/Chữ ký & tách `Ghi chú: (1)/(2)/(3)` trong Phụ lục (`parseAppendixFormLayout`), sửa tiêu đề/loại văn bản (`VBHN` ưu tiên trước `TT/NĐ/QĐ`, không lặp `hợp nhất`), gỡ gán cứng `Hà Nội` cho văn bản địa phương (`QĐ-UBND`/`NQ-HĐND`), Lossless Guard giữ 100% nội dung và lọc TOC sạch (`buildCleanTocEntries`, trong Phụ lục chỉ hiện `Phụ lục` / `Mẫu`).


- **PR 7 — Nâng cấp Trí tuệ Lập luận Pháp lý Đa Tình huống & Pipeline RAG Đa Nhánh (`aiRouterCore.ts`, `ragRetrievalService.ts`, `multiProviderLlm.ts`, `nlawsOrchestratorService.ts`, `aiPhase3Service.ts`, `aiVerificationService.ts`, `aiLegalToolsService.ts`, `RagAssistantModule.tsx`, `AiVerificationPanel.tsx`):**
  - **Phân tách ý định & ngữ nghĩa đa tình huống (`decomposeMultiScenarioLegalQuery`, `detectVietnameseLegalAmbiguities`):** Nhận diện nhẹ (< 1ms) câu hỏi chứa `>= 2` tình huống pháp lý độc lập thành `subScenarios[]` (tối đa 3 tình huống, cấm trộn lẫn tình tiết giữa các tình huống), giữ nguyên tính thống nhất của các nhánh gắn kết trong cùng vụ việc (VD: ly hôn đơn phương + căn hộ thế chấp ngân hàng + con dưới 36 tháng tuổi gom thống nhất 3 nhánh trong 1 tình huống HNGĐ), và phát hiện cụm đa nghĩa pháp lý (VD: `"đặt cọc mua đất 2 tỷ"`) để giải thích ngắn gọn cả 2 trường hợp.
  - **Parallel Multi-Branch RAG (`retrieveMultiBranchCitationsLive`, `retrieveMultiBranchCitationsFromDocs`, `mergeMultiBranchCitationsBalanced`):** Truy xuất song song từng sub-query theo nhánh pháp lý, hợp nhất cân bằng Round-Robin + RRF giữ tối thiểu 2–3 điều luật cốt lõi cho mỗi nhánh/tình huống, đồng thời dùng `rawUserQuery` cho khóa văn bản đích danh để concept expansion không loại nhầm văn bản khác.
  - **Chống cụt câu trả lời & ngân sách token thích ứng (`resolveTierExecutionBudget`, `detectIncompleteLegalAnswer`, `stitchContinuationText`):** Cấp phát tối thiểu `3072–4096+` tokens cho câu hỏi đa tình huống/phức tạp trên tất cả provider (vẫn bảo toàn `compactLite <= 768` tokens), ghi nhận `finishReason` và tự động nối tiếp tối đa 1 lượt khi phát hiện ngắt giữa chừng hoặc thiếu mục phân tích `subScenarios`.
  - **Trung thực hóa điểm Độ tin cậy & Kiểm chứng căn cứ (`evaluateMultiBranchCitationCoverage`, `buildAiVerificationReport`):** Tự chạy 1 vòng truy xuất bổ sung cho nhánh thiếu căn cứ; chấm `sufficiencyLevel` (`PARTIAL`/`INSUFFICIENT`) và hạ `confidenceScore` theo tỷ lệ bao phủ nhánh thực tế (`branchCoverage`), chỉ rõ nhánh nào chưa có trích dẫn điều luật trực tiếp.
  - **Chuẩn lập luận luật sư thực chiến & gợi ý `TIẾP THEO` chuẩn bản chất luật (`buildMultiScenarioOrchestrationBlock`, `buildContextualLegalFollowUpActions`, `buildContextualNlawsActions`):** Mở đầu tách bạch các tình huống độc lập, phân tích đủ căn cứ → biến số/phương án thực tế (như 3 phương án làm việc với ngân hàng khi ly hôn có căn hộ thế chấp) → hồ sơ/bước triển khai → 1–2 câu hỏi gạn; tuyệt đối không gắn nhầm `Tính phạt HĐ 8%` của Luật Thương mại cho hợp đồng đặt cọc dân sự Điều 328 BLDS.

- **PR 8 — Nâng cấp Giao diện Toàn Hệ Thống 2026 Soft Glass & Editorial (`N-MDS v2`) + Quy tắc Diễn đạt Bao quát (`nlaws-design-system.css`, `globals.css`, `layout.tsx`, `DesignSystem.tsx`, `AppShell.tsx`, `LucianSidebar.css`, `SearchModule.tsx`, `DlplLegalHubPanel.tsx`, `RagAssistantModule.tsx`, `LucianAiPromptBox.{tsx,css}`, `RagCitationsWorkbenchPanel.tsx`, `LegalDocumentViewerClient.tsx`, `StandardDraftTemplatesPanel.tsx`, `ContractRedlinePanel.tsx`, `LucianPlanComparison.tsx`, `chu-de/page.tsx`, `page.tsx`):**
  - **Nền tảng Soft Glass & Editorial 2026 (`N-MDS v2`):** Nâng cấp bộ token `--nlaws-*` cho Light Mode (`#F6F8FC` + ánh ambient mesh lam-tím nhẹ) và Dark Mode (`#0B1120`, kính mờ `#131C31/75`, viền phát sáng mảnh `white/8`), giảm tối đa viền cứng 1px chồng chéo, giữ nguyên 100% chuẩn chuyển động lò xo đàn hồi N-MDS, `@media (hover: hover) and (pointer: fine)`, Dynamic CSP Nonce và Keep-Alive PR 6.
  - **Khung ứng dụng `AppShell.tsx`:** Desktop chuyển Sidebar trái sang bề mặt tonal kính mờ có nút thu gọn mượt (giữ đủ 100% nhóm tính năng), tối giản Topbar PC bỏ dải tab trùng lặp và chỉ giữ glass pill tìm nhanh + `Ctrl+K`, nút Sáng/Tối và Tài khoản; Mobile chuyển sang Header mảnh trong suốt và **Floating Glass Dock** nổi thanh thoát.
  - **Trang Tra cứu `SearchModule.tsx` & Quy tắc Diễn đạt Bao quát:** Thay 3 thẻ lối tắt bằng dải **`Hỏi nhanh NLaws`** 1 hàng gọn (1 chạm mở thẳng `Trợ lý NLaws`, tự điền và kích hoạt xử lý); loại bỏ hoàn toàn các con số quy mô kho dữ liệu khỏi giao diện công khai (chỉ giữ con số thật khi trả kết quả tìm kiếm/bộ lọc cụ thể, số lượng cá nhân và khu vực Admin).
  - **Redesign `Trợ lý NLaws` (`RagAssistantModule.tsx`, `LucianAiPromptBox`, `RagCitationsWorkbenchPanel`):** Header Mobile gọn 1 tầng (`● Trợ lý NLaws` + 2 icon không viền `Lịch sử` & `Phiên mới`); màn hình chờ mở thoáng 2026 với 3 gợi ý 2 dòng và tự ẩn cột phải trên PC; luồng chat không khung lồng (`max-w-3xl`), bong bóng người dùng squircle xanh lam nhạt chữ mực tối, 1 dòng meta tối giản (`X căn cứ ↗` + Sao chép + `.md`); ô nhập kính mờ nổi với nút `+` (gắn VBPL, ngữ cảnh, ghi nhớ vụ việc, PII) hiển thị chip mini có `×` phía trên và nút `NLaws Tự động ⌄` tách riêng 3 cài đặt trí tuệ AI (`Tốc độ AI`, `Kiểu trả lời`, `Gợi mở Socratic`).
  - **Trình đọc Văn bản, Soạn thảo & Redline:** Thanh tác vụ văn bản PC nâng cấp thành **Floating Glass Pill Bar** nổi khi cuộn; cột `Phiên tra cứu` và `Mục lục` chuyển sang Soft Glass không viền cứng; Soạn thảo (`StandardDraftTemplatesPanel`) bổ sung chuyển 2 bước gọn trên Mobile (`1. Thiết lập` ↔ `2. Xem trước .docx`) và đồng bộ pill chọn chế độ AI.

## Cập nhật vN05 (Final UI Restore, Soft Glass Blur Audit & Mobile Optimization — lịch sử trước vN3.4)
- **Phiên bản:** Nâng `NLAWS_APP_VERSION` (`AppShell.tsx`) và nhãn chân trang `/van-ban/[slug]/page.tsx` lên **`vN05`**.
Điều hướng mobile theo vN3.4 thay cho quy định cũ về Drawer.
- **Chuẩn Soft Glass Blur nhẹ đồng bộ toàn app (60–120fps GPU-composited):**
  - Thanh cố định (`Top Header`, Sticky Header trình đọc `/van-ban/[slug]`, Composer `.u452-box`): `rgba(255, 255, 255, 0.86)` Light / `rgba(11, 17, 32, 0.86)` Dark + `backdrop-filter: blur(10px); transform: translateZ(0)`.
  - Mọi hộp lớp nổi (`Popup`, `Modal`, `Bottom Sheet`, `Drawer`, `Popover`, `Dropdown`, `Tooltip`, `Toast`, `Command Palette`): kính mờ xuyên thấu chỉ nằm trong phạm vi hộp popup — `rgba(255, 255, 255, 0.84)` + `border: 1px solid rgba(255, 255, 255, 0.6)` (Light) / `rgba(15, 23, 42, 0.84)` + `border: 1px solid rgba(148, 163, 184, 0.22)` (Dark) + `backdrop-filter: blur(16px) saturate(160%)` kèm `box-shadow` đơn nhẹ (`0 8px 24px`).
  - Lớp phủ nền toàn màn hình (`.nlaws-blur-overlay`, `.u431-backdrop`, `.u436-backdrop`): **KHÔNG blur toàn màn hình** (`backdrop-filter: none`), chỉ làm tối nền nhẹ `rgba(15, 23, 42, 0.35)` (Light) / `rgba(2, 6, 23, 0.55)` (Dark). Hoạt ảnh overlay chỉ fade `background-color` (hoặc dùng sibling backdrop), **tuyệt đối không** dùng `opacity` / `will-change: opacity` trên lớp cha bọc hộp kính mờ để tránh tạo Backdrop Root làm mất `backdrop-filter`.
  - Hoạt ảnh mở/đóng hộp kính mờ: `160ms cubic-bezier(0.22, 1, 0.36, 1)` chỉ dùng `translate3d(0, 8px, 0) → 0` (Bottom Sheet `24px → 0`) + `opacity`, **không** dùng `scale()` hay `will-change: backdrop-filter`.
- **Khôi phục Sidebar Gradient xanh navy thương hiệu N Luật số** (`from-[#0B2358] via-[#0F2F73] to-[#0A1F4D]`) trên cả PC và Mobile Drawer, giữ sắc xanh dương thương hiệu `#1D4ED8 → #2563EB` trên tab viên thuốc.
- **Chặn Pull-to-Refresh khi cuộn nội bộ & chuẩn hóa Bottom Sheet / Dropdown:** Áp `overscroll-behavior: contain; overscroll-behavior-y: contain; -webkit-overflow-scrolling: touch;` cho toàn bộ vùng cuộn nội bộ, đồng nhất Portal Bottom Sheet bo góc trên + nút `×` + khóa cuộn nền cho `NLaws Tự động ⌄` (Mobile), `TRÍCH DẪN & CĂN CỨ`, `THÊM BỐI CẢNH & ĐÍNH KÈM`, `Lịch sử`; xóa sạch chấm tròn trạng thái màu xanh (`StatusBadge`, `MotionStatusBadge`, `RagCitationsWorkbenchPanel`, `ValidityChecker`).

---

## Quy chuẩn & Bản nâng cấp `vN3.0` (2026-12-26 — Đồng bộ với `rules.md` & `AGENTS.md`)

- **Cấm import `lucide-react` trong `apps/web`**: Frontend Next.js không cài `lucide-react` — mọi icon tự viết mới phải dùng inline SVG.
- **Cuộn Mobile, Neo Gradient PC & Safe-Zone Pull-to-Refresh (`vN2.01` – `vN2.02`)**:
  - Giữ gradient/aura nền neo cố định trên PC, dùng `overflow-x-clip` và `acquireBodyScrollLock()` (ref-counted).
  - Pull-to-Refresh chỉ hoạt động trong vùng đầu trang an toàn (`<= 168px` trên Web `HeaderPullToRefresh.tsx`, tự tắt trong WebView `NLawsAndroid`; `<= 168dp` trên Android `v2.1.4`).
- **PR 9B — Động cơ Tự học Pháp lý 5 Tầng (`vN2.02` – `vN3.0`)**:
  - Migration `database/migrations/vn06b_pr9b_self_learning_engine.sql`, service `selfLearningEngineService.ts`, PII Gate, fire-and-forget capture trong `ragRetrievalService.ts` (tính `blockedDocNumbers` từ chênh lệch `rawAlignedCitations` và `alignedCitations`), và quản trị telemetry tại `AdminAiTelemetryPanel.tsx`.
- **Thuật toán Tự động Chọn Tier AI (`vN3.0` — `apps/api/src/services/aiRouterCore.ts`)**:
  - Ngưỡng cắt mới: **`>= 90đ` → `deep`** (`gemini-4-carbon`), **`55 – 89đ` → `balanced`** (`gemini-4-neon`), **`< 55đ` → `fast`** (`gemini-helium`).
  - Chống thổi phồng vì độ dài câu hỏi: không cộng điểm độ dài cho câu `200–499` ký tự (chỉ `+5đ` khi `>= 500` ký tự & không phải `LOOKUP`), `maxTokens` chỉ `+6đ` khi đã có ý định phức tạp hoặc đa lĩnh vực.
  - Điểm nền 6 ý định: `DEBATE` (`86đ`), `AUDIT_REVIEW` (`84đ`), `DRAFTING` (`70/56đ`), `SITUATIONAL` (`42đ`), `CALCULATION` (`48/24đ`), `LOOKUP` (`18đ`); từ khóa chuyên sâu/IRAC/4 tầng (`+24đ`), giao thoa lĩnh vực (`+10đ`/lĩnh vực, tối đa `+20đ`), số tiền (`+7đ`), các bên tranh chấp (`+7đ`), tra cứu nhanh (`-16đ`), sàn `explicitTaskTier` (`deep=90đ`, `balanced=58đ`), tự động hạ bậc nối tiếp (`deep → balanced <= 74đ`, `balanced → fast <= 48đ`).
- **Trình đọc Văn bản chuẩn mẫu TVPL & NĐ 30/2020 (`vN2.03` – `vN3.0`)**:
  - Sửa đồng bộ Backend (`apps/api/src/services/legalTextParser.ts`) và Frontend (`apps/web/src/lib/legalTextParser.ts`, `LegalDocumentViewerClient.tsx`) để VB đã lưu trong DB hiển thị chuẩn ngay không cần crawl lại.
  - Hiển thị `enactingAuthority` căn giữa in đậm in hoa ngay dưới trích yếu (ẩn với Luật/Bộ luật/Hiến pháp); phục hồi địa danh cắt đầu (`Nội,` → `Hà Nội,`, `Chí Minh,` → `TP. Hồ Chí Minh,`).
  - Giữ nguyên câu nội dung Quyết định/Thông tư cùng dòng với **Điều X.** (không cắt ngang `đến năm / 2045`); tách `QUYẾT ĐỊNH:` dính `Điều 1.`.
  - Dùng lookahead Unicode `(?=\s|$)` thay `` sau từ tiếng Việt (`Thông tư`, `Chỉ thị`) để tách `(Kèm theo ...)` / `(Ban hành kèm theo ...)`; chuẩn hóa trình bày `PHỤ LỤC I` + `Chương I` bên trong Phụ lục.
  - Chặn vòng lặp gộp dòng IN HOA vào tiêu đề `PHẦN`/`CHƯƠNG`/`MỤC` không nuốt `A. QUY TRÌNH NỘI BỘ SỐ 02:`, mục La Mã, hay số hiệu bảng (`4496/QĐ-`, `STT`, `|`); tách 2 mục La Mã dính cùng dòng (`I. Sơ đồ quy trình II. Phạm vi, đối tượng`).
  - Khóa ranh giới khối Ký tên (`parseClosingFooterContent`): khi đã gặp tên người ký, gặp `(Ban hành kèm theo ...)` dính sau tên người ký, hoặc gặp dòng IN HOA dài không phải chức danh ký (`THỦ TỤC HÀNH CHÍNH BỊ BÃI BỎ...`) → lập tức ngắt khối chữ ký và đẩy phần sau sang khối phụ lục kèm theo (căn giữa tiêu đề + dòng in nghiêng, căn trái phần thân/danh mục/bảng).
- **Đồng bộ tài liệu quy chuẩn**: Mọi thay đổi quy tắc mới phải đồng bộ đồng thời cả 3 file `rules.md`, `AGENTS.md`, và `docs/AI_ENGINEERING_RULES.md`.

## `vN3.1` (2026-12-26) — Đối chiếu vụ việc với kho văn bản nội bộ

### Tình tiết và hiệu lực

- Web gửi tối đa 8 lượt hỏi và 4 câu trả lời gần nhất của phiên đang mở. API dùng lời người dùng để lấy dữ kiện, bỏ lịch sử khi chuyển vụ và tách nhánh khi người dùng chỉ định tình huống. Giữ ngưỡng Auto Tier `90/55` và quy tắc độ dài của `vN3.0`.
- `buildCaseContext` xác định vai trò, quan hệ chính, vấn đề liên quan, phạm vi chuyên ngành và các ngày hợp lệ. Không áp một ngày duy nhất cho nhiều sự kiện. Nêu giả định, đối chiếu điều khoản chuyển tiếp và chỉ hỏi 1–2 dữ kiện còn thiếu.
- Trước khi tra web, kiểm tra số hiệu, mã Điều, khoảng hiệu lực và quan hệ trong `document_relations`. Kiểm tra lại sau khi ghép thẻ trích dẫn. Khi không đủ căn cứ, chỉ tìm nguồn mở nếu chế độ cho phép. Tắt web khi dùng Compact Lite.
- PR 9B dùng các bảng hiện có trong `vn06b_pr9b_self_learning_engine.sql`. Chỉ áp dụng mẫu trùng chủ đề, đang hoạt động, có `status = PROMOTED` do quản trị duyệt. Loại căn cứ bị chặn trước khi xếp hạng và kiểm tra lại sau sinh. Đếm phản hồi tại PostgreSQL để tránh ghi đè quyết định quản trị khi API khởi động lại. Bỏ qua cache chung cho lượt có tình tiết riêng, lịch sử hoặc mốc sự kiện.

### Đọc văn bản và phát hành

- Dùng `legalStructure.ts` để giữ hàng, cột, ô gộp và ký tự `|` trong ô. Dùng tọa độ lớp chữ PDF khi xác định được cột và dòng dữ liệu. Giữ luồng xử lý PDF scan hiện có. Không tự suy đoán cột khi dữ liệu cũ đã mất dấu phân cách.
- Đồng bộ parser API, parser Web và Viewer cho dữ liệu cũ. Tách chữ ký khỏi phụ lục, giữ phần đầu văn bản và nhận diện địa danh, cơ quan, quan hệ sửa đổi, bổ sung, thay thế hoặc bãi bỏ. Quan hệ suy ra chỉ tạo cảnh báo để kiểm chứng.
- Chạy `node --test apps/api/src/tests/*.test.mjs` gồm `vn31LegalIntelligence.test.mjs`, kiểm tra TypeScript cho cả ba workspace và build Web ngoài Oracle. Dùng nhánh riêng, giữ nguyên workflow, kiểm tra Preview theo đúng SHA của PR vào `main`. Bản này không thêm migration.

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
- Báo rõ phạm vi PG/R2 đã đọc. Không suy rộng kết quả mẫu thành toàn kho. Viewer giữ cả ô dài hơn hàng tiêu đề, cảnh báo chênh lệch và dẫn bản gốc. Xem [hướng dẫn vN3.4.3](vn343/README.md).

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

### vN3.4.5a · Phiên bản nội dung và đối chiếu

- Dùng lại repository_runs, repository_checks và Audit Lab. Chọn lô theo run, manifest, sample_id và ordinal. Không lấy văn bản mới để bù mẫu bị thay đổi. Chưa có chứng cứ thì giữ vị trí chưa xác minh.
- Bản ký, tệp nhập, cây đã trích xuất, đề xuất và bản công bố có vòng đời riêng. Định vị vùng cần sửa bằng mã băm, trang, ID nút và nội dung trước sửa. Bản chép từ ảnh, kể cả khi số cột đúng, cần người đối chiếu từng ô và từng đoạn chuyển trang.
- Staff tạo đề xuất qua Quét toàn kho. Admin kiểm tra nguồn và thay đổi, duyệt hoặc hoàn tác. Khi bản ghi, dấu vết PostgreSQL hoặc R2 khác ảnh chụp, dừng và đối chiếu lại. Không ghi tự động lên R2. Không dùng số hiệu trùng để hợp nhất hai văn bản.
- corpus_revision là con trỏ đến cây được duyệt. Cập nhật chỉ mục tìm kiếm cùng giao dịch. Luôn kiểm tra lại trạng thái hiệu lực và phần nội dung trích dẫn. Bản gốc đối chiếu không tự chứng minh nội dung một bản ghi cùng số hiệu.
- Không coi quét tự động, thử mẫu bằng mô hình hoặc đếm Điều là chứng nhận toàn văn. Chỉ tính khoảng Wilson sau khi chấm đủ tập mẫu. Khi dùng tập mẫu để sửa lỗi, phải đánh giá lại bằng tập độc lập.

### vN3.4.5a · Đọc văn bản hợp nhất

- Khi dòng mới tiếp tục dẫn chiếu đến phụ lục của chính thông tư, giữ nó trong điểm đang đọc. Phân biệt Điều thuộc biểu mẫu với Điều của văn bản chính. Bảo toàn chú thích và nội dung đã được đánh dấu bãi bỏ.
- Chỉ tách cây cũ khi khớp chuỗi Điều liên tục, dấu kết thúc, phụ lục thực và danh mục mẫu. Nếu thiếu dấu mốc thì giữ nguyên và đối chiếu bản ký. Phần dựng lại mang trạng thái NEEDS_REVIEW và không được tự ghi vào dữ liệu nguồn.
- Kiểm tra Word, Cây và DOCX trên cùng một bản sao. Đối chiếu bảng ở khoản có điểm con và thân biểu mẫu, kể cả khi mục lục đã đủ số Điều.

### vN3.4.5a · Công thức trong Reader

- Đối chiếu cả lớp chữ và ảnh của bản gốc. Ghi nhận số trang và SHA-256 của tệp dùng để chép công thức. Kiểm tra tử số, mẫu số, chỉ số, dấu bất đẳng thức, đơn vị và kết quả ví dụ.
- Bản chép bổ sung chỉ áp dụng khi khớp văn bản, phiên bản, nhánh Điều, Khoản, Điểm và nội dung đã đối chiếu. Không suy đoán khi dữ liệu thay đổi. Giữ trạng thái NEEDS_REVIEW đến khi có phê duyệt. Dùng chung cấu trúc phân số cho Web, văn bản thuần và DOCX.

### Reader vn345a.structured.1

Dùng chung bộ phân đoạn phụ lục, tiêu đề, bảng, nơi nhận và khối ký cho Word, Cây và DOCX. Giữ nơi nhận của từng mẫu trong phạm vi mẫu đó. Chỉ dùng phân số có biên rõ hoặc đủ chứng cứ hình học gồm cả gạch phân số. Đưa phần thiếu ký hiệu vào diện cần đối chiếu và chặn dùng làm căn cứ. Đối chiếu ngày, cơ quan, số hiệu và SHA-256 bản gốc trước khi lập chỉ mục trang. Để kết xuất nguyên trang ngoại tuyến, build shared-types, cài Poppler và sharp rồi chạy `node apps/api/scripts/render-reader-pages.mjs signed.pdf 'số hiệu' YYYY-MM-DD trangĐầu trangCuối`. Kiểm tra lại ảnh với PDF, không cắt ghép chữ ký hay con dấu. Kết xuất trang không xác minh bản chữ. Hoàn thành hoặc tạm dừng lượt quét cũ trước phát hành và bắt đầu lượt mới với checkpoint riêng khi đổi phiên bản Reader.

### vN3.4.6 · Bản gốc và căn cứ theo nhận định

- Phân biệt dữ liệu do nhà cung cấp khai báo, tệp có danh tính khớp, bản chữ đã đối chiếu và quyết định của Admin. Bảo toàn số hiệu bản ký. Dừng gán nguồn khi xung đột loại, số, cơ quan, ngày hoặc mã băm.
- Tách bố cục nguồn, dữ liệu công bố và chữ tìm kiếm. Chỉ dùng URL/tệp được phép. Không nâng phiên bản công bố theo Last-Modified của R2. Ảnh, chữ ký và vùng chưa xác minh không được suy diễn thành căn cứ.
- Đối chiếu từng nhận định với căn cứ tại ngày áp dụng. Giữ ngoại lệ, chủ thể và đơn vị. Kiểm tra lại mã băm căn cứ khi đọc cache. Nội dung phản hồi trực tiếp phải cùng bản với nội dung cuối.
- Tái sử dụng phiên quét, mẫu đóng băng và quy trình duyệt hiện có. Xem hướng dẫn vận hành và giới hạn trong docs/vn346/README.md.

- Giữ riêng loại văn bản nguồn khai báo. Chỉ thu hẹp nhóm Thông tư thành Thông tư liên tịch khi cả số hiệu và tiêu đề ban hành khớp. Sửa hồ sơ đã công bố vẫn cần đối chiếu bản ký và quyết định của Admin.
- Đổi phiên bản bộ hậu kiểm khi quy tắc kiểm chứng thay đổi. Dùng cùng phiên bản cho mã băm căn cứ, báo cáo và cache. Đọc cùng nhau danh sách điều kiện và khoản giới hạn phạm vi. Dừng dùng nhóm đó khi thiếu điểm hoặc khác phiên bản.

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

## Cập nhật vN3.5.1 — P1 Native Legal Reader & Phong cách dẫn chiếu AI
- **Native Reader công khai**: Chỉ 2 chế độ `Toàn văn | Cây văn bản`; khóa endpoint `/api/v1/documents/:id/original` và `/fidelity-audit` bằng `403 FORBIDDEN` cho người dùng ngoài Staff/Admin; khối chưa kiểm định hiển thị `Nội dung đang được kiểm định`.
- **Phong cách dẫn chiếu AI**: Trong từng ý lồng tự nhiên theo dạng *"Căn cứ vào [Điều/Khoản, tên văn bản] thì ..."* hoặc đặt căn cứ ở cuối câu; mục **Căn cứ pháp lý:** đặt ở cuối cùng chỉ để tổng hợp ngắn gọn.
