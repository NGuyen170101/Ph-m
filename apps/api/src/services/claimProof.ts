// Controlled paraphrases, not lexical similarity. Every token outside a licensed
// transformation, including polarity, scope, units and exceptions, must survive.
import {validDay, type VerifiedCitationItem as Evidence} from '@nlaws/shared-types';
import {createHash} from 'node:crypto';

export const validatorVersion='vn346a.p03';
export function evidenceDigest(c:Evidence) {
  return createHash('sha256').update(JSON.stringify([validatorVersion,c.origin,c.checkedThrough,c.checkedAt,c.id,c.documentId,c.docNumber,c.articleHeading,c.article,c.clause,c.point,c.expiryDate,c.childEvidenceIds,c.revision,c.provisionCode,c.excerpt,
    c.appliedDate,c.effectiveDate,c.statusAtEventDate,c.validityStatus,c.sourceUrl,c.docTitle])).digest('hex');
}
const tidy=(s:string)=>s.normalize('NFC').replace(/\s+/gu,' ').trim();
const sentence=(s:string)=>tidy(s).replace(/[.;]$/u,'').trim();
const fact=(s:string)=>sentence(s).toLowerCase()
  .replace(/(?<!\p{L})thoả thuận(?!\p{L})/gu,'thỏa thuận')
  .replace(/(?<!\p{L})toà án(?!\p{L})/gu,'tòa án')
  .replace(/^(?:theo nguyên tắc chung|về nguyên tắc|thông thường),?\s+/u,'')
  .replace(/(?<!\p{L})(?:trừ khi|ngoại trừ trường hợp|trừ trường hợp)(?!\p{L})/gu,'trừ trường hợp')
  .replace(/(?<!\p{L})trong trường hợp (?=[^,]+ thì )/gu,'nếu ')
  .replace(/^(?:cha hoặc mẹ|cha, mẹ|người) không trực tiếp nuôi con (?:có nghĩa vụ|phải) cấp dưỡng cho con$/u,'cha, mẹ không trực tiếp nuôi con có nghĩa vụ cấp dưỡng cho con')
  .replace(/^sau khi ly hôn, (quyền, nghĩa vụ tài sản của vợ chồng đối với người thứ ba) vẫn (?:còn |có )hiệu lực/u,'$1 vẫn có hiệu lực sau khi ly hôn')
  .replace(/^(?:trẻ|con) (dưới \d+ tháng tuổi) (?:thường |về nguyên tắc )?được giao cho (?:người )?mẹ trực tiếp nuôi/u,'con $1 được giao cho mẹ trực tiếp nuôi')
  .replace(/^mẹ (?:thường |được )?trực tiếp nuôi con (dưới \d+ tháng tuổi), trừ/u,'con $1 được giao cho mẹ trực tiếp nuôi, trừ')
  .replace(/trừ trường hợp (?:người )?mẹ không đủ điều kiện (?:để )?(?:trực tiếp trông nom, chăm sóc, nuôi dưỡng, giáo dục con|trực tiếp nuôi con|nuôi con) hoặc cha mẹ có thỏa thuận khác phù hợp với lợi ích của con$/u,
    'trừ trường hợp mẹ không đủ điều kiện trực tiếp nuôi con hoặc cha mẹ có thỏa thuận khác phù hợp với lợi ích của con')
  .replace(/(?<!\p{L})(?:bị nghiêm cấm|nghiêm cấm) /gu,'nghiêm cấm ')
  .replace(/(?<!\p{L})có nghĩa vụ phải /gu,'có nghĩa vụ ');
