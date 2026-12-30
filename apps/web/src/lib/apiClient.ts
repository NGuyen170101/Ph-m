import type { FormMetadata } from '@nlaws/shared-types';
import type {
  AdminOverviewResponse,
  BulkImportItemInput,
  BulkImportResult,
  CitationRequest,
  CmsDocumentRecord,
  CmsWorkflowStatus,
  ComplianceDomain,
  ComplianceItem,
  ComplianceResponse,
  ComplianceStatus,
  ComplianceSummary,
  DebateRequest,
  DebateResponse,
  DocumentGraphResponse,
  DocumentReviewRequest,
  DocumentReviewResponse,
  DraftRequest,
  DraftResponse,
  FormattedCitation,
  IracRequest,
  IracResponse,
  LegalDocument,
  PaginatedResponse,
  ExerciseDifficulty,
  LegalAudienceLevel,
  LegalEducationProgress,
  LegalExerciseGradingResult,
  LegalExerciseItem,
  LegalExerciseType,
  RagAskRequest,
  RagAskResponse,
  AdminAiStudioSettings,
  QualityEvalBenchmarkCase,
  QualityEvalMode,
  QualityEvalRunReport,
  UserLegalMemoryProfile,
  RelationType,
  ResearchFolder,
  ResearchNote,
  RiskLevel,
  SavedBookmark,
  SearchHit,
  SearchQuery,
  VersionDiffResponse,
  WorkspaceSnapshot
} from '@nlaws/shared-types';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000';
const AUTH_SESSION_STORAGE_KEY = 'nlaws_auth_session';

export function getAuthSessionToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string };
    return parsed?.token && typeof parsed.token === 'string' ? parsed.token : null;
  } catch {
    return null;
  }
}

export function getAuthSessionUsername(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { user?: { username?: string } };
    const u = parsed?.user?.username;
    return u && typeof u === 'string' ? u.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

function userAuthHeaders(): Record<string, string> {
  const token = getAuthSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export type GlobalAiSpeedMode = 'fast' | 'auto' | 'deep';
const AI_SPEED_MODE_STORAGE_KEY = 'nlaws_ai_speed_mode';
const AI_SPEED_USER_CHOICE_KEY = 'nlaws_ai_speed_pro_manual';

export function getGlobalAiSpeedMode(): GlobalAiSpeedMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(AI_SPEED_MODE_STORAGE_KEY);
    if (raw === 'fast' || raw === 'deep' || raw === 'auto') return raw;
  } catch {
    // ignore
  }
  return 'auto';
}

export function hasManualProAiSpeedChoice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AI_SPEED_USER_CHOICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGlobalAiSpeedMode(mode: GlobalAiSpeedMode, isManualProSelection = false): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_SPEED_MODE_STORAGE_KEY, mode);
    if (isManualProSelection) {
      window.localStorage.setItem(AI_SPEED_USER_CHOICE_KEY, '1');
    } else if (mode === 'fast') {
      // Khi bị ép về Nhanh do chưa là Pro, xóa cờ chọn tay để khi lên Pro sẽ tự chuyển về Tự động
      window.localStorage.removeItem(AI_SPEED_USER_CHOICE_KEY);
    }
    window.dispatchEvent(new CustomEvent('nlaws-ai-mode-change', { detail: mode }));
  } catch {
    // ignore
  }
}

export type GlobalAiPersonaMode = 'AUTO' | 'EXPERT' | 'LECTURER';
const AI_PERSONA_STORAGE_KEY = 'nlaws_ai_persona_mode';
const AI_SOCRATIC_STORAGE_KEY = 'nlaws_ai_socratic_mode';

export function getGlobalAiPersonaMode(): GlobalAiPersonaMode {
  if (typeof window === 'undefined') return 'AUTO';
  try {
    const raw = window.localStorage.getItem(AI_PERSONA_STORAGE_KEY);
    if (raw === 'AUTO' || raw === 'EXPERT' || raw === 'LECTURER') return raw;
  } catch {
    // ignore
  }
  return 'AUTO';
}

export function setGlobalAiPersonaMode(mode: GlobalAiPersonaMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_PERSONA_STORAGE_KEY, mode);
    window.dispatchEvent(new CustomEvent('nlaws-ai-persona-change', { detail: mode }));
  } catch {
    // ignore
  }
}

export function getGlobalAiSocraticMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AI_SOCRATIC_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGlobalAiSocraticMode(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_SOCRATIC_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent('nlaws-ai-socratic-change', { detail: enabled }));
  } catch {
    // ignore
  }
}

function shouldApplyManualAiSpeedMode(path: string): boolean {
  return /^\/api\/v1\/(ai\/(rag|irac|debate|case-room|contract-redline|draft|review)|standards\/draft|case-room|redline)/i.test(path);
}

// === v205.72: Chống lỗi "network error" khi chuyển tab, thoát app tạm thời hoặc reload trên mobile ===
let nlawsPageUnloading = false;
if (typeof window !== 'undefined') {
  const markUnloading = () => {
    nlawsPageUnloading = true;
  };
  const clearUnloading = () => {
    nlawsPageUnloading = false;
  };
  window.addEventListener('beforeunload', markUnloading);
  window.addEventListener('pagehide', markUnloading);
  window.addEventListener('pageshow', clearUnloading);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') nlawsPageUnloading = false;
  });
}

function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  const name = String((err as any)?.name || '');
  if (name === 'AbortError') return false;
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return (
    name === 'TypeError' ||
    /network error|failed to fetch|load failed|networkerror|err_network|fetch failed|connection|offline|kết nối bị gián đoạn|socket|suspended/i.test(
      msg
    )
  );
}

async function waitForTabVisibleAndOnline(signal?: AbortSignal, maxWaitMs = 90000): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const isReady = () =>
    document.visibilityState === 'visible' && (typeof navigator === 'undefined' || navigator.onLine !== false);
  if (isReady()) {
    await new Promise<void>((resolve, reject) => {
      const t = window.setTimeout(resolve, 650);
      signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(t);
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        },
        { once: true }
      );
    });
    return;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let wakeTimer: number | null = null;
    const cleanup = () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', check);
      window.clearTimeout(timeoutId);
      if (wakeTimer !== null) window.clearTimeout(wakeTimer);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const check = () => {
      if (signal?.aborted) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        }
        return;
      }
      if (isReady()) {
        if (wakeTimer !== null) window.clearTimeout(wakeTimer);
        // Chờ 500ms để mạng di động & TLS socket khôi phục hoàn toàn sau khi mở lại tab/app
        wakeTimer = window.setTimeout(finish, 500);
      }
    };
    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve();
      }
    }, maxWaitMs);

    signal?.addEventListener(
      'abort',
      () => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        }
      },
      { once: true }
    );
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', check);
    check();
  });
}

async function requestJson<T>(path: string, init?: RequestInit, maxAttempts = 3): Promise<T> {
  const hasBody = init?.body !== undefined && init?.body !== null;
  const baseHeaders: Record<string, string> = {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...userAuthHeaders(),
    'x-nlaws-ai-mode': shouldApplyManualAiSpeedMode(path) ? getGlobalAiSpeedMode() : 'auto'
  };

  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: { ...baseHeaders, ...(init?.headers || {}) }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const httpErr = new Error(data?.message || `Lỗi máy chủ (HTTP ${res.status})`) as Error & {
          status?: number;
        };
        httpErr.status = res.status;
        throw httpErr;
      }
      return data as T;
    } catch (err) {
      if (init?.signal?.aborted || (err as any)?.name === 'AbortError') {
        throw err;
      }
      if (nlawsPageUnloading) {
        throw Object.assign(new Error('Đã hủy do tải lại trang.'), { name: 'AbortError' });
      }
      lastErr = err;
      if (isTransientNetworkError(err) && attempt < maxAttempts) {
        await waitForTabVisibleAndOnline(init?.signal || undefined);
        continue;
      }
      if (isTransientNetworkError(err)) {
        throw new Error('Kết nối mạng bị gián đoạn tạm thời (chuyển tab hoặc mất sóng). Vui lòng bấm Thử lại.');
      }
      throw err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error('Kết nối mạng bị gián đoạn tạm thời. Vui lòng bấm Thử lại.');
}

// ============================================================
// PHASE 1 API CLIENTS (A, B/C, D, E, K)
// ============================================================
export function searchLegalDocuments(
  query: SearchQuery,
  signal?: AbortSignal
): Promise<PaginatedResponse<SearchHit>> {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== '') params.set(k, String(v));
  });
  return requestJson<PaginatedResponse<SearchHit>>(`/api/v1/search?${params.toString()}`, { signal });
}

export function suggestLegalDocuments(
  q: string,
  limit = 8,
  signal?: AbortSignal
): Promise<{
  query: string;
  total: number;
  items: Array<{
    documentId: string;
    docNumber: string;
    title: string;
    docType: string;
    issuingBody: string;
    issueDate: string;
    effectiveDate: string;
    validityStatus: string;
    matchTier: string;
    groupLabel: string;
  }>;
  isDemoDataset: boolean;
}> {
  const params = new URLSearchParams({ q: q.trim(), limit: String(limit) });
  return requestJson(`/api/v1/search/suggest?${params.toString()}`, { signal });
}

export function fetchLibraryDocuments(docType?: string): Promise<{ items: LegalDocument[]; total: number; isDemoDataset: boolean }> {
  const qs = docType ? `?docType=${encodeURIComponent(docType)}` : '';
  return requestJson(`/api/v1/documents${qs}`);
}

export function lookupLegalProvisions(params: { docNumber?: string; article?: string; clause?: string; point?: string; keyword?: string }) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v.trim()) qs.set(k, v.trim());
  });
  return requestJson<{
    items: any[];
    total: number;
    isDemoDataset: boolean;
    autoSyncMessage?: string;
    matchedDoc?: {
      id: string;
      docNumber: string;
      title: string;
      sourceUrl?: string;
      provisionCount: number;
    };
  }>(`/api/v1/provisions/lookup?${qs.toString()}`);
}

export function checkValidityAtDate(
  docIdOrNumber: string,
  asOf: string,
  options?: { verifyAi?: boolean }
) {
  const aiParam = options?.verifyAi ? '&verifyAi=1' : '';
  return requestJson<any>(
    `/api/v1/documents/${encodeURIComponent(docIdOrNumber)}/validity?asOf=${encodeURIComponent(asOf)}${aiParam}`
  );
}

export function formatLegalCitation(payload: CitationRequest): Promise<FormattedCitation> {
  return requestJson<FormattedCitation>('/api/v1/citations/format', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

// ============================================================
// PHASE 2 API CLIENTS (F, G, H, Y)
// ============================================================
export function fetchGraphDocuments() {
  return requestJson<{
    items: Array<{
      docNumber: string;
      title: string;
      docType: string;
      validityStatus: string;
      relationCount?: number;
    }>;
    isDemoDataset: boolean;
  }>('/api/v1/graph/documents');
}

export function fetchDocumentGraph(
  docNumber: string,
  relationTypes?: RelationType[],
  depth: 1 | 2 = 1
): Promise<DocumentGraphResponse> {
  const params = new URLSearchParams();
  if (relationTypes && relationTypes.length > 0) {
    params.set('relationTypes', relationTypes.join(','));
  }
  if (depth === 2) {
    params.set('depth', '2');
  }
  const qs = params.toString() ? `?${params.toString()}` : '';
  return requestJson<DocumentGraphResponse>(`/api/v1/graph/${encodeURIComponent(docNumber)}${qs}`);
}

export function createGraphRelation(
  token: string,
  payload: {
    sourceDocNumber: string;
    targetDocNumber: string;
    relationType: RelationType;
    legalBasisText: string;
    effectiveDate?: string | null;
    sourceUrl?: string;
  }
) {
  return requestJson<DocumentGraphResponse['edges'][number]>('/api/v1/graph/relations', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export function updateGraphRelation(
  token: string,
  id: string,
  payload: {
    relationType: RelationType;
    legalBasisText: string;
    effectiveDate?: string | null;
  }
) {
  return requestJson<DocumentGraphResponse['edges'][number]>(`/api/v1/graph/relations/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export function deleteGraphRelation(token: string, id: string) {
  return requestJson<{ deleted: boolean }>(`/api/v1/graph/relations/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(token)
  });
}

export function fetchDiffVersions() {
  return requestJson<{
    documents: Array<{
      docNumber: string;
      docTitle: string;
      versions: Array<{
        id: string;
        versionLabel: string;
        effectiveDate: string;
        basisDocNumber?: string | null;
        summary: string;
      }>;
    }>;
    isDemoDataset: boolean;
  }>('/api/v1/diff/versions');
}

export function compareVersions(docNumber: string, leftVersionId: string, rightVersionId: string): Promise<VersionDiffResponse> {
  const qs = new URLSearchParams({ docNumber, leftVersionId, rightVersionId }).toString();
  return requestJson<VersionDiffResponse>(`/api/v1/diff/compare?${qs}`);
}

export function fetchWorkspace(): Promise<WorkspaceSnapshot> {
  return requestJson<WorkspaceSnapshot>('/api/v1/workspace', {
    headers: userAuthHeaders()
  });
}

export function createWorkspaceFolder(payload: { name: string; caseCode?: string; description?: string }): Promise<ResearchFolder> {
  return requestJson<ResearchFolder>('/api/v1/workspace/folders', {
    method: 'POST',
    headers: userAuthHeaders(),
    body: JSON.stringify(payload)
  });
}

export function deleteWorkspaceFolder(id: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/v1/workspace/folders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: userAuthHeaders()
  });
}

export function createWorkspaceNote(payload: {
  folderId: string;
  title: string;
  docNumber?: string;
  provisionCode?: string;
  content: string;
  tags?: string[];
  sourceUrl?: string;
}): Promise<ResearchNote> {
  return requestJson<ResearchNote>('/api/v1/workspace/notes', {
    method: 'POST',
    headers: userAuthHeaders(),
    body: JSON.stringify(payload)
  });
}

export function deleteWorkspaceNote(id: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/v1/workspace/notes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: userAuthHeaders()
  });
}

export function createWorkspaceBookmark(payload: {
  folderId: string;
  docNumber: string;
  docTitle: string;
  provisionCode?: string;
  note?: string;
  sourceUrl: string;
}): Promise<SavedBookmark> {
  return requestJson<SavedBookmark>('/api/v1/workspace/bookmarks', {
    method: 'POST',
    headers: userAuthHeaders(),
    body: JSON.stringify(payload)
  });
}

