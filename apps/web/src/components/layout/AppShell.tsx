'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import React, { startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getGlobalAiPersonaMode, getGlobalAiSocraticMode, getGlobalAiSpeedMode, hasManualProAiSpeedChoice, setGlobalAiPersonaMode, setGlobalAiSocraticMode, setGlobalAiSpeedMode, type AuthUserProfile, type GlobalAiPersonaMode, type GlobalAiSpeedMode, type SiteUiConfig } from '@/lib/apiClient';
import { DEFAULT_SITE_UI_CONFIG, mergeSiteUiConfig } from '@/lib/uiConfigDefaults';
import { Badge } from '../ui/DesignSystem';
import { NavModuleIcon, IconSearch } from '../ui/LegalIcons';
import { AnimatedCollapse, AnimatedSwitch, LiquidButton, MagneticWrap, NLAWS_MOTION, ParticleIconButton, RippleButton, RotatingText, ScrollProgressBar, ScrollToTopButton, TiltSpotlightCard, triggerThemeViewTransition, useAnimatedPresence, useHoverHighlight, useSlidingIndicator } from '../ui/MotionPrimitives';
import { AnimatePresence, motion } from 'motion/react';
import { MOTION_SCALES, MOTION_TOKENS, scaleTransitionByTempo } from '@/lib/motionTokens';
import { useNLawsMotionConfig } from '../ui/MotionProvider';
import { MotionBreadcrumb, MotionNavDrawer, MotionSidebarTooltip } from '../ui/NavigationMotionUI';
import { MotionAnchoredPopover } from '../ui/InteractionMotionUI';
import { usePcElasticOverscroll } from '../ui/ElasticOverscroll';
import { HeaderPullToRefresh } from '../ui/HeaderPullToRefresh';

const UpgradeProModal = dynamic(() =>
  import('../UpgradeProModal').then((m) => m.UpgradeProModal),
  { ssr: false, loading: () => null }
);

const ANDROID_APK_DOWNLOAD_URL = '/api/download-android';
import '../ui/LucianSidebar.css';
import { LucianThemeToggle } from '../ui/LucianThemeToggle';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export const NLAWS_APP_VERSION = 'vN3.5.1';

export type NavTabKey =
  | 'search'
  | 'provision'
  | 'validity'
  | 'citation'
  | 'calculators'
  | 'graph'
  | 'diff'
  | 'workspace'
  | 'compliance'
  | 'rag'
  | 'irac'
  | 'debate'
  | 'draft'
  | 'review'
  | 'admin'
  | 'design-system';

export interface NavItemDef {
  key: NavTabKey;
  code: string;
  label: string;
  description: string;
  group: 'TRA_CUU' | 'PHAN_TICH' | 'SOAN' | 'HO_SO' | 'AI_RAG' | 'HE_THONG';
  adminOnly?: boolean;
  staffAllowed?: boolean;
  proLocked?: boolean;
  authRequired?: boolean;
  secondary?: boolean;
}

export const NAV_GROUPS: Array<{
  id: NavItemDef['group'];
  label: string;
  shortLabel: string;
  defaultTab: NavTabKey;
  adminOnly?: boolean;
  staffAllowed?: boolean;
}> = [
  { id: 'TRA_CUU', label: 'Tra cứu', shortLabel: 'Tra cứu', defaultTab: 'search' },
  { id: 'AI_RAG', label: 'Hỏi AI', shortLabel: 'Hỏi AI', defaultTab: 'rag' },
  { id: 'SOAN', label: 'Soạn & Rà soát', shortLabel: 'Soạn/Sửa', defaultTab: 'draft' },
  { id: 'HO_SO', label: 'Hồ sơ vụ việc', shortLabel: 'Hồ sơ', defaultTab: 'workspace' },
  { id: 'PHAN_TICH', label: 'Công cụ', shortLabel: 'Công cụ', defaultTab: 'calculators' },
  { id: 'HE_THONG', label: 'Quản trị & Thiết kế', shortLabel: 'Quản trị', defaultTab: 'admin', adminOnly: true, staffAllowed: true }
];

export const NAV_ITEMS: NavItemDef[] = [
  {
    key: 'search',
    code: 'A/D',
    label: 'Văn bản và bản án',
    description: '',
    group: 'TRA_CUU'
  },
  {
    key: 'provision',
    code: 'B/C',
    label: 'Tra cứu Điều – Khoản – Điểm',
    description: 'Mở nhanh cấu trúc Chương, Mục, Điều, Khoản, Điểm với đường dẫn phân cấp đầy đủ.',
    group: 'TRA_CUU'
  },
  {
    key: 'validity',
    code: 'E',
    label: 'Tra cứu hiệu lực',
    description: 'Kiểm tra trạng thái hiệu lực văn bản và từng điều khoản tại bất kỳ ngày nào trong lịch sử.',
    group: 'TRA_CUU',
    secondary: true
  },
  {
    key: 'citation',
    code: 'K',
    label: 'Tạo trích dẫn chuẩn',
    description: 'Sinh trích dẫn pháp lý chuẩn hóa từ dữ liệu đã xác thực kèm nguồn công bố chính thống.',
    group: 'TRA_CUU',
    secondary: true
  },
  {
    key: 'calculators',
    code: 'CALC',
    label: 'Tính toán pháp lý',
    description: 'Tính Thuế TNCN, Trợ cấp/Bồi thường HĐLĐ, Phạt hợp đồng 8% & Lãi chậm trả, Án phí Tòa án NQ 326.',
    group: 'PHAN_TICH'
  },
  {
    key: 'graph',
    code: 'F',
    label: 'Quan hệ văn bản',
    description: 'Trực quan hóa quan hệ sửa đổi, bổ sung, thay thế, bãi bỏ và hướng dẫn thi hành.',
    group: 'TRA_CUU'
  },
  {
    key: 'diff',
    code: 'G',
    label: 'So sánh phiên bản',
    description: 'Đối chiếu chi tiết từng từ giữa các phiên bản văn bản theo mốc sửa đổi.',
    group: 'TRA_CUU',
    proLocked: true
  },
  {
    key: 'workspace',
    code: 'H',
    label: 'Hồ sơ, tài liệu và thời hạn',
    description: 'Quản lý vụ việc, đánh dấu điều khoản, ghi chú gắn thẻ và xuất báo cáo Markdown.',
    group: 'HO_SO',
    authRequired: true
  },
  {
    key: 'compliance',
    code: 'Y',
    label: 'Tuân thủ DN (8 lĩnh vực)',
    description: 'Đánh giá mức độ tuân thủ pháp lý doanh nghiệp, theo dõi rủi ro cao và lưu bằng chứng.',
    group: 'PHAN_TICH',
    proLocked: true
  },
  {
    key: 'rag',
    code: 'J',
    label: 'Trợ lý NLaws',
    description: 'Hỏi đáp pháp lý có căn cứ trực tiếp từ kho văn bản kèm thẻ trích dẫn bấm được.',
    group: 'AI_RAG'
  },
  {
    key: 'irac',
    code: 'Q',
    label: 'Phân tích vụ việc IRAC',
    description: 'Bóc tách tự động Issue – Rule – Application – Conclusion kèm cảnh báo rủi ro chéo.',
    group: 'AI_RAG'
  },
  {
    key: 'debate',
    code: 'W',
    label: 'Tranh luận AI & So sánh 4 tầng',
    description: 'Đặt song song lập luận hai phía cùng ma trận phân tích pháp lý 4 tầng chuyên sâu.',
    group: 'AI_RAG',
    proLocked: true
  },
  {
    key: 'draft',
    code: 'R',
    label: 'Kho mẫu và soạn AI',
    description: 'Tạo bản thảo hợp đồng, công văn, đơn từ luôn đóng dấu BẢN THẢO và xuất Word/PDF.',
    group: 'SOAN'
  },
  {
    key: 'review',
    code: 'S',
    label: 'Rà soát hợp đồng (Redline)',
    description: 'Tải lên PDF/DOCX/DOC hoặc dán văn bản/hợp đồng để AI phát hiện rủi ro, sửa lỗi hình thức và xuất bản hoàn chỉnh.',
    group: 'SOAN'
  },
  {
    key: 'admin',
    code: 'T',
    label: 'Admin CMS & Audit Log',
    description: 'Quản trị kho luật, phê duyệt quy trình, nhập hàng loạt JSON và khôi phục phiên bản.',
    group: 'HE_THONG',
    adminOnly: true,
    staffAllowed: true
  },
  {
    key: 'design-system',
    code: 'UI',
    label: 'Hệ thống giao diện (UI Kit)',
    description: 'Quy chuẩn màu sắc Navy LegalTech, typography, nút bấm và bộ trạng thái SaaS.',
    group: 'HE_THONG',
    adminOnly: true
  }
];

