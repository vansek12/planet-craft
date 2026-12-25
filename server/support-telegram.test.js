'use strict';
// Entire suite uses fixture secrets and an injected in-memory Telegram transport.
// No accounts, production Redis, real attachments, HTTP listener, or network.
const test=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {createHmac}=require('node:crypto');
const {createSupportTelegram,PATH,WEBHOOK_URL,FILE_LIMIT,parseUpdate,redact,safeImage}=require('./support-telegram');
const token=['100001','X'.repeat(35)].join(':'), secret='sample_'.repeat(6);
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFElEQVR4nGNUMXFhAAMmCMXAwAAACxQAoAmeoMoAAAAASUVORK5CYII=','base64');
const jpeg=Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzCiiiuo5z/9k=','base64');
const webp=Buffer.from('UklGRjAAAABXRUJQVlA4ICQAAABwAQCdASoDAAIAAUAmJYwCdAFAAAD++TbOrLUQ5Hxiw8MoAAA=','base64');
const asJson=result=>new Response(JSON.stringify({ok:true,result}),{headers:{'Content-Type':'application/json'}});
function harness(option={}){
 const calls=[],inputs=[],db=new Map(),settings={enabled:true,notify:true,autoFaq:true};
 let hook=option.hook||'',time=1700000000000;
 const {createSupportStore}=require('./support-core');
 const key='pc:support:v1:settings';const raw=k=>db.get(k)??null;
 const driver={read:async keys=>keys.map(raw),cas:async(e,w,d)=>{if([...e].some(([k,v])=>raw(k)!==v))return false;for(const k of d)db.delete(k);for(const [k,v] of w)db.set(k,v.value);return true;}};
 const backing=createSupportStore({driver,clock:()=>time});
 const store={adminAccess:option.adminBridge?backing.adminAccess:undefined,getSettings:()=>backing.getSettings(),ingest:async i=>{
  inputs.push({...i});if(option.silentPeerLimit)return {duplicate:true,limited:true,limitScope:'peer',reason:'too_many'};if(option.globalLimited)return {duplicate:true,limited:true,reason:'too_many'};if(option.failStore)throw Error('fixture private error');
  db.set(key,JSON.stringify({revision:0,quickReplies:[],...settings}));return backing.ingest(i);
 }};

 const fetchImpl=async(url,o)=>{
  const u=new URL(url),m=u.pathname.split('/').at(-1),payload=o.body instanceof FormData?{chat_id:o.body.get('chat_id'),text:o.body.get('caption'),caption:o.body.get('caption'),reply_markup:JSON.parse(o.body.get('reply_markup')||'null'),fileBytes:o.body.get('photo')?.size||0}:o.body?JSON.parse(o.body):null;
  assert.equal(u.protocol,'https:');assert.equal(u.hostname,'api.telegram.org');assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');assert.ok(o.signal);
  calls.push({type:u.pathname.startsWith('/file/')?'media':m,payload});
  if(option.fetch)return option.fetch(m,payload,url,o);
  if(m==='getMe')return asJson({id:11,is_bot:true,username:'PlanetSupportTestBot'});
  if(m==='getWebhookInfo')return asJson({url:hook,pending_update_count:3,last_error_message:'never return this'});
  if(m==='setWebhook'){hook=payload.url;return asJson(true);}
  if(['sendMessage','editMessageText','editMessageCaption','sendPhoto'].includes(m))return asJson({message_id:calls.length,chat:{id:Number(payload.chat_id),type:'private'}});
  if(m==='answerCallbackQuery')return asJson(true);if(m==='getFile')return asJson({file_path:option.filePath||'documents/file_5.bin',file_size:option.fileSize??option.bytes?.length});
  if(u.pathname.startsWith('/file/'))return new Response(option.bytes||png);
  throw Error('unhandled fake method');
 };
 const bot=createSupportTelegram({token:option.token??token,webhookSecret:option.derived?undefined:option.secret??secret,store,fetchImpl,ownerChatId:option.owner??'',clock:()=>time});
 let updateId=0;
 function msg(text,extra={},user=101,lang='ru'){return {update_id:++updateId,message:{message_id:updateId,chat:{id:user,type:'private',first_name:'not saved'},from:{id:user,is_bot:false,language_code:lang,username:'not_saved'},text,...extra}};}
 async function post(data,over={}){
  const payload=Buffer.isBuffer(data)?data:Buffer.from(JSON.stringify(data));
  const req=Readable.from([payload]);req.url=over.url||PATH;req.method=over.method||'POST';req.headers={...(over.noAuth?{}:{'x-telegram-bot-api-secret-token':option.derived?createHmac('sha256',token).update('PlanetCraft/Support/TelegramWebhook/v1').digest('base64url'):secret}),'content-type':'application/json',...over.headers};
  const res={headersSent:false,destroyed:false,status:0,writeHead(status,headers){this.status=status;this.headers=headers;this.headersSent=true;},end(){}};
  await bot.http(req,res);return res;
 }
 const cb=(data,user=101)=>({update_id:++updateId,callback_query:{id:'query_'+updateId,from:{id:user,is_bot:false,language_code:'ru'},message:{message_id:11,date:1700000000,from:{id:100001,is_bot:true},chat:{id:user,type:'private'}},data}});const menu=()=>{const p=calls.filter(x=>['sendPhoto','sendMessage','editMessageText','editMessageCaption'].includes(x.type)).at(-1)?.payload;return p?{...p,text:p.text??p.caption}:p;}; return {bot,calls,inputs,backing,cb,menu,settings,msg,post,advance:n=>{time+=n;},sent:()=>calls.filter(c=>['sendPhoto','sendMessage'].includes(c.type)).map(c=>c.payload)};
}
test('missing or malformed credentials disable only this feature, without network',async()=>{
 for(const option of [{token:''},{token:'invalid'},{secret:'short'},{secret:'/'.repeat(40)}]){
  const h=harness(option);assert.equal(h.bot.status().configured,false);assert.equal((await h.bot.start()).webhookReady,false);
  assert.equal((await h.post(h.msg('/start'))).status,503);assert.equal(h.calls.length,0);
 }
});
test('read-only startup; explicit setup sets scoped secret and preserves pending updates',async()=>{
 const h=harness();let s=await h.bot.start();assert.equal(s.setupState,'not_registered');assert.equal(s.webhookReady,false);assert.deepEqual(h.calls.map(x=>x.type),['getMe','getWebhookInfo']);
 s=await h.bot.setup();assert.equal(s.setupState,'ready');assert.equal(s.botUsername,'PlanetSupportTestBot');const set=h.calls.find(c=>c.type==='setWebhook').payload;
 assert.deepEqual(set,{url:WEBHOOK_URL,secret_token:secret,allowed_updates:['message','callback_query'],max_connections:1,drop_pending_updates:false});
 const pub=JSON.stringify(s);assert.ok(!pub.includes(secret)&&!pub.includes(token)&&!pub.includes('last_error_message'));
});
test('foreign webhook and private details are not replaced or exposed',async()=>{
 const h=harness({hook:'https://example.invalid/private/fixture'});assert.equal((await h.bot.setup()).setupState,'foreign_webhook');
 assert.equal(h.calls.filter(c=>c.type==='setWebhook').length,0);assert.ok(!JSON.stringify(h.bot.status()).includes('example.invalid'));
});
test('parallel setup requests coalesce; read-only startup cannot install alone',async()=>{
 const h=harness();await Promise.all([h.bot.start(),h.bot.setup(),h.bot.setup(),h.bot.setup()]);
 assert.equal(h.calls.filter(c=>c.type==='setWebhook').length,1);assert.equal(h.bot.status().webhookReady,true);
});
test('stable derived webhook secret and explicit validation fail closed',async()=>{
 const h=harness({derived:true});const s=createHmac('sha256',token).update('PlanetCraft/Support/TelegramWebhook/v1').digest('base64url');
 assert.equal(h.bot.webhookAuthorized(s),true);assert.equal(h.bot.webhookAuthorized(token),false);assert.equal(h.bot.webhookAuthorized(s.slice(1)+'+'),false);assert.equal(h.bot.webhookAuthorized([s]),false);
 assert.equal((await h.post(h.msg('/help'))).status,200);
});
test('webhook only accepts exact route, POST, bounded uncompressed authenticated JSON',async()=>{
 const h=harness();const u=h.msg('/start');
 for(const [over,expected] of [[{url:PATH+'?x=1'},404],[{method:'GET'},405],[{noAuth:true},403],[{headers:{authorization:'Bearer fixture'}},403],[{headers:{cookie:'x=test'}},403],[{headers:{'content-type':'text/plain'}},415],[{headers:{'content-encoding':'gzip'}},415],[{headers:{'content-length':'66560'}},413]])assert.equal((await h.post(u,over)).status,expected);
 assert.equal((await h.post(Buffer.from([0xff]))).status,400);assert.equal((await h.post(Buffer.alloc(65537,32))).status,413);
 assert.equal(h.inputs.length,0);assert.equal(h.calls.length,0);
});
test('only private human messages; channel/group/forwarded system metadata discarded',async()=>{
 const h=harness();
 for(const x of [{channel_post:{}},{edited_message:{}},{callback_query:{}},h.msg('test',{chat:{id:101,type:'group'}}),h.msg('test',{from:{is_bot:true,id:101}}),h.msg('test',{from:{is_bot:false,id:202}}),h.msg('test',{business_connection_id:'other'})]){assert.equal((await h.post({update_id:77,...x})).status,200);}
 assert.equal(h.inputs.length,0);
 const m=h.msg('hello',{forward_origin:{sender_user:{id:999,first_name:'private name'}},message_id:100});
 await h.post(m);assert.deepEqual(Object.keys(h.inputs.at(-1)).sort(),['attachments','chatId','initialLocale','kind','text','updateId','ui'].sort());assert.ok(!JSON.stringify(h.inputs).includes('private name'));
});
test('RU/EN inline navigation, one-time privacy, both genuine banner and localized categories',async()=>{
 const h=harness();await h.post(h.msg('/start website_ru'));const first=h.sent().at(-1);assert.match(first.text,/Поддержка Planet Craft/);assert.match(first.text,/30 дней/);
 assert.equal(h.calls.filter(c=>c.type==='sendPhoto').length,1);assert.ok(first.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='u:new'));assert.ok(!first.reply_markup.inline_keyboard.flat().some(b=>String(b.callback_data).startsWith('a2:')));
 await h.post(h.cb('u:language'));assert.equal(h.menu().reply_markup.inline_keyboard[0][1].text,'English');assert.ok(h.calls.some(c=>c.type==='answerCallbackQuery'));
 await h.post(h.cb('u:lang:en'));assert.match(h.menu().text,/Planet Craft Support/);assert.ok(!h.menu().text.includes('30 days'));await h.post(h.cb('u:new'));
 const b=h.menu().reply_markup.inline_keyboard.flat();for(const name of ['Complaint','Bug','Suggestion','Question','Feedback'])assert.ok(b.some(x=>x.text===name));
 await h.post(h.cb('u:choose:bug'));assert.match(h.menu().text,/Remove passwords, tokens/);
 await h.post(h.cb('u:privacy'));assert.match(h.menu().text,/up to 30 days/);assert.equal(h.calls.filter(c=>c.type==='sendMessage').length,0);
});
test('user E2E: choose, receive receipt, list and card, add, admin reply, confirm close, rating and duplicate protection',async()=>{
 const h=harness();await h.post(h.msg('/start',{},101,'en'));await h.post(h.cb('u:new'));await h.post(h.cb('u:choose:bug'));
 const user=h.msg('Crash on launch for my installation');await h.post(user);const receipt=h.menu();assert.match(receipt.text,/Ticket received/);assert.match(receipt.text,/latest.log/);assert.match(receipt.text,/14 Nov 2023/);
 const id=receipt.text.match(/PC-\d{6}/)[0];assert.equal((await h.backing.publicDetail(id)).messages.length,1);const calls=h.calls.length;await h.post(user);assert.equal(h.calls.length,calls);
 await h.post(h.cb('u:list'));assert.ok(h.menu().reply_markup.inline_keyboard.flat().some(b=>b.callback_data==='u:card:'+id));
 await h.post(h.cb('u:card:'+id));assert.match(h.menu().text,/Topic: Bug/);assert.match(h.menu().text,/Status: New/);
 await h.post(h.cb('u:add:'+id));await h.post(h.msg('more context'));assert.equal((await h.backing.publicDetail(id)).messages.length,2);
 const delivered=await h.bot.sendReply('101','Read <settings>.',{id,locale:'en'});assert.equal(delivered.delivery,'sent');assert.match(h.menu().text,/Support team reply/);assert.match(h.menu().text,/&lt;settings&gt;/);
 await h.post(h.cb('u:close:'+id));assert.equal((await h.backing.publicDetail(id)).status,'new');const confirm=h.menu().reply_markup.inline_keyboard[0][0].callback_data;
 await h.post(h.cb(confirm));assert.equal((await h.backing.publicDetail(id)).status,'closed');assert.ok(h.menu().reply_markup.inline_keyboard.flat().some(x=>x.callback_data==='u:rate:'+id+':5'));
 await h.post(h.cb('u:rate:'+id+':5'));assert.equal((await h.backing.getDetail(id)).rating,5);assert.match(h.menu().text,/5\/5/);
 await h.post(h.cb('u:rate:'+id+':1'));assert.equal((await h.backing.getDetail(id)).rating,5);
});
test('cancel clears composition; stale confirmation and foreign ticket callbacks never mutate a ticket',async()=>{
 const h=harness();await h.post(h.msg('/bug'));await h.post(h.msg('first problem'));const id=h.menu().text.match(/PC-\d{6}/)[0];
 await h.post(h.cb('u:add:'+id));await h.post(h.cb('u:cancel'));await h.post(h.msg('do not append'));assert.equal((await h.backing.publicDetail(id)).messages.length,1);
 for(const action of ['u:card:'+id,'u:add:'+id,'u:close:'+id,'u:yes:'+id+':123456789abc','u:rate:'+id+':1']){await h.post(h.cb(action,202));assert.ok(!h.menu().text.includes(id));}
 await h.post(h.msg('/close'));const stale=h.menu().reply_markup.inline_keyboard[0][0].callback_data;assert.equal((await h.backing.publicDetail(id)).status,'new');
 await h.post(h.cb('u:cancel'));await h.post(h.cb(stale));assert.equal((await h.backing.publicDetail(id)).status,'new');
 await h.post(h.cb('u:close:'+id));const confirm=h.menu().reply_markup.inline_keyboard[0][0].callback_data;h.advance(120001);await h.post(h.cb(confirm));assert.equal((await h.backing.publicDetail(id)).status,'new');
});
test('automatic FAQs, safe settings overrides, disabled support and explicit privacy',async()=>{
 const h=harness();await h.post(h.msg('/faq'));assert.ok(h.menu().reply_markup.inline_keyboard.flat().some(x=>x.url==='https://github.com/vansek12/planet-craft/releases/latest'));
 h.settings.autoFaq=false;await h.post(h.msg('/faq'));assert.match(h.menu().text,/отключены/);
 h.settings.enabled=false;await h.post(h.msg('my text'));assert.match(h.menu().text,/приостановлен/);
 const {defaultPresentation,renderUser,renderReply}=require('./support-user-ux');const p=defaultPresentation();p.welcome.ru='<unsafe & welcome>';p.replyTitle.en='Team <lead>';p.banner='none';
 const r=renderUser({locale:'ru',settings:{presentation:p},screen:'home',showBanner:true});assert.ok(r.text.includes('&lt;unsafe &amp; welcome&gt;'));assert.equal(r.banner,null);
 assert.match(renderReply('<user>',{id:'PC-000123',locale:'en'},p).text,/Team &lt;lead&gt;[\s\S]*&lt;user&gt;/);
});
test('erase requires two fresh same-chat steps; this is only an offline synthetic fixture',async()=>{
 const h=harness();await h.post(h.msg('/bug'));await h.post(h.msg('example'));const id=h.menu().text.match(/PC-\d{6}/)[0];
 await h.post(h.msg('/start forget_confirm'));await h.post(h.msg('/forget_confirm'));assert.ok(await h.backing.publicDetail(id));
 await h.post(h.msg('/forget'));assert.match(h.menu().text,/нельзя отменить/);
 const confirm=h.menu().reply_markup.inline_keyboard[0][0].callback_data;await h.post(h.cb(confirm,404));assert.ok(await h.backing.publicDetail(id));h.advance(120000);
 await h.post(h.msg('/forget_confirm'));assert.ok(await h.backing.publicDetail(id));await h.post(h.msg('/forget'));await h.post(h.msg('/forget_confirm'));await assert.rejects(h.backing.publicDetail(id),{code:'SUPPORT_NOT_FOUND'});
});
test('returning users get a banner after a locale switch but no repeated policy or duplicate banner on the same day',async()=>{
 const h=harness();await h.post(h.msg('/start'));await h.post(h.msg('/start'));assert.equal(h.calls.filter(c=>c.type==='sendPhoto').length,1);assert.ok(!h.menu().text.includes('30 дней'));
 await h.post(h.cb('u:lang:en'));await h.post(h.msg('/start'));assert.equal(h.calls.filter(c=>c.type==='sendPhoto').length,2);assert.ok(!h.menu().text.includes('30 days'));assert.match(h.menu().text,/Planet Craft Support/);
});
test('welcome sends one image with complete notice and inline actions, keeps navigating in the caption',async()=>{
 const h=harness();await h.post(h.msg('/start'));const photo=h.calls.find(x=>x.type==='sendPhoto')?.payload;
 assert.ok(photo.fileBytes>1000&&photo.fileBytes<1024*1024);assert.match(photo.caption,/до 30 дней/);assert.ok(photo.caption.length<=1024);assert.equal(photo.reply_markup.inline_keyboard[0][0].callback_data,'u:new');
 assert.equal(h.calls.filter(x=>x.type==='sendMessage').length,0);
 const cb=h.cb('u:new');cb.callback_query.message.photo=[{file_id:'fixturePhoto'}];await h.post(cb);const last=h.calls.at(-1);assert.equal(last.type,'editMessageCaption');assert.match(last.payload.caption,/Что случилось/);assert.ok(!last.payload.caption.includes('30 дней'));
});
test('confirmed 429 retries the first welcome once; unknown send never triggers a duplicate; /start restores missed notice',async()=>{
 let photos=0;const h=harness({fetch:(m,b)=>{if(m==='sendPhoto'&&++photos===1)return new Response(JSON.stringify({ok:false,error_code:429,parameters:{retry_after:1}}),{status:429});return asJson({message_id:4});}});
 await h.post(h.msg('/start'));assert.equal(photos,2);assert.equal(h.calls.filter(x=>x.type==='sendMessage').length,0);assert.ok(h.calls.filter(x=>x.type==='sendPhoto').every(x=>x.payload.caption.includes('30 дней')));
 const a=harness({fetch:m=>{if(m==='sendPhoto')throw Error('uncertain');return asJson({message_id:7});}});await a.post(a.msg('/start'));assert.equal(a.calls.filter(c=>['sendPhoto','sendMessage'].includes(c.type)).length,1);await a.post(a.msg('/start'));assert.match(a.menu().text,/30 дней/);
 const b=harness({fetch:m=>m==='sendPhoto'?new Response(JSON.stringify({ok:false,error_code:429,parameters:{retry_after:60}}),{status:429}):asJson({message_id:7})});await b.post(b.msg('/start'));assert.equal(b.calls.length,1);await b.post(b.msg('/start'));assert.match(b.menu().text,/30 дней/);
});
test('verified private Telegram update recovers cold-start status without public visit or implicit webhook write; admission backs off without losing update',async()=>{
 let gets=0;const h=harness({adminBridge:true,fetch:m=>{if(m==='getMe'&&++gets<=2)throw Error('temporary');if(m==='getMe')return asJson({id:100001,is_bot:true,username:'PlanetSupportTestBot'});
  if(m==='getWebhookInfo')return asJson({url:WEBHOOK_URL,allowed_updates:['message','callback_query']});return asJson({message_id:4});}});
 assert.equal((await h.bot.start()).setupState,'unavailable');const u=h.msg('/start');assert.equal((await h.post(u)).status,503);assert.equal(gets,2);assert.equal(h.inputs.length,0);
 const retry=await h.post(u);assert.equal(retry.status,503);assert.equal(retry.headers['Retry-After'],'120');assert.equal(gets,2);
 h.advance(120001);assert.equal((await h.post(u)).status,200);assert.equal(gets,3);assert.equal(h.bot.status().callbacksReady,true);assert.equal(h.inputs.length,1);
 assert.equal(h.calls.filter(c=>c.type==='setWebhook').length,0);await h.post(u);assert.equal(h.calls.filter(c=>c.type==='sendPhoto').length,1);
});
test('invalid callback envelopes have no storage or Telegram effects',async()=>{
 const h=harness();const q=h.cb('u:home');for(const patch of [{inline_message_id:'inline'},{data:'u:'+'x'.repeat(65)},{from:{id:102,is_bot:false}},{message:{...q.callback_query.message,date:0}},{message:{...q.callback_query.message,from:{id:999,is_bot:true}}},{message:{...q.callback_query.message,chat:{type:'group',id:101}}}]){
  await h.post({...q,callback_query:{...q.callback_query,...patch}});assert.equal(h.inputs.length,0);assert.equal(h.calls.length,0);
 }
});
test('edit fallback only when prior menu is definitely gone; not on unchanged or unknown',async()=>{
 for(const [code,description,expected] of [[400,'Bad Request: message to edit not found',1],[400,'Bad Request: message is not modified: unchanged',0],[500,'temporary',0],[429,'too many requests',0]]){
  const h=harness({fetch:(m)=>m==='editMessageText'?new Response(JSON.stringify({ok:false,error_code:code,description}),{status:code}):asJson(m==='sendMessage'?{message_id:4}:true)});
  await h.post(h.cb('u:home'));assert.equal(h.calls.filter(x=>x.type==='sendMessage').length,expected);assert.equal(h.calls.filter(x=>x.type==='editMessageText').length,1);
 }
});

