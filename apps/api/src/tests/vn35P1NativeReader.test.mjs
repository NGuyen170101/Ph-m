import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';

import {
  evaluateNativeDocumentFidelity,
  parseArticleSequence
} from '../../dist/services/nativeReaderAudit.js';
import { provisionRoutes } from '../../dist/routes/provisionRoutes.js';

function makeBaseDoc(overrides = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    docNumber: '52/2026/NĐ-CP',
    title: 'Nghị định quy định chi tiết một số điều về quản lý hành chính',
    docType: 'NGHI_DINH',
    issuingBody: 'Chính phủ',
    field: 'Hành chính',
    issueDate: '2026-02-01',
    effectiveDate: '2026-03-15',
    validityStatus: 'CON_HIEU_LUC',
    sourceName: 'Công báo',
    provisions: [
      {
        id: 'p-1',
        code: 'Điều 1',
        level: 'ARTICLE',
        heading: 'Điều 1. Phạm vi điều chỉnh',
        content: 'Nghị định này quy định chi tiết thi hành một số điều của Luật.'
      },
      {
        id: 'p-1a',
        code: 'Điều 1a',
        level: 'ARTICLE',
        heading: 'Điều 1a. Giải thích từ ngữ bổ sung',
        content: 'Bổ sung thuật ngữ chuyên ngành áp dụng thống nhất.'
      },
      {
        id: 'p-2',
        code: 'Điều 2',
        level: 'ARTICLE',
        heading: 'Điều 2. Đối tượng áp dụng',
        content: 'Áp dụng đối với cơ quan, tổ chức và cá nhân có liên quan.'
      }
    ],
    ...overrides
  };
}

test('vN3.5 P1 — parseArticleSequence handles Điều 1a/1b extensions cleanly', () => {
  assert.deepEqual(parseArticleSequence('Điều 1'), { base: 1, suffix: '' });
  assert.deepEqual(parseArticleSequence('Điều 1a'), { base: 1, suffix: 'a' });
  assert.deepEqual(parseArticleSequence('Điều 10b. Quy định chuyển tiếp'), { base: 10, suffix: 'b' });
  assert.equal(parseArticleSequence('Khoản 2 Điều 5'), null);
});

test('vN3.5 P1 — 5-Layer Fidelity Audit returns PASS for clean doc with Điều 1a and full TOC parity', () => {
  const doc = makeBaseDoc();
  const report = evaluateNativeDocumentFidelity(doc, { tocIds: ['p-1', 'p-1a', 'p-2'] });
  assert.equal(report.version, 'vN3.5.1-p1');
  assert.equal(report.structuralVerdict, 'PASS');
  assert.equal(report.overallVerdict, 'NOT_VERIFIED');
  assert.equal(report.metrics.articleCount, 3);
  assert.equal(report.metrics.outOfOrderArticleCount, 0);
  assert.equal(report.metrics.fakeHeadingCount, 0);
  assert.equal(report.metrics.tocParityMissingCount, 0);
  assert.ok(report.layers.slice(1).every((l) => l.verdict === 'PASS'));
});

test('vN3.5 P1 — Structure layer detects fake headings, duplicate and out-of-order articles', () => {
  const doc = makeBaseDoc({
    provisions: [
      {
        id: 'p-1',
        code: 'Điều 5',
        level: 'ARTICLE',
        heading: 'Theo khoản 2 Điều 15 của Luật này',
        content: 'Nội dung dẫn chiếu bị nhận nhầm thành tiêu đề.'
      },
      {
        id: 'p-2',
        code: 'Điều 3',
        level: 'ARTICLE',
        heading: 'Mục 3.4 này quy định về biểu mẫu',
        content: 'Nội dung bị đảo thứ tự.'
      },
      {
        id: 'p-3',
        code: 'Điều 5',
        level: 'ARTICLE',
        heading: 'Điều 5. Trùng số hiệu',
        content: 'Điều bị lặp lại.'
      }
    ]
  });
  const report = evaluateNativeDocumentFidelity(doc);
  const structure = report.layers.find((l) => l.layer === 'structure_fidelity');
  assert.equal(structure?.verdict, 'FAIL');
  assert.equal(report.metrics.fakeHeadingCount, 2);
  assert.equal(report.metrics.duplicateArticleCount, 1);
  assert.equal(report.metrics.outOfOrderArticleCount, 1);
  assert.equal(report.overallVerdict, 'FAIL');
});

