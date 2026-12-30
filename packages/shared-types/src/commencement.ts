export interface LegalScope { article?:string; clause?:string; point?:string }
export interface ScopedDate extends LegalScope { date:string; text:string; subject?:string; until?:string }
export const vietnamDay=(now=Date.now())=>new Date(now+7*3600000).toISOString().slice(0,10);
export function validDay(day?:string|null):day is string {
  return !!day && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().startsWith(day);
}
export const dayAfter=(date:string,days=1)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
export function explicitDate(text:string):string|null {
  const m=text.match(/(?<!\d)(\d{1,2})(?:\s+tháng\s+|[./-])(\d{1,2})(?:\s+năm\s+|[./-])(\d{4})(?!\d)/iu);
  const date=m && m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  return validDay(date)?date:null;
}

// Parse from the right so "điểm a khoản 1 và khoản 2 Điều 2" never spreads a to khoản 2.
export function readScopes(input:string):LegalScope[] {
  const text=input.toLowerCase().replace(/^(?:điều \d+[a-zđ]?[.:]\s*)?(?:bãi bỏ|thay thế|ngưng hiệu lực)\s+/u,'');
  const forward=text.match(/^điều\s+(\d+[a-zđ]?)\s*,?\s*khoản\s+(\d+[a-zđ]?)\s*,?\s*điểm\s+([a-zđ]\d*)(?![\p{L}\d])/u);
  if(forward && !/(?:điều|khoản|điểm)\s+/iu.test(text.slice(forward[0].length)))
    return [{article:forward[1],clause:forward[2],point:forward[3]}];
  const tokens=[...text.matchAll(/(điều|khoản|điểm)\s+((?:\d+[a-zđ]?|[a-zđ]\d*)(?:(?:,\s*|\s+và\s+)(?:\d+[a-zđ]?|[a-zđ]\d*)(?![\p{L}\d]))*)(?![\p{L}\d])/gu)];
  const result:LegalScope[]=[];
  let article:string|undefined,clause:string|undefined;
  for(let i=tokens.length-1;i>=0;i--){
    const [,level,values]=tokens[i];
    const prior=tokens[i-1]?.[1];
    for(const value of values.split(/,\s*|\s+và\s+/).reverse()){
      if(level==='điều'){
        article=value;clause=undefined;
        if(!['khoản','điểm'].includes(prior) || value!==values.split(/,|\s/)[0])result.push({article});
      }else if(level==='khoản'){
        clause=value;
        if(prior!=='điểm' || value!==values.split(/,|\s/)[0])result.push({article,clause});
      }else result.push({article,clause,point:value});
    }
  }
  if(tokens[0]?.[1]==='điều' && tokens[1]?.[1]==='khoản' && !tokens.slice(2).some(t=>t[1]==='điều')){
    const a=tokens[0][2];
    return result.filter(r=>r.clause || r.point).map(r=>({...r,article:a}));
  }
  return result.reverse();
}
export const readScope=(text:string):LegalScope=>readScopes(text)[0] || {};
export const scopeMatches=(s:LegalScope,p:LegalScope)=>!!s.article && s.article===p.article &&
  (!s.clause || s.clause===p.clause) && (!s.point || s.point===p.point);

export function extractCommencement(raw:string, issueDate?:string|null, adoptionDate?:string|null) {
  let effectiveDate:string|null=null,excerpt:string|null=null,expiryDate:string|null=null;
  const parts:ScopedDate[]=[],application:string[]=[],transitions:string[]=[];
  const normalized=raw.normalize('NFC').replace(/\s+/gu,' ');
  const adopted=adoptionDate || explicitDate(normalized.match(/thông qua (?:vào )?ngày [^.;]{6,38}/iu)?.[0] || '');
  for (const line of normalized.split(/\.(?!\d)|;|(?=riêng\s)|,\s*(?=trừ\s+(?:các\s+)?quy\s+định|trừ\s+trường\s+hợp)/iu)) {
    const text=line.trim();
    if(/kỳ tính thuế|áp dụng (?:từ|cho|đối với)/iu.test(text)) application.push(text);
    if(/chuyển tiếp|tiếp tục (?:áp dụng|thực hiện)/iu.test(text))transitions.push(text);
    const m=/(?:có\s+)?hiệu lực(?: thi hành)?\s+(?:kể )?(?:sau (\d{1,4}) ngày (?:kể )?)?từ (?:ngày )?(.+)/iu.exec(text);
    if(!m)continue;
    const prefix=text.slice(0,m.index);
    if(/(?:ngưng|hết|không có|đình chỉ|tạm dừng|chưa có)\s*$/iu.test(prefix) ||
       /\d+\/(?:\d{4}\/)?[\p{L}]+|(?:luật|thông tư|nghị định|quyết định) số\s+/iu.test(prefix))continue;
    const start=m[2].replace(/^(?:được |văn bản này được )/iu,'');
    const anchor=/^(?:ký|kí|ban hành)/iu.test(start)?issueDate:/^thông qua/iu.test(start)?adopted:
      /^\d{1,2}(?:[./-]|\s+tháng)/iu.test(start)?explicitDate(start):null;
    if(!validDay(anchor))continue;
    const date=dayAfter(anchor,Number(m[1]||0));
    const end=start.match(/(?<!liên quan\s)đến\s+(hết\s+)?(?:ngày\s+)?(\d{1,2}(?:\s+tháng\s+|[./-])\d{1,2}(?:\s+năm\s+|[./-])\d{4})/iu);
    const last=explicitDate(end?.[2] || '');
    const until=last?dayAfter(last,end?.[1]?1:0):undefined;
    const scopes=readScopes(prefix);
    if(scopes.length || /riêng|ngoại trừ|^trừ\s+/iu.test(prefix)){
      const subject=prefix.match(/quy định về (.{2,120}?) tại (?:điểm|khoản|điều)/iu)?.[1];
      if (scopes.length) {
        for(const scope of scopes)parts.push({...scope,date,text,...(subject?{subject}:{}),...(until?{until}:{})});
      } else {
        parts.push({date,text,...(subject?{subject}:{}),...(until?{until}:{})});
      }
    } else if(!effectiveDate && !/kỳ tính thuế/iu.test(prefix)){
      effectiveDate=date;excerpt=text;expiryDate=until || null;
    }
  }
  return {effectiveDate,excerpt,parts,expiryDate,application,transitions};
}
