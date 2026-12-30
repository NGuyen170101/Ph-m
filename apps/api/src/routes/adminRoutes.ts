import { runCoreStatutesAuditOrSync } from '../services/coreStatutesSyncService.js';
import { executeOracleOpsAction, getOracleTelemetrySnapshot, type OracleOpsActionType } from '../services/oracleOpsService.js';
import { getHybridVbplRuntimeStats } from '../services/hybridVbplKnowledgeService.js';
import { getQualityEvalSnapshot, runQualityEvalSuite } from '../services/legalQualityEvalService.js';
import { getAdminAiStudioSettings, updateAdminAiStudioSettings } from '../services/adminAiStudioService.js';
import {
  deleteVerifiedCitationLesson,
  getCitationLearningGuardSnapshot,
  loadVerifiedCitationLessons,
  upsertVerifiedCitationLesson
} from '../services/citationLearningGuardService.js';
import crypto from 'node:crypto';
import {
  adminCreateManagedUser,
  adminDeleteManagedUser,
  adminResetManagedUserPassword,
  adminToggleManagedUserActive,
  listManagedUsers
} from '../services/authService.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { checkDatabaseHealth, getDbPool } from '../db/pool.js';
import { fetchActiveLegalDocumentsMeta, getLegalDocsCacheVersion, invalidateAdminStatsCache, invalidateLegalDocsCache } from '../db/repository.js';
import { activateUserProSubscription, getProPricingConfig, listActiveProSubscriptions, revokeUserProSubscription } from '../services/subscriptionService.js';
import { getTodayAiUsageSummary } from '../services/aiQuotaService.js';
import { pushSystemLog } from '../services/systemLogBufferService.js';
import { clearSystemLogs, getSystemLogsSnapshot, type SystemLogLevel, type SystemLogSource } from '../services/systemLogBufferService.js';
import { checkR2DocumentHead, fetchRawTextFromR2 } from '../services/r2DocumentService.js';
import { checkAllAiModelsHealth, getAiModelsStatusSnapshot, saveAiRoutingConfig } from '../services/multiProviderLlm.js';
import {
  getEmbeddingIndexStats,
  indexMissingProvisionEmbeddings
} from '../services/semanticSearchService.js';
import {
  bulkImportCmsDocuments,
  createCmsDocument,
  getAdminOverview,
  getAdminSecretConfig,
  rollbackFromAudit,
  transitionCmsWorkflow,
  updateCmsDocument,
  verifyAdminToken
} from '../services/adminCmsService.js';
import { parseVietnameseLegalText } from '../services/legalTextParser.js';
import {
  completeAdminJob,
  createAdminJob,
  failAdminJob,
  findActiveAdminJobByType,
  getAdminJob,
  listAdminJobs,
  updateAdminJob
} from '../services/adminJobProgressService.js';
import { startAutoCleanRepositoryPipeline } from '../services/htmlAutoCleanPipelineService.js';
import {
  getPreambleCoverageStats,
  startCleanHtmlSourceUpgradeJob,
  startPreambleBackfillJob
} from '../services/preambleBackfillService.js';
import { evaluateLegalExtractionQuality } from '../services/legalQualityGate.js';
import { extractTextFromDocx } from '../services/docxExporter.js';
import { extractTextFromUploadedFile } from '../services/documentFileExtractor.js';
import { listPendingFeedback, reviewFeedback, getSelfLearningTelemetry, updateSelfLearningPatternGovernance } from '../services/selfLearningEngineService.js';
import {
  TEMPLATE_GROUP_LABELS,
  deleteOrResetDraftTemplate,
  getMergedLegalDocTemplates,
  upsertDraftTemplate
} from '../services/draftTemplateService.js';
import {
  getLegalRuntimeConfig,
  resetLegalRuntimeConfig,
  saveLegalRuntimeConfig,
  suggestAiLawOverrides
} from '../services/legalRuntimeConfigService.js';
import {
  addProhibitedCompanyNameKeywords,
  deleteProhibitedCompanyNameKeyword,
  getProhibitedCompanyNameKeywordsState,
  resetProhibitedCompanyNameKeywords,
  updateProhibitedCompanyNameKeyword,
  type ProhibitedNameCategory
} from '../services/prohibitedCompanyNameService.js';
import {
  importFromVbplUrl,
  preflightCheckVbplInSupabase,
  runAutoCrawlVbplBatch
} from '../services/vbplExtractorService.js';
import {
  applyAuditTitleFixInDb,
  fixBadTitlesInDb,
  quarantineDocumentsInDb,
  getLastFullDeepAuditResult,
  healDocumentProvisionsInDb,
  healDocumentsBatchInDb,
  startFullRepositoryDeepAuditJob,
  patchMissingArticleInDb,
  runFullRepositoryDataAudit,
  verifyAuditItemsWithAi
} from '../services/legalDataAuditService.js';
import {
  deleteLegalCluster,
  getClustersForDocumentNumber,
  listLegalClusters,
  syncAutoRelationsAndClusters,
  upsertLegalCluster,
  type ClusterMemberRole
} from '../services/legalClusterService.js';
import { verifySessionToken } from '../services/authService.js';
import {
  getTrafficAnalyticsOverview,
  hashIpAddress,
  recordTrafficEvent
} from '../services/trafficAnalyticsService.js';
import {
  getSiteUiConfig,
  resetSiteUiConfig,
  saveSiteUiConfig
} from '../services/siteUiConfigService.js';
import {
  createLegalNewsArticle,
  deleteLegalNewsArticle,
  generateHotSearchLegalArticle,
  getLegalNewsById,
  getLegalNewsSchedulerStatus,
  HOT_SEARCH_LEGAL_BLUEPRINTS,
  listLegalNews,
  runDailyLegalNewsAutoJob,
  syncAutoLegalNewsFeeds,
  updateLegalNewsArticle,
  type LegalNewsCategory
} from '../services/legalNewsService.js';
import {
  dbBulkImportCms,
  dbCreateCmsDocument,
  dbAuditAndCleanCorruptedTitles,
  dbDeleteCmsDocument,
  dbGetAdminOverview,
  dbReplaceDocumentProvisions,
  dbRollbackAudit,
  dbBulkTransitionCmsWorkflow,
  dbTransitionCmsWorkflow,
  dbUpdateCmsDocument,
  dbCreateDocumentRelation,
  dbListDocumentRelations,
  fetchSingleLegalDocument
} from '../db/repository.js';