test('vN3.5 P1 — Table & Media layer returns NOT_VERIFIED on ragged tables and unverified formulas', () => {
  const doc = makeBaseDoc({
    provisions: [
      {
        id: 'p-1',
        code: 'Điều 1',
        level: 'ARTICLE',
        heading: 'Điều 1. Biểu mức thu',
        content: [
          '| STT | Nội dung | Mức thu |',
          '| --- | --- | --- |',
          '| 1 | Phí thẩm định |',
          '[CÔNG THỨC CẦN ĐỐI CHIẾU · trang 4]'
        ].join('\n')
      }
    ]
  });
  const report = evaluateNativeDocumentFidelity(doc, { tocIds: ['p-1'] });
  const tm = report.layers.find((l) => l.layer === 'table_media_fidelity');
  assert.equal(tm?.verdict, 'NOT_VERIFIED');
  assert.equal(report.metrics.raggedTableCount, 1);
  assert.equal(report.metrics.unverifiedFormulaCount, 1);
  assert.equal(report.overallVerdict, 'NOT_VERIFIED');
});

test('vN3.5 P1 — Metadata layer catches Căn cứ Hiến pháp misclassification and invalid temporal ranges', () => {
  const badType = evaluateNativeDocumentFidelity(
    makeBaseDoc({ docType: 'HIEN_PHAP', docNumber: '424/NQ-CP', title: 'Nghị quyết phiên họp Chính phủ' })
  );
  const meta1 = badType.layers.find((l) => l.layer === 'metadata_validity_fidelity');
  assert.equal(meta1?.verdict, 'FAIL');
  assert.ok(meta1?.issues.some((i) => i.code === 'MISCLASSIFIED_CONSTITUTION_TYPE'));

  const missingDates = evaluateNativeDocumentFidelity(
    makeBaseDoc({ effectiveDate: '', issueDate: '' })
  );
  const meta2 = missingDates.layers.find((l) => l.layer === 'metadata_validity_fidelity');
  assert.equal(meta2?.verdict, 'NOT_VERIFIED');
  assert.ok(meta2?.issues.some((i) => i.code === 'MISSING_TEMPORAL_EVIDENCE'));
});

test('vN3.5 P1 — Render layer catches TOC/body parity mismatch', () => {
  const doc = makeBaseDoc();
  const report = evaluateNativeDocumentFidelity(doc, { tocIds: ['p-1'] });
  const render = report.layers.find((l) => l.layer === 'render_fidelity');
  assert.equal(render?.verdict, 'FAIL');
  assert.equal(report.metrics.tocParityMissingCount, 2);
});

test('vN3.5 P1 — Public requests to /original and /fidelity-audit return 403 FORBIDDEN (Staff/Admin only)', async () => {
  const app = Fastify();
  await app.register(provisionRoutes);
  const address = await app.listen({ port: 0, host: '127.0.0.1' });

  try {
    const resOriginal = await fetch(`${address}/api/v1/documents/11111111-1111-4111-8111-111111111111/original`);
    assert.equal(resOriginal.status, 403);
    const bodyOriginal = await resOriginal.json();
    assert.equal(bodyOriginal.status, 'STAFF_ONLY');

    const resAudit = await fetch(`${address}/api/v1/documents/11111111-1111-4111-8111-111111111111/fidelity-audit`);
    assert.equal(resAudit.status, 403);
    const bodyAudit = await resAudit.json();
    assert.equal(bodyAudit.status, 'STAFF_ONLY');
  } finally {
    await app.close();
  }
});