// Produce equivalent predicates from the source side only. Arguments are
// captured verbatim. Never replace a number, add a premise or infer assent.
export function explanations(c:Evidence){
  const original=tidy(c.excerpt);
  const variants:string[]=[];
  for(const [pattern,template] of [
    [/^Con (dưới \d+ tháng tuổi) được giao cho mẹ trực tiếp nuôi, trừ trường hợp (.+)\.$/u,
      'Về nguyên tắc, mẹ trực tiếp nuôi con $1, trừ khi $2.'],
    [/^(Quyền, nghĩa vụ tài sản .+) vẫn có hiệu lực sau khi ly hôn, trừ trường hợp (.+)\.$/u,
      'Sau khi ly hôn, $1 vẫn có hiệu lực, trừ khi $2.'],
    [/^([^.;,]+(?:, mẹ)?) có nghĩa vụ (.+)\.$/u,'$1 phải $2.'],
    [/^(.+?) được chia bằng hiện vật, nếu không chia được bằng hiện vật thì chia theo giá trị; (.+)\.$/u,
      '$1 được chia bằng hiện vật. Nếu không chia được bằng hiện vật thì chia theo giá trị; $2.'],
    [/^Được (bán, trao đổi, tặng cho tài sản thế chấp .+), nếu (.+)\.$/u,'Nếu $2 thì được $1.'],
    [/^(?:Trong trường hợp|Trường hợp) ([^.;]+) thì (.+)\.$/u,'Nếu $1 thì $2.'],
    [/^(.+) không được phép ([^.;]+)\.$/u,'$1 không được $2.']
  ] as const){
    if(pattern.test(original)){
      const value=original.replace(pattern,template).replace('Sau khi ly hôn, Quyền','Sau khi ly hôn, quyền');
      variants.push(value);
    }
  }
  return variants;
}
const reject=/https?:|www\.|[<>{}\x00-\x08]|!\[|\]\(|\[\D|(?:luôn luôn|chắc chắn|đương nhiên|bất kể|không có ngoại lệ)/iu;
export function usable(c:Evidence|undefined,day?:string) {
  return !!c && !c.isDemo && c.sourceType==='LAW' && c.evidenceStatus==='VERIFIED' &&
    !!c.excerpt?.trim() && c.statusAtEventDate==='CON_HIEU_LUC' && validDay(c.appliedDate) &&
    (!day || c.appliedDate===day) && (!c.origin || !!c.checkedThrough && validDay(c.checkedThrough) && c.appliedDate<=c.checkedThrough) && (!c.effectiveDate || c.effectiveDate<=c.appliedDate) &&
    (!c.expiryDate || c.expiryDate>c.appliedDate) && (!c.evidenceHash || evidenceDigest(c)===c.evidenceHash);
}

function proves(part:string,c:Evidence) {
  let plain=part.trim().replace(/^(?:[-•]\s+|\d+[.)]\s+)/u,'');
  for (const label of [c.provisionCode+' '+c.docNumber,c.provisionCode]){
    const lead=plain.replace(/^(?:Theo|Căn cứ|Trích dẫn)\s+/u,'');
    if(lead.toLowerCase().startsWith(label.toLowerCase()) && /^[,:]\s/u.test(lead.slice(label.length))){
      plain=lead.slice(label.length+1).trim();
      break;
    }
  }
  const quoted=plain.match(/^(?:“([^”]+)”|"([^"]+)")\.?$/u);
  const statement=sentence(quoted?.[1] || quoted?.[2] || plain);
  const source=sentence(c.excerpt.replace(/^\d+[.)]\s+/u,''));
  if(statement.length<10 || /[:…]$/.test(source))return false;
  if(quoted)return tidy(quoted[1]||quoted[2])===tidy(c.excerpt);
  if(statement===source)return true;
  if(/[“”"]/u.test(plain))return false;
  return fact(statement)===fact(source) || explanations(c).some(v=>fact(v)===fact(statement));
}

// Map all assertions to distinct evidence, in either marker order. No extra
// marker lends credibility to an unsupported clause. Bound matching cost.
function composition(statement:string,refs:Evidence[]) {
  if(refs.length===1)return proves(statement,refs[0]);
  const separators=/;\s+|(?<=\.)\s+(?=\p{Lu})|,?\s+(?:đồng thời|và)\s+/giu;
  function split(s:string,remaining:Evidence[],budget:{n:number}):boolean{
    if(--budget.n<0)return false;
    if(remaining.length===1)return proves(s,remaining[0]);
    for(const m of s.matchAll(separators)){
      for(let i=0;i<remaining.length;i++){
        if(--budget.n<0)return false;
        if(proves(s.slice(0,m.index),remaining[i]) &&
            split(s.slice(m.index!+m[0].length),remaining.filter((_,j)=>j!==i),budget))return true;
      }
    }
    return false;
  }
  return split(statement,refs,{n:160});
}
// Untagged process notes are not legal findings. Restrict both the speech act
// and its object. A prefix like "Gợi ý" never exempts a sentence from review.
function neutral(text:string){
  const s=text.replace(/^(?:[-•]\s+|\d+[.)]\s+)/u,'');
  if(s.length>190 || /[\d;/\[\]<>:\n]|(?:phải|được phép|bắt buộc|nghĩa vụ|có quyền|cấm|đương nhiên|kết luận|theo quy định|bảo đảm|sẽ bị|sẽ được|được hưởng|hợp pháp|vô tội|có tội|chịu trách nhiệm|án lệ|quy định|luật|thời hạn|hết hạn|vi phạm|đúng luật|trái luật|vô hiệu|miễn|tự động|chắc chắn|phán quyết|phạt|do đó|là |nếu |để được)/iu.test(s))return;
  if(/^(?:bạn|anh|chị|hai bên|các bên|mình)\s+(?:muốn|đã|có thể cho biết|dự định|đang|cần làm rõ|ở|có |còn |ký |nhận )[^.?!]+\?$/iu.test(s))return 'question';
  if(/^(?:bạn )?(?:có thể |nên |hãy )?(?:chuẩn bị|tập hợp|kiểm tra|đối chiếu|lưu|giữ|sắp xếp|đọc lại|ghi lại|xem lại)\s+(?:(?:bản sao|bản gốc|lại|các|những|kỹ|toàn bộ)\s+)*(?:giấy tờ|hồ sơ|thông tin|chứng cứ|hợp đồng|tài liệu|biên nhận|ngày tháng|mốc thời gian|hóa đơn|tin nhắn|chứng từ)(?: (?:liên quan|đã ký|hiện có|của bạn|để (?:cùng )?(?:đối chiếu|kiểm tra lại)))*\.?$/iu.test(s))return 'advice';
}

// Only propose a missing tag for a second, independent review. Topic overlap
// alone cannot restore it. Never reassign a supplied marker or a named act.
function propose(s:string,list:Evidence[],day?:string){
  if(s.length<20 || /[“”"\[\]]|\d+\/|\b(?:https?|www)\b/iu.test(s))return;
  const words=(t:string)=>new Set(t.toLowerCase().match(/[\p{L}]{3,}/gu));
  const tokens=words(s);
  const ranked=list.flatMap((c,i)=>{
    if(!usable(c,day) || !c.evidenceHash || c.childEvidenceIds?.length)return [];
    const basis=words(c.excerpt);
    const score=[...tokens].filter(t=>basis.has(t)).length;
    return score>=4 && score>=tokens.size/3?[{score,i:i+1}]:[];
  }).sort((a,b)=>b.score-a.score);
  if(ranked.length && (!ranked[1] || ranked[0].score>ranked[1].score+1))return ranked[0].i;
}

export type PendingClaim={text:string;plain:string;refs:number[]};
export type Reading='paraphrase'|'application'|'advice';
export function validateClaims(raw:string,list:Evidence[],reviewed?:ReadonlyMap<string,Reading>){
  const pending:PendingClaim[]=[];
  let restored=0,semantic=0,notes=0,questions=0;
  const seen=new Set<string>();
  const used=new Set<number>(),reasons:Record<string,number>={},accepted:string[]=[];
  const rejectOne=(reason:string)=>{reasons[reason]=(reasons[reason]||0)+1;};
  const day=list.find(c=>c.sourceType==='LAW')?.appliedDate;
  const ids=new Set<string>(),duplicates=new Set<string>();
  for(const c of list){if(ids.has(c.id))duplicates.add(c.id);ids.add(c.id);}
  const segmented=raw.replace(/\[(\d{1,4}(?:\s*[,;]\s*\d{1,4}){1,3})\]/gu,
    (_,group:string)=>group.split(/\s*[,;]\s*/u).map(n=>'['+n+']').join(' '));
  for(const line of segmented.split(/\r?\n|(?<=\])\s*[.;]\s+(?=[*•-]|\p{L})|(?<=\[\d{1,4}\])\s+(?=[*•-]|\p{Lu})/u)){
    let text=line.trim().replace(/^\*\*([^*]+)\*\*(?=\s*(?:\[|$))/u,'$1');
    // Markdown structure is neither an assertion nor evidence. Never publish free-form headings.
    if(!/[\[\]\d]/u.test(text) && (/^#{1,5}\s/u.test(text) || /^[-*_\s|:]+$/u.test(text)))continue;
    if(!text || /^#{1,4}\s+(?:Kết luận|Phân tích|Căn cứ|Hướng xử lý)$/iu.test(text))continue;
    if(seen.has(text))continue;
    seen.add(text);
    if(text.length>5000 || reject.test(text)){rejectOne('unsafe_or_absolute');continue;}
    const refs=[...text.matchAll(/\[([1-9]\d{0,3})\]/gu)].map(m=>Number(m[1]));
    let proposed=false;
    // Restore only an unambiguous, independently proved proposition. Never repair an explicit wrong ID.
    if(!refs.length && !/[\[\]]/u.test(text)){
      const matches=list.flatMap((c,i)=>!duplicates.has(c.id) && usable(c,day) && proves(text,c)?[i+1]:[]);
      if(matches.length===1){
        refs.push(matches[0]);
        text+=' ['+matches[0]+']';
        restored++;
      }else if(!matches.length){
        const kind=neutral(text);
        if(kind){
          if(kind==='question' && ++questions>2)continue;
          notes++;accepted.push(text);continue;
        }
        const suggested=propose(text,list,day);
        if(suggested){refs.push(suggested);text+=' ['+suggested+']';proposed=true;}
      }
    }
    if(/(?<=[\p{L}\d])\[\d+\](?=[\p{L}\d])/u.test(text) || !refs.length || refs.length>4 || new Set(refs).size!==refs.length){rejectOne('missing_or_duplicate_marker');continue;}
    const sources=refs.map(i=>list[i-1]);
    if(sources.some(c=>!c || duplicates.has(c.id))){rejectOne('unknown_id');continue;}
    if(sources.some(c=>!usable(c,day))){rejectOne('invalid_date_or_evidence');continue;}
    // When markers occur mid-line bind each to its own segment. An
    // end-of-line list may jointly support a compound assertion.
    const groups=[...text.matchAll(/([^\[\]]+?)\s*((?:\[\d+\]\s*)+)/gu)];
    if(groups.length>1 && groups.some(g=>{
      const ids=[...g[2].matchAll(/\[(\d+)\]/gu)].map(m=>list[Number(m[1])-1]);
      return !composition(g[1].replace(/^[.;,]?\s*(?:và |đồng thời )?/iu,''),ids);
    })){rejectOne('marker_scope');continue;}
    const plain=text.replace(/\[[1-9]\d{0,3}\]/gu,'').trim().replace(/\s+([.;])/gu,'$1');
    if(proposed || /[\[\]]/u.test(plain) || !composition(plain,sources)){
      if(groups.length===1 && !/[\[\]]/u.test(plain) && /\][.;]?$/u.test(text)){
        const reading=reviewed?.get(text);
        if(reading){
          const label=reading==='advice'?'**Gợi ý thực hiện** — ':reading==='application'?'**Áp dụng có điều kiện** — ':'';
          accepted.push(label+text);
          refs.forEach(n=>used.add(n));
          if(proposed)restored++;
          semantic++;
          continue;
        }
        pending.push({text,plain,refs});
      }
      rejectOne(sources.some(c=>/trừ |ngoại lệ/iu.test(c.excerpt)) && !/trừ |ngoại lệ/iu.test(plain)?'missing_exception':'scope_or_meaning');
      continue;
    }
    accepted.push(text);
    for(const n of refs)used.add(n);
  }
  const rejected=Object.values(reasons).reduce((a,b)=>a+b,0);
  return {answer:accepted.join('\n\n') || 'Chưa đủ căn cứ để kết luận.',used,rejected,accepted,reasons,pending,semantic,restored,notes};
}


import {normalizeDocNumberKey} from './docNumberKey.js';

export type ModelFirstAuditResult={
  answer:string;
  used:Set<number>;
  verifiedCount:number;
  reasoningCount:number;
  unverifiedCount:number;
  wrongRemoved:number;
  reasons:Record<string,number>;
  pending:PendingClaim[];
  semantic:number;
  restored:number;
  accepted:string[];
  rejected:number;
  notes:number;
};

const mfUnsafeHtmlOrUrl=/<(?:script|iframe|object|embed|style|svg)\b|javascript:|https?:\/\/|\]\(\s*(?:https?:|\/van-ban\/)|ignore previous instructions|bỏ qua (?:mọi |các )?(?:chỉ|hướng) dẫn/iu;
const mfMarker=/\[(\d{1,2})\](?!\()/gu;
const mfFold=(s:string)=>s.normalize('NFC').replace(/\s+/gu,' ').trim().toLowerCase();
const mfDocNumbers=(s:string)=>[...s.matchAll(/\b\d{1,5}\/(?:19|20)\d{2}\/[A-ZĐ0-9-]{2,20}\b/giu)].map(m=>normalizeDocNumberKey(m[0]));
const mfScopes=(s:string)=>[...mfFold(s).matchAll(/(?:điểm\s+([a-zđ])\s+)?(?:khoản\s+(\d+[a-z]?)\s+)?điều\s+(\d+[a-z]?)/giu)]
  .map(m=>({point:m[1]||'',clause:m[2]||'',article:m[3]}));
const mfException=/trừ trường hợp|trừ khi|ngoại trừ|không áp dụng/iu;

function mfScopesMatch(statement:string,cited:Evidence[]){
  for(const sc of mfScopes(statement)){
    const ok=cited.some(c=>{
      if(c.article===sc.article && (!sc.clause || !c.clause || c.clause===sc.clause) && (!sc.point || !c.point || c.point===sc.point))return true;
      // Allow cross-references explicitly mentioned inside the cited excerpt (e.g. "khoản 2 Điều này")
      const ex=mfFold(c.excerpt||'');
      if(c.article===sc.article && sc.clause && (ex.includes(`khoản ${sc.clause} điều này`) || ex.includes(`khoản ${sc.clause} điều ${sc.article}`)))return true;
      return false;
    });
    if(!ok)return false;
  }
  return true;
}

function mfDocNumbersMatch(statement:string,cited:Evidence[]){
  const mentioned=mfDocNumbers(statement);
  if(!mentioned.length)return true;
  const allowed=new Set(cited.map(c=>normalizeDocNumberKey(c.docNumber)));
  return mentioned.every(dn=>allowed.has(dn));
}

function mfDetectHardError(body:string,refs:number[],ev:Evidence[],day?:string,userFacts?:string):string|null{
  if(mfUnsafeHtmlOrUrl.test(body))return 'unsafe_html_or_url';
  const cited:Evidence[]=[];
  for(const r of refs){
    const c=ev[r-1];
    if(!c)return 'out_of_range_marker';
    if(!usable(c,day || c.appliedDate))return 'invalid_or_expired_marker';
    cited.push(c);
  }
  for(const m of body.matchAll(/[“"]([^“”"]{12,})[”"]/gu)){
    const q=mfFold(m[1]);
    if(!cited.some(c=>mfFold(c.excerpt).includes(q) || mfFold(c.fullArticleText||'').includes(q))){
      return 'fabricated_quote';
    }
  }
  if(!mfDocNumbersMatch(body,cited))return 'wrong_doc_number';
  if(!mfScopesMatch(body,cited))return 'wrong_provision_scope';
  if(cited.length===1){
    const srcFold=mfFold(cited[0].excerpt);
    const bodyFold=mfFold(body);
    const srcProhibits=/\b(?:nghiêm cấm|không được phép|không được)\b/u.test(srcFold);
    const bodyAllows=/\b(?:được tự do|hoàn toàn được phép|không bị cấm)\b/u.test(bodyFold);
    if(srcProhibits && bodyAllows && !mfException.test(bodyFold))return 'inverted_polarity';
    if(mfException.test(srcFold) && /\b(?:luôn luôn|tuyệt đối không có ngoại lệ|mọi trường hợp đều|không có ngoại lệ)\b/u.test(bodyFold)){
      return 'omitted_exception';
    }
    // Catch statutory bound contradiction (e.g., "dưới 37 tháng" vs source "dưới 36 tháng") when number is not from user facts
    const boundRe=/(?<!\p{L})(?:dưới|trên|từ đủ|không quá|tối đa|tối thiểu|ít nhất|thời hạn)\s+(\d+(?:[.,]\d+)?)\s*(ngày|tháng|năm|tuổi|%)(?!\p{L})/giu;
    const srcBounds=[...srcFold.matchAll(boundRe)].map(m=>({val:m[1],unit:m[2].toLowerCase()}));
    if(srcBounds.length){
      const factNums=new Set((userFacts||'').match(/\d+(?:[.,]\d+)?/gu)||[]);
      for(const m of bodyFold.matchAll(boundRe)){
        const val=m[1],unit=m[2].toLowerCase();
        const sameUnit=srcBounds.filter(b=>b.unit===unit);
        if(sameUnit.length && !sameUnit.some(b=>b.val===val) && !factNums.has(val)){
          return 'wrong_statutory_bound';
        }
      }
    }
  }
  return null;
}

function mfNormalizeViSimple(s:string):string{
  return String(s||'')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu,'')
    .replace(/đ/gu,'d')
    .replace(/Đ/gu,'d')
    .toLowerCase()
    .replace(/[^a-z0-9/\s-]+/gu,' ')
    .replace(/\s+/gu,' ')
    .trim();
}

function mfEscapeRe(s:string):string{
  return s.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
}

function mfDocTitleAliases(docTitle:string):string[]{
  const norm=mfNormalizeViSimple(docTitle);
  if(!norm)return [];
  const aliases=new Set<string>();
  const stripped=norm
    .replace(/\bso\s+\d{1,4}\/\d{4}\/[a-z0-9-]+\b/gu,'')
    .replace(/\b(?:nam\s+)?(?:19|20)\d{2}\b/gu,'')
    .replace(/\s+/gu,' ')
    .trim();
  if(stripped.length>=6)aliases.add(stripped);
  if(norm.length>=6 && norm!==stripped)aliases.add(norm);
  // Generic Vietnamese acronym for "bo luat ..." (e.g., "bo luat dan su" -> "blds", "bo luat lao dong" -> "blld")
  if(stripped.startsWith('bo luat ')){
    const words=stripped.split(' ').filter(Boolean);
    if(words.length>=3 && words.length<=7){
      const acro=words.map(w=>w[0]).join('');
      if(acro.length>=3)aliases.add(acro);
    }
  }
  return [...aliases];
}

function mfTextMentionsDoc(normText:string,c:Evidence):boolean{
  const dn=mfNormalizeViSimple(c.docNumber);
  if(dn && new RegExp(`(?:^|[^a-z0-9/])${mfEscapeRe(dn)}(?:$|[^a-z0-9/])`,'u').test(normText))return true;
  for(const alias of mfDocTitleAliases(c.docTitle)){
    if(new RegExp(`(?:^|[^a-z0-9])${mfEscapeRe(alias)}(?:$|[^a-z0-9])`,'u').test(normText))return true;
  }
  return false;
}

function mfMatchNaturalProvisions(
  line:string,
  fullNormAnswer:string,
  ev:Evidence[],
  day?:string,
  alreadyUsedOnLine:Set<number>=new Set()
):number[]{
  const normLine=mfNormalizeViSimple(line);
  if(!/\bdieu\s+\d+/u.test(normLine))return [];
  const usableEntries=ev
    .map((c,i)=>({c,idx:i+1}))
    .filter(({c})=>c.sourceType==='LAW' && !!c.article && usable(c,day || c.appliedDate));
  if(!usableEntries.length)return [];

  const matched:{idx:number;c:Evidence;specificity:number}[]=[];
  for(const {c,idx} of usableEntries){
    if(alreadyUsedOnLine.has(idx))continue;
    const art=mfNormalizeViSimple(c.article||'');
    if(!art)continue;
    const artRe=new RegExp(`(?:^|[^a-z0-9])dieu\\s+${mfEscapeRe(art)}(?![0-9a-z])`,'u');
    if(!artRe.test(normLine))continue;

    // Check clause compatibility if evidence is clause-scoped
    let clauseMatched=false;
    if(c.clause){
      const cl=mfNormalizeViSimple(c.clause);
      const explicitClauseRe=new RegExp(`khoan\\s+(\\d+[a-z]?)\\s+(?:cua\\s+)?dieu\\s+${mfEscapeRe(art)}(?![0-9a-z])`,'gu');
      const foundClauses=[...normLine.matchAll(explicitClauseRe)].map(m=>m[1]);
      if(foundClauses.length>0){
        if(!foundClauses.includes(cl))continue;
        clauseMatched=true;
      }
    }

    const docOnLine=mfTextMentionsDoc(normLine,c);
    let docMatched=docOnLine;
    if(!docMatched && mfTextMentionsDoc(fullNormAnswer,c)){
      // Allow document match from broader answer context ONLY when unambiguous across usable evidence
      const otherDocsWithSameArticle=usableEntries.some(
        o=>o.c.article===c.article && normalizeDocNumberKey(o.c.docNumber)!==normalizeDocNumberKey(c.docNumber)
      );
      if(!otherDocsWithSameArticle)docMatched=true;
    }
    if(!docMatched)continue;

    const specificity=(docOnLine?4:2)+(clauseMatched?2:0)+(c.clause?0:1);
    matched.push({idx,c,specificity});
  }

  if(!matched.length)return [];
  // Deduplicate by (docNumber, article): keep the highest-specificity match per article unless distinct clauses matched
  const bestByKey=new Map<string,{idx:number;specificity:number}>();
  for(const m of matched){
    const k=`${normalizeDocNumberKey(m.c.docNumber)}::${m.c.article}::${m.c.clause && m.specificity>=6 ? m.c.clause : ''}`;
    const prev=bestByKey.get(k);
    if(!prev || m.specificity>prev.specificity)bestByKey.set(k,{idx:m.idx,specificity:m.specificity});
  }
  return [...bestByKey.values()]
    .sort((a,b)=>a.idx-b.idx)
    .slice(0,4)
    .map(x=>x.idx);
}

function mfAssertsExpiredDocAsActive(line:string,ev:Evidence[],day?:string):boolean{
  const mentioned=mfDocNumbers(line);
  if(!mentioned.length)return false;
  const expiredKeys=new Set(
    ev.filter(c=>
      c.statusAtEventDate==='HET_HIEU_LUC_TOAN_BO' ||
      c.validityStatus==='HET_HIEU_LUC_TOAN_BO' ||
      (day && c.expiryDate && c.expiryDate<=day)
    ).map(c=>normalizeDocNumberKey(c.docNumber))
  );
  if(!expiredKeys.size || !mentioned.some(dn=>expiredKeys.has(dn)))return false;
  if(/\b(?:hết hiệu lực|đã bị bãi bỏ|đã bị thay thế|không còn hiệu lực|trước đây|điều khoản chuyển tiếp)\b/iu.test(line)){
    return false;
  }
  return /\b(?:đang có hiệu lực|hiện hành|áp dụng theo|quy định hiện tại|căn cứ theo)\b/iu.test(line);
}

/**
 * vN3.4.6a P0.3 — Model-First Post-Check Engine.
 * Verifies claims instead of mechanically deleting lines/headings/reasoning:
 * - Preserves headings, explanations, situational analysis, calculations, advice, risks, next steps, and clarifying questions.
 * - Verifies every [n] marker against the frozen manifest (identity, validity, appliedDate, scope, quote fidelity, polarity/exceptions).
 * - Removes/strips wrong claims or invalid/expired markers (never keeps wrong claims as "tham khảo").
 * - Never attaches fake [n] tags or fake NLaws links to model knowledge.
 * - Never collapses a valid model answer into a single refusal line.
 */
export function auditModelFirstAnswer(
  raw:string,
  ev:Evidence[],
  options?:{day?:string;reviewed?:Map<string,Reading>;userFacts?:string}
):ModelFirstAuditResult{
  const day=options?.day;
  const reasons:Record<string,number>={};
  const used=new Set<number>();
  const keptBlocks:string[]=[];
  const accepted:string[]=[];
  const pending:PendingClaim[]=[];
  let verifiedCount=0;
  let reasoningCount=0;
  let unverifiedCount=0;
  let wrongRemoved=0;
  let semantic=0;
  let restored=0;

  const bump=(r:string)=>{wrongRemoved++;reasons[r]=(reasons[r]||0)+1;};

  const normalized=String(raw||'').replace(/\r\n?/gu,'\n').trim();
  const fullNormAnswer=mfNormalizeViSimple(normalized);
  if(!normalized){
    return {
      answer:'',used,verifiedCount,reasoningCount,unverifiedCount,wrongRemoved,
      reasons,pending,semantic,restored,accepted,rejected:0,notes:0
    };
  }

  for(const rawLine of normalized.split('\n')){
    const line=rawLine.trimEnd();
    const trimmed=line.trim();
    if(!trimmed){
      if(keptBlocks.length && keptBlocks[keptBlocks.length-1]!=='')keptBlocks.push('');
      continue;
    }
    if(mfUnsafeHtmlOrUrl.test(trimmed)){
      bump('unsafe_html_or_url');
      continue;
    }
    if(/^#{1,6}\s/u.test(trimmed) || /^\|.*\|$/u.test(trimmed)){
      const cleanHeading=trimmed.replace(mfMarker,(full,num)=>{
        const idx=Number(num);
        const c=ev[idx-1];
        if(c && usable(c,day || c.appliedDate)){used.add(idx);return full;}
        return '';
      }).replace(/\s{2,}/gu,' ').trim();
      if(cleanHeading){
        keptBlocks.push(cleanHeading);
        reasoningCount++;
      }
      continue;
    }

    const refs=[...trimmed.matchAll(mfMarker)].map(m=>Number(m[1]));
    if(!refs.length){
      if(mfAssertsExpiredDocAsActive(trimmed,ev,day)){
        bump('expired_law_as_active');
        continue;
      }
      // If a single verified provision uniquely proves this exact statement via validateClaims, restore [n]
      const strippedBullet=trimmed.replace(/^(?:[-*•]|\d+[.)])\s+/u,'');
      const strictSingle=ev.length?validateClaims(strippedBullet,ev):null;
      if(strictSingle && strictSingle.restored===1 && strictSingle.used.size===1){
        const idx=[...strictSingle.used][0];
        if(usable(ev[idx-1],day || ev[idx-1]?.appliedDate)){
          used.add(idx);
          const tagged=`${trimmed} [${idx}]`;
          keptBlocks.push(tagged);
          accepted.push(tagged);
          verifiedCount++;
          restored++;
          continue;
        }
      }
      const naturalMatches=ev.length?mfMatchNaturalProvisions(trimmed,fullNormAnswer,ev,day):[];
      if(naturalMatches.length>0){
        for(const idx of naturalMatches)used.add(idx);
        const tags=naturalMatches.map(idx=>`[${idx}]`).join(' ');
        const tagged=`${line} ${tags}`;
        keptBlocks.push(tagged);
        accepted.push(tagged);
        verifiedCount++;
        restored+=naturalMatches.length;
        continue;
      }
      keptBlocks.push(line);
      accepted.push(trimmed);
      if(/\b(?:điều\s+\d+|khoản\s+\d+|nghị định|thông tư|bộ luật|luật\s+[\p{L}]+|\d{1,4}\/(?:19|20)\d{2}\/)/iu.test(trimmed)){
        unverifiedCount++;
      }else{
        reasoningCount++;
      }
      continue;
    }

    const uniqueRefs=[...new Set(refs)];
    const bodyWithoutMarkers=trimmed.replace(mfMarker,'').replace(/\s+/gu,' ').trim();
    if(!bodyWithoutMarkers)continue;

    const hardErr=mfDetectHardError(bodyWithoutMarkers,uniqueRefs,ev,day,options?.userFacts);
    if(hardErr){
      if(hardErr==='out_of_range_marker' || hardErr==='invalid_or_expired_marker'){
        const validRefs=uniqueRefs.filter(r=>usable(ev[r-1],day || ev[r-1]?.appliedDate));
        if(validRefs.length>0){
          const cleaned=trimmed.replace(mfMarker,(full,num)=>{
            const idx=Number(num);
            if(validRefs.includes(idx)){used.add(idx);return full;}
            return '';
          }).replace(/\s{2,}/gu,' ').trim();
          const recheck=mfDetectHardError(cleaned.replace(mfMarker,'').trim(),validRefs,ev,day,options?.userFacts);
          if(!recheck){
            keptBlocks.push(cleaned);
            accepted.push(cleaned);
            verifiedCount++;
            reasons[hardErr]=(reasons[hardErr]||0)+1;
            continue;
          }
        }
      }
      bump(hardErr);
      continue;
    }

    for(const r of uniqueRefs)used.add(r);
    const extraNatural=ev.length?mfMatchNaturalProvisions(bodyWithoutMarkers,fullNormAnswer,ev,day,new Set(uniqueRefs)):[];
    if(extraNatural.length>0){
      for(const idx of extraNatural)used.add(idx);
      const extraTags=extraNatural.map(idx=>`[${idx}]`).join(' ');
      const tagged=`${line} ${extraTags}`;
      keptBlocks.push(tagged);
      accepted.push(tagged);
      restored+=extraNatural.length;
    }else{
      keptBlocks.push(line);
      accepted.push(trimmed);
    }
    verifiedCount++;
    if(options?.reviewed?.has(trimmed))semantic++;
  }

  while(keptBlocks.length && keptBlocks[keptBlocks.length-1]==='')keptBlocks.pop();

  return {
    answer:keptBlocks.join('\n').replace(/\n{3,}/gu,'\n\n').trim(),
    used,
    verifiedCount,
    reasoningCount,
    unverifiedCount,
    wrongRemoved,
    reasons,
    pending,
    semantic,
    restored,
    accepted,
    rejected:wrongRemoved,
    notes:reasoningCount+unverifiedCount
  };
}

function compactDocNameForProse(ev: Evidence): string {
  const title = String(ev.docTitle || '').trim();
  const num = String(ev.docNumber || '').trim();
  if (!title) return num;
  // Rút gọn tiêu đề dài nếu có cụm "quy định chi tiết..." để câu văn tự nhiên
  const shortTitle = title.length > 72 ? `${title.slice(0, 68).trim()}...` : title;
  if (num && !shortTitle.includes(num)) {
    const yearMatch = num.match(/\/(\d{4})\//);
    if (yearMatch && !shortTitle.includes(yearMatch[1]) && /^(?:Bộ\s+luật|Luật)\b/iu.test(shortTitle)) {
      return `${shortTitle} ${yearMatch[1]}`;
    }
    return `${shortTitle} (${num})`;
  }
  return shortTitle;
}

function buildGroupedNaturalCitationPhrase(indices: number[], ev: Evidence[]): string {
  const byDoc = new Map<string, { docLabel: string; provisions: string[] }>();
  const seenKey = new Set<string>();
  let totalAdded = 0;

  for (const idx of indices) {
    const item = ev[idx - 1];
    if (!item || item.sourceType !== 'LAW') continue;
    const prov = String(item.article || '').trim();
    const docLabel = compactDocNameForProse(item);
    if (!prov && !docLabel) continue;
    const dedupeKey = `${docLabel.toLowerCase()}||${prov.toLowerCase()}`;
    if (seenKey.has(dedupeKey)) continue;
    seenKey.add(dedupeKey);

    const groupKey = docLabel.toLowerCase();
    const bucket = byDoc.get(groupKey) || { docLabel, provisions: [] };
    if (prov && !bucket.provisions.includes(prov)) {
      bucket.provisions.push(prov);
    }
    byDoc.set(groupKey, bucket);
    totalAdded++;
    if (totalAdded >= 3) break;
  }

  const parts: string[] = [];
  for (const { docLabel, provisions } of byDoc.values()) {
    if (provisions.length > 0 && docLabel) {
      parts.push(`${provisions.join(', ')} ${docLabel}`);
    } else if (provisions.length > 0) {
      parts.push(provisions.join(', '));
    } else if (docLabel) {
      parts.push(docLabel);
    }
  }
  return parts.join('; ');
}

/**
 * vN3.5 — Chuyển thẻ số [n] thành cách dẫn chiếu tự nhiên trong câu theo đúng văn phong luật sư Việt Nam:
 * - Nếu câu đã nêu rõ Điều/Khoản/Điểm trực tiếp (Mẫu a: "Căn cứ điểm a khoản 3 Điều 27 Luật... thì..."
 *   hoặc Mẫu b: "... (theo khoản 5 Điều 208 Luật Doanh nghiệp 2020)") -> gỡ sạch thẻ [n] thừa ở cuối câu.
 * - Nếu câu chỉ gắn thẻ số [n] ở cuối mà chưa nêu rõ tên Điều/Luật -> tự động chuyển thành "(theo Khoản X Điều Y Tên luật)" ngay trước dấu chấm câu.
 * - Vẫn giữ nguyên 100% danh sách trích dẫn đã xác minh ở panel đối chiếu bên phải.
 */
export function formatNaturalInlineCitations(answer: string, ev: Evidence[]): string {
  if (!answer || !ev.length) return answer;
  const TAG_CLUSTER_RE = /(?:\s*\[(\d{1,3})\])+/g;

  return answer
    .split('\n')
    .map((line) => {
      if (!/\[\d{1,3}\]/.test(line)) return line;

      // Dòng bảng Markdown: thay từng cụm [n] trong từng ô bằng nhãn điều luật gọn
      if (/^\s*\|.*\|\s*$/.test(line)) {
        return line.replace(TAG_CLUSTER_RE, (cluster, _first, offset: number, full: string) => {
          const indices = [...cluster.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1]));
          const beforeCell = full.slice(Math.max(0, full.lastIndexOf('|', offset) + 1), offset);
          if (/(?<![\p{L}\d])điều\s+\d+/iu.test(beforeCell)) return '';
          const phrase = buildGroupedNaturalCitationPhrase(indices, ev);
          return phrase ? ` (${phrase})` : '';
        });
      }

      // Dòng văn bản thường / gạch đầu dòng: xử lý từng cụm [n] theo ngữ cảnh câu chứa nó
      return line.replace(
        /([.,;:!?])?((?:\s*\[\d{1,3}\])+)([.,;:!?])?/g,
        (match, punctBefore: string | undefined, cluster: string, punctAfter: string | undefined, offset: number, full: string) => {
          const indices = [...cluster.matchAll(/\[(\d{1,3})\]/g)].map((m) => Number(m[1]));
          // Lấy câu đứng ngay trước cụm thẻ [n]
          const prevText = full.slice(0, offset);
          const sentenceStart = Math.max(prevText.lastIndexOf('. '), prevText.lastIndexOf('; '), prevText.lastIndexOf('? '), prevText.lastIndexOf('! '));
          const currentSentence = prevText.slice(sentenceStart >= 0 ? sentenceStart + 2 : 0);
          const punct = punctAfter || punctBefore || '';

          // Nếu câu đã ghi rõ "Điều X" / "khoản Y Điều X" hoặc đang ở dòng tổng hợp Căn cứ pháp lý -> bỏ thẻ [n] thừa
          if (/(?<![\p{L}\d])điều\s+\d+/iu.test(currentSentence) || /^\s*(?:[-*•]|\d+[.)])?\s*\*\*.*(?:Luật|Bộ luật|Nghị định|Thông tư|Nghị quyết|Quyết định)/iu.test(full)) {
            return punct;
          }

          const phrase = buildGroupedNaturalCitationPhrase(indices, ev);
          if (!phrase) return punct;
          return ` (theo ${phrase})${punct}`;
        }
      );
    })
    .join('\n')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');
}
