<script>
// Only the last application in this settings session is undoable. Do not
// persist an extra copy of the user's settings or any account/game data.
const previousApplications=new WeakMap()
</script>
<script setup>
import {computed,ref,watch,onBeforeUnmount} from 'vue'
import {Check,Copy,Download,FileUp,Plus,RotateCcw} from 'lucide-vue-next'
import SettingsGroup from './SettingsGroup.vue'
import ControlThemePreview from './ControlThemePreview.vue'
import {visualPreferences,readVisualPreferences,normalizedAppearanceProfiles,validAppearanceProfiles,profileName,MAX_APPEARANCE_PROFILES} from './preferences.js'
const p=defineProps({settings:Object,lang:String,t:Function,copyText:Function})
const t=(...a)=>p.t(...a),tx=(ru,en)=>p.lang==='ru'?ru:en
const list=computed(()=>normalizedAppearanceProfiles(p.settings.appearanceProfiles)),selected=ref(''),draft=ref(''),createDraft=ref(''),notice=ref(''),json=ref(''),file=ref(null),includeWallpaper=ref(true)
const pending=ref(null),dropActive=ref(false),reading=ref(false),undoVersion=ref(0),importNotice=ref(''),preferredApplied=ref('')
let readTicket=0
onBeforeUnmount(()=>++readTicket)
const chosen=computed(()=>list.value.find(x=>x.id===selected.value)),current=computed(()=>JSON.stringify(visualPreferences(p.settings)))
const same=item=>current.value===JSON.stringify(item.values)&&(!Object.hasOwn(item,'wallpaper')||p.settings.customBg===item.wallpaper)
const activeId=computed(()=>{undoVersion.value;const last=preferredApplied.value||previousApplications.get(p.settings)?.profileId;return list.value.find(x=>x.id===last&&same(x))?.id||list.value.find(same)?.id||''})
const canUndo=computed(()=>{undoVersion.value;return !!previousApplications.get(p.settings)})
const themes={system:'themeSystem',light:'themeLight',dark:'themeDark',oled:'themeOled','liquid-glass':'themeLiquidGlass',seasonal:'themeSeasonal'}
const themeLabel=x=>t(themes[x.values.theme]||'themeDark')
const duplicate=(n,id)=>list.value.some(x=>x.id!==id&&x.name.toLocaleLowerCase()===n.toLocaleLowerCase())
const clean=n=>profileName(n)
const acceptable=n=>!!n&&!/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(n)
function put(profiles){
 if(!validAppearanceProfiles(profiles)){notice.value=t('appearanceProfileImageLimit');return false}
 p.settings.appearanceProfiles=profiles;return true
}
function currentImage(){return includeWallpaper.value?String(p.settings.customBg||''):undefined}
function withImage(profile,image){return image==null?profile:{...profile,wallpaper:image}}
function select(id){selected.value=id;draft.value=list.value.find(x=>x.id===id)?.name||'';notice.value=''}
watch(list,()=>{if(selected.value&&!chosen.value)select('');if(!selected.value&&list.value.length)select(activeId.value||list.value[0].id)},{immediate:true})
function create(values=visualPreferences(p.settings),name=clean(createDraft.value),image=currentImage()){
 if(!acceptable(name)||duplicate(name)){notice.value=t('appearanceProfileNameError');return null}
 if(list.value.length>=MAX_APPEARANCE_PROFILES){notice.value=t('appearanceProfileLimit');return null}
 const id=globalThis.crypto?.randomUUID?.()||'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,8)
 const item=withImage({id,name,values},image)
 if(!put([...list.value,item]))return null
 selected.value=id;draft.value=name;notice.value=t('appearanceApplied');return item
}
function saveCurrent(){
 if(create()){createDraft.value=''}
}
function rename(){const item=chosen.value,name=clean(draft.value);if(!item)return;if(!acceptable(name)||duplicate(name,item.id)){notice.value=t('appearanceProfileNameError');return}
 if(put(list.value.map(x=>x.id===item.id?{...x,name}:x))){draft.value=name;notice.value=t('appearanceApplied')}}
function clone(){const item=chosen.value;if(!item)return;let n=1,name=clean(item.name.slice(0,30)+' '+t('appearanceProfileCopySuffix'));while(duplicate(name)){name=clean(item.name.slice(0,26)+' '+t('appearanceProfileCopySuffix')+' '+(++n))}
 create(item.values,name,item.wallpaper??null)}
