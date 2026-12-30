/**
 * NLaws vN3.5.1 — Top 30 Core Statutes Approval, Validity & VBHN Alias Audit/Sync Service
 * Used by Admin CMS (/api/v1/admin/core-statutes/audit & /sync) to safely inspect and
 * approve verified core Vietnamese statutes that already have parsed provisions (>= 5).
 */

import { getDbPool } from '../db/pool.js';

export interface CoreStatuteSpec {
  key: string;
  docNumber: string;
  aliases: string[];
  title: string;
  docType: 'BO_LUAT' | 'LUAT' | 'NGHI_DINH';
  issueDate: string;
  effectiveDate: string;
  validityStatus: 'CON_HIEU_LUC';
}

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

export const CORE_STATUTES_CATALOG: CoreStatuteSpec[] = [
  { key: 'BLDS_2015', docNumber: '91/2015/QH13', aliases: ['91/2015/QH13'], title: 'Bộ luật Dân sự 2015', docType: 'BO_LUAT', issueDate: '2015-11-24', effectiveDate: '2017-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'BLTTDS_2015', docNumber: '92/2015/QH13', aliases: ['92/2015/QH13'], title: 'Bộ luật Tố tụng dân sự 2015', docType: 'BO_LUAT', issueDate: '2015-11-25', effectiveDate: '2016-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'BLHS_2015', docNumber: '100/2015/QH13', aliases: ['100/2015/QH13', '01/VBHN-VPQH'], title: 'Bộ luật Hình sự 2015 (sửa đổi 2017)', docType: 'BO_LUAT', issueDate: '2015-11-27', effectiveDate: '2018-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'BLTTHS_2015', docNumber: '101/2015/QH13', aliases: ['101/2015/QH13'], title: 'Bộ luật Tố tụng hình sự 2015', docType: 'BO_LUAT', issueDate: '2015-11-27', effectiveDate: '2018-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'BLLD_2019', docNumber: '45/2019/QH14', aliases: ['45/2019/QH14'], title: 'Bộ luật Lao động 2019', docType: 'BO_LUAT', issueDate: '2019-11-20', effectiveDate: '2021-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LDN_2020', docNumber: '59/2020/QH14', aliases: ['59/2020/QH14', '67/VBHN-VPQH'], title: 'Luật Doanh nghiệp 2020', docType: 'LUAT', issueDate: '2020-06-17', effectiveDate: '2021-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LTM_2005', docNumber: '36/2005/QH11', aliases: ['36/2005/QH11', '17/VBHN-VPQH'], title: 'Luật Thương mại 2005', docType: 'LUAT', issueDate: '2005-06-14', effectiveDate: '2006-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LDT_2020', docNumber: '61/2020/QH14', aliases: ['61/2020/QH14'], title: 'Luật Đầu tư 2020', docType: 'LUAT', issueDate: '2020-06-17', effectiveDate: '2021-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LDD_2024', docNumber: '31/2024/QH15', aliases: ['31/2024/QH15'], title: 'Luật Đất đai 2024', docType: 'LUAT', issueDate: '2024-01-18', effectiveDate: '2024-08-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LNO_2023', docNumber: '27/2023/QH15', aliases: ['27/2023/QH15'], title: 'Luật Nhà ở 2023', docType: 'LUAT', issueDate: '2023-11-27', effectiveDate: '2024-08-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LKDBDS_2023', docNumber: '29/2023/QH15', aliases: ['29/2023/QH15'], title: 'Luật Kinh doanh bất động sản 2023', docType: 'LUAT', issueDate: '2023-11-28', effectiveDate: '2024-08-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LHNGD_2014', docNumber: '52/2014/QH13', aliases: ['52/2014/QH13'], title: 'Luật Hôn nhân và gia đình 2014', docType: 'LUAT', issueDate: '2014-06-19', effectiveDate: '2015-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LBHXH_2024', docNumber: '41/2024/QH15', aliases: ['41/2024/QH15'], title: 'Luật Bảo hiểm xã hội 2024', docType: 'LUAT', issueDate: '2024-06-29', effectiveDate: '2025-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LVL_2013', docNumber: '38/2013/QH13', aliases: ['38/2013/QH13'], title: 'Luật Việc làm 2013', docType: 'LUAT', issueDate: '2013-11-16', effectiveDate: '2015-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LTTNDN_2025', docNumber: '67/2025/QH15', aliases: ['67/2025/QH15', '14/2008/QH12'], title: 'Luật Thuế thu nhập doanh nghiệp', docType: 'LUAT', issueDate: '2025-06-14', effectiveDate: '2025-10-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LTTNCN_2007', docNumber: '04/2007/QH12', aliases: ['04/2007/QH12'], title: 'Luật Thuế thu nhập cá nhân 2007', docType: 'LUAT', issueDate: '2007-11-21', effectiveDate: '2009-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LTGTGT_2024', docNumber: '48/2024/QH15', aliases: ['48/2024/QH15'], title: 'Luật Thuế giá trị gia tăng 2024', docType: 'LUAT', issueDate: '2024-11-26', effectiveDate: '2025-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LQLT_2019', docNumber: '38/2019/QH14', aliases: ['38/2019/QH14'], title: 'Luật Quản lý thuế 2019', docType: 'LUAT', issueDate: '2019-06-13', effectiveDate: '2020-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LDTH_2023', docNumber: '22/2023/QH15', aliases: ['22/2023/QH15'], title: 'Luật Đấu thầu 2023', docType: 'LUAT', issueDate: '2023-06-23', effectiveDate: '2024-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LXD_2014', docNumber: '50/2014/QH13', aliases: ['50/2014/QH13'], title: 'Luật Xây dựng 2014', docType: 'LUAT', issueDate: '2014-06-18', effectiveDate: '2015-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LSHTT_2005', docNumber: '50/2005/QH11', aliases: ['50/2005/QH11', '07/2022/QH15', '11/VBHN-VPQH'], title: 'Luật Sở hữu trí tuệ', docType: 'LUAT', issueDate: '2005-11-29', effectiveDate: '2006-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LGDDT_2023', docNumber: '20/2023/QH15', aliases: ['20/2023/QH15'], title: 'Luật Giao dịch điện tử 2023', docType: 'LUAT', issueDate: '2023-06-22', effectiveDate: '2024-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LBVQLNTD_2023', docNumber: '19/2023/QH15', aliases: ['19/2023/QH15'], title: 'Luật Bảo vệ quyền lợi người tiêu dùng 2023', docType: 'LUAT', issueDate: '2023-06-20', effectiveDate: '2024-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LTTTM_2010', docNumber: '54/2010/QH12', aliases: ['54/2010/QH12'], title: 'Luật Trọng tài thương mại 2010', docType: 'LUAT', issueDate: '2010-06-17', effectiveDate: '2011-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LPS_2014', docNumber: '51/2014/QH13', aliases: ['51/2014/QH13'], title: 'Luật Phá sản 2014', docType: 'LUAT', issueDate: '2014-06-19', effectiveDate: '2015-01-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LXLVPHC_2012', docNumber: '15/2012/QH13', aliases: ['15/2012/QH13'], title: 'Luật Xử lý vi phạm hành chính 2012', docType: 'LUAT', issueDate: '2012-06-20', effectiveDate: '2013-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LKN_2011', docNumber: '02/2011/QH13', aliases: ['02/2011/QH13'], title: 'Luật Khiếu nại 2011', docType: 'LUAT', issueDate: '2011-11-11', effectiveDate: '2012-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LTTHC_2015', docNumber: '93/2015/QH13', aliases: ['93/2015/QH13'], title: 'Luật Tố tụng hành chính 2015', docType: 'LUAT', issueDate: '2015-11-25', effectiveDate: '2016-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'LCT_2018', docNumber: '23/2018/QH14', aliases: ['23/2018/QH14'], title: 'Luật Cạnh tranh 2018', docType: 'LUAT', issueDate: '2018-06-12', effectiveDate: '2019-07-01', validityStatus: 'CON_HIEU_LUC' },
  { key: 'ND_168_2024', docNumber: '168/2024/NĐ-CP', aliases: ['168/2024/NĐ-CP', '168/2024/ND-CP'], title: 'Nghị định 168/2024/NĐ-CP xử phạt giao thông đường bộ', docType: 'NGHI_DINH', issueDate: '2024-12-26', effectiveDate: '2025-01-01', validityStatus: 'CON_HIEU_LUC' }
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function toIsoDate(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') {
    const m = val.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  return null;
}

export function evaluateCoreStatuteRow(
  spec: CoreStatuteSpec,
  dbRow: Record<string, any> | null,
  provisionCount = 0
): CoreStatuteAuditItem {
  if (!dbRow) {
    return {
      key: spec.key,
      docNumber: spec.docNumber,
      title: spec.title,
      status: 'NOT_IN_DB',
      canApply: false,
      provisionCount: 0,
      reasons: ['Chưa có bản ghi trong kho'],
      patch: null
    };
  }
  if (dbRow.is_demo) {
    return {
      key: spec.key,
      documentId: String(dbRow.id || ''),
      docNumber: String(dbRow.doc_number || spec.docNumber),
      title: spec.title,
      status: 'DEMO_RECORD',
      canApply: false,
      provisionCount,
      reasons: ['Bản ghi demo (không tự duyệt)'],
      patch: null
    };
  }
  if (provisionCount < 5) {
    return {
      key: spec.key,
      documentId: String(dbRow.id || ''),
      docNumber: String(dbRow.doc_number || spec.docNumber),
      title: spec.title,
      status: 'MISSING_PROVISIONS',
      canApply: false,
      provisionCount,
      reasons: [`Chỉ có ${provisionCount} điều khoản (< 5), cần nạp đủ toàn văn trước khi duyệt`],
      patch: null
    };
  }

  const reasons: string[] = [];
  const patch: Record<string, string> = {};
  const wf = String(dbRow.workflow_status || '').toUpperCase();
  if (wf !== 'APPROVED') {
    reasons.push(`Trạng thái ${wf || 'NULL'} → APPROVED`);
    patch.workflow_status = 'APPROVED';
  }

  const eff = toIsoDate(dbRow.effective_date);
  const iss = toIsoDate(dbRow.issue_date);
  const isVbhn = /\/VBHN-/i.test(String(dbRow.doc_number || ''));
  if (!eff || !ISO_DATE_RE.test(eff) || (!isVbhn && iss && eff === iss && spec.effectiveDate > iss)) {
    reasons.push(`Ngày hiệu lực ${eff || 'trống'} → ${spec.effectiveDate}`);
    patch.effective_date = spec.effectiveDate;
  }

  const vs = String(dbRow.validity_status || '').toUpperCase();
  if (!vs || vs === 'KHONG_XAC_DINH' || vs === 'CHUA_XAC_DINH' || vs === 'UNKNOWN') {
    reasons.push(`Hiệu lực ${vs || 'trống'} → ${spec.validityStatus}`);
    patch.validity_status = spec.validityStatus;
  }

  if (!isVbhn && dbRow.doc_type !== spec.docType) {
    reasons.push(`Loại VB ${dbRow.doc_type || 'trống'} → ${spec.docType}`);
    patch.doc_type = spec.docType;
  }

  if (reasons.length === 0) {
    return {
      key: spec.key,
      documentId: String(dbRow.id || ''),
      docNumber: String(dbRow.doc_number || spec.docNumber),
      title: spec.title,
      status: 'READY',
      canApply: false,
      provisionCount,
      reasons: ['Đã duyệt & hiệu lực hợp lệ'],
      patch: null
    };
  }

  return {
    key: spec.key,
    documentId: String(dbRow.id || ''),
    docNumber: String(dbRow.doc_number || spec.docNumber),
    title: spec.title,
    status: patch.workflow_status ? 'NEEDS_APPROVAL' : 'NEEDS_VALIDITY_FIX',
    canApply: true,
    provisionCount,
    reasons,
    patch
  };
}

export async function runCoreStatutesAuditOrSync(options: {
  apply: boolean;
  actorUsername?: string;
}): Promise<CoreStatutesAuditReport> {
  const pool = getDbPool();
  const report: CoreStatutesAuditReport = {
    mode: options.apply ? 'APPLY' : 'DRY_RUN',
    checkedAt: new Date().toISOString(),
    totalCatalog: CORE_STATUTES_CATALOG.length,
    ready: 0,
    updated: 0,
    needsFix: 0,
    missingProvisions: 0,
    notInDb: 0,
    items: []
  };

  if (!pool) {
    throw new Error('Không thể kết nối PostgreSQL để kiểm tra kho luật nền tảng.');
  }

  for (const spec of CORE_STATUTES_CATALOG) {
    const candidates = [...new Set([spec.docNumber, ...(spec.aliases || [])])];
    const { rows } = await pool.query(
      `SELECT d.id, d.doc_number, d.title, d.doc_type, d.workflow_status,
              d.issue_date, d.effective_date, d.validity_status, d.is_demo, d.verified_at,
              (SELECT COUNT(*)::int FROM legal_provisions p WHERE p.document_id = d.id) AS prov_count
         FROM legal_documents d
        WHERE lower(trim(d.doc_number)) = ANY($1::text[])
        ORDER BY d.is_demo ASC, prov_count DESC`,
      [candidates.map((c) => c.trim().toLowerCase())]
    );

    if (rows.length === 0) {
      const res = evaluateCoreStatuteRow(spec, null, 0);
      report.notInDb += 1;
      report.items.push(res);
      continue;
    }

    for (const row of rows) {
      const res = evaluateCoreStatuteRow(spec, row, Number(row.prov_count || 0));
      if (res.status === 'READY') report.ready += 1;
      else if (res.status === 'MISSING_PROVISIONS') report.missingProvisions += 1;
      else if (res.canApply) {
        report.needsFix += 1;
        if (options.apply && res.patch) {
          const sets: string[] = [];
          const vals: unknown[] = [];
          let idx = 1;
          for (const [col, val] of Object.entries(res.patch)) {
            sets.push(`${col} = $${idx++}`);
            vals.push(val);
          }
          sets.push(`verified_at = NOW()`);
          vals.push(row.id);

          await pool.query(
            `UPDATE legal_documents SET ${sets.join(', ')} WHERE id = $${idx} AND NOT is_demo`,
            vals
          );

          await pool.query(
            `INSERT INTO audit_logs (actor_id, entity_type, entity_id, doc_number, action, note, before_json, after_json)
             VALUES ($1, 'DOCUMENT', $2, $3, 'APPROVE_CORE_STATUTE', $4, $5::jsonb, $6::jsonb)`,
            [
              options.actorUsername || 'admin',
              row.id,
              row.doc_number,
              `vN3.5.1 Admin CMS core statute sync: ${res.reasons.join('; ')}`,
              JSON.stringify({
                workflow_status: row.workflow_status,
                effective_date: toIsoDate(row.effective_date),
                validity_status: row.validity_status,
                doc_type: row.doc_type
              }),
              JSON.stringify(res.patch)
            ]
          ).catch(() => {});

          res.applied = true;
          report.updated += 1;
        }
      }
      report.items.push(res);
    }
  }

  return report;
}
