'use client';
import { createContext, useContext } from 'react';
import OriginalReader,{type PageHint} from './OriginalReader';
import {originalIdentity} from '@nlaws/shared-types';
import { ReaderNotice, SourceLink } from './LegalReader';
import { isStaffOrAdminSession } from '@/lib/uiBranding';
import { isMathLine, mathParts, mathWarning, mathNeedsReview, type MathPart, presentationAttachments, attachmentBlocks, isAttachment, attachmentSource, sourceEquations, projectEquationText, type EquationPoint, originalFor,articleCoverage,flatTaskTable, normalizeStoredLayout, pipeCells, healBrokenProseLineWraps, classifySignaturePipeTable, readerTree,vietnamDay,layoutWarnings,VALIDITY_STATUS_LABELS } from '@nlaws/shared-types';
import { AnimatePresence, motion } from 'motion/react';
import { LucianDatePicker } from './ui/LucianDatePicker';
import { LucianBookmarkButton } from './ui/LucianBookmarkButton';
import { LucianSplitActionButton, type SplitActionOption } from './ui/LucianSplitActionButton';
import { LucianTabs } from './ui/LucianTabs';
import { useAnimatedPresence } from './ui/MotionPrimitives';
import { Blur } from './ui/BlurReveal';
import { getDocViewTransitionName } from './ui/LegalSignatureMotion';
import { ModalPortal } from './ui/ModalPortal';

import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { LegalDocument, LegalProvision, ValidityStatus } from '@nlaws/shared-types';
import {
  fetchClustersByDocument,
  fetchDocumentTimeline,
  fetchDocumentValidityAtDate,
  type ClusterMemberRole,
  type DocumentTimelineResponse,
  type LegalCluster,
  type TimelineEventKind
} from '@/lib/apiClient';
import { DocumentAiBriefBox } from './DocumentAiBriefBox';
import { formatLegalReadableText } from './MarkdownRenderer';
import { ShareBar } from './ShareBar';
import { DocQuickSearchBar } from './DocQuickSearchBar';
import { RecentDocSessionsPanel } from './RecentDocSessionsPanel';
import {
  clearRecentDocSessions,
  loadRecentDocSessions,
  recordRecentDocSession,
  removeRecentDocSession,
  type RecentDocSession
} from '@/lib/recentDocSessions';
import { isDocumentSavedOffline, removeDocumentOffline, saveDocumentOffline } from '@/lib/offlineDocsCache';
import { FREE_WATCHLIST_LIMIT, isDocWatched, toggleWatchedDoc } from '@/lib/legalWatchlist';
import { getCloudSyncStatus } from '@/lib/legalSyncClient';
import { emitActionToast } from '@/lib/actionToast';
import {
  buildCleanTocEntries,
  countCleanTocLevels,
  splitRecipientItemsSafe,
  normalizeDotLeaderText,
  parseAppendixFormDirectory,
  parseAppendixFormLayout,
  parseDotLeaderLine,
  resolveOfficialDocumentHeader,
  splitPreambleBasisLines
} from '@/lib/legalTextParser';
import {
  buildNotesMarkdownExport,
  buildStandardCitationText,
  deleteProvisionNote,
  listNotesForDoc,
  saveProvisionNote,
  type ProvisionHighlightColor,
  type ProvisionPersonalNote
} from '@/lib/provisionNotesStore';

interface LegalDocumentViewerClientProps {
  doc: LegalDocument;
  safeTitle: string;
  docTypeLabel: string;
  validityLabel: string;
  canonicalPath: string;
  docxDownloadUrl: string;
  autoOpenAi?: boolean;
}

const VALIDITY_BADGE_CLASS: Record<ValidityStatus, string> = {
  CON_HIEU_LUC: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  HET_HIEU_LUC_TOAN_BO: 'bg-rose-50 text-rose-800 border-rose-200',
  HET_HIEU_LUC_MOT_PHAN: 'bg-amber-50 text-amber-800 border-amber-200',
  NGUNG_HIEU_LUC: 'bg-slate-100 text-slate-700 border-slate-300',
  CHUA_CO_HIEU_LUC: 'bg-sky-50 text-sky-800 border-sky-200',
  KHAC_THEO_NGUON: 'bg-slate-100 text-slate-700 border-slate-300'
};

const ROLE_LABELS: Record<ClusterMemberRole, { label: string; cls: string }> = {
  ROOT: { label: 'Văn bản gốc', cls: 'bg-navy-900 text-white' },
  REPLACE: { label: 'Thay thế mới', cls: 'bg-emerald-700 text-white' },
  AMEND: { label: 'Sửa đổi, bổ sung', cls: 'bg-amber-100 text-amber-900' },
  DETAIL: { label: 'Quy định chi tiết', cls: 'bg-blue-100 text-blue-900' },
  GUIDE: { label: 'Hướng dẫn thi hành', cls: 'bg-indigo-100 text-indigo-900' },
  CONSOLIDATE: { label: 'Văn bản hợp nhất', cls: 'bg-purple-100 text-purple-900' },
  RELATED: { label: 'Liên quan', cls: 'bg-slate-100 text-slate-700' },
  SUPERSEDED: { label: 'Hết hiệu lực', cls: 'bg-rose-100 text-rose-800' }
};