function apply(item=chosen.value){
 if(!item)return
 if(same(item)){preferredApplied.value=item.id;return}
 // Store exactly the visual allowlist and the previously selected local
 // wallpaper. Applying a visual profile must never replace launcher data.
 const before=JSON.parse(JSON.stringify(visualPreferences(p.settings)))
 previousApplications.set(p.settings,{values:before,wallpaper:String(p.settings.customBg||''),profileId:item.id})
 Object.assign(p.settings,item.values)
 if(Object.hasOwn(item,'wallpaper'))p.settings.customBg=item.wallpaper
 preferredApplied.value=item.id;
 ++undoVersion.value;notice.value=tx('Профиль применён.','Profile applied.')
}
function undo(){
 const last=previousApplications.get(p.settings);if(!last)return
 Object.assign(p.settings,last.values);p.settings.customBg=last.wallpaper
 previousApplications.delete(p.settings);preferredApplied.value='';++undoVersion.value
 notice.value=tx('Предыдущее оформление восстановлено.','Previous appearance restored.')
}
function remove(){
 const item=chosen.value;if(!item)return
 if(put(list.value.filter(x=>x.id!==item.id))){select('');notice.value=t('appearanceProfileDeleted')}
}
function update(){const item=chosen.value;if(!item)return;if(put(list.value.map(x=>x.id===item.id?withImage({id:x.id,name:x.name,values:visualPreferences(p.settings)},currentImage()):x)))notice.value=t('appearanceApplied')}
function previewText(text=json.value){
 pending.value=null
 try{
  if(typeof text!=='string'||text.length>16384)throw Error()
  const payload=JSON.parse(text),wrapped=payload&&typeof payload==='object'&&Object.hasOwn(payload,'values')
  if(wrapped&&Object.keys(payload).some(k=>!['name','values'].includes(k)))throw Error()
  const values=readVisualPreferences(wrapped?JSON.stringify(payload.values):text)
  const name=clean(wrapped?payload.name:createDraft.value)||t('appearanceProfileImported')
  // Validation does not mutate live settings. Even a valid file awaits
  // explicit save / apply; the imported payload is never executed.
  pending.value={name,values};importNotice.value=''
 }catch{importNotice.value=t('appearanceInvalid')}
}
function cancelPreview(){++readTicket;reading.value=false;pending.value=null;dropActive.value=false;importNotice.value=''}
async function readFile(f){
 if(!f)return
 const ticket=++readTicket;pending.value=null;importNotice.value='';reading.value=true
 try{
  if(!/\.json$/i.test(f.name)||f.size>16384)throw Error()
  const text=await f.text();if(ticket!==readTicket)return
  previewText(text)
 }catch{if(ticket===readTicket)importNotice.value=t('appearanceInvalid')}
 finally{if(ticket===readTicket)reading.value=false}
}
function importFile(e){const input=e.target,f=input.files?.[0];input.value='';void readFile(f)}
function drop(e){dropActive.value=false;void readFile(e.dataTransfer?.files?.[0])}
function savePreview(andApply=false){
 const v=pending.value;if(!v)return
 const item=create(v.values,clean(v.name),null)
 if(!item){importNotice.value=notice.value;notice.value='';return}
 pending.value=null;json.value=''
 if(andApply)apply(item)
 importNotice.value=notice.value;notice.value=''
}
const selectedExport=()=>chosen.value&&JSON.stringify({name:chosen.value.name,values:chosen.value.values},null,2)
function copySelected(){const text=selectedExport();if(text)p.copyText?.(text,t('appearanceCopied'))}
function exportSelected(){
 const text=selectedExport();if(!text)return
 const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}))
 const a=document.createElement('a');a.href=url;a.download=(chosen.value.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/\.+$/,'')||'planet-craft')+'.json'
 a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