test('vN3.5 P1 — Public Native Legal Reader UI & vN3.5 version invariants', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  const viewerSrc = fs.readFileSync(
    path.join(repoRoot, 'apps/web/src/components/LegalDocumentViewerClient.tsx'),
    'utf8'
  );
  const shellSrc = fs.readFileSync(
    path.join(repoRoot, 'apps/web/src/components/layout/AppShell.tsx'),
    'utf8'
  );
  const coreSrc = fs.readFileSync(
    path.join(repoRoot, 'apps/api/src/services/nlawsLegalIntelligenceCore.ts'),
    'utf8'
  );

  // Version bumped to vN3.5
  assert.match(shellSrc, /export const NLAWS_APP_VERSION = 'vN3\.5\.1';/);

  // Public tabs are strictly Toàn văn | Cây văn bản (no public Bản gốc)
  assert.match(viewerSrc, /label:\s*'Toàn văn'/);
  assert.match(viewerSrc, /label:\s*'Cây văn bản'/);
  assert.doesNotMatch(viewerSrc, /\{\s*id:\s*'original',\s*label:\s*'Bản gốc'\s*\}/);

  // OriginalReader & PageImages are strictly Staff/Admin gated
  assert.match(viewerSrc, /viewMode==='original' && isStaffOrAdmin \? <OriginalReader/);
  assert.match(viewerSrc, /const showPage=isStaff && source && pageView && !failed;/);

  // Honest unverified placeholder in place
  assert.match(viewerSrc, /Nội dung đang được kiểm định/);

  // Return-to-reading button exists
  assert.match(viewerSrc, /Về đoạn đang đọc/);

  // Inline citation phrasing + summary-only closing Căn cứ pháp lý
  assert.match(coreSrc, /Căn cứ điểm a khoản 3 Điều 27 Luật/);
  assert.match(coreSrc, /CHỈ để tổng hợp ngắn gọn/);
});

import { stitchMultiPageTables, healBrokenProseLineWraps } from '@nlaws/shared-types';
import { parseSourceHtml } from '../../dist/services/ingestion/sourceLayout.js';
import { parseVietnameseLegalText } from '../../dist/services/legalTextParser.js';

test('vN3.5 P1 Core — stitchMultiPageTables stitches split tables across page breaks and strips repeated headers', () => {
  const splitTables = [
    '| STT | Tên thủ tục | Thời hạn |',
    '| --- | --- | --- |',
    '| 1 | Đăng ký doanh nghiệp | 03 ngày |',
    '',
    'Trang 4',
    '',
    '| STT | Tên thủ tục | Thời hạn |',
    '| --- | --- | --- |',
    '| 2 | Thay đổi đăng ký | 03 ngày |',
    '| STT | Tên thủ tục | Thời hạn |',
    '| 3 | Giải thể doanh nghiệp | 05 ngày |'
  ].join('\n');

  const stitched = stitchMultiPageTables(splitTables);
  const lines = stitched.split('\n');
  // Header + separator + 3 data rows = 5 lines total (page break & 2 repeated headers removed)
  assert.equal(lines.length, 5);
  assert.match(lines[2], /Đăng ký doanh nghiệp/);
  assert.match(lines[3], /Thay đổi đăng ký/);
  assert.match(lines[4], /Giải thể doanh nghiệp/);
});

test('vN3.5 P1 Core — healBrokenProseLineWraps fixes mid-sentence PDF wraps without touching lists, tables, or dot-leaders', () => {
  const raw = [
    'Người sử dụng lao động có trách nhiệm',
    'thanh toán đầy đủ tiền lương cho người lao động.',
    '1. Mức lương tối thiểu vùng áp dụng',
    'từ ngày 01 tháng 01 năm 2026.',
    'a) Vùng I: 4.960.000 đồng/tháng;',
    'Họ và tên: ........................',
    '| STT | Mức lương |'
  ];
  const healed = healBrokenProseLineWraps(raw);
  assert.equal(healed[0], 'Người sử dụng lao động có trách nhiệm thanh toán đầy đủ tiền lương cho người lao động.');
  // Numbered list item stays separate from previous sentence, and its wrapped continuation is preserved cleanly
  assert.ok(healed.some((l) => l.startsWith('1. Mức lương tối thiểu vùng')));
  assert.ok(healed.includes('a) Vùng I: 4.960.000 đồng/tháng;'));
  assert.ok(healed.includes('Họ và tên: ........................'));
  assert.ok(healed.includes('| STT | Mức lương |'));
});

