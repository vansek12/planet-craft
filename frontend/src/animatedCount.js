// Independent app implementation inspired by the Count Up interaction reference
// https://reactbits.dev/text-animations/count-up (David Haz, MIT + Commons Clause).
// Place-value reels in countReels.js follow the supplied CountUp source; see /third-party/react-bits-LICENSE.txt.
export const DEFAULT_COUNT_MS = 260;
export const MAX_COUNT_MS = 480;
const finite = value => typeof value === 'number' && Number.isFinite(value);
export const countValue = value => finite(value) ? value : null;

export function planCount(from, target, now, duration = DEFAULT_COUNT_MS, previousDeadline = null, progress = false) {
  if (!finite(from) || !finite(target) || !finite(now) || from === target || (progress && from > target)) return null;
  const ms = finite(duration) ? Math.min(MAX_COUNT_MS, Math.max(0, duration)) : DEFAULT_COUNT_MS;
  if (!ms) return null;
  // Frequent IPC progress updates cannot keep the display behind forever.
  const deadline = finite(previousDeadline) ? previousDeadline : now + MAX_COUNT_MS;
  const end = Math.min(now + ms, deadline);
  if (end <= now) return null;
  return { from, target, start:now, end, deadline };
}
export function sampleCount(plan, now) {
  if (!plan || !finite(now) || now >= plan.end) return { value:plan?.target ?? null, done:true };
  const t = Math.max(0, Math.min(1, (now-plan.start) / (plan.end-plan.start)));
  const eased = 1 - (1-t)**3;
  const low=Math.min(plan.from,plan.target),high=Math.max(plan.from,plan.target);
  return { value:Math.max(low,Math.min(high,plan.from+(plan.target-plan.from)*eased)),done:false };
}
export function countMotionAllowed(doc) {
  const view=doc?.defaultView, flags=doc?.documentElement?.dataset;
  return !!(view && flags?.motion==='full' && flags.pcAnimatedCountEnabled!=='false' && flags.paused!=='true' && flags.effectsPaused!=='true' && !doc.hidden
    && !view.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    && !view.matchMedia?.('(forced-colors: active)')?.matches);
}

// One RAF and one set of cancellation listeners per active document. Nothing
// is registered while idle. Hidden/minimized/game/off/reduced settles to the
// authoritative target immediately, and does not replay on return.
const groups = new WeakMap();
function groupFor(doc) {
  const old=groups.get(doc);
  if(old)return old;
  const view=doc.defaultView,entries=new Set();
  const media=['(prefers-reduced-motion: reduce)','(forced-colors: active)'].map(q=>view.matchMedia?.(q)).filter(Boolean);
  let frame=0,closed=false;
  const group={ entries,remove,ensureFrame };
  const close=()=>{
    if(closed)return;
    closed=true;
    if(frame)view.cancelAnimationFrame?.(frame);
    observer?.disconnect();
    doc.removeEventListener?.('visibilitychange',check);
    for(const m of media)m.removeEventListener?.('change',check);
    if(groups.get(doc)===group)groups.delete(doc);
  };
  function remove(entry){entries.delete(entry);if(!entries.size)close();}
  function settle(entry){if(entries.delete(entry))entry.finish();if(!entries.size)close();}
  function check(){if(!countMotionAllowed(doc))for(const e of [...entries])settle(e);}
  function tick(now) {
    frame=0;
    if(!countMotionAllowed(doc)){check();return;}
    for(const entry of [...entries]){
      if(!entry.element.isConnected){settle(entry);continue;}
      if(!entry.step(now))remove(entry);
    }
    ensureFrame();
  }
  function ensureFrame(){if(!closed&&entries.size&&!frame)frame=view.requestAnimationFrame(tick);}
  const observer=view.MutationObserver ? new view.MutationObserver(check) : null;
  observer?.observe(doc.documentElement,{ attributes:true,attributeFilter:['data-motion','data-paused','data-effects-paused','data-pc-animated-count-enabled'] });
  doc.addEventListener?.('visibilitychange',check);
  for(const m of media)m.addEventListener?.('change',check);
  groups.set(doc,group);
  return group;
}
export function trackCount(element,step,finish) {
  const doc=element?.ownerDocument;
  if(!element?.isConnected || !countMotionAllowed(doc) || typeof doc.defaultView.requestAnimationFrame!=='function'){
    finish();return ()=>{};
  }
  const group=groupFor(doc), entry={element,step,finish};
  group.entries.add(entry);group.ensureFrame();
  return ()=>group.remove(entry);
}

