'use strict';
// A separate, private view of the existing Support store, not a second bot.
// All private content travels as new messages from the bot: never forwardMessage.
const crypto=require('node:crypto');
const {redacted}=require('./support-core');
const deliveryState=require('./support-delivery');
const ID=/^PC-\d{6,12}$/, ATT=/^[a-f0-9]{16}$/;
const POS=['new','in_progress','waiting','closed'],PRI=['low','normal','high','urgent'];
const CATS=['complaint','bug','suggestion','question','feedback'];
const words={
 ru:{home:'Рабочее место',owner:'Владелец',helper:'Помощник',intro:'Обращения, переписка и действия команды поддержки.',inbox:'Обращения',stats:'Статистика',toUser:'В пользовательское меню',back:'Назад',main:'Главное меню',cancel:'Отмена',open:'Открыть обращение',reply:'Ответить',history:'Переписка',status:'Статус',priority:'Приоритет',category:'Категория',date:'Создано',files:'Вложения',close:'Закрыть',reopen:'Открыть снова',block:'Заблокировать спам',unblock:'Снять блокировку',choose:'Выберите значение.',confirm:'Подтвердить',sure:'Проверьте действие',draft:'Текст ответа',write:'Напишите ответ одним сообщением. Он отправится от имени Planet Craft Support, без ссылки на ваш аккаунт.',send:'Отправить ответ',sent:'Ответ доставлен в Telegram.',failed:'Telegram отклонил сообщение. Автоматический дубль не отправлен.',unknown:'Доставка не подтверждена. Не отправляйте повторно без проверки.',done:'Изменение сохранено.',expired:'Экран устарел или доступ изменён. Откройте меню заново.',error:'Операция недоступна. Обновите карточку и проверьте состояние.',noData:'Обращений пока нет.',team:'Поддержка',user:'Пользователь',of:'из',total:'Всего',unread:'Непрочитанных',new:'Новое обращение',file:'Файл',next:'Далее',prev:'Назад',linked:'Привязка Telegram',pair:'Введите этот одноразовый код в уже открытом APANEL. Не пересылайте его. Сам по себе код не даёт прав.',invalidPair:'Приглашение недействительно или уже использовано. Откройте новое в APANEL.',noAccess:'Доступ недоступен.',language:'English',states:['Новое','В работе','Ждёт ответа','Закрыто'],priorities:['Низкий','Обычный','Высокий','Срочный'],categories:['Жалоба','Ошибка','Предложение','Вопрос','Отзыв'],pick:'Выберите обращение.',protected:'Заблокировать участника команды поддержки нельзя.',wait:'Ожидает отправки',empty:'Без текста',note:'В очереди',rated:'Оценка',opBlock:'Заблокировать новые сообщения от отправителя на 30 дней',opUnblock:'Разрешить отправителю новые сообщения',count:'сообщений',refresh:'Обновить',notText:'Нужен текст до 2 000 символов. Вложения в ответе администратора не отправляются.'},
 en:{home:'Workspace',owner:'Owner',helper:'Helper',intro:'Your support inbox, conversations and team actions.',inbox:'Tickets',stats:'Statistics',toUser:'Switch to user menu',back:'Back',main:'Main menu',cancel:'Cancel',open:'Open ticket',reply:'Reply',history:'Conversation',status:'Status',priority:'Priority',category:'Category',date:'Created',files:'Attachments',close:'Close',reopen:'Reopen',block:'Block spam',unblock:'Unblock sender',choose:'Choose an option.',confirm:'Confirm',sure:'Review this action',draft:'Reply preview',write:'Write your reply in one message. It will be sent as Planet Craft Support, without a link to your account.',send:'Send reply',sent:'Reply delivered to Telegram.',failed:'Telegram rejected the message. No duplicate was sent.',unknown:'Delivery is not confirmed. Check before sending again.',done:'Change saved.',expired:'This screen expired or access changed. Open the menu again.',error:'Action unavailable. Refresh the ticket to check its current state.',noData:'No tickets yet.',team:'Support',user:'User',of:'of',total:'Total',unread:'Unread',new:'New support ticket',file:'File',next:'Next',prev:'Back',linked:'Link Telegram',pair:'Enter this one-time code in your already open APANEL. Do not forward it. The code alone does not grant access.',invalidPair:'Invitation invalid or already used. Create a new one in APANEL.',noAccess:'Access unavailable.',language:'Русский',states:['New','In progress','Waiting','Closed'],priorities:['Low','Normal','High','Urgent'],categories:['Complaint','Bug','Suggestion','Question','Feedback'],pick:'Select a ticket.',protected:'A member of the support team cannot be blocked.',wait:'Pending delivery',empty:'No text',note:'In queue',rated:'Rating',opBlock:'Block new messages from this sender for 30 days',opUnblock:'Allow new messages from this sender',count:'messages',refresh:'Refresh',notText:'Please send text of up to 2,000 characters. Admin replies do not accept attachments.'}
};
Object.assign(words.ru,{cooldown:'Telegram просит подождать до',recover:'Проверить сохранённый ответ',recoverBody:'Отправка не началась: обращение изменилось или хранилище недоступно. Проверьте историю перед новым подтверждением.',recoverFound:'Попытка уже есть в истории. Повторять её вслепую нельзя.',send:'Отправить пользователю',draft:'Ещё не отправлено. Нажмите «Отправить пользователю».',retry:'Повторить отправку',delivery:'Доставка',blocked:'Отправитель заблокирован',failed:'Ответ сохранён, но Telegram его не доставил.',unknown:'Ответ сохранён. Доставка не подтверждена; повтор запрещён во избежание дубля.'});
Object.assign(words.en,{cooldown:'Telegram asks you to wait until',recover:'Check saved reply',recoverBody:'Sending did not start: the ticket changed or storage became unavailable. Check the history before confirming again.',recoverFound:'An attempt is already in the history. Do not retry it blindly.',send:'Send to user',draft:'Not sent yet. Press “Send to user”.',retry:'Retry delivery',delivery:'Delivery',blocked:'Sender blocked',failed:'Reply saved but not delivered by Telegram.',unknown:'Reply saved. Delivery is unconfirmed; retry is disabled to prevent duplicates.'});
Object.assign(words.ru,{home:'Панель поддержки',intro:'Откройте обращение, чтобы прочитать сообщение или ответить.',all:'Все',fresh:'Новые',unreadTab:'Непрочитанные',work:'В работе',waiting:'Ждём ответа',closedTab:'Закрытые',lastMessage:'Последнее сообщение',readInfo:'• Точка — непрочитанное. Карточка или последняя входящая реплика отмечается прочитанной при открытии.',listBack:'К списку',older:'Раньше',newer:'Новее',noneInView:'В этом списке пока нет обращений.'});
Object.assign(words.en,{home:'Support dashboard',intro:'Open a ticket to read or reply to a message.',all:'All',fresh:'New',unreadTab:'Unread',work:'In progress',waiting:'Awaiting reply',closedTab:'Closed',lastMessage:'Latest message',readInfo:'• A dot marks unread tickets. Opening the card or latest incoming message marks the displayed version as read.',listBack:'Back to list',older:'Older',newer:'Newer',noneInView:'There are no tickets in this view.'});
const FILTERS=['all','unread','new','in_progress','waiting','closed'];
const okPeer=n=>Number.isSafeInteger(n)&&n>0;
const tag=()=>crypto.randomBytes(8).toString('hex');
const keys=rows=>({inline_keyboard:rows.filter(r=>r?.length)});
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
// Every external string is escaped before applying our own bounded heading markup.
const rich=s=>{const [header,...body]=String(s).split('\n');return '<b>'+esc(header)+'</b>'+body.map((line,i)=>'\n'+(i===0&&line?'<b>'+esc(line)+'</b>':esc(line))).join('');};
const date=(n,w)=>new Intl.DateTimeFormat(w===words.en?'en-GB':'ru-RU',{timeZone:'Europe/Moscow',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(n)+' UTC+03:00';
const canRetry=(m,now)=>m?.retryAllowed&&(m.retryAt===null||now>=m.retryAt);
const msg=(s,...rest)=>[s,...rest].filter(x=>x!==null&&x!==undefined).join('\n');
const clean=(s,n)=>[...redacted(String(s??''))].slice(0,n).join('');
const label=(vals,labels,value)=>labels[vals.indexOf(value)]||'—';
function context(u){
 if(!u||!Number.isSafeInteger(u.update_id)||u.update_id<0)return null;
 const q=u.callback_query,m=q?.message||u.message,from=q?.from||m?.from;
 if(!m||m.chat?.type!=='private'||!okPeer(from?.id)||from.is_bot!==false||m.chat.id!==from.id||!okPeer(m.message_id)||m.business_connection_id||m.sender_business_bot||m.via_bot||m.forward_origin||m.forward_from||m.forward_date)return null;
 if(q&&(typeof q.data!=='string'||q.data.length>64||q.inline_message_id||typeof q.id!=='string'||q.id.length<1||q.id.length>128||m.from?.is_bot!==true||m.date===0))return null;
 return {chat:String(from.id),locale:typeof from.language_code==='string'&&from.language_code.toLowerCase().startsWith('en')?'en':'ru',uid:u.update_id,text:typeof m.text==='string'?m.text:'',cb:q?.data,qid:q?.id,mid:m.message_id};
}
function createTelegramAdmin({store,transport,clock=Date.now}){
 const access=store?.adminAccess;if(!access)return {handle:async()=>false,isAdmin:async()=>false,hasAccess:async()=>false,notifyCreated:async()=>{},startDrain:()=>{}};
 const rightsLimit=new Map();let drainer=null,timer=null,consecutiveErrors=0,rescan=false;
 const ready=()=>!transport.ready||transport.ready()===true;
 const ensureReady=()=>{if(!ready())throw Error('ROUTE_UNAVAILABLE');};
 const isAdmin=async chat=>ready()&&!!(await access.grant(String(chat)));
 const btn=(g,text,cb)=>{const callback_data='a2:'+cb+':'+g.epoch.slice(0,12);if(Buffer.byteLength(callback_data,'utf8')>64)throw Error('BAD_CALLBACK_SIZE');return {text,callback_data};};
 function quota(g){const n=clock(),k=g.epoch;for(const [id,v] of rightsLimit)if(n-v.start>=60000||n<v.start)rightsLimit.delete(id);
  const x=rightsLimit.get(k)||{start:n,total:0};x.total++;rightsLimit.set(k,x);return x.total<=60;}
 async function show(c,g,text,rows,opts={}){const keyboard=keys(rows),body=rich(text);
  const checked=async fn=>{await access.check(g);ensureReady();const r=await fn();if(r?.delivery!=='failed'||!Number.isInteger(r.retryAfter)||r.retryAfter<1||r.retryAfter>2)return r;await new Promise(ok=>setTimeout(ok,r.retryAfter*1000));await access.check(g);ensureReady();return fn();};
  if(c.qid&&!opts.fresh){const r=await checked(()=>transport.editText(g.chatId,c.mid,body,keyboard,true));
   if(r?.delivery!=='failed'||!r.notEditable)return r;}
  return checked(()=>transport.sendText(g.chatId,body,keyboard,true));}
 function standard(g,w,id){return id?[btn(g,'‹ '+w.back,'ticket:'+id),btn(g,w.main,'home')]:[btn(g,'‹ '+w.main,'home')];}
 async function change(g,patch){return access.sessionStep(g,v=>{Object.assign(v,patch);return {result:true};});}
 const filterLabel=(w,k)=>({all:w.all,unread:w.unreadTab,new:w.fresh,in_progress:w.work,waiting:w.waiting,closed:w.closedTab})[k];
 const countFor=(count,k)=>k==='all'?count.total:k==='unread'?count.unread:count.byStatus[k];
 const filterRows=(g,w,count,active)=>[['unread'],['new','all'],['in_progress','waiting'],['closed']].map(row=>row.map(k=>btn(g,(k===active?'✓ ':'')+filterLabel(w,k)+' · '+countFor(count,k),'list:0:'+k)));
 async function home(c,g,w){await change(g,{mode:true,pending:null,filter:'all'});await access.check(g);const count=await store.stats();return show(c,g,msg('PLANET CRAFT  /  SUPPORT',w.home,'',w.intro,'',w.unreadTab+': '+count.unread+'   ·   '+w.fresh+': '+count.byStatus.new+'   ·   '+w.total+': '+count.total,'',w.readInfo),[
  ...filterRows(g,w,count),g.slot==='owner'?[btn(g,w.stats,'stats')]:[],[btn(g,w.toUser,'user'),btn(g,w.language,'lang')]]);}
 async function list(c,g,w,i,filter='all'){if(!Number.isInteger(i)||i<0||i>191||!FILTERS.includes(filter))throw Error('BAD');await access.check(g);
  const options={cursor:String(i),limit:5,...(POS.includes(filter)?{status:filter}:{})};const r=await store.list(options,filter==='unread'),count=await store.stats();
  if(i>0&&!r.items.length)return list(c,g,w,0,filter);
  const rows=r.items.map(t=>[btn(g,(t.unread?'● ':'')+t.id+' · '+label(CATS,w.categories,t.category)+' · '+label(POS,w.states,t.status),'ticket:'+t.id)]);
  rows.push([...(i>0?[btn(g,'‹ '+w.prev,'list:'+Math.max(0,i-5)+':'+filter)]:[]),...(r.nextCursor?[btn(g,w.next+' ›','list:'+r.nextCursor+':'+filter)]:[])]);
  rows.push(...filterRows(g,w,count,filter),[btn(g,w.refresh,'list:'+i+':'+filter),btn(g,w.main,'home')]);
  return show(c,g,msg('SUPPORT  /  '+w.inbox,filterLabel(w,filter)+' · '+r.total,w.unreadTab+': '+count.unread+'   ·   '+w.fresh+': '+count.byStatus.new,'',r.total?w.pick:w.noneInView),rows);}
 const cardUi=(g,w,t)=>[
  [...(t.status==='closed'?[]:[btn(g,w.reply,'reply:'+t.id)]),btn(g,w.history,'history:'+t.id+':0')],
  [btn(g,w.status,'status:'+t.id),btn(g,w.priority,'priority:'+t.id)],
  [btn(g,t.status==='closed'?w.reopen:w.close,(t.status==='closed'?'reopen:':'close:')+t.id)],
  g.slot==='owner'?[btn(g,t.blocked?w.unblock:w.block,(t.blocked?'unblock:':'block:')+t.id)]:[],
  ...((t.status!=='closed'&&t.messages?.filter(m=>m.retryAllowed).slice(-1).map(m=>[btn(g,w.retry,'retry:'+t.id+':'+m.id)]))||[]),
  [btn(g,'‹ '+w.listBack,'list:0:back'),btn(g,w.main,'home')]];
 async function markDisplayed(g,d,result){if(d.unread&&result?.delivery==='sent'){try{await store.markRead(g,d.id,d.revision);}catch{/* Display succeeded but no unverified read-state change is claimed. */}}return result;}
 async function ticket(c,g,w,id,notice){if(!ID.test(id))throw Error('BAD');await access.check(g);const d=await store.publicDetail(id,3);
  const last=d.messages.filter(m=>m.direction==='out').at(-1),inbound=d.messages.filter(m=>m.direction==='in').at(-1);
  const delivery=last?(w.delivery+': '+(last.delivery==='sent'?w.sent:last.delivery==='failed'?w.failed:last.delivery==='pending'?w.wait:w.unknown)+(last.deliveryError?' ('+last.deliveryError+')':'')+(last.retryAt>clock()?' / '+date(last.retryAt,w):'')):null;
  const rendered=await show(c,g,msg('SUPPORT  /  '+d.id,notice?notice+'\n':null,w.status+': '+label(POS,w.states,d.status),w.category+': '+label(CATS,w.categories,d.category),w.priority+': '+label(PRI,w.priorities,d.priority),w.date+': '+date(d.createdAt,w),d.rating?w.rated+': '+d.rating+' / 5':null,d.blocked?w.blocked:null,'',w.lastMessage+(inbound?.at?' · '+date(inbound.at,w):''),clean(inbound?.text,600)||w.empty,inbound?.attachments?.length?w.files+': '+inbound.attachments.length:null,'',delivery),cardUi(g,w,d));return markDisplayed(g,d,rendered);}
 async function history(c,g,w,id,i){if(!ID.test(id)||!Number.isInteger(i)||i<0||i>31)throw Error('BAD');await access.check(g);const t=await store.publicDetail(id,3),n=t.messages.length;
  if(i>=n)i=Math.max(0,n-1);const m=t.messages[n-1-i],rows=[];
  for(const a of m?.attachments||[])rows.push([btn(g,'↧ '+clean(a.name,30)+' · '+Math.ceil(a.size/1024)+' KB','file:'+id+':'+a.id)]);
  if(t.status!=='closed'&&m?.retryAllowed)rows.push([btn(g,w.retry,'retry:'+id+':'+m.id)]);
  rows.push([...(i+1<n?[btn(g,'‹ '+w.older,'history:'+id+':'+(i+1))]:[]),...(i>0?[btn(g,w.newer+' ›','history:'+id+':'+(i-1))]:[])]);if(t.status!=='closed')rows.push([btn(g,w.reply,'reply:'+id)]);rows.push(standard(g,w,id));
  const delivery=m?.direction==='out'?' · '+({sent:w.sent,failed:w.failed,unknown:w.unknown,pending:w.wait}[m.delivery]||w.unknown):'';
  const rendered=await show(c,g,msg('SUPPORT  /  '+id,w.history+' · '+(n-i)+' '+w.of+' '+n,'',(m?.direction==='out'?w.team:w.user)+delivery,m?.at?date(m.at,w):null,m?.deliveryError?w.delivery+': '+m.deliveryError:null,m?.retryAt>clock()?date(m.retryAt,w):null,clean(m?.text,2000)||w.empty),rows);const latestInbound=t.messages.filter(row=>row.direction==='in').at(-1);return m?.id===latestInbound?.id&&latestInbound?markDisplayed(g,t,rendered):rendered;}
 async function draft(c,g,w,p,desc){const nonce=tag(),pending={...p,nonce,at:clock()};await change(g,{mode:true,pending});
  return show(c,g,msg('SUPPORT  /  '+p.id,w.sure,'',desc),[[btn(g,p.kind==='reply'?w.send:p.kind==='retry'?w.retry:w.confirm,'yes:'+nonce)],[btn(g,w.cancel,'ticket:'+p.id)]]);}
 async function recover(c,g,w,p){if(!p?.attemptOp||clock()<p.at||clock()-p.at>=900000)throw Error('STALE');
  const t=await store.getDetail(p.id),found=t.messages.some(m=>m.direction==='out'&&(m.opId===p.attemptOp||p.kind==='reply'&&m.at>=p.at&&m.text===p.text));
  if(found||t.status==='closed'){await change(g,{pending:null});return ticket(c,g,w,p.id,found?w.recoverFound:w.expired);}
  if(p.kind==='retry'){const m=t.messages.find(m=>m.id===p.messageId),receipt=m&&deliveryState.deliveryFields(m,clock());if(!canRetry(receipt,clock()))return ticket(c,g,w,p.id,w.expired);return draft(c,g,w,{kind:'retry',id:p.id,expectedRevision:t.revision,messageId:p.messageId},msg(w.retry,'',clean(m.text,2000)));}
  if(p.kind!=='reply')throw Error('STALE');return draft(c,g,w,{kind:'reply',id:p.id,expectedRevision:t.revision,text:p.text},msg(w.draft,'',p.text));
 }
 async function action(c,g,w,cmd,args,s){
  if(cmd==='lang'){const lang=s.lang==='en'?'ru':'en';await access.setLang(g,lang);await change(g,{lang});return home(c,g,words[lang]);}
  if(cmd==='home')return home(c,g,w);
  if(cmd==='list'){const filter=args[1]==='back'?s.filter||'all':args[1]||'all';if(!FILTERS.includes(filter))throw Error('BAD');await change(g,{mode:true,pending:null,filter});return list(c,g,w,Number(args[0]),filter);}
  if(cmd==='stats'){await access.check(g,true);const a=await store.stats();return show(c,g,msg('SUPPORT  /  '+w.stats,w.total+': '+a.total,w.unread+': '+a.unread,'',...POS.map((x,i)=>w.states[i]+': '+a.byStatus[x])),[standard(g,w)]);}
  if(cmd==='recover'){const p=await access.sessionStep(g,v=>({write:false,result:v.pending?.nonce===args[0]?v.pending:null}));return recover(c,g,w,p);}
  if(cmd==='yes'){const nonce=args[0];if(!/^[a-f0-9]{16}$/.test(nonce||''))throw Error('BAD');const op=crypto.randomBytes(16).toString('hex');
   const p=await access.sessionStep(g,v=>{const p=v.pending;if(!p||p.nonce!==nonce||clock()<p.at)return {write:false,result:null};if(p.attemptOp)return {write:false,result:{...p,recover:true}};if(clock()-p.at>=120000)return {write:false,result:null};
    if(p.kind==='reply'||p.kind==='retry')v.pending={...p,attemptOp:op};else v.pending=null;return {result:p};});
   if(!p)throw Error('STALE');if(p.recover)return show(c,g,w.recoverBody,[[btn(g,w.recover,'recover:'+nonce)],[btn(g,w.cancel,'ticket:'+p.id)]]);
   if(p.kind==='spam'){await access.spam(g,p.id,p.expectedRevision,p.on,op);return ticket(c,g,w,p.id,w.done);}
   const {nonce:_n,at:_t,...a}=p;let r;try{r=await store.reserve(a,op,g.actor,g);}catch(e){if(a.kind==='reply'||a.kind==='retry')return show(c,g,w.recoverBody,[[btn(g,w.recover,'recover:'+nonce)],[btn(g,w.cancel,'ticket:'+p.id)]]);throw e;}
   if(a.kind==='reply'||a.kind==='retry'){try{await access.sessionStep(g,v=>{if(v.pending?.attemptOp!==op)return {write:false};v.pending=null;return {};});}catch{/* durable reservation owns this attempt; duplicate confirmation still cannot send */}}
   if(a.kind==='reply'||a.kind==='retry'){
    const receipt=await deliveryState.dispatchReserved({reservation:r,verify:async()=>!transport.verifyReady?ready():await transport.verifyReady(),beforeSend:async()=>{await access.check(g);return ready()&&await store.checkReserved(r);},send:(...args)=>transport.sendReply(...args)});
    await store.finish(a,op,receipt);return ticket(c,g,w,r.id,w[receipt.delivery]);}
   return ticket(c,g,w,r.id,w.done);
  }
  const id=args[0];if(!ID.test(id||''))throw Error('BAD');
  if(cmd==='ticket'||cmd==='card'){await change(g,{mode:true,pending:null});return ticket(c,g,w,id);}
  if(cmd==='history')return history(c,g,w,id,Number(args[1]));
  if(cmd==='file'){if(!ATT.test(args[1]||''))throw Error('BAD');const a=await store.findFile({id,attachmentId:args[1]});await access.check(g);
   return transport.sendAttachment(g.chatId,a.fileId,{mime:a.mime,name:a.name,size:a.size},async()=>{await access.check(g);ensureReady();});}
  const t=await store.publicDetail(id,3);
  if(cmd==='retry'){const m=t.messages.find(m=>m.id===args[1]&&m.direction==='out');if(t.status==='closed'||!m?.retryAllowed)throw Error('STALE');if(!canRetry(m,clock()))return ticket(c,g,w,id,w.cooldown+' '+date(m.retryAt,w));return draft(c,g,w,{kind:'retry',id,expectedRevision:t.revision,messageId:m.id},msg(w.retry,'',clean(m.text,2000)));}
  if(cmd==='reply'){if(t.status==='closed')throw Error('STALE');await change(g,{mode:true,pending:{kind:'compose',id,expectedRevision:t.revision,at:clock()}});
   return show(c,g,msg('SUPPORT  /  '+id,w.reply,'',w.write),[[btn(g,w.cancel,'ticket:'+id)]]);}
  if(cmd==='status'||cmd==='priority'){const vals=cmd==='status'?POS:PRI,labs=cmd==='status'?w.states:w.priorities;
   return show(c,g,msg('SUPPORT  /  '+id,w[cmd],'',w.choose),[...vals.map((v,i)=>[btn(g,(t[cmd]===v?'● ':'')+labs[i],'set:'+id+':'+cmd+':'+v)]),standard(g,w,id)]);}
  if(['spam','block','unblock'].includes(cmd)){await access.check(g,true);const row=await store.getDetail(id);const ban=await access.blocked(g,row),on=cmd==='spam'?!ban:cmd==='block';if(on===ban)throw Error('STALE');
   return draft(c,g,w,{kind:'spam',id,expectedRevision:t.revision,on},on?w.opBlock:w.opUnblock);}
  let field='status',value;if(cmd==='close')value='closed';else if(cmd==='reopen')value='in_progress';else if(cmd==='set'){field=args[1];value=args[2];}
  if(!['status','priority'].includes(field)||!(field==='status'?POS:PRI).includes(value))throw Error('BAD');
  return draft(c,g,w,{kind:'update',id,expectedRevision:t.revision,[field]:value},w[field]+': '+label(field==='status'?POS:PRI,field==='status'?w.states:w.priorities,value));
 }
 async function handle(u){
  const c=context(u);if(!c)return !!(u?.callback_query?.data?.startsWith?.('a2:')||u?.message?.text?.startsWith?.('/start pcadm_'));
  const reserved=c.cb?.startsWith('a2:')||false,invite=!c.cb&&c.text.startsWith('/start pcadm_');if(c.cb&&!reserved){if(c.cb.startsWith('u:')){const a=await access.grant(c.chat);if(a)await access.sessionStep(a,v=>{if(!v.mode&&!v.pending)return {write:false};v.mode=false;v.pending=null;return {};});}return false;}
  if(invite){
   if(!ready())return true;const code=await access.claim(c.chat,c.text.slice(7).trim(),c.locale,c.uid);if(code===undefined||!ready())return true;const w=words[c.locale];
   if(code)await transport.sendText(c.chat,msg('PLANET CRAFT  /  '+w.linked,'',code,'',w.pair));
   else await transport.sendText(c.chat,w.invalidPair);return true;}
  let g=await access.grant(c.chat);
  if(!g){if(reserved){await transport.ack(c.qid);return true;}return false;}
  if(reserved)await transport.ack(c.qid);
  if(!ready()||!quota(g))return true;
  let rev=c.cb?.split(':').slice(1)||[],unscoped=rev.length===1&&rev[0]==='home';
  if(reserved&&!unscoped&&rev.pop()!==g.epoch.slice(0,12)){return true;}
  // Personal user flows can share this bot with an operator account. Do not
  // consume ordinary updates in user mode or expose any admin view to them.
  const s=await access.sessionStep(g,v=>{
   if(!c.cb&&c.text==='/start'){v.mode=false;v.pending=null;return {result:{user:true}};}
   if(!reserved&&!v.mode&&c.text!=='/admin')return {write:false,result:{user:true}};
   if(v.recent.includes(c.uid))return {write:false,result:{dup:true}};
   v.recent=[...v.recent,c.uid].slice(-64);v.lang=g.lang||v.lang||c.locale;
   if(rev[0]==='user'){v.mode=false;v.pending=null;return {result:{user:true}};}
   v.mode=true;return {result:{lang:v.lang,pending:v.pending,mode:v.mode,filter:v.filter}};
  });
  if(s.user)return false;if(s.dup)return true;const w=words[s.lang==='en'?'en':'ru'];
  try{
   if(reserved)await action(c,g,w,rev[0],rev.slice(1),s);
   else if(c.text==='/admin'||c.text==='/cancel')await home(c,g,w);
   else if(s.pending?.kind==='compose'){
    const p=s.pending;if(clock()<p.at||clock()-p.at>=120000)throw Error('STALE');
    if(!c.text||[...c.text].length>2000||!clean(c.text,2000)){await show(c,g,w.notText,[[btn(g,w.cancel,'ticket:'+p.id)]]);return true;}
    const t=await store.publicDetail(p.id);if(t.revision!==p.expectedRevision||t.status==='closed')throw Error('STALE');
    const text=clean(c.text,2000);await draft(c,g,w,{kind:'reply',id:p.id,expectedRevision:p.expectedRevision,text},msg(w.draft,'',text));
   }else await home(c,g,w);
  }catch(e){if(await isAdmin(c.chat))await show(c,g,e?.code==='SUPPORT_ADMIN_PROTECTED'?w.protected:e?.message==='STALE'||e?.code==='SUPPORT_REVISION_CHANGED'?w.expired:w.error,[[btn(g,w.main,'home')]]).catch(()=>{});}
  return true;
 }
 function arm(delay){if(timer||!Number.isFinite(delay))return;timer=setTimeout(()=>{timer=null;startDrain();},Math.max(80,Math.min(delay,120000)));timer.unref?.();}
 async function flush(){for(let i=0;i<8;i++){if(!ready())return;const {entry:e,grant:g,delay,locale}=await access.next();if(!e){if(delay!==null)arm(delay);return;}
   let d={delivery:'unknown'};try{await access.check(g);if(!ready()){await access.result(e,{delivery:'failed',retryAfter:15});return;}const w=words[locale==='en'?'en':'ru'];const r=await transport.sendText(g.chatId,rich(msg('PLANET CRAFT  /  SUPPORT','',w.new+' · '+e.id)),keys([[btn(g,w.open,'ticket:'+e.id),btn(g,w.reply,'reply:'+e.id)],[btn(g,w.close,'close:'+e.id)]]),true);
    if(['sent','failed','unknown'].includes(r?.delivery))d=r;}catch{}
   await access.result(e,d);
  }arm(1000);}
 // No keepalive/idle polling. A cold start and active work drain persistent
 // queued receipts. A lost provider response is never retried blindly.
 function startDrain(){if(drainer){rescan=true;return drainer;}drainer=flush().then(()=>{consecutiveErrors=0;}).catch(()=>{if(++consecutiveErrors<=3)arm(30000);}).finally(()=>{drainer=null;if(rescan){rescan=false;arm(100);}});return drainer;}
 return {handle,isAdmin,hasAccess:isAdmin,notifyCreated:()=>{consecutiveErrors=0;return startDrain();},startDrain};
}
module.exports={createTelegramAdmin,context};
