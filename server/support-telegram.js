'use strict';
// Private Telegram integration. No Telegram API error, request URL, secret,
// numeric chat identifier or uploaded bytes are ever logged by this module.
const {createHmac,timingSafeEqual}=require('node:crypto');
const PATH='/api/support/telegram/webhook';
const WEBHOOK_URL='https://planet-craft.onrender.com'+PATH;
const API='https://api.telegram.org';
const FILE_LIMIT=1024*1024, UPDATE_LIMIT=64*1024, TEXT_LIMIT=2000;
const CATEGORIES=['complaint','bug','suggestion','question','feedback'];
const TYPES=new Set(['image/jpeg','image/png','image/webp','text/plain']);
const idOk=s=>typeof s==='string'&&/^[1-9]\d{0,15}$/.test(s)&&Number.isSafeInteger(Number(s));
const fileOk=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,400}$/.test(s);
const intSize=n=>Number.isSafeInteger(n)&&n>0&&n<=FILE_LIMIT;
const error=(code,status=503)=>Object.assign(new Error(code),{code,status});
const dimension=(w,h)=>Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=8192&&h<=8192&&w*h<=16777216;
function redact(text){
 return String(text??'')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'')
  .replace(/-----BEGIN [^\n-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n-]*PRIVATE KEY-----|$)/gi,'[REDACTED]')
  .replace(/\b(?:glpat-|xox[baprs]-|sk-)[A-Za-z0-9_-]{12,}/g,'[REDACTED]')
  .replace(/\b(?:https:\/\/)?(?:api\.telegram\.org\/(?:file\/)?bot)?\d{5,16}:[A-Za-z0-9_-]{28,120}/gi,'[REDACTED]')
  .replace(/https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_.-]+/gi,'[REDACTED]')
  .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,'[REDACTED]')
  .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._+/~=-]{6,}/gi,'[REDACTED]')
  .replace(/(["']?(?:access[_-]?token|refresh[_-]?token|client[_-]?token|api[_-]?key|bot[_-]?token|password|sessionid)["']?\s*[:=]\s*["']?)[^\s,;"'}]+/gi,'$1[REDACTED]')
  .replace(/(--(?:accessToken|clientToken|password)\s+)\S+/gi,'$1[REDACTED]')
  .replace(/\b[A-Z]:\\Users\\[^\\\s\r\n]+\\/gi,'C:\\Users\\[user]\\')
  .replace(/\/(?:home|Users)\/[^/\s\r\n]+\//g,'/home/[user]/');
}
// Old reply-keyboard labels still work for clients with a cached v1 keyboard.
const UX=require('./support-user-ux');
const COPY={
 ru:{cats:['🚩 Жалоба','🐛 Ошибка','💡 Предложение','❓ Вопрос','💬 Отзыв'],statusBtn:'📨 Моё обращение',faqBtn:'📖 FAQ',langBtn:'🌐 Язык',hintDownload:'Актуальные установщики: https://github.com/vansek12/planet-craft/releases/latest',hintLogs:'Для диагностики укажи версию Minecraft, загрузчик модов и нужный фрагмент latest.log. Убери секреты и личные данные.'},
 en:{cats:['🚩 Complaint','🐛 Bug','💡 Suggestion','❓ Question','💬 Feedback'],statusBtn:'📨 My ticket',faqBtn:'📖 FAQ',langBtn:'🌐 Language',hintDownload:'Current installers: https://github.com/vansek12/planet-craft/releases/latest',hintLogs:'Include your Minecraft version, mod loader and the relevant part of latest.log. Remove credentials and personal details.'}
};

function normalizedAttachment(msg){
 if(Array.isArray(msg.photo)&&msg.photo.length<=32){
  const best=msg.photo.filter(p=>p&&fileOk(p.file_id)&&intSize(p.file_size)&&dimension(p.width,p.height)).sort((a,b)=>b.width*b.height-a.width*a.height)[0];
  return best?{fileId:best.file_id,name:'screenshot.jpg',mime:'image/jpeg',size:best.file_size}:null;
 }
 const d=msg.document;
 if(!d||!fileOk(d.file_id)||!intSize(d.file_size)||typeof d.file_name!=='string'||d.file_name.length>255)return null;
 const n=d.file_name.toLowerCase(),m=String(d.mime_type||'').toLowerCase();
 if(m==='image/png'&&n.endsWith('.png'))return {fileId:d.file_id,name:'screenshot.png',mime:m,size:d.file_size};
 if(m==='image/jpeg'&&/\.jpe?g$/.test(n))return {fileId:d.file_id,name:'screenshot.jpg',mime:m,size:d.file_size};
 if(m==='image/webp'&&n.endsWith('.webp'))return {fileId:d.file_id,name:'screenshot.webp',mime:m,size:d.file_size};
 if((m===''||m==='text/plain'||m==='application/octet-stream')&&/\.(?:log|txt)$/.test(n))return {fileId:d.file_id,name:'diagnostic.'+(n.endsWith('.log')?'log':'txt'),mime:'text/plain',size:d.file_size};
 return null;
}
function parseUpdate(update){
 if(!update||!Number.isSafeInteger(update.update_id)||update.update_id<0)return null;
 const m=update.message;
 if(!m||m.chat?.type!=='private'||!Number.isSafeInteger(m.chat.id)||!idOk(String(m.chat.id))||m.from?.is_bot!==false||m.from.id!==m.chat.id||m.sender_chat||m.business_connection_id)return null;
 const input={updateId:update.update_id,chatId:String(m.chat.id),initialLocale:/^en(?:-|$)/i.test(String(m.from.language_code||''))?'en':'ru',kind:'session'};
 const msg=typeof m.text==='string'?m.text:typeof m.caption==='string'?m.caption:'';
 if(msg.length>TEXT_LIMIT)return {input,intent:'long'};
 const raw=redact(msg).trim(), l=raw.toLowerCase();
 if(m.photo||m.document){const a=normalizedAttachment(m);if(!a)return {input,intent:'file'};return {input:{...input,kind:'message',text:raw,attachments:[a]},intent:'message'};}
 if(!raw)return {input,intent:'fileUnknown'};
 if(l==='русский'||l==='/ru')return {input:{...input,locale:'ru'},intent:'changed'};
 if(l==='english'||l==='/en')return {input:{...input,locale:'en'},intent:'changed'};
 if(/^\/start(?: [a-z0-9_-]{1,64})?$/.test(l))return {input,intent:'welcome'};
 if(l==='/new')return {input,intent:'choose'};if(l==='/menu'||l==='/cancel')return {input,intent:'cancel'};
 if(l==='/forget')return {input,intent:'forget'};
 if(l==='/forget_confirm')return {input,intent:'forget_confirm'};
 if(l==='/privacy')return {input,intent:'privacy'};
 if(l==='/help')return {input,intent:'help'};
 if(l==='/close')return {input:{...input,kind:'close'},intent:'close'};
 if(['/language','/lang',COPY.ru.langBtn.toLowerCase(),COPY.en.langBtn.toLowerCase()].includes(l))return {input,intent:'lang'};
 if(['/status',COPY.ru.statusBtn.toLowerCase(),COPY.en.statusBtn.toLowerCase()].includes(l))return {input:{...input,wantStatus:true},intent:'status'};
 if(['/faq',COPY.ru.faqBtn.toLowerCase()].includes(l))return {input,intent:'faq'};
 for(let i=0;i<CATEGORIES.length;i++)if([COPY.ru.cats[i].toLowerCase(),COPY.en.cats[i].toLowerCase(),'/'+CATEGORIES[i]].includes(l))return {input:{...input,kind:'category',category:CATEGORIES[i]},intent:'selected'};
 if(l.startsWith('/'))return {input,intent:'unknown'};
 return {input:{...input,kind:'message',text:raw,attachments:[]},intent:'message'};
}
function autoTip(text,locale){
 const t=(text||'').toLowerCase(),v=COPY[locale];
 if(/(?:where|how).{0,22}download|где.{0,18}скачать|откуда.{0,18}скачать|download link/.test(t))return v.hintDownload;
 if(/crash(?:es)? on (?:start|launch)|вылета(?:ет|ют) при запуске|каки[ех] (?:нужны )?логи|which log|what logs/.test(t))return v.hintLogs;
 return '';
}
function parseCallback(update,botId){
 const q=update?.callback_query,m=q?.message;
 if(!Number.isSafeInteger(update?.update_id)||update.update_id<0||!q||!m||q.inline_message_id||q.game_short_name||!Number.isSafeInteger(m.message_id)||m.message_id<=0||m.date===0||m.chat?.type!=='private'||!idOk(String(m.chat.id))||m.chat.id!==q.from?.id||q.from.is_bot!==false||m.from?.is_bot!==true||String(m.from.id)!==botId||m.sender_chat||m.business_connection_id||m.forward_origin||typeof q.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(q.id)||typeof q.data!=='string'||Buffer.byteLength(q.data)>64)return null;
 let action=q.data.startsWith('u:')?q.data.slice(2):/^a2:user:[a-f0-9]{12}$/.test(q.data)?'home':null;if(!action)return null;
 const input={updateId:update.update_id,chatId:String(q.from.id),initialLocale:/^en(?:-|$)/i.test(String(q.from.language_code||''))?'en':'ru',kind:'session'};
 if(/^choose:(complaint|bug|suggestion|question|feedback)$/.test(action)){input.kind='category';input.category=action.split(':')[1];}
 else if(/^lang:(ru|en)$/.test(action)){input.locale=action.split(':')[1];action='langdone';}
 else if(!/^(home|new|list|language|privacy|faq|cancel|forget|erase:[a-f0-9]{12}|(?:card|add|close):PC-\d{6,12}|yes:PC-\d{6,12}:[a-f0-9]{12}|rate:PC-\d{6,12}:[1-5])$/.test(action))action='unknown';
 input.ui=action;
 return {input,intent:'callback',cb:{id:q.id,messageId:m.message_id,media:Array.isArray(m.photo)&&m.photo.length>0}};
}
function uiFor(p){
 return ({message:'write',long:'long',welcome:'hello',choose:'new',help:'home',privacy:'privacy',selected:'choose:'+p.input.category,changed:'langdone',lang:'language',faq:'faq',status:'latest',close:'closeLatest',forget:'forget',forget_confirm:'erase:command',file:'file',fileUnknown:'format',cancel:'cancel',unknown:'unknown'})[p.intent]||'unknown';
}

function safeImage(b,type){
 if(type==='image/png'){
  if(b.length<45||!b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||b.readUInt32BE(8)!==13||b.toString('ascii',12,16)!=='IHDR'||!dimension(b.readUInt32BE(16),b.readUInt32BE(20)))return false;
  let p=8, image=false;
  for(let n=0;p+12<=b.length&&n<4096;n++){const len=b.readUInt32BE(p),tag=b.toString('latin1',p+4,p+8);if(p+12+len>b.length||['acTL','fcTL','fdAT'].includes(tag))return false;
   if(tag==='IDAT'&&len>0)image=true;if(tag==='IEND')return image&&len===0&&p+12===b.length;p+=12+len;}return false;
 }
 if(type==='image/jpeg'){
  if(b.length<20||b[0]!==255||b[1]!==216||b[b.length-2]!==255||b[b.length-1]!==217)return false;
  let p=2,found=false;
  for(let n=0;p+4<=b.length&&n<4096;n++){if(b[p++]!==255)return false;while(b[p]===255)p++;const marker=b[p++];if(marker===0||marker===216||marker===217||p+2>b.length)return false;
   const len=b.readUInt16BE(p);if(len<2||p+len>b.length)return false;
   if([0xc0,0xc1,0xc2].includes(marker)){if(found||len<8||!dimension(b.readUInt16BE(p+5),b.readUInt16BE(p+3)))return false;found=true;}
   if(marker===0xda)return found&&p+len<b.length-2;p+=len;
  }return false;
 }
 if(type==='image/webp'){
  if(b.length<24||b.toString('latin1',0,4)!=='RIFF'||b.readUInt32LE(4)!==b.length-8||b.toString('latin1',8,12)!=='WEBP')return false;
  let p=12,frame=false,ext=false;
  for(let n=0;p+8<=b.length&&n<256;n++){const tag=b.toString('latin1',p,p+4),len=b.readUInt32LE(p+4),q=p+8;if(q+len>b.length)return false;
   if(tag==='ANIM'||tag==='ANMF')return false;
   if(tag==='VP8X'){if(ext||len!==10||b[q]&2||!dimension(1+b.readUIntLE(q+4,3),1+b.readUIntLE(q+7,3)))return false;ext=true;}
   if(tag==='VP8 '){if(frame||len<10||(b[q]&1)||b[q+3]!==0x9d||b[q+4]!==1||b[q+5]!==0x2a||!dimension(b.readUInt16LE(q+6)&16383,b.readUInt16LE(q+8)&16383))return false;frame=true;}
   if(tag==='VP8L'){if(frame||len<5||b[q]!==0x2f)return false;const dims=b.readUInt32LE(q+1);if(!dimension((dims&16383)+1,((dims>>>14)&16383)+1))return false;frame=true;}
   p=q+len+(len%2);if(p===b.length)return frame;}return false;
 }
 return false;
}
async function bounded(response,max){
 const declared=response.headers?.get?.('content-length');
 if(declared!==null&&declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>max)){await response.body?.cancel?.().catch(()=>{});throw error('SUPPORT_TELEGRAM_LIMIT');}
 const reader=response.body?.getReader?.();if(!reader)throw error('SUPPORT_TELEGRAM_RESPONSE');
 const chunks=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max){await reader.cancel().catch(()=>{});throw error('SUPPORT_TELEGRAM_LIMIT');}chunks.push(Buffer.from(value));}}
 finally{try{reader.releaseLock();}catch{}}
 return Buffer.concat(chunks,total);
}
function createSupportTelegram({token='',webhookSecret,store,fetchImpl=globalThis.fetch,clock=Date.now}={}){
 const validToken=typeof token==='string'&&/^[1-9]\d{0,15}:[A-Za-z0-9_-]{30,120}$/.test(token);
 const secret=webhookSecret===undefined||webhookSecret===''?(validToken?createHmac('sha256',token).update('PlanetCraft/Support/TelegramWebhook/v1','utf8').digest('base64url'):''):webhookSecret;
 const configured=validToken&&typeof secret==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(secret);
 const expected=configured?Buffer.from(secret,'ascii'):Buffer.alloc(0);
 let state={configured,webhookReady:false,botUsername:null,setupState:configured?'unchecked':'not_configured',lastWebhookAt:null,pendingUpdates:null,callbacksReady:false};
 let active=0, management=null, managementInstalls=false, budget=[];
 const status=()=>({...state});
 function authorized(value){if(!configured||typeof value!=='string'||value.length!==expected.length||!/^[A-Za-z0-9_-]+$/.test(value))return false;return timingSafeEqual(expected,Buffer.from(value,'ascii'));}
 const botId=validToken?token.split(':',1)[0]:'';
 async function call(method,body={}){
  if(!configured)throw error('SUPPORT_TELEGRAM_NOT_CONFIGURED');
  if(!['getMe','getWebhookInfo','setWebhook','sendMessage','getFile','sendPhoto','sendDocument','editMessageText','editMessageCaption','answerCallbackQuery'].includes(method))throw error('SUPPORT_TELEGRAM_METHOD');
  const multi=body instanceof FormData;
  let resp;
  try{resp=await fetchImpl(API+'/bot'+token+'/'+method,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',headers:multi?{}:{'Content-Type':'application/json'},body:multi?body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});}
  catch{throw error('SUPPORT_TELEGRAM_UNCERTAIN');}
  let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(resp,64*1024)));}catch{}
  if(resp.ok&&data?.ok===true&&Object.hasOwn(data,'result'))return data.result;
  const explicit=!resp.ok&&resp.status>=400&&resp.status<500&&data?.ok===false&&data.error_code===resp.status,code=resp.status;
  if(code===429&&explicit){const e=error('SUPPORT_TELEGRAM_RATE');e.deliveryHttpStatus=429;e.retryAfter=Math.max(1,Math.min(86400,Number.isSafeInteger(data?.parameters?.retry_after)&&data.parameters.retry_after>=1?data.parameters.retry_after:60));throw e;}
  if((method==='editMessageText'||method==='editMessageCaption')&&code===400&&typeof data?.description==='string'){
   if(/^Bad Request: message is not modified\b/i.test(data.description))throw error('SUPPORT_MENU_UNCHANGED');
   if(/^Bad Request: (?:message (?:to edit not found|can't be edited)\b|there is no (?:text|caption) in the message to edit\b)/i.test(data.description))throw error('SUPPORT_MENU_GONE');
  }
  const e=error(code>=400&&code<500?'SUPPORT_TELEGRAM_REJECTED':'SUPPORT_TELEGRAM_UNCERTAIN');if(code>=400&&code<=599)e.deliveryHttpStatus=code;if(explicit&&code>=400&&code<500)e.provenRejected=true;throw e;
 }

 async function manage(install){
  if(!configured)return status();
  if(management){const pending=management,includesSetup=managementInstalls;await pending;if(!install||includesSetup)return status();return manage(true);}
  const current=(async()=>{
   try{
    const me=await call('getMe'),u=me?.username;
    if(me?.is_bot!==true||typeof u!=='string'||!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(u))throw error('SUPPORT_TELEGRAM_RESPONSE');
    state.botUsername=u;
    let info=await call('getWebhookInfo');if(typeof info?.url!=='string')throw error('SUPPORT_TELEGRAM_RESPONSE');
    function record(i){state.callbacksReady=Array.isArray(i.allowed_updates)&&i.allowed_updates.includes('callback_query');state.pendingUpdates=Number.isSafeInteger(i.pending_update_count)&&i.pending_update_count>=0?i.pending_update_count:null;state.webhookReady=i.url===WEBHOOK_URL;state.setupState=i.url===WEBHOOK_URL?'ready':i.url===''?'not_registered':'foreign_webhook';}
    record(info);
    if(install&&(!info.url||info.url===WEBHOOK_URL)){
     if(await call('setWebhook',{url:WEBHOOK_URL,secret_token:secret,allowed_updates:['message','callback_query'],max_connections:1,drop_pending_updates:false})!==true)throw error('SUPPORT_TELEGRAM_RESPONSE');
     info=await call('getWebhookInfo');if(typeof info?.url!=='string')throw error('SUPPORT_TELEGRAM_RESPONSE');record(info);
    }
   }catch{state.webhookReady=false;state.setupState='unavailable';}
   return status();
  })();
  managementInstalls=install;management=current;try{const checked=await current;if(checked.webhookReady&&checked.callbacksReady&&checked.setupState==='ready')void admin?.startDrain?.();return checked;}finally{if(management===current){management=null;managementInstalls=false;}}
 }
 function failure(e,forReply=false){if(e.code==='SUPPORT_TELEGRAM_RATE')return {delivery:'failed',retryAfter:e.retryAfter,...(forReply?{deliveryError:'rate_limited',deliveryHttpStatus:429}:{})};if(e.code==='SUPPORT_MENU_UNCHANGED')return {delivery:'sent'};if(e.code==='SUPPORT_MENU_GONE')return {delivery:'failed',notEditable:true};if(forReply)return e.provenRejected?{delivery:'failed',deliveryError:'rejected',deliveryHttpStatus:e.deliveryHttpStatus}:{delivery:'unknown',deliveryError:'unknown',deliveryHttpStatus:e.deliveryHttpStatus??null};return {delivery:e.code==='SUPPORT_TELEGRAM_REJECTED'?'failed':'unknown'};}
 const delivered=r=>Number.isSafeInteger(r?.message_id)&&r.message_id>0?{delivery:'sent',messageId:r.message_id}:{delivery:'unknown'};
 const captionFits=s=>s.replace(/<\/?(?:b|i)>/g,'').replace(/&(?:lt|gt|amp);/g,'x').length<=1024;
 async function confirmedRateRetry(fn){const r=await fn();if(r.delivery!=='failed'||!Number.isInteger(r.retryAfter)||r.retryAfter<1||r.retryAfter>2)return r;await new Promise(ok=>setTimeout(ok,r.retryAfter*1000));return fn();}
 async function textAction(chatId,text,reply_markup,messageId=0,html=false,media=false,forReply=false){
  if(!configured||!idOk(chatId)||typeof text!=='string'||text.length<1||text.length>(html?15000:4096)||!Number.isSafeInteger(messageId)||messageId<0)return {delivery:'failed'};
  if(media&&!captionFits(text))return {delivery:'failed',notEditable:true};
  const data=media?{chat_id:chatId,caption:text}:{chat_id:chatId,text,link_preview_options:{is_disabled:true}};
  if(messageId)data.message_id=messageId;else data.protect_content=true;
  if(html)data.parse_mode='HTML';if(reply_markup)data.reply_markup=reply_markup;
  try{const result=await call(messageId?(media?'editMessageCaption':'editMessageText'):'sendMessage',data);if(forReply&&(!Number.isSafeInteger(result?.chat?.id)||String(result.chat.id)!==chatId||result.chat.type!=='private'||result.from!==undefined&&(String(result.from?.id)!==botId||result.from?.is_bot!==true)))return {delivery:'unknown',deliveryError:'unknown'};const receipt=delivered(result);if(forReply&&receipt.delivery==='unknown')return {delivery:'unknown',deliveryError:'unknown'};return receipt;}catch(e){return failure(e,forReply);}
 }
 async function ack(id){if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(id))return;try{await call('answerCallbackQuery',{callback_query_id:id});}catch{}}
 async function sendBinary(chatId,method,key,name,mime,buf,extra={}){
  if(!configured||!idOk(chatId)||!Buffer.isBuffer(buf)||buf.length<1||buf.length>FILE_LIMIT)return {delivery:'failed'};
  const body=new FormData();body.append('chat_id',chatId);body.append('protect_content','true');
  for(const [k,v] of Object.entries(extra))body.append(k,v);
  body.append(key,new Blob([buf],{type:mime}),name);
  try{return delivered(await call(method,body));}catch(e){return failure(e);}
 }
 const assets=Object.freeze({orbit:'support-banner-orbit.png',wordmark:'support-banner-wordmark.png',orbitRu:'support-banner-orbit-ru.png',wordmarkRu:'support-banner-wordmark-ru.png'}),banners=new Map();
 async function banner(chatId,name,menu){
  if(!Object.hasOwn(assets,name)||!captionFits(menu.text))return {delivery:'failed'};try{
   if(!banners.has(name)){const b=await require('node:fs/promises').readFile(require('node:path').join(__dirname,assets[name]));if(b.length>FILE_LIMIT||!safeImage(b,'image/png'))return {delivery:'failed'};banners.set(name,b);}
   // One provider operation carries both the complete notice and the working menu.
   return await sendBinary(chatId,'sendPhoto','photo','planet-craft-support.png','image/png',banners.get(name),{caption:menu.text,parse_mode:'HTML',reply_markup:JSON.stringify(menu.reply_markup)});
  }catch{return {delivery:'failed'};}
 }
 async function sendReply(chatId,text,context={}){
  if(!configured)return {delivery:'failed',deliveryError:'not_ready'};
  if(!idOk(chatId)||typeof text!=='string'||!text.trim()||[...text].length>TEXT_LIMIT)return {delivery:'failed',deliveryError:'invalid_reply'};
  let s;
  if(!context.id)s=await textAction(chatId,redact(text),undefined,0,false,false,true);
  else{let p;try{p=(await store.getSettings()).presentation;}catch{}const r=UX.renderReply(redact(text),context,p);s=await textAction(chatId,r.text,r.reply_markup,0,true,false,true);}
  return {delivery:s.delivery,deliveryError:s.deliveryError??null,deliveryHttpStatus:s.deliveryHttpStatus??null,retryAfter:s.retryAfter??null};
 }

 async function fetchAttachment(fileId,meta){
  if(!fileOk(fileId)||!TYPES.has(meta?.mime)||!intSize(meta?.size))throw error('SUPPORT_ATTACHMENT_INVALID',400);
  const info=await call('getFile',{file_id:fileId});
  const p=info?.file_path;
  if(typeof p!=='string'||p.length>240||p.includes('..')||!/^(?:photos|documents)\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,180}$/.test(p)||info.file_size!==undefined&&info.file_size!==meta.size)throw error('SUPPORT_ATTACHMENT_UNSAFE',422);
  let b;
  try{const resp=await fetchImpl(API+'/file/bot'+token+'/'+p,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)});if(!resp.ok){await resp.body?.cancel?.().catch(()=>{});throw error('SUPPORT_ATTACHMENT_UNAVAILABLE');}b=await bounded(resp,meta.size);}
  catch{throw error('SUPPORT_ATTACHMENT_UNAVAILABLE');}
  if(b.length!==meta.size)throw error('SUPPORT_ATTACHMENT_UNSAFE',422);
  if(meta.mime==='text/plain'){
   let plain;try{plain=new TextDecoder('utf-8',{fatal:true}).decode(b);}catch{throw error('SUPPORT_ATTACHMENT_UNSAFE',422);}
   if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(plain)||/^\s*<(?:!doctype\s+html|html\b|script\b|svg\b|\?xml\b)/i.test(plain))throw error('SUPPORT_ATTACHMENT_UNSAFE',422);
   const out=Buffer.from(redact(plain),'utf8');if(out.length>FILE_LIMIT)throw error('SUPPORT_ATTACHMENT_UNSAFE',422);return out;
  }
  if(!safeImage(b,meta.mime))throw error('SUPPORT_ATTACHMENT_UNSAFE',422);
  return b;
 }
 async function sendAttachment(chatId,fileId,meta,beforeSend){
  if(!idOk(chatId)||!TYPES.has(meta?.mime))return {delivery:'failed'};
  let b;try{b=await fetchAttachment(fileId,meta);if(typeof beforeSend==='function'&&(await beforeSend())===false)return {delivery:'failed'};}catch{return {delivery:'failed'};}
  const mime=meta.mime,names={'image/jpeg':'screenshot.jpg','image/png':'screenshot.png','image/webp':'screenshot.webp','text/plain':'attachment.log'};
  // Only bytes which passed the existing validation/redaction path may leave.
  return sendBinary(chatId,'sendDocument','document',names[mime],mime,b);
 }
 const ready=()=>state.configured&&state.webhookReady&&state.callbacksReady&&state.setupState==='ready';
 const transport={ready,verifyReady:async()=>{await manage(false);return ready();},sendText:(id,text,kb,html=false)=>textAction(id,text,kb,0,html),editText:(id,mid,text,kb,html=false)=>textAction(id,text,kb,mid,html),ack,sendReply,sendAttachment};
 const admin=store?.adminAccess?require('./support-admin-telegram').createTelegramAdmin({store,transport,clock}):null;

 const noticeReceipts=new Map();let lastRecovery=-Infinity;
 async function recoverInbound(update){
  const privileged=update.callback_query?.data?.startsWith('a2:')||/^\/(?:admin(?:\s|$)|start pcadm_)/.test(update.message?.text||'');
  if(!admin||!(state.setupState==='unavailable'||state.setupState==='unchecked'&&(privileged||management)))return;
  if(management)await management;
  if(ready())return;
  const now=clock();if(now<lastRecovery||now-lastRecovery>=120000){lastRecovery=now;await manage(false);}
  if(state.setupState==='unavailable'||state.setupState==='unchecked')throw error('SUPPORT_TELEGRAM_RECOVERING');
 }

 async function handle(update){
  if(!update||!Number.isSafeInteger(update.update_id)||update.update_id<0)return false;
  const q=update.callback_query;
  if(q){const m=q.message;if(!m||q.inline_message_id||q.game_short_name||m.date===0||!Number.isSafeInteger(m.message_id)||m.message_id<1||m.chat?.type!=='private'||!idOk(String(m.chat.id))||m.chat.id!==q.from?.id||q.from.is_bot!==false||m.from?.is_bot!==true||String(m.from.id)!==botId||m.sender_chat||m.business_connection_id||m.forward_origin||typeof q.data!=='string'||Buffer.byteLength(q.data)>64||typeof q.id!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(q.id))return false;}
  else if(!parseUpdate(update))return false;
  await recoverInbound(update);
  if(admin&&await admin.handle(update))return true;
  const p=q?parseCallback(update,botId):parseUpdate(update);if(!p)return false;
  if(!store||typeof store.ingest!=='function')throw error('SUPPORT_STORE_UNAVAILABLE');
  if(p.cb&&!q.data.startsWith('a2:'))await ack(p.cb.id);
  if(!p.input.ui)p.input.ui=uiFor(p);
  const now=clock();for(const [chat,at] of noticeReceipts)if(now<at||now-at>=1800000)noticeReceipts.delete(chat);
  if(noticeReceipts.has(p.input.chatId)||p.cb&&p.input.ui!=='unknown')p.input.menuSeen=true;
  // /close now opens a confirmation even for users on old clients.
  if(p.intent==='close')p.input.kind='session';
  const r=await store.ingest(p.input);if(!r||typeof r!=='object')throw error('SUPPORT_STORE_UNAVAILABLE');
  if(r.duplicate&&r.limited&&r.limitScope!=='peer')throw error('SUPPORT_QUOTA_WAIT',429);
  if(r.duplicate)return true;
  let staff=false;if(admin&&r.screen==='home'){try{staff=!!await admin.isAdmin(p.input.chatId);}catch{}}
  const a=UX.renderUser(r,staff,r.screen==='receipt'&&r.settings?.autoFaq!==false?autoTip(p.input.text,r.locale==='en'?'en':'ru'):'');
  let sent;
  if(a.banner)sent=await confirmedRateRetry(()=>banner(p.input.chatId,a.banner+(r.locale==='en'?'':'Ru'),a));
  // A known photo rejection can fall back to the full text menu; never duplicate an uncertain upload.
  if(!sent||(sent.delivery==='failed'&&!sent.retryAfter))sent=await confirmedRateRetry(()=>textAction(p.input.chatId,a.text,a.reply_markup,p.cb?.messageId||0,true,!!p.cb?.media));
  if(p.cb&&sent.notEditable)sent=await confirmedRateRetry(()=>textAction(p.input.chatId,a.text,a.reply_markup,0,true));
  if(r.firstPolicy&&sent.delivery==='sent'){if(noticeReceipts.size>=256)noticeReceipts.delete(noticeReceipts.keys().next().value);noticeReceipts.set(p.input.chatId,clock());}
  if(r.created&&admin&&transport.ready()){try{await admin.notifyCreated(r.ticketId);}catch{/* durable outbox retains the event */}}
  return true;
 }

 async function http(req,res){
  const finish=(s,retry)=>{if(res.headersSent||res.destroyed)return;res.writeHead(s,{'Cache-Control':'no-store','Content-Length':'0','X-Content-Type-Options':'nosniff',...(s===405?{Allow:'POST'}:{}),...(s===429?{'Retry-After':'60'}:retry?{'Retry-After':'120'}:{})});res.end();};
  if(req.url!==PATH)return finish(404);if(req.method!=='POST')return finish(405);
  if(!configured)return finish(503);
  if(!authorized(req.headers['x-telegram-bot-api-secret-token'])||req.headers.authorization!==undefined||req.headers.cookie!==undefined)return finish(403);
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')||req.headers['content-encoding'])return finish(415);
  const len=req.headers['content-length'];if(len!==undefined&&(!/^\d+$/.test(len)||Number(len)>UPDATE_LIMIT))return finish(413);
  const now=clock();budget=budget.filter(t=>now-t>=0&&now-t<60000);if(active>=4||budget.length>=120)return finish(429);budget.push(now);active++;
  const timer=setTimeout(()=>req.destroy(),8000);timer.unref();
  try{
   const parts=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>UPDATE_LIMIT){finish(413);return;}parts.push(chunk);}clearTimeout(timer);
   let update;try{update=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts,bytes)));}catch{return finish(400);}
   await handle(update);state.lastWebhookAt=clock();finish(200);
  }catch(e){finish(e?.code==='SUPPORT_QUOTA_WAIT'?429:503,e?.code==='SUPPORT_TELEGRAM_RECOVERING');}finally{clearTimeout(timer);active--;}
 }
 return {http,start:()=>manage(false),setup:()=>manage(true),status,sendReply,fetchAttachment,webhookAuthorized:authorized};
}
module.exports={createSupportTelegram,PATH,WEBHOOK_URL,FILE_LIMIT,parseUpdate,parseCallback,redact,safeImage};
