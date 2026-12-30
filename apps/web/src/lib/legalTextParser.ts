import {appendixReference,consolidatedHeader,joinLegalMarkers} from '@nlaws/shared-types';
import { resolveOfficialDocTypeLabel } from '@nlaws/shared-types';
export { resolveOfficialDocTypeLabel };
import { extractCommencement } from '@nlaws/shared-types';
import { normalizeStoredLayout, normalizeReaderText, sectionPattern, extractLegalMetadata, type ExtractedLegalMetadata } from '@nlaws/shared-types';
import type { LegalProvision, ProvisionLevel } from '@nlaws/shared-types';

export interface ParsedProvisionNode {
  index: number;
  parentIndex: number | null;
  level: ProvisionLevel;
  code: string;
  heading: string;
  content: string;
  orderIndex: number;
}

export interface LegalParseResult {
  commencement: ReturnType<typeof extractCommencement>;
  metadata: ExtractedLegalMetadata;
  nodes: ParsedProvisionNode[];
  stats: {
    total: number;
    parts: number;
    chapters: number;
    sections: number;
    articles: number;
    clauses: number;
    points: number;
  };
}

// Chuẩn hóa linh hoạt cho toàn văn thật copy từ vbpl.vn, vanban.chinhphu.vn, Word (.docx), VBHN hoặc PDF
const PART_RE = /^(?:PHẦN|Phần)\s+(?:thứ\s+\S+|[IVXLCDM]+|\d+)(?:\s*[:.\-–—]\s*(.*)|\s+(.*))?$/i;
const NOI_NHAN_LINE_RE = /^(?:\|\s*)?(?:[*_]+\s*)?Nơi\s+nhận\s*:/i;
const INLINE_NOI_NHAN_SPLIT_RE = /^([\s\S]*?(?:\.\/\.|\.))(?:\s+)((?:[*_]+\s*)?Nơi\s+nhận\s*:[\s\S]*)$/i;
// Dòng xác nhận thông qua cuối văn bản (VD: "Luật này được Quốc hội ... thông qua ngày ...")
const ADOPTION_CLOSING_LINE_RE =
  /^(?:[*_]+\s*)?(?:Luật|Bộ\s+luật|Pháp\s+lệnh|Nghị\s+quyết|Hiến\s+pháp|Văn\s+bản|Quy\s+chế|Điều\s+lệ)\s+này\s+(?:đã\s+)?được\s+.{3,220}thông\s+qua\b/i;
const INLINE_ADOPTION_SPLIT_RE =
  /^([\s\S]*?(?:\.\/\.|\.))(?:\s+)((?:[*_]+\s*)?(?:Luật|Bộ\s+luật|Pháp\s+lệnh|Nghị\s+quyết|Hiến\s+pháp|Văn\s+bản)\s+này\s+(?:đã\s+)?được\s+.{3,220}thông\s+qua[\s\S]*)$/i;
const SIGNATURE_BLOCK_START_RE =
  /^(?:\|\s*)?(?:(?:KT\.|TM\.|TL\.|TUQ\.|Q\.)\s*[A-ZĐÀ-Ỹ\s.,\-\/]{3,}(?:.*\|.*)?|(?:CHỦ\s+TỊCH\s+QUỐC\s+HỘI|PHÓ\s+CHỦ\s+TỊCH\s+QUỐC\s+HỘI|CHỦ\s+TỊCH\s+NƯỚC|PHÓ\s+CHỦ\s+TỊCH\s+NƯỚC|THỦ\s+TƯỚNG(?:\s+CHÍNH\s+PHỦ)?|PHÓ\s+THỦ\s+TƯỚNG(?:\s+CHÍNH\s+PHỦ)?|BỘ\s+TRƯỞNG(?:\s+BỘ\s+[A-ZĐÀ-Ỹ\s,&\-]{2,})?|THỨ\s+TRƯỞNG|TỔNG\s+THƯ\s+KÝ(?:\s+QUỐC\s+HỘI)?|CHÁNH\s+ÁN(?:\s+TÒA\s+ÁN\s+[A-ZĐÀ-Ỹ\s]{2,})?|PHÓ\s+CHÁNH\s+ÁN|VIỆN\s+TRƯỞNG(?:\s+VIỆN\s+KIỂM\s+SÁT\s+[A-ZĐÀ-Ỹ\s]{2,})?|PHÓ\s+VIỆN\s+TRƯỞNG|TỔNG\s+KIỂM\s+TOÁN(?:\s+NHÀ\s+NƯỚC)?|CHỦ\s+TỊCH\s+(?:ỦY\s+BAN\s+NHÂN\s+DÂN|UBND|HỘI\s+ĐỒNG\s+NHÂN\s+DÂN|HĐND)(?:\s+[A-ZĐÀ-Ỹ\s]{2,})?|THỐNG\s+ĐỐC(?:\s+NGÂN\s+HÀNG\s+[A-ZĐÀ-Ỹ\s]{2,})?|TỔNG\s+GIÁM\s+ĐỐC|CỤC\s+TRƯỞNG|CHỦ\s+TỊCH)\s*(?:\|.*)?|\((?:đã|Đã)\s+ký\))$/;

const APPENDIX_RE = /^(?:PHỤ\s+LỤC|Phụ\s+lục)(?:\s+(?:số\s+)?([IVXLCDM\d]+[a-zA-Z0-9\-]*))?(?:\s*[:.\-–—]\s*(.*)|\s+(.*))?$/i;
// Tiêu đề văn bản ban hành kèm theo Thông tư / Quyết định / Nghị định (VD: QUY CHẾ, QUY ĐỊNH, ĐIỀU LỆ, NỘI QUY...)
const ATTACHED_INSTRUMENT_RE =
  /^(QUY\s+CHẾ|QUY\s+ĐỊNH|ĐIỀU\s+LỆ|NỘI\s+QUY|QUY\s+TRÌNH|HƯỚNG\s+DẪN|CHƯƠNG\s+TRÌNH|KẾ\s+HOẠCH|ĐỀ\s+ÁN|DANH\s+MỤC|DANH\s+SÁCH|BIỂU\s+MẪU|MẪU\s+SỐ|BẢNG\s+GIÁ|BÁO\s+CÁO|THỦ\s+TỤC\s+HÀNH\s+CHÍNH|CHIẾN\s+LƯỢC|NGUYÊN\s+TẮC)(?:\s*[:.\-–—]\s*(.*)|\s+(.*))?$/i;
const ISSUED_WITH_PARENTHETICAL_RE =
  /^\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+(?:Thông\s+tư|Quyết\s+định|Nghị\s+định|Nghị\s+quyết|Chỉ\s+thị|Luật|Văn\s+bản)\b/i;

function isAttachedInstrumentHeaderLine(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 180 || /[,;:]$/.test(t)) return false;
  // Chặn câu văn thường bị ngắt dòng (VD: "quy định như sau:", "hướng dẫn như sau:")
  if (!/^\p{Lu}/u.test(t) || /\bnhư\s+sau\b/i.test(t)) return false;
  if (/^(?:QUY\s+ĐỊNH\s+(?:CHUNG|CỤ\s+THỂ|CHUYỂN\s+TIẾP|THI\s+HÀNH)|NHỮNG\s+QUY\s+ĐỊNH\s+CHUNG)$/i.test(t)) {
    return false;
  }
  if (/^(?:Quy\s+chế|Quy\s+định|Điều\s+lệ|Nội\s+quy|Quy\s+trình|Hướng\s+dẫn|Chương\s+trình|Kế\s+hoạch|Đề\s+án|Danh\s+mục|Biểu\s+mẫu|Mẫu\s+số|Bảng\s+giá|Báo\s+cáo)\s+(?:này|được|có|áp\s+dụng|quy\s+định|như\s+sau)\b/i.test(t)) {
    return false;
  }
  const m = t.match(ATTACHED_INSTRUMENT_RE);
  if (!m) return false;
  const hasLower = /\p{Ll}/u.test(t);
  return !hasLower;
}
const CHAPTER_RE = /^(?:CHƯƠNG|Chương)\s+([IVXLCDM]+|\d+)(?:\s*[:.\-–—]\s*(.*)|\s+(.*))?$/i;
const SECTION_RE = sectionPattern;
// Hỗ trợ cả số điều hợp nhất có chữ cái & chú thích chân trang kiểu VBHN: "Điều 250a[12]. ..." hoặc "Điều 4.[4] ..." hoặc "Điều 4. [4] ..."
const ARTICLE_RE = /^(?:Điều|ĐIỀU)\s*(\d+[a-zđ]?)(?:\s*\[\d+\])?(?:\s*[.:\-–—]\s*(?:\[\d+\]\s*)?(.*)|\s+(?:\[\d+\]\s*)?(.*))?$/i;
// Yêu cầu khoảng trắng sau dấu chấm/ngoặc đơn để không nhận nhầm số tiền (50.000.000) hay số thập phân (1.5%)
const CLAUSE_RE = /^(?:Khoản\s+)?(\d{1,3})\s*[.)]\s+(.+)$/i;
// Điểm dạng đánh số thập phân dưới Khoản (VD: "1.1. ...", "1.2. ...") — chặn nhận nhầm đơn vị/tiền tệ/tỷ lệ
const SUB_CLAUSE_POINT_RE = /^(\d{1,2}\.\d{1,2})(\.?)\s+(.+)$/;
const SUB_CLAUSE_UNIT_GUARD_RE =
  /^(?:%|triệu|tỷ|nghìn|ngàn|đồng|vnđ|usd|ha|m2|m²|m3|km|kg|g|lít|ml|lần|năm|tháng|ngày|giờ|phút|tuổi|điểm|bậc|tấn|tạ|yến)\b/i;
// Điểm chuẩn luật VN: "Điểm a) ...", "Điểm a. ...", "a) ...", "a. ..." (chữ thường cho a./a) để không nhận nhầm chức danh viết tắt Q./P.)
const EXPLICIT_POINT_RE = /^Điểm\s+([a-zđ]\d{0,2})\s*[.):]\s+(.+)$/i;
const LETTER_POINT_RE = /^([a-zđ]\d{0,2})([.)])\s+(.+)$/;
// Các mở đầu câu nội dung điển hình để phân biệt Điều không có tiêu đề với tiêu đề Điều thật
const ARTICLE_BODY_STARTER_RE =
  /^(?:Thông\s+tư|Nghị\s+định|Luật|Bộ\s+luật|Quyết\s+định|Pháp\s+lệnh|Nghị\s+quyết|Chỉ\s+thị|Văn\s+bản|Quy\s+chế)\s+(?:liên\s+tịch\s+)?này\b|^(?:Phê\s+duyệt|Ban\s+hành\s+kèm\s+theo|Sửa\s+đổi,\s*bổ\s+sung|Bãi\s+bỏ|Chấm\s+dứt|Công\s+bố|Thành\s+lập|Kiện\s+toàn|Giao\s+|Kể\s+từ\s+ngày|Trong\s+quá\s+trình\s+thực\s+hiện|Các\s+cơ\s+quan|Các\s+Bộ\s+trưởng|Bộ\s+trưởng|Thủ\s+trưởng|Chủ\s+tịch|Chánh\s+Văn\s+phòng)\b/i;

function matchLetterPoint(line: string): { letter: string; content: string } | null {
  const m1 = line.match(EXPLICIT_POINT_RE);
  if (m1) return { letter: m1[1].toLowerCase(), content: m1[2].trim() };
  const m2 = line.match(LETTER_POINT_RE);
  if (m2) {
    const letter = m2[1].toLowerCase();
    const punct = m2[2];
    const content = m2[3].trim();
    // Tránh nhận nhầm ký hiệu tiền tệ "đ. 500.000"
    if (letter === 'đ' && punct === '.' && /^\d/.test(content)) return null;
    if (content) return { letter, content };
  }
  return null;
}

// Thứ tự bảng chữ cái chuẩn của Điểm trong văn bản QPPL Việt Nam (kèm điểm bổ sung a1, a2, b1, b2...)
const VN_POINT_ALPHABET = [
  'a', 'b', 'c', 'd', 'đ', 'e', 'g', 'h', 'i', 'k', 'l', 'm',
  'n', 'o', 'p', 'q', 'r', 's', 't', 'u', 'ư', 'v', 'x', 'y', 'z'
];

interface PointOrderKey {
  baseIdx: number;
  subNum: number;
}

function getVietnamesePointOrder(letterCode: string): PointOrderKey | null {
  const m = String(letterCode || '').trim().toLowerCase().match(/^([a-zđư])(\d{0,2})$/);
  if (!m) return null;
  const baseIdx = VN_POINT_ALPHABET.indexOf(m[1]);
  if (baseIdx < 0) return null;
  const subNum = m[2] ? parseInt(m[2], 10) : 0;
  return { baseIdx, subNum };
}

function isSequentialVietnamesePoint(next: PointOrderKey | null, prev: PointOrderKey | null): boolean {
  if (!next) return false;
  if (!prev) {
    // Điểm đầu tiên của Khoản/Điều phải bắt đầu từ a (hoặc a1, hoặc b nếu điểm a đã bị bãi bỏ)
    return next.baseIdx <= 1 && next.subNum <= 2;
  }
  if (next.baseIdx === prev.baseIdx) {
    // Điểm bổ sung cùng chữ cái: a -> a1 -> a2 (hoặc a1 -> a2 -> a3)
    return next.subNum > prev.subNum && next.subNum <= prev.subNum + 5;
  }
  // Chữ cái tăng dần (cho phép nhảy tối đa 4 bậc nếu có điểm bị bãi bỏ trong VBHN)
  return next.baseIdx > prev.baseIdx && next.baseIdx <= prev.baseIdx + 4 && next.subNum <= 2;
}

