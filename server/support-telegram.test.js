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
 const calls=[],inputs=[],seen=new Set(),users=new Map(),settings={enabled:true,notify:true,autoFaq:true};
 let hook=option.hook||'',time=1700000000000,seq=0;
 const store={ingest:async i=>{
  inputs.push(i);if(option.globalLimited)return {duplicate:true,limited:true,reason:'too_many'};if(option.failStore)throw Error('fixture private error');
  if(seen.has(i.updateId))return {duplicate:true};seen.add(i.updateId);
  let u=users.get(i.chatId)||{locale:i.initialLocale,category:null,ticketId:null,status:null};users.set(i.chatId,u);if(i.locale)u.locale=i.locale;
  const r={...u,settings,duplicate:false};
  if(i.kind==='category'){u.category=i.category;u.ticketId=null;u.status=null;}
  if(i.kind==='message'){
   if(!settings.enabled)r.reason='disabled';
   else if(u.status==='closed')r.reason='closed';
   else if(!u.category)r.reason='choose_category';
   else if(!u.ticketId){u.ticketId='PC-'+(++seq);u.status='new';r.created=true;}
  }
  if(i.kind==='close'&&u.ticketId)u.status='closed';
  if(i.kind==='forget'){users.delete(i.chatId);}
  return {...r,...u};
 }};
 const fetchImpl=async(url,o)=>{
  const u=new URL(url),m=u.pathname.split('/').at(-1),payload=o.body?JSON.parse(o.body):null;
  assert.equal(u.protocol,'https:');assert.equal(u.hostname,'api.telegram.org');assert.equal(o.redirect,'error');assert.equal(o.credentials,'omit');assert.ok(o.signal);
  calls.push({type:u.pathname.startsWith('/file/')?'media':m,payload});
  if(option.fetch)return option.fetch(m,payload,url,o);
  if(m==='getMe')return asJson({id:11,is_bot:true,username:'PlanetSupportTestBot'});
  if(m==='getWebhookInfo')return asJson({url:hook,pending_update_count:3,last_error_message:'never return this'});
  if(m==='setWebhook'){hook=payload.url;return asJson(true);}
  if(m==='sendMessage')return asJson({message_id:calls.length});
  if(m==='getFile')return asJson({file_path:option.filePath||'documents/file_5.bin',file_size:option.fileSize??option.bytes?.length});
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
 return {bot,calls,inputs,users,settings,msg,post,advance:n=>{time+=n;},sent:()=>calls.filter(c=>c.type==='sendMessage').map(c=>c.payload)};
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
 assert.deepEqual(set,{url:WEBHOOK_URL,secret_token:secret,allowed_updates:['message'],max_connections:1,drop_pending_updates:false});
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
 await h.post(m);assert.deepEqual(Object.keys(h.inputs.at(-1)).sort(),['attachments','chatId','initialLocale','kind','text','updateId'].sort());assert.ok(!JSON.stringify(h.inputs).includes('private name'));
});
test('RU/EN menu, stable language switch, correct 5 translated categories and commands',async()=>{
 const h=harness();await h.post(h.msg('/start website_ru'));const first=h.sent().at(-1);assert.match(first.text,/Поддержка Planet Craft/);assert.match(first.text,/30 дней/);
 await h.post(h.msg('/language'));assert.equal(h.sent().at(-1).reply_markup.keyboard[0][1].text,'English');
 await h.post(h.msg('English'));const e=h.sent().at(-1);assert.match(e.text,/Language: English/);const buttons=e.reply_markup.keyboard.flat().map(x=>x.text);
 const cats=['complaint','bug','suggestion','question','feedback'];for(let i=0;i<5;i++){await h.post(h.msg(buttons[i]));const input=h.inputs.at(-1);assert.equal(input.category,cats[i]);assert.equal(input.locale,undefined);assert.match(h.sent().at(-1).text,/Topic selected/);}
 await h.post(h.msg('/privacy'));assert.match(h.sent().at(-1).text,/up to 30 days/);
});
test('tickets, follow-up, status, explicit close, new-ticket notifications and dedupe',async()=>{
 const h=harness({owner:'444'});await h.post(h.msg('/start',{},101,'en'));await h.post(h.msg('/bug'));
 const issue=h.msg('Crash on launch for my installation');await h.post(issue);
 assert.equal(h.sent().filter(m=>m.chat_id==='444').length,1);
 const note=h.sent().find(m=>m.chat_id==='444');assert.match(note.text,/PC-1/);assert.ok(!note.text.includes('Crash')&&!note.text.includes('101'));
 const msg=h.sent().find(m=>m.text.startsWith('Ticket created:'));assert.match(msg.text,/PC-1/);assert.match(msg.text,/latest\.log/);assert.equal(msg.link_preview_options.is_disabled,true);assert.equal(msg.parse_mode,undefined);
 const len=h.sent().length;await h.post(issue);assert.equal(h.sent().length,len);
 await h.post(h.msg('another detail'));assert.equal(h.sent().at(-1).text,'Message added to PC-1');
 await h.post(h.msg('/status'));assert.equal(h.inputs.at(-1).wantStatus,true);assert.match(h.sent().at(-1).text,/PC-1 · new/);
 await h.post(h.msg('/close'));await h.post(h.msg('after closure'));assert.match(h.sent().at(-1).text,/ticket is closed/);
});
test('automatic FAQs and manual privacy notice; intake can be paused',async()=>{
 const h=harness();await h.post(h.msg('/faq'));assert.match(h.sent().at(-1).text,/\/releases\/latest/);
 h.settings.autoFaq=false;await h.post(h.msg('/faq'));assert.match(h.sent().at(-1).text,/отключены/);
 h.settings.enabled=false;await h.post(h.msg('my text'));assert.match(h.sent().at(-1).text,/приостановлен/);
});
test('erase requires two fresh, separate messages from the same chat and is not triggered by /start',async()=>{
 const h=harness();await h.post(h.msg('/start forget_confirm'));await h.post(h.msg('/forget_confirm'));assert.ok(!h.inputs.some(i=>i.kind==='forget'));
 await h.post(h.msg('/forget'));assert.match(h.sent().at(-1).text,/нельзя отменить/);
 await h.post(h.msg('/forget_confirm',{},404));assert.equal(h.inputs.at(-1).kind,'session');
 h.advance(120000);await h.post(h.msg('/forget_confirm'));assert.equal(h.inputs.at(-1).kind,'session');
 await h.post(h.msg('/forget'));await h.post(h.msg('/forget_confirm'));assert.equal(h.inputs.at(-1).kind,'forget');assert.equal(h.users.has('101'),false);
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
test('send receipts distinguish rejection from unknown and never retry or leak request URLs',async()=>{
 for(const [name,fetch,expected] of [['rejected',async()=>new Response('no',{status:403}),'failed'],['unknown',async(m,b,u)=>{throw Error(u);},'unknown'],['server',async()=>new Response('no',{status:503}),'unknown'],['bad-format',async()=>new Response('???'),'unknown'],['denied-json',async()=>new Response(JSON.stringify({ok:false,error_code:400,description:token})),'failed'],['accepted',async()=>asJson({message_id:123}),'sent']]){
  const h=harness({fetch});const r=await h.bot.sendReply('101','plain reply');assert.deepEqual(r,{delivery:expected},name);assert.equal(h.calls.length,1);assert.equal(JSON.stringify(r).includes(token),false);
 }
 const h=harness();assert.deepEqual(await h.bot.sendReply('@other','hello'),{delivery:'failed'});assert.equal(h.calls.length,0);
});
test('global storage quota does not acknowledge and discard unpersisted tickets; later retry succeeds once',async()=>{
 const opt={globalLimited:true},h=harness(opt),message=h.msg('/start');
 const wait=await h.post(message);assert.equal(wait.status,429);assert.equal(wait.headers['Retry-After'],'60');assert.equal(h.sent().length,0);
 opt.globalLimited=false;assert.equal((await h.post(message)).status,200);assert.equal((await h.post(message)).status,200);assert.equal(h.sent().length,1);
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
