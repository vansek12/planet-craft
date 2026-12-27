<script>
import {defineComponent,defineAsyncComponent,h,ref,toRefs,computed,watch,onBeforeUnmount,provide} from 'vue'
import {Archive, ArrowUpCircle, Check, Copy, FileText, FolderInput, FolderOpen, Image as ImageIcon, RefreshCw, RotateCcw, Search, Trash2, User} from 'lucide-vue-next'
import {slideSelection,disposeMotionContainer} from './interactionMotion.js'
import ControlSwitchThumb from './ControlSwitchThumb.vue'
import ControlThemePreview from './ControlThemePreview.vue'
import {commitNumericPreference,plainControlKey} from './controlFieldUtils.js'
import ControlSelect from './ControlSelect.vue'
import SettingsGroup from './SettingsGroup.vue'
import ContextHelp from './ContextHelp.vue'
import ControlAppearanceAdvanced from './ControlAppearanceAdvanced.vue'
import ControlAccentPalette from './ControlAccentPalette.vue'
import {settingsGroupContext,groupResetPatch} from './settingsGrouping.js'
import ControlHome from './ControlHome.vue'
import ControlWorkspace from './ControlWorkspace.vue'
import ControlNavigation from './ControlNavigation.vue'
import ControlEffects from './ControlEffects.vue'
import ControlHotkeys from './ControlHotkeys.vue'
import ControlProfiles from './ControlProfiles.vue'
const ControlPerformance=defineAsyncComponent({loader:()=>import('./ControlPerformance.vue'),delay:0,loadingComponent:{render:()=>h('p',{class:'secondary small',role:'status'},'…')},errorComponent:{render:()=>h('p',{class:'secondary small',role:'alert'},'Performance Center / Центр производительности: unavailable / недоступен')}})
import {resolvedEffectPreset} from './effectPresets.js'
import {appearanceCategoryPatch,cacheLimit,writeLimit} from './preferences.js'
import AnimatedCount from './AnimatedCount.vue'
import {formatStorageCount,formatRamStat,exactRam,exactBytes} from './animatedCount.js'
export default defineComponent({
 name:'ControlFields',props:{ctx:{type:Object,required:true}},
 components:{ContextHelp,ControlAccentPalette,ControlAppearanceAdvanced,ControlHome,ControlWorkspace,ControlNavigation,ControlEffects,ControlHotkeys,ControlProfiles,ControlPerformance,AnimatedCount,ControlSwitchThumb,ControlThemePreview,ControlSelect,SettingsGroup,Archive,ArrowUpCircle,Check,Copy,FileText,FolderInput,FolderOpen,ImageIcon,RefreshCw,RotateCcw,Search,Trash2,User},
 setup(props){
   const avatarInput=ref(null),authSegments=ref(null),accentResetRevision=ref(0)
   const applyReset=patch=>{
     const settings=props.ctx.settings
     if(patch.effectsPreset==='custom'&&Object.entries(patch).every(([key,v])=>key==='effectsPreset'||settings[key]===v))delete patch.effectsPreset
     Object.assign(settings,patch)
     if(Object.hasOwn(patch,'liquidGlassEnabled')||Object.hasOwn(patch,'effectsPreset'))settings.effectsPreset=resolvedEffectPreset(settings)
     ++accentResetRevision.value
   }
   const resetCategory=()=>applyReset(appearanceCategoryPatch(props.ctx.settingsTab,props.ctx.defaults))
   const resetGroup=keys=>applyReset(groupResetPatch(keys,props.ctx.defaults))
   provide(settingsGroupContext,{reset:resetGroup,t:(...args)=>props.ctx.t(...args)})
   const avatarWorking=computed(()=>!!props.ctx.avatarBusy)
   const featureFlags=computed(()=>props.ctx.remoteFeatures||null)
   const glassAvailable=computed(()=>props.ctx.transparencyAllowed!==false&&!props.ctx.settings.glassReduceTransparency)
   function selectTheme(theme){
     const s=props.ctx.settings
     if(theme==='seasonal'&&s.theme!=='seasonal')s.seasonalBaseTheme=s.theme
     s.theme=theme
   }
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
   return {...toRefs(props.ctx),selectTheme,resetCategory,resetGroup,cacheLimit,writeLimit,formatStorageCount,formatRamStat,exactRam,exactBytes,avatarInput,authSegments,accentResetRevision,storageAvailable,storageUnavailable,commitNumber,authKey,avatarWorking,featureFlags,glassAvailable,effectiveTheme,
    pickCustomAvatar:()=>avatarInput.value?.click(),resetAvatar:()=>{if(typeof props.ctx.resetCustomAvatar==='function')props.ctx.resetCustomAvatar();else props.ctx.settings.customAvatar='';}}
 }
})
</script>
<template>
  <input v-if="settingsTab==='profile'" ref="avatarInput" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif" hidden @change="onCustomAvatarSelected" />