test('vN3.5 P1 Core — parseSourceHtml pads unequal/merged HTML tables to maxWidth and strips repeated headers', () => {
  const html = `
    <table>
      <tr><th colspan="2">Nhóm chỉ tiêu</th><th>Đơn vị</th></tr>
      <tr><td>1</td><td>Doanh thu thuần</td><td>Triệu đồng</td></tr>
      <tr><td>Nhóm chỉ tiêu</td><td></td><td>Đơn vị</td></tr>
      <tr><td>2</td><td>Lợi nhuận sau thuế</td><td>Triệu đồng</td></tr>
    </table>
  `;
  const layout = parseSourceHtml(html);
  const tableLines = layout.plain.split('\n').filter((l) => l.startsWith('|'));
  assert.equal(tableLines.length, 4); // header + sep + 2 data rows (repeated header stripped)
  for (const l of tableLines) {
    assert.equal(l.split('|').length, 5); // 3 columns => 5 pipe segments
  }
});

test('vN3.5 P1 Core — parseVietnameseLegalText blocks fake headings, heals mid-sentence wraps, keeps Điều 1a/1b, dedupes closing footer', () => {
  const sample = [
    'Điều 1. Phạm vi điều chỉnh',
    '1. Văn bản này quy định chi tiết',
    'trình tự thực hiện thủ tục hành chính.',
    'Theo khoản 2 Điều 15 của Luật này',
    'Mục 3.4 này quy định về biểu mẫu kèm theo.',
    'Điều 1a. Quy định bổ sung',
    'Áp dụng cho tổ chức tín dụng.',
    'Nơi nhận:',
    'Nơi nhận:',
    '- Như Điều 1;',
    '- Lưu: VT.',
    'TM. CHÍNH PHỦ',
    'THỦ TƯỚNG'
  ].join('\n');

  const parsed = parseVietnameseLegalText(sample);
  // No fake SECTION created from "Mục 3.4 này..."
  assert.equal(parsed.stats.sections, 0);
  // Both Điều 1 and Điều 1a parsed cleanly
  const articles = parsed.nodes.filter((n) => n.level === 'ARTICLE');
  assert.deepEqual(articles.map((a) => a.code), ['Điều 1', 'Điều 1a']);
  // Mid-sentence wrap inside Khoản 1 healed into 1 smooth sentence
  const clause1 = parsed.nodes.find((n) => n.level === 'CLAUSE' && n.code === 'Khoản 1');
  assert.ok(clause1?.content.includes('quy định chi tiết trình tự thực hiện thủ tục hành chính.'));
  // Closing footer deduplicated ("Nơi nhận:" appears only once)
  const closing = parsed.nodes.filter((n) => n.code === 'Phần kết thúc');
  assert.equal(closing.length, 1);
  assert.equal((closing[0].content.match(/Nơi nhận:/g) || []).length, 1);
});

import { formatNaturalInlineCitations } from '../../dist/services/claimProof.js';

