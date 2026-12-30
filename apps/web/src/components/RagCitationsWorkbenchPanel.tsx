'use client';
import { resolveOfficialDocTypeLabel } from '@nlaws/shared-types';
import {normalizeStoredLayout,pipeCells} from '@nlaws/shared-types';

function citationBlocks(text:string,render:(line:string)=>React.ReactNode){
  const lines=normalizeStoredLayout(text).split('\n');
  const parts:React.ReactNode[]=[];
  const isRow=(s:string)=>/^\s*\|.+\|.*\|\s*$/.test(s);
  for(let i=0;i<lines.length;){
    const table=isRow(lines[i]);
    const start=i++;
    while(i<lines.length && isRow(lines[i])===table)i++;
    const group=lines.slice(start,i);
    if(!table || group.length<2){parts.push(<div key={start}>{render(group.join('\n'))}</div>);continue;}
    const rows=group.filter(l=>!/^[\s|:-]+$/.test(l)).map(pipeCells);
    if(!rows.length)continue;
    parts.push(<div key={start} role="region" aria-label="Bảng trong trích dẫn" tabIndex={0} className="my-2 max-w-full overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">
        <thead><tr>{rows[0].map((c,k)=><th key={k} scope="col" className="min-w-24 border bg-blue-500/10 p-2">{c}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((r,j)=><tr key={j}>{r.map((c,k)=><td key={k} className="border p-2 align-top">{c}</td>)}</tr>)}</tbody>
      </table></div>);
  }
  return parts;
}

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  VALIDITY_STATUS_LABELS,
  type AiVerificationReport,
  type VerifiedCitationItem,
  type WebGroundingSource
} from '@nlaws/shared-types';
import { getDocumentSeoPath } from '@/lib/seo';
import { groupCitationsByDocument } from '@/lib/citationGrouping';
import { formatLegalReadableText } from './MarkdownRenderer';
import { AiVerificationPanel } from './AiVerificationPanel';

export interface RagCitationsWorkbenchPanelProps {
  turnNumber?: number;
  citations: VerifiedCitationItem[];
  webSources?: WebGroundingSource[];
  verification?: AiVerificationReport;
  totalTurns?: number;
  loading?: boolean;
  highlightedRef?: { text: string; nonce: number } | null;
  onClearHighlight?: () => void;
  embeddedInMobileSheet?: boolean;
  onCollapse?: () => void;
}

const CITATION_VALIDITY_STYLE: Record<
  string,
  { badge: string; isExpired: boolean; isPartial: boolean }
> = {
  CON_HIEU_LUC: {
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    isExpired: false,
    isPartial: false
  },
  HET_HIEU_LUC_MOT_PHAN: {
    badge: 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    isExpired: false,
    isPartial: true
  },
  HET_HIEU_LUC_TOAN_BO: {
    badge: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    isExpired: true,
    isPartial: false
  },
  NGUNG_HIEU_LUC: {
    badge: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    isExpired: true,
    isPartial: false
  },
  CHUA_CO_HIEU_LUC: {
    badge: 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    isExpired: false,
    isPartial: false
  }
};

function getCitationValidityMeta(status?: string) {
  return (
    CITATION_VALIDITY_STYLE[String(status || 'CON_HIEU_LUC')] || {
      badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      isExpired: false,
      isPartial: false
    }
  );
}

