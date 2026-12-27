<script setup>
import {computed,nextTick,onMounted,onBeforeUnmount,ref,watch,inject} from 'vue'
import {ArrowLeft,Check,ChevronRight,Copy,Download,Ellipsis,Gamepad2,Inbox,SlidersHorizontal,UserPlus,Users,X} from 'lucide-vue-next'
import CommandActions from './CommandActions.vue'
import {hotkeyContext,matchesHotkey} from './hotkeys.js'
import PopupMotionTransition from './ControlPopupTransition.vue'
import {ignoreCommandKey} from './commandSearch.js'
import './friendsSurface.css'
import {reconcileMotionRows,disposeMotionContainer} from './interactionMotion.js'

const p=defineProps({state:{type:Object,required:true},status:{type:String,required:true},t:{type:Function,required:true},lang:String,
  sentRequest:String,draft:{type:String,default:''},username:String,handle:String,profileOpen:Boolean,serverOnline:Number,shareBusy:Boolean,requestsEnabled:{type:Boolean,default:true},sharesEnabled:{type:Boolean,default:true},displayName:Function,avatar:Function,elySkin:Function,relative:Function,loaderName:Function})
const emit=defineEmits(['update:draft','back','profile','copy','settings','account','request','add','import','dismissShare','refreshFeatures'])
const txt=(ru,en)=>p.lang==='ru'?ru:en
const bindings=inject(hotkeyContext,ref(null))
const listEl=ref(null);
const query=ref(''),adding=ref(false),field=ref(),addField=ref(),addButton=ref(),root=ref(),menuRow=ref(''),lastProfile=ref('')
const rows=new Map(),connected=computed(()=>p.status==='online')
const all=computed(()=>p.state.friends||[]),canRead=computed(()=>!['auth_required','off'].includes(p.status))
const login = value=>String(value||'').trim().replace(/^@+/,'')
const fold=value=>String(value||'').trim().toLocaleLowerCase(p.lang==='ru'?'ru':'en')
const matches=(...parts)=>{const needle=fold(login(query.value));return !needle || parts.some(x=>fold(x).includes(needle))}
const friends=computed(()=>canRead.value?all.value.filter(f=>f?.name&&matches(p.displayName(f),f.name)):[])
const groups=computed(()=>connected.value ?
  [{name:txt('В сети','Online'),rows:friends.value.filter(f=>f.online)},{name:txt('Не в сети','Offline'),rows:friends.value.filter(f=>!f.online)}].filter(g=>g.rows.length)
  :friends.value.length?[{name:txt('Сохранённые друзья','Saved friends'),rows:friends.value}]:[])