interface SidebarNavGroupsProps {
  collapsed: boolean;
  activeTab: NavTabKey;
  visibleGroups: Array<{
    id: NavItemDef['group'];
    label: string;
    shortLabel: string;
    defaultTab: NavTabKey;
  }>;
  visibleItems: NavItemDef[];
  moreLookupOpen: boolean;
  onToggleMoreLookup: () => void;
  authUser: AuthUserProfile | null;
  canAccessPro: boolean;
  isStaffOrAdmin: boolean;
  onPrefetchTab?: (tab: NavTabKey) => void;
  onSelectItem: (item: NavItemDef, sourceEl: HTMLElement) => void;
}

function SidebarNavGroups({
  collapsed,
  activeTab,
  visibleGroups,
  visibleItems,
  moreLookupOpen,
  onToggleMoreLookup,
  authUser,
  canAccessPro,
  isStaffOrAdmin,
  onPrefetchTab,
  onSelectItem
}: SidebarNavGroupsProps) {
  const activeIndicator = useSlidingIndicator<HTMLDivElement>(activeTab, [
    collapsed,
    moreLookupOpen,
    visibleItems.length
  ]);
  const hoverHighlight = useHoverHighlight<HTMLDivElement>();

  return (
    <div
      ref={(el) => {
        activeIndicator.containerRef.current = el;
        hoverHighlight.containerRef.current = el;
      }}
      onMouseLeave={hoverHighlight.onLeaveContainer}
      className={`relative nlaws-scroll-pane nlaws-scroll-fade flex-1 min-h-0 overflow-y-auto overscroll-contain py-2.5 ${collapsed ? 'px-2' : 'px-3'}`}
    >
      {/* Animate UI Magnetic Hover Highlight */}
      <span
        aria-hidden="true"
        data-ready={hoverHighlight.ready ? 'true' : 'false'}
        style={hoverHighlight.highlightStyle}
        className="nlaws-hover-pill z-0 rounded-xl bg-white/[0.08]"
      />
      {/* Animate UI Gliding Electric Cobalt Active Pill */}
      <span
        aria-hidden="true"
        data-ready={activeIndicator.ready ? 'true' : 'false'}
        style={activeIndicator.indicatorStyle}
        className="nlaws-sliding-pill z-0 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] shadow-[0_6px_18px_-6px_rgba(37,99,235,0.65)] ring-1 ring-blue-300/35"
      />
      <div className={collapsed ? 'space-y-3' : 'space-y-4'}>
      {visibleGroups.map((group) => {
        const allGroupItems = visibleItems.filter((i) => i.group === group.id);
        const primaryItems = allGroupItems.filter((i) => !i.secondary);
        const secondaryItems = allGroupItems.filter((i) => i.secondary);
        const hasActiveSecondary = secondaryItems.some((i) => i.key === activeTab);
        const showSecondary = collapsed || moreLookupOpen || hasActiveSecondary;
        const items = showSecondary ? allGroupItems : primaryItems;
        return (
          <div key={group.id} className="space-y-0.5">
            {!collapsed ? (
              <div className="relative z-10 px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.11em] text-blue-200/70">
                {group.label}
              </div>
            ) : (
              <div className="relative z-10 h-px bg-white/10 mx-1 my-1.5" />
            )}
            {items.map((item) => {
              const isActive = item.key === activeTab;
              const tipBadge = item.proLocked ? 'PRO' : isStaffOrAdmin ? item.code : undefined;
              return (
                <MotionSidebarTooltip key={item.key} enabled={collapsed} label={item.label} badge={tipBadge}>
                <button
                  ref={(el) => {
                    activeIndicator.registerItem(item.key)(el);
                    hoverHighlight.registerItem(item.key)(el);
                  }}
                  type="button"
                  onMouseEnter={() => {
                    hoverHighlight.onEnterItem(item.key);
                    onPrefetchTab?.(item.key);
                  }}
                  onTouchStart={() => onPrefetchTab?.(item.key)}
                  onClick={(e) => onSelectItem(item, e.currentTarget)}
                  data-active={isActive ? 'true' : 'false'}
                  title={collapsed ? item.label : undefined}
                  className={`relative z-10 group nlaws-pressable w-full flex items-center ${collapsed ? 'justify-center px-1.5 py-2' : 'justify-between gap-2 px-2.5 py-2'} rounded-xl text-left text-[13px] transition-colors duration-200 ${
                    isActive
                      ? 'text-white font-semibold'
                      : 'text-blue-100/85 hover:text-white font-medium'
                  }`}
                >
                  {collapsed ? (
                    <span className={`nlaws-icon-spring ${isActive ? 'text-white' : 'text-blue-200/80 group-hover:text-white'}`}>
                      <NavModuleIcon tabKey={item.key} className="w-[16px] h-[16px]" />
                    </span>
                  ) : (
                    <>
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className={`nlaws-icon-spring shrink-0 transition-colors ${isActive ? 'text-white' : 'text-blue-200/80 group-hover:text-white'}`}>
                          <NavModuleIcon tabKey={item.key} className="w-[15px] h-[15px]" />
                        </span>
                        <span className="nlaws-bounce-label truncate">{item.label}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        {item.proLocked && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold tracking-wide uppercase ${
                              isActive
                                ? 'bg-white/20 text-white'
                                : 'bg-blue-400/20 text-blue-100 border border-blue-300/25'
                            }`}
                            title="Tính năng thuộc gói NLUATSO Pro"
                          >
                            PRO
                          </span>
                        )}
                        {isStaffOrAdmin && (
                          <span className={`font-mono text-[9.5px] ${isActive ? 'text-blue-100' : 'text-blue-200/55'}`}>
                            {item.code}
                          </span>
                        )}
                      </span>
                    </>
                  )}
                </button>
                </MotionSidebarTooltip>
              );
            })}
            {!collapsed && group.id==='PHAN_TICH' && (['TTHC','DKDN'] as const).map(procSubTab=>
              <button key={procSubTab} type="button" className="relative z-10 flex min-h-11 w-full items-center gap-2 rounded-xl px-2.5 text-left text-[13px] text-blue-100 hover:bg-white/10"
                onClick={e=>{
                  const draft=visibleItems.find(i=>i.key==='draft');
                  if(!draft)return;
                  onSelectItem(draft,e.currentTarget);
                  window.dispatchEvent(new CustomEvent('nlaws-navigate-action',{detail:{tab:'draft',draftPreset:{subTab:'BUSINESS_REG',procSubTab}}}));
                }}>
                <NavModuleIcon tabKey="draft" className="h-4 w-4"/>{procSubTab==='TTHC'?'Thủ tục hành chính':'Đăng ký doanh nghiệp'}
              </button>)}
            {!collapsed && secondaryItems.length > 0 && (
              <button
                type="button"
                onClick={onToggleMoreLookup}
                className="relative z-10 w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-[11.5px] font-medium text-blue-200/75 hover:text-white hover:bg-white/[0.08] transition-colors"
              >
                <span>Công cụ mở rộng ({secondaryItems.length})</span>
                <span className="text-[10px]">{showSecondary ? '▴' : '▾'}</span>
              </button>
            )}
          </div>
        );
      })}
      </div>
    </div>
  );
}

interface AppShellProps {
  activeTab: NavTabKey;
  onSelectTab: (tab: NavTabKey) => void;
  onPrefetchTab?: (tab: NavTabKey) => void;
  onQuickSearch?: (query: string) => void;
  authUser: AuthUserProfile | null;
  isProUser?: boolean;
  currentPlanCode?: 'FREE' | 'PRO' | 'PRO_MAX';
  onProActivated?: () => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  uiConfig?: SiteUiConfig;
  children: React.ReactNode;
}

export function AppShell({
  activeTab,
  onSelectTab,
  onPrefetchTab,
  onQuickSearch,
  authUser,
  isProUser = false,
  currentPlanCode = 'FREE',
  onProActivated,
  onOpenLogin,
  onLogout,
  uiConfig,
  children
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeEverOpened, setUpgradeEverOpened] = useState(false);
  useEffect(() => {
    if (upgradeOpen) setUpgradeEverOpened(true);
  }, [upgradeOpen]);
  const [lockedFeatureLabel, setLockedFeatureLabel] = useState<string | undefined>(undefined);
  useEffect(() => {
    const onOpenUpgrade = (ev: Event) => {
      const detail = (ev as CustomEvent<{ feature?: string }>).detail;
      if (detail?.feature) setLockedFeatureLabel(detail.feature);
      setUpgradeOpen(true);
    };
    window.addEventListener('nlaws-open-upgrade-modal', onOpenUpgrade);
    return () => window.removeEventListener('nlaws-open-upgrade-modal', onOpenUpgrade);
  }, []);
  const [commandFilter, setCommandFilter] = useState('');
  const [commandIndex, setCommandIndex] = useState(0);
  const { tempo } = useNLawsMotionConfig();
  const tempoRef = useRef(tempo);
  tempoRef.current = tempo;
  const [globalQuery, setGlobalQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const globalSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [isDark, setIsDark] = useState(false);
  const [aiSpeedMode, setAiSpeedMode] = useState<GlobalAiSpeedMode>('auto');
  const [aiPersonaMode, setAiPersonaMode] = useState<GlobalAiPersonaMode>('AUTO');
  const [aiSocraticMode, setAiSocraticMode] = useState<boolean>(false);
  const [aiAuraActive, setAiAuraActive] = useState<boolean>(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [headerHelpOpen, setHeaderHelpOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [moreLookupOpen, setMoreLookupOpen] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem('nlaws_sidebar_collapsed') === '1') {
        setSidebarCollapsed(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('nlaws_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [lastToastMsg, setLastToastMsg] = useState<string>('');
  const [showAndroidBanner, setShowAndroidBanner] = useState(false);

  useEffect(() => {
    if (toastMsg) setLastToastMsg(toastMsg);
  }, [toastMsg]);

  const workspaceStageRef = useRef<HTMLElement | null>(null);
  const workspaceContentRef = useRef<HTMLDivElement | null>(null);
  const tabHeaderRef = useRef<HTMLDivElement | null>(null);
  const activeTabAnimRef = useRef<Animation | null>(null);
  const activeHeaderAnimRef = useRef<Animation | null>(null);
  const pendingLaunchModeRef = useRef<'left' | 'top' | 'bottom'>('left');
  const pendingOriginRef = useRef<{ x: number; y: number; hasCustom: boolean }>({
    x: 0,
    y: 0,
    hasCustom: false
  });

  // Animate UI–inspired order-aware directional slide + focus blur (WAAPI 60/120fps GPU, giữ nguyên Keep-Alive 100%, không animate khi mới tải trang)
  const prevAnimatedTabRef = useRef<NavTabKey>(activeTab);
  useIsomorphicLayoutEffect(() => {
    const prevTab = prevAnimatedTabRef.current;
    if (prevTab === activeTab) return;
    prevAnimatedTabRef.current = activeTab;
    const el = workspaceContentRef.current;
    if (!el || typeof window === 'undefined' || typeof el.animate !== 'function') return;

    const reducedMotion = Boolean(
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    // Compute tab direction (forward = +1, backward = -1) from mobile dock order or full NAV_ITEMS order
    const mode = pendingLaunchModeRef.current;
    const dockOrder: NavTabKey[] = ['search', 'rag', 'calculators', 'draft'];
    let direction = 1;
    if (mode === 'bottom') {
      const prevDockIdx = dockOrder.indexOf(prevTab);
      const nextDockIdx = dockOrder.indexOf(activeTab);
      if (prevDockIdx !== -1 && nextDockIdx !== -1) {
        direction = nextDockIdx >= prevDockIdx ? 1 : -1;
      }
    } else {
      const prevIdx = NAV_ITEMS.findIndex((item) => item.key === prevTab);
      const nextIdx = NAV_ITEMS.findIndex((item) => item.key === activeTab);
      if (prevIdx !== -1 && nextIdx !== -1) {
        direction = nextIdx >= prevIdx ? 1 : -1;
      }
    }

    try {
      activeTabAnimRef.current?.cancel();
      activeHeaderAnimRef.current?.cancel();
      if (reducedMotion) {
        activeTabAnimRef.current = el.animate(
          [{ opacity: 0.72 }, { opacity: 1 }],
          { duration: 100, easing: 'ease-out', fill: 'none' }
        );
      } else {
        const stageEl = workspaceStageRef.current;
        const stageW = stageEl?.clientWidth || el.clientWidth || 800;
        const stageH = stageEl?.clientHeight || el.clientHeight || 600;
        let originX = pendingOriginRef.current.x;
        let originY = pendingOriginRef.current.y;
        if (!pendingOriginRef.current.hasCustom) {
          if (mode === 'bottom') {
            originX = stageW * 0.5;
            originY = Math.min(stageH, window.innerHeight - 60);
          } else if (mode === 'top') {
            originX = stageW * 0.65;
            originY = 0;
          } else {
            originX = 0;
            originY = Math.min(stageH * 0.35, 220);
          }
        }
        pendingOriginRef.current.hasCustom = false;
        el.style.transformOrigin = `${Math.round(originX)}px ${Math.round(originY)}px`;

        const pullX = mode === 'left' ? -12 : direction * (mode === 'bottom' ? 8 : 6);
        const pullY = mode === 'bottom' ? 14 : mode === 'top' ? -10 : direction * 4;
        // Apple iOS-style smooth popup launch from clicked origin — runs in useLayoutEffect BEFORE paint (zero 1-frame flash)
        activeTabAnimRef.current = el.animate(
          [
            {
              offset: 0,
              opacity: 0,
              transform: `translate3d(${pullX}px, ${pullY}px, 0) scale3d(0.935, 0.935, 1)`
            },
            {
              offset: 0.36,
              opacity: 1,
              transform: `translate3d(${Math.round(pullX * 0.18)}px, ${Math.round(pullY * 0.18)}px, 0) scale3d(0.988, 0.988, 1)`
            },
            {
              offset: 1,
              opacity: 1,
              transform: 'translate3d(0, 0, 0) scale3d(1, 1, 1)'
            }
          ],
          {
            duration: Math.round(270 * tempoRef.current),
            easing: 'cubic-bezier(0.2, 0.9, 0.2, 1)',
            fill: 'none'
          }
        );
      }
    } catch {
      // Fallback im lặng nếu trình duyệt cũ không hỗ trợ WAAPI
    }
  }, [activeTab]);

  const triggerTabLaunch = (tab: NavTabKey, sourceEl?: HTMLElement | null) => {
    if (tab === activeTab) {
      onSelectTab(tab);
      return;
    }

    let mode: 'left' | 'top' | 'bottom' = 'left';
    if (sourceEl && typeof window !== 'undefined') {
      if (sourceEl.closest('header')) {
        mode = 'top';
      } else {
        mode = 'left';
      }
    }
    pendingLaunchModeRef.current = mode;
    if (sourceEl && workspaceStageRef.current && typeof sourceEl.getBoundingClientRect === 'function') {
      const btnRect = sourceEl.getBoundingClientRect();
      const stageRect = workspaceStageRef.current.getBoundingClientRect();
      const clampedX = Math.max(0, Math.min(stageRect.width, btnRect.left + btnRect.width / 2 - stageRect.left));
      const clampedY = Math.max(0, Math.min(stageRect.height, btnRect.top + btnRect.height / 2 - stageRect.top));
      pendingOriginRef.current = { x: clampedX, y: clampedY, hasCustom: true };
    } else {
      pendingOriginRef.current = { x: 0, y: 0, hasCustom: false };
    }

    startTransition(() => {
      onSelectTab(tab);
    });
  };

  const accountAnim = useAnimatedPresence(accountOpen, 150);

  const accountRef = useRef<HTMLDivElement | null>(null);
  const aiSettingsRef = useRef<HTMLDivElement | null>(null);
  const headerHelpRef = useRef<HTMLDivElement | null>(null);
  const workspaceScrollRef = useRef<HTMLDivElement | null>(null);
  usePcElasticOverscroll(workspaceScrollRef, workspaceContentRef);
  const toastTimerRef = useRef<number | null>(null);

  const isAdmin = authUser?.role === 'ADMIN';
  const isStaffOrAdmin = authUser?.role === 'ADMIN' || authUser?.role === 'STAFF';
  const canAccessPro = isStaffOrAdmin || Boolean(isProUser);
  const cfg = mergeSiteUiConfig(uiConfig || DEFAULT_SITE_UI_CONFIG);
  const resolvedGroups = NAV_GROUPS.map((g) => {
    const ov = cfg.navGroups?.[g.id];
    return {
      ...g,
      label: ov?.label?.trim() || g.label,
      shortLabel: ov?.shortLabel?.trim() || g.shortLabel
    };
  });
  const resolvedItems = NAV_ITEMS.map((i) => {
    const ov = cfg.modules?.[i.key];
    return {
      ...i,
      label: ov?.label?.trim() || i.label,
      description: ov?.description?.trim() || i.description
    };
  });
  const visibleGroups = resolvedGroups.filter((g) => !g.adminOnly || isAdmin || (g.staffAllowed && isStaffOrAdmin));
  const visibleItems = resolvedItems.filter((i) => !i.adminOnly || isAdmin || (i.staffAllowed && isStaffOrAdmin));
  const brandInitials = (cfg.branding.brandName || 'NL').slice(0, 2).toUpperCase();
  const accentColor = '#2563EB';

  const currentNav = visibleItems.find((i) => i.key === activeTab) || visibleItems[0];
  const currentGroup = visibleGroups.find((g) => g.id === currentNav.group) || visibleGroups[0];

  // Animate UI–inspired gliding spring indicator for Command Palette Hover
  const commandHover = useHoverHighlight<HTMLDivElement>();

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2400);
  };

  // Sync initial dark state with documentElement class applied by anti-flash script
  useEffect(() => {
    if (typeof document === 'undefined') return;
    setIsDark(document.documentElement.classList.contains('dark'));
    setAiSpeedMode(getGlobalAiSpeedMode());
    setAiPersonaMode(getGlobalAiPersonaMode());
    setAiSocraticMode(getGlobalAiSocraticMode());
    const onModeChange = (e: Event) => {
      const detail = (e as CustomEvent<GlobalAiSpeedMode>).detail;
      if (detail === 'fast' || detail === 'auto' || detail === 'deep') {
        setAiSpeedMode(detail);
      }
    };
    const onPersonaChange = (e: Event) => {
      const detail = (e as CustomEvent<GlobalAiPersonaMode>).detail;
      if (detail === 'AUTO' || detail === 'EXPERT' || detail === 'LECTURER') {
        setAiPersonaMode(detail);
      }
    };
    const onSocraticChange = (e: Event) => {
      setAiSocraticMode(Boolean((e as CustomEvent<boolean>).detail));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAiSettingsOpen(false);
        setHeaderHelpOpen(false);
      }
    };
    const onOpenProModal = (e: Event) => {
      const feature = (e as CustomEvent<string | undefined>).detail;
      setLockedFeatureLabel(feature || undefined);
      setUpgradeOpen(true);
    };
    let auraPulseTimer: ReturnType<typeof setTimeout> | null = null;
    const onAiActivity = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>).detail;
      if (auraPulseTimer) {
        clearTimeout(auraPulseTimer);
        auraPulseTimer = null;
      }
      setAiAuraActive(Boolean(detail?.active));
    };
    const onModeChangeWithAura = (e: Event) => {
      onModeChange(e);
      setAiAuraActive(true);
      if (auraPulseTimer) clearTimeout(auraPulseTimer);
      auraPulseTimer = setTimeout(() => setAiAuraActive(false), 1400);
    };
    window.addEventListener('nlaws-ai-mode-change', onModeChangeWithAura);
    window.addEventListener('nlaws-ai-activity', onAiActivity);
    window.addEventListener('nlaws-ai-persona-change', onPersonaChange);
    window.addEventListener('nlaws-ai-socratic-change', onSocraticChange);
    window.addEventListener('nlaws-open-pro-modal', onOpenProModal);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      if (auraPulseTimer) clearTimeout(auraPulseTimer);
      window.removeEventListener('nlaws-ai-mode-change', onModeChangeWithAura);
      window.removeEventListener('nlaws-ai-activity', onAiActivity);
      window.removeEventListener('nlaws-ai-persona-change', onPersonaChange);
      window.removeEventListener('nlaws-ai-socratic-change', onSocraticChange);
      window.removeEventListener('nlaws-open-pro-modal', onOpenProModal);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Show compact Android APK banner on Android mobile browsers only (auto-hidden inside NLUATSO Android WebView)
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof window === 'undefined') return;
    const ua = navigator.userAgent || '';
    const isAndroid = /Android/i.test(ua);
    const isInAppWebView = /\bwv\b|NLawsAndroid/i.test(ua);
    const dismissed = window.sessionStorage?.getItem('nlaws_android_banner_dismissed') === '1';
    if (isAndroid && !isInAppWebView && !dismissed) {
      setShowAndroidBanner(true);
    }
  }, []);

  // Chỉ tài khoản Pro & Admin/Staff được tùy chỉnh tốc độ AI; Khách & Free mặc định Nhanh; khi đã là Pro tự chuyển về Tự động
  useEffect(() => {
    if (!canAccessPro && aiSpeedMode !== 'fast') {
      setAiSpeedMode('fast');
      setGlobalAiSpeedMode('fast', false);
    } else if (canAccessPro && aiSpeedMode === 'fast' && !hasManualProAiSpeedChoice()) {
      setAiSpeedMode('auto');
      setGlobalAiSpeedMode('auto', false);
    }
  }, [canAccessPro, aiSpeedMode]);

  // Reset independent workspace scroll on desktop when switching modules
  useEffect(() => {
    setHeaderHelpOpen(false);
    setAiSettingsOpen(false);
    if (workspaceScrollRef.current) {
      workspaceScrollRef.current.scrollTo({ top: 0 });
    }
  }, [activeTab]);

  // Mobile drawer scroll lock is managed directly by MotionNavDrawer

  // Global keyboard shortcuts: Ctrl+K / Cmd+K for Quick Command Popup, Esc to close popups
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
        setCommandFilter('');
        setCommandIndex(0);
      } else if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        !(document.activeElement as HTMLElement | null)?.isContentEditable
      ) {
        e.preventDefault();
        globalSearchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setCommandOpen(false);
        setAccountOpen(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close Account Popup when clicking outside
  useEffect(() => {
    if (!accountOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [accountOpen]);

  const toggleTheme = (event?: React.MouseEvent<HTMLElement>) => {
    const nextDark = !isDark;
    triggerThemeViewTransition(event, () => {
      setIsDark(nextDark);
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('dark', nextDark);
      }
      try {
        window.localStorage.setItem('nlaws_theme', nextDark ? 'dark' : 'light');
      } catch {
        // Ignore storage quota errors
      }
    });
    showToast(nextDark ? 'Đã bật giao diện tối (Dark Mode)' : 'Đã chuyển sang giao diện sáng (Light Mode)');
  };

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalQuery.trim()) return;
    if (onQuickSearch) {
      onQuickSearch(globalQuery.trim());
    } else {
      onSelectTab('search');
    }
    setMobileMenuOpen(false);
    setMobileSearchOpen(false);
  };

  const filteredCommandItems = visibleItems.filter((item) => {
    const q = commandFilter.trim().toLowerCase();
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      (isStaffOrAdmin && item.code.toLowerCase().includes(q)) ||
      item.description.toLowerCase().includes(q)
    );
  });

  const renderSidebarContent = (collapsed = false) => (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#0B2358] via-[#0F2F73] to-[#0A1F4D] text-white border-r border-blue-400/15">
      {/* Brand block on mobile drawer */}
      <div className="lg:hidden px-4 h-14 flex items-center justify-between border-b border-white/10 bg-[#081A42]/50">
        <div className="flex items-center gap-2.5">
          <span className="h-8 w-8 rounded-lg overflow-hidden ring-1 ring-white/20 shrink-0">
            <img src="/nluatso-logo.png" alt={cfg.branding.brandName} className="w-full h-full object-cover" />
          </span>
          <div>
            <div className="text-[15px] font-bold tracking-[-0.02em] text-white leading-tight">{cfg.branding.brandName}</div>
            <div className="text-[11px] text-blue-200/80">{cfg.branding.brandTagline}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="h-8 w-8 rounded-lg text-blue-200 hover:bg-white/10 hover:text-white flex items-center justify-center"
          aria-label="Đóng menu"
        >
          ✕
        </button>
      </div>

      {/* Desktop Mini-Sidebar Header (Lucian #417 label melt) */}
      <div className={`hidden lg:flex items-center shrink-0 ${collapsed ? 'justify-center px-2 pt-3.5 pb-1.5' : 'justify-between px-4 pt-3.5 pb-1.5'}`}>
        <span className="u417-lb text-[10.5px] font-semibold uppercase tracking-[0.12em] text-blue-200/65 truncate">
          {collapsed ? '—' : 'Danh mục hệ thống'}
        </span>
      </div>

      {/* Navigation Groups — Deep Sapphire Rail with Animate UI Gliding Active Pill & Magnetic Hover */}
      <SidebarNavGroups
        collapsed={collapsed}
        activeTab={activeTab}
        visibleGroups={visibleGroups}
        visibleItems={visibleItems}
        moreLookupOpen={moreLookupOpen}
        onToggleMoreLookup={() => setMoreLookupOpen((v) => !v)}
        authUser={authUser}
        canAccessPro={canAccessPro}
        isStaffOrAdmin={isStaffOrAdmin}
        onPrefetchTab={onPrefetchTab}
        onSelectItem={(item, sourceEl) => {
          if (item.authRequired && !authUser) {
            setMobileMenuOpen(false);
            onOpenLogin();
            return;
          }
          if (item.proLocked && !canAccessPro) {
            setLockedFeatureLabel(item.label);
            setUpgradeOpen(true);
            setMobileMenuOpen(false);
            return;
          }
          triggerTabLaunch(item.key, sourceEl);
          setMobileMenuOpen(false);
        }}
      />

      {/* Sapphire Sidebar Footer — gọn 1 hàng duy nhất */}
      {!collapsed && (
        <div className="px-3.5 py-2.5 border-t border-white/10 bg-[#081A42]/60 flex items-center justify-between gap-2 pb-[max(0.625rem,env(safe-area-inset-bottom))] lg:pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <LiquidButton
              type="button"
              onClick={() => {
                setLockedFeatureLabel(undefined);
                setUpgradeOpen(true);
                setMobileMenuOpen(false);
              }}
              className="px-2.5 py-1 rounded-lg bg-blue-500/30 hover:bg-blue-500/45 text-blue-100 border border-blue-300/25 font-semibold text-[11px] transition-colors shrink-0"
            >
              Gói Pro
            </LiquidButton>
            <a
              href={ANDROID_APK_DOWNLOAD_URL}
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-blue-200/85 hover:text-white font-medium text-[11px] truncate transition-colors"
            >
              Android (.apk)
            </a>
          </div>
          <span className="font-mono text-[10px] text-blue-200/70 shrink-0">{NLAWS_APP_VERSION}</span>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col overflow-x-clip nlaws-canvas-grid text-slate-900 dark:text-slate-100">
      <div
        aria-hidden="true"
        className="nlaws-ambient-aura"
        data-ai-active={aiAuraActive ? 'true' : 'false'}
        data-ai-mode={aiSpeedMode}
      />
      {/* OPTIONAL LIVE ANNOUNCEMENT BANNER */}
      <HeaderPullToRefresh />
      {cfg.announcement.enabled && cfg.announcement.text.trim() && (
        <div
          className={`shrink-0 px-4 py-2 text-center text-xs font-semibold flex flex-wrap items-center justify-center gap-2 ${
            cfg.announcement.tone === 'warning'
              ? 'bg-amber-500 text-slate-950'
              : cfg.announcement.tone === 'success'
                ? 'bg-emerald-600 text-white'
                : 'text-white'
          }`}
          style={cfg.announcement.tone === 'info' ? { backgroundColor: accentColor } : undefined}
        >
          <span>{cfg.announcement.text}</span>
          {cfg.announcement.linkUrl && (
            <a
              href={cfg.announcement.linkUrl}
              target="_blank"
              rel="noreferrer"
              className="underline font-bold hover:opacity-90"
            >
              {cfg.announcement.linkText || 'Xem chi tiết ↗'}
            </a>
          )}
        </div>
      )}

      {/* SMART ANDROID APP BANNER (Only on Android browsers, hidden inside NLUATSO App) */}
      {showAndroidBanner && (
        <div className="lg:hidden shrink-0 bg-[#070B14] text-white px-3 py-2 border-b border-blue-500/30 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-6 w-6 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M17.6 9.48l1.84-3.18a.48.48 0 00-.18-.65.48.48 0 00-.65.18l-1.87 3.23A11.43 11.43 0 0012 8.1c-1.7 0-3.3.36-4.74.96L5.39 5.83a.48.48 0 00-.65-.18.48.48 0 00-.18.65L6.4 9.48C3.3 11.16 1.24 14.3 1 18h22c-.24-3.7-2.3-6.84-5.4-8.52zM7.5 14.75a1 1 0 110-2 1 1 0 010 2zm9 0a1 1 0 110-2 1 1 0 010 2z" />
              </svg>
            </span>
            <span className="truncate font-semibold text-[11.5px]">Cài app NLUATSO cho Android</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={ANDROID_APK_DOWNLOAD_URL}
              className="nlaws-text-bounce px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-bold"
            >
              Tải .apk
            </a>
            <button
              type="button"
              onClick={() => {
                setShowAndroidBanner(false);
                try {
                  window.sessionStorage?.setItem('nlaws_android_banner_dismissed', '1');
                } catch {
                  // ignore storage errors
                }
              }}
              aria-label="Đóng gợi ý tải ứng dụng"
              className="h-6 w-6 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center text-xs"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* TOP SOFT GLASS HEADER (2026 Editorial — Minimal PC Topbar & Slim Mobile Bar) */}
      <header className="nlaws-mobile-chrome-header sticky top-0 lg:static shrink-0 z-30 nlaws-glass-header border-b border-slate-900/[0.05] dark:border-white/[0.07] shadow-[0_4px_20px_-14px_rgba(15,47,115,0.12)]">
        <div className="h-[52px] px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4">
          {/* Left: Hamburger + Brand Logo */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden h-9 w-9 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-white/[0.10] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.10] flex items-center justify-center"
              aria-label="Mở danh mục tính năng"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            <button
              type="button"
              onClick={() => onSelectTab('search')}
              className="flex items-center gap-2 text-left group"
            >
              <span className="h-7 w-7 rounded-lg overflow-hidden ring-1 ring-slate-900/10 dark:ring-white/15 shrink-0">
                <img src="/nluatso-logo.png" alt={cfg.branding.brandName} className="w-full h-full object-cover" />
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[15.5px] font-extrabold tracking-[-0.025em] text-slate-900 dark:text-white">
                    {cfg.branding.brandName}
                  </span>
                  {cfg.branding.brandBadge && (
                    <span className="hidden sm:inline-block px-2 py-0.5 rounded-full bg-blue-600/10 dark:bg-blue-400/15 text-[#1D4ED8] dark:text-blue-300 text-[10px] font-semibold">
                      {cfg.branding.brandBadge}
                    </span>
                  )}
                </div>
                <div className="hidden sm:block text-[10px] text-slate-500 dark:text-slate-400">{cfg.branding.brandTagline}</div>
              </div>
            </button>
          </div>

          {/* Center: Soft Glass Pill Quick Search + Ctrl+K Trigger (Desktop/Tablet) */}
          <form onSubmit={handleGlobalSearch} className="hidden md:block flex-1 min-w-0 max-w-lg mx-auto">
            <div className="relative group flex items-center">
              <svg
                className="w-4 h-4 text-slate-400 group-focus-within:text-blue-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none transition-colors"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z" />
              </svg>
              <input
                ref={globalSearchInputRef}
                value={globalQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder={searchFocused ? cfg.branding.searchPlaceholder : ''}
                aria-label={cfg.branding.searchPlaceholder}
                className="w-full rounded-full border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#0F172A] focus:bg-white dark:focus:bg-[#1E293B] focus:border-blue-500 focus:ring-2 focus:ring-blue-500/25 shadow-sm pl-10 pr-24 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
              {!globalQuery && !searchFocused && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-10 right-24 top-1/2 -translate-y-1/2 truncate text-xs text-slate-400 dark:text-slate-500"
                >
                  Tìm nhanh:{' '}
                  <RotatingText
                    words={[
                      'Luật Đất đai 2024 · Điều 138',
                      'Nghị định 168/2024 · Phạt giao thông',
                      'Luật BHXH 2024 · Đóng 15 năm',
                      'Bộ luật Lao động · Trợ cấp thôi việc'
                    ]}
                    intervalMs={3600}
                    className="text-slate-500 dark:text-slate-400 font-medium"
                  />
                </span>
              )}
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {!globalQuery ? (
                  <MagneticWrap>
                    <ParticleIconButton
                      type="button"
                      particleColor="#2563EB"
                      onClick={() => {
                        setCommandOpen(true);
                        setCommandFilter('');
                      }}
                      title="Mở bảng điều hướng nhanh (Ctrl+K)"
                      className="inline-flex items-center justify-center h-6 px-2 rounded-full bg-slate-900/[0.04] dark:bg-white/[0.07] hover:bg-blue-600/12 dark:hover:bg-blue-500/20 text-slate-500 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-200 text-[10.5px] font-mono font-semibold"
                    >
                      Ctrl+K
                    </ParticleIconButton>
                  </MagneticWrap>
                ) : (
                  <button
                    type="submit"
                    className="nlaws-pressable px-3 py-1 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-semibold"
                  >
                    Tìm
                  </button>
                )}
              </div>
            </div>
          </form>

          {/* Right: Mobile Search Trigger + Theme Toggle + Plan/Avatar Account */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              aria-label="Tìm kiếm nhanh văn bản"
              className={`md:hidden h-9 w-9 rounded-xl flex items-center justify-center transition ${
                mobileSearchOpen
                  ? 'bg-blue-600/12 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 ring-1 ring-blue-500/30'
                  : 'bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-white/[0.10] text-slate-700 dark:text-slate-200'
              }`}
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z" />
              </svg>
            </button>

            {/* Lucian #219 Compact Circular-Reveal Dark Mode Toggle */}
            <LucianThemeToggle isDark={isDark} onToggle={(e) => toggleTheme(e)} />

            {!authUser ? (
              <LiquidButton
                type="button"
                onClick={onOpenLogin}
                aria-label="Đăng nhập"
                title="Đăng nhập"
                className="group h-9 w-9 p-0 rounded-xl flex items-center justify-center bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-[0_2px_8px_-2px_rgba(37,99,235,0.5)] shrink-0"
              >
                <svg
                  className="w-[18px] h-[18px]"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                  <g className="transition-transform duration-200 group-hover:translate-x-0.5">
                    <polyline points="10 17 15 12 10 7" />
                    <line x1="15" y1="12" x2="3" y2="12" />
                  </g>
                </svg>
              </LiquidButton>
            ) : (
              <div className="relative" ref={accountRef}>
                <button
                  type="button"
                  onClick={() => setAccountOpen((o) => !o)}
                  className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-saas"
                >
                  <span
                    className={`h-7 w-7 rounded-lg text-white text-xs font-bold flex items-center justify-center ${
                      isAdmin
                        ? 'bg-[#2563EB]'
                        : authUser.role === 'STAFF'
                          ? 'bg-[#353942]'
                          : 'bg-[#52504B]'
                    }`}
                  >
                    {isAdmin ? 'AD' : authUser.role === 'STAFF' ? 'ST' : (authUser.displayName || authUser.username).slice(0, 2).toUpperCase()}
                  </span>
                  <div className="hidden md:block text-left">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-navy-900 dark:text-slate-100 leading-tight">
                      <span>{authUser.displayName}</span>
                      {isProUser && (
                        <span className="px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 text-[9px] font-extrabold uppercase tracking-wide leading-none shadow-sm">
                          PRO
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      @{authUser.username}{isStaffOrAdmin ? ` • ${authUser.role}` : ''}
                    </div>
                  </div>
                  {isProUser && (
                    <span className="md:hidden px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 text-[9px] font-extrabold uppercase tracking-wide leading-none">
                      PRO
                    </span>
                  )}
                </button>

                {accountAnim.mounted && (
                  <>
                    <div
                      className={`fixed inset-0 z-30 bg-transparent ${accountAnim.phase === 'enter' ? '' : 'pointer-events-none'}`}
                      onClick={() => setAccountOpen(false)}
                    />
                    <div className={`fixed left-3 right-3 top-[68px] sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-64 rounded-xl nlaws-soft-glass-float p-2 z-50 text-xs space-y-1 ${accountAnim.phase === 'enter' ? 'nlaws-popover-enter' : 'nlaws-popover-exit pointer-events-none'}`}>
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 font-bold text-navy-900 dark:text-white truncate">
                          <span className="truncate">{authUser.displayName}</span>
                          {isProUser && (
                            <span className="px-1.5 py-0.5 rounded bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 text-[9px] font-extrabold uppercase tracking-wide leading-none shrink-0">
                              PRO
                            </span>
                          )}
                        </p>
                        {isStaffOrAdmin ? (
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                              isAdmin ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {authUser.role}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-700">
                            Thành viên
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">@{authUser.username}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTab('workspace');
                        setAccountOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-slate-700 dark:text-slate-200"
                    >
                      Hồ sơ nghiên cứu cá nhân{isStaffOrAdmin ? ' (H)' : ''}
                    </button>
                    {isStaffOrAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTab('admin');
                          setAccountOpen(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-slate-700 dark:text-slate-200"
                      >
                        {isAdmin ? 'Quản trị kho luật (Admin CMS)' : 'Biên tập kho luật (Phân hệ T)'}
                      </button>
                    )}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTab('design-system');
                          setAccountOpen(false);
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-slate-700 dark:text-slate-200"
                      >
                        Hệ thống giao diện (UI Kit)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        toggleTheme(e);
                        setAccountOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 font-medium text-slate-700 dark:text-slate-200"
                    >
                      <span>Giao diện hiển thị</span>
                      <span className="text-[11px] font-bold text-blue-600 dark:text-amber-300">
                        {isDark ? 'Tối (Dark)' : 'Sáng (Light)'}
                      </span>
                    </button>
                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setAccountOpen(false);
                          onLogout();
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-50 font-bold text-rose-700"
                      >
                        Đăng xuất
                      </button>
                    </div>
                  </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Expandable Full-Width Mobile Search Bar */}
        <AnimatedCollapse open={mobileSearchOpen} className="md:hidden">
          <form
            onSubmit={handleGlobalSearch}
            className="px-3 pb-3 pt-1 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-[#0d1526]"
          >
            <div className="relative">
              <svg
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z" />
              </svg>
              <input
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder="Nhập số hiệu, tên luật hoặc từ khóa..."
                autoFocus
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:bg-white focus:border-blue-500 pl-9 pr-16 py-2.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-[11px] font-bold"
              >
                Tìm
              </button>
            </div>
          </form>
        </AnimatedCollapse>
        <ScrollProgressBar scrollContainerRef={workspaceScrollRef} />
      </header>

      {/* BODY: SIDEBAR + MAIN CONTENT (cuộn độc lập trên PC, cuộn tự nhiên trên Mobile) */}
      <div className="flex-1 flex min-h-0 lg:overflow-hidden">
        {/* Desktop Persistent Sidebar — Lucian #417 Collapsible Rail + Animate UI Spring Pill */}
        <aside
          id="nlaws-desktop-sidebar"
          aria-label="Thanh điều hướng chính"
          className={`hidden lg:flex lg:flex-col lg:shrink-0 lg:h-full u417-wrap${sidebarCollapsed ? ' is-rail' : ''}`}
        >
          <div className="flex flex-col h-full w-full overflow-hidden">
            {renderSidebarContent(sidebarCollapsed)}
          </div>
          <button
            type="button"
            className="u417-tg"
            aria-controls="nlaws-desktop-sidebar"
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            title={sidebarCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            onClick={toggleSidebarCollapsed}
          >
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M7.5 2.5 4 6l3.5 3.5" />
            </svg>
          </button>
        </aside>

        {/* Mobile / Tablet Slide-over Sidebar — Animate UI MotionNavDrawer spring panel */}
        <MotionNavDrawer open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)}>
          {renderSidebarContent()}
        </MotionNavDrawer>

        {/* Main Workspace + Footer — cuộn độc lập trên PC */}
        <div
          ref={workspaceScrollRef}
          className="nlaws-scroll-pane relative flex-1 flex flex-col min-w-0 lg:h-full lg:overflow-y-auto lg:overscroll-contain"
        >
          <main ref={workspaceStageRef} className={`nlaws-journey-content relative z-10 flex-1 w-full mx-auto overflow-x-clip ${activeTab === 'rag' ? 'pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:pb-4 max-w-[1840px] px-2 sm:px-3 lg:px-3.5 py-1.5 sm:py-3' : 'pb-[max(1rem,env(safe-area-inset-bottom))] lg:pb-6 max-w-[1640px] px-2.5 sm:px-4 lg:px-5 py-2 sm:py-4'}`}>
            <div
              ref={workspaceContentRef}
              className={activeTab === 'rag' ? 'space-y-2 sm:space-y-3' : 'space-y-2.5 sm:space-y-5'}
            >
            {/* Structured Modern SaaS Slim 1-Line Module Header */}
            <TiltSpotlightCard tilt={false} spotlight={true} className={`nlaws-mobile-chrome-banner group rounded-none sm:rounded-2xl bg-transparent sm:bg-white dark:sm:bg-[#131C31] px-0.5 sm:px-5 py-1 sm:py-3.5 shadow-none sm:shadow-sm border-0 sm:border sm:border-slate-200/80 dark:sm:border-white/[0.08] flex items-center justify-between gap-2.5 sm:gap-3 ${activeTab === 'rag' ? 'hidden' : ''}`}>
              <div ref={tabHeaderRef} className="min-w-0 flex-1 flex items-center gap-3">
                <span className="h-8 w-8 sm:h-10 sm:w-10 rounded-xl bg-gradient-to-br from-[#1D4ED8] to-[#2563EB] text-white flex items-center justify-center shadow-[0_4px_12px_-4px_rgba(37,99,235,0.45)] shrink-0">
                  <NavModuleIcon tabKey={currentNav.key} className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <MotionBreadcrumb
                    className={activeTab === 'search' ? "mb-0.5 flex" : "mb-0.5 hidden sm:flex"}
                    items={[
                      {
                        id: 'root',
                        label: cfg.branding.brandName,
                        onClick: (el) => triggerTabLaunch('search', el)
                      },
                      {
                        id: currentGroup.id,
                        label: currentGroup.shortLabel,
                        onClick: (el) => triggerTabLaunch(currentGroup.defaultTab, el)
                      },
                      {
                        id: currentNav.key,
                        label: currentNav.label
                      }
                    ]}
                  />
                  <div className="flex items-center gap-2">
                    <h1 className="text-[17px] sm:text-[20px] font-extrabold text-[#0F2350] dark:text-white tracking-[-0.02em] truncate">
                      {currentNav.label}
                    </h1>
                {isStaffOrAdmin && <Badge tone="navy">{currentNav.code}</Badge>}
                <div ref={headerHelpRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-label="Thông tin phân mục"
                    aria-expanded={headerHelpOpen}
                    title={currentNav.description || currentGroup.label}
                    onClick={() => setHeaderHelpOpen((v) => !v)}
                    className={`h-8 w-8 sm:h-6 sm:w-6 rounded-full text-[11px] font-bold flex items-center justify-center transition ${
                      headerHelpOpen
                        ? 'bg-[#2563EB] text-white border-[#182230]'
                        : 'bg-blue-50/80 dark:bg-slate-800 text-blue-600 dark:text-slate-300 hover:bg-blue-100/80'
                    }`}
                  >
                    ?
                  </button>
                  <MotionAnchoredPopover
                    open={headerHelpOpen}
                    onClose={() => setHeaderHelpOpen(false)}
                    anchorRef={headerHelpRef}
                    placement="bottom-start"
                    width={320}
                    ariaLabel="Thông tin phân mục"
                    className="p-3.5 space-y-1.5"
                  >
                    <div className="text-[10.5px] font-semibold text-slate-400">
                      {cfg.branding.brandName} / {currentGroup.label} / <span className="text-blue-600 dark:text-blue-300">{currentNav.label}</span>
                    </div>
                    {currentNav.description && (
                      <p className="text-[11.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                        {currentNav.description}
                      </p>
                    )}
                  </MotionAnchoredPopover>
                </div>
                  </div>
                </div>
              </div>

              {(['rag', 'irac', 'debate', 'draft', 'review', 'workspace'] as NavTabKey[]).includes(activeTab) && (
                <div ref={aiSettingsRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-label="Cài đặt AI"
                    aria-expanded={aiSettingsOpen}
                    title="Cài đặt chế độ AI"
                    onClick={() => setAiSettingsOpen((v) => !v)}
                    className={`h-10 w-10 sm:h-8 sm:w-8 rounded-xl sm:rounded-lg flex items-center justify-center transition-[background-color,color,transform] duration-150 ${
                      aiSettingsOpen
                        ? 'bg-[#2563EB] text-white border-[#182230] shadow-sm'
                        : 'bg-slate-100/90 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-600'
                    }`}
                  >
                    <svg className={`h-4 w-4 transition-transform duration-200 ${aiSettingsOpen ? 'rotate-45' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </button>

                  <MotionAnchoredPopover
                    open={aiSettingsOpen}
                    onClose={() => setAiSettingsOpen(false)}
                    anchorRef={aiSettingsRef}
                    placement="bottom-end"
                    width={320}
                    ariaLabel="Cài đặt chế độ AI"
                    className="p-3.5 space-y-3"
                  >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            Chế độ AI
                          </span>
                          {!canAccessPro && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400/25 text-amber-800 dark:text-amber-300 text-[9.5px] font-extrabold border border-amber-400/40">
                              PRO
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'fast', label: 'Nhanh', hint: 'Gọn & nhanh nhất (~2x)' },
                              { id: 'auto', label: 'Tự động', hint: 'Tự cân độ khó câu hỏi' },
                              { id: 'deep', label: 'Chuyên sâu', hint: 'Đầy đủ + tra cứu mở rộng' }
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              title={opt.hint}
                              onClick={() => {
                                if (opt.id !== 'fast' && !canAccessPro) {
                                  setAiSettingsOpen(false);
                                  setLockedFeatureLabel('Chế độ AI Tự động / Chuyên sâu');
                                  setUpgradeOpen(true);
                                  return;
                                }
                                setAiSpeedMode(opt.id);
                                setGlobalAiSpeedMode(opt.id, canAccessPro);
                              }}
                              className={`px-2 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap transition-[background-color,color,border-color,transform] duration-150 border text-center ${
                                aiSpeedMode === opt.id
                                  ? 'bg-[#2563EB] text-white border-[#182230] shadow-sm'
                                  : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                              }`}
                            >
                              <span>{opt.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeTab === 'rag' && (
                        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Kiểu trả lời (Trợ lý NLaws)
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
                                    setAiPersonaMode(item.id);
                                    setGlobalAiPersonaMode(item.id);
                                  }}
                                  className={`px-2 py-1.5 rounded-xl text-[11px] font-bold transition border text-center ${
                                    aiPersonaMode === item.id
                                      ? 'bg-navy-900 text-white border-navy-900 shadow-sm'
                                      : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-navy-400'
                                  }`}
                                >
                                  {item.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {aiPersonaMode !== 'EXPERT' && (
                            <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-200/80 dark:border-violet-800/60 bg-violet-50/60 dark:bg-violet-950/30 px-2.5 py-2 select-none">
                              <div>
                                <div className="text-[11px] font-bold text-violet-900 dark:text-violet-200">
                                  Gợi mở Socratic
                                </div>
                                <div className="text-[10px] text-violet-700/80 dark:text-violet-300/80">
                                  Đặt câu hỏi gợi mở tư duy thay vì chỉ đưa đáp án
                                </div>
                              </div>
                              <AnimatedSwitch
                                checked={aiSocraticMode}
                                ariaLabel="Bật hoặc tắt chế độ Gợi mở Socratic"
                                onCheckedChange={(checked) => {
                                  setAiSocraticMode(checked);
                                  setGlobalAiSocraticMode(checked);
                                }}
                              />
                            </div>
                          )}
                        </div>
                      )}
                  </MotionAnchoredPopover>
                </div>
              )}
            </TiltSpotlightCard>

            {/* Active Module View */}
            <div>{children}</div>
            </div>
          </main>

          {!mobileMenuOpen && (
            <div className="fixed inset-x-0 bottom-0 z-40 px-3.5 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-1 pointer-events-none lg:hidden">
              <nav
                aria-label="Điều hướng nhanh"
                className="nlaws-journeys pointer-events-auto mx-auto max-w-[420px] grid grid-cols-5 items-center rounded-full p-1.5 bg-white/72 dark:bg-slate-900/72 backdrop-blur-2xl backdrop-saturate-150 border border-white/75 dark:border-white/12 shadow-[0_10px_32px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.7)] dark:shadow-[0_10px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] text-slate-600 dark:text-slate-300"
              >
                {([['search','Tra cứu'],['rag','Hỏi AI'],['draft','Soạn/Sửa'],['workspace','Hồ sơ']] as const).map(([key,label])=>{
                  const isActive = activeTab===key || (key==='draft' && activeTab==='review');
                  return (
                    <button
                      type="button"
                      key={key}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative z-10 flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-semibold transition-colors duration-200 ${
                        isActive ? 'text-slate-950 dark:text-white' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                      onClick={e=>triggerTabLaunch(key,e.currentTarget)}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="nlaws-mobile-bottom-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }}
                          className="absolute inset-0 -z-10 rounded-full bg-slate-900/[0.08] dark:bg-white/[0.14] shadow-[inset_0_1px_1px_rgba(255,255,255,0.85)] dark:shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]"
                        />
                      )}
                      <NavModuleIcon tabKey={key} className="h-[19px] w-[19px]"/>
                      <span>{label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="relative z-10 flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors"
                  onClick={()=>setMobileMenuOpen(true)}
                >
                  <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">{[5,12,19].map(x=><circle key={x} cx={x} cy={12} r="2"/>)}</svg>
                  <span>Thêm</span>
                </button>
              </nav>
            </div>
          )}
          {/* ULTRA-COMPACT 1-ROW FOOTER */}
          <footer className={`relative z-10 mt-1 border-t border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#0B1120] pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-2.5 ${activeTab === 'rag' ? 'hidden lg:block' : ''}`}>
            <div className="max-w-[1640px] mx-auto px-3.5 sm:px-5 pt-2.5 lg:pr-14 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
              <div className="flex flex-wrap lg:flex-nowrap items-center gap-x-2 gap-y-1.5 min-w-0">
                <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                  {cfg.footer.copyright} · {cfg.footer.rightBadge}
                </span>
                <span className="hidden lg:inline text-slate-300 dark:text-slate-700" aria-hidden="true">|</span>
                <Link href="/dieu-khoan" className="nlaws-text-bounce px-2 py-0.5 rounded-md bg-slate-100/80 dark:bg-slate-800/70 hover:text-[#1D4ED8] dark:hover:text-blue-400 whitespace-nowrap">
                  Điều khoản
                </Link>
                <Link href="/bao-mat" className="nlaws-text-bounce px-2 py-0.5 rounded-md bg-slate-100/80 dark:bg-slate-800/70 hover:text-[#1D4ED8] dark:hover:text-blue-400 whitespace-nowrap">
                  Bảo mật
                </Link>
                <a href="https://vbpl.vn/TW/Pages/Home.aspx" target="_blank" rel="noreferrer" className="nlaws-text-bounce px-2 py-0.5 rounded-md bg-slate-100/80 dark:bg-slate-800/70 hover:text-[#1D4ED8] dark:hover:text-blue-400 whitespace-nowrap">
                  vbpl.vn ↗
                </a>
                {cfg.footer.zaloUrl && (
                  <a href={cfg.footer.zaloUrl} target="_blank" rel="noreferrer" className="nlaws-text-bounce px-2 py-0.5 rounded-md bg-blue-50/90 dark:bg-blue-500/15 font-medium text-[#1E40AF] dark:text-blue-300 whitespace-nowrap">
                    Zalo ↗
                  </a>
                )}
                <a href={`mailto:${cfg.footer.supportEmail}`} className="nlaws-text-bounce px-2 py-0.5 rounded-md bg-blue-50/90 dark:bg-blue-500/15 font-medium text-[#1E40AF] dark:text-blue-300 whitespace-nowrap">
                  {cfg.footer.supportEmail}
                </a>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={ANDROID_APK_DOWNLOAD_URL}
                  className="lg:hidden shrink-0 nlaws-text-bounce inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-blue-300 ring-1 ring-blue-200/80 dark:ring-blue-400/30 font-semibold text-[10.5px]"
                >
                  <svg className="w-3 h-3 text-emerald-600 dark:text-emerald-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M17.6 9.48l1.84-3.18a.48.48 0 00-.18-.65.48.48 0 00-.65.18l-1.87 3.23A11.43 11.43 0 0012 8.1c-1.7 0-3.3.36-4.74.96L5.39 5.83a.48.48 0 00-.65-.18.48.48 0 00-.18.65L6.4 9.48C3.3 11.16 1.24 14.3 1 18h22c-.24-3.7-2.3-6.84-5.4-8.52zM7.5 14.75a1 1 0 110-2 1 1 0 010 2zm9 0a1 1 0 110-2 1 1 0 010 2z" />
                  </svg>
                  Android (.apk)
                </a>
                <span className="hidden sm:inline font-mono text-[10px] text-slate-400/90">{NLAWS_APP_VERSION}</span>
              </div>
            </div>
          </footer>
        </div>
      </div>

      {/* QUICK COMMAND PALETTE POPUP (Ctrl+K / Cmd+K) — Crisp dim sibling + frosted glass box */}
      <AnimatePresence>
      {commandOpen && (
        <div
          className="fixed inset-0 z-[88] flex items-start justify-center pt-[12vh] px-4 overscroll-none"
          onClick={() => setCommandOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Chuyển nhanh tính năng NLUATSO"
        >
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.4, 0, 1, 1] } }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 nlaws-blur-overlay"
          />
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              y: 8,
              transition: { duration: 0.14, ease: [0.4, 0, 1, 1] }
            }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-lg rounded-2xl nlaws-soft-glass-float overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
              <svg className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.64 5.64a7.5 7.5 0 0011.01 11.01z" />
              </svg>
              <input
                autoFocus
                value={commandFilter}
                onChange={(e) => {
                  setCommandFilter(e.target.value);
                  setCommandIndex(0);
                }}
                onKeyDown={(e) => {
                  if (filteredCommandItems.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setCommandIndex((idx) => {
                      const next = (idx + 1) % filteredCommandItems.length;
                      commandHover.onEnterItem(filteredCommandItems[next].key);
                      return next;
                    });
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setCommandIndex((idx) => {
                      const next = (idx - 1 + filteredCommandItems.length) % filteredCommandItems.length;
                      commandHover.onEnterItem(filteredCommandItems[next].key);
                      return next;
                    });
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const picked = filteredCommandItems[commandIndex] || filteredCommandItems[0];
                    if (!picked) return;
                    if (picked.authRequired && !authUser) {
                      setCommandOpen(false);
                      onOpenLogin();
                      return;
                    }
                    if (picked.proLocked && !canAccessPro) {
                      setLockedFeatureLabel(picked.label);
                      setCommandOpen(false);
                      setUpgradeOpen(true);
                      return;
                    }
                    triggerTabLaunch(picked.key);
                    setCommandOpen(false);
                  }
                }}
                placeholder="Gõ tên tính năng (VD: Trợ lý AI, Soạn thảo, Điều khoản...)..."
                className="flex-1 bg-transparent border-none text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none !bg-transparent !border-0"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-500 dark:text-slate-300"
              >
                ESC
              </button>
            </div>

            <div
              ref={commandHover.containerRef}
              onMouseLeave={commandHover.onLeaveContainer}
              className="relative max-h-80 overflow-y-auto overscroll-contain p-2 space-y-1"
            >
              <span
                aria-hidden="true"
                data-ready={commandHover.ready ? 'true' : 'false'}
                style={commandHover.highlightStyle}
                className="nlaws-hover-pill z-0 rounded-xl bg-slate-100/95 dark:bg-slate-800/85"
              />
              <button
                ref={commandHover.registerItem('__theme__')}
                type="button"
                onMouseEnter={() => commandHover.onEnterItem('__theme__')}
                onClick={(e) => {
                  toggleTheme(e);
                  setCommandOpen(false);
                }}
                className="relative z-10 w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-xs"
              >
                <div>
                  <div className="font-bold text-navy-900 dark:text-white">
                    {isDark ? 'Chuyển sang Giao diện sáng (Light Mode)' : 'Chuyển sang Giao diện tối (Dark Mode)'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Đổi màu nền toàn bộ nền tảng NLUATSO ngay lập tức
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                  Giao diện
                </span>
              </button>

              {filteredCommandItems.map((item) => {
                const isCurrent = item.key === activeTab;
                return (
                  <button
                    key={item.key}
                    ref={commandHover.registerItem(item.key)}
                    type="button"
                    onMouseEnter={() => commandHover.onEnterItem(item.key)}
                    onClick={(e) => {
                      if (item.authRequired && !authUser) {
                        setCommandOpen(false);
                        onOpenLogin();
                        return;
                      }
                      if (item.proLocked && !canAccessPro) {
                        setLockedFeatureLabel(item.label);
                        setCommandOpen(false);
                        setUpgradeOpen(true);
                        return;
                      }
                      triggerTabLaunch(item.key, e.currentTarget);
                      setCommandOpen(false);
                    }}
                    className={`relative z-10 w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-xs ${
                      isCurrent
                        ? 'bg-blue-50/90 dark:bg-blue-500/15 text-blue-900 dark:text-blue-200'
                        : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold truncate">{item.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.description}
                      </div>
                    </div>
                    {isStaffOrAdmin && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold shrink-0">
                        {item.code}
                      </span>
                    )}
                  </button>
                );
              })}

              {filteredCommandItems.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Không tìm thấy tính năng phù hợp với &ldquo;{commandFilter}&rdquo;.
                </div>
              )}
            </div>
            <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0D1528] flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-3">
                <span><kbd className="font-mono font-bold text-slate-700 dark:text-slate-200">↑↓</kbd> Di chuyển</span>
                <span><kbd className="font-mono font-bold text-slate-700 dark:text-slate-200">↵</kbd> Mở ngay</span>
                <span><kbd className="font-mono font-bold text-slate-700 dark:text-slate-200">/</kbd> Tìm nhanh</span>
              </div>
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">NLUATSO Quick Jump</span>
            </div>
          </motion.div>
        </div>
      )}
      </AnimatePresence>

      {/* FLOATING SCROLL TO TOP */}

      <ScrollToTopButton scrollContainerRef={workspaceScrollRef} />

      {/* FLOATING HARMONIOUS TOAST */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            key={toastMsg}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              y: 8,
              transition: { duration: 0.14, ease: [0.4, 0, 1, 1] }
            }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom,0px))] lg:bottom-5 right-4 lg:right-5 z-40 pointer-events-none"
          >
            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white/84 dark:bg-slate-900/84 backdrop-blur-[16px] backdrop-saturate-[160%] text-slate-900 dark:text-white border border-white/60 dark:border-slate-400/[0.22] shadow-[0_8px_24px_rgba(15,23,42,0.14)] text-xs font-semibold">
              <span>{toastMsg || lastToastMsg}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {(upgradeOpen || upgradeEverOpened) && (
        <UpgradeProModal
          open={upgradeOpen}
          isProUser={isProUser}
          currentPlanCode={currentPlanCode}
          onClose={() => {
            setUpgradeOpen(false);
            setLockedFeatureLabel(undefined);
            if (currentNav?.proLocked && !canAccessPro) {
              onSelectTab('search');
            }
          }}
          isAuthenticated={Boolean(authUser)}
          onRequireLogin={onOpenLogin}
          lockedFeatureName={lockedFeatureLabel}
          onActivated={onProActivated}
        />
      )}
    </div>
  );
}