function normalizeVi(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

function nfc(input?: string | null): string {
  return String(input || '').normalize('NFC');
}

function detectTruncatedGazette(nodes: LegalProvision[]): string | null {
  let lastText = '';
  const walk = (arr: LegalProvision[]) => {
    for (const n of arr || []) {
      if (n.content) lastText = n.content;
      if (n.children && n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  const m = nfc(lastText).match(/(?:\(?\s*Xem\s+tiếp\s+Công\s+báo[^\n)]*\)?|Hết\s+kỳ\s+\d+\s+Công\s+báo[^\n]*)/i);
  return m ? m[0].trim() : null;
}

function extractWordPreambleLines(raw: string): string[] {
  const lines = nfc(raw)
    .replace(/(?:^|\n)\s*Print\s+\d+\s*/gi, '\n')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Nếu có dòng "Căn cứ..." / "Theo đề nghị..." -> cắt bỏ phần Quốc hiệu/Số hiệu lặp phía trên,
  // NHƯNG giữ nguyên khối giới thiệu hợp nhất của VBHN ("Luật Doanh nghiệp số 59/2020/QH14 ... được sửa đổi, bổ sung bởi: 1. ... 2. ...")
  const firstBasisIdx = lines.findIndex((l) =>
    /^(?:Căn\s+cứ(?=\s|$)|Theo\s+đề\s+nghị(?=\s|$)|Xét\s+đề\s+nghị(?=\s|$)|Thực\s+hiện(?=\s|$))/i.test(l)
  );
  const vbhnIntroRe =
    /(?:Thông\s+tư(?:\s+liên\s+tịch)?|Nghị\s+định|Quyết\s+định|Bộ\s+luật|Luật|Nghị\s+quyết|Pháp\s+lệnh)(?:\s+[^\n]{1,120}?)?\s+(?:số\s*:?\s*)?\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+.*?(?:có\s+hiệu\s+lực|được\s+sửa\s+đổi|của\s+Quốc\s+hội|của\s+Chính\s+phủ|của\s+Bộ)/iu;
  const vbhnIntroIdx = lines.findIndex((l, idx) => (firstBasisIdx < 0 || idx < firstBasisIdx) && vbhnIntroRe.test(l));
  if (vbhnIntroIdx >= 0) {
    const vbhnLines = lines.slice(vbhnIntroIdx).map((ln, idx) => {
      if (idx === 0) {
        // Nếu dòng đầu bị dính mảnh tiêu đề IN HOA trước câu mở đầu (VD: "DOANH NGHIỆP Luật Doanh nghiệp số 59/2020/QH14...")
        const m = ln.match(vbhnIntroRe);
        if (m && typeof m.index === 'number' && m.index > 0) {
          return ln.slice(m.index).trim();
        }
      }
      return ln;
    });
    return splitPreambleBasisLines(vbhnLines.join('\n'));
  }
  const sliced = firstBasisIdx >= 0 ? lines.slice(firstBasisIdx) : lines;

  const isAllCapsAgencyHeader = (s: string) =>
    s.length <= 100 &&
    /\p{Lu}/u.test(s) &&
    !/\p{Ll}/u.test(s) &&
    /^(?:QUỐC\s+HỘI|CHÍNH\s+PHỦ|BỘ\s+[\p{Lu}\s,&\-]{2,}|TỔNG\s+CỤC\s+[\p{Lu}\s,&\-]{2,}|NGÂN\s+HÀNG\s+NHÀ\s+NƯỚC(?:\s+VIỆT\s+NAM)?|ỦY\s+BAN\s+THƯỜNG\s+VỤ(?:\s+QUỐC\s+HỘI)?|TÒA\s+ÁN\s+NHÂN\s+DÂN\s+TỐI\s+CAO|VIỆN\s+KIỂM\s+SÁT\s+NHÂN\s+DÂN\s+TỐI\s+CAO)$/u.test(
      s
    );

  const out: string[] = [];
  for (let line of sliced) {
    // Nếu 1 dòng gộp cả "Luật số: ... Hà Nội, ngày ... LUẬT ĐẤT ĐAI Căn cứ Hiến pháp..." -> cắt lấy từ "Căn cứ..." trở đi
    const inlineBasis = line.match(/((?:Căn\s+cứ|Theo\s+đề\s+nghị|Xét\s+đề\s+nghị|Thực\s+hiện)\s+[\s\S]+)$/i);
    if (inlineBasis && !/^(?:Căn\s+cứ|Theo\s+đề\s+nghị|Xét\s+đề\s+nghị|Thực\s+hiện)\b/i.test(line)) {
      line = inlineBasis[1].trim();
    }
    // Tuyệt đối giữ lại mọi dòng Căn cứ / Đề nghị / câu ban hành / QUYẾT ĐỊNH: / NGHỊ QUYẾT:
    if (
      /^(?:Căn\s+cứ(?=\s|$)|Theo\s+đề\s+nghị(?=\s|$)|Xét\s+đề\s+nghị(?=\s|$)|Thực\s+hiện(?=\s|$))/i.test(line) ||
      /\bban\s+hành\b/i.test(line) ||
      /^(?:QUYẾT\s+ĐỊNH|NGHỊ\s+QUYẾT)\s*:$/i.test(line)
    ) {
      out.push(line);
      continue;
    }
    if (
      /^[*_\-–—\s]*CỘNG\s+H[ÒO][ÀA]\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM[*_\-–—\s]*$/.test(line) ||
      /^[*_\-–—\s]*Độc\s+lập\s*[-–—]\s*Tự\s+do\s*[-–—]\s*Hạnh\s+phúc[*_\-–—\s]*$/i.test(line) ||
      isAllCapsAgencyHeader(line) ||
      /^(?:[-_=—–]{3,}|CỘNG$|HÒA\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM$|(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Thông\s+tư\s+liên\s+tịch|Nghị\s+quyết|Quyết\s+định|Pháp\s+lệnh|Văn\s+bản\s+hợp\s+nhất)$|(?:Luật|Nghị\s+định|Thông\s+tư|Nghị\s+quyết|Quyết\s+định|Pháp\s+lệnh)?\s*Số\s*[:.].*|.{2,38},\s*ngày\s+\d+)/i.test(line)
    ) {
      continue;
    }
    // Bỏ mảnh tiêu đề VIẾT HOA rời (VD: "DOANH NGHIỆP") khi kho nguồn bị thiếu dòng "Căn cứ..."
    if (firstBasisIdx < 0 && line.length <= 120 && /\p{Lu}/u.test(line) && !/\p{Ll}/u.test(line)) {
      continue;
    }
    out.push(line);
  }

  return splitPreambleBasisLines(out.join('\n'));
}

type WordBlock =
  | { type: 'text'; lines: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'form-header-2col'; leftLines: string[]; rightLines: string[]; dateLine?: string }
  | { type: 'form-footer-2col'; leftLines: string[]; rightLines: string[] }
  | { type: 'form-notes'; title: string; notes: string[] };

const TABLE_HEADER_STARTER_RE =
  /^(?:TÊN|VĂN\s*BẢN|VĂN$|NỘI\s*DUNG|GHI\s*CHÚ|ĐƠN\s*VỊ|MỨC|TỶ\s*LỆ|LOẠI|THỜI\s*HẠN|CƠ\s*QUAN|PHẠM\s*VI|MÃ\b|SỐ\s*HIỆU|NGÀY|HỆ\s*SỐ|DIỆN\s*TÍCH|ĐỐI\s*TƯỢNG|ĐỊA\s*ĐIỂM|CĂN\s*CỨ|HẠNG\s*MỤC|DANH\s*MỤC|LĨNH\s*VỰC|CHỈ\s*TIÊU|KÝ\s*HIỆU)/u;

function isAllCapsHeaderFragment(line: string): boolean {
  const s = line.trim();
  if (!s || s.length > 42) return false;
  if (/^\d/.test(s)) return false;
  const letters = s.replace(/[^A-Za-zÀ-ỹĐđ]/g, '');
  if (letters.length < 2) return false;
  return letters === letters.toLocaleUpperCase('vi-VN');
}

function mergeBrokenHeaderLines(rawHeaders: string[]): string[] {
  const cols: string[] = [];
  for (const raw of rawHeaders) {
    const h = raw.trim().replace(/\s+/g, ' ');
    if (!h) continue;
    if (cols.length === 0) {
      cols.push(h);
      continue;
    }
    if (cols.length === 1 && /^(?:STT|TT|SỐ\s*TT)$/i.test(cols[0])) {
      cols.push(h);
      continue;
    }
    if (TABLE_HEADER_STARTER_RE.test(h)) {
      cols.push(h);
    } else {
      cols[cols.length - 1] = `${cols[cols.length - 1]} ${h}`.replace(/\s+/g, ' ');
    }
  }
  return cols;
}

function splitGluedTableRowCells(line: string, headers: string[]): string[] {
  const expected = Math.max(1, headers.length - 1);
  const s = line.trim();
  if (expected <= 1) return [s];

  const multiSpace = s.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
  if (multiSpace.length === expected) return multiSpace;

  const lastHeader = (headers[headers.length - 1] || '').toLocaleUpperCase('vi-VN');
  if (expected === 2 && /(?:VĂN\s*BẢN|CĂN\s*CỨ|NGUỒN|QUY\s*ĐỊNH)/.test(lastHeader)) {
    const docSplit = s.match(
      /^(.+?)\s+((?:Bộ\s+luật|Luật|Nghị\s+định|Thông\s+tư(?:\s+liên\s+tịch)?|Quyết\s+định|Nghị\s+quyết|Pháp\s+lệnh)\s+.+)$/i
    );
    if (docSplit && docSplit[1].trim().length >= 3) {
      return [docSplit[1].trim(), docSplit[2].trim()];
    }
  }

  return [s, ...Array(expected - 1).fill('')];
}

function tryParseBrokenPdfLegalTable(
  lines: string[],
  startIdx: number
): { headers: string[]; rows: string[][]; nextIdx: number } | null {
  const first = lines[startIdx]?.trim() || '';
  if (!/^(?:STT|TT|SỐ\s*TT)$/i.test(first)) return null;

  const rawHeaderLines: string[] = [first];
  let idx = startIdx + 1;
  while (idx < lines.length && rawHeaderLines.length < 10) {
    const ln = lines[idx].trim();
    if (!ln) {
      idx += 1;
      continue;
    }
    if (!isAllCapsHeaderFragment(ln)) break;
    rawHeaderLines.push(ln);
    idx += 1;
  }

  const headers = mergeBrokenHeaderLines(rawHeaderLines);
  if (headers.length < 2 || headers.length > 7) return null;

  const rows: string[][] = [];
  const rowMarkerOnlyRe = /^(\d+[a-z]?\.?|[IVXLCDM]+\.)$/;
  const rowMarkerInlineRe = /^(\d+[a-z]?\.?)\s+(.+)$/;

  while (idx < lines.length) {
    const ln = lines[idx].trim();
    if (!ln) {
      idx += 1;
      continue;
    }
    if (/^(?:Điều|Chương|Mục|Phần)\s+/i.test(ln)) break;

    const onlyM = ln.match(rowMarkerOnlyRe);
    const inlineM = !onlyM ? ln.match(rowMarkerInlineRe) : null;
    if (!onlyM && !inlineM) break;

    if (onlyM) {
      const stt = onlyM[1];
      idx += 1;
      const cellLines: string[] = [];
      const needed = headers.length - 1;
      while (idx < lines.length && cellLines.length < needed) {
        const nextLn = lines[idx].trim();
        if (!nextLn) {
          idx += 1;
          continue;
        }
        if (rowMarkerOnlyRe.test(nextLn) || /^(?:Điều|Chương|Mục|Phần)\s+/i.test(nextLn)) break;
        cellLines.push(nextLn);
        idx += 1;
      }
      if (cellLines.length === 0) break;
      const cells =
        cellLines.length === needed
          ? cellLines
          : cellLines.length === 1
            ? splitGluedTableRowCells(cellLines[0], headers)
            : [...cellLines, ...Array(Math.max(0, needed - cellLines.length)).fill('')];
      rows.push([stt, ...cells]);
    } else if (inlineM) {
      const stt = inlineM[1];
      const rest = inlineM[2];
      idx += 1;
      const cells = splitGluedTableRowCells(rest, headers);
      rows.push([stt, ...cells]);
    }
  }

  if (rows.length === 0) return null;
  return { headers, rows, nextIdx: idx };
}

export function parseWordRichBlocks(text: string): WordBlock[] {
  const normalizedText = normalizeDotLeaderText(normalizeStoredLayout(nfc(text)));
  const lines = normalizedText.split(/\r?\n/);
  const blocks: WordBlock[] = [];
  let textBuf: string[] = [];

  const flushText = () => {
    const cleaned = textBuf.map((l) => l.trim()).filter(Boolean);
    if (cleaned.length > 0) {
      const formBlocks = parseAppendixFormLayout(cleaned.join('\n'));
      for (const fb of formBlocks) {
        if (fb.type === 'form-header-2col') {
          blocks.push(fb);
        } else if (fb.type === 'form-footer-2col') {
          blocks.push(fb);
        } else if (fb.type === 'form-notes') {
          blocks.push(fb);
        } else {
          // Kiểm tra danh mục nhiều cặp "Mẫu <ký hiệu> + tên biểu mẫu" bị dồn dính trong 1 đoạn
          const dir = parseAppendixFormDirectory(fb.lines.join('\n'));
          if (dir) {
            if (dir.introLines.length > 0) {
              blocks.push({ type: 'text', lines: dir.introLines });
            }
            blocks.push({
              type: 'table',
              headers: dir.headers,
              rows: dir.rows
            });
            if (dir.outroLines.length > 0) {
              const tailBlocks = parseAppendixFormLayout(dir.outroLines.join('\n'));
              for (const tb of tailBlocks) {
                if (tb.type === 'content') blocks.push({ type: 'text', lines: tb.lines });
                else blocks.push(tb);
              }
            }
          } else {
            blocks.push({ type: 'text', lines: fb.lines });
          }
        }
      }
    }
    textBuf = [];
  };

  let i = 0;
  while (i < lines.length) {
    const cur = lines[i].trim();
    const next = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const isPipeRow = (s: string) => s.startsWith('|') && s.endsWith('|') && s.split('|').length >= 3;
    const isSepRow = (s: string) => /^\|(?:\s*:?-{2,}:?\s*\|)+$/.test(s);

    if (isPipeRow(cur) && isSepRow(next)) {
      flushText();
      const splitCells = pipeCells;
      const headers = splitCells(cur);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && isPipeRow(lines[i].trim()) && !isSepRow(lines[i + 1]?.trim() || '')) {
        rows.push(splitCells(lines[i].trim()));
        i += 1;
      }
      const sigLayout = classifySignaturePipeTable(headers, rows);
      if (sigLayout) {
        blocks.push({ type: 'form-footer-2col', leftLines: sigLayout.leftLines, rightLines: sigLayout.rightLines });
      } else {
        blocks.push({ type: 'table', headers, rows });
      }
      continue;
    }
    if (lines[i].includes('\t') && i + 1 < lines.length && lines[i + 1].includes('\t')) {
      flushText();
      const rawTabRows: string[][] = [];
      while (i < lines.length && lines[i].includes('\t')) {
        rawTabRows.push(lines[i].split('\t').map((c) => c.trim()));
        i += 1;
      }
      const maxCols = Math.max(...rawTabRows.map((r) => r.length), 2);
      const padRow = (r: string[]) =>
        r.length < maxCols ? [...r, ...Array(maxCols - r.length).fill('')] : r;
      const headers = padRow(rawTabRows[0]);
      const rows = rawTabRows.slice(1).map(padRow);
      blocks.push({ type: 'table', headers, rows });
      continue;
    }
    const brokenTbl = tryParseBrokenPdfLegalTable(lines, i);
    if (brokenTbl) {
      flushText();
      blocks.push({ type: 'table', headers: brokenTbl.headers, rows: brokenTbl.rows });
      i = brokenTbl.nextIdx;
      continue;
    }
    textBuf.push(lines[i]);
    i += 1;
  }
  flushText();
  return blocks;
}

function renderTextWithDotLeaders(line: string, className: string, key: React.Key) {
  const segs = parseDotLeaderLine(line);
  if (!segs) {
    return (
      <p key={key} className={className}>
        {line}
      </p>
    );
  }
  return (
    <p key={key} className={`nlaws-dot-leader-line ${className.replace(/\bindent-\d+\b/g, '').replace(/\btext-justify\b/g, 'text-left')}`}>
      {segs.map((seg, sIdx) =>
        seg.kind === 'dots' ? (
          <span
            key={sIdx}
            aria-label="phần điền thông tin"
            className={`nlaws-dot-leader ${
              seg.widthClass === 'short'
                ? 'nlaws-dot-leader-short'
                : seg.widthClass === 'long'
                  ? 'nlaws-dot-leader-long'
                  : 'nlaws-dot-leader-medium'
            }`}
          />
        ) : (
          <span key={sIdx}>{seg.text}</span>
        )
      )}
    </p>
  );
}

const Edition = createContext<LegalDocument | null>(null);

function MathPieces({parts}:{parts:MathPart[]}) {
  return <>{parts.map((part,i)=>typeof part==='string'?part:(
    <span key={i} className="inline-flex flex-col align-middle text-center leading-tight whitespace-nowrap">
      <span className="border-b border-current px-1"><MathPieces parts={part.top}/></span>
      <span className="sr-only"> / </span>
      <span className="px-1"><MathPieces parts={part.bottom}/></span>
    </span>
  ))}</>;
}

function MathDisplay({line}:{line:string}) {
  return <div role="math" aria-label={line} className="my-2 max-w-full overflow-x-auto py-1.5 text-center font-serif text-[17px] leading-relaxed">
    <MathPieces parts={mathParts(line)}/>
  </div>;
}

function needsLayout(text:string) {
  return text.includes('| --- |') || text.includes('|---|') || text.includes('\t') ||
    mathNeedsReview(text) || (/[=≈≤≥/]/.test(text) && text.split('\n').some(isMathLine));
}

function PageImages({source,label,onFailure}:{
  source:NonNullable<ReturnType<typeof attachmentSource>>;label:string;onFailure:()=>void;
}) {
  const [large,setLarge]=useState(false);
  return <div className="min-w-0 max-w-full space-y-2">
    <button type="button" aria-pressed={large} className="min-h-11 text-sm font-semibold underline print:hidden"
      onClick={()=>setLarge(!large)}>{large?'Vừa màn hình':'Phóng to trang'}</button>
    <div className="overflow-x-auto overscroll-x-contain" tabIndex={0} role="region" aria-label={label}>
      {Array.from({length:source.last-source.first+1},(_,i)=>source.first+i).map(page=>(
        <figure key={page} style={{width:large?'max(100%, 1050px)':'100%'}} className="mb-2 border border-slate-200 bg-white">
          <img loading="lazy" decoding="async" className="block h-auto w-full" alt={label+' · trang '+page}
            onError={onFailure} src={'/legal-pages/'+source.sha256+'/'+page+'.webp'}/>
          <figcaption className="text-center text-xs text-slate-600 print:hidden">
            <SourceLink url={source.pdf+'#page='+page}>Trang {page} · Mở PDF gốc ↗</SourceLink>
          </figcaption>
        </figure>
      ))}
    </div>
  </div>;
}

function RepealNote({node}:{node:LegalProvision}){
  const proof=node.repealBasis;
  if(!proof)return null;
  return <p data-repeal={proof.note} className="my-1 rounded-lg bg-amber-50 p-2 text-left text-xs text-amber-950 print:hidden">
    Bãi bỏ từ {proof.from.split('-').reverse().join('/')} theo {proof.rule} · Chú thích [{proof.note}]
  </p>;
}
function AttachmentContent({node,tree=false}:{node:LegalProvision;tree?:boolean}) {
  const doc=useContext(Edition);
  const isStaff=useContext(StaffRole);
  const source=doc && attachmentSource(doc,node.code);
  const original=useContext(Original);
  const warnings=layoutWarnings(node.content||'');
  const review=warnings.length>0 || node.evidenceState==='INVALID';
  const [pageView,setPageView]=useState(false);
  const [failed,setFailed]=useState(false);
  const blocks=attachmentBlocks(node,source?.printedDate);
  const pageLabel=source && (source.first===source.last?String(source.first):source.first+'–'+source.last);
  const showPage=isStaff && source && pageView && !failed;
  return <div className="min-w-0 max-w-full space-y-2" data-attachment={node.code}>
    <RepealNote node={node}/>
    {isStaff && source && <div className="flex items-center justify-end gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 print:hidden">
      <div className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 p-0.5">
        <button type="button" className="px-2.5 py-0.5 rounded-full transition aria-pressed:bg-white dark:aria-pressed:bg-slate-800 aria-pressed:text-slate-900 dark:aria-pressed:text-white aria-pressed:font-semibold aria-pressed:shadow-xs"
          aria-pressed={!showPage} onClick={()=>setPageView(false)}>Bản NLaws</button>
        <button type="button" disabled={failed} className="px-2.5 py-0.5 rounded-full transition aria-pressed:bg-white dark:aria-pressed:bg-slate-800 aria-pressed:text-slate-900 dark:aria-pressed:text-white aria-pressed:font-semibold aria-pressed:shadow-xs"
          aria-pressed={!!showPage} onClick={()=>setPageView(true)}>Trang {pageLabel}</button>
      </div>
      <SourceLink url={source.pdf+'#page='+source.first}>PDF ↗</SourceLink>
    </div>}
    {isStaff && failed && <ReaderNotice>Không tải được ảnh trang nguồn kiểm định nội bộ.</ReaderNotice>}
    {showPage && <PageImages source={source} label={node.code} onFailure={()=>setFailed(true)}/>}
    <div hidden={!!showPage} className="min-w-0 space-y-2 leading-relaxed">
      {review && <ReaderNotice>
        <span className="font-semibold">Đang kiểm định bố cục:</span>{' '}
        {warnings.join('. ') || 'Nội dung đang được kiểm định thêm.'}
        {isStaff && <> · <SourceLink url={source ? source.pdf+'#page='+source.first : original}>Đối chiếu ↗</SourceLink></>}
      </ReaderNotice>}
      {node.code==='Phần kết thúc' ? <FormalClosingFooterBlock rawContent={node.content}/> : blocks.map((block,i)=>{
        if ('columns' in block) {
          const single=block.columns.length===1 || (block.kind==='header' && !block.columns[0]?.length);
          return <div key={i} data-layout={block.kind}
            className={'my-4 grid items-start gap-5 text-center text-[13px] '+(single?'grid-cols-1':block.columns.length===2?'grid-cols-1 sm:grid-cols-2':'grid-cols-1 sm:grid-flow-col sm:auto-cols-fr')}>
            {block.columns.map((col,c)=><div key={c} className={(!col.length?'hidden sm:block ':'')+
              (block.kind==='closing' && c===0?'text-left space-y-1':'space-y-1 font-semibold')}>
              {col.map((line,j)=><div key={j} className={
                block.kind==='closing' && c===0 && j===0?'italic font-bold':
                /^(?:\(|.*?, ngày)/iu.test(line)?'font-normal italic':
                block.kind==='closing' && c===1 && j===col.length-1 && /\p{Ll}/u.test(line)?'pt-8':''
              }>{line}</div>)}
            </div>)}
          </div>;
        }
        if(block.kind==='table')return <WordRichContent key={i} text={block.text}/>;
        if(block.kind==='note')return <p key={i} className="border-t border-slate-200 py-2 text-[13px] leading-relaxed">{block.text}</p>;
        if(block.kind==='text' && (isMathLine(block.text)||mathNeedsReview(block.text)))return <WordRichContent key={i} text={block.text}/>;
        if(block.kind==='text')return renderTextWithDotLeaders(block.text,'text-left leading-relaxed',i);
        return <p key={i} className={block.kind==='title'?'text-center font-bold leading-snug':block.kind==='entry'?'pl-6 sm:pl-14 font-medium':block.kind==='subtitle'?'text-center italic':'text-center'}>{block.text}</p>;
      })}
    </div>
  </div>;
}

const Equations = createContext(new Map<string, EquationPoint>());

function FormulaPoint({ point, label }: { point: EquationPoint; label: string }) {
  return (
    <div className="space-y-2 leading-relaxed min-w-0">
      {point.lines.map(({ text, math, page }, i) => {
        if (!math) return <p key={i} className={/^Ví dụ \d+:$/.test(text) ? 'italic font-semibold' : ''}>
          {i === 0 && <span className="font-medium">{label} </span>}{text}
        </p>;
        return (
          <div key={i} role="math" aria-label={text} data-formula-page={page}
            className="py-1.5 text-center font-serif text-[17px] sm:text-[19px] leading-relaxed">
            {math.left}
            {math.fraction && (
              <span className="inline-flex flex-col align-middle text-center leading-tight whitespace-nowrap">
                <span className="border-b border-current px-1">{math.fraction.top}</span>
                <span className="sr-only"> / </span>
                <span className="px-1">{math.fraction.bottom}</span>
              </span>
            )}
            {math.right}
          </div>
        );
      })}
      <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-slate-600 dark:text-slate-300 print:hidden">
        <span>Bản chép công thức chờ duyệt · PDF gốc</span>
        {point.pages.map(page => <a key={page} className="underline underline-offset-2" target="_blank"
          rel="noreferrer" href={point.pdf + '#page=' + page}>Trang {page}</a>)}
      </div>
    </div>
  );
}

const Original = createContext('');
const StaffRole = createContext(false);
function AppendixNotice({text}:{text:string}) {
  const source = useContext(Original);
  const isStaff = useContext(StaffRole);
  if (!flatTaskTable(text) && !/DANH MỤC (?:QUY TRÌNH|THỦ TỤC)/iu.test(text)) return null;
  if (!layoutWarnings(text).length) return null;
  return <ReaderNotice>
    <strong>Nội dung đang được kiểm định.</strong> Bố cục bảng hoặc danh mục quy trình tại mục này đang được NLaws đối chiếu lại ranh giới hàng/cột.
    {isStaff && <>{' '}<SourceLink url={source}>Đối chiếu nguồn (Staff) ↗</SourceLink></>}
  </ReaderNotice>;
}

function WordRichContent({
  text,
  paragraphClass = 'text-justify indent-8 leading-[1.75]',
  leadingPrefix,
  leadingPrefixClass = 'font-normal text-slate-900 dark:text-slate-100'
}: {
  text: string;
  paragraphClass?: string;
  leadingPrefix?: string;
  leadingPrefixClass?: string;
}) {
  const blocks = parseWordRichBlocks(text);
  const doc = useContext(Edition);
  const isStaff = useContext(StaffRole);
  const pages = [...new Set(Array.from(text.matchAll(/\[CÔNG THỨC CẦN ĐỐI CHIẾU · trang (\d{1,5})\]/gu),m=>m[1]))];
  const source = useContext(Original);
  return (
    <div className="space-y-2">
      <AppendixNotice text={text} />
      {mathNeedsReview(text) && <ReaderNotice><strong>Nội dung đang được kiểm định.</strong> {mathWarning}
        {isStaff && <>{' '}
          {pages.length && /\.pdf(?:[?#]|$)/i.test(doc?.pdfUrl || source) ? pages.map(page=>
            <SourceLink key={page} url={(doc?.pdfUrl || source).split('#')[0]+'#page='+page}>Trang {page} (Staff) ↗</SourceLink>
          ) : <SourceLink url={doc?.pdfUrl || source}>Đối chiếu nguồn (Staff) ↗</SourceLink>}
        </>}
      </ReaderNotice>}
      {leadingPrefix && (blocks.length === 0 || blocks[0].type !== 'text') && (
        <p className={paragraphClass}>
          <span className={leadingPrefixClass}>{leadingPrefix}</span>
        </p>
      )}
      {blocks.map((blk, bIdx) => {
        if (blk.type === 'table') {
          const colCount = Math.max(blk.headers.length, ...blk.rows.map((r) => r.length), 1);
          const hasOverflowRow = blk.rows.some((r) => r.length > blk.headers.length);
          const normHeaders = Array.from({ length: colCount }, (_, i) => (blk.headers[i] || '').trim());
          // Gộp ngang colSpan cho ô tiêu đề có ô kế tiếp rỗng (từ <th colspan="k">)
          const headerCells: Array<{ text: string; span: number }> = [];
          for (let hIdx = 0; hIdx < normHeaders.length; ) {
            let span = 1;
            if (normHeaders[hIdx]) {
              while (hIdx + span < normHeaders.length && !normHeaders[hIdx + span]) {
                span++;
              }
            }
            headerCells.push({ text: normHeaders[hIdx], span });
            hIdx += span;
          }
          const isNumericCell = (s: string) =>
            /^[+-]?\d[\d.,\s]*?(?:%|đ|đồng|vnđ|usd|triệu|tỷ)?$/i.test(s.trim());
          const firstColIsIndex = /^(?:STT|TT|SỐ\s*TT|KÝ\s*HIỆU\s*MẪU)$/i.test(normHeaders[0] || '');

          return (
            <div key={bIdx} role="region" aria-label="Bảng văn bản" tabIndex={0} className="my-3 max-w-full overflow-x-auto rounded-lg border border-slate-300/80 dark:border-slate-700/80">
              {hasOverflowRow && <ReaderNotice>
                <strong>Nội dung đang được kiểm định.</strong> Số ô trong hàng vượt quá số cột tiêu đề — cấu trúc bảng đang được NLaws rà soát lại.
                {isStaff && <>{' '}<SourceLink url={source}>Đối chiếu nguồn (Staff) ↗</SourceLink></>}
              </ReaderNotice>}
              <table className={`w-full ${colCount >= 6 ? 'min-w-[680px]' : colCount === 5 ? 'min-w-[560px]' : colCount === 4 ? 'min-w-[440px]' : ''} border-collapse text-[12.5px] leading-snug break-normal`}>
                <thead>
                  <tr className="bg-slate-100/95 dark:bg-slate-800/85">
                    {headerCells.map((hc, hIdx) => {
                      const isSttCol = hIdx === 0 && /^(?:STT|TT|SỐ\s*TT)$/i.test(hc.text);
                      return (
                        <th
                          scope="col"
                          key={hIdx}
                          colSpan={hc.span > 1 ? hc.span : undefined}
                          className={`border border-slate-600/80 dark:border-slate-600 px-2.5 py-2 text-center font-bold text-slate-950 dark:text-slate-100 align-middle break-normal ${
                            isSttCol ? 'w-12 whitespace-nowrap' : colCount >= 5 ? 'min-w-[96px]' : ''
                          }`}
                        >
                          {hc.text}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {blk.rows.map((rawRow, rIdx) => {
                    const r = Array.from({ length: colCount }, (_, i) => (rawRow[i] || '').trim());
                    const isGroupBanner =
                      colCount >= 2 &&
                      Boolean(r[0]) &&
                      r.slice(1).every((c) => !c) &&
                      !/^\d{1,3}$/.test(r[0]);
                    if (isGroupBanner) {
                      return (
                        <tr key={rIdx} className="bg-slate-100/70 dark:bg-slate-800/50">
                          <td
                            colSpan={colCount}
                            className="border border-slate-600/80 dark:border-slate-600 px-2.5 py-1.5 font-bold text-slate-950 dark:text-slate-100 text-left"
                          >
                            {r[0]}
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={rIdx} className="odd:bg-white even:bg-slate-50/50 dark:odd:bg-transparent dark:even:bg-slate-900/30">
                        {r.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`border border-slate-600/70 dark:border-slate-600 px-2.5 py-1.5 align-top text-slate-900 dark:text-slate-200 ${
                              cIdx === 0 && firstColIsIndex
                                ? 'text-center whitespace-nowrap font-semibold'
                                : isNumericCell(cell) && cIdx > 0
                                  ? 'text-right tabular-nums whitespace-nowrap'
                                  : 'text-left'
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }

        if (blk.type === 'form-header-2col') {
          return (
            <div
              key={bIdx}
              className="my-3 grid grid-cols-12 gap-2 sm:gap-4 text-center items-start py-2 border-b border-dashed border-slate-300/80 dark:border-slate-700"
            >
              <div className="col-span-5 space-y-0.5 text-[11px] sm:text-[12.5px] leading-snug">
                {blk.leftLines.map((ln, lIdx) => (
                  <div key={lIdx} className={lIdx === 0 ? 'font-bold uppercase' : ''}>
                    {renderTextWithDotLeaders(ln, 'text-center', `fl-${lIdx}`)}
                  </div>
                ))}
              </div>
              <div className="col-span-7 space-y-0.5 text-[11px] sm:text-[12.5px] leading-snug">
                {blk.rightLines.map((ln, rIdx) => (
                  <div
                    key={rIdx}
                    className={rIdx === 0 ? 'font-bold uppercase' : 'font-semibold'}
                  >
                    {ln}
                  </div>
                ))}
                <div className="w-20 sm:w-32 h-[1px] bg-slate-700 dark:bg-slate-400 mx-auto my-0.5" />
                {blk.dateLine && (
                  <div className="italic pt-0.5">
                    {renderTextWithDotLeaders(blk.dateLine, 'text-center italic', 'fd')}
                  </div>
                )}
              </div>
            </div>
          );
        }

        if (blk.type === 'form-footer-2col') {
          const hasLeft = blk.leftLines.length > 0;
          return (
            <div
              key={bIdx}
              className={`my-5 pt-3 ${hasLeft ? 'border-t border-slate-200/80 dark:border-slate-800' : ''} grid grid-cols-12 gap-3 sm:gap-6 items-start`}
            >
              <div className="col-span-5 sm:col-span-6 space-y-0.5 text-[11px] sm:text-[12px] leading-snug text-slate-700 dark:text-slate-300">
                {blk.leftLines.map((ln, lIdx) => (
                  <div key={lIdx} className={lIdx === 0 ? 'font-bold italic text-slate-900 dark:text-slate-100' : ''}>
                    {ln}
                  </div>
                ))}
              </div>
              <div className="col-span-7 sm:col-span-6 text-center space-y-1 text-[12px] sm:text-[13px] leading-snug">
                {blk.rightLines.map((ln, rIdx) => {
                  const isNote = /^\(/.test(ln);
                  const letters = ln.replace(/[^\p{L}]/gu, '');
                  const isAllCaps = letters.length >= 3 && letters === letters.toLocaleUpperCase('vi-VN');
                  const isLastSignerName = rIdx === blk.rightLines.length - 1 && !isAllCaps && !isNote && rIdx > 0;
                  return (
                    <div
                      key={rIdx}
                      className={
                        isNote
                          ? 'italic text-slate-500 dark:text-slate-400 text-[11px] sm:text-[12px]'
                          : isLastSignerName
                            ? 'font-bold pt-4 text-slate-950 dark:text-white'
                            : isAllCaps
                              ? 'font-bold uppercase tracking-wide text-slate-950 dark:text-slate-100'
                              : 'font-semibold pt-1.5 text-slate-900 dark:text-slate-100'
                      }
                    >
                      {ln}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }

        if (blk.type === 'form-notes') {
          return (
            <div
              key={bIdx}
              className="my-3 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/40 px-3 py-2 text-[12px] sm:text-[12.5px] leading-relaxed text-slate-700 dark:text-slate-300 space-y-1"
            >
              <div className="font-bold italic text-slate-900 dark:text-slate-100">{blk.title}</div>
              <div className="space-y-1 pl-1">
                {blk.notes.map((n, nIdx) => (
                  <p key={nIdx}>{n}</p>
                ))}
              </div>
            </div>
          );
        }

        const expandedLines = healBrokenProseLineWraps(
          blk.lines.flatMap((rawLn) => {
            const t = rawLn.trim();
            const mRom = t.match(/^([IVXLCDM]{1,4}\.\s+[^.;:]{3,70}?)\s+([IVXLCDM]{1,4}\.\s+\p{Lu}.*)$/u);
            if (mRom) return [mRom[1].trim(), mRom[2].trim()];
            return [rawLn];
          })
        );
        return (
          <div key={bIdx} className="space-y-1.5">
            {expandedLines.map((ln, lIdx) => {
              const trimmed = ln.trim();
              if (isMathLine(trimmed) && !mathNeedsReview(trimmed)) return <MathDisplay key={lIdx} line={trimmed}/>;
              if (/^[A-ZĐ]\.\s+[\p{Lu}0-9]/u.test(trimmed) && !/\p{Ll}/u.test(trimmed) && trimmed.length <= 160) {
                return (
                  <div key={lIdx} className="pt-2.5 text-left font-bold uppercase text-[14px] sm:text-[15px] text-slate-950 dark:text-white">
                    {trimmed}
                  </div>
                );
              }
              if (/^(?:CHƯƠNG|Chương)\s+[IVXLCDM\d]+$/i.test(trimmed)) {
                return (
                  <div key={lIdx} className="pt-3 text-center font-bold text-[14px] sm:text-[15px] text-slate-900 dark:text-slate-100">
                    {trimmed}
                  </div>
                );
              }
              const prevTrim = lIdx > 0 ? expandedLines[lIdx - 1].trim() : '';
              if (
                /^(?:CHƯƠNG|Chương)\s+[IVXLCDM\d]+$/i.test(prevTrim) &&
                trimmed.length <= 120 &&
                /\p{Lu}/u.test(trimmed) &&
                !/\p{Ll}/u.test(trimmed)
              ) {
                return (
                  <div key={lIdx} className="pb-1 text-center font-bold uppercase text-[14px] sm:text-[15px] text-slate-900 dark:text-slate-100">
                    {trimmed}
                  </div>
                );
              }
              if (bIdx === 0 && lIdx === 0 && leadingPrefix) {
                const alreadyPrefixed = trimmed.startsWith(leadingPrefix);
                if (!alreadyPrefixed) {
                  return (
                    <p key={lIdx} className={paragraphClass}>
                      <span className={leadingPrefixClass}>{leadingPrefix} </span>
                      {ln}
                    </p>
                  );
                }
              }
              const isVbhnFootnote = /^\[\d{1,3}\]\s+/.test(trimmed);
              if (isVbhnFootnote) {
                const isFirstFootnote = trimmed.startsWith('[1]');
                return (
                  <p
                    key={lIdx}
                    className={`${isFirstFootnote ? 'mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800' : 'mt-1.5'} text-[12.5px] sm:text-[13px] leading-[1.6] text-slate-600 dark:text-slate-400 text-left sm:text-justify`}
                  >
                    {trimmed}
                  </p>
                );
              }
              return renderTextWithDotLeaders(ln, paragraphClass, lIdx);
            })}
          </div>
        );
      })}
    </div>
  );
}

function collectCollapsibleIds(nodes: LegalProvision[], levels?: Set<string>): string[] {
  const ids: string[] = [];
  for (const n of nodes || []) {
    const hasBody =
      (n.children && n.children.length > 0) ||
      Boolean(n.content && n.content !== n.heading && n.content !== n.code);
    if (hasBody && (!levels || levels.has(n.level))) {
      ids.push(n.id);
    }
    if (n.children && n.children.length > 0) {
      ids.push(...collectCollapsibleIds(n.children, levels));
    }
  }
  return ids;
}

function countArticles(nodes: LegalProvision[]): number {
  let count = 0;
  for (const n of nodes || []) {
    if (n.level === 'ARTICLE') count += 1;
    if (n.children && n.children.length > 0) count += countArticles(n.children);
  }
  return count;
}

function filterProvisionTree(nodes: LegalProvision[], normQuery: string): LegalProvision[] {
  if (!normQuery) return nodes;
  const out: LegalProvision[] = [];
  for (const n of nodes || []) {
    const selfText = normalizeVi(`${n.code || ''} ${n.heading || ''} ${n.content || ''}`);
    const selfMatch = selfText.includes(normQuery);
    const filteredChildren = n.children ? filterProvisionTree(n.children, normQuery) : [];
    if (selfMatch) {
      out.push(n);
    } else if (filteredChildren.length > 0) {
      out.push({ ...n, children: filteredChildren });
    }
  }
  return out;
}

function formatViDateFormal(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-');
  return `ngày ${Number(d)} tháng ${Number(m)} năm ${y}`;
}

const HIGHLIGHT_BORDER_MAP: Record<ProvisionHighlightColor, string> = {
  amber: 'border-amber-400 bg-amber-50/40 dark:border-amber-600 dark:bg-amber-950/20',
  blue: 'border-blue-400 bg-blue-50/40 dark:border-blue-600 dark:bg-blue-950/20',
  rose: 'border-rose-400 bg-rose-50/40 dark:border-rose-600 dark:bg-rose-950/20'
};

function CollapsibleTreeNodes({
  nodes,
  collapsedSet,
  onToggle,
  depth = 0,
  notesByProvId,
  copiedProvId,
  onCopyCitation,
  onOpenNote
}: {
  nodes: LegalProvision[];
  collapsedSet: Set<string>;
  onToggle: (id: string) => void;
  depth?: number;
  notesByProvId?: Map<string, ProvisionPersonalNote>;
  copiedProvId?: string | null;
  onCopyCitation?: (node: LegalProvision) => void;
  onOpenNote?: (node: LegalProvision) => void;
}) {
  const edition = useContext(Edition);
  const equations = useContext(Equations);
  return (
    <div className={depth > 0 ? 'pl-3 sm:pl-4 border-l-2 border-slate-200/70 dark:border-slate-700/80 space-y-2 mt-2' : 'space-y-2.5'}>
      {nodes.map((node) => {
        const isCollapsed = collapsedSet.has(node.id);
        if (isAttachment(node)) return (
          <section id={`prov-${node.id}`} key={node.id} className="min-w-0 scroll-mt-24 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <button type="button" aria-expanded={!isCollapsed} onClick={()=>onToggle(node.id)}
              className="min-h-11 w-full text-left font-bold">{isCollapsed?'▸ ':'▾ '}{node.code}{node.heading && node.heading!==node.code && /^Mẫu/iu.test(node.code)?'. '+node.heading:''}</button>
            {!isCollapsed && <><AttachmentContent node={node} tree/>
              {!!node.children?.length && <CollapsibleTreeNodes nodes={node.children} collapsedSet={collapsedSet} onToggle={onToggle}
                depth={depth+1} notesByProvId={notesByProvId} copiedProvId={copiedProvId} onCopyCitation={onCopyCitation} onOpenNote={onOpenNote}/>}
            </>}
          </section>
        );
        const childCount = node.children?.length || 0;
        const codeNfc = nfc(node.code);
        const headingNfc = nfc(node.heading);
        const isPreamble =
          /^Phần\s+mở\s+đầu$/i.test(codeNfc.trim()) ||
          /^Căn\s+cứ\s+ban\s+hành$/i.test(headingNfc.trim());
        if (isPreamble) {
          const preambleLines = extractWordPreambleLines(node.content || '').filter(
            (ln) => ln.replace(/[^\p{L}\p{N}]/gu, '').length >= 8
          );
          if (preambleLines.length === 0) return null;
          return (
            <div
              key={node.id}
              id={`prov-${node.id}`}
              style={{ scrollMarginTop: '5.5rem' }}
              className="rounded-xl border border-slate-200/70 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-900/40 px-4 py-3 space-y-1"
            >
              {preambleLines.map((ln, i) => {
                const isDecisionHeading = /^(?:QUYẾT\s+ĐỊNH|NGHỊ\s+QUYẾT)\s*:$/i.test(ln.trim());
                return (
                  <p
                    key={i}
                    className={
                      isDecisionHeading
                        ? 'text-[13.5px] font-bold uppercase text-center tracking-wide text-slate-900 dark:text-slate-100 pt-1.5 pb-0.5'
                        : 'text-[13px] italic text-slate-700 dark:text-slate-300 leading-relaxed'
                    }
                  >
                    {ln}
                  </p>
                );
              })}
            </div>
          );
        }

        const healed = healLegalNodeHeadingAndBody(node.level, node.code, node.heading, node.content);
        const cleanContent =
          healed.body && healed.body !== healed.heading && healed.body !== codeNfc
            ? formatLegalReadableText(healed.body)
            : '';
        const canToggle = childCount > 0 || Boolean(cleanContent);
        const normalizedTreeHeader = dedupeStructuralCodeAndHeading(node.level, codeNfc, healed.heading);
        const headingText =
          normalizedTreeHeader.heading && normalizedTreeHeader.heading !== normalizedTreeHeader.code
            ? `${normalizedTreeHeader.code}${node.level === 'PART' || node.level === 'CHAPTER' ? ' — ' : '. '}${normalizedTreeHeader.heading}`
            : normalizedTreeHeader.code;

        if (
          node.level === 'PART' &&
          (/^Phần\s+kết\s+thúc$/i.test(nfc(node.code).trim()) || /^Nơi\s+nhận\s*&\s*Chữ\s+ký/i.test(nfc(node.heading).trim()))
        ) {
          return (
            <div key={node.id} className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-900/40 px-4 pb-4">
              {edition && attachmentSource(edition,node.code) ? <AttachmentContent node={node} tree/> : <FormalClosingFooterBlock rawContent={node.content || cleanContent} />}
            </div>
          );
        }

        if (node.level === 'PART' || node.level === 'CHAPTER') {
          return (
            <div key={node.id} id={`prov-${node.id}`} style={{ scrollMarginTop: '5.5rem' }} className="nlaws-cv-chapter rounded-lg border border-slate-200/70 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-900/40 overflow-hidden transition-shadow">
              <button
                type="button"
                onClick={() => canToggle && onToggle(node.id)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition"
                aria-expanded={!isCollapsed}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-slate-500 text-xs shrink-0 w-4 text-center">
                    {isCollapsed ? '▸' : '▾'}
                  </span>
                  <h3 className="font-extrabold text-navy-950 dark:text-slate-100 uppercase tracking-wide text-xs sm:text-sm leading-snug">
                    {headingText}
                  </h3>
                </div>
                {childCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                    {childCount} mục
                  </span>
                )}
              </button>
              {!isCollapsed && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-2 bg-white dark:bg-[#0f172a]">
                  {cleanContent && (
                    cleanContent.includes('| --- |') ||
                    cleanContent.includes('|---|') ||
                    cleanContent.includes('\t') ||
                    /(?:^|\n)\s*(?:STT|TT|SỐ\s*TT)\s*\n/i.test(cleanContent) ? (
                      <WordRichContent
                        text={cleanContent}
                        paragraphClass="text-[13.5px] text-slate-700 dark:text-slate-300 leading-relaxed"
                      />
                    ) : (
                      <p className="text-[13.5px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {cleanContent}
                      </p>
                    )
                  )}
                  {childCount > 0 && (
                    <CollapsibleTreeNodes
                      nodes={node.children!}
                      collapsedSet={collapsedSet}
                      onToggle={onToggle}
                      depth={depth + 1}
                      notesByProvId={notesByProvId}
                      copiedProvId={copiedProvId}
                      onCopyCitation={onCopyCitation}
                      onOpenNote={onOpenNote}
                    />
                  )}
                </div>
              )}
            </div>
          );
        }

        if (node.level === 'SECTION') {
          return (
            <div key={node.id} id={`prov-${node.id}`} style={{ scrollMarginTop: '5.5rem' }} className="space-y-1.5 transition-shadow">
              <button
                type="button"
                onClick={() => canToggle && onToggle(node.id)}
                className="w-full flex items-center gap-2 py-1 text-left group"
                aria-expanded={!isCollapsed}
              >
                <span className="text-slate-400 group-hover:text-navy-700 text-xs w-4 text-center shrink-0">
                  {isCollapsed ? '▸' : '▾'}
                </span>
                <h4 className="font-bold text-navy-800 dark:text-blue-300 italic text-[13.5px]">
                  {headingText}
                </h4>
                {isCollapsed && childCount > 0 && (
                  <span className="text-[10px] font-semibold text-slate-500">({childCount} điều)</span>
                )}
              </button>
              {!isCollapsed && cleanContent && (
                <WordRichContent text={cleanContent} paragraphClass="text-[13.5px] leading-relaxed" />
              )}
              {!isCollapsed && childCount > 0 && (
                <CollapsibleTreeNodes
                  nodes={node.children!}
                  collapsedSet={collapsedSet}
                  onToggle={onToggle}
                  depth={depth + 1}
                  notesByProvId={notesByProvId}
                  copiedProvId={copiedProvId}
                  onCopyCitation={onCopyCitation}
                  onOpenNote={onOpenNote}
                />
              )}
            </div>
          );
        }

        if (node.level === 'ARTICLE') {
          const savedNote = notesByProvId?.get(node.id);
          const highlightCls = savedNote
            ? HIGHLIGHT_BORDER_MAP[savedNote.color]
            : 'border-slate-200/70 dark:border-slate-700/80 bg-white dark:bg-[#0f172a]';
          return (
            <div
              key={node.id}
              id={`prov-${node.id}`}
              style={{ scrollMarginTop: '5.5rem' }}
              className={`nlaws-cv-item rounded-xl border transition hover:border-slate-300 dark:hover:border-slate-600 ${highlightCls}`}
            >
              <button
                type="button"
                onClick={() => canToggle && onToggle(node.id)}
                className="w-full px-3.5 py-2.5 flex items-start justify-between gap-2 text-left"
                aria-expanded={!isCollapsed}
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span className="text-slate-400 text-xs mt-0.5 w-4 text-center shrink-0">
                    {canToggle ? (isCollapsed ? '▸' : '▾') : '•'}
                  </span>
                  <span className="font-extrabold text-navy-900 dark:text-slate-100 text-[13.5px] leading-snug">
                    {headingText}
                  </span>
                </div>
                {isCollapsed && (
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                    {childCount > 0 ? `${childCount} khoản` : 'Thu gọn'}
                  </span>
                )}
              </button>
              <RepealNote node={node}/>
              {!isCollapsed && (
                <div className="px-3.5 pb-3.5 pt-0.5 pl-9 space-y-2">
                  {needsLayout(cleanContent) ? <WordRichContent text={cleanContent}/> : cleanContent && (
                    <p className="text-[13.5px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {cleanContent}
                    </p>
                  )}
                  {childCount > 0 && (
                    <CollapsibleTreeNodes
                      nodes={node.children!}
                      collapsedSet={collapsedSet}
                      onToggle={onToggle}
                      depth={depth + 1}
                      notesByProvId={notesByProvId}
                      copiedProvId={copiedProvId}
                      onCopyCitation={onCopyCitation}
                      onOpenNote={onOpenNote}
                    />
                  )}
                  {savedNote && savedNote.note && (
                    <div className="mt-2 rounded-lg border border-amber-200/80 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-2.5 py-1.5 text-[11.5px] text-slate-800 dark:text-slate-200">
                      <span className="font-bold text-amber-800 dark:text-amber-300">Ghi chú của bạn: </span>
                      {savedNote.note}
                    </div>
                  )}
                  <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                    {onCopyCitation && (
                      <button
                        type="button"
                        onClick={() => onCopyCitation(node)}
                        className="px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-blue-50 text-[10.5px] font-bold text-slate-600 dark:text-slate-300"
                      >
                        {copiedProvId === node.id ? 'Đã chép trích dẫn ✓' : 'Trích dẫn chuẩn'}
                      </button>
                    )}
                    {onOpenNote && (
                      <button
                        type="button"
                        onClick={() => onOpenNote(node)}
                        className={`px-2 py-0.5 rounded-lg border text-[10.5px] font-bold ${
                          savedNote
                            ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-amber-50 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {savedNote ? 'Sửa ghi chú ✎' : '+ Ghi chú / Đánh dấu'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        }

        const equationPoint = equations.get(node.id);
        if (equationPoint) return (
          <div key={node.id} id={`prov-${node.id}`} className="scroll-mt-24 text-[13.5px]">
            <FormulaPoint point={equationPoint} label={node.code + '.'} />
          </div>
        );
        // CLAUSE / POINT
        const rawClause = cleanContent || node.content || '';
        const hasTbl = needsLayout(rawClause) ||
          rawClause.includes('| --- |') ||
          rawClause.includes('|---|') ||
          rawClause.includes('\t') ||
          /(?:^|\n)\s*(?:STT|TT|SỐ\s*TT)\s*\n/i.test(rawClause);
        const clauseCollapsible = childCount > 0;
        return (
          <div id={`prov-${node.id}`} key={node.id} className="scroll-mt-24 text-[13.5px] leading-relaxed">
            {clauseCollapsible ? (
              <div>
                <button
                  type="button"
                  onClick={() => onToggle(node.id)}
                  className="w-full flex items-start gap-1.5 text-left group py-0.5"
                  aria-expanded={!isCollapsed}
                >
                  <span className="text-slate-400 group-hover:text-navy-700 text-[11px] mt-1 w-3.5 shrink-0">
                    {isCollapsed ? '▸' : '▾'}
                  </span>
                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{node.code}. </span>
                    {!hasTbl && rawClause}
                    {isCollapsed && (
                      <span className="ml-1.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                        (+{childCount} điểm)
                      </span>
                    )}
                  </p>
                </button>
                {!isCollapsed && hasTbl && (
                  <WordRichContent text={rawClause} paragraphClass="text-slate-700 dark:text-slate-300 leading-relaxed" />
                )}
                {!isCollapsed && (
                  <CollapsibleTreeNodes
                    nodes={node.children!}
                    collapsedSet={collapsedSet}
                    onToggle={onToggle}
                    depth={depth + 1}
                  />
                )}
              </div>
            ) : (
              (() => {
                if (hasTbl) {
                  return (
                    <WordRichContent
                      text={rawClause}
                      leadingPrefix={`${node.code}.`}
                      leadingPrefixClass="font-bold text-slate-900 dark:text-slate-100"
                      paragraphClass="text-slate-700 dark:text-slate-300 leading-relaxed"
                    />
                  );
                }
                return (
                  <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">
                    <span className="font-bold text-slate-900 dark:text-slate-100">{node.code}. </span>
                    {rawClause}
                  </p>
                );
              })()
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Tự động chữa lành tiêu đề Chương / Mục / Điều bị ngắt dòng cứng từ nguồn PDF/VBPL cũ
 * (VD: "Điều 8. Hoạt" + "động bảo vệ..." hoặc CHƯƠNG bị lặp tiêu đề trong content).
 */
function splitTrailingClosingFooter(rawText: string): { body: string; footer: string } {
  const text = String(rawText || '');
  if (!text) return { body: '', footer: '' };
  const patterns = [
    /(?:^|\n)\s*(?:[*_]+\s*)?(?:Luật|Bộ\s+luật|Pháp\s+lệnh|Nghị\s+quyết|Hiến\s+pháp|Văn\s+bản)\s+này\s+(?:đã\s+)?được\s+.{3,220}thông\s+qua[\s\S]*$/i,
    /(?:^|\n)\s*(?:\|\s*)?(?:[*_]+\s*)?Nơi\s+nhận\s*:[\s\S]*$/i,
    /(?:^|\n)\s*(?:\|\s*)?(?:KT\.|TM\.|TL\.|TUQ\.|Q\.)\s*[A-ZĐÀ-Ỹ\s.,\-\/]{3,}[\s\S]*$/
  ];
  let earliestIdx = -1;
  for (const re of patterns) {
    const m = text.match(re);
    if (m && typeof m.index === 'number') {
      if (earliestIdx === -1 || m.index < earliestIdx) earliestIdx = m.index;
    }
  }
  if (earliestIdx >= 0) {
    return {
      body: text.slice(0, earliestIdx).trim(),
      footer: text.slice(earliestIdx).trim()
    };
  }
  const inlineNoiNhan = text.match(/^([\s\S]*?(?:\.\/\.|\.))\s+((?:[*_]+\s*)?Nơi\s+nhận\s*:[\s\S]*)$/i);
  if (inlineNoiNhan) {
    return { body: inlineNoiNhan[1].trim(), footer: inlineNoiNhan[2].trim() };
  }
  return { body: text.trim(), footer: '' };
}

function stripTrailingClosingFooter(rawText: string): string {
  return splitTrailingClosingFooter(rawText).body;
}

function collectLegacyClosingFooter(nodes: LegalProvision[]): string {
  const hasExplicitFooter = (arr: LegalProvision[]): boolean =>
    arr.some(
      (n) =>
        /^Phần\s+kết\s+thúc$/i.test(nfc(n.code).trim()) ||
        (n.children && n.children.length > 0 && hasExplicitFooter(n.children))
    );
  if (hasExplicitFooter(nodes)) return '';
  let found = '';
  const walk = (arr: LegalProvision[]) => {
    for (const n of arr || []) {
      if (isAttachment(n)) continue;
      if (n.content) {
        const { footer } = splitTrailingClosingFooter(nfc(n.content));
        if (footer) found = footer;
      }
      if (n.children && n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  return found;
}

function dedupeStructuralCodeAndHeading(
  level: LegalProvision['level'],
  codeNfc: string,
  headingNfc: string
): { code: string; heading: string } {
  const code = codeNfc.replace(/\s+/g, ' ').trim();
  let heading = headingNfc.replace(/\s+/g, ' ').trim();
  if (!heading) return { code, heading: '' };

  const codeLower = code.toLowerCase();
  const headingLower = heading.toLowerCase();
  if (codeLower === headingLower) return { code, heading: '' };

  if (level === 'PART' || level === 'CHAPTER' || level === 'SECTION') {
    // Trường hợp code đã chứa sẵn heading ở cuối: "PHẦN THỨ SÁU ĐIỀU KHOẢN THI HÀNH" + heading "ĐIỀU KHOẢN THI HÀNH"
    if (codeLower.endsWith(headingLower)) {
      const prefix = code
        .slice(0, code.length - heading.length)
        .replace(/[\s.:\-–—]+$/, '')
        .trim();
      if (
        prefix &&
        /^(?:PHẦN\s+(?:THỨ\s+)?(?:[IVXLCDM]+|\d+|NHẤT|HAI|BA|TƯ|BỐN|NĂM|SÁU|BẢY|TÁM|CHÍN|MƯỜI)|CHƯƠNG\s+(?:[IVXLCDM]+|\d+)|MỤC\s+(?:[IVXLCDM]+|\d+)|PHỤ\s+LỤC(?:\s+(?:SỐ\s+)?(?:[IVXLCDM]+|\d+))?)$/i.test(
          prefix
        )
      ) {
        return { code: prefix, heading };
      }
      return { code, heading: '' };
    }
    // Trường hợp heading lặp lại code ở đầu: code "PHẦN THỨ SÁU" + heading "PHẦN THỨ SÁU ĐIỀU KHOẢN THI HÀNH"
    if (headingLower.startsWith(codeLower)) {
      heading = heading
        .slice(code.length)
        .replace(/^[\s.:\-–—]+/, '')
        .trim();
      return { code, heading };
    }
  }
  return { code, heading };
}

function healLegalNodeHeadingAndBody(
  level: LegalProvision['level'],
  codeNfc: string,
  headingNfc?: string | null,
  rawContent?: string | null
): { heading: string; body: string } {
  let heading = (headingNfc || '').trim();
  let body = (rawContent || '').trim();
  if (
    (level === 'ARTICLE' || level === 'SECTION' || level === 'CHAPTER') &&
    heading &&
    /^(?:theo\s+(?:quy\s+định\s+tại\s+)?(?:điểm|khoản|điều)\b|quy\s+định\s+tại\s+(?:điểm|khoản|điều)\b|mục\s+\d+(?:\.\d+)+\s+này\b|chương\s+[IVXLCDM\d]+\s+này\b|căn\s+cứ\s+(?:hiến\s+pháp|luật|bộ\s+luật|nghị\s+định|thông\s+tư)\b)/iu.test(heading)
  ) {
    if (!body || body === codeNfc) {
      body = heading;
    } else if (!body.startsWith(heading)) {
      body = `${heading}\n${body}`;
    }
    heading = '';
  }
  if(level==='SECTION' && /^Mẫu\s+\d/iu.test(codeNfc))return {heading,body:body===heading?'':body};

  if (!body || body === heading || body === codeNfc) {
    if ((level === 'PART' || level === 'CHAPTER' || level === 'SECTION') && heading) {
      const m = heading.match(/^(.{2,140}?)\s+((?:Điều|ĐIỀU)\s+\d+[a-z]?(?:\[\d+\])?\s*[.:\-–—][\s\S]+)$/);
      if (m && !/(?:tại|theo|của|trong|về|với|và|hoặc|quy\s+định|sửa\s+đổi|bổ\s+sung|bãi\s+bỏ|khoản\s+\d+|điểm\s+[a-zđ]|["“])\s*$/i.test(m[1].trim())) {
        return { heading: m[1].trim(), body: m[2].trim() };
      }
    }
    return { heading, body: '' };
  }

  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return { heading, body: '' };

  const isAllCaps = (s: string) =>
    s.length >= 2 &&
    s.length <= 220 &&
    /\p{Lu}/u.test(s) &&
    !/\p{Ll}/u.test(s) &&
    !/^(?:Điều|ĐIỀU)\s+\d+[a-z]?\s*[.:\-–—]/i.test(s) &&
    !/^(?:MỤC|Mục|PHẦN|Phần|CHƯƠNG|Chương|PHỤ\s+LỤC)\s+(?:\d+|[IVXLCDM]+)/i.test(s) &&
    // vN3.0: Tuyệt đối không nuốt mục chữ cái IN HOA (VD: "A. QUY TRÌNH NỘI BỘ SỐ 02:"), mục La Mã, số hiệu bảng (VD: "4496/QĐ-"), hay tiêu đề cột bảng ("STT", "|")
    !/^[A-ZĐ]\.\s+/u.test(s) &&
    !/^[IVXLCDM]{1,4}\.\s+/u.test(s) &&
    !/^\d+[.)]\s+/.test(s) &&
    !/\d{1,5}\/[A-ZĐÀ-Ỹ0-9\-]+/u.test(s) &&
    !/^(?:STT|TT|SỐ\s+TT|MÃ\s+SỐ|GHI\s+CHÚ)\b/u.test(s) &&
    !s.includes('|');

  const splitGluedArticleFromHeading = (rawHead: string): { cleanHead: string; detachedArticle: string } => {
    const m = rawHead.match(/^(.{2,140}?)\s+((?:Điều|ĐIỀU)\s+\d+[a-z]?(?:\[\d+\])?\s*[.:\-–—][\s\S]+)$/);
    if (!m) return { cleanHead: rawHead, detachedArticle: '' };
    const before = m[1].trim();
    if (/(?:tại|theo|của|trong|về|với|và|hoặc|quy\s+định|sửa\s+đổi|bổ\s+sung|bãi\s+bỏ|khoản\s+\d+|điểm\s+[a-zđ]|["“])\s*$/i.test(before)) {
      return { cleanHead: rawHead, detachedArticle: '' };
    }
    return { cleanHead: before, detachedArticle: m[2].trim() };
  };

  if (level === 'PART' || level === 'CHAPTER' || level === 'SECTION') {
    const isAppendix = /^Phụ\s+lục\b/i.test(codeNfc.trim());
    let detachedFromHeading = '';
    if (!isAppendix && heading) {
      const split = splitGluedArticleFromHeading(heading);
      heading = split.cleanHead;
      detachedFromHeading = split.detachedArticle;

      // vN3.0: Tách mục chữ cái IN HOA bị dính vào cuối tiêu đề PHẦN/CHƯƠNG (VD: "NỘI DUNG QUY TRÌNH NỘI BỘ GIẢI QUYẾT TTHC A. QUY TRÌNH NỘI BỘ SỐ")
      const subLetterMatch = heading.match(/^(.{4,140}?)\s+([A-ZĐ]\.\s+[\p{Lu}0-9][^\n]{2,})$/u);
      if (subLetterMatch) {
        heading = subLetterMatch[1].trim();
        let subHeading = subLetterMatch[2].trim();
        // Nếu dòng đầu thân bài chỉ là phần số bị cắt rời (VD: "02:") -> nối lại thành "A. QUY TRÌNH NỘI BỘ SỐ 02:"
        if (lines.length > 0 && /^\d{1,3}\s*:?$/.test(lines[0])) {
          subHeading = `${subHeading} ${lines[0]}`.replace(/\s+/g, ' ').trim();
          lines.shift();
        }
        detachedFromHeading = detachedFromHeading ? `${subHeading}\n${detachedFromHeading}` : subHeading;
      }

      // vN3.0: Tách mảnh số hiệu văn bản từ bảng bị dính vào cuối tiêu đề PHẦN (VD: "DANH MỤC QUY TRÌNH NỘI BỘ 4496/QĐ- 4496/QĐ-")
      const tableDocBleed = heading.match(/^(.{4,120}?)\s+(\d{1,5}\/[A-ZĐÀ-Ỹ0-9\-]+(?:\s+\d{1,5}\/[A-ZĐÀ-Ỹ0-9\-]+)*)$/u);
      if (tableDocBleed) {
        heading = tableDocBleed[1].trim();
        const uniqueToken = tableDocBleed[2].split(/\s+/)[0];
        if (uniqueToken && (lines.length === 0 || !lines[0].includes(uniqueToken))) {
          detachedFromHeading = detachedFromHeading ? `${uniqueToken}\n${detachedFromHeading}` : uniqueToken;
        }
      }
    }
    let idx = 0;
    // Bỏ dòng đầu nếu trùng lặp với heading hiện có
    if (heading && lines[idx] && lines[idx].toLowerCase() === heading.toLowerCase()) {
      idx += 1;
    }
    // Gộp các dòng VIẾT HOA nối tiếp vào heading (trừ bảng/phụ lục và tuyệt đối không nuốt "ĐIỀU X." hay mục "A. ...")
    while (idx < lines.length && !isAppendix && isAllCaps(lines[idx])) {
      const nextLn = lines[idx];
      const splitNext = splitGluedArticleFromHeading(nextLn);
      if (splitNext.detachedArticle) {
        if (!heading) heading = splitNext.cleanHead;
        else if (!heading.toLowerCase().includes(splitNext.cleanHead.toLowerCase())) {
          heading = `${heading} ${splitNext.cleanHead}`.replace(/\s+/g, ' ').trim();
        }
        detachedFromHeading = detachedFromHeading
          ? `${detachedFromHeading}\n${splitNext.detachedArticle}`
          : splitNext.detachedArticle;
        idx += 1;
        break;
      }
      if (!heading) heading = nextLn;
      else if (!heading.toLowerCase().includes(nextLn.toLowerCase())) {
        heading = `${heading} ${nextLn}`.replace(/\s+/g, ' ').trim();
      }
      idx += 1;
    }
    const restBody = lines.slice(idx).join('\n');
    const mergedBody = [detachedFromHeading, restBody].filter(Boolean).join('\n');
    return { heading, body: mergedBody };
  }

  if (level === 'ARTICLE') {
    const ARTICLE_BODY_STARTER_RE =
      /^(?:Thông\s+tư|Nghị\s+định|Luật|Bộ\s+luật|Quyết\s+định|Pháp\s+lệnh|Nghị\s+quyết|Chỉ\s+thị|Văn\s+bản|Quy\s+chế)\s+(?:liên\s+tịch\s+)?này\b|^(?:Phê\s+duyệt|Ban\s+hành\s+kèm\s+theo|Sửa\s+đổi,\s*bổ\s+sung|Bãi\s+bỏ|Chấm\s+dứt|Công\s+bố|Thành\s+lập|Kiện\s+toàn|Giao\s+|Kể\s+từ\s+ngày|Trong\s+quá\s+trình\s+thực\s+hiện|Các\s+cơ\s+quan|Các\s+Bộ\s+trưởng|Bộ\s+trưởng|Thủ\s+trưởng|Chủ\s+tịch|Chánh\s+Văn\s+phòng)\b/i;
    // Bảo vệ Điều không có tiêu đề (VD: "Điều 1. Phê duyệt Chiến lược ... đến năm 2045 ..."): giữ trọn vẹn câu trong thân bài
    if (
      heading &&
      (ARTICLE_BODY_STARTER_RE.test(heading) ||
        (/[.;:!?]$/.test(heading) && heading.length > 55))
    ) {
      const combinedBody =
        body && body.toLowerCase().startsWith(heading.toLowerCase())
          ? body
          : body && !body.startsWith(heading)
            ? `${heading} ${body}`.replace(/\s+/g, ' ').trim()
            : body || heading;
      return { heading: '', body: stripTrailingClosingFooter(combinedBody) };
    }

    let idx = 0;
    const headingClean = heading.replace(/[.:\s]+$/g, '').trim();
    if (headingClean && lines[idx]) {
      const firstLower = lines[idx].toLowerCase();
      const headLower = headingClean.toLowerCase();
      if (firstLower === headLower || firstLower === `${headLower}.`) {
        idx += 1;
      } else if (firstLower.startsWith(headLower) && lines[idx].length > headingClean.length) {
        const afterHead = lines[idx].slice(headingClean.length);
        const endsWithDangling = /\s+(?:do|của|về|và|hoặc|tại|theo|trong|với|cho|để|là|có|được|bị|khi|nếu|mà|thì|nhưng|như|từ|đến|bằng|qua|gồm|nhằm|vì|bởi|nên|tuy|song|năm|tháng|ngày|số|khoản|điều|mục|chương|điểm)$/iu.test(headingClean) || /^\s+\d{4}\b/.test(afterHead);
        const continuesLower = /^\s+\p{Ll}/u.test(afterHead);
        if (endsWithDangling || continuesLower) {
          // v203.65: Tiêu đề bị nuốt đầu câu thân bài (VD: "Sở hữu đất đai Đất đai thuộc sở hữu toàn dân do") -> tách tại ranh giới chữ thường -> Chữ Hoa câu mới
          const PROPER_NOUN_RE = /^(?:Nhà\s+nước|Việt\s+Nam|Chính\s+phủ|Quốc\s+hội|Ủy\s+ban|Bộ\b|Tòa\s+án|Viện\s+kiểm|Ngân\s+hàng|Hội\s+đồng|Luật\b|Hiến\s+pháp|Nghị\s+định|Thông\s+tư|Điều\b|Chương\b|Mục\b|Tổ\s+quốc|Trung\s+ương|Mặt\s+trận|Đảng\b|Cộng\s+hòa)/;
          let splitIdx = -1;
          const boundaryRe = /\p{Ll}\s+(?=\p{Lu})/gu;
          let bm: RegExpExecArray | null;
          while ((bm = boundaryRe.exec(headingClean)) !== null) {
            const candidateIdx = bm.index + bm[0].length;
            const tail = headingClean.slice(candidateIdx);
            if (candidateIdx >= 6 && !PROPER_NOUN_RE.test(tail)) {
              splitIdx = candidateIdx;
              break;
            }
          }
          if (splitIdx > 0) {
            heading = headingClean.slice(0, splitIdx).replace(/[.:\-–—\s]+$/, '').trim();
            lines[idx] = lines[idx].slice(splitIdx).replace(/^[.:\-–—\s]+/, '').trim();
          } else {
            heading = '';
          }
        } else if (/^(?:[.:\-–—]\s*|\s+)(?=[\p{Lu}0-9"“])/u.test(afterHead)) {
          // Chỉ cắt tiêu đề lặp khi phần ngay sau tiêu đề bắt đầu bằng CHỮ HOA/SỐ (VD: "Phạm vi điều chỉnh Luật này...")
          const remainder = afterHead.replace(/^[.:\-–—\s]+/, '').trim();
          if (remainder) {
            lines[idx] = remainder;
          } else {
            idx += 1;
          }
        }
      }
    }
    // Gộp phần nối tiếp tiêu đề Điều bị cắt ngang (bắt đầu bằng chữ thường như "động bảo vệ...", "thích từ ngữ")
    if (
      heading &&
      lines[idx] &&
      lines[idx].length <= 150 &&
      /^\p{Ll}/u.test(lines[idx]) &&
      !/[.;:!?]$/.test(heading) &&
      !/^\d+\.\s+/.test(lines[idx])
    ) {
      heading = `${heading} ${lines[idx]}`.replace(/\s+/g, ' ').trim();
      idx += 1;
    }
    // Nếu Điều chưa có heading và dòng đầu gộp tiêu đề ngắn + Khoản 1 (VD: "Đối tượng áp dụng 1. Tổ chức...") -> tách sạch
    if (!heading && lines[idx]) {
      const inlineClause1 = lines[idx].match(/^([^.;:!?\n]{3,90}?)\s+(1\.\s+[\p{Lu}0-9"“].+)$/u);
      if (inlineClause1) {
        heading = inlineClause1[1].trim();
        lines[idx] = inlineClause1[2].trim();
      }
    }
    return { heading, body: stripTrailingClosingFooter(lines.slice(idx).join('\n')) };
  }

  return { heading, body: stripTrailingClosingFooter(body) };
}

function formatFormalCodeLabel(level: LegalProvision['level'], codeNfc: string): string {
  const c = codeNfc.trim();
  if (level === 'CLAUSE') {
    const m = c.match(/^Khoản\s+(\d+[a-z]?)$/i);
    if (m) return `${m[1]}.`;
    return c.endsWith('.') ? c : `${c}.`;
  }
  if (level === 'POINT') {
    const mDec = c.match(/^Điểm\s+(\d{1,2}\.\d{1,2})$/i);
    if (mDec) return `${mDec[1]}.`;
    const m = c.match(/^Điểm\s+([a-zđ])$/i);
    if (m) return `${m[1]})`;
    return c.endsWith(')') || c.endsWith('.') ? c : `${c})`;
  }
  return c.endsWith('.') ? c : `${c}.`;
}


interface ParsedSignerBlock {
  titles: string[];
  signedMark: string;
  signerName: string;
}

interface ParsedClosingFooter {
  adoptionLines: string[];
  recipientItems: string[];
  signers: ParsedSignerBlock[];
  footnoteLines: string[];
  attachedTitleLines: string[];
}

function splitRecipientLine(raw: string): { recipients: string[]; gluedSigner: string | null } {
  return splitRecipientItemsSafe(raw);
}

function isNoiseSignerTitleFragment(ln: string): boolean {
  const t = ln.trim();
  if (!t) return true;
  if (/^[-–—_=*]{2,}$/.test(t)) return true;
  // Chặn mảnh số hiệu văn bản / dấu ngoặc đóng sót từ chú thích (VD: "09/2026/QH16.”.")
  if (/^\d{1,4}\/\d{4}\/[A-ZĐÀ-Ỹ0-9\-]+/i.test(t)) return true;
  if (/[”"“]/.test(t)) return true;
  return false;
}

function parseSingleSignerCell(cellText: string): ParsedSignerBlock | null {
  const raw = cellText.replace(/^[*_]+|[*_]+$/g, '').trim();
  if (!raw || /^[-–—_]+$/.test(raw)) return null;
  // Tách các dòng hoặc tách cụm chức danh VIẾT HOA với tên người ký viết thường có dấu (VD: "KT. BỘ TRƯỞNG THỨ TRƯỞNG Nguyễn Khánh Ngọc")
  const explicitLines = raw
    .split(/\n+/)
    .map((l) => l.replace(/^[-–—_]{3,}\s+/, '').trim())
    .filter((l) => Boolean(l) && !/^[-–—_]{3,}$/.test(l));
  if (explicitLines.length === 0) return null;
  if (explicitLines.length >= 2) {
    const titles: string[] = [];
    let signedMark = '';
    const nameParts: string[] = [];
    for (const ln of explicitLines) {
      if (isNoiseSignerTitleFragment(ln)) continue;
      if (/^\(?(?:đã|Đã)\s+ký\)?$/i.test(ln)) {
        signedMark = '(Đã ký)';
      } else if (/\p{Lu}/u.test(ln) && !/\p{Ll}/u.test(ln)) {
        titles.push(ln);
      } else {
        nameParts.push(ln);
      }
    }
    if (titles.length === 0 && !signedMark && nameParts.length === 0) return null;
    return { titles, signedMark, signerName: nameParts.join(' ').trim() };
  }
  const single = explicitLines[0] || raw;
  if (isNoiseSignerTitleFragment(single)) return null;
  const signedMatch = single.match(/\((?:đã|Đã)\s+ký\)/i);
  const withoutSigned = single.replace(/\((?:đã|Đã)\s+ký\)/gi, ' ').replace(/\s+/g, ' ').trim();
  // Tách phần chức danh VIẾT HOA ở đầu và họ tên người ký ở cuối (VD: "KT. BỘ TRƯỞNG BỘ CÔNG AN THỨ TRƯỞNG Thượng tướng Lê Quý Vương")
  const mSplit = withoutSigned.match(/^([\p{Lu}0-9.,\-\/&\s]{4,}?)\s+(\p{Lu}\p{Ll}+(?:\s+[\p{L}.]+){1,6})$/u);
  if (mSplit) {
    return {
      titles: [mSplit[1].trim()],
      signedMark: signedMatch ? '(Đã ký)' : '',
      signerName: mSplit[2].trim()
    };
  }
  if (/\p{Lu}/u.test(withoutSigned) && !/\p{Ll}/u.test(withoutSigned)) {
    return { titles: [withoutSigned], signedMark: signedMatch ? '(Đã ký)' : '', signerName: '' };
  }
  return { titles: [], signedMark: signedMatch ? '(Đã ký)' : '', signerName: withoutSigned };
}

function splitInlineFootnoteEntries(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  // Tách các chú thích [2], [3]... bị dính liền trên cùng 1 dòng sau dấu kết câu
  const parts = cleaned
    .split(/(?<=[.;!?”")\]])\s+(?=\[\d{1,3}\]\s+\S)/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [cleaned];
}

function updateSimpleQuoteOpen(line: string, currentlyOpen: boolean): boolean {
  let open = currentlyOpen;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '“') open = true;
    else if (ch === '”') open = false;
    else if (ch === '"') open = !open;
  }
  return open;
}

export function parseClosingFooterContent(rawContent: string): ParsedClosingFooter {
  rawContent = normalizeStoredLayout(rawContent);
  const lines = nfc(rawContent)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const adoptionLines: string[] = [];
  const recipientItems: string[] = [];
  const signers: ParsedSignerBlock[] = [];
  const footnoteLines: string[] = [];
  const attachedTitleLines: string[] = [];
  let pendingSignerLines: string[] = [];
  let inRecipients = false;
  let inFootnotes = false;
  let footnoteQuoteOpen = false;
  let inAttachedTitle = false;

  // Chỉ nhận diện chức vụ người ký sau dấu gạch đầu dòng khi VIẾT IN HOA TOÀN BỘ và KHÔNG chứa dấu ";"
  // (tránh tuyệt đối việc nhầm dòng Nơi nhận như "- Thủ tướng và các Phó Thủ tướng Chính phủ;" hay "- Chủ tịch UBND tỉnh" sang cột chữ ký)
  const isAllCapsSignerAfterDash = (ln: string): boolean => {
    const m = ln.match(/^[-–—•]\s*(.+)$/);
    if (!m) return false;
    const body = m[1].trim();
    if (!body || body.includes(';') || body.length > 75) return false;
    if (/\p{Ll}/u.test(body)) return false;
    return /^(?:(?:KT\.|TM\.|TL\.|TUQ\.|Q\.)\s*\p{Lu}|(?:BỘ\s+TRƯỞNG|THỨ\s+TRƯỞNG|CHỦ\s+TỊCH|PHÓ\s+CHỦ\s+TỊCH|THỦ\s+TƯỚNG|PHÓ\s+THỦ\s+TƯỚNG|TỔNG\s+GIÁM\s+ĐỐC|CỤC\s+TRƯỞNG|CHÁNH\s+ÁN|VIỆN\s+TRƯỞNG|THỐNG\s+ĐỐC|TỔNG\s+THƯ\s+KÝ|TỔNG\s+KIỂM\s+TOÁN|CHỦ\s+NHIỆM|VĂN\s+PHÒNG\s+QUỐC\s+HỘI|XÁC\s+THỰC\s+VĂN\s+BẢN)\b)/u.test(
      body
    );
  };

  // Tách trường hợp tên người ký bị dính ngay sau "Lưu: VT, HC. Trương Thanh Hoài"
  const splitLuuAndGluedSigner = (item: string): { luuPart: string; signerName: string } | null => {
    const m = item.match(/^(Lưu\s*:[^.\n]{1,42}\.)\s+(\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+){1,4})\s*$/u);
    if (!m) return null;
    return { luuPart: m[1].trim(), signerName: m[2].trim() };
  };

  const isLikelyRecipientLine = (ln: string): boolean => {
    if (/^[-–—•]\s*/.test(ln) && !isAllCapsSignerAfterDash(ln)) return true;
    if (/^(?:[-–—•]\s*)?Lưu\s*:/i.test(ln)) return true;
    if (ln.endsWith(';') || /;\s*[-–—•]/.test(ln)) return true;
    return false;
  };
  const ATTACHED_TITLE_START_RE =
    /^(?:QUY\s+CHẾ|QUY\s+ĐỊNH|ĐIỀU\s+LỆ|NỘI\s+QUY|QUY\s+TRÌNH|HƯỚNG\s+DẪN|PHỤ\s+LỤC|BÁO\s+CÁO|BIỂU\s+MẪU|MẪU\s+SỐ|DANH\s+MỤC|DANH\s+SÁCH|BẢNG\s+GIÁ|BẢNG\s+PHÂN\s+CÔNG|BẢNG\s+TỔNG\s+HỢP|THỦ\s+TỤC\s+HÀNH\s+CHÍNH|CHIẾN\s+LƯỢC|CHƯƠNG\s+TRÌNH|ĐỀ\s+ÁN|KẾ\s+HOẠCH|TIÊU\s+CHUẨN|QUY\s+CHUẨN|NGUYÊN\s+TẮC|PHƯƠNG\s+ÁN|KHUNG\s+NĂNG\s+LỰC)(?:\s|$)|^\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+/i;

  const SIGNER_AUTHORITY_LINE_RE =
    /^(?:(?:KT\.|TM\.|TL\.|TUQ\.|Q\.)\s*\p{Lu}|(?:BỘ\s+TRƯỞNG|THỨ\s+TRƯỞNG|CHỦ\s+TỊCH|PHÓ\s+CHỦ\s+TỊCH|THỦ\s+TƯỚNG|PHÓ\s+THỦ\s+TƯỚNG|CHÍNH\s+PHỦ|QUỐC\s+HỘI|ỦY\s+BAN|TỔNG\s+GIÁM\s+ĐỐC|PHÓ\s+TỔNG\s+GIÁM\s+ĐỐC|GIÁM\s+ĐỐC|CỤC\s+TRƯỞNG|VỤ\s+TRƯỞNG|CHÁNH\s+ÁN|VIỆN\s+TRƯỞNG|THỐNG\s+ĐỐC|TỔNG\s+THƯ\s+KÝ|TỔNG\s+KIỂM\s+TOÁN|CHỦ\s+NHIỆM|VĂN\s+PHÒNG\s+QUỐC\s+HỘI|XÁC\s+THỰC\s+VĂN\s+BẢN|BỘ\s+\p{Lu}))/u;

  const isLikelyPersonNameLine = (ln: string): boolean => {
    const t = ln.trim();
    if (!t || t.length < 4 || t.length > 52) return false;
    if (/[0-9();:|]/.test(t)) return false;
    if (!/\p{Ll}/u.test(t) || !/^\p{Lu}/u.test(t)) return false;
    const words = t.split(/\s+/);
    return words.length >= 2 && words.length <= 6;
  };

  const isTrueAttachedTitleLine = (ln: string): boolean => {
    const t = ln.trim();
    if (!t || /[,;:]$/.test(t) || /\bnhư\s+sau\b/i.test(t)) return false;
    if (/^\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+/i.test(t)) return true;
    if (/^(?:PHỤ\s+LỤC|Phụ\s+lục)(?:\s|$)/u.test(t) && t.length <= 160) return true;
    if (ATTACHED_TITLE_START_RE.test(t) && /^\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t)) return true;
    // vN3.0: Dòng IN HOA dài >= 26 ký tự KHÔNG phải chức danh người ký (VD: "THỦ TỤC HÀNH CHÍNH BỊ BÃI BỎ...") -> bắt đầu văn bản/phụ lục kèm theo
    if (t.length >= 26 && /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t) && !SIGNER_AUTHORITY_LINE_RE.test(t)) return true;
    return false;
  };

  const flushPendingSigner = () => {
    if (pendingSignerLines.length === 0) return;
    const parsed = parseSingleSignerCell(pendingSignerLines.join('\n'));
    if (parsed && (parsed.titles.length > 0 || parsed.signerName)) {
      signers.push(parsed);
    }
    pendingSignerLines = [];
  };

  const pushFootnoteLine = (rawLn: string) => {
    for (const part of splitInlineFootnoteEntries(rawLn)) {
      footnoteLines.push(part);
      footnoteQuoteOpen = updateSimpleQuoteOpen(part, footnoteQuoteOpen);
    }
  };

  for (const line of lines) {
    if (!inFootnotes && line.startsWith('|')) inAttachedTitle = true;
    if (inAttachedTitle) {
      attachedTitleLines.push(line);
      continue;
    }

    // Nếu đã vào vùng Chú thích [1], [2]... sau Footer:
    // chỉ thoát khi KHÔNG ở trong ngoặc kép trích dẫn và gặp Phụ lục / Báo cáo / Biểu mẫu / Quy chế thật sự
    if (inFootnotes) {
      if (!footnoteQuoteOpen && isTrueAttachedTitleLine(line)) {
        inFootnotes = false;
        inAttachedTitle = true;
        attachedTitleLines.push(line);
        continue;
      }
      pushFootnoteLine(line);
      continue;
    }

    // Bỏ qua dòng gạch ngang phân cách thuần túy (VD: "---------" giữa VĂN PHÒNG QUỐC HỘI và XÁC THỰC / tên người ký)
    if (/^[-–—_]{3,}$/.test(line)) {
      continue;
    }

    // Phát hiện bắt đầu khối Chú thích [1] đứng riêng dòng
    if (/^\[\d{1,3}\]\s+\S/.test(line)) {
      flushPendingSigner();
      inRecipients = false;
      inFootnotes = true;
      pushFootnoteLine(line);
      continue;
    }

    // Phát hiện chú thích [1] bị dính ngay sau tên người ký (VD: "--------- Lê Quang Mạnh [1] Luật Đất đai...")
    const gluedFootnoteMatch = line.match(/^(.+?)\s+(\[1\]\s+[\s\S]+)$/);
    if (gluedFootnoteMatch && !/^Nơi\s+nhận\s*:/i.test(line)) {
      const beforeFn = gluedFootnoteMatch[1].replace(/^[-–—_]{3,}\s*/, '').trim();
      const fnTail = gluedFootnoteMatch[2].trim();
      if (beforeFn) {
        inRecipients = false;
        pendingSignerLines.push(beforeFn);
      }
      flushPendingSigner();
      inRecipients = false;
      inFootnotes = true;
      pushFootnoteLine(fnTail);
      continue;
    }

    if (isTrueAttachedTitleLine(line)) {
      flushPendingSigner();
      inRecipients = false;
      inAttachedTitle = true;
      attachedTitleLines.push(line);
      continue;
    }
    if (/^\|(?:\s*:?-{2,}:?\s*\|)+$/.test(line)) continue;
    // Bảng Markdown chữ ký / nơi nhận (VD: Thông tư liên tịch hoặc .docx xuất bảng 2-3 cột)
    if (line.startsWith('|') && line.endsWith('|') && line.split('|').length >= 3) {
      flushPendingSigner();
      inRecipients = false;
      const cells = pipeCells(line).filter(Boolean);
      for (const cell of cells) {
        if (/^Nơi\s+nhận\s*:/i.test(cell)) {
          const splitCell = splitRecipientLine(cell);
          recipientItems.push(...splitCell.recipients);
          if (splitCell.gluedSigner) {
            const parsedGlued = parseSingleSignerCell(splitCell.gluedSigner);
            if (parsedGlued && (parsedGlued.titles.length > 0 || parsedGlued.signerName)) {
              signers.push(parsedGlued);
            }
          }
        } else {
          const parsed = parseSingleSignerCell(cell);
          if (parsed && (parsed.titles.length > 0 || parsed.signerName)) {
            signers.push(parsed);
          }
        }
      }
      continue;
    }

    if (
      /^(?:Luật|Bộ\s+luật|Pháp\s+lệnh|Nghị\s+quyết|Hiến\s+pháp|Văn\s+bản|Quy\s+chế|Điều\s+lệ)\s+này\s+(?:đã\s+)?được\s+.{3,220}thông\s+qua\b/i.test(
        line
      )
    ) {
      flushPendingSigner();
      inRecipients = false;
      adoptionLines.push(line);
      continue;
    }

    if (/^Nơi\s+nhận\s*:/i.test(line)) {
      flushPendingSigner();
      inRecipients = true;
      const splitFirst = splitRecipientLine(line);
      recipientItems.push(...splitFirst.recipients);
      if (splitFirst.gluedSigner) {
        inRecipients = false;
        pendingSignerLines.push(splitFirst.gluedSigner);
      }
      continue;
    }

    if (isAllCapsSignerAfterDash(line)) {
      inRecipients = false;
      pendingSignerLines.push(line.replace(/^[-–—•]\s*/, '').trim());
      continue;
    }

    if (inRecipients && isLikelyRecipientLine(line)) {
      const splitLine = splitRecipientLine(line);
      for (const p of splitLine.recipients) {
        const glued = splitLuuAndGluedSigner(p);
        if (glued) {
          recipientItems.push(glued.luuPart);
          inRecipients = false;
          pendingSignerLines.push(glued.signerName);
        } else {
          recipientItems.push(p);
          if (/^(?:[-–—•]\s*)?Lưu\s*:/i.test(p)) {
            inRecipients = false;
          }
        }
      }
      if (splitLine.gluedSigner) {
        inRecipients = false;
        pendingSignerLines.push(splitLine.gluedSigner);
      }
      continue;
    }

    // Trường hợp dòng Nơi nhận bị dính hàng loạt sau khi đã thoát inRecipients (VD: "Thủ tướng...; - Văn phòng...; - Lưu: VT, HC. Tên Người Ký")
    if (line.includes(';') && (/;\s*[-–—•]/.test(line) || /Lưu\s*:/i.test(line))) {
      const splitLine = splitRecipientLine(line);
      for (const p of splitLine.recipients) {
        const glued = splitLuuAndGluedSigner(p);
        if (glued) {
          recipientItems.push(glued.luuPart);
          pendingSignerLines.push(glued.signerName);
        } else {
          recipientItems.push(p);
        }
      }
      if (splitLine.gluedSigner) {
        pendingSignerLines.push(splitLine.gluedSigner);
      }
      continue;
    }

    inRecipients = false;
    const cleanSignerCandidate = line.replace(/^[-–—_]{3,}\s+/, '').trim();

    // vN3.0: Tách trường hợp tên người ký bị dính trực tiếp với "(Ban hành kèm theo ...)" hoặc "(Kèm theo ...)" (VD: "Lê Quân (Ban hành kèm theo Quyết định số 3733/QĐ-BGDĐT...) Danh mục...")
    const gluedAttachedMatch = cleanSignerCandidate.match(
      /^(.{2,60}?)\s+(\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+[^)\n]{6,220}\))(.*)$/i
    );
    if (gluedAttachedMatch) {
      const beforeAttach = gluedAttachedMatch[1].trim();
      const attachSub = gluedAttachedMatch[2].trim();
      const afterAttach = gluedAttachedMatch[3].trim();
      if (beforeAttach) pendingSignerLines.push(beforeAttach);
      flushPendingSigner();
      inAttachedTitle = true;
      attachedTitleLines.push(attachSub);
      if (afterAttach) attachedTitleLines.push(afterAttach);
      continue;
    }

    // vN3.0: Nếu khối người ký hiện tại đã có tên người ký (họ tên viết thường có dấu) mà dòng tiếp theo không phải chức danh ký mới -> chuyển sang phụ lục/văn bản kèm theo
    const alreadyHasSignerName = pendingSignerLines.some((pl) => isLikelyPersonNameLine(pl));
    if (alreadyHasSignerName && !SIGNER_AUTHORITY_LINE_RE.test(cleanSignerCandidate)) {
      flushPendingSigner();
      inAttachedTitle = true;
      attachedTitleLines.push(cleanSignerCandidate);
      continue;
    }

    pendingSignerLines.push(cleanSignerCandidate);
  }
  flushPendingSigner();

  return { adoptionLines, recipientItems, signers, footnoteLines, attachedTitleLines };
}

function mergeWrappedFootnoteLines(rawLines: string[]): string[] {
  const merged: string[] = [];
  for (const raw of rawLines) {
    const cur = raw.trim();
    if (!cur) continue;
    if (merged.length === 0) {
      merged.push(cur);
      continue;
    }
    const prev = merged[merged.length - 1];
    const prevEndedSentence = /[.;:!?…”")]$/.test(prev) && !/(?:^|\s)(?:số|TP|TT|NĐ|QĐ|NQ|VBHN|BTP|VPQH)\.$/i.test(prev);
    const prevEndedHardBreak = /[:;]$/.test(prev) || /[”"]\.?$/.test(prev);
    const prevIsQuotedArticleHead = /^“?(?:Điều|ĐIỀU)\s+\d+[a-z]?\s*[.:\-–—]/i.test(prev);

    const curIsNewFootnote = /^\[\d{1,3}\]\s+\S/.test(cur);
    const curStartsQuote = /^“/.test(cur);
    const curIsQuotedArticleHead = /^“?(?:Điều|ĐIỀU)\s+\d+[a-z]?\s*[.:\-–—]/i.test(cur);
    const curIsNumberedClause = /^\d{1,3}[.)]\s+\S/.test(cur) && prevEndedSentence;
    const curIsLetterPoint = /^[a-zđ]\)\s+\S/.test(cur) && prevEndedSentence;
    const curStartsNewParagraphAfterSentence =
      prevEndedSentence &&
      /^(?:Quốc\s+hội|Chính\s+phủ|Ủy\s+ban|Bộ\s+trưởng|Khoản\s+\d+|Các\s+khoản\s+\d+|Điều\s+\d+\s+của|Luật\s+số\s+\d+|Luật\s+này|Nghị\s+định\s+số|Nghị\s+quyết\s+số|Thông\s+tư\s+số)/u.test(
        cur
      );

    const shouldStartNewParagraph =
      curIsNewFootnote ||
      curStartsQuote ||
      curIsQuotedArticleHead ||
      curIsNumberedClause ||
      curIsLetterPoint ||
      prevEndedHardBreak ||
      prevIsQuotedArticleHead ||
      curStartsNewParagraphAfterSentence;

    if (shouldStartNewParagraph) {
      merged.push(cur);
    } else {
      merged[merged.length - 1] = `${prev} ${cur}`;
    }
  }
  return merged;
}

function FormalFootnotesBlock({ lines }: { lines: string[] }) {
  if (!lines || lines.length === 0) return null;

  const normalizedLines = mergeWrappedFootnoteLines(lines);

  // Chuẩn hóa trạng thái trích dẫn “...” xuyên suốt các đoạn chú thích (giống chuẩn VBHN / Thư Viện Pháp Luật)
  let inQuote = false;
  const renderedItems = normalizedLines.map((ln) => {
    const trimmed = ln.trim();
    const startsWithQuote = /^“/.test(trimmed);
    const hasCloseQuote = /”/.test(trimmed);
    const markerMatch = trimmed.match(/^(\[\d{1,3}\])\s+([\s\S]+)$/);
    const isQuotedParagraph = !markerMatch && (inQuote || startsWithQuote);
    const isQuotedArticleHeading =
      isQuotedParagraph && /^“?(?:Điều|ĐIỀU)\s+\d+[a-z]?\s*[.:\-–—]/i.test(trimmed);
    const nextInQuote = updateSimpleQuoteOpen(trimmed, inQuote);
    inQuote = nextInQuote;
    return {
      trimmed,
      marker: markerMatch ? markerMatch[1] : null,
      body: markerMatch ? markerMatch[2] : trimmed,
      isQuotedParagraph,
      isQuotedArticleHeading,
      endsQuote: hasCloseQuote && !nextInQuote
    };
  });

  return (
    <div className="mt-6 pt-4 text-left">
      <div className="w-28 sm:w-36 border-t border-slate-300 dark:border-slate-600/80 mb-3.5" aria-hidden="true" />
      <div className="space-y-2.5 text-[13px] sm:text-[13.5px] leading-[1.68] text-slate-800 dark:text-slate-200">
        {renderedItems.map((item, idx) => {
          if (item.marker) {
            return (
              <p key={idx} className="text-left sm:text-justify">
                <span className="font-semibold text-blue-600 dark:text-blue-400 mr-1.5 select-all">
                  {item.marker}
                </span>
                <span>{item.body}</span>
              </p>
            );
          }
          if (item.isQuotedArticleHeading) {
            return (
              <p
                key={idx}
                className="font-bold italic text-slate-900 dark:text-slate-100 pt-1 text-left sm:text-justify"
              >
                {item.trimmed}
              </p>
            );
          }
          if (item.isQuotedParagraph) {
            return (
              <p
                key={idx}
                className="italic text-slate-800 dark:text-slate-200 text-left sm:text-justify"
              >
                {item.trimmed}
              </p>
            );
          }
          return (
            <p key={idx} className="text-left sm:text-justify text-slate-800 dark:text-slate-200">
              {item.trimmed}
            </p>
          );
        })}
      </div>
    </div>
  );
}

function FormalClosingFooterBlock({ rawContent }: { rawContent: string }) {
  const parsed = parseClosingFooterContent(rawContent);
  const hasStructured =
    parsed.adoptionLines.length > 0 ||
    parsed.recipientItems.length > 0 ||
    parsed.signers.length > 0 ||
    parsed.footnoteLines.length > 0 ||
    parsed.attachedTitleLines.length > 0;
  if (!hasStructured) return null;

  const isMultiAgency = parsed.signers.length >= 2;

  return (
    <div className="mt-6 pt-4 border-t border-slate-200/80 dark:border-slate-700/80 space-y-5">
      {parsed.adoptionLines.length > 0 && (
        <div className="space-y-1.5">
          {parsed.adoptionLines.map((ln, idx) => (
            <p
              key={idx}
              className="text-justify italic indent-8 leading-[1.75] text-slate-800 dark:text-slate-200"
            >
              {ln}
            </p>
          ))}
        </div>
      )}

      {isMultiAgency ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-center">
            {parsed.signers.map((sig, idx) => (
              <div key={idx} className="space-y-1">
                {sig.titles.map((t, tIdx) => (
                  <div
                    key={tIdx}
                    className="font-bold uppercase text-[12.5px] leading-snug text-slate-950 dark:text-slate-100"
                  >
                    {t}
                  </div>
                ))}
                {sig.signedMark && (
                  <div className="italic text-[12px] text-slate-500 dark:text-slate-400 pt-1">
                    {sig.signedMark}
                  </div>
                )}
                {sig.signerName && (
                  <div className="font-bold text-[13px] pt-3 text-slate-950 dark:text-white">
                    {sig.signerName}
                  </div>
                )}
              </div>
            ))}
          </div>
          {parsed.recipientItems.length > 0 && (
            <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-700/70">
              <div className="font-bold italic text-[12.5px] text-slate-900 dark:text-slate-100 mb-1">
                Nơi nhận:
              </div>
              <div className="space-y-0.5 text-[12px] leading-snug text-slate-700 dark:text-slate-300">
                {parsed.recipientItems.map((item, idx) => (
                  <div key={idx}>{item}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        (parsed.recipientItems.length > 0 || parsed.signers.length > 0) && (
          <div className="grid grid-cols-12 gap-3 sm:gap-6 items-start">
            <div className="col-span-6">
              {parsed.recipientItems.length > 0 && (
                <>
                  <div className="font-bold italic text-[10.5px] sm:text-[12.5px] text-slate-900 dark:text-slate-100 mb-1">
                    Nơi nhận:
                  </div>
                  <div className="space-y-0.5 text-[10px] sm:text-[12px] leading-snug text-slate-700 dark:text-slate-300">
                    {parsed.recipientItems.map((item, idx) => (
                      <div key={idx}>{item}</div>
                    ))}
                  </div>
                </>
              )}
            </div>
            <div className="col-span-6 text-center space-y-1 text-[10.5px] sm:text-[13px]">
              {parsed.signers[0]?.titles.map((t, tIdx) => (
                <div
                  key={tIdx}
                  className="font-bold uppercase text-[13px] leading-snug text-slate-950 dark:text-slate-100"
                >
                  {t}
                </div>
              ))}
              {parsed.signers[0]?.signedMark && (
                <div className="italic text-[12.5px] text-slate-500 dark:text-slate-400 pt-1">
                  {parsed.signers[0].signedMark}
                </div>
              )}
              {parsed.signers[0]?.signerName && (
                <div className="font-bold text-[13.5px] pt-4 text-slate-950 dark:text-white">
                  {parsed.signers[0].signerName}
                </div>
              )}
            </div>
          </div>
        )
      )}

      {parsed.footnoteLines.length > 0 && <FormalFootnotesBlock lines={parsed.footnoteLines} />}

      {parsed.attachedTitleLines.length > 0 && (() => {
        // vN3.0: Tách phần tiêu đề + dòng in nghiêng "(Ban hành kèm theo ...)" căn giữa, phần thân/danh mục/bảng phía sau căn trái chuẩn mẫu TVPL
        const headerLines: string[] = [];
        const bodyLines: string[] = [];
        let seenBody = false;
        for (const rawLn of parsed.attachedTitleLines) {
          const t = rawLn.trim();
          if (!t) continue;
          const isItalicSub = /^\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+/i.test(t);
          const isUpperHeader = /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t) && t.length <= 220 && !/^STT\b/i.test(t) && !t.startsWith('|');
          if (!seenBody && (isItalicSub || isUpperHeader)) {
            headerLines.push(t);
            if (isItalicSub) seenBody = true;
          } else {
            seenBody = true;
            bodyLines.push(t);
          }
        }
        return (
          <div className="mt-8 pt-6 border-t-2 border-slate-200 dark:border-slate-700/80 space-y-4">
            {headerLines.length > 0 && (
              <div className="text-center space-y-1.5">
                {headerLines.map((ln, idx) => {
                  const isSub = /^\(/.test(ln);
                  return (
                    <div
                      key={idx}
                      className={
                        isSub
                          ? 'text-[13px] sm:text-[14px] italic font-normal text-slate-700 dark:text-slate-300 pt-0.5'
                          : idx === 0
                            ? 'text-[15.5px] sm:text-[17px] font-extrabold uppercase tracking-wide text-slate-950 dark:text-white'
                            : 'text-[14px] sm:text-[15px] font-bold uppercase leading-snug text-slate-900 dark:text-slate-100'
                      }
                    >
                      {ln}
                    </div>
                  );
                })}
              </div>
            )}
            {bodyLines.length > 0 && (
              <div className="text-left space-y-2 text-[14px] sm:text-[14.5px] leading-[1.7] text-slate-800 dark:text-slate-200">
                {bodyLines.some(l => l.includes('|') || l.includes('\t'))
                  ? <WordRichContent text={bodyLines.join('\n')} />
                  : bodyLines.map((ln, idx) => {
                  const isSectionUpper = /\p{Lu}/u.test(ln) && !/\p{Ll}/u.test(ln) && ln.length <= 160;
                  return (
                    <p
                      key={idx}
                      className={
                        isSectionUpper
                          ? 'font-bold uppercase text-[13.5px] text-slate-950 dark:text-white pt-2'
                          : 'text-justify'
                      }
                    >
                      {ln}
                    </p>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}

function getWordNoteStyles(color?: ProvisionHighlightColor) {
  switch (color) {
    case 'blue':
      return {
        box: 'bg-blue-50/75 dark:bg-blue-950/25 border-l-[3px] border-blue-400/90 rounded-r-lg px-3 py-2 -mx-3',
        badge: 'bg-blue-100/90 dark:bg-blue-900/50 text-blue-900 dark:text-blue-200 border-blue-300/80 dark:border-blue-700/70'
      };
    case 'rose':
      return {
        box: 'bg-rose-50/75 dark:bg-rose-950/25 border-l-[3px] border-rose-400/90 rounded-r-lg px-3 py-2 -mx-3',
        badge: 'bg-rose-100/90 dark:bg-rose-900/50 text-rose-900 dark:text-rose-200 border-rose-300/80 dark:border-rose-700/70'
      };
    default:
      return {
        box: 'bg-amber-50/80 dark:bg-amber-950/25 border-l-[3px] border-amber-400/90 rounded-r-lg px-3 py-2 -mx-3',
        badge: 'bg-amber-100/90 dark:bg-amber-900/50 text-amber-950 dark:text-amber-200 border-amber-300/80 dark:border-amber-700/70'
      };
  }
}

function WordDocumentNodes({
  nodes,
  notesByProvId,
  noteIndexByProvId,
  onOpenNote,
  isDraftMode = false
}: {
  nodes: LegalProvision[];
  notesByProvId?: Map<string, ProvisionPersonalNote>;
  noteIndexByProvId?: Map<string, number>;
  onOpenNote?: (node: LegalProvision) => void;
  isDraftMode?: boolean;
}) {
  const edition = useContext(Edition);
  const equations = useContext(Equations);
  return (
    <>
      {nodes.map((node) => {
        const codeNfc = nfc(node.code);
        if (isAttachment(node)) return (
          <section key={node.id} id={`prov-${node.id}`} className="mt-8 min-w-0 scroll-mt-24 border-t border-slate-300 pt-4 print:break-before-page">
            <h3 className="mb-2 text-center font-bold">{node.code}{/^Mẫu/iu.test(node.code) && node.heading && node.heading!==node.code?'. '+node.heading:''}</h3>
            <AttachmentContent node={node}/>
            {!!node.children?.length && <WordDocumentNodes nodes={node.children} notesByProvId={notesByProvId} noteIndexByProvId={noteIndexByProvId} onOpenNote={onOpenNote} isDraftMode={isDraftMode}/>}
          </section>
        );
        const rawHeadingNfc = nfc(node.heading);
        const rawCleanContent =
          node.content && node.content !== node.heading && node.content !== node.code
            ? nfc(formatLegalReadableText(node.content))
            : '';
        const healed = healLegalNodeHeadingAndBody(node.level, codeNfc, rawHeadingNfc, rawCleanContent);
        const headingNfc = healed.heading;
        const cleanContent = healed.body;

        // Phần mở đầu ("Căn cứ Hiến pháp...", "Căn cứ Luật...", "Quốc hội ban hành...") hiển thị chuẩn in nghiêng đầu văn bản Word
        const isPreamble =
          /^Phần\s+mở\s+đầu$/i.test(codeNfc.trim()) ||
          /^Căn\s+cứ\s+ban\s+hành$/i.test(headingNfc.trim());
        if (isPreamble) {
          const preambleLines = isDraftMode
            ? nfc(node.content || cleanContent)
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(
                  (l) =>
                    Boolean(l) &&
                    !/^CỘNG\s+H[ÒO]A\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM$/i.test(l) &&
                    !/^Độc\s+lập\s*[-–—]\s*Tự\s+do\s*[-–—]\s*Hạnh\s+phúc$/i.test(l)
                )
            : extractWordPreambleLines(node.content || cleanContent);
          if (preambleLines.length === 0) return null;
          return (
            <div key={node.id} className="mb-4 space-y-1.5">
              {preambleLines.map((ln, idx) => {
                const trimmedLn = ln.trim();
                const isDecisionHeading = /^(?:QUYẾT\s+ĐỊNH|NGHỊ\s+QUYẾT)\s*:$/i.test(trimmedLn);
                const isVbhnHistoryLine =
                  /^(?:\d{1,2}\.\s*(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Quyết\s+định|Nghị\s+quyết|Pháp\s+lệnh)\b|(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Quyết\s+định|Nghị\s+quyết|Pháp\s+lệnh)(?:\s+[^\n]{1,120}?)?\s+(?:số\s*:?\s*)?\d{1,4}\/\d{4}\/)/i.test(
                    trimmedLn
                  );
                if (!isDraftMode) {
                  return (
                    <p
                      key={idx}
                      className={
                        isDecisionHeading
                          ? 'text-center font-bold uppercase tracking-wide text-slate-950 dark:text-white pt-2 pb-1'
                          : isVbhnHistoryLine
                            ? 'text-left sm:text-justify leading-[1.65] text-slate-800 dark:text-slate-200'
                            : 'text-left sm:text-justify italic leading-[1.6] text-slate-700 dark:text-slate-300'
                      }
                    >
                      {ln}
                    </p>
                  );
                }
                const isFormalBasis = /^(?:Căn\s+cứ\b|Theo\s+đề\s+nghị|Xét\s+đề\s+nghị|Thực\s+hiện\b|Quốc\s+hội\s+ban\s+hành|Chính\s+phủ\s+ban\s+hành|Bộ\s+trưởng\s+.*ban\s+hành|Ủy\s+ban\s+.*ban\s+hành)/i.test(
                  ln.trim()
                );
                const isHeadingLike = /^(?:Kính\s+gửi\s*:|BÊN\s+[AB]\b|BÊN\s+MUA|BÊN\s+BÁN|BÊN\s+CHO\s+THUÊ|BÊN\s+THUÊ|BÊN\s+ỦY\s+QUYỀN|BÊN\s+ĐƯỢC\s+ỦY\s+QUYỀN|NGƯỜI\s+SỬ\s+DỤNG\s+LAO\s+ĐỘNG|NGƯỜI\s+LAO\s+ĐỘNG)/i.test(
                  ln.trim()
                );
                return (
                  <p
                    key={idx}
                    className={`leading-[1.6] ${
                      isDecisionHeading
                        ? 'text-center font-bold uppercase tracking-wide text-slate-950 dark:text-white pt-2 pb-1'
                        : isFormalBasis
                          ? 'text-left sm:text-justify italic text-slate-700 dark:text-slate-300'
                          : isHeadingLike
                            ? 'text-left sm:text-justify font-bold text-slate-900 dark:text-slate-100 pt-1'
                            : 'text-left sm:text-justify text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {ln}
                  </p>
                );
              })}
            </div>
          );
        }

        // v205.73: Đồng bộ font chữ phần kết thúc (Nơi nhận, Chữ ký) giống font nội dung sans-serif
        const isClosingFooter =
          /^Phần\s+kết\s+thúc$/i.test(codeNfc.trim()) ||
          /^Nơi\s+nhận\s*&\s*Chữ\s+ký/i.test(headingNfc.trim());
        if (isClosingFooter) {
          return (
            <div key={node.id} className="font-sans">
              {edition && attachmentSource(edition,node.code) ? <AttachmentContent node={node}/> : <FormalClosingFooterBlock rawContent={node.content || cleanContent} />}
            </div>
          );
        }

        if (node.level === 'PART' || node.level === 'CHAPTER') {
          const isAppendix = /^Phụ\s+lục\b/i.test(codeNfc.trim());
          const normPartHeader = dedupeStructuralCodeAndHeading(node.level, codeNfc, headingNfc);

          // vN2.03: Chuẩn hóa trình bày Phụ lục (tách tên Phụ lục, dòng in nghiêng "(Kèm theo ...)", loại bỏ lặp "Phụ lục I")
          let resolvedHeading = normPartHeader.heading;
          let resolvedIssuedSubtitle = '';
          let resolvedBody = (cleanContent || '').trim();

          if (resolvedHeading && resolvedBody.startsWith(resolvedHeading)) {
            resolvedBody = resolvedBody.slice(resolvedHeading.length).trim();
          }

          if (isAppendix && resolvedBody) {
            const escapedCode = normPartHeader.code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            resolvedBody = resolvedBody.replace(new RegExp(`^${escapedCode}\s*[:.\-–—]?\s*`, 'i'), '').trim();

            // Tách "(Kèm theo ...)" / "(Ban hành kèm theo ...)" nếu bị dính giữa tiêu đề Phụ lục và nội dung
            const issuedMatch = resolvedBody.match(
              /^(.*?)(\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+[^)\n]{6,240}\))\s*([\s\S]*)$/i
            );
            if (issuedMatch) {
              const beforeIssued = (issuedMatch[1] || '').trim();
              resolvedIssuedSubtitle = (issuedMatch[2] || '').trim();
              resolvedBody = (issuedMatch[3] || '').trim();
              if (beforeIssued && !resolvedHeading) {
                resolvedHeading = beforeIssued;
              } else if (beforeIssued && resolvedHeading && !resolvedHeading.toLowerCase().includes(beforeIssued.toLowerCase())) {
                resolvedHeading = `${resolvedHeading} ${beforeIssued}`.replace(/\s+/g, ' ').trim();
              }
            } else if (!resolvedHeading) {
              // Tách tiêu đề VIẾT HOA ở đầu thân Phụ lục nếu chưa tách
              const upperTitleMatch = resolvedBody.match(
                /^([\p{Lu}“"][\p{Lu}0-9\s,.;:()“”"\-–—]{8,240}?)\s+(\p{Lu}\p{Ll}{2,}\s+[\s\S]+)$/u
              );
              if (upperTitleMatch) {
                resolvedHeading = upperTitleMatch[1].trim();
                resolvedBody = upperTitleMatch[2].trim();
              }
            }
          }

          // Chuẩn hóa dòng "Chương I GIẢI THÍCH TỪ NGỮ Các định nghĩa..." bị dính trong Phụ lục
          if (isAppendix && resolvedBody) {
            resolvedBody = resolvedBody
              .replace(
                /(^|\n)((?:CHƯƠNG|Chương)\s+[IVXLCDM\d]+)\s+(\p{Lu}[\p{Lu}0-9\s,;&\-–—]{3,80}?)\s+(\p{Lu}\p{Ll}{2,}\s+[^\n]+)/gu,
                '$1$2\n$3\n$4'
              );
          }

          return (
            <div
              key={node.id}
              id={`prov-${node.id}`}
              style={{ scrollMarginTop: '5.5rem' }}
              className={`nlaws-cv-chapter transition-shadow ${
                isAppendix
                  ? 'mt-7 pt-5 mb-3 border-t-2 border-dashed border-slate-300 dark:border-slate-700'
                  : 'mt-5 mb-2.5'
              }`}
            >
              <div className="mb-2.5 text-slate-900 dark:text-slate-100">
                <div
                  className={
                    isAppendix || node.level === 'CHAPTER'
                      ? 'font-bold text-[14.5px] sm:text-[15.5px] text-center uppercase tracking-wide'
                      : 'font-semibold text-[13.5px] sm:text-[14.5px] text-left'
                  }
                >
                  {normPartHeader.code}
                </div>
                {resolvedHeading && resolvedHeading !== normPartHeader.code && (
                  <div className="mt-1.5 text-center font-semibold uppercase text-[14px] sm:text-[15px] leading-snug tracking-normal">
                    {resolvedHeading}
                  </div>
                )}
                {resolvedIssuedSubtitle && (
                  <div className="mt-1.5 text-center italic font-normal text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {resolvedIssuedSubtitle}
                  </div>
                )}
              </div>
              {resolvedBody && (
                <div className="mt-2">
                  <WordRichContent text={resolvedBody} paragraphClass="text-left sm:text-justify leading-[1.62]" />
                </div>
              )}
              {node.children && node.children.length > 0 && <WordDocumentNodes nodes={node.children} notesByProvId={notesByProvId} noteIndexByProvId={noteIndexByProvId} onOpenNote={onOpenNote} />}
            </div>
          );
        }

        if (node.level === 'SECTION') {
          const normSecHeader = dedupeStructuralCodeAndHeading(node.level, codeNfc, headingNfc);
          return (
            <div key={node.id} id={`prov-${node.id}`} style={{ scrollMarginTop: '5.5rem' }} className="mt-4 mb-2 transition-shadow">
              <div className="text-center font-semibold text-slate-900 dark:text-slate-100">
                {normSecHeader.code}
                {normSecHeader.heading && normSecHeader.heading !== normSecHeader.code ? `. ${normSecHeader.heading}` : ''}
              </div>
              {cleanContent && (
                <div className="mt-1.5">
                  <WordRichContent text={cleanContent} paragraphClass="text-left sm:text-justify leading-[1.62]" />
                </div>
              )}
              {node.children && node.children.length > 0 && <WordDocumentNodes nodes={node.children} notesByProvId={notesByProvId} noteIndexByProvId={noteIndexByProvId} onOpenNote={onOpenNote} />}
            </div>
          );
        }

        if (node.level === 'ARTICLE') {
          const hasHeadingTitle = Boolean(headingNfc && headingNfc !== codeNfc);
          const provNote = notesByProvId?.get(node.id);
          const noteIdx = provNote ? (noteIndexByProvId?.get(node.id) ?? 1) : null;
          const noteStyle = provNote ? getWordNoteStyles(provNote.color) : null;
          const firstContentLines = !hasHeadingTitle && cleanContent ? cleanContent.split(/\r?\n/).filter((l) => l.trim()) : [];
          const canInlineFirstParagraph =
            !hasHeadingTitle &&
            firstContentLines.length > 0 && !needsLayout(cleanContent) &&
            !/^\s*(?:\||[-*_]{3,}|[IVXLCDM]+\.\s|\d+\.\s|[a-zđ]\)\s)/i.test(firstContentLines[0]);
          const inlineLeadText = canInlineFirstParagraph ? firstContentLines[0].trim() : '';
          const remainingArticleBody = canInlineFirstParagraph
            ? firstContentLines.slice(1).join('\n').trim()
            : cleanContent;
          return (
            <div
              key={node.id}
              id={`prov-${node.id}`}
              style={{ scrollMarginTop: '5.5rem' }}
              className={`nlaws-cv-item mt-4 mb-2 space-y-1.5 transition-shadow ${noteStyle ? noteStyle.box : ''}`}
            >
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                {canInlineFirstParagraph ? (
                  <p className="text-left sm:text-justify leading-[1.62] text-slate-800 dark:text-slate-200">
                    <span className="font-semibold text-slate-900 dark:text-white">{codeNfc}.</span>{' '}
                    {inlineLeadText}
                  </p>
                ) : (
                  <p className="text-left sm:text-justify leading-[1.55] font-semibold text-slate-900 dark:text-white">
                    {codeNfc}
                    {hasHeadingTitle ? `. ${headingNfc}` : '.'}
                  </p>
                )}
                {provNote && noteIdx !== null && noteStyle && (
                  <button
                    type="button"
                    onClick={() => onOpenNote?.(node)}
                    title="Bấm để xem hoặc sửa ghi chú"
                    className={`inline-flex items-center gap-1 max-w-full px-2 py-0.5 rounded-md border text-[11px] font-medium leading-snug text-left transition hover:opacity-90 ${noteStyle.badge}`}
                  >
                    <span className="font-extrabold shrink-0">[Note {noteIdx}]</span>
                    {provNote.note && (
                      <span className="truncate max-w-[260px] sm:max-w-[420px]">
                        {provNote.note}
                      </span>
                    )}
                  </button>
                )}
              </div>
              <RepealNote node={node}/>
              {remainingArticleBody && (
                <WordRichContent text={remainingArticleBody} paragraphClass="text-left sm:text-justify leading-[1.62]" />
              )}
              {node.children && node.children.length > 0 && <WordDocumentNodes nodes={node.children} notesByProvId={notesByProvId} noteIndexByProvId={noteIndexByProvId} onOpenNote={onOpenNote} />}
            </div>
          );
        }

        const isPoint = node.level === 'POINT';
        const formalCode = formatFormalCodeLabel(node.level, codeNfc);
        const equationPoint = equations.get(node.id);
        const clauseHasHeading = !isPoint && Boolean(headingNfc && headingNfc !== codeNfc);
        const bodyText = normalizeStoredLayout(cleanContent || stripTrailingClosingFooter(nfc(node.content)));
        const bodyHasTable = needsLayout(bodyText);
        return (
          <div key={node.id} id={`prov-${node.id}`} style={{scrollMarginTop:'5.5rem'}} className={isPoint ? 'pl-4 sm:pl-6 my-1' : 'my-2'}>
            {node.validityStatus && node.validityStatus!=='CON_HIEU_LUC' && <span className={`inline-block rounded-lg border px-2 text-xs ${VALIDITY_BADGE_CLASS[node.validityStatus]}`}>
              {VALIDITY_STATUS_LABELS[node.validityStatus]}{node.effectiveFrom && node.validityStatus==='CHUA_CO_HIEU_LUC'?' · '+node.effectiveFrom.split('-').reverse().join('/'):''}
            </span>}
            {equationPoint ? (
              <FormulaPoint point={equationPoint} label={formalCode} />
            ) : clauseHasHeading ? (
              <div className="space-y-1">
                <p className="text-left sm:text-justify leading-[1.62]">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {formalCode} {headingNfc}
                  </span>
                </p>
                {bodyText && (
                  <WordRichContent text={bodyText} paragraphClass="text-left sm:text-justify leading-[1.62]" />
                )}
              </div>
            ) : bodyHasTable ? (
              <WordRichContent
                text={bodyText}
                leadingPrefix={formalCode}
                leadingPrefixClass="font-normal text-slate-900 dark:text-slate-100"
                paragraphClass="text-left sm:text-justify leading-[1.62]"
              />
            ) : (
              <p className="text-left sm:text-justify leading-[1.62] whitespace-pre-line">
                <span className="font-normal text-slate-900 dark:text-slate-100">{formalCode} </span>
                {bodyText}
              </p>
            )}
            {node.children && node.children.length > 0 && <WordDocumentNodes nodes={node.children} notesByProvId={notesByProvId} noteIndexByProvId={noteIndexByProvId} onOpenNote={onOpenNote} />}
          </div>
        );
      })}
    </>
  );
}

interface TocEntry {
  id: string;
  level: LegalProvision['level'];
  code: string;
  heading: string;
}

function flattenTocEntries(nodes: LegalProvision[]): TocEntry[] {
  return buildCleanTocEntries(nodes, {
    normalizeHeading: (node) => {
      const codeNfc = nfc(node.code).trim();
      const healedToc = healLegalNodeHeadingAndBody(
        node.level,
        codeNfc,
        nfc(node.heading).trim(),
        nfc(node.content || '').trim()
      );
      return dedupeStructuralCodeAndHeading(node.level, codeNfc, healedToc.heading);
    }
  });
}

const CLIENT_STRICT_CROSS_REF_RE =
  /^(?:của\s+(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Pháp\s+lệnh|Quyết\s+định|Nghị\s+quyết|Văn\s+bản|Hiến\s+pháp)\b|Luật\s+này\b|Bộ\s+luật\s+này\b|Nghị\s+định\s+này\b|Thông\s+tư\s+này\b|Pháp\s+lệnh\s+này\b|Quyết\s+định\s+này\b|Nghị\s+quyết\s+này\b|và\s+(?:Điều|các\s+Điều|khoản|\d+)\b|hoặc\s+(?:Điều|khoản|\d+)\b|,\s*(?:Điều|khoản|\d+)\b|đến\s+(?:Điều|\d+)\b|nêu\s+trên\b|trên\s+đây\b)/i;

const CLIENT_FALSE_ARTICLE_CONT_RE =
  /^(?:của\s+(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Pháp\s+lệnh|Quyết\s+định|Nghị\s+quyết|Văn\s+bản|Hiến\s+pháp)\b|Luật\s+này\b|Bộ\s+luật\s+này\b|Nghị\s+định\s+này\b|Thông\s+tư\s+này\b|Pháp\s+lệnh\s+này\b|Quyết\s+định\s+này\b|Nghị\s+quyết\s+này\b|và\s+(?:Điều|các\s+Điều|khoản|\d+)\b|hoặc\s+(?:Điều|khoản|\d+)\b|,\s*(?:Điều|khoản|\d+)\b|đến\s+(?:Điều|\d+)\b|nêu\s+trên\b|trên\s+đây\b|quy\s+định\s+tại\b|theo\s+quy\s+định\b|được\s+(?:quy\s+định|áp\s+dụng|thực\s+hiện|sửa\s+đổi|bổ\s+sung|bãi\s+bỏ)\b|thì\b|nhưng\b|mà\b|không\b|phải\b|như\s+sau\b)/i;

const CLIENT_VALID_SELF_EFFECT_ARTICLE_RE =
  /^(?:Thông\s+tư|Nghị\s+định|Luật|Bộ\s+luật|Pháp\s+lệnh|Quyết\s+định|Nghị\s+quyết)\s+này\s+(?:có\s+hiệu\s+lực|bãi\s+bỏ|sửa\s+đổi|bổ\s+sung|quy\s+định|áp\s+dụng|thay\s+thế)\b/i;

const CLIENT_ARTICLE_SCOPE_BOUNDARY_PART_RE =
  /^(?:Phần\s+kết\s+thúc|QUY\s+CHẾ|QUY\s+ĐỊNH|ĐIỀU\s+LỆ|NỘI\s+QUY|THỂ\s+LỆ|CHƯƠNG\s+TRÌNH|ĐỀ\s+ÁN|KẾ\s+HOẠCH|CHIẾN\s+LƯỢC|HƯỚNG\s+DẪN|BIỂU\s+THUẾ|BẢNG\s+GIÁ|DANH\s+MỤC|PHỤ\s+LỤC)\b/i;

function healFalsePositiveArticlesOnClient(nodes: LegalProvision[]): LegalProvision[] {
  const parseArtKey = (code?: string): string => {
    const m = String(code || '').trim().match(/^(?:Điều|ĐIỀU)\s*(\d+[a-z]?)/i);
    return m ? m[1].toLowerCase() : '';
  };
  const normDupText = (n: LegalProvision): string =>
    `${n.heading || ''} ${n.content || ''}`
      .normalize('NFC')
      .replace(/^(?:Điều|ĐIỀU)\s*\d+[a-z]?\s*[.:\-–—]?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  const scoreArt = (n: LegalProvision): number => {
    const isRescued = /:(?:h|hh):\d+$|-rescued-(?:art-)?\d+$/.test(String(n.id || ''));
    const codeTrim = String(n.code || '').trim();
    const headTrim = String(n.heading || '').trim();
    const bodyTrim = String(n.content || '').trim();
    const hasCleanHeading = Boolean(headTrim && headTrim.toLowerCase() !== codeTrim.toLowerCase());
    const repeatsCodeInBody =
      !hasCleanHeading && codeTrim.length > 0 && bodyTrim.toLowerCase().startsWith(codeTrim.toLowerCase());
    const childCount = Array.isArray(n.children) ? n.children.length : 0;
    let totalLen = headTrim.length + bodyTrim.length;
    const sumCh = (list?: LegalProvision[]) => {
      for (const c of list || []) {
        totalLen += String(c.heading || '').length + String(c.content || '').length;
        if (c.children && c.children.length > 0) sumCh(c.children);
      }
    };
    sumCh(n.children);
    return (
      (hasCleanHeading ? 500 : 0) +
      (isRescued ? 0 : 100) +
      childCount * 50 -
      (repeatsCodeInBody ? 250 : 0) +
      Math.min(totalLen, 5000)
    );
  };

  const lastIndexByScopedNum = new Map<string, number>();
  const bestByScopedKey = new Map<string, { idx: number; count: number; score: number; normSig: string }>();
  let flatCounter = 0;
  let collectScopeId = 0;
  let collectSeenChapterInScope = false;
  let collectHighestArtInScope = 0;
  const collectPositions = (list: LegalProvision[], inAppendix = false) => {
    for (const n of list || []) {
      const codeStr = String(n.code || '').trim();
      const app = inAppendix || (n.level === 'PART' && /^Phụ\s+lục\b/i.test(codeStr));
      if (n.level === 'PART' && CLIENT_ARTICLE_SCOPE_BOUNDARY_PART_RE.test(codeStr)) {
        collectScopeId += 1;
        collectSeenChapterInScope = false;
        collectHighestArtInScope = 0;
      } else if (
        n.level === 'CHAPTER' &&
        !collectSeenChapterInScope &&
        /^Chương\s+(?:I|1)(?:\b|$)/i.test(codeStr) &&
        collectHighestArtInScope > 0 &&
        collectHighestArtInScope <= 15
      ) {
        collectScopeId += 1;
        collectSeenChapterInScope = true;
        collectHighestArtInScope = 0;
      } else if (n.level === 'CHAPTER') {
        collectSeenChapterInScope = true;
      }

      if (n.level === 'ARTICLE') {
        const idx = flatCounter++;
        if (!app) {
          const m = String(n.code || '').match(/^(?:Điều|ĐIỀU)\s*(\d+)/i);
          if (m) {
            const num = parseInt(m[1], 10);
            lastIndexByScopedNum.set(`${collectScopeId}:${num}`, idx);
            if (num > collectHighestArtInScope) collectHighestArtInScope = num;
          }
          const key = parseArtKey(n.code);
          if (key) {
            const scopedKey = `${collectScopeId}:${key}`;
            const sc = scoreArt(n);
            const sig = normDupText(n);
            const prev = bestByScopedKey.get(scopedKey);
            if (!prev) {
              bestByScopedKey.set(scopedKey, { idx, count: 1, score: sc, normSig: sig });
            } else {
              prev.count += 1;
              if (sc > prev.score) {
                prev.idx = idx;
                prev.score = sc;
                prev.normSig = sig;
              }
            }
          }
        }
      } else if (n.children && n.children.length > 0) {
        collectPositions(n.children, app);
      }
    }
  };
  collectPositions(nodes, false);

  let walkArticleIdx = 0;
  const state: {
    scopeId: number;
    seenChapterInScope: boolean;
    highestArticleNum: number;
    lastValidArticle: LegalProvision | null;
  } = {
    scopeId: 0,
    seenChapterInScope: false,
    highestArticleNum: 0,
    lastValidArticle: null
  };
  const getDeepestTail = (art: LegalProvision): LegalProvision => {
    let curr = art;
    while (curr.children && curr.children.length > 0) {
      curr = curr.children[curr.children.length - 1];
    }
    return curr;
  };
  const walk = (list: LegalProvision[], inAppendix = false): LegalProvision[] => {
    const out: LegalProvision[] = [];
    for (const node of list || []) {
      const codeStr = String(node.code || '').trim();
      const nodeIsAppendix =
        inAppendix || isAttachment(node) || (node.level === 'PART' && /^Phụ\s+lục\b/i.test(codeStr));
      if (node.level === 'PART' && CLIENT_ARTICLE_SCOPE_BOUNDARY_PART_RE.test(codeStr)) {
        state.scopeId += 1;
        state.seenChapterInScope = false;
        state.highestArticleNum = 0;
        state.lastValidArticle = null;
      } else if (
        node.level === 'CHAPTER' &&
        !state.seenChapterInScope &&
        /^Chương\s+(?:I|1)(?:\b|$)/i.test(codeStr) &&
        state.highestArticleNum > 0 &&
        state.highestArticleNum <= 15
      ) {
        state.scopeId += 1;
        state.seenChapterInScope = true;
        state.highestArticleNum = 0;
        state.lastValidArticle = null;
      } else if (node.level === 'CHAPTER') {
        state.seenChapterInScope = true;
      } else if (nodeIsAppendix && !inAppendix) {
        state.highestArticleNum = 0;
        state.lastValidArticle = null;
      }
      if (node.level === 'ARTICLE') {
        const currentFlatIdx = walkArticleIdx++;
        const mNum = String(node.code || '').match(/^(?:Điều|ĐIỀU)\s*(\d+)/i);
        const artNum = mNum ? parseInt(mNum[1], 10) : null;
        const headTrim = String(node.heading || '').trim();
        const bodyTrim = String(node.content || '').trim();
        const probe = headTrim || (bodyTrim !== String(node.code || '').trim() ? bodyTrim : '');
        const isNextSequential =
          !nodeIsAppendix && artNum !== null && state.highestArticleNum > 0 && artNum === state.highestArticleNum + 1;
        const startsLower = Boolean(probe) && /^(?:\p{Ll}|[,;)\]])/u.test(probe);
        const isValidSelfEffect = Boolean(probe) && CLIENT_VALID_SELF_EFFECT_ARTICLE_RE.test(probe);
        const isCrossRef =
          !isValidSelfEffect &&
          Boolean(probe) &&
          (CLIENT_STRICT_CROSS_REF_RE.test(probe) ||
            ((!isNextSequential || startsLower) && CLIENT_FALSE_ARTICLE_CONT_RE.test(probe)));
        const isBackward =
          !nodeIsAppendix && artNum !== null && state.highestArticleNum > 0 && artNum < state.highestArticleNum;
        const nextExpectedPos =
          !nodeIsAppendix && state.highestArticleNum > 0
            ? lastIndexByScopedNum.get(`${state.scopeId}:${state.highestArticleNum + 1}`)
            : undefined;
        const isForwardSpike =
          !nodeIsAppendix &&
          artNum !== null &&
          state.highestArticleNum > 0 &&
          artNum > state.highestArticleNum + 1 &&
          nextExpectedPos !== undefined &&
          nextExpectedPos > currentFlatIdx;

        // v205.8 + v205.51: Khử bản trùng Điều N chỉ trong CÙNG phạm vi văn bản
        const artKey = !nodeIsAppendix ? parseArtKey(node.code) : '';
        const bestInfo = artKey ? bestByScopedKey.get(`${state.scopeId}:${artKey}`) : undefined;
        if (!nodeIsAppendix && bestInfo && bestInfo.count > 1 && currentFlatIdx !== bestInfo.idx) {
          const curSig = normDupText(node);
          const curPrefix = curSig.slice(0, 48);
          const isDuplicateCopy =
            !curSig ||
            /:(?:h|hh):\d+$|-rescued-(?:art-)?\d+$/.test(String(node.id || '')) ||
            (curPrefix.length >= 16 && bestInfo.normSig.includes(curPrefix)) ||
            (!isCrossRef && !startsLower);
          if (isDuplicateCopy) {
            continue;
          }
        }

        if (state.lastValidArticle && (isCrossRef || isBackward || isForwardSpike)) {
          const tail = getDeepestTail(state.lastValidArticle);
          const snippet = (probe ? `${node.code} ${probe}` : node.code).replace(/\s+([.,;:])/g, '$1');
          tail.content = tail.content ? `${tail.content.trimEnd()} ${snippet}` : snippet;
          if (node.children && node.children.length > 0) {
            if (!state.lastValidArticle.children) state.lastValidArticle.children = [];
            for (const ch of node.children) {
              state.lastValidArticle.children.push({ ...ch, parentId: state.lastValidArticle.id });
            }
          }
          continue;
        }
        let healedArtHeading = node.heading;
        let healedArtContent = node.content;
        if (headTrim && bodyTrim && bodyTrim.length > headTrim.length + 3 && bodyTrim.toLowerCase().startsWith(headTrim.toLowerCase())) {
          const healedPair = healLegalNodeHeadingAndBody('ARTICLE', node.code, node.heading, node.content);
          healedArtHeading = healedPair.heading;
          healedArtContent = healedPair.body;
        }
        const cloned: LegalProvision = {
          ...node,
          heading: healedArtHeading,
          content: healedArtContent,
          children: node.children ? node.children.map((c) => ({ ...c, children: c.children ? c.children.map((p) => ({ ...p })) : [] })) : []
        };
        if (artNum !== null && artNum > state.highestArticleNum) state.highestArticleNum = artNum;
        state.lastValidArticle = cloned;
        out.push(cloned);

        // v203.72: Giải cứu toàn diện Điều kế tiếp (N+1, N+2...) bị nuốt vào thân bài/khoản cuối (xuống dòng hoặc dính cùng dòng)
        if (!nodeIsAppendix && state.highestArticleNum > 0) {
          let guard = 0;
          while (guard < 5) {
            guard += 1;
            const expectedNext = state.highestArticleNum + 1;
            if (lastIndexByScopedNum.has(`${state.scopeId}:${expectedNext}`)) break;
            const currentArt = state.lastValidArticle || cloned;
            const candidates: LegalProvision[] = [getDeepestTail(currentArt)];
            if (currentArt !== candidates[0]) candidates.push(currentArt);
            let rescuedThisPass = false;

            for (const targetNode of candidates) {
              const tailText = String(targetNode.content || '')
                .normalize('NFC')
                .replace(/(^|[\s.;!?”")\]0-9A-Za-z])Đi\s+ều(?=\s+\d+[a-z]?\b)/g, '$1Điều');
              if (!tailText) continue;
              // 1) Bị nuốt ở đầu dòng mới
              const newlineRe = new RegExp(
                `(?:^|\\n)\\s*((?:Điều|Ðiều)\\s+${expectedNext})\\s*[.:\\-–—]\\s*([^\\n]+)(?:\\n([\\s\\S]*))?$`
              );
              // 2) Bị nuốt dính cùng dòng sau dấu kết thúc câu hoặc số hiệu VB (VD: 31/2024/QH15 Đi ều 244.)
              const inlineRe = new RegExp(
                `([.!?;]|\\d+\\/\\d{4}\\/[A-ZĐ0-9-]+)\\s+((?:Điều|Ðiều)\\s+${expectedNext})\\s*[.:\\-–—]\\s*([\\p{Lu}][^\\n]*)(?:\\n([\\s\\S]*))?$`,
                'u'
              );

              const emNl = tailText.match(newlineRe);
              const emIn = !emNl ? tailText.match(inlineRe) : null;
              if (emNl && emNl.index !== undefined) {
                const beforeText = tailText.slice(0, emNl.index);
                if (!/["“]\s*$/.test(beforeText)) {
                  targetNode.content = beforeText.trimEnd();
                  const rescuedCode = emNl[1].replace(/^Ð/, 'Đ');
                  const rescued: LegalProvision = {
                    ...currentArt,
                    id: `${currentArt.id}-rescued-${expectedNext}`,
                    code: rescuedCode,
                    heading: (emNl[2] || '').trim(),
                    content: (emNl[3] || '').trim(),
                    children: []
                  };
                  state.highestArticleNum = expectedNext;
                  state.lastValidArticle = rescued;
                  out.push(rescued);
                  rescuedThisPass = true;
                  break;
                }
              } else if (emIn && emIn.index !== undefined) {
                const beforeText = tailText.slice(0, emIn.index + emIn[1].length);
                if (!/["“]\s*$/.test(beforeText)) {
                  targetNode.content = beforeText.trimEnd();
                  const rescuedCode = emIn[2].replace(/^Ð/, 'Đ');
                  const rescued: LegalProvision = {
                    ...currentArt,
                    id: `${currentArt.id}-rescued-${expectedNext}`,
                    code: rescuedCode,
                    heading: (emIn[3] || '').trim(),
                    content: (emIn[4] || '').trim(),
                    children: []
                  };
                  state.highestArticleNum = expectedNext;
                  state.lastValidArticle = rescued;
                  out.push(rescued);
                  rescuedThisPass = true;
                  break;
                }
              }
            }
            if (!rescuedThisPass) break;
          }
        }
        continue;
      }

      // v203.65: Gộp tiêu đề Chương/Mục viết hoa bị ngắt xuống content (chuẩn Unicode \p{Lu}/\p{Ll})
      let nextHeading = node.heading;
      let nextContent = node.content;
      if (
        !nodeIsAppendix && (node.level === 'CHAPTER' || node.level === 'SECTION') &&
        !/^Phụ\s+lục\b/i.test(String(node.code || '').normalize('NFC').trim())
      ) {
        const codeTrim = String(node.code || '').normalize('NFC').trim();
        const hTrim = String(node.heading || '').normalize('NFC').trim();
        let rem = String(node.content || '').normalize('NFC').trim();
        if (codeTrim && rem.toLowerCase().startsWith(codeTrim.toLowerCase())) {
          rem = rem.slice(codeTrim.length).replace(/^[\s.:\-–—]+/, '').trim();
        }
        if (hTrim && rem.toLowerCase().startsWith(hTrim.toLowerCase())) {
          rem = rem.slice(hTrim.length).replace(/^[\s.:\-–—]+/, '').trim();
        }
        if (
          rem &&
          rem.length <= 260 &&
          /\p{Lu}/u.test(rem) &&
          !/\p{Ll}/u.test(rem) &&
          !/^["“]/.test(rem) &&
          !/[.;:!?]$/.test(rem) &&
          !/\b(?:ĐIỀU|CHƯƠNG|MỤC)\s+\d+/i.test(rem)
        ) {
          const merged = (hTrim ? `${hTrim} ${rem}` : rem).replace(/\s+/g, ' ').trim();
          nextHeading = merged;
          nextContent = merged;
        }
      }

      // v204.0: Giải cứu Điều kế tiếp (N+1) nếu bị dính trực tiếp vào thân Chương/Mục trước khi vào danh sách children
      let rescuedFromContainer: LegalProvision | null = null;
      if (!nodeIsAppendix && (node.level === 'CHAPTER' || node.level === 'SECTION') && nextContent) {
        const expectedInContainer = state.highestArticleNum + 1;
        if (!lastIndexByScopedNum.has(`${state.scopeId}:${expectedInContainer}`)) {
        const containerText = String(nextContent).normalize('NFC');
        const cRe = new RegExp(
          `(?:^|\\n|[.!?;]\\s+)\\s*((?:Điều|Ðiều)\\s+${expectedInContainer})\\s*[.:\\-–—]\\s*([^\\n]+)(?:\\n([\\s\\S]*))?$`
        );
        const cm = containerText.match(cRe);
        if (cm && cm.index !== undefined) {
          nextContent = containerText.slice(0, cm.index).trimEnd();
          const rCode = cm[1].replace(/^Ð/, 'Đ');
          rescuedFromContainer = {
            ...node,
            id: `${node.id}-rescued-art-${expectedInContainer}`,
            level: 'ARTICLE',
            code: rCode,
            heading: (cm[2] || '').trim(),
            content: (cm[3] || '').trim(),
            children: []
          };
          state.highestArticleNum = expectedInContainer;
          state.lastValidArticle = rescuedFromContainer;
        }
        }
      }
      const nextChildren = node.children && node.children.length > 0 ? walk(node.children, nodeIsAppendix) : [];
      out.push({
        ...node,
        heading: nextHeading,
        content: nextContent,
        children: rescuedFromContainer ? [rescuedFromContainer, ...nextChildren] : nextChildren
      });
    }
    return out;
  };
  const isClosingFooterProvision = (n: LegalProvision): boolean => {
    const c = nfc(n.code).trim();
    const h = nfc(n.heading).trim();
    return /^Phần\s+kết\s+thúc$/i.test(c) || /^Nơi\s+nhận\s*&\s*Chữ\s+ký/i.test(h);
  };

  const isGenuineAttachedDocumentNode = (n: LegalProvision): boolean => {
    const c = nfc(n.code).trim();
    const h = nfc(n.heading).trim();
    // Chặn lỗi cũ nhận nhầm "quy định như sau:" thành PART code="QUY ĐỊNH" + heading="như sau:"
    if (/^QUY\s+ĐỊNH$/i.test(c) && /^như\s+sau\s*:?$/i.test(h)) return false;
    if (/^(?:Phụ\s+lục|PHỤ\s+LỤC|BÁO\s+CÁO|Báo\s+cáo|BIỂU\s+MẪU|Biểu\s+mẫu|MẪU\s+SỐ|Mẫu\s+số|QUY\s+CHẾ|ĐIỀU\s+LỆ|NỘI\s+QUY|DANH\s+MỤC|BẢNG\s+GIÁ|CHƯƠNG\s+TRÌNH|KẾ\s+HOẠCH|ĐỀ\s+ÁN|HƯỚNG\s+DẪN)\b/u.test(c)) {
      return true;
    }
    if (/^\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+/i.test(h)) return true;
    return false;
  };

  const serializeMisparsedFootnoteNode = (n: LegalProvision): string => {
    const linesOut: string[] = [];
    const c = nfc(n.code).trim();
    const h = nfc(n.heading).trim();
    const body = nfc(n.content || '').trim();
    if (n.level === 'PART' && /^QUY\s+ĐỊNH$/i.test(c) && /^như\s+sau\s*:?$/i.test(h)) {
      linesOut.push('quy định như sau:');
      if (body && body.toLowerCase() !== h.toLowerCase()) {
        linesOut.push(body);
      }
    } else if (n.level === 'ARTICLE') {
      const codeClean = c.endsWith('.') ? c : `${c}.`;
      const headerLine = h && h.toLowerCase() !== c.toLowerCase() ? `${codeClean} ${h}` : codeClean;
      linesOut.push(headerLine);
      if (body && body.toLowerCase() !== c.toLowerCase() && body.toLowerCase() !== h.toLowerCase()) {
        linesOut.push(body);
      }
    } else if (n.level === 'CLAUSE') {
      const numMatch = c.match(/(\d+)/);
      const prefix = numMatch ? `${numMatch[1]}. ` : '';
      const textBody = body || h;
      if (textBody) {
        linesOut.push(textBody.startsWith(prefix.trim()) ? textBody : `${prefix}${textBody}`);
      }
    } else if (n.level === 'POINT') {
      const ptMatch = c.match(/^Điểm\s+([a-zđ]\d*)/i);
      const prefix = ptMatch ? `${ptMatch[1]}) ` : '';
      const textBody = body || h;
      if (textBody) {
        linesOut.push(textBody.startsWith(prefix.trim()) ? textBody : `${prefix}${textBody}`);
      }
    } else {
      if (h && h.toLowerCase() !== c.toLowerCase()) linesOut.push(`${c} ${h}`.trim());
      if (body && body.toLowerCase() !== h.toLowerCase()) linesOut.push(body);
    }
    if (n.children && n.children.length > 0) {
      for (const ch of n.children) {
        const serializedChild = serializeMisparsedFootnoteNode(ch);
        if (serializedChild) linesOut.push(serializedChild);
      }
    }
    return linesOut.filter(Boolean).join('\n');
  };

  // Gộp lại các Điều/Phần bị parser cũ tách nhầm nằm bên trong chú thích [1]..[N] sau Phần kết thúc
  // (hiệu lực ngay cho các VBHN đã lưu trong DB như 190/2026/VBHN-LQ-VPQH, vẫn giữ nguyên Phụ lục / Báo cáo thật phía sau)
  const coalescePostFooterFootnotes = (list: LegalProvision[]): LegalProvision[] => {
    const out: LegalProvision[] = [];
    for (let i = 0; i < list.length; i++) {
      const cur = list[i];
      if (!isClosingFooterProvision(cur)) {
        out.push(cur);
        continue;
      }
      let mergedContent = cur.content || '';
      const hasFooterFootnotes = /(?:^|\s)\[\d{1,3}\]\s+\S/.test(mergedContent);
      const nextNode = list[i + 1];
      const nextLooksLikeMisparsedFootnote =
        Boolean(nextNode) &&
        !isGenuineAttachedDocumentNode(nextNode) &&
        (hasFooterFootnotes ||
          /^\[\d{1,3}\]\s+\S/.test(nfc(nextNode.content || '').trim()) ||
          (/^QUY\s+ĐỊNH$/i.test(nfc(nextNode.code).trim()) && /^như\s+sau\s*:?$/i.test(nfc(nextNode.heading).trim())));

      if (!nextLooksLikeMisparsedFootnote) {
        out.push(cur);
        continue;
      }

      const absorbedChunks: string[] = [];
      let j = i + 1;
      while (j < list.length && !isGenuineAttachedDocumentNode(list[j]) && !isClosingFooterProvision(list[j])) {
        const serialized = serializeMisparsedFootnoteNode(list[j]);
        if (serialized) absorbedChunks.push(serialized);
        j++;
      }
      if (absorbedChunks.length > 0) {
        mergedContent = `${mergedContent.trimEnd()}\n${absorbedChunks.join('\n')}`.trim();
      }
      out.push({ ...cur, content: mergedContent });
      i = j - 1;
    }
    return out;
  };

  return coalescePostFooterFootnotes(walk(nodes, false));
}

export function LegalDocumentViewerClient({
  doc,
  safeTitle,
  docTypeLabel,
  validityLabel,
  canonicalPath,
  docxDownloadUrl,
  autoOpenAi = false
}: LegalDocumentViewerClientProps) {
  const [aiOpen, setAiOpen] = useState(autoOpenAi);
  const [clusterOpen, setClusterOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [clusters, setClusters] = useState<LegalCluster[]>([]);
  const [viewMode, setViewMode] = useState<'tree' | 'word' | 'original'>('word');
  const [isStaffOrAdmin, setIsStaffOrAdmin] = useState(false);
  useEffect(() => {
    setIsStaffOrAdmin(isStaffOrAdminSession());
  }, []);
  const [hints,setHints]=useState<PageHint[]>([]);
  const [pdfPage,setPdfPage]=useState(1);
  const anchor=useRef<{id:string;page:number}|null>(null);
  useEffect(()=>{anchor.current=null;setHints([]);setPdfPage(1);},[doc.id,doc.corpusRevision]);
  const [wordFontSize, setWordFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [docFilter, setDocFilter] = useState('');
  const [inlineSearchOpen, setInlineSearchOpen] = useState(false);
  const [floatingSearchOpen, setFloatingSearchOpen] = useState(false);
  const docBodyRef = useRef<HTMLDivElement | null>(null);
  const [domMatches, setDomMatches] = useState<
    Array<{ idx: number; contextTitle: string; before: string; match: string; after: string }>
  >([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [findPreviewOpen, setFindPreviewOpen] = useState(true);
  const [docHeaderVisible, setDocHeaderVisible] = useState(true);
  const [docScrolledPastTop, setDocScrolledPastTop] = useState(false);
  const [recentSessions, setRecentSessions] = useState<RecentDocSession[]>([]);
  const [sessionsDrawerOpen, setSessionsDrawerOpen] = useState(false);
  const sessionsDrawerAnim = useAnimatedPresence(sessionsDrawerOpen, 280);
  const [sessionsDrawerVisualOpen, setSessionsDrawerVisualOpen] = useState(false);
  const [sessionsTabTopPct, setSessionsTabTopPct] = useState<number>(19);
  const [sessionsTabDragging, setSessionsTabDragging] = useState(false);
  const [fullViewportH, setFullViewportH] = useState<number>(0);
  const [keyboardShiftY, setKeyboardShiftY] = useState<number>(0);

  // v205.82: Khóa chiều cao màn hình gốc và trượt mượt nút Phiên lên khi mở bàn phím (không bị giật nhảy chỗ)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const baseH = window.innerHeight || 800;
    setFullViewportH(baseH);
    const vv = window.visualViewport;
    if (!vv) return;
    const onViewportResize = () => {
      const currentH = vv.height || window.innerHeight;
      const diff = baseH - currentH;
      if (diff > 120) {
        const tabY = (sessionsTabTopPct / 100) * baseH;
        const maxVisibleY = Math.max(56, currentH - 72);
        const shift = tabY > maxVisibleY ? -(tabY - maxVisibleY) : -Math.min(24, Math.round(diff * 0.08));
        setKeyboardShiftY(Math.round(shift));
      } else {
        setKeyboardShiftY(0);
      }
    };
    vv.addEventListener('resize', onViewportResize);
    return () => vv.removeEventListener('resize', onViewportResize);
  }, [sessionsTabTopPct]);
  const [inlineSearchOutOfView, setInlineSearchOutOfView] = useState(false);

  // v205.75: Khôi phục vị trí kéo lên/xuống của nút Phiên tra cứu cạnh trái
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = Number(window.localStorage.getItem('nlaws_sessions_tab_top_pct_v1'));
      if (Number.isFinite(saved) && saved >= 10 && saved <= 82) {
        setSessionsTabTopPct(saved);
      }
    } catch {}
  }, []);

  const handleSessionsTabPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    const btn = e.currentTarget;
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {}
    const startY = e.clientY;
    const startTopPct = sessionsTabTopPct;
    let moved = false;
    let latestPct = startTopPct;

    // v205.76 + vN06a: Khóa Pull-to-Refresh khi kéo nút Phiên (không gắn touchmove preventDefault lên window)
    const htmlEl = document.documentElement;
    htmlEl.classList.add('nlaws-modal-locked');
    try {
      const w = window as any;
      w.AndroidBridge?.setPullToRefreshEnabled?.(false);
      w.NLawsAndroid?.setPullToRefreshEnabled?.(false);
    } catch {}

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) > 6) {
        moved = true;
        setSessionsTabDragging(true);
      }
      if (moved) {
        const vh = Math.max(320, window.innerHeight || 700);
        const nextPct = Math.min(82, Math.max(10, startTopPct + (dy / vh) * 100));
        latestPct = Math.round(nextPct * 10) / 10;
        setSessionsTabTopPct(latestPct);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (!document.body.dataset.nlawsModalOpen) {
        htmlEl.classList.remove('nlaws-modal-locked');
        try {
          const w = window as any;
          w.AndroidBridge?.setPullToRefreshEnabled?.(true);
          w.NLawsAndroid?.setPullToRefreshEnabled?.(true);
        } catch {}
      }
      setSessionsTabDragging(false);
    };

    const onUp = () => {
      cleanup();
      if (moved) {
        try {
          window.localStorage.setItem('nlaws_sessions_tab_top_pct_v1', String(latestPct));
        } catch {}
      } else {
        setSessionsDrawerOpen(true);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
  };

  // v205.74: Double-rAF GPU slide-in/out giúp ngăn kéo trượt từ cạnh trái mượt 120fps trên mọi trình duyệt mobile
  useEffect(() => {
    if (!sessionsDrawerOpen) {
      setSessionsDrawerVisualOpen(false);
      return;
    }
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setSessionsDrawerVisualOpen(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [sessionsDrawerOpen]);

  // v205.73: Tự động lưu phiên xem văn bản hiện tại (tối đa 10 phiên, tự ghi đè phiên cũ)
  useEffect(() => {
    if (!doc.docNumber) return;
    const updated = recordRecentDocSession({
      docNumber: doc.docNumber,
      title: safeTitle || doc.title || doc.docNumber,
      docType: doc.docType,
      validityStatus: doc.validityStatus,
      href: canonicalPath
    });
    setRecentSessions(updated);
  }, [doc.docNumber, doc.title, doc.docType, doc.validityStatus, safeTitle, canonicalPath]);

  // v205.73: Vuốt từ cạnh trái màn hình trên Mobile/Tablet để mở ngăn kéo 10 phiên tra cứu
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let startX = -1;
    let startY = -1;
    const onTouchStart = (e: TouchEvent) => {
      if (window.innerWidth >= 1280 || e.touches.length !== 1) {
        startX = -1;
        return;
      }
      const t = e.touches[0];
      if (t.clientX <= 26) {
        startX = t.clientX;
        startY = t.clientY;
      } else {
        startX = -1;
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (startX < 0 || e.changedTouches.length === 0) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - startX;
      const dy = Math.abs(t.clientY - startY);
      startX = -1;
      if (dx >= 56 && dy < 48) {
        setSessionsDrawerOpen(true);
      }
    };
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  useEffect(() => {
    const onHeaderState = (e: Event) => {
      const detail = (e as CustomEvent<{ hidden?: boolean; scrolled?: boolean }>).detail;
      setDocHeaderVisible(!detail?.hidden);
      setDocScrolledPastTop(Boolean(detail?.scrolled));
    };
    window.addEventListener('nlaws-doc-header-state', onHeaderState);
    return () => window.removeEventListener('nlaws-doc-header-state', onHeaderState);
  }, []);
  const [collapsedSet, setCollapsedSet] = useState<Set<string>>(() => new Set());

  const [timeline, setTimeline] = useState<DocumentTimelineResponse | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [asOfDate, setAsOfDate] = useState<string>(() => doc.validityAssessment?.day || vietnamDay());
  const [compactReader,setCompactReader]=useState(false);
  const provisions=useMemo(()=>presentationAttachments(healFalsePositiveArticlesOnClient(projectEquationText(doc, readerTree(doc.provisions || [])))),[doc]);
  const equations=useMemo(()=>sourceEquations(doc, provisions),[doc, provisions]);
  const warnings=useMemo(()=>{
    const found=new Set<string>();
    function visit(list:LegalProvision[]){
      for(const n of list){
        for(const note of layoutWarnings(n.content || ''))found.add(note);
        if(n.children)visit(n.children);
      }
    }
    visit(provisions);
    return [...found];
  },[provisions]);
  const displayDay=(d:string)=>d.slice(0,10).split('-').reverse().join('/');
  const assessment=doc.validityAssessment;
  const [asOfResult, setAsOfResult] = useState<{
    asOfDate: string;
    documentStatusAtDate: ValidityStatus;
    explanation: string;
    partialDates?:Array<{text:string}>;
    provisionStatuses?:Array<{provisionId:string;statusAtDate:ValidityStatus}>;
  } | null>(null);
  const [checkingAsOf, setCheckingAsOf] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [watchedDoc, setWatchedDoc] = useState(false);
  const [watchNotice, setWatchNotice] = useState('');
  const [docNotes, setDocNotes] = useState<ProvisionPersonalNote[]>([]);
  const [notesPanelOpen, setNotesPanelOpen] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);
  const [copiedProvId, setCopiedProvId] = useState<string | null>(null);
  const [editingNoteNode, setEditingNoteNode] = useState<LegalProvision | null>(null);
  const [draftNoteText, setDraftNoteText] = useState('');
  const [draftNoteColor, setDraftNoteColor] = useState<ProvisionHighlightColor>('amber');

  const notesByProvId = useMemo(() => {
    const m = new Map<string, ProvisionPersonalNote>();
    docNotes.forEach((n) => m.set(n.provisionId, n));
    return m;
  }, [docNotes]);

  // v205.90: Đánh số thứ tự [Note 1], [Note 2]... theo đúng trình tự xuất hiện trong văn bản
  const noteIndexByProvId = useMemo(() => {
    const idxMap = new Map<string, number>();
    if (notesByProvId.size === 0) return idxMap;
    let counter = 1;
    const walk = (nodes: LegalProvision[]) => {
      for (const n of nodes || []) {
        if (notesByProvId.has(n.id) && !idxMap.has(n.id)) {
          idxMap.set(n.id, counter++);
        }
        if (n.children && n.children.length > 0) walk(n.children);
      }
    };
    walk(doc.provisions || []);
    docNotes.forEach((n) => {
      if (!idxMap.has(n.provisionId)) {
        idxMap.set(n.provisionId, counter++);
      }
    });
    return idxMap;
  }, [doc.provisions, docNotes, notesByProvId]);

  useEffect(() => {
    setSavedOffline(isDocumentSavedOffline(doc.id || doc.docNumber));
    setWatchedDoc(isDocWatched(doc.docNumber));
    setDocNotes(listNotesForDoc(doc.docNumber));
    const syncWatchState = () => {
      setWatchedDoc(isDocWatched(doc.docNumber));
    };
    window.addEventListener('nlaws-watchlist-changed', syncWatchState);
    window.addEventListener('nlaws-auth-changed', syncWatchState);
    return () => {
      window.removeEventListener('nlaws-watchlist-changed', syncWatchState);
      window.removeEventListener('nlaws-auth-changed', syncWatchState);
    };
  }, [doc.id, doc.docNumber]);

  const handleCopyProvisionCitation = (node: LegalProvision) => {
    const text = buildStandardCitationText({
      docNumber: doc.docNumber,
      docTitle: safeTitle || doc.title,
      provisionCode: nfc(node.code),
      effectiveDate: doc.effectiveDate,
      canonicalPath
    });
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedProvId(node.id);
    setTimeout(() => setCopiedProvId((cur) => (cur === node.id ? null : cur)), 1800);
  };

  const handleOpenNoteEditor = (node: LegalProvision) => {
    const existing = notesByProvId.get(node.id);
    setEditingNoteNode(node);
    setDraftNoteText(existing?.note || '');
    setDraftNoteColor(existing?.color || 'amber');
  };

  const isSmartSaved = watchedDoc || savedOffline;

  const handleSaveNote = () => {
    if (!editingNoteNode) return;
    const updated = saveProvisionNote({
      docNumber: doc.docNumber,
      provisionId: editingNoteNode.id,
      provisionCode: nfc(editingNoteNode.code),
      heading: editingNoteNode.heading ? nfc(editingNoteNode.heading) : undefined,
      note: draftNoteText,
      color: draftNoteColor
    });
    setDocNotes(updated);
    setEditingNoteNode(null);

    let autoCachedNow = false;
    if (!savedOffline) {
      const ok = saveDocumentOffline(doc, canonicalPath, safeTitle);
      if (ok) {
        setSavedOffline(true);
        autoCachedNow = true;
      }
    }
    const syncState = getCloudSyncStatus().state;
    emitActionToast({
      title: 'Đã lưu ghi chú điều luật',
      tone: 'success',
      steps: [
        autoCachedNow ? 'Lưu ghi chú & tự lưu toàn văn đọc Offline' : 'Cập nhật ghi chú vào văn bản',
        syncState === 'guest'
          ? 'Lưu trên thiết bị (đăng nhập để đồng bộ Cloud)'
          : 'Tự động đồng bộ Cloud lên các thiết bị'
      ]
    });
  };

  const handleDeleteNote = (provisionId: string) => {
    setDocNotes(deleteProvisionNote(doc.docNumber, provisionId));
    if (editingNoteNode?.id === provisionId) {
      setEditingNoteNode(null);
    }
  };

  const handleExportNotesMd = () => {
    if (docNotes.length === 0) return;
    const md = buildNotesMarkdownExport(doc.docNumber, safeTitle || doc.title, docNotes);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const noteBase = `Ghi chú - ${doc.title || doc.docNumber}`
      .replace(/[\\/]+/g, '-')
      .replace(/[:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    a.download = `${noteBase || 'Ghi-chu-van-ban'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    emitActionToast({
      title: 'Đã xuất file ghi chú (.md)',
      tone: 'success',
      steps: [`Đóng gói ${docNotes.length} ghi chú của ${doc.docNumber}`]
    });
  };

  const handleToggleSmartSave = () => {
    const key = doc.id || doc.docNumber;
    const syncState = getCloudSyncStatus().state;

    if (isSmartSaved) {
      if (watchedDoc) {
        const res = toggleWatchedDoc({
          docNumber: doc.docNumber,
          documentId: doc.id,
          title: safeTitle || doc.title,
          docType: doc.docType,
          canonicalPath
        });
        setWatchedDoc(res.watched);
      }
      if (savedOffline) {
        removeDocumentOffline(key);
        setSavedOffline(false);
      }
      setWatchNotice('');
      emitActionToast({
        title: `Đã bỏ lưu ${doc.docNumber}`,
        tone: 'info',
        steps: [
          'Dừng theo dõi biến động hiệu lực',
          'Xóa bản lưu đọc Offline khỏi thiết bị'
        ]
      });
      return;
    }

    // Unified 3-in-1 save: Watchlist + Offline Cache + Automatic Cloud Sync
    const offlineOk = savedOffline ? true : saveDocumentOffline(doc, canonicalPath, safeTitle);
    setSavedOffline(offlineOk);

    let limitHit = false;
    if (!watchedDoc) {
      const res = toggleWatchedDoc({
        docNumber: doc.docNumber,
        documentId: doc.id,
        title: safeTitle || doc.title,
        docType: doc.docType,
        canonicalPath
      });
      if (res.limitReached) {
        limitHit = true;
        setWatchNotice(`Gói Free theo dõi tối đa ${FREE_WATCHLIST_LIMIT} VBPL. Văn bản vẫn được lưu đọc Offline.`);
        setTimeout(() => setWatchNotice(''), 4500);
      } else {
        setWatchedDoc(res.watched);
        setWatchNotice('');
      }
    }

    if (limitHit) {
      emitActionToast({
        title: `Đã lưu đọc Offline (${doc.docNumber})`,
        tone: 'warning',
        steps: [
          'Đã lưu toàn văn đọc khi mất mạng',
          `Danh sách theo dõi đạt giới hạn Free (${FREE_WATCHLIST_LIMIT} VB)`
        ]
      });
      return;
    }

    emitActionToast({
      title: `Đã lưu văn bản ${doc.docNumber}`,
      tone: 'success',
      steps: [
        'Bật theo dõi biến động hiệu lực',
        'Lưu toàn văn để đọc Offline',
        syncState === 'guest'
          ? 'Lưu trên thiết bị (đăng nhập để đồng bộ Cloud)'
          : 'Tự động đồng bộ Cloud lên các thiết bị'
      ]
    });
  };

  useEffect(() => {
    let cancelled = false;
    if (!doc.docNumber) return;
    fetchClustersByDocument(doc.docNumber)
      .then((res) => {
        if (!cancelled && Array.isArray(res?.clusters)) {
          setClusters(res.clusters);
        }
      })
      .catch(() => {});
    fetchDocumentTimeline(doc.id || doc.docNumber)
      .then((res) => {
        if (!cancelled && res && Array.isArray(res.events)) {
          setTimeline(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.docNumber]);

  async function handleCheckValidityAtDate(targetDate: string) {
    if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) return;
    setAsOfDate(targetDate);
    setAsOfResult(null);
    setCheckingAsOf(true);
    try {
      const res = await fetchDocumentValidityAtDate(doc.id || doc.docNumber, targetDate);
      setAsOfResult(res);
    } catch {
      setAsOfResult(null);
    } finally {
      setCheckingAsOf(false);
    }
  }


  const tocFlags=useMemo(()=>{
    const labels=new Map<string,string>();
    const selected=new Map(asOfResult?.provisionStatuses?.map(p=>[p.provisionId,p.statusAtDate]));
    function collect(nodes:LegalProvision[]){
      for(const n of nodes){
        const status=selected.get(n.id) || n.validityStatus;
        if(n.level==='ARTICLE' && status && status!==(asOfResult?.documentStatusAtDate || doc.validityStatus))
          labels.set(n.id,VALIDITY_STATUS_LABELS[status]);
        if(n.children)collect(n.children);
      }
    }
    collect(provisions);
    return labels;
  },[doc.validityStatus,provisions,asOfResult]);
  const totalArticles = useMemo(() => countArticles(provisions), [provisions]);
  const truncatedGazetteMarker = useMemo(() => detectTruncatedGazette(provisions), [provisions]);
  // v203.39: Lọc sạch tiêu đề dính rác cào tự động (VD: "Luật số: 40/2026/QH16 — Hà Nội, ngày 20 tháng 11 năm 2026 LUẬT XỬ LÝ...")
  // và tự hiệu chỉnh nhãn loại văn bản nếu DB gắn nhầm HIẾN PHÁP cho Luật/Nghị định/Thông tư
  const preambleRawText = useMemo(() => {
    const pNode = provisions.find(
      (n) =>
        /^Phần\s+mở\s+đầu$/i.test(String(n.code || '').trim()) ||
        /^Căn\s+cứ\s+ban\s+hành$/i.test(String(n.heading || '').trim())
    );
    return nfc(pNode?.content || '');
  }, [provisions]);

  const officialHeader = useMemo(
    () =>
      resolveOfficialDocumentHeader({
        docNumber: doc.docNumber,
        docType: doc.docType,
        fallbackDocTypeLabel: docTypeLabel,
        location: doc.location,
        enactingAuthority: doc.enactingAuthority,
        metadataTitle: safeTitle,
        issuingBody: doc.issuingBody,
        issueDate: doc.issueDate,
        rawHeaderText: preambleRawText
      }),
    [doc.docNumber, doc.docType, doc.issuingBody, doc.issueDate, doc.location, doc.enactingAuthority, docTypeLabel, preambleRawText, safeTitle]
  );

  const nfcTitle = officialHeader.displayTitle || nfc(safeTitle);
  const effectiveDocTypeLabel = officialHeader.docTypeLabel;
  const wordSubtitle = officialHeader.subtitle;
  const headerDateLine = officialHeader.formattedDateLine;
  const nfcIssuingBody = nfc(doc.issuingBody || 'QUỐC HỘI');

  const filteredProvisions = provisions;

  const exactScrollTimerRef = useRef<number | null>(null);
  const exactScrollCleanupRef = useRef<number | null>(null);

  // v205.84: Nhảy thẳng 1 lần trúng đích (vượt lỗi ước lượng chiều cao của content-visibility: auto trên văn bản dài)
  const scrollExactToElement = useCallback(
    (el: HTMLElement | null, align: 'start' | 'center' = 'center', immediate=false) => {
      if (!el || typeof window === 'undefined') return;
      const bodyEl = docBodyRef.current;
      if (exactScrollTimerRef.current) window.clearTimeout(exactScrollTimerRef.current);
      if (exactScrollCleanupRef.current) window.clearTimeout(exactScrollCleanupRef.current);

      if (bodyEl) {
        bodyEl.classList.add('nlaws-doc-exact-scroll');
        // Ép trình duyệt đo chiều cao thật 1 lần trước khi tính tọa độ cuộn
        void bodyEl.offsetHeight;
      }

      const desiredTop =
        align === 'center' ? Math.round(window.innerHeight * 0.36) : 84;
      const rect = el.getBoundingClientRect();
      const targetY = Math.max(0, Math.round(window.scrollY + rect.top - desiredTop));
      window.scrollTo({ top: targetY, behavior: immediate?'instant':'smooth' });

      // Kiểm tra lại sau khi cuộn xong để đảm bảo sai số = 0px
      exactScrollTimerRef.current = window.setTimeout(() => {
        const afterRect = el.getBoundingClientRect();
        if (Math.abs(afterRect.top - desiredTop) > 24) {
          const correctedY = Math.max(0, Math.round(window.scrollY + afterRect.top - desiredTop));
          window.scrollTo({ top: correctedY, behavior: 'instant' });
        }
      }, 360);

      exactScrollCleanupRef.current = window.setTimeout(() => {
        bodyEl?.classList.remove('nlaws-doc-exact-scroll');
      }, 650);
    },
    []
  );

  // Phase 4.4 + vN06a: Deep-link trực tiếp tới đúng Điều/Khoản qua ?dieu=47&khoan=2 hoặc #dieu-47
  useEffect(() => {
    if (typeof window === 'undefined' || !Array.isArray(doc.provisions)) return;
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('dieu') || params.get('provision') || '').trim();
    const clauseQuery = params.get('khoan')?.trim() || '';
    const hashMatch = window.location.hash.match(/^#dieu-(\d+[a-zđ]?)$/i);
    const artDigits = fromQuery.match(/(\d+[a-zđ]?)/i)?.[1] || hashMatch?.[1] || '';
    const targetArt = artDigits.toLowerCase();
    if (!targetArt) return;

    const escapedArt = targetArt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const targetRe = new RegExp(`^Điều\\s+${escapedArt}(?:\\s|[.:]|$)`, 'i');
    const clauseRe = clauseQuery
      ? new RegExp(`^(?:Khoản\\s+)?${clauseQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|[.:]|$)`, 'i')
      : null;

    let foundArticle: LegalProvision | null = null;
    let foundClauseId: string | null = null;
    const walk = (nodes: LegalProvision[]) => {
      for (const n of nodes || []) {
        if (foundArticle) return;
        if (targetRe.test(nfc(n.code).trim())) {
          foundArticle = n;
          if (clauseRe && Array.isArray(n.children)) {
            const matchedChild = n.children.find(
              (c) => clauseRe.test(nfc(c.code).trim()) || clauseRe.test(nfc(c.content).trim())
            );
            if(matchedChild){
              const point=params.get('diem')?.trim().toLowerCase();
              const exact=point && matchedChild.children?.find(p=>p.level==='POINT' &&
                p.code.toLowerCase().replace(/^điểm\s+/u,'').match(/^[a-zđ]\d*/u)?.[0]===point);
              foundClauseId=exact?exact.id:matchedChild.id;
            }
          }
          return;
        }
        if (n.children && n.children.length > 0) walk(n.children);
      }
    };
    walk(provisions);
    const targetId = foundClauseId || (foundArticle as LegalProvision | null)?.id || null;
    if (!targetId) return;

    const timer = window.setTimeout(() => {
      const el =
        document.getElementById(`prov-${targetId}`) ||
        (foundArticle ? document.getElementById(`prov-${(foundArticle as LegalProvision).id}`) : null);
      if (!el) return;
      scrollExactToElement(el,'start',true);
      el.classList.add('ring-2', 'ring-[#1D4ED8]', 'ring-offset-2');
      window.setTimeout(() => {
        el.classList.remove('ring-2', 'ring-[#1D4ED8]', 'ring-offset-2');
      }, 2600);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [doc.id, provisions,scrollExactToElement]);



  const activateFindMark = useCallback((targetIdx: number, scroll = true) => {
    const container = docBodyRef.current;
    if (!container) return;
    const marks = Array.from(container.querySelectorAll<HTMLElement>('mark[data-nlaws-find-idx]'));
    if (marks.length === 0) return;
    const safeIdx = ((targetIdx % marks.length) + marks.length) % marks.length;
    marks.forEach((m, i) => {
      if (i === safeIdx) m.classList.add('nlaws-find-mark-active');
      else m.classList.remove('nlaws-find-mark-active');
    });
    setActiveMatchIdx(safeIdx);
    if (scroll && marks[safeIdx]) {
      scrollExactToElement(marks[safeIdx], 'center');
    }
  }, [scrollExactToElement]);

  // v205.80: React-safe DOM TreeWalker highlight + context preview extraction (Word & Tree modes)
  useEffect(() => {
    const container = docBodyRef.current;
    if (!container) return;

    const unwrapAllMarks = () => {
      const existing = container.querySelectorAll('mark[data-nlaws-find-idx]');
      existing.forEach((mark) => {
        const parent = mark.parentNode;
        if (!parent) return;
        parent.replaceChild(document.createTextNode(mark.textContent || ''), mark);
        parent.normalize();
      });
    };

    unwrapAllMarks();

    const rawQ = docFilter.trim();
    if (!rawQ) {
      setDomMatches([]);
      setActiveMatchIdx(0);
      return;
    }

    const escaped = rawQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'gi');
    const textNodes: Text[] = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        const tag = parent.tagName;
        if (
          tag === 'SCRIPT' ||
          tag === 'STYLE' ||
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'BUTTON' ||
          parent.closest('.nlaws-no-find')
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue && node.nodeValue.trim().length > 0
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      }
    });

    let current: Node | null;
    while ((current = walker.nextNode())) {
      textNodes.push(current as Text);
    }

    const found: Array<{ idx: number; contextTitle: string; before: string; match: string; after: string }> = [];
    const MAX_MATCHES = 500;

    for (const textNode of textNodes) {
      if (found.length >= MAX_MATCHES) break;
      const text = textNode.nodeValue || '';
      regex.lastIndex = 0;
      const matches: Array<{ start: number; end: number; text: string }> = [];
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        if (m[0].length === 0) break;
        matches.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
        if (found.length + matches.length >= MAX_MATCHES) break;
      }
      if (matches.length === 0) continue;

      // Determine nearest Điều/Khoản context label
      const provEl = textNode.parentElement?.closest('[id^="prov-"]') as HTMLElement | null;
      let contextTitle = 'Nội dung văn bản';
      if (provEl) {
        const headingEl = provEl.querySelector('h2, h3, h4, strong, .font-bold');
        const headingText = (headingEl?.textContent || provEl.textContent || '').trim().replace(/\s+/g, ' ');
        if (headingText) {
          contextTitle = headingText.length > 56 ? `${headingText.slice(0, 56)}…` : headingText;
        }
      }

      const frag = document.createDocumentFragment();
      let lastPos = 0;
      for (const hit of matches) {
        if (hit.start > lastPos) {
          frag.appendChild(document.createTextNode(text.slice(lastPos, hit.start)));
        }
        const idx = found.length;
        const mark = document.createElement('mark');
        mark.setAttribute('data-nlaws-find-idx', String(idx));
        mark.className = idx === 0 ? 'nlaws-find-mark nlaws-find-mark-active' : 'nlaws-find-mark';
        mark.textContent = hit.text;
        frag.appendChild(mark);

        const bStart = Math.max(0, hit.start - 34);
        const aEnd = Math.min(text.length, hit.end + 44);
        found.push({
          idx,
          contextTitle,
          before: (bStart > 0 ? '…' : '') + text.slice(bStart, hit.start),
          match: hit.text,
          after: text.slice(hit.end, aEnd) + (aEnd < text.length ? '…' : '')
        });
        lastPos = hit.end;
      }
      if (lastPos < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastPos)));
      }
      textNode.parentNode?.replaceChild(frag, textNode);
    }

    setDomMatches(found);
    setActiveMatchIdx(0);
    // v205.82: Không tự scrollIntoView khi đang gõ để tránh trang nhảy lộn xộn; chỉ nhảy khi bấm ‹ › / Enter / dòng Preview

    return () => {
      unwrapAllMarks();
    };
  }, [docFilter, viewMode, provisions]);

  function toggleNode(id: string) {
    setCollapsedSet((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function collapseAll() {
    setCollapsedSet(new Set(collectCollapsibleIds(provisions)));
  }

  function collapseToArticles() {
    setCollapsedSet(new Set(collectCollapsibleIds(provisions, new Set(['ARTICLE', 'CLAUSE']))));
  }

  function expandAll() {
    setCollapsedSet(new Set());
  }

  const readProgressPctRef = useRef(0);
  const pcReadProgressTextRef = useRef<HTMLSpanElement | null>(null);
  const pcReadProgressBarRef = useRef<HTMLDivElement | null>(null);
  const mobileTocProgressRef = useRef<HTMLSpanElement | null>(null);
  const drawerReadProgressRef = useRef<HTMLSpanElement | null>(null);
  const fabClusterRef = useRef<HTMLDivElement | null>(null);
  const fabFooterLiftRef = useRef<HTMLDivElement | null>(null);

  // v205.96c: Tự đẩy cụm nút tính năng nổi (+ / ↑ / 🔍) lên khi cuộn tới footer (100% GPU translate3d, 0 rerender)
  useEffect(() => {
    const syncFabLift = () => {
      const el = fabFooterLiftRef.current;
      if (!el) return;
      const footer = document.getElementById('nlaws-doc-footer');
      if (!footer) {
        el.style.transform = 'translate3d(0px, 0px, 0px)';
        return;
      }
      const rect = footer.getBoundingClientRect();
      const overlap = Math.max(0, Math.ceil(window.innerHeight - rect.top));
      el.style.transform = overlap > 0 ? `translate3d(0px, -${overlap}px, 0px)` : 'translate3d(0px, 0px, 0px)';
    };
    syncFabLift();
    window.addEventListener('scroll', syncFabLift, { passive: true });
    window.addEventListener('resize', syncFabLift, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncFabLift);
      window.removeEventListener('resize', syncFabLift);
    };
  }, []);
  const [tocOpen, setTocOpen] = useState(false);
  const [tocQuery, setTocQuery] = useState('');
  const [tocLevelFilter, setTocLevelFilter] = useState<'ALL' | 'CHAPTER' | 'ARTICLE'>('ALL');
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [fabMenuOpen, setFabMenuOpen] = useState(false);
  const [readingComfort, setReadingComfort] = useState(false);

  // v205.90: Phủ chế độ Đọc sách dịu mắt lên toàn màn hình thay vì chỉ riêng khung Toàn văn
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('nlaws-reading-comfort-page', readingComfort);
    return () => {
      document.documentElement.classList.remove('nlaws-reading-comfort-page');
    };
  }, [readingComfort]);
  const [ctaFeatureIdx, setCtaFeatureIdx] = useState(0);

  useEffect(() => {
    try {
      if (window.localStorage.getItem('nlaws_reading_comfort') === '1') {
        setReadingComfort(true);
      }
    } catch {
      // ignore storage error
    }
  }, []);

  const toggleReadingComfort = useCallback(() => {
    setReadingComfort((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('nlaws_reading_comfort', next ? '1' : '0');
      } catch {
        // ignore storage error
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCtaFeatureIdx((i) => (i + 1) % 3);
    }, 3400);
    return () => window.clearInterval(timer);
  }, []);
  const [quickJumpInput, setQuickJumpInput] = useState('');
  const [quickJumpFeedback, setQuickJumpFeedback] = useState<string | null>(null);
  const tocAnim = useAnimatedPresence(tocOpen, 240);
  const inlineSearchAnim = useAnimatedPresence(provisions.length > 0 && (inlineSearchOpen || Boolean(docFilter)), 145);
  const noteModalAnim = useAnimatedPresence(Boolean(editingNoteNode), 160);
  const lastEditingNoteRef = useRef(editingNoteNode);
  if (editingNoteNode) lastEditingNoteRef.current = editingNoteNode;
  const activeEditingNote = editingNoteNode || lastEditingNoteRef.current;
  const mobileActionsAnim = useAnimatedPresence(mobileActionsOpen, 175);

  const tocEntries = useMemo(() => flattenTocEntries(filteredProvisions), [filteredProvisions]);
  const tocCounts = useMemo(() => countCleanTocLevels(tocEntries), [tocEntries]);

  const filteredTocEntries = useMemo(() => {
    const byLevel =
      tocLevelFilter === 'CHAPTER'
        ? tocEntries.filter((e) => e.level === 'CHAPTER')
        : tocLevelFilter === 'ARTICLE'
          ? tocEntries.filter((e) => e.level === 'ARTICLE')
          : tocEntries;
    const q = tocQuery.trim().toLowerCase();
    if (!q) return byLevel;
    const numOnly = q.match(/^(?:điều\s*)?(\d+)$/i);
    if (numOnly) {
      const targetNum = numOnly[1];
      const exactRe = new RegExp(`^(?:điều|diều)\\s+${targetNum}(?:\\b|$)`, 'i');
      const exact = byLevel.filter((item) => exactRe.test(item.code.trim()));
      if (exact.length > 0) return exact;
    }
    return byLevel.filter(
      (item) => item.code.toLowerCase().includes(q) || item.heading.toLowerCase().includes(q)
    );
  }, [tocEntries, tocQuery, tocLevelFilter]);

  function handleQuickJumpByInput(raw: string) {
    const clean = raw.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    const numMatch = lower.match(/^(?:điều\s*|d\s*)?(\d+)$/i);
    let target: (typeof tocEntries)[number] | undefined;
    if (numMatch) {
      const exactRe = new RegExp(`^(?:điều|diều)\\s+${numMatch[1]}(?:\\b|$)`, 'i');
      target = tocEntries.find((e) => e.level === 'ARTICLE' && exactRe.test(e.code.trim()));
    }
    if (!target) {
      target = tocEntries.find(
        (e) => e.code.toLowerCase().includes(lower) || e.heading.toLowerCase().includes(lower)
      );
    }
    if (target) {
      setQuickJumpFeedback(null);
      setQuickJumpInput('');
      setQuickJumpOpen(false);
      handleJumpToProvision(target.id);
    } else {
      setQuickJumpFeedback(numMatch ? `Không thấy Điều ${numMatch[1]}` : `Không tìm thấy "${clean}"`);
      window.setTimeout(() => setQuickJumpFeedback(null), 2400);
    }
  }

  // v205.88: Cập nhật tiến độ đọc trực tiếp qua DOM ref (0 React re-render khi cuộn)
  useEffect(() => {
    let rafId = 0;
    const totalTocCount = tocEntries.length;
    const updateProgress = () => {
      rafId = 0;
      const docEl = document.documentElement;
      const scrollable = docEl.scrollHeight - window.innerHeight;
      const ratio = scrollable <= 0 ? 0 : Math.min(1, Math.max(0, window.scrollY / scrollable));
      const pct = Math.round(ratio * 100);
      readProgressPctRef.current = pct;
      if (pcReadProgressTextRef.current) {
        pcReadProgressTextRef.current.textContent = `${pct}%`;
      }
      if (pcReadProgressBarRef.current) {
        pcReadProgressBarRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
      if (mobileTocProgressRef.current) {
        mobileTocProgressRef.current.textContent = pct > 0 ? `${pct}%` : String(totalTocCount);
      }
      if (drawerReadProgressRef.current) {
        drawerReadProgressRef.current.textContent = `${pct}%`;
      }
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(updateProgress);
    };
    updateProgress();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [tocEntries.length]);

  // v205.88: Đóng popup cụm nút nổi khi bấm ra ngoài hoặc nhấn Escape
  useEffect(() => {
    if (!fabMenuOpen && !floatingSearchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (fabClusterRef.current && !fabClusterRef.current.contains(e.target as Node)) {
        setFabMenuOpen(false);
        setFloatingSearchOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFabMenuOpen(false);
        setFloatingSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [fabMenuOpen, floatingSearchOpen]);

  useEffect(() => {
    if (!tocOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTocOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tocOpen]);

  function handleJumpToProvision(id: string) {
    setActiveTocId(id);
    setTocOpen(false);
    if(viewMode==='original'){
      const item=tocEntries.find(t=>t.id===id);
      const page=item && sourcePage(item);
      if(page){anchor.current={id,page};setPdfPage(page);docBodyRef.current?.scrollIntoView({block:'start'});return;}
      setViewMode('word');
    }
    if (collapsedSet.size > 0) {
      setCollapsedSet(new Set());
    }
    window.setTimeout(() => {
      const el = document.getElementById(`prov-${id}`);
      if (!el) return;
      scrollExactToElement(el, 'start');
      el.classList.add('nlaws-toc-flash');
      window.setTimeout(() => el.classList.remove('nlaws-toc-flash'), 1600);
    }, 60);
  }

  const wordTextSizeClass =
    wordFontSize === 'sm'
      ? 'text-[12.5px] sm:text-[13px]'
      : wordFontSize === 'lg'
        ? 'text-[15.5px] sm:text-[16px]'
        : 'text-[13.5px] sm:text-[14.5px]';

  const signed=originalIdentity(doc);
  const sourceHints=useMemo(()=>new Map(hints.map(h=>[h.code,h])),[hints]);
  function sourcePage(item:TocEntry){
    const hint=sourceHints.get(item.code);
    if(hint && hint.heading===item.heading.normalize('NFC').replace(/\s+/gu,' ').trim())return hint.page;
    const number=item.code.match(/^Điều (\d+)$/iu);
    return number && signed?signed.index[Number(number[1])-1]:signed?.pageSet?.spans[item.code]?.[0];
  }
  function changeMode(next:typeof viewMode){
    if(next==='original' && !isStaffOrAdmin)return;
    if(viewMode===next)return;
    const visible=viewMode==='original'?undefined:tocEntries.map(t=>({t,y:document.getElementById('prov-'+t.id)?.getBoundingClientRect().top}))
      .filter(p=>p.y!==undefined && p.y<=window.innerHeight && p.y>=-window.innerHeight)
      .sort((a,b)=>Math.abs(a.y!-108)-Math.abs(b.y!-108))[0]?.t;
    if(next==='original'){
      setInlineSearchOpen(false);
      const t=visible || tocEntries.find(t=>t.id===activeTocId);
      const target=t && sourcePage(t);
      if(t){anchor.current={id:t.id,page:target||pdfPage};if(target)setPdfPage(target);}
      setViewMode(next);
      requestAnimationFrame(()=>docBodyRef.current?.scrollIntoView({block:'start'}));
      return;
    }
    let id=visible?.id;
    if(viewMode==='original'){
      const previous=anchor.current;
      const mapped=tocEntries.filter(t=>sourcePage(t) && sourcePage(t)!<=pdfPage);
      const latest=Math.max(0,...mapped.map(t=>sourcePage(t)!));
      id=previous?.page===pdfPage?previous.id:mapped.find(t=>sourcePage(t)===latest)?.id;
    }
    setViewMode(next);
    if(id){setCollapsedSet(new Set());const target=id;
      requestAnimationFrame(()=>{const el=document.getElementById('prov-'+target);if(el)scrollExactToElement(el,'start');});
    }
  }
  const coverage=signed?.articles?articleCoverage(provisions,signed.articles):undefined;
  const pdf=signed?.pdf || signed?.url;
  const consolidated=doc.docType==='VAN_BAN_HOP_NHAT';
  const originalUrl=signed?pdf+'#page='+(signed.table?.pages[0]||1):doc.sourceUrl || '';
  return (
    <Edition.Provider value={doc}>
    <Equations.Provider value={equations}>
    <StaffRole.Provider value={isStaffOrAdmin}>
    <Original.Provider value={originalUrl}>
    <div className={compactReader?'xl:mx-auto xl:max-w-4xl xl:[&>aside]:hidden':'xl:grid xl:grid-cols-[260px_minmax(0,1fr)_272px] xl:gap-5 xl:items-start'}>
      <button type="button" onClick={()=>setCompactReader(v=>!v)} aria-pressed={compactReader}
        className="col-span-full mb-2 hidden rounded-lg px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-500/10 dark:text-blue-300 xl:block">
        {compactReader?'Hiện lịch sử và mục lục':'Thu gọn hai cột bên'}
      </button>
      {/* CỘT TRÁI PC: STICKY SOFT GLASS — PHIÊN TRA CỨU */}
      <aside className="hidden xl:flex xl:flex-col sticky top-[66px] h-[calc(100vh-80px)] w-[260px] z-20 rounded-2xl bg-white dark:bg-[#131C31] border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        <RecentDocSessionsPanel
          sessions={recentSessions}
          currentDocNumber={doc.docNumber}
          onRemove={(num) => setRecentSessions(removeRecentDocSession(num))}
          onClearAll={() => {
            clearRecentDocSessions();
            const kept = recordRecentDocSession({
              docNumber: doc.docNumber,
              title: safeTitle || doc.title || doc.docNumber,
              docType: doc.docType,
              validityStatus: doc.validityStatus,
              href: canonicalPath
            });
            setRecentSessions(kept);
          }}
          compactHeader
        />
      </aside>

      {/* CỘT CHÍNH GIỮA: THANH TÌM VB KHÁC + HERO SEO + TOÀN VĂN */}
      <div className="min-w-0 w-full flex flex-col gap-4">
        <div className="xl:hidden">
          <DocQuickSearchBar
            currentDocNumber={doc.docNumber}
            isScrolled={docScrolledPastTop || inlineSearchOutOfView}
            headerVisible={docHeaderVisible}
            onInlineVisibilityChange={setInlineSearchOutOfView}
            onSessionAdded={() => setRecentSessions(loadRecentDocSessions())}
          />
        </div>

      {/* KHUNG HEADER VĂN BẢN CHUẨN SEO — SOFT GLASS 2026 */}
      <section className="rounded-2xl bg-white dark:bg-[#131C31] border border-slate-200/80 dark:border-white/[0.08] border-t-2 border-t-blue-600/85 p-4 sm:p-5 shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            style={{ viewTransitionName: getDocViewTransitionName(doc.id) } as CSSProperties}
            className="px-2.5 py-0.5 rounded-lg bg-navy-900 text-white text-xs font-extrabold"
          >
            {doc.docNumber}
          </span>
          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold uppercase">
            {effectiveDocTypeLabel}
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${
              VALIDITY_BADGE_CLASS[doc.validityStatus] || 'bg-slate-100 text-slate-700 border-slate-300'
            }`}
          >
            {consolidated?'Đối chiếu hiệu lực từng phần':validityLabel}
          </span>
        </div>

        <h1
          style={{ textWrap: 'wrap' } as CSSProperties}
          className={`${
            nfcTitle.length > 100
              ? 'text-[13.5px] sm:text-base leading-snug'
              : nfcTitle.length > 55
                ? 'text-[15.5px] sm:text-lg leading-snug'
                : 'text-lg sm:text-xl leading-snug'
          } w-full font-extrabold text-navy-950 dark:text-white`}
        >
          {nfcTitle}
        </h1>

        {/* THUỘC TÍNH GỌN 2 CỘT (MOBILE) / 1 HÀNG (PC) */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 bg-slate-50/90 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 rounded-lg px-3 py-1.5">
          <span className="truncate">
            Cơ quan: <strong className="font-semibold text-slate-900 dark:text-slate-100">{doc.issuingBody || '—'}</strong>
          </span>
          <span className="truncate tabular-nums">
            Ban hành: <strong className="font-semibold text-slate-900 dark:text-slate-100">{doc.issueDate?displayDay(doc.issueDate):'—'}</strong>
          </span>
          <span className="truncate tabular-nums">
            {consolidated?'Hiệu lực theo văn bản gốc':<>Có hiệu lực từ <strong className="font-semibold text-slate-900 dark:text-slate-100">{doc.effectiveDate?displayDay(doc.effectiveDate):'—'}</strong></>}
          </span>
          {doc.field && (
            <span className="truncate">
              Lĩnh vực: <strong className="font-semibold text-navy-900 dark:text-blue-300">{doc.field}</strong>
            </span>
          )}
        </div>

        {doc.docNumber==='4791/QĐ-BNNMT' && doc.issueDate==='2026-12-24' && <p role="status" className="text-sm font-bold">
          Chưa xác minh sơ đồ quy trình với bản ký. Không suy diễn các bước từ văn bản trích xuất.</p>}
        {consolidated && <p className="text-sm" role="status">Văn bản hợp nhất. Khi áp dụng, cần đối chiếu hiệu lực của văn bản gốc và từng văn bản sửa đổi.</p>}
        {isStaffOrAdmin && signed && <details className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          <summary className="cursor-pointer font-semibold">Chưa xác minh toàn văn · {coverage && (coverage.count+'/'+signed.articles+' Điều · ')}Đối chiếu bản ký</summary>
          <a className="underline" target="_blank" rel="noreferrer" href={pdf}>Mở tệp PDF gốc</a>
          {signed.pdf && <a className="ml-3 underline" target="_blank" rel="noreferrer" href={signed.url}>Trang công bố của Bộ</a>}
          {signed.attachments && <div className="flex flex-wrap gap-2 py-2">{signed.attachments.map(([name,page])=>
            <a key={name} target="_blank" rel="noreferrer" className="underline" href={pdf+'#page='+page}>{name} · tr. {page}</a>)}</div>}
          {coverage && !coverage.complete && <p>Thiếu Điều hoặc sai thứ tự. Vui lòng dùng bản gốc khi trích dẫn.</p>}
          {signed.table && <div className="flex flex-wrap gap-2 py-2">Bảng {signed.table.columns} cột và phụ lục
            {signed.table.pages.map(n=><a className="underline" key={n} href={pdf+'#page='+n} target="_blank" rel="noreferrer">Trang {n}</a>)}</div>}
          <div className="flex flex-wrap gap-2">{signed.index.map((page,i)=><a key={i} target="_blank" rel="noreferrer" className="underline"
            href={pdf+'#page='+page}>Điều {i+1} · tr. {page}</a>)}</div>
          <p className="mt-2 break-all text-xs">SHA-256 · {signed.sha256}</p>
        </details>}
        {doc.expiryDate && <p className="text-xs font-bold">Hết hiệu lực từ {displayDay(doc.expiryDate)}</p>}
        {assessment && assessment.day!==vietnamDay() && <p role="status" className="font-semibold text-sm">Đang xem hiệu lực tại ngày {displayDay(assessment.day)}</p>}
        {(assessment?.needsVerification || warnings.length>0) && <div role="status" className="rounded-xl bg-amber-50 p-2 text-xs text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          {assessment?.needsVerification && <p>Cần xác minh hiệu lực. {assessment.note}</p>}
          {warnings.map(w=><p key={w}>{w}</p>)}
          {isStaffOrAdmin && /^https?:\/\//i.test(originalUrl) && <a className="font-bold underline" href={originalUrl} rel="noreferrer" target="_blank">Đối chiếu bản gốc</a>}
        </div>}
        {assessment && (assessment.source || assessment.partialDates.length || assessment.impacts.length) ? <details className="space-y-2 text-xs">
          <summary className="cursor-pointer py-2 font-bold">Căn cứ hiệu lực ngày {displayDay(assessment.day)}</summary>
          <p>{assessment.source || assessment.note}</p>
          {[...new Set(assessment.partialDates.map(p=>p.text))].map(t=><p key={t}>{t}</p>)}
          {assessment.impacts.map((e,i)=><p key={i}>{e.source} · {e.date && displayDay(e.date)} · {e.basis}</p>)}
        </details>:null}
        {/* THANH CÔNG CỤ MOBILE 3 NÚT GỌN 1 HÀNG (#012 Bookmark + AI + #010 Split Action) */}
        <div className="flex sm:hidden items-center gap-1.5 pt-1">
          <LucianBookmarkButton
            saved={isSmartSaved}
            onToggle={handleToggleSmartSave}
            labelUnsaved="Lưu"
            labelSaved="Đã lưu"
            compact
            title="Tự động: Theo dõi hiệu lực + Lưu đọc Offline + Đồng bộ Cloud"
          />
          <a
            href={docxDownloadUrl}
            download
            className="nlaws-pressable flex-1 px-2.5 py-2 rounded-xl text-xs font-extrabold transition inline-flex items-center justify-center gap-1.5 shadow-sm min-w-0 bg-gradient-to-r from-[#0B1B38] to-[#1D4ED8] hover:brightness-110 text-white"
          >
            <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span className="truncate">Tải xuống</span>
          </a>
          <LucianSplitActionButton
            subtle
            primaryLabel="Tiện ích"
            hasIndicator={aiOpen || docNotes.length > 0}
            menuLabel="Chọn tiện ích văn bản"
            options={([
              {
                id: 'ai-brief',
                label: aiOpen ? 'Ẩn Bình luận AI' : 'Bình luận AI',
                description: 'Tóm tắt điểm mới & phân tích áp dụng bằng AI',
                icon: '✦',
                onSelect: () => setAiOpen((v) => !v)
              },
              ...(timeline && timeline.events.length > 0
                ? [{
                    id: 'timeline',
                    label: `Lịch sử hiệu lực (${timeline.events.length})`,
                    description: 'Xem mốc ban hành, sửa đổi, hết hiệu lực',
                    icon: '⏱',
                    onSelect: () => setTimelineOpen((v) => !v)
                  }]
                : []),
              ...(clusters.length > 0
                ? [{
                    id: 'clusters',
                    label: `Cụm VB liên quan (${clusters.reduce((sum, c) => sum + c.members.length, 0)})`,
                    description: 'Luật, Nghị định, Thông tư hướng dẫn',
                    icon: '☍',
                    onSelect: () => setClusterOpen((v) => !v)
                  }]
                : []),
              ...(docNotes.length > 0
                ? [{
                    id: 'notes',
                    label: `Ghi chú của tôi (${docNotes.length})`,
                    description: 'Mở danh sách ghi chú đã đánh dấu',
                    icon: '✎',
                    onSelect: () => setNotesPanelOpen(true)
                  }]
                : []),
              {
                id: 'share',
                label: 'Chia sẻ văn bản',
                description: 'Sao chép liên kết trích dẫn chuẩn',
                icon: '↗',
                onSelect: () => setShareOpen(true)
              },
              {
                id: 'all-sheet',
                label: 'Mở bảng tiện ích đầy đủ',
                description: 'Xem tất cả công cụ & nguồn gốc văn bản',
                icon: '⋯',
                onSelect: () => setMobileActionsOpen(true)
              }
            ] as SplitActionOption[])}
          />
        </div>

        {/* THANH CÔNG CỤ NỔI FLOATING GLASS PILL BAR TRÊN PC */}
        <div className="hidden sm:flex sticky top-[60px] z-20 flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-white dark:bg-[#131C31] border border-slate-200/90 dark:border-white/[0.10] shadow-md">
          <button
            type="button"
            onClick={() => setAiOpen((v) => !v)}
            aria-expanded={aiOpen}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition inline-flex items-center gap-1.5 shadow-sm ${
              aiOpen
                ? 'bg-indigo-900 text-white ring-2 ring-indigo-300'
                : 'bg-gradient-to-r from-indigo-700 to-blue-700 hover:from-indigo-800 hover:to-blue-800 text-white'
            }`}
          >
            <span>✦ Bình luận AI</span>
            <span className="text-[10px] opacity-90">{aiOpen ? '▴' : '▾'}</span>
          </button>

          {clusters.length > 0 && (
            <button
              type="button"
              onClick={() => setClusterOpen((v) => !v)}
              aria-expanded={clusterOpen}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition inline-flex items-center gap-1.5 ${
                clusterOpen
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
                  : 'border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200'
              }`}
            >
              <span>Liên quan ({clusters.reduce((sum, c) => sum + c.members.length, 0)})</span>
              <span className="text-[10px]">{clusterOpen ? '▴' : '▾'}</span>
            </button>
          )}

          {timeline && timeline.events.length > 0 && (
            <button
              type="button"
              onClick={() => setTimelineOpen((v) => !v)}
              aria-expanded={timelineOpen}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold transition inline-flex items-center gap-1.5 ${
                timelineOpen
                  ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] dark:bg-blue-950/50 dark:text-blue-200'
                  : 'border-blue-200 bg-blue-50/60 hover:bg-blue-50 text-[#1E3A8A] dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-200'
              }`}
            >
              <span>Hiệu lực ({timeline.events.length})</span>
              <span className="text-[10px]">{timelineOpen ? '▴' : '▾'}</span>
            </button>
          )}

          <LucianSplitActionButton
            defaultOptionId="docx"
            menuLabel="Tùy chọn xuất và chia sẻ văn bản"
            options={([
              {
                id: 'docx',
                label: 'DOCX tái dựng',
                description: 'Bản Word do NLaws tái dựng, có thể khác tệp gốc',
                icon: '↓',
                onSelect: () => {
                  window.location.href = docxDownloadUrl;
                }
              },
              {
                id: 'share',
                label: 'Chia sẻ trích dẫn',
                description: 'Sao chép link & trích dẫn chuẩn pháp lý',
                icon: '↗',
                onSelect: () => setShareOpen(true)
              },
              ...(isStaffOrAdmin && doc.sourceUrl
                ? [{
                    id: 'source',
                    label: 'Đối chiếu nguồn (Staff)',
                    description: 'Mở liên kết nguồn công bố để kiểm định nội bộ',
                    icon: '⌘',
                    onSelect: () => {
                      window.open(doc.sourceUrl, '_blank', 'noopener,noreferrer');
                    }
                  }]
                : [])
            ] as SplitActionOption[])}
          />

          <LucianBookmarkButton
            saved={isSmartSaved}
            onToggle={handleToggleSmartSave}
            labelUnsaved="Lưu"
            labelSaved="Đã lưu"
            title="Tự động: Theo dõi hiệu lực + Lưu đọc Offline + Đồng bộ Cloud"
          />

          {docNotes.length > 0 && (
            <button
              type="button"
              onClick={() => setNotesPanelOpen((v) => !v)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold transition inline-flex items-center gap-1.5 ${
                notesPanelOpen
                  ? 'border-amber-400 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-amber-200 bg-amber-50/60 hover:bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/20 dark:text-amber-200'
              }`}
            >
              <span>Ghi chú ({docNotes.length})</span>
              <span className="text-[10px]">{notesPanelOpen ? '▴' : '▾'}</span>
            </button>
          )}
          {watchNotice && (
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              {watchNotice}
            </span>
          )}


        </div>

        {shareOpen && (
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800">
            <ShareBar
              path={canonicalPath}
              title={`${nfcTitle} (${doc.docNumber})`}
              subtitle={consolidated?doc.issuingBody:`${doc.issuingBody} • Hiệu lực: ${doc.effectiveDate?displayDay(doc.effectiveDate):'—'} • ${validityLabel}`}
              summary={consolidated ? `Văn bản hợp nhất số ${doc.docNumber} do ${doc.issuingBody} xác thực. Cần đối chiếu hiệu lực từng phần.` : `${effectiveDocTypeLabel} số ${doc.docNumber} do ${doc.issuingBody} ban hành ngày ${doc.issueDate?displayDay(doc.issueDate):'—'}, lĩnh vực ${doc.field} (${validityLabel}).`}
            />
          </div>
        )}

        {/* PANEL XỔ XUỐNG: ĐIỂM TÁC ĐỘNG & BÌNH LUẬN THỰC TIỄN */}
        {aiOpen && (
          <div className="pt-2">
            <DocumentAiBriefBox
              documentIdOrNumber={doc.id || doc.docNumber}
              autoOpen
              embedded
              onClose={() => setAiOpen(false)}
            />
          </div>
        )}

        {/* PANEL XỔ XUỐNG: LỊCH SỬ HIỆU LỰC & SỬA ĐỔI THEO MỐC NGÀY (PHASE 3.1) */}
        {timelineOpen && timeline && (
          <div className="pt-2">
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-[#F8FBFF] dark:bg-slate-900/70 p-3.5 sm:p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-blue-100 dark:border-slate-800">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xs sm:text-[13px] font-extrabold text-[#0F2350] dark:text-white">
                      Lịch sử hiệu lực &amp; sửa đổi theo mốc ngày
                    </h3>
                    {timeline.hasPreamble && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                        ✓ Đủ Căn cứ ban hành
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    {timeline.summary.amendCount} sửa đổi/hợp nhất · {timeline.summary.replaceCount} thay thế/bãi bỏ · {timeline.summary.guideCount} văn bản hướng dẫn
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Xem hiệu lực tại ngày:
                  </label>
                  <div className="w-[152px]">
                    <LucianDatePicker
                      value={asOfDate}
                      onChange={(v) => void handleCheckValidityAtDate(v)}
                      allowPast
                      compact
                      placeholder="Chọn ngày..."
                      ariaLabel="Xem hiệu lực tại ngày"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCheckValidityAtDate(asOfDate)}
                    disabled={checkingAsOf}
                    className="px-2.5 py-1 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-[11px] font-bold transition disabled:opacity-50"
                  >
                    {checkingAsOf ? 'Đang tra...' : 'Đối chiếu'}
                  </button>
                </div>
              </div>

              {asOfResult && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-[#121826] px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-[#0F2350] dark:text-white">
                      Tại ngày {asOfResult.asOfDate}:
                    </span>{' '}
                    <span className="text-slate-700 dark:text-slate-300">{asOfResult.explanation}</span>
                    {[...new Set(asOfResult.partialDates?.map(p=>p.text))].map(t=><p key={t}>{t}</p>)}
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 text-[11px] font-bold">
                    {VALIDITY_STATUS_LABELS[asOfResult.documentStatusAtDate]}
                  </span>
                </div>
              )}

              <ol className="relative border-l-2 border-blue-200 dark:border-slate-700 ml-2.5 space-y-3">
                {timeline.events.map((ev) => {
                  const isFutureRelative = Boolean(ev.date && asOfDate && ev.date > asOfDate);
                  const dotCls: Record<TimelineEventKind, string> = {
                    ISSUED: 'bg-[#1D4ED8]',
                    EFFECTIVE: 'bg-emerald-600',
                    EXPIRY: 'bg-rose-600',
                    AMENDED_BY: 'bg-amber-500',
                    AMENDS: 'bg-amber-500',
                    REPLACED_BY: 'bg-rose-600',
                    REPLACES: 'bg-emerald-600',
                    REPEALED_BY: 'bg-rose-600',
                    GUIDED_BY: 'bg-indigo-600',
                    DETAILED_BY: 'bg-sky-600',
                    CONSOLIDATED_BY: 'bg-purple-600',
                    RELATED: 'bg-slate-400'
                  };
                  return (
                    <li
                      key={ev.id}
                      className={`pl-4 relative transition-opacity ${isFutureRelative ? 'opacity-55' : 'opacity-100'}`}
                    >
                      <span
                        className={`absolute -left-[7px] top-1.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${dotCls[ev.kind] || 'bg-blue-600'}`}
                      />
                      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#121826] p-2.5 sm:p-3 flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <button
                              type="button"
                              disabled={!ev.date}
                              onClick={() => ev.date && void handleCheckValidityAtDate(ev.date)}
                              className="font-mono font-bold text-[#1D4ED8] dark:text-blue-300 hover:underline disabled:no-underline disabled:text-slate-500"
                              title={ev.date ? 'Nhấn để đối chiếu hiệu lực tại mốc ngày này' : undefined}
                            >
                              {ev.date || 'Chưa rõ ngày'}
                            </button>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">
                              {ev.label}
                            </span>
                            {isFutureRelative && (
                              <span className="text-[10px] font-semibold text-slate-400">
                                (Sau mốc {asOfDate})
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                            {ev.docNumber} — {ev.docTitle}
                          </div>
                          {ev.summary && (
                            <p className="text-[11px] text-slate-600 dark:text-slate-400">{ev.summary}</p>
                          )}
                        </div>
                        {!ev.isCurrentDoc && ev.docId && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Link
                              href={`/van-ban/${encodeURIComponent(ev.docId)}`}
                              className="px-2.5 py-1 rounded-lg bg-[#EEF3FA] dark:bg-slate-800 hover:bg-blue-100 text-[#1D4ED8] dark:text-blue-300 text-[11px] font-bold transition"
                            >
                              Mở VB →
                            </Link>
                            {ev.canCompare && (
                              <Link
                                href={`/?tab=diff&docA=${encodeURIComponent(doc.docNumber)}&docB=${encodeURIComponent(ev.docNumber)}`}
                                className="px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 hover:bg-blue-50 text-[#1E3A8A] dark:text-blue-200 text-[11px] font-bold transition"
                              >
                                So sánh
                              </Link>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        )}

        {/* PANEL XỔ XUỐNG: CỤM VĂN BẢN LIÊN QUAN */}
        {clusterOpen && clusters.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
            {clusters.map((cluster) => (
              <div
                key={cluster.id}
                className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs sm:text-sm font-bold text-navy-900 dark:text-slate-100">
                    {cluster.name}
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500">{cluster.field}</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {cluster.members.map((m) => {
                    const isCurrent =
                      m.docNumber.trim().toLowerCase() === doc.docNumber.trim().toLowerCase();
                    const meta = ROLE_LABELS[m.role] || ROLE_LABELS.RELATED;
                    return (
                      <Link
                        key={m.docNumber}
                        href={`/?q=${encodeURIComponent(m.docNumber)}`}
                        className={`rounded-xl border p-2.5 transition block ${
                          isCurrent
                            ? 'border-navy-800 bg-navy-900/5 ring-1 ring-navy-700'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] hover:border-navy-400'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                            {meta.label}
                          </span>
                          <span className="font-mono text-xs font-bold text-navy-900 dark:text-slate-100">
                            {m.docNumber}
                          </span>
                          {isCurrent && (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              Đang xem
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300 line-clamp-2">
                          {m.title || `Văn bản số ${m.docNumber}`}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* TRỌNG TÂM: NỘI DUNG TOÀN VĂN VĂN BẢN (2 CHẾ ĐỘ XEM: DẠNG CÂY THU GỌN/MỞ & DẠNG WORD) */}
      <section className={`rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#0f172a] shadow-sm overflow-hidden transition-colors duration-300 ${readingComfort ? 'nlaws-reading-comfort' : ''}`}>
        {/* THANH ĐIỀU KHIỂN ĐỌC TOÀN VĂN — 1 HÀNG SIÊU GỌN (PC & MOBILE) + SMART SEARCH (v205.69) */}
        <div className="nlaws-rc-toolbar bg-white/95 dark:bg-[#0f172a]/95 border-b border-slate-200/80 dark:border-slate-800 px-2 sm:px-4 py-1.5 sm:py-2 transition-colors duration-300">
          <div className="flex flex-wrap items-center justify-between gap-x-1.5 sm:gap-x-2 gap-y-1.5">
            {/* Trái: Nhãn Toàn văn + số Điều gọn */}
            <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 shrink-0">
              <h2 className="text-[11px] sm:text-[13px] font-extrabold text-slate-900 dark:text-white uppercase tracking-tight sm:tracking-wider whitespace-nowrap">
                Toàn văn
              </h2>
              {totalArticles > 0 && (
                <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] sm:text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {totalArticles} Điều
                </span>
              )}
            </div>

            {/* Phải: Kính lúp thông minh + Đọc sách + Cỡ chữ/Cây + Word/Cây đồng bộ tỉ lệ 1 hàng */}
            <div className="flex items-center justify-end flex-wrap gap-1 sm:gap-1.5 ml-auto min-w-0 max-w-full">
              {viewMode!=='original' && provisions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setInlineSearchOpen((v) => !v)}
                  aria-label="Tìm nhanh Điều hoặc từ khóa"
                  title="Tìm nhanh Điều hoặc từ khóa"
                  className={`inline-flex items-center justify-center w-[26px] h-[26px] sm:w-7 sm:h-7 rounded-full border transition-[transform,background-color,color,border-color] duration-150 active:scale-95 ${
                    inlineSearchOpen || docFilter
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                      : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/70 hover:text-blue-600 dark:hover:text-blue-400'
                  }`}
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                </button>
              )}

              {/* v205.89: Nút Chế độ đọc sách dịu mắt (giảm chói màn hình PC & Mobile) */}
              {viewMode!=='original' && <button
                type="button"
                onClick={toggleReadingComfort}
                aria-pressed={readingComfort}
                aria-label={readingComfort ? 'Tắt chế độ đọc sách dịu mắt' : 'Bật chế độ đọc sách dịu mắt'}
                title={readingComfort ? 'Đang bật chế độ đọc sách dịu mắt (bấm để tắt)' : 'Chế độ đọc sách dịu mắt (giảm chói màn hình)'}
                className={`inline-flex items-center justify-center gap-1 h-[26px] w-[26px] sm:w-auto sm:h-7 sm:px-2.5 rounded-full border text-[11px] font-bold transition-[transform,background-color,color,border-color] duration-150 active:scale-95 ${
                  readingComfort
                    ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-950 dark:text-amber-100 border-amber-400/90 dark:border-amber-600/80 shadow-xs'
                    : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/70 hover:text-amber-800 dark:hover:text-amber-300'
                }`}
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H9a3 3 0 0 1 3 3v14a2.5 2.5 0 0 0-2.5-2.5H4.5A2.5 2.5 0 0 1 2 15V5.5z" />
                  <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H15a3 3 0 0 0-3 3v14a2.5 2.5 0 0 1 2.5-2.5h5A2.5 2.5 0 0 0 22 15V5.5z" />
                </svg>
                <span className="hidden sm:inline">{readingComfort ? 'Dịu mắt' : 'Đọc sách'}</span>
              </button>}

              {viewMode!=='original' && provisions.length > 0 && (
                viewMode === 'tree' ? (
                  <div className="inline-flex items-center h-[26px] sm:h-7 p-0.5 rounded-full bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 text-[10.5px] sm:text-[11px]">
                    <button
                      type="button"
                      onClick={collapseAll}
                      title="Thu gọn tất cả"
                      className="px-1.5 sm:px-2 h-full inline-flex items-center rounded-full font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-700/80 transition-[transform,background-color] duration-150 active:scale-[0.97]"
                    >
                      Thu
                    </button>
                    <button
                      type="button"
                      onClick={collapseToArticles}
                      title="Chỉ hiện tiêu đề Điều"
                      className="hidden sm:inline-flex items-center h-full px-2 rounded-full font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-700/80 transition-[transform,background-color] duration-150 active:scale-[0.97]"
                    >
                      Tiêu đề
                    </button>
                    <button
                      type="button"
                      onClick={expandAll}
                      title="Mở tất cả"
                      className="px-1.5 sm:px-2 h-full inline-flex items-center rounded-full font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-700/80 transition-[transform,background-color] duration-150 active:scale-[0.97]"
                    >
                      Mở
                    </button>
                  </div>
                ) : (
                  <div
                    role="group"
                    aria-label="Cỡ chữ đọc văn bản"
                    className="inline-flex items-center h-[26px] sm:h-7 p-0.5 rounded-full bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 text-[10.5px] sm:text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => setWordFontSize((prev) => (prev === 'lg' ? 'md' : 'sm'))}
                      disabled={wordFontSize === 'sm'}
                      title="Giảm cỡ chữ"
                      className="px-1.5 sm:px-2 h-full inline-flex items-center rounded-full font-bold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900 disabled:opacity-35 transition-[transform,background-color] duration-150 active:scale-95"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() => setWordFontSize((prev) => (prev === 'sm' ? 'md' : 'lg'))}
                      disabled={wordFontSize === 'lg'}
                      title="Tăng cỡ chữ"
                      className="px-1.5 sm:px-2 h-full inline-flex items-center rounded-full font-bold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900 disabled:opacity-35 transition-[transform,background-color] duration-150 active:scale-95"
                    >
                      A+
                    </button>
                  </div>
                )
              )}

              {activeTocId && viewMode !== 'original' && (
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById('prov-' + activeTocId);
                    if (el) scrollExactToElement(el, 'start');
                  }}
                  className="shrink-0 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/90 dark:bg-blue-950/50 px-2 py-1 text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors"
                  title="Cuộn về đoạn đang đọc/đánh dấu"
                >
                  Về đoạn đang đọc
                </button>
              )}
              <LucianTabs
                size="xs"
                tone="ink"
                ariaLabel="Chế độ xem văn bản"
                value={viewMode === 'original' && !isStaffOrAdmin ? 'word' : viewMode}
                onChange={changeMode}
                items={
                  isStaffOrAdmin
                    ? [
                        { id: 'word', label: 'Toàn văn' },
                        { id: 'tree', label: 'Cây văn bản' },
                        { id: 'original', label: 'Đối chiếu nguồn (Staff)' }
                      ]
                    : [
                        { id: 'word', label: 'Toàn văn' },
                        { id: 'tree', label: 'Cây văn bản' }
                      ]
                }
                className="shrink-0"
              />
            </div>
          </div>

          {/* v205.80: Ô tìm nội dung trong văn bản — Highlight + < > + Khung Preview ngữ cảnh (PC & Mobile) */}
          {inlineSearchAnim.mounted && (
            <div className={`mt-2 space-y-1.5 ${inlineSearchAnim.exiting ? 'nlaws-popover-exit' : 'nlaws-popover-enter'}`}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (domMatches.length > 0) {
                    activateFindMark(activeMatchIdx + 1, true);
                  } else if (docFilter.trim()) {
                    handleQuickJumpByInput(docFilter.trim());
                  }
                }}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/95 dark:bg-slate-900/90 pl-2.5 pr-1.5 py-1 focus-within:border-blue-600 dark:focus-within:border-blue-400 focus-within:bg-white dark:focus-within:bg-slate-900 transition-colors duration-150"
              >
                <svg
                  className="w-3.5 h-3.5 text-slate-400 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  data-raw-input="true"
                  autoFocus={inlineSearchOpen}
                  type="text"
                  inputMode="search"
                  value={docFilter}
                  onChange={(e) => {
                    setDocFilter(e.target.value);
                    setFindPreviewOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setInlineSearchOpen(false);
                    } else if (e.key === 'Enter' && e.shiftKey && domMatches.length > 0) {
                      e.preventDefault();
                      activateFindMark(activeMatchIdx - 1, true);
                    }
                  }}
                  placeholder="Tìm nội dung trong văn bản (VD: 50, quyền, bồi thường)..."
                  className="min-w-0 flex-1 bg-transparent border-0 outline-none py-1 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:ring-0"
                />
                {docFilter.trim() && (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 font-mono text-[10.5px] font-bold">
                      {domMatches.length > 0 ? `${activeMatchIdx + 1}/${domMatches.length}` : '0'}
                    </span>
                    <button
                      type="button"
                      disabled={domMatches.length === 0}
                      onClick={() => activateFindMark(activeMatchIdx - 1, true)}
                      aria-label="Kết quả trước"
                      title="Kết quả trước (Shift+Enter)"
                      className="w-6 h-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center text-xs font-extrabold"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      disabled={domMatches.length === 0}
                      onClick={() => activateFindMark(activeMatchIdx + 1, true)}
                      aria-label="Kết quả tiếp theo"
                      title="Kết quả tiếp theo (Enter)"
                      className="w-6 h-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 disabled:opacity-40 flex items-center justify-center text-xs font-extrabold"
                    >
                      ›
                    </button>
                    {domMatches.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFindPreviewOpen((v) => !v)}
                        className="px-2 h-6 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-blue-100 dark:hover:bg-slate-700 text-[10.5px] font-bold"
                        title="Hiện/ẩn danh sách vị trí từ khóa"
                      >
                        {findPreviewOpen ? 'Ẩn preview ▴' : 'Xem vị trí ▾'}
                      </button>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDocFilter('');
                    setInlineSearchOpen(false);
                  }}
                  aria-label="Đóng tìm kiếm"
                  className="w-6 h-6 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-[11px] font-bold shrink-0"
                >
                  ✕
                </button>
              </form>

              {docFilter.trim() && domMatches.length > 0 && findPreviewOpen && (
                <div className="rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#0f172a] shadow-lg overflow-hidden">
                  <div className="px-3 py-1.5 bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10.5px] font-bold text-slate-500 dark:text-slate-400">
                    <span>Tìm thấy {domMatches.length} vị trí chứa &ldquo;{docFilter.trim()}&rdquo;</span>
                    <span className="hidden sm:inline">Bấm vào dòng để nhảy thẳng tới vị trí</span>
                  </div>
                  <div className="max-h-[180px] sm:max-h-[220px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                    {domMatches.slice(0, 80).map((item) => {
                      const isCur = item.idx === activeMatchIdx;
                      return (
                        <button
                          key={item.idx}
                          type="button"
                          onClick={() => activateFindMark(item.idx, true)}
                          className={`w-full text-left px-3 py-2 text-[11.5px] transition-colors flex flex-col gap-0.5 ${
                            isCur
                              ? 'bg-amber-50/90 dark:bg-amber-950/35 border-l-2 border-l-amber-500'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10.5px] font-extrabold text-blue-700 dark:text-blue-400 truncate">
                              {item.contextTitle}
                            </span>
                            <span className="font-mono text-[10px] font-bold text-slate-400 shrink-0">
                              #{item.idx + 1}
                            </span>
                          </div>
                          <div className="text-slate-700 dark:text-slate-300 leading-snug line-clamp-2">
                            <span>{item.before}</span>
                            <mark className="bg-amber-200/90 dark:bg-amber-500/40 text-slate-950 dark:text-amber-100 font-bold rounded px-0.5">
                              {item.match}
                            </mark>
                            <span>{item.after}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {truncatedGazetteMarker && (
          <div className="mx-4 mt-3 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong>⚠️ Lưu ý bản trích Công báo chưa đầy đủ:</strong> Văn bản này hiện kết thúc tại <em>&ldquo;{truncatedGazetteMarker}&rdquo;</em>, có thể thiếu các Điều cuối và Điều khoản thi hành. Vui lòng đối chiếu nguồn chính thức hoặc cập nhật toàn văn mới.
            </div>
            {isStaffOrAdmin && doc.sourceUrl && (
              <a
                href={doc.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold shrink-0"
              >
                Đối chiếu nguồn (Staff) ↗
              </a>
            )}
          </div>
        )}

        {/* NỘI DUNG CHÍNH */}
        <div ref={docBodyRef} style={{scrollMarginTop:100}} className={viewMode === 'word' ? 'bg-slate-100/70 dark:bg-[#080d18] p-1.5 sm:p-5' : 'p-3.5 sm:p-5'}>
          {viewMode==='original' && isStaffOrAdmin ? <OriginalReader key={doc.id+'-'+(doc.corpusRevision||'')} doc={doc} page={pdfPage} onPage={setPdfPage} onHints={setHints}/> : provisions.length === 0 ? (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-950 dark:text-amber-200 space-y-2">
              <p className="font-bold">
                Nội dung đang được kiểm định.
              </p>
              <p>
                Văn bản {doc.docNumber} ({doc.issuingBody || 'Cơ quan ban hành'}) đang được NLaws chuẩn hóa cấu trúc Điều–Khoản và đối chiếu nguồn {doc.sourceName || 'công bố chính thức'}.
              </p>
              {isStaffOrAdmin && doc.sourceUrl && (
                <a
                  href={doc.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block px-3.5 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-bold"
                >
                  Đối chiếu nguồn (Staff) ↗
                </a>
              )}
            </div>
          ) : filteredProvisions.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 space-y-2">
              <p>Không tìm thấy Điều/Khoản nào khớp từ khóa &ldquo;{docFilter}&rdquo;.</p>
              <button
                type="button"
                onClick={() => setDocFilter('')}
                className="px-3 py-1.5 rounded-lg bg-navy-900 text-white font-bold"
              >
                Hiện lại toàn bộ văn bản
              </button>
            </div>
          ) : viewMode === 'tree' ? (
            <>
            {notesPanelOpen && docNotes.length > 0 && (
              <div className="mb-4 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-amber-950 dark:text-amber-200">
                    Ghi chú &amp; Đánh dấu của bạn ({docNotes.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleExportNotesMd}
                    className="px-2.5 py-1 rounded-lg bg-[#1D4ED8] text-white text-[11px] font-bold"
                  >
                    Xuất ghi chú .md
                  </button>
                </div>
                <div className="space-y-1.5">
                  {docNotes.map((n) => (
                    <div
                      key={n.provisionId}
                      className="flex items-start justify-between gap-2 rounded-lg bg-white dark:bg-slate-900/80 border border-amber-200/70 dark:border-amber-900/50 px-2.5 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const el = document.getElementById(`prov-${n.provisionId}`);
                          scrollExactToElement(el, 'center');
                        }}
                        className="text-left min-w-0 flex-1"
                      >
                        <div className="font-extrabold text-[#1D4ED8] dark:text-blue-300">
                          {n.provisionCode}
                          {n.heading ? ` — ${n.heading}` : ''}
                        </div>
                        {n.note && (
                          <div className="text-[11.5px] text-slate-700 dark:text-slate-300 mt-0.5">
                            {n.note}
                          </div>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.provisionId)}
                        className="text-[11px] font-bold text-slate-400 hover:text-rose-600 shrink-0"
                      >
                        Xóa
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <CollapsibleTreeNodes
              nodes={filteredProvisions}
              collapsedSet={docFilter ? new Set() : collapsedSet}
              onToggle={toggleNode}
              notesByProvId={notesByProvId}
              copiedProvId={copiedProvId}
              onCopyCitation={handleCopyProvisionCitation}
              onOpenNote={handleOpenNoteEditor}
            />
            </>
          ) : (
            /* DẠNG XEM 2: TRANG GIẤY A4 CHUẨN FILE WORD VĂN BẢN QPPL VIỆT NAM */
            <article
              className={`max-w-[820px] mx-auto bg-white dark:bg-[#0f172a] border border-slate-200/80 dark:border-slate-800 shadow-sm rounded-lg px-3.5 sm:px-10 py-5 sm:py-9 font-sans text-slate-800 dark:text-slate-200 ${wordTextSizeClass}`}
            >
              <Blur initialBlur={6}>
              {/* QUỐC HIỆU & TIÊU NGỮ CHUẨN NGHỊ ĐỊNH 30/2020/NĐ-CP */}
              <div className="grid grid-cols-12 gap-2 sm:gap-4 text-center pb-5 mb-5 sm:pb-6 sm:mb-6 border-b border-slate-200/70 dark:border-slate-800 items-start">
                <div className="col-span-5 space-y-1">
                  <div className="font-bold uppercase text-[10.5px] sm:text-[13px] leading-snug tracking-tight sm:tracking-wide">
                    {nfcIssuingBody}
                  </div>
                  <div className="w-12 sm:w-20 h-[1px] bg-slate-800 dark:bg-slate-400 mx-auto" />
                  <div className="text-[10.5px] sm:text-[13px] pt-1 break-words">
                    {/^(?:bộ )?luật$/iu.test(effectiveDocTypeLabel) ? 'Luật số: ' : 'Số: '}
                    {String(doc.docNumber || '').replace(/\.+$/, '')}
                  </div>
                </div>
                <div className="col-span-7 space-y-1">
                  <div className="font-bold uppercase text-[10.5px] sm:text-[13px] leading-snug tracking-tight sm:tracking-wide">
                    CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                  </div>
                  <div className="font-bold text-[10.5px] sm:text-[13.5px] leading-snug">
                    Độc lập - Tự do - Hạnh phúc
                  </div>
                  <div className="w-24 sm:w-36 h-[1px] bg-slate-800 dark:bg-slate-400 mx-auto" />
                  {headerDateLine && (
                    <div className="italic text-[10.5px] sm:text-[13px] pt-1">
                      {headerDateLine}
                    </div>
                  )}
                </div>
              </div>
              </Blur>

              <div className="text-center space-y-1.5 mb-6 sm:mb-7">
                <div className="font-bold uppercase tracking-wide text-[15px] sm:text-lg">
                  {effectiveDocTypeLabel}
                </div>
                {(() => {
                  const cleanSub = wordSubtitle || nfcTitle;
                  const isLaw = /^(?:bộ )?luật$/iu.test(effectiveDocTypeLabel);
                  return (
                    <>
                      <div className={`font-bold text-[14.5px] sm:text-lg leading-snug ${isLaw ? 'uppercase tracking-wide' : ''}`}>
                        {cleanSub}
                      </div>
                      {!isLaw && <div className="w-24 sm:w-28 h-[1.5px] bg-slate-700 dark:bg-slate-400 mx-auto pt-0.5" />}
                      {officialHeader.enactingAuthority && (
                        <div className="pt-3 font-bold uppercase text-[14px] sm:text-[15.5px] tracking-wide text-slate-900 dark:text-slate-100">
                          {officialHeader.enactingAuthority}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div className="font-sans text-slate-800 dark:text-slate-200">
                <WordDocumentNodes nodes={filteredProvisions} notesByProvId={notesByProvId} noteIndexByProvId={noteIndexByProvId} onOpenNote={handleOpenNoteEditor} />
              </div>
              {(() => {
                const legacyFooter = collectLegacyClosingFooter(filteredProvisions);
                return legacyFooter ? <FormalClosingFooterBlock rawContent={legacyFooter} /> : null;
              })()}
            </article>
          )}
        </div>
      </section>

      {/* THẺ GIỚI THIỆU Trợ lý NLaws SIÊU GỌN — chỉ hiện Mobile/Tablet (trên PC đã có thẻ giới thiệu ở cột trái) */}
      <section className="xl:hidden rounded-xl border border-blue-200/70 dark:border-blue-900/60 bg-gradient-to-r from-navy-950 via-navy-900 to-blue-950 text-white px-3.5 py-3 sm:px-4 sm:py-3.5 shadow-md">
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-300 shrink-0">
                ✦ Trợ lý NLaws
              </span>
              <span className="text-white/25">|</span>
              <span className="text-xs sm:text-[13px] font-bold text-white truncate">
                Áp dụng {doc.docNumber} vào thực tế
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0" role="tablist" aria-label="Tính năng NLUATSO">
              {(['Hỏi đáp AI', 'Soạn thảo', 'Tính toán'] as const).map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={ctaFeatureIdx === idx}
                  onClick={() => setCtaFeatureIdx(idx)}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold transition ${
                    ctaFeatureIdx === idx
                      ? 'bg-blue-500/35 text-blue-100 border border-blue-400/50'
                      : 'bg-white/5 text-slate-300/80 border border-transparent hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative h-5 overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.p
                key={ctaFeatureIdx}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="text-[11.5px] sm:text-xs text-slate-200/95 truncate leading-5"
              >
                {ctaFeatureIdx === 0
                  ? 'Đối chiếu chính xác Điều, Khoản còn hiệu lực & gợi ý hướng xử lý vụ việc bằng ngôn ngữ đời thường.'
                  : ctaFeatureIdx === 1
                  ? 'Soạn hợp đồng, đơn từ, công văn pháp lý chuẩn mẫu theo đúng căn cứ luật hiện hành.'
                  : 'Tính nhanh thuế TNCN, BHXH 1 lần, lương làm thêm giờ OT, án phí & mức phạt giao thông.'}
              </motion.p>
            </AnimatePresence>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/?tab=rag&q=${encodeURIComponent(`Tư vấn áp dụng ${doc.docNumber} (${safeTitle.slice(0, 80)})`)}`}
              className="px-3.5 py-1.5 rounded-lg bg-blue-500 hover:bg-blue-400 text-white text-[11.5px] font-extrabold shadow-sm transition"
            >
              Hỏi AI ngay →
            </Link>
            <Link
              href="/?tab=draft"
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-[11.5px] font-bold transition"
            >
              Soạn văn bản
            </Link>
            <Link
              href="/?tab=search"
              className="nlaws-home-intro-btn nlaws-home-intro-btn-dark inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/15 border border-blue-300/25 text-blue-100 text-[11.5px] font-bold transition"
            >
              <svg className="w-3.5 h-3.5 shrink-0 opacity-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 10.5L12 3l9 7.5" />
                <path d="M5.5 9.5V20h13V9.5" />
              </svg>
              <span>Trang chủ</span>
            </Link>
          </div>
        </div>
      </section>
      </div>

      {/* CỘT PHẢI PC: STICKY GẮN CỘT 3 — CỐ ĐỊNH KHI ĐỌC, TỰ CUỘN LÊN THEO VÙNG GIỮA KHI CHẠM FOOTER (v205.96c) */}
      <aside className="hidden xl:flex xl:flex-col sticky top-[66px] h-[calc(100vh-80px)] w-[272px] z-20 gap-2.5">
        <div className="shrink-0 relative z-30">
          <DocQuickSearchBar
            variant="sidebar"
            currentDocNumber={doc.docNumber}
            isScrolled={false}
            headerVisible
            onSessionAdded={() => setRecentSessions(loadRecentDocSessions())}
          />
        </div>
        <div className="flex-1 min-h-0 flex flex-col rounded-2xl bg-white dark:bg-[#131C31] border border-slate-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden">
        <div className="px-3.5 py-3 border-b border-slate-900/[0.05] dark:border-white/[0.07] space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-navy-900 dark:text-white">
              Mục lục văn bản
            </span>
            <span
              ref={pcReadProgressTextRef}
              className="px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[10px] font-bold tabular-nums"
            >
              0%
            </span>
          </div>
          <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              ref={pcReadProgressBarRef}
              className="h-full w-full bg-blue-600 origin-left"
              style={{ transform: 'scaleX(0)' }}
            />
          </div>
          {tocEntries.length > 0 && (
            <>
              <input
                type="text"
                value={tocQuery}
                onChange={(e) => setTocQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredTocEntries.length > 0) {
                    e.preventDefault();
                    handleJumpToProvision(filteredTocEntries[0].id);
                  }
                }}
                aria-label="Tìm điều trong mục lục" placeholder="Nhập số Điều rồi Enter..."
                className="w-full rounded-xl border-0 bg-white dark:bg-[#0f172a] px-3 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 shadow-[0_2px_10px_-2px_rgba(37,99,235,0.08),0_1px_3px_rgba(15,23,42,0.05)] focus:outline-none focus:shadow-[0_0_0_1.5px_rgba(37,99,235,0.72),0_0_0_4px_rgba(37,99,235,0.12)] transition-shadow"
              />
              <div className="flex items-center gap-1">
                {(
                  [
                    { key: 'ALL', label: `Tất cả (${tocEntries.length})` },
                    { key: 'CHAPTER', label: `Chương (${tocCounts.chapters})` },
                    { key: 'ARTICLE', label: `Điều (${tocCounts.articles})` }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setTocLevelFilter(tab.key)}
                    className={`flex-1 rounded-md px-1.5 py-1 text-[10.5px] font-bold border transition ${
                      tocLevelFilter === tab.key
                        ? 'bg-navy-900 dark:bg-blue-600 text-white border-navy-900 dark:border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain nlaws-scroll-fade p-2 space-y-0.5" aria-label="Mục lục văn bản PC">
          {tocEntries.length === 0 ? (
            <div className="py-8 px-3 text-center text-xs text-slate-400">
              Văn bản này không có mục lục phân cấp.
            </div>
          ) : filteredTocEntries.length === 0 ? (
            <div className="py-8 px-3 text-center text-xs text-slate-500 dark:text-slate-400">
              Không tìm thấy mục nào khớp &ldquo;{tocQuery}&rdquo;.
            </div>
          ) : (
            filteredTocEntries.map((item) => {
              const isMajor = item.level === 'PART' || item.level === 'CHAPTER';
              const isSection = item.level === 'SECTION';
              const isActive = activeTocId === item.id;
              return (
                <button
                  key={`pc-toc-${item.id}`}
                  type="button"
                  onClick={() => handleJumpToProvision(item.id)}
                  className={`w-full text-left rounded-lg px-2.5 py-1.5 transition text-[11.5px] leading-snug ${
                    isMajor
                      ? 'font-extrabold text-navy-950 dark:text-white bg-slate-50/90 dark:bg-slate-800/60 mt-1'
                      : isSection
                      ? 'pl-4 font-bold italic text-navy-800 dark:text-blue-300'
                      : 'pl-5 font-medium text-slate-700 dark:text-slate-300'
                  } ${
                    isActive
                      ? 'ring-1 ring-blue-500 bg-blue-50/90 dark:bg-blue-500/20 text-blue-800 dark:text-blue-200'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className={isMajor ? 'uppercase' : 'font-bold text-slate-900 dark:text-slate-100'}>
                    {item.code}{tocFlags.has(item.id)?` · ${tocFlags.get(item.id)}`:""}
                  </span>
                  {item.heading && (
                    <span className="text-slate-500 dark:text-slate-400 font-normal">
                      {isMajor ? ` — ${item.heading}` : `. ${item.heading}`}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </nav>
              </div>
      </aside>

      {/* v205.82: NÚT PHIÊN SIÊU GỌN CẠNH TRÁI — không che chữ, trượt mượt khi mở bàn phím */}
      <button
        type="button"
        onPointerDown={handleSessionsTabPointerDown}
        style={{
          top: fullViewportH > 0 ? `${Math.round((sessionsTabTopPct / 100) * fullViewportH)}px` : `${sessionsTabTopPct}%`,
          transform: `translate3d(0, ${keyboardShiftY}px, 0)${sessionsTabDragging ? ' scale(1.06)' : ''}`,
          transition: sessionsTabDragging
            ? 'box-shadow 140ms ease'
            : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease, box-shadow 150ms ease'
        }}
        aria-label="Mở lịch sử 10 phiên tra cứu văn bản (kéo lên xuống để đổi vị trí)"
        title="Chạm để mở 10 phiên gần đây • Giữ kéo lên/xuống để đổi vị trí"
        className={`xl:hidden fixed left-0 z-30 select-none w-[26px] inline-flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 rounded-r-lg bg-white/95 dark:bg-[#0f172a]/95 border border-l-0 border-slate-200/90 dark:border-slate-700 shadow-md text-navy-900 dark:text-slate-100 ${
          sessionsTabDragging ? 'touch-none shadow-xl ring-2 ring-blue-500/40 cursor-grabbing' : 'touch-pan-y hover:bg-blue-50 dark:hover:bg-slate-800 cursor-grab'
        }`}
      >
        <svg className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
          <path d="M12 7v5l4 2" />
        </svg>
        <span className="text-[9.5px] font-extrabold leading-none tabular-nums text-blue-700 dark:text-blue-300">
          {recentSessions.length}
        </span>
      </button>

      {/* v205.83: NGĂN KÉO TRƯỢT TỪ BÊN TRÁI (MOBILE/TABLET) — N-MDS motion/react luôn có hoạt ảnh mở & đóng mượt */}
      <ModalPortal open={sessionsDrawerAnim.mounted} onClose={() => setSessionsDrawerOpen(false)}>
        <AnimatePresence>
          {sessionsDrawerOpen && (
            <div
              key="sessions-drawer-root"
              className="fixed inset-0 z-[90] flex justify-start overscroll-none"
              role="dialog"
              aria-modal="true"
              aria-label="Lịch sử phiên tra cứu văn bản"
            >
              <motion.div
                key="sessions-drawer-backdrop"
                aria-hidden="true"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="fixed inset-0 nlaws-blur-overlay"
                onClick={() => setSessionsDrawerOpen(false)}
              />
              <motion.aside
                key="sessions-drawer-panel"
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%', transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                drag="x"
                dragConstraints={{ left: -340, right: 0 }}
                dragElastic={0.12}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -68 || info.velocity.x < -400) {
                    setSessionsDrawerOpen(false);
                  }
                }}
                className="relative z-10 w-[86vw] max-w-[340px] h-full nlaws-soft-glass-float flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <RecentDocSessionsPanel
                  sessions={recentSessions}
                  currentDocNumber={doc.docNumber}
                  onRemove={(num) => setRecentSessions(removeRecentDocSession(num))}
                  onClearAll={() => {
                    clearRecentDocSessions();
                    const kept = recordRecentDocSession({
                      docNumber: doc.docNumber,
                      title: safeTitle || doc.title || doc.docNumber,
                      docType: doc.docType,
                      validityStatus: doc.validityStatus,
                      href: canonicalPath
                    });
                    setRecentSessions(kept);
                  }}
                  onNavigate={() => setSessionsDrawerOpen(false)}
                  onCloseDrawer={() => setSessionsDrawerOpen(false)}
                />
              </motion.aside>
            </div>
          )}
        </AnimatePresence>
      </ModalPortal>

      {/* v205.76: CỤM ĐIỀU HƯỚNG NHANH NỔI — 100% GPU 120FPS + MỤC LỤC NÉP SIÊU GỌN */}
      {tocEntries.length > 0 && (() => {
        const showFloatingTools = docScrolledPastTop || inlineSearchOutOfView;
        const isTocDocked = showFloatingTools && !docHeaderVisible && !fabMenuOpen && !floatingSearchOpen;
        return (
        <div
          ref={fabFooterLiftRef}
          className="fixed bottom-5 sm:bottom-6 right-3.5 sm:right-5 xl:right-[max(312px,calc(50%-428px))] z-40 pointer-events-none"
          style={{ willChange: 'transform' }}
        >
        <div
          ref={fabClusterRef}
          style={{
            transform: `translate3d(${isTocDocked ? '14px' : '0px'}, 0, 0)`,
            transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform'
          }}
          className="pointer-events-auto flex flex-col items-end gap-2"
        >
          {/* v205.83 / v205.88: Thanh ‹ › nổi 1 chạm với hoạt ảnh N-MDS mượt */}
          <AnimatePresence>
          {!floatingSearchOpen && docFilter.trim() && domMatches.length > 0 && (
            <motion.div
              key="floating-find-stepper"
              initial={{ opacity: 0, y: 8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1, x: isTocDocked ? -14 : 0 }}
              exit={{ opacity: 0, y: 6, scale: 0.94 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="origin-bottom-right inline-flex items-center gap-1 rounded-full border border-amber-300/90 dark:border-amber-700/80 bg-white/95 dark:bg-[#0f172a]/95 p-1 shadow-xl ring-1 ring-amber-500/15"
            >
              <button
                type="button"
                onClick={() => activateFindMark(activeMatchIdx - 1, true)}
                aria-label="Kết quả tìm kiếm trước"
                title="Kết quả trước"
                className="nlaws-pressable w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-slate-800 dark:text-slate-100 flex items-center justify-center text-sm font-extrabold"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => {
                  setFloatingSearchOpen(true);
                  setFindPreviewOpen(true);
                }}
                title="Bấm để mở danh sách vị trí / đổi từ khóa"
                className="px-2 h-7 rounded-full bg-amber-100/90 dark:bg-amber-900/50 text-amber-950 dark:text-amber-200 font-mono text-[11px] font-extrabold tabular-nums"
              >
                {activeMatchIdx + 1}/{domMatches.length}
              </button>
              <button
                type="button"
                onClick={() => activateFindMark(activeMatchIdx + 1, true)}
                aria-label="Kết quả tìm kiếm tiếp theo"
                title="Kết quả tiếp theo"
                className="nlaws-pressable w-7 h-7 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-slate-800 dark:text-slate-100 flex items-center justify-center text-sm font-extrabold"
              >
                ›
              </button>
              <button
                type="button"
                onClick={() => setDocFilter('')}
                aria-label="Xóa tìm kiếm"
                title="Tắt tìm kiếm"
                className="w-6 h-6 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center text-[11px] font-bold"
              >
                ✕
              </button>
            </motion.div>
          )}
          </AnimatePresence>

          <AnimatePresence>
          {floatingSearchOpen && (
            <motion.div
              key="floating-search-popup"
              initial={{ opacity: 0, y: 10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              transition={{ duration: 0.19, ease: [0.22, 1, 0.36, 1] }}
              className="origin-bottom-right flex flex-col gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] p-2 shadow-2xl ring-1 ring-slate-900/5 dark:ring-white/10 w-[min(92vw,340px)] sm:w-[360px]"
            >
              {docFilter.trim() && domMatches.length > 0 && findPreviewOpen && (
                <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 overflow-hidden">
                  <div className="px-2.5 py-1 bg-slate-100/80 dark:bg-slate-800/80 flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                    <span>{domMatches.length} vị trí chứa &ldquo;{docFilter.trim()}&rdquo;</span>
                    <button
                      type="button"
                      onClick={() => setFindPreviewOpen(false)}
                      className="text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Thu gọn
                    </button>
                  </div>
                  <div className="max-h-[168px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                    {domMatches.slice(0, 60).map((item) => {
                      const isCur = item.idx === activeMatchIdx;
                      return (
                        <button
                          key={item.idx}
                          type="button"
                          onClick={() => activateFindMark(item.idx, true)}
                          className={`w-full text-left px-2.5 py-1.5 text-[11px] transition-colors flex flex-col gap-0.5 ${
                            isCur
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-l-2 border-l-amber-500'
                              : 'hover:bg-white dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-extrabold text-blue-700 dark:text-blue-400 truncate">
                              {item.contextTitle}
                            </span>
                            <span className="font-mono text-[9.5px] font-bold text-slate-400 shrink-0">
                              #{item.idx + 1}
                            </span>
                          </div>
                          <div className="text-slate-700 dark:text-slate-300 leading-snug line-clamp-2">
                            <span>{item.before}</span>
                            <mark className="bg-amber-200/90 dark:bg-amber-500/40 text-slate-950 dark:text-amber-100 font-bold rounded px-0.5">
                              {item.match}
                            </mark>
                            <span>{item.after}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (domMatches.length > 0) {
                    activateFindMark(activeMatchIdx + 1, true);
                  } else if (docFilter.trim()) {
                    handleQuickJumpByInput(docFilter.trim());
                  }
                }}
                className="flex items-center gap-1"
              >
                <div className="relative flex items-center flex-1 min-w-0">
                  <svg
                    className="pointer-events-none absolute left-2.5 w-3.5 h-3.5 text-slate-400"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <input
                    data-raw-input="true"
                    type="text"
                    inputMode="search"
                    autoFocus
                    value={docFilter}
                    onChange={(e) => {
                      setDocFilter(e.target.value);
                      setFindPreviewOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setFloatingSearchOpen(false);
                      else if (e.key === 'Enter' && e.shiftKey && domMatches.length > 0) {
                        e.preventDefault();
                        activateFindMark(activeMatchIdx - 1, true);
                      }
                    }}
                    placeholder="Tìm từ khóa (VD: 50)..."
                    className="min-w-0 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-6 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                  />
                  {docFilter && (
                    <button
                      type="button"
                      onClick={() => setDocFilter('')}
                      aria-label="Xóa từ khóa"
                      className="absolute right-1.5 text-slate-400 hover:text-slate-700 text-[11px] font-bold px-1"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {docFilter.trim() && (
                  <>
                    <span className="px-1.5 py-1 rounded-lg bg-amber-100/90 dark:bg-amber-900/50 text-amber-900 dark:text-amber-200 font-mono text-[10.5px] font-bold shrink-0">
                      {domMatches.length > 0 ? `${activeMatchIdx + 1}/${domMatches.length}` : '0'}
                    </span>
                    <button
                      type="button"
                      disabled={domMatches.length === 0}
                      onClick={() => activateFindMark(activeMatchIdx - 1, true)}
                      aria-label="Kết quả trước"
                      className="nlaws-pressable w-7 h-7 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 flex items-center justify-center text-sm font-extrabold shrink-0"
                    >
                      ‹
                    </button>
                    <button
                      type="button"
                      disabled={domMatches.length === 0}
                      onClick={() => activateFindMark(activeMatchIdx + 1, true)}
                      aria-label="Kết quả tiếp theo"
                      className="nlaws-pressable w-7 h-7 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 flex items-center justify-center text-sm font-extrabold shrink-0"
                    >
                      ›
                    </button>
                    {domMatches.length > 0 && !findPreviewOpen && (
                      <button
                        type="button"
                        onClick={() => setFindPreviewOpen(true)}
                        aria-label="Mở danh sách vị trí"
                        title="Xem danh sách vị trí"
                        className="nlaws-pressable w-7 h-7 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center text-[11px] font-extrabold shrink-0"
                      >
                        ☰
                      </button>
                    )}
                  </>
                )}
              </form>
              {quickJumpFeedback && (
                <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 px-1">
                  {quickJumpFeedback}
                </div>
              )}
            </motion.div>
          )}
          </AnimatePresence>

          <div className="flex items-center gap-1.5">
            <div
              aria-hidden={!showFloatingTools}
              style={{
                opacity: showFloatingTools || fabMenuOpen || floatingSearchOpen || Boolean(docFilter) ? 1 : 0,
                transform:
                  showFloatingTools || fabMenuOpen || floatingSearchOpen || Boolean(docFilter)
                    ? 'translate3d(0, 0, 0) scale(1)'
                    : 'translate3d(0, 8px, 0) scale(0.92)',
                transition:
                  'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: 'transform, opacity'
              }}
              className={`flex items-center gap-1.5 ${
                showFloatingTools || fabMenuOpen || floatingSearchOpen || Boolean(docFilter)
                  ? 'pointer-events-auto'
                  : 'pointer-events-none'
              }`}
            >
              <div className="relative">
                <AnimatePresence>
                {fabMenuOpen && (
                  <motion.div
                    key="fab-quick-menu"
                    initial={{ opacity: 0, y: 10, scale: 0.93 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.94 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="origin-bottom-left sm:origin-bottom-right absolute bottom-11 left-0 sm:left-auto sm:right-0 flex flex-col gap-1 rounded-2xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-[#0f172a] p-1.5 shadow-2xl ring-1 ring-slate-900/5 dark:ring-white/10 min-w-[200px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFabMenuOpen(false);
                        setAiOpen((v) => !v);
                      }}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-left transition ${
                        aiOpen
                          ? 'bg-indigo-600 text-white'
                          : 'text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z" />
                      </svg>
                      <span>Bình luận AI</span>
                    </button>
                    {timeline && timeline.events.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFabMenuOpen(false);
                          setTimelineOpen((v) => !v);
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-800 text-left transition"
                      >
                        <svg className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" />
                        </svg>
                        <span>Lịch sử hiệu lực ({timeline.events.length})</span>
                      </button>
                    )}
                    {clusters.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFabMenuOpen(false);
                          setClusterOpen((v) => !v);
                        }}
                        className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-800 text-left transition"
                      >
                        <svg className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="6" cy="12" r="3" />
                          <circle cx="18" cy="6" r="3" />
                          <circle cx="18" cy="18" r="3" />
                          <path d="M8.7 10.7l6.6-3.4M8.7 13.3l6.6 3.4" />
                        </svg>
                        <span>Cụm VB liên quan ({clusters.reduce((sum, c) => sum + c.members.length, 0)})</span>
                      </button>
                    )}
                    <div className="my-0.5 h-px bg-slate-100 dark:bg-slate-800" />
                    <button
                      type="button"
                      onClick={() => {
                        handleToggleSmartSave();
                        setFabMenuOpen(false);
                      }}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-left transition ${
                        isSmartSaved
                          ? 'text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30'
                          : 'text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill={isSmartSaved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z" />
                      </svg>
                      <span>{isSmartSaved ? 'Đã lưu văn bản' : 'Lưu văn bản'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFabMenuOpen(false);
                        window.location.href = docxDownloadUrl;
                      }}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-800 text-left transition"
                    >
                      <svg className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                      <span>Tải DOCX tái dựng</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFabMenuOpen(false);
                        setShareOpen(true);
                      }}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-800 text-left transition"
                    >
                      <svg className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="18" cy="5" r="3" />
                        <circle cx="6" cy="12" r="3" />
                        <circle cx="18" cy="19" r="3" />
                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                      </svg>
                      <span>Chia sẻ văn bản</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFabMenuOpen(false);
                        toggleReadingComfort();
                      }}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-left transition ${
                        readingComfort
                          ? 'bg-amber-100/90 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200'
                          : 'text-slate-800 dark:text-slate-100 hover:bg-amber-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <svg className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H9a3 3 0 0 1 3 3v14a2.5 2.5 0 0 0-2.5-2.5H4.5A2.5 2.5 0 0 1 2 15V5.5z" />
                        <path d="M22 5.5A2.5 2.5 0 0 0 19.5 3H15a3 3 0 0 0-3 3v14a2.5 2.5 0 0 1 2.5-2.5h5A2.5 2.5 0 0 0 22 15V5.5z" />
                      </svg>
                      <span>{readingComfort ? 'Tắt chế độ đọc sách' : 'Chế độ đọc sách'}</span>
                    </button>
                  </motion.div>
                )}
                </AnimatePresence>
                <button
                  type="button"
                  onClick={() => {
                    setFloatingSearchOpen(false);
                    setQuickJumpOpen(false);
                    setFabMenuOpen((v) => !v);
                  }}
                  aria-label="Tiện ích nhanh (Lưu, Tải, Chia sẻ)"
                  aria-expanded={fabMenuOpen}
                  title="Tiện ích nhanh (Lưu, Tải, Chia sẻ)"
                  className={`nlaws-pressable inline-flex items-center justify-center w-9 h-9 rounded-full border ring-1 text-base font-black transition-[transform,box-shadow,background-color,border-color] duration-200 ${
                    fabMenuOpen
                      ? 'bg-blue-600 text-white border-blue-500 ring-blue-500/30 shadow-[0_8px_22px_-4px_rgba(37,99,235,0.55)] rotate-45'
                      : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border-slate-300/95 dark:border-slate-600 ring-slate-900/[0.06] dark:ring-white/10 shadow-[0_6px_18px_-3px_rgba(15,23,42,0.28),0_2px_6px_-1px_rgba(15,23,42,0.16)] hover:shadow-[0_10px_24px_-4px_rgba(15,23,42,0.34)] hover:border-blue-400/80 hover:bg-blue-50/70 dark:hover:bg-slate-700'
                  }`}
                >
                  +
                </button>
              </div>

              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                aria-label="Lên đầu văn bản"
                title="Lên đầu văn bản"
                className="nlaws-pressable inline-flex items-center justify-center w-9 h-9 rounded-full bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-300/95 dark:border-slate-600 ring-1 ring-slate-900/[0.06] dark:ring-white/10 shadow-[0_6px_18px_-3px_rgba(15,23,42,0.28),0_2px_6px_-1px_rgba(15,23,42,0.16)] hover:shadow-[0_10px_24px_-4px_rgba(15,23,42,0.34)] hover:border-blue-400/80 hover:bg-blue-50/70 dark:hover:bg-slate-700 text-xs font-extrabold transition-[transform,box-shadow,background-color,border-color] duration-200"
              >
                ↑
              </button>

              {provisions.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFabMenuOpen(false);
                    setQuickJumpOpen(false);
                    setFloatingSearchOpen((v) => !v);
                  }}
                  aria-label="Dò nhanh Điều, từ khóa"
                  title="Dò nhanh Điều, từ khóa"
                  className={`nlaws-pressable relative inline-flex items-center justify-center w-9 h-9 rounded-full border ring-1 transition-[transform,box-shadow,background-color,color,border-color] duration-200 ${
                    floatingSearchOpen || docFilter
                      ? 'bg-blue-600 text-white border-blue-500 ring-blue-500/30 shadow-[0_8px_22px_-4px_rgba(37,99,235,0.55)]'
                      : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white border-slate-300/95 dark:border-slate-600 ring-slate-900/[0.06] dark:ring-white/10 shadow-[0_6px_18px_-3px_rgba(15,23,42,0.28),0_2px_6px_-1px_rgba(15,23,42,0.16)] hover:shadow-[0_10px_24px_-4px_rgba(15,23,42,0.34)] hover:border-blue-400/80 hover:bg-blue-50/70 dark:hover:bg-slate-700'
                  }`}
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  {docFilter && !floatingSearchOpen && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-white dark:ring-slate-900" />
                  )}
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setFabMenuOpen(false);
                setFloatingSearchOpen(false);
                setQuickJumpOpen(false);
                setDocHeaderVisible(true);
                setTocOpen(true);
              }}
              aria-label="Mở mục lục văn bản"
              className={`min-h-11 min-w-11 xl:hidden nlaws-pressable inline-flex items-center justify-center bg-navy-900 dark:bg-blue-600 hover:bg-navy-800 dark:hover:bg-blue-500 text-white text-xs font-extrabold shadow-lg border border-white/15 transition-[padding,border-radius] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isTocDocked
                  ? 'rounded-l-2xl rounded-r-none border-r-0 pl-3 pr-2.5 py-2.5 min-w-[44px] min-h-[44px]'
                  : 'rounded-full px-3.5 py-2'
              }`}
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.3}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h12M4 18h8" />
              </svg>
              <span
                style={{
                  maxWidth: isTocDocked ? '0px' : '118px',
                  opacity: isTocDocked ? 0 : 1,
                  marginLeft: isTocDocked ? '0px' : '6px',
                  transition: 'max-width 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease-out, margin-left 280ms cubic-bezier(0.22, 1, 0.36, 1)'
                }}
                className="inline-flex items-center gap-1.5 overflow-hidden whitespace-nowrap"
              >
                <span>Mục lục</span>
                <span
                  ref={mobileTocProgressRef}
                  className="px-1.5 py-0.5 rounded-full bg-white/15 text-[10px] font-bold tabular-nums shrink-0"
                >
                  {tocEntries.length}
                </span>
              </span>
            </button>
          </div>
        </div>
        </div>
        );
      })()}

      {/* NGĂN KÉO MỤC LỤC NHANH (FLOATING TOC DRAWER) */}
      <ModalPortal open={tocAnim.mounted} onClose={() => setTocOpen(false)}>
        <div
          className={`fixed inset-0 z-[90] flex justify-end nlaws-blur-overlay overscroll-none ${
            tocAnim.phase === 'enter' ? 'nlaws-backdrop-enter' : 'nlaws-backdrop-exit pointer-events-none'
          }`}
          onClick={() => setTocOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Mục lục văn bản"
        >
          <aside
            className={`self-end h-[82dvh] w-full rounded-t-3xl pb-[env(safe-area-inset-bottom)] nlaws-soft-glass-float flex flex-col ${
              tocAnim.phase === 'enter' ? 'nlaws-sheet-enter' : 'nlaws-sheet-exit'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-extrabold uppercase tracking-wider text-navy-900 dark:text-white flex items-center gap-2">
                  <span>Mục lục văn bản</span>
                  <span
                    ref={drawerReadProgressRef}
                    className="px-1.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[10px] font-bold tabular-nums"
                  >
                    {readProgressPctRef.current}%
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {doc.docNumber} • {tocEntries.length} mục
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTocOpen(false)}
                className="nlaws-pressable w-8 h-8 rounded-full bg-slate-100 dark:bg-white/[0.08] text-slate-600 dark:text-slate-200 hover:text-navy-900 dark:hover:text-white flex items-center justify-center text-xs font-bold shrink-0"
                aria-label="Đóng mục lục"
              >
                ✕
              </button>
            </div>

            <div className="p-3 border-b border-slate-100 dark:border-slate-800/80 space-y-2">
              <input
                type="text"
                value={tocQuery}
                onChange={(e) => setTocQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredTocEntries.length > 0) {
                    e.preventDefault();
                    handleJumpToProvision(filteredTocEntries[0].id);
                  }
                }}
                aria-label="Tìm điều trong mục lục" placeholder="Nhập số Điều (VD: 244) rồi Enter hoặc lọc..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { key: 'ALL', label: `Tất cả (${tocEntries.length})` },
                    { key: 'CHAPTER', label: `Chương/Mục (${tocCounts.chapters})` },
                    { key: 'ARTICLE', label: `Điều (${tocCounts.articles})` }
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setTocLevelFilter(tab.key)}
                    className={`flex-1 rounded-lg px-2 py-1 text-[11px] font-bold border transition-colors ${
                      tocLevelFilter === tab.key
                        ? 'bg-navy-900 dark:bg-blue-600 text-white border-navy-900 dark:border-blue-600'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <nav className="flex-1 overflow-y-auto overscroll-contain overscroll-y-contain [-webkit-overflow-scrolling:touch] nlaws-scroll-fade p-2.5 space-y-1">
              {filteredTocEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Không tìm thấy mục nào khớp "{tocQuery}".
                </div>
              ) : (
                filteredTocEntries.map((item) => {
                  const isMajor = item.level === 'PART' || item.level === 'CHAPTER';
                  const isSection = item.level === 'SECTION';
                  const isActive = activeTocId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleJumpToProvision(item.id)}
                      className={`nlaws-pressable w-full text-left rounded-xl px-3 py-2 transition-colors text-xs leading-snug ${
                        isMajor
                          ? 'font-extrabold text-navy-950 dark:text-white bg-slate-50/90 dark:bg-slate-800/60 mt-1.5'
                          : isSection
                          ? 'pl-5 font-bold italic text-navy-800 dark:text-blue-300'
                          : 'pl-6 font-medium text-slate-700 dark:text-slate-300'
                      } ${
                        isActive
                          ? 'ring-1 ring-blue-500 bg-blue-50/90 dark:bg-blue-500/20 text-blue-800 dark:text-blue-200'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800/80'
                      }`}
                    >
                      <span className={isMajor ? 'uppercase' : 'font-bold text-slate-900 dark:text-slate-100'}>
                        {item.code}{tocFlags.has(item.id)?` · ${tocFlags.get(item.id)}`:""}
                      </span>
                      {item.heading && (
                        <span className="text-slate-600 dark:text-slate-400 font-normal">
                          {isMajor ? ` — ${item.heading}` : `. ${item.heading}`}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </nav>
          </aside>
        </div>
      </ModalPortal>

      <ModalPortal open={noteModalAnim.mounted} onClose={() => setEditingNoteNode(null)}>
        <div
          className={`fixed inset-0 z-[90] flex items-center justify-center p-4 nlaws-blur-overlay overscroll-none ${noteModalAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}
          onClick={() => setEditingNoteNode(null)}
        >
          <div
            className={`w-full max-w-md rounded-2xl nlaws-soft-glass-float p-4 space-y-3 ${noteModalAnim.exiting ? 'nlaws-modal-exit' : 'nlaws-modal-enter'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-extrabold text-navy-950 dark:text-white truncate">
                Ghi chú: {activeEditingNote ? nfc(activeEditingNote.code) : ''}
              </div>
              <button
                type="button"
                onClick={() => setEditingNoteNode(null)}
                aria-label="Đóng ghi chú"
                className="h-7 w-7 rounded-full bg-slate-100 dark:bg-white/[0.08] text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
              >
                ✕
              </button>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-600 dark:text-slate-400">Màu đánh dấu:</span>
              {([
                { id: 'amber', label: 'Vàng', cls: 'bg-amber-400' },
                { id: 'blue', label: 'Xanh', cls: 'bg-blue-500' },
                { id: 'rose', label: 'Đỏ', cls: 'bg-rose-500' }
              ] as const).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setDraftNoteColor(c.id)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 ${
                    draftNoteColor === c.id
                      ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] dark:bg-blue-950/50 dark:text-blue-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${c.cls}`} />
                  {c.label}
                </button>
              ))}
            </div>
            <textarea
              value={draftNoteText}
              onChange={(e) => setDraftNoteText(e.target.value)}
              rows={4}
              placeholder="Nhập ghi chú cá nhân, lưu ý áp dụng hoặc mốc vụ việc cho điều luật này..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100 focus:border-[#1D4ED8] focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2 pt-1">
              {editingNoteNode && notesByProvId.has(editingNoteNode.id) ? (
                <button
                  type="button"
                  onClick={() => handleDeleteNote(editingNoteNode.id)}
                  className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold"
                >
                  Xóa ghi chú
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={handleSaveNote}
                className="px-4 py-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold"
              >
                Lưu ghi chú
              </button>
            </div>
          </div>
        </div>
      </ModalPortal>

      {/* NGĂN KÉO GỘP NHÓM TIỆN ÍCH CHỈ DÀNH CHO MOBILE */}
      <ModalPortal open={mobileActionsAnim.mounted} onClose={() => setMobileActionsOpen(false)}>
        <div className={`fixed inset-0 z-[90] sm:hidden flex flex-col justify-end nlaws-blur-overlay overscroll-none ${mobileActionsAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}>
          <div
            className="flex-1"
            onClick={() => setMobileActionsOpen(false)}
            aria-hidden="true"
          />
          <div className={`rounded-t-3xl nlaws-soft-glass-float p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-4 max-h-[80dvh] overflow-y-auto overscroll-contain overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] ${mobileActionsAnim.exiting ? 'nlaws-sheet-exit' : 'nlaws-sheet-enter'}`}>
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-extrabold uppercase tracking-wide text-navy-950 dark:text-white">
                Tiện ích văn bản
              </span>
              <button
                type="button"
                onClick={() => setMobileActionsOpen(false)}
                aria-label="Đóng tiện ích văn bản"
                className="h-7 w-7 rounded-full bg-slate-100 dark:bg-white/[0.08] text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400">
                Phân tích &amp; Hiệu lực
              </div>
              <div className="grid grid-cols-2 gap-2">
                {timeline && timeline.events.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTimelineOpen((v) => !v);
                      setMobileActionsOpen(false);
                    }}
                    className="px-3 py-2.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-[#1D4ED8] dark:text-blue-200 text-xs font-bold text-left"
                  >
                    Lịch sử hiệu lực ({timeline.events.length})
                  </button>
                )}
                {clusters.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setClusterOpen((v) => !v);
                      setMobileActionsOpen(false);
                    }}
                    className="px-3 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 text-xs font-bold text-left"
                  >
                    Cụm VB liên quan ({clusters.reduce((sum, c) => sum + c.members.length, 0)})
                  </button>
                )}
              </div>
            </div>

            {docNotes.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400">
                  Ghi chú cá nhân
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNotesPanelOpen(true);
                    setMobileActionsOpen(false);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200 text-xs font-bold text-left"
                >
                  Ghi chú của tôi ({docNotes.length}) →
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-400">
                Xuất file &amp; Chia sẻ
              </div>
              <div className="grid grid-cols-3 gap-2">
                <a
                  href={docxDownloadUrl}
                  download
                  className="px-3 py-2.5 rounded-xl bg-navy-900 text-white text-xs font-bold text-center"
                >
                  Tải .docx
                </a>
                {isStaffOrAdmin && doc.sourceUrl && (
                  <a
                    href={doc.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold text-center"
                  >
                    Nguồn (Staff) ↗
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShareOpen(true);
                    setMobileActionsOpen(false);
                  }}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold text-center"
                >
                  Chia sẻ
                </button>
              </div>
            </div>
          </div>
        </div>
      </ModalPortal>

    </div>
    </Original.Provider>
    </StaffRole.Provider>
    </Equations.Provider>
    </Edition.Provider>
  );
}


/**
 * Bộ đọc văn bản dạng Word A4 chuẩn NĐ 30/2020/NĐ-CP — dùng chung trực tiếp từ trình đọc /van-ban/[slug]
 * cho màn hình Quản lý & Phê duyệt VB (Admin CMS) để đảm bảo hiển thị giống hệt 100% trang đọc công khai.
 */
export function LegalStandardWordPaper({
  doc,
  provisions,
  watermark,
  isDraftMode = false,
  draftSignatureColumns
}: {
  doc: {
    docNumber?: string;
    title?: string;
    issuingBody?: string;
    issueDate?: string;
    dateLineRaw?: string;
    docType?: string;
    docTypeLabel?: string;
  };
  provisions: LegalProvision[];
  watermark?: string;
  isDraftMode?: boolean;
  draftSignatureColumns?: Array<{ title: string; subtitle?: string; signerName?: string }>;
}) {

  const preambleRawText = useMemo(() => {
    const pNode = (provisions || []).find(
      (n) =>
        /^Phần\s+mở\s+đầu$/i.test(String(n.code || '').trim()) ||
        /^Căn\s+cứ\s+ban\s+hành$/i.test(String(n.heading || '').trim())
    );
    return nfc(pNode?.content || '');
  }, [provisions]);

  const officialHeader = useMemo(
    () =>
      resolveOfficialDocumentHeader({
        docNumber: doc.docNumber,
        docType: doc.docType,
        fallbackDocTypeLabel: doc.docTypeLabel || (isDraftMode ? '' : undefined),
        metadataTitle: doc.title,
        issuingBody: doc.issuingBody,
        issueDate: doc.issueDate,
        dateLineRaw: doc.dateLineRaw,
        rawHeaderText: preambleRawText
      }),
    [doc.dateLineRaw, doc.docNumber, doc.docType, doc.docTypeLabel, doc.issuingBody, doc.issueDate, doc.title, isDraftMode, preambleRawText]
  );

  const hasIssuingBody = Boolean(doc.issuingBody && doc.issuingBody.trim());
  const nfcIssuingBody = useMemo(() => nfc(doc.issuingBody || ''), [doc.issuingBody]);
  const effectiveDocTypeLabel = isDraftMode
    ? doc.docTypeLabel || ''
    : officialHeader.docTypeLabel;
  const headerDateLine = doc.dateLineRaw || officialHeader.formattedDateLine;

  const healedProvisions = useMemo(
    () => healFalsePositiveArticlesOnClient(provisions || []),
    [provisions]
  );

  const legacyFooter = useMemo(
    () => collectLegacyClosingFooter(healedProvisions),
    [healedProvisions]
  );

  const textSizeClass = 'text-[14px] sm:text-[15.5px]';

  const cleanSub = isDraftMode
    ? nfc(doc.title || '')
    : officialHeader.subtitle || officialHeader.displayTitle;
  const isLaw = /^(?:bộ )?luật$/iu.test(effectiveDocTypeLabel);

  return (
    <div>
      {/* TRANG GIẤY A4 CHUẨN TRÌNH ĐỌC /van-ban/[slug] (riêng bản soạn AI dùng Times New Roman chuẩn NĐ 30) */}
      <article
        className={`max-w-[820px] mx-auto bg-white dark:bg-[#0f172a] border border-slate-200/90 dark:border-slate-800 shadow-sm rounded-xl px-3.5 sm:px-10 py-5 sm:py-9 text-slate-800 dark:text-slate-200 break-words ${isDraftMode ? '' : 'font-sans'} ${textSizeClass}`}
        style={isDraftMode ? { fontFamily: '"Times New Roman", Times, Georgia, serif' } : undefined}
      >
        {watermark && (
          <div className="mb-4 pb-2.5 border-b border-dashed border-slate-200 dark:border-slate-800">
            <div className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200 px-3 py-1 text-center text-[10.5px] font-bold tracking-wide">
              {watermark}
            </div>
          </div>
        )}

        {/* QUỐC HIỆU & TIÊU NGỮ CHUẨN NGHỊ ĐỊNH 30/2020/NĐ-CP */}
        {hasIssuingBody ? (
          <div className="grid grid-cols-12 gap-2 sm:gap-4 text-center pb-5 mb-5 sm:pb-6 sm:mb-6 border-b border-slate-200/70 dark:border-slate-800 items-start">
            <div className="col-span-5 space-y-1">
              <div className="font-bold uppercase text-[10.5px] sm:text-[13px] leading-snug tracking-tight sm:tracking-wide">
                {nfcIssuingBody}
              </div>
              <div className="w-12 sm:w-20 h-[1px] bg-slate-800 dark:bg-slate-400 mx-auto" />
              {doc.docNumber && (
                <div className="text-[10.5px] sm:text-[13px] pt-1 break-words">
                  {isLaw ? 'Luật số: ' : 'Số: '}
                  {String(doc.docNumber).replace(/\.+$/, '')}
                </div>
              )}
            </div>
            <div className="col-span-7 space-y-1">
              <div className="font-bold uppercase text-[10.5px] sm:text-[13px] leading-snug tracking-tight sm:tracking-wide">
                CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
              </div>
              <div className="font-bold text-[10.5px] sm:text-[13.5px] leading-snug">
                Độc lập - Tự do - Hạnh phúc
              </div>
              <div className="w-24 sm:w-36 h-[1px] bg-slate-800 dark:bg-slate-400 mx-auto" />
              {headerDateLine && (
                <div className="italic text-[10.5px] sm:text-[13px] pt-1">
                  {headerDateLine}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="text-center pb-4 mb-5 border-b border-slate-200/70 dark:border-slate-800 space-y-1">
            <div className="font-bold uppercase text-[12px] sm:text-[14px] leading-snug tracking-wide">
              CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
            </div>
            <div className="font-bold text-[12.5px] sm:text-[14.5px] leading-snug">
              Độc lập - Tự do - Hạnh phúc
            </div>
            <div className="w-28 sm:w-40 h-[1px] bg-slate-800 dark:bg-slate-400 mx-auto" />
            {doc.dateLineRaw && (
              <div className="italic text-right text-[11.5px] sm:text-[13px] pt-2">
                {doc.dateLineRaw}
              </div>
            )}
            {doc.docNumber && (
              <div className="text-[12px] sm:text-[13.5px] pt-1">
                Số: {doc.docNumber}
              </div>
            )}
          </div>
        )}

        {(effectiveDocTypeLabel || cleanSub) && (
          <div className="text-center space-y-1.5 mb-6 sm:mb-7">
            {effectiveDocTypeLabel && (
              <div className="font-bold uppercase tracking-wide text-[15px] sm:text-lg">
                {effectiveDocTypeLabel}
              </div>
            )}
            {cleanSub && (
              <>
                <div className={`font-bold text-[14px] sm:text-lg leading-snug ${isLaw ? 'uppercase tracking-wide' : ''}`}>
                  {cleanSub}
                </div>
                {!isLaw && <div className="w-24 sm:w-28 h-[1.5px] bg-slate-700 dark:bg-slate-400 mx-auto pt-0.5" />}
              </>
            )}
            {!isDraftMode && officialHeader.enactingAuthority && (
              <div className="pt-3 font-bold uppercase text-[14px] sm:text-[15.5px] tracking-wide text-slate-900 dark:text-slate-100">
                {officialHeader.enactingAuthority}
              </div>
            )}
          </div>
        )}

        <div className={`${isDraftMode ? '' : 'font-sans'} text-slate-800 dark:text-slate-200`}>
          <WordDocumentNodes
            nodes={healedProvisions}
            isDraftMode={isDraftMode}
          />
        </div>
        {legacyFooter ? <FormalClosingFooterBlock rawContent={legacyFooter} /> : null}
        {draftSignatureColumns && draftSignatureColumns.length > 0 && (
          <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800/80">
            {draftSignatureColumns.length >= 2 ? (
              <div className="grid grid-cols-2 gap-4 sm:gap-8 text-center items-start">
                {draftSignatureColumns.map((col, idx) => (
                  <div key={idx} className="space-y-1">
                    {col.title && (
                      <div className="font-bold uppercase text-[12px] sm:text-[14px] text-slate-900 dark:text-slate-100 leading-snug">
                        {col.title}
                      </div>
                    )}
                    {col.subtitle && (
                      <div className="italic text-[11px] sm:text-[12.5px] text-slate-600 dark:text-slate-400 leading-snug">
                        {col.subtitle}
                      </div>
                    )}
                    <div className="h-14 sm:h-20" />
                    {col.signerName && (
                      <div className="font-bold text-[12px] sm:text-[14px] text-slate-900 dark:text-slate-100">
                        {col.signerName}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="ml-auto w-3/5 sm:w-1/2 text-center space-y-1">
                {draftSignatureColumns[0].title && (
                  <div className="font-bold uppercase text-[12.5px] sm:text-[14px] text-slate-900 dark:text-slate-100 leading-snug">
                    {draftSignatureColumns[0].title}
                  </div>
                )}
                {draftSignatureColumns[0].subtitle && (
                  <div className="italic text-[11.5px] sm:text-[12.5px] text-slate-600 dark:text-slate-400 leading-snug">
                    {draftSignatureColumns[0].subtitle}
                  </div>
                )}
                <div className="h-14 sm:h-20" />
                {draftSignatureColumns[0].signerName && (
                  <div className="font-bold text-[12.5px] sm:text-[14px] text-slate-900 dark:text-slate-100">
                    {draftSignatureColumns[0].signerName}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </article>
    </div>
  );
}
