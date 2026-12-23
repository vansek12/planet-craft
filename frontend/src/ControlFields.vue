<script>
import {defineComponent,ref,toRefs,computed,watch,onBeforeUnmount} from 'vue'
import {Archive, ArrowUpCircle, Check, Copy, FileText, FolderInput, FolderOpen, Image as ImageIcon, RefreshCw, RotateCcw, Search, Trash2, User} from 'lucide-vue-next'
import {slideSelection,disposeMotionContainer} from './interactionMotion.js'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import ControlThemePreview from './ControlThemePreview.vue'
import ControlColorPicker from './ControlColorPicker.vue'
import ControlAccentHex from './ControlAccentHex.vue'
import {colorInk} from './controlColor.js'
import {commitNumericPreference,plainControlKey} from './controlFieldUtils.js'
import ControlSelect from './ControlSelect.vue'
import SettingsGroup from './SettingsGroup.vue'
import AnimatedCount from './AnimatedCount.vue'
import {formatStorageCount,formatRamStat} from './animatedCount.js'
export default defineComponent({
 name:'ControlFields',props:{ctx:{type:Object,required:true}},
 components:{AnimatedCount,ControlSwitchThumb,ControlThemePreview,ControlColorPicker,ControlAccentHex,ControlSelect,SettingsGroup,Archive,ArrowUpCircle,Check,Copy,FileText,FolderInput,FolderOpen,ImageIcon,RefreshCw,RotateCcw,Search,Trash2,User},
 setup(props){
   const avatarInput=ref(null),authSegments=ref(null),accentResetRevision=ref(0)
   const accentName=col=>{const code=col.toLowerCase(),ru=props.ctx.lang==='ru';if(code===props.ctx.defaults.accentColor.toLowerCase())return (ru?'Акцент по умолчанию':'Default accent')+' · '+col
     const names={'#1bd96a':['Зелёный','Green'],'#4f9cff':['Синий','Blue'],'#c78aff':['Фиолетовый','Purple'],'#ffa347':['Оранжевый','Orange'],'#ff496e':['Розовый','Pink'],'#22d3ee':['Бирюзовый','Cyan']}
     return (names[code]?.[ru?0:1]|| (ru?'Акцент':'Accent'))+' · '+col}
   const resetAccent=()=>{props.ctx.settings.accentColor=props.ctx.defaults.accentColor;++accentResetRevision.value}
   const avatarWorking=computed(()=>!!props.ctx.avatarBusy)
   const glassAvailable=computed(()=>props.ctx.transparencyAllowed!==false&&!props.ctx.settings.glassReduceTransparency)
   const effectiveTheme=computed(()=>props.ctx.resolvedTheme||props.ctx.settings.theme)
   const storageAvailable=computed(()=>!!props.ctx.storageStats?.base_dir)
   const storageUnavailable=computed(()=>props.ctx.lang==='ru'?'Сведения о диске недоступны.':'Storage information is unavailable.')
   const commitNumber=(event,key,normalize)=>commitNumericPreference(event.currentTarget,props.ctx.settings,key,normalize)
   const authKey=event=>{if(!plainControlKey(event)||event.key!=='Enter')return;event.preventDefault();event.stopPropagation();if(!event.repeat&&!props.ctx.pcAuthForm.loading)props.ctx.submitPcAuth()}
   watch([authSegments,()=>props.ctx.pcAuthForm?.mode],([group,mode],[prior])=>{
     if(prior&&prior!==group)disposeMotionContainer(prior)
     const target=group?.querySelector('[aria-pressed="true"]');if(target)slideSelection(group,target,mode)
   },{flush:'post'})
   onBeforeUnmount(()=>disposeMotionContainer(authSegments.value))
   return {...toRefs(props.ctx),formatStorageCount,formatRamStat,colorInk,avatarInput,authSegments,accentResetRevision,accentName,resetAccent,storageAvailable,storageUnavailable,commitNumber,authKey,avatarWorking,glassAvailable,effectiveTheme,
    pickCustomAvatar:()=>avatarInput.value?.click(),resetAvatar:()=>{if(typeof props.ctx.resetCustomAvatar==='function')props.ctx.resetCustomAvatar();else props.ctx.settings.customAvatar='';}}
 }
})
</script>
<template>
  <input v-if="settingsTab==='profile'" ref="avatarInput" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif" hidden @change="onCustomAvatarSelected" />