export function deleteWorkspaceBookmark(id: string): Promise<{ deleted: boolean; id: string }> {
  return requestJson(`/api/v1/workspace/bookmarks/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: userAuthHeaders()
  });
}

export function fetchComplianceChecklist(filters?: {
  domain?: ComplianceDomain | '';
  riskLevel?: RiskLevel | '';
  status?: ComplianceStatus | '';
}): Promise<ComplianceResponse> {
  const qs = new URLSearchParams();
  if (filters?.domain) qs.set('domain', filters.domain);
  if (filters?.riskLevel) qs.set('riskLevel', filters.riskLevel);
  if (filters?.status) qs.set('status', filters.status);
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<ComplianceResponse>(`/api/v1/compliance${queryStr}`, {
    headers: userAuthHeaders()
  });
}

export function updateComplianceChecklistItem(
  id: string,
  payload: { status?: ComplianceStatus; evidenceNote?: string }
): Promise<{ item: ComplianceItem; summary: ComplianceSummary }> {
  return requestJson(`/api/v1/compliance/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: userAuthHeaders(),
    body: JSON.stringify(payload)
  });
}

export function resetComplianceChecklistDemo(): Promise<ComplianceResponse> {
  return requestJson<ComplianceResponse>('/api/v1/compliance/reset', {
    method: 'POST',
    headers: userAuthHeaders(),
    body: '{}'
  });
}

// ============================================================
// PHASE 3 API CLIENTS (J, Q, W, R)
// ============================================================
export function fetchAiStatus() {
  return requestJson<{ mode: string; model: string; hasApiKey: boolean; hasRelay: boolean }>('/api/v1/ai/status');
}

export type RagAskExtendedResponse = RagAskResponse & {
  piiRedactionSummary?: { totalMasked: number; summaryByType: Record<string, number> };
};

export function askRagAi(payload: RagAskRequest & { redactPii?: boolean }): Promise<RagAskExtendedResponse> {
  return requestJson<RagAskExtendedResponse>('/api/v1/ai/rag', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function askRagAiStream(
  payload: RagAskRequest & { redactPii?: boolean },
  handlers?: {
    onStatus?: (detail: string) => void;
    onDelta?: (delta: string) => void;
    onReset?: () => void;
    signal?: AbortSignal;
  }
): Promise<RagAskExtendedResponse> {
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${API_BASE}/api/v1/ai/rag/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...userAuthHeaders(),
          'x-nlaws-ai-mode': payload.responseMode || getGlobalAiSpeedMode()
        },
        body: JSON.stringify(payload),
        signal: handlers?.signal
      });

      if (!res.ok) {
        if (res.status === 404) {
          return askRagAi(payload);
        }
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.message || `Lỗi máy chủ (HTTP ${res.status})`);
      }

      if (!res.body) {
        return askRagAi(payload);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let currentEvent = 'message';
      let finalResponse: RagAskExtendedResponse | null = null;
      let streamErr: string | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) continue;
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
            continue;
          }
          if (line.startsWith('data:')) {
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            try {
              const parsed = JSON.parse(rawJson);
              if (currentEvent === 'status' && typeof parsed?.detail === 'string') {
                handlers?.onStatus?.(parsed.detail);
              } else if (currentEvent === 'delta' && typeof parsed?.text === 'string') {
                handlers?.onDelta?.(parsed.text);
              } else if (currentEvent === 'done') {
                finalResponse = parsed as RagAskExtendedResponse;
              } else if (currentEvent === 'error') {
                streamErr = parsed?.message || 'Lỗi xử lý Trợ lý NLaws.';
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }
      }

      if (streamErr) throw new Error(streamErr);
      if (!finalResponse) throw new Error('Kết nối bị gián đoạn trước khi hoàn tất câu trả lời.');
      return finalResponse;
    } catch (err) {
      if (handlers?.signal?.aborted || (err as any)?.name === 'AbortError') {
        throw err;
      }
      if (nlawsPageUnloading) {
        throw Object.assign(new Error('Đã hủy do tải lại trang.'), { name: 'AbortError' });
      }
      if (isTransientNetworkError(err)) {
        handlers?.onStatus?.('Đang tự động kết nối lại sau khi chuyển tab/ứng dụng...');
        await waitForTabVisibleAndOnline(handlers?.signal);
        handlers?.onReset?.();
        if (attempt < maxAttempts) {
          continue;
        }
        // Dự phòng cuối: chuyển sang POST JSON chuẩn (không giữ SSE stream dài nên rất bền trên mobile)
        try {
          return await askRagAi(payload);
        } catch (fallbackErr) {
          if (isTransientNetworkError(fallbackErr)) {
            throw new Error('Kết nối mạng bị gián đoạn khi chuyển tab hoặc thoát ứng dụng. Vui lòng bấm Thử lại.');
          }
          throw fallbackErr;
        }
      }
      throw err;
    }
  }

  throw new Error('Kết nối mạng bị gián đoạn tạm thời. Vui lòng bấm Thử lại.');
}

export function fetchRagChatSessions<T = unknown>(): Promise<{ sessions: T[]; synced: boolean }> {
  return requestJson<{ sessions: T[]; synced: boolean }>('/api/v1/ai/rag/sessions', {
    headers: userAuthHeaders()
  });
}

export function saveRagChatSessions(sessions: unknown[]): Promise<{ saved: boolean; count: number }> {
  return requestJson<{ saved: boolean; count: number }>('/api/v1/ai/rag/sessions', {
    method: 'PUT',
    headers: userAuthHeaders(),
    body: JSON.stringify({ sessions })
  });
}

// ============================================================
// PHASE 5 API CLIENTS: User Memory Profile & Legal Education
// ============================================================
export function fetchUserMemoryProfile(): Promise<{ profile: UserLegalMemoryProfile; synced: boolean }> {
  return requestJson<{ profile: UserLegalMemoryProfile; synced: boolean }>('/api/v1/ai/memory/profile', {
    headers: userAuthHeaders()
  });
}

export function saveUserMemoryProfile(
  patch: Partial<UserLegalMemoryProfile>
): Promise<{ profile: UserLegalMemoryProfile; saved: boolean }> {
  return requestJson<{ profile: UserLegalMemoryProfile; saved: boolean }>('/api/v1/ai/memory/profile', {
    method: 'PUT',
    headers: userAuthHeaders(),
    body: JSON.stringify(patch)
  });
}

export function fetchEducationProgress(): Promise<{ progress: LegalEducationProgress; synced: boolean }> {
  return requestJson<{ progress: LegalEducationProgress; synced: boolean }>('/api/v1/ai/education/progress', {
    headers: userAuthHeaders()
  });
}

export function generateLegalExercise(payload: {
  field?: string;
  topic?: string;
  difficulty?: ExerciseDifficulty;
  exerciseType?: LegalExerciseType;
  audienceLevel?: LegalAudienceLevel;
  recentTitles?: string[];
  weakTopics?: string[];
}): Promise<{ exercise: LegalExerciseItem }> {
  return requestJson<{ exercise: LegalExerciseItem }>('/api/v1/ai/education/exercise', {
    method: 'POST',
    headers: userAuthHeaders(),
    body: JSON.stringify(payload)
  });
}

export function gradeLegalExercise(payload: {
  exercise: LegalExerciseItem;
  userAnswer: string;
}): Promise<{ grading: LegalExerciseGradingResult; progress?: LegalEducationProgress }> {
  return requestJson<{ grading: LegalExerciseGradingResult; progress?: LegalEducationProgress }>(
    '/api/v1/ai/education/grade',
    {
      method: 'POST',
      headers: userAuthHeaders(),
      body: JSON.stringify(payload)
    }
  );
}

// ============================================================
// PHASE 6 API CLIENTS: Admin Quality Eval Suite
// ============================================================
export function fetchAdminQualityEval(token: string): Promise<{
  cases: QualityEvalBenchmarkCase[];
  lastRun: QualityEvalRunReport | null;
}> {
  return requestJson('/api/v1/admin/quality-eval', {
    headers: adminHeaders(token)
  });
}

export function runAdminQualityEval(
  token: string,
  payload?: { mode?: QualityEvalMode; caseIds?: string[] }
): Promise<QualityEvalRunReport> {
  return requestJson<QualityEvalRunReport>('/api/v1/admin/quality-eval/run', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload || {})
  });
}

// ============================================================
// PHASE 7 API CLIENTS: Admin AI Studio, Citation Lessons & Hybrid VBPL
// ============================================================
export function fetchAdminAiStudioSettings(token: string): Promise<AdminAiStudioSettings> {
  return requestJson<AdminAiStudioSettings>('/api/v1/admin/ai-studio/settings', {
    headers: adminHeaders(token)
  });
}

export function saveAdminAiStudioSettings(
  token: string,
  patch: Partial<AdminAiStudioSettings>
): Promise<AdminAiStudioSettings> {
  return requestJson<AdminAiStudioSettings>('/api/v1/admin/ai-studio/settings', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(patch)
  });
}

export function fetchAdminCitationLessons(token: string): Promise<{
  lessons: any[];
  recentBlockedEvents: any[];
  totalBlockedCount: number;
}> {
  return requestJson('/api/v1/admin/citation-lessons', {
    headers: adminHeaders(token)
  });
}

export function upsertAdminCitationLesson(
  token: string,
  payload: {
    id?: string;
    title: string;
    triggerKeywords: string[];
    preferredDocNumbers: string[];
    excludedDocNumbers: string[];
    legalGuidance: string;
    enabled?: boolean;
  }
): Promise<{ ok: boolean; lessons: any[] }> {
  return requestJson('/api/v1/admin/citation-lessons', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export function deleteAdminCitationLesson(token: string, id: string): Promise<{ ok: boolean; lessons: any[] }> {
  return requestJson(`/api/v1/admin/citation-lessons/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(token)
  });
}

export function fetchAdminHybridVbplStatus(token: string): Promise<Record<string, any>> {
  return requestJson('/api/v1/admin/hybrid-vbpl/status', {
    headers: adminHeaders(token)
  });
}

export function runIracAi(payload: IracRequest): Promise<IracResponse> {
  return requestJson<IracResponse>('/api/v1/ai/irac', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function runDebateAi(payload: DebateRequest): Promise<DebateResponse> {
  return requestJson<DebateResponse>('/api/v1/ai/debate', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function generateDraftAi(payload: DraftRequest): Promise<DraftResponse> {
  return requestJson<DraftResponse>('/api/v1/ai/draft', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function reviewDocumentAi(payload: DocumentReviewRequest): Promise<DocumentReviewResponse> {
  return requestJson<DocumentReviewResponse>('/api/v1/ai/review-document', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

// ============================================================
// PHASE 4 API CLIENTS (T — Admin CMS)
// ============================================================
function adminHeaders(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export function fetchAdminAuthInfo() {
  return requestJson<{ requiresAuth: boolean; isDefaultDemoSecret: boolean }>('/api/v1/admin/auth-info');
}

export function verifyAdminSecret(token: string) {
  return requestJson<{ ok: boolean; isDefaultDemoSecret: boolean }>('/api/v1/admin/verify', {
    method: 'POST',
    headers: adminHeaders(token),
    body: '{}'
  });
}

export function fetchAdminOverview(
  token: string,
  params?: { workflowStatus?: string; healthFilter?: string; q?: string; limit?: number; onlyR2?: boolean; onlyAutoCrawlPending?: boolean; onlyApiSources?: boolean }
): Promise<AdminOverviewResponse> {
  const qs = new URLSearchParams();
  if (params?.workflowStatus && params.workflowStatus !== 'ALL') {
    qs.set('workflowStatus', params.workflowStatus);
  }
  if (params?.healthFilter && params.healthFilter !== 'ALL') {
    qs.set('healthFilter', params.healthFilter);
  }
  if (params?.q && params.q.trim()) {
    qs.set('q', params.q.trim());
  }
  if (params?.limit) {
    qs.set('limit', String(params.limit));
  }
  if (params?.onlyR2) {
    qs.set('onlyR2', 'true');
  }
  if (params?.onlyAutoCrawlPending) {
    qs.set('onlyAutoCrawlPending', 'true');
  }
  if (params?.onlyApiSources) {
    qs.set('onlyApiSources', 'true');
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<AdminOverviewResponse>(`/api/v1/admin/overview${suffix}`, {
    headers: adminHeaders(token)
  });
}

export function createAdminDocument(token: string, payload: BulkImportItemInput): Promise<CmsDocumentRecord> {
  return requestJson<CmsDocumentRecord>('/api/v1/admin/documents', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export interface BulkWorkflowTransitionResponse {
  updatedCount: number;
  targetStatus: CmsWorkflowStatus;
  docNumbers: string[];
}

export async function bulkTransitionAdminWorkflow(
  token: string,
  payload: {
    ids?: string[];
    fromStatus?: CmsWorkflowStatus;
    targetStatus?: CmsWorkflowStatus;
    onlyWithProvisions?: boolean;
    onlyR2?: boolean;
    onlyApiSources?: boolean;
    reviewNote?: string;
  }
) {
  const send=(options:{preview?:boolean;previewHash?:string})=>
    requestJson<BulkWorkflowTransitionResponse & {previewHash?:string}>('/api/v1/admin/documents/bulk-workflow',{
      method:'POST',headers:adminHeaders(token),body:JSON.stringify({targetStatus:'APPROVED',...payload,...options})
    });
  const view=await send({preview:true});
  if(!view.previewHash)throw Error('API chưa hỗ trợ xem trước.');
  if(!view.docNumbers.length)return view;
  const sample=view.docNumbers.slice(0,15).join(', ');
  const more=view.docNumbers.length>15?'…':'';
  if(!window.confirm(`Xem trước ${view.docNumbers.length} văn bản → ${view.targetStatus}\n${sample}${more}\nCó thể hoàn tác trong Nhật ký nếu chưa sửa tiếp. Áp dụng?`))
    throw Error('Đã hủy, kho chưa thay đổi.');
  return send({previewHash:view.previewHash});
}

export function transitionAdminWorkflow(
  token: string,
  docId: string,
  workflowStatus: CmsWorkflowStatus,
  reviewNote: string
): Promise<CmsDocumentRecord> {
  return requestJson<CmsDocumentRecord>(`/api/v1/admin/documents/${encodeURIComponent(docId)}/workflow`, {
    method: 'PATCH',
    headers: adminHeaders(token),
    body: JSON.stringify({ workflowStatus, reviewNote })
  });
}

export function bulkImportAdminDocuments(
  token: string,
  items: BulkImportItemInput[],
  upsert: boolean
): Promise<BulkImportResult> {
  return requestJson<BulkImportResult>('/api/v1/admin/documents/bulk-import', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ items, upsert })
  });
}

export function rollbackAdminAudit(token: string, auditId: string): Promise<{ rolledBack: boolean; document: CmsDocumentRecord }> {
  return requestJson(`/api/v1/admin/audit/${encodeURIComponent(auditId)}/rollback`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: '{}'
  });
}

export function parseAdminProvisionsPreview(token: string, rawText: string) {
  return requestJson<{
    nodes: Array<{
      index: number;
      parentIndex: number | null;
      level: string;
      code: string;
      heading: string;
      content: string;
      orderIndex: number;
    }>;
    stats: {
      total: number;
      parts: number;
      chapters: number;
      sections: number;
      articles: number;
      clauses: number;
      points: number;
    };
    quality?: {
      passed: boolean;
      grade: 'PASS' | 'WARN_REVIEW' | 'REJECT';
      score: number;
      missingRanges: string[];
      reasons: string[];
      summaryNote: string;
    };
  }>('/api/v1/admin/provisions/parse-preview', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ rawText })
  });
}

export function importAdminDocumentProvisions(
  token: string,
  docId: string,
  rawText: string,
  replaceExisting = true
) {
  return requestJson<{
    documentId: string;
    docNumber: string;
    importedCount: number;
    savedToDatabase: boolean;
    message: string;
    stats: {
      total: number;
      chapters: number;
      sections: number;
      articles: number;
      clauses: number;
      points: number;
    };
  }>(`/api/v1/admin/documents/${encodeURIComponent(docId)}/provisions/import`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ rawText, replaceExisting })
  });
}

export function getLegalDocumentDocxUrl(idOrDocNumber: string): string {
  return `${API_BASE}/api/v1/documents/${encodeURIComponent(idOrDocNumber)}/export-docx`;
}

export function getLegalDocumentDetail(idOrDocNumber: string): Promise<LegalDocument> {
  return requestJson<LegalDocument>(
    `/api/v1/documents/${encodeURIComponent(idOrDocNumber)}`
  );
}

export function fetchAdminDocumentSourceText(token: string, id: string) {
  return requestJson<{ text: string; length: number; sourceUrl: string }>(
    `/api/v1/admin/documents/${encodeURIComponent(id)}/fetch-source-text`,
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: '{}'
    }
  );
}

export function deleteAdminDocument(token: string, id: string) {
  return requestJson<{ deleted: boolean; id: string; docNumber?: string }>(
    `/api/v1/admin/documents/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(token)
    }
  );
}

export function extractAdminDocxText(token: string, base64: string) {
  return requestJson<{ text: string; length: number }>(
    '/api/v1/admin/provisions/extract-docx',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ base64 })
    }
  );
}