test('minimal raster or UTF-8 logs metadata only, sanitised generic filenames; bad types and unknown sizes refused',()=>{
 const h=harness(),f=(extra)=>parseUpdate(h.msg('',extra));const photo=f({photo:[{file_id:'small',file_size:301,width:50,height:50},{file_id:'large',file_size:50000,width:500,height:300},{file_id:'tooBig',file_size:FILE_LIMIT+3,width:1024,height:768}]});
 assert.deepEqual(photo.input.attachments,[{fileId:'large',name:'screenshot.jpg',mime:'image/jpeg',size:50000}]);
 const d=(name,mime,size=21)=>f({document:{file_id:'file_A',file_name:name,mime_type:mime,file_size:size}});
 for(const [name,mime,accepted] of [['user_name.log','application/octet-stream',true],['user.txt','text/plain',true],['x.png','image/png',true],['x.jpeg','image/jpeg',true],['x.webp','image/webp',true],['x.svg','image/svg+xml',false],['x.zip','application/zip',false],['x.exe','text/plain',false],['x.log','application/x-executable',false]])assert.equal(d(name,mime).intent,accepted?'message':'file');
 assert.equal(d('x.log','text/plain',FILE_LIMIT+1).intent,'file');assert.ok(!JSON.stringify(d('user_name.log','text/plain')).includes('user_name'));
 assert.equal(parseUpdate(h.msg('a'.repeat(2001))).intent,'long');assert.equal(f({contact:{phone_number:'no'}}).intent,'fileUnknown');
});
test('redacts common credentials and local home from message and log text',()=>{
 const fake='ghp_'+'a'.repeat(32),fixtureToken=['123456','Z'.repeat(34)].join(':');
 const red=redact('accessToken=VERYSECRET --clientToken secretValue Bearer supersecret '+fake+' '+fixtureToken+' C:\\Users\\fixture\\data');
 for(const x of ['VERYSECRET','secretValue','supersecret',fake,fixtureToken,'fixture'])assert.equal(red.includes(x),false);
});
test('sensitive pasted key blocks and zero-width formatting are never forwarded',()=>{
 const block=['-----BEGIN '+'PRIVATE KEY-----','test-only-private-bytes','-----END '+'PRIVATE KEY-----'].join('\n');
 assert.equal(redact('before\n'+block+'\nafter\u202etime'),'before\n[REDACTED]\naftertime');
 assert.equal(redact('test xoxb-'+'example_value_here'),'test [REDACTED]');
});
test('safe Telegram receipt classification, matching private peer and no blind retry or secret exposure',async()=>{
 const rej=(code,parameters)=>new Response(JSON.stringify({ok:false,error_code:code,description:token,parameters}),{status:code});
 for(const [name,fetch,expected,err,http,after] of [
  ['bare rejected',async()=>new Response('no',{status:403}),'unknown','unknown',403,null],
  ['network',async(m,b,u)=>{throw Error(u);},'unknown','unknown',null,null],
  ['server',async()=>new Response('no',{status:503}),'unknown','unknown',503,null],
  ['bad json',async()=>new Response('???'),'unknown','unknown',null,null],
  ['denied 400',async()=>rej(400),'failed','rejected',400,null],
  ['denied 403',async()=>rej(403),'failed','rejected',403,null],
  ['rate',async()=>rej(429,{retry_after:1}),'failed','rate_limited',429,1],
  ['bare rate',async()=>new Response('no',{status:429}),'unknown','unknown',429,null],
  ['wrong peer',async()=>asJson({message_id:123,chat:{id:1234,type:'private'}}),'unknown','unknown',null,null],
  ['zero id',async()=>asJson({message_id:0,chat:{id:101,type:'private'}}),'unknown','unknown',null,null],
  ['wrong sender',async()=>asJson({message_id:123,chat:{id:101,type:'private'},from:{id:11,is_bot:true}}),'unknown','unknown',null,null],
  ['503 body says 429',async()=>new Response(JSON.stringify({ok:false,error_code:429,parameters:{retry_after:1}}),{status:503}),'unknown','unknown',503,null],
  ['accepted',async()=>asJson({message_id:123,chat:{id:101,type:'private'}}),'sent',null,null,null]]){
  const h=harness({fetch});const r=await h.bot.sendReply('101','plain reply');assert.deepEqual(r,{delivery:expected,deliveryError:err,deliveryHttpStatus:http,retryAfter:after},name);assert.equal(h.calls.length,1);assert.equal(JSON.stringify(r).includes(token),false);
 }
 const h=harness();assert.equal((await h.bot.sendReply('@other','hello')).deliveryError,'invalid_reply');assert.equal(h.calls.length,0);
});
test('global storage quota does not acknowledge and discard unpersisted tickets; later retry succeeds once',async()=>{
 const opt={globalLimited:true},h=harness(opt),message=h.msg('/start');
 const wait=await h.post(message);assert.equal(wait.status,429);assert.equal(wait.headers['Retry-After'],'60');assert.equal(h.sent().length,0);
 opt.globalLimited=false;assert.equal((await h.post(message)).status,200);assert.equal((await h.post(message)).status,200);assert.equal(h.sent().length,1);
});
test('a throttled private chat does not hold the provider delivery queue or generate repeated replies',async()=>{
 const h=harness({silentPeerLimit:true});assert.equal((await h.post(h.msg('/start'))).status,200);assert.equal(h.sent().length,0);
});
test('store failure returns a retryable Telegram status without side effects or private content',async()=>{
 const h=harness({failStore:true});assert.equal((await h.post(h.msg('private content'))).status,503);assert.equal(h.sent().length,0);
});
test('raster file buffers accept real JPEG, PNG, WebP; disallow huge dimensions or trailing bytes',async()=>{
 for(const [mime,bytes] of [['image/jpeg',jpeg],['image/png',png],['image/webp',webp]]){
  assert.equal(safeImage(bytes,mime),true,mime);
  const h=harness({bytes});const r=await h.bot.fetchAttachment('file1',{mime,size:bytes.length,name:'safe'});assert.deepEqual(r,bytes);assert.deepEqual(h.calls.map(c=>c.type),['getFile','media']);
  assert.equal(safeImage(Buffer.concat([bytes,Buffer.from('garbage')]),mime),false);
 }
 const large=Buffer.from(png);large.writeUInt32BE(50000,16);assert.equal(safeImage(large,'image/png'),false);
});
test('download rejects unsafe paths, mismatched sizes/types, and external redirects',async()=>{
 for(const path of ['https://example.invalid/other','/absolute','documents/../secrets','documents/%2e%2e%2ffile','documents/file.txt?test=1','documents/file.txt#frag','documents/file\\bad']){
  const h=harness({bytes:png,filePath:path});await assert.rejects(h.bot.fetchAttachment('file1',{mime:'image/png',size:png.length}),e=>e.message==='SUPPORT_ATTACHMENT_UNSAFE'&&!e.message.includes(token));assert.deepEqual(h.calls.map(x=>x.type),['getFile']);
 }
 let h=harness({bytes:png,fileSize:500});await assert.rejects(h.bot.fetchAttachment('file1',{mime:'image/png',size:png.length}),/SUPPORT_ATTACHMENT_UNSAFE/);
 h=harness({bytes:Buffer.from('<html>')});await assert.rejects(h.bot.fetchAttachment('file1',{mime:'image/png',size:6}),/SUPPORT_ATTACHMENT_UNSAFE/);
 h=harness({fetch:async(m)=>m==='getFile'?asJson({file_path:'photos/file.jpg',file_size:5}):new Response(null,{status:302,headers:{Location:'https://example.invalid'}})});
 await assert.rejects(h.bot.fetchAttachment('file1',{mime:'image/jpeg',size:5}),/SUPPORT_ATTACHMENT_UNAVAILABLE/);assert.equal(h.calls.length,2);
});
test('log download verifies full length, UTF-8 and safe plain text; redacts known credentials',async()=>{
 for(const bad of [Buffer.from([0xff,0]),Buffer.from('hi\u0000x'),Buffer.from('<svg xmlns=...>')]){const h=harness({bytes:bad});await assert.rejects(h.bot.fetchAttachment('fileA',{mime:'text/plain',size:bad.length}),/SUPPORT_ATTACHMENT_UNSAFE/);}
 const bytes=Buffer.from('UTF-8 лог: accessToken=secretfixture\nsafe debug\n');
 const h=harness({bytes});const r=await h.bot.fetchAttachment('fileA',{mime:'text/plain',size:bytes.length});assert.match(r.toString(),/лог/);assert.ok(!r.toString().includes('secretfixture'));
});
test('webhook retry and unauthenticated traffic do not perform transport or storage on rejection',async()=>{
 const h=harness();for(let i=0;i<121;i++){const res=await h.post({update_id:i},{noAuth:true});assert.equal(res.status,403);}
 assert.equal(h.inputs.length,0);assert.equal(h.calls.length,0);
 for(let i=0;i<120;i++)assert.equal((await h.post({update_id:i,channel_post:{}})).status,200);
 assert.equal((await h.post(h.msg('test'))).status,429);h.advance(60001);assert.equal((await h.post(h.msg('/help'))).status,200);
});