<!-- APPEARANCE -->
<template v-if="settingsTab === 'appearance'">
  <SettingsGroup :label="lang==='ru'?'Тема и акцент · сразу':'Theme and accent · live'" show-label :reset-keys="['theme','seasonalBaseTheme','garlandColor','winterEffect']">
    <div class="settings-toggle-row cc-form-row cc-topline">
      <div class="cc-caption-stack"><span id="cc-theme-title" class="cc-caption bold">{{ t('themeTitle') }}</span><p v-if="settings.theme==='system' && ['light','dark'].includes(effectiveTheme)" class="cc-help">{{lang==='ru'?'Сейчас:':'Current:'}} {{t(effectiveTheme==='light'?'themeLight':'themeDark')}}</p></div>
      <div class="cc-field" role="radiogroup" aria-labelledby="cc-theme-title" data-setting-key="themeTitle">
        <div id="cc-theme" class="cc-theme-options">
          <label v-for="th in [
            ['system','themeSystem'],['light','themeLight'],['dark','themeDark']
          ]" :key="th[0]" class="cc-choice cc-theme-choice" :data-choice="th[0]">
            <input type="radio" name="cc-theme" :checked="settings.theme===th[0]" @change="selectTheme(th[0])" />
            <ControlThemePreview :variant="th[0]" :accent="settings.accentColor" :base="effectiveTheme" :garland-color="settings.garlandColor"/>
            <span class="cc-choice-name">{{ t(th[1]) }}</span>
          </label>
        </div>
        <details class="cc-additional" :open="['oled','liquid-glass','seasonal'].includes(settings.theme)">
          <summary>{{ lang==='ru'?'Другие темы':'More themes' }}</summary>
          <div class="cc-theme-options">
            <label v-for="th in [
              ['oled','themeOled'],['liquid-glass','themeLiquidGlass'],['seasonal','themeSeasonal']
            ]" :key="th[0]" class="cc-choice cc-theme-choice" :data-choice="th[0]">
              <input type="radio" name="cc-theme" :checked="settings.theme===th[0]" @change="selectTheme(th[0])" />
              <ControlThemePreview :variant="th[0]" :accent="settings.accentColor" :base="effectiveTheme" :garland-color="settings.garlandColor"/>
              <span class="cc-choice-name">{{t(th[1])}}</span>
            </label>
          </div>
        </details>
      </div>
    </div>
    <div v-if="settings.theme==='seasonal'" class="settings-toggle-row cc-form-row">
      <div class="cc-caption-stack"><label for="pc-new-year" class="cc-caption bold">{{lang==='ru'?'Гирлянда':'String lights'}}</label><p class="cc-help">{{lang==='ru'?'Сохраняет текущую тему и обои. Выберите другую тему, чтобы снять гирлянду.':'Keeps your current theme and wallpaper. Select another theme to remove the lights.'}}</p></div>
      <ControlSelect id="pc-new-year" :model-value="settings.garlandColor||'classic'" :label="lang==='ru'?'Огни гирлянды':'Light colors'" :options="[{value:'classic',label:lang==='ru'?'Разноцветная':'Multicolor'},{value:'gold',label:lang==='ru'?'Тёплое золото':'Warm gold'},{value:'ice',label:lang==='ru'?'Северное сияние':'Northern lights'}]" @update:model-value="settings.garlandColor=$event"/>
    </div>
    <div v-if="settings.theme==='seasonal'" class="settings-toggle-row cc-form-row">
      <div class="cc-caption-stack"><label for="pc-winter" class="cc-caption bold">{{lang==='ru'?'Зимнее окно':'Winter window'}}</label><p class="cc-help">{{lang==='ru'?'Иней по краям окна и лёгкий снег на главном экране.':'Frost along the edges and light snow on the home screen.'}}</p></div>
      <ControlSelect id="pc-winter" :model-value="settings.winterEffect||'snow'" :label="lang==='ru'?'Зимнее окно':'Winter window'" :options="[{value:'snow',label:lang==='ru'?'Иней и снег':'Frost and snow'},{value:'frost',label:lang==='ru'?'Только иней':'Frost only'},{value:'off',label:lang==='ru'?'Только гирлянда':'Lights only'}]" @update:model-value="settings.winterEffect=$event"/>
    </div>
    <p v-if="effectiveTheme==='oled'" class="cc-help pc-oled-note">{{lang==='ru'?'Чистый чёрный фон. Обои и своя палитра сохранены и вернутся при смене темы.':'True black background. Your wallpaper and custom palette are saved for other themes.'}}</p>
  </SettingsGroup>
  <SettingsGroup class="cc-personalize" :label="lang==='ru'?'Цвет акцента и прозрачность':'Accent and transparency'" show-label :reset-keys="['accentColor','glassReduceTransparency']">
  <ControlAccentPalette :settings="settings" :defaults="defaults" :presets="ACCENT_PRESETS" :lang="lang" :t="t" :reset-revision="accentResetRevision"/>

    <div class="settings-toggle-row">
      <div class="grow">
        <div class="pc-help-label"><span class="bold contrast small" id="glass-transparency-label">{{ t('glassReduceTransparency') }}</span><ContextHelp topic="reduceTransparency" :lang="lang"/></div>
        <div class="secondary xs">{{ t('glassReduceDesc') }}</div>
        <p v-if="!glassAvailable&&!settings.glassReduceTransparency&&!ctx.internalGlass" class="cc-help" role="status">{{lang==='ru'?'Прозрачность ограничена системой.':'Transparency is limited by the system.'}}</p>
      </div>
      <button class="toggle" role="switch" aria-labelledby="glass-transparency-label" :aria-checked="!!settings.glassReduceTransparency"
              :class="{ on: settings.glassReduceTransparency }" @click="settings.glassReduceTransparency = !settings.glassReduceTransparency"><ControlSwitchThumb :active="!!(!!settings.glassReduceTransparency)"/></button>
    </div>

  </SettingsGroup>

  <ControlAppearanceAdvanced :settings="settings" :lang="lang" :t="t" :glass-available="glassAvailable" :internal-glass="!!ctx.internalGlass" :effective-theme="effectiveTheme">
    <template #scale><div class="settings-toggle-row cc-form-row">
      <div class="cc-caption-stack"><label class="cc-caption bold" for="cc-scale">{{ t('uiScaleTitle') }}</label><p v-if="Number(settings.uiScale)!==appliedScale" class="cc-help">{{ t('uiScaleDesc', { amount: appliedScale }) }}</p></div>
      <div class="cc-field"><ControlSelect id="cc-scale" v-model="settings.uiScale" :label="t('uiScaleTitle')" :options="scales.map(scale=>({value:scale,label:scale+'%'}))"/></div>
    </div></template>
  </ControlAppearanceAdvanced>