export function getLegalDocumentSourceLinks(idOrDocNumber: string) {
  return requestJson<{
    documentId: string;
    docNumber: string;
    sourceName: string;
    sourceUrl: string;
    downloadLinks: Array<{ label: string; url: string; fileType: string }>;
  }>(`/api/v1/documents/${encodeURIComponent(idOrDocNumber)}/source-links`);
}

export function extractAdminDocumentFile(token: string, filename: string, base64: string) {
  return requestJson<{ text: string; length: number; method: string }>(
    '/api/v1/admin/provisions/extract-file',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ filename, base64 })
    }
  );
}

export function compareCustomDiff(payload: {
  leftTitle?: string;
  rightTitle?: string;
  leftText: string;
  rightText: string;
}): Promise<VersionDiffResponse> {
  return requestJson<VersionDiffResponse>('/api/v1/diff/custom', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

// ============================================================
// AUTH PORTAL API CLIENTS (ADMIN / STAFF / USER)
// ============================================================
export type AuthRole = 'ADMIN' | 'STAFF' | 'USER';

export interface AuthUserProfile {
  username: string;
  role: AuthRole;
  displayName: string;
  email?: string | null;
  phone?: string | null;
}

export interface AuthLoginResponse {
  token: string;
  expiresAt: string;
  user: AuthUserProfile;
}

export function loginAuthPortal(payload: {
  username: string;
  password: string;
  portal?: AuthRole;
}): Promise<AuthLoginResponse> {
  return requestJson<AuthLoginResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function registerAuthUser(payload: {
  username: string;
  password: string;
  displayName?: string;
  email?: string;
  phone?: string;
}): Promise<AuthLoginResponse> {
  return requestJson<AuthLoginResponse>('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export interface TodayAiUsageSummary {
  usageDate: string;
  totalRequestsToday: number;
  activeSubjectsCount: number;
  topSubjects: Array<{ subjectKey: string; requestCount: number }>;
  byUsername: Record<string, number>;
}

export interface ManagedUserRecord {
  id: string;
  username: string;
  role: 'STAFF' | 'USER';
  displayName: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  isPro?: boolean;
  proExpiresAt?: string | null;
  proActivatedBy?: string | null;
  aiUsedToday?: number;
}

export function fetchAdminUsers(token: string) {
  return requestJson<{
    items: ManagedUserRecord[];
    total: number;
    billingEnabled?: boolean;
    activeProCount?: number;
    aiUsageSummary?: TodayAiUsageSummary;
  }>('/api/v1/admin/users', {
    headers: adminHeaders(token)
  });
}

export function updateAdminUserProStatus(
  token: string,
  username: string,
  payload: { action: 'grant' | 'revoke'; durationDays?: number }
) {
  return requestJson<{
    ok: boolean;
    subscription: {
      username: string;
      planCode: 'FREE' | 'PRO' | 'PRO_MAX';
      isPro: boolean;
      expiresAt: string | null;
      activatedBy: string | null;
    };
  }>(`/api/v1/admin/users/${encodeURIComponent(username)}/pro`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export function createAdminUser(
  token: string,
  payload: {
    username: string;
    password: string;
    role: 'STAFF' | 'USER';
    displayName?: string;
    email?: string;
    phone?: string;
  }
) {
  return requestJson<ManagedUserRecord>('/api/v1/admin/users', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export function resetAdminUserPassword(token: string, id: string, newPassword: string) {
  return requestJson<ManagedUserRecord>(`/api/v1/admin/users/${encodeURIComponent(id)}/reset-password`, {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ newPassword })
  });
}

export function toggleAdminUserActive(token: string, id: string, isActive: boolean) {
  return requestJson<ManagedUserRecord>(`/api/v1/admin/users/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: adminHeaders(token),
    body: JSON.stringify({ isActive })
  });
}

export function deleteAdminUser(token: string, id: string) {
  return requestJson<{ deleted: boolean; id: string }>(`/api/v1/admin/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: adminHeaders(token)
  });
}

export function fetchAuthMe(token: string): Promise<{
  authenticated: boolean;
  user: AuthUserProfile;
  expiresAt: string;
}> {
  return requestJson('/api/v1/auth/me', {
    headers: { Authorization: `Bearer ${token}` }
  });
}

export function logoutAuthPortal(): Promise<{ ok: boolean }> {
  return requestJson('/api/v1/auth/logout', { method: 'POST', body: '{}' });
}

export function fetchFormDetail(code:string,day:string,caseRoomId?:string) {
  return requestJson<{item:LegalDocTemplateItem;prefillPayload?:Record<string,string>;checks:import('@nlaws/shared-types').BasisCheck[]}>(
    '/api/v1/tools/doc-templates/'+encodeURIComponent(code)+'?day='+encodeURIComponent(day)+(caseRoomId?'&caseRoomId='+encodeURIComponent(caseRoomId):''));
}
export function prefillFormApi(code:string,description:string) {
  return requestJson<{prefillPayload:Record<string,string>}>('/api/v1/ai/form-prefill',{
    method:'POST',body:JSON.stringify({code,description})
  },1);
}

export async function exportFormattedDocx(params: {
  templateCode?: string;
  templateVersion?: number;
  values?: Record<string,string>;
  title?: string;
  content: string;
  watermark?: string;
  filename?: string;
}): Promise<void> {
  const res = await fetch(`${API_BASE}/api/v1/ai/export-docx`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...userAuthHeaders() },
    body: JSON.stringify(params)
  });
  if (!res.ok) {
    throw new Error('Không thể tạo tệp Word (.docx). Vui lòng thử lại.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const { buildDownloadFilename } = await import('./downloadFilename');
  const safeName = buildDownloadFilename(params.filename || params.title, 'docx', 'van-ban-nlaws');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}


export interface SourcePreviewAttachment {
  url: string;
  ext: 'pdf' | 'docx' | 'doc';
  filename: string;
  viewerUrl: string;
}

export interface SourcePreviewResponse {
  kind: 'file' | 'page' | 'fallback';
  sourceUrl: string;
  attachments: SourcePreviewAttachment[];
  textPreview: string;
}

export async function fetchSourcePreview(url: string): Promise<SourcePreviewResponse> {
  const qs = new URLSearchParams({ url });
  return requestJson<SourcePreviewResponse>(`/api/v1/documents/source-preview?${qs.toString()}`);
}


export function updateAdminDocument(
  token: string,
  id: string,
  patch: Partial<BulkImportItemInput>
): Promise<CmsDocumentRecord> {
  return requestJson<CmsDocumentRecord>(`/api/v1/admin/documents/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: adminHeaders(token),
    body: JSON.stringify(patch)
  });
}

export function fetchAdminDocumentProvisionsText(token: string, id: string) {
  return requestJson<{
    documentId: string;
    docNumber: string;
    title: string;
    provisionCount: number;
    text: string;
    source?: 'POSTGRES' | 'R2' | 'NONE';
    r2Status?: 'OK' | 'NOT_FOUND' | 'EMPTY' | 'DISABLED' | 'ERROR';
  }>(`/api/v1/admin/documents/${encodeURIComponent(id)}/provisions/text`, {
    headers: adminHeaders(token)
  });
}

export interface AdminR2MissingItem {
  id: string;
  docNumber: string;
  title: string;
  docType: string;
  sourceName: string;
  sourceUrl: string | null;
  r2Slug: string;
  httpStatus: number;
}

export interface AdminR2AuditResponse {
  r2Enabled: boolean;
  totalCandidates: number;
  checked: number;
  offset: number;
  nextOffset: number;
  missingCount: number;
  missing: AdminR2MissingItem[];
}

export function auditAdminMissingR2Documents(
  token: string,
  opts?: { limit?: number; offset?: number }
) {
  return requestJson<AdminR2AuditResponse>('/api/v1/admin/r2/audit-missing', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({
      limit: opts?.limit ?? 250,
      offset: opts?.offset ?? 0
    })
  });
}

export interface AdminEmbeddingStats {
  pgvectorReady: boolean;
  totalEmbedded: number;
  totalEligible: number;
  coveragePercent: number;
  hasGeminiKey: boolean;
}

export interface AdminEmbeddingSyncResult {
  indexed: number;
  failed: number;
  remaining: number;
  totalEmbedded: number;
  totalEligible: number;
  pgvectorReady: boolean;
  message: string;
}

export function fetchAdminEmbeddingStats(token: string) {
  return requestJson<AdminEmbeddingStats>('/api/v1/admin/embeddings/stats', {
    headers: adminHeaders(token)
  });
}

export function syncAdminEmbeddings(token: string, batchSize = 40) {
  return requestJson<AdminEmbeddingSyncResult>('/api/v1/admin/embeddings/sync', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ batchSize })
  });
}

export type AdminAiProviderId = 'anthropic' | 'openai' | 'gemini' | 'nhub' | 'deepseek';

export interface AdminAiModelHealthItem {
  id: AdminAiProviderId;
  label: string;
  role: string;
  configured: boolean;
  enabled: boolean;
  active: boolean | null;
  model: string;
  endpointHost: string;
  latencyMs: number | null;
  avgLatencyMs: number | null;
  latencyHistory?: number[];
  totalRequests: number;
  successCount: number;
  errorCount: number;
  successRate: number | null;
  lastUsedAt: string | null;
  lastProbeAt: string | null;
  statusText: string;
  error?: string;
}

export interface AdminAiUsageTimelinePoint {
  hour: string;
  anthropic: number;
  openai: number;
  gemini: number;
  nhub?: number;
  deepseek?: number;
  errors: number;
}

export interface AdminAiModelsHealthReport {
  checkedAt: string;
  serverStartedAt?: string;
  preferredProvider: 'auto' | AdminAiProviderId;
  enabledProviders: Record<AdminAiProviderId, boolean>;
  priorityOrder: AdminAiProviderId[];
  activeCount: number;
  configuredCount: number;
  totalRequestsAll: number;
  routingUpdatedBy?: string;
  routingUpdatedAt?: string;
  usageTimeline?: AdminAiUsageTimelinePoint[];
  models: AdminAiModelHealthItem[];
}

export function fetchAdminAiModelsStatus(token: string) {
  return requestJson<AdminAiModelsHealthReport>('/api/v1/admin/ai-status', {
    headers: adminHeaders(token)
  });
}

export function checkAdminAiModelsHealth(token: string) {
  return requestJson<AdminAiModelsHealthReport>('/api/v1/admin/ai-health-check', {
    method: 'POST',
    headers: adminHeaders(token),
    body: '{}'
  });
}

export interface AdminSelfLearningPatternItem {
  id: string;
  patternKey: string;
  layer: number;
  domainTag: string;
  triggerKeywords: string[];
  preferredDocNumbers: string[];
  excludedDocNumbers: string[];
  guidanceNote: string;
  supportCount: number;
  positiveVotes: number;
  negativeVotes: number;
  confidenceScore: number;
  isActive: boolean;
  status: 'CANDIDATE' | 'PROMOTED' | 'DEMOTED' | 'ROLLED_BACK' | 'QUARANTINED';
  updatedBy: string;
  updatedAt: string;
}

export const feedbackReasons = {
  CITATION: 'Trích dẫn sai/hết hiệu lực',
  RELEVANCE: 'Chưa sát tình huống',
  EVIDENCE: 'Thiếu căn cứ'
} as const;

export type FeedbackRating = 'helpful' | 'not_helpful';
export interface AnswerFeedback {
  question: string;
  answerSummary?: string;
  modelUsed?: string;
  citedDocNumbers?: string[];
}

export function sendAiFeedback(input: AnswerFeedback & {
  rating: FeedbackRating;
  reasonCode?: keyof typeof feedbackReasons;
  note?: string;
}) {
  // Một lượt bấm chỉ gửi một POST, tránh cộng phiếu hai lần khi mạng gián đoạn.
  return requestJson<{ recorded: boolean }>('/api/v1/ai/feedback', {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      question: input.question.trim().slice(0, 2000),
      answerSummary: input.answerSummary?.slice(0, 400),
      modelUsed: input.modelUsed?.slice(0, 80),
      citedDocNumbers: [...new Set(input.citedDocNumbers)].filter(n => n && n.length <= 80).slice(0, 15)
    })
  }, 1);
}

export function reviewAiFeedback(token: string, id: string, action: 'APPROVE' | 'DISMISS') {
  return requestJson<{ok:boolean}>(`/api/v1/admin/self-learning/feedback/${encodeURIComponent(id)}/review`, {
    method:'POST', headers:adminHeaders(token), body:JSON.stringify({action})
  }, 1);
}

export interface AdminSelfLearningTelemetryReport {
  pendingFeedback?: Array<{
    id: string;
    question: string;
    summary: string;
    reasonCode: string;
    note: string;
    citedDocs: string[];
    createdAt: string;
  }>;
  version: string;
  engineStatus: 'ACTIVE';
  storageMode: 'POSTGRES' | 'MEMORY';
  totals: {
    totalEvents: number;
    piiMaskedTotal: number;
    quarantinedPiiCount: number;
    activePatterns: number;
    candidatePatterns: number;
    demotedPatterns: number;
    totalFeedback: number;
    positiveFeedback: number;
    negativeFeedback: number;
    satisfactionRatePct: number | null;
  };
  layers: Array<{
    layer: number;
    name: string;
    eventCount: number;
    status: 'OK' | 'WARNING';
  }>;
  patterns: AdminSelfLearningPatternItem[];
  recentEvents: Array<{
    id: string;
    layer: number;
    eventType: string;
    domainTag: string;
    scrubbedQuery: string;
    confidenceScore: number;
    piiMaskedCount: number;
    status: string;
    createdAt: string;
  }>;
}

export function fetchAdminSelfLearningTelemetry(token: string) {
  return requestJson<AdminSelfLearningTelemetryReport>('/api/v1/admin/self-learning/telemetry', {
    headers: adminHeaders(token)
  });
}

export function updateAdminSelfLearningPattern(
  token: string,
  patternId: string,
  action: 'ENABLE' | 'DISABLE' | 'ROLLBACK'
) {
  return requestJson<{ ok: boolean; pattern: AdminSelfLearningPatternItem }>(
    `/api/v1/admin/self-learning/patterns/${encodeURIComponent(patternId)}/governance`,
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ action })
    }
  );
}

export function updateAdminAiRouting(
  token: string,
  payload: {
    preferredProvider?: 'auto' | AdminAiProviderId;
    enabledProviders?: Partial<Record<AdminAiProviderId, boolean>>;
  }
) {
  return requestJson<AdminAiModelsHealthReport>('/api/v1/admin/ai-routing', {
    method: 'PUT',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export interface AdminCleanTitlesResult {
  scanned: number;
  fixedCount: number;
  fixedItems: Array<{ docNumber: string; oldTitle: string; newTitle: string }>;
}

export function adminCleanCorruptedTitles(token: string) {
  return requestJson<AdminCleanTitlesResult>('/api/v1/admin/documents/audit-clean-titles', {
    method: 'POST',
    headers: adminHeaders(token),
    body: '{}'
  });
}

export interface RealDiffDocumentItem {
  docNumber: string;
  title: string;
  docType: string;
  effectiveDate: string;
  provisionCount: number;
}

export function fetchDiffLibraryDocuments() {
  return requestJson<{ items: RealDiffDocumentItem[]; isDemoDataset: boolean }>(
    '/api/v1/diff/library-documents'
  );
}

export function compareLibraryDocuments(leftDocNumber: string, rightDocNumber: string) {
  return requestJson<VersionDiffResponse>('/api/v1/diff/compare-documents', {
    method: 'POST',
    body: JSON.stringify({ leftDocNumber, rightDocNumber })
  });
}

export function fetchDiffLibraryDocumentText(docNumber: string) {
  const qs = new URLSearchParams({ docNumber });
  return requestJson<{
    docNumber: string;
    title: string;
    articleCount: number;
    text: string;
  }>(`/api/v1/diff/library-documents/text?${qs.toString()}`);
}

export function extractDiffUploadedFile(filename: string, base64: string) {
  return requestJson<{
    text: string;
    length: number;
    method: string;
  }>('/api/v1/diff/extract-file', {
    method: 'POST',
    body: JSON.stringify({ filename, base64 })
  });
}

// ============================================================
// CASE ROOM (PHÒNG VỤ VIỆC ĐA TÀI LIỆU — PHÂN HỆ H)
// ============================================================
export type CaseDocCategory =
  | 'CONTRACT'
  | 'ADDENDUM'
  | 'CORRESPONDENCE'
  | 'JUDGMENT'
  | 'EVIDENCE'
  | 'OTHER';

export interface CaseRoomAnalysisResponse {
  caseName: string;
  analyzedAt: string;
  aiMode: 'LLM' | 'FALLBACK';
  modelUsed?: string;
  caseProfile: {
    modeCode: string;
    modeLabel: string;
    rationale: string;
    adaptiveSteps: string[];
  };
  executiveSummary: string;
  documentSummaries: Array<{
    filename: string;
    category: CaseDocCategory;
    categoryLabel: string;
    roleInCase: string;
    keyPoints: string[];
    charCount: number;
  }>;
  timeline: Array<{
    date: string;
    event: string;
    sourceDoc: string;
    legalSignificance: string;
  }>;
  crossConflicts: Array<{
    id: string;
    severity: 'HIGH' | 'MEDIUM' | 'LOW';
    topic: string;
    docA: string;
    excerptA: string;
    docB: string;
    excerptB: string;
    legalImpact: string;
    recommendation: string;
  }>;
  legalMemo: {
    title: string;
    subject: string;
    actionPlan: string[];
    fullText: string;
  };
  citations: Array<{
    docNumber: string;
    docTitle: string;
    provisionCode?: string;
    sourceUrl?: string;
  }>;
  piiRedactionSummary?: {
    enabled: boolean;
    totalMasked: number;
    summaryByType: Record<string, number>;
  };
  disclaimer: string;
}

export function extractCaseRoomFile(filename: string, base64: string) {
  return requestJson<{
    filename: string;
    text: string;
    length: number;
    method: string;
    detectedCategory: CaseDocCategory;
  }>('/api/v1/workspace/case-room/extract-file', {
    method: 'POST',
    body: JSON.stringify({ filename, base64 })
  });
}

export function analyzeCaseRoom(payload: {
  caseName: string;
  clientGoal?: string;
  eventDate?: string;
  redactPii?: boolean;
  documents: Array<{ filename: string; text: string; category?: CaseDocCategory }>;
}) {
  return requestJson<CaseRoomAnalysisResponse>('/api/v1/workspace/case-room/analyze', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export async function exportCaseRoomMemoDocx(payload: {
  title: string;
  content: string;
  filename?: string;
}): Promise<Blob> {
  const res = await fetch(`${API_BASE}/api/v1/workspace/case-room/export-memo-docx`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...userAuthHeaders()
    },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error(`Không thể xuất tệp Word .docx (HTTP ${res.status}).`);
  }
  return await res.blob();
}

// ============================================================
// TRAFFIC ANALYTICS (THEO DÕI LƯU LƯỢNG TRUY CẬP — PHÂN HỆ T)
// ============================================================
export interface TrafficOverviewResponse {
  days: number;
  summary: {
    totalPageviews: number;
    totalSessions: number;
    uniqueVisitors: number;
    newVisitors: number;
    returningVisitors: number;
    returningRatePercent: number;
    avgVisitsPerVisitor: number;
    todaySessions: number;
    todayUniqueVisitors: number;
  };
  dailySeries: Array<{
    date: string;
    sessions: number;
    pageviews: number;
    uniqueVisitors: number;
  }>;
  topSources: Array<{
    source: string;
    sessions: number;
    uniqueVisitors: number;
    percent: number;
  }>;
  topTabs: Array<{
    tabKey: string;
    views: number;
    uniqueVisitors: number;
  }>;
  devices: Array<{
    deviceType: string;
    sessions: number;
    percent: number;
  }>;
  locations: Array<{
    location: string;
    sessions: number;
  }>;
  recentVisitors: Array<{
    visitorShort: string;
    userUsername?: string | null;
    userDisplayName?: string | null;
    userRole?: string | null;
    visitCount: number;
    lastSeen: string;
    lastSource: string;
    lastDevice: string;
    lastLocation: string;
    lastTab: string;
    visitedTabs?: Array<{
      tabKey: string;
      views: number;
      lastAt: string;
    }>;
    recentTrail?: Array<{
      tabKey: string;
      path?: string | null;
      at: string;
    }>;
  }>;
}

export function trackTrafficVisit(
  payload: {
    visitorId: string;
    sessionId: string;
    eventType: 'SESSION_START' | 'TAB_VIEW';
    tabKey: string;
    path?: string;
    referrer?: string;
    utmSource?: string;
  },
  token?: string
) {
  try {
    let authToken = token;
    if (!authToken && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('nlaws_auth_session');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (typeof parsed?.token === 'string' && parsed.token) {
            authToken = parsed.token;
          }
        }
      } catch {
        // ignore
      }
    }
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }
    fetch(`${API_BASE}/api/v1/analytics/visit`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      keepalive: true
    }).catch(() => {});
  } catch {
    // non-blocking
  }
}

export type SystemLogLevel = 'INFO' | 'WARN' | 'ERROR';
export type SystemLogSource = 'HTTP' | 'CONSOLE' | 'SYSTEM';

export interface SystemLogEntry {
  id: number;
  at: string;
  level: SystemLogLevel;
  source: SystemLogSource;
  message: string;
  method?: string;
  path?: string;
  statusCode?: number;
  durationMs?: number;
}

export interface SystemLogsResponse {
  database: {
    connected: boolean;
  };
  runtime: {
    startedAt: string;
    uptimeSec: number;
    nodeVersion: string;
    platform: string;
    hostname: string;
    pid: number;
    cpuCount: number;
    loadAvg: [number, number, number];
    memory: {
      rssMb: number;
      heapUsedMb: number;
      heapTotalMb: number;
      externalMb: number;
      hostTotalMb: number;
      hostFreeMb: number;
    };
  };
  stats: {
    totalBuffered: number;
    maxCapacity: number;
    infoCount: number;
    warnCount: number;
    errorCount: number;
    lastErrorAt: string | null;
  };
  entries: SystemLogEntry[];
}

export function fetchAdminSystemLogs(
  token: string,
  params?: {
    level?: 'ALL' | SystemLogLevel;
    source?: 'ALL' | SystemLogSource;
    search?: string;
    limit?: number;
  }
) {
  const qs = new URLSearchParams();
  if (params?.level && params.level !== 'ALL') qs.set('level', params.level);
  if (params?.source && params.source !== 'ALL') qs.set('source', params.source);
  if (params?.search) qs.set('search', params.search);
  if (params?.limit) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<SystemLogsResponse>(`/api/v1/admin/system-logs${suffix}`, {
    headers: { Authorization: `Bearer ${token}`, 'x-admin-secret': token }
  });
}

export function clearAdminSystemLogs(token: string) {
  return requestJson<{ ok: boolean }>('/api/v1/admin/system-logs', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}`, 'x-admin-secret': token }
  });
}

export interface AdminCacheRefreshResponse {
  ok: boolean;
  docCount: number;
  r2CacheCleared?: number;
  isDemoDataset: boolean;
  cacheVersion: number;
  durationMs: number;
}

export interface AdminSystemHealthCheckResponse {
  checkedAt: string;
  database: { connected: boolean; latencyMs: number };
  r2: { configured: boolean; reachable: boolean; latencyMs: number; sampleDocNumber: string | null };
  ai: { activeProvidersCount: number; activeProviders: string[]; priorityOrder: string[] };
  cache: { cacheVersion: number; warmedDocs: number };
}

export function refreshAdminLegalCache(token: string) {
  return requestJson<AdminCacheRefreshResponse>('/api/v1/admin/cache/refresh', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'x-admin-secret': token }
  });
}


export interface OracleHistoryPoint {
  ts: number;
  timeLabel: string;
  cpuPct: number;
  ramPct: number;
  dbLatencyMs: number;
}

export interface OraclePm2Process {
  name: string;
  status: string;
  pid: number;
  cpu: number;
  memoryMb: number;
  restarts: number;
  uptimeSec: number;
}

export interface OracleTelemetrySnapshot {
  capturedAt: string;
  serverTimeVn: string;
  host: {
    hostname: string;
    platform: string;
    arch: string;
    kernel: string;
    nodeVersion: string;
    pid: number;
    osUptimeSec: number;
    processUptimeSec: number;
  };
  cpu: {
    usedPct: number;
    cores: number;
    model: string;
    loadAvg: [number, number, number];
  };
  ram: {
    usedPct: number;
    totalMb: number;
    usedMb: number;
    availMb: number;
    cachedMb: number;
    swapTotalMb: number;
    swapUsedMb: number;
    processRssMb: number;
    processHeapUsedMb: number;
    processHeapTotalMb: number;
  };
  disk: {
    ok: boolean;
    mount: string;
    totalGb: number;
    usedGb: number;
    availGb: number;
    usedPct: number;
  };
  database: {
    connected: boolean;
    latencyMs: number;
    version: string;
    sizeMb: number;
    activeConnections: number;
    totalConnections: number;
    counts: {
      legalDocuments: number | null;
      dlplDatasets: number | null;
      users: number | null;
      paidOrders: number | null;
    };
  };
  pm2: OraclePm2Process[];
  vercel: {
    configured: boolean;
    ok: boolean;
    name: string;
    state: string;
    url: string;
    inspectorUrl: string;
    commitMsg: string;
    createdAt: number | null;
    error?: string;
  };
  ops: {
    telegramConfigured: boolean;
    vercelConfigured: boolean;
    r2Configured: boolean;
    cacheVersion: number;
    healthMonitorStatus: string;
  };
  history: OracleHistoryPoint[];
}

export type OracleOpsActionType =
  | 'refresh_cache'
  | 'telegram_test'
  | 'backup_pg_r2'
  | 'pm2_reload_api'
  | 'clear_logs';

export interface OracleOpsActionResponse {
  ok: boolean;
  action: OracleOpsActionType;
  message: string;
  output?: string;
  durationMs?: number;
}

export function fetchAdminOracleTelemetry(token: string) {
  return requestJson<OracleTelemetrySnapshot>('/api/v1/admin/oracle-telemetry', {
    headers: { Authorization: `Bearer ${token}`, 'x-admin-secret': token }
  });
}

export function runAdminOracleAction(token: string, action: OracleOpsActionType) {
  return requestJson<OracleOpsActionResponse>('/api/v1/admin/oracle-action', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify({ action })
  });
}

