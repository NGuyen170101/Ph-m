import { datedDocument } from '../services/datedDocumentService.js';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { resolveCmsActor } from './adminRoutes.js';
import { evaluateNativeDocumentFidelity } from '../services/nativeReaderAudit.js';
import { dbSearchMatchingProvisions, fetchActiveLegalDocumentsMeta, fetchSingleLegalDocument } from '../db/repository.js';
import { buildLegalDocumentDocx } from '../services/docxExporter.js';
import { buildContentDispositionHeader, buildLegalDocumentFilenameBase } from '../utils/downloadFilename.js';
import { countAllProvisions, lookupProvisions, type ProvisionLookupQuery } from '../services/provisionService.js';
import { normalizeVietnamese } from '../services/searchService.js';
import {
  autoIngestTargetsWithBudget,
  detectMissingLawTargets,
  type AutoLawTarget
} from '../services/autoLawIngestService.js';

function extractStaffAuthToken(req: FastifyRequest): string | null {
  const headerToken = req.headers['x-admin-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  return null;
}

export async function provisionRoutes(app: FastifyInstance) {
  // vN3.5 P1: Bản gốc PDF/tài liệu nguồn chỉ dành cho Staff/Admin kiểm định nội bộ (không công khai)
  app.get('/api/v1/documents/:id/original',async(req,reply)=>{
    const actor = resolveCmsActor(extractStaffAuthToken(req));
    if (!actor) {
      return reply.code(403).send({
        error: 'FORBIDDEN',
        status: 'STAFF_ONLY',
        message: 'Tài liệu gốc chỉ dành cho biên tập viên và quản trị viên NLaws kiểm định nội bộ.'
      });
    }
    const {id}=req.params as {id:string};
    const {sha}=req.query as {sha?:string};
    const db=(await import('../db/pool.js')).getDbPool();
    const {sourceMeta,publishedFile,readPdf}=await import('../services/ingestion/originalSource.js');
    if(!db || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))return reply.code(404).send({status:'SOURCE_NOT_FOUND'});
    const meta=await sourceMeta(db,id);
    const asset=meta && await publishedFile(db,meta);
    if(!asset)return reply.code(404).send({status:'SOURCE_NOT_FOUND'});
    if(!sha)return reply.header('Cache-Control','no-store').send({id,number:meta!.doc_number,issued:meta!.issued,
      url:asset.url,publication:asset.publication,sha256:asset.sha256,pages:asset.pages,anchors:asset.anchors,format:asset.format});
    if(sha!==asset.sha256 || asset.format!=='PDF')return reply.code(409).send({status:'NEEDS_REVIEW'});
    try{
      const file=await readPdf(asset.url,asset.sha256,asset.publication,asset.locator);
      return reply.type('application/pdf').header('X-Content-Type-Options','nosniff')
        .header('Cache-Control','private, max-age=3600').header('ETag','"'+sha+'"').send(file);
    }catch{return reply.code(503).send({status:'NEEDS_REVIEW'});}
  });

  // vN3.5 P1: Kiểm định 5 tầng (Text / Structure / Table-Media / Metadata-Validity / Render) cho Staff/Admin
  app.get('/api/v1/documents/:id/fidelity-audit', async (req, reply) => {
    const actor = resolveCmsActor(extractStaffAuthToken(req));
    if (!actor) {
      return reply.code(403).send({
        error: 'FORBIDDEN',
        status: 'STAFF_ONLY',
        message: 'Báo cáo kiểm định 5 tầng chỉ dành cho biên tập viên và quản trị viên NLaws.'
      });
    }
    const { id } = req.params as { id: string };
    const single = await fetchSingleLegalDocument(id);
    if (!single.document) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản.' });
    }
    const tocIds: string[] = [];
    const walkToc = (nodes: typeof single.document.provisions | undefined) => {
      if (!Array.isArray(nodes)) return;
      for (const n of nodes) {
        if (!n) continue;
        if (n.id && (n.level === 'ARTICLE' || n.level === 'CHAPTER' || n.level === 'SECTION' || n.level === 'PART')) {
          tocIds.push(n.id);
        }
        walkToc(n.children);
      }
    };
    walkToc(single.document.provisions);
    return reply.header('Cache-Control', 'no-store').send(
      evaluateNativeDocumentFidelity(single.document, { tocIds })
    );
  });
  app.get('/api/v1/provisions/lookup', async (request) => {
    const query = request.query as ProvisionLookupQuery;
    const metaRes = await fetchActiveLegalDocumentsMeta();
    const metaDocs = metaRes.documents;
    let isDemoDataset = metaRes.isDemoDataset;

    const docFilter = query.docNumber ? normalizeVietnamese(query.docNumber) : '';
    const matchedMeta = docFilter
      ? metaDocs.find(
          (d) =>
            normalizeVietnamese(d.docNumber) === docFilter ||
            normalizeVietnamese(d.docNumber).includes(docFilter) ||
            normalizeVietnamese(d.title).includes(docFilter)
        )
      : undefined;

    let matchedDoc = matchedMeta;
    // vN3.5.1: Mặc định tra cứu Điều/Khoản/Điểm chỉ tìm trên văn bản quy phạm pháp luật (loại trừ BAN_AN / AN_LE trừ khi nêu rõ số hiệu)
    const statutoryDocs = metaDocs.filter((d) => String(d.docType) !== 'BAN_AN' && String(d.docType) !== 'AN_LE');
    let searchScope = docFilter ? metaDocs : statutoryDocs;

    if (matchedMeta) {
      const single = await fetchSingleLegalDocument(matchedMeta.id);
      if (single.document) {
        matchedDoc = single.document;
        searchScope = [single.document];
      }
    } else if (!isDemoDataset && (query.keyword || query.article)) {
      const matchedMap = await dbSearchMatchingProvisions({
        keyword: query.keyword || undefined,
        provisionRef: query.article || undefined,
        limit: 80
      });
      searchScope = statutoryDocs
        .filter((d) => matchedMap.has(d.id))
        .map((d) => ({ ...d, provisions: matchedMap.get(d.id) || [] }));
    }

    let items = lookupProvisions(searchScope, query);
    let autoSyncMessage: string | undefined;

    // Nếu văn bản trong kho chưa có toàn văn Điều-Khoản (< 2 nút) -> tự kéo ngay từ cổng chính thức (vbpl.vn / vanban.chinhphu.vn)
    if (items.length === 0 && docFilter) {
      let target: AutoLawTarget | null = null;
      if (matchedDoc && countAllProvisions(matchedDoc) < 2) {
        target = {
          docNumber: matchedDoc.docNumber,
          title: matchedDoc.title,
          docType: matchedDoc.docType,
          issuingBody: matchedDoc.issuingBody || 'Cơ quan nhà nước có thẩm quyền',
          field: matchedDoc.field || 'Pháp luật chung',
          issueDate: matchedDoc.issueDate || '2024-01-01',
          effectiveDate: matchedDoc.effectiveDate || '2024-01-01',
          directUrl: matchedDoc.sourceUrl || undefined,
          keywords: [normalizeVietnamese(matchedDoc.docNumber)]
        };
      } else if (!matchedDoc) {
        const missing = detectMissingLawTargets(query.docNumber || '', undefined, metaDocs, 1);
        target = missing[0] || null;
      }

      if (target) {
        const ingestRes = await autoIngestTargetsWithBudget([target], 6500);
        if (ingestRes.ingested.length > 0) {
          const refreshed = await fetchSingleLegalDocument(target.docNumber);
          isDemoDataset = refreshed.isDemoDataset;
          if (refreshed.document) {
            matchedDoc = refreshed.document;
            items = lookupProvisions([refreshed.document], query);
          }
          autoSyncMessage = `Đã cập nhật toàn văn ${ingestRes.ingested[0].title} (${ingestRes.ingested[0].docNumber}) gồm ${ingestRes.ingested[0].importedProvisions} mục.`;
        } else if (ingestRes.queued.length > 0) {
          autoSyncMessage = `Chờ truy xuất toàn văn ${target.title} (${target.docNumber}) — vui lòng bấm tra cứu lại sau vài giây.`;
        }
      }
    }

    return {
      items,
      total: items.length,
      isDemoDataset,
      autoSyncMessage,
      matchedDoc: matchedDoc
        ? {
            id: matchedDoc.id,
            docNumber: matchedDoc.docNumber,
            title: matchedDoc.title,
            sourceUrl: matchedDoc.sourceUrl,
            provisionCount: countAllProvisions(matchedDoc)
          }
        : undefined
    };
  });

  // Xuất văn bản pháp luật thành tệp Microsoft Word (.docx) chuẩn OOXML (hỗ trợ cả /export-docx và /docx)
  const handleExportLegalDocumentDocx = async (request: any, reply: any) => {
    const { id } = request.params as { id: string };
    const decoded = decodeURIComponent(id).trim();
    const { document: doc } = await fetchSingleLegalDocument(decoded);
    if (!doc) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản để xuất tệp .docx.' });
    }

    const docxBuffer = buildLegalDocumentDocx(await datedDocument(doc));
    const displayBase = buildLegalDocumentFilenameBase(doc);
    const contentDisposition = buildContentDispositionHeader(displayBase, 'docx', 'van-ban-phap-luat');
    return reply
      .header('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .header('Content-Disposition', contentDisposition)
      .header('Access-Control-Expose-Headers', 'Content-Disposition')
      .send(docxBuffer);
  };
  app.get('/api/v1/documents/:id/export-docx', handleExportLegalDocumentDocx);
  app.get('/api/v1/documents/:id/docx', handleExportLegalDocumentDocx);

  // Quét nhanh trang nguồn chính thức của văn bản để lấy link nguồn và link tải file gốc (.pdf/.docx/.doc)
  app.get('/api/v1/documents/:id/source-links', async (request, reply) => {
    const { id } = request.params as { id: string };
    const decoded = decodeURIComponent(id).trim();
    const { documents } = await fetchActiveLegalDocumentsMeta();
    const doc = documents.find(
      (d) => d.id === decoded || d.docNumber.toLowerCase() === decoded.toLowerCase()
    );
    if (!doc) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Không tìm thấy văn bản.' });
    }

    // vN3.5.1 P1: Public chỉ nhận nguồn gốc pháp lý (sourceName), không lộ URL nguồn bên ngoài / link tải file gốc
    const staffActor = resolveCmsActor(extractStaffAuthToken(request));
    if (!staffActor) {
      return {
        documentId: doc.id,
        docNumber: doc.docNumber,
        sourceName: doc.sourceName,
        sourceUrl: null,
        downloadLinks: [],
        accessLevel: 'PUBLIC_PROVENANCE_ONLY' as const
      };
    }

    const downloadLinks: Array<{ label: string; url: string; fileType: string }> = [];
    const seen = new Set<string>();

    if (doc.sourceUrl) {
      if (/\.(?:pdf|docx?|zip)(?:\?|$)/i.test(doc.sourceUrl)) {
        const ext = (doc.sourceUrl.match(/\.(pdf|docx?|zip)/i)?.[1] || 'FILE').toUpperCase();
        downloadLinks.push({ label: `Tải tệp gốc (.${ext})`, url: doc.sourceUrl, fileType: ext });
      } else {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        try {
          const res = await fetch(doc.sourceUrl, {
            signal: controller.signal,
            headers: { 'User-Agent': 'NLaws-Official-Sync/2.0 (+https://nnetwork.site)' }
          });
          if (res.ok) {
            const html = await res.text();
            const linkRe = /<a\s+[^>]*href=["']([^"']+\.(?:pdf|docx?|zip)(?:\?[^"']*)?)["'][^>]*>([\s\S]*?)<\/a>/gi;
            let m: RegExpExecArray | null;
            while ((m = linkRe.exec(html)) !== null && downloadLinks.length < 6) {
              try {
                const absUrl = new URL(m[1], doc.sourceUrl).toString();
                if (seen.has(absUrl)) continue;
                seen.add(absUrl);
                const ext = (absUrl.match(/\.(pdf|docx?|zip)/i)?.[1] || 'FILE').toUpperCase();
                const rawLabel = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
                downloadLinks.push({
                  label: rawLabel && rawLabel.length >= 3 ? `${rawLabel} (.${ext})` : `Tải bản gốc (.${ext})`,
                  url: absUrl,
                  fileType: ext
                });
              } catch {
                // bỏ qua URL lỗi
              }
            }
          }
        } catch {
          // timeout hoặc bị chặn -> vẫn trả về sourceUrl gốc bình thường
        } finally {
          clearTimeout(timer);
        }
      }
    }

    return {
      documentId: doc.id,
      docNumber: doc.docNumber,
      sourceName: doc.sourceName,
      sourceUrl: doc.sourceUrl,
      downloadLinks,
      accessLevel: 'STAFF_FULL' as const
    };
  });
}