</script>
<template>
 <SettingsGroup :label="t('appearanceProfiles')" show-label data-setting-key="appearanceProfiles">
  <p class="cc-help pc-profile-help">{{t('appearanceProfilesHelp')}}</p>
  <div v-if="list.length" class="pc-profile-list" :aria-label="t('appearanceProfiles')">
   <div v-for="item in list" :key="item.id" class="pc-profile-card" :class="{selected:item.id===selected}">
    <button class="pc-profile-choice" type="button" :aria-pressed="item.id===selected" :title="item.name" @click="select(item.id)">
     <ControlThemePreview :variant="item.values.theme" :accent="item.values.accentColor"/>
     <span class="pc-profile-copy"><strong>{{item.name}}</strong><span>{{themeLabel(item)}} · <i class="pc-profile-accent" :style="{background:item.values.accentColor}"></i>{{item.values.accentColor}}</span></span>
    </button>
    <div v-if="activeId===item.id" class="pc-profile-active"><Check :size="14" aria-hidden="true"/>{{tx('Активен','Active')}}</div>
    <button v-else type="button" class="btn sm" @click="select(item.id);apply(item)">{{t('appearanceProfileApply')}}</button>
   </div>
  </div>
  <p v-else class="cc-help pc-profile-help">{{tx('Сохранённых профилей пока нет. Создайте первый из текущего оформления.','No saved profiles yet. Save your current appearance as a first profile.')}}</p>
  <div v-if="chosen" class="pc-profile-edit">
   <div class="cc-form-row"><label for="pc-appearance-profile-name">{{t('appearanceProfileName')}}</label><input id="pc-appearance-profile-name" v-model="draft" class="input pc-appearance-name" type="text" maxlength="40"/></div>
   <div class="pc-profile-actions"><button type="button" class="btn sm" :disabled="!draft.trim()||draft===chosen.name" @click="rename">{{t('appearanceProfileRename')}}</button><button type="button" class="btn sm" @click="update">{{t('appearanceProfileUpdate')}}</button><button type="button" class="btn sm" :disabled="list.length>=MAX_APPEARANCE_PROFILES" @click="clone">{{t('appearanceProfileCopy')}}</button><button type="button" class="btn sm red-soft" @click="remove">{{t('appearanceProfileDelete')}}</button></div>
  </div>
  <div class="pc-profile-create">
   <div class="cc-form-row"><label for="pc-profile-create-name">{{tx('Новый профиль','New profile')}}</label><input id="pc-profile-create-name" v-model="createDraft" class="input pc-appearance-name" maxlength="40" type="text" :placeholder="t('appearanceProfileName')" @keydown.enter.prevent="saveCurrent"/></div>
   <label class="pc-profile-wallpaper"><input type="checkbox" v-model="includeWallpaper"/> {{t('appearanceProfileKeepImage')}}</label>
   <div class="pc-profile-actions">
    <button type="button" class="btn sm brand" :disabled="!createDraft.trim()||list.length>=MAX_APPEARANCE_PROFILES" @click="saveCurrent"><Plus :size="14" aria-hidden="true"/>{{t('appearanceProfileCreate')}}</button>
    <button v-if="canUndo" type="button" class="btn sm" @click="undo"><RotateCcw :size="14" aria-hidden="true"/>{{tx('Отменить применение','Undo application')}}</button>
   </div>
  </div>
  <p v-if="notice" role="status" class="cc-help pc-profile-help">{{notice}}</p>
 </SettingsGroup>
 <SettingsGroup :label="tx('Импорт и экспорт','Import and export')" show-label data-setting-key="appearanceProfileImport">
  <input ref="file" type="file" accept=".json,application/json" hidden @change="importFile"/>
  <div class="pc-profile-drop" :class="{'drag-active':dropActive}" @dragover.prevent.stop="dropActive=true" @dragleave.prevent.stop="dropActive=false" @drop.prevent.stop="drop">
   <FileUp :size="22" aria-hidden="true"/><div><strong>{{tx('Перетащите файл профиля','Drop a profile file')}}</strong><p>{{tx('JSON, до 16 КБ. Настройки не изменятся без подтверждения.','JSON, up to 16 KB. Nothing changes until confirmed.')}}</p></div>
   <button type="button" class="btn sm" @click="file.click()">{{t('appearanceProfileFile')}}</button>
  </div>
  <p v-if="reading" class="cc-help" role="status">{{tx('Проверка файла…','Checking file…')}}</p>
  <div v-if="pending" class="pc-profile-pending" role="group" :aria-label="tx('Предпросмотр импорта','Import preview')">
   <ControlThemePreview :variant="pending.values.theme" :accent="pending.values.accentColor"/>
   <div class="pc-profile-copy"><strong>{{tx('Предпросмотр импорта','Import preview')}}</strong><span>{{themeLabel(pending)}} · {{pending.values.accentColor}} · {{pending.values.uiScale}}%</span></div>
   <div class="cc-form-row pc-preview-name"><label for="pc-profile-pending-name">{{t('appearanceProfileName')}}</label><input id="pc-profile-pending-name" v-model="pending.name" class="input pc-appearance-name" maxlength="40"/></div>
   <div class="pc-profile-actions pc-preview-actions">
    <button class="btn sm" type="button" @click="cancelPreview">{{tx('Отмена','Cancel')}}</button>
    <button class="btn sm" type="button" :disabled="!pending.name.trim()||list.length>=MAX_APPEARANCE_PROFILES" @click="savePreview(false)">{{tx('Только сохранить','Save only')}}</button>
    <button class="btn sm brand" type="button" :disabled="!pending.name.trim()||list.length>=MAX_APPEARANCE_PROFILES" @click="savePreview(true)">{{tx('Сохранить и применить','Save and apply')}}</button>
   </div>
  </div>
  <div class="pc-profile-actions">
   <button type="button" class="btn sm" :disabled="!chosen" @click="exportSelected"><Download :size="14" aria-hidden="true"/>{{tx('Экспорт в файл','Export to file')}}</button>
   <button type="button" class="btn sm" :disabled="!chosen" @click="copySelected"><Copy :size="14" aria-hidden="true"/>{{t('appearanceProfileExport')}}</button>
  </div>
  <details class="pc-profile-advanced"><summary>{{tx('Дополнительно — JSON','Advanced — JSON')}}</summary>
   <div class="pc-profile-import"><label for="pc-profile-json">{{t('appearanceProfileImport')}}</label><textarea id="pc-profile-json" v-model="json" class="input" rows="3" maxlength="16384" spellcheck="false" :placeholder="t('pasteAppearance')"/><button type="button" class="btn sm" :disabled="!json.trim()" @click="previewText()">{{tx('Предпросмотр','Preview')}}</button></div>
  </details>
  <p v-if="importNotice" role="status" class="cc-help pc-profile-help">{{importNotice}}</p>
 </SettingsGroup>
