import {appendixReference,consolidatedHeader,joinLegalMarkers} from '@nlaws/shared-types';
import { extractCommencement } from '@nlaws/shared-types';
import { normalizeReaderText, sectionPattern, extractLegalMetadata, type ExtractedLegalMetadata } from '@nlaws/shared-types';
import type { ProvisionLevel } from '@nlaws/shared-types';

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

const FAKE_HEADING_REF_RE =
  /^(?:theo\s+(?:quy\s+định\s+tại\s+)?(?:điểm|khoản|điều)\b|quy\s+định\s+tại\s+(?:điểm|khoản|điều)\b|mục\s+\d+(?:\.\d+)+\s+này\b|chương\s+[IVXLCDM\d]+\s+này\b|căn\s+cứ\s+(?:hiến\s+pháp|luật|bộ\s+luật|nghị\s+định|thông\s+tư)\b)/iu;

function looksLikeArticleTitle(line: string): boolean {
  const t = line.trim();
  if (t.length < 2 || t.length > 120) return false;
  if (/^["“'‘\-–—•|]/.test(t)) return false;
  if (/[.;:!?]$/.test(t)) return false;
  if (FAKE_HEADING_REF_RE.test(t)) return false;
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
      .replace(PREAMBLE_DECISION_INLINE_SPLIT_RE, '$1\n');
    for (const part of splitText.split('\n')) {
      const cleaned = part.trim();
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

function isLikelyCrossRefOrNoiseHeading(rawRest: string, prevLine: string, fullLine: string): boolean {
  if (DOT_LEADER_RUN_RE.test(fullLine)) return true;
  if (FAKE_HEADING_REF_RE.test(fullLine.trim())) return true;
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
    .replace(/[\u200B\u200C\u200D\uFEFF\u00AD]/g, '')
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
export function parseVietnameseLegalText(rawText: string, issueDate?:string, preserveImportedIds=false): LegalParseResult {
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
    const dedupedLines: string[] = [];
    for (const rawL of closingFooterLines) {
      const l = rawL.replace(/^[*_]+|[*_]+$/g, '').trim();
      if (!l) continue;
      if (dedupedLines.length > 0 && dedupedLines[dedupedLines.length - 1] === l) continue;
      dedupedLines.push(l);
    }
    const cleanedFooter = dedupedLines.join('\n');
    const prevNode = lastNodeIdx !== null ? nodes[lastNodeIdx] : null;
    if (cleanedFooter && !(prevNode && prevNode.code === 'Phần kết thúc' && prevNode.content === cleanedFooter)) {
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
        const targetTrim = (target.content || '').trim();
        const isProseNode =
          !inAppendix &&
          (target.level === 'ARTICLE' || target.level === 'CLAUSE' || target.level === 'POINT') &&
          !targetTrim.startsWith('|') &&
          !line.startsWith('|') &&
          !DOT_LEADER_RUN_RE.test(targetTrim) &&
          !DOT_LEADER_RUN_RE.test(line);
        const isBrokenSentenceWrap =
          isProseNode &&
          Boolean(targetTrim) &&
          !/[.;:!?)"”\]]$/.test(targetTrim) &&
          /^[\p{Ll},;)]/u.test(line);
        const joinWithSpace =
          isBrokenSentenceWrap ||
          (Boolean(targetTrim) &&
            !/[.;:!?]$/.test(targetTrim) &&
            INLINE_REF_PREFIX_RE.test(targetTrim) &&
            ARTICLE_RE.test(line));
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
      // A standalone numbered form after the signatures starts an attachment.
      // Keep legacy R2 IDs stable until a reviewer accepts a new import.
      if(!preserveImportedIds && !footerQuoted && !quoteState.insideQuote &&
        /^Mẫu\s+(?:số\s+)?\d+[\p{L}\d]*(?:[./-][\p{L}\d]+)+$/iu.test(line)){
        flushClosingFooter();
        inClosingFooter=false;
        inFootnotes=false;
        inAppendix=true;
        currentPartIdx=pushNode('PART',null,line,line,line);
        currentChapterIdx=currentSectionIdx=currentArticleIdx=currentClauseIdx=null;
        continue;
      }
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
