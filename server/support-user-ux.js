'use strict';
// A single user owns every ticket returned here. This helper runs INSIDE the
// existing Redis CAS transaction, after webhook deduplication and user limits.
const {randomBytes}=require('node:crypto');
const CATS=['complaint','bug','suggestion','question','feedback'];
const BANNERS=['orbit','wordmark','none'];
const FIELDS={welcome:240,compose:180,replyTitle:60,thanks:120};
const blank=()=>({ru:'',en:''});
const defaultPresentation=()=>({banner:'orbit',welcome:blank(),compose:blank(),replyTitle:blank(),thanks:blank()});
function cleanPresentation(v,invalid,str){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>k!=='banner'&&!Object.hasOwn(FIELDS,k))||!BANNERS.includes(v.banner))throw invalid();
 const out={banner:v.banner};
 for(const [k,max] of Object.entries(FIELDS)){
  const q=v[k];if(!q||typeof q!=='object'||Array.isArray(q)||Object.keys(q).some(x=>x!=='en'&&x!=='ru'))throw invalid();
  out[k]={ru:str(q.ru,max,true),en:str(q.en,max,true)};
 }
 return out;
}
const TID=/^PC-\d{6,12}$/;
const pub=t=>({id:t.id,category:t.category,status:t.status,createdAt:t.createdAt,updatedAt:t.updatedAt,rating:Number.isInteger(t.rating)&&t.rating>=1&&t.rating<=5?t.rating:null});
async function prepareUserUX({v,session,base,cfg,now,get,writes,set,tk,saveTicket,getTicket,CATKEY,catalog,sessKey,invalid}){
 if(typeof v.ui!=='string'||v.ui.length>62)throw invalid();
 const [act,id,val]=v.ui.split(':');
 const ux=session.userUI&&typeof session.userUI==='object'?session.userUI:{};
 const first=ux.policy!==1;
 const save=()=>{session.userUI=ux;set(writes,sessKey,session);};
 if(first){ux.policy=1;save();}
 if(v.menuSeen===true){ux.seenMenu=true;save();}base.firstPolicy=first||(act==='hello'&&!ux.seenMenu);base.settings.presentation=cfg.presentation||defaultPresentation();
 const result=(view,other={})=>({...base,screen:view,...other});
 const clearDraft=()=>{delete ux.compose;delete ux.until;session.category=null;delete ux.confirm;save();};
 const owned=async tid=>{
  if(!TID.test(tid||'')||!session.tickets.some(x=>x.id===tid&&x.expiresAt>now))return null;
  const [raw]=await get(tk(tid));if(raw===null)return null;
  const t=getTicket(raw,tid,now);return t.chatId===v.chatId?t:null;
 };
 const confirm=()=>ux.confirm&&Number.isSafeInteger(ux.confirm.at)&&now>=ux.confirm.at&&now-ux.confirm.at<120000?ux.confirm:null;
 const authorize=id=>{ux.confirm={id,at:now,token:randomBytes(6).toString('hex')};save();return ux.confirm;};
 const editing=()=>!!ux.compose&&Number.isSafeInteger(ux.until)&&now<ux.until&&now>=ux.until-900000;
 if(['home','hello','new','list','privacy','language','faq','cancel','langdone'].includes(act))clearDraft();
 if(act==='home'||act==='hello'||act==='cancel'||act==='langdone'){
  const name=base.settings.presentation.banner,fingerprint=name+'|'+base.locale,showBanner=act==='hello'&&name!=='none'&&(ux.bannerName!==fingerprint||!Number.isSafeInteger(ux.bannerAt)||now-ux.bannerAt>=86400000);
  if(showBanner){ux.bannerName=fingerprint;ux.bannerAt=now;save();}return result('home',{showBanner});
 }
 if(act==='new')return result(cfg.enabled?'new':'paused');
 if(act==='faq'||act==='privacy'||act==='language')return result(act);
 if(act==='choose'){
  if(!CATS.includes(id)||v.kind!=='category'||v.category!==id)throw invalid();
  if(!cfg.enabled)return result('paused');
  delete ux.confirm;ux.compose='new';ux.until=now+900000;session.category=id;session.ticketId=null;save();return result('compose',{category:id});
 }
 if(act==='write'){
  // Do not turn unsolicited free text into a new ticket or append it to the last one.
  if(!cfg.enabled)return result('paused');
  if(!editing()){clearDraft();return result('chooseFirst');}
  if(ux.compose!=='new'){const t=await owned(ux.compose);if(!t||t.status==='closed'){clearDraft();return result('gone');}session.ticketId=t.id;}
  else if(!CATS.includes(session.category)){clearDraft();return result('chooseFirst');}
  delete ux.compose;delete ux.until;delete ux.confirm;save();base.screen='receipt';base.ticketDate=now;return null;
 }
 if(act==='list'){
  const [raw]=await get(CATKEY), ownIds=new Set(session.tickets.map(x=>x.id));const all=catalog(raw,now).filter(m=>ownIds.has(m.id)).sort((a,b)=>b.createdAt-a.createdAt);
  // Ownership is also checked against each live ticket row; never authenticate by ID alone.
  const cards=[];const rows=all.length?await get(...all.map(m=>tk(m.id))):[];for(let i=0;i<rows.length;i++){if(rows[i]===null)continue;const t=getTicket(rows[i],all[i].id,now);if(t.chatId===v.chatId)cards.push(pub(t));}
  return result('list',{cards});
 }
 if(act==='forget'){clearDraft();const c=authorize('erase');return result('forget',{token:c.token});}
 if(act==='erase'){
  const c=confirm();if(!c||c.id!=='erase'||(id!=='command'&&id!==c.token))return result('stale');
  delete ux.confirm;save();v.kind='forget';base.screen='forgot';return null;
 }
 if(['file','long','unknown','format'].includes(act))return result(act);
 if(act==='latest'&&!session.ticketId)return result('list',{cards:[]});
 const tid=(act==='latest'||act==='closeLatest')?session.ticketId:id;
 if(!['latest','card','add','close','closeLatest','yes','rate'].includes(act))return result('unknown');
 const t=await owned(tid);if(!t)return result('gone');
 if(act==='latest'||act==='card'){clearDraft();session.ticketId=t.id;save();return result('card',{card:pub(t)});}
 if(act==='add'){clearDraft();if(!cfg.enabled)return result('paused');if(t.status==='closed')return result('card',{card:pub(t)});
  session.ticketId=t.id;ux.compose=t.id;ux.until=now+900000;save();return result('compose',{card:pub(t)});}
 if(act==='close'||act==='closeLatest'){clearDraft();if(t.status==='closed')return result('card',{card:pub(t)});
  const c=authorize(t.id);c.rev=t.revision;save();return result('close',{card:pub(t),token:c.token});}
 if(act==='yes'){
  const c=confirm();if(!c||c.id!==t.id||c.rev!==t.revision||val!==c.token||t.status==='closed')return result('stale');
  clearDraft();const [raw]=await get(CATKEY),catalogue=catalog(raw,now);
  if(!catalogue.some(m=>m.id===t.id))return result('gone');
  t.status='closed';t.updatedAt=now;t.revision++;saveTicket(t,catalogue,writes,now);return result('closed',{card:pub(t)});
 }
 if(act==='rate'){
  if(!/^[1-5]$/.test(val||'')||t.status!=='closed')return result('stale');
  if(t.rating)return result('rated',{card:pub(t)});
  const [raw]=await get(CATKEY),catalogue=catalog(raw,now);if(!catalogue.some(m=>m.id===t.id))return result('gone');
  t.rating=Number(val);t.updatedAt=now;t.revision++;saveTicket(t,catalogue,writes,now);return result('rated',{card:pub(t)});
 }
 return result('unknown');
}
const RU={
 home:'Поддержка Planet Craft',intro:'Вопрос о лаунчере, ошибка или новая идея? Выбери тему. Ответ придёт в этот чат.',
 create:'Создать обращение',tickets:'Мои обращения',faq:'Частые вопросы',language:'Язык',privacyTitle:'О данных',admin:'Рабочее место',
 menu:'В главное меню',back:'Назад',cancel:'Отмена',choose:'Что случилось?',chooseBody:'Выбери тему, чтобы мы направили вопрос по адресу.',
 cats:['Жалоба','Ошибка','Предложение','Вопрос','Отзыв'],statuses:{new:'Новое',in_progress:'В работе',waiting:'Ждём твоего ответа',closed:'Закрыто'},
 composeTitle:'Расскажи подробнее',compose:'Напиши одно сообщение: что произошло и какой результат ты ожидал.',
 files:'Можно приложить скриншот JPEG, PNG, WebP или текстовый лог UTF-8 (.txt/.log), до 1 МиБ. Сначала убери пароли, токены и личные данные.',
 policy:'Сообщения увидит команда поддержки Planet Craft. Для ответа мы храним ID чата, переписку и ссылки на файлы Telegram до 30 дней с создания обращения. Удалить свои обращения можно здесь. Копии в Telegram хранятся отдельно. После удаления до 00:00 UTC остаётся антиспам-счётчик без текста и ID чата в открытом виде.',
 policyShort:'О конфиденциальности',forget:'Удалить мои обращения',forgetQuestion:'Удалить все твои обращения?',forgetBody:'Это действие нельзя отменить. Переписка и файлы в самом Telegram останутся.',forgetYes:'Удалить мои данные',forgot:'Твои обращения удалены из хранилища поддержки.',
 list:'Мои обращения',empty:'Пока нет обращений. Если нужна помощь, начни с выбора темы.',select:'Выбери карточку, чтобы посмотреть статус или добавить подробности.',
 number:'Обращение',category:'Тема',date:'Создано',status:'Статус',add:'Дополнить обращение',close:'Закрыть обращение',
 closing:'Закрыть это обращение?',closingBody:'После закрытия новые сообщения не будут добавляться. Если помощь всё ещё нужна, выбери «Назад».',confirmClose:'Да, закрыть',
 closed:'Обращение закрыто',rate:'Как мы помогли? Оцени ответ от 1 до 5.',rated:'Спасибо за оценку',score:'Твоя оценка',thanks:'Спасибо, что помогаешь делать Planet Craft лучше.',
 receipt:'Обращение принято',added:'Дополнение принято',receiptBody:'Ответ поддержки придёт в этот чат. Статус можно проверить в карточке.',card:'Открыть карточку',
 replyTitle:'Ответ поддержки',lang:'Язык интерфейса',langBody:'Выбери язык сообщений и меню.',paused:'Приём обращений приостановлен. Уже отправленные сообщения сохранены.',
 gone:'Это обращение недоступно. Проверь список своих обращений.',stale:'Эта кнопка уже неактуальна. Открой карточку заново.',tooMany:'Сейчас достигнут лимит. Попробуй немного позже.',
 warnSize:'Сообщение длиннее 2 000 символов. Сократи его и отправь ещё раз.',pick:'Сначала выбери «Создать обращение» или «Дополнить» в карточке.',
 bad:'Такое сообщение не поддерживается.',unknown:'Выбери действие кнопкой ниже.',full:'В этом обращении достигнут лимит сообщений. Создай новое.',
 faqBody:'Где скачать лаунчер?\nАктуальный установщик и изменения доступны на странице релизов.\n\nСборка не запускается?\nУкажи версию Minecraft, загрузчик модов и что происходит при запуске. Приложи только нужный фрагмент latest.log.',download:'Скачать лаунчер',faqOff:'Автоматические подсказки отключены. Создай обращение, и команда поддержки ответит здесь.',
 hints:'Полезно',nav:'Навигация',dateLocale:'ru-RU',item:'обращений'
};
const EN={
 home:'Planet Craft Support',intro:'Get help with the launcher, report a bug, or share an idea. Where shall we start?',
 create:'Create a ticket',tickets:'My tickets',faq:'Help & FAQ',language:'Language',privacyTitle:'Privacy',admin:'Staff workspace',
 menu:'Main menu',back:'Back',cancel:'Cancel',choose:'How can we help?',chooseBody:'Choose the topic that best describes your request.',
 cats:['Complaint','Bug','Suggestion','Question','Feedback'],statuses:{new:'New',in_progress:'In progress',waiting:'Awaiting your reply',closed:'Closed'},
 composeTitle:'Tell us more',compose:'Send one message describing what happened and what you expected.',
 files:'Attach a JPEG, PNG or WebP screenshot, or a UTF-8 .txt/.log up to 1 MiB. Remove passwords, tokens and personal details first.',
 policy:'The Planet Craft support team will receive your message. We store your chat ID, conversation and Telegram file references for up to 30 days after the ticket is created. You can erase your support records here. Telegram keeps its own copies separately. After erasure, an anti-spam count with no content or raw chat ID remains until 00:00 UTC.',
 policyShort:'Your privacy',forget:'Erase my tickets',forgetQuestion:'Erase all your tickets?',forgetBody:'This cannot be undone. Your Telegram chat and files will remain.',forgetYes:'Erase my support data',forgot:'Your support records have been erased.',
 list:'My tickets',empty:'No tickets yet. If you need help, start by choosing a topic.',select:'Open a ticket to check its status or add more details.',
 number:'Ticket',category:'Topic',date:'Opened',status:'Status',add:'Add details',close:'Close ticket',
 closing:'Close this ticket?',closingBody:'New messages cannot be added once it is closed. Choose Back if you still need help.',confirmClose:'Yes, close it',
 closed:'Ticket closed',rate:'How did we do? Rate your experience from 1 to 5.',rated:'Thanks for your rating',score:'Your rating',thanks:'Thanks for helping us improve Planet Craft.',
 receipt:'Ticket received',added:'Update received',receiptBody:'The support team will reply here. You can check the status in the ticket card.',card:'Open ticket',
 replyTitle:'Support team reply',lang:'Interface language',langBody:'Choose the language for messages and menus.',paused:'Ticket intake is paused. Your existing messages are safe.',
 gone:'This ticket is unavailable. Check your ticket list.',stale:'This button is no longer current. Open the ticket again.',tooMany:'Limit reached. Please try again later.',
 warnSize:'Your message is over 2,000 characters. Shorten it and try again.',pick:'Choose Create a ticket, or Add details in an existing ticket.',
 bad:'This type of message is not supported.',unknown:'Select an action below.',full:'This ticket has reached its message limit. Please create a new one.',
 faqBody:'Where do I download the launcher?\nFind the current installer and changes on the release page.\n\nModpack not starting?\nTell us your Minecraft version, mod loader and what happens on launch. Include only the relevant part of latest.log.',download:'Download launcher',faqOff:'Automatic tips are disabled. Create a ticket and our support team will reply here.',
 hints:'Good to know',nav:'Navigation',dateLocale:'en-GB',item:'tickets'
};
const COPY={ru:RU,en:EN};
const escape=x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const button=(text,action,style)=>({text,callback_data:'u:'+action,...(style?{style}:{})});
const dateFmt=(n,l)=>Number.isSafeInteger(n)?new Intl.DateTimeFormat(l,{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(n):'—';
function renderUser(r,admin=false,tip=''){
 const lang=r.locale==='en'?'en':'ru', t=COPY[lang], p=r.settings?.presentation||defaultPresentation(),custom=(k,f)=>p[k]?.[lang]||f;
 const home=[button('⌂  '+t.menu,'home')],cancel=[button(t.cancel,'cancel')];const c=r.card, category=c=>t.cats[CATS.indexOf(c)]||'—';
 const meta=c=>[t.category+': '+category(c.category),t.date+': '+dateFmt(c.createdAt,t.dateLocale),t.status+': '+(t.statuses[c.status]||'—')].map(escape).join('\n');
 const rating=id=>[1,2,3,4,5].map(n=>button(String(n)+' ★','rate:'+id+':'+n));
 let view=r.screen||'home',title,body='',rows=[];
 if(r.reason==='blocked')view='blocked';if(r.reason==='too_many')view='limited';if(r.reason==='ticket_full')view='full';if(r.reason==='closed')view='gone';if(r.reason==='disabled')view='paused';if(r.reason==='choose_category')view='chooseFirst';
 const cardTitle=c=>t.number+' '+c.id;
 switch(view){
 case 'home':
  title=t.home;body=escape(custom('welcome',t.intro));
  rows=[[button('＋  '+t.create,'new','primary')],[button(t.tickets,'list'),button(t.faq,'faq')],[button(t.language,'language'),button(t.privacyTitle,'privacy')]];
  if(admin)rows.push([{text:'▦  '+t.admin,callback_data:'a2:home'}]);break;
 case 'new':
  title=t.choose;body=escape(t.chooseBody);rows=[[0,1],[2,3],[4]].map(a=>a.map(i=>button(t.cats[i],'choose:'+CATS[i])));rows.push(cancel);break;
 case 'compose':
  title=t.composeTitle;body=(c?'<b>'+escape(cardTitle(c))+'</b>':escape(category(r.category)))+'\n\n'+escape(custom('compose',t.compose))+'\n\n<i>'+escape(t.files)+'</i>';rows=[cancel];break;
 case 'list':
  title=t.list;body=escape(r.cards?.length?t.select:t.empty);rows=(r.cards||[]).map(x=>[button(x.id+'  ·  '+category(x.category)+'  ·  '+(t.statuses[x.status]||'—'),'card:'+x.id)]);rows.push([button('＋  '+t.create,'new')],home);break;
 case 'card':
  title=cardTitle(c);body=meta(c);
  if(c.status!=='closed')rows=[[button(t.add,'add:'+c.id,'primary')],[button(t.close,'close:'+c.id)]];
  else if(!c.rating){body+='\n\n'+escape(t.rate);rows=[rating(c.id)];}else body+='\n\n'+escape(t.score)+': '+c.rating+'/5';
  rows.push([button('‹  '+t.tickets,'list'),...home]);break;
 case 'close':
  title=t.closing;body='<b>'+escape(cardTitle(c))+'</b>\n\n'+escape(t.closingBody);
  rows=[[button(t.confirmClose,'yes:'+c.id+':'+r.token,'danger')],[button('‹  '+t.back,'card:'+c.id)],home];break;
 case 'closed':case 'rated':
  title=view==='closed'?t.closed:t.rated;body='<b>'+escape(cardTitle(c))+'</b>\n\n'+(c.rating?escape(t.score)+': '+c.rating+'/5\n'+escape(custom('thanks',t.thanks)):escape(t.rate));
  if(!c.rating)rows.push(rating(c.id));rows.push([button(t.tickets,'list')],home);break;
 case 'receipt':{
  title=r.created?t.receipt:t.added;const id=TID.test(r.ticketId||'')?r.ticketId:null;
  body=id?'<b>'+escape(cardTitle({id}))+'</b>\n'+meta({category:r.category,status:r.status,createdAt:r.ticketDate})+'\n\n'+escape(t.receiptBody):escape(t.pick);
  if(tip)body+='\n\n<i>'+escape(tip)+'</i>';rows=id?[[button(t.card,'card:'+id,'primary'),button(t.add,'add:'+id)],home]:[home];break;
 }
 case 'language':title=t.lang;body=escape(t.langBody);rows=[[button('Русский','lang:ru'),button('English','lang:en')],home];break;
 case 'privacy':title=t.policyShort;body=escape(t.policy)+'\n\n'+escape(t.files);rows=[[button(t.forget,'forget')],home];break;
 case 'forget':title=t.forgetQuestion;body=escape(t.forgetBody);rows=[[button(t.forgetYes,'erase:'+r.token,'danger')],cancel];break;
 case 'faq':title=t.faq;body=escape(r.settings?.autoFaq===false?t.faqOff:t.faqBody);if(r.settings?.autoFaq!==false)rows.push([{text:'↗  '+t.download,url:'https://github.com/vansek12/planet-craft/releases/latest'}]);rows.push([button(t.create,'new')],home);break;
 default:
  title=t.home;body=escape(({blocked:lang==='ru'?'Отправка новых обращений для этого чата ограничена. История по-прежнему доступна.':'This chat cannot send new requests. Your ticket history is still available.',paused:t.paused,stale:t.stale,gone:t.gone,limited:t.tooMany,long:t.warnSize,unknown:t.unknown,format:t.bad,file:t.files,full:t.full,chooseFirst:t.pick,forgot:t.forgot})[view]||t.unknown);
  rows=[[button(t.create,'new'),button(t.tickets,'list')],home];break;
 }
 if(r.firstPolicy&&view!=='privacy')body+='\n\n<b>'+escape(t.policyShort)+'</b>\n'+escape(t.policy);
 return {text:'<b>'+escape(title)+'</b>\n\n'+body,reply_markup:{inline_keyboard:rows},banner:r.showBanner&&p.banner!=='none'?p.banner:null};
}
function renderReply(text,context={},presentation){
 const lang=context.locale==='en'?'en':'ru', t=COPY[lang], id=TID.test(context.id||'')?context.id:null;
 const label=presentation?.replyTitle?.[lang]||t.replyTitle;
 return {text:'<b>'+escape(label)+'</b>'+(id?'\n'+escape(t.number+' '+id):'')+'\n\n'+escape(text),reply_markup:{inline_keyboard:[...(id?[[button(t.add,'add:'+id,'primary'),button(t.card,'card:'+id)]]:[]),[button('⌂  '+t.menu,'home')]]}};
}
module.exports={CATS,defaultPresentation,cleanPresentation,prepareUserUX,renderUser,renderReply};