test('vN3.5 — formatNaturalInlineCitations removes trailing [n] clutter and converts untagged [n] into natural (theo ...) prose', () => {
  const ev = [
    {
      id: 'c1',
      sourceType: 'LAW',
      docNumber: '91/2015/QH13',
      docTitle: 'Bộ luật Dân sự',
      article: 'Khoản 1 Điều 317',
      excerpt: 'Thế chấp tài sản là việc một bên dùng tài sản thuộc sở hữu của mình để bảo đảm thực hiện nghĩa vụ.'
    },
    {
      id: 'c2',
      sourceType: 'LAW',
      docNumber: '59/2020/QH14',
      docTitle: 'Luật Doanh nghiệp',
      article: 'Khoản 5 Điều 208',
      excerpt: 'Các khoản nợ của doanh nghiệp được thanh toán theo thứ tự ưu tiên.'
    }
  ];

  const input = [
    'Căn cứ khoản 1 Điều 317 Bộ luật Dân sự 2015, hợp đồng thế chấp không giao tài sản cho ngân hàng. [1]',
    'Thứ tự ưu tiên thanh toán nợ phải tuân thủ quy định luật định. [2]',
    '| Nội dung | Căn cứ |',
    '| --- | --- |',
    '| Thanh toán nợ | [2] |'
  ].join('\n');

  const out = formatNaturalInlineCitations(input, ev);
  assert.doesNotMatch(out, /\[\d+\]/);
  assert.match(out, /Căn cứ khoản 1 Điều 317 Bộ luật Dân sự 2015, hợp đồng thế chấp không giao tài sản cho ngân hàng\./);
  assert.match(out, /Thứ tự ưu tiên thanh toán nợ phải tuân thủ quy định luật định \(theo Khoản 5 Điều 208 Luật Doanh nghiệp 2020\)\./);
  assert.match(out, /\| Thanh toán nợ \| \(Khoản 5 Điều 208 Luật Doanh nghiệp 2020\) \|/);
});

test('vN3.5 Reader Regression: classifySignaturePipeTable tách XÁC THỰC VĂN BẢN HỢP NHẤT khỏi bảng dữ liệu', async () => {
  const { classifySignaturePipeTable } = await import('@nlaws/shared-types');
  const sig = classifySignaturePipeTable(
    ['', 'XÁC THỰC VĂN BẢN HỢP NHẤT CHỦ NHIỆM Lê Quang Tùng'],
    []
  );
  assert.ok(sig, 'Phải nhận diện bảng 2 cột xác thực VBHN');
  assert.deepEqual(sig.leftLines, []);
  assert.deepEqual(sig.rightLines, ['XÁC THỰC VĂN BẢN HỢP NHẤT', 'CHỦ NHIỆM', 'Lê Quang Tùng']);

  const dataTbl = classifySignaturePipeTable(
    ['STT', 'Nội dung'],
    [['1', 'Chủ nhiệm đề tài']]
  );
  assert.equal(dataTbl, null);
});

test('vN3.5 Reader Regression: healBrokenProseLineWraps ghép số khoản mồ côi 2. với đoạn kế tiếp', async () => {
  const { healBrokenProseLineWraps } = await import('@nlaws/shared-types');
  const healed = healBrokenProseLineWraps([
    '2.',
    'Đối tượng là người quản lý doanh nghiệp, Kiểm soát viên được tiếp tục thực hiện nhiệm vụ.'
  ]);
  assert.equal(healed.length, 1);
  assert.equal(
    healed[0],
    '2. Đối tượng là người quản lý doanh nghiệp, Kiểm soát viên được tiếp tục thực hiện nhiệm vụ.'
  );
});

