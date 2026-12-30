import type { LegalProvision } from '@nlaws/shared-types';
import { extractCommencement, explicitDate, readScopes, scopeMatches, dayAfter, vietnamDay, type LegalScope, type ScopedDate } from '@nlaws/shared-types';
import { normalizeDocNumberKey } from './docNumberKey.js';
export interface IncomingEffect { inferred?:boolean; verification?:string; scopes?:LegalScope[]; source:string; target:string; type:string; basis:string; date:string|null }
import { reviewedCommencement, verifiedTerminations } from './verifiedEffects.js';
import { isPartialEffect } from '@nlaws/shared-types';
import type { LegalDocument, ValidityStatus } from '@nlaws/shared-types';
import { flattenProvisions, normalizeVietnamese } from './searchService.js';
import { callGeminiGrounded } from './ragRetrievalService.js';

export interface ValidityEvidenceItem {
  source: 'TEXT_CLAUSE' | 'METADATA' | 'HISTORY' | 'CORPUS_RELATION' | 'AI_EXTERNAL';
  label: string;
  detail: string;
  date?: string | null;
  docNumber?: string | null;
}

export interface AiExternalValidityVerification {
  statusAtDate: ValidityStatus;
  issueDate?: string | null;
  effectiveDate?: string | null;
  expiryDate?: string | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  summary: string;
  relatedDocs: Array<{
    docNumber: string;
    relation: string;
    effectiveDate?: string | null;
  }>;
  sources: Array<{ title: string; uri: string }>;
  checkedAt: string;
  model?: string;
  cached?: boolean;
}

export interface PointInTimeValidityReport {
  needsVerification?:boolean;
  status: ValidityStatus | 'HET_HIEU_LUC';
  impacts: IncomingEffect[];
  partialDates: ScopedDate[];
  documentId: string;
  docNumber: string;
  title: string;
  asOfDate: string;
  documentStatusAtDate: ValidityStatus;
  verified: boolean;
  isDemo: boolean;
  note: string;
  resolvedIssueDate?: string | null;
  resolvedEffectiveDate?: string | null;
  resolvedExpiryDate?: string | null;
  extractedEffectiveClause?: string | null;
  staggeredNotes?: string[];
  evidence: ValidityEvidenceItem[];
  aiVerification?: AiExternalValidityVerification | null;
  provisionStatuses: Array<{
    article?: string;
    clause?:string;
    point?:string;
    basis?:string;
    provisionId: string;
    code: string;
    statusAtDate: ValidityStatus;
    effectiveFrom: string;
    effectiveTo?: string | null;
  }>;
}

const VALID_STATUS_SET = new Set<ValidityStatus>([
  'CON_HIEU_LUC',
  'HET_HIEU_LUC_TOAN_BO',
  'HET_HIEU_LUC_MOT_PHAN',
  'NGUNG_HIEU_LUC',
  'CHUA_CO_HIEU_LUC',
  'KHAC_THEO_NGUON'
]);