export function RagCitationsWorkbenchPanel({
  turnNumber,
  citations,
  webSources = [],
  verification,
  totalTurns = 0,
  loading = false,
  highlightedRef = null,
  onClearHighlight,
  embeddedInMobileSheet = false,
  onCollapse
}: RagCitationsWorkbenchPanelProps) {
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [showFullArticle, setShowFullArticle] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [activeHighlightText, setActiveHighlightText] = useState<string>('');
  const [highlightUnmatchedDoc, setHighlightUnmatchedDoc] = useState<string | null>(null);
  const [clauseFallbackNotice, setClauseFallbackNotice] = useState<string | null>(null);
  const highlightMatchRef = useRef<HTMLParagraphElement | null>(null);
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const allKeys = [
    ...citations.map((c, idx) => `db-${c.id}-${idx}`),
    ...webSources.map((w, idx) => `web-${idx}-${w.url}`)
  ];

  useEffect(() => {
    const firstUsed=citations.findIndex(c=>c.supportsAnswer===true);
    setSelectedKey(allKeys[firstUsed<0?0:firstUsed] || '');
    setShowFullArticle(false);
    setCopied(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    setActiveHighlightText('');
    setHighlightUnmatchedDoc(null);
    setClauseFallbackNotice(null);
  }, [turnNumber, citations.length, webSources.length, citations[0]?.id]);

  useEffect(() => {
    const raw = highlightedRef?.text?.trim();
    if (!raw || (citations.length === 0 && webSources.length === 0)) return;
    const marker=raw.match(/^\[(\d+)\]$/);
    if(marker){
      const idx=Number(marker[1])-1;
      setActiveHighlightText(citations[idx]?'':raw);
      setShowFullArticle(false);
      setHighlightUnmatchedDoc(citations[idx]?null:raw);
      setSelectedKey(citations[idx]?`db-${citations[idx].id}-${idx}`:'unmatched');
      return;
    }
    const [primaryPart, contextPart] = raw.split(/\s+[—–-]\s+/, 2);
    const displayRef = (primaryPart || raw).trim();
    setActiveHighlightText(displayRef);
    setHighlightUnmatchedDoc(null);

    const normalizeDocKey = (v: string) =>
      String(v || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/\s+/g, '')
        .replace(/[^a-z0-9/]/g, '')
        .replace(/^0+(\d+\/)/, '$1')
        .replace(/(\/(?:19|20)\d{2}\/)nq(?=(?:ubtv)?qh\d+)/, '$1');

    const hasExactDocInText = (text: string, docNum: string) => {
      const target = normalizeDocKey(docNum);
      if (!target) return false;
      const hay = String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase();
      const escaped = docNum
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
        .toLowerCase()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?<![a-z0-9/])${escaped}(?![a-z0-9/])`, 'i').test(hay);
    };

    const normPrimary = displayRef.toLowerCase().replace(/\s+/g, ' ').trim();
    const articleMatch = normPrimary.match(/điều\s+(\d+[a-z]?)(?![0-9a-z])/i);
    const clauseMatch = normPrimary.match(/khoản\s+(\d+[a-z]?)(?![0-9a-z])/i);
    const docReGlobal = /\b\d{1,4}\/\d{4}\/[a-zđ0-9]{2,12}(?:-[a-zđ0-9]{2,12})*\b/gi;
    const primaryDocMatches = [...displayRef.matchAll(docReGlobal)].map((m) => m[0]);
    const contextDocMatches = contextPart ? [...contextPart.matchAll(docReGlobal)].map((m) => m[0]) : [];
    const targetDocsRaw = Array.from(new Set([...primaryDocMatches, ...contextDocMatches]));
    const targetDocKeys = targetDocsRaw.map((d) => normalizeDocKey(d)).filter(Boolean);
    const lawHint =
      targetDocKeys.length === 0 && contextPart ? contextPart.toLowerCase().replace(/\s+/g, ' ').trim() : '';
    const articleRe = articleMatch ? new RegExp(`điều\\s+${articleMatch[1]}(?![0-9a-z])`, 'i') : null;

    let bestIdx = -1;
    let bestScore = 0;

    citations.forEach((c, idx) => {
      let score = 0;
      const codeLow = `${c.provisionCode || ''} ${c.fullArticleCode || ''}`.toLowerCase();
      const docKey = normalizeDocKey(c.docNumber || '');
      const titleLow = String(c.docTitle || '').toLowerCase();
      const bodyLow = `${c.focusedExcerpt || ''} ${c.excerpt || ''} ${c.fullArticleText || ''}`.toLowerCase();

      const exactDocPos = targetDocKeys.indexOf(docKey);
      const isPrimaryDocMatch = exactDocPos === 0;
      const isSiblingDocMatch = exactDocPos > 0;

      if (articleRe) {
        // Nếu thẻ trích dẫn chỉ đích danh số hiệu văn bản (VD: "Điều 6 — 01/2024/NQ-HĐTP"):
        // tuyệt đối không nhảy nhầm sang "Điều 6" của một văn bản khác (VD: 92/2015/QH13).
        if (targetDocKeys.length > 0 && !isPrimaryDocMatch && !isSiblingDocMatch) {
          return;
        }
        // Khi người dùng bấm đích danh một Điều (VD: "Điều 39"), khớp đúng mã Điều là ưu tiên cao nhất
        // để tránh giữ nguyên "Điều 35" của luật sửa đổi khi "Điều 39" nằm ở bộ luật gốc trong cùng câu.
        if (articleRe.test(codeLow)) {
          // Ưu tiên điều gốc ("Điều 35" của BLTTDS) hơn điều trích sửa đổi ("Sửa đổi Điều 35" của luật sửa đổi)
          const isAmendedSubLabel = /sửa đổi\s+điều/i.test(codeLow);
          score += isAmendedSubLabel ? 26 : 45;
        } else if (articleRe.test(bodyLow)) score += 12;

        if (isPrimaryDocMatch) score += 22;
        else if (isSiblingDocMatch) score += 16;
        else if (lawHint.length >= 5) {
          if (titleLow.includes(lawHint) || lawHint.includes(titleLow.slice(0, 18))) score += 14;
        }

        if (clauseMatch) {
          const explicitCodeClause = codeLow.match(/khoản\s+(\d+[a-z]?)(?![0-9a-z])/i);
          if (explicitCodeClause && explicitCodeClause[1].toLowerCase() !== clauseMatch[1].toLowerCase()) {
            // Tuyệt đối không mở Khoản 1 khi người dùng bấm Khoản 2
            return;
          }
          if (explicitCodeClause && explicitCodeClause[1].toLowerCase() === clauseMatch[1].toLowerCase()) {
            score += 24;
          } else if (bodyLow.includes(`${clauseMatch[1]}.`) || bodyLow.includes(`khoản ${clauseMatch[1]}`)) {
            score += 8;
          }
        }
      } else if (targetDocKeys.length > 0) {
        // Khi người dùng bấm đích danh số hiệu văn bản (VD: "202/2025/QH15"): chỉ khớp chính xác số hiệu đó,
        // tuyệt đối không nhảy nhầm sang văn bản khác (VD: 85/2025/QH15).
        if (isPrimaryDocMatch) score += 50;
        else if (isSiblingDocMatch) score += 35;
      } else {
        if (lawHint.length >= 5 && (titleLow.includes(lawHint) || lawHint.includes(titleLow.slice(0, 18)))) {
          score += 18;
        }
        if (normPrimary.length >= 4 && bodyLow.includes(normPrimary)) score += 6;
      }

      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    });

    if (bestIdx >= 0 && bestScore > 0) {
      const targetKey = `db-${citations[bestIdx].id}-${bestIdx}`;
      setSelectedKey(targetKey);
      const matchedCit = citations[bestIdx];
      const focusedLow = String(matchedCit.focusedExcerpt || matchedCit.excerpt || '').toLowerCase();
      const fullLow = String(matchedCit.fullArticleText || focusedLow).toLowerCase();
      if (clauseMatch) {
        const hasRequestedClause =
          new RegExp(`(?:^|\n)\s*${clauseMatch[1]}\.`, 'i').test(fullLow) ||
          fullLow.includes(`khoản ${clauseMatch[1]}`);
        if (!hasRequestedClause) {
          setClauseFallbackNotice(
            `Kho dữ liệu hiện mới lưu toàn văn ${matchedCit.provisionCode || `Điều ${articleMatch?.[1] || ''}`} (chưa tách riêng Khoản ${clauseMatch[1]}).`
          );
        } else {
          setClauseFallbackNotice(null);
        }
      } else {
        setClauseFallbackNotice(null);
      }
      const needsFullForJump =
        Boolean(clauseMatch) ||
        Boolean(articleRe && !articleRe.test(focusedLow) && articleRe.test(String(matchedCit.fullArticleText || '').toLowerCase()));
      if (needsFullForJump) setShowFullArticle(true);
      const targetDocKey = normalizeDocKey(matchedCit.docNumber || '');
      setTimeout(() => {
        tabButtonRefs.current[`doc-${targetDocKey}`]?.scrollIntoView({
          behavior: 'smooth',
          inline: 'nearest',
          block: 'nearest'
        });
        highlightMatchRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' });
      }, 90);
      return;
    }

    // Fallback: tìm đúng số hiệu văn bản trong danh sách webSources (VD: 202/2025/QH15, 81/2025/UBTVQH15)
    if (targetDocsRaw.length > 0 && webSources.length > 0) {
      const matchedWebIdx = webSources.findIndex((w) =>
        targetDocsRaw.some((dn) => hasExactDocInText(`${w.title} ${w.url}`, dn))
      );
      if (matchedWebIdx >= 0) {
        const webKey = `web-${matchedWebIdx}-${webSources[matchedWebIdx].url}`;
        setSelectedKey(webKey);
        setShowFullArticle(false);
        setTimeout(() => {
          tabButtonRefs.current[webKey]?.scrollIntoView({
            behavior: 'smooth',
            inline: 'nearest',
            block: 'nearest'
          });
        }, 80);
        return;
      }
    }

    setSelectedKey('unmatched');
    setHighlightUnmatchedDoc(targetDocsRaw[0] || displayRef);
  }, [highlightedRef, citations, webSources]);

  const groupedDocs = groupCitationsByDocument(citations);
  const activeDbIdx = citations.findIndex((c, idx) => `db-${c.id}-${idx}` === selectedKey);
  const activeWebIdx = webSources.findIndex((w, idx) => `web-${idx}-${w.url}` === selectedKey);
  const activeCitation = activeDbIdx >= 0 ? citations[activeDbIdx] : null;
  const activeWeb = activeDbIdx < 0 && activeWebIdx >= 0 ? webSources[activeWebIdx] : null;
  const activeGroup = activeCitation
    ? groupedDocs.find((g) => g.entries.some((e) => e.origIndex === (activeDbIdx >= 0 ? activeDbIdx : 0))) || groupedDocs[0] || null
    : null;

  const totalSources = groupedDocs.length + webSources.length;
  const expiredCitationCount = groupedDocs.filter((g) => getCitationValidityMeta(g.validityStatus).isExpired).length;

  const renderReadableLines = (text: string) => {
    const lines = formatLegalReadableText(text)
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    return (
      <div className="space-y-2 text-[13px] leading-[1.72] text-slate-800 dark:text-slate-200">
        {(() => {
          const hl = activeHighlightText.trim();
          const artM = hl.match(/Điều\s+(\d+[a-z]?)/i);
          const clsM = hl.match(/Khoản\s+(\d+[a-z]?)/i);
          const docM = hl.match(/\d{1,4}\/\d{4}\/[A-ZĐ0-9-]+/i);
          const targetClausePrefix = clsM ? new RegExp(`^(?:Khoản\\s+)?${clsM[1]}[.:]\\s+`, 'i') : null;
          const targetArtRegex = artM ? new RegExp(`(Điều\\s+${artM[1]}(?:\\s|[.:,;)]|$))`, 'gi') : null;
          const targetDocRegex = docM ? new RegExp(`(${docM[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi') : null;
          let attachedRef = false;

          return lines.map((line, i) => {
            const isArticleTitle = /^(Điều\s+\d+[a-z]?|Chương\s+[IVXLCDM0-9]+)/i.test(line);
            const isPoint = /^[a-zđ]\)\s+/i.test(line);
            const isClause = /^\d{1,2}\.\s+/.test(line);
            const isLineHighlighted = Boolean(
              hl &&
                ((targetClausePrefix && targetClausePrefix.test(line)) ||
                  (targetArtRegex && targetArtRegex.test(line)) ||
                  (targetDocRegex && targetDocRegex.test(line)))
            );
            if (targetArtRegex) targetArtRegex.lastIndex = 0;
            if (targetDocRegex) targetDocRegex.lastIndex = 0;

            const shouldAttachRef = isLineHighlighted && !attachedRef;
            if (shouldAttachRef) attachedRef = true;

            return (
              <p
                key={i}
                ref={shouldAttachRef ? highlightMatchRef : undefined}
                className={`${
                  isArticleTitle
                    ? 'font-bold text-navy-950 dark:text-white'
                    : isPoint
                      ? 'pl-4 text-slate-700 dark:text-slate-300'
                      : isClause
                        ? 'pl-1 text-slate-800 dark:text-slate-200'
                        : 'text-slate-800 dark:text-slate-200'
                } ${isLineHighlighted ? 'bg-amber-100/90 dark:bg-amber-900/40 border-l-2 border-amber-500 pl-2 py-1 rounded-r' : ''}`}
              >
                {line}
              </p>
            );
          });
        })()}
      </div>
    );
  };

  const handleCopy = (header: string, body: string) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard
      .writeText(`${header}\n\n${body}`)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => {});
  };

  return (
    <aside
      className={
        embeddedInMobileSheet
          ? 'flex-1 min-h-0 flex flex-col bg-white dark:bg-[#0F172A] overflow-hidden'
          : 'rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] shadow-sm flex flex-col lg:sticky lg:top-3 lg:h-[calc(100vh-6.25rem)] overflow-hidden'
      }
    >
      {/* Header cố định */}
      {!embeddedInMobileSheet && (
      <div className="px-3.5 py-2.5 border-b border-slate-900/[0.05] dark:border-white/[0.07] flex items-center justify-between gap-1.5 shrink-0 bg-slate-50/55 dark:bg-white/[0.02]">
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="text-xs font-extrabold uppercase tracking-wide text-[var(--nlaws-ink)] truncate">
            Trích dẫn &amp; Căn cứ
          </span>
          {totalSources > 0 && (
            <span
              className="px-2 py-0.5 rounded-full bg-[var(--nlaws-accent-soft)] text-[var(--nlaws-accent)] text-[10px] font-bold shrink-0"
              title={`${groupedDocs.length} ${citations.some(c=>c.sourceType==='JUDGMENT')?'tài liệu':'VBPL'} · ${citations.length} mục${webSources.length > 0 ? ` · ${webSources.length} nguồn web` : ''}`}
            >
              {groupedDocs.length > 0
                ? `${groupedDocs.length} ${citations.some(c=>c.sourceType==='JUDGMENT')?'tài liệu':'VBPL'} · ${citations.length} mục`
                : `${webSources.length} nguồn`}
            </span>
          )}
          {expiredCitationCount > 0 && (
            <span
              className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 text-[10px] font-bold shrink-0"
              title="Có văn bản trích dẫn đã hết hoặc ngưng hiệu lực"
            >
              ⚠ {expiredCitationCount} hết hiệu lực
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {turnNumber && totalTurns > 0 && (
            <span className="text-[10.5px] font-semibold text-[var(--nlaws-ink-secondary)]">
              Lượt {turnNumber}/{totalTurns}
            </span>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Thu gọn cột căn cứ"
              aria-label="Thu gọn cột căn cứ"
              className="h-6 w-6 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-center text-xs transition"
            >
              ✕
            </button>
          )}
        </div>
      </div>
      )}

      {loading && totalSources === 0 ? (
        <div className="flex-1 p-3 space-y-3 animate-pulse" role="status" aria-label="Đang đối chiếu điều luật">
          <div className="flex items-center gap-1.5 overflow-hidden">
            <div className="h-10 w-24 rounded-xl bg-slate-200 dark:bg-slate-800 shrink-0" />
            <div className="h-10 w-24 rounded-xl bg-slate-100 dark:bg-slate-800/70 shrink-0" />
            <div className="h-10 w-24 rounded-xl bg-slate-100 dark:bg-slate-800/50 shrink-0" />
          </div>
          <div className="space-y-2 pt-1">
            <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-3 w-1/2 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
          <div className="rounded-xl border border-slate-200/70 dark:border-slate-800 p-3 space-y-2">
            <div className="h-3 w-full rounded bg-slate-200/80 dark:bg-slate-800" />
            <div className="h-3 w-11/12 rounded bg-slate-100 dark:bg-slate-800/70" />
            <div className="h-3 w-10/12 rounded bg-slate-100 dark:bg-slate-800/70" />
            <div className="h-3 w-full rounded bg-slate-100 dark:bg-slate-800/70" />
            <div className="h-3 w-4/5 rounded bg-slate-100 dark:bg-slate-800/70" />
          </div>
        </div>
      ) : totalSources === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-6 space-y-2 text-xs text-[var(--nlaws-ink-secondary)]">
          <div className="h-10 w-10 rounded-lg bg-[var(--nlaws-surface-muted)] flex items-center justify-center text-[var(--nlaws-ink-muted)] font-extrabold text-sm">
            §
          </div>
          <div className="font-bold text-[var(--nlaws-ink)]">Chưa có trích dẫn điều luật</div>
          <p className="text-[11px] leading-relaxed max-w-[240px]">
            Khi bạn đặt câu hỏi, từng điều luật căn cứ sẽ hiện dạng thanh kéo ngang phía trên và mở rộng toàn bộ trích đoạn ở khung dưới.
          </p>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Thanh chọn văn bản gọn 1 dòng */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-white/[0.06] shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {groupedDocs.map((group, gIdx) => {
                const firstKey = group.entries[0]?.itemKey || '';
                const active =
                  !activeWeb &&
                  (group.entries.some((e) => e.itemKey === selectedKey) || (!selectedKey && gIdx === 0));
                const refGroupKey = `doc-${String(group.docNumber || '')
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                  .replace(/đ/gi, 'd')
                  .toLowerCase()
                  .replace(/\s+/g, '')
                  .replace(/[^a-z0-9/]/g, '')}`;
                const shortLabel = group.docTitle && group.docTitle.length <= 28
                  ? group.docTitle
                  : group.docNumber || group.docTitle;
                return (
                  <button
                    key={group.groupKey}
                    ref={(el) => {
                      tabButtonRefs.current[refGroupKey] = el;
                    }}
                    type="button"
                    onClick={() => {
                      setSelectedKey(firstKey);
                      setShowFullArticle(false);
                      setCopied(false);
                    }}
                    title={`${group.docTitle} (${group.docNumber}) · ${group.groupedArticlesLabel}`}
                    className={`nlaws-pressable shrink-0 max-w-[196px] inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] transition ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-200 font-bold ring-1 ring-blue-200/90 dark:ring-blue-400/30'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/[0.05] font-medium'
                    }`}
                  >
                    <span className="truncate">{shortLabel}</span>
                    <span
                      className={`shrink-0 text-[10px] tabular-nums ${
                        active ? 'text-blue-600/80 dark:text-blue-300' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {group.entries.length}
                    </span>
                  </button>
                );
              })}

              {webSources.map((w, idx) => {
                const key = `web-${idx}-${w.url}`;
                const active = selectedKey === key;
                return (
                  <button
                    key={key}
                    ref={(el) => {
                      tabButtonRefs.current[key] = el;
                    }}
                    type="button"
                    onClick={() => {
                      setSelectedKey(key);
                      setShowFullArticle(false);
                      setCopied(false);
                    }}
                    className={`nlaws-pressable shrink-0 max-w-[155px] inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] transition ${
                      active
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 font-bold ring-1 ring-emerald-200/90 dark:ring-emerald-400/30'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-white/[0.05] font-medium'
                    }`}
                  >
                    <span className="truncate">{w.title || `Nguồn #${idx + 1}`}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Thanh chọn điều khoản trong văn bản (cuộn ngang 1 dòng gọn gàng) */}
          {activeGroup && activeGroup.entries.length > 1 && !activeWeb && (
            <div className="px-3 py-1.5 border-b border-slate-100 dark:border-white/[0.06] shrink-0 bg-slate-50/40 dark:bg-white/[0.015]">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {activeGroup.entries.map((entry) => {
                  const isSubActive = entry.itemKey === (selectedKey || activeGroup.entries[0]?.itemKey);
                  return (
                    <button
                      key={entry.itemKey}
                      type="button"
                      onClick={() => {
                        setSelectedKey(entry.itemKey);
                        setShowFullArticle(false);
                        setCopied(false);
                      }}
                      className={`nlaws-pressable shrink-0 px-2.5 py-1 rounded-md text-[11px] transition ${
                        isSubActive
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.06] font-medium'
                      }`}
                    >
                      {entry.citation.provisionCode}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Khung đọc điều luật thoáng, phẳng, không lồng khung rối mắt */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] px-4 py-3.5 pb-6 space-y-3.5">
            {activeHighlightText && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 text-[11.5px] text-amber-900 dark:text-amber-100">
                <span className="truncate">
                  Đang xem: <strong className="font-semibold">{activeHighlightText}</strong>
                  {highlightUnmatchedDoc ? ' · chưa có trích đoạn riêng' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveHighlightText('');
                    setHighlightUnmatchedDoc(null);
                    onClearHighlight?.();
                  }}
                  aria-label="Bỏ chọn"
                  className="text-amber-700 dark:text-amber-300 font-bold shrink-0 px-1 hover:opacity-75"
                >
                  ×
                </button>
              </div>
            )}
            {activeWeb ? (
              <div className="space-y-3 text-xs">
                <div className="text-[13.5px] font-bold text-[var(--nlaws-ink)] leading-snug">
                  {activeWeb.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all">{activeWeb.url}</div>
                <a
                  href={activeWeb.url}
                  target="_blank"
                  rel="noreferrer"
                  className="nlaws-pressable inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-[11.5px] font-semibold"
                >
                  Mở tài liệu tham khảo ↗
                </a>
              </div>
            ) : activeCitation ? (
              (() => {
                const focusedText = formatLegalReadableText(activeCitation.focusedExcerpt || activeCitation.excerpt || '');
                const fullText = formatLegalReadableText(activeCitation.fullArticleText || '');
                const hasLongerFullArticle = Boolean(fullText) && fullText.length > focusedText.length + 60;
                const activeBody = showFullArticle && hasLongerFullArticle ? fullText : focusedText;
                const headerLabel = `${activeCitation.provisionCode} — ${activeCitation.docTitle} (${activeCitation.docNumber})`;
                const validityMeta = getCitationValidityMeta(activeCitation.validityStatus);
                const statusLabel =
                  activeCitation.sourceType === 'JUDGMENT'
                    ? 'Bản án tham khảo'
                    : VALIDITY_STATUS_LABELS[activeCitation.statusAtEventDate || activeCitation.validityStatus] || 'Đang kiểm chứng';

                return (
                  <div className="space-y-3.5">
                    {/* Đầu mục điều luật tinh giản */}
                    <div className="space-y-1 pb-3 border-b border-slate-100 dark:border-white/[0.07]">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-[14px] font-bold text-slate-950 dark:text-white leading-snug">
                          {activeCitation.provisionCode}
                          {activeCitation.articleHeading && !showFullArticle ? (
                            <span className="font-semibold text-slate-600 dark:text-slate-300"> · {activeCitation.articleHeading}</span>
                          ) : null}
                        </h4>
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap pt-0.5 ${
                            activeCitation.sourceType === 'JUDGMENT'
                              ? 'text-slate-500 dark:text-slate-400'
                              : validityMeta.isExpired
                                ? 'text-rose-600 dark:text-rose-400'
                                : validityMeta.isPartial
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          <span aria-hidden="true">●</span>
                          <span>{statusLabel}</span>
                        </span>
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-slate-400 leading-snug">
                        <span className="font-medium text-slate-700 dark:text-slate-300">{activeCitation.docTitle}</span>
                        {activeCitation.docNumber ? ` · ${activeCitation.docNumber}` : ''}
                      </div>
                    </div>

                    {activeCitation.sourceType !== 'JUDGMENT' && validityMeta.isExpired && (
                      <div className="rounded-lg bg-rose-50/80 dark:bg-rose-950/35 px-3 py-2 text-[11.5px] text-rose-700 dark:text-rose-300 font-medium">
                        Văn bản này đã hết hoặc ngưng hiệu lực — kiểm tra văn bản thay thế trước khi áp dụng.
                      </div>
                    )}
                    {activeCitation.sourceType !== 'JUDGMENT' && validityMeta.isPartial && (
                      <div className="rounded-lg bg-amber-50/80 dark:bg-amber-950/35 px-3 py-2 text-[11.5px] text-amber-800 dark:text-amber-200 font-medium">
                        Văn bản hết hiệu lực một phần — kiểm tra xem điều khoản này có bị sửa đổi/bãi bỏ không.
                      </div>
                    )}

                    {/* Nội dung điều luật thoáng mắt */}
                    <div className="min-w-0">
                      {citationBlocks(activeBody || 'Chưa có nội dung trích đoạn chi tiết.', renderReadableLines)}
                    </div>

                    {/* Thanh thao tác tối giản */}
                    <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-white/[0.07]">
                      {hasLongerFullArticle && (
                        <button
                          type="button"
                          onClick={() => setShowFullArticle((v) => !v)}
                          className="nlaws-pressable inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100/90 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 text-[11.5px] font-semibold text-blue-700 dark:text-blue-200 transition-colors"
                        >
                          {showFullArticle ? 'Thu gọn' : `Xem toàn bộ ${activeCitation.fullArticleCode || 'điều luật'}`}
                        </button>
                      )}
                      {!activeCitation.origin && activeCitation.docNumber && (
                        <Link
                          href={(() => {
                            if (activeCitation.viewerUrl) return activeCitation.viewerUrl;
                            const basePath = getDocumentSeoPath(activeCitation.docNumber);
                            const refSource = `${activeCitation.provisionCode || ''} ${activeCitation.fullArticleCode || ''} ${activeHighlightText || ''}`;
                            const artM = refSource.match(/Điều\s+(\d+[a-z]?)(?![0-9a-z])/i);
                            const clsM = refSource.match(/Khoản\s+(\d+[a-z]?)(?![0-9a-z])/i);
                            if (!artM) return basePath;
                            const qs = new URLSearchParams();
                            qs.set('dieu', artM[1]);
                            if (clsM) qs.set('khoan', clsM[1]);
                            const point = refSource.match(/điểm\s+([a-zđ]\d*)(?!\p{L})/iu)?.[1];
                            if (clsM && point) qs.set('diem', point);
                            return `${basePath}?${qs.toString()}#dieu-${artM[1]}`;
                          })()}
                          aria-label="Mở trình đọc NLaws xem toàn văn"
                          className="nlaws-pressable inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-[11.5px] font-semibold transition-colors"
                        >
                          <span>{activeCitation.sourceType === 'JUDGMENT' ? 'Xem bản án' : 'Mở toàn văn'}</span>
                          <span aria-hidden="true">→</span>
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy(headerLabel, activeBody)}
                        className="nlaws-pressable px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                      >
                        {copied ? 'Đã chép ✓' : 'Sao chép'}
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : null}

            {verification && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <AiVerificationPanel verification={verification} defaultCollapsed />
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