<!-- APPEARANCE -->
<template v-if="settingsTab === 'appearance'">
  <SettingsGroup :label="t('themeTitle')">
    <div class="settings-toggle-row cc-form-row cc-topline">
      <div class="cc-caption-stack"><span id="cc-theme-title" class="cc-caption bold">{{ t('themeTitle') }}</span><p v-if="settings.theme==='system' && ['light','dark'].includes(effectiveTheme)" class="cc-help">{{lang==='ru'?'Сейчас:':'Current:'}} {{t(effectiveTheme==='light'?'themeLight':'themeDark')}}</p></div>
      <div class="cc-field" role="radiogroup" aria-labelledby="cc-theme-title" data-setting-key="themeTitle">
        <div id="cc-theme" class="cc-theme-options">
          <label v-for="th in [
            ['system','themeSystem'],['light','themeLight'],['dark','themeDark']
          ]" :key="th[0]" class="cc-choice cc-theme-choice" :data-choice="th[0]">
            <input type="radio" name="cc-theme" :checked="settings.theme===th[0]" @change="settings.theme=th[0]" />
            <ControlThemePreview :variant="th[0]" :accent="settings.accentColor"/>
            <span class="cc-choice-name">{{ t(th[1]) }}</span>
          </label>
        </div>
        <details class="cc-additional" :open="['oled','liquid-glass','seasonal'].includes(settings.theme)">
          <summary>{{ lang==='ru'?'Другие темы':'More themes' }}</summary>
          <div class="cc-theme-options">
            <label v-for="th in [
              ['oled','themeOled'],['liquid-glass','themeLiquidGlass'],['seasonal','themeSeasonal']
            ]" :key="th[0]" class="cc-choice cc-theme-choice" :data-choice="th[0]">
              <input type="radio" name="cc-theme" :checked="settings.theme===th[0]" @change="settings.theme=th[0]" />
              <ControlThemePreview :variant="th[0]" :accent="settings.accentColor"/>
              <span class="cc-choice-name">{{t(th[1])}}</span>
            </label>
          </div>
        </details>
      </div>
    </div>
  </SettingsGroup>
  <SettingsGroup class="cc-personalize" :label="lang==='ru'?'Цвет и материалы':'Color and materials'" show-label>
  <div class="settings-block cc-option">
    <div class="settings-sec-title">{{ t('accentColorLabel') }}</div>
    <div class="accent-dots" style="margin-top:0.5rem">
      <button v-for="col in Array.from(new Set([defaults.accentColor,...ACCENT_PRESETS]))" :key="col" class="accent-dot" :aria-label="accentName(col)" :title="accentName(col)" :aria-pressed="settings.accentColor?.toLowerCase() === col.toLowerCase()"
              :class="{ active: (settings.accentColor || defaults.accentColor).toLowerCase() === col.toLowerCase() }"
              :style="{ background: col, color:colorInk(col) }" @click="settings.accentColor = col">
        <Check v-if="(settings.accentColor || defaults.accentColor).toLowerCase() === col.toLowerCase()" :size="14" />
      </button>
      <ControlColorPicker v-model="settings.accentColor" :lang="lang" :label="t('accentColorLabel')"
        :active="![defaults.accentColor,...ACCENT_PRESETS].some(col=>col.toLowerCase()===settings.accentColor?.toLowerCase())"/>
      <ControlAccentHex v-model="settings.accentColor" :lang="lang" :reset-revision="accentResetRevision"/>
      <button class="btn quiet icon sm" :title="t('accentReset')" :aria-label="t('accentReset')" @click="resetAccent"><RotateCcw :size="15" /></button>
    </div>
  </div>

  <section v-if="settings.theme === 'liquid-glass'" class="settings-block cc-material">

    <label for="glass-matte" class="bold contrast small">{{ t('glassMatte') }} · {{ glassMatte }}%</label>
    <input id="glass-matte" data-setting-key="glassMatte" class="glass-matte-range" type="range" min="0" max="100"
           :value="glassMatte" :disabled="!glassAvailable" @input="settings.glassMatte = Number($event.target.value)" />
    <p v-if="!glassAvailable" class="secondary xs" role="status">{{lang==='ru'?'Матовость применяется при включённой прозрачности.':'Frosting applies when transparency is allowed.'}}</p>
    <div v-else class="row space-between secondary xs">
      <span>{{ t('glassClear') }}</span><span>{{ t('glassFrosted') }}</span>
    </div>
  </section>
    <div class="settings-toggle-row">
      <div class="grow">
        <div class="bold contrast small" id="glass-transparency-label">{{ t('glassReduceTransparency') }}</div>
        <div class="secondary xs">{{ t('glassReduceDesc') }}</div>
        <p v-if="!glassAvailable&&!settings.glassReduceTransparency" class="cc-help" role="status">{{lang==='ru'?'Прозрачность ограничена системой.':'Transparency is limited by the system.'}}</p>
      </div>
      <button class="toggle" role="switch" aria-labelledby="glass-transparency-label" :aria-checked="!!settings.glassReduceTransparency"
              :class="{ on: settings.glassReduceTransparency }" @click="settings.glassReduceTransparency = !settings.glassReduceTransparency"><ControlSwitchThumb :active="!!(!!settings.glassReduceTransparency)"/></button>
    </div>
  </SettingsGroup>
  <SettingsGroup :label="lang==='ru'?'Интерфейс':'Interface'" show-label>
    <div class="settings-toggle-row cc-form-row">
      <div class="cc-caption-stack"><label class="cc-caption bold" for="cc-scale">{{ t('uiScaleTitle') }}</label><p v-if="Number(settings.uiScale)!==appliedScale" class="cc-help">{{ t('uiScaleDesc', { amount: appliedScale }) }}</p></div>
      <div class="cc-field"><ControlSelect id="cc-scale" v-model="settings.uiScale" :label="t('uiScaleTitle')" :options="scales.map(scale=>({value:scale,label:scale+'%'}))"/></div>
    </div>
    <div class="settings-toggle-row cc-form-row">
      <div class="cc-caption-stack"><label class="cc-caption bold" for="cc-motion">{{ t('motionTitle') }}</label><p class="cc-help">{{ t('motionHelp') }}</p></div>
      <div class="cc-field">
        <ControlSelect id="cc-motion" v-model="settings.motion" :label="t('motionTitle')" :options="motions.map(mode=>({value:mode,label:t('motion_'+mode)}))" />
        
      </div>
    </div>
  </SettingsGroup>
  <div class="settings-sep"></div>
  <details class="settings-block appearance-tools">
    <summary class="settings-sec-title" data-setting-key="appearanceTransfer">{{ t('appearanceTransfer') }}</summary>
    <p class="secondary small">{{ t('appearanceHelp') }}</p>
    <div class="row gap-2" style="flex-wrap:wrap">
      <button class="btn sm" @click="copyText(JSON.stringify(visualPreferences(settings)), t('appearanceCopied'))"><Copy :size="14" /> {{ t('copyBtn') }}</button>
      <button class="btn sm" @click="applyAppearance(true)">{{ t('appearanceReset') }}</button>
    </div>
    <div class="row gap-2">
      <input v-model="appearanceInput" class="input grow" maxlength="1024" :placeholder="t('pasteAppearance')" :aria-label="t('pasteAppearance')" />
      <button class="btn sm" :disabled="!appearanceInput.trim()" @click="applyAppearance()">{{ t('importBtn') }}</button>
    </div>
  </details>
</template>