const AI_VALIDITY_CACHE = new Map<string, { expiresAt: number; data: AiExternalValidityVerification }>();
const AI_VALIDITY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidIsoDate(s?: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (y < 1945 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function addDaysIso(isoDate: string, days: number): string | null {
  if (!isValidIsoDate(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function parseVietnameseDateMention(text: string): string | null {
  if (!text) return null;
  // Pattern 1: ngày DD tháng MM năm YYYY
  const m1 = text.match(/ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/i);
  if (m1) {
    const iso = `${m1[3]}-${pad2(Number(m1[2]))}-${pad2(Number(m1[1]))}`;
    if (isValidIsoDate(iso)) return iso;
  }
  // Pattern 2: ngày DD/MM/YYYY hoặc DD-MM-YYYY hoặc DD.MM.YYYY
  const m2 = text.match(/(?:ngày\s+)?(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/i);
  if (m2) {
    const iso = `${m2[3]}-${pad2(Number(m2[2]))}-${pad2(Number(m2[1]))}`;
    if (isValidIsoDate(iso)) return iso;
  }
  // Pattern 3: YYYY-MM-DD
  const m3 = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (m3 && isValidIsoDate(m3[1])) return m3[1];
  return null;
}

export interface ExtractedValiditySignals {
  partialDates: ScopedDate[];
  effectiveDateFromText: string | null;
  issueDateFromText: string | null;
  expiryDateFromText: string | null;
  effectiveClauseExcerpt: string | null;
  staggeredNotes: string[];
  selfDeclaredPartial: boolean;
  selfDeclaredRepealed: boolean;
  replacedDocNumbers: string[];
  amendedDocNumbers: string[];
}

function extractDocNumbersFromText(text: string): string[] {
  const matches = text.match(/\b\d{1,4}\/\d{4}\/[A-Za-zĐđ0-9\-]{2,20}\b/g) || [];
  return Array.from(new Set(matches.map((m) => m.trim())));
}

/**
 * Tầng 1: Trích xuất tín hiệu hiệu lực trực tiếp từ toàn văn điều khoản
 * (ưu tiên điều "Hiệu lực thi hành", "Điều khoản thi hành", phần thông qua/ban hành).
 */
export function extractValiditySignalsFromDocument(doc: LegalDocument): ExtractedValiditySignals {
  const flat = flattenProvisions(doc.provisions || []);
  const tailProvisions = flat.slice(-Math.min(flat.length, 25));
  const candidateProvisions = flat.filter((p) => {
    const h = normalizeVietnamese(`${p.code || ''} ${p.heading || ''}`);
    return (
      h.includes('hieu luc') ||
      h.includes('dieu khoan thi hanh') ||
      h.includes('to chuc thuc hien') ||
      h.includes('bai bo')
    );
  });

  // A long appendix may follow the commencement clause. Read children in tree order.
  const scanPool = [...flattenProvisions(candidateProvisions), ...flat.filter(p=>/hiệu lực (?:thi hành |kể |từ |sau )/iu.test(p.content || '')), ...tailProvisions];
  const seenIds = new Set<string>();
  const uniquePool = scanPool.filter((p) => {
    if (seenIds.has(p.id)) return false;
    seenIds.add(p.id);
    return true;
  });

  let effectiveDateFromText: string | null = null;
  let issueDateFromText: string | null = null;
  let expiryDateFromText: string | null = null;
  let effectiveClauseExcerpt: string | null = null;
  const partialDates: ScopedDate[] = [];
  const staggeredNotes: string[] = [];
  const replacedDocNumbers = new Set<string>();
  const amendedDocNumbers = new Set<string>();

  const issueAnchor = isValidIsoDate(doc.issueDate) ? doc.issueDate : null;

  const adoption=uniquePool.map(n=>(n.content||'').match(/thông qua (?:vào )?ngày [^.;\n]{6,40}/iu)?.[0])
    .map(s=>explicitDate(s || '')).find(Boolean);
  for (const p of uniquePool) {
    const raw = `${p.code || ''} ${p.heading || ''} ${p.content || ''}`.replace(/\s+/g, ' ').trim();
    if (!raw) continue;

    const parsed = extractCommencement(p.content?.includes(p.heading || '') ? p.content :
      [p.heading,p.content].filter(Boolean).join(' '), issueAnchor, adoption);
    if(parsed.expiryDate)expiryDateFromText=parsed.expiryDate;
    if (!effectiveDateFromText && parsed.effectiveDate) {
      effectiveDateFromText = parsed.effectiveDate;
      effectiveClauseExcerpt = parsed.excerpt;
    }
    for (const part of parsed.parts) if (!partialDates.some(x=>x.text===part.text && x.article===part.article && x.clause===part.clause && x.point===part.point)) {
      partialDates.push(part);
      if(!staggeredNotes.includes(part.text))staggeredNotes.push(part.text);
    }

    // 4. Tìm ngày thông qua / ban hành
    if (!issueDateFromText) {
      const passMatch = raw.match(
        /(?:được\s+[^.;\n]{3,60}thông\s+qua\s+ngày\s+[^.;\n]{6,40}|ban\s+hành\s+ngày\s+[^.;\n]{6,40})/i
      );
      if (passMatch) {
        const dt = parseVietnameseDateMention(passMatch[0]);
        if (dt) issueDateFromText = dt;
      }
    }

    // 5. Tìm ngày hết hiệu lực / thời hạn thí điểm
    if (!expiryDateFromText) {
      const expMatch = raw.match(
        /(?:văn\s+bản\s+này|nghị\s+quyết\s+này|nghị\s+định\s+này|thông\s+tư\s+này|luật\s+này)[^.;\n]{0,60}(?:hết\s+hiệu\s+lực\s+(?:kể\s+)?từ\s+ngày|áp\s+dụng\s+đến\s+hết\s+ngày)\s+[^.;\n]{6,40}/i
      );
      if (expMatch) {
        const dt = parseVietnameseDateMention(expMatch[0]);
        if (dt) expiryDateFromText = /đến hết ngày/iu.test(expMatch[0])?dayAfter(dt):dt;
      }
    }

    // 6. Trích xuất văn bản bị thay thế / bãi bỏ / sửa đổi bởi văn bản này
    const repBlocks = raw.matchAll(
      /(?:thay\s+thế|bãi\s+bỏ\s+(?:toàn\s+bộ\s+)?)[^.;\n]{3,160}/gi
    );
    for (const rb of repBlocks) {
      const seg = rb[0];
      const nums = extractDocNumbersFromText(seg);
      const isPartial = isPartialEffect(seg);
      for (const n of nums) {
        if (normalizeVietnamese(n) === normalizeVietnamese(doc.docNumber)) continue;
        if (isPartial) amendedDocNumbers.add(n);
        else replacedDocNumbers.add(n);
      }
    }

    const amdBlocks = raw.matchAll(
      /sửa\s+đổi,?\s*bổ\s+sung\s+(?:một\s+số\s+điều\s+của\s+)?[^.;\n]{3,160}/gi
    );
    for (const ab of amdBlocks) {
      for (const n of extractDocNumbersFromText(ab[0])) {
        if (normalizeVietnamese(n) !== normalizeVietnamese(doc.docNumber)) {
          amendedDocNumbers.add(n);
        }
      }
    }
  }

  const titleNorm = normalizeVietnamese(`${doc.title || ''} ${doc.validityScope || ''}`);
  const selfDeclaredRepealed =
    titleNorm.includes('het hieu luc toan bo') || titleNorm.includes('da bi bai bo toan bo');
  const selfDeclaredPartial =
    !selfDeclaredRepealed &&
    (titleNorm.includes('het hieu luc mot phan') || titleNorm.includes('sua doi bo sung mot phan'));

  return {
    effectiveDateFromText, partialDates,
    issueDateFromText,
    expiryDateFromText,
    effectiveClauseExcerpt,
    staggeredNotes: staggeredNotes.slice(0, 4),
    selfDeclaredPartial,
    selfDeclaredRepealed,
    replacedDocNumbers: Array.from(replacedDocNumbers),
    amendedDocNumbers: Array.from(amendedDocNumbers)
  };
}

/**
 * Tầng 1 + Tầng 2: Đánh giá hiệu lực đa tầng tại mốc ngày asOfDate
 * Kết hợp: (1) Điều khoản hiệu lực trong toàn văn, (2) Metadata & lịch sử hiệu lực,
 * (3) Đối chiếu chéo toàn kho văn bản (REPLACE/REPEAL/AMEND) và trạng thái từng điều khoản.
 */
export function evaluateValidityAtDate(
  doc: LegalDocument,
  asOfDate: string=vietnamDay(),
  corpusDocs?: LegalDocument[],
  incoming: IncomingEffect[] = []
): PointInTimeValidityReport {
  const target = asOfDate.slice(0, 10);
  const evidence: ValidityEvidenceItem[] = [];
  const signals = extractValiditySignalsFromDocument(doc);

  // Giải quyết ngày ban hành chuẩn
  const metaIssue = isValidIsoDate(doc.issueDate) ? doc.issueDate : null;
  const resolvedIssueDate = metaIssue || signals.issueDateFromText || null;
  if (signals.issueDateFromText && signals.issueDateFromText !== metaIssue) {
    evidence.push({
      source: 'TEXT_CLAUSE',
      label: 'Ngày thông qua / ban hành trong toàn văn',
      detail: `Toàn văn ghi nhận ngày ban hành/thông qua ${signals.issueDateFromText}${metaIssue ? ` (metadata ghi ${metaIssue})` : ''}.`,
      date: signals.issueDateFromText
    });
  }

  // Giải quyết ngày có hiệu lực chuẩn: ưu tiên điều khoản "Hiệu lực thi hành" nếu metadata thiếu hoặc mâu thuẫn (nhỏ hơn ngày ban hành)
  const metaEff = isValidIsoDate(doc.effectiveDate) ? doc.effectiveDate : null;
  const change=reviewedCommencement(doc,signals.effectiveDateFromText);
  const conflict=!change && !!(metaEff && signals.effectiveDateFromText && metaEff!==signals.effectiveDateFromText);
  const endConflict=!!(signals.expiryDateFromText && doc.expiryDate && signals.expiryDateFromText!==doc.expiryDate);
  let resolvedEffectiveDate = change?.from || signals.effectiveDateFromText || metaEff;
  if(change)evidence.push({source:'CORPUS_RELATION',label:'Sửa đổi thời điểm có hiệu lực',
    date:change.from,docNumber:change.source,detail:change.scope+' '+change.source+' · '+change.url});
  if(conflict)evidence.push({source:'METADATA',label:'Cần xác minh mốc hiệu lực',date:metaEff,
    detail:'Dữ liệu lưu ghi '+metaEff+' khác điều khoản thi hành '+signals.effectiveDateFromText});
  if (signals.effectiveDateFromText && !change) {
    const metaLooksWrong =
      !metaEff || metaEff === resolvedIssueDate ||
      (resolvedIssueDate && metaEff < resolvedIssueDate && signals.effectiveDateFromText >= resolvedIssueDate);
    if (metaLooksWrong) {
      resolvedEffectiveDate = signals.effectiveDateFromText;
      evidence.push({
        source: 'TEXT_CLAUSE',
        label: 'Hiệu chỉnh ngày hiệu lực từ điều khoản Hiệu lực thi hành',
        detail: signals.effectiveClauseExcerpt || `Toàn văn quy định có hiệu lực từ ${signals.effectiveDateFromText}.`,
        date: signals.effectiveDateFromText
      });
    } else {
      evidence.push({
        source: 'TEXT_CLAUSE',
        label: 'Đối chiếu điều khoản Hiệu lực thi hành',
        detail: signals.effectiveClauseExcerpt || `Toàn văn ghi nhận hiệu lực từ ${signals.effectiveDateFromText}.`,
        date: signals.effectiveDateFromText
      });
    }
  } else if (metaEff && !change) {
    evidence.push({
      source: 'METADATA',
      label: 'Mốc ngày có hiệu lực',
      detail: `Văn bản có hiệu lực thi hành từ ngày ${metaEff}.`,
      date: metaEff
    });
  }

  // vN3.5.1: Không bao giờ coi mốc hiệu lực riêng của 1 điều khoản (VD: Điều 141 XLVPHC 01/01/2014, Điều 517 BLTTDS 01/01/2017)
  // là ngày hết hiệu lực toàn bộ văn bản khi không có văn bản thay thế/bãi bỏ toàn bộ.
  const partialDateSet = new Set(signals.partialDates.map((p) => p.date).filter(Boolean));
  const rawMetaExpiry = isValidIsoDate(doc.expiryDate) ? doc.expiryDate : null;
  const isFalsePartialExpiry =
    Boolean(rawMetaExpiry) &&
    partialDateSet.has(rawMetaExpiry!) &&
    !signals.expiryDateFromText &&
    !signals.selfDeclaredRepealed;
  let resolvedExpiryDate: string | null =
    rawMetaExpiry && !isFalsePartialExpiry
      ? rawMetaExpiry
      : signals.expiryDateFromText || null;

  if (signals.expiryDateFromText) {
    resolvedExpiryDate=signals.expiryDateFromText;
    evidence.push({
      source: 'TEXT_CLAUSE',
      label: 'Thời hạn hiệu lực trong toàn văn',
      detail: `Điều khoản thi hành quy định hết hiệu lực từ ${signals.expiryDateFromText}.`,
      date: signals.expiryDateFromText
    });
  }

  // Tầng 2: Quét quan hệ từ corpusDocs (văn bản khác thay thế / bãi bỏ / sửa đổi văn bản này)
  const normSelf = normalizeDocNumberKey(doc.docNumber);
  const certified:IncomingEffect[]=verifiedTerminations([doc.docNumber]).filter(edge=>!incoming.some(e=>
    e.source===edge.source && e.target===edge.target && e.date===edge.date && e.verification==='VERIFIED' && !e.inferred));
  const relations = [...incoming,...certified].filter(e => !e.inferred && (!e.verification || e.verification==='VERIFIED') && !/^\s*Căn cứ\s+/iu.test(e.basis || '') &&
    normalizeDocNumberKey(e.target) === normSelf && normalizeDocNumberKey(e.source)!==normSelf)
    .map((e):IncomingEffect=>({...e,scopes:e.scopes || readScopes(e.basis || ''),verification:e.verification || 'VERIFIED'}));
  for (const other of corpusDocs || []) {
    if (!other || !other.relatedDocuments?.length || normalizeDocNumberKey(other.docNumber) === normSelf) continue;
    for (const r of other.relatedDocuments) {
      if (normalizeDocNumberKey(r.docNumber) !== normSelf) continue;
      relations.push({source:other.docNumber,target:doc.docNumber,type:r.relationType,basis:r.legalBasisText,date:other.effectiveDate});
    }
  }
  // Only incoming edges can retire this document. Never backdate a later change.
  const impacts = relations.filter(e => e.date && isValidIsoDate(e.date) && e.date <= target &&
    (!resolvedEffectiveDate || e.date >= resolvedEffectiveDate))
    .sort((a,b)=>a.date!.localeCompare(b.date!));
  const partial=(e:IncomingEffect)=>!!e.scopes?.length || isPartialEffect(e.basis);
  const ending = (e:IncomingEffect) => ['REPLACE','REPEAL'].includes(e.type);
  const full = impacts.find(e => ending(e) && !partial(e));
  const upcoming=relations.filter(e=>e.date && isValidIsoDate(e.date) && e.date>target && ending(e) && !partial(e))
    .sort((a,b)=>a.date!.localeCompare(b.date!))[0];
  if (upcoming?.date && (!resolvedExpiryDate || upcoming.date<resolvedExpiryDate)) resolvedExpiryDate=upcoming.date;
  const replacedByDoc = full && {docNumber:full.source,title:full.basis,effectiveDate:full.date!};
  const amendedByDocs = impacts.filter(e => ending(e) && partial(e))
    .map(e=>({docNumber:e.source,title:e.basis,effectiveDate:e.date!}));
  const suspended = impacts.filter(e => {
    if (e.type!=='SUSPEND') return false;
    const until=explicitDate(e.basis.split(/đến(?: hết)? ngày/iu)[1] || '');
    return !until || target <= until;
  });
  for (const e of impacts) evidence.push({source:'CORPUS_RELATION',label:e.source,
    detail:e.basis || e.type,date:e.date,docNumber:e.source});

  if (replacedByDoc) {
    if (!resolvedExpiryDate || replacedByDoc.effectiveDate < resolvedExpiryDate) {
      resolvedExpiryDate = replacedByDoc.effectiveDate;
    }
    evidence.push({
      source: 'CORPUS_RELATION',
      label: 'Văn bản thay thế / bãi bỏ trong kho',
      detail: `Bị thay thế/bãi bỏ bởi ${replacedByDoc.title} (${replacedByDoc.docNumber}), có hiệu lực từ ${replacedByDoc.effectiveDate}.`,
      date: replacedByDoc.effectiveDate,
      docNumber: replacedByDoc.docNumber
    });
  }

  const activeAmendersAtDate = amendedByDocs
    .filter((a) => a.effectiveDate <= target)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate));
  for (const amd of activeAmendersAtDate.slice(0, 3)) {
    evidence.push({
      source: 'CORPUS_RELATION',
      label: 'Văn bản sửa đổi, bổ sung',
      detail: `Được sửa đổi/bổ sung bởi ${amd.title} (${amd.docNumber}) kể từ ${amd.effectiveDate}.`,
      date: amd.effectiveDate,
      docNumber: amd.docNumber
    });
  }

  // Tổng hợp trạng thái tại mốc ngày target
  let statusAtDate: ValidityStatus = 'KHAC_THEO_NGUON';
  let note = 'Chưa có đủ dữ liệu lịch sử đã xác minh cho ngày tra cứu.';

  if (resolvedEffectiveDate && target < resolvedEffectiveDate) {
    statusAtDate = 'CHUA_CO_HIEU_LUC';
    note = `Tại ngày ${target}, văn bản chưa đến ngày có hiệu lực (${resolvedEffectiveDate}).`;
    if (signals.staggeredNotes.length > 0) {
      note += ` Lưu ý điều khoản hiệu lực riêng: ${signals.staggeredNotes[0]}.`;
    }
  } else if (resolvedExpiryDate && target >= resolvedExpiryDate) {
    statusAtDate = 'HET_HIEU_LUC_TOAN_BO';
    note = replacedByDoc
      ? `Tại ngày ${target}, văn bản đã hết hiệu lực toàn bộ từ ngày ${resolvedExpiryDate} (thay thế/bãi bỏ bởi ${replacedByDoc.docNumber}).`
      : `Tại ngày ${target}, văn bản đã hết hiệu lực từ ngày ${resolvedExpiryDate}.`;
  } else {
    const applicable = [...(doc.validityHistory || [])]
      .filter((h) => h.changedAt <= target)
      .sort((a, b) => b.changedAt.localeCompare(a.changedAt));

    if (applicable.length > 0) {
      statusAtDate = applicable[0].status;
      note = applicable[0].note;
      evidence.push({
        source: 'HISTORY',
        label: 'Lịch sử hiệu lực đã xác minh',
        detail: `${applicable[0].changedAt}: ${applicable[0].note}`,
        date: applicable[0].changedAt,
        docNumber: applicable[0].basisDocNumber || null
      });
    } else if (activeAmendersAtDate.length > 0) {
      statusAtDate = 'HET_HIEU_LUC_MOT_PHAN';
      note = `Tại ngày ${target}, văn bản còn hiệu lực nhưng đã được sửa đổi/bổ sung một phần bởi ${activeAmendersAtDate.map((a) => a.docNumber).join(', ')}.`;
    } else if (doc.validityStatus === 'HET_HIEU_LUC_TOAN_BO' && !isFalsePartialExpiry && resolvedEffectiveDate &&
        resolvedExpiryDate && target < resolvedExpiryDate) {
      statusAtDate = 'CON_HIEU_LUC';
      note = `Ngày ${target} nằm trong khoảng hiệu lực từ ${resolvedEffectiveDate} đến trước ${resolvedExpiryDate}.`;
    } else if (signals.selfDeclaredRepealed) {
      statusAtDate = 'HET_HIEU_LUC_TOAN_BO';
      note = 'Dữ liệu văn bản ghi nhận trạng thái hết hiệu lực toàn bộ.';
    } else if (signals.selfDeclaredPartial) {
      statusAtDate = 'HET_HIEU_LUC_MOT_PHAN';
      note = 'Dữ liệu văn bản ghi nhận trạng thái hết hiệu lực một phần.';
    } else {
      // Nếu metadata ghi CHUA_CO_HIEU_LUC nhưng target >= resolvedEffectiveDate -> tự động hiệu chỉnh sang CON_HIEU_LUC
      if (
        (doc.validityStatus === 'CHUA_CO_HIEU_LUC' || (isFalsePartialExpiry && doc.validityStatus === 'HET_HIEU_LUC_TOAN_BO')) &&
        resolvedEffectiveDate &&
        target >= resolvedEffectiveDate
      ) {
        statusAtDate = 'CON_HIEU_LUC';
        note = `Tại ngày ${target}, văn bản đã qua mốc hiệu lực thi hành (${resolvedEffectiveDate}) nên được xác định là Còn hiệu lực.`;
      } else {
        statusAtDate = doc.validityStatus || 'CON_HIEU_LUC';
        note =
          statusAtDate === 'CON_HIEU_LUC'
            ? resolvedEffectiveDate
              ? `Văn bản đang có hiệu lực thi hành kể từ ngày ${resolvedEffectiveDate}.`
              : 'Văn bản đang có hiệu lực thi hành.'
            : statusAtDate === 'HET_HIEU_LUC_MOT_PHAN'
              ? 'Một số điều khoản của văn bản đã được sửa đổi, bổ sung hoặc bãi bỏ.'
              : statusAtDate === 'HET_HIEU_LUC_TOAN_BO'
                ? 'Văn bản đã hết hiệu lực toàn bộ.'
                : '';
      }
    }
  }

  if (statusAtDate !== 'CHUA_CO_HIEU_LUC' && statusAtDate !== 'HET_HIEU_LUC_TOAN_BO') {
    const stop=suspended.find(e=>!isPartialEffect(e.basis));
    if (stop) {
      statusAtDate='NGUNG_HIEU_LUC';
      note=`Ngưng hiệu lực theo ${stop.source} từ ${stop.date}.`;
    } else if (amendedByDocs.length && statusAtDate!=='NGUNG_HIEU_LUC') {
      statusAtDate='HET_HIEU_LUC_MOT_PHAN';
      note=amendedByDocs.map(e=>e.docNumber+' — '+e.title).join('\n');
    }
  }

  if(!resolvedEffectiveDate && !resolvedExpiryDate && !full && !doc.validityHistory?.some(h=>h.changedAt<=target)){
    statusAtDate='KHAC_THEO_NGUON';
    note='Chưa đủ căn cứ xác minh ngày hiệu lực.';
  }
  if(endConflict)note+=' Cần xác minh ngày hết hiệu lực đã lưu '+doc.expiryDate+' với toàn văn.';
  if(conflict)note+=' Cần xác minh mốc đã lưu '+metaEff+' với điều khoản thi hành.';
  const paths=new Map<string,LegalScope>();
  function index(nodes:LegalProvision[],parent:LegalScope={}) {
    for (const p of nodes) {
      const number=p.code.match(/\d+[a-zđ]?/iu)?.[0]?.toLowerCase();
      const path=p.level==='ARTICLE'?{article:number}:p.level==='CLAUSE'?{article:parent.article,clause:number}:
        p.level==='POINT'?{...parent,point:p.code.toLowerCase().replace(/^điểm\s+/u,'').match(/^[a-zđ]\d*/u)?.[0]}:parent;
      paths.set(p.id,path);
      if(p.children)index(p.children,path);
    }
  }
  index(doc.provisions || []);
  const provisionStatuses=flattenProvisions(doc.provisions || [])
    .filter(p=>['ARTICLE','CLAUSE','POINT'].includes(p.level))
    .map(p=>{
      const path=paths.get(p.id)!;
      const specific=signals.partialDates.filter(s=>scopeMatches(s,path) &&
        (!s.subject || (p.heading+' '+p.content).toLowerCase().includes(s.subject.toLowerCase())))
        .sort((a,b)=>Number(!!b.point)-Number(!!a.point)||Number(!!b.clause)-Number(!!a.clause))[0];
      const pFrom=specific?.date || (isValidIsoDate(p.effectiveFrom) && p.effectiveFrom!==doc.effectiveDate &&
        p.effectiveFrom!==doc.issueDate && p.effectiveFrom!==change?.before ? p.effectiveFrom : resolvedEffectiveDate || '');
      let pStatus:ValidityStatus=p.validityStatus || 'CON_HIEU_LUC';
      const scopeHit=(e:IncomingEffect)=>!/cụm từ|quy trình|phụ lục/iu.test(e.basis) &&
        (e.scopes || readScopes(e.basis || '')).some(s=>scopeMatches(s,path));
      const revoked=impacts.find(e=>ending(e) && scopeHit(e));
      if (statusAtDate==='HET_HIEU_LUC_TOAN_BO' || revoked || specific?.until && target>=specific.until || p.effectiveTo && target>=p.effectiveTo) pStatus='HET_HIEU_LUC_TOAN_BO';
      else if (!pFrom && statusAtDate==='KHAC_THEO_NGUON') pStatus='KHAC_THEO_NGUON';
      else if (pFrom && target < pFrom) pStatus='CHUA_CO_HIEU_LUC';
      else if (statusAtDate==='NGUNG_HIEU_LUC' || suspended.some(scopeHit)) pStatus='NGUNG_HIEU_LUC';
      else if (pStatus==='CHUA_CO_HIEU_LUC' || pStatus==='HET_HIEU_LUC_TOAN_BO' &&
        (p.effectiveTo || resolvedExpiryDate) && target<(p.effectiveTo || resolvedExpiryDate!)) pStatus='CON_HIEU_LUC';
      // The superseded text of the commencement clause is not the amended wording.
      if(change && target>=change.from && path.article===change.article && (!path.clause || path.clause===change.clause) &&
         pStatus==='CON_HIEU_LUC')pStatus='KHAC_THEO_NGUON';
      return {
        ...path,basis:specific?.text || revoked?.basis,
        provisionId: p.id,
        code: p.code,
        statusAtDate: pStatus,
        effectiveFrom: pFrom,
        effectiveTo: revoked?.date ?? specific?.until ?? p.effectiveTo ?? null
      };
    });

  // Nếu văn bản đang CON_HIEU_LUC nhưng có ít nhất 1 điều khoản đã hết hiệu lực tại mốc target -> nâng lên HET_HIEU_LUC_MOT_PHAN
  if (
    statusAtDate === 'CON_HIEU_LUC' &&
    provisionStatuses.length > 0 &&
    provisionStatuses.some((p) => p.statusAtDate === 'HET_HIEU_LUC_TOAN_BO' || p.statusAtDate === 'HET_HIEU_LUC_MOT_PHAN')
  ) {
    statusAtDate = 'HET_HIEU_LUC_MOT_PHAN';
    note = `Tại ngày ${target}, một số điều khoản trong văn bản đã hết hiệu lực hoặc bị sửa đổi; cần kiểm tra chi tiết từng điều.`;
  }

  if(change)note+=' Mốc chung theo '+change.scope+' '+change.source+'. Giữ thời điểm áp dụng riêng của từng điều khoản.';
  return {
    documentId: doc.id,
    docNumber: doc.docNumber,
    title: doc.title,
    asOfDate: target,
    documentStatusAtDate: statusAtDate,
    status:statusAtDate==='HET_HIEU_LUC_TOAN_BO' ? 'HET_HIEU_LUC' : statusAtDate,
    needsVerification:conflict || endConflict || statusAtDate==='KHAC_THEO_NGUON',
    impacts,partialDates:signals.partialDates,
    verified: Boolean(doc.verifiedAt) && !conflict && !endConflict,
    isDemo: doc.isDemo,
    note,
    resolvedIssueDate,
    resolvedEffectiveDate,
    resolvedExpiryDate,
    extractedEffectiveClause: signals.effectiveClauseExcerpt,
    staggeredNotes: signals.staggeredNotes,
    evidence,
    provisionStatuses
  };
}

/**
 * Tầng 3: Xác minh hiệu lực bằng AI + Google Search Grounding từ nguồn pháp luật Việt Nam chính thức
 * (vbpl.vn, chinhphu.vn, quochoi.vn, thuvienphapluat.vn, luatvietnam.vn).
 */
export async function verifyValidityWithAiExternal(
  doc: LegalDocument,
  asOfDate: string,
  baseReport: PointInTimeValidityReport
): Promise<AiExternalValidityVerification | null> {
  const target = asOfDate.slice(0, 10);
  const cacheKey = `${normalizeVietnamese(doc.docNumber)}::${target}`;
  const hit = AI_VALIDITY_CACHE.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { ...hit.data, cached: true };
  }

  const systemPrompt = `Bạn là chuyên gia kiểm định hiệu lực văn bản quy phạm pháp luật Việt Nam.
Nhiệm vụ: Đối chiếu thông tin hiệu lực chính xác của văn bản tại mốc ngày tra cứu bằng nguồn chính thống (vbpl.vn, chinhphu.vn, quochoi.vn, thuvienphapluat.vn, luatvietnam.vn).
CHỈ trả về đúng 1 khối JSON hợp lệ (không thêm markdown thừa ngoài JSON) theo cấu trúc:
{
  "statusAtDate": "CON_HIEU_LUC | CHUA_CO_HIEU_LUC | HET_HIEU_LUC_MOT_PHAN | HET_HIEU_LUC_TOAN_BO | NGUNG_HIEU_LUC",
  "issueDate": "YYYY-MM-DD hoặc null",
  "effectiveDate": "YYYY-MM-DD hoặc null",
  "expiryDate": "YYYY-MM-DD hoặc null",
  "confidence": "HIGH | MEDIUM | LOW",
  "summary": "Giải thích ngắn gọn bằng tiếng Việt (tối đa 2 câu), nêu rõ ngày hiệu lực và văn bản sửa đổi/thay thế nếu có.",
  "relatedDocs": [
    { "docNumber": "VD: 43/2024/QH15", "relation": "Sửa đổi/Bổ sung/Thay thế/Bãi bỏ", "effectiveDate": "YYYY-MM-DD hoặc null" }
  ]
}
Quy tắc nghiêm ngặt:
- Nếu mốc ngày tra cứu < ngày có hiệu lực -> CHUA_CO_HIEU_LUC.
- Nếu đã bị thay thế/bãi bỏ toàn bộ trước hoặc tại mốc ngày tra cứu -> HET_HIEU_LUC_TOAN_BO.
- Nếu đã bị sửa đổi, bổ sung hoặc bãi bỏ một phần trước hoặc tại mốc ngày tra cứu -> HET_HIEU_LUC_MOT_PHAN.
- Nếu không chắc chắn, đặt confidence = "LOW" và không bịa số hiệu văn bản.`;

  const userPrompt = `Kiểm tra hiệu lực văn bản pháp luật Việt Nam sau tại ngày ${target}:
- Tên văn bản: ${doc.title}
- Số hiệu: ${doc.docNumber}
- Cơ quan ban hành: ${doc.issuingBody || 'Không rõ'}
- Dữ liệu kho nội bộ: ban hành=${baseReport.resolvedIssueDate || doc.issueDate || 'chưa rõ'}, hiệu lực=${baseReport.resolvedEffectiveDate || doc.effectiveDate || 'chưa rõ'}, hết hiệu lực=${baseReport.resolvedExpiryDate || 'chưa rõ'}, trạng thái nội bộ=${baseReport.documentStatusAtDate}
${baseReport.extractedEffectiveClause ? `- Trích điều khoản hiệu lực trong toàn văn: ${baseReport.extractedEffectiveClause}` : ''}
Hãy xác minh từ nguồn pháp luật Việt Nam cập nhật mới nhất và trả về JSON.`;

  try {
    const llm = await callGeminiGrounded(systemPrompt, userPrompt, {
      enableGoogleSearch: true,
      taskTier: 'fast',
      maxOutputTokens: 1400
    });
    if (!llm?.text) return null;

    const jsonMatch = llm.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]);

    const rawStatus = String(parsed.statusAtDate || '').trim() as ValidityStatus;
    const statusAtDate: ValidityStatus = VALID_STATUS_SET.has(rawStatus)
      ? rawStatus
      : baseReport.documentStatusAtDate;
    const confidence: 'HIGH' | 'MEDIUM' | 'LOW' =
      parsed.confidence === 'HIGH' || parsed.confidence === 'MEDIUM' || parsed.confidence === 'LOW'
        ? parsed.confidence
        : 'MEDIUM';

    const result: AiExternalValidityVerification = {
      statusAtDate,
      issueDate: isValidIsoDate(parsed.issueDate) ? parsed.issueDate : baseReport.resolvedIssueDate || null,
      effectiveDate: isValidIsoDate(parsed.effectiveDate) ? parsed.effectiveDate : baseReport.resolvedEffectiveDate || null,
      expiryDate: isValidIsoDate(parsed.expiryDate) ? parsed.expiryDate : baseReport.resolvedExpiryDate || null,
      confidence,
      summary: String(parsed.summary || '').trim() || 'Đã đối chiếu trạng thái hiệu lực qua AI nguồn ngoài.',
      relatedDocs: Array.isArray(parsed.relatedDocs)
        ? parsed.relatedDocs
            .filter((r: any) => r && typeof r.docNumber === 'string' && r.docNumber.trim())
            .slice(0, 6)
            .map((r: any) => ({
              docNumber: String(r.docNumber).trim(),
              relation: String(r.relation || 'Liên quan').trim(),
              effectiveDate: isValidIsoDate(r.effectiveDate) ? r.effectiveDate : null
            }))
        : [],
      sources: (llm.webSources || []).slice(0, 5).map((s) => ({
        title: s.title || s.url,
        uri: s.url
      })),
      checkedAt: new Date().toISOString(),
      model: llm.model
    };

    AI_VALIDITY_CACHE.set(cacheKey, {
      expiresAt: Date.now() + AI_VALIDITY_CACHE_TTL_MS,
      data: result
    });
    return result;
  } catch {
    return null;
  }
}
