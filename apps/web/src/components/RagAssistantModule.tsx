'use client';
import { useRoom, SaveToRoom } from '@/components/RoomContext';
import dynamic from 'next/dynamic';
import { LucianSelect } from '@/components/ui/LucianSelect';
import { LucianAgentSteps } from './ui/LucianAgentSteps';
import { LucianAnswerActions, LucianStreamingAnswer } from './ui/LucianStreamingAnswer';
import { LucianAiPromptBox } from './ui/LucianAiPromptBox';
import { LucianQuotaMeter } from './ui/LucianQuotaMeter';
import { LucianTabs, type LucianTabItem } from './ui/LucianTabs';
import { ModalPortal } from './ui/ModalPortal';
import { useAnimatedPresence } from './ui/MotionPrimitives';
import { MobileViewportDock } from './ui/MobileViewportDock';
import { MotionAnchoredPopover } from './ui/InteractionMotionUI';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { LegalEducationProgress, RagAskResponse, RagChatMessage, UserLegalMemoryProfile } from '@nlaws/shared-types';
import { askRagAiStream, fetchAiQuotaApi, fetchEducationProgress, type AiDailyQuotaInfo, fetchRagChatSessions, fetchUserMemoryProfile, getAuthSessionToken, getAuthSessionUsername, saveRagChatSessions, suggestLegalDocuments, getGlobalAiPersonaMode, getGlobalAiSocraticMode, getGlobalAiSpeedMode, hasManualProAiSpeedChoice, setGlobalAiPersonaMode, setGlobalAiSocraticMode, setGlobalAiSpeedMode } from '@/lib/apiClient';
import { AiResponseMetaBadge } from '@/components/ui/AiResponseMetaBadge';
import { formatAiSpeedModeLabel, isAdminSession, NLAWS_AI_MODE_OPTIONS } from '@/lib/uiBranding';
import { DemoBanner } from './DemoBanner';
import { ErrorView } from './StateViews';
import { MarkdownRenderer } from './MarkdownRenderer';
import { AiVerificationPanel } from './AiVerificationPanel';
import { RagCitationsWorkbenchPanel } from './RagCitationsWorkbenchPanel';
import { LucianDatePicker } from './ui/LucianDatePicker';

const LegalMemoryEducationDrawer = dynamic(
  () => import('./LegalMemoryEducationDrawer').then((m) => m.LegalMemoryEducationDrawer),
  { ssr: false, loading: () => <div className="p-6 text-xs text-slate-500">Đang mở hồ sơ ghi nhớ...</div> }
);

const SESSIONS_STORAGE_PREFIX = 'nlaws_rag_chat_sessions_v1';

function getScopedRagStorageKey(): string {
  const username = getAuthSessionUsername();
  return username ? `${SESSIONS_STORAGE_PREFIX}__user_${username}` : `${SESSIONS_STORAGE_PREFIX}__guest`;
}

type LegalNicheKey = 'SME_CONTRACT' | 'LABOR_HR' | 'LAND_FAMILY' | 'TAX_ADMIN';

interface VnLegalNichePreset {
  id: LegalNicheKey;
  tabLabel: string;
  field: string;
  summary: string;
  questions: [string, string, string];
  workflowLabel: string;
  workflowAction: ContextualNlawsAction;
}

const VN_LEGAL_NICHE_TABS: ReadonlyArray<LucianTabItem<LegalNicheKey>> = [
  { id: 'SME_CONTRACT', label: 'Hợp đồng & SME' },
  { id: 'LABOR_HR', label: 'Lao động & Sa thải' },
  { id: 'LAND_FAMILY', label: 'Đất đai · HNGĐ' },
  { id: 'TAX_ADMIN', label: 'Thuế · Xử phạt' }
];

const VN_LEGAL_NICHE_PRESETS: Record<LegalNicheKey, VnLegalNichePreset> = {
  SME_CONTRACT: {
    id: 'SME_CONTRACT',
    tabLabel: 'Hợp đồng & SME',
    field: 'Thương mại',
    summary: 'Thu hồi nợ quá hạn, phạt vi phạm 8%, lãi chậm trả & rà soát lỗ hổng hợp đồng B2B.',
    questions: [
      'Đối tác chậm thanh toán công nợ 680 triệu quá 90 ngày: tính phạt vi phạm 8% và lãi chậm trả theo Luật Thương mại?',
      'Rà soát điều khoản phạt cọc, giới hạn trách nhiệm và đơn phương chấm dứt trong hợp đồng dịch vụ B2B.',
      'Điều kiện để hợp đồng thương mại ký điện tử có giá trị pháp lý và hồ sơ khởi kiện thu hồi nợ gồm những gì?'
    ],
    workflowLabel: 'Soạn Công văn yêu cầu thanh toán công nợ (.docx chuẩn NĐ 30)',
    workflowAction: {
      id: 'niche-wf-sme',
      label: 'Soạn công văn thu hồi nợ',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        docTypeCode: 'CONG_VAN',
        subject: 'Về việc yêu cầu thanh toán công nợ quá hạn và tiền lãi chậm trả theo hợp đồng',
        bodyNotes:
          'Căn cứ Điều 301, Điều 306 Luật Thương mại 36/2005/QH11 và Bộ luật Dân sự 91/2015/QH13: ấn định thời hạn thanh toán cuối cùng trước khi khởi kiện tại Tòa án nhân dân có thẩm quyền.'
      }
    }
  },
  LABOR_HR: {
    id: 'LABOR_HR',
    tabLabel: 'Lao động & Sa thải',
    field: 'Lao động',
    summary: 'Quy trình kỷ luật sa thải đúng trình tự, đơn phương chấm dứt HĐLĐ, bồi thường & BHXH.',
    questions: [
      'Nhân viên tự ý nghỉ việc 5 ngày cộng dồn trong 30 ngày: trình tự kỷ luật sa thải đúng Bộ luật Lao động 2019?',
      'Công ty đơn phương chấm dứt HĐLĐ nhưng không báo trước đủ 30 ngày thì phải bồi thường những khoản nào?',
      'Điều kiện hưởng bảo hiểm xã hội một lần và mức trợ cấp thất nghiệp theo quy định mới nhất?'
    ],
    workflowLabel: 'Tính trợ cấp / bồi thường lao động & BHXH tự động',
    workflowAction: {
      id: 'niche-wf-labor',
      label: 'Tính bồi thường lao động',
      tab: 'calculators',
      calcTool: 'labor'
    }
  },
  LAND_FAMILY: {
    id: 'LAND_FAMILY',
    tabLabel: 'Đất đai · HNGĐ',
    field: 'Đất đai',
    summary: 'Sang tên sổ đỏ Luật Đất đai 2024, phạt cọc nhà đất, chia di sản thừa kế & tài sản khi ly hôn.',
    questions: [
      'Đặt cọc mua đất nhưng bên bán tự ý lật kèo: quyền đòi lại tiền cọc và phạt cọc theo Bộ luật Dân sự?',
      'Ly hôn khi căn hộ đang thế chấp ngân hàng và có con dưới 36 tháng tuổi được phân chia tài sản, nuôi con thế nào?',
      'Di sản nhà đất không có di chúc, có vợ và 3 con: chia thừa kế và thủ tục sang tên theo Luật Đất đai 2024?'
    ],
    workflowLabel: 'Tính chia thừa kế tự động & tra Bản án thực tế',
    workflowAction: {
      id: 'niche-wf-land',
      label: 'Tính chia thừa kế',
      tab: 'calculators',
      calcTool: 'inheritance'
    }
  },
  TAX_ADMIN: {
    id: 'TAX_ADMIN',
    tabLabel: 'Thuế · Xử phạt',
    field: 'Thuế',
    summary: 'Hóa đơn điện tử sai thời điểm, khấu trừ GTGT/TNDN, thời hiệu xử phạt & giải trình ấn định thuế.',
    questions: [
      'Xuất hóa đơn điện tử sai thời điểm bị xử phạt bao nhiêu theo Nghị định 125/2020 và có được khấu trừ GTGT không?',
      'Nhận biên bản kiểm tra thuế: thời hạn giải trình trong 5 ngày làm việc và thủ tục khiếu nại quyết định ấn định thuế?',
      'Cách tính thuế TNCN từ tiền lương, tiền công và mức giảm trừ gia cảnh mới nhất hiện hành?'
    ],
    workflowLabel: 'Soạn Công văn giải trình thuế chuẩn Nghị định 30/2020',
    workflowAction: {
      id: 'niche-wf-tax',
      label: 'Soạn công văn giải trình thuế',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        docTypeCode: 'CONG_VAN',
        subject: 'Về việc giải trình biên bản kiểm tra thuế và thời điểm lập hóa đơn điện tử',
        bodyNotes:
          'Căn cứ Luật Quản lý thuế 38/2019/QH14, Luật Xử lý vi phạm hành chính và Nghị định 125/2020/NĐ-CP: trình bày tình tiết giảm nhẹ, hồ sơ chứng từ thực tế và đề nghị xem xét mức xử phạt.'
      }
    }
  }
};

const FIELD_SELECT_OPTIONS = [
  { value: '', label: 'Tất cả lĩnh vực' },
  { value: 'Dân sự', label: 'Dân sự' },
  { value: 'Thương mại', label: 'Thương mại & Đầu tư' },
  { value: 'Cạnh tranh', label: 'Cạnh tranh & TMĐT' },
  { value: 'Đất đai', label: 'Đất đai & Bất động sản' },
  { value: 'Thuế', label: 'Thuế & Tài chính' },
  { value: 'Lao động', label: 'Lao động & An sinh' },
  { value: 'Hôn nhân', label: 'Hôn nhân & Gia đình' },
  { value: 'Hình sự', label: 'Hình sự / Hành chính' }
];

const AUDIENCE_SELECT_OPTIONS = [
  { value: '', label: 'Cấp độ: Mặc định' },
  { value: 'GENERAL', label: 'Người không chuyên' },
  { value: 'LAW_STUDENT', label: 'Sinh viên luật' },
  { value: 'INHOUSE_COUNSEL', label: 'Pháp chế doanh nghiệp' },
  { value: 'LAWYER', label: 'Luật sư & Chuyên gia' }
];

interface ChatTurn {
  id: string;
  question: string;
  response: RagAskResponse;
  createdAt: string;
}

interface ChatSession {
  id: string;
  title: string;
  updatedAt: string;
  turns: ChatTurn[];
}