const chosenFriend=computed(()=>friends.value.find(f=>f.name===menuRow.value));
const friendActions=computed(()=>[{key:'profile',label:txt('Открыть профиль','Open profile'),icon:Users}, {key:'copy',label:txt('Скопировать логин','Copy login'),icon:Copy}]);
const requests=computed(()=>connected.value?(p.state.requests||[]).filter(r=>r&&matches(r,p.displayName(r))):[])
const inbox=computed(()=>connected.value?(p.state.inbox||[]).filter(i=>i&&matches(i.from,p.displayName(i.from),i.instName)):[])
const visible=computed(()=>groups.value.flatMap(g=>g.rows))
const empty=computed(()=>!visible.value.length&&!requests.value.length&&!inbox.value.length)
const info=computed(()=>({
  off:[txt('Сервер друзей не настроен','Friends server is not set up'),txt('Укажите адрес сервера в профиле.','Set the server address in your profile.')],
  auth_required:[txt('Войдите в Planet Craft','Sign in to Planet Craft'),p.t('pcAuthNeedHint')],
  connecting:[txt('Подключение к серверу друзей…','Connecting to Friends…'),''],
  error:[txt('Нет соединения с сервером друзей','Friends server is unavailable'),txt('Лаунчер попробует подключиться снова.','The launcher will try to reconnect.')]
}[p.status]))
function presence(f){
  if(!connected.value)return txt('Статус недоступен','Status unavailable')
  if(f.online&&f.playing)return p.t('friendPlaying',{name:f.playing})
  return f.online?p.t('friendOnline'):f.lastSeen?p.t('friendLastSeen',{rel:p.relative(f.lastSeen)}):p.t('friendOffline')
}
function bind(name,el){if(el)rows.set(name,el);else rows.delete(name)}
function move(step,origin){
  const entries=visible.value;if(!entries.length)return
  const i=entries.findIndex(f=>f.name===origin),at=i<0?(step>0?0:entries.length-1):Math.max(0,Math.min(entries.length-1,i+step)),el=rows.get(entries[at].name)
  if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'nearest'})}
}
function toggleAdd(){
 if(!p.requestsEnabled)return;
  if(!connected.value)return
  adding.value=!adding.value;menuRow.value=''
  if(adding.value){if(!p.draft && query.value.trim())emit('update:draft',query.value.trim());nextTick(()=>addField.value?.focus())}
  else nextTick(()=>addButton.value?.focus())
}
function closeAdd(){adding.value=false;nextTick(()=>addButton.value?.focus())}
const actionAnchor=ref(null)
function toggleContext(name,trigger){actionAnchor.value=trigger || rows.get(name)?.parentElement?.querySelector('.friends-menu-button') || rows.get(name);menuRow.value=menuRow.value===name?'':name}
function menuAction(a){const f=chosenFriend.value;if(!f)return;const id=f.name;menuRow.value='';if(a.key==='profile')contextProfile(id);else if(a.key==='copy'){emit('copy',id);nextTick(()=>rows.get(id)?.focus({preventScroll:true}))}}
function back(){if(menuRow.value){const n=menuRow.value;menuRow.value='';nextTick(()=>rows.get(n)?.focus());return}if(adding.value){closeAdd();return}if(query.value){query.value='';field.value?.focus();return}emit('back')}
function contextProfile(name){menuRow.value='';lastProfile.value=name;emit('profile',name)}
function key(e){
  if(ignoreCommandKey(e))return
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!e.repeat)back();return}
  const row=e.target.closest?.('[data-friend-row]'),isSearch=e.target===field.value
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&(row||isSearch)){
    e.preventDefault();move(e.key==='ArrowDown'?1:-1,row?.dataset.friendRow);return
  }
  if(isSearch&&e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){e.preventDefault();if(!e.repeat&&visible.value.length===1)contextProfile(visible.value[0].name);else move(1);return}
  if(row&&(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')||matchesHotkey(e,bindings.value,'workspaceActions'))){e.preventDefault();if(!e.repeat)toggleContext(row.dataset.friendRow)}
}
function clickOutside(e){if(menuRow.value&&!e.target.closest?.('.friends-context,.friends-menu-button'))menuRow.value=''}
watch(()=>p.status,s=>{if(s!=='online'){adding.value=false;menuRow.value=''}})
watch(()=>p.draft,(v,old)=>{if(adding.value&&old.trim()&&!v)closeAdd()})
watch(query,()=>{menuRow.value=''})
watch(chosenFriend,(friend,old)=>{if(menuRow.value && !friend && old){menuRow.value='';nextTick(()=>field.value?.focus({preventScroll:true}))}})
watch(()=>p.profileOpen,async(open,previous)=>{
  await nextTick()
  if(open)document.querySelector('[data-friend-close]')?.focus({preventScroll:true})
  else if(previous)(rows.get(lastProfile.value)||field.value)?.focus({preventScroll:true})
},{flush:'post'})
function refreshRows(){reconcileMotionRows(listEl.value)}
watch(()=>JSON.stringify([requests.value,inbox.value.map(i=>i.id),groups.value.map(g=>[g.name,g.rows.map(f=>f.name)])]),refreshRows,{flush:'post'});
onMounted(()=>{refreshRows();document.addEventListener('pointerdown',clickOutside)});
onBeforeUnmount(()=>{document.removeEventListener('pointerdown',clickOutside);disposeMotionContainer(listEl.value)});
onMounted(()=>{if(!document.querySelector('.modal-back,[aria-modal=true]'))field.value?.focus({preventScroll:true})})
</script>
<template>
  <section ref="root" class="friends-stage" :data-friends-status="status" :inert="profileOpen" :aria-label="t('friendsTitle')" @keydown="key">
    <header class="friends-head" data-tauri-drag-region>
      <button type="button" class="friends-icon friends-back" :aria-label="txt('Назад','Back')" :title="txt('Назад','Back')" @click="emit('back')"><ArrowLeft :size="17"/></button>
      <div class="friends-field">
        <span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>
        <input ref="field" v-model="query" type="search" class="friends-search" autocomplete="off" spellcheck="false" :aria-label="txt('Поиск друзей','Search friends')" :placeholder="txt('Найти друга…','Search friends…')">
      </div>
      <button v-if="connected" ref="addButton" type="button" class="friends-button friends-add" :disabled="!requestsEnabled" :title="!requestsEnabled?t('remoteFeatureUnavailable'):''" :aria-label="txt('Добавить друга','Add friend')" :aria-expanded="adding" @click="toggleAdd"><UserPlus :size="15"/><span>{{ txt('Добавить друга','Add friend') }}</span></button>
    </header>
    <form v-if="adding && connected && requestsEnabled" class="friends-add-form" @submit.prevent="draft.trim()&&emit('add')">
      <label for="friends-add-handle">{{ txt('Логин Planet Craft','Planet Craft login') }}</label>
      <input ref="addField" id="friends-add-handle" :value="draft" :placeholder="t('friendAddPh')" autocomplete="off" spellcheck="false" @input="emit('update:draft',$event.target.value)">
      <button class="friends-button" type="submit" :disabled="!login(draft)">{{ txt('Отправить заявку','Send request') }}</button>
      <button class="friends-icon" type="button" :aria-label="t('cancel')" @click="closeAdd"><X :size="15"/></button>
    </form>
    <div ref="listEl" class="friends-list">
      <div v-if="sentRequest&&connected" role="status" class="friends-notice">{{txt('Запрос отправлен','Request sent')}} · @{{sentRequest}}</div>
      <div v-if="info && (!empty || (status!=='auth_required' && status!=='off'))" class="friends-notice" role="status">
        <span>{{ info[0] }}</span><span v-if="info[1]">{{ info[1] }}</span>
      </div>
      <div v-if="!requestsEnabled||!sharesEnabled" class="friends-notice" role="status"><span>{{t('remoteFeatureUnavailable')}}</span><button type="button" class="friends-button" @click="emit('refreshFeatures')">{{t('remoteFeatureRefresh')}}</button></div>
      <section v-if="requests.length" class="friends-section">
        <h2>{{ txt('Заявки в друзья','Friend requests') }}</h2>
        <div v-for="r in requests" :key="r" :data-motion-key="'request:'+r" class="friends-item friends-incoming">
          <UserPlus class="friends-small-mark" :size="17"/><div class="friends-name"><strong>{{ displayName(r) }}</strong><small>{{ r }}</small></div>
          <button type="button" class="friends-button" :disabled="!requestsEnabled" :title="!requestsEnabled?t('remoteFeatureUnavailable'):''" :aria-label="txt('Принять заявку от ','Accept request from ')+r" @click="emit('request','accept',r)"><Check :size="14"/>{{ txt('Принять','Accept') }}</button>
          <button type="button" class="friends-icon" :aria-label="txt('Отклонить заявку от ','Decline request from ')+r" @click="emit('request','decline',r)"><X :size="14"/></button>
        </div>
      </section>
      <section v-if="inbox.length" class="friends-section">
        <h2>{{ txt('Входящие сборки','Shared with you') }}</h2>
        <div v-for="i in inbox" :key="i.id" :data-motion-key="'inbox:'+i.id" class="friends-item friends-incoming">
          <Inbox class="friends-small-mark" :size="17"/><div class="friends-name"><strong>{{ i.instName || displayName(i.from) }}</strong><small>{{ displayName(i.from) }}<template v-if="i.loader || i.mcVersion"> · {{ i.loader ? loaderName(i.loader) : '' }} {{ i.mcVersion }}</template></small></div>
          <button type="button" class="friends-button" :disabled="shareBusy" @click="emit('import',i)"><Download :size="14"/>{{ t('shareImportBtn') }}</button>
          <button type="button" class="friends-icon" :aria-label="txt('Убрать приглашение','Dismiss invitation')" @click="emit('dismissShare',i.id)"><X :size="14"/></button>
        </div>
      </section>
      <section v-for="group in groups" :key="group.name" class="friends-section">
        <h2>{{ group.name }} <span>{{ group.rows.length }}</span></h2>
        <div v-for="f in group.rows" :key="f.name" :data-motion-key="'friend:'+f.name" class="friends-row-wrap" :class="{'has-menu':menuRow===f.name}">
          <button :ref="el=>bind(f.name,el)" :data-friend-row="f.name" type="button" class="friends-item friends-row" @click="contextProfile(f.name)" @contextmenu.prevent="toggleContext(f.name)">
            <span class="friends-face" aria-hidden="true">
              <span v-if="elySkin(f)" class="skin-head-ely" :style="{backgroundImage:'url('+JSON.stringify(elySkin(f))+')'}"></span>
              <img v-else-if="f.avatar" :src="avatar(f.name,f.avatar)" alt="" loading="lazy" decoding="async">
              <span v-else>{{ (displayName(f)||'?').slice(0,1).toLocaleUpperCase() }}</span>
            </span>
            <span class="friends-name"><strong>{{ displayName(f) }}</strong><small v-if="fold(f.name)!==fold(displayName(f))">{{ f.name }}</small></span>
            <span class="friends-presence" :class="{online:connected&&f.online}"><i aria-hidden="true"></i>{{ presence(f) }}</span>
            <ChevronRight class="friends-chevron" :size="14" aria-hidden="true"/>
          </button>
          <button type="button" class="friends-icon friends-menu-button" :class="{active:menuRow===f.name}" :aria-label="txt('Действия: ','Actions: ')+displayName(f)" :aria-expanded="menuRow===f.name" aria-haspopup="dialog" @click="toggleContext(f.name,$event.currentTarget)"><Ellipsis :size="16" /></button>
        </div>
      </section>
      <div v-if="empty" class="friends-empty">
        <Users :size="24" aria-hidden="true"/>
        <h2>{{ (status==='auth_required'||status==='off') ? info[0] : query.trim() ? txt('Совпадений нет','No matches') : connected ? txt('Пока нет друзей','No friends yet') : txt('Нет связи с сервисом','Service unavailable') }}</h2>
        <p v-if="status==='auth_required'||status==='off'">{{ info[1] }}</p>
        <p v-else-if="connected&&!query.trim()">{{ txt('Добавьте друга по логину Planet Craft.','Add a friend by their Planet Craft login.') }}</p>
        <button v-if="status==='auth_required'||status==='off'" type="button" class="friends-button" @click="emit('settings')">{{ status==='auth_required'?t('pcAuthOpenBtn'):t('settingsTitle') }}</button>
        <button v-else-if="query.trim()" class="friends-button" type="button" @click="query='';field?.focus()">{{ txt('Очистить поиск','Clear search') }}</button>
      </div>
    </div>
    <PopupMotionTransition stagger :anchor="actionAnchor"><CommandActions v-if="chosenFriend" data-pc-transition class="friends-context" :title="displayName(chosenFriend)" :options="friendActions" :ru="lang==='ru'" @run="menuAction" @dismiss="back"/></PopupMotionTransition>
    <footer class="friends-foot" data-tauri-drag-region>
      <div class="friends-identity" data-tauri-drag-region><span>{{ t('friendsTitle') }}</span><span class="friends-state" role="status"><i :class="{online:connected}"></i>{{ t('friendsStatus_'+status) }}<span v-if="connected && serverOnline>0" class="friends-server-count"> · {{ txt('на сервере: ','on server: ')+serverOnline }}</span></span></div>
      <div class="friends-account-actions">
        <button v-if="username" type="button" class="friends-link" :aria-label="txt('Игровой аккаунт: ','Game account: ')+username" @click="emit('account')"><Gamepad2 :size="15"/><span>{{ username }}</span></button>
        <button v-if="status!=='auth_required'&&status!=='off'" type="button" class="friends-link" :title="txt('Профиль и приватность','Profile and privacy')" :aria-label="txt('Профиль и приватность','Profile and privacy')" @click="emit('settings')"><SlidersHorizontal :size="14"/><span>{{ handle || txt('Профиль','Profile') }}</span></button>
      </div>
    </footer>
  </section>
</template>