function extractAdminToken(req: FastifyRequest): string | null {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  const headerToken = req.headers['x-admin-secret'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  return null;
}

export interface CmsActorContext {
  role: 'ADMIN' | 'STAFF';
  actorId: string;
  username: string;
  displayLabel: string;
}

export function resolveCmsActor(token: string | null): CmsActorContext | null {
  if (!token) return null;
  if (verifyAdminToken(token)) {
    return {
      role: 'ADMIN',
      actorId: 'ADMIN:admin-secret',
      username: 'admin',
      displayLabel: 'Admin (Secret)'
    };
  }
  const session = verifySessionToken(token);
  if (!session) return null;
  if (session.role === 'ADMIN') {
    return {
      role: 'ADMIN',
      actorId: `ADMIN:${session.username}`,
      username: session.username,
      displayLabel: `Admin ${session.displayName} (@${session.username})`
    };
  }
  if (session.role === 'STAFF') {
    return {
      role: 'STAFF',
      actorId: `STAFF:${session.username}`,
      username: session.username,
      displayLabel: `Staff ${session.displayName} (@${session.username})`
    };
  }
  return null;
}

function requireAdmin(req: FastifyRequest, reply: FastifyReply): CmsActorContext | null {
  const actor = resolveCmsActor(extractAdminToken(req));
  if (!actor) {
    reply.code(401).send({
      error: 'UNAUTHORIZED',
      message: 'Mã bảo mật Admin không hợp lệ hoặc chưa đăng nhập.'
    });
    return null;
  }
  if (actor.role !== 'ADMIN') {
    reply.code(403).send({
      error: 'FORBIDDEN',
      message: 'Tài khoản Nhân sự (Staff) không có quyền thực hiện chức năng này. Chỉ Quản trị viên (Admin) được phép.'
    });
    return null;
  }
  return actor;
}

function requireStaffOrAdmin(req: FastifyRequest, reply: FastifyReply): CmsActorContext | null {
  const actor = resolveCmsActor(extractAdminToken(req));
  if (!actor) {
    reply.code(401).send({
      error: 'UNAUTHORIZED',
      message: 'Phiên đăng nhập không hợp lệ hoặc chưa đăng nhập Admin/Staff.'
    });
    return null;
  }
  return actor;
}

const docTypeEnum = z.enum([
  'HIEN_PHAP',
  'BO_LUAT',
  'LUAT',
  'PHAP_LENH',
  'NGHI_QUYET',
  'NGHI_DINH',
  'QUYET_DINH',
  'THONG_TU',
  'THONG_TU_LIEN_TICH',
  'VAN_BAN_HOP_NHAT',
  'KHAC'
]);

const validityEnum = z.enum([
  'CON_HIEU_LUC',
  'HET_HIEU_LUC_TOAN_BO',
  'HET_HIEU_LUC_MOT_PHAN',
  'NGUNG_HIEU_LUC',
  'CHUA_CO_HIEU_LUC',
  'KHAC_THEO_NGUON'
]);

const createDocSchema = z.object({
  docNumber: z.string().trim().min(2).max(160),
  title: z.string().trim().min(2).max(2000),
  docType: docTypeEnum,
  issuingBody: z.string().trim().min(2).max(300),
  field: z.string().trim().min(2).max(200),
  issueDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  effectiveDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  validityStatus: validityEnum.optional(),
  sourceName: z.string().trim().min(2).max(300),
  sourceUrl: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && /^https?:\/\//i.test(v) ? v : 'https://vbpl.vn/TW/Pages/Home.aspx')),
  isDemo: z.boolean().optional()
});

const workflowSchema = z.object({
  workflowStatus: z.enum(['DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED']),
  reviewNote: z.string().max(600).optional()
});

const bulkImportSchema = z.object({
  upsert: z.boolean().optional(),
  items: z.array(createDocSchema).min(1).max(500)
});

const provisionImportSchema = z.object({
  rawText: z.string().min(10).max(5_000_000),
  replaceExisting: z.boolean().optional()
});

import { runAuditEvaluation } from '../services/auditEvaluationService.js';

import * as review from '../services/repositoryReview.js';

export async function adminRoutes(app: FastifyInstance) {
  const base='/api/v1/admin/data-audit/repository';
  function endpoint<T extends z.ZodTypeAny>(path:string, schema:T, admin:boolean,
      handle:(db:NonNullable<ReturnType<typeof getDbPool>>,data:z.infer<T>,actor:CmsActorContext)=>Promise<unknown>){
    app.post(base+path,async(req,reply)=>{
      const actor=(admin?requireAdmin:requireStaffOrAdmin)(req,reply);
      if(!actor)return;
      reply.header('Cache-Control','no-store');
      const input=schema.safeParse(req.body);
      if(!input.success)return reply.code(400).send({message:'Kiểm tra thông tin, đường dẫn chính thức và bằng chứng.'});
      const db=getDbPool();
      if(!db)return reply.code(503).send({message:'Chưa kết nối cơ sở dữ liệu.'});
      try {return await handle(db,input.data,actor);}
      catch(e){
        if(e instanceof review.ReviewConflict)return reply.code(409).send({message:e.message});
        return reply.code(503).send({message:'Không thực hiện được. Tải lại để kiểm tra trạng thái.'});
      }
    });
  }
  endpoint('/close-stale',z.object({run:z.string().uuid(),confirm:z.literal(true)}).strict(),true,async(db,p)=>{
    const {READER_VERSION}=await import('@nlaws/shared-types');
    const changed=await db.query("UPDATE repository_runs SET status='DONE',finished_at=now(),source_budget=0 WHERE id=$1 AND status='PAUSED' AND reader<>$2",[p.run,'345.1/'+READER_VERSION]);
    if(!changed.rowCount)throw new review.ReviewConflict('Phiên không ở trạng thái tạm dừng khác phiên bản.');
    return {ok:true};
  });
  endpoint('/source-page',review.sourcePageForm,false,(db,p)=>review.sourcePage(db,p));
  endpoint('/source-batch',review.discoveryForm,false,(db,p)=>review.discovery(db,p));
  endpoint('/source-decision',review.sourceForm,true,(db,p,a)=>review.decideSource(db,p,a.actorId));
  endpoint('/list',review.listForm,false,(db,p,a)=>review.listReview(db,p,a.role==='ADMIN'));
  endpoint('/export',z.object({run:z.string().uuid()}).strict(),false,(db,p)=>review.exportReview(db,p.run));
  endpoint('/start',z.object({}).strict(),false,async(db,_,a)=>{
    const run=await review.startReview(db,a.actorId);
    review.wakeReview(db);
    return run;
  });
  endpoint('/control',review.controlForm,false,async(db,p)=>{
    const pause=p.action==='pause';
    const result=await db.query('UPDATE repository_runs SET status=$2 WHERE id=$1 AND status=$3',
      [p.run,pause?'PAUSED':'RUNNING',pause?'RUNNING':'PAUSED']);
    if(!result.rowCount)throw new review.ReviewConflict('Phiên đã đổi trạng thái.');
    if(!pause)review.wakeReview(db);
    return {ok:true};
  });
  endpoint('/attest',review.reviewForm,false,(db,p,a)=>review.attest(db,p,a.actorId));
  endpoint('/preview',review.previewForm,true,(db,p,a)=>review.preview(db,p,a.actorId));
  endpoint('/draft-content',review.contentForm,false,(db,p,a)=>review.proposeContent(db,p,a.actorId));
  endpoint('/publish-content',review.decisionForm,true,(db,p,a)=>review.publishContent(db,p.edit,a.actorId,false));
  endpoint('/rollback-content',review.decisionForm,true,(db,p,a)=>review.publishContent(db,p.edit,a.actorId,true));
  endpoint('/apply',review.decisionForm,true,(db,p,a)=>review.decide(db,p.edit,a.actorId,false));
  endpoint('/rollback',review.decisionForm,true,(db,p,a)=>review.decide(db,p.edit,a.actorId,true));

  app.get('/api/v1/admin/auth-info', async () => {
    const { isDefaultDemoSecret } = getAdminSecretConfig();
    return { requiresAuth: true, isDefaultDemoSecret };
  });

  app.post('/api/v1/admin/verify', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const { isDefaultDemoSecret } = getAdminSecretConfig();
    return { ok: true, role: actor.role, isDefaultDemoSecret };
  });

  // Lấy nhanh bảng trạng thái + lưu lượng + độ trễ của các mô hình AI (không tốn token)
  app.get('/api/v1/admin/ai-status', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    return getAiModelsStatusSnapshot();
  });

  // Phase 2 — Theo dõi trạng thái Hybrid Knowledge (Local DB + APIBox cache, quota guard, xung đột nguồn)
  app.get('/api/v1/admin/hybrid-vbpl/status', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    return getHybridVbplRuntimeStats();
  });

  // Tự học có kiểm soát: xem, thêm/cập nhật và xóa bài học trích dẫn đã kiểm duyệt + nhật ký ca lỗi đã tự chặn
  app.get('/api/v1/admin/citation-lessons', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    await loadVerifiedCitationLessons();
    return getCitationLearningGuardSnapshot();
  });

  app.post('/api/v1/admin/citation-lessons', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as {
      id?: string;
      title?: string;
      triggerKeywords?: string[];
      preferredDocNumbers?: string[];
      excludedDocNumbers?: string[];
      legalGuidance?: string;
      enabled?: boolean;
    };
    if (!body.title?.trim() || !body.legalGuidance?.trim()) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Cần tiêu đề bài học và nội dung hướng dẫn pháp lý.' });
    }
    const lessons = await upsertVerifiedCitationLesson({
      id: body.id,
      title: body.title,
      triggerKeywords: Array.isArray(body.triggerKeywords) ? body.triggerKeywords : [],
      preferredDocNumbers: Array.isArray(body.preferredDocNumbers) ? body.preferredDocNumbers : [],
      excludedDocNumbers: Array.isArray(body.excludedDocNumbers) ? body.excludedDocNumbers : [],
      legalGuidance: body.legalGuidance,
      enabled: body.enabled !== false,
      createdBy: actor.displayLabel
    });
    return { ok: true, lessons };
  });

  app.delete('/api/v1/admin/citation-lessons/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const lessons = await deleteVerifiedCitationLesson(id, actor.displayLabel);
    return { ok: true, lessons };
  });

  // Phase 6 — Bộ đánh giá chất lượng AI & kiểm chứng trích dẫn (Quality Eval)
  app.get('/api/v1/admin/quality-eval', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    return getQualityEvalSnapshot();
  });

  app.post('/api/v1/admin/quality-eval/run', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as { mode?: 'STATIC_FAST' | 'LIVE_AI' | 'DYNAMIC_RANDOM'; caseIds?: string[] };
    const mode =
      body.mode === 'LIVE_AI'
        ? 'LIVE_AI'
        : body.mode === 'DYNAMIC_RANDOM'
          ? 'DYNAMIC_RANDOM'
          : 'STATIC_FAST';
    const job = createAdminJob({
      jobType: 'QUALITY_EVAL',
      moduleLabel: 'Đánh giá AI',
      title: `Chạy kiểm thử chất lượng AI (${mode})`,
      actor: actor.displayLabel,
      initialPhase: 'Đang chạy bộ câu hỏi kiểm định trích dẫn AI...'
    });
    updateAdminJob(job.jobId, { percent: 25, currentItem: `Chế độ ${mode}` });
    try {
      const res = await runQualityEvalSuite({
        mode,
        caseIds: Array.isArray(body.caseIds) ? body.caseIds : undefined
      });
      completeAdminJob(job.jobId, { totalCases: res.totalCases, passedCases: res.passedCases, passRate: res.passRate, averageScore: res.averageScore }, `Hoàn tất kiểm thử AI (${mode}): ${res.passedCases}/${res.totalCases} đạt (${res.passRate}%).`);
      return res;
    } catch (err: any) {
      failAdminJob(job.jobId, err?.message || 'Lỗi khi chạy bộ kiểm thử AI.');
      throw err;
    }
  });

  // Phase 7 — Admin AI Studio Settings
  app.get('/api/v1/admin/ai-studio/settings', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    return getAdminAiStudioSettings();
  });

  app.put('/api/v1/admin/ai-studio/settings', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as {
      autoCitationGuardEnabled?: boolean;
      defaultPersonaMode?: 'AUTO' | 'EXPERT' | 'LECTURER';
      defaultMaxCitations?: number;
      enableDynamicEvalRandomizer?: boolean;
    };
    return updateAdminAiStudioSettings(body, actor.displayLabel);
  });

  // Kiểm tra trạng thái hoạt động (ping trực tiếp + độ trễ) của tất cả mô hình AI đang cấu hình trên NLUATSO
  app.post('/api/v1/admin/ai-health-check', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    return checkAllAiModelsHealth();
  });

  // Chỉ ADMIN mới được bật/tắt từng mô hình AI hoặc thay đổi thứ tự ưu tiên
  app.put('/api/v1/admin/ai-routing', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as {
      preferredProvider?: 'auto' | 'anthropic' | 'openai' | 'gemini' | 'nhub' | 'deepseek';
      enabledProviders?: { anthropic?: boolean; openai?: boolean; gemini?: boolean; nhub?: boolean; deepseek?: boolean };
    };
    await saveAiRoutingConfig(body, actor.displayLabel);
    return getAiModelsStatusSnapshot();
  });

  // Trả về danh sách gọn nhẹ chỉ gồm số hiệu văn bản (~30 KB) để đồng bộ hàng loạt không tốn Egress
  app.get('/api/v1/admin/document-numbers', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    const db = getDbPool();
    if (!db) return { total: 0, docNumbers: [] as string[] };
    const res = await db.query<{ doc_number: string }>(`SELECT doc_number FROM legal_documents`);
    const docNumbers = res.rows.map((r) => String(r.doc_number || '').trim()).filter(Boolean);
    return { total: docNumbers.length, docNumbers };
  });

  app.get('/api/v1/admin/overview', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const query = (req.query || {}) as { workflowStatus?: string; healthFilter?: string; q?: string; limit?: string; onlyR2?: string; onlyAutoCrawlPending?: string; onlyApiSources?: string };
    const dbRes = await dbGetAdminOverview({
      workflowStatus: query.workflowStatus,
      healthFilter: query.healthFilter,
      q: query.q,
      limit: query.limit ? Number(query.limit) : 120,
      onlyR2: query.onlyR2 === 'true' || query.onlyR2 === '1',
      onlyAutoCrawlPending: query.onlyAutoCrawlPending === 'true' || query.onlyAutoCrawlPending === '1',
      onlyApiSources: query.onlyApiSources === 'true' || query.onlyApiSources === '1'
    });
    const overview = dbRes ?? getAdminOverview();
    const r2Enabled = Boolean((process.env.R2_PUBLIC_BASE_URL || '').trim());
    if (actor.role === 'STAFF') {
      return {
        ...overview,
        r2Enabled,
        auditLogs: [],
        stats: { ...overview.stats, totalAudits: 0 }
      };
    }
    return { ...overview, r2Enabled };
  });

  // Quét nhanh các văn bản có 0 mục trong Postgres để phát hiện những văn bản THIẾU TỆP / RỖNG trên Cloudflare R2 (404)
  app.post('/api/v1/admin/r2/audit-missing', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const db = getDbPool();
    const r2Enabled = Boolean((process.env.R2_PUBLIC_BASE_URL || '').trim());
    if (!db) {
      return reply.code(503).send({ error: 'NO_DB', message: 'Không kết nối được cơ sở dữ liệu.' });
    }
    if (!r2Enabled) {
      return {
        r2Enabled: false,
        totalCandidates: 0,
        checked: 0,
        offset: 0,
        nextOffset: 0,
        missingCount: 0,
        missing: []
      };
    }

    const body = (req.body || {}) as { limit?: number; offset?: number };
    const limit = Math.max(50, Math.min(400, Number(body.limit) || 250));
    const offset = Math.max(0, Number(body.offset) || 0);

    const rowsRes = await db.query<{
      id: string;
      doc_number: string;
      title: string;
      doc_type: string;
      source_name: string | null;
      source_url: string | null;
      total_candidates: number;
    }>(
      `SELECT
         d.id,
         d.doc_number,
         d.title,
         d.doc_type,
         d.source_name,
         d.source_url,
         COUNT(*) OVER()::int AS total_candidates
       FROM legal_documents d
       WHERE NOT EXISTS (SELECT 1 FROM legal_provisions lp WHERE lp.document_id = d.id)
       ORDER BY d.updated_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    const rows = rowsRes.rows;
    const totalCandidates = rows.length > 0 ? Number(rows[0].total_candidates) || rows.length : 0;
    const missing: Array<{
      id: string;
      docNumber: string;
      title: string;
      docType: string;
      sourceName: string;
      sourceUrl: string | null;
      r2Slug: string;
      httpStatus: number;
    }> = [];

    const BATCH_SIZE = 20;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const slice = rows.slice(i, i + BATCH_SIZE);
      const checks = await Promise.all(
        slice.map(async (row) => {
          const head = await checkR2DocumentHead(row.doc_number);
          return { row, head };
        })
      );
      for (const { row, head } of checks) {
        if (!head.ok) {
          missing.push({
            id: row.id,
            docNumber: row.doc_number,
            title: row.title,
            docType: row.doc_type,
            sourceName: row.source_name || '',
            sourceUrl: row.source_url || null,
            r2Slug: head.slug,
            httpStatus: head.httpStatus
          });
        }
      }
    }

    return {
      r2Enabled: true,
      totalCandidates,
      checked: rows.length,
      offset,
      nextOffset: offset + rows.length,
      missingCount: missing.length,
      missing
    };
  });

  app.post('/api/v1/admin/documents', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const parsed = createDocSchema.safeParse(req.body);
    if (!parsed.success) {
      const badFields = Object.keys(parsed.error.flatten().fieldErrors).join(', ');
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: `Dữ liệu chưa hợp lệ ở trường: ${badFields || 'thông tin bắt buộc'} (kiểm tra độ dài hoặc định dạng ngày YYYY-MM-DD).`
      });
    }
    const dbRes = await dbCreateCmsDocument(parsed.data, actor.actorId, actor.displayLabel);
    const res = dbRes ?? createCmsDocument({ ...parsed.data, actor: actor.actorId });
    if (res.error) {
      return reply.code(409).send({ error: 'DUPLICATE_DOC', message: res.error });
    }
    return reply.code(201).send(res.document);
  });

  app.patch('/api/v1/admin/documents/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as Record<string, any>;
    const cleanStr = (v: unknown): string | undefined =>
      typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
    const patch = {
      title: cleanStr(body.title),
      issuingBody: cleanStr(body.issuingBody),
      field: cleanStr(body.field),
      issueDate: cleanStr(body.issueDate),
      effectiveDate: cleanStr(body.effectiveDate),
      validityStatus: cleanStr(body.validityStatus) as any,
      sourceName: cleanStr(body.sourceName),
      sourceUrl: cleanStr(body.sourceUrl)
    };
    const dbRes = await dbUpdateCmsDocument(id, patch, actor.actorId, actor.displayLabel);
    const updated = dbRes ?? updateCmsDocument(id, patch, actor.actorId, `[${actor.displayLabel}] Cập nhật thông tin hồ sơ văn bản.`);
    if (!updated) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản cần cập nhật.' });
    }
    return updated;
  });

  const bulkWorkflowSchema = z.object({
    preview:z.boolean().optional(),
    previewHash:z.string().regex(/^[0-9a-f]{64}$/).optional(),
    ids: z.array(z.string().min(1)).max(2000).optional(),
    fromStatus: z.enum(['DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED']).optional(),
    targetStatus: z.enum(['DRAFT', 'IN_REVIEW', 'APPROVED', 'REJECTED']).default('APPROVED'),
    onlyWithProvisions: z.boolean().optional(),
    onlyR2: z.boolean().optional(),
    onlyApiSources: z.boolean().optional(),
    reviewNote: z.string().max(400).optional()
  });

  app.post('/api/v1/admin/documents/bulk-workflow', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const parsed = bulkWorkflowSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_BODY', details: parsed.error.flatten() });
    }
    const { ids, fromStatus, targetStatus, onlyWithProvisions, onlyR2, onlyApiSources, reviewNote } = parsed.data;
    if ((!ids || ids.length === 0) && !fromStatus && !onlyR2 && !onlyApiSources) {
      return reply.code(400).send({
        error: 'MISSING_TARGET',
        message: 'Cần truyền danh sách ids, trạng thái nguồn (fromStatus), chế độ duyệt kho R2 hoặc nguồn APIBox/DLPL.'
      });
    }
    if(!parsed.data.preview && !parsed.data.previewHash)
      return reply.code(409).send({error:'PREVIEW_REQUIRED',message:'Cần xem trước danh sách trước khi áp dụng.'});
    const dbRes = await dbBulkTransitionCmsWorkflow({
      preview:parsed.data.preview,previewHash:parsed.data.previewHash,
      ids,
      fromStatus,
      targetStatus,
      onlyWithProvisions: Boolean(onlyWithProvisions),
      onlyR2: Boolean(onlyR2),
      onlyApiSources: Boolean(onlyApiSources),
      reviewNote,
      actorId: actor.actorId,
      actorLabel: actor.displayLabel
    });
    if(!dbRes)return reply.code(503).send({error:'DB_UNAVAILABLE',message:'Chưa kết nối kho dữ liệu.'});
    if(dbRes.conflict)return reply.code(409).send({error:'STALE_PREVIEW',message:'Kho đã thay đổi. Vui lòng xem lại danh sách.'});
    return dbRes;
  });

  app.patch('/api/v1/admin/documents/:id/workflow', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const parsed = workflowSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Trạng thái duyệt không hợp lệ.' });
    }
    const dbRes = await dbTransitionCmsWorkflow(id, parsed.data.workflowStatus, parsed.data.reviewNote || '', actor.actorId, actor.displayLabel);
    const updated = dbRes ?? transitionCmsWorkflow(id, parsed.data.workflowStatus, parsed.data.reviewNote || '', actor.actorId);
    if (!updated) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản trong CMS.' });
    }
    return updated;
  });

  app.post('/api/v1/admin/documents/bulk-import', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const parsed = bulkImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Danh sách JSON nhập hàng loạt không đúng cấu trúc chuẩn (cần mảng items hợp lệ).'
      });
    }
    const dbRes = await dbBulkImportCms(parsed.data.items, Boolean(parsed.data.upsert));
    return dbRes ?? bulkImportCmsDocuments(parsed.data.items, Boolean(parsed.data.upsert));
  });

  app.post('/api/v1/admin/audit/:auditId/rollback', async (req, reply) => {
    const actor=requireAdmin(req,reply);
    if (!actor) return;
    const { auditId } = req.params as { auditId: string };
    const dbRes = await dbRollbackAudit(auditId,actor.actorId);
    const res = dbRes ?? rollbackFromAudit(auditId);
    if (res.error) {
      return reply.code(400).send({ error: 'ROLLBACK_FAILED', message: res.error });
    }
    return { rolledBack: true, document: res.document,restoredCount:dbRes?.restoredCount };
  });

  // Xem trước kết quả tự tách Chương - Mục - Điều - Khoản - Điểm
  app.post('/api/v1/admin/provisions/parse-preview', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    const parsed = provisionImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Nội dung toàn văn cần từ 10 đến 5.000.000 ký tự.' });
    }
    const result = parseVietnameseLegalText(parsed.data.rawText);
    const quality = evaluateLegalExtractionQuality(parsed.data.rawText, result.nodes, 'TEXT');
    return { ...result, quality };
  });

  // Tách và lưu toàn bộ cây điều khoản vào bảng legal_provisions trên Supabase
  app.post('/api/v1/admin/documents/:id/provisions/import', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const parsed = provisionImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Nội dung toàn văn không hợp lệ.' });
    }

    const result = parseVietnameseLegalText(parsed.data.rawText);
    if (result.nodes.length === 0) {
      return reply.code(400).send({
        error: 'NO_PROVISIONS_FOUND',
        message: 'Không nhận diện được cấu trúc Chương / Mục / Điều / Khoản / Điểm nào trong văn bản.'
      });
    }

    const dbSaved = await dbReplaceDocumentProvisions(
      id,
      result.nodes,
      parsed.data.replaceExisting ?? true,
      actor.actorId,
      actor.displayLabel
    ).catch(err=>{
      if(err?.message==='STAFF_DRAFT_ONLY')return 'FORBIDDEN' as const;
      throw err;
    });
    if(dbSaved==='FORBIDDEN')return reply.code(403).send({error:'FORBIDDEN',message:'Staff chỉ nạp nội dung vào bản nháp do mình tạo.'});
    if (!dbSaved) {
      return {
        documentId: id,
        docNumber: 'DEMO',
        importedCount: result.nodes.length,
        stats: result.stats,
        savedToDatabase: false,
        message: 'Đã tách thành công ở chế độ thử nghiệm (chưa kết nối cơ sở dữ liệu).'
      };
    }

    return {
      ...dbSaved,
      stats: result.stats,
      savedToDatabase: true,
      message: `Đã tách và lưu vĩnh viễn ${dbSaved.importedCount} mục cấu trúc của văn bản ${dbSaved.docNumber} vào Supabase.`
    };
  });

  // Xóa văn bản sai số hiệu / dữ liệu rác khỏi kho Supabase
  app.delete('/api/v1/admin/documents/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const dbRes = await dbDeleteCmsDocument(id, actor.actorId, actor.displayLabel);
    if (!dbRes) {
      return reply.code(400).send({ error: 'DEMO_MODE', message: 'Chỉ hỗ trợ xóa vĩnh viễn khi đã kết nối Supabase.' });
    }
    if (!dbRes.deleted) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản cần xóa.' });
    }
    return { deleted: true, id, docNumber: dbRes.docNumber };
  });

  // Trích xuất văn bản thuần từ tệp .docx tải lên (base64) để tự tách điều khoản
  app.post('/api/v1/admin/provisions/extract-docx', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    const body = (req.body || {}) as { base64?: string };
    if (typeof body.base64 !== 'string' || body.base64.length < 20) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Tệp .docx không hợp lệ.' });
    }
    try {
      const buf = Buffer.from(body.base64, 'base64');
      const text = extractTextFromDocx(buf);
      if (!text || text.length < 10) {
        return reply.code(400).send({
          error: 'EMPTY_DOCX',
          message: 'Không đọc được nội dung chữ trong tệp .docx này (tệp có thể là ảnh scan hoặc định dạng .doc cũ).'
        });
      }
      return { text, length: text.length };
    } catch {
      return reply.code(400).send({ error: 'PARSE_ERROR', message: 'Lỗi giải nén tệp .docx.' });
    }
  });

  // Tự kéo toàn văn trực tiếp từ sourceUrl (HTML hoặc .docx đính kèm) của văn bản đích trong kho
  app.post('/api/v1/admin/documents/:id/fetch-source-text', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    const { id } = req.params as { id: string };
    const { document: doc } = await fetchSingleLegalDocument(id);
    if (!doc || !doc.sourceUrl) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản đích hoặc văn bản chưa có link nguồn.' });
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(doc.sourceUrl, {
        signal: controller.signal,
        headers: { 'User-Agent': 'NLaws-Official-Sync/2.0 (+https://nnetwork.site)' }
      }).finally(() => clearTimeout(timer));

      if (!res.ok) {
        return reply.code(400).send({ error: 'FETCH_FAILED', message: `Không thể tải trang nguồn (HTTP ${res.status}). Hãy tải file .docx hoặc copy dán tay vào Ô 3.` });
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('wordprocessingml') || doc.sourceUrl.toLowerCase().endsWith('.docx')) {
        const buf = Buffer.from(await res.arrayBuffer());
        const text = extractTextFromDocx(buf);
        if (text.length >= 40) return { text, length: text.length, sourceUrl: doc.sourceUrl };
      }

      const html = await res.text();
      // Kiểm tra link .docx đính kèm nếu trang HTML không có Điều 1
      const stripped = html
        .replace(/<script[\s\S]*?<\/script>/gi, '\n')
        .replace(/<style[\s\S]*?<\/style>/gi, '\n')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      const startIdx = stripped.search(/(?:^|\n)\s*(?:PHẦN\s+|CHƯƠNG\s+[IVXLCDM\d]+|Điều\s+1\b)/i);
      if (startIdx >= 0) {
        const text = stripped.slice(startIdx).trim();
        return { text, length: text.length, sourceUrl: doc.sourceUrl };
      }

      const docxMatch = html.match(/href=["']([^"']+\.docx(?:\?[^"']*)?)["']/i);
      if (docxMatch) {
        const docxUrl = new URL(docxMatch[1], doc.sourceUrl).toString();
        const docxRes = await fetch(docxUrl, { headers: { 'User-Agent': 'NLaws-Official-Sync/2.0' } });
        if (docxRes.ok) {
          const text = extractTextFromDocx(Buffer.from(await docxRes.arrayBuffer()));
          if (text.length >= 40) return { text, length: text.length, sourceUrl: docxUrl };
        }
      }

      return reply.code(400).send({
        error: 'NO_HTML_TEXT',
        message: 'Trang nguồn này chỉ đính kèm file PDF scan (không có văn bản chữ HTML/.docx). Vui lòng copy nội dung hoặc tải tệp .docx/.txt lên ở Ô 2.'
      });
    } catch (err: any) {
      return reply.code(400).send({
        error: 'FETCH_ERROR',
        message: `Lỗi kết nối nguồn gốc: ${err?.message || 'timeout'}. Vui lòng tải tệp .docx/.txt lên ở Ô 2.`
      });
    }
  });

  // Xuất lại toàn văn hiện đang lưu trong kho của 1 văn bản để Quản trị viên rà soát & sửa trực tiếp
  app.get('/api/v1/admin/documents/:id/provisions/text', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    const { id } = req.params as { id: string };
    const decoded = decodeURIComponent(id).trim();
    const db = getDbPool();

    if (db) {
      try {
        const docRes = await db.query(
          `SELECT id, doc_number, title FROM legal_documents WHERE id::text = $1 OR LOWER(doc_number) = LOWER($1) LIMIT 1`,
          [decoded]
        );
        if (docRes.rows.length > 0) {
          const doc = docRes.rows[0];
          const provRes = await db.query(
            `SELECT level, code, heading, content FROM legal_provisions WHERE document_id = $1 ORDER BY order_index ASC`,
            [doc.id]
          );
          const lines: string[] = [];
          for (const row of provRes.rows) {
            const lvl = String(row.level || '');
            const code = String(row.code || '').trim();
            const heading = String(row.heading || '').trim();
            const content = String(row.content || '').trim();
            if (lvl === 'PART' && code.toLowerCase() === 'phần mở đầu' && content) {
              lines.push(content);
            } else if (lvl === 'PART' || lvl === 'CHAPTER' || lvl === 'SECTION') {
              lines.push(heading && heading !== code ? `${code}: ${heading}` : code);
            } else if (lvl === 'ARTICLE') {
              lines.push(heading && heading !== code ? `${code}. ${heading}` : code);
              if (content && content !== heading && content !== code) {
                lines.push(content);
              }
            } else if (lvl === 'CLAUSE') {
              const prefix = code.replace(/^Khoản\s+/i, '');
              lines.push(content.startsWith(`${prefix}.`) ? content : `${prefix}. ${content}`);
            } else if (lvl === 'POINT') {
              const prefix = code.replace(/^Điểm\s+/i, '');
              lines.push(content.startsWith(`${prefix})`) ? content : `${prefix}) ${content}`);
            } else if (content) {
              lines.push(content);
            }
          }
          if (provRes.rows.length > 0) {
            return {
              documentId: doc.id,
              docNumber: doc.doc_number,
              title: doc.title,
              provisionCount: provRes.rows.length,
              text: lines.join('\n'),
              source: 'POSTGRES' as const
            };
          }
          // Fallback đọc Cloudflare R2 cho ~7.500+ văn bản lưu toàn văn ngoài Postgres
          const r2Res = await fetchRawTextFromR2(doc.doc_number);
          if (r2Res.found && r2Res.rawText) {
            const parsedR2 = parseVietnameseLegalText(r2Res.rawText);
            return {
              documentId: doc.id,
              docNumber: doc.doc_number,
              title: doc.title,
              provisionCount: parsedR2.nodes.length,
              text: r2Res.rawText,
              source: 'R2' as const,
              r2Status: 'OK' as const
            };
          }
          return {
            documentId: doc.id,
            docNumber: doc.doc_number,
            title: doc.title,
            provisionCount: 0,
            text: '',
            source: 'NONE' as const,
            r2Status: r2Res.status
          };
        }
      } catch {
        // fallback below
      }
    }

    const { document: found } = await fetchSingleLegalDocument(decoded);
    if (!found) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản trong kho.' });
    }
    const flatLines: string[] = [];
    const walk = (nodes: any[]) => {
      for (const n of nodes || []) {
        if (n.level === 'PART' || n.level === 'CHAPTER' || n.level === 'SECTION') {
          flatLines.push(n.heading && n.heading !== n.code ? `${n.code}: ${n.heading}` : n.code);
        } else if (n.level === 'ARTICLE') {
          flatLines.push(n.heading && n.heading !== n.code ? `${n.code}. ${n.heading}` : n.code);
          if (n.content && n.content !== n.heading && n.content !== n.code) flatLines.push(n.content);
        } else if (n.level === 'CLAUSE') {
          const prefix = String(n.code || '').replace(/^Khoản\s+/i, '');
          flatLines.push(`${prefix}. ${n.content || ''}`);
        } else {
          const prefix = String(n.code || '').replace(/^Điểm\s+/i, '');
          flatLines.push(`${prefix}) ${n.content || ''}`);
        }
        if (n.children?.length) walk(n.children);
      }
    };
    walk(found.provisions || []);
    return {
      documentId: found.id,
      docNumber: found.docNumber,
      title: found.title,
      provisionCount: flatLines.length,
      text: flatLines.join('\n')
    };
  });

  // Trích xuất toàn văn từ tệp .docx, .doc, .pdf, .txt, .md tải lên (base64)
  app.post('/api/v1/admin/provisions/extract-file', async (req, reply) => {
    if (!requireStaffOrAdmin(req, reply)) return;
    const body = (req.body || {}) as { filename?: string; base64?: string };
    if (typeof body.filename !== 'string' || typeof body.base64 !== 'string' || body.base64.length < 10) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Thiếu tên tệp hoặc nội dung tệp tải lên.' });
    }
    try {
      const result = await extractTextFromUploadedFile(body.filename, body.base64);
      return result;
    } catch (err: any) {
      return reply.code(400).send({
        error: 'EXTRACT_ERROR',
        message: err?.message || 'Không thể đọc nội dung tệp tải lên.'
      });
    }
  });

  app.get('/api/v1/admin/embeddings/stats', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return await getEmbeddingIndexStats();
  });

  app.post('/api/v1/admin/embeddings/sync', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as { batchSize?: number };
    const batchSize = typeof body.batchSize === 'number' ? body.batchSize : 200;
    const job = createAdminJob({
      jobType: 'EMBEDDINGS_SYNC',
      moduleLabel: 'Tìm kiếm ngữ nghĩa',
      title: `Đồng bộ vector Embeddings (lô ${batchSize} điều khoản)`,
      actor: actor.displayLabel,
      initialPhase: 'Đang tạo vector cho các điều khoản chưa được đánh chỉ mục...',
      total: batchSize
    });
    updateAdminJob(job.jobId, { percent: 20, currentItem: `Đang xử lý tối đa ${batchSize} điều khoản...` });
    try {
      const res = await indexMissingProvisionEmbeddings(batchSize);
      completeAdminJob(job.jobId, res, `Hoàn tất đồng bộ vector Embeddings (lô ${batchSize}).`);
      return res;
    } catch (err: any) {
      failAdminJob(job.jobId, err?.message || 'Lỗi đồng bộ Embeddings.');
      throw err;
    }
  });

  app.post('/api/v1/admin/documents/audit-clean-titles', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const res = await dbAuditAndCleanCorruptedTitles();
    if (!res) {
      return reply.code(503).send({
        error: 'DB_UNAVAILABLE',
        message: 'Chưa kết nối CSDL PostgreSQL.'
      });
    }
    return res;
  });

  // ============================================================
  // QUẢN LÝ TÀI KHOẢN (STAFF & KHÁCH) — CHỈ ADMIN
  // ============================================================
  app.get('/api/v1/admin/users', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const [items, proMap, aiUsageSummary] = await Promise.all([
      listManagedUsers(),
      listActiveProSubscriptions(),
      getTodayAiUsageSummary(10)
    ]);
    const pricing = getProPricingConfig();
    const enriched = items.map((u) => {
      const sub = proMap.get(u.username.toLowerCase());
      return {
        ...u,
        isPro: Boolean(sub?.isPro),
        proExpiresAt: sub?.expiresAt ?? null,
        proActivatedBy: sub?.activatedBy ?? null,
        aiUsedToday: aiUsageSummary.byUsername[u.username.toLowerCase()] ?? 0
      };
    });
    return {
      total: enriched.length,
      billingEnabled: pricing.billingEnabled,
      activeProCount: proMap.size,
      aiUsageSummary,
      items: enriched
    };
  });

  app.post('/api/v1/admin/users/:username/pro', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const username = String((req.params as { username: string }).username || '').trim().toLowerCase();
    if (!username) {
      return reply.code(400).send({ error: 'INVALID_USERNAME', message: 'Thiếu tên đăng nhập.' });
    }
    const schema = z.object({
      action: z.enum(['grant', 'revoke']),
      durationDays: z.number().int().min(1).max(3650).optional()
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Tham số cấp/thu hồi Pro không hợp lệ.' });
    }
    if (parsed.data.action === 'grant') {
      const days = parsed.data.durationDays ?? 30;
      const sub = await activateUserProSubscription({
        username,
        durationDays: days,
        activatedBy: actor.actorId
      });
      pushSystemLog('INFO', 'SYSTEM', `Admin cấp quyền Pro (${days} ngày) cho @${username}.`);
      return { ok: true, subscription: sub };
    }
    const sub = await revokeUserProSubscription(username, actor.actorId);
    pushSystemLog('INFO', 'SYSTEM', `Admin thu hồi quyền Pro của @${username}.`);
    return { ok: true, subscription: sub };
  });

  app.post('/api/v1/admin/users', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const body = (req.body || {}) as {
      username?: string;
      password?: string;
      role?: string;
      displayName?: string;
      email?: string;
      phone?: string;
    };
    const role = body.role === 'STAFF' ? 'STAFF' : 'USER';
    const res = await adminCreateManagedUser({
      username: String(body.username || ''),
      password: String(body.password || ''),
      role,
      displayName: body.displayName,
      email: body.email,
      phone: body.phone
    });
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.error, message: res.message });
    }
    return reply.code(201).send(res.record);
  });

  app.post('/api/v1/admin/users/:id/reset-password', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as { newPassword?: string };
    const res = await adminResetManagedUserPassword(id, String(body.newPassword || ''));
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.error, message: res.message });
    }
    return res.record;
  });

  app.patch('/api/v1/admin/users/:id/status', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as { isActive?: boolean };
    const res = await adminToggleManagedUserActive(id, Boolean(body.isActive));
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.error, message: res.message });
    }
    return res.record;
  });

  app.delete('/api/v1/admin/users/:id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const { id } = req.params as { id: string };
    const deleted = await adminDeleteManagedUser(id);
    if (!deleted) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy tài khoản cần xóa.' });
    }
    return { deleted: true, id };
  });

  // ============================================================
  // THEO DÕI LƯU LƯỢNG TRUY CẬP (TRAFFIC ANALYTICS)
  // ============================================================
  const trafficVisitSchema = z.object({
    visitorId: z.string().min(4).max(80),
    sessionId: z.string().min(4).max(80),
    eventType: z.enum(['SESSION_START', 'TAB_VIEW']),
    tabKey: z.string().min(1).max(40),
    referrer: z.string().max(1000).optional(),
    utmSource: z.string().max(100).optional(),
    utmMedium: z.string().max(100).optional(),
    utmCampaign: z.string().max(100).optional()
  });

  app.post('/api/v1/analytics/visit', async (req) => {
    const parsed = trafficVisitSchema.safeParse(req.body);
    if (!parsed.success) return { recorded: false };
    const hdr = req.headers;
    const rawIp =
      (typeof hdr['x-forwarded-for'] === 'string' ? hdr['x-forwarded-for'].split(',')[0] : '') ||
      req.ip ||
      '';
    const country =
      (typeof hdr['cf-ipcountry'] === 'string' && hdr['cf-ipcountry']) ||
      (typeof hdr['x-vercel-ip-country'] === 'string' && hdr['x-vercel-ip-country']) ||
      '';
    const rawCity =
      (typeof hdr['x-vercel-ip-city'] === 'string' && hdr['x-vercel-ip-city']) || '';
    let city = '';
    try {
      city = rawCity ? decodeURIComponent(rawCity) : '';
    } catch {
      city = rawCity;
    }

    const authHeader = typeof hdr.authorization === 'string' ? hdr.authorization : '';
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const verifiedSession = bearerToken ? verifySessionToken(bearerToken) : null;

    return await recordTrafficEvent({
      ...parsed.data,
      userAgent: typeof hdr['user-agent'] === 'string' ? hdr['user-agent'] : '',
      country,
      city,
      ipHash: hashIpAddress(rawIp),
      userUsername: verifiedSession?.username,
      userDisplayName: verifiedSession?.displayName || verifiedSession?.username,
      userRole: verifiedSession?.role
    });
  });

  app.get('/api/v1/admin/analytics/traffic', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const q = (req.query || {}) as { days?: string };
    const days = Number(q.days || 30);
    return await getTrafficAnalyticsOverview(Number.isFinite(days) ? days : 30);
  });

  // ============================================================
  // TÙY CHỈNH GIAO DIỆN & CÂU CHỮ TRỰC TIẾP (LIVE UI CONFIG)
  // ============================================================
  app.get('/api/v1/ui-config', async () => {
    return await getSiteUiConfig();
  });

  app.put('/api/v1/admin/ui-config', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    if (!req.body || typeof req.body !== 'object') {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Cấu hình giao diện không hợp lệ.' });
    }
    return await saveSiteUiConfig(req.body, actor.actorId);
  });

  app.post('/api/v1/admin/ui-config/reset', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    return await resetSiteUiConfig(actor.actorId);
  });

  // ============================================================
  // QUẢN TRỊ LUẬT MỚI & THAM SỐ PHÁP LÝ ĐỘNG (ADMIN + STAFF)
  // ============================================================
  app.get('/api/v1/legal-runtime-config', async () => {
    return await getLegalRuntimeConfig();
  });

  app.put('/api/v1/admin/legal-runtime-config', async (req, reply) => {
    const actor = requireAdmin(req,reply);
    if(!actor)return;
    if (!req.body || typeof req.body !== 'object') {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Dữ liệu tham số pháp lý không hợp lệ.' });
    }
    return await saveLegalRuntimeConfig(req.body, actor.displayLabel || actor.actorId);
  });

  app.post('/api/v1/admin/legal-runtime-config/reset', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    return await resetLegalRuntimeConfig(actor.displayLabel || actor.actorId);
  });

  // ============================================================
  // QUẢN LÝ TỪ KHÓA CẤM ĐẶT TÊN DOANH NGHIỆP (PHÂN HỆ T -> PHÂN HỆ R)
  // ============================================================
  app.get('/api/v1/admin/company-name/prohibited-keywords', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    return await getProhibitedCompanyNameKeywordsState(true);
  });

  app.post('/api/v1/admin/company-name/prohibited-keywords', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as {
      keyword?: string;
      keywords?: string[];
      category?: ProhibitedNameCategory;
      legalBasis?: string;
      note?: string;
      severity?: 'ERROR' | 'WARNING';
    };
    const rawList = Array.isArray(body.keywords)
      ? body.keywords
      : typeof body.keyword === 'string'
        ? body.keyword.split(/\r?\n|,/)
        : [];
    const cleaned = rawList.map((x) => String(x || '').trim()).filter((x) => x.length >= 2);
    if (cleaned.length === 0) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Vui lòng nhập ít nhất 1 từ khóa cấm (tối thiểu 2 ký tự).'
      });
    }
    return await addProhibitedCompanyNameKeywords(
      {
        keywords: cleaned,
        category: body.category,
        legalBasis: body.legalBasis,
        note: body.note,
        severity: body.severity
      },
      actor.displayLabel || actor.actorId
    );
  });

  app.patch('/api/v1/admin/company-name/prohibited-keywords/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as {
      keyword?: string;
      category?: ProhibitedNameCategory;
      legalBasis?: string;
      note?: string;
      severity?: 'ERROR' | 'WARNING';
      enabled?: boolean;
    };
    const updated = await updateProhibitedCompanyNameKeyword(
      id,
      body,
      actor.displayLabel || actor.actorId
    );
    if (!updated) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy từ khóa cần cập nhật.' });
    }
    return updated;
  });

  app.delete('/api/v1/admin/company-name/prohibited-keywords/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    return await deleteProhibitedCompanyNameKeyword(id, actor.displayLabel || actor.actorId);
  });

  app.post('/api/v1/admin/company-name/prohibited-keywords/reset', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    return await resetProhibitedCompanyNameKeywords(actor.displayLabel || actor.actorId);
  });

  app.post('/api/v1/admin/legal-runtime-config/suggest-overrides', async (req, reply) => {
    const actor = resolveCmsActor(extractAdminToken(req));
    if (!actor) {
      return reply.code(401).send({
        error: 'UNAUTHORIZED',
        message: 'Vui lòng đăng nhập tài khoản Admin hoặc Nhân sự (Staff) để dùng AI gợi ý luật mới.'
      });
    }
    const body = (req.body || {}) as { focusTopic?: string };
    return await suggestAiLawOverrides({ focusTopic: body.focusTopic });
  });

  // ============================================================
  // BÁO ĐIỆN TỬ PHÁP LUẬT, THỜI SỰ & HOT RESEARCH (AUTO RSS + MANUAL)
  // ============================================================
  const newsCategoryEnum = z.enum([
    'THOI_SU_PHAP_LUAT',
    'TIN_HOT',
    'HOT_RESEARCH',
    'CHINH_SACH_MOI',
    'PHAN_TICH_CHUYEN_SAU'
  ]);

  const createNewsSchema = z.object({
    title: z.string().min(6).max(240),
    summary: z.string().max(600).optional().default(''),
    content: z.string().max(20000).optional().default(''),
    category: newsCategoryEnum.optional().default('THOI_SU_PHAP_LUAT'),
    tags: z.union([z.array(z.string()), z.string()]).optional(),
    coverImageUrl: z.string().max(600).optional(),
    sourceName: z.string().max(120).optional(),
    sourceUrl: z.string().max(600).optional(),
    authorName: z.string().max(120).optional(),
    isFeatured: z.boolean().optional(),
    isPinned: z.boolean().optional(),
    status: z.enum(['PUBLISHED', 'DRAFT']).optional().default('PUBLISHED')
  });

  const updateNewsSchema = createNewsSchema.partial();

  app.get('/api/v1/news', async (req) => {
    const q = (req.query || {}) as {
      category?: string;
      keyword?: string;
      page?: string;
      pageSize?: string;
    };
    return await listLegalNews({
      category: q.category || 'ALL',
      keyword: q.keyword || '',
      page: Number(q.page || 1),
      pageSize: Number(q.pageSize || 9),
      includeDrafts: false
    });
  });

  app.get('/api/v1/news/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = (req.query || {}) as { view?: string };
    const article = await getLegalNewsById(decodeURIComponent(id), {
      incrementViews: q.view !== '0'
    });
    if (!article || article.status !== 'PUBLISHED') {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy bài viết.' });
    }
    return article;
  });

  app.get('/api/v1/admin/news', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const q = (req.query || {}) as {
      category?: string;
      keyword?: string;
      origin?: string;
      page?: string;
      pageSize?: string;
    };
    return await listLegalNews({
      category: q.category || 'ALL',
      keyword: q.keyword || '',
      origin: q.origin || '',
      page: Number(q.page || 1),
      pageSize: Number(q.pageSize || 20),
      includeDrafts: true
    });
  });

  app.post('/api/v1/admin/news', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const parsed = createNewsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Tiêu đề bài viết phải có ít nhất 6 ký tự và đúng định dạng.'
      });
    }
    const created = await createLegalNewsArticle(parsed.data, actor.displayLabel);
    return reply.code(201).send(created);
  });

  app.put('/api/v1/admin/news/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const parsed = updateNewsSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_BODY', message: 'Dữ liệu cập nhật bài viết không hợp lệ.' });
    }
    const updated = await updateLegalNewsArticle(id, parsed.data);
    if (!updated) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy bài viết cần cập nhật.' });
    }
    return updated;
  });

  app.delete('/api/v1/admin/news/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const deleted = await deleteLegalNewsArticle(id);
    if (!deleted) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy bài viết cần xóa.' });
    }
    return { deleted: true, id };
  });

  app.post('/api/v1/admin/news/sync', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as { contentMode?: 'AUTO_SMART' | 'FULL_ORIGINAL' | 'AI_REWRITE' };
    const mode =
      body.contentMode === 'FULL_ORIGINAL' || body.contentMode === 'AI_REWRITE'
        ? body.contentMode
        : 'AUTO_SMART';
    return await syncAutoLegalNewsFeeds({ contentMode: mode });
  });

  app.get('/api/v1/admin/news/scheduler-status', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const status = await getLegalNewsSchedulerStatus();
    return {
      ...status,
      blueprints: HOT_SEARCH_LEGAL_BLUEPRINTS.map((b) => ({
        key: b.code,
        title: b.title,
        category: b.category,
        hotKeywords: b.hotKeywords,
        searchIntent: b.searchIntent
      }))
    };
  });

  app.post('/api/v1/admin/news/generate-hot-article', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as {
      topic?: string;
      category?: LegalNewsCategory;
      publishImmediately?: boolean;
      inspireFromRecentNews?: boolean;
      mode?: 'SEO_LEGAL_GUIDE' | 'QUOTE_AND_COMMENT' | 'REWRITE_ORIGINAL' | 'VIRAL_SHORT_60S';
      sourceArticleId?: string;
      sourceUrl?: string;
      sourceRawText?: string;
      sourceName?: string;
      editorialTone?: 'SHARP_VIRAL' | 'BALANCED_EXPERT' | 'FRIENDLY_60S';
    };
    const result = await generateHotSearchLegalArticle({
      topic: typeof body.topic === 'string' ? body.topic : undefined,
      category: body.category,
      publishImmediately: body.publishImmediately !== false,
      inspireFromRecentNews: body.inspireFromRecentNews !== false,
      mode: body.mode,
      sourceArticleId: typeof body.sourceArticleId === 'string' ? body.sourceArticleId.trim() || undefined : undefined,
      sourceUrl: typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() || undefined : undefined,
      sourceRawText: typeof body.sourceRawText === 'string' ? body.sourceRawText : undefined,
      sourceName: typeof body.sourceName === 'string' ? body.sourceName.trim() || undefined : undefined,
      editorialTone: body.editorialTone,
      authorName: actor.displayLabel
    });
    return reply.code(201).send(result);
  });

  app.post('/api/v1/admin/news/run-daily-job', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as {
      force?: boolean;
      generateAiArticle?: boolean;
    };
    return await runDailyLegalNewsAutoJob({
      force: body.force !== false,
      generateAiArticle: body.generateAiArticle !== false
    });
  });

  // External Cron endpoint (GitHub Actions / Cron-job.org lúc 06:00 sáng giờ VN = 23:00 UTC)
  app.post('/api/v1/cron/legal-news-daily', async (req, reply) => {
    const provided =
      (typeof req.headers['x-cron-secret'] === 'string' && req.headers['x-cron-secret'].trim()) ||
      extractAdminToken(req) ||
      '';
    const expectedCandidates = [process.env.CRON_SECRET, process.env.ADMIN_SECRET]
      .map((v) => String(v || '').trim())
      .filter(Boolean);

    const isAuthorized =
      expectedCandidates.length > 0 &&
      expectedCandidates.some((expected) => {
        const a = Buffer.from(provided);
        const b = Buffer.from(expected);
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      });

    if (!isAuthorized) {
      return reply.code(401).send({
        error: 'UNAUTHORIZED_CRON',
        message: 'Thiếu hoặc sai x-cron-secret / x-admin-secret.'
      });
    }

    const body = (req.body || {}) as { force?: boolean; generateAiArticle?: boolean };
    return await runDailyLegalNewsAutoJob({
      force: Boolean(body.force),
      generateAiArticle: body.generateAiArticle !== false
    });
  });

  // =========================================================================
  // CỤM QUẢN LÝ VĂN BẢN PHÁP LUẬT & TỰ NỐI QUAN HỆ (LEGAL CLUSTERS)
  // =========================================================================
  app.get('/api/v1/clusters', async (req) => {
    const q = String(((req.query || {}) as { q?: string }).q || '').trim().toLowerCase();
    const clusters = await listLegalClusters();
    if (!q) return { clusters, total: clusters.length };
    const filtered = clusters.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.field.toLowerCase().includes(q) ||
        (c.rootDocNumber || '').toLowerCase().includes(q) ||
        c.members.some(
          (m) =>
            m.docNumber.toLowerCase().includes(q) ||
            (m.title || '').toLowerCase().includes(q)
        )
    );
    return { clusters: filtered, total: filtered.length };
  });

  app.get('/api/v1/clusters/by-document', async (req) => {
    const docNumber = String(((req.query || {}) as { docNumber?: string }).docNumber || '').trim();
    if (!docNumber) return { docNumber: '', clusters: [] };
    const clusters = await getClustersForDocumentNumber(docNumber);
    return { docNumber, clusters };
  });

  app.get('/api/v1/clusters/by-document/:docNumber', async (req) => {
    const { docNumber } = req.params as { docNumber: string };
    const decoded = decodeURIComponent(docNumber);
    const clusters = await getClustersForDocumentNumber(decoded);
    return { docNumber: decoded, clusters };
  });

  app.get('/api/v1/admin/clusters', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const [clusters, edges] = await Promise.all([
      listLegalClusters(),
      dbListDocumentRelations()
    ]);
    const docSet = new Set<string>();
    for (const c of clusters) {
      for (const m of c.members) docSet.add(m.docNumber.toLowerCase());
    }
    return {
      clusters,
      stats: {
        totalClusters: clusters.length,
        manualClusters: clusters.filter((c) => !c.autoGenerated).length,
        autoClusters: clusters.filter((c) => c.autoGenerated).length,
        totalClusteredDocs: docSet.size,
        totalRelationsInDb: (edges || []).length
      }
    };
  });

  // Theo dõi tiến trình trực tiếp các tác vụ quản trị Admin
  app.get('/api/v1/admin/jobs', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const jobs = listAdminJobs(20);
    return {
      ok: true,
      activeCount: jobs.filter((j) => j.status === 'RUNNING').length,
      jobs
    };
  });

  app.get('/api/v1/admin/jobs/:jobId', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const { jobId } = req.params as { jobId: string };
    const job = getAdminJob(jobId);
    if (!job) {
      return reply.code(404).send({ error: 'JOB_NOT_FOUND', message: 'Không tìm thấy tiến trình quản trị này.' });
    }
    return { ok: true, job };
  });

  app.post('/api/v1/admin/clusters/auto-sync', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as { async?: boolean };
    const query = (req.query || {}) as { async?: string };
    const runAsync = body.async === true || query.async === '1' || query.async === 'true';

    if (runAsync) {
      const existing = findActiveAdminJobByType('CLUSTER_AUTO_SYNC');
      if (existing) {
        return { ok: true, async: true, reused: true, jobId: existing.jobId, job: existing };
      }
      const job = createAdminJob({
        jobType: 'CLUSTER_AUTO_SYNC',
        moduleLabel: 'Cụm văn bản',
        title: 'Quét kho & Tự nối cụm văn bản luật',
        actor: actor.displayLabel,
        initialPhase: 'Đang khởi chạy quét kho luật...'
      });

      void (async () => {
        try {
          const result = await syncAutoRelationsAndClusters(actor.displayLabel, (u) => {
            updateAdminJob(job.jobId, u);
          });
          completeAdminJob(
            job.jobId,
            result,
            `Hoàn tất: quét ${result.scannedDocs} văn bản, phát hiện ${result.detectedRelations} quan hệ (lưu mới ${result.createdRelations}), tổng ${result.totalClusters} cụm (${result.totalClusteredDocs} văn bản).`
          );
        } catch (err: any) {
          failAdminJob(job.jobId, err?.message || 'Lỗi không xác định khi quét cụm văn bản.');
        }
      })();

      return { ok: true, async: true, jobId: job.jobId, job };
    }

    const job = createAdminJob({
      jobType: 'CLUSTER_AUTO_SYNC',
      moduleLabel: 'Cụm văn bản',
      title: 'Quét kho & Tự nối cụm văn bản luật',
      actor: actor.displayLabel
    });
    try {
      const result = await syncAutoRelationsAndClusters(actor.displayLabel, (u) => {
        updateAdminJob(job.jobId, u);
      });
      completeAdminJob(
        job.jobId,
        result,
        `Hoàn tất: quét ${result.scannedDocs} văn bản, lưu mới ${result.createdRelations} quan hệ, tổng ${result.totalClusters} cụm.`
      );
      return result;
    } catch (err: any) {
      failAdminJob(job.jobId, err?.message || 'Lỗi quét cụm văn bản.');
      throw err;
    }
  });

  const clusterUpsertSchema = z.object({
    id: z.string().max(200).nullable().optional(),
    name: z.string().trim().min(2).max(500),
    field: z.string().max(200).nullable().optional(),
    description: z.string().max(2000).nullable().optional(),
    rootDocNumber: z.string().max(160).nullable().optional(),
    members: z
      .array(
        z.object({
          docNumber: z.string().trim().min(1).max(160),
          role: z.enum([
            'ROOT',
            'REPLACE',
            'AMEND',
            'DETAIL',
            'GUIDE',
            'CONSOLIDATE',
            'RELATED',
            'SUPERSEDED'
          ]),
          note: z.string().max(1500).nullable().optional(),
          relationSource: z.string().max(50).nullable().optional()
        })
      )
      .default([])
  });

  app.post('/api/v1/admin/clusters', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const parsed = clusterUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Tên cụm phải có ít nhất 3 ký tự và danh sách thành viên hợp lệ.'
      });
    }
    const validSources = new Set(['AUTO_TITLE', 'AUTO_TEXT', 'DB_RELATION', 'MANUAL']);
    try {
      const saved = await upsertLegalCluster(
        {
          id: parsed.data.id || undefined,
          name: parsed.data.name,
          field: parsed.data.field || 'Tổng hợp',
          description: parsed.data.description || '',
          rootDocNumber: parsed.data.rootDocNumber || null,
          members: parsed.data.members.map((m) => ({
            docNumber: m.docNumber,
            role: m.role as ClusterMemberRole,
            note: (m.note || '').slice(0, 600),
            relationSource: (validSources.has(String(m.relationSource || ''))
              ? m.relationSource
              : 'MANUAL') as 'AUTO_TITLE' | 'AUTO_TEXT' | 'DB_RELATION' | 'MANUAL'
          }))
        },
        actor.displayLabel
      );
      return reply.code(201).send(saved);
    } catch (err: any) {
      return reply.code(400).send({
        error: 'SAVE_CLUSTER_FAILED',
        message: err?.message || 'Không thể lưu cụm văn bản.'
      });
    }
  });

  app.put('/api/v1/admin/clusters/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const parsed = clusterUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const detail = firstIssue ? ` (${firstIssue.path.join('.')}: ${firstIssue.message})` : '';
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: `Dữ liệu cập nhật cụm văn bản không hợp lệ${detail}.`
      });
    }
    const validSources = new Set(['AUTO_TITLE', 'AUTO_TEXT', 'DB_RELATION', 'MANUAL']);
    try {
      const saved = await upsertLegalCluster(
        {
          id: decodeURIComponent(id),
          name: parsed.data.name,
          field: parsed.data.field || 'Tổng hợp',
          description: parsed.data.description || '',
          rootDocNumber: parsed.data.rootDocNumber || null,
          members: parsed.data.members.map((m) => ({
            docNumber: m.docNumber,
            role: m.role as ClusterMemberRole,
            note: (m.note || '').slice(0, 600),
            relationSource: (validSources.has(String(m.relationSource || ''))
              ? m.relationSource
              : 'MANUAL') as 'AUTO_TITLE' | 'AUTO_TEXT' | 'DB_RELATION' | 'MANUAL'
          }))
        },
        actor.displayLabel
      );
      return saved;
    } catch (err: any) {
      return reply.code(400).send({
        error: 'SAVE_CLUSTER_FAILED',
        message: err?.message || 'Không thể cập nhật cụm văn bản.'
      });
    }
  });

  app.delete('/api/v1/admin/clusters/:id', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const decodedId = decodeURIComponent(id);
    try {
      const deleted = await deleteLegalCluster(decodedId);
      if (!deleted) {
        return reply.code(404).send({
          error: 'NOT_FOUND',
          message: 'Không tìm thấy cụm văn bản cần xóa (có thể cụm đã bị xóa trước đó hoặc chỉ là bản xem trước chưa lưu).'
        });
      }
      return { deleted: true, id: decodedId };
    } catch (err: any) {
      return reply.code(500).send({
        error: 'DELETE_CLUSTER_FAILED',
        message: err?.message || 'Lỗi máy chủ khi xóa cụm văn bản.'
      });
    }
  });

  app.post('/api/v1/admin/relations', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      sourceDocNumber: z.string().min(2).max(100),
      targetDocNumber: z.string().min(2).max(100),
      relationType: z.enum([
        'AMEND',
        'SUPPLEMENT',
        'REPLACE',
        'REPEAL',
        'SUSPEND',
        'CORRECT',
        'GUIDE',
        'DETAIL',
        'CONSOLIDATE',
        'RELATED'
      ]),
      legalBasisText: z.string().min(3).max(500),
      effectiveDate: z.string().nullable().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Thiếu số hiệu văn bản nguồn/đích hoặc căn cứ liên kết.'
      });
    }
    const res = await dbCreateDocumentRelation(parsed.data);
    if (!res) {
      return reply.code(503).send({
        error: 'DB_UNAVAILABLE',
        message: 'Cơ sở dữ liệu chưa kết nối để lưu quan hệ văn bản.'
      });
    }
    if (res.error) {
      return reply.code(400).send({ error: 'RELATION_ERROR', message: res.error });
    }
    return reply.code(201).send(res.edge);
  });

  // ============================================================
  // KIỂM TOÁN & SỬA LỖI KHO DỮ LIỆU LUẬT (DATA AUDIT + AI VERIFY)
  // ============================================================
  app.get('/api/v1/admin/data-audit', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    try {
      return await runFullRepositoryDataAudit();
    } catch (err: any) {
      return reply.code(500).send({
        error: 'DATA_AUDIT_FAILED',
        message: err?.message || 'Không thể quét kiểm toán kho văn bản.'
      });
    }
  });

  app.get('/api/v1/admin/data-audit/preamble-status', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    try {
      return await getPreambleCoverageStats();
    } catch (err: any) {
      return reply.code(500).send({
        error: 'PREAMBLE_STATUS_FAILED',
        message: err?.message || 'Không thể kiểm tra tỷ lệ Căn cứ ban hành.'
      });
    }
  });

  app.post('/api/v1/admin/data-audit/backfill-preamble', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      limit: z.number().int().min(1).max(500).optional(),
      dryRun: z.boolean().optional(),
      docNumbers: z.array(z.string().min(1)).max(80).optional()
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Tham số bù Căn cứ ban hành không hợp lệ (limit từ 1 đến 500).'
      });
    }
    try {
      const job = startPreambleBackfillJob({
        actor: actor.displayLabel || 'Admin',
        limit: parsed.data.limit ?? 20,
        dryRun: parsed.data.dryRun ?? false,
        docNumbers: parsed.data.docNumbers
      });
      return reply.code(202).send({ job });
    } catch (err: any) {
      return reply.code(500).send({
        error: 'PREAMBLE_BACKFILL_FAILED',
        message: err?.message || 'Không thể khởi chạy tiến trình bù Căn cứ ban hành.'
      });
    }
  });

  app.post('/api/v1/admin/data-audit/upgrade-html-sources', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      limit: z.number().int().min(1).max(500).optional(),
      dryRun: z.boolean().optional(),
      docNumbers: z.array(z.string().min(1)).max(80).optional()
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Tham số nâng cấp nguồn HTML sạch không hợp lệ (limit từ 1 đến 500).'
      });
    }
    try {
      const job = startCleanHtmlSourceUpgradeJob({
        actor: actor.displayLabel || 'Admin',
        limit: parsed.data.limit ?? 20,
        dryRun: parsed.data.dryRun ?? false,
        docNumbers: parsed.data.docNumbers
      });
      return reply.code(202).send({ job });
    } catch (err: any) {
      return reply.code(500).send({
        error: 'UPGRADE_HTML_SOURCES_FAILED',
        message: err?.message || 'Không thể khởi chạy tiến trình nâng cấp nguồn HTML sạch.'
      });
    }
  });

  app.post('/api/v1/admin/data-audit/auto-clean-pipeline', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      limit: z.number().int().min(1).max(500).optional(),
      dryRun: z.boolean().optional(),
      autoQuarantine: z.boolean().optional()
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Tham số pipeline làm sạch kho không hợp lệ (limit từ 1 đến 500).'
      });
    }
    try {
      const job = startAutoCleanRepositoryPipeline({
        actor: actor.displayLabel || 'Admin',
        limit: parsed.data.limit ?? 20,
        dryRun: parsed.data.dryRun ?? false,
        autoQuarantine: parsed.data.autoQuarantine ?? true
      });
      return reply.code(202).send({ job });
    } catch (err: any) {
      return reply.code(500).send({
        error: 'AUTO_CLEAN_PIPELINE_FAILED',
        message: err?.message || 'Không thể khởi chạy pipeline tự động làm sạch kho.'
      });
    }
  });

  const sampleIds=z.array(z.string().trim().min(1).max(160)).min(1).max(10)
    .refine(ids=>new Set(ids).size===ids.length);
  function evaluationError(reply:FastifyReply,err:unknown){
    const code=err instanceof Error ? err.message : '';
    if(code==='AUDIT_FRAME_CHANGED')return reply.code(409).send({error:code,message:'Không khớp danh sách cố định 500 mẫu. Không tự chọn lại.'});
    if(code==='AUDIT_BUSY')return reply.code(409).send({error:code,message:'Đang kiểm định một lô. Vui lòng đợi lô trước hoàn thành.'});
    if(code==='AUDIT_PROVIDER_UNAVAILABLE')return reply.code(503).send({error:code,message:'AI chưa trả kết quả. Kiểm tra cấu hình và hạn mức trong AI Studio. Chưa có điểm.'});
    return reply.code(503).send({error:'AUDIT_FAILED',message:'Không đọc được mẫu hoặc dịch vụ kiểm định chưa sẵn sàng. Chưa có điểm.'});
  }
  app.post('/api/v1/admin/data-audit/evaluate',async(req,reply)=>{
    if(!requireStaffOrAdmin(req,reply))return;
    const input=z.discriminatedUnion('mode',[
      z.object({mode:z.literal('CONTROL')}).strict(),
      z.object({mode:z.literal('RANDOM'),cohort:z.object({
        run:z.string().uuid(),manifest:z.string().regex(/^[a-f0-9]{64}$/),batch:z.number().int().min(1).max(50)
      }).strict().optional()}).strict(),
      z.object({mode:z.literal('SELECTED'),docIds:sampleIds}).strict()
    ]).safeParse(req.body);
    if(!input.success)return reply.code(400).send({error:'INVALID_BODY',message:'Chọn bộ mẫu chuẩn, mẫu ngẫu nhiên hoặc 1–10 văn bản khác nhau.'});
    reply.header('Cache-Control','private, no-store');
    const {data}=input;
    try{
      return (await runAuditEvaluation(data.mode,data.mode==='SELECTED'?data.docIds:undefined,data.mode==='RANDOM'?data.cohort:undefined)).run;
    }catch(err){return evaluationError(reply,err);}
  });

  app.post('/api/v1/admin/data-audit/ai-verify', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      docIds: sampleIds
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Cần chọn từ 1 đến 10 văn bản khác nhau để AI kiểm định.'
      });
    }
    try {
      return await verifyAuditItemsWithAi(parsed.data.docIds);
    } catch (err: any) {
      return evaluationError(reply,err);
    }
  });

  app.post('/api/v1/admin/data-audit/fix-titles', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as { docIds?: string[] };
    const docIds = Array.isArray(body.docIds) ? body.docIds.map(String).filter(Boolean) : undefined;
    try {
      return await fixBadTitlesInDb(docIds);
    } catch (err: any) {
      return reply.code(500).send({
        error: 'FIX_TITLES_FAILED',
        message: err?.message || 'Không thể sửa hàng loạt tên văn bản lỗi.'
      });
    }
  });

  app.post('/api/v1/admin/data-audit/quarantine', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      docIds: z.array(z.string().min(1)).min(1).max(200),
      targetStatus: z.enum(['IN_REVIEW', 'DRAFT']).optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Cần chọn ít nhất 1 văn bản để cách ly khỏi AI.'
      });
    }
    try {
      return await quarantineDocumentsInDb(parsed.data.docIds, parsed.data.targetStatus || 'IN_REVIEW');
    } catch (err: any) {
      return reply.code(500).send({
        error: 'QUARANTINE_FAILED',
        message: err?.message || 'Không thể cách ly các văn bản đã chọn.'
      });
    }
  });

  app.post('/api/v1/admin/data-audit/apply-fix', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      docId: z.string().min(1),
      newTitle: z.string().min(4).max(500),
      newDocNumber: z.string().max(100).optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Tên văn bản mới không hợp lệ (tối thiểu 4 ký tự).'
      });
    }
    try {
      return await applyAuditTitleFixInDb(
        parsed.data.docId,
        parsed.data.newTitle,
        parsed.data.newDocNumber
      );
    } catch (err: any) {
      return reply.code(400).send({
        error: 'APPLY_FIX_FAILED',
        message: err?.message || 'Không thể cập nhật tên văn bản.'
      });
    }
  });

  app.post('/api/v1/admin/data-audit/deep-scan', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      autoHealPg: z.boolean().optional()
    });
    const parsed = schema.safeParse(req.body || {});
    if(!parsed.success)return reply.code(400).send({error:'INVALID_BODY'});
    if(parsed.data.autoHealPg && actor.role!=='ADMIN')return reply.code(403).send({error:'FORBIDDEN',message:'Chỉ Admin được ghi dữ liệu gốc.'});
    const job = startFullRepositoryDeepAuditJob({
      actor: actor.displayLabel || 'Quản trị viên',
      autoHealPg: parsed.success ? parsed.data.autoHealPg : false
    });
    return reply.code(202).send({ job });
  });

  app.get('/api/v1/admin/data-audit/deep-scan/latest', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    return {
      result: getLastFullDeepAuditResult(),
      activeJob: findActiveAdminJobByType('FULL_DEEP_AUDIT')
    };
  });

  app.post('/api/v1/admin/data-audit/heal-db-batch', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      docIds: z.array(z.string().min(1)).min(1).max(30)
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Vui lòng gửi danh sách từ 1 đến 30 mã văn bản cần làm sạch DB gốc.'
      });
    }
    return await healDocumentsBatchInDb({
      documentIds: parsed.data.docIds,
      actorId: actor.actorId,
      actorLabel: actor.displayLabel
    });
  });

  app.post('/api/v1/admin/data-audit/heal-db', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      docId: z.string().min(1)
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Thiếu mã văn bản (docId).'
      });
    }
    try {
      return await healDocumentProvisionsInDb({
        documentId: parsed.data.docId,
        actorId: actor.actorId,
        actorLabel: actor.displayLabel
      });
    } catch (err: any) {
      return reply.code(400).send({
        error: 'HEAL_DB_FAILED',
        message: err?.message || 'Không thể làm sạch DB gốc cho văn bản này.'
      });
    }
  });

  app.post('/api/v1/admin/data-audit/patch-missing-article', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      docId: z.string().min(1),
      articleNumber: z.number().int().min(1).max(2000),
      heading: z.string().max(400).optional(),
      rawContent: z.string().min(10).max(50000),
      overwriteIfExists: z.boolean().optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Thiếu mã văn bản, số Điều (1–2000) hoặc nội dung Điều khoản hợp lệ (tối thiểu 10 ký tự).'
      });
    }
    try {
      return await patchMissingArticleInDb({
        documentId: parsed.data.docId,
        articleNumber: parsed.data.articleNumber,
        heading: parsed.data.heading,
        rawContent: parsed.data.rawContent,
        overwriteIfExists: parsed.data.overwriteIfExists ?? false,
        actorId: actor.actorId,
        actorLabel: actor.displayLabel
      });
    } catch (err: any) {
      return reply.code(400).send({
        error: 'PATCH_MISSING_ARTICLE_FAILED',
        message: err?.message || 'Không thể vá Điều khoản bị khuyết.'
      });
    }
  });

  // ============================================================
  // NHẬP TỰ ĐỘNG 4 TAB TỪ VBPL.VN (DÒ KHO TRƯỚC + KÉO VĂN BẢN LIÊN QUAN)
  // ============================================================
  app.post('/api/v1/admin/vbpl/preflight', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as { urlOrItemId?: string; docNumber?: string };
    try {
      return await preflightCheckVbplInSupabase({
        urlOrItemId: body.urlOrItemId,
        docNumber: body.docNumber
      });
    } catch (err: any) {
      return reply.code(500).send({
        error: 'VBPL_PREFLIGHT_FAILED',
        message: err?.message || 'Không thể dò kiểm tra văn bản trong kho.'
      });
    }
  });

  app.post('/api/v1/admin/vbpl/import', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      urlOrItemId: z.string().min(4).max(1000),
      forceOverwrite: z.boolean().optional(),
      autoApprove: z.boolean().optional(),
      autoPullRelated: z.boolean().optional(),
      maxRelatedPull: z.number().int().min(0).max(10).optional()
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Thiếu liên kết hoặc mã ItemID VBPL.vn hợp lệ.'
      });
    }
    try {
      if(actor.role==='STAFF' && parsed.data.forceOverwrite)return reply.code(403).send({error:'FORBIDDEN',message:'Staff không được ghi đè văn bản.'});
      return await importFromVbplUrl({
        urlOrItemId: parsed.data.urlOrItemId,
        forceOverwrite: Boolean(parsed.data.forceOverwrite),
        autoApprove: actor.role === 'ADMIN' ? parsed.data.autoApprove === true : false,
        autoPullRelated: parsed.data.autoPullRelated !== false,
        maxRelatedPull: parsed.data.maxRelatedPull ?? 5,
        actorId: actor.actorId,
        actorLabel: actor.displayLabel
      });
    } catch (err: any) {
      return reply.code(500).send({
        error: 'VBPL_IMPORT_FAILED',
        message: err?.message || 'Không thể kéo dữ liệu từ VBPL.vn.'
      });
    }
  });

  app.post('/api/v1/admin/vbpl/auto-crawl', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      docTypeFilter: z.enum(['ALL', 'LUAT', 'NGHI_DINH', 'THONG_TU', 'NGHI_QUYET', 'QUYET_DINH']).optional(),
      sourceMode: z.enum(['AUTO', 'CHINHPHU_DIRECT', 'APIBOX', 'DLPL', 'VBPL_DIRECT']).optional(),
      targetNewCount: z.number().int().min(1).max(30).optional(),
      startPage: z.number().int().min(1).max(500).optional(),
      maxPages: z.number().int().min(1).max(12).optional(),
      autoApprove: z.boolean().optional(),
      autoPullRelated: z.boolean().optional(),
      maxRelatedPerDoc: z.number().int().min(0).max(5).optional(),
      checkDuplicatesOnly: z.boolean().optional(),
    issuedFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    issuedTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_BODY',
        message: 'Tham số quét tự động VBPL.vn không hợp lệ.'
      });
    }
    try {
      if(actor.role==='STAFF' && !parsed.data.checkDuplicatesOnly)
        return reply.code(403).send({error:'FORBIDDEN',message:'Nhân sự chỉ được dò trùng.'});
      return await runAutoCrawlVbplBatch({
        docTypeFilter: parsed.data.docTypeFilter ?? 'ALL',
        sourceMode: parsed.data.sourceMode ?? 'AUTO',
        targetNewCount: parsed.data.targetNewCount ?? 10,
        startPage: parsed.data.startPage ?? 1,
        maxPages: parsed.data.maxPages ?? 5,
        autoApprove: actor.role === 'ADMIN' ? parsed.data.autoApprove === true : false,
        autoPullRelated: parsed.data.autoPullRelated !== false,
        maxRelatedPerDoc: parsed.data.maxRelatedPerDoc ?? 2,
        checkDuplicatesOnly: Boolean(parsed.data.checkDuplicatesOnly),
      issuedFrom: parsed.data.issuedFrom,
      issuedTo: parsed.data.issuedTo,
        actorId: actor.actorId,
        actorLabel: actor.displayLabel
      });
    } catch (err: any) {
      return reply.code(500).send({
        error: 'VBPL_AUTOCRAWL_FAILED',
        message: err?.message || 'Không thể chạy quét tự động hàng loạt từ VBPL.vn.'
      });
    }
  });

  // =========================================================================
  // SYSTEM LOGS & RUNTIME HEALTH (CHỈ ADMIN)
  // =========================================================================
  app.get('/api/v1/admin/system-logs', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const q = (req.query as Record<string, string | undefined>) || {};
    const rawLevel = String(q.level || 'ALL').toUpperCase();
    const level: 'ALL' | SystemLogLevel =
      rawLevel === 'ERROR' || rawLevel === 'WARN' || rawLevel === 'INFO' ? rawLevel : 'ALL';
    const rawSource = String(q.source || 'ALL').toUpperCase();
    const source: 'ALL' | SystemLogSource =
      rawSource === 'HTTP' || rawSource === 'CONSOLE' || rawSource === 'SYSTEM' ? rawSource : 'ALL';
    const search = typeof q.search === 'string' ? q.search : '';
    const limit = Number.parseInt(String(q.limit || '200'), 10);

    const [database, snapshot] = await Promise.all([
      checkDatabaseHealth(),
      Promise.resolve(getSystemLogsSnapshot({ level, source, search, limit }))
    ]);

    return {
      database: {
        connected: database.connected
      },
      ...snapshot
    };
  });

  app.delete('/api/v1/admin/system-logs', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    clearSystemLogs(actor.displayLabel);
    return { ok: true };
  });

  app.post('/api/v1/admin/cache/refresh', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const t0 = Date.now();
    const { r2CacheCleared } = invalidateLegalDocsCache();
    invalidateAdminStatsCache();
    const res = await fetchActiveLegalDocumentsMeta();
    const durationMs = Date.now() - t0;
    const cacheVersion = getLegalDocsCacheVersion();
    pushSystemLog(
      'INFO',
      'SYSTEM',
      `[CACHE] ${actor.displayLabel} đã làm mới toàn bộ cache (${res.documents.length} văn bản, xóa ${r2CacheCleared} bản R2, ${durationMs}ms, v${cacheVersion}).`
    );
    return {
      ok: true,
      docCount: res.documents.length,
      r2CacheCleared,
      isDemoDataset: res.isDemoDataset,
      cacheVersion,
      durationMs
    };
  });

  app.post('/api/v1/admin/system-health-check', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;

    const dbStart = Date.now();
    const dbCheckPromise = checkDatabaseHealth().then((d) => ({
      connected: d.connected,
      latencyMs: Date.now() - dbStart
    }));

    const r2Configured = Boolean(
      (process.env.R2_PUBLIC_BASE_URL || '').trim() ||
      (process.env.R2_BUCKET_NAME || '').trim()
    );
    const r2Start = Date.now();
    const r2CheckPromise = (async () => {
      if (!r2Configured) {
        return { configured: false, reachable: false, latencyMs: 0, sampleDocNumber: null as string | null };
      }
      try {
        const metaPreview = await fetchActiveLegalDocumentsMeta().catch(() => null);
        const candidates = [
          '31/2024/QH15',
          ...(metaPreview?.documents || []).slice(0, 3).map((d) => d.docNumber)
        ].filter(Boolean);
        let lastSample = candidates[0] || '31/2024/QH15';
        let lastStatus = 0;
        for (const sample of candidates) {
          lastSample = sample;
          const head = await checkR2DocumentHead(sample);
          lastStatus = head.httpStatus;
          if (head.ok) {
            return {
              configured: true,
              reachable: true,
              latencyMs: Date.now() - r2Start,
              sampleDocNumber: sample,
              httpStatus: head.httpStatus
            };
          }
        }
        return {
          configured: true,
          reachable: false,
          latencyMs: Date.now() - r2Start,
          sampleDocNumber: lastSample,
          httpStatus: lastStatus
        };
      } catch {
        return {
          configured: true,
          reachable: false,
          latencyMs: Date.now() - r2Start,
          sampleDocNumber: '31/2024/QH15'
        };
      }
    })();

    const [database, r2, meta, aiSnapshot] = await Promise.all([
      dbCheckPromise,
      r2CheckPromise,
      fetchActiveLegalDocumentsMeta().catch(() => null),
      getAiModelsStatusSnapshot()
    ]);

    const configuredModels = (aiSnapshot.models || []).filter((m) => m.configured);
    const activeProviders = configuredModels.map((m) => `${m.label} (${m.model})`);

    pushSystemLog(
      'INFO',
      'SYSTEM',
      `[HEALTH] DB=${database.connected ? 'OK' : 'ERR'} (${database.latencyMs}ms) | R2=${r2.reachable ? 'OK' : r2.configured ? 'WARN' : 'OFF'} (${r2.latencyMs}ms) | AI=${activeProviders.length} provider(s)`
    );

    return {
      checkedAt: new Date().toISOString(),
      database,
      r2,
      ai: {
        activeProvidersCount: activeProviders.length,
        activeProviders,
        priorityOrder: aiSnapshot.priorityOrder || []
      },
      cache: {
        cacheVersion: getLegalDocsCacheVersion(),
        warmedDocs: meta?.documents.length ?? 0
      }
    };
  });


  // ============================================================
  // GIÁM SÁT TRỰC QUAN ORACLE VM & ĐIỀU KHIỂN OPS (CHỈ ADMIN)
  // ============================================================
  app.get('/api/v1/admin/oracle-telemetry', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    return await getOracleTelemetrySnapshot();
  });

  app.post('/api/v1/admin/oracle-action', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const schema = z.object({
      action: z.enum(['refresh_cache', 'telegram_test', 'backup_pg_r2', 'pm2_reload_api', 'clear_logs'])
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ ok: false, message: 'Hành động quản trị không hợp lệ.' });
    }
    try {
      return await executeOracleOpsAction(parsed.data.action as OracleOpsActionType, actor.displayLabel);
    } catch (err) {
      return reply.code(500).send({
        ok: false,
        action: parsed.data.action,
        message: err instanceof Error ? err.message : 'Lỗi thực thi tác vụ Oracle Ops.'
      });
    }
  });

  // ============================================================
  // QUẢN TRỊ KHO MẪU VĂN BẢN SOẠN THẢO AI (HYBRID: 45 MẪU GỐC + DB)
  // ============================================================
  app.get('/api/v1/admin/draft-templates', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const items = await getMergedLegalDocTemplates({ includeInactive: true });
    return {
      total: items.length,
      customCount: items.filter((i) => i.isCustom).length,
      overriddenCount: items.filter((i) => i.isOverridden).length,
      inactiveCount: items.filter((i) => i.isActive === false).length,
      groups: Object.entries(TEMPLATE_GROUP_LABELS).map(([code, label]) => ({ code, label })),
      items
    };
  });

  app.post('/api/v1/admin/draft-templates', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    try {
      const saved = await upsertDraftTemplate(
        {
          ...Object.fromEntries(["formFields","formatStandard","category","tags","legalBasisDocs"].map(k => [k,body[k]])),
          code: String(body.code || ''),
          group: String(body.group || 'KINH_DOANH_THUONG_MAI') as any,
          groupLabel: body.groupLabel ? String(body.groupLabel) : undefined,
          title: String(body.title || ''),
          legalBasis: String(body.legalBasis || ''),
          recommendedDocTypeCode: String(body.recommendedDocTypeCode || 'HOP_DONG'),
          defaultSubject: String(body.defaultSubject || ''),
          keyClauses: Array.isArray(body.keyClauses) ? body.keyClauses.map(String) : [],
          baseTemplateMarkdown: body.baseTemplateMarkdown ? String(body.baseTemplateMarkdown) : undefined,
          sourceRef: body.sourceRef ? String(body.sourceRef) : undefined,
          isOfficialForm: Boolean(body.isOfficialForm),
          isActive: body.isActive !== false
        },
        actor.username || 'admin'
      );
      pushSystemLog('INFO', 'ADMIN', `[DRAFT_TEMPLATE] ${actor.username || 'admin'} saved template ${saved.code}`);
      return { ok: true, item: saved };
    } catch (err: any) {
      return reply.code(400).send({
        error: 'INVALID_TEMPLATE',
        message: err?.message || 'Không thể lưu mẫu văn bản.'
      });
    }
  });

  app.delete('/api/v1/admin/draft-templates/:code', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { code } = req.params as { code: string };
    const result = await deleteOrResetDraftTemplate(code);
    pushSystemLog('INFO', 'ADMIN', `[DRAFT_TEMPLATE] ${actor.username || 'admin'} ${result.action} ${result.code}`);
    return { ok: true, ...result };
  });

  app.post('/api/v1/admin/draft-templates/extract-file', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const body = (req.body || {}) as { filename?: string; fileBase64?: string };
    if (!body.filename || !body.fileBase64) {
      return reply.code(400).send({
        error: 'INVALID_FILE',
        message: 'Vui lòng chọn tệp .docx, .doc, .pdf, .txt hoặc .md hợp lệ.'
      });
    }
    try {
      const extracted = await extractTextFromUploadedFile(body.filename, body.fileBase64);
      const text = typeof extracted === 'string' ? extracted : extracted.text;
      return { ok: true, text: text.trim() };
    } catch (err: any) {
      return reply.code(400).send({
        error: 'EXTRACT_FAILED',
        message: err?.message || 'Không thể đọc nội dung tệp tải lên.'
      });
    }
  });

  // PR 9B: 5-Layer Self-Learning Legal Engine Telemetry & Governance
  app.get('/api/v1/admin/self-learning/telemetry', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const report = await getSelfLearningTelemetry();
    return actor.role === 'ADMIN' ? {...report, pendingFeedback:await listPendingFeedback()} : report;
  });

  app.post('/api/v1/admin/self-learning/feedback/:id/review', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const id = z.string().uuid().safeParse((req.params as {id:string}).id);
    const parsed = z.object({action:z.enum(['APPROVE','DISMISS'])}).safeParse(req.body);
    if (!id.success || !parsed.success) return reply.code(400).send({message:'Phiếu hoặc thao tác không hợp lệ.'});
    const ok = await reviewFeedback(id.data, parsed.data.action, actor.username || 'admin');
    if (!ok) return reply.code(409).send({message:'Phiếu đã được xử lý hoặc không còn trong hàng chờ.'});
    return {ok};
  });

  app.post('/api/v1/admin/self-learning/patterns/:id/governance', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const { id } = req.params as { id: string };
    const body = (req.body || {}) as { action?: 'ENABLE' | 'DISABLE' | 'ROLLBACK' };
    const action = body.action === 'ENABLE' || body.action === 'ROLLBACK' ? body.action : 'DISABLE';
    const updated = await updateSelfLearningPatternGovernance({
      patternIdOrKey: id,
      action,
      actorUsername: actor.username || 'admin'
    });
    if (!updated) {
      return reply.code(404).send({
        error: 'PATTERN_NOT_FOUND',
        message: 'Không tìm thấy mẫu tự học tương ứng.'
      });
    }
    pushSystemLog('INFO', 'ADMIN', `[PR9B_SELF_LEARNING] ${actor.username || 'admin'} ${action} ${updated.patternKey}`);
    return { ok: true, pattern: updated };
  });

  // vN3.5.1: Kiểm tra & duyệt nhanh 30 Bộ luật / Luật nền tảng trực tiếp từ Admin CMS
  app.get('/api/v1/admin/core-statutes/audit', async (req, reply) => {
    const actor = requireStaffOrAdmin(req, reply);
    if (!actor) return;
    const report = await runCoreStatutesAuditOrSync({
      apply: false,
      actorUsername: actor.username || 'staff'
    });
    return reply.header('Cache-Control', 'no-store').send(report);
  });

  app.post('/api/v1/admin/core-statutes/sync', async (req, reply) => {
    const actor = requireAdmin(req, reply);
    if (!actor) return;
    const report = await runCoreStatutesAuditOrSync({
      apply: true,
      actorUsername: actor.username || 'admin'
    });
    pushSystemLog(
      'INFO',
      'ADMIN',
      `[CORE_STATUTES_SYNC] ${actor.username || 'admin'} đã duyệt/đồng bộ ${report.updated} văn bản nền tảng.`
    );
    return reply.header('Cache-Control', 'no-store').send(report);
  });
}