test('vN3.5 Reader Regression: legalTextParser.ts không bắt nhầm câu trích dẫn Hiến pháp thành Quốc hiệu và làm sạch tiêu đề VBHN', () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  const parserSrc = fs.readFileSync(
    path.resolve(repoRoot, 'apps/web/src/lib/legalTextParser.ts'),
    'utf-8'
  );
  assert.ok(parserSrc.includes('function isStandaloneFormQuocHieuLine('), 'Phải có isStandaloneFormQuocHieuLine');
  assert.ok(parserSrc.includes('if (isStandaloneFormQuocHieuLine(line))'), 'Phải dùng isStandaloneFormQuocHieuLine trong parseAppendixFormLayout');
  assert.ok(parserSrc.includes('baseNameFromIntro.toLocaleUpperCase'), 'Phải phục hồi đủ tên luật VBHN (LUẬT DOANH NGHIỆP)');

  const viewerSrc = fs.readFileSync(
    path.resolve(repoRoot, 'apps/web/src/components/LegalDocumentViewerClient.tsx'),
    'utf-8'
  );
  assert.ok(viewerSrc.includes('classifySignaturePipeTable(headers, rows)'), 'Phải phân loại bảng chữ ký');
  assert.ok(viewerSrc.includes('leadingPrefix={formalCode}'), 'Phải gắn số khoản trực tiếp đầu đoạn');

  const quickBarSrc = fs.readFileSync(
    path.resolve(repoRoot, 'apps/web/src/components/DocQuickSearchBar.tsx'),
    'utf-8'
  );
  assert.ok(!quickBarSrc.includes('hidden md:block z-[32]'), 'Giữ nút Tìm văn bản khác trên mobile');
  assert.ok(viewerSrc.includes('const vbhnIntroIdx = lines.findIndex'), 'Phải giữ nguyên đoạn giới thiệu hợp nhất phía trên Căn cứ');
  assert.ok(viewerSrc.includes("min-w-[680px]"), 'Bảng nhiều cột phải cuộn ngang không bẻ từng chữ cái');
  const shellSrc = fs.readFileSync(path.resolve(repoRoot, 'apps/web/src/components/layout/AppShell.tsx'), 'utf-8');
  assert.ok(shellSrc.includes('nlaws-mobile-bottom-pill'), 'Thanh công cụ dưới mobile phải dùng floating blur + soft glass pill');
});

test('vN3.5 Core Statutes Sync: evaluateCoreStatuteRow kiểm tra chuẩn 30 luật nền tảng, không duyệt bản rỗng hoặc is_demo', async () => {
  const { CORE_STATUTES_CATALOG, evaluateCoreStatuteRow } = await import('../../scripts/vn35-sync-core-statutes.mjs');
  assert.equal(CORE_STATUTES_CATALOG.length, 30);

  const ldn = CORE_STATUTES_CATALOG.find((x) => x.key === 'LDN_2020');
  assert.ok(ldn && ldn.aliases.includes('67/VBHN-VPQH'));

  // 1) Bản ghi chưa APPROVED & thiếu effective_date nhưng đã có 218 điều -> cho phép apply
  const needs = evaluateCoreStatuteRow(ldn, {
    doc_number: '67/VBHN-VPQH',
    workflow_status: 'PENDING',
    effective_date: null,
    validity_status: 'KHONG_XAC_DINH',
    doc_type: 'VAN_BAN_HOP_NHAT',
    is_demo: false
  }, 218);
  assert.equal(needs.status, 'NEEDS_APPROVAL');
  assert.equal(needs.canApply, true);
  assert.equal(needs.patch.workflow_status, 'APPROVED');
  assert.equal(needs.patch.effective_date, '2021-01-01');
  assert.equal(needs.patch.validity_status, 'CON_HIEU_LUC');
  assert.equal(needs.patch.doc_type, undefined, 'Không ghi đè doc_type của VBHN');

  // 2) Bản ghi rỗng (< 5 điều) -> tuyệt đối không tự duyệt
  const empty = evaluateCoreStatuteRow(ldn, {
    doc_number: '59/2020/QH14',
    workflow_status: 'PENDING',
    is_demo: false
  }, 2);
  assert.equal(empty.status, 'MISSING_PROVISIONS');
  assert.equal(empty.canApply, false);

  // 3) Bản ghi is_demo -> tuyệt đối không tự duyệt
  const demo = evaluateCoreStatuteRow(ldn, {
    doc_number: '59/2020/QH14',
    workflow_status: 'PENDING',
    is_demo: true
  }, 218);
  assert.equal(demo.status, 'DEMO_RECORD');
  assert.equal(demo.canApply, false);
});


