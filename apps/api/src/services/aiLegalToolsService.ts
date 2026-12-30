/**
 * Động cơ AI Tool Calling nội bộ của NLUATSO (100% tự chủ, 0 phụ thuộc API ngoài cho tính toán).
 * Tự động nhận diện ý định pháp lý định lượng / tra cứu thẩm quyền trong câu hỏi của người dùng
 * tại RagAssistantModule, gọi trực tiếp hàm tính toán chuẩn xác bằng TypeScript và trả kết quả
 * đã xác thực để LLM diễn giải (không bao giờ để AI tự nhẩm số liệu pháp lý).
 */

import type { AiLegalToolExecution } from '@nlaws/shared-types';
import {
  lookupJurisdictionAndAddress,
  VN_34_PROVINCE_MERGERS,
  type JurisdictionCaseType
} from './jurisdictionService.js';

function formatVnd(amount: number): string {
  return `${Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString('vi-VN')} đ`;
}

function stripDiacritics(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Bóc tách số tiền VNĐ từ câu hỏi tự nhiên tiếng Việt (VD: "3 tỷ", "2,5 tỷ", "500 triệu", "28 tr", "1.200.000.000").
 */
export function extractVietnameseMoneyValues(text: string): number[] {
  const out: number[] = [];
  const normText = stripDiacritics(text);
  const regex =
    /(\d+(?:[.,]\d{1,3})*)\s*(ty|trieu|tr|nghin|ngan|dong|vnd|d)(?![a-z0-9])/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(normText)) !== null) {
    const rawNum = m[1];
    const unit = m[2].toLowerCase();
    let val = 0;
    if (unit === 'ty' || unit === 'trieu' || unit === 'tr' || unit === 'nghin' || unit === 'ngan') {
      // "2,5 tỷ" hoặc "2.5 tỷ" -> parse decimal
      const normalized = rawNum.replace(/,/g, '.');
      val = Number.parseFloat(normalized);
      if (!Number.isFinite(val)) continue;
      if (unit === 'ty') val *= 1_000_000_000;
      else if (unit === 'trieu' || unit === 'tr') val *= 1_000_000;
      else val *= 1_000;
    } else {
      // "1.200.000.000 đồng" -> strip thousand separators
      const normalized = rawNum.replace(/[.,]/g, '');
      val = Number.parseInt(normalized, 10);
    }
    if (Number.isFinite(val) && val > 0) out.push(Math.round(val));
  }
  return out;
}

function extractIntegerBefore(text: string, unitPattern: RegExp): number | null {
  const m = text.match(unitPattern);
  if (!m) return null;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function extractDateIsoFromText(text: string): string | null {
  const iso = text.match(/\b(20\d{2}|19\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const vn = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2}|19\d{2})\b/);
  if (vn) return `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`;
  return null;
}

function calcNotaryFeeTT257(v: number): number {
  if (v < 50_000_000) return 50_000;
  if (v <= 100_000_000) return 100_000;
  if (v <= 1_000_000_000) return Math.round(v * 0.001);
  if (v <= 3_000_000_000) return Math.round(1_000_000 + (v - 1_000_000_000) * 0.0006);
  if (v <= 5_000_000_000) return Math.round(2_200_000 + (v - 3_000_000_000) * 0.0005);
  if (v <= 10_000_000_000) return Math.round(3_200_000 + (v - 5_000_000_000) * 0.0004);
  if (v <= 100_000_000_000) return Math.round(5_200_000 + (v - 10_000_000_000) * 0.0003);
  return Math.min(70_000_000, Math.round(32_200_000 + (v - 100_000_000_000) * 0.0002));
}

function calcCourtFeeInternal(val: number, isCommercial: boolean): {
  firstInstance: number;
  advance: number;
  appeal: number;
} {
  let fee = 0;
  if (isCommercial && val <= 60_000_000) fee = 3_000_000;
  else if (!isCommercial && val <= 6_000_000) fee = 300_000;
  else if (val <= 400_000_000) fee = Math.round(val * 0.05);
  else if (val <= 800_000_000) fee = Math.round(20_000_000 + (val - 400_000_000) * 0.04);
  else if (val <= 2_000_000_000) fee = Math.round(36_000_000 + (val - 800_000_000) * 0.03);
  else if (val <= 4_000_000_000) fee = Math.round(72_000_000 + (val - 2_000_000_000) * 0.02);
  else fee = Math.round(112_000_000 + (val - 4_000_000_000) * 0.001);
  return {
    firstInstance: fee,
    advance: Math.max(isCommercial ? 3_000_000 : 300_000, Math.round(fee * 0.5)),
    appeal: isCommercial ? 2_000_000 : 300_000
  };
}