export function runAdminSystemHealthCheck(token: string) {
  return requestJson<AdminSystemHealthCheckResponse>('/api/v1/admin/system-health-check', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'x-admin-secret': token }
  });
}

export function fetchAdminTrafficAnalytics(token: string, days = 30) {
  return requestJson<TrafficOverviewResponse>(`/api/v1/admin/analytics/traffic?days=${days}`, {
    headers: { Authorization: `Bearer ${token}`, 'x-admin-secret': token }
  });
}

export interface SiteUiModuleOverride {
  label?: string;
  description?: string;
}

export interface SiteUiGroupOverride {
  label?: string;
  shortLabel?: string;
}

export interface SiteUiConfig {
  branding: {
    brandName: string;
    brandBadge: string;
    brandTagline: string;
    pageTitle: string;
    searchPlaceholder: string;
    sidebarFooterTitle: string;
    sidebarFooterDesc: string;
  };
  announcement: {
    enabled: boolean;
    text: string;
    tone: 'info' | 'success' | 'warning';
    linkText: string;
    linkUrl: string;
  };
  theme: {
    accentColor: string;
    sidebarBgFrom: string;
    sidebarBgTo: string;
    showHeaderAccentBar: boolean;
  };
  footer: {
    orgTitle: string;
    orgDescription: string;
    supportEmail: string;
    businessEmail: string;
    zaloLabel: string;
    zaloUrl: string;
    copyright: string;
    rightBadge: string;
  };
  maintenance: {
    enabled: boolean;
    title: string;
    message: string;
    estimatedReturn: string;
    showIntro: boolean;
    introVideoUrl: string;
  };
  navGroups: Record<string, SiteUiGroupOverride>;
  modules: Record<string, SiteUiModuleOverride>;
  updatedAt?: string;
  updatedBy?: string;
}

