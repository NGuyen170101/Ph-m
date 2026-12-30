'use client';
import { LucianDatePicker } from './ui/LucianDatePicker';
import { requestLucianDeleteConfirm } from './ui/LucianDeleteConfirm';
import { SearchableDocumentSelect } from './SearchableDocumentSelect';
import { WordDocumentPreview } from './WordDocumentPreview';
import { LegalStandardWordPaper } from './LegalDocumentViewerClient';
import type { LegalProvision } from '@nlaws/shared-types';
import { scoreLegalDocFilterMatch } from '@/lib/legalSearchFilter';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnimatedPresence } from './ui/MotionPrimitives';
import {
  CMS_WORKFLOW_LABELS,
  DOC_TYPE_LABELS,
  VALIDITY_STATUS_LABELS,
  type CmsDocumentRecord,
  type ValidityStatus,
  type AdminOverviewResponse,
  type BulkImportResult,
  type CmsWorkflowStatus,
  type DocType
} from '@nlaws/shared-types';
import {
  getAuthSessionUsername,
  bulkImportAdminDocuments,
  createAdminDocument,
  deleteAdminDocument,
  extractAdminDocumentFile,
  fetchAdminDocumentProvisionsText,
  getLegalDocumentDetail,
  auditAdminMissingR2Documents,
  type AdminR2AuditResponse,
  fetchAdminEmbeddingStats,
  syncAdminEmbeddings,
  type AdminEmbeddingStats,
  adminCleanCorruptedTitles,
  type AdminCleanTitlesResult,
  fetchAdminDocumentSourceText,
  updateAdminDocument,
  fetchAdminAuthInfo,
  fetchAdminOverview,
  importAdminDocumentProvisions,
  parseAdminProvisionsPreview,
  rollbackAdminAudit,
  bulkTransitionAdminWorkflow,
  fetchAdminCoreStatutesAudit,
  syncAdminCoreStatutes,
  type CoreStatutesAuditReport,
  transitionAdminWorkflow,
  verifyAdminSecret,
  preflightVbplImport,
  importFromVbplAdmin,
  runVbplAutoCrawlAdmin,
  type VbplPreflightResult,
  type VbplImportResult,
  type VbplDocTypeFilter,
  type VbplAutoCrawlResult
} from '@/lib/apiClient';
import { DemoBanner } from './DemoBanner';
import { AdminUsersPanel } from './AdminUsersPanel';
import { AdminTrafficPanel } from './AdminTrafficPanel';
import { AdminSystemLogsPanel } from './AdminSystemLogsPanel';
import { AdminOracleOpsPanel } from './AdminOracleOpsPanel';
import { AdminNewsPanel } from './AdminNewsPanel';
import { AdminLegalRulesPanel } from './AdminLegalRulesPanel';
import { AdminCompanyNameKeywordsPanel } from './AdminCompanyNameKeywordsPanel';
import { AdminDraftTemplatesPanel } from './AdminDraftTemplatesPanel';
import { AdminLegalClustersPanel } from './AdminLegalClustersPanel';
import { AdminGlobalJobMonitor } from './AdminLiveProgressCard';
import { AdminDataAuditPanel } from './AdminDataAuditPanel';
import { AdminAiTelemetryPanel } from './AdminAiTelemetryPanel';
import { AdminQualityEvalPanel } from './AdminQualityEvalPanel';
import { AdminAiStudioPanel } from './AdminAiStudioPanel';
import { ErrorView, LoadingSkeleton } from './StateViews';

const SAMPLE_BULK_JSON = JSON.stringify(
  [
    {
      docNumber: '59/2020/QH14',
      title: 'Luật Doanh nghiệp 2020',
      docType: 'LUAT',
      issuingBody: 'Quốc hội',
      field: 'Doanh nghiệp',
      issueDate: '2020-06-17',
      effectiveDate: '2021-01-01',
      validityStatus: 'CON_HIEU_LUC',
      sourceName: 'CSDL Quốc gia về Văn bản pháp luật',
      sourceUrl: 'https://vbpl.vn/TW/Pages/Home.aspx',
      isDemo: false
    }
  ],
  null,
  2
);

const SAMPLE_FULLTEXT = `Chương I: NHỮNG QUY ĐỊNH CHUNG
Mục 1: Phạm vi và đối tượng
Điều 1. Phạm vi điều chỉnh
1. Văn bản này quy định nguyên tắc áp dụng mẫu để kiểm thử bộ tách tự động.
2. Các trường hợp đặc biệt bao gồm:
a) Trường hợp thứ nhất áp dụng theo luật chung;
b) Trường hợp thứ hai áp dụng theo luật chuyên ngành;
đ) Trường hợp khác theo quy định của pháp luật hiện hành.`;

const INGEST_STOP_WORDS = new Set([
  'bo', 'luat', 'nghi', 'dinh', 'thong', 'tu', 'lien', 'tich', 'quyet', 'phap', 'lenh',
  'van', 'ban', 'hop', 'nhat', 'quy', 'chi', 'tiet', 'thi', 'hanh', 'huong', 'dan',
  'mot', 'so', 'dieu', 'cua', 've', 'va', 'cac', 'cho', 'voi', 'trong', 'theo',
  'sua', 'doi', 'sung', 'thay', 'the', 'bai', 'nam', 'quoc', 'hoi', 'chinh', 'phu',
  'uy', 'thuong', 'vu', 'truong', 'nuoc', 'viet', 'cong', 'hoa', 'xa', 'chu', 'nghia',
  'vbhn', 'vpqh', 'hien', 'viec', 'thuc', 'ngay', 'thang'
]);

function normalizeViSimple(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function checkIngestTitleBodyMismatch(targetTitle: string, rawText: string): {
  suspect: boolean;
  overlapPct: number;
  matchedCount: number;
  totalCore: number;
} {
  const cleanText = String(rawText || '').trim();
  if (cleanText.length < 150) {
    return { suspect: false, overlapPct: 100, matchedCount: 0, totalCore: 0 };
  }
  const titleTokens = Array.from(
    new Set(
      normalizeViSimple(targetTitle)
        .split(' ')
        .filter((t) => t.length >= 2 && !INGEST_STOP_WORDS.has(t) && !/^\d+$/.test(t))
    )
  );
  if (titleTokens.length < 2) {
    return { suspect: false, overlapPct: 100, matchedCount: titleTokens.length, totalCore: titleTokens.length };
  }
  const sample = `${cleanText.slice(0, 3500)} ${cleanText.slice(-800)}`;
  const normBody = normalizeViSimple(sample);
  const bodyWords = new Set(normBody.split(' ').filter(Boolean));
  const matched = titleTokens.filter((t) => bodyWords.has(t));
  let bigramHits = 0;
  for (let i = 0; i < titleTokens.length - 1; i++) {
    if (normBody.includes(`${titleTokens[i]} ${titleTokens[i + 1]}`)) bigramHits++;
  }
  let ratio = matched.length / titleTokens.length;
  if (bigramHits >= 1) ratio = Math.min(1, ratio + 0.25);
  else if (titleTokens.length >= 3) ratio = ratio * 0.45;
  const overlapPct = Math.round(ratio * 100);
  const suspect =
    (titleTokens.length >= 3 && (overlapPct < 26 || (bigramHits === 0 && overlapPct <= 35))) ||
    (titleTokens.length === 2 && overlapPct === 0);
  return { suspect, overlapPct, matchedCount: matched.length, totalCore: titleTokens.length };
}

const WORKFLOW_BADGE: Record<CmsWorkflowStatus, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  IN_REVIEW: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-800'
};

const LEVEL_INDENT: Record<string, string> = {
  PART: 'pl-0 font-extrabold text-navy-950',
  CHAPTER: 'pl-2 font-extrabold text-navy-900',
  SECTION: 'pl-5 font-bold text-navy-800',
  ARTICLE: 'pl-8 font-bold text-slate-900',
  CLAUSE: 'pl-12 text-slate-800',
  POINT: 'pl-16 text-slate-700'
};