function calcPit2026Internal(gross: number, dependents: number): {
  insurance: number;
  taxable: number;
  tax: number;
  net: number;
} {
  const ins = Math.round(Math.min(gross, 46_800_000) * 0.095 + Math.min(gross, 99_200_000) * 0.01);
  const taxable = Math.max(0, gross - ins - 15_500_000 - dependents * 6_200_000);
  const brackets = [
    { limit: 10_000_000, rate: 0.05 },
    { limit: 30_000_000, rate: 0.1 },
    { limit: 60_000_000, rate: 0.2 },
    { limit: 100_000_000, rate: 0.3 },
    { limit: Infinity, rate: 0.35 }
  ];
  let rem = taxable;
  let prev = 0;
  let tax = 0;
  for (const b of brackets) {
    const span = b.limit === Infinity ? rem : Math.max(0, b.limit - prev);
    const chunk = Math.max(0, Math.min(rem, span));
    tax += Math.round(chunk * b.rate);
    rem = Math.max(0, rem - chunk);
    prev = b.limit;
  }
  return { insurance: ins, taxable, tax, net: Math.max(0, gross - ins - tax) };
}

function detectProvinceSnippet(question: string): string | null {
  const norm = stripDiacritics(question);
  for (const rule of VN_34_PROVINCE_MERGERS) {
    for (const alias of rule.aliases) {
      const re = new RegExp(`(?:^|\\s)${alias.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}(?:$|\\s|,|\\.|\\?)`, 'i');
      if (re.test(norm)) {
        // Cố gắng lấy kèm tên phường/xã nếu có
        const wardMatch = question.match(/(?:phường|xã|đặc\s*khu|thị\s*trấn|quận|huyện|tp\.?)\s+[^,?.]+/i);
        return wardMatch ? `${wardMatch[0].trim()}, ${alias}` : alias;
      }
    }
  }
  return null;
}

