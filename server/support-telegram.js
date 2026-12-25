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
const COPY={
 ru:{
  cats:['🚩 Жалоба','🐛 Ошибка','💡 Предложение','❓ Вопрос','💬 Отзыв'], statusBtn:'📨 Моё обращение', faqBtn:'📖 FAQ', langBtn:'🌐 Язык',
  welcome:'Поддержка Planet Craft. Выбери тему, затем опиши проблему. Каждому обращению присваивается номер.',
  privacy:'Сообщения получает администратор Planet Craft. Для ответа сохраняются идентификатор чата, сообщения и идентификаторы вложений Telegram до 30 дней с момента создания обращения. Копии в Telegram регулируются отдельно. Удалить свои обращения: /forget. Не отправляй пароли, токены, личные документы или полные логи без проверки.',
  lang:'Выбери язык / Choose a language.',changed:'Язык: русский.', choose:'Выбери тему обращения кнопкой ниже.', selected:'Тема выбрана. Отправь описание, скриншот или текстовый лог. Следующие сообщения попадут в это же обращение.',
  file:'Принимаю фото, статические JPEG/PNG/WebP и логи .txt/.log в UTF-8. До 1 МиБ на файл. Архивы, исполняемые файлы и ссылки на файлы не загружаются.',
  long:'Сообщение слишком длинное. Отправь до 2000 символов за раз.', unknown:'Неизвестная команда. Выбери действие в меню.', empty:'Пока нет текущего обращения.',closed:'Обращение закрыто. Чтобы открыть новое, выбери тему.',
  disabled:'Приём обращений временно приостановлен. Уже отправленные сообщения не потеряны.', busy:'Достигнут лимит. Попробуй позже.', created:'Обращение создано: ',added:'Сообщение добавлено в ',status:'Текущее обращение: ', resolved:'Обращение закрыто: ',
  statuses:{new:'новое',in_progress:'в работе',waiting:'ожидает ответа',closed:'закрыто'},
  note:'Ответ придёт в этот чат. Статус: /status. Закрыть своё обращение: /close.',
  commands:'Команды: /new, /status, /faq, /language, /privacy, /close.',
  faq:'Частые вопросы:\n• Где скачать? Актуальная версия и изменения: https://github.com/vansek12/planet-craft/releases/latest\n• Проблема со сборкой? Укажи версию Minecraft и загрузчик модов. Если есть ошибка, приложи скриншот или очищенный latest.log.\n• Предложения и отзывы можно отправить через соответствующую тему.',
  faqOff:'Автоматические подсказки отключены. Выбери тему, чтобы спросить администратора.',
  hintDownload:'Актуальные установщики: https://github.com/vansek12/planet-craft/releases/latest',
  hintLogs:'Для диагностики пришли версию Minecraft, загрузчик модов и фрагмент latest.log. Удали из него личные данные и ключи.',
  forget:'Удалить все твои обращения и сообщения из хранилища поддержки? Это нельзя отменить. История чата и файлы в Telegram не удалятся. Для подтверждения в течение 2 минут введи /forget_confirm.',forgot:'Твои обращения удалены из хранилища поддержки. Копии в Telegram не изменены.',expired:'Подтверждение устарело или отсутствует. Для начала введи /forget.',fileUnknown:'Этот тип сообщения не поддерживается.',longHistory:'В этом обращении достигнут лимит сообщений. Создай новое через /new.'
 },
 en:{
  cats:['🚩 Complaint','🐛 Bug','💡 Suggestion','❓ Question','💬 Feedback'],statusBtn:'📨 My ticket',faqBtn:'📖 FAQ',langBtn:'🌐 Language',
  welcome:'Planet Craft Support. Choose a topic, then describe your issue. Each ticket receives a number.',
  privacy:'Your messages go to the Planet Craft administrator. Your chat ID, messages and Telegram file references are retained for up to 30 days after the ticket is created. Telegram’s own copies are separate. To erase your support records: /forget. Do not send passwords, tokens, identity documents, or unchecked full logs.',
  lang:'Choose a language / Выбери язык.',changed:'Language: English.',choose:'Choose a ticket category below.',selected:'Topic selected. Send a description, screenshot, or text log. Further messages will go to the same ticket.',
  file:'I accept photos, static JPEG/PNG/WebP screenshots, and UTF-8 .txt/.log files. Maximum 1 MiB per file. Archives, executables, and external file URLs are not downloaded.',
  long:'Message too long. Send up to 2,000 characters at a time.',unknown:'Unknown command. Choose an option from the menu.',empty:'You have no current ticket.',closed:'This ticket is closed. Choose a category to start another.',
  disabled:'Support intake is temporarily paused. Your existing messages are not lost.',busy:'Limit reached. Please try again later.',created:'Ticket created: ',added:'Message added to ',status:'Current ticket: ',resolved:'Ticket closed: ',
  statuses:{new:'new',in_progress:'in progress',waiting:'waiting for a reply',closed:'closed'},
  note:'The reply will arrive in this chat. Status: /status. Close your ticket: /close.',
  commands:'Commands: /new, /status, /faq, /language, /privacy, /close.',
  faq:'Frequently asked:\n• Where can I download the launcher? Current installers and changes: https://github.com/vansek12/planet-craft/releases/latest\n• A modpack will not start? Include your Minecraft version and mod loader. Attach a screenshot or a sanitized latest.log if there is an error.\n• Choose Suggestion or Feedback to share an idea.',
  faqOff:'Automatic tips are disabled. Choose a category to contact an administrator.',
  hintDownload:'Current installers: https://github.com/vansek12/planet-craft/releases/latest',
  hintLogs:'For diagnostics, include the Minecraft version, mod loader, and a snippet of latest.log. Remove private data and credentials first.',
  forget:'Erase all your tickets and messages from support storage? This cannot be undone. Your Telegram chat and files will remain. To confirm within two minutes, type /forget_confirm.',forgot:'Your support records were removed. Your Telegram chat and files were not changed.',expired:'Confirmation missing or expired. Use /forget to begin.',fileUnknown:'This type of message is not supported.',longHistory:'This ticket has reached its message limit. Use /new for another ticket.'
 }
};
const LANG=[['Русский','English']];
function keyboard(locale,languageOnly=false){
 const v=COPY[locale];const rows=languageOnly?LANG:[[v.cats[0],v.cats[1]],[v.cats[2],v.cats[3]],[v.cats[4]],[v.statusBtn,v.faqBtn,v.langBtn]];
 return {keyboard:rows.map(row=>row.map(text=>({text}))),resize_keyboard:true,one_time_keyboard:false,is_persistent:true};
}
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
 if(l==='/new'||l==='/menu')return {input,intent:'choose'};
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
function answer(intent,r,input){
 const lang=r.locale==='en'?'en':'ru', v=COPY[lang];
 const rawId=String(r.ticketId||'');const ticket=/^[A-Za-z0-9#-]{1,40}$/.test(rawId)?rawId:'';
 const status=v.statuses[r.status]||'';
 let text,langOnly=false;
 if(r.reason==='too_many')text=v.busy;
 else if(r.reason==='ticket_full')text=v.longHistory;
 else if(r.reason==='disabled'&&['selected','message'].includes(intent))text=v.disabled;
 else if(r.reason==='closed'&&intent==='message')text=v.closed;
 else if(r.reason==='choose_category'&&intent==='message')text=v.privacy+'\n\n'+v.choose;
 else if(intent==='welcome')text=v.welcome+'\n\n'+v.privacy+'\n\n'+v.commands;
 else if(intent==='help')text=v.commands+'\n\n'+v.file;
 else if(intent==='lang'){text=v.lang;langOnly=true;}
 else if(intent==='faq')text=r.settings?.autoFaq===false?v.faqOff:v.faq;
 else if(intent==='status')text=ticket?v.status+ticket+(status?' · '+status:''):v.empty;
 else if(intent==='close')text=ticket?v.resolved+ticket:v.empty;
 else if(intent==='message'){
  if(!ticket)text=v.choose;
  else{const tip=r.settings?.autoFaq===false?'':autoTip(input.text,lang);text=(r.created?v.created:v.added)+ticket+(r.created?'\n'+v.note:'')+(tip?'\n\n'+tip:'');}
 }else text=v[intent]||v.unknown;
 return {text,reply_markup:keyboard(lang,langOnly)};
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
function createSupportTelegram({token='',webhookSecret,store,fetchImpl=globalThis.fetch,ownerChatId='',clock=Date.now}={}){
 const validToken=typeof token==='string'&&/^[1-9]\d{0,15}:[A-Za-z0-9_-]{30,120}$/.test(token);
 const secret=webhookSecret===undefined||webhookSecret===''?(validToken?createHmac('sha256',token).update('PlanetCraft/Support/TelegramWebhook/v1','utf8').digest('base64url'):''):webhookSecret;
 const configured=validToken&&typeof secret==='string'&&/^[A-Za-z0-9_-]{32,256}$/.test(secret);
 const expected=configured?Buffer.from(secret,'ascii'):Buffer.alloc(0);
 let state={configured,webhookReady:false,botUsername:null,setupState:configured?'unchecked':'not_configured',lastWebhookAt:null,pendingUpdates:null};
 let active=0, management=null, managementInstalls=false, budget=[];const eraseTickets=new Map();
 const status=()=>({...state});
 function authorized(value){if(!configured||typeof value!=='string'||value.length!==expected.length||!/^[A-Za-z0-9_-]+$/.test(value))return false;return timingSafeEqual(expected,Buffer.from(value,'ascii'));}
 async function call(method,body={}){
  if(!configured)throw error('SUPPORT_TELEGRAM_NOT_CONFIGURED');
  if(!['getMe','getWebhookInfo','setWebhook','sendMessage','getFile'].includes(method))throw error('SUPPORT_TELEGRAM_METHOD');
  let resp;
  try{resp=await fetchImpl(API+'/bot'+token+'/'+method,{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});}
  catch{throw error('SUPPORT_TELEGRAM_UNCERTAIN');}
  try{
   if(!resp.ok){await resp.body?.cancel?.().catch(()=>{});throw error(resp.status>=400&&resp.status<500?'SUPPORT_TELEGRAM_REJECTED':'SUPPORT_TELEGRAM_UNCERTAIN');}
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(resp,64*1024)));
   if(data?.ok!==true||!Object.hasOwn(data,'result'))throw error(data?.ok===false&&data.error_code>=400&&data.error_code<500?'SUPPORT_TELEGRAM_REJECTED':'SUPPORT_TELEGRAM_UNCERTAIN');return data.result;
  }catch(e){if(e?.code==='SUPPORT_TELEGRAM_REJECTED')throw error('SUPPORT_TELEGRAM_REJECTED');throw error('SUPPORT_TELEGRAM_UNCERTAIN');}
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
    function record(i){state.pendingUpdates=Number.isSafeInteger(i.pending_update_count)&&i.pending_update_count>=0?i.pending_update_count:null;state.webhookReady=i.url===WEBHOOK_URL;state.setupState=i.url===WEBHOOK_URL?'ready':i.url===''?'not_registered':'foreign_webhook';}
    record(info);
    if(install&&(!info.url||info.url===WEBHOOK_URL)){
     if(await call('setWebhook',{url:WEBHOOK_URL,secret_token:secret,allowed_updates:['message'],max_connections:1,drop_pending_updates:false})!==true)throw error('SUPPORT_TELEGRAM_RESPONSE');
     info=await call('getWebhookInfo');if(typeof info?.url!=='string')throw error('SUPPORT_TELEGRAM_RESPONSE');record(info);
    }
   }catch{state.webhookReady=false;state.setupState='unavailable';}
   return status();
  })();
  managementInstalls=install;management=current;try{return await current;}finally{if(management===current){management=null;managementInstalls=false;}}
 }
 async function send(chatId,text,reply_markup){
  if(!configured||!idOk(chatId)||typeof text!=='string'||text.length<1||text.length>4096)return {delivery:'failed'};
  const data={chat_id:chatId,text,link_preview_options:{is_disabled:true},protect_content:true};if(reply_markup)data.reply_markup=reply_markup;
  try{const response=await call('sendMessage',data);return {delivery:Number.isSafeInteger(response?.message_id)&&response.message_id>=0?'sent':'unknown'};}
  catch(e){return {delivery:e.code==='SUPPORT_TELEGRAM_REJECTED'?'failed':'unknown'};}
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
 async function handle(update){
  const parsed=parseUpdate(update);if(!parsed)return false;
  if(!store||typeof store.ingest!=='function')throw error('SUPPORT_STORE_UNAVAILABLE');
  const timestamp=clock();
  for(const [key,issued] of eraseTickets)if(timestamp-issued<0||timestamp-issued>=120000)eraseTickets.delete(key);
  if(parsed.intent==='forget_confirm'){
   if(eraseTickets.has(parsed.input.chatId)){parsed.input.kind='forget';parsed.intent='forgot';}
   else parsed.intent='expired';
  }
  const r=await store.ingest(parsed.input);if(!r||typeof r!=='object')throw error('SUPPORT_STORE_UNAVAILABLE');
  // A capacity rejection was not persisted. Telegram must keep the original update.
  if(r.duplicate&&r.limited)throw error('SUPPORT_QUOTA_WAIT',429);
  if(r.duplicate)return true;
  if(parsed.intent==='forget'){if(eraseTickets.size<128||eraseTickets.has(parsed.input.chatId))eraseTickets.set(parsed.input.chatId,timestamp);else parsed.intent='busy';}
  if(parsed.intent==='forgot')eraseTickets.delete(parsed.input.chatId);
  const a=answer(parsed.intent,r,parsed.input);
  await send(parsed.input.chatId,a.text,a.reply_markup);
  if(r.created&&r.settings?.notify===true&&idOk(String(ownerChatId))&&String(ownerChatId)!==parsed.input.chatId&&/^[A-Za-z0-9#-]{1,40}$/.test(String(r.ticketId||''))){
   await send(String(ownerChatId),'Planet Craft Support: '+String(r.ticketId)+'. Открой APANEL → Support. / Open APANEL → Support.');
  }
  return true;
 }
 async function http(req,res){
  const finish=s=>{if(res.headersSent||res.destroyed)return;res.writeHead(s,{'Cache-Control':'no-store','Content-Length':'0','X-Content-Type-Options':'nosniff',...(s===405?{Allow:'POST'}:{}),...(s===429?{'Retry-After':'60'}:{})});res.end();};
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
  }catch(e){finish(e?.code==='SUPPORT_QUOTA_WAIT'?429:503);}finally{clearTimeout(timer);active--;}
 }
 return {http,start:()=>manage(false),setup:()=>manage(true),status,sendReply:(chatId,text)=>send(chatId,redact(text)),fetchAttachment,webhookAuthorized:authorized};
}
module.exports={createSupportTelegram,PATH,WEBHOOK_URL,FILE_LIMIT,parseUpdate,redact,safeImage};