// =========================================================================
// vN3.5.1 FINAL REGRESSION TESTS
// =========================================================================
import { runAutonomousLegalToolsForQuery } from '../../dist/services/aiLegalToolsService.js';
import { evaluateValidityAtDate } from '../../dist/services/validityService.js';
import { CORE_STATUTES_CATALOG, evaluateCoreStatuteRow } from '../../dist/services/coreStatutesSyncService.js';

test('vN3.5.1 — Autonomous Legal Tools: inheritance 4 ty marital common property, no will, wife + 2 children', async () => {
  const q = 'Vợ chồng có căn hộ tài sản chung trị giá 4 tỷ, người chồng mất không có di chúc, hàng thừa kế thứ nhất chỉ có vợ và hai con, không có nghĩa vụ tài sản. Chia thừa kế thế nào?';
  const results = await runAutonomousLegalToolsForQuery(q);
  assert.equal(results.length, 1);
  const r = results[0];
  assert.equal(r.toolName, 'calcInheritance');
  assert.match(r.summary, /2\.000\.000\.000/i);
  assert.match(r.summary, /3 suất/i);
  assert.match(r.summary, /666\.666\.667/i);
  assert.match(r.summary, /2\.666\.666\.667/i);
  assert.match(r.legalBasis, /Điều 66 Luật Hôn nhân và gia đình 2014/i);
  assert.ok(!/2\/3\s*suất/i.test(JSON.stringify(r)), 'Must NOT trigger 2/3 will share when question says không có di chúc');
});

test('vN3.5.1 — Autonomous Legal Tools: does NOT fabricate 2 heirs when heir count is missing', async () => {
  const q = 'Vợ chồng có căn hộ tài sản chung 4 tỷ, chồng mất không có di chúc thì chia thừa kế ra sao?';
  const results = await runAutonomousLegalToolsForQuery(q);
  assert.equal(results.length, 0, 'Must skip calculation card when heir count is unspecified');
});

test('vN3.5.1 — Temporal Validity Engine: ignores false partial expiryDate (Dieu 141) and issueDate=effectiveDate override', () => {
  const law15 = {
    id: 'doc-15-2012',
    docNumber: '15/2012/QH13',
    title: 'Luật Xử lý vi phạm hành chính',
    docType: 'LUAT',
    issuingBody: 'Quốc hội',
    field: 'Hành chính',
    issueDate: '2012-06-20',
    effectiveDate: '2013-07-01',
    expiryDate: '2014-01-01',
    validityStatus: 'HET_HIEU_LUC_TOAN_BO',
    provisions: [
      {
        id: 'p-141',
        level: 'ARTICLE',
        code: 'Điều 141',
        heading: 'Hiệu lực thi hành',
        content: '1. Luật này có hiệu lực thi hành từ ngày 01 tháng 7 năm 2013, trừ các quy định liên quan đến việc áp dụng các biện pháp xử lý hành chính do Tòa án nhân dân xem xét, quyết định thì có hiệu lực kể từ ngày 01 tháng 01 năm 2014.'
      }
    ]
  };
  const v15 = evaluateValidityAtDate(law15, '2026-12-30', []);
  assert.equal(v15.status, 'CON_HIEU_LUC', 'Must not treat Điều 141 delayed effective date 01/01/2014 as document-wide expiry');

  const blld = {
    id: 'doc-45-2019',
    docNumber: '45/2019/QH14',
    title: 'Bộ luật Lao động',
    docType: 'BO_LUAT',
    issuingBody: 'Quốc hội',
    field: 'Lao động',
    issueDate: '2019-11-20',
    effectiveDate: '2019-11-20',
    validityStatus: 'CON_HIEU_LUC',
    provisions: [
      {
        id: 'p-220',
        level: 'ARTICLE',
        code: 'Điều 220',
        heading: 'Hiệu lực thi hành',
        content: '1. Bộ luật này có hiệu lực thi hành từ ngày 01 tháng 01 năm 2021.'
      }
    ]
  };
  const v45 = evaluateValidityAtDate(blld, '2020-06-01', []);
  assert.equal(v45.status, 'CHUA_CO_HIEU_LUC', 'On 2020-06-01 BLLĐ 2019 must be CHUA_CO_HIEU_LUC because effective date is 2021-01-01, not issueDate 2019-11-20');
});