<!-- BEHAVIOR -->
<template v-else-if="settingsTab === 'behavior'">
  <div class="settings-sec-title" style="margin-bottom:0.75rem">{{ t('settingsBehaviorLaunchTitle') }}</div>
  <div class="cc-band cc-switches">
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('launchOnBootTitle') }}</div>
      <div class="secondary xs">{{ t('launchOnBootDesc') }}</div>
    </div>
    <button role="switch" :disabled="!tauri || bootPending" :aria-label="t('launchOnBootTitle')" :aria-checked="!!settings.launchOnBoot" class="toggle" :class="{ on: !!settings.launchOnBoot }" @click="toggleLaunchOnBoot"><ControlSwitchThumb :active="!!(!!settings.launchOnBoot)"/></button>
  </div>
  <div class="settings-toggle-row" style="margin-top:0.9rem">
    <div class="grow">
      <div class="bold contrast small">{{ t('minimizeOnLaunchTitle') }}</div>
      <div class="secondary xs">{{ t('minimizeOnLaunchDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('minimizeOnLaunchTitle')" :aria-checked="settings.minimizeOnLaunch !== false" class="toggle" :class="{ on: settings.minimizeOnLaunch !== false }" @click="settings.minimizeOnLaunch = settings.minimizeOnLaunch === false"><ControlSwitchThumb :active="!!(settings.minimizeOnLaunch !== false)"/></button>
  </div>
  <div class="settings-toggle-row" style="margin-top:0.9rem">
    <div class="grow">
      <div class="bold contrast small">{{ t('focusOnExitTitle') }}</div>
      <div class="secondary xs">{{ t('focusOnExitDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('focusOnExitTitle')" :aria-checked="settings.focusOnExit !== false" class="toggle" :class="{ on: settings.focusOnExit !== false }" @click="settings.focusOnExit = settings.focusOnExit === false"><ControlSwitchThumb :active="!!(settings.focusOnExit !== false)"/></button>
  </div>
  <div class="settings-toggle-row" style="margin-top:0.9rem">
    <div class="grow">
      <div class="bold contrast small">{{ t('hideSidebarTitle') }}</div>
      <div class="secondary xs">{{ t('hideSidebarDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('hideSidebarTitle')" :aria-checked="!!settings.hideSidebar" class="toggle" :class="{ on: !!settings.hideSidebar }" @click="settings.hideSidebar = !settings.hideSidebar"><ControlSwitchThumb :active="!!(!!settings.hideSidebar)"/></button>
  </div>

  </div>
  <div class="settings-sep"></div>

  <div class="settings-sec-title" style="margin-bottom:0.75rem">{{ t('settingsBehaviorContentTitle') }}</div>
  <div class="cc-band cc-switches">
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('compactLibraryTitle') }}</div>
      <div class="secondary xs">{{ t('compactLibraryDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('compactLibraryTitle')" :aria-checked="!!settings.compactLibrary" class="toggle" :class="{ on: !!settings.compactLibrary }" @click="settings.compactLibrary = !settings.compactLibrary"><ControlSwitchThumb :active="!!(!!settings.compactLibrary)"/></button>
  </div>
  <div class="settings-toggle-row" style="margin-top:0.9rem">
    <div class="grow">
      <div class="bold contrast small">{{ t('showPlaytimeTitle') }}</div>
      <div class="secondary xs">{{ t('showPlaytimeDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('showPlaytimeTitle')" :aria-checked="!!settings.showPlaytime" class="toggle" :class="{ on: !!settings.showPlaytime }" @click="settings.showPlaytime = !settings.showPlaytime"><ControlSwitchThumb :active="!!(!!settings.showPlaytime)"/></button>
  </div>
  <div class="settings-toggle-row" style="margin-top:0.9rem">
    <div class="grow">
      <div class="bold contrast small">{{ t('sharedDataTitle') }}</div>
      <div class="secondary xs">{{ t('sharedDataDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('sharedDataTitle')" :aria-checked="settings.sharedData !== false" class="toggle" :class="{ on: settings.sharedData !== false }" @click="settings.sharedData = settings.sharedData === false"><ControlSwitchThumb :active="!!(settings.sharedData !== false)"/></button>
  </div>
  <div class="settings-toggle-row" style="margin-top:0.9rem">
    <div class="grow">
      <div class="bold contrast small">{{ t('discordRpcTitle') }}</div>
      <div class="secondary xs">{{ t('discordRpcDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('discordRpcTitle')" :aria-checked="settings.discordRpc !== false" class="toggle" :class="{ on: settings.discordRpc !== false }" @click="settings.discordRpc = settings.discordRpc === false"><ControlSwitchThumb :active="!!(settings.discordRpc !== false)"/></button>
  </div>
  <details v-if="settings.discordRpc" class="rpc-box small cc-rpc-tools">
    <summary>{{lang==='ru'?'Параметры статуса Discord':'Discord presence options'}}</summary>
    <div class="rpc-line">
      <strong role="status" :class="{ 'rpc-online': rpcIndicator === 'connected' }">● {{ t('rpcStatus_' + rpcIndicator) }}</strong>
      <button class="btn sm" @click="resetRpc">{{ t('rpcReset') }}</button>
    </div>
    <label>{{ t('discordClientIdPh') }}
      <input v-model.trim="settings.discordClientId" data-setting-key="discordClientIdPh" class="input" inputmode="numeric" maxlength="20" placeholder="Application ID" />
    </label>
    <div class="secondary xs">{{ t('rpcHint') }}</div>
    <div class="rpc-card">
      <div class="rpc-line"><label for="cc-rpc-mode">{{ t('rpcDemo') }}</label>
        <ControlSelect id="cc-rpc-mode" setting-key="rpcDemo" v-model="rpcMode" :label="t('rpcDemo')" :options="['live','library','game'].map(mode=>({value:mode,label:t('rpcMode_'+mode)}))" />
      </div>
      <template v-if="rpcPreview">
        <div class="rpc-info">
          <img src="/logo.png" width="48" height="48" alt="" />
          <div>
            <strong>{{ rpcPreview.details }}</strong>
            <div>{{ rpcPreview.state }}</div>
            <span v-if="rpcPreview.start" class="secondary">{{ rpcClock }}</span>
          </div>
        </div>
        <div v-if="rpcPreview.buttons" class="rpc-links">
          <button class="btn sm" @click="openUrl(rpcPreview.english ? 'https://vansek12.github.io/planet-craft/en/' : 'https://vansek12.github.io/planet-craft/')">{{ t('rpcSite') }}</button>
          <button class="btn sm" @click="openUrl('https://github.com/vansek12/planet-craft/releases/latest')">{{ t('rpcDownload') }}</button>
        </div>
      </template>
      <div v-else class="secondary">{{ t('rpcStatus_hidden') }}</div>
    </div>
    <div v-for="key in Object.keys(rpcDefaults)" :key="key" class="settings-toggle-row">
      <div>{{ t(key) }}<div v-if="key === 'rpcInstance'" class="secondary xs">{{ t('rpcWarning') }}</div></div>
      <button class="toggle" role="switch" :data-setting-key="key" :aria-checked="settings[key]" :aria-label="t(key)" :class="{ on: settings[key] }" @click="settings[key] = !settings[key]"><ControlSwitchThumb :active="!!(settings[key])"/></button>
    </div>
  </details>

  </div>
  <div class="settings-sep"></div>

  <div class="settings-sec-title" style="margin-bottom:0.75rem">{{ t('settingsBehaviorConfirmTitle') }}</div>
  <div class="cc-band cc-switches">
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('warnThirdPartyTitle') }}</div>
      <div class="secondary xs">{{ t('warnThirdPartyDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('warnThirdPartyTitle')" :aria-checked="settings.warnThirdParty !== false" class="toggle" :class="{ on: settings.warnThirdParty !== false }" @click="settings.warnThirdParty = settings.warnThirdParty === false"><ControlSwitchThumb :active="!!(settings.warnThirdParty !== false)"/></button>
  </div>
  <div class="settings-toggle-row" style="margin-top:0.9rem">
    <div class="grow">
      <div class="bold contrast small">{{ t('skipMinorConfirmTitle') }}</div>
      <div class="secondary xs">{{ t('skipMinorConfirmDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('skipMinorConfirmTitle')" :aria-checked="!!settings.skipMinorConfirm" class="toggle" :class="{ on: !!settings.skipMinorConfirm }" @click="settings.skipMinorConfirm = !settings.skipMinorConfirm"><ControlSwitchThumb :active="!!(!!settings.skipMinorConfirm)"/></button>
  </div>

  </div>
  <div class="settings-sep"></div>

  <div class="settings-sec-title" style="margin-bottom:0.25rem">{{ t('hiddenInstancesTitle') }}</div>
  <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('hiddenInstancesDesc') }}</div>
  <div v-if="!hiddenInstances.length" role="status" class="secondary xs" style="text-align:center;padding:0.75rem 0">{{ t('hiddenInstancesEmpty') }}</div>
  <div v-else class="col gap-2">
    <div v-for="hi in hiddenInstances" :key="hi.id" class="card row space-between" style="padding:0.55rem 0.8rem;box-shadow:none">
      <span class="contrast bold small truncate">{{ hi.name }}</span>
      <button class="btn sm" @click="unhideInstance(hi.id)">{{ t('unhideInstanceBtn') }}</button>
    </div>
  </div>
</template>

<!-- LANGUAGE -->
<template v-else-if="settingsTab === 'language'">

  <div class="xs bold contrast" style="margin-bottom:0.5rem">{{ t('langStdTitle') }}</div>
  <div class="lang-list" data-setting-key="languageTitle">
    <button v-for="l in [
      { id: 'ru', native: 'Русский (Россия)', sub: 'Русский', pct: '100%' },
      { id: 'en', native: 'English (United States)', sub: lang === 'ru' ? 'Английский (США)' : 'English (US)', pct: '100%' },
    ]"
      :key="l.id" class="lang-row" data-pc-feedback :aria-pressed="settings.lang === l.id" :class="{ active: settings.lang === l.id }" @click="settings.lang = l.id">
      <svg v-if="l.id === 'ru'" class="lang-flag-svg" viewBox="0 0 18 12"><rect width="18" height="4" fill="#fff"/><rect y="4" width="18" height="4" fill="#0039a6"/><rect y="8" width="18" height="4" fill="#d52b1e"/></svg>
      <svg v-else class="lang-flag-svg" viewBox="0 0 18 12"><rect width="18" height="12" fill="#b22234"/><path d="M0 2h18M0 4.5h18M0 7h18M0 9.5h18" stroke="#fff" stroke-width="1.1"/><rect width="8" height="6.5" fill="#3c3b6e"/></svg>
      <span class="bold small contrast">{{ l.native }}</span>
      <span class="xs secondary grow" style="text-align:left">{{ l.sub }}</span>
      <span class="xs secondary">{{ l.pct }}</span>
      <span class="theme-radio" :class="{ checked: settings.lang === l.id }"></span>
    </button>
  </div>
</template>

<!-- PROFILE -->
<template v-else-if="settingsTab === 'profile'">
  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.65rem">{{ t('profileAvatarTitle') }}</div>
    <div class="row gap-3" style="align-items:center">
      <button type="button" class="avatar avatar-editable" :aria-busy="avatarWorking" :title="t('uploadAvatarBtn')" @click="pickCustomAvatar">
        <User class="cc-avatar-placeholder" :size="22" aria-hidden="true"/>
        <img v-if="settings.customAvatar" :src="settings.customAvatar" alt="" @error="$event.target.style.display='none'" @load="$event.target.style.removeProperty('display')" />
        <div v-else-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
        <img v-else :src="offlineAvatarUrl" :key="offlineAvatarUrl" alt="" @error="$event.target.style.display = 'none'" @load="$event.target.style.removeProperty('display')" />
        <span class="avatar-hover-overlay" :class="{working:avatarWorking}"><RefreshCw v-if="avatarWorking" :size="18" class="spin" aria-hidden="true"/><ImageIcon v-else :size="18" aria-hidden="true"/></span>
      </button>
      <div style="display:flex;flex-direction:column;gap:0.45rem;min-width:0;flex:1">
        <div class="row gap-2" style="align-items:center;flex-wrap:wrap">
          <input
            v-if="settings.accountType !== 'elyby'"
            v-model="settings.username"
            :aria-label="t('nicknamePlaceholder')" class="input profile-nick-input"
            :placeholder="t('nicknamePlaceholder')"
            maxlength="16"
          />
          <span v-else class="row gap-1" style="align-items:center">
            <span class="contrast bold">{{ activeUsername }}</span>
            <span class="ely-badge" title="Ely.by">E</span>
          </span>
          <button
            v-if="isPcSignedIn"
            class="profile-tag-pill"
            :title="`${t('copyBtn')}: @${settings.pcLogin}`"
            @click="copyText('@' + settings.pcLogin, t('friendTagCopied'))"
          >
            <span>@{{ settings.pcLogin }}</span>
            <Copy :size="11" />
          </button>
          <span v-else class="badge xs secondary">{{ t('pcNotSignedIn') }}</span>
        </div>
        <div class="profile-actions-row">
          <button class="btn sm profile-action-btn" @click="showAccountModal = true"><User :size="13" /> {{ t('profileChangeAccBtn') }}</button>
          <button v-if="settings.customAvatar" class="btn quiet sm profile-action-btn" @click="resetAvatar()"><RotateCcw :size="13" /> {{ t('resetAvatarBtn') }}</button>
          <button v-else-if="settings.accountType !== 'elyby'" class="btn sm profile-action-btn" @click="refreshProfileAvatar"><RefreshCw :size="13" /> {{ t('profileRefreshSkinBtn') }}</button>
        </div>
      </div>
    </div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.3rem">{{ t('pcAccountTitle') }}</div>
    <div class="secondary xs" style="margin-bottom:0.65rem">{{ t('pcAccountDesc') }}</div>
    <div class="settings-toggle-row" style="margin-bottom:1rem">
      <div class="grow">
        <div class="bold contrast small">{{ t('sharePlayingTitle') }}</div>
        <div class="secondary xs">{{ t('sharePlayingDesc') }}</div>
      </div>
      <button class="toggle" role="switch" :aria-label="t('sharePlayingTitle')" :aria-checked="settings.sharePlaying"
              :class="{ on: settings.sharePlaying }" @click="settings.sharePlaying = !settings.sharePlaying"><ControlSwitchThumb :active="!!(settings.sharePlaying)"/></button>
    </div>
    <div v-if="isPcSignedIn" class="card row space-between gap-2" style="padding:0.7rem 0.85rem;box-shadow:none">
      <div class="row gap-2" style="align-items:center;min-width:0">
        <span class="contrast bold truncate">@{{ settings.pcLogin }}</span>
        <span class="badge green xs">{{ t('pcAccountSignedIn') }}</span>
      </div>
      <button class="btn sm" @click="logoutPcAccount">{{ t('pcAccountLogout') }}</button>
    </div>
    <div v-else class="card auth-card">
      <div ref="authSegments" class="auth-seg" role="group" :aria-busy="pcAuthForm.loading" :aria-label="t('pcAccountTitle')">
        <button type="button" class="auth-seg-btn" :disabled="pcAuthForm.loading" data-pc-selection-target data-pc-feedback data-pc-press :aria-pressed="pcAuthForm.mode === 'login'" :class="{ active: pcAuthForm.mode === 'login' }" @click="pcAuthForm.mode = 'login'; pcAuthForm.error = ''">{{ t('pcAccountLoginTab') }}</button>
        <button type="button" class="auth-seg-btn" :disabled="pcAuthForm.loading" data-pc-selection-target data-pc-feedback data-pc-press :aria-pressed="pcAuthForm.mode === 'register'" :class="{ active: pcAuthForm.mode === 'register' }" @click="pcAuthForm.mode = 'register'; pcAuthForm.error = ''">{{ t('pcAccountRegisterTab') }}</button>
      </div>
      <div class="auth-form-grid">
        <input v-model="pcAuthForm.login" :disabled="pcAuthForm.loading" :aria-label="t('pcLoginPlaceholder')" autocomplete="username" class="input" :placeholder="t('pcLoginPlaceholder')" maxlength="24" @keydown="authKey" />
        <input v-model="pcAuthForm.password" :disabled="pcAuthForm.loading" :aria-label="t('pcPasswordPlaceholder')" :autocomplete="pcAuthForm.mode === 'register' ? 'new-password' : 'current-password'" type="password" class="input" :placeholder="t('pcPasswordPlaceholder')" maxlength="64" @keydown="authKey" />
        <button class="btn brand" :disabled="pcAuthForm.loading" @click="submitPcAuth">
          {{ pcAuthForm.mode === 'register' ? t('pcRegisterBtn') : t('pcLoginBtn') }}
        </button>
      </div>
      <div v-if="pcAuthForm.error" role="alert" class="xs" style="color:var(--pc-danger-ink)">{{ pcAuthForm.error }}</div>
    </div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.5rem">{{ t('profileBioTitle') }}</div>
    <textarea v-model="settings.friendBio" :aria-label="t('profileBioTitle')" maxlength="160" rows="3" class="input" style="height:auto;padding:0.65rem 0.85rem;resize:vertical" :placeholder="t('friendBioPh')" @change="friendsSend({ t: 'profile', bio: settings.friendBio || '' })"></textarea>
    <div class="row space-between xs secondary" style="margin-top:0.35rem">
      <span>{{ t('profileBioHint') }}</span>
      <span>{{ (settings.friendBio || '').length }}/160</span>
    </div>
  </div>
</template>

<!-- JAVA & MEMORY -->
<template v-else-if="settingsTab === 'java'">
  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.55rem">{{ t('javaLocationTitle') }}</div>
    <div class="card" style="padding:0.9rem;box-shadow:none">
      <div class="row gap-2" style="margin-bottom:0.55rem">
        <input v-model="settings.javaPath" maxlength="4096" class="input" :aria-label="t('javaPathLabel')" :placeholder="t('javaAutoPlaceholder')" />
        <button v-if="tauri" class="btn icon" :title="t('pickJava')" :aria-label="t('pickJava')" @click="pickJava(settings)"><FolderOpen :size="16" /></button>
        <button v-if="settings.javaPath" class="btn icon" :title="t('copyJava')" :aria-label="t('copyJava')" @click="copyText(settings.javaPath)"><Copy :size="15" /></button>
      </div>
      <div class="row space-between" style="flex-wrap:wrap;gap:0.5rem">
        <div class="xs bold" role="status" :style="{ color: javaValid ? 'var(--color-brand)' : 'var(--pc-ink-muted)' }">
          {{ !tauri ? (lang==='ru'?'Проверка Java доступна в приложении.':'Java checks are available in the desktop app.') : javaInfo || t('javaAutoNote') }}
        </div>
        <div class="row gap-2">
          <button v-if="settings.javaPath" class="btn sm" @click="settings.javaPath = ''; javaInfo = ''">{{ t('javaResetAuto') }}</button>
          <button class="btn sm" :disabled="!tauri" @click="testJava(settings.javaPath)"><Search :size="14" /> {{ t(settings.javaPath.trim() ? 'checkBtn' : 'checkSystemJava') }}</button>
        </div>
      </div>
    </div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.65rem">{{ t('allocatedMemoryTitle') }}
      <span v-if="physicalMb>0" class="secondary xs">{{lang==='ru'?'Физическая память':'Physical memory'}}: <AnimatedCount :value="physicalMb" :formatter="(value,target)=>formatRamStat(value,target,lang)" :lang="lang" appear once-key="settings:physical-memory"/></span>
    </div>
    <div class="row gap-2" style="margin-bottom:.65rem">
      <button v-if="recommended" class="btn sm" @click="settings.memoryMb = recommended">{{ t('useRecommended', { amount: memLabel(recommended) }) }}</button>
      <span v-if="excessive(settings.memoryMb)" class="xs">{{ t('ramWarning', { amount: memLabel(physicalMb) }) }}</span>
    </div>
    <div class="row gap-3" style="align-items:flex-start">
      <span class="xs secondary" style="padding-top:0.45rem;white-space:nowrap">512 MB</span>
      <div class="ram-slider-wrap grow">
        <div class="ram-track-box">
          <div class="ram-track">
            <div class="ram-fill" :style="{ width: Math.max(0, Math.min(100, ((settings.memoryMb - 512) / (ramMax - 512)) * 100)) + '%' }"></div>
            <div class="ram-thumb" :style="{ left: Math.max(0, Math.min(100, ((settings.memoryMb - 512) / (ramMax - 512)) * 100)) + '%' }"></div>
          </div>
          <input v-model.number="settings.memoryMb" type="range" min="512" :max="ramMax" step="1" :aria-label="t('memoryLabel')" class="ram-native-input" />
        </div>
        <div class="ram-marks">
          <button v-for="mb in ramMarks" :key="mb" type="button" class="ram-mark"
                  :class="{ active: settings.memoryMb === mb }"
                  :style="{ left: ((mb - 512) / (ramMax - 512) * 100) + '%' }"
                  @click="settings.memoryMb = mb">
            <span class="ram-mark-dot"></span>
            <span class="ram-mark-lbl">{{ mb }}</span>
          </button>
        </div>
      </div>
      <span class="xs secondary" style="padding-top:0.45rem;white-space:nowrap">{{ memLabel(ramMax) }}</span>
      <input :value="settings.memoryMb" @change="commitNumber($event,'memoryMb',memory)" @keydown.enter.prevent="commitNumber($event,'memoryMb',memory)" type="number" min="512" max="65536" step="1" :aria-label="t('memoryLabel')" class="input" style="width:5.2rem;text-align:center" />
    </div>
    <div class="secondary xs" style="margin-top:0.4rem">{{ t('allocatedMemoryDesc') }} {{ t('memoryExpert') }}</div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.4rem">{{ t('jvmArgsGlobalTitle') }}</div>
    <input v-model="settings.defaultJvmArgs" maxlength="32768" :aria-label="t('jvmArgsGlobalTitle')" class="input" :placeholder="t('jvmArgsGlobalPh')" />
    <div class="secondary xs" style="margin-top:0.4rem">{{ t('jvmArgsGlobalDesc') }}</div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.4rem">{{ t('envVarsTitle') }}</div>
    <input v-model="settings.defaultEnvVars" maxlength="32768" :aria-label="t('envVarsTitle')" class="input" :placeholder="t('envVarsPh')" />
    <div class="secondary xs" style="margin-top:0.4rem">{{ t('envVarsDesc') }}</div>
  </div>
</template>

<!-- RESOURCES -->
<template v-else-if="settingsTab === 'resources'">
  <p v-if="!tauri" class="secondary small" role="status">{{lang==='ru'?'Сведения о файлах доступны в приложении.':'Storage information is available in the desktop app.'}}</p>
  <p v-else-if="storageError" class="small" role="alert">{{ storageError }}</p>
  <p v-else-if="storageStats.loading" class="secondary small" role="status">{{ t('storageScan') }}</p>
  <p v-if="isBusy" class="secondary small">{{ t('busyHint') }}</p>
  <div class="settings-block" :aria-busy="storageStats.loading">
    <div class="row space-between" style="margin-bottom:0.25rem">
      <div class="settings-sec-title" style="margin:0">{{ t('storageTitle') }}</div>
      <div class="row gap-2">
        <span class="xs bold contrast"><AnimatedCount v-if="storageAvailable" :value="storageStats.total_bytes || 0" :lang="lang" :formatter="(value,target)=>t('storageTotal',{size:formatStorageCount(value,target,lang)})" appear once-key="settings:storage-total"/><template v-else>—</template></span>
        <button class="btn quiet icon sm" :aria-label="(lang === 'ru' ? 'Обновить сведения о диске' : 'Refresh storage usage')" :disabled="!tauri || storageStats.loading" @click="loadStorageStats">
          <RefreshCw :size="14" :class="{ spin: storageStats.loading }" />
        </button>
      </div>
    </div>
    <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('storageDesc') }}</div>
    <div v-if="storageAvailable" class="storage-bar" :class="{ loading: storageStats.loading }">
      <div class="sb-inst" :style="{ width: ((storageStats.instances_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div style="background:var(--cc-chart-saves);height:100%" :style="{ width: ((storageStats.saves_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div v-for="series in [{key:'versions_bytes',color:'--cc-chart-versions'},{key:'assets_bytes',color:'--cc-chart-assets'},{key:'libraries_bytes',color:'--cc-chart-libraries'}]" :key="series.key" :style="{background:'var('+series.color+')',height:'100%',width:((storageStats[series.key]||0)/Math.max(1,storageStats.total_bytes||1)*100)+'%'}"></div>
      <div style="background:var(--cc-chart-runtime);height:100%" :style="{ width: ((storageStats.runtime_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div class="sb-cache" :style="{ width: (((storageStats.cache_bytes || 0) + (storageStats.logs_bytes || 0)) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div style="background:var(--cc-chart-other);height:100%" :style="{ width: ((storageStats.other_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
    </div>
    <div v-if="storageAvailable" class="storage-legend">
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-instances)"></span> {{ t('storageInstances') }} <strong class="contrast"><AnimatedCount :value="storageStats.instances_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span v-if="storageStats.saves_bytes > 0" class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-saves)"></span> {{ t('storageSaves') }} <strong class="contrast"><AnimatedCount :value="storageStats.saves_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-versions)"></span> {{ t('storageVersions') }} <strong class="contrast"><AnimatedCount :value="storageStats.versions_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-assets)"></span> {{ t('storageAssets') }} <strong class="contrast"><AnimatedCount :value="storageStats.assets_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-libraries)"></span> {{ t('storageLibraries') }} <strong class="contrast"><AnimatedCount :value="storageStats.libraries_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-runtime)"></span> {{ t('storageRuntime') }} <strong class="contrast"><AnimatedCount :value="storageStats.runtime_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-cache)"></span> {{ t('storageLogs') }} / {{ t('storageCache') }} <strong class="contrast"><AnimatedCount :value="(storageStats.logs_bytes || 0)+(storageStats.cache_bytes || 0)" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span v-if="storageStats.other_bytes > 0" class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-other)"></span> {{ t('storageOther') }} <strong class="contrast"><AnimatedCount :value="storageStats.other_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
    </div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="row space-between" style="margin-bottom:0.25rem; gap:0.75rem; flex-wrap:wrap">
      <div>
        <div class="settings-sec-title" style="margin:0">{{ t('cleanupTitle') }}</div>
        <div class="secondary xs" style="margin-top:0.2rem">{{ t('cleanupDesc') }}</div>
      </div>
      <button v-if="storageAvailable && safeCleanupBytes > 0" class="btn red-soft sm" :disabled="!tauri || isBusy || storageStats.loading || clearingCache" @click="doCleanTargets(['cache', 'logs'], 'safe')">
        <RefreshCw v-if="clearingCache && cleaningKey === 'safe'" :size="14" class="spin" />
        <Trash2 v-else :size="14" />
        {{ t('cleanSafeBtn', { size: fmtSize(safeCleanupBytes) }) }}
      </button>
    </div>
    <p v-if="!storageAvailable" class="secondary xs" role="status">{{ storageStats.loading ? t('storageScan') : storageUnavailable }}</p>
    <div v-else class="storage-cleanup-list" style="margin-top:0.65rem">
      <div v-for="opt in cleanupOptions" :key="opt.key" class="storage-cleanup-row" :class="{ muted: opt.bytes === 0 }">
        <div class="grow" style="min-width:0">
          <div class="small bold contrast">{{ opt.label }}</div>
          <div class="xs secondary">
            {{ fmtSize(opt.bytes) }}<template v-if="opt.hint"> · {{ opt.hint }}</template>
          </div>
        </div>
        <button class="btn red-soft sm" :disabled="isBusy || storageStats.loading || clearingCache || opt.bytes === 0" @click="doCleanTargets([opt.key], opt.key)">
          <RefreshCw v-if="clearingCache && cleaningKey === opt.key" :size="14" class="spin" />
          <Trash2 v-else :size="14" />
          {{ t('cleanBtn') }}
        </button>
      </div>
    </div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="row space-between" style="margin-bottom:0.25rem">
      <div class="settings-sec-title" style="margin:0">{{ t('downloadedVersionsTitle') }}</div>
      <span class="xs secondary"><template v-if="storageAvailable"><AnimatedCount :value="(storageStats.downloaded_versions || []).length" :lang="lang" appear once-key="settings:downloaded-versions-count"/> · <AnimatedCount :value="storageStats.versions_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)"/></template><template v-else>—</template></span>
    </div>
    <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('downloadedVersionsDesc') }}</div>
    <p v-if="!storageAvailable" class="secondary xs" role="status">{{ storageStats.loading ? t('storageScan') : storageUnavailable }}</p>
    <div v-else-if="!(storageStats.downloaded_versions || []).length" class="card secondary xs" role="status" style="padding:0.85rem;box-shadow:none">
      {{ t('noDownloadedVersions') }}
    </div>
    <div v-else class="storage-ver-list">
      <div v-for="v in storageStats.downloaded_versions" :key="v.id" class="storage-ver-row">
        <div class="grow" style="min-width:0">
          <div class="small bold contrast truncate">{{ v.id }}</div>
          <div class="xs secondary">{{ fmtSize(v.size_bytes) }}</div>
        </div>
        <button class="btn red-soft sm" :disabled="!tauri || isBusy || storageStats.loading || !!deletingVersionId" @click="deleteDownloadedVersion(v.id)">
          <RefreshCw v-if="deletingVersionId === v.id" :size="14" class="spin" />
          <Trash2 v-else :size="14" />
          {{ t('delete') }}
        </button>
      </div>
    </div>
  </div>

  <div class="settings-sep"></div>

  <div v-if="(storageStats.instance_folders || []).length" class="settings-block">
    <div class="row space-between" style="margin-bottom:0.25rem; gap:0.75rem; flex-wrap:wrap">
      <div>
        <div class="settings-sec-title" style="margin:0">{{ t('instanceFoldersTitle') }}</div>
        <div class="secondary xs" style="margin-top:0.2rem">{{ t('instanceFoldersDesc') }}</div>
      </div>
      <button v-if="orphanedFolders.length" class="btn red-soft sm" :disabled="!tauri || isBusy || storageStats.loading || !!deletingOrphanId" @click="deleteOrphanedFolders(orphanedFolders.map(f => f.id))">
        <RefreshCw v-if="deletingOrphanId === 'all'" :size="14" class="spin" />
        <Trash2 v-else :size="14" />
        {{ t('cleanOrphanedBtn', { size: fmtSize(orphanedBytes) }) }}
      </button>
    </div>
    <div class="storage-ver-list" style="margin-top:0.65rem">
      <div v-for="f in storageStats.instance_folders" :key="f.id" class="storage-ver-row">
        <div class="grow" style="min-width:0">
          <div class="row gap-2" style="min-width:0">
            <span class="small bold contrast truncate">{{ f.name }}</span>
            <span v-if="f.orphaned" class="incompat-badge" style="flex-shrink:0">{{ t('orphanedBadge') }}</span>
          </div>
          <div class="xs secondary truncate">{{ f.id }} · {{ fmtSize(f.size_bytes) }}</div>
        </div>
        <button v-if="f.orphaned" class="btn red-soft sm" :disabled="isBusy || storageStats.loading || !!deletingOrphanId" @click="deleteOrphanedFolders([f.id])">
          <RefreshCw v-if="deletingOrphanId === f.id" :size="14" class="spin" />
          <Trash2 v-else :size="14" />
          {{ t('delete') }}
        </button>
      </div>
    </div>
  </div>

  <div v-if="(storageStats.instance_folders || []).length" class="settings-sep"></div>

  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.25rem">{{ t('appDirTitle') }}</div>
    <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('appDirDesc') }}</div>
    <p v-if="pendingDirectory" class="small brand-text">{{ t('dirChangedMsg', { path: pendingDirectory }) }}</p>
    <div class="row gap-2" style="margin-bottom:.75rem">
      <button class="btn sm" data-setting-key="recoveryFolder" :disabled="!tauri" @click="openFolder('recovery')"><Archive :size="14" /> {{ t('recoveryFolder') }}</button>
      <span class="secondary xs">{{ t('recoveryHelp') }}</span>
    </div>
    <div class="card" style="padding:0.85rem;box-shadow:none">
      <div class="row gap-2" style="margin-bottom:0.65rem">
        <input :value="storageStats.base_dir || '...'" readonly :aria-label="t('appDirTitle')" class="input" />
        <button class="btn icon" :aria-label="t('copyBtn')" :disabled="!storageStats.base_dir" @click="copyText(storageStats.base_dir || '')"><Copy :size="15" /></button>
      </div>
      <div class="row gap-2" style="flex-wrap:wrap">
        <button class="btn" :disabled="!tauri" @click="openFolder('')"><FolderOpen :size="16" /> {{ t('openExplorerBtn') }}</button>
        <button class="btn" :disabled="!tauri || isBusy" @click="changeAppDir"><FolderInput :size="16" /> {{ t('changeDirBtn') }}</button>
        <button class="btn" data-setting-key="appChangelogBtn" @click="openAppChangelog(appVersion)">
          <FileText :size="16" />
          {{ t('appChangelogBtn') }}
        </button>
        <button class="btn" data-setting-key="appUpdateCheckBtn" :disabled="!tauri || checkingAppUpdate" @click="checkAppUpdate(true)">
          <RefreshCw v-if="checkingAppUpdate" :size="16" class="spin" />
          <ArrowUpCircle v-else :size="16" />
          {{ t('appUpdateCheckBtn') }}
        </button>
      </div>
    </div>
  </div>

  <div class="settings-sep"></div>

  <div class="settings-block">
    <div class="settings-sec-title" style="margin-bottom:0.65rem">{{ t('maxDlTitle') }}</div>
    <div class="row gap-3" style="align-items:center">
      <span class="xs secondary">1</span>
      <div class="ram-slider-wrap grow">
        <div class="ram-track-box">
          <div class="ram-track">
            <div class="ram-fill" :style="{ width: Math.max(0, Math.min(100, ((settings.maxConcurrentDownloads - 1) / 9) * 100)) + '%' }"></div>
            <div class="ram-thumb" :style="{ left: Math.max(0, Math.min(100, ((settings.maxConcurrentDownloads - 1) / 9) * 100)) + '%' }"></div>
          </div>
          <input :aria-label="t('maxDlTitle')" v-model.number="settings.maxConcurrentDownloads" type="range" min="1" max="10" step="1" class="ram-native-input" />
        </div>
      </div>
      <span class="xs secondary">10</span>
      <input :aria-label="t('maxDlTitle')" :value="settings.maxConcurrentDownloads" @change="commitNumber($event,'maxConcurrentDownloads',downloadLimit)" @keydown.enter.prevent="commitNumber($event,'maxConcurrentDownloads',downloadLimit)" type="number" min="1" max="10" step="1" class="input" style="width:4.5rem;text-align:center" />
    </div>
    <div class="secondary xs" style="margin-top:0.45rem">{{ t('maxDlDesc') }}</div>
  </div>

</template>
</template>