export function fetchPublicUiConfig() {
  return requestJson<SiteUiConfig>('/api/v1/ui-config');
}

export function saveAdminUiConfig(token: string, config: SiteUiConfig) {
  return requestJson<SiteUiConfig>('/api/v1/admin/ui-config', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify(config)
  });
}

export function resetAdminUiConfig(token: string) {
  return requestJson<SiteUiConfig>('/api/v1/admin/ui-config/reset', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    }
  });
}

export type VnStandardCode = 'ND30' | 'TT68' | 'HD05';

export interface VnDocTypeItem {
  code: string;
  name: string;
  abbr: string;
  group: string;
  hint?: string;
}

export interface VnStandardCatalog {
  code: VnStandardCode;
  title: string;
  regulation: string;
  count: number;
  groups: Array<{
    groupName: string;
    items: VnDocTypeItem[];
  }>;
}

export interface StandardDraftResult {
  standard: VnStandardCode;
  standardLabel: string;
  docTypeCode: string;
  docTypeName: string;
  title: string;
  contentMarkdown: string;
  aiEnhanced: boolean;
  modelUsed?: string;
  aiStatusNote?: string;
  rulesApplied: string[];
  citedLaws?: string[];
}

export interface DocxGlobalCheckItem {
  code: string;
  label: string;
  status: 'PASS' | 'FAIL' | 'INFO';
  detail: string;
  regulation: string;
}

export interface ParagraphHighlight {
  kind: 'FORMAT' | 'SPELLING' | 'STYLE';
  snippet: string;
  message: string;
  suggestion: string;
}

export interface AnnotatedParagraph {
  index: number;
  text: string;
  highlights: ParagraphHighlight[];
}

export interface FormatCheckResult {
  detectedStandard: VnStandardCode;
  standardLabel: string;
  filename?: string;
  summary: {
    totalIssues: number;
    formatIssues: number;
    spellingIssues: number;
    styleIssues: number;
  };
  globalChecks: DocxGlobalCheckItem[];
  annotatedParagraphs: AnnotatedParagraph[];
  originalText: string;
  normalizedContent: string;
  aiPolished: boolean;
}

export function fetchVnStandardCatalogs() {
  return requestJson<{ standards: VnStandardCatalog[] }>('/api/v1/ai/vn-standards');
}

export function generateStandardizedDraftAi(payload: {
  standard: VnStandardCode;
  docTypeCode: string;
  parentAgency?: string;
  issuingAgency: string;
  agencyAbbr?: string;
  location?: string;
  signerTitle?: string;
  signerName?: string;
  recipient?: string;
  subject: string;
  bodyNotes?: string;
  useAiBody?: boolean;
  rigorMode?: 'DEEP' | 'AUTO' | 'STANDARD';
  templateCode?: string;
}) {
  return requestJson<StandardDraftResult>('/api/v1/ai/draft-standard', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function checkAndNormalizeFormatAi(payload: {
  standard?: 'AUTO' | VnStandardCode;
  rawText?: string;
  filename?: string;
  fileBase64?: string;
  useAiPolish?: boolean;
}) {
  return requestJson<FormatCheckResult>('/api/v1/ai/format-check', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

// ============================================================
// BÁO ĐIỆN TỬ PHÁP LUẬT, THỜI SỰ & HOT RESEARCH
// ============================================================
export type LegalNewsCategory =
  | 'THOI_SU_PHAP_LUAT'
  | 'TIN_HOT'
  | 'HOT_RESEARCH'
  | 'CHINH_SACH_MOI'
  | 'PHAN_TICH_CHUYEN_SAU';

export type LegalNewsOrigin = 'AUTO_FEED' | 'MANUAL';
export type LegalNewsStatus = 'PUBLISHED' | 'DRAFT';

export interface LegalNewsArticle {
  id: string;
  title: string;
  slug: string;
  summary: string;
  content: string;
  category: LegalNewsCategory;
  tags: string[];
  coverImageUrl: string;
  sourceName: string;
  sourceUrl: string;
  authorName: string;
  isFeatured: boolean;
  isPinned: boolean;
  origin: LegalNewsOrigin;
  status: LegalNewsStatus;
  viewsCount: number;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface LegalNewsListResponse {
  items: LegalNewsArticle[];
  featured: LegalNewsArticle | null;
  hotItems: LegalNewsArticle[];
  hotResearchTopics: Array<{ label: string; query: string; badge?: string }>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  lastSyncedAt: string | null;
}

export interface LegalNewsSyncResult {
  fetched: number;
  inserted: number;
  skipped: number;
  sources: Array<{ name: string; fetched: number; error?: string }>;
  syncedAt: string;
}

export interface UpsertLegalNewsPayload {
  title: string;
  summary?: string;
  content?: string;
  category?: LegalNewsCategory;
  tags?: string[] | string;
  coverImageUrl?: string;
  sourceName?: string;
  sourceUrl?: string;
  authorName?: string;
  isFeatured?: boolean;
  isPinned?: boolean;
  status?: LegalNewsStatus;
}

export const LEGAL_NEWS_CATEGORY_LABELS: Record<LegalNewsCategory, string> = {
  THOI_SU_PHAP_LUAT: 'Thời sự pháp luật',
  TIN_HOT: 'Tin nóng',
  HOT_RESEARCH: 'Hot Research',
  CHINH_SACH_MOI: 'Chính sách mới',
  PHAN_TICH_CHUYEN_SAU: 'Phân tích chuyên sâu'
};

export function fetchPublicLegalNews(params?: {
  category?: string;
  keyword?: string;
  page?: number;
  pageSize?: number;
}) {
  const sp = new URLSearchParams();
  if (params?.category && params.category !== 'ALL') sp.set('category', params.category);
  if (params?.keyword) sp.set('keyword', params.keyword);
  if (params?.page) sp.set('page', String(params.page));
  if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
  const qs = sp.toString();
  return requestJson<LegalNewsListResponse>(`/api/v1/news${qs ? `?${qs}` : ''}`);
}

export function fetchPublicLegalNewsDetail(id: string) {
  return requestJson<LegalNewsArticle>(`/api/v1/news/${encodeURIComponent(id)}`);
}

export function fetchAdminLegalNews(
  token: string,
  params?: { category?: string; keyword?: string; origin?: string; page?: number; pageSize?: number }
) {
  const sp = new URLSearchParams();
  if (params?.category && params.category !== 'ALL') sp.set('category', params.category);
  if (params?.keyword) sp.set('keyword', params.keyword);
  if (params?.origin && params.origin !== 'ALL') sp.set('origin', params.origin);
  if (params?.page) sp.set('page', String(params.page));
  if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
  const qs = sp.toString();
  return requestJson<LegalNewsListResponse>(`/api/v1/admin/news${qs ? `?${qs}` : ''}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    }
  });
}

export function createAdminLegalNews(token: string, payload: UpsertLegalNewsPayload) {
  return requestJson<LegalNewsArticle>('/api/v1/admin/news', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify(payload)
  });
}

export function updateAdminLegalNews(token: string, id: string, payload: Partial<UpsertLegalNewsPayload>) {
  return requestJson<LegalNewsArticle>(`/api/v1/admin/news/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify(payload)
  });
}

export function deleteAdminLegalNews(token: string, id: string) {
  return requestJson<{ deleted: boolean; id: string }>(`/api/v1/admin/news/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    }
  });
}

export type NewsSyncContentMode = 'AUTO_SMART' | 'FULL_ORIGINAL' | 'AI_REWRITE';

export function syncAdminLegalNews(token: string, contentMode: NewsSyncContentMode = 'AUTO_SMART') {
  return requestJson<LegalNewsSyncResult>('/api/v1/admin/news/sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify({ contentMode })
  });
}

export interface HotSearchBlueprintSummary {
  key: string;
  title: string;
  category: LegalNewsCategory;
  hotKeywords: string[];
  searchIntent: string;
}

export interface LegalNewsSchedulerStatus {
  enabled: boolean;
  scheduleLabel: string;
  cronUtc: string;
  timezone: string;
  currentVietnamTime: string;
  lastDailyRunDateVn: string | null;
  lastDailyRunAt: string | null;
  lastDailySummary: string | null;
  hotBlueprintsCount: number;
  blueprints: HotSearchBlueprintSummary[];
}

export type HotArticleGenerationMode =
  | 'SEO_LEGAL_GUIDE'
  | 'QUOTE_AND_COMMENT'
  | 'REWRITE_ORIGINAL'
  | 'VIRAL_SHORT_60S';

export type HotArticleEditorialTone = 'SHARP_VIRAL' | 'BALANCED_EXPERT' | 'FRIENDLY_60S';

export interface GenerateHotNewsResponse {
  article: LegalNewsArticle;
  usedAi: boolean;
  modelUsed: string;
  hotTopicPicked: string;
  mode?: HotArticleGenerationMode;
  sourceResolvedName?: string;
}

export interface DailyNewsJobResponse {
  skippedAlreadyRanToday: boolean;
  dateVn: string;
  rssSync: LegalNewsSyncResult | null;
  generatedArticle: LegalNewsArticle | null;
  summary: string;
}

export function fetchAdminNewsSchedulerStatus(token: string) {
  return requestJson<LegalNewsSchedulerStatus>('/api/v1/admin/news/scheduler-status', {
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    }
  });
}

export function generateAdminHotNewsArticle(
  token: string,
  payload?: {
    topic?: string;
    category?: LegalNewsCategory;
    publishImmediately?: boolean;
    inspireFromRecentNews?: boolean;
    mode?: HotArticleGenerationMode;
    sourceArticleId?: string;
    sourceUrl?: string;
    sourceRawText?: string;
    sourceName?: string;
    editorialTone?: HotArticleEditorialTone;
  }
) {
  return requestJson<GenerateHotNewsResponse>('/api/v1/admin/news/generate-hot-article', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify(payload || {})
  });
}

export function runAdminDailyNewsJob(
  token: string,
  payload?: {
    force?: boolean;
    generateAiArticle?: boolean;
  }
) {
  return requestJson<DailyNewsJobResponse>('/api/v1/admin/news/run-daily-job', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify(payload || { force: true, generateAiArticle: true })
  });
}

export interface DocumentAiBriefResult {
  documentId: string;
  docNumber: string;
  headline: string;
  commentaryLead: string;
  whoIsAffected: string[];
  whatChanged: string[];
  actionsNeeded: string[];
  commentaryBody: string;
  citations: Array<{ label: string; url: string }>;
  aiGenerated: boolean;
  modelUsed?: string;
  generatedAt: string;
}

export function fetchDocumentAiBrief(idOrDocNumber: string) {
  return requestJson<DocumentAiBriefResult>(
    `/api/v1/documents/${encodeURIComponent(idOrDocNumber)}/ai-brief`,
    { method: 'POST', body: JSON.stringify({}) }
  );
}


export interface AiLawOverrideRule {
  id: string;
  oldLaw: string;
  newLaw: string;
  effectiveDate: string;
  summary: string;
  enabled: boolean;
}

export interface LegalRuntimeConfig {
  pit: {
    legalBasis: string;
    effectiveFrom: string;
    selfDeduction: number;
    dependentDeduction: number;
    bracketSystem: '5_BAC_2026' | '7_BAC_LEGACY';
    baseSalary: number;
    regionMinWage: {
      1: number;
      2: number;
      3: number;
      4: number;
    };
  };
  commercialPenaltyCapPercent: number;
  aiLawOverrides: AiLawOverrideRule[];
  updatedAt?: string;
  updatedBy?: string;
}

export function fetchLegalRuntimeConfig() {
  return requestJson<LegalRuntimeConfig>('/api/v1/legal-runtime-config');
}

export function saveAdminLegalRuntimeConfig(token: string, config: LegalRuntimeConfig) {
  return requestJson<LegalRuntimeConfig>('/api/v1/admin/legal-runtime-config', {
    method: 'PUT',
    headers: { 'x-admin-secret': token },
    body: JSON.stringify(config)
  });
}

export function resetAdminLegalRuntimeConfig(token: string) {
  return requestJson<LegalRuntimeConfig>('/api/v1/admin/legal-runtime-config/reset', {
    method: 'POST',
    headers: { 'x-admin-secret': token },
    body: JSON.stringify({})
  });
}

export interface SuggestedLawOverride {
  oldLaw: string;
  newLaw: string;
  effectiveDate: string;
  summary: string;
  reason: string;
  matchedInLibrary: boolean;
}

export function suggestAdminLawOverrides(token: string, focusTopic?: string) {
  return requestJson<{
    suggestions: SuggestedLawOverride[];
    scannedDocs: number;
    modelUsed?: string;
  }>('/api/v1/admin/legal-runtime-config/suggest-overrides', {
    method: 'POST',
    headers: { 'x-admin-secret': token },
    body: JSON.stringify({ focusTopic })
  });
}

// =========================================================================
// CỤM QUẢN LÝ VĂN BẢN PHÁP LUẬT & TỰ NỐI QUAN HỆ (LEGAL CLUSTERS)
// =========================================================================

export type ClusterMemberRole =
  | 'ROOT'
  | 'REPLACE'
  | 'AMEND'
  | 'DETAIL'
  | 'GUIDE'
  | 'CONSOLIDATE'
  | 'RELATED'
  | 'SUPERSEDED';

export interface LegalClusterMember {
  docNumber: string;
  docId?: string;
  title?: string;
  docType?: string;
  validityStatus?: string;
  effectiveDate?: string;
  role: ClusterMemberRole;
  note?: string;
  relationSource?: 'AUTO_TITLE' | 'AUTO_TEXT' | 'DB_RELATION' | 'MANUAL';
}

export interface LegalCluster {
  id: string;
  slug: string;
  name: string;
  field: string;
  description: string;
  rootDocNumber: string | null;
  members: LegalClusterMember[];
  autoGenerated: boolean;
  updatedBy?: string;
  updatedAt: string;
}

export interface AdminClustersResponse {
  clusters: LegalCluster[];
  stats: {
    totalClusters: number;
    manualClusters: number;
    autoClusters: number;
    totalClusteredDocs: number;
    totalRelationsInDb: number;
  };
}

export interface AutoSyncClustersResult {
  scannedDocs: number;
  detectedRelations: number;
  createdRelations: number;
  skippedExistingRelations: number;
  totalRelationsInDb: number;
  totalClusters: number;
  autoClustersUpdated: number;
  manualClustersPreserved: number;
  totalClusteredDocs: number;
  clusters: LegalCluster[];
}

export function fetchPublicClusters(q?: string) {
  const qs = q ? `?q=${encodeURIComponent(q)}` : '';
  return requestJson<{ clusters: LegalCluster[]; total: number }>(`/api/v1/clusters${qs}`);
}

export function fetchClustersByDocument(docNumber: string) {
  return requestJson<{ docNumber: string; clusters: LegalCluster[] }>(
    `/api/v1/clusters/by-document?docNumber=${encodeURIComponent(docNumber)}`
  );
}

export function fetchAdminClusters(token: string) {
  return requestJson<AdminClustersResponse>('/api/v1/admin/clusters', {
    headers: adminHeaders(token)
  });
}

export interface AdminJobLogEntry {
  ts: string;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

export interface AdminJobSnapshot<TResult = unknown> {
  jobId: string;
  jobType: string;
  moduleLabel: string;
  title: string;
  actor: string;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
  phase: string;
  current: number;
  total: number;
  percent: number;
  currentItem: string;
  logs: AdminJobLogEntry[];
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  elapsedMs: number;
  result?: TResult;
  error?: string;
}

export function fetchAdminJobs(token: string) {
  return requestJson<{ ok: boolean; activeCount: number; jobs: AdminJobSnapshot[] }>('/api/v1/admin/jobs', {
    headers: adminHeaders(token)
  });
}

export function fetchAdminJobById<TResult = unknown>(token: string, jobId: string) {
  return requestJson<{ ok: boolean; job: AdminJobSnapshot<TResult> }>(
    `/api/v1/admin/jobs/${encodeURIComponent(jobId)}`,
    {
      headers: adminHeaders(token)
    }
  );
}

export function runAdminAutoSyncClusters(token: string) {
  return requestJson<AutoSyncClustersResult>('/api/v1/admin/clusters/auto-sync', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({})
  });
}

export function startAdminAutoSyncClustersAsync(token: string) {
  return requestJson<{ ok: boolean; async: boolean; reused?: boolean; jobId: string; job: AdminJobSnapshot<AutoSyncClustersResult> }>(
    '/api/v1/admin/clusters/auto-sync',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ async: true })
    }
  );
}

export function saveAdminCluster(
  token: string,
  payload: {
    id?: string;
    name: string;
    field?: string;
    description?: string;
    rootDocNumber?: string | null;
    members: Array<{
      docNumber: string;
      role: ClusterMemberRole;
      note?: string;
      relationSource?: LegalClusterMember['relationSource'];
    }>;
  }
) {
  if (payload.id) {
    return requestJson<LegalCluster>(
      `/api/v1/admin/clusters/${encodeURIComponent(payload.id)}`,
      {
        method: 'PUT',
        headers: adminHeaders(token),
        body: JSON.stringify(payload)
      }
    );
  }
  return requestJson<LegalCluster>('/api/v1/admin/clusters', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export function deleteAdminCluster(token: string, id: string) {
  return requestJson<{ deleted: boolean; id: string }>(
    `/api/v1/admin/clusters/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(token)
    }
  );
}

export function createAdminDocumentRelation(
  token: string,
  payload: {
    sourceDocNumber: string;
    targetDocNumber: string;
    relationType:
      | 'AMEND'
      | 'SUPPLEMENT'
      | 'REPLACE'
      | 'SUSPEND'
      | 'CORRECT'
      | 'REPEAL'
      | 'GUIDE'
      | 'DETAIL'
      | 'CONSOLIDATE'
      | 'RELATED';
    legalBasisText: string;
    effectiveDate?: string | null;
  }
) {
  return requestJson<any>('/api/v1/admin/relations', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

// ============================================================
// KIỂM TOÁN & SỬA LỖI KHO DỮ LIỆU LUẬT (DATA AUDIT + AI VERIFY)
// ============================================================
export type AuditIssueCategory =
  | 'MISMATCH_SUSPECT'
  | 'BAD_TITLE'
  | 'EMPTY_OR_SHORT'
  | 'DUPLICATE_NUMBER'
  | 'MISSING_ARTICLES'
  | 'TEXT_CORRUPTION';

export interface AuditAiVerdict {
  evidence?:string;
  status: 'MATCH' | 'MISMATCH' | 'UNNAMED' | 'GARBAGE';
  confidence: number;
  detectedTitle: string;
  detectedDocNumber?: string;
  explanation: string;
}

export interface AuditDocumentItem {
  id: string;
  docNumber: string;
  title: string;
  cleanedTitleSuggestion?: string;
  docType: string;
  field: string;
  workflowStatus: string;
  validityStatus: string;
  provisionCount: number;
  totalChars: number;
  categories: AuditIssueCategory[];
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  reason: string;
  overlapScore: number;
  samplePreview: string;
  missingArticleNumbers?: number[];
  storageSource?: 'PG' | 'R2';
  rawArticleCount?: number;
  healedArticleCount?: number;
  expectedArticleCount?: number;
  duplicateArticleCodes?: string[];
  canAutoHealDb?: boolean;
  aiVerdict?: AuditAiVerdict;
}

export interface DataAuditSummary {
  totalDocuments: number;
  healthyCount: number;
  issueTotalCount: number;
  mismatchSuspectCount: number;
  badTitleCount: number;
  emptyOrShortCount: number;
  duplicateNumberCount: number;
  missingArticlesCount?: number;
  textCorruptionCount?: number;
  r2DeepScannedCount?: number;
  r2Coverage?: {enabled:boolean;noProvisions:number;attempted:number;missing?:number;limited?:number;failed?:number};
  demoAudit?: boolean;
  approvedWithIssuesCount: number;
}

export interface DataAuditResponse {
  summary: DataAuditSummary;
  items: AuditDocumentItem[];
  scannedAt: string;
}

export function fetchAdminDataAudit(token: string) {
  return requestJson<DataAuditResponse>('/api/v1/admin/data-audit', {
    headers: adminHeaders(token)
  });
}

export function evaluateAuditSample(token:string,mode:import('@nlaws/shared-types').AuditMode,docIds?:string[],cohort?:{run:string;manifest:string;batch:number}){
  return requestJson<import('@nlaws/shared-types').AuditRun>('/api/v1/admin/data-audit/evaluate',{
    method:'POST',headers:adminHeaders(token),body:JSON.stringify({mode,cohort,docIds:mode==='SELECTED'?docIds:undefined})
  });
}

export function runAdminDataAuditAiVerify(token: string, docIds: string[]) {
  return requestJson<{
    verdicts: Record<string, AuditAiVerdict>;
    checkedCount: number;
    providerNote: string;
  }>('/api/v1/admin/data-audit/ai-verify', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({ docIds })
  });
}

export function runAdminFixBadTitles(token: string, docIds?: string[]) {
  return requestJson<{ fixedCount: number }>('/api/v1/admin/data-audit/fix-titles', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(docIds && docIds.length > 0 ? { docIds } : {})
  });
}

export function runAdminQuarantineDocs(
  token: string,
  docIds: string[],
  targetStatus: 'IN_REVIEW' | 'DRAFT' = 'IN_REVIEW'
) {
  return requestJson<{ quarantinedCount: number; embeddingsCleared: number }>(
    '/api/v1/admin/data-audit/quarantine',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ docIds, targetStatus })
    }
  );
}