</template>
<style scoped>
.pc-profile-actions{display:flex;align-items:center;gap:.45rem;flex-wrap:wrap;padding:.55rem 0;min-width:0}
.pc-profile-help{padding:.52rem 0;overflow-wrap:anywhere}
.pc-profile-list{display:grid;gap:.35rem}
.pc-profile-card{display:flex;min-width:0;gap:.65rem;align-items:center;padding:.5rem;border-radius:var(--pc-radius-control,.5rem);border:1px solid transparent}
.pc-profile-card.selected{background:var(--pc-fill-selected);border-color:var(--pc-stroke-subtle)}
.pc-profile-choice{display:flex;align-items:center;gap:.6rem;flex:1;min-width:0;padding:0;border:0;background:transparent;color:inherit;text-align:start}
.pc-profile-choice :deep(.cc-theme-thumb),.pc-profile-pending :deep(.cc-theme-thumb){flex:none;width:clamp(3.2rem,14cqw,5rem)}
.pc-profile-copy{display:grid;gap:.2rem;min-width:0;flex:1;overflow:hidden}
.pc-profile-copy strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:550}
.pc-profile-copy>span{display:flex;align-items:center;gap:.25rem;color:var(--pc-ink-muted);font:var(--pc-type-meta);overflow-wrap:anywhere}
.pc-profile-accent{display:inline-block;width:.65em;height:.65em;flex:none;border-radius:50%;border:1px solid var(--pc-stroke-subtle)}
.pc-profile-active{display:flex;align-items:center;gap:.2rem;font:var(--pc-type-meta);color:var(--pc-ink);white-space:nowrap}.pc-profile-active svg{color:var(--pc-accent)}
.pc-profile-edit,.pc-profile-create{border-top:1px solid var(--pc-stroke-subtle);padding-top:.45rem;margin-top:.35rem}
.pc-profile-wallpaper{display:flex;align-items:center;gap:.3rem;color:var(--pc-ink-muted);font:var(--pc-type-meta)}
.pc-profile-drop{display:flex;align-items:center;gap:.65rem;flex-wrap:wrap;border:1px dashed var(--pc-stroke-edge);padding:.8rem;border-radius:var(--pc-radius-popover);min-width:0;margin:.35rem 0}
.pc-profile-drop>svg{flex:none;color:var(--pc-ink-muted)}.pc-profile-drop>div{flex:1;min-width:5rem}.pc-profile-drop p{margin:.2rem 0;color:var(--pc-ink-muted);font:var(--pc-type-meta)}
.pc-profile-drop.drag-active{border-color:var(--pc-accent);background:var(--pc-fill-selected)}
.pc-profile-pending{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:.55rem;background:var(--pc-fill-control);padding:.65rem;border-radius:var(--pc-radius-control)}
.pc-preview-name,.pc-preview-actions{grid-column:1/-1}
.pc-profile-advanced summary{cursor:pointer;color:var(--pc-ink-muted);font:var(--pc-type-meta);padding:.6rem 0}
.pc-profile-import{display:grid;gap:.45rem;padding:.65rem 0;min-width:0}
.pc-profile-import textarea{width:100%;resize:vertical;min-height:4rem}
.pc-profile-import button{justify-self:end}
.pc-appearance-name{width:min(12rem,100%);min-width:0}
@media(max-width:520px){.pc-profile-card{padding:.35rem;gap:.35rem}.pc-profile-copy>span{flex-wrap:wrap}.pc-profile-drop{padding:.55rem}}
@media(forced-colors:active){.pc-profile-card.selected,.pc-profile-drop{border-color:CanvasText}.pc-profile-drop.drag-active{border-color:Highlight}}
</style>