function createEmptySession(): ChatSession {
  return {
    id: `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'Cuộc trò chuyện mới',
    updatedAt: new Date().toISOString(),
    turns: []
  };
}

function formatRetrievalLabel(method?: RagAskResponse['retrievalMethod']): string | null {
  if (method === 'HYBRID_VECTOR_KEYWORD') return 'Tìm kiếm ngữ nghĩa nâng cao';
  if (method === 'SEMANTIC_CONCEPT_KEYWORD') return 'Hiểu ngữ nghĩa pháp lý';
  return null;
}

interface ContextualNlawsAction {
  id: string;
  label: string;
  tab: 'search' | 'draft' | 'calculators' | 'review' | 'debate' | 'diff' | 'graph' | 'workspace';
  proFeatureLabel?: string;
  query?: string;
  subMode?: 'judgments' | 'procedures';
  calcTool?: 'pit' | 'ot' | 'bhxh' | 'traffic' | 'labor' | 'contract' | 'court' | 'inheritance' | 'deadline' | 'notary';
  draftPreset?: {
    subTab?: 'DRAFT_45' | 'COMPANY_NAME' | 'BUSINESS_REG';
    procSubTab?: 'DKDN' | 'TTHC';
    templateHint?: string;
    docTypeCode?: string;
    subject?: string;
    bodyNotes?: string;
  };
}

export function buildContextualNlawsActions(question: string, answer: string): ContextualNlawsAction[] {
  const cleanQ = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  const qLow = cleanQ.toLowerCase();
  const text = `${cleanQ} ${String(answer || '').slice(0, 1200)}`.toLowerCase();
  const actions: ContextualNlawsAction[] = [];

  const pushUnique = (act: ContextualNlawsAction) => {
    if (!actions.some((a) => a.id === act.id || a.label === act.label)) {
      actions.push(act);
    }
  };

  // Phân định rạch ròi Hợp đồng thương mại B2B (Luật Thương mại 2005 — trần phạt 8%) với Đặt cọc dân sự / nhà đất (Điều 328 BLDS 2015)
  const isExplicitCommercialB2B =
    /(hợp\s+đồng\s+thương\s+mại|mua\s+bán\s+hàng\s+hóa|cung\s+ứng\s+dịch\s+vụ|luật\s+thương\s+mại|điều\s+301|phạt\s+8%|công\s+nợ\s+doanh\s+nghiệp|hợp\s+đồng\s+kinh\s+tế)/i.test(
      qLow
    );
  const hasCivilDeposit =
    /(đặt\s+cọc|phạt\s+cọc|lật\s+cọc|bẻ\s+cọc|hoàn\s+cọc|lật\s+kèo.*(?:đất|nhà|cọc)|cọc\s+mua)/i.test(qLow) &&
    !isExplicitCommercialB2B;
  const hasDivorceFamily =
    /(ly\s+hôn|nuôi\s+con|tài\s+sản\s+chung|cấp\s+dưỡng|36\s+tháng|hôn\s+nhân)/i.test(qLow) ||
    (!hasCivilDeposit && /(ly\s+hôn|nuôi\s+con|tài\s+sản\s+chung|cấp\s+dưỡng|hôn\s+nhân)/i.test(text));

  // 1. Nhóm Đặt cọc dân sự / nhà đất (Điều 328 BLDS 2015 — TUYỆT ĐỐI KHÔNG gợi ý Tính phạt HĐ 8%)
  if (hasCivilDeposit) {
    pushUnique({
      id: 'act-draft-deposit-demand',
      label: 'Soạn thông báo yêu cầu hoàn / phạt cọc',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        templateHint: 'đặt cọc',
        docTypeCode: 'CONG_VAN',
        subject: 'Thông báo yêu cầu hoàn trả tiền đặt cọc và thanh toán tiền phạt cọc',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ trọng tâm: Điều 328, Điều 117 và Điều 429 Bộ luật Dân sự 91/2015/QH13 (quan hệ đặt cọc dân sự, không áp dụng trần phạt 8% của Luật Thương mại).`
      }
    });
  }

  // 2. Nhóm Hôn nhân & Gia đình (ưu tiên ghép ngay vị trí số 2 nếu câu hỏi có cả Đặt cọc + Ly hôn)
  if (hasDivorceFamily) {
    const isUnilateral = /đơn\s+phương/i.test(qLow || text);
    const hasUnder36 = /36\s+tháng/i.test(qLow || text);
    const hasMortgage = /thế\s+chấp|ngân\s+hàng/i.test(qLow);
    pushUnique({
      id: 'act-draft-divorce',
      label: isUnilateral ? 'Soạn đơn khởi kiện ly hôn đơn phương' : 'Soạn đơn ly hôn / thỏa thuận',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        templateHint: 'ly hôn',
        docTypeCode: 'DON_KHOI_KIEN',
        subject: isUnilateral
          ? [
              'Đơn khởi kiện ly hôn đơn phương',
              hasUnder36 ? 'yêu cầu trực tiếp nuôi con dưới 36 tháng tuổi' : '',
              hasMortgage ? 'và giải quyết tài sản chung đang thế chấp' : ''
            ]
              .filter(Boolean)
              .join(', ')
          : 'Đơn yêu cầu công nhận thuận tình ly hôn và thỏa thuận nuôi con',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ áp dụng trọng tâm: Luật Hôn nhân và gia đình 52/2014/QH13 (Điều 51, 56, 59, 60, 81), Nghị quyết 01/2024/NQ-HĐTP (Điều 6), Bộ luật Tố tụng dân sự 92/2015/QH13.`
      }
    });
  }

  // 3. Bổ sung công cụ rà soát & tố tụng cho Đặt cọc dân sự hoặc Hôn nhân gia đình
  if (hasCivilDeposit) {
    pushUnique({
      id: 'act-redline-deposit',
      label: 'Rà soát hợp đồng đặt cọc',
      tab: 'review',
      proFeatureLabel: 'Rà soát & Hiệu chỉnh Hợp đồng đặt cọc (Redline) + Xuất .docx chuẩn NĐ 30'
    });
    pushUnique({
      id: 'act-calc-deposit-court-fee',
      label: 'Tính án phí tranh chấp cọc & thời hiệu',
      tab: 'calculators',
      calcTool: 'court'
    });
  }

  if (hasDivorceFamily && actions.length < 3) {
    pushUnique({
      id: 'act-proc-divorce',
      label: 'Thủ tục ly hôn & hộ tịch',
      tab: 'draft',
      query: 'hôn nhân',
      subMode: 'procedures',
      draftPreset: { subTab: 'BUSINESS_REG', procSubTab: 'TTHC' }
    });
    pushUnique({
      id: 'act-case-divorce',
      label: 'Xem Bản án & Án lệ nuôi con',
      tab: 'search',
      query: 'ly hôn quyền nuôi con',
      subMode: 'judgments'
    });
  }

  // 4. Hợp đồng thương mại / Công nợ hàng hóa dịch vụ B2B (Điều 301, 306 Luật Thương mại 2005)
  if (
    !hasCivilDeposit &&
    actions.length < 3 &&
    (isExplicitCommercialB2B ||
      (/(công\s+nợ|chậm\s+thanh\s+toán|phạt\s+vi\s+phạm|đòi\s+nợ|hợp\s+đồng\s+dịch\s+vụ)/i.test(text) &&
        !hasDivorceFamily &&
        !/(đặt\s+cọc|phạt\s+cọc)/i.test(qLow)))
  ) {
    pushUnique({
      id: 'act-calc-contract',
      label: 'Tính phạt HĐ 8% & lãi chậm trả',
      tab: 'calculators',
      calcTool: 'contract'
    });
    pushUnique({
      id: 'act-draft-debt',
      label: 'Soạn công văn / HĐ chuẩn NĐ 30',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        docTypeCode: /công\s+nợ|chậm\s+thanh\s+toán|đòi\s+nợ/i.test(text) ? 'CONG_VAN' : 'HOP_DONG',
        subject: /công\s+nợ|chậm\s+thanh\s+toán|đòi\s+nợ/i.test(text)
          ? 'Về việc yêu cầu thanh toán công nợ quá hạn và tiền lãi chậm trả'
          : 'Hợp đồng thương mại / Biên bản thỏa thuận thực hiện nghĩa vụ',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ trọng tâm: Luật Thương mại 36/2005/QH11 (Điều 301, 306) và Bộ luật Dân sự 91/2015/QH13.`
      }
    });
    pushUnique({
      id: 'act-redline-contract',
      label: 'Rà soát HĐ Redline',
      tab: 'review',
      proFeatureLabel: 'Rà soát & Hiệu chỉnh Hợp đồng (Redline) + Xuất .docx chuẩn NĐ 30'
    });
  }

  // 5. Các nhóm chuyên ngành khác (Thừa kế, Lao động, Đất đai, Thuế, Doanh nghiệp)
  if (actions.length < 3 && /(thừa\s+kế|di\s+chúc|di\s+sản|chia\s+di\s+sản|suất\s+bắt\s+buộc)/i.test(text)) {
    pushUnique({ id: 'act-calc-inh', label: 'Tính chia thừa kế tự động', tab: 'calculators', calcTool: 'inheritance' });
    pushUnique({ id: 'act-case-inh', label: 'Xem Bản án & Án lệ thừa kế', tab: 'search', query: 'tranh chấp thừa kế di sản', subMode: 'judgments' });
    pushUnique({
      id: 'act-draft-inh',
      label: 'Soạn văn bản thỏa thuận di sản',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        templateHint: 'di chúc',
        docTypeCode: 'HOP_DONG',
        subject: 'Văn bản thỏa thuận phân chia di sản thừa kế',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ áp dụng trọng tâm: Bộ luật Dân sự 2015 (Phần Thừa kế, Điều 609–662).`
      }
    });
  } else if (actions.length < 3 && /(lao\s+động|sa\s+thải|nghỉ\s+việc|bảo\s+hiểm\s+xã\s+hội|trợ\s+cấp)/i.test(text)) {
    pushUnique({
      id: 'act-calc-labor',
      label: 'Tính trợ cấp / BHXH / Thuế TNCN',
      tab: 'calculators',
      calcTool: /(bhxh|bảo\s+hiểm\s+xã\s+hội|thất\s+nghiệp)/i.test(text) ? 'bhxh' : 'labor'
    });
    pushUnique({ id: 'act-case-labor', label: 'Xem Bản án tranh chấp lao động', tab: 'search', query: 'tranh chấp lao động', subMode: 'judgments' });
    pushUnique({
      id: 'act-draft-labor',
      label: 'Soạn quyết định / đơn lao động',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        templateHint: 'lao động',
        docTypeCode: /sa\s+thải|kỷ\s+luật/i.test(text) ? 'QUYET_DINH' : 'DON_KHOI_KIEN',
        subject: /sa\s+thải|kỷ\s+luật/i.test(text)
          ? 'Quyết định xử lý kỷ luật lao động và biên bản họp xử lý kỷ luật'
          : 'Đơn kiến nghị / yêu cầu giải quyết quyền lợi lao động',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ áp dụng trọng tâm: Bộ luật Lao động 45/2019/QH14.`
      }
    });
  } else if (actions.length < 3 && /(đất\s+đai|sổ\s+đỏ|chuyển\s+nhượng|tách\s+thửa|tranh\s+chấp\s+đất|thu\s+hồi\s+đất)/i.test(text)) {
    pushUnique({
      id: 'act-proc-land',
      label: 'Tra cứu Thủ tục đất đai',
      tab: 'draft',
      query: 'đất đai',
      subMode: 'procedures',
      draftPreset: { subTab: 'BUSINESS_REG', procSubTab: 'TTHC' }
    });
    pushUnique({ id: 'act-case-land', label: 'Xem Bản án & Án lệ đất đai', tab: 'search', query: 'tranh chấp quyền sử dụng đất', subMode: 'judgments' });
    pushUnique({
      id: 'act-draft-land',
      label: 'Soạn hợp đồng / đơn kiến nghị',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        templateHint: 'đất',
        docTypeCode: 'HOP_DONG',
        subject: 'Hợp đồng / Đơn kiến nghị liên quan đến quyền sử dụng đất',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ áp dụng trọng tâm: Luật Đất đai 31/2024/QH15.`
      }
    });
  } else if (actions.length < 3 && /(thuế|hóa\s+đơn|xử\s+phạt\s+hành\s+chính|vi\s+phạm\s+hành\s+chính|ấn\s+định\s+thuế|khấu\s+trừ\s+gtgt|nghị\s+định\s+125)/i.test(text)) {
    pushUnique({
      id: 'act-draft-tax-explain',
      label: 'Soạn công văn giải trình thuế (.docx NĐ 30)',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        docTypeCode: 'CONG_VAN',
        subject: 'Về việc giải trình vi phạm hành chính về thuế / hóa đơn điện tử',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ trọng tâm: Luật Quản lý thuế 38/2019/QH14, Luật Xử lý vi phạm hành chính và Nghị định 125/2020/NĐ-CP.`
      }
    });
    pushUnique({ id: 'act-calc-tax-pit', label: 'Tính Thuế TNCN & thời hạn', tab: 'calculators', calcTool: 'pit' });
    pushUnique({ id: 'act-case-tax', label: 'Xem Bản án hành chính thuế', tab: 'search', query: 'quyết định xử phạt vi phạm hành chính thuế', subMode: 'judgments' });
  } else if (actions.length < 3 && /(doanh\s+nghiệp|công\s+ty|cổ\s+phần|tnhh|vốn\s+điều\s+lệ|cổ\s+đông)/i.test(text)) {
    pushUnique({
      id: 'act-proc-biz',
      label: 'Thủ tục đăng ký doanh nghiệp',
      tab: 'draft',
      query: 'doanh nghiệp',
      subMode: 'procedures',
      draftPreset: { subTab: 'BUSINESS_REG', procSubTab: 'DKDN' }
    });
    pushUnique({
      id: 'act-draft-biz',
      label: 'Soạn điều lệ / hợp đồng thương mại',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        templateHint: 'doanh nghiệp',
        docTypeCode: 'HOP_DONG',
        subject: 'Hợp đồng / Văn bản quản trị doanh nghiệp',
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.\nCăn cứ áp dụng trọng tâm: Luật Doanh nghiệp 59/2020/QH14 (sửa đổi, bổ sung).`
      }
    });
    pushUnique({
      id: 'act-redline-biz',
      label: 'Rà soát HĐ Redline',
      tab: 'review',
      proFeatureLabel: 'Rà soát & Hiệu chỉnh Hợp đồng (Redline) + Xuất .docx chuẩn NĐ 30'
    });
  }

  if (actions.length === 0) {
    const shortQ = cleanQ.slice(0, 60);
    pushUnique({ id: 'act-case-gen', label: 'Xem Bản án & Án lệ liên quan', tab: 'search', query: shortQ, subMode: 'judgments' });
    pushUnique({
      id: 'act-draft-gen',
      label: 'Soạn thảo văn bản (.docx NĐ 30)',
      tab: 'draft',
      draftPreset: {
        subTab: 'DRAFT_45',
        docTypeCode: 'CONG_VAN',
        subject: `Văn bản pháp lý liên quan: ${shortQ}`,
        bodyNotes: `Bối cảnh vụ việc từ hỏi đáp Trợ lý NLaws: ${cleanQ}.`
      }
    });
    pushUnique({ id: 'act-calc-gen', label: 'Tính án phí & thời hiệu', tab: 'calculators', calcTool: 'court' });
  }
  return actions.slice(0, 3);
}

interface RagTurnCardProps {
  turn: ChatTurn;
  idx: number;
  isLastTurn: boolean;
  isSelectedTurn: boolean;
  isAdmin: boolean;
  canAccessPro: boolean;
  loading: boolean;
  onSelectTurn: (turnId: string) => void;
  onCitationClick: (turnId: string, refText: string) => void;
  onOpenMobileCitations: (turnId: string) => void;
  onRegenerate: (question: string) => void;
  onTriggerAction: (act: ContextualNlawsAction) => void;
}

const MemoizedRagTurnCard = memo(function MemoizedRagTurnCard({
  turn,
  idx,
  isLastTurn,
  isSelectedTurn,
  isAdmin,
  canAccessPro,
  loading,
  onSelectTurn: setSelectedTurnId,
  onCitationClick,
  onOpenMobileCitations,
  onRegenerate,
  onTriggerAction
}: RagTurnCardProps) {
  const {room}=useRoom();
  const [expanded,setExpanded]=useState(false);
  const r = turn.response;
  const lead=r.answer.split('\n\n### ')[0];
  const audit=r.verification?.claimAudit;
  const sources=r.verification?.sources;
  const canCollapse=lead.startsWith('**Kết luận có điều kiện**') && lead.length<r.answer.length &&
    r.answer.length>480 && /\[\d+(?: • [^\]\n]+)?\]/u.test(lead);
  const visibleText=canCollapse && !expanded
    ? [lead,...r.answer.split('\n\n').filter(s=>s.startsWith('**Cần bổ sung nguồn**'))].join('\n\n')
    : r.answer;
  const visibleRefs=new Set(Array.from(visibleText.matchAll(/\[(\d+)(?: • [^\]\n]+)?\]/gu),m=>Number(m[1])));
  const used=r.citations?.filter(c=>c.supportsAnswer===true || (!audit && c.supportsAnswer!==false)) || [];
  const openInlineCitation=(ref:string)=>{
    // Luôn mở khung Trích dẫn & Căn cứ ngay tại chỗ, không tự nhảy sang trang Reader đọc văn bản
    onCitationClick(turn.id,ref);
  };
  const retrievalBadge = formatRetrievalLabel(r.retrievalMethod);
  const citationCount = (r.citations?.length || 0) + (r.webSources?.length || 0);
  const nextActions = buildContextualNlawsActions(turn.question, r.answer);
  const showProDeepHint =
    !canAccessPro &&
    isLastTurn &&
    /(hợp đồng|tranh chấp|khởi kiện|công nợ|sa thải|thừa kế|xử phạt|ấn định thuế)/i.test(
      `${turn.question} ${r.answer}`
    );

  const [copiedAnswer, setCopiedAnswer] = useState(false);

  const handleCopyAnswer = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard
      .writeText(r.answer)
      .then(() => {
        setCopiedAnswer(true);
        window.setTimeout(() => setCopiedAnswer(false), 1600);
      })
      .catch(() => {});
  };

  const handleExportMd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof window === 'undefined') return;
    const md = `# ${turn.question}\n\n${r.answer}\n\n---\n${r.disclaimer || ''}\n`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nlaws-tu-van-luot-${idx + 1}.md`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4 nlaws-cv-item">
      {/* User Bubble — Soft Light-Blue Squircle with High-Contrast Dark Ink */}
      <div className="flex justify-end">
        <div className="max-w-[88%] sm:max-w-[78%] rounded-[20px] rounded-tr-[6px] bg-[#E8F0FE] dark:bg-[#1E2D4D]/90 text-[#0F172A] dark:text-[#F1F5F9] ring-1 ring-blue-600/[0.10] dark:ring-blue-400/[0.16] px-4 py-2.5 text-[13px] sm:text-[13.5px] font-medium leading-relaxed shadow-[0_4px_16px_-8px_rgba(37,99,235,0.18)]">
          <div className="whitespace-pre-wrap">{turn.question}</div>
        </div>
      </div>

      {audit && <div className="text-xs text-slate-600 dark:text-slate-300">
        {sources ? <>
          <div>Đã dùng {sources.usedExcerpts} trích đoạn từ {sources.usedDocuments} văn bản · {sources.internal} trong kho · {sources.official} chính thức ngoài kho</div>
          <details className="mt-1">
            <summary>Phạm vi đối chiếu</summary>
            <p>Truy xuất {sources.retrievedDocuments} văn bản, {sources.retrievedExcerpts} trích đoạn.
              Đã xác minh {sources.verifiedExcerpts} trích đoạn từ {sources.verifiedDocuments} văn bản.
              Có {sources.references} mục tham khảo và {audit.rejected} ý bị loại khỏi bản nháp.</p>
          </details>
        </> : used.length?used.length+' trích đoạn đã dùng':'Chưa có trích đoạn đủ căn cứ'}
        {audit.missing.length>0 && ' · Còn thiếu căn cứ cho một phần yêu cầu'}
        {isAdmin && audit.trace && <details className="mt-1">
          <summary>Kiểm tra nguồn và nhận định</summary>
          <pre className="whitespace-pre-wrap break-words">{JSON.stringify(audit,null,2)}</pre>
        </details>}
      </div>}
      {/* Admin-only Auto-Ingest Notice */}
      {isAdmin && r.autoIngestedLaws && r.autoIngestedLaws.length > 0 && (
        <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 ring-1 ring-emerald-500/20 px-3 py-2 text-[11px] text-emerald-950 dark:text-emerald-200 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-bold text-emerald-800 dark:text-emerald-300">Tự động cập nhật kho NLUATSO:</span>
          {r.autoIngestedLaws.map((item) => (
            <span key={item.docNumber}>
              {item.status === 'INGESTED'
                ? `Đã kéo ${item.title} (${item.docNumber}) — ${item.importedProvisions} điều/khoản.`
                : item.status === 'QUEUED'
                  ? `Đang đồng bộ ngầm ${item.title} (${item.docNumber}).`
                  : `Chưa tải tự động được ${item.title} (${item.docNumber}).`}
            </span>
          ))}
        </div>
      )}

      {/* Assistant Answer — Unboxed Clean Editorial Surface */}
      <div
        onClick={() => setSelectedTurnId(turn.id)}
        className={`space-y-3 rounded-2xl px-1 sm:px-2 py-1 transition ${
          isSelectedTurn ? 'bg-blue-500/[0.025] dark:bg-blue-400/[0.03]' : ''
        }`}
      >
        {/* Minimalist 1-Line Meta Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-6 w-6 rounded-full bg-gradient-to-br from-[#1D4ED8] to-[#2563EB] text-white text-[10px] font-bold flex items-center justify-center shadow-[0_4px_12px_-4px_rgba(37,99,235,0.55)]">
              AI
            </span>
            <span className="text-[12.5px] font-bold text-slate-900 dark:text-white">Trợ lý NLaws</span>
            <AiResponseMetaBadge modelUsed={r.modelUsed} mode={r.mode} />
            {citationCount > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedTurnId(turn.id);
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    onOpenMobileCitations(turn.id);
                  }
                }}
                className={`nlaws-pressable inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold transition ${
                  isSelectedTurn
                    ? 'bg-blue-600/12 dark:bg-blue-400/20 text-[#1D4ED8] dark:text-blue-200 ring-1 ring-blue-500/25'
                    : 'bg-slate-900/[0.045] dark:bg-white/[0.07] text-slate-600 dark:text-slate-300 hover:bg-blue-600/10 hover:text-blue-700'
                }`}
              >
                <span>{citationCount} nguồn tra cứu</span>
                <span aria-hidden="true">↗</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={handleCopyAnswer}
              title="Sao chép câu trả lời"
              className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06] transition"
            >
              {copiedAnswer ? 'Đã chép' : 'Sao chép'}
            </button>
            <button
              type="button"
              onClick={handleExportMd}
              title="Xuất nội dung .md"
              className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06] transition"
            >
              .md
            </button>
          </div>
        </div>

        {r.toolResults && r.toolResults.length > 0 && (
          <div className="space-y-2.5">
            {r.toolResults.map((tool, tIdx) => (
              <div
                key={`${tool.toolName}-${tIdx}`}
                className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/35 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-900 dark:text-emerald-200">
                    {tool.toolLabel}
                  </span>
                </div>
                <p className="text-xs text-emerald-950 dark:text-emerald-100 font-medium leading-relaxed">
                  {tool.summary}
                </p>
                {tool.metrics && tool.metrics.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {tool.metrics.map((m, mIdx) => (
                      <div
                        key={`${m.label}-${mIdx}`}
                        className="rounded-lg bg-[var(--nlaws-surface)] border border-emerald-200/80 dark:border-emerald-800/70 px-2.5 py-1.5"
                      >
                        <div className="text-[10px] font-semibold text-[var(--nlaws-ink-secondary)]">{m.label}</div>
                        <div className="text-xs font-extrabold text-[var(--nlaws-ink)]">{m.value}</div>
                      </div>
                    ))}
                  </div>
                )}
                <div className="text-[10.5px] text-emerald-800/90 dark:text-emerald-300">
                  <span className="font-bold">Căn cứ:</span> {tool.legalBasis}
                </div>
                {tool.notes && tool.notes.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[10.5px] text-[var(--nlaws-ink-secondary)]">
                    {tool.notes.map((n, nIdx) => (
                      <li key={nIdx}>{n}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}

        <MarkdownRenderer
          content={visibleText}
          onCitationClick={openInlineCitation}
        />

        {(canCollapse || (r.citations && r.citations.some((c,i)=>used.includes(c) && (!audit || visibleRefs.has(i+1))))) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {canCollapse && (
              <button
                type="button"
                className="text-xs font-semibold text-[var(--nlaws-accent)] hover:underline mr-2"
                aria-expanded={expanded}
                onClick={()=>setExpanded(v=>!v)}
              >
                {expanded?'Xem gọn':'Xem phân tích đầy đủ'}
              </button>
            )}
            {r.citations?.map((c,i)=>used.includes(c) && (!audit || visibleRefs.has(i+1)) && (
              <button
                key={c.id}
                type="button"
                onClick={(e)=>{e.stopPropagation();onCitationClick(turn.id,`[${i+1}]`);}}
                title={`${c.provisionCode} — ${c.docTitle} (${c.docNumber})`}
                className="nlaws-pressable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border border-[var(--nlaws-line)] bg-[var(--nlaws-surface-muted)]/75 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 dark:hover:bg-blue-500/15 dark:hover:border-blue-400/35 dark:hover:text-blue-200 text-[var(--nlaws-ink-secondary)] transition-colors"
              >
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-blue-600/12 text-blue-700 dark:bg-blue-400/20 dark:text-blue-200 text-[10px] font-bold leading-none">
                  {i+1}
                </span>
                <span className="truncate max-w-[200px]">{c.provisionCode} · {c.docNumber}</span>
                {c.origin && <span className="text-[10px] opacity-75">· Ngoài kho</span>}
              </button>
            ))}
          </div>
        )}
        {nextActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--nlaws-ink-muted)] mr-0.5">
              Tiếp theo:
            </span>
            {nextActions.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTriggerAction(act);
                }}
                className="nlaws-pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--nlaws-accent-soft)] text-[var(--nlaws-accent)] text-[11px] font-bold border border-[var(--nlaws-line)] transition"
              >
                <span>{act.label}</span>
                {act.proFeatureLabel && !canAccessPro ? (
                  <span className="px-1 py-0.2 rounded bg-amber-400/25 text-amber-800 dark:text-amber-300 text-[9px] font-extrabold">
                    PRO
                  </span>
                ) : (
                  <span aria-hidden="true">→</span>
                )}
              </button>
            ))}
          </div>
        )}

        {showProDeepHint && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="rounded-xl border border-[var(--nlaws-line)] bg-[var(--nlaws-surface)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
          >
            <span className="text-[var(--nlaws-ink-secondary)] leading-snug">
              Hồ sơ phức tạp? Mở khóa <strong className="text-[var(--nlaws-ink)]">NLaws (Advanced) / NLaws (Quality)</strong>, <strong className="text-[var(--nlaws-ink)]">Tranh biện 4 lớp</strong> &amp; <strong className="text-[var(--nlaws-ink)]">Ẩn danh PII</strong>.
            </span>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(
                  new CustomEvent('nlaws-open-pro-modal', {
                    detail: 'Phân tích chuyên sâu NLaws (Advanced) / NLaws (Quality) & Tranh biện 4 lớp'
                  })
                );
              }}
              className="nlaws-pressable shrink-0 text-[var(--nlaws-accent)] font-extrabold hover:underline whitespace-nowrap"
            >
              Xem gói Pro / Pro Max →
            </button>
          </div>
        )}

        <div className="flex min-w-0 flex-col gap-2 bg-slate-900/[0.025] dark:bg-white/[0.03] rounded-xl px-3 py-2">
          <p className="text-[11px] leading-relaxed text-[var(--nlaws-ink-secondary)] text-pretty flex-1">
            {r.disclaimer}
          </p>
          {room && <div className="flex flex-wrap gap-1">
            <SaveToRoom item={{kind:'CHAT',title:turn.question,content:turn.question+'\n'+r.answer}}/>
            {r.citations?.filter(c=>c.sourceType!=='JUDGMENT').map(c=><SaveToRoom key={c.id} label={'Lưu '+c.docNumber+' '+c.provisionCode}
              item={{kind:'LAW',title:c.docNumber+' '+c.provisionCode,reference:c.viewerUrl && c.viewerUrl.length<=160?c.viewerUrl:c.docNumber,content:c.docTitle+'\n'+c.excerpt}}/>)}
          </div>}
          {r.coreAction && <div className="space-y-1">
            <button type="button" className="nlaws-pressable max-w-full rounded-xl bg-blue-600 px-3 py-2 text-left text-xs font-semibold text-white"
              disabled={loading} onClick={()=>window.dispatchEvent(new CustomEvent('nlaws-core-action',{detail:r.coreAction}))}>
              {r.coreAction.label} →
            </button>
            {r.coreAction.checks?.filter(c=>c.status!=='CON_HIEU_LUC').map(c=><p key={c.docNumber} className="text-xs text-red-700 dark:text-red-300">
              {c.docNumber} · {c.reason} {c.replacement && <a className="underline" href={c.replacement.href} target="_blank" rel="noreferrer">Thay thế {c.replacement.docNumber}</a>}
            </p>)}
          </div>}
          <LucianAnswerActions
            disabled={loading}
            feedback={room?undefined:{question:turn.question, answerSummary:r.answer, modelUsed:r.modelUsed,
              citedDocNumbers:Array.from(new Set(used.map(c=>c.docNumber)))}}
            onRegenerate={isLastTurn ? () => onRegenerate(turn.question) : undefined}
          />
        </div>

        {/* Mobile-only verification panel */}
        <div className="lg:hidden space-y-2" onClick={(e) => e.stopPropagation()}>
          <AiVerificationPanel verification={r.verification} defaultCollapsed />
        </div>
      </div>
    </div>
  );
});