export function applyAdminAuditTitleFix(
  token: string,
  payload: { docId: string; newTitle: string; newDocNumber?: string }
) {
  return requestJson<{ updated: boolean; title: string; docNumber?: string }>(
    '/api/v1/admin/data-audit/apply-fix',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(payload)
    }
  );
}

export interface HealDocumentProvisionsResult {
  documentId: string;
  docNumber: string;
  beforeArticleCount: number;
  afterArticleCount: number;
  totalProvisionsWritten: number;
}

export interface BatchHealDocumentsResult {
  totalRequested: number;
  healedCount: number;
  failedCount: number;
  results: Array<{
    documentId: string;
    docNumber: string;
    ok: boolean;
    beforeArticleCount?: number;
    afterArticleCount?: number;
    error?: string;
  }>;
}

export function startAdminFullDeepAudit(token: string, opts?: { autoHealPg?: boolean }) {
  return requestJson<{ job: AdminJobSnapshot<DataAuditResponse> }>(
    '/api/v1/admin/data-audit/deep-scan',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ autoHealPg: opts?.autoHealPg ?? false })
    }
  );
}

export function fetchAdminLatestDeepAudit(token: string) {
  return requestJson<{
    result: DataAuditResponse | null;
    activeJob: AdminJobSnapshot<DataAuditResponse> | null;
  }>('/api/v1/admin/data-audit/deep-scan/latest', {
    headers: {
      Authorization: `Bearer ${token}`
    }
  });
}

export function healAdminDocumentsBatchInDb(token: string, docIds: string[]) {
  return requestJson<BatchHealDocumentsResult>(
    '/api/v1/admin/data-audit/heal-db-batch',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ docIds })
    }
  );
}

export function healAdminDocumentProvisionsInDb(token: string, docId: string) {
  return requestJson<HealDocumentProvisionsResult>(
    '/api/v1/admin/data-audit/heal-db',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ docId })
    }
  );
}

export interface PatchMissingArticleResult {
  documentId: string;
  docNumber: string;
  articleNumber: number;
  insertedNodesCount: number;
  replacedExisting: boolean;
  totalArticlesAfter: number;
  remainingMissingArticles: number[];
}

export function patchAdminMissingArticle(
  token: string,
  payload: {
    docId: string;
    articleNumber: number;
    heading?: string;
    rawContent: string;
    overwriteIfExists?: boolean;
  }
) {
  return requestJson<PatchMissingArticleResult>(
    '/api/v1/admin/data-audit/patch-missing-article',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(payload)
    }
  );
}

// ============================================================
// PHASE 3.1: DÒNG THỜI GIAN HIỆU LỰC & BÙ CĂN CỨ BAN HÀNH
// ============================================================
export type TimelineEventKind =
  | 'ISSUED'
  | 'EFFECTIVE'
  | 'EXPIRY'
  | 'AMENDED_BY'
  | 'AMENDS'
  | 'REPLACED_BY'
  | 'REPLACES'
  | 'REPEALED_BY'
  | 'GUIDED_BY'
  | 'DETAILED_BY'
  | 'CONSOLIDATED_BY'
  | 'RELATED';

export interface DocumentTimelineEvent {
  id: string;
  date: string;
  kind: TimelineEventKind;
  label: string;
  summary: string;
  isCurrentDoc: boolean;
  docId?: string;
  docNumber: string;
  docTitle: string;
  validityStatus?: string;
  canCompare: boolean;
}

export interface DocumentTimelineResponse {
  documentId: string;
  docNumber: string;
  title: string;
  validityStatus: string;
  hasPreamble: boolean;
  summary: {
    totalEvents: number;
    amendCount: number;
    replaceCount: number;
    guideCount: number;
  };
  events: DocumentTimelineEvent[];
}

export interface PreambleCoverageStats {
  totalDocs: number;
  withPreambleCount: number;
  missingPreambleCount: number;
  coveragePercent: number;
  dlplConfigured: boolean;
  sampleMissing: Array<{
    id: string;
    docNumber: string;
    title: string;
    docType: string;
    issueDate: string;
  }>;
}

export function fetchDocumentTimeline(idOrNumber: string) {
  return requestJson<DocumentTimelineResponse>(
    `/api/v1/documents/${encodeURIComponent(idOrNumber)}/timeline`
  );
}

export function fetchDocumentValidityAtDate(idOrNumber: string, asOf: string) {
  return requestJson<{
    asOfDate: string;
    documentStatusAtDate: import('@nlaws/shared-types').ValidityStatus;
    explanation: string;
    partialDates?:Array<{text:string}>;
    provisionStatuses?:Array<{provisionId:string;statusAtDate:import('@nlaws/shared-types').ValidityStatus}>;
    effectiveDate?: string;
    expiryDate?: string | null;
  }>(
    `/api/v1/documents/${encodeURIComponent(idOrNumber)}/validity?asOf=${encodeURIComponent(asOf)}&verifyAi=0`
  );
}

export function fetchAdminPreambleStatus(token: string) {
  return requestJson<PreambleCoverageStats>('/api/v1/admin/data-audit/preamble-status', {
    headers: adminHeaders(token)
  });
}