</template>
<template v-else-if="settingsTab==='home'"><ControlHome :settings="settings" :lang="lang" :t="t" :builds="ctx.homeBuilds||[]" :commands="ctx.homeCommands||[]" :logo="ctx.homeLogo" :activity="ctx.homeActivity" :account="ctx.homeAccount" :update="ctx.homeUpdate"/></template>
<template v-else-if="settingsTab==='workspace'"><ControlWorkspace :settings="settings" :lang="lang" :t="t"/>
  <SettingsGroup :label="t('hiddenInstancesTitle')" show-label data-setting-key="hiddenInstancesTitle">
    <p class="cc-help pc-group-intro">{{ t('hiddenInstancesDesc') }}</p>
    <p v-if="!hiddenInstances.length" role="status" class="cc-help pc-plain-empty">{{ t('hiddenInstancesEmpty') }}</p>
    <div v-else class="pc-flat-settings-list">
      <div v-for="hi in hiddenInstances" :key="hi.id" class="pc-flat-settings-row">
        <span class="cc-caption bold" :title="hi.name">{{ hi.name }}</span>
        <button class="btn sm" @click="unhideInstance(hi.id)">{{ t('unhideInstanceBtn') }}</button>
      </div>
    </div>
  </SettingsGroup>
</template>
<template v-else-if="settingsTab==='navigation'"><ControlNavigation :settings="settings" :lang="lang" :t="t"/></template>
<template v-else-if="settingsTab==='effects'"><ControlEffects :settings="settings" :lang="lang" :t="t"/></template>
<template v-else-if="settingsTab==='hotkeys'"><ControlHotkeys :settings="settings" :lang="lang" :t="t"/></template>
<template v-else-if="settingsTab==='profiles'">
 <ControlProfiles :settings="settings" :lang="lang" :t="t" :copy-text="copyText"/>
  <div class="settings-sep"></div>
  <details class="settings-block appearance-tools">
    <summary class="settings-sec-title" data-setting-key="appearanceTransfer">{{ t('appearanceTransfer') }}</summary>
    <p class="secondary small">{{ t('appearanceHelp') }}</p>
    <div class="row gap-2" style="flex-wrap:wrap">
      <button class="btn sm" @click="copyText(JSON.stringify(visualPreferences(settings)), t('appearanceCopied'))"><Copy :size="14" /> {{ t('copyBtn') }}</button>
      <button class="btn sm" @click="applyAppearance(true)">{{ t('appearanceReset') }}</button>
    </div>
    <div class="row gap-2">
      <input v-model="appearanceInput" class="input grow" maxlength="16384" :placeholder="t('pasteAppearance')" :aria-label="t('pasteAppearance')" />
      <button class="btn sm" :disabled="!appearanceInput.trim()" @click="applyAppearance()">{{ t('importBtn') }}</button>
    </div>
  </details>
</template>

