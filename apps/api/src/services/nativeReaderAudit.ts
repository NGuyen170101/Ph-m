/**
 * NLaws vN3.5 — P1 Native Legal Reader & Verified Document Engine
 * 5-Layer Fidelity Audit Engine (Text, Structure, Table/Media, Metadata/Validity, Render)
 * Strict ternary verdict: PASS | FAIL | NOT_VERIFIED
 */

import type { LegalDocument, LegalProvision } from '@nlaws/shared-types';

export type FidelityVerdict = 'PASS' | 'FAIL' | 'NOT_VERIFIED';

export interface FidelityIssue {
  code: string;
  severity: 'ERROR' | 'WARNING' | 'INFO';
  message: string;
  provisionId?: string;
  articleCode?: string;
}

export interface FidelityLayerResult {
  layer:
    | 'text_fidelity'
    | 'structure_fidelity'
    | 'table_media_fidelity'
    | 'metadata_validity_fidelity'
    | 'render_fidelity';
  label: string;
  verdict: FidelityVerdict;
  issues: FidelityIssue[];
}

export interface SourceReferencePayload {
  rawText?: string;
  expectedTables?: string[][][];
}

export interface NativeDocumentFidelityReport {
  version: 'vN3.5.1-p1';
  documentId: string;
  docNumber: string;
  overallVerdict: FidelityVerdict;
  structuralVerdict: FidelityVerdict;
  sourceVerified: boolean;
  layers: FidelityLayerResult[];
  metrics: {
    totalProvisions: number;
    articleCount: number;
    fakeHeadingCount: number;
    duplicateArticleCount: number;
    outOfOrderArticleCount: number;
    raggedTableCount: number;
    unverifiedFormulaCount: number;
    tocParityMissingCount: number;
  };
}

const FAKE_HEADING_PATTERNS: RegExp[] = [
  /^\s*theo\s+(?:quy\s+định\s+tại\s+)?(?:điểm|khoản|điều)\b/iu,
  /^\s*quy\s+định\s+tại\s+(?:điểm|khoản|điều)\b/iu,
  /^\s*mục\s+\d+(?:\.\d+)+\s+này\b/iu,
  /^\s*căn\s+cứ\s+(?:hiến\s+pháp|luật|bộ\s+luật|nghị\s+định|thông\s+tư)\b/iu
];

const TRUNCATED_GAZETTE_RE = /xem\s+tiếp\s+công\s+báo|còn\s+tiếp\s*\.\.\./iu;
const FORMULA_REVIEW_RE = /\[CÔNG THỨC CẦN ĐỐI CHIẾU/gu;

function flattenProvisions(nodes: LegalProvision[] | undefined): LegalProvision[] {
  const out: LegalProvision[] = [];
  const walk = (list: LegalProvision[] | undefined) => {
    if (!Array.isArray(list)) return;
    for (const n of list) {
      if (!n) continue;
      out.push(n);
      if (Array.isArray(n.children) && n.children.length > 0) {
        walk(n.children);
      }
    }
  };
  walk(nodes);
  return out;
}

/**
 * Parse Vietnamese article number including amended suffixes like "Điều 1a", "Điều 10b".
 * Returns { base: number, suffix: string } or null if not a numbered article.
 */
export function parseArticleSequence(codeOrHeading: string): { base: number; suffix: string } | null {
  const m = String(codeOrHeading || '')
    .trim()
    .match(/^Điều\s+(\d+)([a-zđ]?)\b/iu);
  if (!m) return null;
  return {
    base: Number.parseInt(m[1], 10),
    suffix: (m[2] || '').toLowerCase()
  };
}

function compareArticleSeq(
  a: { base: number; suffix: string },
  b: { base: number; suffix: string }
): number {
  if (a.base !== b.base) return a.base - b.base;
  return a.suffix.localeCompare(b.suffix, 'vi');
}

function detectRaggedMarkdownTables(text: string): number {
  const lines = String(text || '').split('\n');
  let ragged = 0;
  let i = 0;
  while (i < lines.length) {
    if (/^\s*\|.+\|\s*$/.test(lines[i]) && i + 1 < lines.length && /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(lines[i + 1])) {
      const headerCols = lines[i].trim().slice(1, -1).split('|').length;
      i += 2;
      let tableRagged = false;
      while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) {
        const cols = lines[i].trim().slice(1, -1).split('|').length;
        if (cols !== headerCols) tableRagged = true;
        i++;
      }
      if (tableRagged) ragged++;
      continue;
    }
    i++;
  }
  return ragged;
}