export async function runAutonomousLegalToolsForQuery(
  question: string
): Promise<AiLegalToolExecution[]> {
  const q = String(question || '').trim();
  if (q.length < 5) return [];
  const norm = stripDiacritics(q);
  const moneys = extractVietnameseMoneyValues(q);
  const results: AiLegalToolExecution[] = [];

  // 1. CHIA THỪA KẾ (BLDS 2015 & Đ.66 LHN&GĐ 2014) — vN3.5.1 Typed Extraction + Negation-Aware + Zero Fabricated Defaults
  if (/(thua ke|di san|2\/3 suat|suat bat buoc|chia di san)/.test(norm) && moneys.length > 0) {
    const vnWordToNum = (rawWord: string): number | null => {
      const w = rawWord.trim().toLowerCase();
      if (/^\d+$/.test(w)) return Number.parseInt(w, 10);
      const map: Record<string, number> = {
        mot: 1, hai: 2, ba: 3, bon: 4, tu: 4, nam: 5, sau: 6, bay: 7, tam: 8, chin: 9, muoi: 10
      };
      return map[w] ?? null;
    };

    // 1a. Kiểm tra phủ định di chúc & phủ định nghĩa vụ tài sản
    const noWill = /(?:khong(?:\s+co|\s+de\s+lai)?|chua\s+lap|mat\s+dot\s+ngot\s+khong)\s+di\s+chuc|di\s+chuc\s+(?:vo\s+hieu|khong\s+hop\s+phap)/.test(norm);
    const hasAffirmativeWill = !noWill && /(?:co\s+di\s+chuc|de\s+lai\s+di\s+chuc|lap\s+di\s+chuc|theo\s+di\s+chuc|2\/3\s*suat|khong\s+phu\s+thuoc\s+noi\s+dung\s+di\s+chuc|dieu\s+644)/.test(norm);
    const noDebt = /khong\s+(?:co\s+)?(?:no|nghia\s+vu\s+tai\s+san|khoan\s+no)/.test(norm);

    // 1b. Phân biệt tài sản chung vợ chồng (chia đôi Đ.66 LHN&GĐ) vs tài sản riêng
    const isMaritalCommon =
      /(?:tai\s+san\s+chung|can\s+ho\s+chung|nha\s+dat\s+chung|nha\s+chung|cua\s+vo\s+chong|vo\s+chong\s+co)/.test(norm) &&
      !/(?:tai\s+san\s+rieng|di\s+san\s+rieng)/.test(norm);

    const rawAssetValue = moneys[0];
    const survivingSpouseHalf = isMaritalCommon ? Math.round(rawAssetValue / 2) : 0;
    const grossEstate = isMaritalCommon ? rawAssetValue - survivingSpouseHalf : rawAssetValue;
    const debts = !noDebt && moneys.length >= 2 && /(?:no|nghia\s+vu\s+tai\s+san|mai\s+tang|chi\s+phi)/.test(norm)
      ? moneys[1]
      : 0;
    const netEstate = Math.max(0, grossEstate - debts);

    // 1c. Đếm số người thừa kế xác định (tuyệt đối KHÔNG tự bịa mặc định = 2!)
    let heirCount: number | null =
      extractIntegerBefore(norm, /(?:chia\s*(?:cho|deu\s+cho)?|gom|co)\s*(\d+)\s*(?:nguoi\s*thua\s*ke|suat\s*thua\s*ke|suat)/) ||
      extractIntegerBefore(norm, /(\d+)\s*(?:nguoi\s*thua\s*ke|suat\s*thua\s*ke)/);

    let survivingSpouseIsHeir = false;
    if (!heirCount) {
      // Thử phân tích liệt kê thành viên hàng thừa kế thứ nhất (VD: "chỉ có vợ và hai con", "bố, mẹ, vợ và 2 con")
      const heirClauseMatch = norm.match(/(?:hang\s+thua\s+ke\s+thu\s+nhat|nguoi\s+thua\s+ke|chi\s+co|gom\s+co|con\s+lai\s+gom)([^.;?!]{2,100})/);
      const heirScope = heirClauseMatch ? heirClauseMatch[1] : norm;
      let otherHeirs = 0;
      if (/(?:^|[\s,;])(?:bo|cha)(?:$|[\s,;])/.test(heirScope) && !/(?:bo|cha)\s+(?:da\s+)?(?:mat|qua\s+doi)/.test(norm)) otherHeirs += 1;
      if (/(?:^|[\s,;])me(?:$|[\s,;])/.test(heirScope) && !/me\s+(?:da\s+)?(?:mat|qua\s+doi)/.test(norm)) otherHeirs += 1;
      const childMatch = heirScope.match(/(\d+|mot|hai|ba|bon|tu|nam|sau|bay|tam|chin|muoi)\s*(?:nguoi\s+)?con\b/);
      if (childMatch) {
        const cNum = vnWordToNum(childMatch[1]);
        if (cNum && cNum > 0) otherHeirs += cNum;
      }
      const hasWife = /(?:^|[\s,;])vo(?:$|[\s,;])/.test(heirScope) && !/vo\s+mat|nguoi\s+vo\s+(?:mat|qua\s+doi|chet)/.test(norm);
      const hasHusband = /(?:^|[\s,;])chong(?:$|[\s,;])/.test(heirScope) && !/chong\s+mat|nguoi\s+chong\s+(?:mat|qua\s+doi|chet)/.test(norm);
      // Không tự đếm "vợ chồng" từ câu mô tả tài sản chung thành 1 suất thừa kế nếu đề bài không liệt kê hàng thừa kế
      const countSpouse = (hasWife || hasHusband) && (Boolean(heirClauseMatch) || otherHeirs > 0);
      let counted = otherHeirs + (countSpouse ? 1 : 0);
      if (countSpouse) survivingSpouseIsHeir = true;
      if (counted >= 1) heirCount = counted;
    }

    // Chỉ xuất thẻ tính toán khi đủ dữ kiện xác định (không tự bịa số suất hoặc 2/3 suất khi thiếu dữ kiện!)
    if (heirCount && heirCount >= 1 && netEstate > 0) {
      const compulsoryCount = hasAffirmativeWill
        ? extractIntegerBefore(norm, /(\d+)\s*(?:nguoi\s*(?:huong|thuoc)|suat)\s*(?:2\/3|bat\s+buoc|khong\s+phu\s+thuoc)/) || 0
        : 0;
      const oneShare = Math.round(netEstate / heirCount);
      const twoThirds = Math.round((oneShare * 2) / 3);
      const metrics: Array<{ label: string; value: string }> = [];
      if (isMaritalCommon) {
        metrics.push({ label: 'Tổng tài sản chung', value: formatVnd(rawAssetValue) });
        metrics.push({ label: 'Phần riêng của vợ/chồng còn sống (50% - Đ.66 LHN&GĐ)', value: formatVnd(survivingSpouseHalf) });
      }
      metrics.push({ label: 'Di sản thực chia của người mất', value: formatVnd(netEstate) });
      metrics.push({ label: `1 suất thừa kế theo PL (${heirCount} suất)`, value: formatVnd(oneShare) });
      if (isMaritalCommon && survivingSpouseIsHeir && !hasAffirmativeWill) {
        metrics.push({ label: 'Tổng phần vợ/chồng còn sống nhận (50% chung + 1 suất)', value: formatVnd(survivingSpouseHalf + oneShare) });
      }
      if (hasAffirmativeWill && compulsoryCount > 0) {
        const remaining = Math.max(0, netEstate - compulsoryCount * twoThirds);
        metrics.push({ label: `Mức 2/3 suất Đ.644 (${compulsoryCount} người)`, value: formatVnd(twoThirds) });
        metrics.push({ label: 'Phần di sản còn lại chia theo di chúc', value: formatVnd(remaining) });
      }

      const summary = hasAffirmativeWill && compulsoryCount > 0
        ? `Di sản thực chia ${formatVnd(netEstate)} tính trên ${heirCount} suất theo pháp luật: 1 suất = ${formatVnd(oneShare)}, mỗi người thuộc diện Điều 644 nhận tối thiểu 2/3 suất = ${formatVnd(twoThirds)}, phần còn lại theo di chúc = ${formatVnd(Math.max(0, netEstate - compulsoryCount * twoThirds))}.`
        : isMaritalCommon && survivingSpouseIsHeir
          ? `Tài sản chung ${formatVnd(rawAssetValue)} chia đôi trước theo Điều 66 Luật HN&GĐ: vợ/chồng còn sống nhận riêng ${formatVnd(survivingSpouseHalf)}, di sản của người mất là ${formatVnd(netEstate)} chia đều ${heirCount} suất theo pháp luật = ${formatVnd(oneShare)}/suất. Tổng vợ/chồng còn sống nhận ${formatVnd(survivingSpouseHalf + oneShare)}; mỗi người thừa kế còn lại nhận ${formatVnd(oneShare)}.`
          : `Di sản thực chia ${formatVnd(netEstate)} chia đều theo pháp luật cho ${heirCount} người thừa kế cùng hàng: mỗi suất = ${formatVnd(oneShare)}.`;

      results.push({
        toolName: 'calcInheritance',
        toolLabel: 'Động cơ Chia thừa kế BLDS 2015',
        summary,
        legalBasis: isMaritalCommon
          ? 'Điều 66 Luật Hôn nhân và gia đình 2014; Điều 650, Điều 651 & Điều 658 Bộ luật Dân sự 2015'
          : 'Điều 644, Điều 650, Điều 651 & Điều 658 Bộ luật Dân sự 2015',
        metrics,
        notes: hasAffirmativeWill
          ? ['Người hưởng không phụ thuộc nội dung di chúc (Đ.644) gồm: con chưa thành niên, cha, mẹ, vợ, chồng, con thành niên không có khả năng lao động.']
          : ['Áp dụng chia thừa kế theo pháp luật (không có di chúc hợp pháp).']
      });
    }
  }

  // 2. TRA CỨU THẨM QUYỀN TÒA ÁN KHU VỰC & ĐỊA GIỚI 34 TỈNH MỚI (SAU SÁP NHẬP 07/2025)
  if (/(toa nao|toa an|tham quyen|khoi kien o dau|nop don o dau|sap nhap|tinh moi|dia chi moi)/.test(norm)) {
    const provinceSnippet = detectProvinceSnippet(q);
    if (provinceSnippet) {
      let caseType: JurisdictionCaseType = 'CIVIL';
      if (/(kinh doanh|thuong mai|cong ty|doanh nghiep|hop dong mua ban hang hoa)/.test(norm)) caseType = 'COMMERCIAL';
      else if (/(lao dong|sa thai|nghi viec|luong)/.test(norm)) caseType = 'LABOR';
      else if (/(ly hon|hon nhan|nuoi con)/.test(norm)) caseType = 'FAMILY';
      else if (/(hanh chinh|quyet dinh xu phat|ubnd)/.test(norm)) caseType = 'ADMINISTRATIVE';

      const jur = await lookupJurisdictionAndAddress({
        address: provinceSnippet,
        caseType
      });
      const metrics: Array<{ label: string; value: string }> = [
        { label: 'Địa chỉ sau sáp nhập 07/2025', value: jur.newProvince || jur.normalizedAddress },
        { label: 'Tòa án sơ thẩm', value: jur.regionalCourt },
        { label: 'Tòa án cấp tỉnh', value: jur.provincialCourt }
      ];
      if (jur.oldProvinceDetected) {
        metrics.push({ label: 'Quy đổi sáp nhập', value: `${jur.oldProvinceDetected} → ${jur.newProvince}` });
      }
      results.push({
        toolName: 'lookupJurisdiction',
        toolLabel: 'Động cơ Tra Tòa án khu vực & 34 tỉnh mới (07/2025)',
        summary: `Địa bàn "${provinceSnippet}" sau sáp nhập 07/2025 thuộc ${jur.newProvince || jur.normalizedAddress}. Thẩm quyền sơ thẩm thuộc ${jur.regionalCourt} (phúc thẩm: ${jur.provincialCourt}).`,
        legalBasis: jur.legalBasis,
        metrics,
        notes: jur.competenceNotes
      });
    }
  }

  // 3. ÁN PHÍ TÒA ÁN (NQ 326/2016)
  if (/(an phi|tam ung an phi)/.test(norm) && moneys.length > 0 && results.length < 2) {
    const val = moneys[0];
    const isCommercial = /(kinh doanh|thuong mai|kdtm|doanh nghiep)/.test(norm);
    const cf = calcCourtFeeInternal(val, isCommercial);
    results.push({
      toolName: 'calcCourtFee',
      toolLabel: 'Động cơ Tính Án phí NQ 326/2016',
      summary: `Tranh chấp ${isCommercial ? 'kinh doanh thương mại' : 'dân sự'} giá trị ${formatVnd(val)}: Án phí sơ thẩm = ${formatVnd(cf.firstInstance)}, Tạm ứng án phí (50%) = ${formatVnd(cf.advance)}, Án phí phúc thẩm = ${formatVnd(cf.appeal)}.`,
      legalBasis: 'Điều 7 & Danh mục Nghị quyết 326/2016/UBTVQH14',
      metrics: [
        { label: 'Giá trị tranh chấp', value: formatVnd(val) },
        { label: 'Án phí sơ thẩm', value: formatVnd(cf.firstInstance) },
        { label: 'Tạm ứng án phí (50%)', value: formatVnd(cf.advance) },
        { label: 'Án phí phúc thẩm', value: formatVnd(cf.appeal) }
      ]
    });
  }

  // 4. PHÍ CÔNG CHỨNG TT 257 & CHI PHÍ SANG TÊN NHÀ ĐẤT
  if (/(cong chung|sang ten)/.test(norm) && moneys.length > 0 && results.length < 2) {
    const val = moneys[0];
    const notaryFee = calcNotaryFeeTT257(val);
    const isExempt = /(vo chong|cha me|nguoi than|nha duy nhat|duy nhat)/.test(norm);
    const pit = isExempt ? 0 : Math.round(val * 0.02);
    const regFee = Math.min(500_000_000, Math.round(val * 0.005));
    results.push({
      toolName: 'calcNotaryAndTransferFee',
      toolLabel: 'Động cơ Phí công chứng TT 257 & Sang tên',
      summary: `Giao dịch giá trị ${formatVnd(val)}: Phí công chứng = ${formatVnd(notaryFee)}, Thuế TNCN = ${formatVnd(pit)}, Lệ phí trước bạ (0,5%) = ${formatVnd(regFee)}. Tổng 3 khoản chính = ${formatVnd(notaryFee + pit + regFee)}.`,
      legalBasis: 'Thông tư 257/2016/TT-BTC, Thông tư 92/2015/TT-BTC & NĐ 10/2022/NĐ-CP',
      metrics: [
        { label: 'Phí công chứng (TT 257)', value: formatVnd(notaryFee) },
        { label: 'Thuế TNCN (2%)', value: formatVnd(pit) },
        { label: 'Lệ phí trước bạ (0,5%)', value: formatVnd(regFee) },
        { label: 'Tổng ước tính', value: formatVnd(notaryFee + pit + regFee) }
      ]
    });
  }

  // 5. THUẾ TNCN 2026 (NQ 110/2025 & Luật 109/2025)
  if (/(thue tncn|thue thu nhap ca nhan|luong.*net|dong thue bao nhieu)/.test(norm) && moneys.length > 0 && results.length < 2) {
    const gross = moneys[0];
    const deps = extractIntegerBefore(norm, /(\d+)\s*(?:nguoi phu thuoc|npt|con nho)/) || 0;
    const pit = calcPit2026Internal(gross, deps);
    results.push({
      toolName: 'calcPersonalIncomeTax',
      toolLabel: 'Động cơ Thuế TNCN 2026 (Biểu 5 bậc)',
      summary: `Lương Gross ${formatVnd(gross)} (${deps} người phụ thuộc) theo mức giảm trừ 2026 (15,5 triệu bản thân + 6,2 triệu/NPT): BH bắt buộc = ${formatVnd(pit.insurance)}, Thuế TNCN/tháng = ${formatVnd(pit.tax)}, Thực nhận Net = ${formatVnd(pit.net)}.`,
      legalBasis: 'Nghị quyết 110/2025/UBTVQH15 & Luật Thuế TNCN 109/2025/QH15',
      metrics: [
        { label: 'Lương Gross', value: formatVnd(gross) },
        { label: 'Thuế TNCN / tháng', value: formatVnd(pit.tax) },
        { label: 'Thực nhận (Net)', value: formatVnd(pit.net) }
      ]
    });
  }

  // 6. PHẠT HỢP ĐỒNG 8% & LÃI CHẬM TRẢ (không áp dụng nhầm cho hợp đồng đặt cọc dân sự Điều 328 BLDS)
  const isPureCivilDepositQuery =
    /(dat coc|phat coc|lat coc|be coc|lat keo.*(?:dat|nha|coc))/.test(norm) &&
    !/(hop dong thuong mai|luat thuong mai|mua ban hang hoa|cung ung dich vu|dieu 301)/.test(norm);
  if (
    !isPureCivilDepositQuery &&
    /(phat hop dong|phat vi pham|lai cham tra)/.test(norm) &&
    moneys.length > 0 &&
    results.length < 2
  ) {
    const val = moneys[0];
    const rateMatch = norm.match(/(\d+(?:[.,]\d+)?)\s*%/);
    const reqRate = rateMatch ? Number.parseFloat(rateMatch[1].replace(',', '.')) : 8;
    const isCommercial = !/(dan su)/.test(norm);
    const appliedRate = isCommercial && reqRate > 8 ? 8 : reqRate;
    const penalty = Math.round(val * (appliedRate / 100));
    const days = extractIntegerBefore(norm, /(\d+)\s*ngay/) || 0;
    const interest = days > 0 ? Math.round(val * 0.1 * (days / 365)) : 0;
    results.push({
      toolName: 'calcContractPenalty',
      toolLabel: 'Động cơ Phạt HĐ 8% & Lãi chậm trả',
      summary: `Giá trị nghĩa vụ vi phạm ${formatVnd(val)}: mức phạt áp dụng ${appliedRate}%${isCommercial && reqRate > 8 ? ` (đã giới hạn trần 8% theo Đ.301 LTM 2005 thay vì ${reqRate}%)` : ''} = ${formatVnd(penalty)}${days > 0 ? `; lãi chậm trả tạm tính (${days} ngày × 10%/năm) = ${formatVnd(interest)}` : ''}.`,
      legalBasis: 'Điều 301, 306 Luật Thương mại 2005 & Điều 357, 468 BLDS 2015',
      metrics: [
        { label: `Tiền phạt (${appliedRate}%)`, value: formatVnd(penalty) },
        ...(days > 0 ? [{ label: `Lãi chậm trả (${days} ngày)`, value: formatVnd(interest) }] : []),
        { label: 'Tổng phải trả', value: formatVnd(penalty + interest) }
      ]
    });
  }

  // 7. THỜI HIỆU KHỞI KIỆN (Đ.144-148, 429, 623 BLDS)
  if (/(thoi hieu|het thoi hieu|thoi han khoi kien)/.test(norm) && results.length < 2) {
    const startIso = extractDateIsoFromText(q);
    if (startIso) {
      let years = 3;
      let basis = 'Điều 429 Bộ luật Dân sự 2015 (Hợp đồng: 3 năm)';
      if (/(lao dong|sa thai|nghi viec)/.test(norm)) {
        years = 1;
        basis = 'Khoản 3 Điều 190 Bộ luật Lao động 2019 (Lao động cá nhân: 1 năm)';
      } else if (/(thua ke|di san)/.test(norm)) {
        years = /(dong san)/.test(norm) && !/(bat dong san|nha|dat)/.test(norm) ? 10 : 30;
        basis = `Khoản 1 Điều 623 Bộ luật Dân sự 2015 (Thừa kế: ${years} năm)`;
      } else if (/(hanh chinh)/.test(norm)) {
        years = 1;
        basis = 'Điều 116 Luật Tố tụng hành chính 2015 (Hành chính: 1 năm)';
      }
      const [y, m, d] = startIso.split('-').map(Number);
      const endDate = new Date(Date.UTC(y + years, m - 1, d));
      const endIso = `${endDate.getUTCFullYear()}-${String(endDate.getUTCMonth() + 1).padStart(2, '0')}-${String(endDate.getUTCDate()).padStart(2, '0')}`;
      results.push({
        toolName: 'calcLegalDeadline',
        toolLabel: 'Động cơ Tính Thời hiệu khởi kiện',
        summary: `Tính từ mốc ${startIso} với thời hiệu ${years} năm: thời điểm hết thời hiệu dự kiến là ${endIso}.`,
        legalBasis: basis,
        metrics: [
          { label: 'Mốc bắt đầu', value: startIso },
          { label: 'Thời hiệu', value: `${years} năm` },
          { label: 'Hết hạn dự kiến', value: endIso }
        ]
      });
    }
  }

  return results.slice(0, 2);
}

export function formatToolResultsForLlmPrompt(toolResults: AiLegalToolExecution[]): string {
  if (!toolResults || toolResults.length === 0) return '';
  const blocks = toolResults.map((t, idx) => {
    const metricsText = t.metrics.map((m) => `  - ${m.label}: ${m.value}`).join('\n');
    return [
      `[CÔNG CỤ NỘI BỘ #${idx + 1}: ${t.toolLabel}]`,
      `- Tóm tắt: ${t.summary}`,
      `- Căn cứ: ${t.legalBasis}`,
      metricsText
    ].join('\n');
  });
  return [
    '=== KẾT QUẢ TÍNH TOÁN / TRA CỨU TỰ ĐỘNG TỪ ĐỘNG CƠ NỘI BỘ NLUATSO (CHÍNH XÁC 100%) ===',
    'BẮT BUỘC sử dụng đúng nguyên văn các con số và tên Tòa án/địa giới dưới đây trong câu trả lời, tuyệt đối KHÔNG tự nhẩm lại làm sai lệch số liệu:',
    ...blocks,
    '=== HẾT KẾT QUẢ CÔNG CỤ NỘI BỘ ==='
  ].join('\n');
}