// Only opt-in read-only facts may use a one-time intro, never progress or
// editable values. A bounded document-local history prevents remount/hover
// from restarting a cosmetic count (no persisted data and no global timers).
const seenByDocument=new WeakMap();
export function claimCountIntro(doc,key) {
  if(!doc||typeof key!=='string'||!key)return false;
  let seen=seenByDocument.get(doc);
  if(!seen){seen=new Set();seenByDocument.set(doc,seen);}
  if(seen.has(key))return false;
  seen.add(key);
  if(seen.size>512)seen.delete(seen.values().next().value);
  return true;
}

const localeOf=lang=>lang==='ru'?'ru-RU':'en-US';
// Cache the small fixed set of formatting strategies used during animation.
const intlCache=new Map();
function intl(locale,options) {
  const key=locale+':'+JSON.stringify(options);
  let fmt=intlCache.get(key);
  if(!fmt){fmt=new Intl.NumberFormat(locale,options);intlCache.set(key,fmt);if(intlCache.size>48)intlCache.delete(intlCache.keys().next().value);}
  return fmt;
}
export function exactBytes(value,lang){return formatCount(value,lang)+' '+(lang==='ru'?'Б':'B');}
export function exactRam(value,lang){return value%1024===0?formatRamStat(value,value,lang):formatCount(value,lang)+' '+(lang==='ru'?'МБ':'MB');}
export function formatCount(value,lang='en',digits=0){
  if(!finite(value))return '—';
  return intl(localeOf(lang),{maximumFractionDigits:Math.max(0,Math.min(3,digits))}).format(value);
}
export function byteUnitKey(value,lang='en'){
  return lang+':'+(value>=1048576?'MB':value>=1024?'KB':'B');
}
export function formatTransferCount(value,target,lang='en'){
  if(!finite(value)||!finite(target))return '—';
  const unit=target>=1048576?[1048576,'MB','МБ',1]:target>=1024?[1024,'KB','КБ',1]:[1,'B','Б',0];
  const [factor,en,ru,decimals]=unit;
  return intl(localeOf(lang),{minimumFractionDigits:decimals,maximumFractionDigits:decimals,useGrouping:false}).format(Math.max(0,value/factor))+' '+(lang==='ru'?ru:en);
}
export function formatRamStat(value,target,lang='en'){
  if(!finite(value)||!finite(target)||target<=0)return '—';
  return formatCount(value/1024,lang,1)+' '+(lang==='ru'?'ГБ':'GB');
}
export function formatStorageCount(value,target,lang='en'){
  if(!finite(value)||!finite(target))return '—';
  const unit=target>=1073741824?[1073741824,'GB','ГБ',2]:target>=1048576?[1048576,'MB','МБ',1]:[1024,'KB','КБ',0];
  const [factor,en,ru,decimals]=unit;
  const shown=decimals===0&&value>0?Math.max(1,Math.round(value/factor)):value/factor;
  return intl(localeOf(lang),{minimumFractionDigits:decimals,maximumFractionDigits:decimals,useGrouping:false}).format(Math.max(0,shown))+' '+(lang==='ru'?ru:en);
}
export function formatMemoryCount(value,target,lang='en'){
  if(!finite(value)||!finite(target)||target<=0)return '—';
  const gib=Number.isInteger(target/1024);
  return formatCount(value/(gib?1024:1),lang,gib?1:0)+' '+(lang==='ru'?(gib?'ГБ':'МБ'):(gib?'GB':'MB'));
}
// Fix Intl's compact unit to the authoritative destination for the entire
// count (1.2M/1,2 млн), so the suffix does not flicker across unit thresholds.
export function formatCompactCount(value,target,lang='en'){
  if(!finite(value)||!finite(target))return '—';
  const locale=localeOf(lang);
  const fmt=intl(locale,{notation:'compact',maximumFractionDigits:1});
  if(value===target)return fmt.format(target);
  const parts=fmt.formatToParts(target),unit=parts.find(p=>p.type==='compact')?.value;
  if(!unit)return intl(locale,{maximumFractionDigits:0}).format(value);
  let scale=1;
  for(const candidate of [1e3,1e6,1e9,1e12,1e15]){
    if(fmt.formatToParts(candidate).some(p=>p.type==='compact'&&p.value===unit)){scale=candidate;break;}
  }
  if(scale===1)return fmt.format(value);
  const number=intl(locale,{maximumFractionDigits:1,useGrouping:false}).format(value/scale);
  let inserted=false;
  return parts.map(part=>{
    if(['integer','decimal','fraction','group','minusSign','plusSign'].includes(part.type)){
      if(inserted)return '';
      inserted=true;return number;
    }
    return part.value;
  }).join('');
}