function verdictFromIssues(issues: FidelityIssue[], hasMissingEvidence = false): FidelityVerdict {
  if (issues.some((i) => i.severity === 'ERROR')) return 'FAIL';
  if (hasMissingEvidence || issues.some((i) => i.severity === 'WARNING')) return 'NOT_VERIFIED';
  return 'PASS';
}

function normalizeAuditText(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function extractPipeTablesFromText(content: string): string[][][] {
  const lines = String(content || '').split(/\r?\n/);
  const tables: string[][][] = [];
  let current: string[][] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^\|.+\|$/.test(trimmed)) {
      if (/^\|[\s:\-|]+\|$/.test(trimmed)) continue;
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => normalizeAuditText(c));
      current.push(cells);
    } else if (current.length > 0) {
      tables.push(current);
      current = [];
    }
  }
  if (current.length > 0) tables.push(current);
  return tables;
}

export function evaluateNativeDocumentFidelity(
  doc: LegalDocument,
  options?: {
    tocIds?: string[];
    sourceReference?: SourceReferencePayload;
  }
): NativeDocumentFidelityReport {
  const flat = flattenProvisions(doc.provisions);

  // Layer 1: Text Fidelity
  const textIssues: FidelityIssue[] = [];
  const fullText = flat.map((p) => `${p.heading || ''}\n${p.content || ''}`).join('\n');
  if (flat.length === 0 || fullText.trim().length < 20) {
    textIssues.push({
      code: 'EMPTY_DOCUMENT_TEXT',
      severity: 'ERROR',
      message: 'Văn bản chưa có nội dung điều khoản tách cấu trúc.'
    });
  }
  if (fullText.includes('\uFFFD')) {
    textIssues.push({
      code: 'ENCODING_CORRUPTION',
      severity: 'ERROR',
      message: 'Phát hiện ký tự lỗi mã hóa (U+FFFD) trong nội dung văn bản.'
    });
  }
  if (TRUNCATED_GAZETTE_RE.test(fullText)) {
    textIssues.push({
      code: 'TRUNCATED_GAZETTE',
      severity: 'ERROR',
      message: 'Văn bản bị cắt giữa chừng tại dấu hiệu trích Công báo.'
    });
  }

  // Layer 2: Structure Fidelity
  const structureIssues: FidelityIssue[] = [];
  let fakeHeadingCount = 0;
  let duplicateArticleCount = 0;
  let outOfOrderArticleCount = 0;
  let articleCount = 0;

  const seenMainArticles = new Set<string>();
  let prevSeq: { base: number; suffix: string } | null = null;
  let inAppendixOrAttachment = false;

  for (const p of flat) {
    const code = String(p.code || '').trim();
    const heading = String(p.heading || '').trim();

    if (/^(?:phụ\s+lục|biểu\s+mẫu|mẫu\s+số|phần\s+kết\s+thúc)/iu.test(code) || /^(?:phụ\s+lục|biểu\s+mẫu)/iu.test(heading)) {
      inAppendixOrAttachment = true;
    }

    if (heading && FAKE_HEADING_PATTERNS.some((re) => re.test(heading))) {
      fakeHeadingCount++;
      structureIssues.push({
        code: 'FAKE_HEADING_DETECTED',
        severity: 'ERROR',
        message: `Cụm dẫn chiếu hoặc căn cứ bị nhận nhầm thành tiêu đề: "${heading.slice(0, 80)}".`,
        provisionId: p.id,
        articleCode: code
      });
    }

    const seq = parseArticleSequence(code);
    if (seq && !inAppendixOrAttachment && p.level === 'ARTICLE') {
      articleCount++;
      const key = `${seq.base}${seq.suffix}`;
      if (seenMainArticles.has(key)) {
        duplicateArticleCount++;
        structureIssues.push({
          code: 'DUPLICATE_ARTICLE',
          severity: 'ERROR',
          message: `Trùng số hiệu ${code} trong phần nội dung chính.`,
          provisionId: p.id,
          articleCode: code
        });
      } else {
        seenMainArticles.add(key);
      }

      if (prevSeq && compareArticleSeq(seq, prevSeq) < 0) {
        outOfOrderArticleCount++;
        structureIssues.push({
          code: 'OUT_OF_ORDER_ARTICLE',
          severity: 'ERROR',
          message: `Thứ tự Điều bị đảo: ${code} đứng sau Điều ${prevSeq.base}${prevSeq.suffix}.`,
          provisionId: p.id,
          articleCode: code
        });
      }
      prevSeq = seq;
    }
  }

  // Layer 3: Table & Media Fidelity
  const tableMediaIssues: FidelityIssue[] = [];
  let raggedTableCount = 0;
  let unverifiedFormulaCount = 0;
  let closingBlockCount = 0;

  for (const p of flat) {
    const content = String(p.content || '');
    const ragged = detectRaggedMarkdownTables(content);
    if (ragged > 0) {
      raggedTableCount += ragged;
      tableMediaIssues.push({
        code: 'RAGGED_TABLE_COLUMNS',
        severity: 'WARNING',
        message: `Phát hiện ${ragged} bảng có số ô không khớp tiêu đề tại ${p.code || p.id}.`,
        provisionId: p.id,
        articleCode: p.code
      });
    }

    const formulaMatches = content.match(FORMULA_REVIEW_RE);
    if (formulaMatches && formulaMatches.length > 0) {
      unverifiedFormulaCount += formulaMatches.length;
      tableMediaIssues.push({
        code: 'UNVERIFIED_FORMULA_BLOCK',
        severity: 'WARNING',
        message: `Có ${formulaMatches.length} công thức đang chờ kiểm định tại ${p.code || p.id}.`,
        provisionId: p.id,
        articleCode: p.code
      });
    }

    if (p.code === 'Phần kết thúc' || /\bNơi nhận\s*:/iu.test(content)) {
      closingBlockCount++;
    }
  }

  if (closingBlockCount > 2) {
    tableMediaIssues.push({
      code: 'DUPLICATE_CLOSING_BLOCK',
      severity: 'WARNING',
      message: `Khối "Nơi nhận" / kết thúc xuất hiện ${closingBlockCount} lần, cần đối chiếu bản chính thức.`
    });
  }

  // Layer 4: Metadata & Temporal Validity Fidelity
  const metadataIssues: FidelityIssue[] = [];
  let metadataMissingEvidence = false;

  const titleNorm = String(doc.title || '').trim();
  const docNumNorm = String(doc.docNumber || '').trim();
  if (
    doc.docType === 'HIEN_PHAP' &&
    !/hiến\s+pháp/iu.test(titleNorm) &&
    /(?:\/NĐ-CP|\/TT-|\/NQ-|\/QĐ-|\/VBHN-|\/QH\d+)/iu.test(docNumNorm)
  ) {
    metadataIssues.push({
      code: 'MISCLASSIFIED_CONSTITUTION_TYPE',
      severity: 'ERROR',
      message: `Văn bản ${docNumNorm} bị gán nhầm loại HIEN_PHAP (khả năng lấy nhầm từ dòng "Căn cứ Hiến pháp").`
    });
  }

  if (doc.effectiveDate && doc.expiryDate && doc.expiryDate < doc.effectiveDate) {
    metadataIssues.push({
      code: 'INVALID_TEMPORAL_RANGE',
      severity: 'ERROR',
      message: `Ngày hết hiệu lực (${doc.expiryDate}) sớm hơn ngày có hiệu lực (${doc.effectiveDate}).`
    });
  }

  if (!doc.effectiveDate || !doc.issueDate) {
    metadataMissingEvidence = true;
    metadataIssues.push({
      code: 'MISSING_TEMPORAL_EVIDENCE',
      severity: 'WARNING',
      message: 'Chưa đủ căn cứ xác minh ngày ban hành hoặc ngày có hiệu lực.'
    });
  }

  if (doc.validityStatus === 'CON_HIEU_LUC' && doc.expiryDate && !(doc.validityAssessment?.impacts?.length)) {
    metadataMissingEvidence = true;
    metadataIssues.push({
      code: 'DEFERRED_DATE_CONFLICT',
      severity: 'WARNING',
      message: 'Văn bản đang có hiệu lực nhưng có expiryDate chưa rõ văn bản thay thế/bãi bỏ; cần kiểm tra tránh nhầm ngày hiệu lực riêng.'
    });
  }

  // Layer 5: Render Fidelity (Body vs TOC parity & Stable Anchor IDs)
  const renderIssues: FidelityIssue[] = [];
  let tocParityMissingCount = 0;

  const missingIdNodes = flat.filter((p) => !p.id || !String(p.id).trim());
  if (missingIdNodes.length > 0) {
    renderIssues.push({
      code: 'MISSING_STABLE_NODE_ID',
      severity: 'ERROR',
      message: `Có ${missingIdNodes.length} nút điều khoản thiếu định danh (ID) ổn định để gắn anchor/deep-link.`
    });
  }

  if (Array.isArray(options?.tocIds)) {
    const tocSet = new Set(options.tocIds);
    const articleNodes = flat.filter((p) => p.level === 'ARTICLE' && p.id);
    for (const a of articleNodes) {
      if (!tocSet.has(a.id)) {
        tocParityMissingCount++;
      }
    }
    if (tocParityMissingCount > 0) {
      renderIssues.push({
        code: 'TOC_BODY_PARITY_MISMATCH',
        severity: 'ERROR',
        message: `Phát hiện ${tocParityMissingCount} Điều có trong toàn văn nhưng bị thiếu trên mục lục (TOC).`
      });
    }
  }

  // vN3.5.1: Đối chiếu nguồn gốc thực tế (sourceReference) — không bao giờ gắn PASS nếu chưa có bản gốc đối chiếu
  const srcRef = options?.sourceReference;
  const hasSourceRef = Boolean(
    srcRef &&
      ((typeof srcRef.rawText === 'string' && srcRef.rawText.trim().length > 0) ||
        (Array.isArray(srcRef.expectedTables) && srcRef.expectedTables.length > 0))
  );

  if (hasSourceRef && srcRef) {
    if (typeof srcRef.rawText === 'string' && srcRef.rawText.trim().length > 0) {
      const renderedFull = normalizeAuditText(
        flat.map((p) => `${p.heading || ''} ${p.content || ''}`).join(' ')
      );
      const sourceFull = normalizeAuditText(srcRef.rawText);
      const sourceTokens = sourceFull.split(' ').filter((t) => t.length >= 2);
      const renderedSet = new Set(renderedFull.split(' '));
      let missingTokens = 0;
      for (const tok of sourceTokens) {
        if (!renderedSet.has(tok)) missingTokens++;
      }
      const missingRatio = sourceTokens.length > 0 ? missingTokens / sourceTokens.length : 0;
      if (renderedFull !== sourceFull && missingRatio > 0.02) {
        textIssues.push({
          code: 'SOURCE_TEXT_MISMATCH',
          severity: 'ERROR',
          message: `Đối chiếu bản gốc phát hiện sai lệch văn bản (${missingTokens}/${sourceTokens.length} từ khóa không khớp).`
        });
      }
    }

    if (Array.isArray(srcRef.expectedTables) && srcRef.expectedTables.length > 0) {
      const actualTables: string[][][] = [];
      for (const p of flat) {
        actualTables.push(...extractPipeTablesFromText(p.content || ''));
      }
      let tableMismatchFound = false;
      if (actualTables.length !== srcRef.expectedTables.length) {
        tableMismatchFound = true;
      } else {
        for (let ti = 0; ti < srcRef.expectedTables.length; ti++) {
          const expTbl = srcRef.expectedTables[ti];
          const actTbl = actualTables[ti];
          if (expTbl.length !== actTbl.length) {
            tableMismatchFound = true;
            break;
          }
          for (let ri = 0; ri < expTbl.length; ri++) {
            const expRow = expTbl[ri].map(normalizeAuditText);
            const actRow = actTbl[ri].map(normalizeAuditText);
            if (expRow.length !== actRow.length || expRow.some((c, ci) => c !== actRow[ci])) {
              tableMismatchFound = true;
              break;
            }
          }
          if (tableMismatchFound) break;
        }
      }
      if (tableMismatchFound) {
        tableMediaIssues.push({
          code: 'SOURCE_TABLE_CELL_MISMATCH',
          severity: 'ERROR',
          message: 'Đối chiếu bảng/biểu mẫu với bản gốc phát hiện sai lệch số bảng, số hàng hoặc nội dung ô.'
        });
      }
    }
  } else {
    textIssues.push({
      code: 'SOURCE_REFERENCE_NOT_PROVIDED',
      severity: 'INFO',
      message: 'Chưa có tệp gốc (PDF/DOCX) để đối chiếu từng ký tự; chỉ mới kiểm tra nội bộ cấu trúc.'
    });
  }

  const layers: FidelityLayerResult[] = [
    {
      layer: 'text_fidelity',
      label: 'Tầng 1 — Độ chính xác văn bản',
      verdict: verdictFromIssues(textIssues, !hasSourceRef),
      issues: textIssues
    },
    {
      layer: 'structure_fidelity',
      label: 'Tầng 2 — Độ chính xác cấu trúc pháp lý',
      verdict: verdictFromIssues(structureIssues),
      issues: structureIssues
    },
    {
      layer: 'table_media_fidelity',
      label: 'Tầng 3 — Bảng, biểu mẫu, công thức & hình ảnh',
      verdict: verdictFromIssues(tableMediaIssues),
      issues: tableMediaIssues
    },
    {
      layer: 'metadata_validity_fidelity',
      label: 'Tầng 4 — Định danh, siêu dữ liệu & hiệu lực',
      verdict: verdictFromIssues(metadataIssues, metadataMissingEvidence),
      issues: metadataIssues
    },
    {
      layer: 'render_fidelity',
      label: 'Tầng 5 — Tính đồng nhất hiển thị & mục lục',
      verdict: verdictFromIssues(renderIssues),
      issues: renderIssues
    }
  ];

  let structuralVerdict: FidelityVerdict = 'PASS';
  const structuralTextVerdict = verdictFromIssues(textIssues, false);
  const structuralVerdicts = [
    structuralTextVerdict,
    layers[1].verdict,
    layers[2].verdict,
    layers[3].verdict,
    layers[4].verdict
  ];
  if (structuralVerdicts.some((v) => v === 'FAIL')) {
    structuralVerdict = 'FAIL';
  } else if (structuralVerdicts.some((v) => v === 'NOT_VERIFIED')) {
    structuralVerdict = 'NOT_VERIFIED';
  }

  let overallVerdict: FidelityVerdict = 'PASS';
  if (layers.some((l) => l.verdict === 'FAIL')) {
    overallVerdict = 'FAIL';
  } else if (!hasSourceRef || layers.some((l) => l.verdict === 'NOT_VERIFIED')) {
    overallVerdict = 'NOT_VERIFIED';
  }

  return {
    version: 'vN3.5.1-p1',
    documentId: doc.id,
    docNumber: doc.docNumber,
    overallVerdict,
    structuralVerdict,
    sourceVerified: hasSourceRef && overallVerdict === 'PASS',
    layers,
    metrics: {
      totalProvisions: flat.length,
      articleCount,
      fakeHeadingCount,
      duplicateArticleCount,
      outOfOrderArticleCount,
      raggedTableCount,
      unverifiedFormulaCount,
      tocParityMissingCount
    }
  };
}