export function RagAssistantModule({
  canAccessPro = false,
  isActive = true,
  onOpenLogin,
  initialQuestion = '',
  initialQuestionSeq = 0,
  initialQuestionAutoSubmit = false
}: {
  canAccessPro?: boolean;
  isActive?: boolean;
  onOpenLogin?: () => void;
  initialQuestion?: string;
  initialQuestionSeq?: number;
  initialQuestionAutoSubmit?: boolean;
} = {}) {
  const {room}=useRoom();
  const roomId=room?.id;
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  useEffect(()=>{
    if (activeSessionId) window.dispatchEvent(new CustomEvent('nlaws-case-session',{detail:activeSessionId}));
    // vN3.5.1: Reset toàn bộ trạng thái highlight/trích dẫn khi chuyển cuộc hội thoại để không rò rỉ căn cứ giữa các phiên
    setHighlightedRef(null);
    setMobileCitationsOpen(false);
  },[activeSessionId]);
  const [question, setQuestion] = useState(() => initialQuestion.trim());
  const lastAppliedQuestionSeqRef = useRef(0);
  const pendingAutoSubmitRef = useRef<string | null>(null);

  useEffect(() => {
    const trimmed = initialQuestion.trim();
    if (trimmed && initialQuestionSeq > 0 && initialQuestionSeq !== lastAppliedQuestionSeqRef.current) {
      lastAppliedQuestionSeqRef.current = initialQuestionSeq;
      setQuestion(trimmed);
      if (initialQuestionAutoSubmit) {
        pendingAutoSubmitRef.current = trimmed;
      }
    }
  }, [initialQuestion, initialQuestionSeq, initialQuestionAutoSubmit]);
  const [field, setField] = useState('');
  const [personaMode, setPersonaMode] = useState<'AUTO' | 'EXPERT' | 'LECTURER'>(() => getGlobalAiPersonaMode());
  const [audienceLevel, setAudienceLevel] = useState<'' | 'GENERAL' | 'LAW_STUDENT' | 'INHOUSE_COUNSEL' | 'LAWYER'>('');
  const [socraticMode, setSocraticMode] = useState<boolean>(() => getGlobalAiSocraticMode());
  const [eventDate, setEventDate] = useState('');
  const [useOpenWeb, setUseOpenWeb] = useState(true);
  const [responseMode, setResponseMode] = useState<'fast' | 'auto' | 'deep'>(() => getGlobalAiSpeedMode());

  useEffect(() => {
    const onModeChange = (e: Event) => {
      const detail = (e as CustomEvent<'fast' | 'auto' | 'deep'>).detail;
      if (detail === 'fast' || detail === 'auto' || detail === 'deep') {
        setResponseMode(detail);
      }
    };
    const onPersonaChange = (e: Event) => {
      const detail = (e as CustomEvent<'AUTO' | 'EXPERT' | 'LECTURER'>).detail;
      if (detail === 'AUTO' || detail === 'EXPERT' || detail === 'LECTURER') {
        setPersonaMode(detail);
      }
    };
    const onSocraticChange = (e: Event) => {
      setSocraticMode(Boolean((e as CustomEvent<boolean>).detail));
    };
    window.addEventListener('nlaws-ai-mode-change', onModeChange);
    window.addEventListener('nlaws-ai-persona-change', onPersonaChange);
    window.addEventListener('nlaws-ai-socratic-change', onSocraticChange);
    return () => {
      window.removeEventListener('nlaws-ai-mode-change', onModeChange);
      window.removeEventListener('nlaws-ai-persona-change', onPersonaChange);
      window.removeEventListener('nlaws-ai-socratic-change', onSocraticChange);
    };
  }, []);
  const [redactPii, setRedactPii] = useState<boolean>(canAccessPro);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('nlaws-ai-activity', { detail: { active: loading, mode: responseMode } })
    );
    return () => {
      if (loading) {
        window.dispatchEvent(
          new CustomEvent('nlaws-ai-activity', { detail: { active: false, mode: responseMode } })
        );
      }
    };
  }, [loading, responseMode]);
  const [highlightedRef, setHighlightedRef] = useState<{ text: string; nonce: number } | null>(null);
  const [mobileCitationsOpen, setMobileCitationsOpen] = useState(false);
  const mobileCitationsAnim = useAnimatedPresence(mobileCitationsOpen, 175);


  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [aiQuota, setAiQuota] = useState<AiDailyQuotaInfo | null>(null);

  useEffect(() => {
    fetchAiQuotaApi().then(setAiQuota).catch(() => {});
  }, []);

  useEffect(() => {
    if (!canAccessPro && responseMode !== 'fast') {
      setResponseMode('fast');
      setGlobalAiSpeedMode('fast', false);
    } else if (canAccessPro && responseMode === 'fast' && !hasManualProAiSpeedChoice()) {
      setResponseMode('auto');
      setGlobalAiSpeedMode('auto', false);
    }
  }, [canAccessPro, responseMode]);

  useEffect(() => {
    if (!canAccessPro && redactPii) {
      setRedactPii(false);
    }
  }, [canAccessPro, redactPii]);
  const [streamingAnswer, setStreamingAnswer] = useState('');
  const [streamStatus, setStreamStatus] = useState('Đang đối chiếu kho văn bản & điều luật...');
  const [error, setError] = useState<string | null>(null);
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const historySheetAnim = useAnimatedPresence(showHistoryMobile, 175);
  const [showOptionsMobile, setShowOptionsMobile] = useState(false);
  const optionsSheetAnim = useAnimatedPresence(showOptionsMobile, 175);
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);
  const modelSheetAnim = useAnimatedPresence(modelPopoverOpen && isMobileViewport, 175);
  const modelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [historyHidden,setHistoryHidden]=useState(false);
  const [desktopCitationsCollapsed, setDesktopCitationsCollapsed] = useState(false);
  const [attachedDocs, setAttachedDocs] = useState<Array<{ id: string; docNumber: string; title: string }>>([]);
  const [docLookupQuery, setDocLookupQuery] = useState('');
  const [docLookupResults, setDocLookupResults] = useState<Array<{ id: string; docNumber: string; title: string }>>([]);
  const [docLookupLoading, setDocLookupLoading] = useState(false);
  const [showMemoryEduDrawer, setShowMemoryEduDrawer] = useState(false);
  const memoryDrawerAnim = useAnimatedPresence(showMemoryEduDrawer, 165);
  const [selectedTurnId, setSelectedTurnId] = useState<string>('');
  const optionsBtnRef = useRef<HTMLButtonElement | null>(null);
  const [memoryProfile, setMemoryProfile] = useState<UserLegalMemoryProfile>({
    preferredPersona: 'AUTO',
    preferredAudienceLevel: undefined,
    preferredSocraticMode: false,
    focusFields: [],
    weakTopics: [],
    learningGoal: '',
    updatedAt: ''
  });
  const [educationProgress, setEducationProgress] = useState<LegalEducationProgress>({
    totalCompleted: 0,
    averageScore: 0,
    recentRecords: [],
    updatedAt: ''
  });
  const [isAccountSynced, setIsAccountSynced] = useState(false);
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'saved' | 'local'>('local');
  const [hydrated, setHydrated] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const streamBufferRef = useRef<string>('');
  const streamRafRef = useRef<number | null>(null);
  const [stoppedTurn, setStoppedTurn] = useState<{ question: string; answer: string } | null>(null);
  const [activeNiche, setActiveNiche] = useState<LegalNicheKey>('SME_CONTRACT');

  // Gộp các delta SSE thành tối đa 1 lần render / khung hình (tránh re-render theo từng token).
  const scheduleStreamFlush = useCallback(() => {
    if (streamRafRef.current !== null) return;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      setStreamingAnswer(streamBufferRef.current);
      return;
    }
    streamRafRef.current = window.requestAnimationFrame(() => {
      streamRafRef.current = null;
      setStreamingAnswer(streamBufferRef.current);
    });
  }, []);

  const cancelStreamFlush = useCallback(() => {
    if (streamRafRef.current !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(streamRafRef.current);
    }
    streamRafRef.current = null;
  }, []);

  useEffect(() => () => cancelStreamFlush(), [cancelStreamFlush]);

  const handleStopStream = () => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if(roomId)return;
    let cancelled = false;
    const hasToken = Boolean(getAuthSessionToken());
    const localMemKey = `nlaws_memory_profile_v1__${getAuthSessionUsername() || 'guest'}`;

    const loadPhase5 = async () => {
      if (hasToken) {
        try {
          const [memRes, progRes] = await Promise.all([
            fetchUserMemoryProfile(),
            fetchEducationProgress()
          ]);
          if (cancelled) return;
          setMemoryProfile(memRes.profile);
          setEducationProgress(progRes.progress);
          if (memRes.profile.preferredPersona) setPersonaMode(memRes.profile.preferredPersona);
          if (memRes.profile.preferredAudienceLevel) setAudienceLevel(memRes.profile.preferredAudienceLevel);
          if (typeof memRes.profile.preferredSocraticMode === 'boolean') {
            setSocraticMode(memRes.profile.preferredSocraticMode);
          }
          return;
        } catch {
          // fallback to localStorage
        }
      }
      try {
        const raw = window.localStorage.getItem(localMemKey);
        if (raw) {
          const parsed = JSON.parse(raw) as UserLegalMemoryProfile;
          if (parsed && typeof parsed === 'object') {
            setMemoryProfile(parsed);
            if (parsed.preferredPersona) setPersonaMode(parsed.preferredPersona);
            if (parsed.preferredAudienceLevel) setAudienceLevel(parsed.preferredAudienceLevel);
            if (typeof parsed.preferredSocraticMode === 'boolean') setSocraticMode(parsed.preferredSocraticMode);
          }
        }
      } catch {
        // ignore
      }
    };
    void loadPhase5();
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  // Khôi phục phiên hội thoại:
  // - Đã đăng nhập: đồng bộ 2 chiều theo tài khoản (đa thiết bị PC + Mobile)
  // - Chế độ khách: chỉ lưu trong bộ nhớ trình duyệt máy hiện tại
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if(roomId){
      const fresh=createEmptySession();
      setSessions([fresh]);setActiveSessionId(fresh.id);setHydrated(true);
      return;
    }
    let cancelled = false;
    const hasToken = Boolean(getAuthSessionToken());
    setIsAccountSynced(hasToken);

    const readLocalSessions = (): ChatSession[] => {
      try {
        const raw = window.localStorage.getItem(getScopedRagStorageKey());
        if (raw) {
          const parsed = JSON.parse(raw) as ChatSession[];
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {
        // Ignore corrupt localStorage
      }
      return [];
    };

    const hydrate = async () => {
      if (hasToken) {
        setSyncState('syncing');
        try {
          const remote = await fetchRagChatSessions<ChatSession>();
          if (cancelled) return;
          if (Array.isArray(remote.sessions) && remote.sessions.length > 0) {
            setSessions(remote.sessions);
            setActiveSessionId(remote.sessions[0].id);
            setSyncState('saved');
            setHydrated(true);
            return;
          }
          // Nếu tài khoản chưa có lịch sử trên máy chủ nhưng trình duyệt hiện tại có sẵn lịch sử cũ -> tự động đồng bộ lên
          const localExisting = readLocalSessions();
          if (localExisting.length > 0 && localExisting.some((s) => s.turns.length > 0)) {
            setSessions(localExisting);
            setActiveSessionId(localExisting[0].id);
            saveRagChatSessions(localExisting.slice(0, 20)).catch(() => {});
            setSyncState('saved');
            setHydrated(true);
            return;
          }
          const fresh = createEmptySession();
          setSessions([fresh]);
          setActiveSessionId(fresh.id);
          setSyncState('saved');
          setHydrated(true);
          return;
        } catch {
          // Fallback về cache cục bộ nếu mạng tạm gián đoạn
        }
      }

      if (cancelled) return;
      const localSessions = readLocalSessions();
      if (localSessions.length > 0) {
        setSessions(localSessions);
        setActiveSessionId(localSessions[0].id);
      } else {
        const fresh = createEmptySession();
        setSessions([fresh]);
        setActiveSessionId(fresh.id);
      }
      setSyncState(hasToken ? 'idle' : 'local');
      setHydrated(true);
    };

    hydrate();
    const onAuthChanged = () => {
      void hydrate();
      fetchAiQuotaApi().then(setAiQuota).catch(() => {});
    };
    window.addEventListener('nlaws-auth-changed', onAuthChanged);
    return () => {
      cancelled = true;
      window.removeEventListener('nlaws-auth-changed', onAuthChanged);
    };
  }, [roomId]);

  // Lưu cache cục bộ + đồng bộ lên tài khoản (debounce 600ms khi đã đăng nhập)
  useEffect(() => {
    if (roomId || typeof window === 'undefined' || !hydrated || sessions.length === 0) return;
    const capped = sessions.slice(0, 20);
    try {
      window.localStorage.setItem(getScopedRagStorageKey(), JSON.stringify(capped));
    } catch {
      // Ignore storage quota errors
    }

    if (!isAccountSynced || !getAuthSessionToken()) return;
    setSyncState('syncing');
    const timer = window.setTimeout(() => {
      saveRagChatSessions(capped)
        .then(() => setSyncState('saved'))
        .catch(() => setSyncState('idle'));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [roomId, sessions, hydrated, isAccountSynced]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || sessions[0] || null;

  useEffect(() => {
    if (activeSession && (activeSession.turns.length > 0 || loading)) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activeSession?.turns.length, loading]);

  const handleNewSession = () => {
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev].slice(0, 20));
    setActiveSessionId(fresh.id);
    setQuestion('');
    setError(null);
    setShowHistoryMobile(false);
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptySession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === id) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleSubmit = async (e?: React.FormEvent, customQ?: string, fieldOverride?: string) => {
    e?.preventDefault();
    const rawQ = (customQ ?? question).trim();
    if (rawQ.length < 2 || loading || !activeSession) return;
    const attachedContext =
      attachedDocs.length > 0
        ? `[Văn bản bối cảnh đính kèm: ${attachedDocs.map((d) => `${d.docNumber} (${d.title})`).join('; ')}]\n`
        : '';
    const q = `${attachedContext}${rawQ}`;
    setDesktopCitationsCollapsed(false);

    // Chỉ gửi 8 lượt người dùng của phiên hiện tại và 4 câu trả lời gần nhất (tối đa 12 tin).
    const history: RagChatMessage[] = [];
    const priorTurns = activeSession.turns.slice(-8);
    for (const [index, t] of priorTurns.entries()) {
      history.push({ role: 'user', content: t.question.slice(0, 6000) });
      if (index < priorTurns.length - 4 || !t.response.answer) continue;
      history.push({ role: 'assistant', content: t.response.answer.slice(0, 2000) });
    }

    const controller = new AbortController();
    streamAbortRef.current = controller;
    streamBufferRef.current = '';
    setStoppedTurn(null);
    setLoading(true);
    setPendingQuestion(q);
    setStreamingAnswer('');
    setStreamStatus('Đang đối chiếu kho văn bản & điều luật...');
    setQuestion('');
    setError(null);

    try {
      const data = await askRagAiStream(
        {
          question: q,
          field: (fieldOverride ?? field) || undefined,
          eventDate: eventDate || undefined,
          useOpenWeb:roomId?false:useOpenWeb,
          responseMode,
          personaMode,
          audienceLevel: audienceLevel || undefined,
          socraticMode: personaMode === 'EXPERT' ? false : socraticMode,
          guestMemoryContext:
            !roomId && !isAccountSynced && (memoryProfile.learningGoal || memoryProfile.weakTopics.length > 0)
              ? {
                  learningGoal: memoryProfile.learningGoal || undefined,
                  weakTopics: memoryProfile.weakTopics,
                  focusFields: memoryProfile.focusFields
                }
              : undefined,
          redactPii: Boolean(roomId) || (canAccessPro && redactPii),
          caseRoomId:roomId,
          history: history.length > 0 ? history : undefined
        },
        {
          onStatus: (detail) => setStreamStatus(detail),
          onDelta: (delta) => {
            streamBufferRef.current += delta;
            scheduleStreamFlush();
          },
          onReset: () => {
            cancelStreamFlush();
            streamBufferRef.current = '';
            setStreamingAnswer('');
          },
          signal: controller.signal
        }
      );

      const newTurn: ChatTurn = {
        id: `turn_${Date.now()}`,
        question: q,
        response: data,
        createdAt: new Date().toISOString()
      };
      setSelectedTurnId(newTurn.id);

      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeSession.id) return s;
          const nextTitle =
            s.turns.length === 0
              ? q.length > 48
                ? `${q.slice(0, 48)}…`
                : q
              : s.title;
          return {
            ...s,
            title: nextTitle,
            updatedAt: new Date().toISOString(),
            turns: [...s.turns, newTurn]
          };
        })
      );
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        setStoppedTurn({
          question: q,
          answer: streamBufferRef.current || 'Đã dừng quá trình tạo câu trả lời.'
        });
      } else {
        setError(err?.message || 'Không thể truy vấn Trợ lý NLaws.');
        setQuestion(q);
      }
    } finally {
      cancelStreamFlush();
      streamAbortRef.current = null;
      setLoading(false);
      setPendingQuestion(null);
      setStreamingAnswer('');
      fetchAiQuotaApi().then(setAiQuota).catch(() => {});
    }
  };

  const latestResult =
    activeSession && activeSession.turns.length > 0
      ? activeSession.turns[activeSession.turns.length - 1].response
      : null;

  const selectedTurnIndex = activeSession
    ? activeSession.turns.findIndex((t) => t.id === selectedTurnId)
    : -1;
  const activeTurnIndex =
    activeSession && activeSession.turns.length > 0
      ? selectedTurnIndex >= 0
        ? selectedTurnIndex
        : activeSession.turns.length - 1
      : -1;
  const activeTurn =
    activeTurnIndex >= 0 && activeSession ? activeSession.turns[activeTurnIndex] : null;

  const isAdmin = isAdminSession();
  const activeNichePreset = VN_LEGAL_NICHE_PRESETS[activeNiche];

  // Ref luôn trỏ tới handleSubmit mới nhất → callback ổn định cho các thẻ lượt đã memo.
  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;

  const handleSelectTurn = useCallback((turnId: string) => {
    setSelectedTurnId(turnId);
  }, []);

  const handleTurnCitationClick = useCallback((turnId: string, refText: string) => {
    setSelectedTurnId(turnId);
    setHighlightedRef({ text: refText, nonce: Date.now() });
    setMobileCitationsOpen(true);
  }, []);

  const handleOpenMobileCitations = useCallback((turnId: string) => {
    setSelectedTurnId(turnId);
    setMobileCitationsOpen(true);
  }, []);

  const handleRegenerateTurn = useCallback((q: string) => {
    void handleSubmitRef.current(undefined, q);
  }, []);

  const handleTriggerContextualAction = useCallback(
    (act: ContextualNlawsAction) => {
      if (act.proFeatureLabel && !canAccessPro) {
        window.dispatchEvent(new CustomEvent('nlaws-open-pro-modal', { detail: act.proFeatureLabel }));
        return;
      }
      window.dispatchEvent(
        new CustomEvent('nlaws-navigate-action', {
          detail: {
            tab: act.tab,
            query: act.query || '',
            subMode: act.subMode || '',
            calcTool: act.calcTool,
            draftPreset: act.draftPreset
          }
        })
      );
    },
    [canAccessPro]
  );

  // Auto-submit when navigated from "Hỏi nhanh NLaws" chips
  useEffect(() => {
    if (!hydrated || !activeSession || loading) return;
    const pending = pendingAutoSubmitRef.current;
    if (pending) {
      pendingAutoSubmitRef.current = null;
      void handleSubmitRef.current(undefined, pending);
    }
  }, [hydrated, activeSession, loading, initialQuestionSeq]);

  // Debounced VBPL lookup for "+" Attach Context menu
  useEffect(() => {
    const q = docLookupQuery.trim();
    if (!showOptionsMobile || q.length < 2) {
      setDocLookupResults([]);
      setDocLookupLoading(false);
      return;
    }
    let cancelled = false;
    setDocLookupLoading(true);
    const t = window.setTimeout(() => {
      suggestLegalDocuments(q, 5)
        .then((res) => {
          if (cancelled) return;
          setDocLookupResults(
            (res.items || []).map((item) => ({
              id: item.documentId,
              docNumber: item.docNumber,
              title: item.title
            }))
          );
        })
        .catch(() => {
          if (!cancelled) setDocLookupResults([]);
        })
        .finally(() => {
          if (!cancelled) setDocLookupLoading(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [docLookupQuery, showOptionsMobile]);

  const handleNicheQuestion = (q: string) => {
    setField(activeNichePreset.field);
    void handleSubmit(undefined, q, activeNichePreset.field);
  };

  const filteredSessions = sessions.filter((s) => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return s.title.toLowerCase().includes(q);
  });

  const hasActiveThread = Boolean((activeSession && activeSession.turns.length > 0) || loading || stoppedTurn);
  const showDesktopRightCitations = hasActiveThread && !desktopCitationsCollapsed;

  const activeContextCount =
    [field, audienceLevel, eventDate].filter(Boolean).length +
    attachedDocs.length +
    (canAccessPro && redactPii ? 1 : 0);

  const audienceLabelMap: Record<string, string> = {
    GENERAL: 'Phổ thông',
    LAW_STUDENT: 'Sinh viên Luật',
    INHOUSE_COUNSEL: 'Pháp chế DN',
    LAWYER: 'Luật sư'
  };

  const renderContextOptionsBody = () => (
    <div className="space-y-3 text-xs">
      {/* 1. Gắn văn bản pháp luật làm bối cảnh */}
      <div className="space-y-1.5">
        <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Gắn văn bản pháp luật (VBPL)
        </div>
        <div className="relative">
          <input
            value={docLookupQuery}
            onChange={(e) => setDocLookupQuery(e.target.value)}
            placeholder="Nhập số hiệu hoặc tên luật để gắn bối cảnh..."
            className="w-full rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-white/[0.12] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          {docLookupLoading && (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">Đang tìm...</span>
          )}
        </div>
        {docLookupResults.length > 0 && (
          <div className="rounded-xl bg-slate-50/90 dark:bg-white/[0.03] ring-1 ring-slate-900/[0.06] dark:ring-white/[0.08] divide-y divide-slate-900/[0.05] dark:divide-white/[0.06] max-h-36 overflow-y-auto">
            {docLookupResults.map((doc) => {
              const alreadyAdded = attachedDocs.some((d) => d.id === doc.id);
              return (
                <button
                  key={doc.id}
                  type="button"
                  disabled={alreadyAdded}
                  onClick={() => {
                    if (!alreadyAdded) {
                      setAttachedDocs((prev) => [...prev.slice(-2), doc]);
                      setDocLookupQuery('');
                      setDocLookupResults([]);
                    }
                  }}
                  className="w-full text-left px-2.5 py-2 hover:bg-blue-600/10 dark:hover:bg-blue-500/15 transition flex items-center justify-between gap-2 disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="font-bold text-[#1D4ED8] dark:text-blue-300 text-[11px]">{doc.docNumber}</span>
                    <span className="block text-[11px] text-slate-600 dark:text-slate-300 truncate">{doc.title}</span>
                  </span>
                  <span className="text-[10.5px] font-bold text-blue-600 dark:text-blue-300 shrink-0">
                    {alreadyAdded ? 'Đã gắn' : '+ Gắn'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Lĩnh vực, Cấp độ & Ngày sự kiện */}
      <div className="space-y-2 pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
        <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Ngữ cảnh pháp lý
        </div>
        <LucianSelect
          fullWidth
          size="sm"
          ariaLabel="Lọc theo lĩnh vực pháp luật"
          value={field}
          onChange={(v) => setField(v)}
          options={FIELD_SELECT_OPTIONS}
        />
        <LucianSelect
          fullWidth
          size="sm"
          ariaLabel="Cấp độ giải thích"
          title="Cấp độ giải thích"
          value={audienceLevel}
          onChange={(v) =>
            setAudienceLevel(
              v as '' | 'GENERAL' | 'LAW_STUDENT' | 'INHOUSE_COUNSEL' | 'LAWYER'
            )
          }
          options={AUDIENCE_SELECT_OPTIONS}
        />
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">Ngày sự kiện:</span>
          <div className="flex-1 min-w-0">
            <LucianDatePicker
              value={eventDate}
              onChange={setEventDate}
              allowPast
              allowClear
              compact
              placeholder="Chọn ngày sự kiện..."
              ariaLabel="Mốc ngày phát sinh sự kiện"
            />
          </div>
        </div>
      </div>

      {/* 3. Ghi nhớ vụ việc, Tra cứu mở rộng & Ẩn danh PII */}
      <div className="space-y-2 pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
        <button
          type="button"
          onClick={() => {
            setShowOptionsMobile(false);
            setShowMemoryEduDrawer(true);
          }}
          className="w-full flex items-center justify-between gap-2 rounded-xl bg-blue-600/[0.07] dark:bg-blue-500/[0.14] hover:bg-blue-600/[0.12] px-3 py-2 text-left transition"
        >
          <span className="font-semibold text-[#1D4ED8] dark:text-blue-200">
            Ghi nhớ vụ việc &amp; Hồ sơ học tập
            {educationProgress.totalCompleted > 0 ? ` (${educationProgress.totalCompleted})` : ''}
          </span>
          <span aria-hidden="true" className="text-blue-600 dark:text-blue-300 font-bold">↗</span>
        </button>

        <label className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/[0.03] dark:bg-white/[0.04] px-3 py-2 cursor-pointer">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Tra cứu mở rộng chính thống</span>
          <input
            type="checkbox"
            disabled={Boolean(roomId)}
            checked={!roomId && useOpenWeb}
            onChange={(e) => setUseOpenWeb(e.target.checked)}
            className="rounded border-slate-300 text-blue-600"
          />
        </label>

        <label
          onClick={(e) => {
            if (!roomId && !canAccessPro) {
              e.preventDefault();
              setShowOptionsMobile(false);
              window.dispatchEvent(
                new CustomEvent('nlaws-open-pro-modal', { detail: 'Ẩn danh dữ liệu cá nhân (PII)' })
              );
            }
          }}
          className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 cursor-pointer ${
            roomId || canAccessPro
              ? 'bg-emerald-500/[0.09] dark:bg-emerald-500/[0.14]'
              : 'bg-amber-500/[0.09] dark:bg-amber-500/[0.12]'
          }`}
        >
          <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
            <span>Ẩn danh PII (CCCD, MST, SĐT...)</span>
            {!roomId && !canAccessPro && (
              <span className="px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-800 dark:text-amber-300 text-[9.5px] font-extrabold">
                PRO
              </span>
            )}
          </span>
          <input
            type="checkbox"
            disabled={Boolean(roomId)}
            checked={Boolean(roomId) || (canAccessPro && redactPii)}
            readOnly={!roomId && !canAccessPro}
            onChange={(e) => {
              if (!roomId && !canAccessPro) return;
              setRedactPii(e.target.checked);
            }}
            className="rounded border-emerald-400 text-emerald-600"
          />
        </label>
      </div>
    </div>
  );

  const composerTopChips =
    activeContextCount > 0 ? (
      <>
        {attachedDocs.map((doc) => (
          <span
            key={doc.id}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600/12 dark:bg-blue-500/20 text-[#1D4ED8] dark:text-blue-200 text-[10.5px] font-semibold"
          >
            <span className="truncate max-w-[140px]">VBPL: {doc.docNumber}</span>
            <button
              type="button"
              onClick={() => setAttachedDocs((prev) => prev.filter((d) => d.id !== doc.id))}
              aria-label={`Bỏ đính kèm ${doc.docNumber}`}
              className="hover:text-rose-600 font-bold leading-none"
            >
              ×
            </button>
          </span>
        ))}
        {field && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 text-[10.5px] font-semibold">
            <span>{field}</span>
            <button
              type="button"
              onClick={() => setField('')}
              aria-label="Bỏ lọc lĩnh vực"
              className="hover:text-rose-600 font-bold leading-none"
            >
              ×
            </button>
          </span>
        )}
        {audienceLevel && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 text-[10.5px] font-semibold">
            <span>{audienceLabelMap[audienceLevel] || audienceLevel}</span>
            <button
              type="button"
              onClick={() => setAudienceLevel('')}
              aria-label="Bỏ cấp độ giải thích"
              className="hover:text-rose-600 font-bold leading-none"
            >
              ×
            </button>
          </span>
        )}
        {eventDate && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 text-[10.5px] font-semibold">
            <span>Ngày: {eventDate}</span>
            <button
              type="button"
              onClick={() => setEventDate('')}
              aria-label="Bỏ ngày sự kiện"
              className="hover:text-rose-600 font-bold leading-none"
            >
              ×
            </button>
          </span>
        )}
        {canAccessPro && redactPii && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 text-[10.5px] font-semibold">
            <span>Ẩn danh PII</span>
            <button
              type="button"
              onClick={() => setRedactPii(false)}
              aria-label="Tắt ẩn danh PII"
              className="hover:text-rose-600 font-bold leading-none"
            >
              ×
            </button>
          </span>
        )}
      </>
    ) : null;

  return (
    <section className="space-y-2.5">
      <DemoBanner visible={Boolean(latestResult?.isDemoDataset ?? false)} />

      {/* MOBILE 1-TIER SLIM HEADER: Centered Pill + History & New Session Borderless Icons */}
      <div className="lg:hidden flex items-center justify-between gap-2 px-1 py-0.5">
        <div className="w-16" aria-hidden="true" />
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#131C31] border border-slate-200/80 dark:border-white/[0.09] shadow-sm">
          <span className="text-[12px] font-bold text-slate-900 dark:text-white tracking-tight">Trợ lý NLaws</span>
        </div>
        <div className="flex items-center justify-end gap-1 w-16">
          <button
            type="button"
            onClick={() => setShowHistoryMobile(true)}
            aria-label={`Mở lịch sử hội thoại (${sessions.length})`}
            title={`Lịch sử hội thoại (${sessions.length})`}
            className="nlaws-pressable h-8 w-8 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-center transition"
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 7 12 12 15 14" />
            </svg>
          </button>
          <button
            type="button"
            onClick={handleNewSession}
            aria-label="Tạo phiên hội thoại mới"
            title="Phiên mới"
            className="nlaws-pressable h-8 w-8 rounded-full text-[#1D4ED8] dark:text-blue-300 hover:bg-blue-600/10 dark:hover:bg-blue-400/15 flex items-center justify-center transition"
          >
            <svg className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      </div>

      {/* ADAPTIVE WORKBENCH: Auto-hide right citations on PC Empty State for open centered greeting */}
      <div
        className={`grid grid-cols-1 gap-3 items-start ${
          historyHidden ? (showDesktopRightCitations?'lg:grid-cols-[minmax(0,1fr)_295px]':'lg:grid-cols-1') :
          showDesktopRightCitations
            ? 'lg:grid-cols-[205px_minmax(0,1fr)_295px] xl:grid-cols-[218px_minmax(0,1fr)_320px]'
            : 'lg:grid-cols-[205px_minmax(0,1fr)] xl:grid-cols-[218px_minmax(0,1fr)]'
        }`}
      >
        {/* LEFT COLUMN (DESKTOP ONLY): Clean Solid Sessions Sidebar */}
        {!historyHidden && <aside className="hidden lg:flex lg:sticky lg:top-3 lg:h-[calc(100dvh-6.25rem)] flex-col rounded-2xl bg-white dark:bg-[#131C31] p-3 border border-slate-200/80 dark:border-white/[0.08] shadow-sm space-y-2.5 z-10">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[13px] font-bold text-slate-900 dark:text-white truncate">Trợ lý NLaws</span>
            </div>
            <button
              type="button"
              onClick={handleNewSession}
              title="Tạo phiên mới"
              className="nlaws-pressable h-7 px-2.5 rounded-full bg-gradient-to-r from-[#1D4ED8] to-[#2563EB] text-white text-[11px] font-bold shadow-[0_4px_12px_-4px_rgba(37,99,235,0.55)] shrink-0"
            >
              + Mới
            </button>
          </div>

          <input
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Tìm phiên hội thoại..."
            className="w-full rounded-xl bg-slate-900/[0.035] dark:bg-white/[0.04] px-2.5 py-1.5 text-[11.5px] text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none"
          />

          <div className="flex-1 min-h-0 flex flex-col space-y-1 overflow-y-auto overscroll-contain pr-0.5">
            <div className="px-1.5 pt-0.5 flex items-center justify-between gap-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-400 shrink-0">
              <span>Hội thoại ({sessions.length})</span>
              <span
                className={`normal-case font-semibold px-1.5 py-0.5 rounded-full text-[9px] ${
                  isAccountSynced
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-900/[0.05] dark:bg-white/[0.06] text-slate-500 dark:text-slate-400'
                }`}
              >
                {roomId?'Trong hồ sơ':isAccountSynced
                  ? syncState === 'syncing'
                    ? 'Đồng bộ...'
                    : 'Đã đồng bộ'
                  : 'Cục bộ'}
              </span>
            </div>
            {filteredSessions.map((s) => {
              const active = s.id === activeSession?.id;
              return (
                <div
                  key={s.id}
                  className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-[11.5px] cursor-pointer transition ${
                    active
                      ? 'bg-blue-600/10 dark:bg-blue-500/20 text-[#1D4ED8] dark:text-blue-200 font-semibold'
                      : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05] text-slate-700 dark:text-slate-300'
                  }`}
                  onClick={() => {
                    setActiveSessionId(s.id);
                    setSelectedTurnId('');
                    setError(null);
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate leading-tight">{s.title}</div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500 font-normal mt-0.5">
                      {s.turns.length} lượt
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSession(s.id);
                    }}
                    title="Xóa cuộc trò chuyện"
                    className="opacity-35 group-hover:opacity-100 px-1 py-0.5 rounded text-[10px] text-slate-400 hover:text-rose-600 hover:bg-rose-500/10"
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        </aside>}

        {/* CENTER COLUMN: UNBOXED MULTI-TURN STREAM (max-w-3xl on PC) + FLOATING GLASS COMPOSER */}
        <div className="relative z-10 flex flex-col gap-2 min-w-0 lg:h-[calc(100dvh-6.25rem)] lg:overflow-visible">
          <button type="button" aria-expanded={!historyHidden} className="hidden self-start rounded-lg px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-500/10 dark:text-blue-300 lg:block" onClick={()=>setHistoryHidden(h=>!h)}>
            {historyHidden?'Hiện lịch sử':'Thu gọn lịch sử'}
          </button>
          {/* Optional Re-open Citations Pill when user collapsed right column on PC */}
          {hasActiveThread && desktopCitationsCollapsed && activeTurn && (
            <div className="hidden lg:flex justify-end max-w-3xl mx-auto w-full">
              <button
                type="button"
                onClick={() => setDesktopCitationsCollapsed(false)}
                className="nlaws-pressable inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#131C31] border border-slate-200/80 dark:border-white/[0.09] text-[11.5px] font-semibold text-[#1D4ED8] dark:text-blue-300 shadow-sm"
              >
                <span>Mở cột Trích dẫn &amp; Căn cứ ({activeTurn.response.citations.length + (activeTurn.response.webSources?.length || 0)})</span>
                <span aria-hidden="true">↗</span>
              </button>
            </div>
          )}

          {/* Unboxed Chat Thread Area */}
          <div className="w-full max-w-3xl mx-auto px-1 sm:px-2 pt-1 sm:pt-2 pb-6 space-y-5 min-h-[240px] flex-1 lg:min-h-0 overscroll-contain overscroll-y-contain [-webkit-overflow-scrolling:touch] lg:overflow-y-auto">
            {(!activeSession || (activeSession.turns.length === 0 && !loading && !stoppedTurn)) && (
              <div className="py-4 sm:py-8 space-y-6">
                {/* 2026 Editorial Open Greeting */}
                <div className="text-center space-y-2.5 max-w-xl mx-auto px-2">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-600/[0.08] dark:bg-blue-400/[0.14] text-[#1D4ED8] dark:text-blue-200 text-[11px] font-semibold">
                    <span>Trợ lý NLaws · Đối chiếu hệ thống pháp luật hiện hành</span>
                  </div>
                  <h2 className="text-[22px] sm:text-[28px] font-extrabold text-slate-900 dark:text-white tracking-[-0.025em] leading-tight">
                    Hôm nay bạn cần giải quyết việc gì?
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Đối chiếu trực tiếp hệ thống VBPL Việt Nam còn hiệu lực, kiểm chứng điều khoản trích dẫn và bảo vệ dữ liệu vụ việc.
                  </p>
                </div>

                {/* Compact Domain Pills + 3 Concise 2-Line Question Cards */}
                <div className="space-y-3">
                  <div className="flex justify-center">
                    <LucianTabs
                      size="sm"
                      ariaLabel="Chọn lĩnh vực tình huống gợi ý"
                      value={activeNiche}
                      onChange={setActiveNiche}
                      items={VN_LEGAL_NICHE_TABS}
                    />
                  </div>
                  <div key={activeNiche} className="space-y-2.5 nlaws-tab-enter">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {activeNichePreset.questions.map((q, qIdx) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => handleNicheQuestion(q)}
                          style={{ animationDelay: `${qIdx * 40}ms` }}
                          className="group nlaws-stagger-item nlaws-pressable rounded-2xl bg-white dark:bg-[#131C31] border border-slate-200/80 dark:border-white/[0.08] hover:border-blue-400/60 shadow-sm px-3.5 py-3 text-left transition-colors flex flex-col justify-between gap-2"
                        >
                          <span className="text-[12px] font-medium text-slate-800 dark:text-slate-100 leading-snug line-clamp-2">
                            {q}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-300">
                            <span>Hỏi ngay</span>
                            <span className="group-hover:translate-x-0.5 transition-transform" aria-hidden="true">→</span>
                          </span>
                        </button>
                      ))}
                    </div>
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => handleTriggerContextualAction(activeNichePreset.workflowAction)}
                        className="nlaws-pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-slate-900/[0.04] dark:bg-white/[0.05] hover:bg-blue-600/10 text-[11.5px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8] dark:hover:text-blue-300 transition"
                      >
                        <span className="truncate">{activeNichePreset.workflowLabel}</span>
                        <span aria-hidden="true" className="shrink-0">→</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Rendered Multi-Turn History */}
            {activeSession?.turns.map((turn, idx) => (
              <MemoizedRagTurnCard
                key={turn.id}
                turn={turn}
                idx={idx}
                isLastTurn={idx === activeSession.turns.length - 1}
                isSelectedTurn={activeTurn?.id === turn.id}
                isAdmin={isAdmin}
                canAccessPro={canAccessPro}
                loading={idx === activeSession.turns.length - 1 ? loading : false}
                onSelectTurn={(tid) => {
                  handleSelectTurn(tid);
                  setDesktopCitationsCollapsed(false);
                }}
                onCitationClick={(tid, refText) => {
                  setDesktopCitationsCollapsed(false);
                  handleTurnCitationClick(tid, refText);
                }}
                onOpenMobileCitations={handleOpenMobileCitations}
                onRegenerate={handleRegenerateTurn}
                onTriggerAction={handleTriggerContextualAction}
              />
            ))}

            {/* Pending User Bubble + #086 Streaming AI Answer */}
            {loading && pendingQuestion && (
              <div className="space-y-3 nlaws-tab-enter">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-[20px] rounded-tr-[6px] bg-[#E8F0FE] dark:bg-[#1E2D4D]/90 text-[#0F172A] dark:text-[#F1F5F9] ring-1 ring-blue-600/[0.10] dark:ring-blue-400/[0.16] px-4 py-2.5 text-[13px] font-medium">
                    {pendingQuestion}
                  </div>
                </div>
                <LucianStreamingAnswer
                  content={streamingAnswer}
                  isStreaming
                  statusText={streamStatus || 'Đang tra kho văn bản pháp luật'}
                  onStop={handleStopStream}
                  thinkingSlot={(() => {
                    const st = (streamStatus || '').toLowerCase();
                    const activeStep =
                      st.includes('kiểm tra số hiệu') || st.includes('kiểm định') || st.includes('trích dẫn')
                        ? 3
                        : st.includes('tổng hợp') || st.includes('lập luận')
                        ? 2
                        : st.includes('hiệu lực') || st.includes('phân tích') || st.includes('đối chiếu')
                        ? 1
                        : 0;
                    return (
                      <div className="w-full min-w-0">
                        <LucianAgentSteps
                          activeIndex={activeStep}
                          statusText={streamStatus || 'Đang tra kho văn bản pháp luật'}
                        />
                      </div>
                    );
                  })()}
                />
              </div>
            )}

            {/* Stopped Stream State (#086) with Regenerate */}
            {!loading && stoppedTurn && (
              <div className="space-y-3 nlaws-tab-enter">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-[20px] rounded-tr-[6px] bg-[#E8F0FE] dark:bg-[#1E2D4D]/90 text-[#0F172A] dark:text-[#F1F5F9] ring-1 ring-blue-600/[0.10] dark:ring-blue-400/[0.16] px-4 py-2.5 text-[13px] font-medium">
                    {stoppedTurn.question}
                  </div>
                </div>
                <LucianStreamingAnswer
                  content={stoppedTurn.answer}
                  isStreaming={false}
                  wasStopped
                  feedback={roomId?undefined:{question:stoppedTurn.question, answerSummary:stoppedTurn.answer}}
                  onRegenerate={() => {
                    const qRetry = stoppedTurn.question;
                    setStoppedTurn(null);
                    handleSubmit(undefined, qRetry);
                  }}
                />
              </div>
            )}

            {!loading && error && (
              error.includes('hạn mức') || error.includes('lượt AI') || error.includes('lượt hỏi đáp') || error.includes('giới hạn') ? (
                <div className="rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 ring-1 ring-amber-400/35 p-4 space-y-2.5 text-xs">
                  <div className="font-extrabold text-amber-950 dark:text-amber-200">
                    Đã hết lượt hỏi đáp AI hôm nay
                  </div>
                  <p className="text-amber-900/90 dark:text-amber-300 leading-relaxed">{error}</p>
                  {!isAccountSynced && onOpenLogin && (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        onClick={onOpenLogin}
                        className="nlaws-pressable inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-bold text-xs shadow-sm"
                      >
                        Đăng nhập / Đăng ký miễn phí
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <ErrorView message={error} onRetry={() => handleSubmit()} />
              )
            )}
            <div ref={bottomRef} />
          </div>

          {/* Floating Frosted-Glass Composer — max-w-3xl centered on PC */}
          <div className="relative w-full max-w-3xl mx-auto">
            <ModalPortal open={memoryDrawerAnim.mounted} onClose={() => setShowMemoryEduDrawer(false)}>
              <div
                className={`fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-5 nlaws-blur-overlay overscroll-none ${memoryDrawerAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}
                onClick={() => setShowMemoryEduDrawer(false)}
              >
                <div
                  className={`w-full max-w-2xl max-h-[88dvh] overflow-y-auto overscroll-contain overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] rounded-2xl nlaws-soft-glass-float ${memoryDrawerAnim.exiting ? 'nlaws-modal-exit' : 'nlaws-modal-enter'}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <LegalMemoryEducationDrawer
                    profile={memoryProfile}
                    progress={educationProgress}
                    isAccountSynced={isAccountSynced}
                    currentField={field}
                    currentPersona={personaMode}
                    currentAudienceLevel={audienceLevel}
                    currentSocraticMode={socraticMode}
                    onProfileChange={(next) => {
                      setMemoryProfile(next);
                      try {
                        const localMemKey = `nlaws_memory_profile_v1__${getAuthSessionUsername() || 'guest'}`;
                        window.localStorage.setItem(localMemKey, JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                    }}
                    onProgressChange={setEducationProgress}
                    onClose={() => setShowMemoryEduDrawer(false)}
                  />
                </div>
              </div>
            </ModalPortal>

            <div className="lg:hidden" style={{ height: 'calc(var(--nlaws-composer-dock-h, 136px) + env(safe-area-inset-bottom, 0px) + 32px)' }} aria-hidden="true" />
            <MobileViewportDock active={isActive} className="nlaws-rag-composer-dock shrink-0 relative z-20">
              {aiQuota?.compactMode && aiQuota?.compactNotice && (
                <div
                  role="status"
                  className="mb-2 flex items-start gap-2 rounded-xl bg-amber-50/90 dark:bg-amber-950/50 ring-1 ring-amber-400/30 px-3 py-2 text-[12px] leading-snug text-amber-900 dark:text-amber-200"
                >
                  <span>{aiQuota.compactNotice}</span>
                </div>
              )}
              <LucianAiPromptBox
                value={question}
                onChange={setQuestion}
                onSubmit={() => handleSubmit()}
                onStop={handleStopStream}
                loading={loading}
                placeholder={
                  activeSession && activeSession.turns.length > 0
                    ? 'Hỏi tiếp nối về vụ việc này...'
                    : 'Nhập yêu cầu pháp lý...'
                }
                modelLabel={formatAiSpeedModeLabel(responseMode)}
                modelButtonRef={modelBtnRef}
                modelMenuOpen={modelPopoverOpen}
                onCycleModel={() => {
                  setShowOptionsMobile(false);
                  setModelPopoverOpen((v) => !v);
                }}
                optionsButtonRef={optionsBtnRef}
                optionsOpen={showOptionsMobile}
                optionsActiveCount={activeContextCount}
                onToggleOptions={() => {
                  setModelPopoverOpen(false);
                  setShowOptionsMobile((v) => !v);
                }}
                topChips={composerTopChips}
                extraControls={
                  aiQuota ? (
                    <span className="hidden sm:inline-flex">
                      <LucianQuotaMeter
                        remaining={aiQuota.remaining}
                        limit={aiQuota.limit}
                        compactMode={Boolean(aiQuota.compactMode)}
                        title={aiQuota.compactNotice || undefined}
                      />
                    </span>
                  ) : null
                }
              >
                {/* Floating Popover for "NLaws Tự động ⌄" on Desktop (3 AI Intelligence Settings Only) */}
                <MotionAnchoredPopover
                  open={modelPopoverOpen && !isMobileViewport}
                  onClose={() => setModelPopoverOpen(false)}
                  anchorRef={modelBtnRef}
                  placement="top-end"
                  width={312}
                  ariaLabel="Cài đặt trí tuệ Trợ lý NLaws"
                  className="p-3.5 space-y-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Tốc độ AI
                      </span>
                      {!canAccessPro && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-800 dark:text-amber-300 text-[9.5px] font-extrabold">
                          PRO
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {NLAWS_AI_MODE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.hint}
                          onClick={() => {
                            if (opt.id !== 'fast' && !canAccessPro) {
                              setModelPopoverOpen(false);
                              window.dispatchEvent(
                                new CustomEvent('nlaws-open-pro-modal', {
                                  detail: 'Chế độ AI Tự động / Chuyên sâu'
                                })
                              );
                              return;
                            }
                            setResponseMode(opt.id);
                            setGlobalAiSpeedMode(opt.id, canAccessPro);
                          }}
                          className={`px-2 py-1.5 rounded-xl text-[11px] font-bold text-center whitespace-nowrap transition-colors ${
                            responseMode === opt.id
                              ? 'bg-[#2563EB] text-white shadow-sm'
                              : 'bg-slate-900/[0.04] dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 hover:bg-blue-600/10'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-slate-900/[0.06] dark:border-white/[0.07] space-y-2">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Kiểu trả lời
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'AUTO', label: 'Tự động' },
                          { id: 'EXPERT', label: 'Chuyên gia' },
                          { id: 'LECTURER', label: 'Giảng viên' }
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setPersonaMode(item.id);
                            setGlobalAiPersonaMode(item.id);
                          }}
                          className={`px-2 py-1.5 rounded-xl text-[11px] font-bold text-center whitespace-nowrap transition-colors ${
                            personaMode === item.id
                              ? 'bg-slate-900 dark:bg-blue-500 text-white shadow-sm'
                              : 'bg-slate-900/[0.04] dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 hover:bg-slate-900/[0.08]'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    {personaMode !== 'EXPERT' && (
                      <label className="flex items-center justify-between gap-2 rounded-xl bg-violet-500/[0.09] dark:bg-violet-500/[0.15] px-3 py-2 cursor-pointer select-none">
                        <div>
                          <div className="text-[11px] font-bold text-violet-900 dark:text-violet-200">
                            Gợi mở Socratic
                          </div>
                          <div className="text-[10px] text-violet-700/80 dark:text-violet-300/80">
                            Đặt câu hỏi gợi mở tư duy pháp lý
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={socraticMode}
                          onChange={(e) => {
                            setSocraticMode(e.target.checked);
                            setGlobalAiSocraticMode(e.target.checked);
                          }}
                          className="rounded border-violet-400 text-violet-700"
                        />
                      </label>
                    )}
                  </div>
                </MotionAnchoredPopover>
              </LucianAiPromptBox>
            </MobileViewportDock>
          </div>
        </div>

        {/* MOBILE BOTTOM SHEET: "NLaws Tự động ⌄" (Standardized Portal Bottom Sheet on Mobile) */}
        <ModalPortal open={modelSheetAnim.mounted} onClose={() => setModelPopoverOpen(false)}>
          <div
            className={`fixed inset-0 z-[95] lg:hidden flex flex-col justify-end nlaws-blur-overlay overscroll-none ${modelSheetAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}
            onClick={() => setModelPopoverOpen(false)}
          >
            <div
              className={`relative w-full max-h-[82dvh] flex flex-col rounded-t-3xl nlaws-soft-glass-float overflow-hidden pb-[max(1rem,env(safe-area-inset-bottom))] ${modelSheetAnim.exiting ? 'nlaws-sheet-exit' : 'nlaws-sheet-enter'}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-900 dark:text-white">
                  Cài đặt trí tuệ Trợ lý NLaws
                </span>
                <button
                  type="button"
                  onClick={() => setModelPopoverOpen(false)}
                  aria-label="Đóng cài đặt AI"
                  className="h-7 w-7 rounded-full bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
              <div className="p-4 space-y-3.5 overflow-y-auto overscroll-contain overscroll-y-contain [-webkit-overflow-scrolling:touch]">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Tốc độ AI
                    </span>
                    {!canAccessPro && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-800 dark:text-amber-300 text-[9.5px] font-extrabold">
                        PRO
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {NLAWS_AI_MODE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.hint}
                        onClick={() => {
                          if (opt.id !== 'fast' && !canAccessPro) {
                            setModelPopoverOpen(false);
                            window.dispatchEvent(
                              new CustomEvent('nlaws-open-pro-modal', {
                                detail: 'Chế độ AI Tự động / Chuyên sâu'
                              })
                            );
                            return;
                          }
                          setResponseMode(opt.id);
                          setGlobalAiSpeedMode(opt.id, canAccessPro);
                        }}
                        className={`px-2 py-2 rounded-xl text-xs font-bold text-center whitespace-nowrap transition-colors ${
                          responseMode === opt.id
                            ? 'bg-[#2563EB] text-white shadow-sm'
                            : 'bg-slate-900/[0.04] dark:bg-white/[0.06] text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-900/[0.06] dark:border-white/[0.07] space-y-2">
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Kiểu trả lời
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'AUTO', label: 'Tự động' },
                        { id: 'EXPERT', label: 'Chuyên gia' },
                        { id: 'LECTURER', label: 'Giảng viên' }
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setPersonaMode(item.id);
                          setGlobalAiPersonaMode(item.id);
                        }}
                        className={`px-2 py-2 rounded-xl text-xs font-bold text-center whitespace-nowrap transition-colors ${
                          personaMode === item.id
                            ? 'bg-slate-900 dark:bg-blue-500 text-white shadow-sm'
                            : 'bg-slate-900/[0.04] dark:bg-white/[0.06] text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  {personaMode !== 'EXPERT' && (
                    <label className="flex items-center justify-between gap-2 rounded-xl bg-violet-500/[0.09] dark:bg-violet-500/[0.15] px-3 py-2.5 cursor-pointer select-none">
                      <div>
                        <div className="text-xs font-bold text-violet-900 dark:text-violet-200">
                          Gợi mở Socratic
                        </div>
                        <div className="text-[11px] text-violet-700/80 dark:text-violet-300/80">
                          Đặt câu hỏi gợi mở tư duy pháp lý
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={socraticMode}
                        onChange={(e) => {
                          setSocraticMode(e.target.checked);
                          setGlobalAiSocraticMode(e.target.checked);
                        }}
                        className="rounded border-violet-400 text-violet-700"
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>

        {/* MOBILE SOFT GLASS BOTTOM SHEET: HISTORY SESSIONS */}
        <ModalPortal open={historySheetAnim.mounted} onClose={() => setShowHistoryMobile(false)}>
          <div className={`fixed inset-0 z-[95] lg:hidden flex flex-col justify-end nlaws-blur-overlay overscroll-none ${historySheetAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}>
            <div className="flex-1" onClick={() => setShowHistoryMobile(false)} aria-hidden="true" />
            <div className={`relative max-h-[78dvh] flex flex-col rounded-t-3xl nlaws-soft-glass-float overflow-hidden pb-[max(1rem,env(safe-area-inset-bottom))] ${historySheetAnim.exiting ? 'nlaws-sheet-exit' : 'nlaws-sheet-enter'}`}>
              <div className="px-4 py-3 border-b border-slate-900/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-900 dark:text-white">
                    Lịch sử hội thoại ({sessions.length})
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      isAccountSynced
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-900/[0.06] dark:bg-white/[0.08] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {roomId?'Trong hồ sơ':isAccountSynced ? (syncState === 'syncing' ? 'Đang đồng bộ...' : 'Đã đồng bộ') : 'Cục bộ'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowHistoryMobile(false)}
                  aria-label="Đóng lịch sử hội thoại"
                  className="h-7 w-7 rounded-full bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center shrink-0"
                >
                  ✕
                </button>
              </div>
              <div className="p-3 space-y-2.5 overflow-y-auto overscroll-contain overscroll-y-contain [-webkit-overflow-scrolling:touch]">
                <div className="flex items-center gap-2">
                  <input
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Tìm phiên hội thoại..."
                    className="flex-1 rounded-xl bg-slate-900/[0.04] dark:bg-white/[0.06] px-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
                  />
                  <button
                    type="button"
                    onClick={handleNewSession}
                    className="nlaws-pressable px-3 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-bold shrink-0"
                  >
                    + Phiên mới
                  </button>
                </div>
                <div className="space-y-1">
                  {filteredSessions.map((s) => {
                    const active = s.id === activeSession?.id;
                    return (
                      <div
                        key={s.id}
                        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs cursor-pointer transition-colors ${
                          active
                            ? 'bg-blue-600/12 dark:bg-blue-500/20 text-[#1D4ED8] dark:text-blue-200 font-semibold'
                            : 'bg-slate-900/[0.025] dark:bg-white/[0.03] text-slate-700 dark:text-slate-200'
                        }`}
                        onClick={() => {
                          setActiveSessionId(s.id);
                          setSelectedTurnId('');
                          setError(null);
                          setShowHistoryMobile(false);
                        }}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{s.title}</div>
                          <div className="text-[10.5px] text-slate-400 mt-0.5">{s.turns.length} lượt</div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSession(s.id);
                          }}
                          aria-label="Xóa phiên"
                          className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 flex items-center justify-center text-xs"
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>

        {/* SINGLE PORTAL MODAL / BOTTOM SHEET: "+" CONTEXT & ATTACH (1-for-1, PC & Mobile) */}
        <ModalPortal open={optionsSheetAnim.mounted} onClose={() => setShowOptionsMobile(false)}>
          <div
            className={`fixed inset-0 z-[95] flex flex-col justify-end lg:items-center lg:justify-center lg:p-4 nlaws-blur-overlay overscroll-none ${optionsSheetAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}
            onClick={() => setShowOptionsMobile(false)}
          >
            <div
              className={`relative w-full lg:max-w-md max-h-[82dvh] flex flex-col rounded-t-3xl lg:rounded-2xl nlaws-soft-glass-float overflow-hidden pb-[max(1rem,env(safe-area-inset-bottom))] lg:pb-0 ${optionsSheetAnim.exiting ? 'nlaws-sheet-exit' : 'nlaws-sheet-enter'}`}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <span className="text-xs font-extrabold uppercase tracking-wide text-slate-900 dark:text-white">
                  Thêm bối cảnh &amp; Đính kèm
                </span>
                <button
                  type="button"
                  onClick={() => setShowOptionsMobile(false)}
                  aria-label="Đóng bảng bối cảnh"
                  className="h-7 w-7 rounded-full bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
              <div className="p-4 overflow-y-auto overscroll-contain overscroll-y-contain [-webkit-overflow-scrolling:touch]">
                {renderContextOptionsBody()}
              </div>
            </div>
          </div>
        </ModalPortal>

        {/* MOBILE DRAWER: RAG CITATIONS v2 (Soft Glass Bottom Sheet) */}
        <ModalPortal open={mobileCitationsAnim.mounted} onClose={() => setMobileCitationsOpen(false)}>
          <div className={`fixed inset-0 z-[95] lg:hidden flex flex-col justify-end nlaws-blur-overlay overscroll-none ${mobileCitationsAnim.exiting ? 'nlaws-backdrop-exit' : 'nlaws-backdrop-enter'}`}>
            <div
              className="flex-1"
              onClick={() => setMobileCitationsOpen(false)}
              aria-hidden="true"
            />
            <div className={`relative h-[82dvh] max-h-[82dvh] flex flex-col rounded-t-3xl nlaws-soft-glass-float overflow-hidden pb-[env(safe-area-inset-bottom)] ${mobileCitationsAnim.exiting ? 'nlaws-sheet-exit' : 'nlaws-sheet-enter'}`}>
              <div className="px-4 py-2.5 border-b border-slate-900/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-900 dark:text-white truncate">
                    Trích dẫn &amp; Căn cứ
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full bg-blue-600/12 text-[#1D4ED8] dark:text-blue-300 text-[10px] font-bold shrink-0">
                    {(activeTurn?.response.citations.length || 0) + (activeTurn?.response.webSources?.length || 0)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileCitationsOpen(false)}
                  aria-label="Đóng trích dẫn và căn cứ"
                  className="h-7 w-7 rounded-full bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center shrink-0"
                >
                  ✕
                </button>
              </div>
              <RagCitationsWorkbenchPanel
                key={`mob-${activeSessionId || 'none'}`}
                embeddedInMobileSheet
                turnNumber={activeTurnIndex >= 0 ? activeTurnIndex + 1 : undefined}
                totalTurns={activeSession?.turns.length || 0}
                citations={activeTurn?.response.citations || []}
                webSources={activeTurn?.response.webSources || []}
                verification={activeTurn?.response.verification}
                loading={loading}
                highlightedRef={highlightedRef}
                onClearHighlight={() => setHighlightedRef(null)}
              />
            </div>
          </div>
        </ModalPortal>

        {/* RIGHT COLUMN (DESKTOP ONLY): Auto-hidden on Empty State, Smoothly Shown with Citations */}
        {showDesktopRightCitations && (
          <div className="hidden lg:block relative z-0 min-w-0 nlaws-gpu-reveal">
            <RagCitationsWorkbenchPanel
              key={`desk-${activeSessionId || 'none'}`}
              turnNumber={activeTurnIndex >= 0 ? activeTurnIndex + 1 : undefined}
              totalTurns={activeSession?.turns.length || 0}
              citations={activeTurn?.response.citations || []}
              webSources={activeTurn?.response.webSources || []}
              verification={activeTurn?.response.verification}
              loading={loading}
              highlightedRef={highlightedRef}
              onClearHighlight={() => setHighlightedRef(null)}
              onCollapse={() => setDesktopCitationsCollapsed(true)}
            />
          </div>
        )}
      </div>
    </section>
  );
}