export function startAdminPreambleBackfill(
  token: string,
  payload: { limit?: number; dryRun?: boolean; docNumbers?: string[] } = {}
) {
  return requestJson<{ job: AdminJobSnapshot }>('/api/v1/admin/data-audit/backfill-preamble', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export interface ReplacedHtmlDocItem {
  id: string;
  docNumber: string;
  title: string;
  portal: 'XAYDUNGCHINHSACH' | 'VBPL';
  newUrl: string;
  provisionsCount: number;
  articlesCount: number;
  preambleRecovered: boolean;
}

export interface UnreplaceableDocItem {
  id: string;
  docNumber: string;
  title: string;
  category: string;
  reason: string;
  quarantined: boolean;
}

export interface AutoCleanPipelineResult {
  dryRun: boolean;
  titlesFixed: number;
  brokenChecked: number;
  replacedByHtml: number;
  upgradedHtmlUrls: number;
  preamblesRecovered: number;
  clustersSynced: boolean;
  quarantinedCount: number;
  replacedDocs: ReplacedHtmlDocItem[];
  unreplaceableDocs: UnreplaceableDocItem[];
}

export function startAdminAutoCleanPipeline(
  token: string,
  payload: { limit?: number; dryRun?: boolean; autoQuarantine?: boolean } = {}
): Promise<{ job: AdminJobSnapshot<AutoCleanPipelineResult> }> {
  return requestJson<{ job: AdminJobSnapshot<AutoCleanPipelineResult> }>(
    '/api/v1/admin/data-audit/auto-clean-pipeline',
    {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify(payload)
    }
  );
}

export function startAdminCleanHtmlSourceUpgrade(
  token: string,
  payload: { limit?: number; dryRun?: boolean; docNumbers?: string[] } = {}
) {
  return requestJson<{ job: AdminJobSnapshot }>('/api/v1/admin/data-audit/upgrade-html-sources', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

// ============================================================
// NHẬP TỰ ĐỘNG 4 TAB TỪ VBPL.VN (DÒ KHO TRƯỚC + LƯỢC ĐỒ + KÉO LIÊN QUAN)
// ============================================================
export interface VbplPreflightResult {
  itemId: string | null;
  docNumber: string | null;
  alreadyExists: boolean;
  existingDoc?: {
    id: string;
    docNumber: string;
    title: string;
    provisionCount: number;
    workflowStatus: string;
    hasCorruptedTitle: boolean;
    sourceUrl: string;
  };
  shouldSkip: boolean;
  message: string;
}

export interface VbplImportRelatedOutcome {
  itemId: string;
  docNumber: string;
  title: string;
  relationType: string;
  status: 'IMPORTED' | 'SKIPPED_EXISTS' | 'FAILED' | 'MISMATCH_REJECTED';
  provisionCount?: number;
  note?: string;
}

export interface VbplImportResult {
  status: 'IMPORTED' | 'SKIPPED_EXISTS' | 'FAILED' | 'MISMATCH_REJECTED';
  itemId: string;
  docNumber: string;
  title: string;
  documentId?: string;
  sourceMethod?: 'HTML' | 'DOCX' | 'DOC' | 'PDF_TEXT';
  provisionCount: number;
  workflowStatus?: string;
  attributesSynced: boolean;
  relationsFound: number;
  relationsSaved: number;
  relatedOutcomes: VbplImportRelatedOutcome[];
  message: string;
}

export function preflightVbplImport(
  token: string,
  payload: { urlOrItemId?: string; docNumber?: string }
) {
  return requestJson<VbplPreflightResult>('/api/v1/admin/vbpl/preflight', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export function importFromVbplAdmin(
  token: string,
  payload: {
    urlOrItemId: string;
    forceOverwrite?: boolean;
    autoApprove?: boolean;
    autoPullRelated?: boolean;
    maxRelatedPull?: number;
  }
) {
  return requestJson<VbplImportResult>('/api/v1/admin/vbpl/import', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}

export type VbplDocTypeFilter =
  | 'ALL'
  | 'LUAT'
  | 'NGHI_DINH'
  | 'THONG_TU'
  | 'NGHI_QUYET'
  | 'QUYET_DINH';

export interface VbplAutoCrawlItemOutcome {
  itemId: string;
  docNumber: string;
  title: string;
  status: 'CANDIDATE' | 'IMPORTED' | 'SKIPPED_EXISTS' | 'FAILED' | 'MISMATCH_REJECTED';
  sourceMethod?: 'HTML' | 'DOCX' | 'DOC' | 'PDF_TEXT';
  provisionCount: number;
  relationsSaved: number;
  message: string;
}

export interface VbplAutoCrawlResult {
  candidateCount?:number;
  docTypeFilter: VbplDocTypeFilter;
  startPage: number;
  pagesScanned: number;
  nextStartPage: number;
  candidatesDiscovered: number;
  skippedExistsCount: number;
  importedCount: number;
  failedCount: number;
  mismatchRejectedCount: number;
  relationsSavedTotal: number;
  items: VbplAutoCrawlItemOutcome[];
  message: string;
}

export type AutoCrawlSourceMode = 'AUTO' | 'CHINHPHU_DIRECT' | 'APIBOX' | 'DLPL' | 'VBPL_DIRECT';

export function runVbplAutoCrawlAdmin(
  token: string,
  payload: {
    docTypeFilter?: VbplDocTypeFilter;
    sourceMode?: AutoCrawlSourceMode;
    targetNewCount?: number;
    startPage?: number;
    maxPages?: number;
    autoApprove?: boolean;
    autoPullRelated?: boolean;
    maxRelatedPerDoc?: number;
    checkDuplicatesOnly?: boolean;
  }
) {
  return requestJson<VbplAutoCrawlResult>('/api/v1/admin/vbpl/auto-crawl', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify(payload)
  });
}


// ============================================================
// PHASE 1 TOOLS (PII REDACTION & JURISDICTION CACHE-TO-OWN)
// ============================================================
export type JurisdictionCaseType = 'CIVIL' | 'COMMERCIAL' | 'LABOR' | 'FAMILY' | 'ADMINISTRATIVE';

export interface JurisdictionLookupResponse {
  queryAddress: string;
  normalizedAddress: string;
  oldProvinceDetected: string | null;
  newProvince: string | null;
  mergedFrom: string[];
  wardOrCommune: string | null;
  regionalCourt: string;
  provincialCourt: string;
  taxOffice: string | null;
  caseType: JurisdictionCaseType;
  competenceNotes: string[];
  legalBasis: string;
  source: 'SUPABASE_CACHE' | 'MEMORY_CACHE' | 'APIBOX_CACHED_TO_DB' | 'LOCAL_BUILTIN';
  cachedAt: string;
}

export function lookupJurisdictionApi(payload: {
  address: string;
  caseType?: JurisdictionCaseType;
  forceRefresh?: boolean;
}): Promise<JurisdictionLookupResponse> {
  return requestJson<JurisdictionLookupResponse>('/api/v1/tools/jurisdiction', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export interface PiiRedactionResponse {
  redactedText: string;
  totalMasked: number;
  summaryByType: Record<string, number>;
  replacements: Array<{ token: string; type: string; maskedPreview: string }>;
}

export function redactPiiApi(payload: {
  text: string;
  maskNames?: boolean;
}): Promise<PiiRedactionResponse> {
  return requestJson<PiiRedactionResponse>('/api/v1/tools/redact-pii', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

// ============================================================
// PHASE 2.2 TOOLS (45 TEMPLATES, COMPANY NAME Đ.37–41, ĐKDN TT 68/2025)
// ============================================================
export type LegalDocTemplateGroup =
  | 'KINH_DOANH_THUONG_MAI'
  | 'BAT_DONG_SAN_XAY_DUNG'
  | 'LAO_DONG_NHAN_SU'
  | 'QUAN_TRI_DOANH_NGHIEP'
  | 'DAN_SU_THUA_KE_TO_TUNG';

export interface LegalDocTemplateItem extends FormMetadata {
  code: string;
  group: LegalDocTemplateGroup;
  groupLabel: string;
  title: string;
  legalBasis: string;
  recommendedDocTypeCode: string;
  defaultSubject: string;
  keyClauses: string[];
  baseTemplateMarkdown?: string;
  hasBaseTemplate?: boolean;
  sourceRef?: string;
  isOfficialForm?: boolean;
  isActive?: boolean;
  isCustom?: boolean;
  isOverridden?: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export interface AdminDraftTemplateUpsertPayload extends FormMetadata {
  code: string;
  group: LegalDocTemplateGroup;
  title: string;
  legalBasis: string;
  recommendedDocTypeCode: string;
  defaultSubject: string;
  keyClauses: string[];
  baseTemplateMarkdown?: string;
  sourceRef?: string;
  isOfficialForm?: boolean;
  isActive?: boolean;
}

export function fetchAdminDraftTemplatesApi(token: string) {
  return requestJson<{
    total: number;
    customCount: number;
    overriddenCount: number;
    inactiveCount: number;
    groups: Array<{ code: LegalDocTemplateGroup; label: string }>;
    items: LegalDocTemplateItem[];
  }>('/api/v1/admin/draft-templates', {
    headers: { Authorization: `Bearer ${token}` }
  });
}

export function saveAdminDraftTemplateApi(token: string, payload: AdminDraftTemplateUpsertPayload) {
  return requestJson<{ ok: boolean; item: LegalDocTemplateItem }>('/api/v1/admin/draft-templates', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
}

export function deleteAdminDraftTemplateApi(token: string, code: string) {
  return requestJson<{ ok: boolean; code: string; action: 'RESET_TO_DEFAULT' | 'DELETED'; existed: boolean }>(
    `/api/v1/admin/draft-templates/${encodeURIComponent(code)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    }
  );
}

export function extractAdminDraftTemplateFileApi(
  token: string,
  payload: { filename: string; fileBase64: string }
) {
  return requestJson<{ ok: boolean; text: string }>('/api/v1/admin/draft-templates/extract-file', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload)
  });
}

export interface LegalDocTemplatesResponse {
  total: number;
  filteredTotal: number;
  groups: Array<{ code: string; label: string; count: number }>;
  items: LegalDocTemplateItem[];
}

export function fetchLegalDocTemplatesApi(params?: {
  group?: string;
  q?: string;
}): Promise<LegalDocTemplatesResponse> {
  const qs = new URLSearchParams();
  if (params?.group && params.group !== 'ALL') qs.set('group', params.group);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<LegalDocTemplatesResponse>(`/api/v1/tools/doc-templates${suffix}`);
}

export type CompanyLegalForm = 'TNHH_1TV' | 'TNHH_2TV' | 'CO_PHAN' | 'HOP_DANH' | 'DNTN';

export interface CompanyNameCheckResponse {
  fullVietnameseName: string;
  suggestedEnglishName: string;
  suggestedAbbreviation: string;
  isValid: boolean;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  issues: Array<{ severity: 'ERROR' | 'WARNING'; rule: string; message: string }>;
  checkedProhibitedRulesCount?: number;
  legalBasis: string;
}

export function checkCompanyNameApi(payload: {
  legalForm: CompanyLegalForm;
  properName: string;
  existingNamesToCompare?: string[];
}): Promise<CompanyNameCheckResponse> {
  return requestJson<CompanyNameCheckResponse>('/api/v1/tools/company-name/check', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export type ProhibitedNameCategory =
  | 'STATE_AGENCY'
  | 'POLITICAL_ORG'
  | 'CULTURE_ETHICS'
  | 'PROTECTED_SECTOR'
  | 'CUSTOM';

export interface ProhibitedCompanyNameKeyword {
  id: string;
  keyword: string;
  category: ProhibitedNameCategory;
  legalBasis: string;
  note?: string;
  severity: 'ERROR' | 'WARNING';
  enabled: boolean;
  isDefault?: boolean;
  createdAt?: string;
}

export interface ProhibitedKeywordsStoreState {
  items: ProhibitedCompanyNameKeyword[];
  updatedAt?: string;
  updatedBy?: string;
}

export function fetchAdminProhibitedCompanyNameKeywords(
  token: string
): Promise<ProhibitedKeywordsStoreState> {
  return requestJson<ProhibitedKeywordsStoreState>('/api/v1/admin/company-name/prohibited-keywords', {
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    }
  });
}

export function addAdminProhibitedCompanyNameKeywords(
  token: string,
  payload: {
    keywords: string[];
    category?: ProhibitedNameCategory;
    legalBasis?: string;
    note?: string;
    severity?: 'ERROR' | 'WARNING';
  }
): Promise<{
  state: ProhibitedKeywordsStoreState;
  addedCount: number;
  skippedDuplicates: string[];
}> {
  return requestJson('/api/v1/admin/company-name/prohibited-keywords', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify(payload)
  });
}

export function updateAdminProhibitedCompanyNameKeyword(
  token: string,
  id: string,
  patch: Partial<
    Pick<ProhibitedCompanyNameKeyword, 'keyword' | 'category' | 'legalBasis' | 'note' | 'severity' | 'enabled'>
  >
): Promise<ProhibitedKeywordsStoreState> {
  return requestJson(`/api/v1/admin/company-name/prohibited-keywords/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    },
    body: JSON.stringify(patch)
  });
}

export function deleteAdminProhibitedCompanyNameKeyword(
  token: string,
  id: string
): Promise<{ state: ProhibitedKeywordsStoreState; deleted: boolean }> {
  return requestJson(`/api/v1/admin/company-name/prohibited-keywords/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    }
  });
}

export function resetAdminProhibitedCompanyNameKeywords(
  token: string
): Promise<ProhibitedKeywordsStoreState> {
  return requestJson('/api/v1/admin/company-name/prohibited-keywords/reset', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-admin-secret': token
    }
  });
}

export type BusinessRegProcedureCode =
  | 'NEW_TNHH_1TV'
  | 'NEW_TNHH_2TV'
  | 'NEW_CO_PHAN'
  | 'NEW_DNTN'
  | 'NEW_HKD'
  | 'CHANGE_NAME'
  | 'CHANGE_ADDRESS_POST_MERGER'
  | 'CHANGE_CHARTER_CAPITAL'
  | 'CHANGE_LEGAL_REP'
  | 'CHANGE_BUSINESS_LINES'
  | 'TEMP_SUSPENSION'
  | 'DISSOLUTION';

export interface BusinessRegProcedureResponse {
  procedureCode: BusinessRegProcedureCode;
  procedureName: string;
  receivingAgency: string;
  normalizedProvince: string;
  processingDays: string;
  onlineFee: string;
  requiredDocuments: Array<{ order: number; name: string; formCode?: string; note: string }>;
  legalNotes: string[];
  legalBasis: string;
}

export function generateBusinessRegApi(payload: {
  procedureCode: BusinessRegProcedureCode;
  provinceOrAddress?: string;
}): Promise<BusinessRegProcedureResponse> {
  return requestJson<BusinessRegProcedureResponse>('/api/v1/tools/business-registration', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}


// =========================================================================
// GIAI ĐOẠN 3.2: RÀ SOÁT HỢP ĐỒNG REDLINE / CLEAN & PHÂN TÍCH TÁC ĐỘNG DIFF
// =========================================================================
export type NegotiationPartyRole =
  | 'BEN_MUA'
  | 'BEN_BAN'
  | 'BEN_THUE'
  | 'BEN_CHO_THUE'
  | 'NGUOI_SU_DUNG_LAO_DONG'
  | 'NGUOI_LAO_DONG'
  | 'TRUNG_LAP';

export const NEGOTIATION_PARTY_ROLE_LABELS: Record<NegotiationPartyRole, string> = {
  BEN_MUA: 'Bên mua / Bên đặt hàng / Bên sử dụng dịch vụ',
  BEN_BAN: 'Bên bán / Nhà cung cấp / Bên cung ứng dịch vụ',
  BEN_THUE: 'Bên thuê tài sản / mặt bằng',
  BEN_CHO_THUE: 'Bên cho thuê tài sản / mặt bằng',
  NGUOI_SU_DUNG_LAO_DONG: 'Người sử dụng lao động (Doanh nghiệp)',
  NGUOI_LAO_DONG: 'Người lao động',
  TRUNG_LAP: 'Rà soát trung lập (cân bằng quyền lợi 2 bên)'
};

export type RedlineSeverity = 'HIGH' | 'MEDIUM' | 'LOW';
export type RedlineActionType = 'REPLACE' | 'INSERT' | 'DELETE';
export type RedlineDecision = 'ACCEPTED' | 'REJECTED';

export type RedlineFindingType =
  | 'EXPIRED_OR_WRONG_CITATION'
  | 'VOID_OR_ILLEGAL_CLAUSE'
  | 'INTERNAL_CONTRADICTION'
  | 'COMMERCIAL_RISK';

export const REDLINE_FINDING_TYPE_LABELS: Record<RedlineFindingType, string> = {
  EXPIRED_OR_WRONG_CITATION: 'Hết hiệu lực / Sai số hiệu',
  VOID_OR_ILLEGAL_CLAUSE: 'Trái luật / Vô hiệu',
  INTERNAL_CONTRADICTION: 'Mâu thuẫn nội bộ',
  COMMERCIAL_RISK: 'Rủi ro thương mại'
};

export interface RedlineClauseItem {
  origin?: 'RULE'|'AI';
  furtherChecks?:string;
  verifiedLinks?:string[];
  id: string;
  clauseHeading: string;
  severity: RedlineSeverity;
  category: string;
  issueTitle: string;
  legalBasis: string;
  riskExplanation: string;
  originalExcerpt: string;
  proposedReplacement: string;
  actionType: RedlineActionType;
  findingType?: RedlineFindingType;
  citedDocNumber?: string;
  replacementDocNumber?: string;
  corpusVerified?: boolean;
  corpusValidityStatus?: string;
}

export interface ContractCorpusVerificationSummary {
  checkedAgainstCorpus: boolean;
  corpusDocumentCount: number;
  isDemoCorpus: boolean;
  chunkCount: number;
  extractedDocNumbers: string[];
  activeCitationsCount: number;
  expiredOrInvalidCitationsCount: number;
  wrongDocNumberCount: number;
  liveGroundedCitationsCount: number;
}

export type RedlineFindingTypeCounts = Record<RedlineFindingType, number>;

export interface ContractRedlineAuditResponse {
  eventDate?:string;
  sections?:import('@nlaws/shared-types').SectionCheck[];
  title: string;
  partyRole: NegotiationPartyRole;
  partyRoleLabel: string;
  overallRiskScore: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  executiveSummary: string;
  clauses: RedlineClauseItem[];
  usedAi: boolean;
  modelUsed: string;
  resolvedContractText: string;
  corpusVerification?: ContractCorpusVerificationSummary;
  findingCounts?: RedlineFindingTypeCounts;
  piiRedacted?: boolean;
  piiRedactedCount?: number;
  legalDisclaimer?: string;
}

export interface ExportRedlineDocxResponse {
  filename: string;
  mimeType: string;
  base64: string;
  cleanText: string;
  acceptedCount: number;
  rejectedCount: number;
}

export interface DiffStealthChangeItem {
  id: string;
  severity: RedlineSeverity;
  area: string;
  beforeSnippet: string;
  afterSnippet: string;
  commercialImpact: string;
  recommendation: string;
}

export interface DiffCommercialImpactResponse {
  partyRole: NegotiationPartyRole;
  partyRoleLabel: string;
  overallAlertLevel: RedlineSeverity;
  headline: string;
  summary: string;
  stealthChanges: DiffStealthChangeItem[];
  usedAi: boolean;
  modelUsed: string;
}

export function runContractRedlineAuditApi(payload: {
  title?: string;
  eventDate?:string;
  contractText?: string;
  filename?: string;
  fileBase64?: string;
  partyRole: NegotiationPartyRole;
  customPriorities?: string;
}) {
  return requestJson<ContractRedlineAuditResponse>('/api/v1/ai/review-document/redline-audit', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function exportContractRedlineDocxApi(payload: {
  mode: 'REDLINE' | 'CLEAN';
  title: string;
  partyRole: NegotiationPartyRole;
  originalText: string;
  clauses: RedlineClauseItem[];
  decisions: Record<string, RedlineDecision>;
}) {
  return requestJson<ExportRedlineDocxResponse>('/api/v1/ai/review-document/export-redline-docx', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export function analyzeDiffCommercialImpactApi(payload: {
  leftTitle?: string;
  rightTitle?: string;
  leftText: string;
  rightText: string;
  partyRole: NegotiationPartyRole;
}) {
  return requestJson<DiffCommercialImpactResponse>('/api/v1/diff/analyze-impact', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}

export interface AiDailyQuotaInfo {
  allowed: boolean;
  tier: 'GUEST' | 'USER' | 'PRO' | 'PRO_MAX' | 'PRIVILEGED';
  used: number;
  limit: number | null;
  remaining: number | null;
  usageDate: string;
  resetAt: string;
  compactMode?: boolean;
  compactNotice?: string | null;
}

export interface BillingPlanItem {
  code: 'FREE' | 'PRO' | 'PRO_MAX';
  name: string;
  tagline: string;
  monthlyPriceVnd: number;
  yearlyPriceVnd: number;
  dailyAiLimit: number;
  highlights: string[];
}

export interface BillingPlansResponse {
  billingEnabled: boolean;
  guestDailyLimit: number;
  bankConfigured: boolean;
  payosEnabled?: boolean;
  plans: BillingPlanItem[];
}

export interface PaymentOrderRecord {
  orderCode: string;
  username: string;
  cycle: 'PRO_MONTHLY' | 'PRO_YEARLY' | 'PRO_MAX_MONTHLY' | 'PRO_MAX_YEARLY';
  amountVnd: number;
  status: 'PENDING' | 'PAID' | 'EXPIRED';
  provider: string;
  qrImageUrl: string | null;
  checkoutUrl?: string | null;
  transferDescription?: string | null;
  isSingleUseQr?: boolean;
  payosOrderCode?: number | null;
  bankInfo: {
    bankId: string;
    accountNo: string;
    accountName: string;
    configured: boolean;
  };
  createdAt: string;
  expiresAt?: string | null;
  paidAt: string | null;
}

export function fetchAiQuotaApi() {
  return requestJson<AiDailyQuotaInfo>('/api/v1/ai/quota');
}

export function fetchMyBillingApi() {
  return requestJson<{
    authenticated: boolean;
    subscription: { username: string; planCode: 'FREE' | 'PRO' | 'PRO_MAX'; isPro: boolean; isProMax?: boolean; expiresAt: string | null };
    quota: AiDailyQuotaInfo;
  }>('/api/v1/billing/me');
}

export function fetchBillingPlansApi() {
  return requestJson<BillingPlansResponse>('/api/v1/billing/plans');
}

export function createBillingOrderApi(cycle: 'PRO_MONTHLY' | 'PRO_YEARLY' | 'PRO_MAX_MONTHLY' | 'PRO_MAX_YEARLY') {
  return requestJson<{ order: PaymentOrderRecord }>('/api/v1/billing/orders', {
    method: 'POST',
    body: JSON.stringify({ cycle })
  });
}

export function checkBillingOrderApi(orderCode: string) {
  return requestJson<{
    order: PaymentOrderRecord;
    subscription?: { planCode: 'FREE' | 'PRO' | 'PRO_MAX'; isPro: boolean; isProMax?: boolean; expiresAt: string | null };
  }>(`/api/v1/billing/orders/${encodeURIComponent(orderCode)}`);
}

export type WatchlistAlertLevel = 'CRITICAL' | 'WARNING' | 'OK';

export interface WatchlistDocStatusItem {
  docNumber: string;
  found: boolean;
  documentId?: string;
  title?: string;
  docType?: string;
  validityStatus: string;
  effectiveDate?: string;
  expiryDate?: string | null;
  alertLevel: WatchlistAlertLevel;
  alertSummary: string;
  relatedUpdateCount: number;
  latestRelatedDocNumber?: string;
}

export interface WatchlistCheckResponse {
  checkedAt: string;
  totalChecked: number;
  criticalCount: number;
  warningCount: number;
  okCount: number;
  items: WatchlistDocStatusItem[];
}

export async function checkLegalWatchlistApi(docNumbers: string[]): Promise<WatchlistCheckResponse> {
  return requestJson<WatchlistCheckResponse>('/api/v1/documents/watchlist/check', {
    method: 'POST',
    body: JSON.stringify({ docNumbers })
  });
}

export interface UserLegalSyncLimits {
  isPro: boolean;
  billingEnabled: boolean;
  effectiveUnlimited: boolean;
  maxWatchlist: number;
  maxNotes: number;
  maxCustomDeadlines: number;
}

export interface UserLegalSyncResponse {
  synced: boolean;
  watchlist: Array<{
    docNumber: string;
    documentId?: string;
    title: string;
    docType?: string;
    canonicalPath: string;
    addedAt: string;
  }>;
  notes: Array<{
    docNumber: string;
    provisionId: string;
    provisionCode: string;
    heading?: string;
    note: string;
    color: 'amber' | 'blue' | 'rose';
    updatedAt: string;
  }>;
  customDeadlines: Array<{
    id: string;
    title: string;
    dueDate: string;
    domain: 'TAX' | 'LABOR' | 'CORPORATE' | 'OTHER';
    docNumber?: string;
    note?: string;
    updatedAt: string;
  }>;
  updatedAt: string | null;
  limits: UserLegalSyncLimits;
  truncated?: {
    watchlist?: boolean;
    notes?: boolean;
    customDeadlines?: boolean;
  };
}

export async function fetchUserLegalSyncApi(): Promise<UserLegalSyncResponse> {
  return requestJson<UserLegalSyncResponse>('/api/v1/user/legal-sync', {
    method: 'GET',
    headers: userAuthHeaders()
  });
}

export async function saveUserLegalSyncApi(payload: {
  watchlist?: UserLegalSyncResponse['watchlist'];
  notes?: UserLegalSyncResponse['notes'];
  customDeadlines?: UserLegalSyncResponse['customDeadlines'];
}): Promise<UserLegalSyncResponse> {
  return requestJson<UserLegalSyncResponse>('/api/v1/user/legal-sync', {
    method: 'PUT',
    headers: userAuthHeaders(),
    body: JSON.stringify(payload)
  });
}

export type DlplDatasetKind = 'judgments' | 'procedures' | 'forms';

export interface DlplCatalogItem {
  id: string;
  code?: string;
  name: string;
  description?: string;
  count?: number;
}

export interface DlplCatalogBundle {
  source: string;
  cached: boolean;
  configured: boolean;
  fetchedAt: string;
  lawFields: DlplCatalogItem[];
  lawTypes: DlplCatalogItem[];
  relationTypes: DlplCatalogItem[];
  statuses: DlplCatalogItem[];
}

export interface DlplDatasetRecord {
  id: string;
  kind: DlplDatasetKind;
  code: string;
  title: string;
  subtitle: string;
  category: string;
  issuingBody: string;
  date: string;
  status: string;
  summary: string;
  contentText: string;
  sourceUrl: string;
  downloadUrl: string;
  extraMeta: Array<{ label: string; value: string }>;
}

export interface DlplDatasetSearchResponse {
  kind: DlplDatasetKind;
  query: string;
  page: number;
  perPage: number;
  total: number;
  items: DlplDatasetRecord[];
  cached: boolean;
  configured: boolean;
  endpointUsed: string | null;
  source: string;
  note?: string;
}

export interface DlplDatasetDetailResponse {
  kind: DlplDatasetKind;
  item: DlplDatasetRecord | null;
  cached: boolean;
  configured: boolean;
  endpointUsed: string | null;
  source: string;
  note?: string;
}

export function fetchDlplCatalogsApi() {
  return requestJson<DlplCatalogBundle>('/api/v1/tools/dlpl/catalogs');
}

export function searchDlplDatasetApi(
  kind: DlplDatasetKind,
  params?: { q?: string; page?: number; perPage?: number; court?: string; category?: string;
    year?: string; trial?: string; recordType?: string; order?: string }
) {
  const qs = new URLSearchParams();
  if (params?.q) qs.set('q', params.q);
  if (params?.page) qs.set('page', String(params.page));
  if (params?.perPage) qs.set('perPage', String(params.perPage));
  if (kind === 'judgments') {
    for (const key of ['court','category','trial','year','recordType','order'] as const) {
      const value = params?.[key]?.trim();
      if (value) qs.set(key,value);
    }
  }
  const queryStr = qs.toString();
  return requestJson<DlplDatasetSearchResponse>(
    `/api/v1/tools/dlpl/${encodeURIComponent(kind)}${queryStr ? `?${queryStr}` : ''}`
  );
}

export function fetchDlplDatasetDetailApi(kind: DlplDatasetKind, id: string) {
  return requestJson<DlplDatasetDetailResponse>(
    `/api/v1/tools/dlpl/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`
  );
}

import type { CaseFile, RoomProfile, RoomHeader, RoomAttachment } from '@nlaws/shared-types';
export type RoomChange =
  | ({action:'attach'} & RoomAttachment)
  | {action:'deadline';title:string;dueDate:string}
  | {action:'mark';id:string;done:boolean}
  | {action:'removeItem'|'removeDeadline';id:string};
const roomPath='/api/v1/workspace/rooms';
export const roomApi={
  list:()=>requestJson<{rooms:RoomHeader[]}>(roomPath),
  detail:(id:string)=>requestJson<CaseFile>(roomPath+'/'+encodeURIComponent(id)),
  save:(value:RoomProfile,id?:string)=>requestJson<{id:string}>(roomPath+(id?'/'+encodeURIComponent(id):''),{
    method:'POST',body:JSON.stringify(value)
  },1),
  change:(id:string,value:RoomChange)=>requestJson(roomPath+'/'+encodeURIComponent(id)+'/changes',{
    method:'POST',body:JSON.stringify(value)
  },1)
};

export function repositoryRequest<T>(token:string,action:string,payload:object) {
  return requestJson<T>('/api/v1/admin/data-audit/repository/'+action,{
    method:'POST',headers:adminHeaders(token),body:JSON.stringify(payload)
  },1);
}


// vN3.5.1: Admin CMS Core Statutes Audit & One-Click Sync
export interface CoreStatuteAuditItem {
  key: string;
  documentId?: string;
  docNumber: string;
  title: string;
  status: 'READY' | 'NEEDS_APPROVAL' | 'NEEDS_VALIDITY_FIX' | 'MISSING_PROVISIONS' | 'DEMO_RECORD' | 'NOT_IN_DB';
  canApply: boolean;
  applied?: boolean;
  provisionCount: number;
  reasons: string[];
  patch: Record<string, string> | null;
}

export interface CoreStatutesAuditReport {
  mode: 'DRY_RUN' | 'APPLY';
  checkedAt: string;
  totalCatalog: number;
  ready: number;
  updated: number;
  needsFix: number;
  missingProvisions: number;
  notInDb: number;
  items: CoreStatuteAuditItem[];
}

export function fetchAdminCoreStatutesAudit(token: string) {
  return requestJson<CoreStatutesAuditReport>('/api/v1/admin/core-statutes/audit', {
    headers: adminHeaders(token)
  });
}

export function syncAdminCoreStatutes(token: string) {
  return requestJson<CoreStatutesAuditReport>('/api/v1/admin/core-statutes/sync', {
    method: 'POST',
    headers: adminHeaders(token),
    body: JSON.stringify({})
  });
}