<!-- BEHAVIOR -->
<template v-else-if="settingsTab === 'behavior'">
  <SettingsGroup class="cc-switches" :label="t('settingsBehaviorLaunchTitle')" show-label :reset-keys="['minimizeOnLaunch', 'focusOnExit']">
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('launchOnBootTitle') }}</div>
      <div class="secondary xs">{{ t('launchOnBootDesc') }}</div>
    </div>
    <button role="switch" :disabled="!tauri || bootPending" :aria-label="t('launchOnBootTitle')" :aria-checked="!!settings.launchOnBoot" class="toggle" :class="{ on: !!settings.launchOnBoot }" @click="toggleLaunchOnBoot"><ControlSwitchThumb :active="!!(!!settings.launchOnBoot)"/></button>
  </div>
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('minimizeOnLaunchTitle') }}</div>
      <div class="secondary xs">{{ t('minimizeOnLaunchDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('minimizeOnLaunchTitle')" :aria-checked="settings.minimizeOnLaunch !== false" class="toggle" :class="{ on: settings.minimizeOnLaunch !== false }" @click="settings.minimizeOnLaunch = settings.minimizeOnLaunch === false"><ControlSwitchThumb :active="!!(settings.minimizeOnLaunch !== false)"/></button>
  </div>
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('focusOnExitTitle') }}</div>
      <div class="secondary xs">{{ t('focusOnExitDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('focusOnExitTitle')" :aria-checked="settings.focusOnExit !== false" class="toggle" :class="{ on: settings.focusOnExit !== false }" @click="settings.focusOnExit = settings.focusOnExit === false"><ControlSwitchThumb :active="!!(settings.focusOnExit !== false)"/></button>
  </div>

  </SettingsGroup>

  <SettingsGroup class="cc-switches" :label="t('settingsPrivacyTitle')" show-label :reset-keys="['telemetryLauncherStarts']">
    <div class="settings-toggle-row" data-setting-key="telemetryLauncherStartsTitle">
      <div class="grow">
        <div class="bold contrast small">{{ t('telemetryLauncherStartsTitle') }}</div>
        <div class="secondary xs">{{ t('telemetryLauncherStartsDesc') }}</div>
      </div>
      <button role="switch" :aria-label="t('telemetryLauncherStartsTitle')" :aria-checked="settings.telemetryLauncherStarts === true" class="toggle" :class="{ on: settings.telemetryLauncherStarts === true }" @click="settings.telemetryLauncherStarts = settings.telemetryLauncherStarts !== true"><ControlSwitchThumb :active="settings.telemetryLauncherStarts===true"/></button>
    </div>
  </SettingsGroup>
  <SettingsGroup class="cc-switches" :label="t('settingsBehaviorConfirmTitle')" show-label :reset-keys="['warnThirdParty', 'skipMinorConfirm']">
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('warnThirdPartyTitle') }}</div>
      <div class="secondary xs">{{ t('warnThirdPartyDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('warnThirdPartyTitle')" :aria-checked="settings.warnThirdParty !== false" class="toggle" :class="{ on: settings.warnThirdParty !== false }" @click="settings.warnThirdParty = settings.warnThirdParty === false"><ControlSwitchThumb :active="!!(settings.warnThirdParty !== false)"/></button>
  </div>
  <div class="settings-toggle-row">
    <div class="grow">
      <div class="bold contrast small">{{ t('skipMinorConfirmTitle') }}</div>
      <div class="secondary xs">{{ t('skipMinorConfirmDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('skipMinorConfirmTitle')" :aria-checked="!!settings.skipMinorConfirm" class="toggle" :class="{ on: !!settings.skipMinorConfirm }" @click="settings.skipMinorConfirm = !settings.skipMinorConfirm"><ControlSwitchThumb :active="!!(!!settings.skipMinorConfirm)"/></button>
  </div>

  </SettingsGroup>

<SettingsGroup :label="lang==='ru'?'О приложении':'Application'" show-label>
      <div class="row gap-2 pc-group-actions-row">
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
  </SettingsGroup>
</template>

<!-- LANGUAGE -->
<template v-else-if="settingsTab === 'language'">

  <SettingsGroup :label="t('langStdTitle')" show-label class="lang-list" data-setting-key="languageTitle">
    <button v-for="l in [
      { id: 'ru', native: 'Русский (Россия)', sub: 'Русский', pct: '100%' },
      { id: 'en', native: 'English (United States)', sub: lang === 'ru' ? 'Английский (США)' : 'English (US)', pct: '100%' },
    ]"
      :key="l.id" class="lang-row" data-pc-feedback :aria-pressed="settings.lang === l.id" :class="{ active: settings.lang === l.id }" @click="settings.lang = l.id">
      <svg v-if="l.id === 'ru'" class="lang-flag-svg" viewBox="0 0 18 12"><rect width="18" height="4" fill="#fff"/><rect y="4" width="18" height="4" fill="#0039a6"/><rect y="8" width="18" height="4" fill="#d52b1e"/></svg>
      <svg v-else class="lang-flag-svg" viewBox="0 0 18 12"><rect width="18" height="12" fill="#b22234"/><path d="M0 2h18M0 4.5h18M0 7h18M0 9.5h18" stroke="#fff" stroke-width="1.1"/><rect width="8" height="6.5" fill="#3c3b6e"/></svg>
      <span class="cc-language-copy"><span class="cc-caption bold">{{ l.native }}</span><span class="cc-help">{{ l.sub }}</span></span>
      <span class="xs secondary">{{ l.pct }}</span>
      <span class="theme-radio" :class="{ checked: settings.lang === l.id }"></span>
    </button>
  </SettingsGroup>
</template>

<!-- PROFILE -->
<template v-else-if="settingsTab === 'profile'">
  <SettingsGroup :label="t('profileAvatarTitle')" show-label data-setting-key="profileAvatarTitle">
    <div class="pc-account-identity">
      <button type="button" class="avatar avatar-editable" :aria-busy="avatarWorking" :title="t('uploadAvatarBtn')" @click="pickCustomAvatar">
        <User class="cc-avatar-placeholder" :size="22" aria-hidden="true"/>
        <img v-if="settings.customAvatar" :src="settings.customAvatar" alt="" @error="$event.target.style.display='none'" @load="$event.target.style.removeProperty('display')" />
        <div v-else-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
        <img v-else :src="offlineAvatarUrl" :key="offlineAvatarUrl" alt="" @error="$event.target.style.display = 'none'" @load="$event.target.style.removeProperty('display')" />
        <span class="avatar-hover-overlay" :class="{working:avatarWorking}"><RefreshCw v-if="avatarWorking" :size="18" class="spin" aria-hidden="true"/><ImageIcon v-else :size="18" aria-hidden="true"/></span>
      </button>
      <div class="pc-account-identity-copy">
        <div class="row gap-2 pc-account-names">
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
  </SettingsGroup>

  <SettingsGroup :label="t('pcAccountTitle')" show-label data-setting-key="pcAccountTitle">
    <p class="cc-help pc-group-intro">{{ t('pcAccountDesc') }}</p>
    <div class="settings-toggle-row cc-form-row">
      <div class="grow">
        <div class="bold contrast small">{{ t('sharePlayingTitle') }}</div>
        <div class="secondary xs">{{ t('sharePlayingDesc') }}</div>
      </div>
      <button class="toggle" role="switch" :aria-label="t('sharePlayingTitle')" :aria-checked="settings.sharePlaying"
              :class="{ on: settings.sharePlaying }" @click="settings.sharePlaying = !settings.sharePlaying"><ControlSwitchThumb :active="!!(settings.sharePlaying)"/></button>
    </div>
    <div v-if="isPcSignedIn" class="pc-account-session row space-between gap-2">
      <div class="row gap-2" style="align-items:center;min-width:0">
        <span class="contrast bold truncate">@{{ settings.pcLogin }}</span>
        <span class="badge green xs">{{ t('pcAccountSignedIn') }}</span>
      </div>
      <button class="btn sm" @click="logoutPcAccount">{{ t('pcAccountLogout') }}</button>
    </div>
    <div v-else class="auth-card pc-account-auth">
      <div ref="authSegments" class="auth-seg" role="group" :aria-busy="pcAuthForm.loading" :aria-label="t('pcAccountTitle')">
        <button type="button" class="auth-seg-btn" :disabled="pcAuthForm.loading" data-pc-selection-target data-pc-feedback data-pc-press :aria-pressed="pcAuthForm.mode === 'login'" :class="{ active: pcAuthForm.mode === 'login' }" @click="pcAuthForm.mode = 'login'; pcAuthForm.error = ''"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{ t('pcAccountLoginTab') }}</button>
        <button type="button" class="auth-seg-btn" :disabled="pcAuthForm.loading||featureFlags?.socialRegistrations===false" data-pc-selection-target data-pc-feedback data-pc-press :aria-pressed="pcAuthForm.mode === 'register'" :class="{ active: pcAuthForm.mode === 'register' }" @click="pcAuthForm.mode = 'register'; pcAuthForm.error = ''"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{ t('pcAccountRegisterTab') }}</button>
      </div>
      <div class="auth-form-grid">
        <input v-model="pcAuthForm.login" :disabled="pcAuthForm.loading" :aria-label="t('pcLoginPlaceholder')" autocomplete="username" class="input" :placeholder="t('pcLoginPlaceholder')" maxlength="24" @keydown="authKey" />
        <input v-model="pcAuthForm.password" :disabled="pcAuthForm.loading" :aria-label="t('pcPasswordPlaceholder')" :autocomplete="pcAuthForm.mode === 'register' ? 'new-password' : 'current-password'" type="password" class="input" :placeholder="t('pcPasswordPlaceholder')" maxlength="64" @keydown="authKey" />
        <button class="btn brand" :disabled="pcAuthForm.loading||(pcAuthForm.mode==='register'&&featureFlags?.socialRegistrations===false)" @click="submitPcAuth">
          {{ pcAuthForm.mode === 'register' ? t('pcRegisterBtn') : t('pcLoginBtn') }}
        </button>
      </div>
      <p v-if="featureFlags?.socialRegistrations===false" class="secondary xs" role="status">{{ t('remoteFeatureUnavailable') }} <button class="btn quiet sm" type="button" @click="ctx.refreshRemoteFeatures?.(true)">{{t('remoteFeatureRefresh')}}</button></p>
      <div v-if="pcAuthForm.error" role="alert" class="xs" style="color:var(--pc-danger-ink)">{{ pcAuthForm.error }}</div>
    </div>
  </SettingsGroup>

  <SettingsGroup :label="t('profileBioTitle')" show-label data-setting-key="profileBioTitle">
    <textarea v-model="settings.friendBio" :aria-label="t('profileBioTitle')" maxlength="160" rows="3" class="input pc-profile-bio" :placeholder="t('friendBioPh')" @change="friendsSend({ t: 'profile', bio: settings.friendBio || '' })"></textarea>
    <div class="row space-between cc-help pc-profile-bio-meta">
      <span>{{ t('profileBioHint') }}</span>
      <span>{{ (settings.friendBio || '').length }}/160</span>
    </div>
  </SettingsGroup>
<SettingsGroup class="cc-switches" :label="lang==='ru'?'Активность в Discord':'Discord activity'" show-label :reset-keys="['discordRpc']">

  <div class="settings-toggle-row">
    <div class="grow">
      <div class="pc-help-label"><span class="bold contrast small">{{ t('discordRpcTitle') }}</span><ContextHelp topic="discordRpc" :lang="lang"/></div>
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

  </SettingsGroup>
</template>

<!-- PERFORMANCE CENTER (existing Java & memory route, canonical settings) -->
<template v-else-if="settingsTab === 'java'"><ControlPerformance :ctx="ctx"><template #downloads><div class="pc-settings-subgroup" data-setting-key="maxDlTitle">
    <div class="pc-help-label"><span class="cc-caption bold">{{t('maxDlTitle')}}</span><ContextHelp topic="parallelDownloads" :lang="lang"/><button type="button" class="btn quiet icon sm" :aria-label="t('maxDlTitle')+' · '+t('appearanceCategoryReset')" @click="resetGroup(['maxConcurrentDownloads'])"><RotateCcw :size="14"/></button></div>

    <div class="row gap-3 pc-download-limit-row">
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
    <p class="cc-help pc-group-intro">{{ t('maxDlDesc') }}</p>
  </div>
  <div class="settings-toggle-row cc-form-row" data-setting-key="maxWrTitle">
    <div class="cc-caption-stack"><label for="cc-transfer-writers" class="cc-caption bold">{{t('maxWrTitle')}}</label><p class="cc-help">{{t('maxWrDesc')}}</p></div>
    <input id="cc-transfer-writers" class="input perf-mb" type="number" min="1" max="50" step="1" :value="settings.maxConcurrentWrites" @change="commitNumber($event,'maxConcurrentWrites',writeLimit)" @keydown.enter.prevent="commitNumber($event,'maxConcurrentWrites',writeLimit)" />
  </div></template></ControlPerformance></template>

<!-- RESOURCES -->
<template v-else-if="settingsTab === 'resources'">
  <p v-if="!tauri" class="secondary small" role="status">{{lang==='ru'?'Сведения о файлах доступны в приложении.':'Storage information is available in the desktop app.'}}</p>
  <p v-else-if="storageError" class="small" role="alert">{{ storageError }}</p>
  <p v-else-if="storageStats.loading" class="secondary small" role="status">{{ t('storageScan') }}</p>
  <p v-if="isBusy" class="secondary small">{{ t('busyHint') }}</p>
  <SettingsGroup :label="t('storageTitle')" show-label data-setting-key="storageTitle" class="pc-storage-usage" :aria-busy="storageStats.loading">
    <template #help><ContextHelp topic="storage" :lang="lang"/></template>
    <template #actions><button class="btn quiet icon sm" :aria-label="(lang === 'ru' ? 'Обновить сведения о диске' : 'Refresh storage usage')" :disabled="!tauri || storageStats.loading" @click="loadStorageStats"><RefreshCw :size="14" :class="{ spin: storageStats.loading }" /></button></template>
    <div class="pc-storage-total"><strong><AnimatedCount roll :duration="420" :exact-formatter="(value,l)=>t('storageTotal',{size:exactBytes(value,l)})" v-if="storageAvailable" :value="storageStats.total_bytes || 0" :lang="lang" :formatter="(value,target)=>t('storageTotal',{size:formatStorageCount(value,target,lang)})" appear once-key="settings:storage-total"/><template v-else>—</template></strong><p class="cc-help">{{ t('storageDesc') }}</p></div>
    <div v-if="Number.isFinite(storageStats.volume_available_bytes)&&Number.isFinite(storageStats.volume_total_bytes)&&storageStats.volume_total_bytes>0" class="pc-volume-usage">
      <div class="row space-between"><span class="secondary xs">{{t('storageVolumeFree')}}</span><strong class="contrast"><AnimatedCount :value="storageStats.volume_available_bytes" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" :exact-formatter="exactBytes"/> <span class="secondary xs">{{t('storageVolumeOf',{size:formatStorageCount(storageStats.volume_total_bytes,storageStats.volume_total_bytes,lang)})}}</span></strong></div>
      <div class="pc-volume-track" aria-hidden="true"><div :style="{width:Math.max(0,Math.min(100,(1-storageStats.volume_available_bytes/storageStats.volume_total_bytes)*100))+'%'}"></div></div>
    </div>
    <p v-else-if="storageAvailable" class="cc-help">{{t('storageVolumeUnavailable')}}</p>
    <div v-if="storageAvailable" class="storage-bar" :class="{ loading: storageStats.loading }">
      <div class="sb-inst" :style="{ width: ((storageStats.chart_instances_bytes ?? storageStats.instances_bytes ?? 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div style="background:var(--cc-chart-saves);height:100%" :style="{ width: ((storageStats.saves_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div v-for="series in [{key:'versions_bytes',color:'--cc-chart-versions'},{key:'assets_bytes',color:'--cc-chart-assets'},{key:'libraries_bytes',color:'--cc-chart-libraries'}]" :key="series.key" :style="{background:'var('+series.color+')',height:'100%',width:((storageStats[series.key]||0)/Math.max(1,storageStats.total_bytes||1)*100)+'%'}"></div>
      <div style="background:var(--cc-chart-runtime);height:100%" :style="{ width: ((storageStats.runtime_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div class="sb-cache" :style="{ width: (((storageStats.cache_bytes || 0) + (storageStats.logs_bytes || 0)) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
      <div style="background:var(--cc-chart-other);height:100%" :style="{ width: ((storageStats.other_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
    </div>
    <div v-if="storageAvailable" class="storage-legend">
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-instances)"></span> {{ t('storageInstances') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="storageStats.chart_instances_bytes ?? storageStats.instances_bytes ?? 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span v-if="storageStats.saves_bytes > 0" class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-saves)"></span> {{ t('storageSaves') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="storageStats.saves_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-versions)"></span> {{ t('storageVersions') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="storageStats.versions_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-assets)"></span> {{ t('storageAssets') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="storageStats.assets_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-libraries)"></span> {{ t('storageLibraries') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="storageStats.libraries_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-runtime)"></span> {{ t('storageRuntime') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="storageStats.runtime_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-cache)"></span> {{ t('storageLogs') }} / {{ t('storageCache') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="(storageStats.logs_bytes || 0)+(storageStats.cache_bytes || 0)" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
      <span v-if="storageStats.other_bytes > 0" class="row gap-1"><span class="sb-dot" style="background:var(--cc-chart-other)"></span> {{ t('storageOther') }} <strong class="contrast"><AnimatedCount :exact-formatter="exactBytes" :value="storageStats.other_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)" /></strong></span>
    </div>
  </SettingsGroup>

  <SettingsGroup :label="t('cacheLimitTitle')" show-label :reset-keys="['cacheLimitGb']">
    <div class="settings-toggle-row cc-form-row">
      <label for="cc-content-cache" class="cc-help">{{t('cacheLimitDesc')}}</label>
      <div class="row gap-1"><input id="cc-content-cache" data-setting-key="cacheLimitTitle" :aria-label="t('cacheLimitTitle')" class="input" style="width:5rem" type="number" min="0" max="100" step="1" :value="settings.cacheLimitGb" @change="commitNumber($event,'cacheLimitGb',cacheLimit)" @keydown.enter.prevent="commitNumber($event,'cacheLimitGb',cacheLimit)" /><span class="secondary xs">{{t('gibUnit')}}</span></div>
    </div>
    <p v-if="ctx.bandwidthError" class="cc-help" role="status">{{t('performanceBandwidthFailed')}} <button class="btn quiet sm" @click="ctx.applyDownloadBandwidth?.()">{{t('transferRetry')}}</button></p>
  </SettingsGroup>
  <SettingsGroup :label="t('cleanupTitle')" show-label data-setting-key="cleanupTitle">
    <template #help><ContextHelp topic="cache" :lang="lang"/></template>
    <div class="pc-settings-summary-row">
      <p class="cc-help">{{ t('cleanupDesc') }}</p>
      <button v-if="storageAvailable && safeCleanupBytes > 0" class="btn red-soft sm" :disabled="!tauri || isBusy || storageStats.loading || clearingCache" @click="doCleanTargets(['cache', 'logs'], 'safe')">
        <RefreshCw v-if="clearingCache && cleaningKey === 'safe'" :size="14" class="spin" />
        <Trash2 v-else :size="14" />
        {{ t('cleanSafeBtn', { size: fmtSize(safeCleanupBytes) }) }}
      </button>
    </div>
    <p v-if="!storageAvailable" class="secondary xs" role="status">{{ storageStats.loading ? t('storageScan') : storageUnavailable }}</p>
    <div v-else class="storage-cleanup-list">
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
  </SettingsGroup>

  <SettingsGroup :label="t('downloadedVersionsTitle')" show-label data-setting-key="downloadedVersionsTitle">
    <template #actions><span class="cc-group-value"><template v-if="storageAvailable"><AnimatedCount roll :reserve-digits="2" :duration="350" :value="(storageStats.downloaded_versions || []).length" :lang="lang" appear once-key="settings:downloaded-versions-count"/> · <AnimatedCount :exact-formatter="exactBytes" :value="storageStats.versions_bytes || 0" :lang="lang" :formatter="(value,target)=>formatStorageCount(value,target,lang)"/></template><template v-else>—</template></span></template>
    <p class="cc-help pc-group-intro">{{ t('downloadedVersionsDesc') }}</p>
    <p v-if="!storageAvailable" class="secondary xs" role="status">{{ storageStats.loading ? t('storageScan') : storageUnavailable }}</p>
    <div v-else-if="!(storageStats.downloaded_versions || []).length" class="cc-help pc-plain-empty" role="status">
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
  </SettingsGroup>

  <SettingsGroup v-if="(storageStats.instance_folders || []).length" :label="t('instanceFoldersTitle')" show-label data-setting-key="instanceFoldersTitle">
    <div class="pc-settings-summary-row">
      <p class="cc-help">{{ t('instanceFoldersDesc') }}</p>
      <button v-if="orphanedFolders.length" class="btn red-soft sm" :disabled="!tauri || isBusy || storageStats.loading || !!deletingOrphanId" @click="deleteOrphanedFolders(orphanedFolders.map(f => f.id))">
        <RefreshCw v-if="deletingOrphanId === 'all'" :size="14" class="spin" />
        <Trash2 v-else :size="14" />
        {{ t('cleanOrphanedBtn', { size: fmtSize(orphanedBytes) }) }}
      </button>
    </div>
    <div class="storage-ver-list">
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
  </SettingsGroup>

  <SettingsGroup :label="lang==='ru'?'Данные сборок':'Instance data'" show-label :reset-keys="['sharedData']">
    <div class="settings-toggle-row" data-setting-key="sharedDataTitle">
    <div class="grow">
      <div class="pc-help-label"><span class="bold contrast small">{{ t('sharedDataTitle') }}</span><ContextHelp topic="sharedData" :lang="lang"/></div>
      <div class="secondary xs">{{ t('sharedDataDesc') }}</div>
    </div>
    <button role="switch" :aria-label="t('sharedDataTitle')" :aria-checked="settings.sharedData !== false" class="toggle" :class="{ on: settings.sharedData !== false }" @click="settings.sharedData = settings.sharedData === false"><ControlSwitchThumb :active="!!(settings.sharedData !== false)"/></button>
  </div>
  </SettingsGroup>
  <SettingsGroup :label="t('appDirTitle')" show-label data-setting-key="appDirTitle">
    <template #help><ContextHelp topic="appDirectory" :lang="lang"/></template>
    <p class="cc-help pc-group-intro">{{ t('appDirDesc') }}</p>
    <p v-if="pendingDirectory" class="cc-help pc-pending-directory" role="status">{{ t('dirChangedMsg', { path: pendingDirectory }) }}</p>
    <div class="pc-storage-path-area">
      <div class="row gap-2 pc-storage-path-line">
        <input :value="storageStats.base_dir || '...'" :title="storageStats.base_dir||''" readonly :aria-label="t('appDirTitle')" class="input cc-path-input grow" />
        <button class="btn icon" :title="t('copyBtn')" :aria-label="t('copyBtn')" :disabled="!storageStats.base_dir" @click="copyText(storageStats.base_dir || '')"><Copy :size="15" /></button>
      </div>
      <div class="row gap-2 pc-group-actions-row">
        <button class="btn" :disabled="!tauri" @click="openFolder('')"><FolderOpen :size="16" /> {{ t('openExplorerBtn') }}</button>
        <button class="btn" :disabled="!tauri || isBusy" @click="changeAppDir"><FolderInput :size="16" /> {{ t('changeDirBtn') }}</button>
      </div>
    </div>
    <div class="pc-settings-summary-row pc-recovery-row">
      <p class="cc-help">{{ t('recoveryHelp') }}</p>
      <button class="btn sm" data-setting-key="recoveryFolder" :disabled="!tauri" @click="openFolder('recovery')"><Archive :size="14" /> {{ t('recoveryFolder') }}</button>
    </div>
  </SettingsGroup>

</template>
<div class="pc-category-reset" v-if="['appearance','workspace','navigation','effects','hotkeys'].includes(settingsTab)"><button type="button" class="btn quiet sm" @click="resetCategory">{{t('appearanceCategoryReset')}}</button></div>
</template>