test('vN3.5.1 — 5-Layer Native Reader Audit: NOT_VERIFIED without source, PASS with matching source, FAIL on table cell mismatch', () => {
  const sampleDoc = {
    id: 'doc-audit-src',
    docNumber: '01/2026/TT-TEST',
    title: 'Thông tư kiểm định bảng',
    docType: 'THONG_TU',
    issuingBody: 'Bộ Tư pháp',
    field: 'Tư pháp',
    issueDate: '2026-01-01',
    effectiveDate: '2026-02-15',
    validityStatus: 'CON_HIEU_LUC',
    provisions: [
      {
        id: 'art-1',
        level: 'ARTICLE',
        code: 'Điều 1',
        heading: 'Phạm vi điều chỉnh',
        content: 'Bảng mức phí chuẩn như sau:\n| STT | Khoản thu | Mức phí |\n| --- | --- | --- |\n| 1 | Lệ phí cấp mới | 100.000 đồng |'
      }
    ]
  };

  const noSrc = evaluateNativeDocumentFidelity(sampleDoc, { tocIds: ['art-1'] });
  assert.equal(noSrc.structuralVerdict, 'PASS');
  assert.equal(noSrc.overallVerdict, 'NOT_VERIFIED');
  assert.equal(noSrc.sourceVerified, false);

  const okSrc = evaluateNativeDocumentFidelity(sampleDoc, {
    tocIds: ['art-1'],
    sourceReference: {
      rawText: 'Phạm vi điều chỉnh Bảng mức phí chuẩn như sau: STT Khoản thu Mức phí 1 Lệ phí cấp mới 100.000 đồng',
      expectedTables: [[['STT', 'Khoản thu', 'Mức phí'], ['1', 'Lệ phí cấp mới', '100.000 đồng']]]
    }
  });
  assert.equal(okSrc.overallVerdict, 'PASS');
  assert.equal(okSrc.sourceVerified, true);

  const badTableSrc = evaluateNativeDocumentFidelity(sampleDoc, {
    tocIds: ['art-1'],
    sourceReference: {
      expectedTables: [[['STT', 'Khoản thu', 'Mức phí'], ['1', 'Lệ phí cấp mới', '200.000 đồng']]]
    }
  });
  assert.equal(badTableSrc.overallVerdict, 'FAIL');
  assert.equal(badTableSrc.sourceVerified, false);
});

test('vN3.5.1 — Core Statutes Sync Service: 30-statute catalog & safety guards', () => {
  assert.equal(CORE_STATUTES_CATALOG.length, 30);
  const spec = CORE_STATUTES_CATALOG[0];
  const needsUpd = evaluateCoreStatuteRow(spec, {
    id: 'uuid-1',
    doc_number: spec.docNumber,
    title: spec.title,
    doc_type: spec.docType,
    workflow_status: 'DRAFT',
    validity_status: 'HET_HIEU_LUC_TOAN_BO',
    issue_date: spec.issueDate,
    effective_date: spec.effectiveDate,
    expiry_date: '2024-01-01',
    is_demo: false
  }, 220);
  assert.equal(needsUpd.canApply, true);
  assert.ok(needsUpd.reasons.length >= 1);

  const lowProv = evaluateCoreStatuteRow(spec, {
    id: 'uuid-2',
    doc_number: spec.docNumber,
    title: spec.title,
    doc_type: spec.docType,
    workflow_status: 'DRAFT',
    validity_status: 'CON_HIEU_LUC',
    issue_date: spec.issueDate,
    effective_date: spec.effectiveDate,
    expiry_date: null,
    is_demo: false
  }, 2);
  assert.equal(lowProv.status, 'MISSING_PROVISIONS');
  assert.equal(lowProv.canApply, false);
});