function looksLikeArticleTitle(line: string): boolean {
  const t = line.trim();
  if (t.length < 2 || t.length > 120) return false;
  if (/^["“'‘\-–—•|]/.test(t)) return false;
  if (/[.;:!?]$/.test(t)) return false;
  if (CLAUSE_RE.test(t) || SUB_CLAUSE_POINT_RE.test(t) || matchLetterPoint(t)) return false;
  if (ARTICLE_BODY_STARTER_RE.test(t)) return false;
  return true;
}

// Các cụm từ dẫn chiếu đứng ngay trước "Điều X" trong câu văn — KHÔNG được tách xuống dòng thành Điều mới
const INLINE_REF_PREFIX_RE =
  /(?:tại|theo|của|trong|về|với|và|hoặc|từ|đến|quy\s+định|sửa\s+đổi|bổ\s+sung|bãi\s+bỏ|áp\s+dụng|thực\s+hiện|căn\s+cứ|khoản\s+\d+[a-z]?|điểm\s+[a-zđ]|như\s+sau|["“]|,)\s*$/i;

// Các cụm từ nối tiếp ngay sau "Điều X" bị ngắt dòng giữa câu dẫn chiếu (VD: "...tại khoản 1\nĐiều 37 của Luật này.")
export const ARTICLE_CROSS_REF_CONTINUATION_RE =
  /^(?:của\s+(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Pháp\s+lệnh|Quyết\s+định|Nghị\s+quyết|Văn\s+bản|Hiến\s+pháp)\b|Luật\s+này\b|Bộ\s+luật\s+này\b|Nghị\s+định\s+này\b|Thông\s+tư\s+này\b|Pháp\s+lệnh\s+này\b|Quyết\s+định\s+này\b|Nghị\s+quyết\s+này\b|và\s+(?:Điều|các\s+Điều|khoản|\d+)\b|hoặc\s+(?:Điều|khoản|\d+)\b|,\s*(?:Điều|khoản|\d+)\b|đến\s+(?:Điều|\d+)\b|nêu\s+trên\b|trên\s+đây\b|quy\s+định\s+tại\b|theo\s+quy\s+định\b|được\s+(?:quy\s+định|áp\s+dụng|thực\s+hiện|sửa\s+đổi|bổ\s+sung|bãi\s+bỏ)\b|thì\b|nhưng\b|mà\b|không\b|phải\b|như\s+sau\b)/i;

function isFalsePositiveWrappedArticleRef(
  match: RegExpMatchArray,
  lastArticleNum: number,
  lastArticleSubLetter: string,
  prevLine: string,
  inAppendix: boolean
): boolean {
  const rawArtCode = match[1];
  const artNum = parseInt(rawArtCode, 10);
  const hasPunctDelimiter = match[2] !== undefined;
  const rawRest = (match[2] || match[3] || '').trim();
  const prevTrimmed = prevLine.trim();

  // 1) Phần sau "Điều N" là cụm tiếp nối dẫn chiếu (VD: "Điều 37 của Luật này.", "Điều 12 và Điều 13...")
  // Lưu ý: Nếu có dấu chấm/hai chấm sau "Điều N." và phần sau bắt đầu bằng "Thông tư này có hiệu lực..." / "Nghị định này..." -> là Điều thật không tiêu đề!
  if (rawRest && ARTICLE_CROSS_REF_CONTINUATION_RE.test(rawRest)) {
    const isEffectiveArticleStarter =
      hasPunctDelimiter &&
      /^(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Pháp\s+lệnh|Quyết\s+định|Nghị\s+quyết|Văn\s+bản|Quy\s+chế)\s+(?:liên\s+tịch\s+)?này\b/i.test(
        rawRest
      );
    const independentTitle=hasPunctDelimiter && /^(?:Không |Theo |Đối với |Áp dụng )/u.test(rawRest) &&
      !/^Theo quy định tại/u.test(rawRest);
    if (!isEffectiveArticleStarter && !independentTitle) {
      return true;
    }
  }

  // 2) Không có dấu chấm/hai chấm/gạch nối sau "Điều N" và phần sau bắt đầu bằng chữ thường hoặc dấu phẩy/chấm phẩy/ngoặc đóng
  if (!hasPunctDelimiter && rawRest && /^[\p{Ll},;)\]]/u.test(rawRest)) {
    return true;
  }

  // 3) Dòng ngay trước đó kết thúc bằng cụm dẫn chiếu dang dở (VD: "...quy định tại khoản 1") mà chưa kết câu
  if (
    prevTrimmed &&
    !/[.;:!?]$/.test(prevTrimmed) &&
    INLINE_REF_PREFIX_RE.test(prevTrimmed) &&
    (!hasPunctDelimiter || (Number.isFinite(artNum) && lastArticleNum > 0 && artNum <= lastArticleNum))
  ) {
    return true;
  }

  // 4) Quy tắc tăng dần đơn điệu của Điều luật (1, 2, 3...; ngoại trừ khi sang Phụ lục / Quy chế ban hành kèm theo):
  // Đang ở Điều 260 thì không thể xuất hiện Điều 37 mới — đó chắc chắn là dòng dẫn chiếu bị ngắt dòng
  if (!inAppendix && lastArticleNum > 0 && Number.isFinite(artNum)) {
    if (artNum < lastArticleNum) {
      return true;
    }
    if (artNum === lastArticleNum) {
      const subLetter = (rawArtCode.match(/[a-zđ]+$/i)?.[0] || '').toLowerCase();
      if (!subLetter || (lastArticleSubLetter && subLetter <= lastArticleSubLetter)) {
        return true;
      }
    }
  }

  return false;
}

const DOT_LEADER_RUN_RE = /(?:\.{4,}|…{2,})/;
const APPENDIX_FORM_HEADING_RE =
  /^(?:MẪU|Mẫu)\s+(?:số\s+)?([0-9A-Za-zĐđ]+(?:[./\-][0-9A-Za-zĐđ]+){0,3})(?:\s*[:.\-–—]\s*(.*)|\s+(.*))?$/;
const FORM_TOKEN_GLOBAL_RE = /(?:^|[\s;,.:(])(?:MẪU|Mẫu)\s+(?:số\s+)?[0-9A-Za-zĐđ]+(?:[./\-][0-9A-Za-zĐđ]+){0,3}\b/g;

const PREAMBLE_CLAUSE_STARTER_SRC =
  '(?:Căn\\s+cứ\\s+vào|Căn\\s+cứ|Xét\\s+đề\\s+nghị\\s+của|Xét\\s+đề\\s+nghị|Theo\\s+đề\\s+nghị\\s+của|Theo\\s+đề\\s+nghị|Thực\\s+hiện|(?:Quốc\\s+hội|Ủy\\s+ban\\s+Thường\\s+vụ\\s+Quốc\\s+hội|Chính\\s+phủ|Thủ\\s+tướng\\s+Chính\\s+phủ|Bộ\\s+trưởng|Thống\\s+đốc\\s+Ngân\\s+hàng\\s+Nhà\\s+nước|Chánh\\s+án|Viện\\s+trưởng|Tổng\\s+Kiểm\\s+toán|Ủy\\s+ban\\s+nhân\\s+dân|UBND|Hội\\s+đồng\\s+nhân\\s+dân|HĐND)(?=\\s|$)[^.;\\n]{0,120}?(?:ban\\s+hành|quyết\\s+định|thông\\s+qua|nghị\\s+quyết)(?=\\s|$|[.;,:])|QUYẾT\\s+ĐỊNH\\s*:|NGHỊ\\s+QUYẾT\\s*:)';
const PREAMBLE_CLAUSE_STARTER_RE = new RegExp(`^${PREAMBLE_CLAUSE_STARTER_SRC}`);
const PREAMBLE_INLINE_SPLIT_RE = new RegExp(`([;.])\\s+(?=${PREAMBLE_CLAUSE_STARTER_SRC})`, 'g');
const PREAMBLE_DECISION_INLINE_SPLIT_RE = /([;.,])\s+(?=(?:QUYẾT\s+ĐỊNH|NGHỊ\s+QUYẾT)\s*:)/g;
const PREAMBLE_NON_MERGE_LINE_RE =
  /^(?:CỘNG\s+H[ÒO]A\b|Độc\s+lập\s*[-–—]|(?:Luật|Nghị\s+định|Thông\s+tư|Quyết\s+định|Nghị\s+quyết|Pháp\s+lệnh)?\s*Số\s*[:.]|ngày\s+(?:\d{1,2}|\.{2,}|…+)\s+tháng|.{1,36},\s*ngày\s+(?:\d{1,2}|\.{2,}|…+)\s+tháng|[-_=—–]{3,})/i;

/**
 * Tự động tách từng mục trong phần "Căn cứ ban hành" xuống dòng riêng chuẩn NĐ 30
 * và nối lại các dòng bị ngắt cứng giữa câu. CHỈ gọi cho phần mở đầu, KHÔNG gọi cho thân Điều/Khoản.
 */
export function splitPreambleBasisLines(rawPreamble: string): string[] {
  const normalized = String(rawPreamble || '')
    .normalize('NFC')
    .replace(/[\u00D0\u0189]|D\u0335/g, 'Đ')
    .replace(/\u00F0|d\u0335/g, 'đ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/(?:^|\n)\s*Print\s+\d+\s*/gi, '\n');

  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) return [];

  const isAllCapsLine = (s: string) => {
    const letters = s.replace(/[^A-Za-zÀ-ỹĐđ]/g, '');
    return letters.length >= 3 && letters === letters.toLocaleUpperCase('vi-VN');
  };

  // Bước 1: nối các dòng bị ngắt cứng giữa câu (không nối header quốc hiệu / số hiệu / dòng in hoa)
  const mergedLines: string[] = [];
  for (const seg of rawLines) {
    const prev = mergedLines.length > 0 ? mergedLines[mergedLines.length - 1] : '';
    const prevEnded = /[.;:!?]$/.test(prev);
    const shouldKeepSeparate =
      !prev ||
      prevEnded ||
      PREAMBLE_CLAUSE_STARTER_RE.test(seg) ||
      PREAMBLE_NON_MERGE_LINE_RE.test(prev) ||
      PREAMBLE_NON_MERGE_LINE_RE.test(seg) ||
      isAllCapsLine(prev) ||
      isAllCapsLine(seg);

    if (shouldKeepSeparate) {
      mergedLines.push(seg);
    } else {
      mergedLines[mergedLines.length - 1] = `${prev} ${seg}`.replace(/\s+/g, ' ').trim();
    }
  }

  // Bước 2: tách từng mệnh đề Căn cứ / Xét đề nghị / Theo đề nghị / Thực hiện / câu ban hành / QUYẾT ĐỊNH: / NGHỊ QUYẾT:
  const out: string[] = [];
  for (const line of mergedLines) {
    const splitText = line
      .replace(PREAMBLE_INLINE_SPLIT_RE, '$1\n')
      .replace(PREAMBLE_DECISION_INLINE_SPLIT_RE, '$1\n')
      .replace(
        /(\S)\s+(?=(?:CỤC\s+TRƯỞNG|TỔNG\s+CỤC\s+TRƯỞNG|BỘ\s+TRƯỞNG|THỦ\s+TƯỚNG\s+CHÍNH\s+PHỦ|CHỦ\s+TỊCH\s+ỦY\s+BAN\s+NHÂN\s+DÂN|GIÁM\s+ĐỐC\s+SỞ|THỐNG\s+ĐỐC\s+NGÂN\s+HÀNG)\s+\p{Lu}{2,})/gu,
        '$1\n'
      );
    for (const part of splitText.split('\n')) {
      const cleaned = part.trim();
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

function isLikelyCrossRefOrNoiseHeading(rawRest: string, prevLine: string, fullLine: string): boolean {
  if (DOT_LEADER_RUN_RE.test(fullLine)) return true;
  const rest = (rawRest || '').trim();
  const prevTrim = (prevLine || '').trim();
  if (
    prevTrim &&
    !/[.;:!?]$/.test(prevTrim) &&
    INLINE_REF_PREFIX_RE.test(prevTrim)
  ) {
    return true;
  }
  if (rest) {
    if (/^(?:Mẫu\s+(?:số\s+)?[0-9A-Za-zĐđ]|\(\d{1,2}\)(?:\s|$)|[,;)\]])/i.test(rest)) return true;
    if (/^\p{Ll}/u.test(rest)) return true;
    if (ARTICLE_CROSS_REF_CONTINUATION_RE.test(rest)) {
      const isSelfEffect =
        /^(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư|Pháp\s+lệnh|Quyết\s+định|Nghị\s+quyết|Văn\s+bản|Quy\s+chế)\s+(?:liên\s+tịch\s+)?này\b/i.test(
          rest
        );
      if (!isSelfEffect) return true;
    }
    if (/^(?:của\s+|tại\s+|theo\s+|như\s+sau\b)/i.test(rest)) return true;
  }
  return false;
}

function normalizeInputText(rawText: string): string[] {
  const cleaned = String(rawText || '')
    // Gỡ thẻ HTML inline sót lại từ nguồn cào (<b>Điều 30.</b>, <br>, <p>)
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<\/?(?:b|strong|i|em|u|span|font|a|sup|sub|p|div|li|tr|td|th|h[1-6])(?:\s[^>]*)?>/gi, '')
    .normalize('NFC')
    // v203.39+: Chuẩn hóa chữ Ð (U+00D0), Ɖ (U+0189), D+gạch ngang tổ hợp -> Đ và ð -> đ
    .replace(/[\u00D0\u0189]|D\u0335/g, 'Đ')
    .replace(/\u00F0|d\u0335/g, 'đ')
    .replace(/[\uFEFF\u200B\u200C\u200D\u00AD\u200E\u200F\u2060]/g, '')
    .replace(/[\u00A0\u2000-\u200A\u202F\u3000]/g, ' ')
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Tách dòng "(Ban hành kèm theo ...)" bị dính liền sau tiêu đề QUY CHẾ / QUY ĐỊNH / PHỤ LỤC từ soft-break Word
    .replace(/([^\n])\s*(?=\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+(?:Thông\s+tư|Quyết\s+định|Nghị\s+định|Nghị\s+quyết|Chỉ\s+thị|Luật|Văn\s+bản)(?=\s|$))/gi, '$1\n')
    // vN2.03: Tách phần thân văn bản bị dính liền ngay sau dấu ")" của dòng "(Kèm theo Thông tư số ...)"
    .replace(/(\(\s*(?:Ban\s+hành\s+kèm\s+theo|Kèm\s+theo)\s+[^)\n]{8,220}\))\s+(?=[^\n])/gi, '$1\n')
    // vN2.03: Tách "PHỤ LỤC I" khỏi tiêu đề VIẾT HOA bị dính cùng dòng (VD: "Phụ lục I NGUYÊN TẮC, TIÊU CHUẨN...")
    .replace(/^((?:PHỤ\s+LỤC|Phụ\s+lục)(?:\s+(?:số\s+)?[IVXLCDM\d]+[a-zA-Z0-9\-]*)?)\s+(?=[A-ZĐÀ-Ỹ“"][A-ZĐÀ-Ỹ\s,.;:()“”"\-–—]{6,})/gm, '$1\n')
    // vN2.03: Tách "QUYẾT ĐỊNH:" / "NGHỊ QUYẾT:" bị dính liền trước "Điều 1." trên cùng dòng
    .replace(/((?:QUYẾT\s+ĐỊNH|NGHỊ\s+QUYẾT)\s*:)\s+(?=(?:Điều|ĐIỀU)\s*\d+[a-z]?\s*[.:\-–—])/gi, '$1\n')
    // vN2.03: Tách "Chương I GIẢI THÍCH TỪ NGỮ Các định nghĩa..." bị dính 3 phần trên cùng 1 dòng (trong Phụ lục & thân luật)
    .replace(/^((?:CHƯƠNG|Chương)\s+[IVXLCDM\d]+)\s+(\p{Lu}[\p{Lu}0-9\s,;&\-–—]{3,80}?)\s+(\p{Lu}\p{Ll}{2,}\s+[^\n]+)/gmu, '$1\n$2\n$3')
    // vN3.0: Tách mục chữ cái IN HOA (VD: "A. QUY TRÌNH NỘI BỘ SỐ 02:") bị dính sau tiêu đề PHẦN I / PHẦN II
    .replace(/((?:PHẦN|Phần)\s+(?:[IVXLCDM]+|\d+)[^\n]{2,100}?)\s+([A-ZĐ]\.\s+\p{Lu}{2,})/gu, '$1\n$2')
    // vN3.0: Tách tiêu đề mục La Mã bị dính 2 mục cùng dòng (VD: "I. Sơ đồ quy trình II. Phạm vi, đối tượng")
    .replace(/(^|\n)([IVXLCDM]{1,4}\.\s+[^\n.;:]{3,70}?)\s+([IVXLCDM]{1,4}\.\s+\p{Lu})/gu, '$1$2\n$3')
    // vN06a (196/2026/VBHN): không để chú thích VBHN [4] ngắt đôi dòng tiêu đề "Điều 4.\n[4] Điều khoản thi hành"
    .replace(/((?:Điều|ĐIỀU)\s*\d+[a-z]?\s*[.:\-–—]?)\s*\n\s*\[\d{1,3}\]\s*\n?\s*([^\n]+)/g, '$1 $2')
    .replace(/((?:Điều|ĐIỀU)\s*\d+[a-z]?)\s*\[\d{1,3}\]\s*([.:\-–—])\s*\n\s*([^\n]+)/g, '$1$2 $3')
    .replace(/((?:Điều|ĐIỀU)\s*\d+[a-z]?\s*[.:\-–—]\s*[^\n.;:!?]{2,60}?)\s*\[\d{1,3}\]\s*\n\s*(?!(?:Điều\s+\d+|Chương\s+[IVX]))([\p{Ll}\p{Lu}][^\n]{1,60})/gu, '$1 $2')
    // Tách dòng "Kính gửi:" bị dính liền sau tiêu đề biểu mẫu / công văn (89/2026/TT-BNNMT)
    .replace(/([^\n])\s+(?=Kính\s+gửi\s*:)/gi, '$1\n')
    // Tách "PHỤ LỤC I" bị dính liền trước Quốc hiệu trên cùng dòng
    .replace(/((?:PHỤ\s+LỤC|Phụ\s+lục)(?:\s+(?:số\s+)?[IVXLCDM\d]+[a-zA-Z0-9\-]*)?)\s+(?=CỘNG\s+H[ÒO]A\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM\b)/gi, '$1\n')
    // Tách dòng "Nơi nhận:" hoặc "KT. BỘ TRƯỞNG" bị dính liền
    .replace(/([.;])\s*(?=Nơi\s+nhận\s*:)/gi, '$1\n')
    // Tách xuống dòng nếu văn bản bị dính liền Chương/Mục trên cùng dòng (kể cả khi thiếu khoảng trắng sau dấu câu)
    .replace(/([.;!?”")\]])\s*(?=(?:CHƯƠNG|Chương)\s+[IVXLCDM\d]+\b)/g, '$1\n')
    .replace(/([.;!?”")\]])\s*(?=(?:MỤC|Mục)\s+(?:\d+|[IVXLCDM]+)\s*[.:\-–—])/g, '$1\n')
    // Chỉ tách "Điều X." dính liền khi đứng sau dấu kết câu / ngoặc đóng (0 hoặc nhiều khoảng trắng) và KHÔNG phải dẫn chiếu giữa câu
    .replace(
      /([^\n]{1,80}?)([.;!?”")\]])\s*(?=(?:[*_]+\s*)?(?:Điều|ĐIỀU)\s*\d+[a-z]?(?:\s*\[\d+\])?(?:\s*[*_]+)?\s*[.:\-–—](?:\s*\S|$))/g,
      (full, before: string, punct: string) => {
        if (INLINE_REF_PREFIX_RE.test(before)) return full;
        return `${before}${punct}\n`;
      }
    )
    // Tách "ĐIỀU 1." / "Điều 1." bị dính liền ngay sau tiêu đề Chương/Mục VIẾT HOA không có dấu chấm (VD: "NHỮNG QUY ĐỊNH CHUNG ĐIỀU 1. PHẠM VI...")
    .replace(
      /^([A-ZĐÀ-Ỹ0-9][A-ZĐÀ-Ỹ0-9\s,;\-–—()]{2,110}?)\s+(?=(?:Điều|ĐIỀU)\s*\d+[a-z]?(?:\[\d+\])?\s*[.:\-–—]\s*\S)/gm,
      (full, before: string) => {
        if (INLINE_REF_PREFIX_RE.test(before)) return full;
        if (/^(?:Điều|ĐIỀU)\s*/i.test(before)) return full;
        return `${before.trim()}\n`;
      }
    )
    // Tách "MỤC 1." bị dính sau tiêu đề Chương VIẾT HOA
    .replace(
      /^([A-ZĐÀ-Ỹ0-9][A-ZĐÀ-Ỹ0-9\s,;\-–—()]{2,100}?)\s+(?=(?:MỤC|Mục)\s+(?:\d+|[IVXLCDM]+)\s*[.:\-–—]?\s*\S)/gm,
      (full, before: string) => {
        if (INLINE_REF_PREFIX_RE.test(before)) return full;
        return `${before.trim()}\n`;
      }
    );

  return cleaned
    .split('\n')
    .map((l) =>
      l
        // Gỡ Markdown bold/italic bọc riêng đầu mục (VD: "**Điều 30**. Tập trung kinh tế" -> "Điều 30. Tập trung kinh tế")
        .replace(/^[*_#>\s•]+(?=(?:PHẦN|Phần|CHƯƠNG|Chương|MỤC|Mục|Điều|ĐIỀU|\d{1,2}\.\d{1,2}\.?\s|\d+\s*[.)]\s|[a-zđ][.)]\s))/i, '')
        .replace(/^((?:PHẦN|Phần|CHƯƠNG|Chương|MỤC|Mục|Điều|ĐIỀU)\s*[IVXLCDM\d]+[a-z]?(?:\s*\[\d+\])?)[*_]+(?=\s*[.:\-–—]|\s|$)/i, '$1')
        .replace(/^((?:PHẦN|Phần|CHƯƠNG|Chương|MỤC|Mục|Điều|ĐIỀU)\s*[IVXLCDM\d]+[a-z]?(?:\s*\[\d+\])?\s*[.:\-–—])[*_]+/i, '$1')
        .replace(/[*_]+$/g, '')
        .trim()
    )
    .filter((l) => l.length > 0);
}

/**
 * Kiểm tra xem dòng hiện tại có phải là đầu mục cấu trúc cấp cao thật sự (Phần / Chương / Phụ lục / Điều kế tiếp)
 * để thoát ngay khỏi khối trích dẫn ngoặc kép nếu nguồn HTML/Word bị thiếu dấu đóng ngoặc kép (tránh nuốt 10–20 Điều thật).
 */
function shouldBreakOutOfQuoteBlock(line: string, lastArticleNum: number): boolean {
  const trimmed = line.trim();
  if (!trimmed || /^["“'‘«]/.test(trimmed)) return false;

  if (PART_RE.test(trimmed) || CHAPTER_RE.test(trimmed) || SECTION_RE.test(trimmed)) {
    return true;
  }

  if (
    trimmed.length <= 180 &&
    !/[,;]$/.test(trimmed) &&
    !/^Phụ\s+lục\s+(?:này|kèm\s+theo\s+Thông\s+tư\s+này\s+có|quy\s+định)/i.test(trimmed) &&
    (!appendixReference.test(trimmed) && APPENDIX_RE.test(trimmed))
  ) {
    return true;
  }

  const artMatch = trimmed.match(ARTICLE_RE);
  if (artMatch) {
    const rawCode = artMatch[1];
    const artNum = parseInt(rawCode, 10);
    if (Number.isFinite(artNum)) {
      if (lastArticleNum === 0 && artNum === 1) return true;
      // Điều kế tiếp hợp lệ (hoặc Điều bổ sung kiểu 250a ngay sau Điều 250)
      if (lastArticleNum > 0 && artNum > lastArticleNum && artNum <= lastArticleNum + 50) return true;
      if (lastArticleNum > 0 && artNum === lastArticleNum && /[a-z]$/i.test(rawCode)) return true;
    }
  }

  return false;
}

/**
 * Cập nhật trạng thái đang nằm trong đoạn trích dẫn ngoặc kép (văn bản sửa đổi, bổ sung: “Điều 15...”)
 * Trả về true nếu dòng hiện tại thuộc bên trong khối trích dẫn (không được tách thành Điều/Khoản ngoài).
 */
function updateQuoteBlockState(
  line: string,
  state: { insideQuote: boolean; linesInQuote: number; quoteStyle: 'curly' | 'straight' | null }
): { treatAsQuotedLine: boolean } {
  const trimmed = line.trim();
  const startsWithCurlyOpen = /^“/.test(trimmed);
  const startsWithStraightOpen = /^"/.test(trimmed);

  const countChar = (ch: string) => {
    let c = 0;
    for (let i = 0; i < trimmed.length; i++) if (trimmed[i] === ch) c++;
    return c;
  };

  if (state.insideQuote) {
    state.linesInQuote += 1;
    // Cơ chế an toàn: nếu nguồn bị thiếu dấu đóng ngoặc kép quá 45 dòng thì tự thoát để không nuốt cả văn bản
    if (state.linesInQuote > 45) {
      state.insideQuote = false;
      state.linesInQuote = 0;
      state.quoteStyle = null;
      return { treatAsQuotedLine: false };
    }

    if (state.quoteStyle === 'curly') {
      const closes = countChar('”');
      const opens = countChar('“');
      // Hỗ trợ cả lỗi gõ lẫn ngoặc cong mở “ nhưng đóng bằng ngoặc thẳng "
      if (closes > opens || /[”"][.;,]?$/.test(trimmed)) {
        state.insideQuote = false;
        state.linesInQuote = 0;
        state.quoteStyle = null;
      }
    } else if (state.quoteStyle === 'straight') {
      const quotes = countChar('"');
      if (quotes % 2 === 1 || /["”][.;,]?$/.test(trimmed)) {
        state.insideQuote = false;
        state.linesInQuote = 0;
        state.quoteStyle = null;
      }
    }
    return { treatAsQuotedLine: true };
  }

  // Chưa ở trong ngoặc kép: kiểm tra xem dòng này có mở một khối trích dẫn sửa đổi không
  if (startsWithCurlyOpen) {
    const opens = countChar('“');
    const closes = countChar('”');
    if (opens > closes && !/["”][.;,]?$/.test(trimmed)) {
      state.insideQuote = true;
      state.linesInQuote = 1;
      state.quoteStyle = 'curly';
    }
    return { treatAsQuotedLine: true };
  }

  if (startsWithStraightOpen) {
    const quotes = countChar('"');
    if (quotes % 2 === 1 && !/”[.;,]?$/.test(trimmed)) {
      state.insideQuote = true;
      state.linesInQuote = 1;
      state.quoteStyle = 'straight';
    }
    return { treatAsQuotedLine: true };
  }

  // Trường hợp dòng dẫn mở ngoặc kép ở cuối dòng, ví dụ: 1. Sửa đổi Điều 5 như sau: “
  // Chỉ bật khối trích dẫn khi câu dẫn có dấu hiệu sửa đổi/bổ sung/dẫn nguyên văn (tránh lỗi thiếu ngoặc đóng trong giải thích từ ngữ nuốt Điều)
  const looksLikeAmendmentLead = /(?:như\s+sau|sửa\s+đổi|bổ\s+sung|thay\s+thế|nguyên\s+văn|đọc\s+là)\s*[:\s]*[“"]/i.test(trimmed) || /:\s*[“"]\s*$/.test(trimmed);
  const curlyOpens = countChar('“');
  const curlyCloses = countChar('”');
  if (looksLikeAmendmentLead && curlyOpens > curlyCloses && !/["”][.;,]?$/.test(trimmed)) {
    state.insideQuote = true;
    state.linesInQuote = 1;
    state.quoteStyle = 'curly';
    return { treatAsQuotedLine: false };
  }

  const straightQuotes = countChar('"');
  if (looksLikeAmendmentLead && straightQuotes % 2 === 1 && /:\s*"[^"]*$/.test(trimmed)) {
    state.insideQuote = true;
    state.linesInQuote = 1;
    state.quoteStyle = 'straight';
    return { treatAsQuotedLine: false };
  }

  return { treatAsQuotedLine: false };
}

/**
 * Bộ tách cấu trúc văn bản quy phạm pháp luật Việt Nam:
 * Phần (PART) -> Chương (CHAPTER) -> Mục (SECTION) -> Điều (ARTICLE) -> Khoản (CLAUSE) -> Điểm (POINT)
 */
export function parseVietnameseLegalText(rawText: string, issueDate?:string): LegalParseResult {
  rawText = joinLegalMarkers(consolidatedHeader(normalizeReaderText(rawText)));
  const metadata = extractLegalMetadata(rawText);
  // Tách hàng bảng trước khi sửa lỗi OCR để ô chứa “Điều 1.” không thể sinh Điều giả.
  const lines = rawText.split(/(^\s*\|[^\n]*\|\s*$)/gm).flatMap((piece, i) => {
    if (i % 2) return [piece.trim()];
    const repaired = piece
    .replace(/(^|[\s.;!?”")\]0-9A-Za-z])Đi\s+ều(?=\s+\d)/g, '$1Điều')
    .replace(/(^|[\s.;!?”")\]0-9A-Za-z])ĐI\s+ỀU(?=\s+\d)/g, '$1ĐIỀU')
    .replace(/(^|[\s.;!?”")\]0-9A-Za-z])(Điều|ĐIỀU)\s+(\d{1,3})\s+(\d{1,2})\s*(?=[.:\-–—])/g, '$1$2 $3$4')
    .replace(/(^|[\s.;!?”")\]0-9A-Za-z])(Điều|ĐIỀU)\s+(\d{1,3})\s+(\d{1,2})\s*(?=[.:\-–—])/g, '$1$2 $3$4')
    .replace(/(^|[\s.;!?”")\]0-9A-Za-z])(Điều|ĐIỀU)\s+(\d+[a-zđ]?)\s+([.:\-–—])/g, '$1$2 $3$4');
    return normalizeInputText(repaired);
  });

  const nodes: ParsedProvisionNode[] = [];
  const stats = {
    total: 0,
    parts: 0,
    chapters: 0,
    sections: 0,
    articles: 0,
    clauses: 0,
    points: 0
  };

  let currentPartIdx: number | null = null;
  let currentChapterIdx: number | null = null;
  let currentSectionIdx: number | null = null;
  let currentArticleIdx: number | null = null;
  let currentClauseIdx: number | null = null;
  let lastArticleNum = 0;
  let lastArticleSubLetter = '';
  let lastClauseNum = 0;
  let lastPointOrder: PointOrderKey | null = null;
  let inAppendix = false;
  let inClosingFooter = false;
  let inFootnotes = false;
  let lastNodeIdx: number | null = null;
  const preambleLines: string[] = [];
  const closingFooterLines: string[] = [];
  const quoteState: { insideQuote: boolean; linesInQuote: number; quoteStyle: 'curly' | 'straight' | null } = {
    insideQuote: false,
    linesInQuote: 0,
    quoteStyle: null
  };

  const pushNode = (
    level: ProvisionLevel,
    parentIndex: number | null,
    code: string,
    heading: string,
    content: string
  ): number => {
    const idx = nodes.length;
    nodes.push({
      index: idx,
      parentIndex,
      level,
      code: code.trim(),
      heading: heading.trim(),
      content: content.trim(),
      orderIndex: idx + 1
    });
    stats.total++;
    if (level === 'PART') stats.parts++;
    else if (level === 'CHAPTER') stats.chapters++;
    else if (level === 'SECTION') stats.sections++;
    else if (level === 'ARTICLE') stats.articles++;
    else if (level === 'CLAUSE') stats.clauses++;
    else if (level === 'POINT') stats.points++;
    lastNodeIdx = idx;
    return idx;
  };

  const isAllCapsHeadingLine = (s: string) =>
    s.length >= 2 &&
    s.length <= 160 &&
    /\p{Lu}/u.test(s) &&
    !/\p{Ll}/u.test(s) &&
    !/^[A-ZĐ]\.\s+/u.test(s) &&
    !/^[IVXLCDM]{1,4}\.\s+/u.test(s) &&
    !/^\d+[.)]\s+/.test(s) &&
    !/\d{1,5}\/[A-ZĐÀ-Ỹ0-9\-]+/u.test(s) &&
    !/^(?:STT|TT|SỐ\s+TT|MÃ\s+SỐ|GHI\s+CHÚ)\b/u.test(s) &&
    !s.includes('|') &&
    !/^["“]/.test(s);

  let justClosedCoveringDoc = false;

  const flushClosingFooter = () => {
    if (closingFooterLines.length === 0) return;
    const cleanedFooter = closingFooterLines
      .map((l) => l.replace(/^[*_]+|[*_]+$/g, '').trim())
      .filter(Boolean)
      .join('\n');
    if (cleanedFooter) {
      pushNode('PART', null, 'Phần kết thúc', 'Nơi nhận & Chữ ký ban hành', cleanedFooter);
    }
    closingFooterLines.length = 0;
    inFootnotes = false;
    // Khi văn bản ban hành (Thông tư/Quyết định) kết thúc bằng Nơi nhận & Chữ ký,
    // phần tiếp theo là văn bản kèm theo (Quy chế/Quy định/Điều lệ/Phụ lục) đánh số lại từ Điều 1.
    justClosedCoveringDoc = true;
    currentPartIdx = null;
    currentChapterIdx = null;
    currentSectionIdx = null;
    currentArticleIdx = null;
    currentClauseIdx = null;
    lastArticleNum = 0;
    lastArticleSubLetter = '';
    lastClauseNum = 0;
    lastPointOrder = null;
  };

  const appendToLastNode = (line: string) => {
    if (lastNodeIdx !== null) {
      const target = nodes[lastNodeIdx];
      if (
        (target.level === 'CHAPTER' || target.level === 'SECTION' || target.level === 'PART') &&
        !/^Phụ\s+lục\b/i.test(target.code) &&
        !target.heading &&
        !/^["“]/.test(line)
      ) {
        target.heading = line;
        target.content = line;
      } else if (
        (target.level === 'CHAPTER' || target.level === 'SECTION') &&
        target.heading &&
        target.content === target.heading &&
        isAllCapsHeadingLine(line) &&
        !/[.;:!?]$/.test(line)
      ) {
        // v203.62: Gộp tiêu đề Chương/Mục viết hoa bị ngắt xuống dòng (VD: "Mục 2. HIỆU\nLỰC THI HÀNH, QUY ĐỊNH CHUYỂN TIẾP")
        target.heading = `${target.heading} ${line}`.replace(/\s+/g, ' ').trim();
        target.content = target.heading;
      } else if (target.level === 'ARTICLE' && !target.heading) {
        // Chỉ gán thành tiêu đề Điều khi dòng thực sự là tên Điều ngắn gọn (không phải câu nội dung của Điều không có tiêu đề)
        if (looksLikeArticleTitle(line) && (!target.content || target.content === target.code)) {
          target.heading = line;
          target.content = line;
        } else {
          target.content =
            target.content && target.content !== target.code ? `${target.content}\n${line}` : line;
        }
      } else if (
        target.level === 'PART' &&
        target.code !== 'Phần kết thúc' &&
        !/^Phụ\s+lục\b/i.test(target.code) &&
        (isAllCapsHeadingLine(line) || ISSUED_WITH_PARENTHETICAL_RE.test(line))
      ) {
        if (isAllCapsHeadingLine(line) && !ISSUED_WITH_PARENTHETICAL_RE.test(target.content)) {
          target.heading = target.heading ? `${target.heading} ${line}`.replace(/\s+/g, ' ').trim() : line;
          target.content = target.heading;
        } else {
          // Không lặp lại tiêu đề trong content khi đã có dòng "(Ban hành kèm theo ...)"
          const base = target.content === target.heading || target.content === target.code ? '' : target.content;
          target.content = base ? `${base}\n${line}` : line;
        }
      } else if (
        (target.level === 'CHAPTER' || target.level === 'SECTION' || target.level === 'PART') &&
        target.heading &&
        target.content === target.heading &&
        isAllCapsHeadingLine(line)
      ) {
        // Gộp tiêu đề Chương / Mục / Phần bị ngắt nhiều dòng VIẾT HOA
        target.heading = `${target.heading} ${line}`.replace(/\s+/g, ' ').trim();
        target.content = target.heading;
      } else if (
        target.level === 'ARTICLE' &&
        target.heading &&
        target.content === target.heading &&
        line.length <= 140 &&
        /^\p{Ll}/u.test(line) &&
        !/[.;:!?]$/.test(target.heading)
      ) {
        // Gộp tiêu đề Điều bị ngắt dòng cứng giữa câu (VD: "Điều 8. Hoạt" + "động bảo vệ môi trường nước mặt")
        target.heading = `${target.heading} ${line}`.replace(/\s+/g, ' ').trim();
        target.content = target.heading;
      } else {
        const joinWithSpace =
          Boolean(target.content) &&
          !/[.;:!?]$/.test(target.content.trim()) &&
          INLINE_REF_PREFIX_RE.test(target.content.trim()) &&
          ARTICLE_RE.test(line);
        target.content = target.content
          ? `${target.content}${joinWithSpace ? ' ' : '\n'}${line}`
          : line;
      }
    } else {
      preambleLines.push(line);
    }
  };

  let prevNonEmptyLine = '';
  for (const rawLine of lines) {
    let line = rawLine;
    const prevLineForChecks = prevNonEmptyLine;
    prevNonEmptyLine = rawLine;
    const tableRow = /^\|.*\|$/.test(line);
    const implicitAppendix = /^(?:THỦ TỤC HÀNH CHÍNH|DANH MỤC|DANH SÁCH|BẢNG TỔNG HỢP)(?=\s|$)/u.test(line);
    if (inClosingFooter && !inFootnotes && (tableRow || implicitAppendix)) {
      flushClosingFooter();
      inClosingFooter = false;
      inAppendix = true;
      currentPartIdx = pushNode('PART', null, 'Phụ lục', tableRow ? '' : line, tableRow ? '' : line);
      if (!tableRow) continue;
    }
    if (tableRow && !inClosingFooter) {
      if (lastNodeIdx === null) preambleLines.push(line);
      else {
        const node = nodes[lastNodeIdx];
        node.content = [node.content, line].filter(Boolean).join('\n');
      }
      continue;
    }
    // Nếu đang ở khối "Phần kết thúc" (dòng thông qua / Nơi nhận / Chữ ký cuối văn bản / Chú thích hợp nhất [1], [2]...):
    // Gom gọn vào closingFooterLines; khi đã vào phần chú thích [1]..[N] hoặc đang mở ngoặc kép trích dẫn “...”,
    // tuyệt đối KHÔNG tách Điều/Chương/Mục trích dẫn thành Điều mới, chỉ thoát khi gặp Phụ lục / Báo cáo / Quy chế kèm theo thật sự.
    if (inClosingFooter) {
      if (!inFootnotes && (/^\[\d{1,3}\]\s+\S/.test(line) || /(?:^|\s)\[1\]\s+\S/.test(line))) {
        inFootnotes = true;
      }
      const { treatAsQuotedLine: footerQuoted } = updateQuoteBlockState(line, quoteState);
      const isTrueAttachedBreak =
        !footerQuoted &&
        !quoteState.insideQuote &&
        (isAttachedInstrumentHeaderLine(line) ||
          ISSUED_WITH_PARENTHETICAL_RE.test(line) ||
          (line.length <= 180 && !/[,;:]$/.test(line) && !appendixReference.test(line) && APPENDIX_RE.test(line)));
      const isStructuralBreak =
        !inFootnotes &&
        !footerQuoted &&
        !quoteState.insideQuote &&
        (PART_RE.test(line) || CHAPTER_RE.test(line) || SECTION_RE.test(line) || ARTICLE_RE.test(line));

      if (isTrueAttachedBreak || isStructuralBreak) {
        flushClosingFooter();
        inClosingFooter = false;
        inFootnotes = false;
      } else {
        closingFooterLines.push(line);
        continue;
      }
    }

    // Nếu đang kẹt trong ngoặc kép chưa đóng mà gặp Phần / Chương / Phụ lục / Điều kế tiếp thật sự -> thoát ngay khỏi ngoặc kép
    if (quoteState.insideQuote && shouldBreakOutOfQuoteBlock(line, lastArticleNum)) {
      quoteState.insideQuote = false;
      quoteState.linesInQuote = 0;
      quoteState.quoteStyle = null;
    }

    const { treatAsQuotedLine } = updateQuoteBlockState(line, quoteState);

    // Dòng nằm trong ngoặc kép (trích dẫn Điều/Khoản sửa đổi, bổ sung) -> gộp vào nút cha, không tách cây mới
    if (treatAsQuotedLine && lastNodeIdx !== null) {
      appendToLastNode(line);
      continue;
    }

    // Tách sạch dòng xác nhận thông qua ("Luật này được Quốc hội ... thông qua..."), khối "Nơi nhận: ..." & chức danh/chữ ký cuối văn bản
    if (!inAppendix && lastArticleNum > 0) {
      if (
        ADOPTION_CLOSING_LINE_RE.test(line) ||
        NOI_NHAN_LINE_RE.test(line) ||
        SIGNATURE_BLOCK_START_RE.test(line)
      ) {
        inClosingFooter = true;
        closingFooterLines.push(line);
        continue;
      }
      const inlineAdoption = line.match(INLINE_ADOPTION_SPLIT_RE);
      if (inlineAdoption) {
        const beforePart = inlineAdoption[1].trim();
        const afterPart = inlineAdoption[2].trim();
        if (beforePart) appendToLastNode(beforePart);
        if (afterPart) closingFooterLines.push(afterPart);
        inClosingFooter = true;
        continue;
      }
      const inlineNoiNhan = line.match(INLINE_NOI_NHAN_SPLIT_RE);
      if (inlineNoiNhan) {
        const beforePart = inlineNoiNhan[1].trim();
        const afterPart = inlineNoiNhan[2].trim();
        line = beforePart;
        if (afterPart) closingFooterLines.push(afterPart);
        inClosingFooter = true;
        if (!line) continue;
      }
    }

    let m: RegExpMatchArray | null;

    if ((m = line.match(PART_RE))) {
      quoteState.insideQuote = false;
      quoteState.linesInQuote = 0;
      quoteState.quoteStyle = null;
      inAppendix = false;
      const code = line.split(/[:.\-–—]/)[0].trim();
      const heading = (m[1] || m[2] || '').trim();
      currentPartIdx = pushNode('PART', null, code, heading, heading || code);
      currentChapterIdx = null;
      currentSectionIdx = null;
      currentArticleIdx = null;
      currentClauseIdx = null;
      lastClauseNum = 0;
      lastPointOrder = null;
      continue;
    }

    // Tách riêng Quy chế / Quy định / Điều lệ / Nội quy ban hành kèm theo Thông tư / Quyết định thành nút PART độc lập
    if (
      justClosedCoveringDoc &&
      isAttachedInstrumentHeaderLine(line) &&
      (m = line.match(ATTACHED_INSTRUMENT_RE))
    ) {
      quoteState.insideQuote = false;
      quoteState.linesInQuote = 0;
      quoteState.quoteStyle = null;
      inAppendix = false;
      justClosedCoveringDoc = false;
      const code = m[1].replace(/\s+/g, ' ').trim().toUpperCase();
      const heading = (m[2] || m[3] || '').trim();
      currentPartIdx = pushNode('PART', null, code, heading, heading || code);
      currentChapterIdx = null;
      currentSectionIdx = null;
      currentArticleIdx = null;
      currentClauseIdx = null;
      lastClauseNum = 0;
      lastPointOrder = null;
      lastArticleNum = 0;
      lastArticleSubLetter = '';
      continue;
    }

    // Tách riêng Phụ lục / Biểu mẫu thành nút PART độc lập, tránh dính vào Điều/Khoản cuối cùng
    if (
      line.length <= 180 &&
      !/[,;]$/.test(line) &&
      !/^Phụ\s+lục\s+(?:này|kèm\s+theo\s+Thông\s+tư\s+này\s+có|quy\s+định)/i.test(line) &&
      !appendixReference.test(line) &&
      (m = line.match(APPENDIX_RE))
    ) {
      quoteState.insideQuote = false;
      quoteState.linesInQuote = 0;
      quoteState.quoteStyle = null;
      inAppendix = true;
      const appNum = (m[1] || '').trim();
      const code = appNum ? `Phụ lục ${appNum}` : 'Phụ lục';
      const heading = (m[2] || m[3] || '').trim();
      currentPartIdx = pushNode('PART', null, code, heading, heading || code);
      currentChapterIdx = null;
      currentSectionIdx = null;
      currentArticleIdx = null;
      currentClauseIdx = null;
      lastClauseNum = 0;
      lastPointOrder = null;
      lastArticleNum = 0;
      lastArticleSubLetter = '';
      continue;
    }

    // Trong Phụ lục: không tách nhầm Chương/Mục/Điều từ biểu mẫu bên trong; chỉ tách tiêu đề "Mẫu <id>" đứng riêng dòng
    if (inAppendix) {
      if (
        line.length <= 160 &&
        !DOT_LEADER_RUN_RE.test(line) &&
        !/[,;]$/.test(line) &&
        (line.match(FORM_TOKEN_GLOBAL_RE)?.length || 0) === 1 &&
        (m = line.match(APPENDIX_FORM_HEADING_RE))
      ) {
        const heading = (m[2] || m[3] || '').trim();
        const isProse =
          Boolean(heading) &&
          /^(?:này|được|là|có|do|quy\s+định|theo|tại|sử\s+dụng|ban\s+hành|gửi|nộp|lập|áp\s+dụng|dùng|ghi|khai|nêu|trên|và|hoặc|của)\b/i.test(
            heading
          );
        if (!isProse) {
          const code = `Mẫu ${m[1].trim()}`;
          currentSectionIdx = pushNode('SECTION', currentPartIdx, code, heading, heading || code);
          currentArticleIdx = null;
          currentClauseIdx = null;
          lastClauseNum = 0;
          lastPointOrder = null;
          continue;
        }
      }
      if (lastNodeIdx !== null) {
        appendToLastNode(line);
        continue;
      }
      preambleLines.push(line);
      continue;
    }

    if ((m = line.match(CHAPTER_RE))) {
      const chHeading = (m[2] || m[3] || '').trim();
      if (
        !/[,;]$/.test(line) &&
        !isLikelyCrossRefOrNoiseHeading(chHeading, prevLineForChecks, line)
      ) {
        quoteState.insideQuote = false;
        quoteState.linesInQuote = 0;
        quoteState.quoteStyle = null;
        inAppendix = false;
        justClosedCoveringDoc = false;
        const chToken = m[1].toUpperCase();
        // Nếu văn bản có phần ban hành đầu không chia Chương (VD Thông tư gồm Điều 1..5) rồi mới mở Chương I của Quy chế/Quy định kèm theo -> reset bộ đếm Điều
        if ((chToken === 'I' || chToken === '1') && currentChapterIdx === null && lastArticleNum > 0 && lastArticleNum <= 15) {
          lastArticleNum = 0;
          lastArticleSubLetter = '';
        }
        const code = `Chương ${chToken}`;
        currentChapterIdx = pushNode('CHAPTER', currentPartIdx, code, chHeading, chHeading || code);
        currentSectionIdx = null;
        currentArticleIdx = null;
        currentClauseIdx = null;
        lastClauseNum = 0;
        lastPointOrder = null;
        continue;
      }
    }

    if ((m = line.match(SECTION_RE))) {
      const secHeading = (m[2] || m[3] || '').trim();
      if (
        !/[,;]$/.test(line) &&
        !isLikelyCrossRefOrNoiseHeading(secHeading, prevLineForChecks, line)
      ) {
        const sub=/^tiểu\s+/iu.test(line);
        const code = `${sub?'Tiểu mục':'Mục'} ${m[1]}`;
        const parent = currentChapterIdx ?? currentPartIdx;
        const container: number|null=sub && currentSectionIdx!==null
          ? (/^Tiểu mục/u.test(nodes[currentSectionIdx].code)?nodes[currentSectionIdx].parentIndex:currentSectionIdx)
          : parent;
        currentSectionIdx = pushNode('SECTION', container, code, secHeading, secHeading || code);
        currentArticleIdx = null;
        currentClauseIdx = null;
        lastClauseNum = 0;
        lastPointOrder = null;
        continue;
      }
    }

    const artMatchCandidate = line.match(ARTICLE_RE);
    const isUnquotedAmendedArticle = (() => {
      if (!artMatchCandidate || inAppendix || lastArticleNum <= 0) return false;
      const candNum = parseInt(artMatchCandidate[1], 10);
      if (!Number.isFinite(candNum)) return false;
      // Nếu dòng trước là câu dẫn sửa đổi/bổ sung/thay thế ("Sửa đổi, bổ sung Điều 35 như sau:") nhưng nguồn crawl bị mất ngoặc kép “”
      // và số Điều nhảy cóc (không phải Điều kế tiếp lastArticleNum + 1) -> giữ nguyên trong thân Khoản/Điều hiện tại, KHÔNG tách thành Điều giả của Luật sửa đổi!
      const prevTrim = String(prevLineForChecks || '').trim();
      const prevIsAmendmentLead =
        /(?:sửa\s+đổi|bổ\s+sung|thay\s+thế)[^\n]{0,90}(?:Điều\s+\d+[a-z]?[^\n]{0,30})?(?:như\s+sau|thành)\s*:?\s*$/i.test(
          prevTrim
        );
      if (prevIsAmendmentLead && (candNum !== lastArticleNum + 1 ||
        prevTrim.toLowerCase().includes('điều '+artMatchCandidate[1].toLowerCase()+' '))) {
        return true;
      }
      return false;
    })();

    if (
      (m = artMatchCandidate) &&
      !isUnquotedAmendedArticle &&
      !DOT_LEADER_RUN_RE.test(line) &&
      !/^(?:Mẫu\s+(?:số\s+)?[0-9A-Za-zĐđ]|\(\d{1,2}\)\s+)/i.test((m[2] || m[3] || '').trim()) &&
      !isFalsePositiveWrappedArticleRef(m, lastArticleNum, lastArticleSubLetter, prevLineForChecks, inAppendix)
    ) {
      const rawArtCode = m[1];
      const artNum = parseInt(rawArtCode, 10);
      const artSub = (rawArtCode.match(/[a-zđ]+$/i)?.[0] || '').toLowerCase();
      if (Number.isFinite(artNum) && (artNum > lastArticleNum || (artNum === lastArticleNum && artSub > lastArticleSubLetter))) {
        lastArticleNum = artNum;
        lastArticleSubLetter = artSub;
      }
      const code = `Điều ${rawArtCode}`;
      const rawRestOriginal = (m[2] || m[3] || '').trim();
      const rawRest = /^\(được bãi bỏ\)\s*\[\d{1,3}\]$/iu.test(rawRestOriginal)
        ? rawRestOriginal
        : rawRestOriginal.replace(/^\[\d{1,3}\]\s*/, '').replace(/\s*\[\d{1,3}\]\s*$/g, '').trim();
      const isInlineBodySentence =
        Boolean(rawRest) &&
        (ARTICLE_BODY_STARTER_RE.test(rawRest) ||
          (/[.;:!?]$/.test(rawRest) && rawRest.length > 55));
      const heading = isInlineBodySentence ? '' : rawRest.replace(/\s*\[\d{1,3}\]\s*/g, ' ').replace(/\s+/g, ' ').trim();
      const parent = currentSectionIdx ?? currentChapterIdx ?? currentPartIdx;
      currentArticleIdx = pushNode('ARTICLE', parent, code, heading, rawRest || code);
      currentClauseIdx = null;
      lastClauseNum = 0;
      lastPointOrder = null;
      continue;
    }

    // Không tách Khoản/Điểm nếu đang ở bảng Markdown hoặc đang trong Phụ lục không có Điều
    const isMarkdownTableRow = /^\|.*\|$/.test(line);

    if (!inAppendix && !isMarkdownTableRow && currentArticleIdx !== null && (m = line.match(CLAUSE_RE))) {
      const num = Number(m[1]);
      const isSequentialClause =
        num >= 1 &&
        num <= 200 &&
        (lastClauseNum === 0 ? num <= 2 : num > lastClauseNum && num <= lastClauseNum + 5);

      if (isSequentialClause) {
        const code = `Khoản ${m[1]}`;
        const content = m[2].trim();
        currentClauseIdx = pushNode('CLAUSE', currentArticleIdx, code, '', content);
        lastClauseNum = num;
        lastPointOrder = null;
        continue;
      }
    }

    // Điểm đánh số thập phân dưới Khoản (VD: "1.1. ...", "1.2. ...")
    if (!inAppendix && !isMarkdownTableRow && currentClauseIdx !== null && (m = line.match(SUB_CLAUSE_POINT_RE))) {
      const subCode = m[1];
      const hasTrailingDot = m[2] === '.';
      const content = m[3].trim();
      const majorNum = Number(subCode.split('.')[0]);
      if (majorNum === lastClauseNum && content && (hasTrailingDot || !SUB_CLAUSE_UNIT_GUARD_RE.test(content))) {
        pushNode('POINT', currentClauseIdx, `Điểm ${subCode}`, '', content);
        continue;
      }
    }

    if (!inAppendix && !isMarkdownTableRow && currentArticleIdx !== null) {
      const pt = matchLetterPoint(line);
      if (pt) {
        const ptOrder = getVietnamesePointOrder(pt.letter);
        if (isSequentialVietnamesePoint(ptOrder, lastPointOrder)) {
          const code = `Điểm ${pt.letter}`;
          const parent = currentClauseIdx ?? currentArticleIdx;
          pushNode('POINT', parent, code, '', pt.content);
          lastPointOrder = ptOrder;
          continue;
        }
      }
    }

    if (lastNodeIdx !== null) {
      appendToLastNode(line);
      continue;
    }
    preambleLines.push(line);
  }

  flushClosingFooter();

  if (preambleLines.length > 0 && nodes.length > 0) {
    // Dịch chỉ số các nút cấu trúc lên +1 để chèn nút Phần mở đầu ở vị trí đầu tiên (index 0)
    for (const n of nodes) {
      n.index += 1;
      if (n.parentIndex !== null) n.parentIndex += 1;
      n.orderIndex += 1;
    }
    nodes.unshift({
      index: 0,
      parentIndex: null,
      level: 'PART',
      code: 'Phần mở đầu',
      heading: 'Căn cứ ban hành',
      content: splitPreambleBasisLines(preambleLines.join('\n')).join('\n'),
      orderIndex: 1
    });
    stats.total += 1;
    stats.parts += 1;
  } else if (preambleLines.length > 0 && nodes.length === 0) {
    // Lossless Guard: văn bản không chia Điều/Chương (thông báo, biểu mẫu, bảng biểu...) vẫn phải giữ nguyên 100% nội dung
    nodes.push({
      index: 0,
      parentIndex: null,
      level: 'PART',
      code: 'Nội dung văn bản',
      heading: '',
      content: splitPreambleBasisLines(preambleLines.join('\n')).join('\n'),
      orderIndex: 1
    });
    stats.total = 1;
    stats.parts = 1;
  }

  return { nodes, stats, metadata, commencement:extractCommencement(rawText,issueDate) };
}

/**
 * Validation Layer: đối chiếu tổng lượng ký tự chữ-số trước và sau khi tách cấu trúc
 * để phát hiện bất thường mất chữ hoặc cắt cụt nội dung pháp luật gốc.
 */
export function validateLegalParseIntegrity(
  rawText: string,
  result: LegalParseResult
): { ok: boolean; rawCharCount: number; parsedCharCount: number; coverageRatio: number } {
  const countAlnum = (s: string) => (String(s || '').match(/[\p{L}\p{N}]/gu) || []).length;
  const rawCharCount = countAlnum(rawText);
  const parsedCombined = result.nodes
    .map((n) => `${n.code || ''} ${n.heading || ''} ${n.content || ''}`)
    .join(' ');
  const parsedCharCount = countAlnum(parsedCombined);
  const coverageRatio = rawCharCount > 0 ? Math.min(1, Number((parsedCharCount / rawCharCount).toFixed(4))) : 1;
  return {
    ok: rawCharCount === 0 || coverageRatio >= 0.92,
    rawCharCount,
    parsedCharCount,
    coverageRatio
  };
}


/**
 * Chuyển đổi mảng phẳng ParsedProvisionNode[] từ parseVietnameseLegalText
 * sang cây LegalProvision[] giống hệt cấu trúc API /api/v1/documents/:id trả về cho /van-ban/[slug].
 */
export function parsedNodesToProvisionTree(nodes: ParsedProvisionNode[]): LegalProvision[] {
  const byIndex = new Map<number, LegalProvision>();
  const roots: LegalProvision[] = [];

  for (const n of nodes) {
    const item: LegalProvision = {
      id: `local-prov-${n.index}`,
      documentId: 'local-preview',
      parentId: n.parentIndex !== null ? `local-prov-${n.parentIndex}` : null,
      level: n.level,
      code: n.code,
      heading: n.heading,
      content: n.content,
      orderIndex: n.orderIndex,
      effectiveFrom: '',
      validityStatus: 'CON_HIEU_LUC',
      isDemo: false,
      children: []
    };
    byIndex.set(n.index, item);
  }

  for (const n of nodes) {
    const item = byIndex.get(n.index);
    if (!item) continue;
    if (n.parentIndex !== null && byIndex.has(n.parentIndex)) {
      const parent = byIndex.get(n.parentIndex)!;
      parent.children = parent.children || [];
      parent.children.push(item);
    } else {
      roots.push(item);
    }
  }

  return roots;
}

export interface ExtractedRawHeaderMeta {
  issuingBody?: string;
  docNumber?: string;
  dateLineRaw?: string;
  docTypeLabel?: string;
  title?: string;
  bodyText: string;
}

const RAW_QUOC_HIEU_RE = /^CỘNG\s+H[ÒO]A\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM$/i;
const RAW_TIEU_NGU_RE = /^Độc\s+lập\s*[-–—]\s*Tự\s+do\s*[-–—]\s*Hạnh\s+phúc$/i;
const RAW_SEP_RE = /^[-–—_*~•·─═\s]{3,}$/;
const RAW_DOC_TYPE_RE =
  /^(HIẾN PHÁP|BỘ LUẬT|LUẬT|PHÁP LỆNH|NGHỊ ĐỊNH|NGHỊ QUYẾT|QUYẾT ĐỊNH|THÔNG TƯ LIÊN TỊCH|THÔNG TƯ|CHỈ THỊ|HỢP ĐỒNG|THỎA THUẬN|PHỤ LỤC HỢP ĐỒNG|PHỤ LỤC|BIÊN BẢN|BÁO CÁO|TỜ TRÌNH|THÔNG BÁO|CÔNG VĂN|ĐƠN\s+[^\n]{2,60}|GIẤY\s+[^\n]{2,60}|BẢN\s+[^\n]{2,60}|NỘI QUY|QUY CHẾ|QUY ĐỊNH|CAM KẾT|ĐIỀU LỆ|KẾ HOẠCH|HƯỚNG DẪN)$/i;

// Chức danh người/cơ quan ban hành viết IN HOA nằm giữa trích yếu và phần "Căn cứ..." (VD: "CỤC TRƯỞNG CỤC HẢI QUAN", "BỘ TRƯỞNG BỘ TÀI CHÍNH")
const ISSUING_AUTHORITY_HEAD_RE =
  /^(?:CỤC\s+TRƯỞNG|TỔNG\s+CỤC\s+TRƯỞNG|BỘ\s+TRƯỞNG|THỦ\s+TƯỚNG(?:\s+CHÍNH\s+PHỦ)?|CHỦ\s+TỊCH(?:\s+ỦY\s+BAN\s+NHÂN\s+DÂN|\s+UBND|\s+NƯỚC|\s+QUỐC\s+HỘI)?|GIÁM\s+ĐỐC(?:\s+SỞ)?|TỔNG\s+GIÁM\s+ĐỐC|THỐNG\s+ĐỐC(?:\s+NGÂN\s+HÀNG)?|CHÁNH\s+ÁN|VIỆN\s+TRƯỞNG|TỔNG\s+KIỂM\s+TOÁN|ỦY\s+BAN\s+NHÂN\s+DÂN|HỘI\s+ĐỒNG\s+NHÂN\s+DÂN|CHÍNH\s+PHỦ|QUỐC\s+HỘI)(?:\s+[A-ZĐÀ-Ỹ0-9,&\-/().]+)*$/;

// Câu mở đầu giới thiệu văn bản gốc trong Văn bản hợp nhất (VD: "Nghị quyết số 198/2025/QH15 ngày ... của Quốc hội...")
const VBHN_BASE_DOC_INTRO_RE =
  /^(?:Nghị\s+quyết|Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư(?:\s+liên\s+tịch)?|Pháp\s+lệnh|Quyết\s+định)(?:\s+[^\n]{1,120}?)?\s+(?:số\s*:?\s*)?\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+/i;

function isStrictHeaderDateLine(line: string): boolean {
  const t = line.trim();
  if (!t || t.length > 68) return false;
  if (t === t.toUpperCase() && /[A-ZÀ-Ỹ]/.test(t)) return false;
  if (/^(?:Hôm\s+nay|Vào\s+lúc|Tại\s+|Kể\s+từ|Tính\s+từ|Căn\s+cứ|Theo\s+|Sau\s+khi|Xét\s+)/i.test(t)) {
    return false;
  }
  return /^(?:[^,.;:]{1,36},\s*)?ngày\s+(?:\.{2,8}|…+|\d{1,2})\s+tháng\s+(?:\.{2,8}|…+|\d{1,2})\s+năm\s+(?:\.{2,8}|…+|\d{4})\.?$/i.test(
    t
  );
}

/**
 * Tách phần Quốc hiệu – Tiêu ngữ – Số hiệu – Tên loại – Trích yếu ở đầu văn bản thô (Soạn thảo AI / Chuẩn hóa thể thức)
 * để truyền thẳng vào LegalStandardWordPaper (trình đọc chuẩn /van-ban/[slug]).
 */
export function extractHeaderMetaFromRawText(rawText: string): ExtractedRawHeaderMeta {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');

  const cleanMd = (s: string) =>
    s
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1')
      .trim();

  let issuingBody: string | undefined;
  let docNumber: string | undefined;
  let dateLineRaw: string | undefined;
  let docTypeLabel: string | undefined;
  let titleLines: string[] = [];
  let bodyStartIdx = 0;

  // Quét tối đa 16 dòng đầu tiên để lấy header NĐ 30 (dừng ngay khi gặp Căn cứ / Chương / Điều / Kính gửi / Hôm nay)
  const limit = Math.min(lines.length, 18);
  let sawQuocHieu = false;
  let sawDocType = false;

  for (let i = 0; i < limit; i++) {
    const raw = lines[i].trim();
    if (!raw || RAW_SEP_RE.test(raw)) {
      if (sawQuocHieu || sawDocType) bodyStartIdx = i + 1;
      continue;
    }
    const plain = cleanMd(raw);
    if (!plain || RAW_SEP_RE.test(plain)) {
      if (sawQuocHieu || sawDocType) bodyStartIdx = i + 1;
      continue;
    }
    if (/^\[?\s*BẢN\s+THẢO\s*\/\s*DRAFT\s*\]?$/i.test(plain)) {
      bodyStartIdx = i + 1;
      continue;
    }
    // Điểm dừng: đã vào thân văn bản
    if (
      /^(?:Căn\s+cứ\b|Theo\s+đề\s+nghị|Xét\s+đề\s+nghị|Kính\s+gửi\s*:|Hôm\s+nay\b|Chương\s+|Phần\s+|Điều\s+\d+|BÊN\s+[AB]\b|BÊN\s+MUA|BÊN\s+BÁN|1\.\s)/i.test(
        plain
      )
    ) {
      break;
    }
    if (RAW_QUOC_HIEU_RE.test(plain)) {
      sawQuocHieu = true;
      bodyStartIdx = i + 1;
      continue;
    }
    if (RAW_TIEU_NGU_RE.test(plain)) {
      sawQuocHieu = true;
      bodyStartIdx = i + 1;
      continue;
    }
    if (!docNumber && /^(?:Số|Số hiệu|Luật số)\s*[:.]/i.test(plain) && plain.length <= 80) {
      docNumber = plain.replace(/^(?:Số|Số hiệu|Luật số)\s*[:.]\s*/i, '').trim();
      bodyStartIdx = i + 1;
      continue;
    }
    if (!dateLineRaw && isStrictHeaderDateLine(plain)) {
      dateLineRaw = plain;
      bodyStartIdx = i + 1;
      continue;
    }
    if (!sawQuocHieu && !issuingBody && plain === plain.toUpperCase() && plain.length >= 4 && plain.length <= 90 && !RAW_DOC_TYPE_RE.test(plain)) {
      issuingBody = plain;
      bodyStartIdx = i + 1;
      continue;
    }
    if (!sawDocType && RAW_DOC_TYPE_RE.test(plain)) {
      docTypeLabel = plain;
      sawDocType = true;
      bodyStartIdx = i + 1;
      continue;
    }
    if (sawDocType && titleLines.length < 3 && plain.length <= 160) {
      if (ISSUING_AUTHORITY_HEAD_RE.test(plain) || VBHN_BASE_DOC_INTRO_RE.test(plain)) {
        break;
      }
      titleLines.push(plain);
      bodyStartIdx = i + 1;
      continue;
    }
    // Nếu gặp dòng văn xuôi dài trước khi có tiêu đề -> vào thân luôn
    break;
  }

  return {
    issuingBody,
    docNumber,
    dateLineRaw,
    docTypeLabel,
    title: titleLines.length > 0 ? titleLines.join(' ') : undefined,
    bodyText: lines.slice(bodyStartIdx).join('\n').trim() || rawText
  };
}


export interface DraftSignatureColumn {
  title: string;
  subtitle?: string;
  signerName?: string;
}

export interface ExtractedDraftSignatureResult {
  bodyWithoutSignature: string;
  signatureColumns: DraftSignatureColumn[];
}

const CIVIL_SIG_HEADER_RE =
  /(?:ĐẠI\s+DIỆN\s+BÊN\s+[AB]|BÊN\s+[AB]|BÊN\s+MUA|BÊN\s+BÁN|BÊN\s+CHO\s+THUÊ|BÊN\s+THUÊ|BÊN\s+ỦY\s+QUYỀN|BÊN\s+ĐƯỢC\s+ỦY\s+QUYỀN|NGƯỜI\s+LẬP\s+DI\s+CHÚC|NGƯỜI\s+LÀM\s+CHỨNG|NGƯỜI\s+LÀM\s+ĐƠN|NGƯỜI\s+ĐỀ\s+NGHỊ|NGƯỜI\s+KHIẾU\s+NẠI|NGƯỜI\s+VIẾT\s+BÁO\s+CÁO|NGƯỜI\s+LẬP\s+BIÊN\s+BẢN|CHỦ\s+TỌA|THƯ\s+KÝ|ĐẠI\s+DIỆN\s+CÔNG\s+TY|ĐẠI\s+DIỆN\s+TỔ\s+CHỨC|NGƯỜI\s+SỬ\s+DỤNG\s+LAO\s+ĐỘNG|NGƯỜI\s+LAO\s+ĐỘNG)/i;

const INLINE_TWO_COL_SIG_RE =
  /((?:ĐẠI\s+DIỆN\s+BÊN\s+A|BÊN\s+A(?:\s*\([^)]*\))?|BÊN\s+MUA(?:\s*\([^)]*\))?|BÊN\s+CHO\s+THUÊ(?:\s*\([^)]*\))?|BÊN\s+ỦY\s+QUYỀN(?:\s*\([^)]*\))?|NGƯỜI\s+LẬP\s+DI\s+CHÚC|NGƯỜI\s+SỬ\s+DỤNG\s+LAO\s+ĐỘNG|CHỦ\s+TỌA)\s*\|\s*(?:ĐẠI\s+DIỆN\s+BÊN\s+B|BÊN\s+B(?:\s*\([^)]*\))?|BÊN\s+BÁN(?:\s*\([^)]*\))?|BÊN\s+THUÊ(?:\s*\([^)]*\))?|BÊN\s+ĐƯỢC\s+ỦY\s+QUYỀN(?:\s*\([^)]*\))?|NGƯỜI\s+LÀM\s+CHỨNG|NGƯỜI\s+LAO\s+ĐỘNG|THƯ\s+KÝ)[\s\S]*)$/i;

/**
 * Tách khối chữ ký dân sự / hợp đồng / di chúc (1 cột hoặc 2 cột cách nhau bằng "|") ở cuối bản thảo AI
 * trước khi đưa vào parseVietnameseLegalText để không bị dính vào khoản cuối cùng (VD: "12.3. Các ĐẠI DIỆN BÊN A | ĐẠI DIỆN BÊN B...").
 */
export function extractDraftSignatureFooter(bodyText: string): ExtractedDraftSignatureResult {
  const raw = String(bodyText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = raw.split('\n');
  const cleanMd = (s: string) =>
    s
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '$1')
      .trim();

  // Quét từ 14 dòng cuối lên để tìm điểm bắt đầu khối chữ ký
  const scanStart = Math.max(0, lines.length - 14);
  let sigStartLine = -1;
  let inlinePrefix = '';

  for (let i = scanStart; i < lines.length; i++) {
    const plain = cleanMd(lines[i]);
    if (!plain) continue;

    // Trường hợp 1: dòng 2 cột có "|" (kể cả khi bị dính sau text cùng dòng)
    if (plain.includes('|') && CIVIL_SIG_HEADER_RE.test(plain)) {
      const m = plain.match(INLINE_TWO_COL_SIG_RE);
      if (m && typeof m.index === 'number') {
        sigStartLine = i;
        inlinePrefix = plain.slice(0, m.index).trim();
        break;
      }
      const parts = plain.split('|').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2 && parts.every((p) => p.length <= 70)) {
        sigStartLine = i;
        break;
      }
    }

    // Trường hợp 2: dòng tiêu đề chữ ký đơn ở cuối (VD: NGƯỜI LẬP DI CHÚC, NGƯỜI LÀM ĐƠN)
    if (
      i >= lines.length - 7 &&
      plain.length <= 55 &&
      plain === plain.toUpperCase() &&
      /^(?:NGƯỜI\s+LẬP\s+DI\s+CHÚC|NGƯỜI\s+LÀM\s+ĐƠN|NGƯỜI\s+VIẾT\s+BÁO\s+CÁO|NGƯỜI\s+ĐỀ\s+NGHỊ|NGƯỜI\s+KHIẾU\s+NẠI|NGƯỜI\s+ĐẠI\s+DIỆN|GIÁM\s+ĐỐC|TỔNG\s+GIÁM\s+ĐỐC|THỦ\s+TRƯỞNG\s+ĐƠN\s+VỊ)$/i.test(
        plain
      )
    ) {
      sigStartLine = i;
      break;
    }
  }

  if (sigStartLine < 0) {
    return { bodyWithoutSignature: raw, signatureColumns: [] };
  }

  // Giữ nguyên phần thân trước khối chữ ký (Lossless Guard: không drop đoạn ngắn)
  const keptLines = lines.slice(0, sigStartLine);
  if (inlinePrefix) {
    keptLines.push(inlinePrefix);
  }

  // Gom các dòng thuộc khối chữ ký
  const tailLines: string[] = [];
  if (inlinePrefix) {
    const plainFirst = cleanMd(lines[sigStartLine]);
    tailLines.push(plainFirst.slice(inlinePrefix.length).trim());
  } else {
    tailLines.push(cleanMd(lines[sigStartLine]));
  }
  for (let j = sigStartLine + 1; j < lines.length; j++) {
    const p = cleanMd(lines[j]);
    if (!p || /^[-–—_*─═\s]{3,}$/.test(p) || /^\|[\s-:|]+\|$/.test(p)) continue;
    tailLines.push(p);
  }

  // Tách thành cột nếu có "|"
  const firstLine = tailLines[0] || '';
  if (firstLine.includes('|')) {
    // Nếu cả 3 phần (tiêu đề, chú thích ký, tên) bị dồn lên 1 dòng duy nhất -> tách thông minh theo dấu "(" và "["
    let normalizedRows = tailLines;
    if (tailLines.length === 1) {
      const one = firstLine;
      const parenIdx = one.indexOf('(');
      if (parenIdx > 0) {
        const titleRow = one.slice(0, parenIdx).trim();
        const afterTitle = one.slice(parenIdx).trim();
        const bracketIdx = afterTitle.indexOf('[');
        if (bracketIdx > 0) {
          normalizedRows = [
            titleRow,
            afterTitle.slice(0, bracketIdx).trim(),
            afterTitle.slice(bracketIdx).trim()
          ];
        } else {
          normalizedRows = [titleRow, afterTitle];
        }
      }
    }

    const splitRow = (row: string) =>
      row
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());

    const titleCells = splitRow(normalizedRows[0] || '').filter(Boolean);
    const colCount = Math.max(2, titleCells.length);
    const cols: DraftSignatureColumn[] = Array.from({ length: colCount }, (_, idx) => ({
      title: (titleCells[idx] || '').toUpperCase()
    }));

    for (let r = 1; r < normalizedRows.length; r++) {
      const cells = splitRow(normalizedRows[r]);
      for (let c = 0; c < colCount; c++) {
        const val = (cells[c] || '').trim();
        if (!val) continue;
        if (!cols[c].subtitle && /^\(\s*(?:Ký|Ghi rõ|Đóng dấu|Điểm chỉ)/i.test(val)) {
          cols[c].subtitle = val;
        } else if (!cols[c].signerName) {
          cols[c].signerName = val;
        } else {
          cols[c].signerName = `${cols[c].signerName} ${val}`.trim();
        }
      }
    }

    return {
      bodyWithoutSignature: keptLines.join('\n').trim(),
      signatureColumns: cols.filter((c) => c.title || c.subtitle || c.signerName)
    };
  }

  // Chữ ký đơn 1 cột
  const single: DraftSignatureColumn = { title: firstLine.toUpperCase() };
  for (let r = 1; r < tailLines.length; r++) {
    const val = tailLines[r];
    if (!single.subtitle && /^\(\s*(?:Ký|Ghi rõ|Đóng dấu|Điểm chỉ)/i.test(val)) {
      single.subtitle = val;
    } else if (!single.signerName) {
      single.signerName = val;
    }
  }
  return {
    bodyWithoutSignature: keptLines.join('\n').trim(),
    signatureColumns: [single]
  };
}

// ============================================================================
// vN03.4 PR6: Biểu mẫu / Phụ lục, Dot-Leader, Tiêu đề chuẩn NĐ 30 & TOC sạch
// ============================================================================

export interface AppendixFormDirectoryResult {
  introLines: string[];
  headers: [string, string];
  rows: Array<[string, string]>;
  outroLines: string[];
}

export function parseAppendixFormDirectory(text: string): AppendixFormDirectoryResult | null {
  const normalized = String(text || '')
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!normalized || normalized.length < 24) return null;

  const entryRe =
    /(?:^|[\s;,.])\s*(Mẫu(?:\s+(?:số|biểu\s+mẫu))?\s+(?:[0-9]+[a-zA-ZđĐ0-9\-/.]*|[IVXLCDM]+(?:-[a-zA-Z0-9]+)?))(?:\s*[:.\-–—]\s*|\s+)/g;

  const matches: Array<{ code: string; start: number; nameStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(normalized)) !== null) {
    const full = m[0];
    const token = m[1];
    const tokenOffset = full.indexOf(token);
    const start = m.index + (tokenOffset >= 0 ? tokenOffset : 0);
    const nameStart = m.index + full.length;
    matches.push({
      code: token.replace(/\s+/g, ' ').trim(),
      start,
      nameStart
    });
  }

  if (matches.length < 2) return null;

  const introRaw = normalized.slice(0, matches[0].start).trim();
  // Chặn câu văn dẫn chiếu giữa câu kiểu "theo Mẫu 1a và Mẫu 1b của Thông tư này."
  const isProseCrossRefBefore =
    matches.length === 2 &&
    /(?:theo|tại|trong|từ|xem)\s*$/i.test(introRaw);

  const rows: Array<[string, string]> = [];
  let outroLines: string[] = [];

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const end = i + 1 < matches.length ? matches[i + 1].start : normalized.length;
    // A numbered caption before the next form belongs to that form, not to this row.
    // Keep the original list in source order instead of guessing column associations.
    if (/(?:^|\n)\s*\d{1,3}\.\s+\p{Lu}/u.test(normalized.slice(cur.nameStart, end))) return null;
    let name = normalized.slice(cur.nameStart, end).replace(/[;,.\s]+$/g, '').replace(/\s+/g, ' ').trim();

    if (i === matches.length - 1) {
      const noteSplit = name.match(/\s+((?:Ghi\s+chú|Hướng\s+dẫn|CỘNG\s+HÒA)\s*:?[\s\S]*)$/i);
      if (noteSplit && typeof noteSplit.index === 'number') {
        outroLines = noteSplit[1]
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        name = name.slice(0, noteSplit.index).replace(/[;,.\s]+$/g, '').trim();
      }
    }

    if (
      !name ||
      name.length < 6 ||
      name.length > 260 ||
      /^(?:và|hoặc|của|tại|nêu\s+trên|được|này|kèm\s+theo\s+Thông\s+tư\s+này)$/i.test(name) ||
      /^(?:và|hoặc|của|tại|nêu\s+trên)\s+/i.test(name) ||
      DOT_LEADER_RUN_RE.test(name)
    ) {
      return null;
    }

    rows.push([cur.code, name]);
  }

  if (rows.length < 2 || isProseCrossRefBefore) return null;

  const introLines = introRaw
    ? introRaw
        .split('\n')
        .map((l) => l.replace(/[:;\s]+$/, (p) => (p.includes(':') ? ':' : '')).trim())
        .filter(Boolean)
    : [];

  return {
    introLines,
    headers: ['Ký hiệu mẫu', 'Tên biểu mẫu'],
    rows,
    outroLines
  };
}

/**
 * Chuẩn hóa dòng điền chấm (.......) trong Biểu mẫu / Phụ lục:
 * - Kéo cụm chấm mồ côi rớt dòng ngay sau dấu ":" lên cùng dòng nhãn.
 * - Tự tách đoạn mới khi sau cụm chấm + chú thích (1), (2), (3) là một câu/mục mới.
 */
export function normalizeDotLeaderText(text: string): string {
  const rawLines = String(text || '')
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim());

  const rejoined: string[] = [];
  for (const line of rawLines) {
    if (!line) {
      rejoined.push('');
      continue;
    }
    const prevIdx = rejoined.length - 1;
    const prev = prevIdx >= 0 ? rejoined[prevIdx] : '';
    const isOrphanDots = /^(?:\.{3,}|…{2,})/.test(line);
    if (isOrphanDots && prev && !/[.!?]$/.test(prev) && (/:$/.test(prev) || prev.length <= 100)) {
      rejoined[prevIdx] = `${prev} ${line}`.replace(/\s+/g, ' ').trim();
      continue;
    }
    rejoined.push(line);
  }

  const SPLIT_AFTER_DOT_FOOTNOTE_RE =
    /((?:\.{4,}|…{2,})\s*(?:\(\d{1,2}\))?[.;]?)\s+(?=(?:\p{Lu}\p{Ll}|-\s+\S|[a-zđ]\)\s|\d+[.)]\s|Ghi\s+chú\s*:|Hướng\s+dẫn\s*:|Nơi\s+nhận\s*:|Kính\s+gửi\s*:))/gu;

  return rejoined
    .map((line) => (line ? line.replace(SPLIT_AFTER_DOT_FOOTNOTE_RE, '$1\n') : ''))
    .join('\n');
}

export interface DotLeaderSegment {
  kind: 'text' | 'dots';
  text: string;
  widthClass?: 'short' | 'medium' | 'long';
}

export function parseDotLeaderLine(line: string): DotLeaderSegment[] | null {
  const src = String(line || '');
  if (!DOT_LEADER_RUN_RE.test(src)) return null;

  const re = /(\.{4,}|…{2,})/g;
  const segments: DotLeaderSegment[] = [];
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) {
    if (m.index > cursor) {
      segments.push({ kind: 'text', text: src.slice(cursor, m.index) });
    }
    const dotText = m[1];
    const widthClass: 'short' | 'medium' | 'long' =
      dotText.length < 8 ? 'short' : dotText.length <= 18 ? 'medium' : 'long';
    segments.push({ kind: 'dots', text: dotText, widthClass });
    cursor = m.index + dotText.length;
  }
  if (cursor < src.length) {
    segments.push({ kind: 'text', text: src.slice(cursor) });
  }
  return segments.length > 0 ? segments : null;
}

export type AppendixFormLayoutBlock =
  | { type: 'form-header-2col'; leftLines: string[]; rightLines: string[]; dateLine?: string }
  | { type: 'form-footer-2col'; leftLines: string[]; rightLines: string[] }
  | { type: 'form-notes'; title: string; notes: string[] }
  | { type: 'content'; lines: string[] };

const FORM_QUOC_HIEU_RE = /CỘNG\s+H[ÒO]A\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM/i;

function isStandaloneFormQuocHieuLine(rawLine: string): boolean {
  const line = String(rawLine || '').trim();
  if (!line || !FORM_QUOC_HIEU_RE.test(line)) return false;
  // Tuyệt đối KHÔNG bắt nhầm câu trích dẫn trong chú thích / phần Căn cứ (VD: “Căn cứ Hiến pháp nước Cộng hòa xã hội chủ nghĩa Việt Nam;)
  if (/^[“"«'\[]/.test(line)) return false;
  if (/[;.]$/.test(line)) return false;
  if (/(?:căn\s+cứ|hiến\s+pháp|nước\s+cộng\s+hòa|theo\s+nghị\s+quyết|sửa\s+đổi|bổ\s+sung|ban\s+hành)/iu.test(line)) {
    return false;
  }
  if (line.includes('|')) {
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.replace(/[*_#]+/g, '').trim());
    return cells.some((c) => /^CỘNG\s+H[ÒO]A\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM(?:\s+Độc\s+lập.*)?$/i.test(c));
  }
  const plain = line.replace(/[*_#]+/g, '').trim();
  return plain.length <= 95 && /^CỘNG\s+H[ÒO]A\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM(?:\s+Độc\s+lập.*)?$/i.test(plain);
}
const FORM_TIEU_NGU_RE = /Độc\s+lập\s*[-–—]\s*Tự\s+do\s*[-–—]\s*Hạnh\s+phúc/i;
const FORM_DATE_LINE_RE =
  /^(?:[^,.;:\n]{2,38},\s*)?ngày\s+(?:\.{2,8}|…+|\d{1,2})\s+tháng\s+(?:\.{2,8}|…+|\d{1,2})\s+năm\s+(?:\.{2,8}|…+|\d{4})\.?$/i;
const FORM_NOTE_START_RE = /^(Ghi\s+chú|Hướng\s+dẫn(?:\s+(?:ghi|khai|điền))?)\s*:\s*([\s\S]*)$/i;
const FORM_FOOTER_SIG_RE =
  /^(?:KT\.|TM\.|TL\.|TUQ\.|Q\.|THỦ\s+TRƯỞNG|GIÁM\s+ĐỐC|TỔNG\s+GIÁM\s+ĐỐC|CHỦ\s+TỊCH|NGƯỜI\s+ĐẠI\s+DIỆN|BỘ\s+TRƯỞNG|THỨ\s+TRƯỞNG|ĐẠI\s+DIỆN|\(\s*(?:Ký|Ghi\s+rõ|Đóng\s+dấu))/i;

function splitGluedNoteItems(raw: string): string[] {
  const joined = raw.replace(/\s+/g, ' ').trim();
  if (!joined) return [];
  const parts = joined.split(/(?=(?:\(\d{1,2}\)\s+))/g).map((s) => s.trim()).filter(Boolean);
  return parts.length > 0 ? parts : [joined];
}

const INLINE_GLUED_SIGNER_RE =
  /\s+(?=(?:(?:KT\.|TM\.|TL\.|TUQ\.|Q\.)\s*\p{Lu}{2,}|(?:BỘ\s+TRƯỞNG|THỨ\s+TRƯỞNG|CHỦ\s+TỊCH|PHÓ\s+CHỦ\s+TỊCH|THỦ\s+TƯỚNG|PHÓ\s+THỦ\s+TƯỚNG|CỤC\s+TRƯỞNG|TỔNG\s+CỤC\s+TRƯỞNG|TỔNG\s+GIÁM\s+ĐỐC|GIÁM\s+ĐỐC|CHÁNH\s+ÁN|VIỆN\s+TRƯỞNG|THỐNG\s+ĐỐC|TỔNG\s+THƯ\s+KÝ|XÁC\s+THỰC\s+VĂN\s+BẢN)(?:\s+[\p{Lu}0-9.,\-/&]+)*(?:\s*\((?:đã|Đã)\s+ký\))?(?:\s+\p{Lu}\p{Ll}+){0,6}\s*$|\((?:đã|Đã)\s+ký\)))/u;

/**
 * Tách sạch danh sách `Nơi nhận:` chuẩn NĐ 30 (vN06a):
 * - KHÔNG cắt nhầm tên cơ quan có dấu ` - ` ở giữa (VD: "- Báo và Đài Phát thanh - Truyền hình tỉnh;").
 * - Tách triệt để khối chữ ký bị dính sau `- Lưu: ...` hoặc sau dấu `;`/`.` (VD: "KT. BỘ TRƯỞNG ...", "TM. ỦY BAN NHÂN DÂN ...").
 */
export function splitRecipientItemsSafe(raw: string): { recipients: string[]; gluedSigner: string | null } {
  const cleanedRaw = String(raw || '')
    .normalize('NFC')
    .replace(/^Nơi\s+nhận\s*:\s*/i, '')
    .trim();
  if (!cleanedRaw) return { recipients: [], gluedSigner: null };

  let working = cleanedRaw;
  let gluedSigner: string | null = null;

  // 1) Tách khối chữ ký bị dính sau "- Lưu: ..." (cả chức danh IN HOA như KT./TM./CHỦ TỊCH lẫn họ tên Title Case)
  const luuSignerMatch = working.match(
    /^([\s\S]*?(?:^|;\s*|\s)[-–—•]?\s*Lưu\s*:[^.\n]{1,50}\.)\s+([\s\S]+)$/i
  );
  if (luuSignerMatch) {
    const candidateTail = luuSignerMatch[2].trim();
    const looksLikeSignerTail =
      /^(?:(?:KT\.|TM\.|TL\.|TUQ\.|Q\.)\s*\p{Lu}|(?:BỘ\s+TRƯỞNG|THỨ\s+TRƯỞNG|CHỦ\s+TỊCH|PHÓ\s+CHỦ\s+TỊCH|THỦ\s+TƯỚNG|PHÓ\s+THỦ\s+TƯỚNG|CỤC\s+TRƯỞNG|TỔNG\s+CỤC\s+TRƯỞNG|TỔNG\s+GIÁM\s+ĐỐC|GIÁM\s+ĐỐC|CHÁNH\s+ÁN|VIỆN\s+TRƯỞNG|THỐNG\s+ĐỐC|TỔNG\s+THƯ\s+KÝ|VĂN\s+PHÒNG\s+QUỐC\s+HỘI|XÁC\s+THỰC\s+VĂN\s+BẢN)\b|\((?:đã|Đã)\s+ký\)|\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+){1,4}$)/u.test(
        candidateTail
      );
    if (looksLikeSignerTail) {
      working = luuSignerMatch[1].trim();
      gluedSigner = candidateTail;
    }
  }

  // 2) Tách khối chữ ký IN HOA (VD: "KT. BỘ TRƯỞNG ...") bị dính trực tiếp sau mục Nơi nhận dù không có "Lưu:"
  if (!gluedSigner) {
    const sigIdxMatch = working.match(INLINE_GLUED_SIGNER_RE);
    if (sigIdxMatch && typeof sigIdxMatch.index === 'number' && sigIdxMatch.index > 0) {
      const before = working.slice(0, sigIdxMatch.index).trim();
      const after = working.slice(sigIdxMatch.index).trim();
      // Chỉ tách khi phần trước kết thúc bằng dấu phân cách (; hoặc .) hoặc là mục Nơi nhận hợp lệ
      if (before && (/[;.]/.test(before.slice(-2)) || /^[-–—•]/.test(before))) {
        working = before;
        gluedSigner = after;
      }
    }
  }

  // 3) Tách các mục Nơi nhận CHỈ tại đầu chuỗi hoặc ngay sau dấu `;` / `.` / `:` (tuyệt đối không cắt dấu ` - ` nằm giữa tên cơ quan)
  const parts = working
    .split(/(?:^|(?<=[;.:])\s+)(?=[-–—•]\s+)/)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    recipients: parts.length > 0 ? parts : [working],
    gluedSigner
  };
}

export function parseAppendixFormLayout(text: string): AppendixFormLayoutBlock[] {
  const preNormalized = normalizeDotLeaderText(text)
    // Tách "PHỤ LỤC I" bị dính liền trước Quốc hiệu trên cùng dòng
    .replace(
      /((?:PHỤ\s+LỤC|Phụ\s+lục)(?:\s+(?:số\s+)?[IVXLCDM\d]+[a-zA-Z0-9\-]*)?)\s+(?=CỘNG\s+H[ÒO]A\s+XÃ\s+HỘI\s+CHỦ\s+NGHĨA\s+VIỆT\s+NAM\b)/gi,
      '$1\n'
    )
    // Tách "Kính gửi:" bị dính liền sau tiêu đề biểu mẫu
    .replace(/([^\n])\s+(?=Kính\s+gửi\s*:)/gi, '$1\n');

  const rawLines = preNormalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Chống trùng lặp liên tiếp dòng tiêu đề "PHỤ LỤC I" / "PHỤ LỤC ..."
  const lines: string[] = [];
  for (const ln of rawLines) {
    const prev = lines.length > 0 ? lines[lines.length - 1] : '';
    if (
      prev &&
      /^(?:PHỤ\s+LỤC|Phụ\s+lục)\b/i.test(ln) &&
      prev.toLowerCase().replace(/\s+/g, ' ') === ln.toLowerCase().replace(/\s+/g, ' ')
    ) {
      continue;
    }
    lines.push(ln);
  }

  const blocks: AppendixFormLayoutBlock[] = [];
  let contentBuf: string[] = [];

  const flushContent = () => {
    if (contentBuf.length > 0) {
      blocks.push({ type: 'content', lines: contentBuf });
      contentBuf = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // 1) Khối Quốc hiệu – Tiêu ngữ + Cơ quan/Tổ chức đề nghị (2 cột)
    if (isStandaloneFormQuocHieuLine(line)) {
      if (line.includes('|')) {
        flushContent();
        const leftLines: string[] = [];
        const rightLines: string[] = [];
        let dateLine: string | undefined;
        while (i < lines.length && lines[i].includes('|') && i < lines.length) {
          const cells = lines[i].replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
          const lCell = cells[0] || '';
          const rCell = cells.slice(1).join(' | ').trim();
          if (lCell && !/^[-:\s]+$/.test(lCell)) leftLines.push(lCell);
          if (rCell && !/^[-:\s]+$/.test(rCell)) {
            if (FORM_DATE_LINE_RE.test(rCell)) dateLine = rCell;
            else rightLines.push(rCell);
          }
          if (
            rightLines.some((r) => FORM_TIEU_NGU_RE.test(r)) &&
            (dateLine || (i + 1 < lines.length && !lines[i + 1].includes('|')))
          ) {
            i += 1;
            break;
          }
          i += 1;
        }
        if (!dateLine && i < lines.length && FORM_DATE_LINE_RE.test(lines[i])) {
          dateLine = lines[i];
          i += 1;
        }
        blocks.push({ type: 'form-header-2col', leftLines, rightLines, dateLine });
        continue;
      }

      // Dạng xếp dọc (Cơ quan ở 1–3 dòng trước Quốc hiệu)
      const leftLines: string[] = [];
      let backCount = 0;
      while (contentBuf.length > 0 && backCount < 3) {
        const prev = contentBuf[contentBuf.length - 1];
        if (
          prev.length <= 75 &&
          !/[.;!?]$/.test(prev) &&
          !/^(?:Mẫu|Phụ\s+lục|PHỤ\s+LỤC|Ghi\s+chú|Nơi\s+nhận|Kính\s+gửi|\(\s*(?:Ban\s+hành|Kèm\s+theo))/i.test(prev)
        ) {
          leftLines.unshift(contentBuf.pop()!);
          backCount += 1;
        } else {
          break;
        }
      }
      flushContent();
      const rightLines: string[] = [line];
      let dateLine: string | undefined;
      i += 1;
      while (i < lines.length && rightLines.length < 3) {
        const nxt = lines[i];
        if (FORM_TIEU_NGU_RE.test(nxt)) {
          rightLines.push(nxt);
          i += 1;
          continue;
        }
        if (/^[-–—_*─═\s]{3,}$/.test(nxt)) {
          i += 1;
          continue;
        }
        if (/^Số\s*[:.]/i.test(nxt) && nxt.length <= 60) {
          leftLines.push(nxt);
          i += 1;
          continue;
        }
        if (FORM_DATE_LINE_RE.test(nxt)) {
          dateLine = nxt;
          i += 1;
          break;
        }
        break;
      }
      blocks.push({ type: 'form-header-2col', leftLines, rightLines, dateLine });
      continue;
    }

    // 2) Khối Ghi chú / Hướng dẫn: (1)... (2)... (3)...
    const noteMatch = line.match(FORM_NOTE_START_RE);
    if (noteMatch) {
      flushContent();
      const title = `${noteMatch[1]}:`;
      const rawParts: string[] = [];
      if (noteMatch[2]?.trim()) rawParts.push(noteMatch[2].trim());
      i += 1;
      while (i < lines.length) {
        const nxt = lines[i];
        if (
          /^(?:Mẫu\s+|Phụ\s+lục\s+|Nơi\s+nhận\s*:)/i.test(nxt) ||
          isStandaloneFormQuocHieuLine(nxt)
        ) {
          break;
        }
        rawParts.push(nxt);
        i += 1;
      }
      blocks.push({
        type: 'form-notes',
        title,
        notes: splitGluedNoteItems(rawParts.join('\n'))
      });
      continue;
    }

    // 3) Khối Nơi nhận: + Chữ ký 2 cột
    if (/^Nơi\s+nhận\s*:/i.test(line)) {
      flushContent();
      const leftLines: string[] = [];
      const rightLines: string[] = [];
      if (line.includes('|')) {
        while (i < lines.length && lines[i].includes('|')) {
          if (FORM_NOTE_START_RE.test(lines[i])) break;
          const cells = lines[i].replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
          if (cells[0] && !/^[-:\s]+$/.test(cells[0])) leftLines.push(cells[0]);
          const rCell = cells.slice(1).join(' ').trim();
          if (rCell && !/^[-:\s]+$/.test(rCell)) rightLines.push(rCell);
          i += 1;
        }
      } else {
        const firstSplit = splitRecipientItemsSafe(line);
        leftLines.push('Nơi nhận:');
        if (firstSplit.recipients.length > 0) leftLines.push(...firstSplit.recipients);
        let inSig = false;
        if (firstSplit.gluedSigner) {
          rightLines.push(firstSplit.gluedSigner);
          inSig = true;
        }
        i += 1;
        while (i < lines.length) {
          const nxt = lines[i];
          if (FORM_NOTE_START_RE.test(nxt) || /^(?:Mẫu\s+|Phụ\s+lục\s+)/i.test(nxt) || isStandaloneFormQuocHieuLine(nxt)) {
            break;
          }
          if (!inSig && FORM_FOOTER_SIG_RE.test(nxt)) {
            inSig = true;
          }
          if (inSig) {
            rightLines.push(nxt);
          } else {
            const subSplit = splitRecipientItemsSafe(nxt);
            leftLines.push(...subSplit.recipients);
            if (subSplit.gluedSigner) {
              rightLines.push(subSplit.gluedSigner);
              inSig = true;
            }
          }
          i += 1;
        }
      }
      blocks.push({ type: 'form-footer-2col', leftLines, rightLines });
      continue;
    }

    contentBuf.push(line);
    i += 1;
  }

  flushContent();
  return blocks;
}

const INVALID_LOCATION_PREFIX_RE =
  /^(?:Hôm\s+nay|Vào\s+lúc|Tại|Kể\s+từ|Tính\s+từ|Căn\s+cứ|Theo|Xét|Sau\s+khi|Thời\s+gian|Ngày|Tháng|Năm|Số)/i;

const LOCAL_AGENCY_OR_CODE_RE =
  /\/(?:QĐ|QD|NQ|CT|TB|CV|HD|KH|CTr)-?(?:UBND|HĐND|HDND|S[A-ZĐ]+)\b/i;

const LOCAL_ISSUING_BODY_RE =
  /\b(?:ỦY\s+BAN\s+NHÂN\s+DÂN|UBND|HỘI\s+ĐỒNG\s+NHÂN\s+DÂN|HĐND|SỞ\s+[\p{L}\s,&\-]{2,}|CHI\s+CỤC\s+|BAN\s+QUẢN\s+LÝ\s+|TỈNH\s+|HUYỆN\s+|THỊ\s+XÃ\s+|QUẬN\s+|PHƯỜNG\s+|XÃ\s+)\b/iu;

const CENTRAL_AGENCY_OR_CODE_RE =
  /\/(?:QH\d+|UBTVQH\d*|NĐ-CP|ND-CP|TT-|TTLT-|VBHN-|PL-|QĐ-TTg|QD-TTg|NQ-CP|NQ-QH|CT-TTg)/i;

const CENTRAL_ISSUING_BODY_RE =
  /^(?:QUỐC\s+HỘI|ỦY\s+BAN\s+THƯỜNG\s+VỤ\s+QUỐC\s+HỘI|CHỦ\s+TỊCH\s+NƯỚC|CHÍNH\s+PHỦ|THỦ\s+TƯỚNG\s+CHÍNH\s+PHỦ|BỘ\s+|NGÂN\s+HÀNG\s+NHÀ\s+NƯỚC|TÒA\s+ÁN\s+NHÂN\s+DÂN\s+TỐI\s+CAO|VIỆN\s+KIỂM\s+SÁT\s+NHÂN\s+DÂN\s+TỐI\s+CAO|KIỂM\s+TOÁN\s+NHÀ\s+NƯỚC|VĂN\s+PHÒNG\s+CHÍNH\s+PHỦ|VĂN\s+PHÒNG\s+QUỐC\s+HỘI)/i;

function toVietnameseTitleCase(raw: string): string {
  return raw
    .trim()
    .toLocaleLowerCase('vi-VN')
    .split(/\s+/)
    .map((w) => (w ? w[0].toLocaleUpperCase('vi-VN') + w.slice(1) : ''))
    .join(' ');
}

function formatFormalDateOnly(iso?: string): string {
  if (!iso) return '';
  const m = String(iso).trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!m) return '';
  return `ngày ${m[3].padStart(2, '0')} tháng ${m[2].padStart(2, '0')} năm ${m[1]}`;
}

export function extractOfficialTitleFromPreamble(rawPreamble?: string, _docNumber?: string): string | null {
  const text = String(rawPreamble || '')
    .normalize('NFC')
    .replace(/[\u00D0\u0189]|D\u0335/g, 'Đ')
    .replace(/\u00F0|d\u0335/g, 'đ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
  if (!text) return null;

  const lines = consolidatedHeader(text).split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines[0] === 'VĂN BẢN HỢP NHẤT' || /\/VBHN-/i.test(String(_docNumber || ''))) {
    const start = lines.findIndex((l) =>
      /^(?:THÔNG\s+TƯ(?:\s+LIÊN\s+TỊCH)?|NGHỊ\s+ĐỊNH|QUYẾT\s+ĐỊNH|BỘ\s+LUẬT|LUẬT|NGHỊ\s+QUYẾT|PHÁP\s+LỆNH)(?:\s+[\p{Lu}\d][^\n]{0,80})?$/u.test(l)
    );
    if (start >= 0) {
      const stop = lines.findIndex((l, idx) => idx > start && (VBHN_BASE_DOC_INTRO_RE.test(l) || /^(?:Căn\s+cứ|Chương\s+|Điều\s+\d)/i.test(l)));
      const sliceEnd = stop > start ? Math.min(stop, start + 5) : Math.min(lines.length, start + 3);
      const cand = lines
        .slice(start, sliceEnd)
        .join(' ')
        .replace(
          /\s+(?:Nghị\s+quyết|Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư(?:\s+liên\s+tịch)?|Pháp\s+lệnh|Quyết\s+định)(?:\s+[^\n]{1,120}?)?\s+(?:số\s*:?\s*)?\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+[\s\S]*$/i,
          ''
        )
        .replace(/\s+/gu, ' ')
        .trim();
      if (cand.length >= 6) return cand;
    }
  }
  let sawDocType = false;
  const titleLines: string[] = [];

  for (let i = 0; i < Math.min(lines.length, 18); i++) {
    const ln = lines[i].replace(/^[*_#\s]+|[*_\s]+$/g, '').trim();
    if (!ln || RAW_SEP_RE.test(ln)) continue;
    if (/^(?:Căn\s+cứ(?=\s|$)|Xét\s+đề\s+nghị(?=\s|$)|Theo\s+đề\s+nghị(?=\s|$)|Thực\s+hiện(?=\s|$)|QUYẾT\s+ĐỊNH:|NGHỊ\s+QUYẾT:|Điều\s+\d+|Chương\s+)/i.test(ln)) {
      break;
    }
    if (RAW_QUOC_HIEU_RE.test(ln) || RAW_TIEU_NGU_RE.test(ln) || FORM_DATE_LINE_RE.test(ln)) {
      continue;
    }
    if (/^(?:Luật|Nghị\s+định|Thông\s+tư|Quyết\s+định|Nghị\s+quyết|Văn\s+bản\s+hợp\s+nhất)?\s*Số\s*[:.]/i.test(ln)) {
      continue;
    }
    if (!sawDocType && /^(?:HIẾN\s+PHÁP|BỘ\s+LUẬT|LUẬT|PHÁP\s+LỆNH|NGHỊ\s+ĐỊNH|NGHỊ\s+QUYẾT|QUYẾT\s+ĐỊNH|THÔNG\s+TƯ\s+LIÊN\s+TỊCH|THÔNG\s+TƯ|CHỈ\s+THỊ|VĂN\s+BẢN\s+HỢP\s+NHẤT)$/i.test(ln)) {
      sawDocType = true;
      continue;
    }
    if (sawDocType && titleLines.length < 3 && ln.length <= 220) {
      if (titleLines.length > 0 && /^\(\s*(?:Ban\s+hành|Kèm\s+theo)/i.test(ln)) break;
      // vN06a: dừng trước chức danh cơ quan ban hành IN HOA (2058/QĐ-CHQ: "CỤC TRƯỞNG CỤC HẢI QUAN") hoặc câu mở đầu VBHN ("Nghị quyết 198/2025/QH15...")
      if (ISSUING_AUTHORITY_HEAD_RE.test(ln) || VBHN_BASE_DOC_INTRO_RE.test(ln)) break;
      titleLines.push(ln);
    }
  }

  const joined = titleLines.join(' ').replace(/\s+/g, ' ').trim();
  return joined.length >= 8 ? joined : null;
}

export function cleanLegalSubtitle(rawTitle: string, docTypeLabel: string, docNumber?: string): string {
  let s = String(rawTitle || '')
    .normalize('NFC')
    .replace(/[\u00D0\u0189]|D\u0335/g, 'Đ')
    .replace(/\u00F0|d\u0335/g, 'đ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return '';

  // Gỡ tiền tố rác cào tự động "Luật số: 40/2026/QH16 — Hà Nội, ngày ..."
  s = s.replace(
    /^(?:Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư(?:\s+liên\s+tịch)?|Quyết\s+định|Nghị\s+quyết|Pháp\s+lệnh|Chỉ\s+thị|Văn\s+bản\s+hợp\s+nhất)\s+số\s*:?\s*\S+\s*[—–\-]\s*[^,]{2,45},\s*ngày\s+\d{1,2}\s+tháng\s+\d{1,2}\s+năm\s+\d{4}\s+/i,
    ''
  ).trim();

  // Gỡ lặp "<Loại VB> số <số hiệu> (của <cơ quan>)?"
  s = s.replace(
    /^(?:Nghị\s+định|Thông\s+tư(?:\s+liên\s+tịch)?|Quyết\s+định|Nghị\s+quyết|Pháp\s+lệnh|Chỉ\s+thị|Văn\s+bản\s+hợp\s+nhất|Luật|Bộ\s+luật)\s+(?:số\s*:?\s*)?[0-9A-Za-zĐđ]+(?:\/[0-9A-Za-zĐđ\-]+)+(?:\s+(?:ngày\s+\d{1,2}\/\d{1,2}\/\d{4}|ngày\s+\d{1,2}\s+tháng\s+\d{1,2}\s+năm\s+\d{4}))?(?:\s+của\s+[^,.;]{2,80}?(?=\s+(?:quy\s+định|hướng\s+dẫn|ban\s+hành|về\s+|sửa\s+đổi|bổ\s+sung|bãi\s+bỏ|hợp\s+nhất|phê\s+duyệt|thành\s+lập|công\s+bố|cấp\s+phép)\b))?[\s.:,\-–—]*/i,
    ''
  ).trim();

  // Gỡ số hiệu đứng đầu
  if (docNumber) {
    const escapedNum = String(docNumber).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escapedNum) {
      s = s.replace(new RegExp(`^(?:số\\s*:?\\s*)?${escapedNum}[.:,\\-–—\\s]*`, 'i'), '').trim();
    }
  }
  s = s.replace(/^(?:số\s*:?\s*)?[0-9A-Za-zĐđ]+(?:\/[0-9A-Za-zĐđ\-]+)+[.:,\-–—\s]*/i, '').trim();

  // Gỡ cụm thừa "do ... ban hành" ở cuối trích yếu
  s = s.replace(/\s+do\s+[^.;]{2,100}?\s+ban\s+hành(?:\s+ngày\s+[^.;]{4,40})?\.?$/i, '').trim();

  // vN06a (2058/QĐ-CHQ): tách chức danh người ban hành IN HOA bị dính vào cuối tiêu đề (VD: "... CỤC TRƯỞNG CỤC HẢI QUAN")
  s = s
    .replace(
      /\s+(?:CỤC\s+TRƯỞNG|TỔNG\s+CỤC\s+TRƯỞNG|BỘ\s+TRƯỞNG|THỦ\s+TƯỚNG\s+CHÍNH\s+PHỦ|CHỦ\s+TỊCH\s+ỦY\s+BAN\s+NHÂN\s+DÂN|GIÁM\s+ĐỐC\s+SỞ|THỐNG\s+ĐỐC\s+NGÂN\s+HÀNG)(?:\s+[A-ZĐÀ-Ỹ0-9,&\-/().]+)*$/,
      ''
    )
    .trim();

  // vN3.5: gỡ câu mở đầu VBHN bị dính vào cuối tiêu đề (cả "Nghị quyết 198/2025/QH15..." lẫn "Luật Doanh nghiệp số 59/2020/QH14... được sửa đổi, bổ sung bởi: ...")
  const vbhnGluedMatch = s.match(
    /\s+((?:Nghị\s+quyết|Luật|Bộ\s+luật|Nghị\s+định|Thông\s+tư(?:\s+liên\s+tịch)?|Pháp\s+lệnh|Quyết\s+định)(?:\s+[^\n]{1,120}?)?)\s+(?:số\s*:?\s*)?\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+[\s\S]*$/i
  );
  if (vbhnGluedMatch) {
    const headPart = s.slice(0, vbhnGluedMatch.index).trim();
    const baseNameFromIntro = (vbhnGluedMatch[1] || '').trim();
    // Nếu phần đầu bị cụt mất tên loại (VD: "DOANH NGHIỆP" trong khi câu giới thiệu ghi "Luật Doanh nghiệp số 59/2020/QH14")
    if (
      headPart &&
      baseNameFromIntro &&
      baseNameFromIntro.toLocaleLowerCase('vi-VN').endsWith(headPart.toLocaleLowerCase('vi-VN')) &&
      baseNameFromIntro.length > headPart.length
    ) {
      s = baseNameFromIntro.toLocaleUpperCase('vi-VN');
    } else {
      s = headPart;
    }
  }
  s = s
    .replace(/,?\s*có\s+hiệu\s+lực\s+kể\s+từ\s+ngày[\s\S]*$/i, '')
    .replace(/,?\s*được\s+sửa\s+đổi,\s*bổ\s+sung\s+bởi[\s\S]*$/i, '')
    .trim();

  const isVbhn =
    /^văn\s+bản\s+hợp\s+nhất$/i.test(String(docTypeLabel || '').trim()) ||
    /\/VBHN-/i.test(String(docNumber || ''));

  if (isVbhn) {
    // Không lặp chữ "hợp nhất" viết thường dưới tiêu đề VĂN BẢN HỢP NHẤT
    s = s.replace(/^(?:văn\s+bản\s+)?hợp\s+nhất\s+/i, '').trim();
  }

  // Gỡ lặp tên loại văn bản ở đầu trích yếu (VD: "Nghị định quy định..." -> "Quy định...")
  const typeClean = String(docTypeLabel || '').trim();
  if (typeClean && !/^văn\s+bản\s+pháp\s+luật$/i.test(typeClean)) {
    const escapedType = typeClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const typeRe = new RegExp(`^${escapedType}\\s+`, 'i');
    if (typeRe.test(s) && s.length > typeClean.length + 3) {
      s = s.replace(typeRe, '').trim();
    }
  }

  // Viết hoa chữ cái đầu dòng trích yếu theo chuẩn tiếng Việt
  if (s.length > 0) {
    s = s[0].toLocaleUpperCase('vi-VN') + s.slice(1);
  }

  return s;
}

export function resolveDocumentIssuingLocation(input: {
  docNumber?: string;
  issuingBody?: string;
  rawHeaderText?: string;
  dateLineRaw?: string;
}): string | null {
  const extractLoc = (line: string): string | null => {
    const cleaned = String(line || '').replace(/^\|/, '').replace(/\|/g, ' ').replace(/[*_]/g, '').trim();
    const m = cleaned.match(
      /^(\p{Lu}[^\n,.;:|]{1,36}),\s*ngày\s+(?:\d{1,2}|\.{2,}|…+)\s+tháng\s+(?:\d{1,2}|\.{2,}|…+)\s+năm\s+(?:\d{4}|\.{2,}|…+)/iu
    );
    if (!m) return null;
    const loc = m[1].trim();
    if (!loc || INVALID_LOCATION_PREFIX_RE.test(loc) || loc.length > 36) return null;
    if (/^Nội$/i.test(loc)) return 'Hà Nội';
    if (/^Chí\s+Minh$/i.test(loc)) return 'TP. Hồ Chí Minh';
    return loc;
  };

  // 1) Trích từ dateLineRaw đã có sẵn
  if (input.dateLineRaw) {
    const loc = extractLoc(input.dateLineRaw);
    if (loc) return loc;
  }

  // 2) Quét trong phần đầu / cuối văn bản
  if (input.rawHeaderText) {
    const lines = String(input.rawHeaderText).normalize('NFC').split(/\r?\n/);
    for (let i = 0; i < Math.min(lines.length, 30); i++) {
      const loc = extractLoc(lines[i]);
      if (loc) return loc;
    }
  }

  const numStr = String(input.docNumber || '').trim();
  const bodyStr = String(input.issuingBody || '').normalize('NFC').trim();
  const isUbtvqh = /ỦY\s+BAN\s+THƯỜNG\s+VỤ\s+QUỐC\s+HỘI|UBTVQH/i.test(bodyStr);

  // 3) Văn bản địa phương (QĐ-UBND, NQ-HĐND, Sở/Ban/Ngành cấp tỉnh...): TUYỆT ĐỐI không gán cứng "Hà Nội"
  const isLocalDoc =
    !isUbtvqh &&
    (LOCAL_AGENCY_OR_CODE_RE.test(numStr) || LOCAL_ISSUING_BODY_RE.test(bodyStr));

  if (isLocalDoc) {
    const provMatch = bodyStr.match(/(?:TỈNH|THÀNH\s+PHỐ|TP\.?)\s+([A-ZĐÀ-Ỹa-zđà-ỹ\s.\-]{2,40})$/i);
    if (provMatch) {
      const rawName = provMatch[1].replace(/[.,;]+$/, '').trim();
      if (/^HỒ\s+CHÍ\s+MINH$/i.test(rawName)) return 'TP. Hồ Chí Minh';
      if (/^HÀ\s+NỘI$/i.test(rawName)) return 'Hà Nội';
      return toVietnameseTitleCase(rawName);
    }
    return null;
  }

  // 4) Chỉ gán mặc định "Hà Nội" khi chắc chắn là cơ quan Trung ương
  if (CENTRAL_AGENCY_OR_CODE_RE.test(numStr) || CENTRAL_ISSUING_BODY_RE.test(bodyStr)) {
    return 'Hà Nội';
  }

  return null;
}

export interface OfficialDocumentHeader {
  docTypeLabel: string;
  displayTitle: string;
  subtitle: string;
  enactingAuthority: string | null;
  location: string | null;
  formattedDateLine: string;
}

const ENACTING_AUTHORITY_LINE_RE =
  /^(?:THỦ\s+TƯỚNG\s+CHÍNH\s+PHỦ|CHÍNH\s+PHỦ|CHỦ\s+TỊCH\s+NƯỚC|ỦY\s+BAN\s+THƯỜNG\s+VỤ\s+QUỐC\s+HỘI|BỘ\s+TRƯỞNG\s+BỘ\s+[\p{Lu}\s,&\-]{2,}|TỔNG\s+CỤC\s+TRƯỞNG\s+[\p{Lu}\s,&\-]{2,}|CỤC\s+TRƯỞNG\s+[\p{Lu}\s,&\-]{2,}|THỐNG\s+ĐỐC\s+NGÂN\s+HÀNG\s+NHÀ\s+NƯỚC(?:\s+VIỆT\s+NAM)?|CHÁNH\s+ÁN\s+TÒA\s+ÁN\s+NHÂN\s+DÂN\s+TỐI\s+CAO|VIỆN\s+TRƯỞNG\s+VIỆN\s+KIỂM\s+SÁT\s+NHÂN\s+DÂN\s+TỐI\s+CAO|HỘI\s+ĐỒNG\s+THẨM\s+PHÁN\s+TÒA\s+ÁN\s+NHÂN\s+DÂN\s+TỐI\s+CAO|ỦY\s+BAN\s+NHÂN\s+DÂN\s+[\p{Lu}\s,&\-]{2,}|CHỦ\s+TỊCH\s+ỦY\s+BAN\s+NHÂN\s+DÂN\s+[\p{Lu}\s,&\-]{2,}|HỘI\s+ĐỒNG\s+NHÂN\s+DÂN\s+[\p{Lu}\s,&\-]{2,})$/u;

export function resolveEnactingAuthority(input: {
  docNumber?: string;
  docType?: string;
  issuingBody?: string;
  rawHeaderText?: string;
}): string | null {
  const docTypeUpper = String(input.docType || '').toUpperCase();
  const numStr = String(input.docNumber || '').trim();
  const bodyStr = String(input.issuingBody || '').normalize('NFC').trim();

  // Luật / Bộ luật / Hiến pháp không hiển thị dòng người ban hành riêng dưới tên Luật (theo NĐ 30/2020)
  if (docTypeUpper === 'LUAT' || docTypeUpper === 'BO_LUAT' || docTypeUpper === 'HIEN_PHAP') {
    return null;
  }

  // 1) Ưu tiên trích trực tiếp dòng người ban hành đứng ngay trước "Căn cứ..." trong phần mở đầu
  if (input.rawHeaderText) {
    const rawLines = String(input.rawHeaderText)
      .normalize('NFC')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const basisIdx = rawLines.findIndex((l) =>
      /^(?:Căn\s+cứ|Theo\s+đề\s+nghị|Xét\s+đề\s+nghị|Thực\s+hiện)\b/i.test(l)
    );
    const searchWindow = basisIdx > 0 ? rawLines.slice(Math.max(0, basisIdx - 4), basisIdx) : rawLines.slice(0, 12);
    for (let i = searchWindow.length - 1; i >= 0; i -= 1) {
      const cand = searchWindow[i].replace(/[*_]+/g, '').trim();
      if (cand.length <= 100 && ENACTING_AUTHORITY_LINE_RE.test(cand)) {
        return cand;
      }
    }
  }

  // 2) Suy luận chuẩn NĐ 30/2020 từ số hiệu & cơ quan ban hành khi kho nguồn đã lược bỏ dòng trên "Căn cứ"
  if (/\/QĐ-TTg$/i.test(numStr) || /\/CT-TTg$/i.test(numStr) || /^Thủ\s+tướng\s+Chính\s+phủ$/i.test(bodyStr)) {
    return 'THỦ TƯỚNG CHÍNH PHỦ';
  }
  if (/\/NĐ-CP$/i.test(numStr) || /\/NQ-CP$/i.test(numStr) || /^Chính\s+phủ$/i.test(bodyStr)) {
    return 'CHÍNH PHỦ';
  }
  if (/\/TT-NHNN$/i.test(numStr) || /^Ngân\s+hàng\s+Nhà\s+nước/i.test(bodyStr)) {
    return 'THỐNG ĐỐC NGÂN HÀNG NHÀ NƯỚC VIỆT NAM';
  }
  if (
    (docTypeUpper === 'THONG_TU' || docTypeUpper === 'QUYET_DINH' || /\/(?:TT|QĐ)-B/i.test(numStr)) &&
    /^Bộ\s+/i.test(bodyStr) &&
    !/^Bộ\s+trưởng\s+/i.test(bodyStr)
  ) {
    return `BỘ TRƯỞNG ${bodyStr.toLocaleUpperCase('vi-VN')}`;
  }
  if (/^(?:Bộ\s+trưởng|Tổng\s+Cục\s+trưởng|Cục\s+trưởng|Chủ\s+tịch\s+Ủy\s+ban|Ủy\s+ban\s+nhân\s+dân|Hội\s+đồng\s+nhân\s+dân)/i.test(bodyStr)) {
    return bodyStr.toLocaleUpperCase('vi-VN');
  }

  return null;
}

export function resolveOfficialDocumentHeader(input: {
  location?: string | null;
  enactingAuthority?: string | null;
  docNumber?: string;
  docType?: string;
  fallbackDocTypeLabel?: string;
  metadataTitle?: string;
  issuingBody?: string;
  issueDate?: string;
  rawHeaderText?: string;
  dateLineRaw?: string;
}): OfficialDocumentHeader {
  const header = normalizeStoredLayout(input.rawHeaderText || '');
  input = { ...input, rawHeaderText: header };
  const fromPreamble = extractOfficialTitleFromPreamble(header, input.docNumber);
  const chosenRawTitle = fromPreamble || String(input.metadataTitle || '').trim();
  const docTypeLabel = resolveOfficialDocTypeLabel(
    input.docNumber,
    input.docType,
    input.fallbackDocTypeLabel,
    chosenRawTitle
  );
  const subtitle = cleanLegalSubtitle(chosenRawTitle, docTypeLabel, input.docNumber);
  const displayTitle = subtitle || chosenRawTitle || String(input.metadataTitle || '').trim();
  const location = input.location?.trim() || resolveDocumentIssuingLocation({
    docNumber: input.docNumber,
    issuingBody: input.issuingBody,
    rawHeaderText: input.rawHeaderText,
    dateLineRaw: input.dateLineRaw
  });

  let formattedDateLine = '';
  if (input.dateLineRaw && input.dateLineRaw.trim()) {
    formattedDateLine = input.dateLineRaw
      .normalize('NFC')
      .trim()
      .replace(/^Nội,\s*ngày/i, 'Hà Nội, ngày')
      .replace(/^Chí\s+Minh,\s*ngày/i, 'TP. Hồ Chí Minh, ngày');
  } else if (input.issueDate) {
    const dateOnly = formatFormalDateOnly(input.issueDate);
    if (dateOnly) {
      formattedDateLine = location ? `${location}, ${dateOnly}` : dateOnly;
    }
  }

  const enactingAuthority = /^(?:bộ luật|luật|hiến pháp)$/iu.test(docTypeLabel)
    ? null : input.enactingAuthority?.trim() || resolveEnactingAuthority({
    docNumber: input.docNumber,
    docType: input.docType,
    issuingBody: input.issuingBody,
    rawHeaderText: input.rawHeaderText
  });

  return {
    docTypeLabel,
    displayTitle,
    subtitle,
    enactingAuthority,
    location,
    formattedDateLine
  };
}

export { buildCleanTocEntries,countCleanTocLevels,type CleanTocEntry,type CleanTocCounts } from '@nlaws/shared-types';