export function AdminCmsModule({
  initialToken,
  userRole = 'ADMIN'
}: {
  initialToken?: string;
  userRole?: 'ADMIN' | 'STAFF';
} = {}) {
  const isStaff = userRole === 'STAFF';
  const [auditActorFilter, setAuditActorFilter] = useState<'ALL' | 'STAFF' | 'ADMIN' | 'SYSTEM'>('ALL');
  const [token, setToken] = useState(initialToken || '');
  const [tokenInput, setTokenInput] = useState('');
  const [isDefaultDemoSecret, setIsDefaultDemoSecret] = useState(false);
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'docs' | 'provisions' | 'ai-ops' | 'data-audit' | 'clusters' | 'legal-rules' | 'prohibited-names' | 'draft-templates' | 'news' | 'bulk' | 'users' | 'traffic' | 'oracle-ops' | 'system-logs' | 'audit'>('docs');

  // Create doc form
  const [docNumber, setDocNumber] = useState('');
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<DocType>('LUAT');
  const [issuingBody, setIssuingBody] = useState('Quốc hội');
  const [field, setField] = useState('Dân sự');
  const [issueDate, setIssueDate] = useState('2024-01-01');
  const [effectiveDate, setEffectiveDate] = useState('2025-01-01');
  const [sourceUrl, setSourceUrl] = useState('https://vbpl.vn/TW/Pages/Home.aspx');
  const [createFileName, setCreateFileName] = useState('');
  const [createFileText, setCreateFileText] = useState('');
  const [createFileBusy, setCreateFileBusy] = useState(false);
  const [createDragActive, setCreateDragActive] = useState(false);
  const [createDocNotice, setCreateDocNotice] = useState<string | null>(null);
  const [creatingDoc, setCreatingDoc] = useState(false);

  // Bulk import form
  const [bulkText, setBulkText] = useState(SAMPLE_BULK_JSON);
  const [upsert, setUpsert] = useState(true);
  const [bulkResult, setBulkResult] = useState<BulkImportResult | null>(null);

  // Fulltext provision parser & importer
  const [ingestMode, setIngestMode] = useState<'NEW' | 'EXISTING'>('NEW');
  const [newDocNumber, setNewDocNumber] = useState('');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocType, setNewDocType] = useState<DocType>('LUAT');
  const [newDocIssuingBody, setNewDocIssuingBody] = useState('Quốc hội');
  const [newDocField, setNewDocField] = useState('Tổng hợp');
  const [newDocIssueDate, setNewDocIssueDate] = useState('2026-01-01');
  const [newDocEffectiveDate, setNewDocEffectiveDate] = useState('2026-01-01');
  const [newDocValidity, setNewDocValidity] = useState<ValidityStatus>('CON_HIEU_LUC');
  const [newDocSourceUrl, setNewDocSourceUrl] = useState('https://vbpl.vn/TW/Pages/Home.aspx');
  const [newDocFileName, setNewDocFileName] = useState('');
  const [autoApproveNewDoc, setAutoApproveNewDoc] = useState(false);

  // VBPL.vn 4-tab auto-pull + preflight duplicate check
  const [vbplUrlInput, setVbplUrlInput] = useState('');
  const [vbplSkipIfExists, setVbplSkipIfExists] = useState(true);
  const [vbplAutoPullRelated, setVbplAutoPullRelated] = useState(true);
  const [vbplPreflightBusy, setVbplPreflightBusy] = useState(false);
  const [vbplImportBusy, setVbplImportBusy] = useState(false);
  const [vbplPreflightResult, setVbplPreflightResult] = useState<VbplPreflightResult | null>(null);
  const [vbplImportResult, setVbplImportResult] = useState<VbplImportResult | null>(null);
  const [vbplError, setVbplError] = useState<string | null>(null);
  // VBPL.vn Full-Auto Batch Crawl (không cần nhập link tay)
  const [vbplAutoDocType, setVbplAutoDocType] = useState<VbplDocTypeFilter>('ALL');
  const [vbplAutoSourceMode, setVbplAutoSourceMode] = useState<'AUTO' | 'CHINHPHU_DIRECT' | 'APIBOX' | 'VBPL_DIRECT'>('AUTO');
  const [vbplAutoTargetCount, setVbplAutoTargetCount] = useState<number>(10);
  const [vbplAutoStartPage, setVbplAutoStartPage] = useState<number>(1);
  const [vbplAutoPullRelatedBatch, setVbplAutoPullRelatedBatch] = useState<boolean>(true);
  const [vbplAutoCrawlBusy, setVbplAutoCrawlBusy] = useState<boolean>(false);
  const [vbplAutoCrawlResult, setVbplAutoCrawlResult] = useState<VbplAutoCrawlResult | null>(null);
  const [vbplAutoCrawlError, setVbplAutoCrawlError] = useState<string | null>(null);

  const [targetDocId, setTargetDocId] = useState('');
  const [rawLegalText, setRawLegalText] = useState('');
  const [originalRawLegalText, setOriginalRawLegalText] = useState('');
  const [autoCleanEnabled, setAutoCleanEnabled] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [previewData, setPreviewData] = useState<Awaited<ReturnType<typeof parseAdminProvisionsPreview>> | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [progressState, setProgressState] = useState<{
    active: boolean;
    percent: number;
    label: string;
    status: 'running' | 'success' | 'error';
    elapsedSec: number;
  }>({ active: false, percent: 0, label: '', status: 'running', elapsedSec: 0 });

  // Bộ lọc rà soát sức khỏe kho & chỉnh sửa nhanh hồ sơ văn bản
  const [docSearch, setDocSearch] = useState('');
  const [healthFilter, setHealthFilter] = useState<'ALL' | 'EMPTY' | 'LOW' | 'HEALTHY' | 'BACKBONE'>('ALL');
  const [workflowFilter, setWorkflowFilter] = useState<'ALL' | CmsWorkflowStatus>('ALL');
  const [visibleDocLimit, setVisibleDocLimit] = useState(30);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [bulkApproving, setBulkApproving] = useState(false);
  const [bulkApproveOnlyWithProvisions, setBulkApproveOnlyWithProvisions] = useState(false);
  const [bulkApproveNotice, setBulkApproveNotice] = useState<string | null>(null);
  const [coreStatutesReport, setCoreStatutesReport] = useState<CoreStatutesAuditReport | null>(null);
  const [coreStatutesLoading, setCoreStatutesLoading] = useState(false);
  const [coreStatutesSyncing, setCoreStatutesSyncing] = useState(false);
  const [coreStatutesError, setCoreStatutesError] = useState<string | null>(null);
  const [embeddingStats, setEmbeddingStats] = useState<AdminEmbeddingStats | null>(null);
  const [embeddingSyncing, setEmbeddingSyncing] = useState(false);
  const [embeddingAutoRunning, setEmbeddingAutoRunning] = useState(false);
  const embeddingStopRef = useRef(false);
  const [embeddingNotice, setEmbeddingNotice] = useState<string | null>(null);
  const [titleCleaning, setTitleCleaning] = useState(false);
  const [titleCleanResult, setTitleCleanResult] = useState<AdminCleanTitlesResult | null>(null);
  const [r2Auditing, setR2Auditing] = useState(false);
  const [r2AuditResult, setR2AuditResult] = useState<AdminR2AuditResponse | null>(null);
  const [editingDoc, setEditingDoc] = useState<CmsDocumentRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editField, setEditField] = useState('');
  const [editIssuingBody, setEditIssuingBody] = useState('');
  const [editEffectiveDate, setEditEffectiveDate] = useState('');
  const [editValidityStatus, setEditValidityStatus] = useState<ValidityStatus>('CON_HIEU_LUC');
  const [savingMeta, setSavingMeta] = useState(false);

  const [wordPreviewDoc, setWordPreviewDoc] = useState<CmsDocumentRecord | null>(null);
  const wordPreviewAnim = useAnimatedPresence(Boolean(wordPreviewDoc), 160);
  const lastWordPreviewDocRef = useRef<CmsDocumentRecord | null>(null);
  if (wordPreviewDoc) lastWordPreviewDocRef.current = wordPreviewDoc;
  const activeWordPreviewDoc = wordPreviewDoc || lastWordPreviewDocRef.current;
  const [wordPreviewText, setWordPreviewText] = useState<string>('');
  const [wordPreviewProvisions, setWordPreviewProvisions] = useState<LegalProvision[] | null>(null);
  const [wordPreviewMeta, setWordPreviewMeta] = useState<{ count: number; source: string } | null>(null);
  const [wordPreviewLoading, setWordPreviewLoading] = useState<boolean>(false);
  const [wordPreviewError, setWordPreviewError] = useState<string | null>(null);
  const [wordPreviewBusyAction, setWordPreviewBusyAction] = useState<boolean>(false);

  const openWordPreviewModal = async (doc: CmsDocumentRecord) => {
    setWordPreviewDoc(doc);
    setWordPreviewText('');
    setWordPreviewProvisions(null);
    setWordPreviewMeta(null);
    setWordPreviewError(null);
    setWordPreviewLoading(true);
    try {
      // Ưu tiên tải đúng cây điều khoản (LegalProvision[]) giống 100% trình đọc /van-ban/[slug]
      let loadedTree = false;
      try {
        const detail = await getLegalDocumentDetail(doc.id);
        if (detail && Array.isArray(detail.provisions) && detail.provisions.length > 0) {
          setWordPreviewProvisions(detail.provisions);
          setWordPreviewMeta({ count: detail.provisions.length, source: 'CHUẨN /VAN-BAN' });
          loadedTree = true;
        }
      } catch {
        // Fallback sang provisions/text nếu endpoint công khai không trả về cây
      }
      if (!loadedTree) {
        const res = await fetchAdminDocumentProvisionsText(token, doc.id);
        const txt = (res.text || '').trim();
        setWordPreviewMeta({ count: res.provisionCount || 0, source: res.source || 'DB' });
        if (!txt) {
          setWordPreviewError('Văn bản này hiện chưa có nội dung toàn văn trong kho để xem trước.');
        } else {
          setWordPreviewText(txt);
        }
      }
    } catch (err: any) {
      setWordPreviewError(err?.message || 'Không thể tải nội dung toàn văn để xem trước.');
    } finally {
      setWordPreviewLoading(false);
    }
  };

  useEffect(() => {
    if (!wordPreviewDoc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !wordPreviewBusyAction) {
        setWordPreviewDoc(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [wordPreviewDoc, wordPreviewBusyAction]);

  const staffAccount=isStaff ? getAuthSessionUsername() : null;
  const canWriteDraft=(doc:CmsDocumentRecord)=>!isStaff || (!!staffAccount && doc.workflowStatus==='DRAFT' && doc.updatedBy?.toLowerCase()==='staff:'+staffAccount);
  const openRepairWorkspace = async (doc: CmsDocumentRecord) => {
    if (!canWriteDraft(doc)) {
      setError('Nhân sự chỉ được nạp nội dung vào bản nháp của mình.');
      return;
    }
    setIngestMode('EXISTING');
    setTargetDocId(doc.id);
    setSubTab('provisions');
    setPreviewData(null);
    setImportMessage(null);
    setError(null);
    setReplaceExisting(true);
    setParsing(true);
    try {
      const res = await fetchAdminDocumentProvisionsText(token, doc.id);
      applyRawLegalText(res.text);
      if (res.provisionCount > 0 && res.source === 'R2') {
        setImportMessage(
          `Đã nạp toàn văn từ Cloudflare R2 cho ${doc.docNumber} (${res.provisionCount} mục). Bạn có thể sửa trực tiếp bên dưới hoặc bấm Lưu vào Supabase.`
        );
      } else if (res.provisionCount > 0) {
        setImportMessage(
          `Đã nạp toàn văn hiện có trong Supabase của ${doc.docNumber} (${res.provisionCount} mục). Bạn có thể sửa trực tiếp bên dưới hoặc tải tệp .pdf/.docx/.doc mới để thay thế.`
        );
      } else if (res.r2Status === 'NOT_FOUND') {
        setImportMessage(
          `Văn bản ${doc.docNumber} bị thiếu toàn văn trên CẢ Supabase lẫn Cloudflare R2 (không tìm thấy tệp trên R2 — 404). Hãy bấm "Tự kéo từ nguồn" hoặc tải tệp .docx/.pdf ở Ô 2.`
        );
      } else {
        setImportMessage(
          `Văn bản ${doc.docNumber} hiện có 0 mục trong kho${res.r2Status ? ` (R2: ${res.r2Status})` : ''}. Hãy tải tệp .pdf/.docx/.doc ở Ô 2 hoặc bấm Tự kéo từ nguồn.`
        );
      }
    } catch (err: any) {
      setOriginalRawLegalText('');
      setRawLegalText('');
      setError(err?.message || 'Không thể nạp toàn văn hiện có.');
    } finally {
      setParsing(false);
    }
  };

  const handleAuditMissingR2 = async (offset = 0) => {
    setR2Auditing(true);
    setError(null);
    try {
      const res = await auditAdminMissingR2Documents(token, { limit: 250, offset });
      setR2AuditResult((prev) =>
        offset > 0 && prev
          ? {
              ...res,
              checked: prev.checked + res.checked,
              missingCount: prev.missingCount + res.missingCount,
              missing: [...prev.missing, ...res.missing]
            }
          : res
      );
    } catch (err: any) {
      setError(err?.message || 'Không thể quét lỗi tệp trên Cloudflare R2.');
    } finally {
      setR2Auditing(false);
    }
  };

  const cleanLegalTextFormatting = (input: string) => {
    return String(input || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/Ð/g, 'Đ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^(Điều\s+\d+[a-z]?)\s*[:–-]\s*/gim, '$1. ')
      .replace(/^\s*(\d{1,3})\s+\.\s+/gm, '$1. ')
      .trim();
  };

  const applyRawLegalText = (nextRaw: string, forceCleanState?: boolean) => {
    const shouldClean = typeof forceCleanState === 'boolean' ? forceCleanState : autoCleanEnabled;
    setOriginalRawLegalText(nextRaw);
    setRawLegalText(shouldClean && nextRaw.trim() ? cleanLegalTextFormatting(nextRaw) : nextRaw);
  };

  const handleToggleAutoClean = () => {
    const nextEnabled = !autoCleanEnabled;
    setAutoCleanEnabled(nextEnabled);
    if (!rawLegalText.trim() && !originalRawLegalText.trim()) {
      setImportMessage(
        nextEnabled
          ? 'Đã BẬT chế độ dọn sạch lỗi định dạng tự động (vẫn giữ nguyên số hiệu & tên văn bản).'
          : 'Đã TẮT chế độ dọn sạch lỗi định dạng (giữ nguyên 100% nội dung gốc trong file).'
      );
      return;
    }
    if (nextEnabled) {
      const base = originalRawLegalText || rawLegalText;
      if (!originalRawLegalText) setOriginalRawLegalText(rawLegalText);
      setRawLegalText(cleanLegalTextFormatting(base));
      setImportMessage(
        'Đã BẬT dọn sạch lỗi định dạng tự động (vẫn giữ nguyên số hiệu & tên văn bản). Bấm lại để TẮT và khôi phục bản gốc nếu cần.'
      );
    } else {
      const restored = originalRawLegalText || rawLegalText;
      setRawLegalText(restored);
      setImportMessage(
        'Đã TẮT dọn sạch lỗi định dạng — đã khôi phục nguyên văn bản gốc (giữ đủ số hiệu, tên văn bản trong file).'
      );
    }
  };

  const startEditMetadata = (doc: CmsDocumentRecord) => {
    setEditingDoc(doc);
    setEditTitle(doc.title);
    setEditIssuingBody(doc.issuingBody || '');
    setEditField(doc.field);
    setEditEffectiveDate(doc.effectiveDate);
    setEditValidityStatus(doc.validityStatus);
  };

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;
    setSavingMeta(true);
    setError(null);
    try {
      await updateAdminDocument(token, editingDoc.id, {
        title: editTitle.trim(),
        issuingBody: editIssuingBody.trim() || undefined,
        field: editField.trim(),
        effectiveDate: editEffectiveDate,
        validityStatus: editValidityStatus
      });
      setEditingDoc(null);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Không thể cập nhật thông tin văn bản.');
    } finally {
      setSavingMeta(false);
    }
  };

  useEffect(() => {
    fetchAdminAuthInfo()
      .then((info) => setIsDefaultDemoSecret(info.isDefaultDemoSecret))
      .catch(() => {});
    if (initialToken) {
      setToken(initialToken);
      return;
    }
    const saved = typeof window !== 'undefined' ? window.sessionStorage.getItem('nlaws_admin_token') : null;
    if (saved) setToken(saved);
  }, [initialToken]);

  const [r2OnlyFilter, setR2OnlyFilter] = useState(false);
  const [autoCrawlOnlyFilter, setAutoCrawlOnlyFilter] = useState(false);
  const [apiSourcesOnlyFilter, setApiSourcesOnlyFilter] = useState(false);
  const [showVbplAutoPull, setShowVbplAutoPull] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadOverview = async (
    activeToken = token,
    opts?: {
      workflowStatus?: 'ALL' | CmsWorkflowStatus;
      healthFilter?: 'ALL' | 'EMPTY' | 'LOW' | 'HEALTHY' | 'BACKBONE';
      q?: string;
      limit?: number;
      onlyR2?: boolean;
      onlyAutoCrawlPending?: boolean;
      onlyApiSources?: boolean;
    }
  ) => {
    if (!activeToken) return;
    if (!overview) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setError(null);
    try {
      const wfToUse = opts?.workflowStatus ?? workflowFilter;
      const hfToUse = opts?.healthFilter ?? healthFilter;
      const qToUse = opts?.q ?? docSearch;
      const onlyR2ToUse = opts?.onlyR2 !== undefined ? opts.onlyR2 : r2OnlyFilter;
      const onlyAutoCrawlToUse = opts?.onlyAutoCrawlPending !== undefined ? opts.onlyAutoCrawlPending : autoCrawlOnlyFilter;
      const onlyApiSourcesToUse = opts?.onlyApiSources !== undefined ? opts.onlyApiSources : apiSourcesOnlyFilter;
      const data = await fetchAdminOverview(activeToken, {
        workflowStatus: wfToUse,
        healthFilter: hfToUse,
        q: qToUse,
        limit: opts?.limit ?? 120,
        onlyR2: onlyR2ToUse,
        onlyAutoCrawlPending: onlyAutoCrawlToUse,
        onlyApiSources: onlyApiSourcesToUse
      });
      setOverview(data);
      if (!isStaff && !embeddingStats) {
        fetchAdminEmbeddingStats(activeToken).then(setEmbeddingStats).catch(() => {});
      }
      setIsDefaultDemoSecret(data.isDefaultDemoSecret);
      setTargetDocId((prev) => (data.documents.some((d) => d.id === prev) ? prev : data.documents[0]?.id || ''));
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu Admin CMS.');
      if (String(err?.message || '').includes('không hợp lệ')) {
        setToken('');
        window.sessionStorage.removeItem('nlaws_admin_token');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (isStaff && subTab !== 'docs' && subTab !== 'provisions' && subTab !== 'ai-ops' && subTab !== 'data-audit') {
      setSubTab('docs');
    }
  }, [isStaff, subTab]);

  useEffect(() => {
    if (token) loadOverview(token);
  }, [token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await verifyAdminSecret(tokenInput);
      window.sessionStorage.setItem('nlaws_admin_token', tokenInput.trim());
      setToken(tokenInput.trim());
      setTokenInput('');
    } catch (err: any) {
      setError(err?.message || 'Mã bảo mật Admin không đúng.');
    } finally {
      setLoading(false);
    }
  };

  const handleCleanCorruptedTitles = async () => {
    setTitleCleaning(true);
    setError(null);
    try {
      const res = await adminCleanCorruptedTitles(token);
      setTitleCleanResult(res);
      if (res.fixedCount > 0) {
        await loadOverview();
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể dọn tiêu đề lỗi cào tự động.');
    } finally {
      setTitleCleaning(false);
    }
  };

  const handleSyncEmbeddings = async (batchSize = 200) => {
    setEmbeddingSyncing(true);
    setError(null);
    try {
      const res = await syncAdminEmbeddings(token, batchSize);
      setEmbeddingNotice(res.message);
      setEmbeddingStats((prev) => ({
        pgvectorReady: res.pgvectorReady,
        totalEmbedded: res.totalEmbedded,
        totalEligible: res.totalEligible,
        coveragePercent:
          res.totalEligible > 0 ? Math.min(100, Math.round((res.totalEmbedded / res.totalEligible) * 100)) : 0,
        hasGeminiKey: prev?.hasGeminiKey ?? true
      }));
    } catch (e: any) {
      setError(e?.message || 'Không thể lập chỉ mục ngữ nghĩa.');
    } finally {
      setEmbeddingSyncing(false);
    }
  };

  const handleStopAutoSyncEmbeddings = () => {
    embeddingStopRef.current = true;
    setEmbeddingNotice('Đang dừng sau khi hoàn tất đợt hiện tại...');
  };

  const handleAutoSyncEmbeddings = async () => {
    embeddingStopRef.current = false;
    setEmbeddingAutoRunning(true);
    setEmbeddingSyncing(true);
    setError(null);
    let totalAdded = 0;
    let rounds = 0;
    try {
      while (!embeddingStopRef.current) {
        rounds += 1;
        const res = await syncAdminEmbeddings(token, 200);
        totalAdded += res.indexed;
        setEmbeddingStats((prev) => ({
          pgvectorReady: res.pgvectorReady,
          totalEmbedded: res.totalEmbedded,
          totalEligible: res.totalEligible,
          coveragePercent:
            res.totalEligible > 0 ? Math.min(100, Math.round((res.totalEmbedded / res.totalEligible) * 100)) : 0,
          hasGeminiKey: prev?.hasGeminiKey ?? true
        }));
        if (res.indexed === 0 || res.remaining === 0) {
          setEmbeddingNotice(
            res.remaining === 0
              ? `Hoàn tất 100%! Đã lập thêm ${totalAdded} điều khoản trong ${rounds} đợt.`
              : res.message
          );
          break;
        }
        setEmbeddingNotice(
          `Đang chạy tự động (đợt ${rounds}) — đã lập thêm +${totalAdded} điều khoản, còn ${res.remaining} mục...`
        );
      }
      if (embeddingStopRef.current) {
        setEmbeddingNotice(`Đã tạm dừng. Đợt vừa chạy đã lập thêm +${totalAdded} điều khoản.`);
      }
    } catch (e: any) {
      setError(e?.message || 'Lỗi khi chạy tự động lập chỉ mục ngữ nghĩa.');
    } finally {
      setEmbeddingAutoRunning(false);
      setEmbeddingSyncing(false);
    }
  };

  const processCreateManualFile = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setCreateDocNotice(null);
    setCreateFileBusy(true);
    try {
      let extracted = '';
      if (/\.(?:docx|doc|pdf)$/i.test(file.name)) {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        }
        const base64 = window.btoa(binary);
        const res = await extractAdminDocumentFile(token, file.name, base64);
        extracted = res.text;
      } else {
        extracted = await file.text();
      }

      if (!extracted.trim()) {
        throw new Error('Không đọc được nội dung chữ trong tệp tải lên.');
      }

      setCreateFileName(file.name);
      setCreateFileText(extracted);

      // Tự động gợi ý số hiệu & loại văn bản nếu Admin chưa nhập
      const headSample = extracted.slice(0, 1000);
      if (!docNumber.trim()) {
        const numFromText = headSample.match(/(?:Số\s*:\s*)?(\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+)/i)?.[1];
        const numFromFile = file.name.match(/(\d{1,4})[_-](\d{4})[_-]([A-ZĐ0-9-]+)/i);
        const guessedNum = numFromText || (numFromFile ? `${numFromFile[1]}/${numFromFile[2]}/${numFromFile[3].toUpperCase()}` : '');
        if (guessedNum) setDocNumber(guessedNum);
      }

      const upperHead = headSample.toUpperCase();
      if (upperHead.includes('BỘ LUẬT')) {
        setDocType('BO_LUAT');
        setIssuingBody('Quốc hội');
      } else if (upperHead.includes('NGHỊ ĐỊNH')) {
        setDocType('NGHI_DINH');
        setIssuingBody('Chính phủ');
      } else if (upperHead.includes('THÔNG TƯ LIÊN TỊCH')) {
        setDocType('THONG_TU_LIEN_TICH');
      } else if (upperHead.includes('THÔNG TƯ')) {
        setDocType('THONG_TU');
      } else if (upperHead.includes('NGHỊ QUYẾT')) {
        setDocType('NGHI_QUYET');
      } else if (upperHead.includes('QUYẾT ĐỊNH')) {
        setDocType('QUYET_DINH');
      } else if (upperHead.includes('VĂN BẢN HỢP NHẤT')) {
        setDocType('VAN_BAN_HOP_NHAT');
      } else if (/\bLUẬT\b/.test(upperHead)) {
        setDocType('LUAT');
        setIssuingBody('Quốc hội');
      }

      if (!title.trim()) {
        const cleanFileTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        if (cleanFileTitle) setTitle(cleanFileTitle);
      }

      setCreateDocNotice(
        `Đã đọc tệp "${file.name}" (${extracted.length.toLocaleString('vi-VN')} ký tự). Bấm "+ Tạo văn bản & Nạp toàn văn từ tệp" để lưu đồng thời vào kho.`
      );
    } catch (err: any) {
      setError(err?.message || 'Không thể đọc tệp kéo thả.');
    } finally {
      setCreateFileBusy(false);
    }
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreateDocNotice(null);
    setCreatingDoc(true);
    try {
      const created = await createAdminDocument(token, {
        docNumber,
        title,
        docType,
        issuingBody,
        field,
        issueDate,
        effectiveDate,
        sourceName: createFileName
          ? `Tải lên thủ công (${createFileName})`
          : 'Nguồn do Quản trị viên đối chiếu',
        sourceUrl,
        isDemo: false
      });

      let extraMsg = `Đã tạo bản nháp văn bản ${created.docNumber}.`;
      if (createFileText.trim()) {
        const imp = await importAdminDocumentProvisions(token, created.id, createFileText, true);
        extraMsg = `Đã tạo văn bản ${created.docNumber} và tự động tách lưu ${imp.importedCount} nút điều khoản từ tệp "${createFileName}".`;
      }

      setDocNumber('');
      setTitle('');
      setCreateFileName('');
      setCreateFileText('');
      setCreateDocNotice(extraMsg);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Không thể thêm văn bản mới.');
    } finally {
      setCreatingDoc(false);
    }
  };

  const handleBulkImport = async () => {
    setError(null);
    setBulkResult(null);
    try {
      const parsed = JSON.parse(bulkText);
      if (!Array.isArray(parsed)) throw new Error('Dữ liệu JSON phải là một mảng [ ... ].');
      const res = await bulkImportAdminDocuments(token, parsed, upsert);
      setBulkResult(res);
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Lỗi phân tích hoặc nhập hàng loạt JSON.');
    }
  };

  const autoDetectNewDocMetadata = (text: string, filename?: string) => {
    const head = String(text || '').slice(0, 1800);
    const upperHead = head.toUpperCase();

    const numMatch = head.match(/Số\s*[:.]?\s*(\d{1,4}\/\d{4}\/[A-ZĐ0-9-]{2,20})/i);
    if (numMatch?.[1]) {
      setNewDocNumber(numMatch[1].trim().toUpperCase());
    }

    const dateMatch = head.match(/ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/i);
    if (dateMatch) {
      const dd = dateMatch[1].padStart(2, '0');
      const mm = dateMatch[2].padStart(2, '0');
      const yyyy = dateMatch[3];
      setNewDocIssueDate(`${yyyy}-${mm}-${dd}`);
      setNewDocEffectiveDate(`${yyyy}-${mm}-${dd}`);
    }

    if (upperHead.includes('BỘ LUẬT')) {
      setNewDocType('BO_LUAT');
      setNewDocIssuingBody('Quốc hội');
    } else if (upperHead.includes('NGHỊ ĐỊNH')) {
      setNewDocType('NGHI_DINH');
      setNewDocIssuingBody('Chính phủ');
    } else if (upperHead.includes('THÔNG TƯ LIÊN TỊCH')) {
      setNewDocType('THONG_TU_LIEN_TICH');
    } else if (upperHead.includes('THÔNG TƯ')) {
      setNewDocType('THONG_TU');
    } else if (upperHead.includes('NGHỊ QUYẾT')) {
      setNewDocType('NGHI_QUYET');
      setNewDocIssuingBody(
        upperHead.includes('UBTVQH') || upperHead.includes('ỦY BAN THƯỜNG VỤ')
          ? 'Ủy ban Thường vụ Quốc hội'
          : 'Quốc hội'
      );
    } else if (upperHead.includes('QUYẾT ĐỊNH')) {
      setNewDocType('QUYET_DINH');
    } else if (upperHead.includes('VĂN BẢN HỢP NHẤT')) {
      setNewDocType('VAN_BAN_HOP_NHAT');
    } else if (/\bLUẬT\b/.test(upperHead)) {
      setNewDocType('LUAT');
      setNewDocIssuingBody('Quốc hội');
    }

    const lines = head.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const titleIdx = lines.findIndex((l) =>
      /^(BỘ LUẬT|LUẬT|NGHỊ QUYẾT|NGHỊ ĐỊNH|THÔNG TƯ|QUYẾT ĐỊNH|VĂN BẢN HỢP NHẤT)\b/i.test(l)
    );
    if (titleIdx >= 0) {
      const l1 = lines[titleIdx];
      const l2 = lines[titleIdx + 1] && !/^(Căn cứ|Chương|Điều|Số)/i.test(lines[titleIdx + 1]) ? lines[titleIdx + 1] : '';
      const combined = l2 && l1.length < 28 ? `${l1} ${l2}` : l1;
      if (combined.length >= 5) setNewDocTitle(combined.slice(0, 180));
    } else if (filename) {
      const cleanName = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      if (cleanName) setNewDocTitle(cleanName);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setImportMessage(null);
    setPreviewData(null);
    setNewDocFileName(file.name);

    if (/\.(?:docx|doc|pdf)$/i.test(file.name)) {
      setParsing(true);
      try {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + 0x8000)));
        }
        const base64 = window.btoa(binary);
        const extracted = await extractAdminDocumentFile(token, file.name, base64);
        applyRawLegalText(extracted.text);
        if (ingestMode === 'NEW') {
          autoDetectNewDocMetadata(extracted.text, file.name);
        }
        const preview = await parseAdminProvisionsPreview(token, extracted.text);
        setPreviewData(preview);
        setImportMessage(
          `Đã đọc tệp ${file.name} (${extracted.method} • ${extracted.length.toLocaleString('vi-VN')} ký tự) và tách thử ${preview.stats.total} mục cấu trúc.${ingestMode === 'NEW' ? ' Hệ thống đã tự nhận diện Số hiệu & Tên văn bản ở Bước 1 — hãy rà lại rồi bấm "Tạo văn bản mới & Lưu vào Supabase".' : ' Bấm "Lưu toàn bộ vào Supabase" để lưu.'}`
        );
      } catch (err: any) {
        setError(err?.message || 'Không thể đọc nội dung tệp tải lên (.docx / .doc / .pdf).');
      } finally {
        setParsing(false);
      }
      return;
    }

    const text = await file.text();
    applyRawLegalText(text);
    if (ingestMode === 'NEW') {
      autoDetectNewDocMetadata(text, file.name);
    }
  };

  const handlePreviewParse = async () => {
    if (!rawLegalText.trim()) return;
    setParsing(true);
    setError(null);
    setImportMessage(null);
    try {
      const res = await parseAdminProvisionsPreview(token, rawLegalText);
      setPreviewData(res);
    } catch (err: any) {
      setError(err?.message || 'Không thể tách cấu trúc văn bản.');
    } finally {
      setParsing(false);
    }
  };

  const handleImportProvisions = async () => {
    if (!rawLegalText.trim()) return;
    if (ingestMode === 'EXISTING' && !targetDocId) return;
    if (ingestMode === 'NEW' && (!newDocNumber.trim() || !newDocTitle.trim())) {
      setError('Vui lòng nhập Số hiệu và Tên văn bản mới trước khi lưu (hoặc bấm "Tự nhận diện từ toàn văn").');
      return;
    }

    const startedAt = Date.now();
    setParsing(true);
    setError(null);
    setImportMessage(null);
    setProgressState({
      active: true,
      percent: 14,
      label:
        ingestMode === 'NEW'
          ? 'Bước 1/3: Đang tạo hồ sơ văn bản mới trong kho NLaws...'
          : 'Đang gửi toàn văn & tách cấu trúc Chương–Điều–Khoản...',
      status: 'running',
      elapsedSec: 0
    });

    const timer = window.setInterval(() => {
      const elapsed = Number(((Date.now() - startedAt) / 1000).toFixed(1));
      setProgressState((prev) => {
        if (prev.status !== 'running') return prev;
        const nextPct = Math.min(88, prev.percent + (prev.percent < 55 ? 8 : 3));
        const nextLabel =
          nextPct < 45
            ? 'Đang gửi toàn văn & tách cấu trúc Chương–Điều–Khoản...'
            : 'Đang ghi hàng loạt theo lô vào Supabase (batch insert)...';
        return { ...prev, percent: nextPct, label: nextLabel, elapsedSec: elapsed };
      });
    }, 350);

    try {
      let resolvedDocId = targetDocId;
      let createdDocNumber = '';

      if (ingestMode === 'NEW') {
        const created = await createAdminDocument(token, {
          docNumber: newDocNumber.trim(),
          title: newDocTitle.trim(),
          docType: newDocType,
          issuingBody: newDocIssuingBody.trim() || 'Cơ quan nhà nước có thẩm quyền',
          field: newDocField.trim() || 'Tổng hợp',
          issueDate: newDocIssueDate || '2026-01-01',
          effectiveDate: newDocEffectiveDate || newDocIssueDate || '2026-01-01',
          validityStatus: newDocValidity,
          sourceName: newDocFileName
            ? `Nạp toàn văn mới (${newDocFileName})`
            : 'Nạp toàn văn mới bởi Quản trị viên / Nhân sự',
          sourceUrl: newDocSourceUrl.trim() || 'https://vbpl.vn/TW/Pages/Home.aspx',
          isDemo: false
        });
        resolvedDocId = created.id;
        createdDocNumber = created.docNumber;
        setTargetDocId(created.id);
      }

      const res = await importAdminDocumentProvisions(
        token,
        resolvedDocId,
        rawLegalText,
        ingestMode === 'NEW' ? true : replaceExisting
      );

      let approvedNote = '';
      if (!isStaff && ingestMode === 'NEW' && autoApproveNewDoc) {
        try {
          await transitionAdminWorkflow(
            token,
            resolvedDocId,
            'APPROVED',
            'Tự động phê duyệt & công khai ngay khi nạp toàn văn văn bản mới.'
          );
          approvedNote = ' • Đã phê duyệt công khai (APPROVED)';
        } catch {
          approvedNote = ' • Đang ở trạng thái Bản nháp (DRAFT)';
        }
      }

      window.clearInterval(timer);
      const midElapsed = Number(((Date.now() - startedAt) / 1000).toFixed(1));
      setProgressState({
        active: true,
        percent: 94,
        label: `Đã ghi xong ${res.importedCount} mục — đang làm mới danh sách kho...`,
        status: 'running',
        elapsedSec: midElapsed
      });
      await loadOverview();
      const totalSec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
      setProgressState({
        active: true,
        percent: 100,
        label:
          ingestMode === 'NEW'
            ? `Hoàn tất! Đã tạo mới ${createdDocNumber} & lưu ${res.importedCount} mục trong ${totalSec}s${approvedNote}.`
            : `Hoàn tất! Đã lưu ${res.importedCount} mục vào kho trong ${totalSec} giây.`,
        status: 'success',
        elapsedSec: totalSec
      });
      setImportMessage(
        ingestMode === 'NEW'
          ? `Đã tạo mới hoàn toàn văn bản ${createdDocNumber} và tách lưu ${res.importedCount} mục Chương–Điều–Khoản vào Supabase${approvedNote} (${totalSec}s).`
          : `${res.message} (Thời gian lưu: ${totalSec}s)`
      );

      if (ingestMode === 'NEW') {
        setNewDocNumber('');
        setNewDocTitle('');
        setNewDocFileName('');
        setOriginalRawLegalText('');
    setRawLegalText('');
        setPreviewData(null);
      }
    } catch (err: any) {
      window.clearInterval(timer);
      const totalSec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
      const msg = err?.message || 'Không thể lưu văn bản và điều khoản vào Supabase.';
      setProgressState({
        active: true,
        percent: 100,
        label: `Lưu thất bại sau ${totalSec}s: ${msg}`,
        status: 'error',
        elapsedSec: totalSec
      });
      setError(msg);
    } finally {
      setParsing(false);
    }
  };

  if (!token) {
    return (
      <section className="max-w-md mx-auto rounded-lg border border-slate-200 bg-white p-5 space-y-4 shadow-saas">
        <div>
          <h2 className="text-sm font-extrabold text-navy-950">Đăng nhập Quản trị kho luật (Phân hệ T — Admin CMS)</h2>
          <p className="text-xs text-slate-600 mt-1">
            Nhập mã xác thực quản trị hệ thống để quản lý văn bản, nạp toàn văn tự tách Điều–Khoản và duyệt quy trình.
          </p>
        </div>

        {isDefaultDemoSecret && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <strong>Chế độ thử nghiệm:</strong> Máy chủ chưa cấu hình khóa quản trị riêng, đang dùng mã tạm thời:{' '}
            <code className="font-bold">nlaws-admin-demo</code>.
          </div>
        )}

        {error && <ErrorView message={error} />}

        <form onSubmit={handleLogin} className="space-y-3">
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Nhập mã quản trị hệ thống..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            required
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-bold"
          >
            {loading ? 'Đang xác thực...' : 'Mở Admin CMS'}
          </button>
        </form>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <DemoBanner visible={Boolean(overview?.isDemoDataset ?? false)} />

      {isStaff && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
          <strong>Nhân sự</strong> · Bạn có thể kiểm tra kho, đánh giá AI và chuẩn bị bản nháp. Hãy chuyển yêu cầu sửa dữ liệu đã duyệt hoặc công bố cho quản trị viên.
        </div>
      )}

      {!isStaff && isDefaultDemoSecret && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-800">
          <strong>Cảnh báo bảo mật:</strong> Hệ thống đang dùng mã quản trị mặc định. Vui lòng cấu hình khóa bảo mật riêng trên máy chủ.
        </div>
      )}

      {/* TRUNG TÂM ĐIỀU HÀNH PHÂN HỆ T — CONTROL PANEL SIÊU MƯỢT */}
      <div className="rounded-lg bg-[#0b1220] border border-slate-800 text-slate-100 shadow-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className={`w-2.5 h-2.5 rounded-full ${refreshing ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
            <div>
              <div className="text-xs font-extrabold tracking-wide uppercase text-white">
                NLUATSO Control Panel • Phân hệ T
              </div>
              <div className="text-[11px] text-slate-400">
                {overview?.r2Enabled ? 'Kho Hybrid Supabase + Cloudflare R2 ($0 Egress)' : 'Kho Supabase PostgreSQL'}
                {refreshing ? ' • Đang đồng bộ nhanh...' : ''}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview(token)}
              disabled={refreshing || loading}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold border border-slate-700 transition disabled:opacity-50"
            >
              {refreshing ? 'Đang làm mới...' : '↻ Làm mới'}
            </button>
            {!isStaff && (
              <button
                type="button"
                onClick={() => {
                  window.sessionStorage.removeItem('nlaws_admin_token');
                  setToken('');
                  setOverview(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-[11px] font-bold transition"
              >
                Đăng xuất
              </button>
            )}
          </div>
        </div>

        {overview && (
          <div className="p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setSubTab('docs');
                setWorkflowFilter('ALL');
                setR2OnlyFilter(false);
                setAutoCrawlOnlyFilter(false);
                setSelectedDocIds([]);
                setApiSourcesOnlyFilter(false);
                void loadOverview(token, { workflowStatus: 'ALL', onlyR2: false, onlyAutoCrawlPending: false, onlyApiSources: false });
              }}
              className={`text-left rounded-xl border p-2.5 transition ${
                subTab === 'docs' && workflowFilter === 'ALL' && !r2OnlyFilter
                  ? 'border-blue-500 bg-slate-800/90 ring-1 ring-blue-500/40'
                  : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-400">Tổng văn bản</div>
              <div className="text-lg font-extrabold text-white mt-0.5">{overview.stats.total.toLocaleString('vi-VN')}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('docs');
                setWorkflowFilter('DRAFT');
                setR2OnlyFilter(false);
                setAutoCrawlOnlyFilter(false);
                setSelectedDocIds([]);
                setApiSourcesOnlyFilter(false);
                void loadOverview(token, { workflowStatus: 'DRAFT', onlyR2: false, onlyAutoCrawlPending: false, onlyApiSources: false });
              }}
              className={`text-left rounded-xl border p-2.5 transition ${
                subTab === 'docs' && workflowFilter === 'DRAFT' && !r2OnlyFilter
                  ? 'border-slate-400 bg-slate-800/90 ring-1 ring-slate-400/40'
                  : 'border-slate-800 bg-slate-900/70 hover:border-slate-600'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-slate-400">Bản nháp</div>
              <div className="text-lg font-extrabold text-slate-200 mt-0.5">{overview.stats.draft.toLocaleString('vi-VN')}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('docs');
                setWorkflowFilter('IN_REVIEW');
                setR2OnlyFilter(false);
                setAutoCrawlOnlyFilter(false);
                setSelectedDocIds([]);
                setApiSourcesOnlyFilter(false);
                void loadOverview(token, { workflowStatus: 'IN_REVIEW', onlyR2: false, onlyAutoCrawlPending: false, onlyApiSources: false });
              }}
              className={`text-left rounded-xl border p-2.5 transition ${
                subTab === 'docs' && workflowFilter === 'IN_REVIEW' && !r2OnlyFilter && !autoCrawlOnlyFilter
                  ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400/40'
                  : 'border-slate-800 bg-slate-900/70 hover:border-amber-500/60'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-amber-300">Chờ duyệt</div>
              <div className="text-lg font-extrabold text-amber-300 mt-0.5">{overview.stats.inReview.toLocaleString('vi-VN')}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('docs');
                setWorkflowFilter('IN_REVIEW');
                setR2OnlyFilter(false);
                setAutoCrawlOnlyFilter(true);
                setSelectedDocIds([]);
                setApiSourcesOnlyFilter(false);
                void loadOverview(token, { workflowStatus: 'IN_REVIEW', onlyR2: false, onlyAutoCrawlPending: true, onlyApiSources: false });
              }}
              title="Vùng chờ duyệt tự động (mới): văn bản kéo tự động từ GitHub Actions / VBPL nằm tại đây và CHƯA áp dụng trên tìm kiếm/AI cho đến khi Admin duyệt"
              className={`text-left rounded-xl border p-2.5 transition ${
                subTab === 'docs' && autoCrawlOnlyFilter
                  ? 'border-fuchsia-400 bg-fuchsia-500/20 ring-1 ring-fuchsia-400/40'
                  : 'border-slate-800 bg-slate-900/70 hover:border-fuchsia-500/60'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-fuchsia-300">🤖 Chờ duyệt tự động</div>
              <div className="text-lg font-extrabold text-fuchsia-200 mt-0.5">{(overview.stats.autoCrawlPending ?? 0).toLocaleString('vi-VN')}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('docs');
                setWorkflowFilter('IN_REVIEW');
                setR2OnlyFilter(false);
                setAutoCrawlOnlyFilter(false);
                setApiSourcesOnlyFilter(true);
                setSelectedDocIds([]);
                void loadOverview(token, { workflowStatus: 'IN_REVIEW', onlyR2: false, onlyAutoCrawlPending: false, onlyApiSources: true });
              }}
              title="Mục chờ duyệt riêng cho văn bản kéo từ APIBox & Dữ Liệu Pháp Luật (DLPL) — chưa áp dụng lên web/AI cho đến khi Admin duyệt"
              className={`text-left rounded-xl border p-2.5 transition ${
                subTab === 'docs' && apiSourcesOnlyFilter
                  ? 'border-teal-400 bg-teal-500/20 ring-1 ring-teal-400/40'
                  : 'border-slate-800 bg-slate-900/70 hover:border-teal-500/60'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-teal-300">🔌 Chờ duyệt APIBox / DLPL</div>
              <div className="text-lg font-extrabold text-teal-200 mt-0.5">{(overview.stats.apiSourcePending ?? 0).toLocaleString('vi-VN')}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('docs');
                setWorkflowFilter('ALL');
                setR2OnlyFilter(true);
                setAutoCrawlOnlyFilter(false);
                setSelectedDocIds([]);
                setApiSourcesOnlyFilter(false);
                void loadOverview(token, { workflowStatus: 'ALL', onlyR2: true, onlyAutoCrawlPending: false, onlyApiSources: false });
              }}
              className={`text-left rounded-xl border p-2.5 transition ${
                subTab === 'docs' && r2OnlyFilter
                  ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400/40'
                  : 'border-slate-800 bg-slate-900/70 hover:border-sky-500/60'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-sky-300">☁️ R2 chờ duyệt</div>
              <div className="text-lg font-extrabold text-sky-300 mt-0.5">{(overview.stats.r2Pending ?? 0).toLocaleString('vi-VN')}</div>
            </button>

            <button
              type="button"
              onClick={() => {
                setSubTab('docs');
                setWorkflowFilter('APPROVED');
                setR2OnlyFilter(false);
                setAutoCrawlOnlyFilter(false);
                setSelectedDocIds([]);
                setApiSourcesOnlyFilter(false);
                void loadOverview(token, { workflowStatus: 'APPROVED', onlyR2: false, onlyAutoCrawlPending: false, onlyApiSources: false });
              }}
              className={`text-left rounded-xl border p-2.5 transition ${
                subTab === 'docs' && workflowFilter === 'APPROVED' && !r2OnlyFilter
                  ? 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/40'
                  : 'border-slate-800 bg-slate-900/70 hover:border-emerald-500/60'
              }`}
            >
              <div className="text-[10px] font-bold uppercase text-emerald-300">Đã duyệt</div>
              <div className="text-lg font-extrabold text-emerald-300 mt-0.5">{overview.stats.approved.toLocaleString('vi-VN')}</div>
            </button>
          </div>
        )}

        {(() => {
          const pillars: Array<{
            id: string;
            label: string;
            tabs: Array<[string, string]>;
          }> = isStaff
            ? [
                {
                  id: 'repo',
                  label: '1. Kho Văn Bản',
                  tabs: [
                    ['docs', 'Văn bản và bản nháp'],
                    ['provisions', 'Nạp toàn văn & Điều–Khoản']
                  ]
                },
                {
                  id: 'clean',
                  label: '2. Kiểm tra kho',
                  tabs: [
                    ['data-audit', 'Kiểm tra kho và đánh giá AI'],

                  ]
                },
                {
                  id: 'ai',
                  label: '3. AI & Nội Dung',
                  tabs: [
                    ['ai-ops', 'AI Studio & Biểu đồ'],

                  ]
                }
              ]
            : [
                {
                  id: 'repo',
                  label: '1. Kho Văn Bản',
                  tabs: [
                    ['docs', 'Quản lý & Phê duyệt VB'],
                    ['provisions', 'Nạp toàn văn & Điều–Khoản'],
                    ['bulk', 'Nhập JSON']
                  ]
                },
                {
                  id: 'clean',
                  label: '2. Kiểm tra kho',
                  tabs: [
                    ['data-audit', 'Kiểm tra kho và đánh giá AI'],
                    ['clusters', 'Cụm văn bản']
                  ]
                },
                {
                  id: 'ai',
                  label: '3. AI & Nội Dung',
                  tabs: [
                    ['ai-ops', 'AI Studio & Biểu đồ'],
                    ['legal-rules', 'Luật mới & AI'],
                    ['news', 'Tin pháp luật'],
                    ['prohibited-names', 'Từ khóa cấm DN'],
                    ['draft-templates', 'Kho mẫu văn bản']
                  ]
                },
                {
                  id: 'system',
                  label: '4. Hệ Thống',
                  tabs: [
                    ['oracle-ops', 'Check uptime'],
                    ['system-logs', 'System Logs'],
                    ['traffic', 'Lưu lượng'],
                    ['users', 'Tài khoản'],
                    ['audit', `Audit (${overview?.stats.totalAudits ?? 0})`]
                  ]
                }
              ];

          const activePillar =
            pillars.find((p) => p.tabs.some(([k]) => k === subTab)) || pillars[0];

          return (
            <div className="px-3 pb-3 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {pillars.map((pillar) => {
                  const isActive = pillar.id === activePillar.id;
                  return (
                    <button
                      key={pillar.id}
                      type="button"
                      onClick={() => setSubTab(pillar.tabs[0][0] as any)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-slate-900/80 text-slate-300 border border-slate-800 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {pillar.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
                {activePillar.tabs.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSubTab(k as any)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                      subTab === k
                        ? 'bg-sky-500/20 text-sky-200 border border-sky-400/50'
                        : 'bg-slate-900/50 text-slate-400 border border-slate-800/80 hover:text-slate-200 hover:bg-slate-800/80'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}
        {refreshing && <div className="h-0.5 w-full bg-gradient-to-r from-blue-500 via-sky-400 to-emerald-400 animate-pulse" />}
      </div>

      {token && <AdminGlobalJobMonitor token={token} />}

      {loading && !overview && <LoadingSkeleton rows={3} />}
      {!loading && error && <ErrorView message={error} onRetry={() => loadOverview()} />}

      {/* TAB ĐIỀU PHỐI MÔ HÌNH AI & BIỂU ĐỒ TELEMETRY (ADMIN: ĐIỀU PHỐI • STAFF: CHỈ XEM) */}
      {subTab === 'ai-ops' && token && (
        <div className="space-y-4">
          <AdminQualityEvalPanel token={token} isAdmin={!isStaff} />
          <AdminAiStudioPanel token={token} isAdmin={!isStaff} />
          <AdminAiTelemetryPanel token={token} isAdmin={!isStaff} />
        </div>
      )}

      {/* TAB BÁO ĐIỆN TỬ PHÁP LUẬT (ADMIN + STAFF) */}
      {!isStaff && subTab === 'news' && token && (
        <AdminNewsPanel token={token} userRole={userRole} />
      )}

      {/* TAB LUẬT MỚI & THAM SỐ PHÁP LÝ ĐỘNG (ADMIN + STAFF) */}
      {!isStaff && subTab === 'legal-rules' && token && (
        <AdminLegalRulesPanel token={token} userRole={userRole} documents={overview?.documents || []} />
      )}

      {/* TAB TỪ KHÓA CẤM ĐẶT TÊN DOANH NGHIỆP (ADMIN ONLY -> ÁP DỤNG PHÂN HỆ R) */}
      {subTab === 'prohibited-names' && !isStaff && token && (
        <AdminCompanyNameKeywordsPanel token={token} />
      )}

      {/* TAB QUẢN TRỊ KHO MẪU VĂN BẢN SOẠN THẢO AI (ADMIN ONLY) */}
      {subTab === 'draft-templates' && !isStaff && token && (
        <AdminDraftTemplatesPanel token={token} />
      )}

      {/* TAB KIỂM TOÁN & SỬA LỖI KHO DỮ LIỆU LUẬT (ADMIN + STAFF) */}
      {subTab === 'data-audit' && token && (
        <AdminDataAuditPanel
          token={token}
          isAdmin={!isStaff}
          onOpenReingest={(docId) => {
            setIngestMode('EXISTING');
            setTargetDocId(docId);
            setImportMessage('Đã chuyển sang chế độ cập nhật toàn văn cho văn bản được chọn từ Kiểm toán kho.');
            setSubTab('provisions');
          }}
          onRepositoryChanged={() => {
            void loadOverview();
          }}
        />
      )}

      {/* TAB CỤM VĂN BẢN QUẢN LÝ & TỰ NỐI LUẬT (ADMIN + STAFF) */}
      {!isStaff && subTab === 'clusters' && token && (
        <AdminLegalClustersPanel
          token={token}
          isAdmin={!isStaff}
          documents={overview?.documents || []}
        />
      )}

      {/* TAB 1: QUẢN LÝ & PHÊ DUYỆT */}
      {!loading && overview && subTab === 'docs' && (
        <div className="space-y-4">
          <form onSubmit={handleCreateDoc} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 text-xs shadow-saas">
            <h3 className="font-extrabold uppercase text-navy-900">Thêm văn bản mới vào quy trình duyệt</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input value={docNumber} onChange={(e) => setDocNumber(e.target.value)} placeholder="Số hiệu (VD: 45/2019/QH14)" className="rounded-xl border border-slate-300 px-3 py-1.5" required />
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Tên văn bản..." className="rounded-xl border border-slate-300 px-3 py-1.5 sm:col-span-2" required />
              <select value={docType} onChange={(e) => setDocType(e.target.value as DocType)} className="rounded-xl border border-slate-300 px-3 py-1.5 bg-white">
                {(Object.entries(DOC_TYPE_LABELS) as Array<[DocType, string]>).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
              <input value={issuingBody} onChange={(e) => setIssuingBody(e.target.value)} placeholder="Cơ quan ban hành" className="rounded-xl border border-slate-300 px-3 py-1.5" required />
              <input value={field} onChange={(e) => setField(e.target.value)} placeholder="Lĩnh vực" className="rounded-xl border border-slate-300 px-3 py-1.5" required />
              <LucianDatePicker value={issueDate} onChange={setIssueDate} allowPast compact placeholder="Ngày ban hành" ariaLabel="Ngày ban hành" />
              <LucianDatePicker value={effectiveDate} onChange={setEffectiveDate} allowPast compact placeholder="Ngày hiệu lực" ariaLabel="Ngày hiệu lực" />
              <input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="URL nguồn chính thức" className="rounded-xl border border-slate-300 px-3 py-1.5" required />
            </div>
            {/* Vùng kéo thả / chọn tệp thủ công để nạp luôn toàn văn khi tạo văn bản mới */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setCreateDragActive(true);
              }}
              onDragLeave={() => setCreateDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setCreateDragActive(false);
                const dropped = e.dataTransfer.files?.[0] || null;
                processCreateManualFile(dropped);
              }}
              className={`rounded-xl border-2 border-dashed px-3.5 py-3 transition ${
                createDragActive
                  ? 'border-indigo-500 bg-indigo-50/70'
                  : createFileName
                  ? 'border-emerald-300 bg-emerald-50/50'
                  : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-bold text-slate-800">
                    {createFileBusy
                      ? 'Đang trích xuất nội dung tệp...'
                      : createFileName
                      ? `Tệp đính kèm: ${createFileName} (${createFileText.length.toLocaleString('vi-VN')} ký tự)`
                      : 'Kéo thả tệp văn bản vào đây hoặc chọn tệp thủ công (tùy chọn)'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Hỗ trợ .docx, .doc, .pdf, .txt, .md — tự động gợi ý số hiệu/loại văn bản và tách lưu toàn văn Chương–Điều–Khoản ngay khi bấm tạo.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-indigo-700 font-bold cursor-pointer hover:bg-indigo-50">
                    {createFileName ? 'Đổi tệp khác' : 'Chọn tệp từ máy'}
                    <input
                      type="file"
                      accept=".docx,.doc,.pdf,.txt,.md"
                      disabled={createFileBusy || creatingDoc}
                      onChange={(e) => {
                        processCreateManualFile(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                  {createFileName && (
                    <button
                      type="button"
                      onClick={() => {
                        setCreateFileName('');
                        setCreateFileText('');
                        setCreateDocNotice(null);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-bold hover:bg-rose-100"
                    >
                      Bỏ tệp
                    </button>
                  )}
                </div>
              </div>
            </div>

            {createDocNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900">
                {createDocNotice}
              </div>
            )}

            <button
              type="submit"
              disabled={creatingDoc || createFileBusy}
              className="px-4 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-bold disabled:opacity-50"
            >
              {creatingDoc
                ? 'Đang tạo & lưu toàn văn...'
                : createFileText.trim()
                ? '+ Tạo văn bản & Nạp toàn văn từ tệp'
                : '+ Tạo bản nháp (DRAFT)'}
            </button>
          </form>

          {/* Bảng kiểm tra sức khỏe dữ liệu & bộ lọc rà soát lỗi tự chủ */}
          {(() => {
            const totalDbCount = overview.stats.total;
            const emptyCount = overview.stats.emptyProvisions ?? overview.documents.filter((d) => (d.provisionCount ?? 0) === 0).length;
            const lowCount = overview.stats.lowProvisions ?? overview.documents.filter((d) => {
              const c = d.provisionCount ?? 0;
              return c > 0 && c < 5;
            }).length;
            const healthyCount = overview.stats.healthyProvisions ?? overview.documents.filter((d) => (d.provisionCount ?? 0) >= 5).length;
            const qNorm = docSearch.trim();
            const inReviewCount = overview.stats.inReview;
            const draftCount = overview.stats.draft;
            const approvedCount = overview.stats.approved;
            const rejectedCount = overview.stats.rejected;
            const scoredDocs = overview.documents
              .map((d) => {
                if (workflowFilter !== 'ALL' && d.workflowStatus !== workflowFilter) return null;
                const c = d.provisionCount ?? 0;
                if (healthFilter === 'EMPTY' && c !== 0) return null;
                if (healthFilter === 'LOW' && !(c > 0 && c < 5)) return null;
                if (healthFilter === 'HEALTHY' && c < 5) return null;
                if (
                  healthFilter === 'BACKBONE' &&
                  !['HIEN_PHAP', 'BO_LUAT', 'LUAT', 'PHAP_LENH'].includes(String(d.docType || ''))
                )
                  return null;
                if (!qNorm) return { d, score: 0 };
                const score = scoreLegalDocFilterMatch(d, qNorm);
                return score <= 0 ? null : { d, score };
              })
              .filter((x): x is { d: typeof overview.documents[number]; score: number } => x !== null);
            if (qNorm) {
              scoredDocs.sort((a, b) => b.score - a.score);
            }
            const filteredDocs = scoredDocs.map((x) => x.d);

            return (
              <div className="space-y-3">
                {!isStaff && embeddingStats && (
                  <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/60 p-3.5 shadow-saas flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-[220px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-indigo-950">
                          Chỉ mục Tìm kiếm Ngữ nghĩa (pgvector)
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-white text-indigo-800 text-[10px] font-bold">
                          {embeddingStats.totalEmbedded}/{embeddingStats.totalEligible} điều khoản ({embeddingStats.coveragePercent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full max-w-md rounded-full bg-indigo-200/70 overflow-hidden">
                        <div
                          className="h-full bg-[#2563EB] hover:bg-[#1D4ED8] transition-[width,background-color] duration-300"
                          style={{ width: `${embeddingStats.coveragePercent}%` }}
                        />
                      </div>
                      {embeddingNotice && (
                        <div className="text-[11px] font-semibold text-indigo-900">{embeddingNotice}</div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={embeddingSyncing}
                        onClick={() => handleSyncEmbeddings(200)}
                        className="px-3 py-2 rounded-xl border border-indigo-300 bg-white hover:bg-indigo-50 text-indigo-900 text-xs font-bold shadow-sm disabled:opacity-50"
                      >
                        {embeddingSyncing && !embeddingAutoRunning ? 'Đang tạo...' : 'Lập nhanh (+200 mục)'}
                      </button>
                      {embeddingAutoRunning ? (
                        <button
                          type="button"
                          onClick={handleStopAutoSyncEmbeddings}
                          className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-saas"
                        >
                          Dừng tự động
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={embeddingSyncing || embeddingStats.totalEmbedded >= embeddingStats.totalEligible}
                          onClick={handleAutoSyncEmbeddings}
                          className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] hover:opacity-95 text-white text-xs font-bold shadow-saas disabled:opacity-50"
                        >
                          Tự động lập hết (200/đợt)
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5 shadow-saas text-xs">
                  {/* HEADER + TRẠNG THÁI LỌC TOÀN KHO */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-extrabold uppercase text-navy-950 text-xs sm:text-sm">
                        Rà soát sức khỏe kho dữ liệu
                      </h3>
                      <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px]">
                        Hiển thị {Math.min(visibleDocLimit, filteredDocs.length)}/{filteredDocs.length} • Tổng kho {totalDbCount.toLocaleString('vi-VN')} VB
                      </span>
                      {refreshing && (
                        <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 text-[10px] font-bold animate-pulse">
                          Đang lọc toàn kho...
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(healthFilter !== 'ALL' || workflowFilter !== 'ALL' || r2OnlyFilter || docSearch.trim()) && (
                        <button
                          type="button"
                          onClick={() => {
                            setHealthFilter('ALL');
                            setWorkflowFilter('ALL');
                            setR2OnlyFilter(false);
                            setDocSearch('');
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { workflowStatus: 'ALL', healthFilter: 'ALL', onlyR2: false, q: '' });
                          }}
                          className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-bold"
                        >
                          ✕ Đặt lại bộ lọc
                        </button>
                      )}
                      {overview.r2Enabled && (
                        <button
                          type="button"
                          disabled={r2Auditing}
                          onClick={() => void handleAuditMissingR2(0)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shadow-sm disabled:opacity-50"
                        >
                          {r2Auditing ? 'Đang kiểm tra R2...' : 'Quét lỗi R2 (tìm VB thiếu file)'}
                        </button>
                      )}
                      {!isStaff && (
                        <button
                          type="button"
                          disabled={titleCleaning}
                          onClick={handleCleanCorruptedTitles}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shadow-sm disabled:opacity-50"
                        >
                          {titleCleaning ? 'Đang quét & sửa...' : 'Dọn tiêu đề lỗi cào'}
                        </button>
                      )}
                    </div>
                  </div>

                  {r2AuditResult && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-rose-900">
                          Kết quả quét kho Cloudflare R2: đã kiểm tra {r2AuditResult.checked.toLocaleString('vi-VN')} / {r2AuditResult.totalCandidates.toLocaleString('vi-VN')} VB • Phát hiện <span className="underline">{r2AuditResult.missingCount}</span> văn bản thiếu tệp / rỗng trên R2
                        </div>
                        <div className="flex items-center gap-1.5">
                          {r2AuditResult.nextOffset < r2AuditResult.totalCandidates && (
                            <button
                              type="button"
                              disabled={r2Auditing}
                              onClick={() => void handleAuditMissingR2(r2AuditResult.nextOffset)}
                              className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-bold text-[11px] disabled:opacity-50"
                            >
                              {r2Auditing ? 'Đang quét tiếp...' : 'Quét tiếp 250 VB'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setR2AuditResult(null)}
                            className="px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-800 font-bold text-[11px] hover:bg-rose-100"
                          >
                            Đóng
                          </button>
                        </div>
                      </div>
                      {r2AuditResult.missing.length === 0 ? (
                        <div className="text-emerald-800 font-semibold">
                          Toàn bộ {r2AuditResult.checked} văn bản vừa kiểm tra đều có tệp hợp lệ trên Cloudflare R2.
                        </div>
                      ) : (
                        <div className="max-h-56 overflow-y-auto divide-y divide-rose-200/70 rounded-lg border border-rose-200 bg-white">
                          {r2AuditResult.missing.map((item) => (
                            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
                              <div className="min-w-0 flex-1">
                                <span className="font-extrabold text-navy-950">{item.docNumber}</span>
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 font-bold text-[10px]">
                                  HTTP {item.httpStatus || 'ERR'}
                                </span>
                                <span className="ml-1.5 text-slate-600 text-[11px] truncate block sm:inline">
                                  {item.title}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const matched = overview.documents.find((d) => d.id === item.id);
                                  void openRepairWorkspace(
                                    matched || ({
                                      id: item.id,
                                      docNumber: item.docNumber,
                                      title: item.title,
                                      docType: item.docType as DocType,
                                      provisionCount: 0
                                    } as CmsDocumentRecord)
                                  );
                                }}
                                className="shrink-0 px-2.5 py-1 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-bold text-[11px]"
                              >
                                Nạp / kéo lại ngay
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* BỘ LỌC 2 NHÓM ĐỒNG BỘ SERVER-SIDE (KHÔNG BAO GIỜ LỆCH SỐ ĐẾM) */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-2.5 space-y-1.5">
                      <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                        1. Chất lượng &amp; Cấu trúc toàn văn
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            setHealthFilter('ALL');
                            setR2OnlyFilter(false);
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { healthFilter: 'ALL', onlyR2: false });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${healthFilter === 'ALL' && !r2OnlyFilter ? 'bg-navy-900 text-white border-navy-900 shadow-sm' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'}`}
                        >
                          Tất cả ({totalDbCount.toLocaleString('vi-VN')})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHealthFilter('EMPTY');
                            setR2OnlyFilter(false);
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { healthFilter: 'EMPTY', onlyR2: false });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${
                            overview.r2Enabled
                              ? healthFilter === 'EMPTY'
                                ? 'bg-sky-700 text-white border-sky-700 shadow-sm'
                                : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                              : healthFilter === 'EMPTY'
                                ? 'bg-rose-700 text-white border-rose-700 shadow-sm'
                                : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
                          }`}
                        >
                          {overview.r2Enabled ? `☁️ Toàn văn R2 (${emptyCount.toLocaleString('vi-VN')})` : `Thiếu toàn văn (${emptyCount})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHealthFilter('LOW');
                            setR2OnlyFilter(false);
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { healthFilter: 'LOW', onlyR2: false });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${healthFilter === 'LOW' ? 'bg-amber-600 text-white border-amber-600 shadow-sm' : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'}`}
                        >
                          Cần rà soát (&lt;5 mục: {lowCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHealthFilter('HEALTHY');
                            setR2OnlyFilter(false);
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { healthFilter: 'HEALTHY', onlyR2: false });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${healthFilter === 'HEALTHY' ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm' : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100'}`}
                        >
                          Đầy đủ ({healthyCount.toLocaleString('vi-VN')})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHealthFilter('BACKBONE');
                            setR2OnlyFilter(false);
                            setVisibleDocLimit(60);
                            setSelectedDocIds([]);
                            void loadOverview(token, { healthFilter: 'BACKBONE', onlyR2: false });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${
                            healthFilter === 'BACKBONE'
                              ? 'bg-indigo-700 text-white border-indigo-700 shadow-sm'
                              : 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                          }`}
                        >
                          🏛️ Văn bản xương sống ({(overview.stats.backboneDocs ?? 0).toLocaleString('vi-VN')})
                        </button>
                      </div>
                      {healthFilter === 'BACKBONE' && (
                        <div className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50/80 px-2.5 py-1.5 text-[11px] text-indigo-950 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <strong>Danh mục xương sống (Hiến pháp • Bộ luật • Luật • Pháp lệnh):</strong> Đã chuẩn hóa đầy đủ &amp; duyệt{' '}
                            <strong>{(overview.stats.backboneReady ?? 0).toLocaleString('vi-VN')}</strong> /{' '}
                            <strong>{(overview.stats.backboneDocs ?? 0).toLocaleString('vi-VN')}</strong> văn bản. Ưu tiên nạp bản <code>.docx</code> gốc tại đây để đạt độ sạch 100%.
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-2.5 space-y-1.5">
                      <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500">
                        2. Trạng thái phê duyệt
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            setWorkflowFilter('ALL');
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { workflowStatus: 'ALL' });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${workflowFilter === 'ALL' ? 'bg-navy-900 text-white border-navy-900 shadow-sm' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'}`}
                        >
                          Tất cả ({totalDbCount.toLocaleString('vi-VN')})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setWorkflowFilter('IN_REVIEW');
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { workflowStatus: 'IN_REVIEW' });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${workflowFilter === 'IN_REVIEW' ? 'bg-amber-600 text-white border-amber-600 shadow-sm' : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'}`}
                        >
                          Chờ duyệt ({inReviewCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setWorkflowFilter('DRAFT');
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { workflowStatus: 'DRAFT' });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${workflowFilter === 'DRAFT' ? 'bg-slate-700 text-white border-slate-700 shadow-sm' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'}`}
                        >
                          Bản nháp ({draftCount.toLocaleString('vi-VN')})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setWorkflowFilter('APPROVED');
                            setVisibleDocLimit(30);
                            setSelectedDocIds([]);
                            void loadOverview(token, { workflowStatus: 'APPROVED' });
                          }}
                          className={`px-2.5 py-1 rounded-lg border transition ${workflowFilter === 'APPROVED' ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm' : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'}`}
                        >
                          Đã duyệt ({approvedCount})
                        </button>
                        {rejectedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setWorkflowFilter('REJECTED');
                              setHealthFilter('ALL');
                              setR2OnlyFilter(false);
                              setVisibleDocLimit(30);
                              setSelectedDocIds([]);
                              void loadOverview(token, { workflowStatus: 'REJECTED', healthFilter: 'ALL', onlyR2: false });
                            }}
                            className={`px-2.5 py-1 rounded-lg border transition ${workflowFilter === 'REJECTED' ? 'bg-rose-700 text-white border-rose-700 shadow-sm' : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'}`}
                          >
                            Trả về ({rejectedCount})
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {titleCleanResult && (
                    <div
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        titleCleanResult.fixedCount > 0
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="font-bold">
                        {titleCleanResult.fixedCount > 0
                          ? `Đã quét ${titleCleanResult.scanned} văn bản — tự động khôi phục ${titleCleanResult.fixedCount} tiêu đề bị lỗi cào:`
                          : `Đã quét toàn bộ ${titleCleanResult.scanned} văn bản — không phát hiện tiêu đề lỗi cào nào.`}
                      </div>
                      {titleCleanResult.fixedItems.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-[11px] list-disc pl-4">
                          {titleCleanResult.fixedItems.map((it) => (
                            <li key={it.docNumber}>
                              <strong>{it.docNumber}</strong>: {it.newTitle}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Thanh Duyệt hàng loạt mục Chờ duyệt */}
                  {!isStaff && (
                    <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 p-3 space-y-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-indigo-950 dark:text-indigo-100">
                            Duyệt & Chuẩn hóa 30 Bộ luật / Luật nền tảng (vN3.5.1)
                          </div>
                          <div className="text-[11px] text-indigo-800/80 dark:text-indigo-200/80">
                            Kiểm tra trạng thái duyệt, hiệu lực và tự động duyệt công bố các Bộ luật/Luật cốt lõi (BLDS, BLLĐ, Luật DN, Luật Đất đai, Luật Thuế...) để AI trả lời đạt độ tin cậy cao nhất.
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={coreStatutesLoading || coreStatutesSyncing}
                            onClick={async () => {
                              setCoreStatutesLoading(true);
                              setCoreStatutesError(null);
                              try {
                                const rep = await fetchAdminCoreStatutesAudit(token);
                                setCoreStatutesReport(rep);
                              } catch (err: any) {
                                setCoreStatutesError(err?.message || 'Không thể kiểm tra danh mục 30 Luật nền tảng.');
                              } finally {
                                setCoreStatutesLoading(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-indigo-900 dark:text-indigo-100 font-bold hover:bg-indigo-50 disabled:opacity-50"
                          >
                            {coreStatutesLoading ? 'Đang kiểm tra...' : 'Kiểm tra 30 Luật nền tảng'}
                          </button>
                          <button
                            type="button"
                            disabled={coreStatutesSyncing || coreStatutesLoading}
                            onClick={async () => {
                              if (
                                !(await requestLucianDeleteConfirm({
                                  title: 'Duyệt & chuẩn hóa 30 Luật nền tảng?',
                                  description:
                                    'Hệ thống sẽ tự động duyệt công bố (APPROVED) và chuẩn hóa hiệu lực (CON_HIEU_LUC) cho các Bộ luật/Luật nền tảng đã có đủ điều khoản (≥5 mục) trong CSDL, đồng thời ghi nhận audit log.',
                                  confirmLabel: 'Duyệt & Chuẩn hóa ngay'
                                }))
                              ) {
                                return;
                              }
                              setCoreStatutesSyncing(true);
                              setCoreStatutesError(null);
                              try {
                                const rep = await syncAdminCoreStatutes(token);
                                setCoreStatutesReport(rep);
                                setBulkApproveNotice(
                                  `Đã duyệt & chuẩn hóa ${rep.updated} văn bản nền tảng (Tổng đạt chuẩn: ${rep.ready}/${rep.totalCatalog}).`
                                );
                                await loadOverview();
                              } catch (err: any) {
                                setCoreStatutesError(err?.message || 'Lỗi khi duyệt danh mục 30 Luật nền tảng.');
                              } finally {
                                setCoreStatutesSyncing(false);
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold shadow-sm disabled:opacity-50"
                          >
                            {coreStatutesSyncing ? 'Đang duyệt...' : '✓ Duyệt & Chuẩn hóa ngay'}
                          </button>
                        </div>
                      </div>

                      {coreStatutesError && (
                        <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-rose-800 font-medium">
                          {coreStatutesError}
                        </div>
                      )}

                      {coreStatutesReport && (
                        <div className="space-y-2 pt-1 border-t border-indigo-200/70 dark:border-indigo-800/50">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              Đạt chuẩn: {coreStatutesReport.ready}/{coreStatutesReport.totalCatalog}
                            </span>
                            {coreStatutesReport.updated > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                                Vừa duyệt: {coreStatutesReport.updated}
                              </span>
                            )}
                            {coreStatutesReport.needsFix > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                                Cần duyệt/sửa: {coreStatutesReport.needsFix}
                              </span>
                            )}
                            {coreStatutesReport.notInDb > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                                Chưa có trong kho: {coreStatutesReport.notInDb}
                              </span>
                            )}
                            {coreStatutesReport.missingProvisions > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                                Thiếu điều khoản (&lt;5): {coreStatutesReport.missingProvisions}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setCoreStatutesReport(null)}
                              className="ml-auto text-slate-500 hover:text-slate-800 underline"
                            >
                              Thu gọn
                            </button>
                          </div>
                          <div className="max-h-56 overflow-y-auto rounded-lg border border-indigo-200/70 dark:border-indigo-800/50 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                            {coreStatutesReport.items.map((item) => {
                              const badgeCls =
                                item.status === 'READY' || item.applied
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : item.status === 'NEEDS_APPROVAL' || item.status === 'NEEDS_VALIDITY_FIX'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : item.status === 'NOT_IN_DB'
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200';
                              const badgeLabel = item.applied
                                ? 'Đã duyệt'
                                : item.status === 'READY'
                                  ? 'Đạt chuẩn'
                                  : item.status === 'NEEDS_APPROVAL'
                                    ? 'Chờ duyệt'
                                    : item.status === 'NEEDS_VALIDITY_FIX'
                                      ? 'Cần chuẩn hóa'
                                      : item.status === 'NOT_IN_DB'
                                        ? 'Chưa có'
                                        : 'Thiếu điều khoản';
                              return (
                                <div key={item.key} className="px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mr-1.5">
                                      {item.docNumber}
                                    </span>
                                    <span className="text-slate-700 dark:text-slate-300">{item.title}</span>
                                    {item.reasons.length > 0 && (
                                      <div className="text-[10px] text-amber-800 dark:text-amber-300">
                                        {item.reasons.join(' · ')}
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span className="text-[10px] text-slate-500">{item.provisionCount} mục</span>
                                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${badgeCls}`}>
                                      {badgeLabel}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {!isStaff && (inReviewCount > 0 || (overview.stats.r2Pending ?? 0) > 0 || selectedDocIds.length > 0) && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 flex flex-wrap items-center justify-between gap-2.5 text-[11px]">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 font-bold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={
                              filteredDocs.length > 0 &&
                              filteredDocs.every((d) => selectedDocIds.includes(d.id))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedDocIds(filteredDocs.map((d) => d.id));
                              } else {
                                setSelectedDocIds([]);
                              }
                            }}
                          />
                          Chọn tất cả đang hiển thị ({filteredDocs.length})
                        </label>
                        <label className="flex items-center gap-1.5 font-semibold text-amber-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bulkApproveOnlyWithProvisions}
                            onChange={(e) => setBulkApproveOnlyWithProvisions(e.target.checked)}
                          />
                          Chỉ duyệt VB đã có Điều–Khoản (≥1 mục)
                        </label>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {selectedDocIds.length > 0 && (
                          <button
                            type="button"
                            disabled={bulkApproving}
                            onClick={async () => {
                              if (!(await requestLucianDeleteConfirm({ title: "Duyệt công bố hàng loạt?", description: `Duyệt công bố ${selectedDocIds.length} văn bản đã chọn?`, confirmLabel: "Duyệt công bố" }))) return;
                              setBulkApproving(true);
                              setBulkApproveNotice(null);
                              try {
                                const res = await bulkTransitionAdminWorkflow(token, {
                                  ids: selectedDocIds,
                                  targetStatus: 'APPROVED',
                                  onlyWithProvisions: bulkApproveOnlyWithProvisions,
                                  reviewNote: 'Duyệt hàng loạt các văn bản đã chọn'
                                });
                                setBulkApproveNotice(`Đã duyệt công bố thành công ${res.updatedCount} văn bản đã chọn.`);
                                setSelectedDocIds([]);
                                await loadOverview();
                              } catch (err: any) {
                                setBulkApproveNotice(`Lỗi duyệt hàng loạt: ${err?.message || 'Không xác định'}`);
                              } finally {
                                setBulkApproving(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-navy-900 hover:bg-navy-800 text-white font-bold disabled:opacity-50"
                          >
                            {bulkApproving ? 'Đang duyệt...' : `✓ Duyệt các VB đã chọn (${selectedDocIds.length})`}
                          </button>
                        )}
                        {(overview.stats.r2Pending ?? 0) > 0 && (
                          <button
                            type="button"
                            disabled={bulkApproving}
                            onClick={async () => {
                              const r2Count = overview.stats.r2Pending ?? 0;
                              if (!(await requestLucianDeleteConfirm({ title: "Duyệt toàn bộ văn bản R2?", description: `Xác nhận duyệt công bố hàng loạt TẤT CẢ ${r2Count} văn bản lưu trên kho đối tượng đang ở trạng thái Bản nháp / Chờ duyệt?`, confirmLabel: "Duyệt tất cả" }))) return;
                              setBulkApproving(true);
                              setBulkApproveNotice(null);
                              try {
                                const res = await bulkTransitionAdminWorkflow(token, {
                                  onlyR2: true,
                                  targetStatus: 'APPROVED',
                                  reviewNote: 'Duyệt công bố hàng loạt toàn bộ văn bản lưu trên kho Cloudflare R2'
                                });
                                setBulkApproveNotice(
                                  `Đã duyệt công bố hàng loạt thành công ${res.updatedCount} văn bản kho R2.`
                                );
                                setSelectedDocIds([]);
                                await loadOverview();
                              } catch (err: any) {
                                setBulkApproveNotice(`Lỗi duyệt hàng loạt R2: ${err?.message || 'Không xác định'}`);
                              } finally {
                                setBulkApproving(false);
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold shadow-sm disabled:opacity-50"
                          >
                            {bulkApproving
                              ? 'Đang duyệt R2...'
                              : `☁️ Duyệt hàng loạt toàn bộ VB R2 (${overview.stats.r2Pending ?? 0})`}
                          </button>
                        )}
                        {!isStaff && (overview.stats.apiSourcePending ?? 0) > 0 && (
                          <button
                            type="button"
                            disabled={bulkApproving}
                            onClick={async () => {
                              const apiCount = overview.stats.apiSourcePending ?? 0;
                              if (!(await requestLucianDeleteConfirm({ title: "Duyệt hàng loạt APIBox & DLPL?", description: `Xác nhận duyệt hàng loạt TẤT CẢ ${apiCount} văn bản đang chờ duyệt từ 2 nguồn APIBox & DLPL?`, confirmLabel: "Duyệt tất cả" }))) return;
                              setBulkApproving(true);
                              setBulkApproveNotice(null);
                              try {
                                const res = await bulkTransitionAdminWorkflow(token, {
                                  onlyApiSources: true,
                                  targetStatus: 'APPROVED',
                                  reviewNote: 'Duyệt hàng loạt toàn bộ văn bản kéo từ APIBox & DLPL'
                                });
                                setBulkApproveNotice(
                                  `Đã duyệt hàng loạt thành công ${res.updatedCount} văn bản từ 2 nguồn APIBox & DLPL.`
                                );
                                setSelectedDocIds([]);
                                await loadOverview();
                              } catch (err: any) {
                                setBulkApproveNotice(`Lỗi duyệt hàng loạt APIBox/DLPL: ${err?.message || 'Không xác định'}`);
                              } finally {
                                setBulkApproving(false);
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold shadow-sm disabled:opacity-50"
                          >
                            {bulkApproving
                              ? 'Đang duyệt APIBox/DLPL...'
                              : `✅ Duyệt hàng loạt APIBox & DLPL (${overview.stats.apiSourcePending ?? 0})`}
                          </button>
                        )}
                        {inReviewCount > 0 && (
                          <button
                            type="button"
                            disabled={bulkApproving}
                            onClick={async () => {
                              const scopeText = bulkApproveOnlyWithProvisions
                                ? 'tất cả văn bản Chờ duyệt ĐÃ CÓ Điều–Khoản (≥1 mục)'
                                : `TẤT CẢ ${inReviewCount} văn bản đang ở mục Chờ duyệt`;
                              if (!(await requestLucianDeleteConfirm({ title: "Duyệt công bố hàng loạt?", description: `Xác nhận duyệt công bố hàng loạt ${scopeText}?`, confirmLabel: "Duyệt công bố" }))) return;
                              setBulkApproving(true);
                              setBulkApproveNotice(null);
                              try {
                                const res = await bulkTransitionAdminWorkflow(token, {
                                  fromStatus: 'IN_REVIEW',
                                  targetStatus: 'APPROVED',
                                  onlyWithProvisions: bulkApproveOnlyWithProvisions,
                                  reviewNote: 'Duyệt hàng loạt toàn bộ mục Chờ duyệt'
                                });
                                setBulkApproveNotice(
                                  `Đã duyệt công bố hàng loạt thành công ${res.updatedCount} văn bản từ mục Chờ duyệt.`
                                );
                                setSelectedDocIds([]);
                                await loadOverview();
                              } catch (err: any) {
                                setBulkApproveNotice(`Lỗi duyệt hàng loạt: ${err?.message || 'Không xác định'}`);
                              } finally {
                                setBulkApproving(false);
                              }
                            }}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold shadow-sm disabled:opacity-50"
                          >
                            {bulkApproving
                              ? 'Đang duyệt hàng loạt...'
                              : `✓ Duyệt hàng loạt tất cả Chờ duyệt (${inReviewCount})`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {bulkApproveNotice && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                      {bulkApproveNotice}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <input
                      value={docSearch}
                      onChange={(e) => {
                        setDocSearch(e.target.value);
                        setVisibleDocLimit(30);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void loadOverview(token, { workflowStatus: workflowFilter, q: docSearch });
                        }
                      }}
                      placeholder="Tìm theo số hiệu, tên văn bản hoặc lĩnh vực (Enter để tìm toàn kho)..."
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setVisibleDocLimit(30);
                        void loadOverview(token, { workflowStatus: workflowFilter, q: docSearch });
                      }}
                      className="px-3 py-1.5 rounded-xl bg-navy-900 hover:bg-navy-800 text-white text-xs font-bold shrink-0"
                    >
                      Tìm toàn kho
                    </button>
                  </div>
                </div>

                {editingDoc && (
                  <form onSubmit={handleSaveMetadata} className="rounded-lg border-2 border-navy-800 bg-navy-50/40 p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <h4 className="font-extrabold text-navy-950 uppercase">
                        Chỉnh sửa hồ sơ: {editingDoc.docNumber}
                      </h4>
                      <button type="button" onClick={() => setEditingDoc(null)} className="text-slate-600 font-bold hover:text-slate-900">
                        Đóng ✕
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} placeholder="Tên văn bản" className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 sm:col-span-2" required />
                      <input value={editIssuingBody} onChange={(e) => setEditIssuingBody(e.target.value)} placeholder="Cơ quan ban hành" className="rounded-xl border border-slate-300 bg-white px-3 py-1.5" />
                      <input value={editField} onChange={(e) => setEditField(e.target.value)} placeholder="Lĩnh vực" className="rounded-xl border border-slate-300 bg-white px-3 py-1.5" required />
                      <select value={editValidityStatus} onChange={(e) => setEditValidityStatus(e.target.value as ValidityStatus)} className="rounded-xl border border-slate-300 bg-white px-3 py-1.5">
                        {(Object.entries(VALIDITY_STATUS_LABELS) as Array<[ValidityStatus, string]>).map(([k, lbl]) => (
                          <option key={k} value={k}>{lbl}</option>
                        ))}
                      </select>
                      <LucianDatePicker value={editEffectiveDate} onChange={setEditEffectiveDate} allowPast compact placeholder="Ngày hiệu lực" ariaLabel="Ngày có hiệu lực" />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditingDoc(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold">
                        Hủy
                      </button>
                      <button type="submit" disabled={savingMeta} className="px-4 py-1.5 rounded-lg bg-navy-900 text-white font-bold disabled:opacity-50">
                        {savingMeta ? 'Đang lưu...' : 'Lưu hồ sơ'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-2.5 lg:max-h-[68vh] lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
                  {filteredDocs.slice(0, visibleDocLimit).map((doc) => {
                    const pCount = doc.provisionCount ?? 0;
                    const healthBadge =
                      pCount >= 5
                        ? { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', text: `✓ ${pCount} mục` }
                        : pCount > 0
                          ? { cls: 'bg-amber-50 text-amber-900 border-amber-200', text: `⚠ ${pCount} mục (Cần rà soát)` }
                          : overview.r2Enabled
                            ? { cls: 'bg-sky-50 text-sky-800 border-sky-200', text: '☁️ Toàn văn R2' }
                            : { cls: 'bg-rose-50 text-rose-800 border-rose-200', text: '⚠ 0 mục (Thiếu toàn văn)' };
                    return (
                      <article key={doc.id} className="rounded-lg border border-slate-200 bg-white p-4 space-y-2 text-xs shadow-saas">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="checkbox"
                              checked={selectedDocIds.includes(doc.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedDocIds((prev) => (prev.includes(doc.id) ? prev : [...prev, doc.id]));
                                } else {
                                  setSelectedDocIds((prev) => prev.filter((x) => x !== doc.id));
                                }
                              }}
                              aria-label={`Chọn ${doc.docNumber}`}
                              className="h-3.5 w-3.5 rounded border-slate-300 accent-navy-900 cursor-pointer"
                            />
                            <span className="font-extrabold text-navy-950">{doc.docNumber}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">v{doc.version}</span>
                            <span className={`px-2 py-0.5 rounded-lg font-bold text-[10px] ${WORKFLOW_BADGE[doc.workflowStatus]}`}>
                              {CMS_WORKFLOW_LABELS[doc.workflowStatus]}
                            </span>
                            <span className={`px-2 py-0.5 rounded-lg border font-bold text-[10px] ${healthBadge.cls}`}>
                              {healthBadge.text}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); openWordPreviewModal(doc); }}
                              className="px-2.5 py-1 rounded-lg border border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-600 hover:text-white text-[11px] font-bold transition"
                              title="Xem trước toàn văn dạng trang in Word A4 để đánh giá trước khi duyệt"
                            >
                              📄 Xem trước Word
                            </button>
                            {canWriteDraft(doc) && (<button
                              type="button"
                              onClick={() => openRepairWorkspace(doc)}
                              className="px-2.5 py-1 rounded-lg bg-navy-900 text-white hover:bg-navy-800 text-[11px] font-bold"
                            >
                              {pCount > 0 ? 'Sửa / Thay tệp' : 'Nạp tệp / Kéo văn bản'}
                            </button>)}
                            {!isStaff && (<button
                              type="button"
                              onClick={() => startEditMetadata(doc)}
                              className="px-2.5 py-1 rounded-lg border border-navy-200 bg-navy-50 text-navy-900 hover:bg-navy-100 text-[11px] font-semibold"
                            >
                              Sửa hồ sơ
                            </button>)}
                            {!isStaff && (['APPROVED', 'REJECTED'] as CmsWorkflowStatus[]).map((st) => (
                              <button
                                key={st}
                                type="button"
                                disabled={doc.workflowStatus === st}
                                onClick={async () => {
                                  await transitionAdminWorkflow(token, doc.id, st, `Cập nhật sang ${CMS_WORKFLOW_LABELS[st]}`);
                                  await loadOverview();
                                }}
                                className="px-2 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-navy-900 hover:text-white disabled:opacity-40 text-[11px] font-semibold"
                              >
                                → {CMS_WORKFLOW_LABELS[st]}
                              </button>
                            ))}
                            {!isStaff && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const confirmed = await requestLucianDeleteConfirm({
      title: `Xóa văn bản ${doc.docNumber}?`,
      description: 'Văn bản và toàn bộ điều khoản liên quan sẽ bị xóa vĩnh viễn khỏi kho dữ liệu.',
      confirmLabel: 'Xóa vĩnh viễn',
    });
    if (!confirmed) return;
                                  try {
                                    await deleteAdminDocument(token, doc.id);
                                    await loadOverview();
                                  } catch (err: any) {
                                    setError(err?.message || 'Không thể xóa văn bản.');
                                  }
                                }}
                                className="px-2 py-1 rounded-lg border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-700 hover:text-white text-[11px] font-semibold"
                              >
                                Xóa
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="font-bold text-slate-800">{doc.title}</p>
                        <p className="text-slate-600">
                          {doc.issuingBody} • {doc.field} • Hiệu lực: {doc.effectiveDate} •{' '}
                          <a href={doc.sourceUrl} target="_blank" rel="noreferrer" className="text-navy-800 font-semibold hover:underline">
                            Nguồn ↗
                          </a>
                        </p>
                      </article>
                    );
                  })}
                  {filteredDocs.length > visibleDocLimit && (
                    <div className="flex items-center justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => setVisibleDocLimit((prev) => prev + 30)}
                        className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-navy-900 shadow-sm"
                      >
                        Xem thêm +30 văn bản ({Math.min(visibleDocLimit, filteredDocs.length)}/{filteredDocs.length})
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* TAB 2: NẠP TOÀN VĂN & TỰ TÁCH CHƯƠNG-MỤC-ĐIỀU-KHOẢN-ĐIỂM */}
      {!loading && overview && subTab === 'provisions' && (
        <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4 text-xs shadow-saas">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold uppercase text-navy-950">
                Nạp toàn văn luật & Tự tách cây Chương – Mục – Điều – Khoản – Điểm
              </h3>
              <p className="text-slate-500 mt-0.5">
                Dán văn bản hoặc tải trực tiếp tệp <code>.docx</code>, <code>.doc</code>, <code>.pdf</code> (hỗ trợ cả PDF scan qua OCR Gemini), <code>.txt</code> / <code>.md</code> để tự tách cấu trúc lưu vào Supabase.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                applyRawLegalText(SAMPLE_FULLTEXT);
                setPreviewData(null);
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-300 font-semibold hover:bg-slate-50"
            >
              Nạp mẫu thử nghiệm
            </button>
          </div>

          {/* KÉO TỰ ĐỘNG 4 TAB TỪ VBPL.VN & QUÉT HÀNG LOẠT (THU GỌN MẶC ĐỊNH) */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 overflow-hidden">
                          <div className="px-4 py-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-indigo-950 uppercase text-xs">
                      🔌 Kéo dữ liệu từ APIBox &amp; DLPL (về mục chờ duyệt riêng)
                    </div>
                    <p className="text-[11px] text-indigo-900/80 mt-0.5">
                      Luôn <strong>tự động check luật trùng trong kho trước khi kéo chi tiết</strong> (trùng bỏ qua ngay, không ghi đè dữ liệu đang có, 0 tốn token/quota). Văn bản mới chỉ vào mục <strong>🔌 Chờ duyệt APIBox / DLPL</strong> và chưa áp dụng cho tới khi Admin duyệt.
                    </p>
                  </div>
                  {!isStaff && (overview.stats.apiSourcePending ?? 0) > 0 && (
                    <button
                      type="button"
                      disabled={bulkApproving}
                      onClick={async () => {
                        const apiCount = overview.stats.apiSourcePending ?? 0;
                        if (!(await requestLucianDeleteConfirm({ title: "Duyệt toàn bộ APIBox & DLPL?", description: `Duyệt hàng loạt toàn bộ ${apiCount} văn bản đang chờ duyệt từ APIBox & DLPL?`, confirmLabel: "Duyệt tất cả" }))) return;
                        setBulkApproving(true);
                        setBulkApproveNotice(null);
                        try {
                          const res = await bulkTransitionAdminWorkflow(token, {
                            onlyApiSources: true,
                            targetStatus: 'APPROVED',
                            reviewNote: 'Duyệt hàng loạt toàn bộ văn bản kéo từ APIBox & DLPL'
                          });
                          setBulkApproveNotice(`Đã duyệt hàng loạt thành công ${res.updatedCount} văn bản từ APIBox & DLPL.`);
                          await loadOverview();
                        } catch (err: any) {
                          setBulkApproveNotice(`Lỗi duyệt hàng loạt APIBox/DLPL: ${err?.message || 'Không xác định'}`);
                        } finally {
                          setBulkApproving(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-sm disabled:opacity-50"
                    >
                      {bulkApproving ? 'Đang duyệt...' : `✅ Duyệt hàng loạt APIBox & DLPL (${overview.stats.apiSourcePending ?? 0})`}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={vbplAutoTargetCount}
                    onChange={(e) => setVbplAutoTargetCount(Number(e.target.value))}
                    className="rounded-xl border border-indigo-300 bg-white px-2.5 py-2 text-xs font-semibold text-indigo-950"
                  >
                    <option value={5}>Tối đa 5 VB / lượt</option>
                    <option value={10}>Tối đa 10 VB / lượt</option>
                    <option value={20}>Tối đa 20 VB / lượt</option>
                  </select>

                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-950">
                    <span>Từ trang:</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={vbplAutoStartPage}
                      onChange={(e) => setVbplAutoStartPage(Math.max(1, Number(e.target.value) || 1))}
                      className="w-14 text-center border border-slate-200 rounded px-1 py-0.5 text-xs font-bold"
                    />
                  </label>

                  <button
                    type="button"
                    disabled={vbplAutoCrawlBusy}
                    onClick={async () => {
                      setVbplAutoCrawlBusy(true);
                      setVbplAutoCrawlError(null);
                      setVbplAutoCrawlResult(null);
                      try {
                        const res = await runVbplAutoCrawlAdmin(token, {
                          sourceMode: 'APIBOX',
                          targetNewCount: vbplAutoTargetCount,
                          startPage: vbplAutoStartPage,
                          maxPages: 4,
                          autoApprove: false,
                          checkDuplicatesOnly: true
                        });
                        setVbplAutoCrawlResult(res);
                      } catch (err: any) {
                        setVbplAutoCrawlError(err?.message || 'Không thể kiểm tra trùng từ APIBox.');
                      } finally {
                        setVbplAutoCrawlBusy(false);
                      }
                    }}
                    className="px-3 py-2 rounded-xl border border-amber-400 bg-amber-50 text-amber-950 font-bold text-xs hover:bg-amber-100 disabled:opacity-40"
                  >
                    {vbplAutoCrawlBusy ? 'Đang kiểm tra...' : '🔍 Check trùng APIBox'}
                  </button>

                  <button
                    type="button"
                    disabled={vbplAutoCrawlBusy}
                    onClick={async () => {
                      setVbplAutoCrawlBusy(true);
                      setVbplAutoCrawlError(null);
                      setVbplAutoCrawlResult(null);
                      try {
                        const res = await runVbplAutoCrawlAdmin(token, {
                          sourceMode: 'DLPL',
                          targetNewCount: vbplAutoTargetCount,
                          startPage: vbplAutoStartPage,
                          maxPages: 4,
                          autoApprove: false,
                          checkDuplicatesOnly: true
                        });
                        setVbplAutoCrawlResult(res);
                      } catch (err: any) {
                        setVbplAutoCrawlError(err?.message || 'Không thể kiểm tra trùng từ DLPL.');
                      } finally {
                        setVbplAutoCrawlBusy(false);
                      }
                    }}
                    className="px-3 py-2 rounded-xl border border-amber-400 bg-amber-50 text-amber-950 font-bold text-xs hover:bg-amber-100 disabled:opacity-40"
                  >
                    {vbplAutoCrawlBusy ? 'Đang kiểm tra...' : '🔍 Check trùng DLPL'}
                  </button>

                  {!isStaff && <><button
                    type="button"
                    disabled={vbplAutoCrawlBusy}
                    onClick={async () => {
                      setVbplAutoCrawlBusy(true);
                      setVbplAutoCrawlError(null);
                      setVbplAutoCrawlResult(null);
                      try {
                        const res = await runVbplAutoCrawlAdmin(token, {
                          sourceMode: 'APIBOX',
                          targetNewCount: vbplAutoTargetCount,
                          startPage: vbplAutoStartPage,
                          maxPages: 6,
                          autoApprove: false,
                          autoPullRelated: false,
                          checkDuplicatesOnly: false
                        });
                        setVbplAutoCrawlResult(res);
                        if (res.nextStartPage && res.nextStartPage > vbplAutoStartPage) {
                          setVbplAutoStartPage(res.nextStartPage);
                        }
                        await loadOverview();
                      } catch (err: any) {
                        setVbplAutoCrawlError(err?.message || 'Không thể kéo dữ liệu từ APIBox.');
                      } finally {
                        setVbplAutoCrawlBusy(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs hover:bg-indigo-700 disabled:opacity-40"
                  >
                    {vbplAutoCrawlBusy ? 'Đang kéo...' : '⚡ Kéo từ APIBox (chờ duyệt)'}
                  </button>

                  <button
                    type="button"
                    disabled={vbplAutoCrawlBusy}
                    onClick={async () => {
                      setVbplAutoCrawlBusy(true);
                      setVbplAutoCrawlError(null);
                      setVbplAutoCrawlResult(null);
                      try {
                        const res = await runVbplAutoCrawlAdmin(token, {
                          sourceMode: 'DLPL',
                          targetNewCount: vbplAutoTargetCount,
                          startPage: vbplAutoStartPage,
                          maxPages: 5,
                          autoApprove: false,
                          autoPullRelated: false,
                          checkDuplicatesOnly: false
                        });
                        setVbplAutoCrawlResult(res);
                        if (res.nextStartPage && res.nextStartPage > vbplAutoStartPage) {
                          setVbplAutoStartPage(res.nextStartPage);
                        }
                        await loadOverview();
                      } catch (err: any) {
                        setVbplAutoCrawlError(err?.message || 'Không thể kéo dữ liệu từ DLPL.');
                      } finally {
                        setVbplAutoCrawlBusy(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 disabled:opacity-40"
                  >
                    {vbplAutoCrawlBusy ? 'Đang kéo...' : '⚡ Kéo từ DLPL (chờ duyệt)'}
                  </button></>}
                </div>

                {vbplAutoCrawlError && (
                  <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-rose-800 font-semibold text-[11px]">
                    {vbplAutoCrawlError}
                  </div>
                )}

                {vbplAutoCrawlResult && (
                  <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2 text-[11px]">
                    <div className="font-bold text-emerald-900">{vbplAutoCrawlResult.message}</div>
                    <div className="flex flex-wrap gap-2 text-[10px] font-bold">
                      <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                        Đã nhập {vbplAutoCrawlResult.importedCount} · Chỉ xem trước {vbplAutoCrawlResult.candidateCount ?? 0}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900">
                        Trùng (bỏ qua, không ghi đè): {vbplAutoCrawlResult.skippedExistsCount}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                        Trang tiếp theo: {vbplAutoCrawlResult.nextStartPage}
                      </span>
                    </div>
                    {vbplAutoCrawlResult.items.length > 0 && (
                      <div className="max-h-48 overflow-y-auto pt-1.5 border-t border-slate-100 space-y-1">
                        {vbplAutoCrawlResult.items.map((it, idx) => (
                          <div key={`${it.itemId}-${idx}`} className="space-y-0.5 text-[11px] pb-1 border-b border-slate-100 last:border-b-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  it.status === 'IMPORTED'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : it.status === 'CANDIDATE' ? 'bg-blue-100 text-blue-900' : it.status === 'SKIPPED_EXISTS'
                                      ? 'bg-amber-100 text-amber-900'
                                      : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {it.status === 'IMPORTED'
                                  ? it.provisionCount > 0
                                    ? `Chờ duyệt (${it.provisionCount} mục)`
                                    : 'Mới / Chờ duyệt'
                                  : it.status === 'CANDIDATE' ? 'Ứng viên · Chưa lưu' : it.status === 'SKIPPED_EXISTS'
                                    ? 'Trùng (bỏ qua)'
                                    : 'Lỗi/Bỏ qua'}
                              </span>
                              <span className="font-mono font-bold text-slate-800">{it.docNumber}</span>
                              <span className="text-slate-600 truncate max-w-md">{it.title}</span>
                            </div>
                            {it.message && it.status !== 'IMPORTED' && (
                              <p className="text-[10.5px] text-slate-600 pl-1">{it.message}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
          </div>

          {/* Chọn chế độ: Nạp văn bản MỚI HOÀN TOÀN vs Cập nhật văn bản đã có */}
          <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setIngestMode('NEW');
                setError(null);
              }}
              className={`flex-1 min-w-[200px] px-3.5 py-2 rounded-lg font-extrabold text-xs transition ${
                ingestMode === 'NEW'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              + Nạp văn bản mới hoàn toàn
            </button>
            <button
              type="button"
              onClick={() => {
                setIngestMode('EXISTING');
                setError(null);
              }}
              className={`flex-1 min-w-[200px] px-3.5 py-2 rounded-lg font-extrabold text-xs transition ${
                ingestMode === 'EXISTING'
                  ? 'bg-navy-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white'
              }`}
            >
              Cập nhật / thay thế văn bản đã có trong kho
            </button>
          </div>

          {ingestMode === 'NEW' ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-extrabold text-emerald-950">
                    1. Thông tin văn bản mới (tự điền khi tải tệp .pdf/.docx/.txt ở Ô 2 hoặc nhập tay)
                  </div>
                  <p className="text-[11px] text-emerald-800/80">
                    Hệ thống sẽ tạo hồ sơ văn bản mới đồng thời tách toàn bộ Chương–Mục–Điều–Khoản–Điểm và lưu vào Supabase trong 1 bước duy nhất.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!rawLegalText.trim()}
                  onClick={() => autoDetectNewDocMetadata(rawLegalText, newDocFileName || undefined)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-900 font-bold text-[11px] hover:bg-emerald-50 disabled:opacity-40"
                >
                  Tự nhận diện từ toàn văn
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Số hiệu văn bản *</span>
                  <input
                    value={newDocNumber}
                    onChange={(e) => setNewDocNumber(e.target.value)}
                    placeholder="VD: 110/2025/UBTVQH15"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="space-y-1 block md:col-span-2">
                  <span className="font-bold text-slate-700">Tên văn bản *</span>
                  <input
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="VD: Nghị quyết về điều chỉnh mức giảm trừ gia cảnh của thuế TNCN"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Loại văn bản</span>
                  <select
                    value={newDocType}
                    onChange={(e) => setNewDocType(e.target.value as DocType)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="LUAT">Luật</option>
                    <option value="BO_LUAT">Bộ luật</option>
                    <option value="NGHI_QUYET">Nghị quyết</option>
                    <option value="NGHI_DINH">Nghị định</option>
                    <option value="THONG_TU">Thông tư</option>
                    <option value="THONG_TU_LIEN_TICH">Thông tư liên tịch</option>
                    <option value="QUYET_DINH">Quyết định</option>
                    <option value="VAN_BAN_HOP_NHAT">Văn bản hợp nhất</option>
                    <option value="PHAP_LENH">Pháp lệnh</option>
                  </select>
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Cơ quan ban hành</span>
                  <input
                    value={newDocIssuingBody}
                    onChange={(e) => setNewDocIssuingBody(e.target.value)}
                    placeholder="Quốc hội / Chính phủ / Bộ..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Lĩnh vực</span>
                  <input
                    value={newDocField}
                    onChange={(e) => setNewDocField(e.target.value)}
                    placeholder="Thuế - Tài chính, Lao động, Dân sự..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Tình trạng hiệu lực</span>
                  <select
                    value={newDocValidity}
                    onChange={(e) => setNewDocValidity(e.target.value as ValidityStatus)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="CON_HIEU_LUC">Còn hiệu lực</option>
                    <option value="CHUA_CO_HIEU_LUC">Chưa có hiệu lực</option>
                    <option value="HET_HIEU_LUC_MOT_PHAN">Hết hiệu lực một phần</option>
                    <option value="HET_HIEU_LUC_TOAN_BO">Hết hiệu lực toàn bộ</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Ngày ban hành</span>
                  <LucianDatePicker
                    value={newDocIssueDate}
                    onChange={setNewDocIssueDate}
                    allowPast
                    allowClear
                    compact
                    placeholder="Ngày ban hành"
                    ariaLabel="Ngày ban hành"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Ngày có hiệu lực</span>
                  <LucianDatePicker
                    value={newDocEffectiveDate}
                    onChange={setNewDocEffectiveDate}
                    allowPast
                    allowClear
                    compact
                    placeholder="Ngày hiệu lực"
                    ariaLabel="Ngày có hiệu lực"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold text-slate-700">Link nguồn công bố (tùy chọn)</span>
                  <input
                    value={newDocSourceUrl}
                    onChange={(e) => setNewDocSourceUrl(e.target.value)}
                    placeholder="https://vbpl.vn/..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
              </div>

              <div className="pt-1">
                <label className="block font-bold text-slate-700 mb-1">
                  2. Tải tệp văn bản mới (.docx, .doc, .pdf, .txt, .md — tự đọc & tự điền metadata)
                </label>
                <input
                  type="file"
                  accept=".docx,.doc,.pdf,.txt,.md,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                  onChange={handleFileUpload}
                  className="w-full rounded-xl border border-emerald-300 px-3 py-1.5 bg-white text-xs"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <label className="block font-bold text-slate-700">1. Chọn văn bản đích trong kho</label>
                <SearchableDocumentSelect
                  value={targetDocId}
                  onChange={(val) => setTargetDocId(val)}
                  options={overview.documents.filter(canWriteDraft).map((d) => ({
                    value: d.id,
                    docNumber: d.docNumber,
                    title: d.title
                  }))}
                  placeholder="— Chọn văn bản đích trong kho (gõ tên hoặc số hiệu để tìm nhanh) —"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={parsing || !targetDocId}
                    onClick={async () => {
                      setParsing(true);
                      setError(null);
                      setImportMessage(null);
                      setPreviewData(null);
                      try {
                        const res = await fetchAdminDocumentProvisionsText(token, targetDocId);
                        applyRawLegalText(res.text);
                        setImportMessage(
                          res.provisionCount > 0 && res.source === 'R2'
                            ? `Đã nạp toàn văn từ Cloudflare R2 cho ${res.docNumber} (${res.provisionCount} mục). Bạn có thể sửa trực tiếp hoặc bấm Lưu vào Supabase.`
                            : res.provisionCount > 0
                              ? `Đã nạp toàn văn hiện có trong Supabase của ${res.docNumber} (${res.provisionCount} mục) để bạn rà soát & sửa trực tiếp.`
                              : res.r2Status === 'NOT_FOUND'
                                ? `Văn bản ${res.docNumber} bị rỗng trên CẢ Supabase lẫn Cloudflare R2 (404 trên R2). Hãy bấm "Tự kéo từ nguồn" hoặc tải tệp .docx/.pdf ở Ô 2.`
                                : `Văn bản ${res.docNumber} hiện có 0 mục trong kho${res.r2Status ? ` (R2: ${res.r2Status})` : ''}. Hãy tải tệp .pdf/.docx/.doc ở Ô 2 hoặc bấm Tự kéo từ nguồn.`
                        );
                      } catch (err: any) {
                        setError(err?.message || 'Không thể tải toàn văn hiện có.');
                      } finally {
                        setParsing(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[11px] disabled:opacity-50"
                  >
                    Nạp bản hiện có để sửa
                  </button>
                  <button
                    type="button"
                    disabled={parsing || !targetDocId}
                    onClick={async () => {
                      setParsing(true);
                      setError(null);
                      setImportMessage(null);
                      setPreviewData(null);
                      try {
                        const fetched = await fetchAdminDocumentSourceText(token, targetDocId);
                        applyRawLegalText(fetched.text);
                        const preview = await parseAdminProvisionsPreview(token, fetched.text);
                        setPreviewData(preview);
                        setImportMessage(`Đã tự kéo toàn văn từ nguồn (${fetched.length} ký tự) và tách thử ${preview.stats.total} mục. Bấm "Lưu toàn bộ vào Supabase" để ghi đè.`);
                      } catch (err: any) {
                        setError(err?.message || 'Không tự kéo được toàn văn từ nguồn gốc.');
                      } finally {
                        setParsing(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-xl bg-navy-50 hover:bg-navy-100 border border-navy-200 text-navy-900 font-bold text-[11px] disabled:opacity-50"
                  >
                    {parsing ? 'Đang kéo & tách...' : 'Tự kéo lại từ nguồn'}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">2. Hoặc tải tệp văn bản (.docx, .doc, .pdf, .txt, .md)</label>
                <input
                  type="file"
                  accept=".docx,.doc,.pdf,.txt,.md,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                  onChange={handleFileUpload}
                  className="w-full rounded-xl border border-slate-300 px-3 py-1.5 bg-slate-50 text-xs"
                />
              </div>
            </div>
          )}

          <div>
            {ingestMode === 'EXISTING' && targetDocId && (() => {
              const targetDoc = overview.documents.find((d) => d.id === targetDocId);
              if (!targetDoc) return null;
              const check = checkIngestTitleBodyMismatch(targetDoc.title, rawLegalText);
              if (!check.suspect) return null;
              return (
                <div className="mb-2.5 rounded-xl border-2 border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900 space-y-1">
                  <div className="font-extrabold text-rose-800">
                    Cảnh báo nghi ngờ nạp nhầm ruột văn bản (Độ khớp từ khóa chỉ {check.overlapPct}% — {check.matchedCount}/{check.totalCore} từ khóa lõi)
                  </div>
                  <p className="text-[11px] text-rose-800/90">
                    Bạn đang chọn ghi đè vào hồ sơ <strong>{targetDoc.docNumber} — {targetDoc.title}</strong>, nhưng nội dung vừa tải/dán có vẻ thuộc một văn bản luật khác. Hãy kiểm tra lại đúng tệp trước khi bấm <strong>Lưu toàn bộ vào Supabase</strong> để tránh làm lệch dữ liệu AI.
                  </p>
                </div>
              );
            })()}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label className="block font-bold text-slate-700">
                3. Nội dung toàn văn bản pháp luật (sửa trực tiếp hoặc ghi đè từ tệp tải lên)
              </label>
              <button
                type="button"
                role="switch"
                aria-checked={autoCleanEnabled}
                onClick={handleToggleAutoClean}
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg border text-[11px] font-bold transition ${
                  autoCleanEnabled
                    ? 'border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    : 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                title="Bật để chuẩn hóa ký tự/khoảng trắng (không xóa số hiệu & tên văn bản); Tắt để giữ nguyên 100% file gốc"
              >
                <span
                  className={`inline-block h-2.5 w-2.5 rounded-full ${
                    autoCleanEnabled ? 'bg-emerald-600' : 'bg-slate-400'
                  }`}
                />
                Dọn sạch lỗi định dạng tự động: {autoCleanEnabled ? 'ĐANG BẬT' : 'ĐANG TẮT (Giữ bản gốc)'}
              </button>
            </div>
            <textarea
              value={rawLegalText}
              onChange={(e) => {
                setOriginalRawLegalText(e.target.value);
                setRawLegalText(e.target.value);
              }}
              rows={10}
              placeholder="Dán toàn văn văn bản pháp luật (Chương I... Điều 1... 1. ... a) ...) vào đây..."
              className="w-full rounded-xl border border-slate-300 p-3 font-mono text-[11px] bg-slate-50 leading-relaxed"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {isStaff ? <p>Chỉ ghi vào bản nháp của bạn. Quản trị viên sẽ duyệt trước khi công khai.</p> : ingestMode === 'NEW' ? (
              <label className="inline-flex items-center gap-2 font-semibold text-emerald-900">
                <input
                  type="checkbox"
                  checked={autoApproveNewDoc}
                  onChange={(e) => setAutoApproveNewDoc(e.target.checked)}
                />
                Tự động phê duyệt &amp; công khai ngay (APPROVED) để Tra cứu &amp; AI dùng lập tức
              </label>
            ) : (
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={replaceExisting}
                  onChange={(e) => setReplaceExisting(e.target.checked)}
                />
                Thay thế điều khoản cũ của văn bản này (tránh trùng lặp)
              </label>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={parsing || !rawLegalText.trim()}
                onClick={handlePreviewParse}
                className="px-4 py-2 rounded-xl border border-navy-800 text-navy-900 font-bold hover:bg-navy-50 disabled:opacity-50"
              >
                {parsing ? 'Đang tách...' : 'Xem trước cây Điều–Khoản'}
              </button>
              <button
                type="button"
                disabled={
                  parsing ||
                  !rawLegalText.trim() ||
                  (ingestMode === 'EXISTING' ? !targetDocId || (isStaff && !overview.documents.some(d=>d.id===targetDocId && canWriteDraft(d))) : !newDocNumber.trim() || !newDocTitle.trim())
                }
                onClick={handleImportProvisions}
                className={`px-4 py-2 rounded-xl text-white font-bold disabled:opacity-50 ${
                  ingestMode === 'NEW'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-navy-900 hover:bg-navy-800'
                }`}
              >
                {parsing
                  ? 'Đang lưu...'
                  : ingestMode === 'NEW'
                    ? '+ Tạo văn bản mới & Lưu vào Supabase'
                    : 'Lưu toàn bộ vào Supabase'}
              </button>
            </div>
          </div>

          {progressState.active && (
            <div
              className={`rounded-xl border p-3.5 space-y-2 ${
                progressState.status === 'success'
                  ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                  : progressState.status === 'error'
                    ? 'border-rose-200 bg-rose-50/90 text-rose-950'
                    : 'border-navy-200 bg-navy-50/70 text-navy-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11.5px] font-bold">
                <span className="truncate">{progressState.label}</span>
                <span className="shrink-0 tabular-nums">
                  {progressState.percent}% • {progressState.elapsedSec.toFixed(1)}s
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-white/90 border border-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-300 ${
                    progressState.status === 'success'
                      ? 'bg-emerald-600'
                      : progressState.status === 'error'
                        ? 'bg-rose-600'
                        : 'bg-navy-900 animate-pulse'
                  }`}
                  style={{ width: `${progressState.percent}%` }}
                />
              </div>
            </div>
          )}

          {importMessage && !progressState.active && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 font-semibold">
              {importMessage}
            </div>
          )}

          {previewData && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                <span className="px-2 py-0.5 rounded bg-navy-900 text-white">Tổng: {previewData.stats.total} nút</span>
                <span className="px-2 py-0.5 rounded bg-navy-100 text-navy-900">Chương: {previewData.stats.chapters}</span>
                <span className="px-2 py-0.5 rounded bg-navy-100 text-navy-900">Mục: {previewData.stats.sections}</span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900">Điều: {previewData.stats.articles}</span>
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900">Khoản: {previewData.stats.clauses}</span>
                <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800">Điểm: {previewData.stats.points}</span>
              </div>
              {previewData.quality && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                    previewData.quality.grade === 'PASS'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : previewData.quality.grade === 'WARN_REVIEW'
                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                      : 'border-rose-200 bg-rose-50 text-rose-900'
                  }`}
                >
                  <div>
                    <strong>Kiểm định chất lượng tự động (Quality Gate):</strong> {previewData.quality.summaryNote}
                  </div>
                </div>
              )}
              <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                {previewData.nodes.slice(0, 80).map((n) => (
                  <div key={n.index} className={`text-[11px] leading-snug ${LEVEL_INDENT[n.level] || ''}`}>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 mr-1.5 text-[10px]">
                      {n.code}
                    </span>
                    {n.heading ? `${n.heading} — ` : ''}
                    <span className="font-normal text-slate-600">
                      {n.content.length > 120 ? `${n.content.slice(0, 120)}…` : n.content}
                    </span>
                  </div>
                ))}
                {previewData.nodes.length > 80 && (
                  <p className="text-[11px] italic text-slate-500 pt-1">
                    ...và {previewData.nodes.length - 80} mục khác sẽ được lưu đầy đủ khi bấm Lưu vào Supabase.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: BULK JSON */}
      {!loading && !isStaff && overview && subTab === 'bulk' && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 text-xs shadow-saas">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-extrabold uppercase text-navy-900">Nhập hàng loạt văn bản (Bulk JSON Import)</h3>
            <button
              type="button"
              onClick={() => setBulkText(SAMPLE_BULK_JSON)}
              className="px-3 py-1 rounded-lg border border-slate-300 font-semibold"
            >
              Nạp mẫu JSON chuẩn
            </button>
          </div>
          <textarea
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            rows={12}
            className="w-full rounded-xl border border-slate-300 p-3 font-mono text-[11px] bg-slate-50"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
              <input type="checkbox" checked={upsert} onChange={(e) => setUpsert(e.target.checked)} />
              Cập nhật nếu trùng số hiệu (Upsert)
            </label>
            <button type="button" onClick={handleBulkImport} className="px-4 py-2 rounded-xl bg-navy-900 text-white font-bold">
              Chạy Bulk Import
            </button>
          </div>
          {bulkResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 font-semibold">
              Hoàn tất nhập hàng loạt: +{bulkResult.imported} thêm mới • ~{bulkResult.updated} cập nhật • {bulkResult.skipped} bỏ qua • {bulkResult.errors.length} lỗi.
            </div>
          )}
        </div>
      )}

      {/* TAB 4B: LƯU LƯỢNG & KHÁCH TRUY CẬP (CHỈ ADMIN) */}
      {!loading && !isStaff && overview && subTab === 'traffic' && (
        <AdminTrafficPanel token={token} />
      )}

      {/* TAB 4B2: GIÁM SÁT TRỰC QUAN ORACLE VM & OPS (CHỈ ADMIN) */}
      {!loading && !isStaff && overview && subTab === 'oracle-ops' && (
        <AdminOracleOpsPanel token={token} />
      )}

      {/* TAB 4C: NHẬT KÝ MÁY CHỦ & SỨC KHỎE API (CHỈ ADMIN) */}
      {!loading && !isStaff && overview && subTab === 'system-logs' && (
        <AdminSystemLogsPanel token={token} />
      )}

      {/* TAB 4: QUẢN LÝ TÀI KHOẢN STAFF & KHÁCH */}
      {!loading && !isStaff && overview && subTab === 'users' && (
        <AdminUsersPanel token={token} />
      )}

      {/* TAB 5: AUDIT LOG */}
      {!loading && !isStaff && overview && subTab === 'audit' && (() => {
        const classifyActor = (actorRaw: string): 'STAFF' | 'ADMIN' | 'SYSTEM' => {
          const a = (actorRaw || '').trim();
          if (a.startsWith('STAFF:')) return 'STAFF';
          if (a.startsWith('ADMIN:') || a.toLowerCase() === 'admin') return 'ADMIN';
          return 'SYSTEM';
        };
        const formatActorBadge = (actorRaw: string) => {
          const kind = classifyActor(actorRaw);
          if (kind === 'STAFF') {
            return {
              cls: 'bg-blue-100 text-blue-800 border-blue-200',
              text: `STAFF • @${actorRaw.slice(6)}`
            };
          }
          if (kind === 'ADMIN') {
            const name = actorRaw.startsWith('ADMIN:') ? actorRaw.slice(6) : 'admin';
            return {
              cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
              text: `ADMIN • @${name}`
            };
          }
          return {
            cls: 'bg-slate-100 text-slate-700 border-slate-200',
            text: `HỆ THỐNG • ${actorRaw || 'system'}`
          };
        };
        const staffLogsCount = overview.auditLogs.filter((l) => classifyActor(l.actor) === 'STAFF').length;
        const adminLogsCount = overview.auditLogs.filter((l) => classifyActor(l.actor) === 'ADMIN').length;
        const sysLogsCount = overview.auditLogs.filter((l) => classifyActor(l.actor) === 'SYSTEM').length;
        const visibleLogs = overview.auditLogs.filter(
          (l) => auditActorFilter === 'ALL' || classifyActor(l.actor) === auditActorFilter
        );

        return (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2 shadow-saas">
              <span className="font-extrabold uppercase text-navy-950">Lọc nhật ký theo người thực hiện</span>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                {(
                  [
                    ['ALL', `Tất cả (${overview.auditLogs.length})`],
                    ['STAFF', `Thao tác Staff (${staffLogsCount})`],
                    ['ADMIN', `Admin (${adminLogsCount})`],
                    ['SYSTEM', `Hệ thống (${sysLogsCount})`]
                  ] as const
                ).map(([key, lbl]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setAuditActorFilter(key)}
                    className={`px-2.5 py-1 rounded-lg border ${
                      auditActorFilter === key
                        ? 'bg-navy-900 text-white border-navy-900'
                        : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {visibleLogs.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-slate-500">
                Chưa có bản ghi nhật ký nào thuộc bộ lọc này.
              </div>
            ) : (
              visibleLogs.map((log) => {
                const actorBadge = formatActorBadge(log.actor);
                return (
                  <article key={log.id} className="rounded-lg border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3 shadow-saas">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-navy-900 text-white font-bold text-[10px]">{log.action}</span>
                        <span className={`px-2 py-0.5 rounded-lg border font-bold text-[10px] ${actorBadge.cls}`}>
                          {actorBadge.text}
                        </span>
                        {log.docNumber && <span className="font-extrabold text-navy-950">{log.docNumber}</span>}
                        <span className="text-[11px] text-slate-500">{log.createdAt.slice(0, 19).replace('T', ' ')}</span>
                      </div>
                      <p className="text-slate-700">{log.note}</p>
                    </div>
                    {log.canRollback && (
                      <button
                        type="button"
                        onClick={async () => {
                          if(!window.confirm('Khôi phục trạng thái trước thao tác này?'))return;
                          await rollbackAdminAudit(token, log.id).catch(err=>setError(err.message));
                          await loadOverview();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0"
                      >
                        Khôi phục (Rollback)
                      </button>
                    )}
                  </article>
                );
              })
            )}
          </div>
        );
      })()}

      {/* Modal Xem trước văn bản dạng Word A4 ngay tại Quản lý & Phê duyệt (Portal ra document.body để không bị lệch bởi scroll/transform) */}
      {wordPreviewAnim.mounted && activeWordPreviewDoc && typeof document !== 'undefined' && createPortal(
        <div
          className={`fixed inset-0 z-[9999] nlaws-blur-overlay flex items-center justify-center p-2 sm:p-4 overscroll-none ${wordPreviewAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}
          onClick={(e) => {
            if (e.target === e.currentTarget && !wordPreviewBusyAction) setWordPreviewDoc(null);
          }}
        >
          <div className={`w-full max-w-5xl max-h-[92vh] rounded-2xl nlaws-soft-glass-float flex flex-col overflow-hidden ${wordPreviewAnim.exiting ? 'nlaws-modal-exit' : 'nlaws-modal-enter'}`}>
            {/* Modal Header */}
            <div className="px-4 py-3 bg-[#071326] text-white flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-sm text-sky-300">{activeWordPreviewDoc.docNumber}</span>
                  <span className={`px-2 py-0.5 rounded-lg font-bold text-[10px] ${WORKFLOW_BADGE[activeWordPreviewDoc.workflowStatus]}`}>
                    {CMS_WORKFLOW_LABELS[activeWordPreviewDoc.workflowStatus]}
                  </span>
                  {wordPreviewMeta && (
                    <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-semibold text-blue-100">
                      {wordPreviewMeta.count} mục • Nguồn: {wordPreviewMeta.source}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-200 truncate mt-0.5" title={activeWordPreviewDoc.title}>
                  {activeWordPreviewDoc.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWordPreviewDoc(null)}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold shrink-0"
              >
                ✕ Đóng
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-slate-100 dark:bg-slate-950">
              {wordPreviewLoading ? (
                <div className="py-16 text-center space-y-2">
                  <div className="inline-block h-7 w-7 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Đang tải toàn văn {activeWordPreviewDoc.docNumber} ở định dạng Word A4...
                  </p>
                </div>
              ) : wordPreviewError ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-center space-y-3">
                  <p className="text-sm font-bold text-amber-900">{wordPreviewError}</p>
                  {canWriteDraft(activeWordPreviewDoc) && (<button
                    type="button"
                    onClick={() => {
                      const d = activeWordPreviewDoc;
                      setWordPreviewDoc(null);
                      openRepairWorkspace(d);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-navy-900 text-white text-xs font-bold hover:bg-navy-800"
                  >
                    Mở trình Sửa / Thay tệp
                  </button>)}
                </div>
              ) : wordPreviewProvisions && wordPreviewProvisions.length > 0 ? (
                <LegalStandardWordPaper
                  doc={{
                    docNumber: activeWordPreviewDoc.docNumber,
                    title: activeWordPreviewDoc.title,
                    issuingBody: activeWordPreviewDoc.issuingBody,
                    issueDate: activeWordPreviewDoc.issueDate || activeWordPreviewDoc.effectiveDate,
                    docType: activeWordPreviewDoc.docType,
                    docTypeLabel: DOC_TYPE_LABELS[activeWordPreviewDoc.docType] || undefined
                  }}
                  provisions={wordPreviewProvisions}
                  watermark={`Bản xem trước phê duyệt • ${activeWordPreviewDoc.docNumber}`}
                />
              ) : (
                <WordDocumentPreview
                  content={wordPreviewText}
                  watermark={`Bản xem trước phê duyệt • ${activeWordPreviewDoc.docNumber}`}
                  docMeta={{
                    docNumber: activeWordPreviewDoc.docNumber,
                    title: activeWordPreviewDoc.title,
                    issuingBody: activeWordPreviewDoc.issuingBody,
                    issueDate: activeWordPreviewDoc.issueDate || activeWordPreviewDoc.effectiveDate,
                    docTypeLabel: DOC_TYPE_LABELS[activeWordPreviewDoc.docType] || undefined
                  }}
                />
              )}
            </div>

            {/* Modal Footer: Quick Evaluation & Approval Actions */}
            <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f172a] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeWordPreviewDoc.issuingBody} • Hiệu lực: {activeWordPreviewDoc.effectiveDate}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canWriteDraft(activeWordPreviewDoc) && (<button
                  type="button"
                  disabled={wordPreviewBusyAction}
                  onClick={() => {
                    const d = activeWordPreviewDoc;
                    setWordPreviewDoc(null);
                    openRepairWorkspace(d);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold"
                >
                  Sửa / Thay tệp
                </button>)}
                {!isStaff && (<button
                  type="button"
                  disabled={wordPreviewBusyAction || activeWordPreviewDoc.workflowStatus === 'REJECTED'}
                  onClick={async () => {
                    setWordPreviewBusyAction(true);
                    try {
                      await transitionAdminWorkflow(token, activeWordPreviewDoc.id, 'REJECTED', 'Trả về chỉnh sửa từ bản xem trước Word');
                      setWordPreviewDoc(null);
                      await loadOverview();
                    } finally {
                      setWordPreviewBusyAction(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-600 hover:text-white text-amber-800 disabled:opacity-40 text-xs font-bold transition"
                >
                  → Trả về chỉnh sửa
                </button>)}
                {!isStaff && (<button
                  type="button"
                  disabled={wordPreviewBusyAction || activeWordPreviewDoc.workflowStatus === 'APPROVED'}
                  onClick={async () => {
                    setWordPreviewBusyAction(true);
                    try {
                      await transitionAdminWorkflow(token, activeWordPreviewDoc.id, 'APPROVED', 'Đã duyệt công bố sau khi xem trước Word A4');
                      setWordPreviewDoc(null);
                      await loadOverview();
                    } finally {
                      setWordPreviewBusyAction(false);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 text-xs font-bold shadow-sm transition"
                >
                  ✓ Đã duyệt công bố
                </button>)}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
