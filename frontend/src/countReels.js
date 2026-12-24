// Planet Craft's Vue renderer for React Bits CountUp (David Haz, MIT + Commons Clause).
// See /third-party/react-bits-LICENSE.txt. Same place-value reels, 1.2em cells and capped stagger;
// localized labels, bounded retargeting and application motion policies are launcher-specific.
const clamp = t => Math.max(0, Math.min(1, t));
const mod = n => ((n % 10) + 10) % 10;
const pattern = /^(.*?)(\d(?:[\d.,\u00a0\u202f ]*\d)?)([^\d]*)$/u;

function splitLabel(text, lang) {
  const match = pattern.exec(text);
  if (!match) return null;
  const [whole, prefix, body, suffix] = match;
  const decimal = lang === 'ru' ? ',' : '.';
  const [integer, fraction = '', extra] = body.split(decimal);
  const digits=integer.replace(lang==='ru'?/[ \u00a0\u202f]/g:/,/g,'');
  if(extra!==undefined||!/^[0-9]+$/.test(digits)||!/^\d*$/.test(fraction)||digits.length+fraction.length>13)return null;
  return {whole, prefix, suffix, integer, digits, fraction, decimal};
}

export function reserveCountLabel(text, lang, minDigits=0) {
  const parts=splitLabel(text,lang);
  if(!parts)return text;
  return parts.prefix+'8'.repeat(Math.max(0, Math.min(12,minDigits)-parts.digits.length))
    +parts.integer.replace(/\d/g,'8')+(parts.fraction?parts.decimal+'8'.repeat(parts.fraction.length):'')+parts.suffix;
}

export function buildCountReels(startText,endText,lang,prior) {
  const a=splitLabel(startText,lang), b=splitLabel(endText,lang);
  if(!a||!b||a.prefix!==b.prefix||a.suffix!==b.suffix||startText===endText&&!prior)return null;
  const group=lang==='ru'?'\u00a0':',', grouping=b.integer.length!==b.digits.length||a.integer.length!==a.digits.length;
  const width=Math.max(a.digits.length,b.digits.length),precision=Math.max(a.fraction.length,b.fraction.length);
  const number=p=>Number(p.digits+'.'+p.fraction);
  const digit=(p,k)=>k>=0?p.digits.at(-1-k):p.fraction[-1-k];
  const distance=number(b)-number(a),up=distance>=0;
  let m={slots:[],digits:width+precision};
  const mark=(str,key,from=1,to=1,slot=0)=>{if(str)m.slots.push({str,key,from,to,slot})};
  mark(b.prefix,'prefix');
  for(let k=width-1;k>=-precision;k--){
    const slot=width-1-k,old=digit(a,k),next=digit(b,k);
    if(k===-1)mark(b.decimal,'decimal',+!!a.fraction,+!!b.fraction,slot);
    const previous=prior?.get(k),from=previous?.pos??Number(old??0), target=Number(next??0);
    const base=up?mod(target-from):-mod(from-target);
    const turns=Math.min(Math.floor(Math.abs(distance)/(10**(k+1))),Math.max(0,3-(m.digits-1-slot)));
    m.slots.push({k,slot,key:'digit'+k,from,to:from+base+(up?10:-10)*turns,
      startOpacity:previous?.opacity??Number(old!==undefined),endOpacity:Number(next!==undefined)});
    if(grouping&&k>0&&k%3===0)mark(group,'group'+k,+(a.digits.length>k),+(b.digits.length>k),slot);
  }
  mark(b.suffix,'suffix');
  return m;
}

// The original easeOut is cubic-bezier(.33,1,.68,1). Invert its time axis.
export function reelEase(t) {
  if(t<=0||t>=1)return clamp(t);
  let u=t;
  for(let i=0;i<2;i++){
    const x=u*(.99+u*(.06-.05*u)),slope=.99+u*(.12-.15*u);
    u=clamp(u-(x-t)/slope);
  }
  return 1-(1-u)**3;
}

export function sampleReels(m,elapsed,duration) {
  const delay=m.digits>1?Math.min(70,duration*.4/(m.digits-1)):0,span=Math.max(1,duration-delay*(m.digits-1));
  return m.slots.map(col=>{
    const t=clamp((elapsed-col.slot*delay)/span),u=reelEase(t);
    if(col.str!==undefined)return {...col,opacity:col.from+(col.to-col.from)*u};
    const pos=col.from+(col.to-col.from)*u,base=Math.floor(pos);
    return {...col,pos,opacity:col.startOpacity+(col.endOpacity-col.startOpacity)*u,
      offset:-(1+pos-base)*1.2,cells:[mod(base-1),mod(base),mod(base+1),mod(base+2)]};
  });
}
