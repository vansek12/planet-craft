<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
import { ref, shallowRef, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick, defineAsyncComponent, provide } from 'vue';
import {
  Play, Compass, Library, Plus, Settings, ChevronLeft, ChevronRight, ChevronDown,
  Search, Download, Heart, Globe, Monitor, Minus, Square, X, Check,
  FolderOpen, Trash2, RefreshCw, CalendarDays, Code, Bug, BookOpen, MessageCircle,
  Scale, Box, Info, User, Server, Link as LinkIcon, ExternalLink, ArrowUpCircle, Upload, FolderInput, AlertCircle, Copy, Image as ImageIcon, Package, Camera, Archive, Palette, Sliders, MoreHorizontal, RotateCcw, PanelRight, EyeOff,
} from 'lucide-vue-next';
import { rpcDefaults, rpcActivity, visualPreferences, readVisualPreferences, accentPalette, scales, fittedScale, normalizeSettings, parseSnapshot, downloadLimit, writeLimit, cacheLimit, recommendedMemory, memory, motions, generation, redact, sessionTime, DEFAULT_ACCENT } from './preferences.js';
import {effectivePerformance,rememberWorkingPerformance,normalizedBandwidth} from './performancePreferences.js';
const InstanceContentTable = defineAsyncComponent(() => import('./InstanceContentTable.vue'));
const InstanceLogViewer = defineAsyncComponent(() => import('./InstanceLogViewer.vue'));
import {savedWallpaper} from './savedWallpaper.js';
const SavedWallpaper = defineAsyncComponent(() => import('./SavedWallpaper.vue'));
const ShotMorphViewer = defineAsyncComponent(() => import('./ShotMorphViewer.vue'));
const TasksSurface = defineAsyncComponent(() => import('./TasksSurface.vue'));
import {taskSessions,taskSummary} from './taskActivity.js';
import CommandSurface from './CommandSurface.vue';
import CommandActions from './CommandActions.vue';
import AppChromeMenu from './AppChromeMenu.vue';
import PopupMotionTransition from './ControlPopupTransition.vue';
import {hotkeyContext,matchesHotkey,chordFor,hotkeyLabels} from './hotkeys.js';
import AnimatedCount from './AnimatedCount.vue';
import {formatCompactCount,formatCount} from './animatedCount.js';
import {launchActionBlocked} from './launcherHome.js';
import TaskIndicator from './TaskIndicator.vue';
import ControlCenter from './ControlCenter.vue';
import ControlFields from './ControlFields.vue';
import {captureSettingsSession,restoreSettingsSession} from './settingsSession.js';
import {encodeControlAvatar} from './controlAvatar.js';
import {groups as settingGroups,searchSettings,settingSearchTerms,focusSetting,isTab} from './controlSchema.js';
import WorkspaceLibrary from './WorkspaceLibrary.vue';
const FriendsSurface = defineAsyncComponent(() => import('./FriendsSurface.vue'));
import WorkspaceCatalogResults from './WorkspaceCatalogResults.vue';
import {compatibleProjectVersions,projectDependencyReferences,projectHasInstall} from './projectViewModel.js';
import {filterLibraryInstances,libraryVersions, catalogMetadataKey,catalogMetadataPatch} from './workspaceModel.js';
import './shell.css';
import './desktopMaterial.css';
import './workSurfaces.css';
import './workspace.css';
import './instancePage.css';
import './dialogSurfaces.css';
import './interactionMotion.css';
import './compactChrome.css';
import './launcherHome.css';
import './commandRefinement.css';
import './personalization.css';
import {personalizationPaint,applyPersonalizationPaint} from './personalization.js';
import {createMetadataReads} from './metadataReads.js';
import {createSnapshotWrites} from './snapshotWrites.js';
import {publicSettings} from './sessionPersistence.js';
import './chromaticPlay.css';
import './launcherMotion.css';
import './workspaceImmersive.css';
import './ux.css';
import './focus.css';
import './winter.css';
import {UiButton,DialogSheet,Notification} from './uiPrimitives.js';
import {slideSelection,disposeMotionContainer,revealInteraction,cancelInteraction,captureSharedMotion,playSharedMotion,bindPointerMotion,playQuickAperture,cancelQuickAperture,prepareQuickSource,attachQuickSource,revealQuickDestination,observeQuickDestination} from './interactionMotion.js';
import {measureQuickAperture,measureMorphTarget,quickApertureTargets,validAperture} from './quickAperture.js';
import {materialQueue} from './desktopWindow.js';
import {watchNativeActivity,validNativeActivity,startupArtMayPaint} from './nativeVisibility.js';
import {ignoreCommandKey} from './commandSearch.js';
import {versionPickerOwned,canSubmitCreateName} from './formInteraction.js';
import {resolveAppearance} from './appearancePolicy.js';
import {windowFamily,familyRequests} from './windowFamily.js';
import { createPostWriteReads, boundedRead } from './postWriteReads.js';
import { remoteFeatureDefaults,cachedRemoteFeatures,mergeRemoteFeatures,remoteFeatureForSocialAction,remoteFeatureForLiveAction } from './remoteFeatures.js';
import {secureFriendsEndpoint,boundLiveIdentity,hasBoundLiveAccount,validFriendsState,sameLiveIdentity,sameFriendsCacheOwner,liveLinkMatch,validLivePack,validLivePackId,validLiveInvite,parseLegacyShare,legacyTarget,legacyPlan,normalizeLogin,liveFailureCode,liveAutoPaused,liveCanResume,mergeLiveFailure,sharedPackEnabled,normalizeInstanceSharing} from './liveSession.js';
import {resolveContentFolder} from './resolveContentFolder.js';
import {contentMutationKey,contentViewMatches,catalogSlugIndex,normalizedContentFilename,removeCatalogFile} from './contentOwnership.js';
import {uploadLocalFile} from './localFileInput.js';
import {readLaunchDependencies,beginStop,stopAttempt,restoreStopFailure} from './launchLifecycle.js';
import {observeLine,finishSession,resultLabel,supportText} from './sessionResult.js';
import {guardedInvoke,reportDiagnostic,exportDiagnosticText} from './diagnostics.js';
import GlassLens from './GlassLens.vue';
import HolidayLights from './HolidayLights.vue';
import { MESSAGES, CAT_RU, CAT_EN, HEADER_RU, HEADER_EN } from './language.js';
import { ICON_BACKGROUNDS, ICON_GLYPHS, renderIconDataUrl, randomIconPreset } from './iconEditor.js';

/* ------------------------------------------------------------------ */
/* Tauri bridge                                                        */
/* ------------------------------------------------------------------ */
const tauri = window.__TAURI__;
function diagnosticContext(){try{return {route:showSettingsModal.value?'settings':route.value?.name}}catch{return {}}}
const invoke = guardedInvoke(tauri
  ? tauri.core.invoke
  : async () => { throw new Error(t('errTauriUnavailable')); },diagnosticContext);
const subscriptions = [];
const events = new AbortController();
const listen = (event, handler) => {
  const failed=e=>{
    if(events.signal.aborted)return;
    const record=reportDiagnostic('event',e,{...diagnosticContext(),operation:event});
    notify((lang.value==='ru'?'Ошибка обработки события':'Event handling failed')+(record?' · '+record.code+' · '+record.id:''),'error',null,true);
  };
  if (tauri) tauri.event.listen(event, (...payload) => {
    if(events.signal.aborted)return;
    try{Promise.resolve(handler(...payload)).catch(failed)}catch(e){failed(e)}
  }).then(off => {
    if (events.signal.aborted) off();
    else subscriptions.push(off);
  }).catch(e => {
    reportDiagnostic('listener',e,{...diagnosticContext(),operation:event});
    if(!events.signal.aborted)notify(e,'error',null,true);
  });
};
const appWin = tauri ? tauri.window.getCurrentWindow() : null;

/* ------------------------------------------------------------------ */
/* Persistent state                                                    */
/* ------------------------------------------------------------------ */
const load = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch(e) { reportDiagnostic('storage',e,{operation:'storage-read',severity:'warning'});return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch(e) {reportDiagnostic('storage',e,{operation:'storage-write',severity:'warning'});return false;}
};

const DEFAULT_FRIENDS_SERVER = 'wss://planet-craft.onrender.com';
const ACCENT_PRESETS = ['#1bd96a', '#4f9cff', '#c78aff', '#ffa347', '#ff496e', '#22d3ee'];
const _legacySettings = load('mcl.settings', {});
const _loadedSettings = publicSettings(_legacySettings);
// Old browser previews could save sessions here. Keep non-secret preferences;
// the native snapshot is the only persistent authority for a Windows session.
if (JSON.stringify(_legacySettings) !== JSON.stringify(_loadedSettings)) save('mcl.settings', _loadedSettings);
const defaults = {
  username: 'Steve', memoryMb: 4096, javaPath: '', lang: 'ru', sharedData: true,
  accountType: 'offline', elyby: null, minimizeOnLaunch: true,
  accentColor: DEFAULT_ACCENT, theme: 'dark',
  focusOnExit: true, hideSidebar: false, skipMinorConfirm: false,
  launchOnBoot: false, compactLibrary: false, showPlaytime: false, warnThirdParty: true,
  defaultJvmArgs: '', defaultEnvVars: '', offlineAvatar: '', customAvatar: '',
  customBg: '', customBgBlur: 0, customBgDim: 35,
  friendsServer: DEFAULT_FRIENDS_SERVER, friendsToken: '',
  friendTag: '', onboarded: false, lastSeenAppVersion: '',
  pcLogin: '', pcToken: '', pcAccountEndpoint:'', pcAccountV2: false, discordRpc: true, discordClientId: '1584317941543866410', ...rpcDefaults,
  cacheLimitGb: 5, maxConcurrentDownloads: 10, maxConcurrentWrites: 50, downloadBandwidthMiB: 0,
  uiScale: 100, motion: 'system', sharePlaying: true, glassReduceTransparency: false, glassMatte: 12,
  immersiveBlurDepth: 80, immersiveBlurStrength: 28,
  telemetryLauncherStarts: false,
};
const settings = ref(normalizeSettings(defaults, _loadedSettings));
const remoteFlags=ref(cachedRemoteFeatures(load('mcl.remoteFeatures',null)));
const officialSocial=computed(()=>{try{return secureFriendsEndpoint(settings.value.friendsServer).socket===secureFriendsEndpoint(DEFAULT_FRIENDS_SERVER).socket}catch{return false}});
const remoteFeatures=computed(()=>officialSocial.value?remoteFlags.value:remoteFeatureDefaults);
const remoteFeatureEnabled=key=>!key||remoteFeatures.value[key]!==false;
let remoteFeatureLastAttempt=0,remoteFeatureInFlight=false;
// One non-blocking startup read; relevant user interactions may refresh a
// stale cached policy, but there is no keepalive or background polling.
async function refreshRemoteFeatures(explicit=false){
 if(!tauri||!diskReady||events.signal.aborted||!officialSocial.value||remoteFeatureInFlight||
    Date.now()-remoteFeatureLastAttempt<(explicit?15000:300000))return;
 remoteFeatureLastAttempt=Date.now();remoteFeatureInFlight=true;
 try{
  const result=await invoke('get_remote_features');
  if(events.signal.aborted||!officialSocial.value)return;
  const next=mergeRemoteFeatures(remoteFlags.value,result);
  if(next){remoteFlags.value=next;save('mcl.remoteFeatures',{schema:1,flags:next});}
 }catch{}finally{remoteFeatureInFlight=false;}
}
function allowRemoteFeature(key,announce=true){
 if(!key)return true;
 void refreshRemoteFeatures();
 if(remoteFeatureEnabled(key))return true;
 if(announce)notify(t('remoteFeatureUnavailable'),'info');
 return false;
}

watch(()=>personalizationPaint(settings.value),value=>applyPersonalizationPaint(document.documentElement,value),{immediate:true,flush:'pre'});
provide(hotkeyContext,computed(()=>settings.value.hotkeys));
const savedWallpaperSrc = computed(() => savedWallpaper(settings.value.customBg));
const appliedScale = ref(100);
function fitWindow() {
  appliedScale.value = fittedScale(settings.value.uiScale, window.innerWidth, window.innerHeight);
  document.documentElement.style.fontSize = (16 * appliedScale.value / 100) + 'px';
}
watch(() => settings.value.uiScale, fitWindow, { immediate: true });
const appearanceInput = ref('');
function setAccent(event) {
  const value = event.target.value.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) settings.value.accentColor = value.toLowerCase();
  event.target.value = settings.value.accentColor;
}
async function applyAppearance(reset = false) {
  let values;
  try {
    values = reset ? visualPreferences(defaults) : readVisualPreferences(appearanceInput.value);
  } catch {
    return notify(t('appearanceInvalid'), 'error');
  }
  if (!await confirmAction(t('appearanceConfirm'), t(reset ? 'appearanceReset' : 'importBtn'))) return;
  Object.assign(settings.value, values);
  appearanceInput.value = '';
  if (await persistToDisk(true)) notify(t('appearanceApplied'), 'success');
}
const colorScheme=window.matchMedia('(prefers-color-scheme: light)');
const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const slowDisplay=window.matchMedia('(update: slow)');
const reducedGlass=window.matchMedia('(prefers-reduced-transparency: reduce)');
const contrastMode=window.matchMedia('(forced-colors: active)');
const moreContrast=window.matchMedia('(prefers-contrast: more)');
const appearanceMedia=reactive({light:colorScheme.matches,reducedMotion:reducedMotion.matches,slowDisplay:slowDisplay.matches,reducedTransparency:reducedGlass.matches,moreContrast:moreContrast.matches,forcedColors:contrastMode.matches});
for(const [key,source] of Object.entries({light:colorScheme,reducedMotion,slowDisplay,reducedTransparency:reducedGlass,moreContrast,forcedColors:contrastMode}))source.addEventListener('change',()=>{appearanceMedia[key]=source.matches},{signal:events.signal});
const appearance=computed(()=>resolveAppearance(settings.value,appearanceMedia));
const resolvedTheme=computed(()=>appearance.value.theme);
const internalGlass=computed(()=>appearance.value.internalGlass);
const transparencyAllowed=computed(()=>appearance.value.transparencyAllowed);
const effectiveMotionMode=computed(()=>appearance.value.motionMode);
function applyMotion(){
 document.documentElement.dataset.motion=appearance.value.motionMode;
 document.documentElement.dataset.motionLevel=appearance.value.motionLevel;
 save('mcl.motion',settings.value.motion);
}
watch([()=>settings.value.motion,()=>appearance.value.motionMode,()=>appearance.value.motionLevel],applyMotion,{immediate:true,flush:'sync'});
const tintedLogoUrl = ref('');
const logoSource = new Image();
logoSource.src = '/logo.png';
let logoPixels, iconTimer, lastIcon, previewTimer, pendingColor;
const iconCanvas = document.createElement('canvas');
iconCanvas.width = iconCanvas.height = 64;
const iconContext = iconCanvas.getContext('2d');
async function renderTintedLogo(color, rgb) {
  if (lastIcon === color || !iconContext) return;
  if (!logoPixels) {
    try { await logoSource.decode(); } catch { return; }
    if (events.signal.aborted || pendingColor !== color) return;
    iconContext.drawImage(logoSource, 0, 0, 64, 64);
    logoPixels = iconContext.getImageData(0, 0, 64, 64).data;
  }
  const [r, g, b] = rgb;
  const d = logoPixels.slice();
  for (let i = 0; i < d.length; i += 4) {
    const pr = d[i], pg = d[i + 1], pb = d[i + 2], pa = d[i + 3];
    if (pa === 0) continue;
    if (pg > pr + 18 && pg > pb + 18) {
      const k = Math.min(1, pg / 217);
      const base = Math.max(pr, pb);
      d[i] = Math.min(255, Math.round(base + (r - base) * k));
      d[i + 1] = Math.min(255, Math.round(base + (g - base) * k));
      d[i + 2] = Math.min(255, Math.round(base + (b - base) * k));
      if (pg < 45) d[i + 3] = Math.round(pa * Math.max(0, (pg - 16) / 29));
    } else {
      const mx = Math.max(pr, pg, pb);
      if (mx < 45) d[i + 3] = 0;
    }
  }
  iconContext.putImageData(new ImageData(d, 64, 64), 0, 0);
  tintedLogoUrl.value = iconCanvas.toDataURL();
  lastIcon = color;
  if (tauri) invoke('set_window_icon', new Uint8Array(d.buffer)).catch(() => { lastIcon = null; });
}
function previewAccent(event) {
  const hex = event.target.value;
  event.target.parentElement.style.backgroundColor = hex;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => applyAccent(hex, true), 65);
}
function commitAccent(event) {
  clearTimeout(previewTimer);
  if (settings.value.accentColor === event.target.value) applyAccent(event.target.value);
  else settings.value.accentColor = event.target.value;
}
function applyAccent(hex, preview = false) {
  const {color:c,rgb:[r,g,b],foreground}=preview?accentPalette(hex,!appearance.value.dark,appearance.value.accentBackdrop):appearance.value.accent;
  const root = document.documentElement.style;
  root.setProperty('--color-brand', c);
  root.setProperty('--color-accent-contrast', foreground);
  root.setProperty('--color-brand-highlight', `rgba(${r}, ${g}, ${b}, 0.2)`);
  root.setProperty('--color-brand-shadow', `rgba(${r}, ${g}, ${b}, 0.6)`);
  if (preview) return;
  clearTimeout(previewTimer);
  clearTimeout(iconTimer);
  pendingColor=c;
  // The splash cache is not the authoritative snapshot: keep the raw committed choice now.
  save('mcl.splash',{theme:settings.value.theme==='seasonal'?settings.value.seasonalBaseTheme:settings.value.theme,accent:settings.value.accentColor,cornerRadius:settings.value.windowCornerRadius??30});
  iconTimer=setTimeout(()=>{
    renderTintedLogo(c, [r, g, b]);
  }, 280);
}
function applyTheme(){
 const root=document.documentElement,p=appearance.value;
 root.dataset.theme=p.theme;
 root.dataset.themeChoice=p.selectedTheme;
 root.dataset.color=p.dark?'dark':'light';
 root.style.colorScheme=appearanceMedia.forcedColors?'light dark':p.dark?'dark':'light';
 applyAccent(settings.value.accentColor);
}
watch([()=>appearance.value.selectedTheme,resolvedTheme,()=>appearance.value.dark,()=>settings.value.accentColor,()=>appearance.value.accent.color,()=>appearanceMedia.forcedColors],applyTheme,{immediate:true,flush:'sync'});
watch(()=>settings.value.windowCornerRadius, radius=>{
  document.documentElement.dataset.cornerRadius=String(radius??30);
  save('mcl.splash',{theme:settings.value.theme==='seasonal'?settings.value.seasonalBaseTheme:settings.value.theme,accent:settings.value.accentColor,cornerRadius:radius??30});
},{immediate:true,flush:'sync'});
const glassMatte=computed(()=>appearance.value.glassMatte);
const glassOpacity=computed(()=>appearance.value.glassOpacity);
watch([internalGlass,transparencyAllowed,glassOpacity,()=>settings.value.glassReduceTransparency,()=>settings.value.immersiveBlurDepth,()=>settings.value.immersiveBlurStrength],()=>{
 const root=document.documentElement;
 root.dataset.pcInternalGlass=String(internalGlass.value);
 root.dataset.transparency=transparencyAllowed.value?'on':'off'; root.dataset.pcContentReduceTransparency=String(!!settings.value.glassReduceTransparency);root.dataset.pcImmersiveBlurDepth=String(settings.value.immersiveBlurDepth??80);root.dataset.pcImmersiveBlurStrength=String(settings.value.immersiveBlurStrength??28);
 root.style.setProperty('--glass-matte',String(glassOpacity.value));
},{immediate:true,flush:'sync'});
const showSettingsModal = ref(false);
const settingsTab = ref('appearance');
const appVersion = ref('');
const settingsQuery = ref('');
const settingsResults = computed(() => searchSettings(settingsQuery.value,settings.value));
let settingRevealTicket=0;
async function revealSetting(item) {
  if(!item||!isTab(item.tab)||!showSettingsModal.value)return;
  const ticket=++settingRevealTicket;
  settingsTab.value=item.tab;settingsQuery.value='';
  if(item.tab==='java'){try{await import('./ControlPerformance.vue')}catch(e){if(ticket===settingRevealTicket)notify(e,'error');return;}}
  // Lazy component resolution may complete before Vue replaces its loading
  // vnode. Retry only until the actual searchable control is mounted, bounded
  // by a short deadline and cancelled by navigation/newer reveal.
  for(let n=0;n<(item.tab==='java'?40:1);n++){
    await nextTick();
    if(ticket!==settingRevealTicket||!showSettingsModal.value||settingsTab.value!==item.tab)return;
    if(focusSetting(item.tab,item.key,t))return;
    if(item.tab==='java')await new Promise(resolve=>setTimeout(resolve,16));
  }
}
watch(settingsTab,()=>{settingsQuery.value=''});
const storageError = ref('');
const pendingDirectory = ref('');
const safety = ref(null);
function confirmAction(message, action) {
  if (safety.value) return Promise.resolve(false);
  return new Promise(resolve => { safety.value = { message, action, resolve }; });
}
function decide(accepted) {
  safety.value?.resolve(accepted);
  safety.value = null;
}
function reportRemoval(result, message) {
  const details = result.errors || [];
  notify(message + (details.length ? ' · ' + t('partialFailure', { n: details.length }) + ' ' + details[0] : ''),
    details.length ? 'error' : 'success');
}
const storageStats = ref({
  base_dir: '',
  instances_bytes: 0,
  saves_bytes: 0,
  versions_bytes: 0,
  assets_bytes: 0,
  libraries_bytes: 0,
  runtime_bytes: 0,
  cache_bytes: 0,
  logs_bytes: 0,
  other_bytes: 0,
  total_bytes: 0,
  downloaded_versions: [],
  instance_folders: [],
  loading: false,
});
const deletingVersionId = ref('');
const cleaningKey = ref('');
const cleanupOptions = computed(() => [
  { key: 'cache', label: t('cleanupOptCache'), bytes: storageStats.value.cache_bytes || 0, hint: '' },
  { key: 'logs', label: t('cleanupOptLogs'), bytes: storageStats.value.logs_bytes || 0, hint: '' },
  { key: 'assets', label: t('cleanupOptAssets'), bytes: storageStats.value.assets_bytes || 0, hint: t('cleanupRedownloadHint') },
  { key: 'libraries', label: t('cleanupOptLibraries'), bytes: storageStats.value.libraries_bytes || 0, hint: t('cleanupRedownloadHint') },
  { key: 'runtime', label: t('cleanupOptRuntime'), bytes: storageStats.value.runtime_bytes || 0, hint: t('cleanupRedownloadHint') },
]);
const safeCleanupBytes = computed(() => (storageStats.value.cache_bytes || 0) + (storageStats.value.logs_bytes || 0));
const orphanedFolders = computed(() => (storageStats.value.instance_folders || []).filter(f => f.orphaned));
const orphanedBytes = computed(() => orphanedFolders.value.reduce((s, f) => s + (f.size_bytes || 0), 0));
const deletingOrphanId = ref('');
async function deleteOrphanedFolders(ids) {
  if (!tauri || !ids.length || deletingOrphanId.value) return;
  if (isBusy.value || !await confirmAction(t('recoverPrompt', { n: ids.length }), t('recoverMove'))) return;
  if (!await persistToDisk(true)) return;
  deletingOrphanId.value = ids.length === 1 ? ids[0] : 'all';
  try {
    await invoke('delete_orphaned_instances', { ids });
    notify(t('recoverDone'), 'success');
    await loadStorageStats();
  } catch (e) {
    notify(String(e), 'error');
  } finally {
    deletingOrphanId.value = '';
  }
}
async function loadStorageStats() {
  if (!tauri || storageStats.value.loading) return;
  storageError.value = '';
  storageStats.value.loading = true;
  try {
    const res = await invoke('get_storage_stats');
    storageStats.value = { ...res, loading: false };
  } catch (e) {
    storageError.value = String(e);
    storageStats.value.loading = false;
  }
}
const bootPending = ref(false);
async function syncLaunchOnBoot() {
  if (!tauri || bootPending.value) return;
  bootPending.value = true;
  try { settings.value.launchOnBoot = Boolean(await invoke('get_launch_on_boot')); }
  catch (e) { notify(e, 'error'); }
  finally { bootPending.value = false; }
}
async function toggleLaunchOnBoot() {
  if (!tauri || bootPending.value) return;
  bootPending.value = true;
  const next = !settings.value.launchOnBoot;
  try {
    await invoke('set_launch_on_boot', { enabled: next });
    settings.value.launchOnBoot = next;
  } catch (e) { notify(e, 'error'); }
  finally { bootPending.value = false; }
}
// Settings is a mode of this HWND, not a second application and not a
// destructive route change. Keep the underlying live view and its DOM mounted.
const settingsGeometryPending=ref(false),settingsHomeVisible=ref(false);
let settingsEntry=null,settingsSequence=0,settingsBackPending=null;
function clearSettingsMorph(){settingsBackPending?.record?.stop();settingsBackPending=null;settingsHomeVisible.value=false;}
function leaveSettingsFrame(el,done){
 // A teleported select/picker must unmount with its owner immediately, not
 // remain over a new route. Only an otherwise quiet settings pane is retained.
 if(!settingsBackPending||document.querySelector('.cc-select-menu,.cc-color-pop')){done();return;}
 settingsBackPending.record=prepareQuickSource(el,done,{rect:settingsBackPending.box});
}
async function openSettings(tab='appearance',settingKey=null,anchor=null){
 tab=isTab(tab)?tab:'appearance';
 if(tab==='profile')void refreshRemoteFeatures();
 if(showSettingsModal.value){
  settingsTab.value=tab;
  if(settingKey)await revealSetting({tab,key:settingKey});
  return;
 }
 const ticket=++settingsSequence,epoch=interactionEpoch;
 const view=launcherShell.value;
 clearSettingsMorph();
 const aperture=route.value.name==='home'&&validAperture(anchor,'settings')&&playQuickAperture(view,anchor);
 settingsHomeVisible.value=!!aperture;
 settingsEntry={session:captureSettingsSession(view),route:route.value,apertureKey:aperture?'settings':null};
 if(viewportRef.value)viewPositions.set(viewKey(route.value),viewportRef.value.scrollTop);
 if(aperture){
  const contents=view?.querySelector('.contents');
  if(contents)attachQuickSource(view,prepareQuickSource(contents,()=>{settingsHomeVisible.value=false;},{retain:true}));
  else settingsHomeVisible.value=false;
 }
 const shared=aperture?null:captureSharedMotion(viewportRef.value,{keys:['workspace-search']});
 closeChromeMenus();commandOpen.value=false;
 settingsTab.value=tab;settingsQuery.value='';
 settingsGeometryPending.value=true;
 showSettingsModal.value=true;
 const chrome=appWin?.label==='main'?requestFamily('settings'):undefined;
 await nextTick();
 if(ticket!==settingsSequence||!showSettingsModal.value)return;
 if(aperture){revealQuickDestination(view,view?.querySelector('.cc-frame'));revealQuickDestination(view,view?.querySelector('.titlebar'));}
 if(settingKey)await revealSetting({tab,key:settingKey});
 await chrome;
 if(ticket!==settingsSequence||!showSettingsModal.value||events.signal.aborted)return;
 settingsGeometryPending.value=false;
 const pane=launcherShell.value?.querySelector('.cc-frame');
 // Mount and keyboard input are immediate; morph only from real geometry if still current.
 if(shared?.anchors?.length&&interactionEpoch===epoch&&pane?.isConnected)playSharedMotion(shared,pane);
}
async function closeSettings(){
 if(!showSettingsModal.value)return;
 const ticket=++settingsSequence,entry=settingsEntry,epoch=interactionEpoch;
 cancelQuickAperture(launcherShell.value);clearSettingsMorph();
 const reverse=entry?.apertureKey&&entry.route===route.value&&route.value.name==='home'?{ticket,record:null,box:launcherShell.value?.querySelector('.cc-frame')?.getBoundingClientRect()}:null;
 settingsBackPending=reverse;
 const shared=entry?.apertureKey?null:captureSharedMotion(launcherShell.value?.querySelector('.cc-frame'),{keys:['workspace-search']});
 settingsEntry=null;++settingRevealTicket;
 settingsGeometryPending.value=true;showSettingsModal.value=false;
 const chrome=appWin?.label==='main'?requestFamily(familyKey(route.value.name)):undefined;
 await nextTick();
 if(ticket!==settingsSequence||showSettingsModal.value||events.signal.aborted){reverse?.record?.stop();if(settingsBackPending===reverse)settingsBackPending=null;return;}
 if(!restoreSettingsSession(entry?.session)&&route.value.name==='home')homeSurface.value?.focusSearch();
 if(reverse&&epoch===interactionEpoch){
  const to=measureQuickAperture(launcherShell.value,entry.apertureKey);
  if(to&&playQuickAperture(launcherShell.value,to,{reverse:true})){
   attachQuickSource(launcherShell.value,reverse.record);
   revealQuickDestination(launcherShell.value,viewportRef.value?.querySelector('.cmd-surface:not([inert])'));
  }else reverse.record?.stop();
 }else reverse?.record?.stop();
 if(settingsBackPending===reverse)settingsBackPending=null;
 await chrome;
 if(ticket!==settingsSequence||showSettingsModal.value||events.signal.aborted)return;
 settingsGeometryPending.value=false;
 if(entry?.route===route.value&&interactionEpoch===epoch){restoreSettingsSession(entry.session,{focus:false});if(shared?.anchors?.length&&viewportRef.value)playSharedMotion(shared,viewportRef.value); }
}
function abandonSettings(){
 if(!showSettingsModal.value)return;
 cancelQuickAperture(launcherShell.value);clearSettingsMorph();
 ++settingsSequence;++settingRevealTicket;settingsEntry=null;settingsGeometryPending.value=false;showSettingsModal.value=false;
}
watch([showSettingsModal, settingsTab], ([open, tab]) => {
  if (!open) { settingsQuery.value = ''; appearanceInput.value = ''; return; }
  if (tab === 'resources') loadStorageStats();
  if (tab === 'behavior') syncLaunchOnBoot();
});
const activeUsername = computed(() =>
  settings.value.accountType === 'elyby' && settings.value.elyby?.username
    ? settings.value.elyby.username
    : (settings.value.username || 'Steve'));
const isPcSignedIn = computed(() => hasBoundLiveAccount(settings.value));
const friendHandle = computed(() => isPcSignedIn.value ? `@${settings.value.pcLogin}` : '');
const onboardNick = ref(settings.value.username || 'Steve');
function completeOnboarding() {
  const clean = (onboardNick.value || '').trim().replace(/[^\w\-]/g, '').slice(0, 16) || 'Steve';
  settings.value.username = clean;
  onboardNick.value = clean;
  settings.value.onboarded = true;
}
const showAccountModal = ref(false);
const elyForm = ref({ login: '', password: '', totp: '', loading: false, error: '' });
const skinBust = ref(0);
const OFFLINE_AVATARS = ['', 'Alex', 'MHF_Creeper', 'MHF_Enderman', 'MHF_Villager', 'MHF_Slime', 'MHF_Blaze', 'Notch'];
const offlineAvatarUrl = computed(() => {
  const name = settings.value.offlineAvatar || activeUsername.value;
  return `https://mc-heads.net/avatar/${encodeURIComponent(name)}/64`;
});
const unavailableAvatar = ref('');
let avatarGeneration=0;
const avatarBusy=ref(false);
const pendingAvatarWork=new Set();
function resetCustomAvatar(){if(closing)return;++avatarGeneration;avatarBusy.value=false;settings.value.customAvatar='';}
function onCustomAvatarSelected(e){
 const input=e.target,file=input?.files?.[0];if(input)input.value='';
 if(!file||closing)return;
 const generation=++avatarGeneration;avatarBusy.value=true;
 const task=encodeControlAvatar(file).then(image=>{
  if(generation!==avatarGeneration||events.signal.aborted)return;
  settings.value.customAvatar=image;
 }).catch(error=>{
  if(generation===avatarGeneration&&!events.signal.aborted)notify(t('customBgInvalid')+(error?.code?' ('+error.code+')':''),'error');
 }).finally(()=>{pendingAvatarWork.delete(task);if(generation===avatarGeneration)avatarBusy.value=false;});
 pendingAvatarWork.add(task);return task;
}
async function settleAvatarWork(){while(pendingAvatarWork.size)await Promise.allSettled([...pendingAvatarWork]);}
function refreshProfileAvatar() {
  if (settings.value.accountType === 'elyby') {
    skinBust.value++;
  } else {
    const idx = OFFLINE_AVATARS.indexOf(settings.value.offlineAvatar || '');
    settings.value.offlineAvatar = OFFLINE_AVATARS[(idx + 1) % OFFLINE_AVATARS.length];
  }
}
const elySkinUrl = computed(() => {
  if (settings.value.accountType !== 'elyby' || !settings.value.elyby?.username) return '';
  return `https://skinsystem.ely.by/skins/${encodeURIComponent(settings.value.elyby.username)}.png?t=${skinBust.value}`;
});
// The Home avatar represents the actual game identity used by launch_instance.
 // Planet Craft social sign-in is shown separately; no account/token store is added.
const homeAccount=computed(()=>{
 const s=settings.value,ely=s.accountType==='elyby'&&!!s.elyby?.username&&!!s.elyby?.accessToken;
 const name=activeUsername.value,provider=ely?'elyby':'offline';
 return {key:provider+':'+name,name,friendCount:friendsState.value.friends.length,friendsHere:friendsStatus.value==='online'?friendsState.value.friends.filter(f=>f.online).length:null,avatar:s.customAvatar||(ely?elySkinUrl.value:offlineAvatarUrl.value),
   avatarKind:!s.customAvatar&&ely?'skin':'image',
   providerLabel:ely?'Ely.by':(lang.value==='ru'?'Локальный аккаунт':'Local account'),
   authenticated:ely,socialLabel:isPcSignedIn.value?'@'+s.pcLogin:''};
});
async function doElybyLogin() {
  elyForm.value.error = '';
  elyForm.value.loading = true;
  try {
    const res = await invoke('elyby_login', {
      login: elyForm.value.login,
      password: elyForm.value.password,
      totp: elyForm.value.totp || null,
    });
    settings.value.elyby = {
      username: res.username,
      uuid: res.uuid,
      accessToken: res.access_token,
      clientToken: res.client_token,
    };
    settings.value.accountType = 'elyby';
    elyForm.value.password = '';
    elyForm.value.totp = '';
    skinBust.value++;
    notify(t('elybyLoggedIn', { name: res.username }), 'success');
  } catch (e) {
    elyForm.value.error = String(e);
  } finally {
    elyForm.value.loading = false;
  }
}
function signOutElyby() {
  settings.value.elyby = null;
  settings.value.accountType = 'offline';
}
const lang = computed(() => (settings.value.lang === 'en' ? 'en' : 'ru'));

watch(lang, value => { document.documentElement.lang = value; }, { immediate: true });
function t(key, vars = {}) {
  const dict = MESSAGES[lang.value] || MESSAGES.ru;
  let str = dict[key] ?? MESSAGES.ru[key] ?? key;
  for (const [k, v] of Object.entries(vars)) str = str.replaceAll(`{${k}}`, String(v));
  return str;
}

const localInstances = load('mcl.instances', []);
const instances = ref(Array.isArray(localInstances) ? localInstances.filter(i => i?.id && typeof i.name === 'string').map(normalizeInstanceSharing) : []);
const PALETTE = ['#1bd96a', '#4f9cff', '#c78aff', '#ffa347', '#ff496e', '#42e686', '#facc15', '#90c4ff'];
const newId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const colorFor = (id) => PALETTE[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

if (!instances.value.length && !load('mcl.seeded', false)) {
  const id = newId();
  instances.value.push({
    id, name: t('myInstanceDefault'), version: '1.21.4', loader: 'fabric',
    created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
  });
  save('mcl.seeded', true);
}
const localServers = load('mcl.servers', []);
const pinnedServers = ref(Array.isArray(localServers) ? localServers.filter(Boolean) : []);
const activeServerModal = ref(null);
let diskReady = false;
const homeDataReady=ref(false);
let saveDiskTimer = null;
let updateCheckTimer = null;
const hydrationError = ref('');
const recoveryDirectory=ref(''),recoveryBusy=ref(false),recoveryDone=ref(false);
const rootUnavailable=computed(()=>String(hydrationError.value).startsWith('ROOT_UNAVAILABLE'));
async function pickRecoveryDirectory(){
 if(!rootUnavailable.value||recoveryBusy.value||recoveryDone.value||!tauri)return;
 recoveryBusy.value=true;try{const picked=await invoke('pick_app_dir');if(picked)recoveryDirectory.value=picked;}catch(e){notify(e,'error');}finally{recoveryBusy.value=false;}
}
async function confirmRecoveryDirectory(){
 const path=recoveryDirectory.value;
 if(!rootUnavailable.value||!path||recoveryBusy.value||recoveryDone.value)return;
 recoveryBusy.value=true;try{const saved=await invoke('set_app_dir',{path});pendingDirectory.value=saved;recoveryDone.value=true;recoveryDirectory.value='';}catch(e){notify(e,'error');}finally{recoveryBusy.value=false;}
}
const snapshotWrites=createSnapshotWrites({
  capture(){
    const data={settings:normalizeSettings(defaults,settings.value),instances:instances.value,selectedId:selectedId.value,servers:pinnedServers.value};
    return {data,json:JSON.stringify(data)};
  },
  async write({data,json}){
    if(tauri)await invoke('save_launcher_data',{json});
    else if(!Object.entries(data).every(([key,value])=>save('mcl.'+(key==='selectedId'?'selected':key),key==='settings'?publicSettings(value):value)))throw new Error('localStorage');
  },
  onError(e){notify(String(e).includes('STALE_SETTINGS')?t('staleSettings'):t('saveFailed',{error:String(e)}),'error','persistence');}
});
function persistToDisk(immediate = false) {
  if(!diskReady)return Promise.resolve(false);
  clearTimeout(saveDiskTimer);
  if(!immediate){saveDiskTimer=setTimeout(()=>persistToDisk(true),200);return;}
  return snapshotWrites.request();
}
async function hydrateFromDisk() {
  if (!tauri) { diskReady = true; return; }
  try {
    // Only read-only hydration may time out. A late reply cannot mutate data or enable writes.
    const raw = await boundedRead(invoke('load_launcher_data'),t('hydrateFailed',{error:'Read timeout'}),30000);
    if (raw) {
      const data = parseSnapshot(raw, defaults);
      settings.value = data.settings;
      if (!data.settings.onboarded) onboardNick.value = data.settings.username;
      instances.value = data.instances;
      selectedId.value = data.selectedId;
      targetId.value = data.selectedId;
      pinnedServers.value = data.servers;
      snapshotWrites.remember(raw);
    }
  } catch (e) {
    reportDiagnostic('storage',e,{operation:'hydrate'});
    hydrationError.value = safeLog(e);
    return;
  }
  if (!settings.value.pcAccountV2 && !settings.value.pcToken && !settings.value.friendsToken) {
    settings.value.pcLogin = '';
    settings.value.pcToken = '';
    settings.value.friendsToken = '';
    settings.value.friendTag = '';
    settings.value.pcAccountV2 = true;
    try { localStorage.removeItem('mcl.friends'); } catch {}
  }
  diskReady = true;
  if (appVersion.value) checkPostUpdateChangelog(appVersion.value);
  if (!events.signal.aborted) updateCheckTimer = setTimeout(() => checkAppUpdate(false), 1800);
  if (!selectedId.value && instances.value[0]) selectedId.value = instances.value[0].id;
  if (!targetId.value) targetId.value = selectedId.value;
  persistToDisk(true);
}
watch(settings, () => persistToDisk(), { deep: true });
// Hydrated preference only; one serialized update for the latest committed
// bandwidth value, never a polling loop or an out-of-order native write.
const bandwidthApplied=ref(null),bandwidthError=ref('');
let bandwidthDesired=null,bandwidthRunning=false;
const bandwidthKey=v=>v?`${v.mib}:${v.concurrency}:${v.maxWrites}:${v.cacheGib}`:'';
async function applyDownloadBandwidth(mib=settings.value.downloadBandwidthMiB,concurrency=settings.value.maxConcurrentDownloads,maxWrites=settings.value.maxConcurrentWrites,cacheGib=settings.value.cacheLimitGb){
 if(!tauri||!diskReady||events.signal.aborted)return;
 bandwidthDesired={mib:normalizedBandwidth(mib),concurrency:downloadLimit(concurrency),maxWrites:writeLimit(maxWrites),cacheGib:cacheLimit(cacheGib)};
 if(bandwidthRunning)return;
 bandwidthRunning=true;
 try{
  while(!events.signal.aborted&&(bandwidthError.value||bandwidthKey(bandwidthDesired)!==bandwidthKey(bandwidthApplied.value))){
   const target=bandwidthDesired;
   try{await invoke('set_download_bandwidth',target);bandwidthApplied.value=target;bandwidthError.value='';}
   catch(e){bandwidthError.value=safeLog(e);if(bandwidthKey(bandwidthDesired)===bandwidthKey(target))break;}
  }
 }finally{bandwidthRunning=false;}
}
watch([homeDataReady,()=>settings.value.downloadBandwidthMiB,()=>settings.value.maxConcurrentDownloads,()=>settings.value.maxConcurrentWrites,()=>settings.value.cacheLimitGb],([ready,...limits])=>{if(ready)void applyDownloadBandwidth(...limits)},{flush:'post'});

watch(instances, () => persistToDisk(), { deep: true });
watch(pinnedServers, () => persistToDisk(), { deep: true });

/* ------------------------------------------------------------------ */
/* Navigation (history stack)                                          */
/* ------------------------------------------------------------------ */
const route = ref({ name: 'home' });
const hist = ref([{ name: 'home' }]);
const histIdx = ref(0);
const viewportRef = ref(null);
const viewDirection=ref(1);
let pendingScroll=null,routeTicket=0,sharedPending=null,interactionEpoch=0;
// History links remember only which actual Home row was used, not stale
// rectangles or native geometry. Back re-measures the row after Home mounts.
const quickRouteLinks=new Map();let apertureRouteTicket=-1,pendingApertureBack=null;
for(const name of ['pointerdown','keydown','wheel'])window.addEventListener(name,()=>{++interactionEpoch},{capture:true,passive:true,signal:events.signal});
function visualRoute(name){return name==='browse'?'catalog':name}
function routeSharedScope(next){
 const from=route.value,root=viewportRef.value;
 if(!root||showSettingsModal.value)return null;
 const target=next.name==='instance'||next.name==='project'?next:from.name==='instance'||from.name==='project'?from:null;
 const prefix=target?(target.name==='instance'?'instance:'+target.id+':':'project:'+target.slug+':'):(next.name==='tasks'||from.name==='tasks')?'tasks:':null;
 if(!prefix)return null;
 // Prefer the visible inspector of precisely this build/project to a second copy in its list.
 const matching=[...root.querySelectorAll('[data-pc-shared]')].filter(el=>el.dataset.pcShared.startsWith(prefix)&&el.getClientRects().length&&!el.closest('[inert]'));
 const pointed=document.activeElement?.closest?.('[data-motion-key]');
 const selected=matching.find(el=>pointed?.contains(el))||matching.find(el=>el.closest('.lib-detail,.ws-detail'))||matching[0];
 const scope=selected?.closest('.lib-detail,.ws-detail,.lib-item,.ws-row,.cmd-row,.inst-header,.project-name,.task-indicator,.ts-head')||root;
 const snapshot=captureSharedMotion(scope,{prefix});
 return snapshot?.anchors?.length?snapshot:null;
}
async function playRouteShared(el){
 const pending=sharedPending;
 if(!pending||pending.ticket!==routeTicket||pending.epoch!==interactionEpoch||!el?.isConnected||!viewportRef.value?.contains(el))return false;
 if(Date.now()-pending.snapshot.capturedAt>700){sharedPending=null;return false;}
 const available=[...el.querySelectorAll('[data-pc-shared]')].some(node=>pending.snapshot.anchors.some(a=>a.key===node.dataset.pcShared));
 if(!available){if(route.value.name!=='project'){sharedPending=null;revealInteraction(el,'page',{direction:viewDirection.value,view:visualRoute(route.value.name)});}return false;}
 // The shared HWND never moves on navigation. Start content motion without waiting for native chrome.
 if(sharedPending!==pending||pending.ticket!==routeTicket||pending.epoch!==interactionEpoch||Date.now()-pending.snapshot.capturedAt>700||!el.isConnected||events.signal.aborted)return false;
 sharedPending=null;
 const played=playSharedMotion(pending.snapshot,el);
 if(!played?.length)revealInteraction(el,'page',{direction:viewDirection.value,view:visualRoute(route.value.name)});
 else if(route.value.name==='tasks')revealInteraction(el.querySelector('.ts-body'),'page',{direction:viewDirection.value,view:'tasks'});
 return true;
}
function enterPage(el){
 restorePendingViewport();
 if(pendingApertureBack?.ticket===routeTicket&&route.value.name==='home'){
  const back=pendingApertureBack;pendingApertureBack=null;
  if(back.epoch===interactionEpoch){
   const anchor=measureQuickAperture(launcherShell.value,back.key);
   if(anchor&&playQuickAperture(launcherShell.value,anchor,{reverse:true})){
    apertureRouteTicket=routeTicket;attachQuickSource(launcherShell.value,back.source);revealQuickDestination(launcherShell.value,el);return;
   }
  }
  back.source?.stop();
 }
 if(apertureRouteTicket===routeTicket){revealQuickDestination(launcherShell.value,el);return;}
 if(sharedPending?.ticket===routeTicket){void playRouteShared(el);return;}
 revealInteraction(el,'page',{direction:viewDirection.value,view:visualRoute(route.value.name)});
}
function leavePage(el,done){
 cancelInteraction(el);
 if(apertureRouteTicket===routeTicket){attachQuickSource(launcherShell.value,prepareQuickSource(el,done));return;}
 if(pendingApertureBack?.ticket===routeTicket){pendingApertureBack.source?.stop();pendingApertureBack.source=prepareQuickSource(el,done,{rect:pendingApertureBack.box});return;}
 el.inert=true;done();
}

function go(name, params = {},anchor=null) {
  if(name==='settings'){void openSettings(params.tab,params.settingKey,anchor);return;}
  if (name===route.value.name && Object.entries(params).every(([k,v])=>v===route.value[k])) {if(showSettingsModal.value)void closeSettings();return;}
  const wasSettings=showSettingsModal.value,from=histIdx.value,link=quickRouteLinks.get(from);
  const reverseKey=name==='home'&&link?.target===route.value.name?link.key:null;
  const quick=route.value.name==='home'&&!wasSettings&&validAperture(anchor)&&quickApertureTargets[anchor.key]===name?anchor:null;
  abandonSettings();
  const r = { name, ...params };
  for(const k of quickRouteLinks.keys())if(k>from)quickRouteLinks.delete(k);
  hist.value = hist.value.slice(0, from + 1);
  hist.value.push(r);
  histIdx.value = hist.value.length - 1;
  if(quick)quickRouteLinks.set(histIdx.value,{key:quick.key,target:name,homeIndex:from});
  applyRoute(r,1,wasSettings,{anchor:quick,reverseKey});
}
function back() {
 if(showSettingsModal.value){void closeSettings();return;}
 if(route.value.name==='browse'&&catalogResults.value?.backToResults())return;
 if(histIdx.value>0){
  const from=histIdx.value,link=quickRouteLinks.get(from),next=hist.value[from-1];
  histIdx.value--;
  applyRoute(next,-1,false,{reverseKey:link?.homeIndex===histIdx.value&&next.name==='home'&&link.target===route.value.name?link.key:null});
 }
}
function forward() {
 if(showSettingsModal.value){void closeSettings();return;}
 if(histIdx.value<hist.value.length-1){
  const link=quickRouteLinks.get(histIdx.value+1),next=hist.value[histIdx.value+1];
  const anchor=route.value.name==='home'&&link?.homeIndex===histIdx.value&&link.target===next.name?measureQuickAperture(launcherShell.value,link.key):null;
  histIdx.value++;
  applyRoute(next,1,false,{anchor});
 }
}
const viewPositions = new Map();
const viewKey = r => JSON.stringify([r.name,r.id||'',r.slug||'',r.tab||'']);
function restoreViewport() { if (viewportRef.value) viewportRef.value.scrollTo({top:viewPositions.get(viewKey(route.value))||0,behavior:'instant'}); }
function restorePendingViewport(){const p=pendingScroll;if(!p||p.ticket!==routeTicket||p.key!==viewKey(route.value)||!viewportRef.value?.firstElementChild)return;pendingScroll=null;restoreViewport()}
function applyRoute(r,direction=1,skipSave=false,quick={}) {
  if(r.name==='friends'||(r.name==='instance'&&r.tab==='options'))void refreshRemoteFeatures();
  viewDirection.value=direction;
  cancelQuickAperture(launcherShell.value);clearSettingsMorph();pendingApertureBack?.source?.stop();apertureRouteTicket=-1;pendingApertureBack=null;
  const ticket=++routeTicket;
  if(quick.anchor&&playQuickAperture(launcherShell.value,quick.anchor)){
    apertureRouteTicket=ticket;
    observeQuickDestination(launcherShell.value,viewportRef.value,viewportRef.value?.firstElementChild);
  }
  if(quick.reverseKey&&r.name==='home')pendingApertureBack={ticket,key:quick.reverseKey,epoch:interactionEpoch,box:[...viewportRef.value?.children||[]].find(el=>!el.inert)?.getBoundingClientRect()};
  const snapshot=apertureRouteTicket===ticket||pendingApertureBack?null:routeSharedScope(r);
  sharedPending=snapshot?{snapshot,ticket,epoch:interactionEpoch}:null;
  pendingScroll={ticket,key:viewKey(r)};
  if (viewportRef.value && !showSettingsModal.value && !skipSave) viewPositions.set(viewKey(route.value),viewportRef.value.scrollTop);
  contextPanelOpen.value=r.name==='project' && window.matchMedia('(min-width:1120px)').matches && !settings.value.hideSidebar;
  route.value = r;
  if (r.name === 'project') {
    Promise.resolve(loadProject(r.slug)).then(()=>nextTick()).then(()=>{if(ticket===routeTicket&&!events.signal.aborted&&sharedPending)void playRouteShared(viewportRef.value?.firstElementChild)}).catch(()=>{});
  }
  if (r.name === 'browse') ensureBrowse();
  if (r.name === 'instance') { versionDirty.value = false; updatesList.value = []; incompatibleList.value = []; missingDeps.value = []; instTab.value = r.tab || 'content'; const ri = instById(r.id); if (instTab.value === 'content') { refreshContent(); scanInstalled(ri); checkUpdates(ri); checkMissingDeps(ri); } if (instTab.value === 'worlds') loadWorldsAndShots(ri); if(instTab.value==='options'&&ri)loadMcVersions(ri.loader); }
  nextTick(()=>{if(ticket===routeTicket){restorePendingViewport();if(apertureRouteTicket===ticket&&r.name!=='home')revealQuickDestination(launcherShell.value,launcherShell.value?.querySelector('.titlebar'));}});
}

/* ------------------------------------------------------------------ */
/* Global status / toasts / progress                                   */
/* ------------------------------------------------------------------ */
const customStatus = ref('');
const launches = reactive(Object.create(null));
const activeIds = computed(() => Object.keys(launches));
const ux = (ru,en) => lang.value==='ru'?ru:en;
const lastSessions = reactive(Object.create(null));
const phaseLabel = id => {
  const s = launches[id] || lastSessions[id];
  if (!s) return '';
  const meter = progress.value;
  if (s.phase==='preparing' && meter.operation===s.operation && meter.stage!=='done' && meter.total>0)
    return progressLabel.value+' · '+Math.min(100,Math.floor(meter.done*100/meter.total))+'%';
  return resultLabel(s,lang.value==='ru') || t('phase_'+s.phase);
};
const statusText = computed(() => {
  const id = activeIds.value.at(-1);
  return id ? [instById(id)?.name, phaseLabel(id)].filter(Boolean).join(' · ') : customStatus.value || t('noActiveInstances');
});
const busyCount = ref(0);
const isBusy = computed(() => busyCount.value > 0 || activeIds.value.length > 0 || !!modOperation.value || liveApplyCount.value > 0);
const toasts = ref([]);
const progress = ref({ stage: 'done', done: 0, total: 0 });
const runningIds = ref([]);
const logsByInstance = ref({});
const historical = computed(()=>route.value.tab==='logs' && route.value.operation && tasks.value.find(x=>x.session?.operation===route.value.operation && x.instanceId===route.value.id));
const shownSession = computed(()=>historical.value?.session || launches[route.value.id] || lastSessions[route.value.id]);
const currentLogText = computed(()=>historical.value?.log ?? logsByInstance.value[routeInstance.value?.id] ?? '');
function openSession(id,operation){
  if (instById(id)) go('instance',{id,tab:'logs',operation});
}
const crashDismissed = ref({});
function findCulpritInMods(modToken) {
  if (!modToken) return null;
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const needle = norm(modToken);
  if (!needle || needle === 'minecraft' || needle === 'fabricloader' || needle === 'fabricapi' || needle === 'java') return null;
  if(contentOwner.value!==JSON.stringify([routeInstance.value?.id,'mods'])||historical.value)return null;
  const mods = contentList.value.filter(c => c.enabled && (c.folder === 'mods' || !c.folder));
  const matches=mods.filter(m => {
    const fn = norm(m.file_name);
    const sl = norm(m.slug);
    const ti = norm(m.title);
    return sl===needle||ti===needle||fn===needle||norm(m.file_name?.replace(/(?:[-_+]\d.*)?\.jar$/i,''))===needle;
  });
  return matches.length===1?matches[0]:null;
}

const crashInfo = computed(() => {
  const inst = routeInstance.value;
  if (!inst || shownSession.value?.phase!=='failed' || !shownSession.value.ended || crashDismissed.value[inst.id]) return null;
  const txt = currentLogText.value;
  if (!txt) return null;
  const isRu = lang.value === 'ru';

  let culpritToken = '';
  const patterns = [
    /Could not execute entrypoint stage '[^']+' due to errors, provided by '([^']+)'/i,
    /Mixin apply for mod ([a-zA-Z0-9_.-]+) failed/i,
    /from mod ([a-zA-Z0-9_.-]+)/i,
    /Caught exception from ([^\s(:]+)/i,
    /Mod '([^']+)' \([^)]+\)/i,
  ];
  for (const re of patterns) {
    const m = txt.match(re);
    if (m && m[1]) { culpritToken = m[1]; break; }
  }
  const culprit = findCulpritInMods(culpritToken);
  const culpritLabel = culprit ? (culprit.title || culprit.file_name) : culpritToken;

  if(/WORLD_BUSY|миры заняты|worlds are busy/i.test(txt))return {text:t('worldBusy')};
  if(/нет соединения|timed out|connection refused|network is unreachable|DNS error/i.test(txt))return {text:ux('Не удалось загрузить файлы. Проверьте подключение и повторите запуск.','Files could not be downloaded. Check your connection and retry.')};
  if(/access is denied|permission denied|отказано в доступе/i.test(txt))return {text:ux('Не удалось прочитать файлы. Проверьте доступ к папке сборки.','Check access to the instance folder and try again.')};
  if (/OutOfMemoryError|Java heap space/i.test(txt)) {
    return {
      text: isRu
        ? 'Нехватка оперативной памяти (ОЗУ). Увеличь объём памяти в Настройках сборки.'
        : 'Out of memory (Java heap space). Increase allocated RAM in Instance Options.',
      culprit: null,
    };
  }
  if (/UnsupportedClassVersionError|class file version|requires Java/i.test(txt)) {
    return {
      text: isRu
        ? 'Версия Java не подходит. Выберите автоматический подбор Java в настройках производительности.'
        : 'Incompatible Java version. Choose automatic Java selection in Performance.',
      culprit: null,
    };
  }
  if (/NoClassDefFoundError|ClassNotFoundException/i.test(txt)) {
    const cls = txt.match(/(?:NoClassDefFoundError|ClassNotFoundException):\s*([^\s\r\n]+)/i)?.[1] || '';
    const isNightConfig = /nightconfig/i.test(cls);
    let text;
    if (isNightConfig) {
      text = isRu
        ? `Моду${culpritLabel ? ` «${culpritLabel}»` : ''} не хватает библиотеки конфигурации (нужен Forge Config API Port), либо он несовместим с этой версией.`
        : `Mod${culpritLabel ? ` "${culpritLabel}"` : ''} is missing a config library (needs Forge Config API Port) or is incompatible.`;
    } else {
      text = isRu
        ? `Не найден нужный Java-класс (${cls || 'библиотека'})${culpritLabel ? ` при загрузке «${culpritLabel}»` : ''}. Проверь зависимости или отключи проблемный мод.`
        : `Missing required Java class (${cls || 'library'})${culpritLabel ? ` while loading "${culpritLabel}"` : ''}. Check dependencies or disable the mod.`;
    }
    return { text, culprit };
  }
  if (/ModResolutionException|Incompatible mod set|Missing or unsupported mandatory dependencies|requires any version of/i.test(txt)) {
    return {
      text: isRu
        ? `Конфликт модов или не хватает обязательной библиотеки${culpritLabel ? ` (${culpritLabel})` : ''}. Проверь вкладку «Контент».`
        : `Mod conflict or missing dependency${culpritLabel ? ` (${culpritLabel})` : ''}. Check the Content tab.`,
      culprit,
    };
  }
  if (/MixinApplyError|MixinTransformerError/i.test(txt)) {
    return {
      text: isRu
        ? `Ошибка Mixin${culpritLabel ? ` в моде «${culpritLabel}»` : ''} — мод несовместим с текущей версией игры или другим модом.`
        : `Mixin error${culpritLabel ? ` in "${culpritLabel}"` : ''} — incompatible with this Minecraft version or another mod.`,
      culprit,
    };
  }
  if (/GLFW error|Pixel format not accelerated|EXCEPTION_ACCESS_VIOLATION/i.test(txt)) {
    return {
      text: isRu
        ? 'Сбой видеодрайвера / OpenGL. Попробуй обновить драйверы или отключить шейдеры.'
        : 'Graphics driver / OpenGL crash. Try updating GPU drivers or disabling shaders.',
      culprit: null,
    };
  }
  const exitMatch = txt.match(/Игра завершилась со статусом: exit code: (-?\d+)/);
  if (exitMatch && exitMatch[1] !== '0') {
    return {
      text: isRu
        ? `Игра завершилась с кодом ошибки ${exitMatch[1]}.${culpritLabel ? ` Возможная причина: «${culpritLabel}».` : ' Проверь последние строки лога выше.'}`
        : `Game exited with error code ${exitMatch[1]}.${culpritLabel ? ` Possible culprit: "${culpritLabel}".` : ' Check the last lines of the log above.'}`,
      culprit,
    };
  }
  return null;
});
const crashHint = computed(() => crashInfo.value?.text || '');
async function disableCulpritMod(item) {
  const inst = routeInstance.value;
  if (!inst || !item?.file_name || isRunning(inst.id) || !contentList.value.includes(item)) return;
  if (!await confirmAction(ux('Отключить мод? Вернуть его можно в разделе «Контент».','Disable this mod? Enable it again in Content.')+' '+item.file_name+' · '+inst.name,t('disableCulpritMod',{name:item.title||item.file_name}))) return;
  if (inst!==routeInstance.value || isRunning(inst.id) || !contentList.value.includes(item)) return;
  try {
    await invoke('toggle_content', { folder: `instances/${inst.id}/${item.folder || 'mods'}`, fileName: item.file_name });
    await refreshContent();
    notify(t('culpritDisabled', { name: item.title || item.file_name }), 'success');
  } catch (e) { notify(e, 'error'); }
}
const logBuffer = new Map();
let logTimer;
function flushLogs() {
  clearTimeout(logTimer);
  logTimer = null;
  for (const [id, chunk] of logBuffer) {
    const next = (logsByInstance.value[id] || '') + chunk;
    logsByInstance.value[id] = next.length > 250000 ? next.slice(-180000) : next;
  }
  logBuffer.clear();
}
function appendInstanceLog(id, line) {
  if (!id) return;
  const chunk = (logBuffer.get(id) || '') + safeLog(line) + '\n';
  logBuffer.set(id, chunk);
  if (chunk.length >= 65536) flushLogs();
  else if (!logTimer) logTimer = setTimeout(flushLogs, 80);
}
const followLogs = ref(true);
function safeLog(value) {
  const s = settings.value;
  return redact(value, [s.elyby?.accessToken, s.pcToken, s.friendsToken]);
}
function clearCurrentLog() {
  const inst = routeInstance.value;
  if (!inst) return;
  logBuffer.delete(inst.id);
  const completed = tasks.value.find(x=>x.session && x.session.operation===shownSession.value?.operation);
  if(completed) completed.log='';
  const copy = { ...logsByInstance.value };
  delete copy[inst.id];
  logsByInstance.value = copy;
}
async function copyCurrentLog() {
  flushLogs();
  if (!currentLogText.value) return;
  try {
    await navigator.clipboard.writeText(supportText(currentLogText.value));
    notify(t('copiedLog'), 'success');
  } catch (e) { notify(e, 'error'); }
}
function saveCurrentLog() {
  flushLogs();
  const inst = routeInstance.value;
  if (!inst || !currentLogText.value) return;
  const blob = new Blob([supportText(currentLogText.value)], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${inst.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'minecraft'}.log`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const toastTimers = new Map();
function dismissToast(id){
  clearTimeout(toastTimers.get(id));toastTimers.delete(id);
  toasts.value=toasts.value.filter(x=>x.id!==id);
}
function diagnosticDetail(error,context){
  // The diagnostic recorder returns allowlisted metadata, not request bodies,
  // full paths, exception strings, credentials or account data.
  const rec=reportDiagnostic('notification',error,{...diagnosticContext(),...context});
  return rec?JSON.stringify(rec,null,2):'';
}
function notify(text, type = 'info', replaceKey = null, diagnosticAlready = false) {
  const detail=type==='error'&&!diagnosticAlready?diagnosticDetail(text,{operation:'toast'}):'';
  const rawText = safeLog(text);
  const str = type==='error' && /(?:https?:\/\/|[a-z]:[\\/]|(?:\n\s+at )|error sending request|timed out)/i.test(rawText)
    ? ux('Не удалось выполнить действие. Подробности доступны в диагностике.','Action failed. See diagnostics for details.') : rawText;
  replaceKey ||= type + ':' + str;
  const ttl = type === 'error' ? 6500 : 3500;
  if (replaceKey) {
    const existing = toasts.value.find(x => x.key === replaceKey);
    if (existing) {
      existing.text = str;
      existing.type = type;
      existing.detail = type==='error'?(detail||existing.detail):'';
      clearTimeout(toastTimers.get(existing.id));toastTimers.delete(existing.id);
      toastTimers.set(existing.id,setTimeout(()=>dismissToast(existing.id),ttl));
      return;
    }
  }
  const id = Math.random();
  const next = [...toasts.value, { id, key: replaceKey, text: str, type, detail }];
  // Evicted transient notifications must not retain an orphan timer.
  const keep=next.slice(-1);
  for(const old of next.slice(0,Math.max(0,next.length-1))){clearTimeout(toastTimers.get(old.id));toastTimers.delete(old.id);}
  toasts.value=keep;
  toastTimers.set(id,setTimeout(()=>dismissToast(id),ttl));
}
async function withBusy(fn) {
  busyCount.value++;
  try { return await fn(); } finally { busyCount.value--; }
}

const progressPct = computed(() =>
  progress.value.total > 0 ? Math.floor((progress.value.done / progress.value.total) * 100) : 0);
const progressLabel = computed(() =>
  progress.value.stage === 'java' ? t('downloadingJava') : progress.value.stage === 'modpack' ? t('downloadingModpack') : t('downloadingGame'));
const showProgress = computed(() => progress.value.stage !== 'done' && progress.value.total > 0);

/* Session operations, shared by Tasks and its compact activity indicator. */
const tasks = ref([]);
function reportIssue(key,title,message,source,error){
  const old=tasks.value.find(x=>x.issue===key);
  const rec={id:old?.id||newId(),issue:key,title,status:'error',error:message,source,
    errorDetail:diagnosticDetail(error,{operation:'toast'})};
  if(old)Object.assign(old,rec);
  else tasks.value.unshift(rec);
}
function clearIssue(key){const i=tasks.value.findIndex(x=>x.issue===key);if(i>=0)tasks.value.splice(i,1);}
function visitTask(task){
  if(task.session)openSession(task.instanceId,task.session.operation);
  else if(task.source?.name==='create')openCreate();
  else if(task.source){
    go(task.source.name,task.source.params);
    if(task.issue?.startsWith('sync:'))nextTick(()=>{
      const section=viewportRef.value?.querySelector('[data-live-section]');
      section?.scrollIntoView({block:'center'});
      section?.querySelector('[data-live-retry]')?.focus({preventScroll:true});
    });
  }
}
const activeTasks = computed(() => tasks.value.filter(x => x.status === 'active'));
const activitySessions = computed(()=>taskSessions(instances.value,launches,progress.value,phaseLabel,progressLabel.value));
const activitySummary = computed(()=>taskSummary(tasks.value,activitySessions.value));
const modProgress = ref({});
const modPct = (key) => {
  const p = modProgress.value[key];
  if (!p) return 0;
  return p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
};
function fmtBytes(b) {
  if (!b || b <= 0) return '0 Б';
  const isRu = lang.value === 'ru';
  if (b < 1024) return `${b} ${isRu ? 'Б' : 'B'}`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1).replace('.', isRu ? ',' : '.')} ${isRu ? 'КБ' : 'KB'}`;
  return `${(b / (1024 * 1024)).toFixed(1).replace('.', isRu ? ',' : '.')} ${isRu ? 'МБ' : 'MB'}`;
}
function fmtSpeed(bps) {
  if (!bps || bps <= 0) return '';
  const isRu = lang.value === 'ru';
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(0)} ${isRu ? 'КБ/с' : 'KB/s'}`;
  return `${(bps / (1024 * 1024)).toFixed(1).replace('.', isRu ? ',' : '.')} ${isRu ? 'МБ/с' : 'MB/s'}`;
}
function updateTaskSpeed(tk, newBytes) {
  const now = Date.now();
  if (!tk._lastTs) {
    tk._lastTs = now;
    tk._lastBytes = newBytes;
    return;
  }
  const dt = (now - tk._lastTs) / 1000;
  if (dt >= 0.35) {
    const db = Math.max(0, newBytes - (tk._lastBytes || 0));
    const instSpeed = db / dt;
    tk.speedBps = tk.speedBps ? tk.speedBps * 0.5 + instSpeed * 0.5 : instSpeed;
    tk._lastTs = now;
    tk._lastBytes = newBytes;
  }
}
function startTask(title, subtitle, iconUrl = '', key = '', cancellable = false, onCancel = null) {
  const id = newId();
  tasks.value.unshift({
    id, key, title, subtitle, iconUrl, cancellable, onCancel,
    done: 0, total: 0, bytesDone: 0, bytesTotal: 0, speedBps: 0,
    _lastTs: 0, _lastBytes: 0, _startedAt: performance.now(), status: 'active', error: '',
  });
  return id;
}
async function cancelLocalTask(id){
  const task=tasks.value.find(t=>t.id===id);
  if(!task||task.status!=='active'||task.transfer||task.pending||task.cancelled||typeof task.onCancel!=='function')return;
  task.pending=true;
  try{
    const accepted=await task.onCancel();
    if(accepted!==false&&task.status==='active')task.cancelled=true;
  }catch(e){notify(e,'error');}
  finally{task.pending=false;}
}
async function controlPack(task, action) {
  if (!task.transfer || task.pending || task.cancelled) return;
  task.pending = true;
  try {
    const accepted = await invoke('control_pack', { taskId: task.id, action });
    if (!accepted) return;
    task.paused = action === 'paused';
    task.cancelled = action === 'cancelled';
    task.speedBps = task._lastTs = 0;
  } catch (e) { notify(e, 'error'); }
  finally { task.pending = false; }
}
function reportPackInstall(res, title) {
  const name = res.name || title;
  const n = res.files_count + (res.overrides_count || 0);
  const skipped = res.skipped_count || 0;
  const key = !skipped ? 'installedModpack' : n ? 'mergedModpack' : 'alreadyInstalledPack';
  notify(t(key, { name, n, skipped }), 'success');
}
function packIssue(taskId, error) {
  if (String(error).includes('PACK_CANCELLED')) {
    if (progress.value.task_id === taskId) progress.value = { stage: 'done' };
    removeTask(taskId);
    notify(t('packCancelled'));
    return;
  }
  const reason = safeLog(error).replace('PACK_CONFLICT:', t('packConflict'));
  finishTask(taskId, false, reason);
  notify(t('errInstall', { e: reason }), 'error');
}
function finishTask(id, ok = true, errMsg = '') {
  if (progress.value.task_id === id) progress.value = { stage: 'done' };
  const tItem = tasks.value.find(x => x.id === id);
  if (!tItem) return;
  if (!ok) {
    tItem.status = 'error';
    if (errMsg) {tItem.error=safeLog(errMsg);tItem.errorDetail=diagnosticDetail(errMsg,{operation:'toast'});}
    return;
  }
  if (tItem.total > 0) tItem.done = tItem.total;
  if (tItem.bytesTotal > 0) tItem.bytesDone = tItem.bytesTotal;
  tItem.status = 'done';
}
function removeTask(id) {
  tasks.value = tasks.value.filter(x => x.id !== id);
}

/* ------------------------------------------------------------------ */
/* Instances                                                           */
/* ------------------------------------------------------------------ */
const selectedId = ref(load('mcl.selected', null));
const activeInstance = computed(() =>
  instances.value.find(i => i.id === selectedId.value) || instances.value[0] || null);
watch(selectedId, () => persistToDisk());

const LOADER_NAMES = { fabric: 'Fabric', quilt: 'Quilt', vanilla: 'Vanilla', forge: 'Forge', neoforge: 'NeoForge', optifine: 'OptiFine', forgeoptifine: 'ForgeOptiFine' };
const loaderName = (l) => LOADER_NAMES[l] || (l ? l.charAt(0).toUpperCase() + l.slice(1) : '');
const specOf = (inst) => (inst.loader === 'vanilla' ? inst.version : `${inst.version}-${inst.loader}`);
const instById = (id) => instances.value.find(i => i.id === id);
const isRunning = id => Boolean(launches[id]);

const libSearch=ref(''),libLoader=ref(''),libVersion=ref('');
const libraryVersionOptions=computed(()=>libraryVersions(instances.value,lang.value));
const hiddenInstances = computed(() => instances.value.filter(i => i.hidden));
function fmtPlaytime(ms) {
  const mins = Math.floor((ms || 0) / 60000);
  if (mins < 60) return t('playtimeMins', { m: mins || '< 1' });
  return t('playtimeHours', { h: Math.floor(mins / 60), m: mins % 60 });
}
const libraryList=computed(previous=>{
 const next=filterLibraryInstances(instances.value,{query:libSearch.value,loader:libLoader.value,version:libVersion.value,lang:lang.value,loaderLabel:loaderName});
 return previous?.length===next.length&&next.every((item,i)=>item===previous[i])?previous:next;
});

/* create-instance modal */
const showCreate = ref(false);
const createQuickMode=ref(false);let createOpenTicket=0,createApertureOpened=false,createQuickAnchor=null;
const createStep = ref('menu');
function enterQuickCreate(el){
 const root=launcherShell.value,panel=el.querySelector('.pc-create-panel');
 const target=panel?measureMorphTarget(root,panel,'create'):null;
 createApertureOpened=!!(createQuickAnchor&&target&&playQuickAperture(root,createQuickAnchor,{target}));
 if(createApertureOpened)revealQuickDestination(root,panel,{backdrop:true});
}
function leaveQuickCreate(el,done){
 const ticket=createOpenTicket,root=launcherShell.value,panel=el.querySelector('.pc-create-panel');
 const target=panel?measureMorphTarget(root,panel,'create'):null,reverse=createApertureOpened;
 createApertureOpened=false;createQuickAnchor=null;
 const finish=()=>{if(ticket===createOpenTicket&&!showCreate.value)createQuickMode.value=false;done();};
 cancelQuickAperture(root);
 if(reverse&&target&&route.value.name==='home'&&!showSettingsModal.value&&!commandOpen.value){
  const anchor=measureQuickAperture(root,'create');
  if(anchor&&playQuickAperture(root,anchor,{reverse:true,target})){attachQuickSource(root,prepareQuickSource(el,finish,{position:false}));return;}
 }
 finish();
}
const createSearch = ref('');
const createSearchResults = ref([]);
const createSearchLoading = ref(false);
const createSearchError = ref(false);
let createSearchTimer = null;
let createSearchSeq = 0;
async function runCreateSearch(q = createSearch.value.trim()) {
  const seq = ++createSearchSeq;
  createSearchError.value=false;
  if (!q) {
    createSearchResults.value = [];
    createSearchLoading.value = false;
    return;
  }
  createSearchLoading.value = true;
  try {
    const res = await invoke('search_mods', {
      query: q,
      facets: JSON.stringify([['project_type:modpack', 'project_type:mod', 'project_type:resourcepack', 'project_type:shader', 'project_type:datapack']]),
      index: 'relevance',
      limit: 8,
      offset: 0,
    });
    if (seq !== createSearchSeq) return;
    createSearchResults.value = res?.hits || [];
  } catch {
    if (seq === createSearchSeq) {createSearchResults.value=[]; createSearchError.value=true;}
  } finally {
    if (seq === createSearchSeq) createSearchLoading.value = false;
  }
}
watch(createSearch, (val) => {
  clearTimeout(createSearchTimer);
  ++createSearchSeq; createSearchError.value=false;
  const q = String(val || '').trim();
  if (!q) {
    createSearchSeq++;
    createSearchResults.value = [];
    createSearchLoading.value = false;
    return;
  }
  createSearchLoading.value = true;
  createSearchTimer = setTimeout(() => runCreateSearch(q), 260);
});
const mrpackInputRef = ref(null);
const newInst = ref({ name: '', loader: 'fabric', version: '1.21.4', iconUrl: '' });
const showSnapshots = ref(false);
const createVerOpen = ref(false);
const createVerQuery = ref('');
const createFilteredVers = computed(() => {
  const q = createVerQuery.value.trim().toLowerCase();
  const base = releaseVersions.value;
  return q ? base.filter(v => v.toLowerCase().includes(q)) : base;
});
async function openCreate(anchor=null) {
  if(showCreate.value)return;
  const ticket=++createOpenTicket,from=route.value,epoch=interactionEpoch;
  const quick=from.name==='home'&&validAperture(anchor,'create');
  createStep.value = 'menu';
  createSearch.value = '';
  createSearchResults.value = [];
  createSearchLoading.value = false;
  createVerOpen.value = false;
  createVerQuery.value = '';
  const preset = await randomIconPreset();
  if(ticket!==createOpenTicket||route.value!==from||showCreate.value||events.signal.aborted||(quick&&(showSettingsModal.value||epoch!==interactionEpoch)))return;
  newInst.value = { name: '', loader: 'fabric', version: '', iconUrl: preset.dataUrl };
  // Quick-origin dialogs use an immediate DOM lifecycle even when motion
  // is reduced/unsupported; visual completion never owns dialog closure.
  createQuickMode.value=!!quick;
  createQuickAnchor=quick?anchor:null;createApertureOpened=false;
  showCreate.value = true;
  await onLoaderChange(newInst.value);
}
function submitCreateSearch() {
  const q = createSearch.value.trim();
  showCreate.value = false;
  query.value = q;
  openBrowse(null, 'modpack');
}
function importReview(name,version,loader,source,destination='',extra=''){
 const same=instances.value.find(i=>!i.installing&&i.name.toLowerCase()===name.trim().toLowerCase());
 const result=destination||ux('Новая сборка','New instance');
 return confirmAction([source,name+' · Minecraft '+version+' / '+loaderName(loader),result,
   !destination&&same?ux('Имя уже занято. Будет создана отдельная копия.','Name in use. A separate copy will be created.'):'',extra].filter(Boolean).join('\n'),t('importBtn'));
}
function reviewPack(file,inst=null){
 return async data=>{
   const summary=ux('Файлов','Files')+' · '+data.files+'\n'+ux('Совпадения имён','Name matches')+' · '+(data.existing.length?data.existing.length+' · '+data.existing.slice(0,8).join(', '):ux('Нет','None'));
   const ok=await importReview(data.name,data.version,data.loader,file.name,inst?.name,summary);
   return ok&&!events.signal.aborted&&(!inst||instById(inst.id)===inst&&!sharedPackEnabled(inst)&&!isRunning(inst.id));
 };
}
async function confirmExternalPack(){
 if(settings.value.warnThirdParty===false)return true;
 return confirmAction(lang.value==='ru'
   ?'Сторонняя сборка может содержать моды, которые выполняют код при запуске Minecraft. Устанавливайте только файлы из источников, которым доверяете. Продолжить импорт?'
   :'An external modpack can contain mods that execute code when Minecraft starts. Install only files from sources you trust. Continue importing?',t('importBtn'));
}
async function onLocalMrpack(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 256 * 1024 ** 2) return notify(t('packLarge'), 'error');
  if(!await confirmExternalPack()||events.signal.aborted||!diskReady)return;
  showCreate.value = false;
  const title = file.name.replace(/\.mrpack$/i, '');
  const id = newId();
  const taskId = startTask(title, t('downloadingContent'));
  const placeholder = {
    id, name: title, version: '...', loader: 'fabric',
    created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
    installing: true, modpack: { slug: '', title, iconUrl: '' },
  };
  instances.value.push(placeholder);
  selectedId.value = id;
  targetId.value = id;
  go('instance', { id, tab: 'content' });
  try {
    const res = await installWithPresence(() => uploadLocalFile(invoke,file,{
      taskId,concurrency:downloadLimit(settings.value.maxConcurrentDownloads),instanceId:id,
    },lang.value==='ru',undefined,reviewPack(file)));
    const inst = instById(id);
    if (inst) {
      inst.name = res.name || title;
      inst.version = res.version;
      inst.loader = res.loader;
      inst.installing = false;
      if (inst.modpack) inst.modpack.title = res.name || title;
    }
    finishTask(taskId, true);
    reportPackInstall(res, title);
    if (route.value.name === 'instance' && route.value.id === id) refreshContent();
  } catch (err) {
    packIssue(taskId, err);
    instances.value = instances.value.filter(i => i.id !== id);
    if (route.value.name === 'instance' && route.value.id === id) go('home');
  }
}
const createValidation=computed(()=>{
  const value=newInst.value,ru=lang.value==='ru';
  if(value.name.length>80 || /[\r\n\t]/.test(value.name)) return ru?'Название должно быть в одну строку, до 80 символов.':'Use one line of up to 80 characters for the name.';
  if(!value.version || !value.loader) return ru?'Выберите версию игры и загрузчик.':'Choose a game version and loader.';
  return '';
});
function createFromName(e){
  if(!canSubmitCreateName(e,versionPickerState()))return;
  e.preventDefault();createInstance();
}
function createInstance() {
  if(!showCreate.value||createStep.value!=='custom'||!diskReady||loadingVersions.value)return;
  if(!verifiedChoice(newInst.value))return;
  if(createValidation.value){notify(createValidation.value,'error');return;}
  const id = newId();
  instances.value.push({
    id,
    name: newInst.value.name.trim() || t('myInstanceDefault'),
    version: newInst.value.version,
    loader: newInst.value.loader,
    iconUrl: newInst.value.iconUrl || '',
    created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
  });
  selectedId.value = id;
  targetId.value = id;
  showCreate.value = false;
  go('instance', { id, tab: 'content' });
}

/* ---- share code: быстрый обмен сборками без сервера ---- */
const shareInput = ref('');
const shareBusy = ref(false);
const SHARE_LOADERS = ['vanilla', 'fabric', 'forge', 'forgeoptifine', 'neoforge', 'quilt', 'optifine'];
async function resolveProjectTypes(slugs) {
  const map = {};
  const list = [...new Set((slugs || []).filter(Boolean))];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    try {
      const r = await fetch(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`,{signal:AbortSignal.timeout?.(8000)});
      if (!r.ok) continue;
      const items = await r.json();
      if (Array.isArray(items)) {
        for (const p of items) {
          if (p?.project_type) {
            if (p.slug) map[p.slug] = p.project_type;
            if (p.id) map[p.id] = p.project_type;
          }
        }
      }
    } catch { /* ignore */ }
  }
  return map;
}
const liveViews = ref({});
const liveRequests = new Map();
const liveTransfers = reactive(new Set());
const liveSyncErrors = ref({});
const liveActionStates = ref({});
const liveWriteLocks = reactive(new Set());
const liveReadLocks = reactive(new Set());
const liveToggleBusy = reactive(new Set());
const liveReviewChecked = reactive(new Set());
const liveHistory = ref(null);
const liveTimers = new Map();
const liveCreating = reactive(new Map());
const liveApplyCount = ref(0);
const discardLiveChanges = ref(null);
const SHARE_CODE = /^MCL2:([a-f0-9]{32}):([a-f0-9]{48})$/;

let liveConnection=null;
function liveAccount() { return boundLiveIdentity(settings.value); }
function sameLiveSession(account, socket=fws) {
  try{return !!socket && liveConnection?.socketRef===socket && socket.readyState===1 &&
    sameLiveIdentity(liveConnection,account) && sameLiveIdentity(account,liveAccount());}catch{return false;}
}
function liveUnavailable(inst,allowPaused=false) {
  if(inst?.livePack&&!sharedPackEnabled(inst)&&!allowPaused)return 'LIVE_SHARING_PAUSED';
  let account;
  try{account=liveAccount();}catch(e){return liveFailureCode(e)||'LIVE_ENDPOINT_INVALID';}
  if(friendsStatus.value==='auth_required')return 'LIVE_AUTH_REQUIRED';
  if(inst?.livePack&&!validLivePackId(inst.livePack.id))return 'LIVE_INVALID_ID';
  if(inst?.livePack&&!liveLinkMatch(inst.livePack,account))return 'LIVE_ACCOUNT_MISMATCH';
  if(friendsStatus.value!=='online'||!sameLiveSession(account))return 'LIVE_TRANSFER_NETWORK';
  return '';
}
function liveReady(inst) {return !liveUnavailable(inst);}
function requireLiveSession(inst,allowPaused=false) {const error=liveUnavailable(inst,allowPaused);if(error)throw Error(error);return liveAccount();}
function invalidateLiveConnection(reason='LIVE_TRANSFER_NETWORK') {
  liveConnection=null;liveViews.value={};
  legacyPending.clear();legacyAttempted.clear();
  for(const [request,pending] of liveRequests){clearTimeout(pending.timeout);liveRequests.delete(request);pending.reject(reason);}
}
function liveRequest(type, args = {}) {
  if(!allowRemoteFeature(remoteFeatureForLiveAction(type),false))return Promise.reject('LIVE_FEATURE_DISABLED');
  let account;try{account=requireLiveSession();}catch(e){return Promise.reject(e);}
  const socket=fws,request = newId();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      liveRequests.delete(request);
      reject('LIVE_REQUEST_TIMEOUT');
    }, 10000);
    liveRequests.set(request, { resolve, reject, timeout, socket, account, expectedId:args.id });
    try{if(!sameLiveSession(account,socket))throw Error('LIVE_TRANSFER_NETWORK');socket.send(JSON.stringify({ t: type, request, ...args }));}
    catch{clearTimeout(timeout);liveRequests.delete(request);reject('LIVE_TRANSFER_NETWORK');}
  });
}

function recordLiveView(pack) {
  if (!validLivePack(pack) || !liveReady()) return;
  const account=liveAccount();
  for (const inst of instances.value) {
    if (sharedPackEnabled(inst) && inst.livePack?.id === pack.id && liveReady(inst) && pack.revision >= (liveViews.value[pack.id]?.revision || 0)) {
      inst.livePack.role = pack.role;
      // The exact pack was confirmed by this authenticated secure server.
      // Only now repair an old http:// alias written by the previous normalizer.
      if(liveLinkMatch(inst.livePack,account)==='legacy-secure')inst.livePack.endpoint=account.endpoint;
      if(liveCanResume(liveSyncErrors.value[inst.id],inst.livePack,pack))clearLiveIssue(inst.id);
    }
  }
  const old = liveViews.value[pack.id];
  if (!old || pack.revision >= old.revision) liveViews.value[pack.id] = pack;
}

function trackLivePack(inst, pack, revision, enabled=true) {
  const { endpoint, login } = requireLiveSession();
  if(!validLivePack(pack))throw Error('LIVE_RESPONSE_INVALID');
  inst.livePack = { id: pack.id, endpoint, login, revision, dirty: 0, role: pack.role };
  inst.sharedEnabled=enabled;inst.liveReviewRequired=!enabled;
  recordLiveView(pack);
}

function liveError(error) {
  const message = String(error?.message || error);
  const local=(ru,en)=>lang.value==='ru'?ru:en;
  if(message==='LIVE_FEATURE_DISABLED')return t('remoteFeatureUnavailable');
  if(message==='LIVE_AUTH_REQUIRED')return local('Войдите в аккаунт Planet Craft. Сборка не удалена.','Sign in to Planet Craft. Your instance has not been deleted.');
  if(message==='LIVE_ACCOUNT_MISMATCH')return local('Сборка привязана к другому аккаунту или серверу. Проверьте профиль; локальная копия сохранена.','This instance belongs to a different account or server. Check your profile; the local copy is preserved.');
  if(message==='LIVE_ENDPOINT_INVALID')return local('Некорректный адрес сервера друзей.','Invalid Friends server address.');
  if(message==='LIVE_HTTPS_REQUIRED')return local('Для общих сборок нужен HTTPS/WSS либо локальный сервер.','Shared packs need HTTPS/WSS or a local server.');
  if(message==='LIVE_STORAGE_UNAVAILABLE')return local('На сервере недоступно постоянное хранилище общих сборок. Публикация остановлена, локальная копия сохранена. Доступные снимки можно читать.','Persistent shared-pack storage is unavailable. Publishing is stopped; your local copy is preserved. Available snapshots can still be read.');
  if(message==='LIVE_TRANSFER_NETWORK')return local('Нет связи с сервером общих сборок. Проверьте соединение и повторите.','The shared-pack server is unreachable. Check the connection and retry.');
  if(message==='LIVE_REQUEST_TIMEOUT')return t('liveTimeout');
  if(message==='LIVE_INVALID_ID')return local('Некорректный идентификатор общей сборки. Локальная копия сохранена.','Invalid shared-pack identifier. The local copy is preserved.');
  if(message==='LIVE_RESPONSE_INVALID'||message==='LIVE_INVALID_RESPONSE')return local('Сервер вернул некорректные данные общей сборки.','The server returned invalid shared-pack data.');
  if(message==='LIVE_PACK_MISSING'||message==='Shared pack not found')return t('livePackMissing')+' '+local('Проверьте сервер и наличие его сохранённого хранилища. Если есть локальная копия, она не удалена.','Check the server and its saved storage. Any local copy has not been deleted.');
  if(message==='LIVE_LEGACY_CODE_INVALID')return t('shareBadCode');
  if(message==='LIVE_LEGACY_PROFILE_MISMATCH')return local('Версия или загрузчик общей сборки отличаются. Синхронизация остановлена; старые файлы сохранены.','The shared version or loader differs. Sync was stopped; existing files are preserved.');
  if(message==='LIVE_LEGACY_PARTIAL')return local('Не все файлы обновлены. Старые файлы сохранены, запрос синхронизации не удалён.','Not all files could be updated. Existing files are preserved; the sync request was retained.');
  if(message==='LIVE_REVISION_REGRESSED')return local('Сохранённая версия сервера старее локальной. Синхронизация остановлена; локальная копия сохранена.','The stored server revision is older than the local one. Sync stopped; the local copy is preserved.');
  if(message==='LIVE_INVITE_UNAVAILABLE')return local('Сервер не вернул действительный код приглашения.','The server did not return a valid invitation.');
  if(message==='LIVE_BUSY')return t('liveBusy');
  if(message==='LIVE_SHARING_PAUSED')return t('liveModePausedError');
  if(message==='LIVE_REVIEW_REQUIRED')return t('liveModeReviewChanges');
  if(message==='LIVE_PROFILE_CONFLICT')return t('liveModeProfileConflict');
  const recoveryErrors={LIVE_LOCAL_SOURCE_MISSING:'liveLocalSourceMissing',LIVE_LOCAL_SOURCE_EMPTY:'liveLocalSourceEmpty',LIVE_LOCAL_SAVE_FAILED:'liveLocalSaveFailed',LIVE_RECOVERY_UNCERTAIN:'liveRecoverUncertain',LIVE_RECOVERY_OWNER:'liveRecoverOwner',LIVE_RECOVERY_AVAILABLE:'liveRecoverAvailable',LIVE_LOCAL_SOURCE_CHANGED:'liveLocalSourceChanged',LIVE_LOCAL_SOURCE_INVALID:'liveLocalSourceInvalid',LIVE_LOCAL_IO:'liveLocalIo',LIVE_LOCAL_RECOVERY_REQUIRED:'liveLocalRecoveryRequired',LIVE_ARCHIVE_INVALID:'liveArchiveInvalid'};
  if(recoveryErrors[message])return t(recoveryErrors[message]);
  if (message === 'LIVE_TOO_LARGE') return t('liveTooLarge');
  if (message === 'LIVE_SERVER_LIMIT') return t('liveServerLimit');
  if (message === 'LIVE_CONFLICT') return t('liveConflict');
  if (message === 'Unknown share command') return t('liveHistoryUpgrade');
  if (message === 'Shared pack not found') return t('livePackMissing');
  if (message === 'Shared pack access denied') return t('liveForbidden');
  const observedSize = /^LIVE_TOO_LARGE:(\d+)$/.exec(message);
  if (observedSize) return t('liveObservedLimit', { size: fmtSize(Number(observedSize[1])) });
  const code = {
    LIVE_FORBIDDEN: 'liveForbidden', LIVE_PACK_MISSING: 'livePackMissing',
    LIVE_SNAPSHOT_MISSING: 'liveSnapshotMissing', LIVE_TRANSFER_TIMEOUT: 'liveTransferTimeout',
    LIVE_SERVER_ERROR: 'liveServerError',
  }[message];
  if (code) return t(code);
  return safeLog(message).slice(0,320);
}

function liveTransferArgs(inst, revision,allowPaused=false) {
  const {endpoint,login,token}=requireLiveSession(inst,allowPaused);
  return { endpoint,login,token, packId: inst.livePack.id, instanceId: inst.id, revision };
}

function queueLiveSync(inst) {
  if (!sharedPackEnabled(inst) || inst.liveReviewRequired || !liveReady(inst)||liveAutoPaused(liveSyncErrors.value[inst.id],inst.livePack)) return;
  if(inst.livePack.dirty&&!remoteFeatureEnabled('packWrites'))return;
  clearTimeout(liveTimers.get(inst.id));
  liveTimers.set(inst.id, setTimeout(() => {
    liveTimers.delete(inst.id);
    if(sharedPackEnabled(inst)&&!inst.liveReviewRequired)syncLivePack(inst);
  }, 650));
}

function liveActionLabel(action){return t({retry:'liveRetry',sync:'liveSync',publish:'livePublish',recover:'liveRecover',history:'liveHistory',toggle:'liveSharing',reconcile:'liveModeApplyRemote'}[action]||'liveSync');}
function liveOptionsVisible(inst){return route.value.name==='instance'&&routeInstance.value?.id===inst?.id&&instTab.value==='options'&&!showSettingsModal.value&&!document.hidden;}
function dismissLiveToast(inst){const toast=toasts.value.find(x=>x.key==='live-'+inst?.id);if(toast)dismissToast(toast.id);}
function liveNotify(inst,text,type='info',diagnosticAlready=false){if(liveOptionsVisible(inst)){dismissLiveToast(inst);return;}notify(text,type,'live-'+inst.id,diagnosticAlready);}
function liveActionState(inst,action,state,details,extra={}){
  if(instById(inst?.id)!==inst)return;
  liveActionStates.value[inst.id]={action,state,details,...extra};
  if(liveOptionsVisible(inst))dismissLiveToast(inst);
}
function liveFeedback(inst){
  const action=liveActionStates.value[inst.id],error=liveSyncErrors.value[inst.id];
  if(!sharedPackEnabled(inst))return action?.action==='toggle'?action:null;
  return action||(error?{action:null,heading:t(error.phase),state:'error',details:error.details}:inst.liveReviewRequired?{action:null,heading:t('liveSharing'),state:'info',details:t('liveModeReview')}:null);
}
function liveFeedbackTitle(feedback){return feedback.heading||liveActionLabel(feedback.action);}

function liveActionPending(inst,action,phase){liveActionState(inst,action,'pending',t(phase),{phase});}
function liveActionFailure(inst,action,error){liveActionState(inst,action,'error',liveError(error));}
function liveActionSuccess(inst,action,message='liveSynced',extra={}){liveActionState(inst,action,'success',t(message),extra);liveNotify(inst,t(message),'success');}
function liveActionLocked(inst){return !inst||liveTransfers.has(inst.id)||liveCreating.has(inst.id)||liveReadLocks.has(inst.id);}
function liveModeLocked(inst){return liveActionLocked(inst)||liveWriteLocks.has(inst.id)||liveToggleBusy.has(inst.id)||liveFilesBusy(inst)||savingVersion.value||shareBusy.value;}
function liveFilesBusy(inst){return inst.installing||isRunning(inst.id)||busyCount.value>0||!!modOperation.value||liveApplyCount.value>0;}
function clearLiveIssue(id){delete liveSyncErrors.value[id];clearIssue('sync:'+id);}
function reportLiveSyncError(inst, error, phase, discard, action=null) {
  const details=liveError(error),code=liveFailureCode(error),packId=inst.livePack?.id;
  const previous=liveSyncErrors.value[inst.id],next={phase,details,discard,code,packId};
  if(action)liveActionFailure(inst,action,error);
  const same=previous?.details===details&&previous.phase===phase&&previous.packId===packId&&previous.code===code;
  if(!same){
    if(!action&&liveActionStates.value[inst.id]?.state!=='pending')delete liveActionStates.value[inst.id];
    // Keep the terminal auto-pause diagnosis distinct from an explicit
    // button's latest attempt, which may instead fail because of offline/busy.
    liveSyncErrors.value[inst.id]=mergeLiveFailure(previous,next,inst.livePack);
    if(['LIVE_PACK_MISSING','LIVE_SNAPSHOT_MISSING','LIVE_INVALID_ID'].includes(code)&&packId)delete liveViews.value[packId];
    reportDiagnostic('network',error,{operation:phase==='livePhaseUpload'?'publish_live_pack':phase==='livePhaseDownload'?'apply_live_pack':'live-request',route:route.value.name});
  }
  if(!same||action)reportIssue('sync:'+inst.id,inst.name,details,{name:'instance',params:{id:inst.id,tab:'options'}},error);
}

function checkedLivePublication(pack,id,expected){
  if(!validLivePack(pack,id)||pack.revision!==expected+1||!['owner','editor'].includes(pack.role)||pack.snapshotAvailable===false)throw Error('LIVE_RESPONSE_INVALID');
  return pack;
}
async function syncLivePack(inst, discard = false, manual = false, action = 'sync') {
  inst=instById(inst?.id);
  if(!inst)return false;
  const link = inst.livePack,visibleAction=manual?action:null;
  if(inst.liveReviewRequired&&discard&&action!=='reconcile')discard=false;
  if (!link || !sharedPackEnabled(inst) || (!manual&&(inst.liveReviewRequired||liveAutoPaused(liveSyncErrors.value[inst.id],link)))) return false;
  if(manual)void refreshRemoteFeatures();
  if(link.dirty&&!discard&&!remoteFeatureEnabled('packWrites')){
    if(manual)reportLiveSyncError(inst,'LIVE_FEATURE_DISABLED','livePhaseStatus',false,visibleAction);
    return false;
  }
  const unavailable=liveUnavailable(inst);
  if (unavailable || liveActionLocked(inst) || liveFilesBusy(inst)) {
    if (manual) reportLiveSyncError(inst, unavailable||'LIVE_BUSY', 'livePhaseStatus', discard,visibleAction);
    return false;
  }
  const account=requireLiveSession(inst);
  const reviewedRevision=discard?liveViews.value[link.id]?.revision:null;
  const current=()=>sameLiveSession(account)&&instById(inst.id)===inst&&inst.livePack===link&&sharedPackEnabled(inst);
  liveTransfers.add(inst.id);
  let phase = 'livePhaseStatus';if(manual)liveActionPending(inst,action,phase);
  try {
    let remote = liveViews.value[link.id];
    if (!remote || discard || manual) {
      remote = await liveRequest('live_status', { id: link.id });
      if(!current())throw Error('LIVE_TRANSFER_NETWORK');
      recordLiveView(remote);
      if(liveFilesBusy(inst))throw Error('LIVE_BUSY');
    }
    if(discard&&reviewedRevision!==remote.revision)throw Error('LIVE_CONFLICT');
    if(remote.revision<link.revision)throw Error('LIVE_REVISION_REGRESSED');
    if(remote.revision>0&&remote.snapshotAvailable===false)throw Error('LIVE_SNAPSHOT_MISSING');
    if(inst.liveReviewRequired&&!discard){
      if(!manual)return false;liveReviewChecked.add(inst.id);
      if(remote.revision!==link.revision||link.dirty||remote.version!==inst.version||remote.loader!==inst.loader){
        liveActionState(inst,action,'info',t('liveModeReviewChanges'));return false;
      }
      inst.liveReviewRequired=false;
    }
    if(!discard&&link.dirty&&(remote.version!==inst.version||remote.loader!==inst.loader))throw Error('LIVE_PROFILE_CONFLICT');
    if(!discard&&link.dirty&&!['owner','editor'].includes(remote.role))throw Error('LIVE_FORBIDDEN');
    if(!discard&&link.dirty&&remote.storageWritable===false)throw Error('LIVE_STORAGE_UNAVAILABLE');
    if (!discard && link.dirty && ['owner', 'editor'].includes(remote.role)) {
      if(!remoteFeatureEnabled('packWrites'))throw Error('LIVE_FEATURE_DISABLED');
      if (remote.revision !== link.revision) throw Error('LIVE_CONFLICT');
      phase = 'livePhaseUpload';if(manual)liveActionPending(inst,action,phase);
      const generation = link.dirty;
      liveWriteLocks.add(inst.id);
      const published = checkedLivePublication(await invoke('publish_live_pack', { transfer: {...liveTransferArgs(inst, link.revision),requireExisting:true} }),link.id,remote.revision);
      if(!current())throw Error('LIVE_TRANSFER_NETWORK');
      link.revision = published.revision;
      if (link.dirty === generation) link.dirty = 0;
      clearLiveIssue(inst.id);delete inst.livePausedStatus;delete liveActionStates.value[inst.id];recordLiveView(published);if (link.dirty) queueLiveSync(inst);
      if (manual) liveActionSuccess(inst,action);
      return true;
    }
    if (remote.revision > link.revision || discard) {
      phase = 'livePhaseDownload';if(manual)liveActionPending(inst,action,phase);
      await applyLiveRevision(inst, remote);
      if(!current())throw Error('LIVE_TRANSFER_NETWORK');
      inst.liveReviewRequired=false;delete inst.livePausedStatus;clearLiveIssue(inst.id);delete liveActionStates.value[inst.id];if (liveViews.value[link.id]?.revision > link.revision) queueLiveSync(inst);
      if(manual)liveActionSuccess(inst,action,'liveApplied');
    } else if(current()) {
      clearLiveIssue(inst.id);delete inst.livePausedStatus;delete liveActionStates.value[inst.id];
      if(manual)liveActionSuccess(inst,action);
    }
    return true;
  } catch (e) {
    if(current() && ['LIVE_FORBIDDEN','LIVE_SNAPSHOT_MISSING','LIVE_CONFLICT'].includes(liveFailureCode(e))){
      try{recordLiveView(await liveRequest('live_status',{id:link.id}));}
      catch(statusError){if(['LIVE_PACK_MISSING','LIVE_FORBIDDEN','LIVE_INVALID_ID','LIVE_AUTH_REQUIRED'].includes(liveFailureCode(statusError)))e=statusError;}
    }
    if(instById(inst.id)===inst && inst.livePack===link)reportLiveSyncError(inst,e,phase,discard,visibleAction);
    return false;
  } finally {
    liveWriteLocks.delete(inst.id);liveTransfers.delete(inst.id);
  }
}

const localChecks=reactive(new Map());
function localSummary(inst){
  const info=localChecks.get(inst.id);
  if(inst.installing)return ux('Установка','Installing');
  if(isRunning(inst.id))return phaseLabel(inst.id);
  if(!info)return ux('Файлы не проверены','Files not checked');
  if(info.pending)return ux('Проверяем файлы…','Checking files…');
  if(info.failed)return ux('Не удалось проверить файлы','Could not check files');
  return info.files?ux('Файлов на ПК','Files on this PC')+' · '+info.files+' · '+fmtBytes(info.bytes):ux('Нет файлов для синхронизации','No files to sync');
}
async function inspectSharedLocal(inst){
  if(!inst?.livePack||!tauri||isRunning(inst.id)||inst.installing||localChecks.get(inst.id)?.pending)return;
  localChecks.set(inst.id,{pending:true});
  try{localChecks.set(inst.id,await preflightLiveLocal(inst));}
  catch{localChecks.set(inst.id,{failed:true});}
}
async function preflightLiveLocal(inst,nonempty=false){
  const info=await invoke('inspect_live_pack_source',{instanceId:inst.id});
  if(!Number.isSafeInteger(info?.files)||info.files<0||!Number.isSafeInteger(info?.bytes)||info.bytes<0)throw Error('LIVE_RESPONSE_INVALID');
  if(nonempty&&(!info.files||!info.bytes))throw Error('LIVE_LOCAL_SOURCE_EMPTY');
  return info;
}
async function recoveryClientKey(inst,link){
  const direct='recover-'+link.id+'-'+inst.id;
  if(direct.length<=64)return direct;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(direct));
  return 'recover-'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,56);
}
function validRecoveryCandidate(pack,id,inst){return validLivePack(pack,id)&&pack.role==='owner'&&pack.version===inst.version&&pack.loader===inst.loader;}
async function recoverMissingLivePack(inst,link,account,current){
  if(!allowRemoteFeature('packCreation',false)||!allowRemoteFeature('packWrites',false))throw Error('LIVE_FEATURE_DISABLED');
  if(link.role!=='owner')throw Error('LIVE_RECOVERY_OWNER');
  liveActionPending(inst,'recover','livePhaseLocal');
  const info=await preflightLiveLocal(inst,true);
  if(!current()||liveFilesBusy(inst))throw Error('LIVE_BUSY');
  liveActionPending(inst,'recover','livePhaseConfirmRecovery');
  const accepted=await confirmAction(t('liveRecoverConfirm',{files:info.files,size:fmtSize(info.bytes)}),t('liveRecover'));
  if(!accepted){liveActionState(inst,'recover','info',t('liveRecoverCancelled'));return false;}
  if(!current())throw Error('LIVE_TRANSFER_NETWORK');
  if(liveFilesBusy(inst))throw Error('LIVE_BUSY');
  // Recheck the exact old authenticated pack after the user's confirmation.
  // A timeout/outage/reappearing old pack must never create a new share.
  try{
    const old=await liveRequest('live_status',{id:link.id});recordLiveView(old);throw Error('LIVE_RECOVERY_AVAILABLE');
  }catch(error){if(liveFailureCode(error)!=='LIVE_PACK_MISSING')throw error;}
  if(!current())throw Error('LIVE_TRANSFER_NETWORK');
  await preflightLiveLocal(inst,true);
  const clientKey=await recoveryClientKey(inst,link);
  let receipt=inst.liveRecoveryReceipt;
  if(receipt?.fromId!==link.id||receipt?.clientKey!==clientKey)inst.liveRecoveryReceipt={fromId:link.id,clientKey,newId:null,uploadStarted:false,dirty:0};
  receipt=inst.liveRecoveryReceipt;
  if(!await persistToDisk(true))throw Error('LIVE_LOCAL_SAVE_FAILED');
  if(!current()||liveFilesBusy(inst))throw Error('LIVE_BUSY');
  liveWriteLocks.add(inst.id);liveActionPending(inst,'recover','livePhaseCreate');
  const created=await liveRequest('live_create',{name:inst.name,version:inst.version,loader:inst.loader,clientKey});
  if(!current())throw Error('LIVE_TRANSFER_NETWORK');
  if(!validRecoveryCandidate(created,undefined,inst)||created.id===link.id||receipt.newId&&receipt.newId!==created.id)throw Error('LIVE_RECOVERY_UNCERTAIN');
  receipt.newId=created.id;
  if(!await persistToDisk(true))throw Error('LIVE_LOCAL_SAVE_FAILED');
  let candidate=await liveRequest('live_status',{id:created.id});
  if(!current()||!validRecoveryCandidate(candidate,created.id,inst))throw Error('LIVE_RECOVERY_UNCERTAIN');
  if(candidate.revision===0){
    if(candidate.storageWritable===false)throw Error('LIVE_STORAGE_UNAVAILABLE');
    if(liveFilesBusy(inst))throw Error('LIVE_BUSY');
    await preflightLiveLocal(inst,true);
    receipt.uploadStarted=true;receipt.dirty=Number(link.dirty)||0;
    if(!await persistToDisk(true))throw Error('LIVE_LOCAL_SAVE_FAILED');
    if(!current()||liveFilesBusy(inst))throw Error('LIVE_BUSY');
    liveActionPending(inst,'recover','livePhaseUpload');
    let uploadError=null;
    try{checkedLivePublication(await invoke('publish_live_pack',{transfer:{...liveTransferArgs(inst,0),packId:created.id,requireExisting:true,requireNonEmpty:true}}),created.id,0)}catch(e){uploadError=e;}
    if(!current())throw Error('LIVE_TRANSFER_NETWORK');
    // Only read after an ambiguous acknowledgement. Never re-PUT a new head.
    try{candidate=await liveRequest('live_status',{id:created.id});}catch(e){throw uploadError||e;}
    if(uploadError&&!(validRecoveryCandidate(candidate,created.id,inst)&&candidate.revision===1&&candidate.snapshotAvailable===true))throw uploadError;
  }
  if(!current()||!validRecoveryCandidate(candidate,created.id,inst)||candidate.revision!==1||candidate.snapshotAvailable!==true||receipt.uploadStarted!==true)throw Error('LIVE_RECOVERY_UNCERTAIN');
  // The old link has survived every preceding failure. Only verified new
  // server metadata and a durable local commit can replace it now.
  const next={id:candidate.id,endpoint:account.endpoint,login:account.login,revision:candidate.revision,role:'owner',dirty:(Number(link.dirty)||0)===receipt.dirty?0:Math.max(1,Number(link.dirty)||0)};
  inst.livePack=next;delete inst.liveRecoveryReceipt;
  if(!await persistToDisk(true)){
    if(instById(inst.id)===inst&&inst.livePack.id===next.id){inst.livePack=link;inst.liveRecoveryReceipt=receipt;}
    throw Error('LIVE_LOCAL_SAVE_FAILED');
  }
  if(instById(inst.id)===inst&&inst.livePack.id===next.id){inst.liveReviewRequired=false;delete inst.livePausedStatus;clearLiveIssue(inst.id);recordLiveView(candidate);liveActionSuccess(inst,'recover','liveRecovered',{recovered:true});}
  return true;
}
async function publishLocalLivePack(inst){
  inst=instById(inst?.id);if(!sharedPackEnabled(inst))return false;
  const link=inst.livePack;let action=liveSyncErrors.value[inst.id]?.code==='LIVE_PACK_MISSING'&&link.role==='owner'?'recover':'publish',phase='livePhaseStatus';
  if(!allowRemoteFeature('packWrites',false)){reportLiveSyncError(inst,'LIVE_FEATURE_DISABLED',phase,false,action);return false;}
  const unavailable=liveUnavailable(inst);
  if(unavailable||liveActionLocked(inst)||liveFilesBusy(inst)){reportLiveSyncError(inst,unavailable||'LIVE_BUSY',phase,false,action);return false;}
  const account=requireLiveSession(inst),current=()=>sameLiveSession(account)&&instById(inst.id)===inst&&inst.livePack===link&&sharedPackEnabled(inst);
  liveTransfers.add(inst.id);liveActionPending(inst,action,phase);
  try{
    let remote;
    try{remote=await liveRequest('live_status',{id:link.id});}
    catch(e){
      if(liveFailureCode(e)!=='LIVE_PACK_MISSING'||!current())throw e;
      reportLiveSyncError(inst,e,phase,false);
      action='recover';return await recoverMissingLivePack(inst,link,account,current);
    }
    if(!current())throw Error('LIVE_TRANSFER_NETWORK');recordLiveView(remote);action='publish';
    function validateRemote(p){
      if(!['owner','editor'].includes(p.role))throw Error('LIVE_FORBIDDEN');
      if(p.revision<link.revision)throw Error('LIVE_REVISION_REGRESSED');
      if(p.revision!==link.revision)throw Error('LIVE_CONFLICT');
      if(p.version!==inst.version||p.loader!==inst.loader)throw Error('LIVE_PROFILE_CONFLICT');
      if(p.storageWritable===false)throw Error('LIVE_STORAGE_UNAVAILABLE');
    }
    validateRemote(remote);
    if(inst.liveReviewRequired){
      if(!await confirmAction(t('liveModePublishConfirm'),t('livePublish'))){liveActionState(inst,action,'info',t('liveModeReview'));return false;}
      if(!current())throw Error('LIVE_TRANSFER_NETWORK');remote=await liveRequest('live_status',{id:link.id});if(!current())throw Error('LIVE_TRANSFER_NETWORK');validateRemote(remote);recordLiveView(remote);
    }
    if(liveFilesBusy(inst))throw Error('LIVE_BUSY');
    phase='livePhaseLocal';liveActionPending(inst,action,phase);await preflightLiveLocal(inst);
    if(!current()||liveFilesBusy(inst))throw Error('LIVE_BUSY');
    phase='livePhaseUpload';liveActionPending(inst,action,phase);liveWriteLocks.add(inst.id);
    const generation=link.dirty;
    const published=checkedLivePublication(await invoke('publish_live_pack',{transfer:{...liveTransferArgs(inst,remote.revision),requireExisting:true}}),link.id,remote.revision);
    if(!current())throw Error('LIVE_TRANSFER_NETWORK');link.revision=published.revision;if(link.dirty===generation)link.dirty=0;
    inst.liveReviewRequired=false;delete inst.livePausedStatus;clearLiveIssue(inst.id);recordLiveView(published);if(link.dirty)queueLiveSync(inst);liveActionSuccess(inst,action,'livePublished');return true;
  }catch(error){
    if(instById(inst.id)===inst&&inst.livePack===link)reportLiveSyncError(inst,error,liveActionStates.value[inst.id]?.phase||phase,false,action);
    return false;
  }finally{liveWriteLocks.delete(inst.id);liveTransfers.delete(inst.id);}
}

function checkedLiveHistory(pack,link){
  if(!validLivePack(pack,link.id)||!Array.isArray(pack.history)||pack.history.some(e=>!e||!Number.isSafeInteger(e.revision)||e.revision<1||e.revision>pack.revision))throw Error('LIVE_RESPONSE_INVALID');
  return pack.history;
}
async function openLiveHistory(inst) {
  inst=instById(inst?.id);if(!sharedPackEnabled(inst)||liveActionLocked(inst)||liveToggleBusy.has(inst.id))return;
  liveReadLocks.add(inst.id);
  const link=inst.livePack,dialog = reactive({ inst, link, busy: true, error: '', entries: [], head: 0, selected: null, role:'' });
  liveHistory.value = dialog;
  try {
    const account=requireLiveSession(inst);
    const pack = await liveRequest('live_history', { id: link.id });
    if(liveHistory.value!==dialog||instById(inst.id)!==inst||inst.livePack!==link||!sharedPackEnabled(inst)||!sameLiveSession(account))throw Error('LIVE_TRANSFER_NETWORK');
    dialog.entries = checkedLiveHistory(pack,link);
    recordLiveView(pack);dialog.head = pack.revision;dialog.role=pack.role;
  } catch (error) {
    dialog.error = liveError(error);
    if(liveFailureCode(error)==='LIVE_PACK_MISSING'&&instById(inst.id)===inst&&inst.livePack===link)reportLiveSyncError(inst,error,'livePhaseStatus',false);
  } finally {
    dialog.busy = false;liveReadLocks.delete(inst.id);
  }
}
async function rollbackLiveHistory() {
  const dialog = liveHistory.value,inst=dialog?.inst,link=dialog?.link;
  if (!link || !sharedPackEnabled(inst) || inst.liveReviewRequired || !dialog.selected || dialog.busy || instById(inst.id)!==inst || inst.livePack!==link || dialog.role!=='owner'||!dialog.entries.some(e=>e.revision===dialog.selected)) return;
  if (link.dirty || liveActionLocked(inst)||liveFilesBusy(inst)) {dialog.error=t(link.dirty?'liveRollbackDirty':'liveBusy');return;}
  dialog.busy = true;dialog.error = '';liveReadLocks.add(inst.id);liveWriteLocks.add(inst.id);
  try {
    const account=requireLiveSession(inst);
    const pack = await liveRequest('live_rollback', {id:link.id,revision:dialog.selected,expectedRevision:dialog.head});
    if(instById(inst.id)!==inst||inst.livePack!==link||!sharedPackEnabled(inst)||!sameLiveSession(account))throw Error('LIVE_TRANSFER_NETWORK');
    dialog.entries=checkedLiveHistory(pack,link);recordLiveView(pack);dialog.head=pack.revision;dialog.role=pack.role;dialog.selected=null;
    liveReadLocks.delete(inst.id);
    if(!await syncLivePack(inst,false,true)&&liveHistory.value===dialog)dialog.error=liveActionStates.value[inst.id]?.details||t('liveServerError');
  } catch (error) {dialog.error=liveError(error);} finally {dialog.busy=false;liveReadLocks.delete(inst.id);liveWriteLocks.delete(inst.id);}
}

const postWriteReads = createPostWriteReads();
const metadataWait = promise => boundedRead(promise, lang.value==='ru'?'Истекло время ожидания данных каталога':'Catalog metadata request timed out');
function refreshWrittenMetadata(inst, current, rescan) {
  const spec = specOf(inst), revision = inst.livePack?.revision;
  const valid = () => current() && !events.signal.aborted && instById(inst.id) === inst && specOf(inst)===spec && inst.livePack?.revision===revision;
  if (!valid()) return;
  const report = e => { if (valid()) notify((lang.value==='ru'?'Не удалось обновить сведения: ':'Could not refresh metadata: ') + safeLog(e?.message||e), 'error', 'metadata-'+inst.id); };
  const jobs = rescan ? [scanInstalled(inst,false,true,valid,report)] : [];
  if (routeInstance.value?.id===inst.id) jobs.push(refreshContent(false),refreshModSnapshot(inst,valid),checkUpdates(inst,false,valid,report),checkMissingDeps(inst,valid,report));
  return Promise.all(jobs);
}
async function applyLiveRevision(inst, remote) {
  liveApplyCount.value++;
  return postWriteReads.run(inst, async () => {
    const snapshot = await invoke('apply_live_pack', { transfer: liveTransferArgs(inst, remote.revision) });
    if (snapshot) inst.livePack.localSnapshot = snapshot;
    inst.livePack.revision = remote.revision;
    inst.livePack.dirty = 0;
    inst.version = remote.version;
    inst.loader = remote.loader;
    invalidateUpdatesCache(inst.id);
    scannedInstances.delete(inst.id);
    liveNotify(inst,t('liveApplied'),'success');
  }, () => { liveApplyCount.value--; }, valid=>refreshWrittenMetadata(inst,valid,true), e=>notify(e,'error'));
}

async function resumeLivePacks() {
  const session=liveConnection;
  for (const inst of instances.value) {
    if(!sameLiveSession(session)||events.signal.aborted)return;
    if (!sharedPackEnabled(inst) || inst.liveReviewRequired || !liveReady(inst)||liveActionLocked(inst)) continue;
    const link=inst.livePack;liveReadLocks.add(inst.id);
    try {
      const pack=await liveRequest('live_status',{id:link.id});
      if(!sameLiveSession(session)||instById(inst.id)!==inst||inst.livePack!==link||!sharedPackEnabled(inst))continue;
      recordLiveView(pack);
      if(link.dirty&&pack.storageWritable===false)reportLiveSyncError(inst,'LIVE_STORAGE_UNAVAILABLE','livePhaseStatus',false);
      else queueLiveSync(inst);
    } catch(e) {
      if(sameLiveSession(session)&&instById(inst.id)===inst&&inst.livePack===link&&sharedPackEnabled(inst))
        reportLiveSyncError(inst,e,'livePhaseStatus',false);
    }finally{liveReadLocks.delete(inst.id);}
    // A reconnect may have many linked packs; stay below the server's
    // per-socket burst limit and never send a batch on a replacement socket.
    await new Promise(resolve=>setTimeout(resolve,350));
  }
}

async function ensureLiveCode(inst,enable=false) {
  inst=instById(inst?.id);if(!inst)throw Error('LIVE_BUSY');
  if(inst.livePack&&!sharedPackEnabled(inst)&&!enable)throw Error('LIVE_SHARING_PAUSED');
  if(!inst.livePack&&(!allowRemoteFeature('packCreation',false)||!allowRemoteFeature('packWrites',false)))throw Error('LIVE_FEATURE_DISABLED');
  if(!inst.livePack&&!enable){
    if(!await confirmAction(t('liveModeCreateConfirm'),t('liveModeOn')))return null;
    enable=true;
  }
  requireLiveSession(inst,enable);
  const pending = liveCreating.get(inst.id);if(pending)return pending;
  if(liveTransfers.has(inst.id)||liveReadLocks.has(inst.id))throw Error('LIVE_BUSY');
  const publication=publishLiveCode(inst,enable);liveCreating.set(inst.id,publication);liveWriteLocks.add(inst.id);
  try{return await publication;}finally{liveCreating.delete(inst.id);liveWriteLocks.delete(inst.id);}
}
async function publishLiveCode(inst,enable=false) {
  inst=instById(inst?.id);if(!inst)throw Error('LIVE_BUSY');
  const account=requireLiveSession(inst,enable),current=()=>sameLiveSession(account)&&instById(inst.id)===inst&&(enable||sharedPackEnabled(inst));
  if(!inst.livePack){
    const raw='share-'+inst.id,clientKey=raw.length<=64?raw:'share-'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),x=>x.toString(16).padStart(2,'0')).join('').slice(0,58);
    if(!current())throw Error('LIVE_TRANSFER_NETWORK');
    const pack=await liveRequest('live_create',{name:inst.name,version:inst.version,loader:inst.loader,clientKey});
    if(!current()||!validRecoveryCandidate(pack,undefined,inst)||pack.revision!==0)throw Error('LIVE_RECOVERY_UNCERTAIN');
    trackLivePack(inst,pack,0,false);inst.liveEnablePending=true;
    if(!await persistToDisk(true))throw Error('LIVE_LOCAL_SAVE_FAILED');
  }
  const link=inst.livePack;let pack=await liveRequest('live_status',{id:link.id});
  if(!current()||inst.livePack!==link)throw Error('LIVE_TRANSFER_NETWORK');recordLiveView(pack);
  if(pack.role!=='owner')throw Error('LIVE_FORBIDDEN');
  if(pack.revision<link.revision)throw Error('LIVE_REVISION_REGRESSED');
  if(pack.revision>0&&pack.snapshotAvailable===false)throw Error('LIVE_SNAPSHOT_MISSING');
  if(pack.storageWritable===false)throw Error('LIVE_STORAGE_UNAVAILABLE');
  if(!pack.revision){
    if(!allowRemoteFeature('packWrites',false))throw Error('LIVE_FEATURE_DISABLED');
    if(inst.liveReviewRequired&&!inst.liveEnablePending)throw Error('LIVE_REVIEW_REQUIRED');
    if(liveFilesBusy(inst)||pack.version!==inst.version||pack.loader!==inst.loader)throw Error('LIVE_PROFILE_CONFLICT');
    inst.liveEnableUploadStarted=true;if(!await persistToDisk(true))throw Error('LIVE_LOCAL_SAVE_FAILED');
    if(!current()||inst.livePack!==link)throw Error('LIVE_TRANSFER_NETWORK');
    const published=checkedLivePublication(await invoke('publish_live_pack',{transfer:liveTransferArgs(inst,0,enable)}),link.id,0);
    if(!current()||inst.livePack!==link)throw Error('LIVE_TRANSFER_NETWORK');pack=published;link.revision=pack.revision;
  }
  if(inst.liveEnablePending){
    if(!inst.liveEnableUploadStarted||pack.revision!==1||pack.snapshotAvailable!==true)throw Error('LIVE_RECOVERY_UNCERTAIN');
    const wasRevision=link.revision;link.revision=pack.revision;inst.sharedEnabled=true;inst.liveReviewRequired=false;delete inst.liveEnablePending;delete inst.liveEnableUploadStarted;
    if(!await persistToDisk(true)){inst.sharedEnabled=false;inst.liveReviewRequired=true;inst.liveEnablePending=true;inst.liveEnableUploadStarted=true;link.revision=wasRevision;throw Error('LIVE_LOCAL_SAVE_FAILED');}
    clearLiveIssue(inst.id);
  }
  if(!current()||!sharedPackEnabled(inst)||!validLivePack(pack,link.id)||!validLiveInvite(pack.invite)||pack.revision===0)throw Error('LIVE_INVITE_UNAVAILABLE');
  recordLiveView(pack);return `MCL2:${pack.id}:${pack.invite}`;
}
async function toggleSharedPack(inst){
  inst=instById(inst?.id);if(!inst||liveModeLocked(inst))return;
  liveToggleBusy.add(inst.id);liveReviewChecked.delete(inst.id);
  try{
    const before={sharedEnabled:inst.sharedEnabled,liveReviewRequired:inst.liveReviewRequired,livePausedStatus:inst.livePausedStatus,dirty:inst.livePack?.dirty},link=inst.livePack;
    if(sharedPackEnabled(inst)){
      clearTimeout(liveTimers.get(inst.id));liveTimers.delete(inst.id);dismissLiveToast(inst);
      const previous=liveSyncErrors.value[inst.id];if(previous?.code&&previous.packId===link.id)inst.livePausedStatus={code:previous.code,phase:previous.phase,discard:!!previous.discard,packId:link.id};
      // Even external edits while local cannot be observed reliably. Retain
      // the original revision; require explicit local-vs-server review.
      inst.sharedEnabled=false;inst.liveReviewRequired=true;link.dirty=Math.max(1,Number(link.dirty)||0);delete liveActionStates.value[inst.id];
    }else if(link&&!inst.liveEnablePending){
      inst.sharedEnabled=true;inst.liveReviewRequired=true;link.dirty=Math.max(1,Number(link.dirty)||0);
      const prior=inst.livePausedStatus;if(!liveSyncErrors.value[inst.id]&&prior?.packId===link.id&&/^LIVE_[A-Z_]+$/.test(prior.code||''))liveSyncErrors.value[inst.id]={...prior,details:liveError(prior.code)};
      liveActionState(inst,'toggle','info',t('liveModeReview'));
    }else{
      if(!await confirmAction(t('liveModeCreateConfirm'),t('liveModeOn'))){liveActionState(inst,'toggle','info',t('liveModeCreateCancelled'));return;}
      liveActionPending(inst,'toggle','livePhaseCreate');await ensureLiveCode(inst,true);liveActionSuccess(inst,'toggle','liveModeSaved');return;
    }
    if(!await persistToDisk(true)){
      inst.sharedEnabled=before.sharedEnabled;inst.liveReviewRequired=before.liveReviewRequired;if(before.livePausedStatus===undefined)delete inst.livePausedStatus;else inst.livePausedStatus=before.livePausedStatus;if(link)link.dirty=before.dirty;
      throw Error('LIVE_LOCAL_SAVE_FAILED');
    }
  }catch(error){liveActionFailure(inst,'toggle',error);liveNotify(inst,liveError(error),'error');}finally{liveToggleBusy.delete(inst.id);}
}

async function importLiveCode(code) {
  if (shareBusy.value) return false;
  const match = SHARE_CODE.exec(code);
  if (!match) { notify(t('shareBadCode'), 'error'); return false; }
  shareBusy.value = true;
  try {
    const account=requireLiveSession();
    const paused=instances.value.find(inst=>inst.livePack?.id===match[1]&&!sharedPackEnabled(inst)&&liveLinkMatch(inst.livePack,account));
    if(paused){go('instance',{id:paused.id,tab:'options'});showCreate.value=false;shareInput.value='';liveActionState(paused,'toggle','info',t('liveModePaused'));return true;}
    const pack = await liveRequest('live_join', { id: match[1], invite: match[2] });
    if(!sameLiveSession(account))throw Error('LIVE_TRANSFER_NETWORK');
    const existing = instances.value.find(inst => inst.livePack?.id === pack.id && liveLinkMatch(inst.livePack,account));
    recordLiveView(pack);
    if(!await importReview(pack.name,pack.version,pack.loader,ux('Общая сборка · ревизия ','Shared instance · revision ')+pack.revision,existing?.name)||!sameLiveSession(account))return false;
    if (existing) {
      go('instance', { id: existing.id, tab: 'content' });
      queueLiveSync(existing);
    } else {
      if (pack.role === 'owner') throw new Error(t('liveOwnerOnly'));
      const id = newId();
      const inst = {
        id, name: pack.name, version: pack.version, loader: pack.loader, iconUrl: '',
        created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
      };
      trackLivePack(inst, pack, 0);
      await applyLiveRevision(inst, pack);
      instances.value.push(inst);
      selectedId.value = id;
      targetId.value = id;
      go('instance', { id, tab: 'content' });
      if (liveViews.value[pack.id]?.revision > pack.revision) queueLiveSync(inst);
    }
    showCreate.value = false;
    shareInput.value = '';
    return true;
  } catch (e) {
    notify(liveError(e), 'error', 'live-transfer');
    return false;
  } finally {
    shareBusy.value = false;
  }
}

async function changeLiveRole(inst, login, role) {
  inst=instById(inst?.id);if(!sharedPackEnabled(inst)||liveActionLocked(inst)||liveToggleBusy.has(inst.id)||inst.liveReviewRequired)return;
  const link=inst.livePack;liveReadLocks.add(inst.id);
  try {const account=requireLiveSession(inst);const pack=await liveRequest('live_role',{id:link.id,login,role});if(sharedPackEnabled(inst)&&instById(inst.id)===inst&&inst.livePack===link&&sameLiveSession(account))recordLiveView(pack);}
  catch(e){liveNotify(inst,liveError(e),'error');}finally{liveReadLocks.delete(inst.id);}
}

const keyForShare = (value) => String(value || '').trim().toLowerCase();

const legacySyncTimers = new Map();
const legacyPending=new Map(),legacyAttempted=new Set();
let legacyDraining=false;

function pushBuildSync(inst) {
  if (!inst?.livePack) {
    if (!inst?.syncId || !inst.syncedTo?.length || friendsStatus.value !== 'online') return;
    const session=liveConnection;
    if(!session||!sameLiveSession(session))return;
    clearTimeout(legacySyncTimers.get(inst.id));
    legacySyncTimers.set(inst.id, setTimeout(() => {
      legacySyncTimers.delete(inst.id);
      if (inst.livePack || !instById(inst.id) || !sameLiveSession(session)) return;
      const data = {
        v: 1, sid: inst.syncId, n: inst.name, g: inst.version, l: inst.loader,
        m: Object.keys(inst.installedFiles || {}), types: inst.installedTypes || {},
      };
      const code = 'MCL1:' + btoa(unescape(encodeURIComponent(JSON.stringify(data))));
      for (const to of inst.syncedTo) friendsSend({ t: 'sync_pack', to, sid: inst.syncId, code });
    }, 650));
    return;
  }
  if(!sharedPackEnabled(inst)||inst.liveReviewRequired){inst.liveReviewRequired=true;inst.livePack.dirty=(Number(inst.livePack.dirty)||0)+1;return;}
  const view = liveViews.value[inst.livePack.id];
  if (view?.role === 'viewer' || (!view && !['owner', 'editor'].includes(inst.livePack.role))) return;
  inst.livePack.dirty = (inst.livePack.dirty || 0) + 1;
  queueLiveSync(inst);
}
async function syncExistingInstance(inst,data,fromName='',current=()=>true){
  inst=instById(inst?.id);
  if(!inst||shareBusy.value||isBusy.value||inst.installing||!current())return false;
  shareBusy.value=true;
  const valid=()=>instById(inst.id)===inst&&inst.version===data.g&&inst.loader===data.l&&!isRunning(inst.id)&&current();
  let locked=false,added=0;
  try{
    const plan=legacyPlan(inst,data);
    const resolvedTypes=plan.add.length?{...data.types,...await resolveProjectTypes(plan.add)}:data.types;
    if(!valid()||isBusy.value)throw Error('LIVE_BUSY');
    liveApplyCount.value++;locked=true;
    // Do not remove any existing files until every desired addition was
    // actually installed. The remote inbox remains the retry source.
    for(const slug of plan.add){
      if(!valid())throw Error('LIVE_TRANSFER_NETWORK');
      const ok=await installProject(slug,resolvedTypes[slug]||'mod',slug,'',inst,{silent:true,skipSync:true});
      if(ok&&Object.prototype.hasOwnProperty.call(inst.installedFiles||{},slug))added++;
    }
    if(added!==plan.add.length)throw Error('LIVE_LEGACY_PARTIAL');
    if(!valid())throw Error('LIVE_TRANSFER_NETWORK');
    const res=await boundedRead(invoke('check_content_updates',{instanceId:inst.id,spec:specOf(inst)}),t('liveTimeout'));
    const updates=Array.isArray(res)?res:(res?.updates||[]);
    for(const u of updates){
      if(!valid())throw Error('LIVE_TRANSFER_NETWORK');
      if(plan.want.has(u.slug)&&!await applyUpdate(u,inst,true,true))throw Error('LIVE_LEGACY_PARTIAL');
    }
    for(const slug of plan.remove){
      if(!valid())throw Error('LIVE_TRANSFER_NETWORK');
      const file=inst.installedFiles?.[slug];
      if(!file)continue;
      const folder=folderFor(inst.installedTypes?.[slug]||'mod',inst);
      if(!folder)throw Error('LIVE_LEGACY_PROFILE_MISMATCH');
      await invoke('remove_content',{folder,fileName:file});
      const copy={...(inst.installedFiles||{})};delete copy[slug];inst.installedFiles=copy;
      if(inst.installedTypes){const types={...inst.installedTypes};delete types[slug];inst.installedTypes=types;}
    }
    invalidateUpdatesCache(inst.id);
    if(fromName)notify(added>0?t('syncUpdatedToast',{name:inst.name,from:fromName,added}):t('syncRemovedToast',{name:inst.name,from:fromName}),'success');
    else notify(t('shareDone',{failed:0}),'success','share-import');
    return true;
  }catch(e){notify(liveError(e),'error','share-import');return false;}
  finally{
    if(locked)liveApplyCount.value--;
    shareBusy.value=false;
    if(routeInstance.value?.id===inst.id)void refreshContent();
  }
}
function queueLegacyInbox(syncs){
  const session=liveConnection;if(!session||!sameLiveSession(session))return;
  for(const entry of syncs){
    if(typeof entry?.id!=='string'||typeof entry.sid!=='string'||typeof entry.from!=='string'||legacyAttempted.has(entry.id))continue;
    const inst=instances.value.find(i=>legacyTarget(i,entry.from,entry.sid));
    if(!inst)continue; // Retain the server record if no authorized local target.
    try{
      const data=parseLegacyShare(entry.code);
      if(data.sid!==entry.sid)continue;
      legacyPending.set(inst.id,{entry,data,inst,session});
    }catch{reportDiagnostic('network','LIVE_LEGACY_CODE_INVALID',{route:'friends'});}
  }
  void drainLegacyInbox();
}
async function drainLegacyInbox(){
  if(legacyDraining||shareBusy.value||isBusy.value)return;
  legacyDraining=true;
  try{
    while(legacyPending.size&&!shareBusy.value&&!isBusy.value){
      const [id,job]=legacyPending.entries().next().value;legacyPending.delete(id);
      const {entry,data,inst,session}=job;
      if(legacyAttempted.has(entry.id))continue;
      const current=()=>sameLiveSession(session)&&legacyTarget(instById(id),entry.from,entry.sid);
      if(!current())continue;
      legacyAttempted.add(entry.id);
      if(legacyAttempted.size>100)legacyAttempted.delete(legacyAttempted.values().next().value);
      const applied=await syncExistingInstance(inst,data,friendDisplayName(entry.from),current);
      if(applied&&current())friendsSend({t:'sync_clear',id:entry.id});
    }
  }finally{legacyDraining=false;}
}
async function copyShareCode(inst) {
  try {
    const code = await ensureLiveCode(inst);if(!code)return;
    await navigator.clipboard.writeText(code);
    notify(t('liveCopied'), 'success');
  } catch (e) {
    if(instById(inst?.id)===inst){liveActionFailure(inst,'toggle',e);liveNotify(inst,liveError(e),'error');}else notify(liveError(e),'error','live-transfer');
  }
}
async function importShareCode(codeArg, fromOwner = '') {
  if(shareBusy.value)return false;
  const input=(typeof codeArg==='string'?codeArg:shareInput.value).trim();
  if(input.startsWith('MCL2:'))return importLiveCode(input);
  let data;
  try{data=parseLegacyShare(input);}catch(e){notify(liveError(e),'error');return false;}
  if(!await importReview(data.n,data.g,data.l,fromOwner||ux('Код друга','Friend code'),fromOwner&&instances.value.find(inst=>legacyTarget(inst,fromOwner,data.sid))?.name))return false;
  if(data.sid&&fromOwner){
    const existing=instances.value.find(inst=>legacyTarget(inst,fromOwner,data.sid));
    if(existing){
      const session=liveConnection;
      const applied=await syncExistingInstance(existing,data,fromOwner,()=>sameLiveSession(session)&&legacyTarget(instById(existing.id),fromOwner,data.sid));
      if(applied){showCreate.value=false;shareInput.value='';}
      return applied;
    }
  }
  shareBusy.value = true;
  let cancelled = false;
  const id = newId();
  const inst = {
    id, name: data.n.slice(0, 48) || t('myInstanceDefault'), version: data.g, loader: data.l, iconUrl: '',
    created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
    syncFrom: data.sid ? { sid: data.sid, owner: fromOwner || '' } : undefined,
    installing:true,
  };
  instances.value.push(inst);
  selectedId.value = id;
  targetId.value = id;
  showCreate.value = false;
  shareInput.value = '';
  go('instance', { id, tab: 'content' });

  const total = data.m.length;
  const shareTaskId = startTask(
    inst.name,
    t('shareImporting', { i: 0, n: total }),
    '',
    'share-import',
    true,
    () => { cancelled = true; }
  );
  const tkObj = tasks.value.find(x => x.id === shareTaskId);
  if (tkObj) tkObj.total = total;

  let nextIdx = 0;
  let doneCount = 0;
  let failed = 0;
  notify(t('shareImporting', { i: 0, n: total }), 'info', 'share-import');

  try {
  const resolvedTypes = { ...(data.types || {}), ...(await resolveProjectTypes(data.m)) };
  const workerCount = Math.min(4, Math.max(1, total));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (!cancelled) {
      const i = nextIdx++;
      if (i >= total) break;
      const slug = data.m[i];
      const target=instById(id);
      if(!target){failed++;cancelled=true;break;}
      const ok=await installProject(slug,resolvedTypes[slug]||'mod',slug,'',target,{silent:true,skipSync:true});
      if(!ok||!Object.prototype.hasOwnProperty.call(target.installedFiles||{},slug))failed++;
      doneCount++;
      if (tkObj) {
        tkObj.done = doneCount;
        tkObj.subtitle = t('shareImporting', { i: doneCount, n: total });
      }

    }
  }));

  }catch(e){failed=Math.max(1,failed);reportDiagnostic('network',e,{operation:'install_mod',route:route.value.name});}
  finally{shareBusy.value=false;const target=instById(id);if(target)target.installing=false;}
  if (cancelled) {
    finishTask(shareTaskId, false, t('shareCancelled'));
    if (tauri) {
      if (!await persistToDisk(true)) return;
      try { await invoke('delete_instance_dir', { instanceId: id }); }
      catch (e) { notify(t('errDelete', { e }), 'error'); return; }
    }
    instances.value = instances.value.filter(x => x.id !== id);
    if (selectedId.value === id) selectedId.value = instances.value[0]?.id || null;
    if (targetId.value === id) targetId.value = selectedId.value;
    if (route.value.name === 'instance' && route.value.id === id) go('library');
    notify(t('shareCancelled'), 'info', 'share-import');
    return false;
  }
  finishTask(shareTaskId, failed===0, failed?t('shareDone',{failed}):undefined);
  if (route.value.name === 'instance' && route.value.id === id) refreshContent();
  notify(t('shareDone', { failed }), failed ? 'error' : 'success', 'share-import');
  return failed===0;
}

/* ---- друзья: присутствие и обмен сборками через небольшой WebSocket-сервер ---- */
const savedFriendsCache=load('mcl.friendsScoped',null);
function currentFriendsCacheOwner(){try{const {socket,login}=liveAccount();return {socket,login};}catch{return null;}}
let friendsViewOwner=sameFriendsCacheOwner(savedFriendsCache?.owner,currentFriendsCacheOwner())?savedFriendsCache.owner:null;
const friendsState = ref({
  // Legacy unscoped cache remains on disk; don't display or restore it
  // under an unverifiable/new account. The server is authoritative on login.
  friends: friendsViewOwner&&Array.isArray(savedFriendsCache?.friends) ? savedFriendsCache.friends.map(f=>({...f,online:false,playing:null})) : [],
  requests: [],
  inbox: [],
});
const friendsStatus = ref('off'); // off | connecting | online | error
const friendsOnlineCount = ref(0);
const friendInput = ref('');
const sentRequest = ref('');
watch([friendsStatus,()=>settings.value.pcLogin],()=>{sentRequest.value='';});
watch(()=>friendsState.value.friends,rows=>{if(rows?.some(f=>f.name===sentRequest.value))sentRequest.value='';});
const friendProfileName = ref(null);
const activeFriendProfile = computed(() =>
  friendProfileName.value ? friendsState.value.friends.find(f => f.name === friendProfileName.value) || null : null
);
const friendDisplayName = (f) => (typeof f === 'string' ? f.split('#')[0] : (f?.nick || String(f?.name || '').split('#')[0] || 'Steve'));
const friendElySkin = (f) => {
  if (!f) return '';
  const av = String(f.avatar || '');
  if (av && !av.includes('skinsystem.ely.by/skins/')) return '';
  if (f.accountType === 'elyby' || av.includes('skinsystem.ely.by/skins/')) {
    const nick = friendDisplayName(f);
    return av.includes('skinsystem.ely.by/skins/')
      ? av
      : `https://skinsystem.ely.by/skins/${encodeURIComponent(nick)}.png`;
  }
  return '';
};
const friendAvatar = (name, avatar = '') => {
  if (avatar && !avatar.includes('skinsystem.ely.by/skins/')) return avatar;
  const nick = String(name || 'Steve').split('#')[0];
  return `https://mc-heads.net/avatar/${encodeURIComponent(nick)}/64`;
};
function selfFriendAvatar() {
  if (settings.value.customAvatar) return settings.value.customAvatar;
  if (settings.value.accountType === 'elyby' && settings.value.elyby?.username) {
    return `https://skinsystem.ely.by/skins/${encodeURIComponent(settings.value.elyby.username)}.png`;
  }
  return offlineAvatarUrl.value;
}
function removeCachedFriend(name) {
  const k = String(name || '').toLowerCase();
  const cache=load('mcl.friendsScoped',null);
  if(sameFriendsCacheOwner(cache?.owner,currentFriendsCacheOwner())&&Array.isArray(cache.friends))save('mcl.friendsScoped',{owner:cache.owner,friends:cache.friends.filter(x=>String(x?.name||'').toLowerCase()!==k)});
  friendsState.value.friends = friendsState.value.friends.filter(x => String(x?.name || '').toLowerCase() !== k);
}
let fws = null;
let fTimer = null;
let fFirstState = true;
let fRestoredSent = false;
let fHelloAcked = false;
const pcAuthForm = ref({ mode: 'login', login: '', password: '', loading: false, error: '' });
let pendingPcAuthPayload = null,fAuthEndpoint='',fHandshakeAccount=null,fHandshakeTimer=null;
const friendsSend = (o) => { if(!remoteFeatureEnabled(remoteFeatureForSocialAction(o?.t)))return false;if(!liveConnection||!sameLiveSession(liveConnection))return false;try{fws.send(JSON.stringify(o));return true;}catch{return false;} };
function sendPresence() {
  const name = runningIds.value.length ? instById(runningIds.value[0])?.name : null;
  const sharePlaying = settings.value.sharePlaying;
  friendsSend({ t: 'presence', sharePlaying, playing: sharePlaying ? name || null : null });
}
let authDeadline;
let reconnectAttempt = 0;
const clearFriendsHandshake=()=>{clearTimeout(fHandshakeTimer);fHandshakeTimer=null;fHandshakeAccount=null;};
function disconnectFriendsSocket(){
  clearFriendsHandshake();invalidateLiveConnection();friendsOnlineCount.value=0;
  const ws=fws;fws=null;if(ws){ws.onclose=null;try{ws.close()}catch{}}
}
function scheduleFriendsReconnect(){
  clearTimeout(fTimer);
  if(events.signal.aborted||!diskReady||!settings.value.onboarded||pcAuthForm.value.loading||!hasBoundLiveAccount(settings.value))return;
  fTimer=setTimeout(friendsConnect,Math.min(30000,2000*2**Math.min(4,reconnectAttempt++))+Math.random()*500);
}
function failAuth(message=t('authTimeoutMsg')) {
  clearTimeout(authDeadline);
  pendingPcAuthPayload=null;fAuthEndpoint='';
  if (!pcAuthForm.value.loading) return;
  pcAuthForm.value.loading=false;pcAuthForm.value.error=message;pcAuthForm.value.password='';
  disconnectFriendsSocket();
  friendsStatus.value=hasBoundLiveAccount(settings.value)?'error':'auth_required';
  scheduleFriendsReconnect();
}
function submitPcAuth() {
  if (pcAuthForm.value.loading) return;
  if(pcAuthForm.value.mode==='register'&&!allowRemoteFeature('socialRegistrations',false)){pcAuthForm.value.error=t('remoteFeatureUnavailable');return;}
  const login=(pcAuthForm.value.login||'').trim().replace(/^@+/,'');
  const password=pcAuthForm.value.password||'';
  if(!/^[a-zA-Z0-9_.-]{3,24}$/.test(login)){
    pcAuthForm.value.error=lang.value==='ru'?'Логин: 3–24 символа (латиница, цифры, _ . -)':'Login: 3–24 chars (a-z, 0-9, _ . -)';return;
  }
  if(password.length<4||password.length>64){
    pcAuthForm.value.error=lang.value==='ru'?'Пароль: от 4 до 64 символов':'Password: 4–64 characters';return;
  }
  let address;try{address=secureFriendsEndpoint(settings.value.friendsServer)}catch(e){pcAuthForm.value.error=liveError(liveFailureCode(e)||'LIVE_ENDPOINT_INVALID');return}
  pcAuthForm.value.error='';pcAuthForm.value.loading=true;
  clearTimeout(fDebounce);clearTimeout(authDeadline);
  fAuthEndpoint=address.socket;
  // A free Render service may take about one minute to wake. Separate
  // connection and protocol deadlines; never automatically resend a password.
  authDeadline=setTimeout(failAuth,90000);
  pendingPcAuthPayload={
    sharePlaying:settings.value.sharePlaying,t:pcAuthForm.value.mode==='register'?'register':'login',
    login,password,nick:activeUsername.value,avatar:selfFriendAvatar(),
    accountType:settings.value.accountType==='elyby'?'elyby':'offline',bio:settings.value.friendBio||'',
  };
  friendsConnect();
}
function logoutPcAccount() {
  clearTimeout(authDeadline);clearTimeout(fTimer);
  pendingPcAuthPayload=null;fAuthEndpoint='';
  pcAuthForm.value.loading=false;
  settings.value.pcLogin='';settings.value.pcToken='';settings.value.pcAccountEndpoint='';
  pcAuthForm.value.password='';pcAuthForm.value.error='';
  persistToDisk(true);friendsConnect();
}
function friendsConnect() {
  clearTimeout(fTimer);disconnectFriendsSocket();
  if(!sameFriendsCacheOwner(friendsViewOwner,currentFriendsCacheOwner())){
    friendsViewOwner=null;friendsState.value={friends:[],requests:[],inbox:[]};friendProfileName.value=null;
  }
  if(!diskReady||!settings.value.onboarded||events.signal.aborted)return;
  let address;
  try{address=secureFriendsEndpoint(settings.value.friendsServer)}
  catch(e){
    const code=liveFailureCode(e)||'LIVE_ENDPOINT_INVALID';
    friendsStatus.value='off';
    if(pcAuthForm.value.loading)failAuth(liveError(code));
    reportDiagnostic('network',code,{operation:'friends-connect',route:route.value.name});
    return;
  }
  if(!pendingPcAuthPayload&&!hasBoundLiveAccount(settings.value)){
    friendsStatus.value='auth_required';friendsState.value={friends:[],requests:[],inbox:[]};return;
  }
  if(pendingPcAuthPayload&&fAuthEndpoint!==address.socket){failAuth(liveError('LIVE_ACCOUNT_MISMATCH'));return}
  friendsStatus.value='connecting';
  let ws;
  try{ws=new WebSocket(address.socket)}catch{
    if(pcAuthForm.value.loading)failAuth();else{friendsStatus.value='error';scheduleFriendsReconnect()}
    return;
  }
  fws=ws;
  let wsAccount=null,authAttempt=null;
  const addressCurrent=()=>{try{return secureFriendsEndpoint(settings.value.friendsServer).socket===address.socket}catch{return false}};
  const identityCurrent=()=>{try{return sameLiveIdentity(wsAccount,liveAccount())}catch{return false}};
  const disconnected=(code='LIVE_TRANSFER_NETWORK')=>{
    if(fws!==ws)return;
    reportDiagnostic('network',code,{operation:'friends-connect',route:route.value.name,severity:'warning'});
    if(pcAuthForm.value.loading){failAuth();return}
    disconnectFriendsSocket();friendsStatus.value=hasBoundLiveAccount(settings.value)?'error':'auth_required';scheduleFriendsReconnect();
  };
  function armHandshake(ms){
    clearTimeout(fHandshakeTimer);
    fHandshakeTimer=setTimeout(()=>disconnected('FRIENDS_CONNECT_TIMEOUT'),ms);
  }
  armHandshake(75000);
  ws.onopen=()=>{
    if(fws!==ws)return;
    fFirstState=true;fRestoredSent=false;fHelloAcked=false;
    if(!addressCurrent()){disconnected();return}
    armHandshake(15000);
    try{
      if(pendingPcAuthPayload){
        if(!pcAuthForm.value.loading||fAuthEndpoint!==address.socket){failAuth(liveError('LIVE_ACCOUNT_MISMATCH'));return}
        authAttempt=normalizeLogin(pendingPcAuthPayload.login);
        const payload=pendingPcAuthPayload;pendingPcAuthPayload=null;
        ws.send(JSON.stringify(payload));
      }else{
        wsAccount=liveAccount();fHandshakeAccount={...wsAccount,socketRef:ws};
        ws.send(JSON.stringify({t:'auth_token',sharePlaying:settings.value.sharePlaying,login:settings.value.pcLogin,token:settings.value.pcToken,
          nick:activeUsername.value,avatar:selfFriendAvatar(),accountType:settings.value.accountType==='elyby'?'elyby':'offline',bio:settings.value.friendBio||''}));
      }
    }catch{disconnected()}
  };
  ws.onmessage=e=>{
    if(fws!==ws)return;
    if(!addressCurrent()||(fHelloAcked&&!identityCurrent())){disconnected();return}
    let m;try{m=JSON.parse(e.data)}catch{return}
    if(!m||typeof m.t!=='string')return;
    if(m.t==='stats'){
      if(fHelloAcked&&Number.isFinite(m.onlineCount))friendsOnlineCount.value=m.onlineCount;
      return;
    }
    if(m.t==='auth_ok'){
      if(!authAttempt||!pcAuthForm.value.loading||normalizeLogin(m.login)!==authAttempt||fAuthEndpoint!==address.socket){disconnected();return}
      try{wsAccount=boundLiveIdentity({friendsServer:address.socket,pcAccountEndpoint:address.socket,pcLogin:m.login,pcToken:m.token})}
      catch{disconnected('FRIENDS_RESPONSE_INVALID');return}
      // A token is only reusable with this authenticated socket endpoint.
      // Set the pending identity before the reactive credentials watcher.
      fHandshakeAccount={...wsAccount,socketRef:ws};
      authAttempt=null;fAuthEndpoint='';clearTimeout(authDeadline);
      pcAuthForm.value.loading=false;pcAuthForm.value.error='';pcAuthForm.value.password='';
      settings.value.pcLogin=m.login;settings.value.pcToken=wsAccount.token;settings.value.pcAccountEndpoint=wsAccount.socket;
      persistToDisk(true);notify(t('pcAuthSuccess',{login:settings.value.pcLogin}),'success');
      return;
    }
    if(m.t==='auth_unavailable'){
      if(!reconnectAttempt)notify(lang.value==='ru'?'Сервер не нашёл данные аккаунтов. Повторим подключение позже.':'Account storage is unavailable; reconnecting later.','error');
      disconnected();return;
    }
    if(m.t==='auth_expired'){
      if(!identityCurrent()){disconnected();return}
      clearTimeout(authDeadline);pcAuthForm.value.loading=false;pcAuthForm.value.password='';
      if(settings.value.pcLogin&&!pcAuthForm.value.login)pcAuthForm.value.login=settings.value.pcLogin;
      settings.value.pcLogin='';settings.value.pcToken='';settings.value.pcAccountEndpoint='';
      disconnectFriendsSocket();friendsStatus.value='auth_required';
      pcAuthForm.value.error=lang.value==='ru'?'Сессия аккаунта истекла, войдите снова.':'Session expired. Sign in again.';
      persistToDisk(true);notify(pcAuthForm.value.error,'error');return;
    }
    if(m.t==='live_response'){
      const pending=liveRequests.get(m.request);
      if(!pending||pending.socket!==ws)return;
      clearTimeout(pending.timeout);liveRequests.delete(m.request);
      if(!sameLiveSession(pending.account,ws))pending.reject('LIVE_TRANSFER_NETWORK');
      else if(typeof m.error==='string'&&m.error)pending.reject(m.error);
      else if(validLivePack(m.pack,pending.expectedId))pending.resolve(m.pack);
      else pending.reject('LIVE_RESPONSE_INVALID');
      return;
    }
    if(m.t==='live_changed'){
      if(!fHelloAcked||!validLivePack(m.pack)||!liveReady())return;
      recordLiveView(m.pack);
      for(const inst of instances.value)if(sharedPackEnabled(inst)&&!inst.liveReviewRequired&&inst.livePack?.id===m.pack?.id&&(inst.livePack.dirty||inst.livePack.revision<m.pack.revision))queueLiveSync(inst);
      return;
    }
    if(m.t==='state'){
      if(!identityCurrent()){disconnected();return}
      m=validFriendsState(m);
      if(!m){reportDiagnostic('network','FRIENDS_RESPONSE_INVALID',{operation:'friends-connect',route:route.value.name});return}
      if(!fHelloAcked){
        clearFriendsHandshake();reconnectAttempt=0;liveConnection={...wsAccount,socketRef:ws};
        fHelloAcked=true;friendsStatus.value='online';liveViews.value={};sendPresence();void resumeLivePacks();
      }
      if(Number.isFinite(m.onlineCount))friendsOnlineCount.value=m.onlineCount;
      const prev=friendsState.value,dedupFriends=m.friends;
      friendsState.value={friends:dedupFriends,requests:m.requests,inbox:m.inbox};
      friendsViewOwner={socket:wsAccount.socket,login:wsAccount.login};
      const saved=load('mcl.friendsScoped',null);
      const cached=sameFriendsCacheOwner(saved?.owner,friendsViewOwner)?saved.friends:[];
      const serverKeys=new Set(m.friends.map(f=>String(f.name).toLowerCase()));
      const missing=Array.isArray(cached)?cached.filter(c=>c?.name&&!serverKeys.has(String(c.name).toLowerCase())):[];
      if(!fRestoredSent&&missing.length){fRestoredSent=true;friendsSend({t:'restore_friends',items:missing})}
      else save('mcl.friendsScoped',{owner:friendsViewOwner,friends:dedupFriends.map(f=>({
        name:f.name,nick:f.nick||friendDisplayName(f),avatar:f.avatar||'',accountType:f.accountType||'offline',bio:f.bio||'',lastSeen:f.lastSeen||null,
      }))});
      if(!fFirstState){
        if(m.requests.length>prev.requests.length)notify(t('friendRequestNew'),'info');
        if(m.inbox.length>prev.inbox.length)notify(t('friendShareNew',{name:friendDisplayName(m.inbox[m.inbox.length-1].from)}),'info');
      }
      fFirstState=false;if(Array.isArray(m.syncs)&&m.syncs.length)queueLegacyInbox(m.syncs);
    }else if(m.t==='error'){
      const message=typeof m.msg==='string'?safeLog(m.msg).slice(0,320):liveError('LIVE_SERVER_ERROR');
      if(pcAuthForm.value.loading){failAuth(message);return}
      notify(message,'error');
    }
  };
  ws.onclose=()=>disconnected();
  ws.onerror=()=>disconnected();
}
let fDebounce = null;
watch(() => [settings.value.friendsServer, friendHandle.value, settings.value.pcToken, settings.value.pcAccountEndpoint,settings.value.onboarded], () => {
  clearTimeout(fDebounce);
  if(pcAuthForm.value.loading){
    let target='';try{target=secureFriendsEndpoint(settings.value.friendsServer).socket}catch{}
    if(!settings.value.onboarded||fAuthEndpoint!==target){failAuth(liveError('LIVE_ACCOUNT_MISMATCH'));return}
  }
  // The token may have arrived just before the authenticated state. Preserve
  // this exact pending socket, without letting it send social operations yet.
  if(liveConnection&&sameLiveSession(liveConnection)&&settings.value.onboarded)return;
  try{if(fHandshakeAccount?.socketRef===fws&&fws?.readyState===1&&sameLiveIdentity(fHandshakeAccount,liveAccount())&&settings.value.onboarded)return}catch{}
  if(friendsViewOwner&&!sameFriendsCacheOwner(friendsViewOwner,currentFriendsCacheOwner())){
    friendsViewOwner=null;friendsState.value={friends:[],requests:[],inbox:[]};friendProfileName.value=null;
  }
  const previous=liveConnection;
  if(previous){
    let next=null;try{next=liveAccount();}catch{}
    if(!next||previous.socket!==next.socket||previous.login!==next.login){
      friendsState.value={friends:[],requests:[],inbox:[]};friendProfileName.value=null;
    }
    friendsStatus.value=hasBoundLiveAccount(settings.value)?'connecting':'auth_required';
  }
  invalidateLiveConnection();
  fDebounce = setTimeout(()=>{
    if(liveConnection&&sameLiveSession(liveConnection)&&settings.value.onboarded)return;
    friendsConnect();
  }, 600);
}, { immediate: true });
watch(() => [settings.value.accountType, settings.value.elyby?.username, settings.value.offlineAvatar, settings.value.customAvatar], () => {
  if (friendsStatus.value === 'online') {
    friendsSend({
      t: 'profile',
      nick: activeUsername.value,
      accountType: settings.value.accountType === 'elyby' ? 'elyby' : 'offline',
      avatar: selfFriendAvatar(),
    });
  }
});
watch([runningIds, () => settings.value.sharePlaying], sendPresence, { deep: true });
watch([shareBusy,activeIds,busyCount,liveApplyCount],()=>{if(!shareBusy.value&&!isBusy.value)void drainLegacyInbox();},{deep:true});
watch([activeIds, busyCount], () => {
  if (busyCount.value) return;
  for (const inst of instances.value) {
    if (sharedPackEnabled(inst) && !inst.liveReviewRequired && (inst.livePack.dirty || liveViews.value[inst.livePack.id]?.revision > inst.livePack.revision)) {
      queueLiveSync(inst);
    }
  }
}, { deep: true });
// Social mutations are never queued during reconnect; continue showing cached profiles read-only.
function sendSocialAction(message) {
  if(!allowRemoteFeature(remoteFeatureForSocialAction(message?.t)))return false;
  if(friendsStatus.value==='online' && fws?.readyState===1) {
    if(friendsSend(message))return true;
  }
  notify(t('friendsStatus_error'),'error');return false;
}
function addFriend() {
  const n = friendInput.value.trim().replace(/^@+/, '');
  if (!n) return;
  const low = n.toLowerCase();
  const selfLogin = String(settings.value.pcLogin || '').trim().toLowerCase();
  const selfHandle = String(friendHandle.value || '').trim().replace(/^@+/, '').toLowerCase();
  const selfNick = String(activeUsername.value || '').trim().toLowerCase();
  const selfTag = String(settings.value.friendTag || '').trim().toLowerCase();
  if ((selfLogin && low === selfLogin) || low === selfHandle || low === selfNick || (selfTag && (low === `#${selfTag}` || low === selfTag))) {
    notify(t('cantAddSelf'), 'error');
    return;
  }
  if(!sendSocialAction({ t: 'add', to: n }))return;
  sentRequest.value=n;
  friendInput.value = '';
}
async function sendBuildToFriend(f, instOverride = null) {
  if(!allowRemoteFeature('legacyShares'))return;
  const inst = instOverride || activeInstance.value;
  if (!inst) return;
  try {
    const channel=fws;
    if(friendsStatus.value!=='online'||channel?.readyState!==1){notify(t('friendsStatus_error'),'error');return;}
    const code = await ensureLiveCode(inst);if(!code)return;
    if(channel!==fws||!sharedPackEnabled(inst)){notify(t('friendsStatus_error'),'error');return;}
    const queued=sendSocialAction({
      t: 'share', to: f.name, code, instName: inst.name, mcVersion: inst.version,
      loader: inst.loader, modsCount: Object.keys(inst.installedFiles || {}).length,
    });
    if(queued)notify(lang.value==='ru' ? `Запрос на отправку «${inst.name}» для ${f.name} передан серверу` : `Share request for ${inst.name} with ${f.name} sent to server`, 'info');
  } catch (e) { notify(liveError(e), 'error', 'live-transfer'); }
}
async function importFromInbox(item) {
  const session=liveConnection;
  if(!session||!sameLiveSession(session)||shareBusy.value)return;
  const applied=await importShareCode(item.code,item.from);
  if(applied&&sameLiveSession(session))friendsSend({t:'inbox_clear',id:item.id});
}

/* delete confirm */
const confirmDelete = ref(null);
const iconInputRef = ref(null);
const iconFileTarget = ref(null);
function pickIconFile(target) {
  iconFileTarget.value = target || routeInstance.value;
  iconInputRef.value?.click();
}
function onIconSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  const target = iconFileTarget.value || routeInstance.value;
  if (!file || !target) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, 128, 128);
      target.iconUrl = canvas.toDataURL('image/png');
    };
    img.src = String(reader.result);
  };
  reader.readAsDataURL(file);
}

/* Icon Editor modal */
const iconEditor = ref(null);
function openIconEditor(target) {
  iconEditor.value = {
    target: target || routeInstance.value,
    bgId: ICON_BACKGROUNDS[Math.floor(Math.random() * ICON_BACKGROUNDS.length)].id,
    glyphId: ICON_GLYPHS[Math.floor(Math.random() * ICON_GLYPHS.length)].id,
  };
}
const iconEditorBg = computed(() =>
  ICON_BACKGROUNDS.find(b => b.id === iconEditor.value?.bgId) || ICON_BACKGROUNDS[0]);
const iconEditorGlyph = computed(() =>
  ICON_GLYPHS.find(g => g.id === iconEditor.value?.glyphId) || ICON_GLYPHS[0]);
function randomizeIconEditor() {
  if (!iconEditor.value) return;
  iconEditor.value.bgId = ICON_BACKGROUNDS[Math.floor(Math.random() * ICON_BACKGROUNDS.length)].id;
  iconEditor.value.glyphId = ICON_GLYPHS[Math.floor(Math.random() * ICON_GLYPHS.length)].id;
}
async function saveIconEditor() {
  if (!iconEditor.value?.target) { iconEditor.value = null; return; }
  const url = await renderIconDataUrl(iconEditor.value.bgId, iconEditor.value.glyphId);
  iconEditor.value.target.iconUrl = url;
  iconEditor.value = null;
}
async function applyRandomIcon(target) {
  if (!target) return;
  const preset = await randomIconPreset();
  target.iconUrl = preset.dataUrl;
}
async function duplicateCurrentInstance(inst) {
  if (!inst) return;
  const nid = newId();
  const copyName = `${inst.name} (${lang.value === 'ru' ? 'копия' : 'copy'})`;
  try {
    await withBusy(() => invoke('duplicate_instance', { sourceId: inst.id, newId: nid }));
    instances.value.push({
      ...JSON.parse(JSON.stringify(inst)),
      id: nid,
      livePack: undefined,liveRecoveryReceipt:undefined,sharedEnabled:false,liveReviewRequired:false,livePausedStatus:undefined,liveEnablePending:undefined,liveEnableUploadStarted:undefined,
      syncId: undefined,
      syncFrom: undefined,
      syncedTo: undefined,
      name: copyName,
      created: Date.now(),
      lastPlayed: null,
    });
    selectedId.value = nid;
    notify(t('duplicatedMsg', { name: copyName }), 'success');
    go('instance', { id: nid, tab: 'content' });
  } catch (e) { notify(e, 'error'); }
}
const exportingMrpack=ref(false);
async function exportCurrentMrpack(inst) {
  if (!inst || inst.installing || !diskReady || isBusy.value || exportingMrpack.value) return;
  exportingMrpack.value=true;
  try {
    // Native Save As streams directly into a temporary file next to the chosen
    // destination. Never materialize the archive in WebView memory.
    const receipt = await withBusy(() => invoke('export_mrpack', {
      instanceId: inst.id, name: inst.name, version: inst.version, loader: inst.loader,
    }));
    if(receipt===null)return; // user cancelled the picker
    if(!receipt||typeof receipt.fileName!=='string'||!receipt.fileName||!Number.isFinite(receipt.size)||receipt.size<=0)throw new Error('EXPORT_FAILED');
    notify(t('exportedMrpackMsg', { name: receipt.fileName }), 'success');
  } catch (e) {
    const code=String(e?.message||e).match(/^EXPORT_[A-Z_]+/)?.[0];
    const messages={
      EXPORT_BUSY:['Дождитесь завершения операции над сборкой и повторите экспорт.','Wait for the instance operation to finish, then try exporting again.'],
      EXPORT_TARGET_EXISTS:['Файл уже существует. Выберите другое имя, чтобы его не перезаписывать.','This file already exists. Choose another name so it is not overwritten.'],
      EXPORT_UNSAFE_TARGET:['Выберите другую безопасную папку для сохранения.','Choose a different safe folder for the export.'],
      EXPORT_INVALID_SOURCE:['Файлы сборки не прошли проверку путей. Проверьте содержимое сборки.','The instance files did not pass path validation. Check the instance contents.'],
      EXPORT_TOO_LARGE:['Сборка превышает допустимый размер архива. Уменьшите объём содержимого.','The instance exceeds the supported archive size. Reduce its contents.'],
      EXPORT_LOADER_VERSION_UNAVAILABLE:['Не удалось определить точную версию загрузчика. Подключитесь к сети или проверьте установку сборки.','The exact loader version is unavailable. Reconnect or check the installed instance.'],
      EXPORT_UNSUPPORTED_LOADER:['Этот загрузчик не поддерживается форматом Modrinth .mrpack.','This loader is not supported by the Modrinth .mrpack format.'],
      EXPORT_FAILED:['Не удалось сохранить модпак. Проверьте свободное место и доступ к папке.','Could not save the modpack. Check available disk space and folder access.']
    };
    notify(messages[code]?.[lang.value==='ru'?0:1]||e,'error',null,!!code);
  } finally { exportingMrpack.value=false; }
}
const importDirPath = ref('');
async function openImportStep() {
  createStep.value = 'import';
  void onLoaderChange(newInst.value);
  if (!importDirPath.value) {
    try { importDirPath.value = await invoke('get_default_mc_dir'); } catch { /* ignore */ }
  }
}
async function runImportInstance() {
  if(loadingVersions.value)return;
  const src = importDirPath.value.trim();
  if (!src || !verifiedChoice(newInst.value)) return;
  const id = newId();
  const name = newInst.value.name.trim() || 'Imported';
  const {version,loader}=newInst.value;
  if(!await importReview(name,version,loader,src)||!showCreate.value||!verifiedChoice(newInst.value))return;
  showCreate.value = false;
  try {
    const n = await withBusy(() => invoke('import_instance_from_dir', { sourcePath: src, instanceId: id }));
    instances.value.push({
      id, name, version, loader,
      created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
    });
    selectedId.value = id;
    targetId.value = id;
    notify(t('importedMsg', { n }), 'success');
    go('instance', { id, tab: 'content' });
  } catch (e) { notify(e, 'error'); }
}
async function deleteInstance(inst) {
  if (!inst||inst.installing||liveCreating.has(inst.id)||liveTransfers.has(inst.id)||isBusy.value||!await persistToDisk(true)) return;
  try { await invoke('delete_instance_dir', { instanceId: inst.id }); }
  catch (e) { notify(e, 'error'); return; }
  notify(t('recoverDone'), 'success');
  instances.value = instances.value.filter(i => i.id !== inst.id);
  delete lastSessions[inst.id];
  delete logsByInstance.value[inst.id];
  logBuffer.delete(inst.id);
  tasks.value=tasks.value.filter(x=>!(x.session&&x.instanceId===inst.id)&&x.source?.params?.id!==inst.id);
  if (selectedId.value === inst.id) selectedId.value = instances.value[0]?.id || null;
  if (targetId.value === inst.id) targetId.value = selectedId.value;
  confirmDelete.value = null;
  await persistToDisk(true);
  go('library');
}

/* ------------------------------------------------------------------ */
/* Launch / stop                                                       */
/* ------------------------------------------------------------------ */
const preLaunchDepsModal = ref(null);
const shaderWarnModal = ref(null);
const preLaunchInstalling = ref(false);
async function installPreLaunchDepsAndPlay() {
  const modal = preLaunchDepsModal.value;
  if (!modal || preLaunchInstalling.value) return;
  const inst=modal.inst,spec=specOf(inst),issuedRoute=routeTicket;
  const sameTarget=()=>!events.signal.aborted&&instById(inst.id)===inst&&specOf(inst)===spec&&!isRunning(inst.id)&&!inst.installing;
  const current=()=>sameTarget()&&preLaunchDepsModal.value===modal&&routeTicket===issuedRoute;
  preLaunchInstalling.value = true;
  let allOk = true,changed=false;
  try {
    for (const d of modal.deps) {
      if(!current()){allOk=false;break;}
      const ok = await installProject(d.slug, 'mod', d.title, d.icon_url || '', inst, { silent: false, force: true, skipSync: true });
      if(ok)changed=true;else allOk=false;
    }
    if(changed&&sameTarget())pushBuildSync(inst);
    if(!current())return;
    try{
      // The dependency dialog may be opened from Command or Library;
      // verify this exact instance directly, never the active instance's list.
      const deps=await metadataWait(invoke('check_missing_deps',{instanceId:inst.id,spec}));
      if(!Array.isArray(deps))throw Error('invalid dependency response');
      if(!current())return;
      if(deps.length){preLaunchDepsModal.value={...modal,deps};return;}
      if(!allOk){preLaunchDepsModal.value=null;notify(lang.value==='ru'?'Установка зависимостей не подтверждена. Повторите запуск.':'Dependency installation was not confirmed. Retry launching.','error');return;}
      preLaunchDepsModal.value = null;
      if(sameTarget()&&routeTicket===issuedRoute)play(inst, modal.serverOverride, true);
    }catch(e){if(current())notify(lang.value==='ru'?'Не удалось проверить зависимости. Повторите попытку.':'Could not verify dependencies. Try again.','error');}
  } finally {
    if(preLaunchDepsModal.value===modal&&!current())preLaunchDepsModal.value=null;
    preLaunchInstalling.value = false;
  }
}
function launchInputsBlocked(){return bootPending.value || !homeDataReady.value || !diskReady || savingVersion.value || !!backingUpWorld.value || !!modOperation.value || liveApplyCount.value>0}
async function play(inst, serverOverride = '', skipDepCheck = false, confirmVersion = null) {
  if (!inst || inst.installing || launchInputsBlocked() || isRunning(inst.id) || hasLocalContentWrite(inst.id)) return;
  const id = inst.id;
  const operation = newId();
  launches[id] = { operation, rpcGame: { name: inst.name, version: inst.version, loader: inst.loader }, phase: 'checking', sent: false, stopped: false, spawned: false };
  const launch = launches[id];
  launch.warnings = 0;
  if (route.value.id===id && historical.value) openSession(id);
  let finalOutcome;
  logBuffer.delete(id);
  logsByInstance.value[id]='';
  crashDismissed.value[id]=false;
  let retryVersion = null;
  try {
    if (!skipDepCheck && tauri && inst.loader !== 'vanilla') {
      let deps;
      try {
        // The metadata request is read-only. Stop waiting immediately and ignore late results.
        deps = await readLaunchDependencies(launch,()=>invoke('check_missing_deps',{instanceId:id,spec:specOf(inst)}),
          lang.value==='ru'?'Истекло время проверки зависимостей (timeout).':'Dependency check timed out.',45000);
      } catch (e) {
        if(launch.stopped)return;
        launch.warnings++;
        appendInstanceLog(id,'WARN: '+safeLog(e));
        if(!await confirmAction(t('checkSkipped'), t('play')))return;
      }
      if (launch.stopped || !instById(id)) return;
      if (Array.isArray(deps) && deps.length) {
        finalOutcome={phase:'blocked'};
        appendInstanceLog(id,ux('Не хватает зависимостей','Missing dependencies')+' · '+deps.map(d=>d.title||d.slug).join(', '));
        preLaunchDepsModal.value = { inst, serverOverride, deps };
        return;
      }
    }
    selectedId.value = id;
    launch.phase = 'preparing';
    launch.sent = true;
    const launchPerformance=effectivePerformance(settings.value,inst);
    const launchSpec=specOf(inst);
    const outcome = await invoke('launch_instance', {
      operation, confirmVersion, concurrency: downloadLimit(settings.value.maxConcurrentDownloads),
      spec: launchSpec,
      username: activeUsername.value.trim() || 'Steve',
      instanceId: inst.id,
      memoryMb: launchPerformance.memoryMb,
      javaPath: launchPerformance.javaPath,
      sharedData: settings.value.sharedData !== false,
      launchOpts: {
        ...launchPerformance.launchOpts,
        win_width: Number(inst.winWidth) || null,
        win_height: Number(inst.winHeight) || null,
        server_address: serverOverride || inst.serverAddress || '',
      },
      auth: settings.value.accountType === 'elyby' && settings.value.elyby?.accessToken
        ? { kind: 'elyby', uuid: settings.value.elyby.uuid, access_token: settings.value.elyby.accessToken }
        : { kind: 'offline' },
    });
    finalOutcome = outcome;
    if(outcome.cleanup_error){
      launch.warnings++;
      reportIssue('cleanup:'+id,inst.name,ux('Не удалось сохранить общие настройки игры','Could not save shared game settings'),{name:'instance',params:{id,tab:'logs'}},outcome.cleanup_error);
    }else if(outcome.started!=null)clearIssue('cleanup:'+id);
    if (outcome.started != null) {
      sessionTime(inst, outcome);
      if(instById(id)===inst)rememberWorkingPerformance(inst,launchPerformance,outcome,launchSpec);
      persistToDisk(true);
    }
    if (outcome.error || outcome.phase==='failed') throw new Error(outcome.error || t('javaExit'));
    if (outcome.phase === 'cancelled') notify(t('phase_cancelled'));
  } catch (e) {
    if (launch.stopped && !launch.sent) return;
    const raw = safeLog(e?.message || e);
    if (raw.startsWith('WORLD_CONFIRM:')) {
      retryVersion = raw.slice('WORLD_CONFIRM:'.length);
    } else {
      const reason = raw.startsWith('WORLD_BUSY') ? t('worldBusy')
        : raw.startsWith('WORLD_VERSION:') ? t('worldVersion', { version: raw.split(':')[1] })
        : raw.startsWith('BUSY:') ? t('busyHint')
        : raw.startsWith('JAVA_EXIT:') ? t('javaExit') + ' ' + raw.slice(10)
        : phaseLabel(id) + ' · ' + raw;
      appendInstanceLog(id, 'ERROR: ' + reason);
      finalOutcome = {...finalOutcome,phase:'failed'};
      if(route.value.name==='home'||route.value.name==='library'||route.value.id===id)openSession(id);
    }
  } finally {
    if (launches[id]?.operation === operation) {
      flushLogs();
      finishSession(launch,finalOutcome);
      lastSessions[id]=launch;
      delete launches[id];
      if(retryVersion===null){
        tasks.value.unshift({id:operation,instanceId:id,session:launch,title:inst.name,log:logsByInstance.value[id],
          status:['failed','blocked'].includes(launch.phase)?'error':'done',iconUrl:inst.iconUrl});
        let retained=0;
        tasks.value=tasks.value.filter(x=>!x.session||++retained<=20);
      }
    }
    if (progress.value.operation === operation) progress.value = { stage: 'done' };
    runningIds.value = runningIds.value.filter(x => x !== id);
    if (launch.spawned && !runningIds.value.length && settings.value.focusOnExit && appWin) {
      appWin.unminimize().then(() => appWin.setFocus()).catch(() => {});
    }
  }
  if (retryVersion && await confirmAction(t('worldConfirm', { version: retryVersion }), t('play'))) {
    if (instById(id)) return play(inst, serverOverride, true, retryVersion);
  }
}
async function requestStop(id, launch) {
  const ticket=stopAttempt(launch);
  try {
    await invoke('stop_instance', { instanceId: id, operation: launch.operation });
  } catch (e) {
    if(launches[id]?.operation===launch.operation&&restoreStopFailure(launch,ticket))notify(e,'error');
  }
}
function stop(inst) {
  const launch = launches[inst?.id];
  if (!beginStop(launch)) return;
  if (launch.sent) requestStop(inst.id, launch);
  else launch.stopChecking?.();
}
const openFolder = (folder = '') => invoke('open_folder', { folder }).catch(e => notify(e, 'error'));
const openUrl = (url) => invoke('open_url', { url }).catch(e => notify(e, 'error'));

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                  */
/* ------------------------------------------------------------------ */
const nf = computed(() => new Intl.NumberFormat(lang.value, { notation: 'compact', maximumFractionDigits: 1 }));
const fmtCount = (n) => nf.value.format(n || 0);
const rtf = computed(() => new Intl.RelativeTimeFormat(lang.value, { numeric: 'auto' }));
function fmtRel(iso) {
  if (!iso) return '';
  const time = typeof iso === 'number' ? iso : new Date(iso).getTime();
  const diff = (time - Date.now()) / 1000;
  const units = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [u, s] of units) if (Math.abs(diff) >= s) return rtf.value.format(Math.round(diff / s), u);
  return t('justNow');
}
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString(lang.value, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const fmtSize = (b) => {
  const unitGb = lang.value === 'ru' ? 'ГБ' : 'GB';
  const unitMb = lang.value === 'ru' ? 'МБ' : 'MB';
  const unitKb = lang.value === 'ru' ? 'КБ' : 'KB';
  if (!b || b <= 0) return `0 ${unitKb}`;
  if (b >= 1073741824) return `${(b / 1073741824).toFixed(2)} ${unitGb}`;
  if (b >= 1048576) return `${(b / 1048576).toFixed(1)} ${unitMb}`;
  return `${Math.max(1, Math.round(b / 1024))} ${unitKb}`;
};

const tagLabel = (c) => {
  const dict = lang.value === 'en' ? CAT_EN : CAT_RU;
  const norm = String(c || '').toLowerCase().trim().replace(/\s+/g, '-');
  return dict[c] || dict[norm] || dict[norm.replace(/_/g, '-')] || c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]/g, ' ');
};
const headerLabel = (h) => {
  const dict = lang.value === 'en' ? HEADER_EN : HEADER_RU;
  return dict[h] || dict[h?.toLowerCase()] || tagLabel(h);
};
const HIDDEN_TAGS = new Set(['babric', 'risugami', 'bta-babric', 'java-agent', 'ornithe', 'legacy-fabric', 'nilloader', 'modloader', 'rift', 'liteloader']);
const LOADER_IDS = ['fabric', 'forge', 'neoforge', 'quilt', 'iris', 'optifine', 'canvas', 'vanilla'];

const iconTags = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polygon', 'polyline', 'title']);
const iconAttrs = new Set('xmlns viewBox width height d x y x1 y1 x2 y2 r rx ry cx cy points transform fill fill-rule stroke stroke-width stroke-linecap stroke-linejoin clip-rule opacity'.split(' '));
function safeSvg(source) {
  if (typeof source !== 'string' || source.length > 65536 || !source.trim().startsWith('<svg')) return '';
  const root = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
  if (root.localName !== 'svg') return '';
  for (const node of [root, ...root.querySelectorAll('*')]) {
    if (!iconTags.has(node.tagName)) return '';
    for (const attr of [...node.attributes]) {
      if (!iconAttrs.has(attr.name) || /url\s*\(/i.test(attr.value)) node.removeAttribute(attr.name);
    }
  }
  return root.outerHTML;
}
const tagIcons = shallowRef({});
const allHitTags = (hit) => (hit.display_categories?.length ? hit.display_categories : hit.categories || [])
  .filter(c => !HIDDEN_TAGS.has(c));
const visibleTags = (hit) => allHitTags(hit).slice(0, 4);
const extraServerTagsCount = (hit) => Math.max(0, allHitTags(hit).length - 3);
function envLabel(h) {
  if (h.project_type && !['mod', 'modpack'].includes(h.project_type)) return '';
  if (h.client_side === 'unsupported') return t('envServer');
  if (h.server_side === 'unsupported') return t('envClient');
  if (h.client_side === 'required' && h.server_side === 'required') return t('envBoth');
  return t('envEither');
}

/* ------------------------------------------------------------------ */
/* Tags (game versions, categories, loaders)                           */
/* ------------------------------------------------------------------ */
const gameVersions = shallowRef([]);
const categoryTags = shallowRef([]);
const loaderTags = shallowRef([]);
const mcList = shallowRef([]);
const mcSource = ref(null), mcError = ref('');
const mcReads=createMetadataReads(async loader=>{
  const data=await invoke('get_mc_versions',{loader});
  const rows=Array.isArray(data)?data:data.versions;
  if(!Array.isArray(rows)||!rows.length)throw Error('VERSION_LIST_EMPTY');
  return Object.assign(rows,{manifestDate:data.manifest_cached_at,loaderDate:data.loader_cached_at});
},{cacheable:(_,rows)=>!rows.manifestDate&&!rows.loaderDate});
const versionNotice=computed(()=>{
  if(loadingVersions.value)return ux('Проверяем версии…','Checking versions…');
  if(mcError.value)return mcError.value;
  const src=mcSource.value;
  if(!src)return '';
  const stamp=ts=>new Date(ts*1000).toLocaleDateString(lang.value);
  const cached=[src.manifestDate&&'Minecraft · '+stamp(src.manifestDate),src.loaderDate&&loaderName(src.loader)+' · '+stamp(src.loaderDate)].filter(Boolean);
  return cached.length?ux('Сохранённый список','Saved list')+' · '+cached.join(' / ')+ux('. Для недостающих файлов нужна сеть.','. Missing files require a connection.'):ux('Список получен из сети','Versions from the network');
});
const verifiedChoice=target=>!loadingVersions.value && !mcError.value && mcSource.value?.loader===target.loader && mcList.value.some(v=>v.id===target.version);
let mcListLoader=null;
const mcRequest = generation();
const loadingVersions = ref(false);
const releaseVersions = computed(() => {
  const list = mcList.value.filter(v => showSnapshots.value || v.kind === 'release').map(v => v.id);
  return list;
});
async function loadMcVersions(loader) {
  const current = mcRequest();
  loadingVersions.value = true;
  mcError.value='';mcSource.value=null;
  if(mcListLoader!==loader){mcListLoader=loader;mcList.value=[];}
  try {
    const versions=await mcReads.get(loader);
    if (!current()||events.signal.aborted) return false;
    mcList.value=versions;
    mcSource.value={loader,manifestDate:versions.manifestDate,loaderDate:versions.loaderDate};
    clearIssue('versions:'+loader);
    return true;
  } catch (e) {
    if (current()&&!events.signal.aborted) {
      mcList.value = [];
      mcError.value=String(e).includes('LOADER_UNAVAILABLE')?ux('Не удалось проверить совместимость','Could not check compatibility')+' · '+loaderName(loader):ux('Не удалось получить список версий','Could not load versions');
      reportIssue('versions:'+loader,loaderName(loader),mcError.value,showCreate.value?{name:'create'}:{name:'instance',params:{id:route.value.id,tab:'options'}},e);
    }
    return false;
  } finally { if (current()) loadingVersions.value = false; }
}
function beginCustom(loader){
  createStep.value='custom';
  createVerQuery.value='';
  if(loader==='vanilla')showSnapshots.value=false;
  if(newInst.value.loader!==loader)newInst.value.version='';
  newInst.value.loader=loader;
  onLoaderChange(newInst.value);
}
async function onLoaderChange(target) {
  if (!await loadMcVersions(target.loader)) return;
  if (releaseVersions.value.length && !releaseVersions.value.includes(target.version)) target.version = releaseVersions.value[0];
}
watch(showSnapshots, () => {
  // A filter must never change the version of an existing instance.
  if (!showCreate.value) return;
  const target = newInst.value;
  if (target && releaseVersions.value.length && !releaseVersions.value.includes(target.version)) target.version = releaseVersions.value[0];
});
const tagReads=createMetadataReads(kind=>invoke('get_tags',{kind}),{limit:3,cacheable:(kind,rows)=>kind!=='game_version'||rows.length>0});
let tagsFlight=null;
function loadTags({warn=false}={}){
  if(!tagsFlight){
    tagsFlight=Promise.all(['game_version','category','loader'].map(kind=>tagReads.get(kind).catch(()=>null))).then(([gv,cat,ld])=>{
      if(events.signal.aborted)return false;
      const changed=(cat!==null&&cat!==categoryTags.value)||(ld!==null&&ld!==loaderTags.value);
      if(gv!==null)gameVersions.value=gv;
      if(cat!==null)categoryTags.value=cat;
      if(ld!==null)loaderTags.value=ld;
      if(changed){
        const icons={};
        for(const item of [...categoryTags.value,...loaderTags.value]){const svg=safeSvg(item.icon);if(svg)icons[item.name]=svg;}
        tagIcons.value=icons;
      }
      return gameVersions.value.length>0;
    }).finally(()=>{tagsFlight=null;});
  }
  return tagsFlight.then(ok=>{
    if(!ok&&warn&&!events.signal.aborted&&route.value.name==='browse')notify(t('errLoadFilters'),'error');
    return ok;
  });
}
watch(()=>route.value.name,page=>{if(['project','instance'].includes(page))void loadTags();},{flush:'post'});

/* ------------------------------------------------------------------ */
/* Browse (Discover content)                                           */
/* ------------------------------------------------------------------ */
const PROJECT_TYPES = computed(() => [
  { id: 'modpack', label: t('typeModpack'), folder: null },
  { id: 'mod', label: t('typeMod'), folder: 'mods' },
  { id: 'resourcepack', label: t('typeResourcepack'), folder: 'resourcepacks' },
  { id: 'datapack', label: t('typeDatapack'), folder: null },
  { id: 'shader', label: t('typeShader'), folder: 'shaderpacks' },
  { id: 'minecraft_java_server', label: t('typeServer'), folder: null },
]);
const projectType = ref('mod');
watch(lang, () => {
  if (route.value.name === 'browse') {
    if (projectType.value === 'minecraft_java_server') refilter();
  }
});
const query = ref('');
const catalogResults=ref(null),catalogSearchInput=ref(null),catalogMenuTrigger=ref(null),catalogMenuPanel=ref(null);
const catalogSearchOpen=ref(false),catalogMenuOpen=ref(false);
function closeCatalogHeader(restore=false){
  const button=catalogSearchOpen.value?catalogSearchInput.value:catalogMenuTrigger.value;
  catalogSearchOpen.value=catalogMenuOpen.value=false;
  if(restore)nextTick(()=>button?.focus({preventScroll:true}));
}
function toggleCatalogSearch(force=false){
  if(catalogSearchOpen.value&&!force){catalogSearchInput.value?.focus();return;}
  catalogResults.value?.backToResults(false);
  catalogMenuOpen.value=false;catalogSearchOpen.value=true;
  nextTick(()=>catalogSearchInput.value?.focus({preventScroll:true}));
}
function toggleCatalogMenu(){
  if(catalogMenuOpen.value){closeCatalogHeader(true);return;}
  catalogSearchOpen.value=false;catalogMenuOpen.value=true;
  nextTick(()=>catalogMenuPanel.value?.querySelector('select,button')?.focus({preventScroll:true}));
}
function catalogOutside(e){
  if(!e.target?.closest?.('.cat-floating-head'))closeCatalogHeader(false);
}
function catalogHeaderEscape(e){
  if(!catalogMenuOpen.value&&query.value){e.preventDefault();e.stopPropagation();query.value='';refilter();return;}
  if(catalogSearchOpen.value&&!catalogMenuOpen.value){catalogSearchInput.value?.blur();catalogSearchOpen.value=false;e.preventDefault();e.stopPropagation();return;}
  if(!catalogSearchOpen.value&&!catalogMenuOpen.value)return;
  e.preventDefault();e.stopPropagation();closeCatalogHeader(true);
}
watch(()=>route.value.name,name=>{if(name!=='browse')closeCatalogHeader(false);});

const serverSource = ref('all');
const localServerSearch = computed(() => projectType.value === 'minecraft_java_server'
  && ['planet', 'saved'].includes(serverSource.value));

const serverFile = ref(null);
async function importServerList(event) {
  const instance = targetInstance.value;
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !instance) return;
  try {
    const text = await file.text();
    const rows = file.name.toLowerCase().endsWith('.json')
      ? JSON.parse(text) : text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const servers = [...(instance.servers || [])];
    const seen = new Set(servers.map(server => server.address.toLowerCase()));
    if (!Array.isArray(rows) || !rows.length) throw new Error();
    for (const row of rows) {
      const address = (typeof row === 'string' ? row : row.address).trim();
      const match = /^([\p{L}\p{N}_.-]+|\[[0-9a-f:]+\])(?::(\d{1,5}))?$/iu.exec(address);
      if (!match || (match[2] && (+match[2] < 1 || +match[2] > 65535))) throw new Error();
      const key = address.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      servers.push({ id: newId(), address, name: String(row.title || row.name || address) });
    }
    const count = servers.length - (instance.servers || []).length;
    instance.servers = servers;
    serverSource.value = 'saved';
    query.value = '';
    fCategories.value = [];
    refilter();
    notify(lang.value === 'ru' ? 'Добавлено серверов: ' + count : 'Servers added: ' + count, 'success');
  } catch {
    notify(lang.value === 'ru' ? 'Проверьте список. Нужен TXT с адресом на строку или JSON с массивом адресов.' : 'Use one address per line or a JSON array of addresses.', 'error');
  }
}

function savedServerHits() {
  const byAddress = new Map();
  for (const server of [...pinnedServers.value, ...(targetInstance.value?.servers || [])]) {
    const address = server.address?.trim();
    if (!address) continue;
    const key = address.toLowerCase();
    byAddress.set(key, {
      slug: 'saved-' + key, address, title: server.title || server.name || address,
      description: address, isCustom: true, icon_url: server.iconUrl || '',
      categories: [], display_categories: [], downloads: 0,
    });
  }
  return [...byAddress.values()];
}

function matchesServer(server) {
  const text = query.value.trim().toLowerCase();
  return [server.title, server.address, server.description, ...server.categories]
    .some(field => field?.toLowerCase().includes(text))
    && (!fCategories.value.length || fCategories.value.some(cat => server.categories.includes(cat)));
}
const sortBy = ref('relevance');
const openDropdown = ref(null);
const sortOptions = computed(() => [
  { value: 'relevance', label: t('sortRelevance') },
  { value: 'downloads', label: t('sortDownloads') },
  { value: 'follows', label: t('sortFollows') },
  { value: 'newest', label: t('sortNewest') },
  { value: 'updated', label: t('sortUpdated') },
]);
const sortLabelText = computed(() => sortOptions.value.find(o => o.value === sortBy.value)?.label || t('sortRelevance'));
const limit = ref(20);
const page = ref(0);
const totalHits = ref(0);
const hits = ref([]);
const DEFAULT_CUSTOM_SERVERS = [{"slug": "custom-funtime", "title": "FunTime", "address": "mc.funtime.su", "description": "Популярный СНГ-сервер с анархией, уникальными ивентами, кастомными предметами и высоким онлайном.", "categories": ["anarchy", "pvp", "survival"], "display_categories": ["anarchy", "pvp", "survival"], "follows": 95000}, {"slug": "custom-holyworld", "title": "HolyWorld", "address": "mc.holyworld.ru", "description": "Крупный русскоязычный сервер: лайт-анархия, классическое выживание, ивенты и кланы.", "categories": ["anarchy", "survival", "pvp"], "display_categories": ["anarchy", "survival", "pvp"], "follows": 88000}, {"slug": "custom-reallyworld", "title": "ReallyWorld", "address": "mc.reallyworld.ru", "description": "Гриферское выживание, дуэли, боссы и постоянные турниры для СНГ-сообщества.", "categories": ["pvp", "survival", "minigames"], "display_categories": ["pvp", "survival"], "follows": 82000}, {"slug": "custom-sunworld", "title": "SunWorld", "address": "mc.sunworld.ru", "description": "СНГ-сервер с анархией, кастомными боссами и сезонами вайпов.", "categories": ["anarchy", "pvp", "survival"], "display_categories": ["anarchy", "pvp"], "follows": 45000}, {"slug": "custom-surebox", "title": "SureBox", "address": "play.surebox.ru", "description": "Бокс-ПВП и мини-игры с быстрым подбором и кастомной прокачкой.", "categories": ["pvp", "minigames"], "display_categories": ["pvp", "minigames"], "follows": 30000}, {"slug": "custom-dexland", "title": "DexLand", "address": "mc.dexland.ru", "description": "Выживание, BedWars, SkyWars и классические мини-игры.", "categories": ["minigames", "survival", "pvp"], "display_categories": ["minigames", "survival"], "follows": 38000}, {"slug": "custom-hypixel", "title": "Hypixel", "address": "mc.hypixel.net", "description": "Крупнейший международный сервер с SkyBlock, BedWars, SkyWars и десятками мини-игр.", "categories": ["minigames", "pvp", "rpg"], "display_categories": ["minigames", "pvp"], "follows": 150000}, {"slug": "custom-2b2t", "title": "2b2t", "address": "connect.2b2t.org", "description": "Старейший анархический сервер Minecraft без правил и вайпов.", "categories": ["anarchy", "survival"], "display_categories": ["anarchy", "survival"], "follows": 70000}];
let customServersCache = null;
async function getCustomServers() {
  if (customServersCache) return customServersCache;
  let list = DEFAULT_CUSTOM_SERVERS;
  try {
    const res = await fetch('https://raw.githubusercontent.com/vansek12/planet-craft/main/servers.json', { cache: 'no-store' });
    if (res.ok) {
      const remote = await res.json();
      if (Array.isArray(remote) && remote.length) list = remote;
    }
  } catch {}
  customServersCache = list.map((s, idx) => ({
    ...s,
    slug: s.slug || `custom-${idx}`,
    project_id: '',
    isCustom: true,
    icon_url: s.icon_url || '',
    categories: s.categories || [],
    display_categories: s.display_categories || s.categories || [],
    downloads: s.follows || 0,
  }));
  return customServersCache;
}

const loadingHits = ref(false);
const serverMeta = ref({});
async function loadServerMeta(list) {
  const items = list || [];
  const ids = [...new Set(items.filter(h => !h.isCustom).map(h => h.project_id).filter(Boolean))];
  const customs = items.filter(h => h.isCustom && h.address);
  try {
    const next = {};
    for (let i = 0; i < ids.length; i += 20) {
      const chunk = ids.slice(i, i + 20);
      const res = await fetch(`https://api.modrinth.com/v3/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`);
      if (!res.ok) continue;
      const arr = await res.json();
      for (const p of arr) {
        const mcs = p?.minecraft_java_server;
        if (!mcs || !p.slug) continue;
        const lat = mcs.ping?.data?.latency;
        const latencyMs = lat ? Math.round((lat.secs || 0) * 1000 + (lat.nanos || 0) / 1e6) : null;
        next[p.slug] = {
          address: mcs.address || '',
          online: mcs.ping?.data?.players_online ?? null,
          latencyMs,
          plays: mcs.verified_plays_2w ?? null,
        };
      }
    }
    await Promise.all(customs.map(async (h) => {
      if (Date.now() - serverMeta.value[h.slug]?.checkedAt < 60000) return;
      next[h.slug] = { ...(next[h.slug] || {}), address: h.address };
      try {
        const t0 = performance.now();
        const r = await fetch(`https://api.mcstatus.io/v2/status/java/${encodeURIComponent(h.address)}`);
        const dt = Math.round(performance.now() - t0);
        if (!r.ok) return;
        const d = await r.json();
        if (d?.icon && !h.icon_url) h.icon_url = d.icon;
        next[h.slug] = {
          address: h.address,
          checkedAt: Date.now(),
          online: d?.players?.online ?? null,
          latencyMs: d?.online ? dt : null,
          plays: null,
        };
      } catch {}
    }));
    Object.assign(serverMeta.value, next);
  } catch { /* ignore network errors */ }
}
async function resolveServerAddress(h) {
  if (h?.address) return h.address;
  const cached = serverMeta.value[h.slug]?.address;
  if (cached) return cached;
  try {
    const res = await fetch(`https://api.modrinth.com/v3/project/${encodeURIComponent(h.slug)}`);
    if (!res.ok) return '';
    const p = await res.json();
    const addr = p?.minecraft_java_server?.address || '';
    if (addr) {
      const lat = p.minecraft_java_server?.ping?.data?.latency;
      serverMeta.value = {
        ...serverMeta.value,
        [h.slug]: {
          address: addr,
          online: p.minecraft_java_server?.ping?.data?.players_online ?? null,
          latencyMs: lat ? Math.round((lat.secs || 0) * 1000 + (lat.nanos || 0) / 1e6) : null,
          plays: p.minecraft_java_server?.verified_plays_2w ?? null,
        },
      };
    }
    return addr;
  } catch { return ''; }
}
function pinServerToSidebar(h, addr) {
  if (!addr) return;
  const exists = pinnedServers.value.some(s => (s.address || '').toLowerCase() === addr.toLowerCase());
  if (!exists) {
    pinnedServers.value = [
      ...pinnedServers.value,
      {
        id: newId(),
        slug: h.slug,
        title: h.title,
        address: addr,
        iconUrl: h.icon_url || '',
        instanceId: targetInstance.value?.id || instances.value[0]?.id || '',
      },
    ];
  }
}
async function refreshPinnedServerMeta(srv) {
  if (!srv?.slug) return;
  try {
    const res = await fetch(`https://api.modrinth.com/v3/project/${encodeURIComponent(srv.slug)}`);
    if (!res.ok) return;
    const p = await res.json();
    const mcs = p?.minecraft_java_server;
    if (!mcs) return;
    const lat = mcs.ping?.data?.latency;
    serverMeta.value = {
      ...serverMeta.value,
      [srv.slug]: {
        address: mcs.address || srv.address,
        online: mcs.ping?.data?.players_online ?? null,
        latencyMs: lat ? Math.round((lat.secs || 0) * 1000 + (lat.nanos || 0) / 1e6) : null,
        plays: mcs.verified_plays_2w ?? null,
      },
    };
  } catch { /* ignore */ }
}
function openPinnedServer(srv) {
  if (srv && (!srv.instanceId || !instById(srv.instanceId)) && instances.value[0]) {
    srv.instanceId = instances.value[0].id;
  }
  activeServerModal.value = srv;
  refreshPinnedServerMeta(srv);
}
function unpinServer(id) {
  pinnedServers.value = pinnedServers.value.filter(s => s.id !== id);
  if (activeServerModal.value?.id === id) activeServerModal.value = null;
}
function launchPinnedServer(srv) {
  const inst = instById(srv.instanceId);
  if (!inst) { notify(t('serverNoInstance'), 'error'); return; }
  activeServerModal.value = null;
  play(inst, srv.address);
}
async function copyText(text, feedback) {
  const s = String(text ?? '');
  if (!s) return;
  try {
    await navigator.clipboard.writeText(s);
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        if (!document.execCommand('copy')) throw new Error('Clipboard unavailable');
      } finally { ta.remove(); }
    } catch (error) { notify(error, 'error'); return; }
  }
  if (feedback) notify(feedback, 'success');
}
async function copyServerIp(hOrAddr) {
  const addr = typeof hOrAddr === 'string' ? hOrAddr : await resolveServerAddress(hOrAddr);
  if (!addr) { notify(t('serverNoAddress'), 'error'); return; }
  try {
    await navigator.clipboard.writeText(addr);
    notify(t('ipCopied', { addr }), 'success');
  } catch (e) { notify(e, 'error'); }
}
async function addBrowseServer(h) {
  const addr = await resolveServerAddress(h);
  if (!addr) { notify(t('serverNoAddress'), 'error'); return; }
  pinServerToSidebar(h, addr);
  const inst = targetInstance.value;
  if (inst) {
    const exists = (inst.servers || []).some(s => (s.address || '').toLowerCase() === addr.toLowerCase());
    if (!exists) {
      inst.servers = [...(inst.servers || []), { id: newId(), name: h.title, address: addr }];
      persistToDisk();
    }
    notify(t('addedServerToInst', { name: h.title }), 'success');
  } else {
    notify(t('pinnedServerAdded', { name: h.title }), 'success');
  }
}
async function playBrowseServer(h) {
  const inst = targetInstance.value;
  if (!inst) { notify(t('errCreateFirst'), 'error'); return; }
  const addr = await resolveServerAddress(h);
  if (!addr) { notify(t('serverNoAddress'), 'error'); return; }
  play(inst, addr);
}
const fVersions = ref([]);
const fLoaders = ref([]);
const fCategories = ref([]);
const fEnv = ref({ client: false, server: false });
const versionSearch = ref('');
const showAllVersions = ref(false);
const openSec = ref({ v: true });
const targetId = ref(load('mcl.selected', null));
const targetInstance = computed(() => instById(targetId.value) || activeInstance.value);
let browseReady = false;
let browseLoadGeneration=0;
const preparingBrowse=ref(false);

const currentType = computed(() => PROJECT_TYPES.value.find(item => item.id === projectType.value));
const canInstallHere = computed(() => !!currentType.value?.folder);
const totalPages = computed(() => Math.max(1, Math.ceil(totalHits.value / limit.value)));
const pageItems = computed(() => {
  const tot = totalPages.value, c = page.value + 1;
  const set = new Set([1, 2, c - 1, c, c + 1, tot - 1, tot].filter(n => n >= 1 && n <= tot));
  const arr = [...set].sort((a, b) => a - b);
  const out = [];
  arr.forEach((n, i) => { if (i > 0 && n - arr[i - 1] > 1) out.push('…'); out.push(n); });
  return out;
});
const filterVersionList = computed(() => {
  const q = versionSearch.value.trim().toLowerCase();
  const src = gameVersions.value.length
    ? gameVersions.value
    : mcList.value.map(v => ({ version: v.id, version_type: v.kind }));
  return src
    .filter(v => showAllVersions.value || v.version_type === 'release')
    .map(v => v.version)
    .filter(v => !q || v.toLowerCase().includes(q));
});
const ALLOWED_LOADERS = {
  mod: new Set(['fabric', 'forge', 'neoforge', 'quilt']),
  modpack: new Set(['fabric', 'forge', 'neoforge', 'quilt']),
  shader: new Set(['iris', 'optifine', 'canvas', 'vanilla']),
  resourcepack: new Set(['minecraft']),
  datapack: new Set(['datapack']),
  minecraft_java_server: new Set(['fabric', 'forge', 'neoforge', 'quilt', 'paper', 'purpur', 'folia', 'spigot', 'velocity', 'waterfall']),
};
const loaderOptions = computed(() => {
  const allow = ALLOWED_LOADERS[projectType.value];
  return loaderTags.value
    .filter(l => (l.supported_project_types || []).includes(projectType.value)
      && !HIDDEN_TAGS.has(l.name)
      && (!allow || allow.has(l.name)))
    .map(l => l.name);
});
const categoryGroups = computed(() => {
  const groups = {};
  categoryTags.value
    .filter(c => c.project_type === projectType.value && !HIDDEN_TAGS.has(c.name))
    .forEach(c => { (groups[c.header] ||= []).push(c.name); });
  return Object.entries(groups).map(([header, items]) => ({ header, title: headerLabel(header), items }));
});
const hasFilters = computed(() =>
  fVersions.value.length || fLoaders.value.length || fCategories.value.length || fEnv.value.client || fEnv.value.server);

function buildFacets() {
  const f = [[`project_type:${projectType.value}`]];
  if (fVersions.value.length) f.push(fVersions.value.map(v => `versions:${v}`));
  if (fLoaders.value.length) f.push(fLoaders.value.map(l => `categories:${l}`));
  fCategories.value.forEach(c => f.push([`categories:${c}`]));
  if (fEnv.value.client) f.push(['client_side:required', 'client_side:optional']);
  if (fEnv.value.server) f.push(['server_side:required', 'server_side:optional']);
  return JSON.stringify(f);
}

let searchTimer = null;
const browseLoadError = ref('');
let searchSeq = 0;
function scheduleSearch() {
  clearTimeout(searchTimer);
  ++searchSeq; loadingHits.value=true; browseLoadError.value='';
  searchTimer = setTimeout(() => { page.value = 0; searchMods(); }, 280);
}
let cisServerCache = null;
let cisServerCacheKey = '';
let browseResultsType='';
const catalogReads=new Map();
// Coalesce only identical *pending* read-only provider requests. Don't cache
// completed search results or let an old query commit into a newer view.
function readCatalogHits(args){
 const key=JSON.stringify(args),pending=catalogReads.get(key);
 if(pending)return pending;
 const task=Promise.resolve().then(()=>invoke('search_mods',args)).finally(()=>{if(catalogReads.get(key)===task)catalogReads.delete(key)});
 catalogReads.set(key,task);return task;
}
async function searchMods() {
  const seq = ++searchSeq,type=projectType.value;
  browseLoadError.value=''; loadingHits.value = true;
  // Same-kind results stay mounted and inert behind the explicit busy state
  // until the authoritative response arrives. Changed type/error clears them.
  if(browseResultsType!==type){hits.value=[];totalHits.value=0}
  try {
    const isSrv = projectType.value === 'minecraft_java_server';
    const facets = buildFacets();
    if (localServerSearch.value) {
      const saved = serverSource.value === 'saved';
      const list = saved ? savedServerHits() : await getCustomServers();
      if (seq !== searchSeq) return;
      const matches = list.filter(matchesServer);
      const size = Number(limit.value);
      hits.value = matches.slice(page.value * size, (page.value + 1) * size);
      totalHits.value = matches.length;browseResultsType=type;
      if (!saved) loadServerMeta(hits.value);
      return;
    }
    if (isSrv && serverSource.value === 'all' && !query.value.trim() && lang.value === 'ru' && sortBy.value === 'relevance') {
      const cacheKey = facets;
      if (!cisServerCache || cisServerCacheKey !== cacheKey) {
        const queries = ['funtime', 'снг', 'aormio', 'prostotrainer', 'майнкрафт', 'анархия', 'гриф', 'выживание', 'сервер'];
        const results = await Promise.all(
          queries.map(q => readCatalogHits({ query: q, facets, index: 'follows', limit: 15, offset: 0 }).catch(() => ({ hits: [] })))
        );
        if (seq !== searchSeq) return;
        const byId = new Map();
        for (const r of results) {
          for (const h of (r?.hits || [])) {
            if (!byId.has(h.project_id)) byId.set(h.project_id, h);
          }
        }
        const customs = await getCustomServers();
        const seenAddr = new Set();
        const merged = [];
        for (const c of customs) {
          if (fCategories.value.length && !fCategories.value.some(cat => c.categories.includes(cat))) continue;
          seenAddr.add((c.address || '').toLowerCase());
          merged.push(c);
        }
        for (const m of byId.values()) {
          if (!seenAddr.has(m.slug.toLowerCase())) merged.push(m);
        }
        await loadServerMeta(merged);
        if (seq !== searchSeq) return;
        merged.sort((a, b) => {
          const oa = serverMeta.value[a.slug]?.online ?? -1;
          const ob = serverMeta.value[b.slug]?.online ?? -1;
          return (ob - oa) || ((b.follows || 0) - (a.follows || 0));
        });
        cisServerCache = merged;
        cisServerCacheKey = cacheKey;
      }
      const perPage = Number(limit.value);
      const start = page.value * perPage;
      hits.value = cisServerCache.slice(start, start + perPage);
      totalHits.value = cisServerCache.length;browseResultsType=type;
      return;
    }

    const effectiveIndex = isSrv && sortBy.value === 'relevance' ? 'follows' : sortBy.value;
    const res = await readCatalogHits({
      query: query.value, facets, index: effectiveIndex,
      limit: Number(limit.value), offset: page.value * Number(limit.value),
    });
    if (seq !== searchSeq) return;
    let outHits = res.hits || [];
    let outTotal = res.total_hits || 0;
    if (isSrv && serverSource.value === 'all' && page.value === 0) {
      const customs = (await getCustomServers()).filter(matchesServer);
      if (seq !== searchSeq) return;
      if (customs.length) {
        const exist = new Set(outHits.map(x => x.slug));
        const extra = customs.filter(c => !exist.has(c.slug));
        outHits = [...extra, ...outHits];
        outTotal += extra.length;
      }
    }
    hits.value = outHits;
    totalHits.value = outTotal;browseResultsType=type;
    if (isSrv) loadServerMeta(outHits);
  } catch (e) {
    if (seq === searchSeq) {browseLoadError.value=ux('Каталог недоступен. Проверьте соединение.','Catalog unavailable. Check your connection.');hits.value=[];totalHits.value=0;reportIssue('catalog',t('navBrowse'),browseLoadError.value,{name:'browse'},e);}
  } finally {
    if (seq === searchSeq) {loadingHits.value = false;if(!browseLoadError.value)clearIssue('catalog');}
  }
}
function goBrowsePage(p) {
  page.value = p;
  if (viewportRef.value) viewportRef.value.scrollTo({ top: 0, behavior: 'smooth' });
  searchMods();
}
function refilter() { clearTimeout(searchTimer); page.value = 0; searchMods(); }
function toggleIn(arr, v) {
  const list = Array.isArray(arr) ? arr : arr.value;
  const i = list.indexOf(v);
  if (i >= 0) list.splice(i, 1); else list.push(v);
  refilter();
}
function resetFilters() {
  fVersions.value = []; fLoaders.value = []; fCategories.value = [];
  fEnv.value = { client: false, server: false };
  refilter();
}
function installCatalogHit(hit) {
  if (loadingHits.value || !hits.value.some(h => h.slug===hit?.slug) || (hit.project_type && hit.project_type!==projectType.value)) return;
  if (projectType.value==='modpack') return openModpackInstall(hit.slug,hit.title,null,hit.icon_url||'');
  if (canInstallHere.value) return onInstallClick(hit.slug,projectType.value,hit.title,hit.icon_url||'');
}
function manageInstalledCatalogHit(hit){
  const inst=targetInstance.value,kind=currentType.value?.folder;
  if(loadingHits.value||!inst||!kind||!hit||!installedSet.value.has(hit.slug)||!hits.value.some(item=>item.slug===hit.slug))return;
  const file=inst.installedFiles?.[hit.slug];if(!file)return;
  // Existing content management remains authoritative for available updates.
  // Show the exact installed file, then the existing updater/rollback UI.
  contentKind.value=kind;contentSearch.value=file.replace(/\.disabled$/i,'');
  go('instance',{id:inst.id,tab:'content'});
}
function setType(id) {
  if (projectType.value === id) return;
  projectType.value = id;
  fCategories.value = []; fLoaders.value = [];
  applyInstanceFilters();
  refilter();
}
function applyInstanceFilters() {
  const inst = targetInstance.value;
  fVersions.value = (inst && projectType.value !== 'minecraft_java_server') ? [inst.version] : [];
  if (projectType.value !== 'minecraft_java_server') {
    if (inst && inst.loader !== 'vanilla' && loaderOptions.value.includes(inst.loader)) {
      fLoaders.value = [inst.loader];
    } else if (inst?.loader === 'quilt' && loaderOptions.value.includes('fabric')) {
      fLoaders.value = ['quilt', 'fabric'];
    }
  }
}
const disabledCatalogFiles=reactive(new Map());
const disabledForTarget=computed(()=>disabledCatalogFiles.get(targetInstance.value?.id)||new Set());
const scanning = ref(false);
const scannedInstances = new Set();
const scanRequests = new Map();
async function scanInstalled(inst = targetInstance.value, showToast = false, force = false, valid = null, report = null) {
  if (!inst || !tauri || (!force && scanRequests.has(inst.id))) return;
  if (!force && !showToast && scannedInstances.has(inst.id)) return;
  const request = Symbol(), fresh = valid || postWriteReads.guard(inst), original = JSON.stringify(inst.installedFiles || {});
  scanRequests.set(inst.id,request); scanning.value = true;
  try {
    const res = await metadataWait(invoke('scan_installed_content', { instanceId: inst.id }));
    if (!fresh() || instById(inst.id)!==inst || scanRequests.get(inst.id)!==request || JSON.stringify(inst.installedFiles||{})!==original) return;
    disabledCatalogFiles.set(inst.id,new Set(res.disabled_files||[]));
    const existing = new Set((res.existing_files || []).map(f => f.toLowerCase()));
    const kept = {};
    for (const [slug, file] of Object.entries(inst.installedFiles || {})) {
      if (existing.has(String(file).toLowerCase())) kept[slug] = file;
    }
    inst.installedFiles = { ...kept, ...(res.detected || {}) };
    scannedInstances.add(inst.id);
    if (showToast) notify(t('scanDone', { n: Object.keys(res.detected || {}).length }), 'success');
  } catch (e) {
    if (fresh() && scanRequests.get(inst.id)===request) { if (report) report(e); else if (showToast) notify(e, 'error'); }
  } finally {
    if (scanRequests.get(inst.id)===request) scanRequests.delete(inst.id);
    scanning.value = scanRequests.size>0;
  }
}

async function ensureBrowse() {
  if(browseReady)return;
  const ticket=++browseLoadGeneration,current=()=>ticket===browseLoadGeneration&&route.value.name==='browse'&&!events.signal.aborted;
  preparingBrowse.value=true;
  try{
    await loadTags({warn:true});
    if(!current())return;
    if(!gameVersions.value.length&&!mcList.value.length)await loadMcVersions('vanilla');
    if(!current())return;
    browseReady=true;
    applyInstanceFilters();
    scanInstalled(targetInstance.value);
    searchMods();
  }finally{if(ticket===browseLoadGeneration)preparingBrowse.value=false;}
}
function openBrowse(instId = null, type = null, sort = null, aperture = null) {
  if (instId) { targetId.value = instId; browseReady = false; }
  if (type) { projectType.value = type; fCategories.value = []; fLoaders.value = []; browseReady = false; }
  if (sort) { sortBy.value = sort; browseReady = false; }
  go('browse',{},aperture);
}
watch(targetId, () => { hits.value=[]; totalHits.value=0; if (browseReady) { applyInstanceFilters(); scanInstalled(targetInstance.value); refilter(); } });
watch([sortBy, limit], () => { if (browseReady) refilter(); });

/* install */
const installing = ref([]);
const installedSet = computed(() => new Set(Object.keys(targetInstance.value?.installedFiles || {})));
const folderFor = (type, inst) => {
  const item = PROJECT_TYPES.value.find(p => p.id === type);
  return item?.folder ? `instances/${inst.id}/${item.folder}` : null;
};
async function installProject(slug, type = projectType.value, title = slug, iconUrl = '', instOverride = null, opts = {}) {
  const inst = instOverride || targetInstance.value;
  if (!inst) { notify(t('errCreateFirst'), 'error'); return false; }
  if (installing.value.includes(slug)) return false;
  if (!opts?.force && Object.prototype.hasOwnProperty.call(inst.installedFiles || {}, slug)) return true;
  const folder = folderFor(type, inst);
  if (!folder) { notify(t('errCantInstallDirect'), 'error'); return false; }
  installing.value.push(slug);
  const taskId = startTask(title, t('downloadingContent'), iconUrl || '', slug);
  customStatus.value = t('downloadingMod', { title });
  try {
    const res = await withBusy(() => invoke('install_mod', {
      slug, spec: specOf(inst), folder, useLoader: type === 'mod', taskKey: slug, ignoreVersion: !!opts?.ignoreVersion,
    }));
    inst.installedFiles = { ...(inst.installedFiles || {}), [slug]: res.file };
    inst.installedTypes = { ...(inst.installedTypes || {}), [slug]: type };
    finishTask(taskId, true);
    if (!opts?.silent) notify(res.message, 'success');
    if (!opts?.skipSync) pushBuildSync(inst);
    if (!opts?.silent && route.value.name === 'instance') refreshContent();
    return true;
  } catch (e) {
    finishTask(taskId, false, e);
    if (type === 'shader' && !opts?.ignoreVersion && !opts?.silent && String(e).includes('Не найдена версия')) {
      shaderWarnModal.value = { slug, type, title, iconUrl, inst, opts };
    } else if (!opts?.silent) {
      notify(t('errInstall', { e }), 'error');
    }
    return false;
  } finally {
    installing.value = installing.value.filter(s => s !== slug);
    const mp = { ...modProgress.value };
    delete mp[slug];
    modProgress.value = mp;
    customStatus.value = '';
  }
}

const modpackInstallModal = ref(null);
async function openModpackInstall(slug, title = slug, preselectedVersionId = null, iconUrl = '') {
  const target = targetInstance.value;
  modpackInstallModal.value = {
    slug,
    title,
    iconUrl: iconUrl || '',
    loading: true,
    versions: [],
    versionId: preselectedVersionId || '',
    mode: target ? 'existing' : 'new',
    targetId: target ? target.id : '',
  };
  try {
    const res = await fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(slug)}/version`);
    const list = res.ok ? await res.json() : [];
    const cur = modpackInstallModal.value;
    if (!cur || cur.slug !== slug) return;
    const parseVer = (str) => {
      const s = String(str || '').replace(/^v/i, '');
      const [coreRaw, preRaw = ''] = s.split('-', 2);
      const core = coreRaw.split('.').map(x => parseInt(x, 10) || 0);
      const preRank = !preRaw ? 3 : /rc/i.test(preRaw) ? 2 : /beta/i.test(preRaw) ? 1 : 0;
      const preNums = preRaw.split(/[._-]/).map(x => parseInt(x, 10)).filter(n => !Number.isNaN(n));
      return { core, preRank, preNums };
    };
    const cmpVerDesc = (a, b) => {
      const va = parseVer(a.version_number);
      const vb = parseVer(b.version_number);
      const len = Math.max(va.core.length, vb.core.length);
      for (let i = 0; i < len; i++) {
        const diff = (vb.core[i] || 0) - (va.core[i] || 0);
        if (diff !== 0) return diff;
      }
      if (vb.preRank !== va.preRank) return vb.preRank - va.preRank;
      const plen = Math.max(va.preNums.length, vb.preNums.length);
      for (let i = 0; i < plen; i++) {
        const diff = (vb.preNums[i] || 0) - (va.preNums[i] || 0);
        if (diff !== 0) return diff;
      }
      return String(b.date_published || '').localeCompare(String(a.date_published || ''));
    };
    cur.versions = (Array.isArray(list) ? list : []).slice().sort(cmpVerDesc);
    if (!cur.versionId && cur.versions.length) {
      let picked = null;
      if (target) {
        picked = cur.versions.find(v =>
          v.game_versions?.includes(target.version) &&
          (target.loader === 'vanilla' || v.loaders?.includes(target.loader))
        ) || cur.versions.find(v => v.game_versions?.includes(target.version));
      }
      if (!picked) {
        picked = cur.versions.find(v => v.version_type === 'release') || cur.versions[0];
      }
      cur.versionId = picked?.id || '';
    }
  } catch {
  } finally {
    if (modpackInstallModal.value?.slug === slug) {
      modpackInstallModal.value.loading = false;
    }
  }
}
async function confirmModpackInstall() {
  const m = modpackInstallModal.value;
  if (!m) return;
  modpackInstallModal.value = null;
  await installModpack(
    m.slug,
    m.title,
    m.versionId || null,
    m.iconUrl || '',
    m.mode === 'existing' ? (m.targetId || null) : null
  );
}

async function installModpack(slug, title = slug, versionId = null, iconUrl = '', intoInstanceId = null) {
  const key = versionId || slug;
  if (installing.value.includes(key)) return;
  const isExisting = !!(intoInstanceId && instById(intoInstanceId));
  const id = isExisting ? intoInstanceId : newId();
  installing.value.push(key);
  const taskId = startTask(title, t('downloadingContent'), iconUrl || '');
  customStatus.value = t('installingModpack', { title });
  if (!isExisting) {
    instances.value.push({
      id,
      name: title,
      version: '...',
      loader: 'fabric',
      iconUrl: iconUrl || '',
      created: Date.now(),
      lastPlayed: null,
      memoryMb: 0,
      javaPath: '',
      installedFiles: {},
      installing: true,
      modpack: { slug, title, iconUrl: iconUrl || '' },
    });
  }
  selectedId.value = id;
  targetId.value = id;
  go('instance', { id, tab: 'content' });
  try {
    const res = await installWithPresence(() => invoke('install_modpack', {
      slug, instanceId: id, versionId: versionId || null, taskId, concurrency: downloadLimit(settings.value.maxConcurrentDownloads),
    }));
    const inst = instById(id);
    if (inst && !isExisting) {
      inst.name = res.name || title;
      inst.version = res.version;
      inst.loader = res.loader;
      inst.installing = false;
      if (inst.modpack) inst.modpack.title = res.name || title;
    }
    finishTask(taskId, true);
    reportPackInstall(res, title);
    if (inst) {
      pushBuildSync(inst);
      scannedInstances.delete(id);
      await scanInstalled(inst);
      if (route.value.name === 'instance' && route.value.id === id) {
        await refreshContent();
        invalidateUpdatesCache(id);
        checkUpdates(inst);
        checkMissingDeps(inst);
      }
    }
  } catch (e) {
    packIssue(taskId, e);
    if (!isExisting) {
      instances.value = instances.value.filter(i => i.id !== id);
      if (route.value.name === 'instance' && route.value.id === id) go('home');
    }
  } finally {
    installing.value = installing.value.filter(s => s !== key);
    customStatus.value = '';
  }
}

/* uninstall (with confirmation) */
const confirmUninstall = ref(null);
const installModal = ref(null);
const installVerOpen = ref(false);
const installVerQuery = ref('');
// Version menus are attached to a particular live form, not to an old modal
// flag. Escape/outside/Back cannot leave an invisible dropdown consuming keys.
let restoringVersionFocus=null;
const versionPickerState=()=>({createOpen:showCreate.value,createStep:createStep.value,installMode:installModal.value?.mode});
const versionFlag=kind=>kind==='create'?createVerOpen:installVerOpen;
const versionQuery=kind=>kind==='create'?createVerQuery:installVerQuery;
const versionSelector=kind=>'[data-version-picker="'+kind+'"]';
function openVersionPicker(kind){if(restoringVersionFocus!==kind&&versionPickerOwned(kind,versionPickerState()))versionFlag(kind).value=true;}
function closeVersionPicker(kind,restore=false,resetQuery=false){
  const flag=versionFlag(kind),wasOpen=flag.value;flag.value=false;
  if(resetQuery)versionQuery(kind).value='';
  if(wasOpen&&restore)nextTick(()=>{
    if(!versionPickerOwned(kind,versionPickerState())||versionFlag(kind).value)return;
    const input=document.querySelector(versionSelector(kind)+' input');
    if(!input?.getClientRects().length||input.closest('[inert],.modal-leave-active'))return;
    restoringVersionFocus=kind;try{input.focus({preventScroll:true})}finally{restoringVersionFocus=null}
  });
}
function toggleVersionPicker(kind){versionFlag(kind).value?closeVersionPicker(kind):openVersionPicker(kind)}
function outsideVersionPickers(e){for(const kind of ['create','install'])if(versionFlag(kind).value&&!e.target?.closest?.(versionSelector(kind)))closeVersionPicker(kind);}
function closeVisibleVersionPicker(){
  const top=[...document.querySelectorAll('.modal-back:not(.modal-leave-active):not([inert])')].filter(n=>n.getClientRects().length).at(-1);
  for(const kind of ['create','install'])if(versionFlag(kind).value){
    const list=document.querySelector(versionSelector(kind)+' .ver-dropdown-list');
    if(versionPickerOwned(kind,versionPickerState())&&list?.getClientRects().length&&list.closest('.modal-back')===top){closeVersionPicker(kind,true);return true;}
    closeVersionPicker(kind,false,true);
  }
  return false;
}
watch([showCreate,createStep],()=>{if(!versionPickerOwned('create',versionPickerState()))closeVersionPicker('create',false,true)},{flush:'sync'});
watch([installModal,()=>installModal.value?.mode],([modal,mode],[prior])=>{if(!modal||modal!==prior||mode!=='new')closeVersionPicker('install',false,true)},{flush:'sync'});
watch(()=>newInst.value.loader,()=>closeVersionPicker('create',false,true));
watch(()=>installModal.value?.loader,()=>closeVersionPicker('install',false,true));
const installFilteredVers = computed(() => {
  const m = installModal.value;
  if (!m) return [];
  const base = m.supportedVersions?.length ? m.supportedVersions : releaseVersions.value;
  const q = installVerQuery.value.trim().toLowerCase();
  return q ? base.filter(v => v.toLowerCase().includes(q)) : base;
});
const installTarget=computed(()=>installModal.value?.mode==='existing'?instById(installModal.value.existingId):installModal.value);
const installCandidate=computed(()=>{
  const m=installModal.value,target=installTarget.value;
  if(!target||!m?.releases)return null;
  const list=compatibleProjectVersions(m.releases,target,m.type,true);
  return list.find(v=>v.version_type==='release')||list[0];
});
const installDuplicate=computed(()=>!!installTarget.value?.installedFiles?.[installModal.value?.slug]);
function installationNotes(v){
  const file=v?.files?.find(f=>f.primary)||v?.files?.[0];
  const deps=(v?.dependencies||[]).filter(d=>['required','incompatible'].includes(d.dependency_type));
  return [v?.version_number,file?.size&&fmtBytes(file.size),...deps.map(d=>(d.dependency_type==='required'?t('depRequired'):ux('Конфликт','Conflict'))+' · '+(d.file_name||d.project_id||d.version_id||'—'))].filter(Boolean).join(' · ');
}
async function checkInstallReleases(m){
  m.failed=false;m.releases=null;
  try{
    const rows=await metadataWait(invoke('get_project_versions',{slug:m.slug}));
    if(!Array.isArray(rows))throw Error('invalid versions');
    m.releases=rows;
  }catch{m.failed=true;}
}
async function openInstallModal(slug, type = projectType.value, title = slug, iconUrl = '') {
  const preset = await randomIconPreset();
  const hasExisting = instances.value.length > 0;
  const defLoaders = type === 'mod' ? ['fabric', 'forge', 'neoforge', 'quilt'] : ['vanilla', 'fabric', 'forge', 'neoforge', 'quilt'];
  const baseNum = instances.value.length + 1;
  installVerOpen.value = false;
  installVerQuery.value = '';
  installModal.value = {
    slug, type, title, iconUrl,
    mode: hasExisting ? 'existing' : 'new',
    existingId: targetInstance.value?.id || instances.value[0]?.id || '',
    name: `New instance (${baseNum})`,
    loader: targetInstance.value?.loader && targetInstance.value.loader !== 'vanilla' ? targetInstance.value.loader : 'fabric',
    version: releaseVersions.value[0] || '1.21.4',
    iconUrlNew: preset.dataUrl,
    get iconUrl() { return this.iconUrlNew; },
    set iconUrl(v) { this.iconUrlNew = v; },
    supportedLoaders: defLoaders,
    supportedVersions: [],
  };
  try {
    const m = installModal.value;
    void checkInstallReleases(m);
    const detail = await invoke('get_project_detail', { slug });
    if (m!==installModal.value) return;
    if (Array.isArray(detail.loaders) && detail.loaders.length) {
      const known = detail.loaders.filter(l => ['fabric', 'forge', 'neoforge', 'quilt', 'vanilla'].includes(l));
      if (known.length) {
        m.supportedLoaders = known;
        if (!known.includes(m.loader)) m.loader = known[0];
      }
    }
    if (Array.isArray(detail.game_versions) && detail.game_versions.length) {
      const rel = [...detail.game_versions].reverse().filter(v => /^\d+\.\d+(\.\d+)?$/.test(v));
      if (rel.length) {
        m.supportedVersions = rel;
        if (!rel.includes(m.version)) m.version = rel[0];
      }
    }
  } catch { /* fallback to default loaders/versions */ }
}
async function confirmInstallModal() {
  const m = installModal.value;
  if (!m||installDuplicate.value||!installCandidate.value) return;
  installModal.value = null;
  if (m.mode === 'existing') {
    const inst = instById(m.existingId);
    if (!inst) return;
    selectedId.value = inst.id;
    targetId.value = inst.id;
    await installProject(m.slug, m.type, m.title, m.iconUrl, inst);
  } else {
    const id = newId();
    const created = {
      id,
      name: m.name.trim() || t('myInstanceDefault'),
      version: m.version,
      loader: m.loader,
      iconUrl: m.iconUrlNew || '',
      created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
    };
    instances.value.push(created);
    selectedId.value = id;
    targetId.value = id;
    // The array exposes the reactive instance proxy. Mutating the raw object
    // after an asynchronous native install would bypass persistence/watchers.
    const committed=instById(id);
    if(committed)await installProject(m.slug, m.type, m.title, m.iconUrl, committed);
  }
}
function onInstallClick(slug, type, title, iconUrl = '') {
  if (installedSet.value.has(slug)) askUninstall(slug, type, title);
  else openInstallModal(slug, type, title, iconUrl);
}
function askUninstall(slug, type, title) {
  const inst = targetInstance.value;
  if (!inst) return;
  const file=inst.installedFiles?.[slug]||'';
  confirmUninstall.value = {slug,type,title,instanceId:inst.id,instName:inst.name,file,disabled:disabledForTarget.value.has(file)};

}
async function doUninstall() {
  const c = confirmUninstall.value;
  const inst = instById(c?.instanceId);
  confirmUninstall.value = null;
  if (!c || !inst || inst.installedFiles?.[c.slug]!==c.file || isRunning(inst.id)) return;
  const folder = folderFor(c.type, inst);
  if (!folder || !c.file) { notify(t('errCantFindFile'), 'error'); return; }
  try {
    await invoke('remove_content', { folder, fileName:c.disabled?c.file+'.disabled':c.file });
    disabledCatalogFiles.get(inst.id)?.delete(c.file);
    recordFileResult(inst,c.file,ux('Перемещено в восстановление','Moved to recovery'));
  } catch (e) {
    notify(t('errDelete', { e }), 'error');
    return;
  }
  inst.installedFiles = Object.fromEntries(Object.entries(inst.installedFiles || {}).filter(([k]) => k !== c.slug));
  pushBuildSync(inst);
  notify(t('removedMod', { title: c.title }), 'success');
  if (route.value.name === 'instance') refreshContent();
}

async function installVersion(ver) {
  const inst = targetInstance.value;
  if (!inst || !project.value || projectLoading.value || route.value.name!=='project' || projectInstallBusy.value)return;
  const actual=projectVersions.value.find(v=>v.id===ver?.id);
  if(!actual||!matchingReleases.value.some(v=>v.id===actual.id))return;
  ver=actual; // respect the explicit "all versions" choice; never use an obsolete row.
  const {slug, project_type:type, title, icon_url:icon}=project.value;
  const file = ver.files.find(f => f.primary) || ver.files[0];
  const folder = folderFor(type, inst);
  if (!file || !folder) { notify(t('errCantInstallVer'), 'error'); return; }
  const key = ver.id;
  if (installing.value.includes(key) || inst.installedFiles?.[slug] === file.filename) return;
  installing.value.push(key);
  const taskId = startTask(title, ver.version_number || t('downloadingContent'), icon || '', key);
  customStatus.value = t('downloadingMod', { title: title });
  try {
    const res = await withBusy(() => invoke('install_mod_file', {
      url: file.url, filename: file.filename, sha1: file.hashes.sha1, folder,
      title: title,
      dependencies: (ver.dependencies || []).filter(d => d.dependency_type === 'required' && d.project_id).map(d => d.project_id),
      spec: specOf(inst), useLoader: type === 'mod', taskKey: key,
    }));
    inst.installedFiles = { ...(inst.installedFiles || {}), [slug]: res.file };
    inst.installedTypes = { ...(inst.installedTypes || {}), [slug]:type };
    pushBuildSync(inst);
    finishTask(taskId, true);
    notify(res.message, 'success');
  } catch (e) {
    finishTask(taskId, false, e);
    notify(t('errInstall', { e }), 'error');
  } finally {
    installing.value = installing.value.filter(s => s !== key);
    const mp = { ...modProgress.value };
    delete mp[key];
    modProgress.value = mp;
    customStatus.value = '';
  }
}

/* ------------------------------------------------------------------ */
/* Project page                                                        */
/* ------------------------------------------------------------------ */
const project = ref(null);
const projectVersions = ref([]);
const projectDeps = ref([]);
const projectDepsLoading=ref(false),projectDepsFailed=ref(0),projectDepsTotal=ref(0);
const projectTab = ref('desc');
const projectLoading = ref(false);
const onlyCompatible = ref(true);
const showAllGv = ref(false);
const newProjectRequest = generation();
async function loadProject(slug) {
  const current = newProjectRequest();
  const valid = () => current() && route.value.name === 'project' && route.value.slug === slug;
  projectDeps.value = [];
  projectTab.value = 'desc';
  project.value = null;
  projectVersions.value = [];
  projectLoading.value = true;
  showAllGv.value = false;
  try {
    const [detail, vers] = await withBusy(() => Promise.all([
      invoke('get_project_detail', { slug }),
      invoke('get_project_versions', { slug }),
    ]));
    if (!valid()) return;
    if(!detail?.slug||!Array.isArray(vers))throw Error(t('errLoadProject',{e:'invalid response'}));
    project.value = detail;
    projectVersions.value = vers;
    clearIssue('project:'+slug);
  } catch (e) {
    if(valid())reportIssue('project:'+slug,slug,ux('Не удалось загрузить проект','Could not load project'),{name:'project',params:{slug}},e);
  } finally {
    if (current()) projectLoading.value = false;
  }
}
const isVersionInstalled = (v) => {
  const f = v.files.find(x => x.primary) || v.files[0];
  return !!f && targetInstance.value?.installedFiles?.[project.value?.slug] === f.filename;
};
const openProject = (slug) => go('project', { slug });
const matchingReleases=computed(()=>compatibleProjectVersions(projectVersions.value,targetInstance.value,project.value?.project_type,true));
function manageProject(){
  const inst=targetInstance.value,info=project.value,file=inst?.installedFiles?.[info?.slug];
  const folder=PROJECT_TYPES.value.find(x=>x.id===info?.project_type)?.folder;
  if(!folder||!file)return;
  selectedId.value=inst.id;
  contentKind.value=folder;
  contentSearch.value=file.replace(/\.disabled$/i,'');
  go('instance',{id:inst.id,tab:'content'});
}
const compatVersions = computed(() => compatibleProjectVersions(projectVersions.value,targetInstance.value,project.value?.project_type,onlyCompatible.value));
const projectInstallBusy=computed(()=>projectHasInstall(installing.value,project.value?.slug,projectVersions.value));
const depsVersion=computed(()=>compatVersions.value[0]||null);
const depsKey=computed(()=>route.value.name==='project'&&project.value&&!projectLoading.value
  ?JSON.stringify([route.value.slug,project.value.slug,depsVersion.value?.id||'']):'');
const nextDepsRequest=generation();
async function loadProjectDependencies(){
  const key=depsKey.value,current=nextDepsRequest(),version=depsVersion.value;
  projectDeps.value=[];projectDepsLoading.value=false;projectDepsFailed.value=0;projectDepsTotal.value=0;
  if(!key||!version)return;
  const {entries,total}=projectDependencyReferences(version);
  projectDepsTotal.value=total;
  if(!entries.length)return;
  projectDepsLoading.value=true;
  const valid=()=>current()&&depsKey.value===key;
  try{
    const rows=await Promise.all(entries.map(async ref=>{
      if(!ref.projectId)return ref;
      try{
        const detail=await metadataWait(invoke('get_project_detail',{slug:ref.projectId}));
        if(!detail?.slug)throw Error('invalid project detail');
        return {...ref,...detail,key:ref.key,depType:ref.depType};
      }catch{return {...ref,failed:true};}
    }));
    if(valid()){projectDeps.value=rows;projectDepsFailed.value=rows.filter(d=>d.failed).length;}
  }finally{if(valid())projectDepsLoading.value=false;}
}
watch(depsKey,loadProjectDependencies,{immediate:true});
const shownGameVersions = computed(() => {
  const list = [...(project.value?.game_versions || [])].reverse();
  return showAllGv.value ? list : list.slice(0, 12);
});

/* markdown with sanitizing (descriptions are untrusted input) */
const markdownParser = ref(null);
const ALLOWED_TAGS = new Set(['P', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'STRONG', 'EM', 'B', 'I', 'U', 'S', 'DEL', 'CODE', 'PRE', 'BLOCKQUOTE', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'CENTER', 'DIV', 'SPAN', 'DETAILS', 'SUMMARY', 'KBD', 'SUP', 'SUB', 'INPUT']);
const ALLOWED_ATTRS = new Set(['href', 'src', 'alt', 'title', 'width', 'height', 'align', 'colspan', 'rowspan', 'type', 'checked', 'disabled']);
function renderMarkdown(md) {
  if (!markdownParser.value) {
    const fallback = document.createElement('p');
    fallback.textContent = md || '';
    return fallback.outerHTML;
  }
  const html = markdownParser.value(md || '', { gfm: true });
  const doc = new DOMParser().parseFromString(`<div id="r">${html}</div>`, 'text/html');
  const root = doc.getElementById('r');
  const walk = (node) => {
    [...node.children].forEach((el) => {
      if (!ALLOWED_TAGS.has(el.tagName)) { el.remove(); return; }
      [...el.attributes].forEach((a) => {
        const n = a.name.toLowerCase();
        if (!ALLOWED_ATTRS.has(n)) { el.removeAttribute(a.name); return; }
        if (n === 'href' && !/^(https?:|mailto:|#)/i.test(a.value.trim())) el.removeAttribute(a.name);
        if (n === 'src' && !/^https:/i.test(a.value.trim())) el.removeAttribute(a.name);
      });
      if (el.tagName === 'A') { el.removeAttribute('target'); }
      if (el.tagName === 'INPUT') { el.type = 'checkbox'; el.disabled = true; }
      if (el.tagName === 'IMG') el.setAttribute('loading', 'lazy');
      walk(el);
    });
  };
  walk(root);
  return root.innerHTML;
}
const projectHtml = computed(() => renderMarkdown(project.value?.body));
function onBodyClick(e) {
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute('href') || '';
  if (/^https?:/i.test(href)) openUrl(href);
}

/* ------------------------------------------------------------------ */
/* Instance page                                                       */
/* ------------------------------------------------------------------ */
const routeInstance = computed(() => route.value.name === 'instance' ? instById(route.value.id) : null);
const instTab = ref('content');
const contentKind = ref('mods');
const contentList = ref([]);
const contentLoading=ref(false),contentError=ref(false),contentOwner=ref('');
const contentRefreshing=ref(false),contentRefreshError=ref(false);
const currentContentKey=computed(()=>routeInstance.value?JSON.stringify([routeInstance.value.id,contentKind.value]):'');
const contentVisible=computed(()=>!!currentContentKey.value&&contentOwner.value===currentContentKey.value&&!contentLoading.value&&!contentError.value);
const contentReady=computed(()=>contentVisible.value&&!contentRefreshing.value&&!contentRefreshError.value);
function contentTableCurrent(view,write=true){return !!routeInstance.value&&(write?contentReady.value:contentVisible.value)&&instTab.value==='content'&&view==='files:'+routeInstance.value.id+':'+contentKind.value;}
const contentSearch = ref('');
const CONTENT_KINDS = computed(() => [
  { id: 'mods', label: t('kindMods'), type: 'mod' },
  { id: 'resourcepacks', label: t('kindResourcepacks'), type: 'resourcepack' },
  { id: 'shaderpacks', label: t('kindShaderpacks'), type: 'shader' },
]);
const updatesList = ref([]);
const incompatibleList = ref([]);
const checkingUpdates = ref(false);
const updatingFiles = ref([]);
const versionDirty = ref(false);
const versionDraft = ref({ version: '', loader: 'vanilla', backup: true });
const savingVersion = ref(false);
const versionChanged = computed(() => routeInstance.value && (
  versionDraft.value.version !== routeInstance.value.version ||
  versionDraft.value.loader !== (routeInstance.value.loader || 'vanilla')
));
const backupScope = computed(() => t(settings.value.sharedData ? 'backupScopeShared' : 'backupScopeLocal'));
function resetVersionDraft() {
  const inst = routeInstance.value;
  versionDraft.value = { version: inst?.version || '', loader: inst?.loader || 'vanilla', backup: true };
  if (inst && instTab.value === 'options' && !showCreate.value) loadMcVersions(versionDraft.value.loader);
}
watch([() => routeInstance.value?.id, () => routeInstance.value?.version, () => routeInstance.value?.loader], resetVersionDraft, { immediate: true });
watch([()=>route.value.name,()=>routeInstance.value?.id,instTab,showSettingsModal],()=>{const inst=routeInstance.value;if(inst&&liveOptionsVisible(inst))dismissLiveToast(inst);},{flush:'post'});
watch(showCreate, open => {
  if (!open && instTab.value === 'options' && routeInstance.value) loadMcVersions(versionDraft.value.loader);
});
async function saveVersionDraft() {
  const inst = routeInstance.value;
  const draft = versionDraft.value;
  if (!inst || !versionChanged.value || sharedPackEnabled(inst) || liveToggleBusy.has(inst.id) || isBusy.value || savingVersion.value || loadingVersions.value) return;
  savingVersion.value = true;
  try {
    if (!verifiedChoice(draft)||!await persistToDisk(true)) return;
    if (draft.backup && !await backupBeforeChange(inst)) return;
    if (versionDraft.value !== draft || routeInstance.value !== inst || sharedPackEnabled(inst) || liveToggleBusy.has(inst.id) || isBusy.value) return;
    const previous = { version: inst.version, loader: inst.loader };
    Object.assign(inst, { version: draft.version, loader: draft.loader });
    if (!await persistToDisk(true)) {
      Object.assign(inst, previous);
      return;
    }
    if(inst.livePack&&!sharedPackEnabled(inst))pushBuildSync(inst);
    invalidateUpdatesCache(inst.id);
    if (routeInstance.value !== inst) return;
    updatesList.value = [];
    incompatibleList.value = [];
    missingDeps.value = [];
    versionDirty.value = true;
  } finally { savingVersion.value = false; }
}

const changelogModal = ref(null);

const tabUpdates = computed(() => {
  const list = updatesList.value.filter(u => u.folder === contentKind.value);
  if (contentLoading.value) return list;
  const files = new Set(contentList.value.map(c => c.file_name));
  return list.filter(u => files.has(u.old_file));
});
const tabIncompatible = computed(() => incompatibleList.value.filter(x => x.folder === contentKind.value));
const tabEnabledIncompatible = computed(() => tabIncompatible.value.filter(x => x.enabled));

function firstByFile(rows,key){
 const index=new Map();
 for(const row of rows)if(!index.has(row[key]))index.set(row[key],row);
 return index;
}
const updatesByFile=computed(()=>firstByFile(tabUpdates.value,'old_file'));
const incompatibleByFile=computed(()=>firstByFile(tabIncompatible.value,'file_name'));
const updateForFile=fileName=>updatesByFile.value.get(fileName);
const incompatForFile=fileName=>incompatibleByFile.value.get(fileName);
const catalogSlugsByFile=computed(()=>catalogSlugIndex(routeInstance.value,contentKind.value,folderFor));

// Shared read-only public catalogue metadata: Library previews and the
// existing file table use one bounded cache/queue. Never send local paths or
// instance information to the provider.
const projectMetaCache=reactive(new Map()),catalogMetaQueue=new Set(),catalogMetaInFlight=new Set(),catalogMetaRetry=new Map();
let drainingCatalogMeta=false;
function titleForSlug(slug){return projectMetaCache.get(slug)?.title||'';}
function rememberProjectMeta(key,record){
  if(!catalogMetadataKey(key))return;
  const old=projectMetaCache.get(key);
  const title=typeof record.title==='string'?record.title.trim().slice(0,256):'';
  const icon=typeof record.icon==='string'&&record.icon.startsWith('https://')?record.icon:'';
  const next={title:title||old?.title||'',icon:icon||old?.icon||'',resolved:!!(record.resolved||old?.resolved)};
  if(old&&old.title===next.title&&old.icon===next.icon&&old.resolved===next.resolved)return;
  projectMetaCache.delete(key);
  projectMetaCache.set(key,next);
  while(projectMetaCache.size>4096)projectMetaCache.delete(projectMetaCache.keys().next().value);
}
function iconForFile(fileName) {
  if (!fileName) return '';
  const clean=fileName.replace(/\.disabled$/,'');
  const u=updateForFile(fileName)||updateForFile(clean);
  if(u?.icon_url)return u.icon_url;
  const inc=incompatForFile(fileName)||incompatForFile(clean);
  if(inc?.icon_url)return inc.icon_url;
  return projectMetaCache.get(slugForFile(fileName))?.icon||'';
}
function titleForFile(fileName){
  const clean=String(fileName||'').replace(/\.disabled$/,'');
  return (updateForFile(fileName)||updateForFile(clean))?.title||
    (incompatForFile(fileName)||incompatForFile(clean))?.title||titleForSlug(slugForFile(fileName));
}
function resolveContentMetadata(slugs){
  const now=Date.now();
  for(const [id,until] of catalogMetaRetry)if(until<=now)catalogMetaRetry.delete(id);
  for(const raw of Array.isArray(slugs)?slugs:[]){
    const id=catalogMetadataKey(raw);
    if(!id||projectMetaCache.get(id)?.resolved||catalogMetaInFlight.has(id)||catalogMetaRetry.has(id))continue;
    if(catalogMetaQueue.size>=2048)break;
    catalogMetaQueue.add(id);
  }
  if(!drainingCatalogMeta&&catalogMetaQueue.size)void drainCatalogMetadata();
}
async function drainCatalogMetadata(){
  drainingCatalogMeta=true;
  try{
    while(catalogMetaQueue.size&&!events.signal.aborted){
      const ids=[...catalogMetaQueue].slice(0,60);
      for(const id of ids){catalogMetaQueue.delete(id);catalogMetaInFlight.add(id);}
      try{
        const timeout=AbortSignal.timeout?.(8000);
        const signal=timeout&&AbortSignal.any?AbortSignal.any([events.signal,timeout]):timeout||events.signal;
        const response=await fetch('https://api.modrinth.com/v2/projects?ids='+encodeURIComponent(JSON.stringify(ids)),{signal});
        if(!response.ok)throw Error('catalog metadata unavailable');
        const records=await response.json();
        if(!Array.isArray(records))throw Error('invalid metadata response');
        if(!events.signal.aborted)for(const [id,record] of catalogMetadataPatch(ids,records))rememberProjectMeta(id,record);
      }catch{
        const until=Date.now()+30000;
        for(const id of ids){if(catalogMetaRetry.size>=2048)catalogMetaRetry.delete(catalogMetaRetry.keys().next().value);catalogMetaRetry.set(id,until);}
      }finally{for(const id of ids)catalogMetaInFlight.delete(id);}
    }
  }finally{drainingCatalogMeta=false;if(events.signal.aborted)catalogMetaQueue.clear();}
}
function resolveContentIcons(){
  for(const u of [...updatesList.value,...incompatibleList.value]){
    if(u?.slug&&(u.title||u.icon_url))rememberProjectMeta(u.slug,{title:u.title,icon:u.icon_url});
  }
  resolveContentMetadata(contentList.value.map(c=>slugForFile(c.file_name)));
}
watch([contentList, () => routeInstance.value?.installedFiles], () => {
  if (route.value.name === 'instance' && instTab.value === 'content') {
    resolveContentIcons();
  }
}, { deep: false });

function slugForFile(fileName) {
  const inst = routeInstance.value;
  if (!inst || !fileName) return '';
  const clean = fileName.replace(/\.disabled$/, '');
  const known=catalogSlugsByFile.value.get(normalizedContentFilename(fileName));
  if(known)return known;
  const u = updateForFile(fileName) || updateForFile(clean);
  if (u?.slug) return u.slug;
  const inc = incompatForFile(fileName) || incompatForFile(clean);
  if (inc?.slug) return inc.slug;
  return '';
}

const isDraggingFiles = ref(false);
let dragDepth = 0;
function onInstanceDragEnter(e) {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  dragDepth++;
  isDraggingFiles.value = true;
}
function onInstanceDragOver(e) {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
}
function onInstanceDragLeave() {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) isDraggingFiles.value = false;
}
async function onInstanceDrop(e) {
  dragDepth = 0;
  isDraggingFiles.value = false;
  const inst = routeInstance.value;
  if (!inst) return;
  await importContentFiles(inst, Array.from(e.dataTransfer?.files || []));
}
const localContentInput = ref(null);
const installedFiltersHost = ref(null);
async function pickLocalContent(event) {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (routeInstance.value) await importContentFiles(routeInstance.value, files);
}
async function importContentFiles(inst, files) {
  if (!files.length) return;
  const destination = contentKind.value;
  let added = 0;
  for (const file of files) {
    const low = file.name.toLowerCase();
    try {
      if (low.endsWith('.mrpack')) {
        if (file.size > 256 * 1024 ** 2) throw new Error(t('packLarge'));
        if (sharedPackEnabled(inst)) {
          notify(t('liveImportPackSeparately'), 'error');
          continue;
        }
        if(!await confirmExternalPack())continue;
        if(events.signal.aborted||instById(inst.id)!==inst||inst.installing||isRunning(inst.id)||sharedPackEnabled(inst)||liveToggleBusy.has(inst.id))return;
        const taskId = startTask(file.name, t('downloadingContent'));
        try {
          const res = await installWithPresence(() => uploadLocalFile(invoke,file,{
            taskId,concurrency:downloadLimit(settings.value.maxConcurrentDownloads),instanceId:inst.id,
          },lang.value==='ru',undefined,reviewPack(file,inst)));
          if (res.skipped_count && !res.files_count && !res.overrides_count) {
            finishTask(taskId);
            reportPackInstall(res, file.name);
            continue;
          }
          if (res.version) inst.version = res.version;
          if (res.loader) inst.loader = res.loader;
          if (res.skipped_count) reportPackInstall(res, file.name);
          finishTask(taskId);
        } catch (e) { packIssue(taskId, e); continue; }
        added++;
      } else if (low.endsWith('.jar') || low.endsWith('.zip')) {
        const folder = low.endsWith('.jar')?'mods':destination==='shaderpacks'?'shaderpacks':'resourcepacks';
        await withBusy(()=>uploadLocalFile(invoke,file,{instanceId:inst.id,folder},lang.value==='ru'));
        added++;
      } else {
        notify(t('droppedUnsupportedMsg', { name: file.name }), 'error');
      }
    } catch (err) {
      notify(t('errInstall', { e: err }), 'error');
    }
  }
  if (added > 0) {
    pushBuildSync(inst);
    notify(t('droppedFilesMsg', { n: added }), 'success');
    await refreshContent();
    scannedInstances.delete(inst.id);
    await scanInstalled(inst, false);
    await checkMissingDeps(inst);
  }
}

function cleanVer(v) {
  if (!v) return '';
  let s = v.trim();
  s = s.replace(/^(fabric|quilt|neoforge|forge|mc)[-_+]/i, '');
  s = s.replace(/[-_+](fabric|quilt|neoforge|forge)([+_-].*)?$/i, '');
  s = s.replace(/[+_-]mc\d[\d.]*.*$/i, '');
  s = s.replace(/\+\d+\.\d+(\.\d+)?$/, '');
  return s || v;
}

function formatUpdateDiff(u, targetMcVer = '') {
  if (!u) return '';
  const oldC = cleanVer(u.old_version_number);
  const newC = cleanVer(u.new_version_number);
  if (oldC && newC && oldC !== newC) return `${oldC} → ${newC}`;
  if (targetMcVer) return t('forMcVer', { ver: targetMcVer });
  return newC || u.new_version_number;
}

const updatesCache = reactive(new Map());
function catalogUpdate(inst,slug){
  if(!inst)return false;
  const entry=updatesCache.get(inst.id+':'+specOf(inst));
  return !!entry&&Date.now()-entry.ts<300000&&entry.list.some(u=>u.slug===slug&&u.old_file?.replace(/\.disabled$/i,'')===inst.installedFiles?.[slug]);
}
let updatesReqSeq = 0;
function invalidateUpdatesCache(instId) {
  if (routeInstance.value?.id === instId) {
    updatesReqSeq++;
    checkingUpdates.value = false;
  }
  for (const k of updatesCache.keys()) {
    if (k.startsWith(`${instId}:`)) updatesCache.delete(k);
  }
}
async function checkUpdates(inst = routeInstance.value, showToast = false, valid = null, report = null) {
  if (!inst || !tauri) return;
  const fresh = valid || postWriteReads.guard(inst), reqId = ++updatesReqSeq;
  const targetId = inst.id;
  const spec = specOf(inst);
  const cacheKey = targetId + ':' + spec;
  const cached = updatesCache.get(cacheKey);
  if (!showToast && cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    checkingUpdates.value = false;
    if (routeInstance.value?.id === targetId) {
      updatesList.value = cached.list;
      incompatibleList.value = cached.incompat;
    }
    return;
  }
  checkingUpdates.value = true;
  try {
    const res = await metadataWait(invoke('check_content_updates', { instanceId: targetId, spec }));
    const list = Array.isArray(res) ? res : (res.updates || []);
    const incompat = Array.isArray(res) ? [] : (res.incompatible || []);
    if (!fresh() || reqId !== updatesReqSeq || routeInstance.value?.id !== targetId || specOf(inst) !== spec) return;
    updatesCache.set(cacheKey, { ts: Date.now(), list, incompat });
    updatesList.value = list;
    incompatibleList.value = incompat;
    if (showToast && !list.length && !incompat.length) notify(t('noUpdatesFound'), 'info');
  } catch (e) {
    if (fresh() && reqId === updatesReqSeq && routeInstance.value?.id===targetId) { if(report) report(e); else if(showToast) notify(e,'error'); }
  } finally {
    if (reqId === updatesReqSeq) checkingUpdates.value = false;
  }
}

const disablingIncompatible = ref(false);
async function disableAllIncompatible(inst = routeInstance.value) {
  if (!inst || disablingIncompatible.value || isBusy.value || isRunning(inst.id)) return;
  const targets = [...tabEnabledIncompatible.value];
  if (!targets.length) return;
  let count = 0;
  disablingIncompatible.value = true;
  try {
    await withBusy(async () => {
      for (const item of targets) {
        try {
          await invoke('toggle_content', {folder:'instances/'+inst.id+'/'+item.folder, fileName:item.file_name});
          item.enabled=false; if (!item.file_name.endsWith('.disabled')) item.file_name+='.disabled';
          count++;
        } catch { /* Report the failed count after attempting this selection. */ }
      }
    });
    invalidateUpdatesCache(inst.id);
    if (routeInstance.value?.id===inst.id) await refreshContent();
    const failures=targets.length-count;
    notify(t('disabledIncompatible',{n:count})+(failures?(' · '+(lang.value==='ru'?'Ошибок: ':'Failed: ')+failures):''), failures?'error':'success');
  } finally { disablingIncompatible.value=false; }
}

async function applyUpdate(u, inst = routeInstance.value, silent = false, skipSync = false) {
  if (!inst || updatingFiles.value.includes(u.old_file)) return false;
  const mutation=contentMutationKey(inst.id,u.folder,u.old_file);if(contentMutations.has(mutation))return false;
  contentMutations.add(mutation);updatingFiles.value.push(u.old_file);
  const taskId = startTask(u.title, u.new_version_number || t('downloadingContent'), u.icon_url || '', u.old_file);
  customStatus.value = t('downloadingMod', { title: u.title });
  try {
    const newFile = await withBusy(() => invoke('apply_content_update', { instanceId: inst.id, update: u }));
    const cleanNew = newFile.replace(/\.disabled$/, '');
    inst.installedFiles = { ...(inst.installedFiles || {}), [u.slug]: cleanNew };
    if (routeInstance.value?.id === inst.id) {
      if(contentKind.value===u.folder&&contentOwner.value===JSON.stringify([inst.id,u.folder]))contentList.value=contentList.value.map(file=>file.file_name===u.old_file?{...file,file_name:newFile}:file);
      updatesList.value = updatesList.value.filter(x => !(x.folder === u.folder && x.old_file === u.old_file));
    }
    invalidateUpdatesCache(inst.id);
    if (!skipSync) pushBuildSync(inst);
    finishTask(taskId, true);
    if (!silent) {
      notify(t('updatedItem', { title: u.title, ver: u.new_version_number }), 'success');
      await refreshContent();
      await checkMissingDeps(inst);
    }
    return true;
  } catch (e) {
    const reason = String(e).includes('UPDATE_CHANGED') ? t('updateChanged')
      : String(e).includes('UPDATE_CONFLICT') ? t('updateConflict') : e;
    invalidateUpdatesCache(inst.id);
    finishTask(taskId, false, reason);
    if (!silent) notify(t('errInstall', { e: reason }), 'error');
    return false;
  } finally {
    contentMutations.delete(mutation);
    updatingFiles.value = updatingFiles.value.filter(f => f !== u.old_file);
    const mp = { ...modProgress.value };
    delete mp[u.old_file];
    modProgress.value = mp;
    customStatus.value = '';
  }
}

const modOperation = ref(false);
const rollbackTarget = ref(null);
const modSnapshotId = ref(null);

async function refreshModSnapshot(inst, valid = () => true) {
  if (!inst || !tauri) return;
  try {
    const available = await invoke('has_mod_snapshot', { instanceId: inst.id });
    if (valid() && routeInstance.value?.id === inst.id) modSnapshotId.value = available ? inst.id : null;
  } catch (e) {
    notify(e, 'error');
  }
}

watch(()=>instTab.value==='options'?routeInstance.value?.id:null,id=>{if(id)void inspectSharedLocal(instById(id));});
watch(() => routeInstance.value?.id, () => {
  modSnapshotId.value = null;
  refreshModSnapshot(routeInstance.value);
});

async function applySelectedMods(inst, updates) {
  modOperation.value = true;
  try { await postWriteReads.run(inst,async()=>{
    const files = await withBusy(() => invoke('apply_mod_batch', { instanceId: inst.id, updates }));
    inst.modRollbackFiles = Object.fromEntries(
      updates.map(u => [u.slug, u.old_file.replace(/\.disabled$/, '')]),
    );
    inst.installedFiles = {
      ...inst.installedFiles,
      ...Object.fromEntries(updates.map((u, i) => [u.slug, files[i].replace(/\.disabled$/, '')])),
    };
    for(const file of files)recordFileResult(inst,file,ux('Обновлено','Updated'));
    notify(t('updatedAllDone', { n: files.length }), 'success');
    pushBuildSync(inst);
    invalidateUpdatesCache(inst.id);
  }, ()=>{ modOperation.value=false; }, valid=>refreshWrittenMetadata(inst,valid,false), e=>notify(e,'error'));
  } catch (e) {
    notify(t('errInstall', { e }), 'error');
    void refreshModSnapshot(inst);
  }
}

async function restoreMods() {
  const inst = rollbackTarget.value;
  if (!inst || modOperation.value || isRunning(inst.id)) return;
  rollbackTarget.value = null;
  modOperation.value = true;
  try { await postWriteReads.run(inst,async()=>{
    await withBusy(() => invoke('restore_mod_snapshot', { instanceId: inst.id }));
    for(const file of Object.values(inst.modRollbackFiles||{}))recordFileResult(inst,file,t('modsRestored'));
    inst.installedFiles = { ...inst.installedFiles, ...inst.modRollbackFiles };
    delete inst.modRollbackFiles;
    pushBuildSync(inst);
    notify(t('modsRestored'), 'success');
    invalidateUpdatesCache(inst.id);
  }, ()=>{ modOperation.value=false; }, valid=>refreshWrittenMetadata(inst,valid,true), e=>notify(e,'error'));
  } catch (e) { notify(e,'error'); }
}

const updatePreviewModal = ref(null);
function openUpdatePreview(inst=routeInstance.value,selectedUpdates=tabUpdates.value){
  if(!inst||modOperation.value||!selectedUpdates.length)return;
  updatePreviewModal.value = {
    inst,
    backup: false,
    items:selectedUpdates.map(u=>({...u,selected:true})),
  };
}
async function confirmUpdateSelected() {
  const modal = updatePreviewModal.value;
  if (!modal || modOperation.value || backingUpWorld.value) return;
  const todo = modal.items.filter(x => x.selected);
  if (!todo.length) return;
  if (modal.backup && !await backupBeforeChange(modal.inst)) return;
  if (modal !== updatePreviewModal.value || modal.inst !== routeInstance.value) return;
  updatePreviewModal.value = null;
  if (todo.every(u => u.folder === 'mods')) {
    if (isRunning(modal.inst.id)) {
      notify(t('closeGameForMods'), 'error');
      return;
    }
    await applySelectedMods(modal.inst, todo);
    return;
  }
  let count = 0;
  for (const u of todo) {
    if (await applyUpdate(u, modal.inst, true)) count++;
  }
  await refreshContent();
  await checkMissingDeps(modal.inst);
  notify(t('updatedAllDone', { n: count }), 'success');
}
async function updateAll(inst = routeInstance.value) {
  openUpdatePreview(inst);
}

async function runUpdateForNewVersion(inst) {
  versionDirty.value = false;
  instTab.value = 'content';
  await refreshContent();
  await checkUpdates(inst, true);
}

// File metadata and case-folded search strings only change with the actual
// files, catalogue metadata, or language, not on each edit to the query.
const contentSearchIndex=computed(()=>contentList.value.map(file=>({
 file,hay:[file.file_name,titleForFile(file.file_name),slugForFile(file.file_name)].filter(Boolean).join(' ').toLocaleLowerCase(lang.value)
})));
const filteredContent=computed(previous=>{
 const words=contentSearch.value.trim().toLocaleLowerCase(lang.value).split(/\s+/).filter(Boolean);
 if(!words.length)return contentList.value;
 const matched=[];
 for(const item of contentSearchIndex.value)if(words.every(word=>item.hay.includes(word)))matched.push(item.file);
 if(matched.length===contentList.value.length)return contentList.value;
 return previous?.length===matched.length&&matched.every((file,i)=>file===previous[i])?previous:matched;
});
const newContentRequest = generation();
async function refreshContent(scan=true){
  const inst=routeInstance.value,kind=contentKind.value;
  if(!inst)return;
  const current=newContentRequest(),key=JSON.stringify([inst.id,kind]);
  const valid=()=>current()&&currentContentKey.value===key;
  // Do not unmount the same table during refresh after an update/toggle.
  // Stable rows retain focus, selection, grouping and the measured scrollport.
  const preserve=contentOwner.value===key&&!contentError.value;
  if(!preserve){contentList.value=[];contentOwner.value='';contentLoading.value=true}
  else {contentLoading.value=false;contentRefreshing.value=true}
  contentError.value=false;contentRefreshError.value=false;
  try{
    const list=await metadataWait(invoke('list_content',{folder:'instances/'+inst.id+'/'+kind}));
    if(!valid())return;
    if(!Array.isArray(list))throw Error('invalid content list');
    contentList.value=list;contentOwner.value=key;
    if(scan)scanInstalled(inst);
  }catch(e){
    if(!valid())return;
    if(preserve)contentRefreshError.value=true;else{contentList.value=[];contentError.value=true}
    notify(e,'error');
  }finally{if(current()){contentLoading.value=false;contentRefreshing.value=false}}
}
const contentMutations=reactive(new Set()),bulkContentBusy=ref(false),bulkContentOwner=ref('');
const mutatingContentFiles=computed(()=>{
  const inst=routeInstance.value;if(!inst)return [];
  return contentList.value.filter(c=>contentMutations.has(contentMutationKey(inst.id,contentKind.value,c.file_name))).map(c=>c.file_name);
});
function currentContentView(inst,kind){return contentViewMatches(routeInstance.value?.id,contentKind.value,instTab.value,inst.id,kind);}
function hasLocalContentWrite(id){
  if(bulkContentBusy.value&&bulkContentOwner.value===id)return true;
  const prefix=JSON.stringify([id]).slice(0,-1)+',';
  return [...contentMutations].some(key=>key.startsWith(prefix));
}
async function toggleContent(c,{deferRefresh=false,bulk=false}={}){
  const inst=routeInstance.value,kind=contentKind.value,file=c?.file_name;
  if(!inst||!file||!contentReady.value||isRunning(inst.id)||isBusy.value||bulkContentBusy.value&&!bulk)return false;
  const live=contentList.value.find(entry=>entry.file_name===file);
  if(!live||live.enabled!==c.enabled)return false;
  const key=contentMutationKey(inst.id,kind,file);if(contentMutations.has(key))return false;
  contentMutations.add(key);
  try{
    await withBusy(()=>invoke('toggle_content',{folder:'instances/'+inst.id+'/'+kind,fileName:file}));
    const nextEnabled=!c.enabled,nextName=nextEnabled?file.replace(/\.disabled$/i,''):file+'.disabled';
    const disabledFiles=disabledCatalogFiles.get(inst.id)||new Set();
    if(nextEnabled)disabledFiles.delete(nextName);else disabledFiles.add(file);
    disabledCatalogFiles.set(inst.id,disabledFiles);
    invalidateUpdatesCache(inst.id);
    if(!deferRefresh)pushBuildSync(inst);
    if(currentContentView(inst,kind)){
      // The write succeeded; update only the exact file identity first.
      contentList.value=contentList.value.map(x=>x.file_name===file?{...x,enabled:nextEnabled,file_name:nextName}:x);
      incompatibleList.value=incompatibleList.value.map(x=>x.folder===kind&&x.file_name===file?{...x,enabled:nextEnabled,file_name:nextName}:x);
      updatesList.value=updatesList.value.map(u=>u.folder===kind&&u.old_file===file?{...u,enabled:nextEnabled,old_file:nextName}:u);
      if(!deferRefresh)await refreshContent();
    }
    return true;
  }catch(e){if(!bulk)notify(e,'error');return false}
  finally{contentMutations.delete(key)}
}
function recordFileResult(inst,file,action,failed=false){
  tasks.value.unshift({id:newId(),title:inst.name+' · '+file,subtitle:action,fileResult:true,status:failed?'error':'done',error:failed?action:'',source:{name:'instance',params:{id:inst.id,tab:'content'}}});
  let n=0;
  tasks.value=tasks.value.filter(x=>!x.fileResult||++n<=150);
}
async function removeContent(c){
  const inst=routeInstance.value,kind=contentKind.value,file=c?.file_name;
  if(!inst||!file||!contentReady.value||isRunning(inst.id)||isBusy.value||bulkContentBusy.value)return;
  const key=contentMutationKey(inst.id,kind,file);if(contentMutations.has(key))return;
  contentMutations.add(key);
  try{
    if(!settings.value.skipMinorConfirm&&!await confirmAction(t('uninstallModalTitle',{title:file})+' '+t('recoverContent'),t('recoverMove')))return;
    if(!contentReady.value||!currentContentView(inst,kind)||instById(inst.id)!==inst||isRunning(inst.id)||isBusy.value||bulkContentBusy.value||!contentList.value.some(x=>x.file_name===file))return;
    await withBusy(()=>invoke('remove_content',{folder:'instances/'+inst.id+'/'+kind,fileName:file}));
    recordFileResult(inst,file,ux('Перемещено в восстановление','Moved to recovery'));
    const {files,types}=removeCatalogFile(inst,kind,file,folderFor);
    inst.installedFiles=files;inst.installedTypes=types;
    invalidateUpdatesCache(inst.id);pushBuildSync(inst);
    if(currentContentView(inst,kind)){
      contentList.value=contentList.value.filter(x=>x.file_name!==file);
      incompatibleList.value=incompatibleList.value.filter(x=>!(x.folder===kind&&x.file_name===file));
      updatesList.value=updatesList.value.filter(u=>!(u.folder===kind&&u.old_file===file));
      await refreshContent();
    }
  }catch(e){notify(e,'error')}
  finally{contentMutations.delete(key)}
}
async function bulkContent(action,names,view){
  if(!['enable','disable','update'].includes(action)||!contentTableCurrent(view)||bulkContentBusy.value||isBusy.value||!Array.isArray(names))return;
  const inst=routeInstance.value,kind=contentKind.value;
  if(!inst||isRunning(inst.id)||inst.installing)return;
  // Trust only currently visible, exact names from the captured instance/folder.
  const requested=new Set(names.filter(name=>typeof name==='string'));
  if(action==='update'){
    const selected=tabUpdates.value.filter(u=>u.folder===kind&&requested.has(u.old_file)&&contentList.value.some(file=>file.file_name===u.old_file));
    if(selected.length)openUpdatePreview(inst,selected);return;
  }
  const enabled=action==='enable',todo=contentList.value.filter(c=>requested.has(c.file_name)&&c.enabled!==enabled);
  if(!todo.length)return;
  bulkContentBusy.value=true;bulkContentOwner.value=inst.id;
  let changed=0,failed=0;
  try{
    for(const c of todo){
      // A route change, launch, or unrelated write stops the remainder. No
      // action ever follows the newly visible instance or file kind.
      if(!currentContentView(inst,kind)||instById(inst.id)!==inst||isRunning(inst.id)||isBusy.value||!contentReady.value)break;
      const ok=await toggleContent(c,{deferRefresh:true,bulk:true});
      if(ok)changed++;else failed++;
      recordFileResult(inst,c.file_name,ok?(enabled?ux('Включено','Enabled'):ux('Отключено','Disabled')):ux('Не удалось изменить файл','File change failed'),!ok);
    }
    if(changed)pushBuildSync(inst);
    if(currentContentView(inst,kind))await refreshContent();
    const skipped=todo.length-changed-failed;
    const message=(lang.value==='ru'?'Изменено: ':'Changed: ')+changed+(failed?(lang.value==='ru'?' · Ошибок: ':' · Failed: ')+failed:'')+(skipped?(lang.value==='ru'?' · Пропущено: ':' · Skipped: ')+skipped:'');
    notify(message,failed||skipped?'error':'success','bulk-content-'+inst.id);
  }finally{bulkContentBusy.value=false;bulkContentOwner.value=''}
}
const instanceMenu=ref(''),instanceMenuOwner=ref(''),instanceHeaderMenuButton=ref(null),instanceFilesMenuButton=ref(null),instanceTabs=ref(null);
const instanceOwnerKey=()=>JSON.stringify([routeInstance.value?.id||'',instTab.value,contentKind.value]);
const instanceMenuOptions=computed(()=>{
 const inst=routeInstance.value;if(!inst)return [];
 if(instanceMenu.value==='header')return [
  {key:'share',label:t('shareCodeBtn'),icon:LinkIcon},
  {key:'folder',label:t('openFolder'),icon:FolderOpen}
 ];
 if(instanceMenu.value==='files')return [
  {key:'file',label:lang.value==='ru'?'Из файла':'From file',icon:FolderInput,disabled:isBusy.value||isRunning(inst.id)||bulkContentBusy.value},
  ...(contentKind.value==='mods'&&modSnapshotId.value===inst.id?[{key:'rollback',label:t('rollbackMods'),icon:RotateCcw,disabled:isRunning(inst.id)||isBusy.value||updatingFiles.value.length>0||bulkContentBusy.value}]:[])
 ];
 return [];
});
function closeInstanceMenu(restore=true){
 const prior=instanceMenu.value,button=prior==='header'?instanceHeaderMenuButton.value:instanceFilesMenuButton.value;
 instanceMenu.value='';instanceMenuOwner.value='';
 if(restore&&prior)nextTick(()=>button?.isConnected&&button.focus({preventScroll:true}));
}
function toggleInstanceMenu(name){
 if(instanceMenu.value===name){closeInstanceMenu();return}
 instanceMenuOwner.value=instanceOwnerKey();instanceMenu.value=name;
}
function instanceOutside(e){if(instanceMenu.value&&!e.target?.closest?.('[data-instance-menu-anchor]'))closeInstanceMenu(false)}
function runInstanceMenu(option){
 const inst=routeInstance.value,current=instanceMenuOptions.value.find(item=>item.key===option?.key);
 if(!inst||!current||current.disabled||instanceMenuOwner.value!==instanceOwnerKey()){closeInstanceMenu(false);return}
 closeInstanceMenu(current.key==='share'||current.key==='folder');
 if(current.key==='share')copyShareCode(inst);
 else if(current.key==='folder')openFolder('instances/'+inst.id);
 else if(current.key==='file')localContentInput.value?.click();
 else if(current.key==='rollback')rollbackTarget.value=inst;
}
watch([()=>routeInstance.value?.id,instTab,contentKind],()=>closeInstanceMenu(false));
watch([instanceTabs,instTab],([el,id],[prior]=[])=>{
 if(prior&&prior!==el)disposeMotionContainer(prior);
 if(el)slideSelection(el,el.querySelector('[aria-pressed=true]'),id);
},{flush:'post',immediate:true});
function instanceTabKey(e){
 if(ignoreCommandKey(e)||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
 const items=[...e.currentTarget.querySelectorAll('.tab')],keys=['content','worlds','servers','logs','options'],index=items.indexOf(e.target.closest('.tab'));
 if(index<0)return;e.preventDefault();
 const n=e.key==='Home'?0:e.key==='End'?keys.length-1:Math.max(0,Math.min(keys.length-1,index+(e.key==='ArrowRight'?1:-1)));
 setInstTab(keys[n]);nextTick(()=>items[n]?.focus({preventScroll:true}));
}
function setContentKind(k) { contentKind.value = k; refreshContent(); }
function setInstTab(tabName) {
  if(route.value.name==='instance' && instTab.value!==tabName) {
    if(viewportRef.value) viewPositions.set(viewKey(route.value),viewportRef.value.scrollTop);
    route.value.tab=tabName; hist.value[histIdx.value].tab=tabName;
    if(tabName!=='logs') {
      delete route.value.operation;
      delete hist.value[histIdx.value].operation;
    }
    nextTick(restoreViewport);
  }
  instTab.value = tabName;
  if (tabName === 'content') { refreshContent(); scanInstalled(routeInstance.value); checkUpdates(routeInstance.value); checkMissingDeps(routeInstance.value); }
  if (tabName === 'worlds' && routeInstance.value) loadWorldsAndShots(routeInstance.value);
  if (tabName === 'options' && routeInstance.value) loadMcVersions(versionDraft.value.loader);
}

/* Missing dependencies check */
const missingDeps = ref([]);
const checkingDeps = ref(false);
const installingDeps = ref(false);
const depsOwner=ref(''),depsError=ref(false);
const depsOwnerOf=inst=>inst?JSON.stringify([inst.id,specOf(inst)]):'';
const ownDependencyView=computed(()=>!!routeInstance.value&&depsOwner.value===depsOwnerOf(routeInstance.value));
const depsReadFailed=computed(()=>ownDependencyView.value&&depsError.value);
let depsReqSeq = 0;
async function checkMissingDeps(inst = routeInstance.value, valid = null, report = null) {
  if (!inst || !tauri || routeInstance.value!==inst) return false;
  const fresh = valid || postWriteReads.guard(inst), reqId = ++depsReqSeq;
  const targetId = inst.id,spec=specOf(inst),owner=depsOwnerOf(inst);
  const current=()=>!events.signal.aborted&&fresh()&&reqId===depsReqSeq&&routeInstance.value===inst&&instById(targetId)===inst&&specOf(inst)===spec;
  if(depsOwner.value!==owner){depsOwner.value=owner;missingDeps.value=[];}
  depsError.value=false;
  if (inst.loader === 'vanilla') {
    checkingDeps.value = false; missingDeps.value = [];
    return current();
  }
  checkingDeps.value = true;
  try {
    const deps = await metadataWait(invoke('check_missing_deps', { instanceId: targetId, spec }));
    if(!Array.isArray(deps))throw Error('invalid dependency response');
    if (!current()) return false;
    missingDeps.value = deps;
    return true;
  } catch (e) {
    if (current()) {
      // A failed read is not evidence that the missing list is empty.
      // Keep same-owner known rows read-only until an explicit retry succeeds.
      depsError.value=true;
      if(report)report(e);
    }
    return false;
  } finally {
    if (reqId === depsReqSeq) checkingDeps.value = false;
  }
}
async function installAllMissingDeps(inst = routeInstance.value) {
  if (!inst || inst!==routeInstance.value || contentKind.value!=='mods'|| !ownDependencyView.value || depsReadFailed.value || checkingDeps.value || !missingDeps.value.length || installingDeps.value ||isBusy.value||isRunning(inst.id)||inst.installing) return;
  installingDeps.value = true;
  const spec=specOf(inst),owner=depsOwnerOf(inst);
  const stillTarget=()=>!events.signal.aborted&&instById(inst.id)===inst&&specOf(inst)===spec&&!isRunning(inst.id)&&!inst.installing;
  let allOk=true,changed=false;
  try {
    for (const d of [...missingDeps.value]) {
      if(!stillTarget()){allOk=false;break;}
      const ok=await installProject(d.slug, 'mod', d.title, d.icon_url || '', inst, { force: true, skipSync: true });
      if(ok)changed=true;else allOk=false;
    }
    if(changed&&stillTarget())pushBuildSync(inst);
    if(!stillTarget()||routeInstance.value!==inst||depsOwner.value!==owner||contentKind.value!=='mods')return;
    await refreshContent();
    const verified=await checkMissingDeps(inst);
    if (allOk&&verified&&stillTarget()&&routeInstance.value===inst&&depsOwner.value===owner&&!missingDeps.value.length) notify(t('allDepsInstalled'), 'success');
  } finally {
    installingDeps.value = false;
  }
}

/* Worlds & Screenshots */
const worldsList = ref([]);
const worldsLoading = ref(false),worldsError=ref(false);
const worldPlan = ref(null), worldResult = ref('');
function worldProblem(e){
  const msg=String(e);
  if(/WORLD_BUSY|BUSY/.test(msg))return ux('Миры заняты. Закройте игру и повторите.','Worlds in use. Close the game and retry.');
  if(/WORLD_SPACE/.test(msg))return ux('Не хватает места для копии и резервных архивов.','Not enough space for the copy and backups.');
  if(/WORLD_CHANGED/.test(msg))return ux('Состав папки изменился. Обновите список.','Folder changed. Refresh the list.');
  if(/Linked path|WORLD_LINK/.test(msg))return ux('Папка миров использует ссылку.','The worlds folder uses a link.');
  return ux('Нет доступа к папке миров. Проверьте права на чтение.','Cannot access worlds. Check read permissions.');
}
async function copyWorlds(inst){
  const plan=worldPlan.value;
  if(!plan||plan.conflicts.length||backingUpWorld.value||settings.value.sharedData!==false)return;
  if(!await confirmAction(ux('Создать локальные копии и проверенные резервные архивы? Общая папка сохранится.','Create local copies and verified backups? Shared worlds will be kept.'),ux('Копировать','Copy')))return;
  if(plan!==worldPlan.value||inst!==routeInstance.value||settings.value.sharedData!==false)return;
  backingUpWorld.value='copy';
  try{
    const done=await invoke('copy_shared_worlds',{instanceId:inst.id,expected:plan});
    if(inst!==routeInstance.value)return;
    await loadWorldsAndShots(inst);
    if(inst===routeInstance.value)worldResult.value=ux('Скопировано миров','Worlds copied')+' · '+done.worlds.length+' · backups/'+done.backups.join(', ');
  }catch(e){if(inst===routeInstance.value)worldsError.value=worldProblem(e);}
  finally{backingUpWorld.value='';}
}
const backingUpWorld = ref('');
const screenshotsList = ref([]);
const screenshotsLoading = ref(false),screenshotsError=ref(false);
const lightboxShot = ref(null);
const newWorldRequest = generation();
async function loadWorldsAndShots(inst = routeInstance.value) {
  if(!inst)return;
  worldPlan.value=null;worldResult.value='';
  const sharedData=settings.value.sharedData!==false,current=newWorldRequest();
  const valid=()=>current()&&routeInstance.value?.id===inst.id&&(settings.value.sharedData!==false)===sharedData;
  const loadList=async(command,list,loading,error)=>{
    loading.value=true;list.value=[];error.value=false;
    try{
      const result=await metadataWait(invoke(command,{instanceId:inst.id,sharedData}));
      if(!valid())return;
      if(!Array.isArray(result))throw Error('invalid local list');
      list.value=result;
      clearIssue(command+':'+inst.id);
    }catch(e){
      if(!valid())return;
      error.value=command==='list_worlds'?worldProblem(e):ux('Не удалось загрузить скриншоты.','Could not load screenshots.');
      if(command==='list_worlds'&&!sharedData&&String(e).includes('Linked path')){
        try{
          const plan=await invoke('copy_shared_worlds',{instanceId:inst.id,expected:null});
          if(valid())worldPlan.value=plan;
        }catch(reason){if(valid())error.value=worldProblem(reason);}
      }
      if(valid())reportIssue(command+':'+inst.id,inst.name,error.value,{name:'instance',params:{id:inst.id,tab:'worlds'}},e);
    }
    finally{if(current())loading.value=false;}
  };
  await Promise.all([loadList('list_worlds',worldsList,worldsLoading,worldsError),loadList('list_screenshots',screenshotsList,screenshotsLoading,screenshotsError)]);
}
watch(() => settings.value.sharedData, () => {
  if (routeInstance.value && instTab.value === 'worlds') loadWorldsAndShots();
});
async function backupBeforeChange(inst) {
  if (isBusy.value || backingUpWorld.value) { notify(t('busyHint')); return false; }
  const sharedData = settings.value.sharedData !== false;
  backingUpWorld.value = '*';
  const taskId=startTask(inst.name,t('backingUp'),inst.iconUrl||'');
  try {
    const n = await invoke('backup_instance_worlds', { instanceId: inst.id, sharedData });
    if (n > 0) {
      inst.lastWorldBackup = Date.now();
      notify(t('backupsCompleted', { n }), 'success');
    } else notify(t('noWorlds'));
    finishTask(taskId,true);
    return sharedData === settings.value.sharedData;
  } catch (e) {
    const reason=String(e).includes('WORLD_BUSY')?t('worldBusy'):t('backupStopped',{error:safeLog(e)});
    finishTask(taskId,false,reason);
    notify(reason,'error');
    return false;
  } finally { backingUpWorld.value = ''; }
}
async function doBackupWorld(inst, folder) {
  if (!inst || isBusy.value || backingUpWorld.value) return;
  backingUpWorld.value = folder;
  const taskId=startTask(inst.name+' · '+folder,t('backingUp'),inst.iconUrl||'');
  try {
    const file = await invoke('backup_world', {
      instanceId: inst.id,
      worldFolder: folder,
      sharedData: settings.value.sharedData !== false,
    });
    inst.lastWorldBackup = Date.now();
    finishTask(taskId,true);
    notify(t('backupCreated', { file }), 'success');
  } catch (e) {
    const reason=String(e).includes('WORLD_BUSY')?t('worldBusy'):safeLog(e);
    finishTask(taskId,false,reason);notify(reason,'error');
  } finally {
    backingUpWorld.value = '';
  }
}

/* Servers quick-connect */
const badServer=computed(()=>{
  const address=newServerForm.value.address.trim();
  if(!address)return false;
  const parts=/^(\[[a-f\d:]+\]|[\p{L}\d.-]+)(?::(\d{1,5}))?$/iu.exec(address);
  if(!parts || parts[2] && (+parts[2]<1||+parts[2]>65535))return true;
  try {return !new URL('http://'+address).hostname || address.includes('..')}catch{return true}
});
const newServerForm = ref({ name: '', address: '' });
function addServer(inst) {
  const addr = newServerForm.value.address.trim();
  if (!inst || !addr || badServer.value) return;
  const name = newServerForm.value.name.trim() || addr;
  inst.servers = [...(inst.servers || []), { id: newId(), name, address: addr }];
  newServerForm.value = { name: '', address: '' };
}
function removeServer(inst, idx) {
  if (!inst || !Array.isArray(inst.servers)) return;
  inst.servers = inst.servers.filter((_, i) => i !== idx);
}

/* App auto-updater */
const aboutOpen=ref(false);
const appUpdate=shallowRef(null), checkingAppUpdate=ref(false), installingAppUpdate=ref(false);
const downloadingAppUpdate=ref(false), confirmingAppUpdate=ref(false), verifyingAppUpdate=ref(false);
const appUpdateProgress=ref(null);
let updateRevision=-1, updateObservation=0, updateAttempt=0;
const appUpdatePhase=computed(()=>installingAppUpdate.value?'installing':downloadingAppUpdate.value?'downloading':appUpdate.value?.ready?'ready':'available');
const appUpdateCaption=computed(()=>t(appUpdatePhase.value==='installing'?'appUpdateInstalling':appUpdatePhase.value==='downloading'?(verifyingAppUpdate.value?'appUpdateVerifying':'appUpdateDownloading'):appUpdatePhase.value==='ready'?'appUpdateReady':'appUpdateAvailable'));
const homeUpdate=computed(()=>appUpdate.value?{
  phase:appUpdatePhase.value,version:appUpdate.value.version,progress:appUpdateProgress.value,verifying:verifyingAppUpdate.value,
  title:`${appUpdateCaption.value} · v${appUpdate.value.version}`,
}:null);
// Both the manual check and the native background observer use the same
// revisioned status. A late observation must not regress a verified package.
function acceptAppUpdateStatus(payload) {
  const wrapped=payload&&Object.hasOwn(payload,'update');
  const revision=wrapped?Number(payload.revision):null;
  if(wrapped&&(!Number.isSafeInteger(revision)||revision<updateRevision))return false;
  const info=wrapped?payload.update:payload;
  if(info&&typeof info.version!=='string')return false;
  if(!wrapped&&appUpdate.value?.ready&&info?.version===appUpdate.value.version&&!info.ready)return false;
  if(wrapped)updateRevision=revision;
  ++updateObservation;
  if(appUpdate.value?.version!==info?.version||!info?.ready)appUpdateProgress.value=null;
  appUpdate.value=info?{version:info.version,body:typeof info.body==='string'?info.body:'',ready:info.ready===true}:null;
  return true;
}
let updateMenuAnchor=null;
function openUpdateMenu(anchor){
  if(!appUpdate.value)return;
  if(anchor instanceof HTMLElement)updateMenuAnchor=anchor;
  aboutOpen.value=true;
  nextTick(()=>{if(aboutOpen.value)document.querySelector('.pc-about-sheet button:not(:disabled)')?.focus({preventScroll:true});});
}
async function checkAppUpdate(manual = false) {
  if(!tauri||checkingAppUpdate.value||downloadingAppUpdate.value||installingAppUpdate.value)return;
  checkingAppUpdate.value=true;
  const observation=updateObservation;
  try {
    const info=await invoke('check_app_update',{english:lang.value==='en'});
    if(events.signal.aborted||downloadingAppUpdate.value||installingAppUpdate.value||observation!==updateObservation)return;
    acceptAppUpdateStatus(info);
    if(manual){if(appUpdate.value)openUpdateMenu();else notify(t('appUpdateLatest'),'info');}
  }catch(e){
    if(manual&&!String(e).includes('UPDATE_SUPERSEDED')&&!String(e).includes('UPDATE_BUSY'))notify(t('appUpdateErr',{e}),'error');
  }finally{checkingAppUpdate.value=false;}
}
async function downloadAppUpdate(){
  if(!tauri||!appUpdate.value||appUpdate.value.ready||preventClose.value||downloadingAppUpdate.value||installingAppUpdate.value)return;
  const version=appUpdate.value.version,attempt=++updateAttempt;
  ++updateObservation;downloadingAppUpdate.value=true;verifyingAppUpdate.value=false;appUpdateProgress.value=null;
  let changed=false;
  try{
    const result=await invoke('download_app_update',{expected:version,attempt});
    if(events.signal.aborted||attempt!==updateAttempt)return;
    if(result?.update?.version!==version||result.update.ready!==true||!acceptAppUpdateStatus(result))throw Error('UPDATE_CHANGED');
    appUpdateProgress.value=100;
  }catch(e){
    appUpdateProgress.value=null;
    changed=String(e).includes('UPDATE_CHANGED');
    if(!events.signal.aborted)notify(changed?t('appUpdateChanged'):t('appUpdateDownloadError',{e}),'error');
  }finally{
    if(attempt===updateAttempt){downloadingAppUpdate.value=false;verifyingAppUpdate.value=false;}
    if(changed&&!events.signal.aborted)void checkAppUpdate(false);
  }
}
function onAppUpdateProgress(payload){
  if(!downloadingAppUpdate.value||payload?.attempt!==updateAttempt||payload.version!==appUpdate.value?.version)return;
  if(payload.stage==='verify'){verifyingAppUpdate.value=true;return;}
  if(payload.stage!=='download'||verifyingAppUpdate.value)return;
  const received=payload.received,total=payload.total;
  if(Number.isFinite(received)&&Number.isFinite(total)&&received>=0&&total>0&&received<=total){
    const progress=Math.floor(100*received/total);
    appUpdateProgress.value=Math.max(appUpdateProgress.value??0,progress);
  }
}
function openUpdateNotes(){
  if(!appUpdate.value)return;
  aboutOpen.value=false;void openAppChangelog(appUpdate.value.version,appUpdate.value.body);
}
const appChangelogModal = ref(null);
watch([aboutOpen,appChangelogModal,safety],([open,notes,confirm])=>{
  if(open||notes||confirm||!updateMenuAnchor)return;
  nextTick(()=>{
    if(aboutOpen.value||safety.value||appChangelogModal.value)return;
    const anchor=updateMenuAnchor;updateMenuAnchor=null;
    if(anchor?.isConnected)anchor.focus({preventScroll:true});
  });
});
let appChangelogRequest=0;
let parserImport;
watch([project, changelogModal, appChangelogModal], ([detail, log, release]) => {
  if ((!detail && !log && !release) || parserImport) return;
  parserImport = import('marked').then(({ marked }) => { markdownParser.value = marked.parse; })
    .catch(() => { parserImport = null; });
});
function fmtReleaseDate(iso) {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat(lang.value === 'ru' ? 'ru-RU' : 'en-US', {
      day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date(iso));
  } catch { return ''; }
}
async function openAppChangelog(ver = appVersion.value, preloadedBody = '', isPostUpdate = false) {
  const request=++appChangelogRequest;
  const cleanVer = String(ver || appVersion.value || '').replace(/^v/i, '');
  const fallbackList = preloadedBody
    ? [{ version: cleanVer, date: '', body: preloadedBody, url: `https://github.com/vansek12/planet-craft/releases/tag/v${cleanVer}` }]
    : [];
  appChangelogModal.value = {
    version: cleanVer,
    releases: fallbackList,
    loading: true,
    isPostUpdate,
  };
  try {
    const res = await fetch('https://api.github.com/repos/vansek12/planet-craft/releases?per_page=15');
    if (res.ok) {
      const raw = await res.json();
      if (Array.isArray(raw) && raw.length) {
        const list = raw
          .filter(r => !r.draft)
          .map(r => ({
            version: String(r.tag_name || r.name || '').replace(/^v/i, ''),
            date: r.published_at || r.created_at || '',
            body: (r.body || '').trim(),
            url: r.html_url || 'https://github.com/vansek12/planet-craft/releases',
          }));
        if (preloadedBody && cleanVer && !list.some(r => r.version === cleanVer)) {
          list.unshift({ version: cleanVer, date: '', body: preloadedBody, url: `https://github.com/vansek12/planet-craft/releases/tag/v${cleanVer}` });
        }
        if (appChangelogModal.value && request===appChangelogRequest) {
          appChangelogModal.value = { ...appChangelogModal.value, releases: list, loading: false };
        }
        return;
      }
    }
  } catch { /* offline */ }
  if (appChangelogModal.value && request===appChangelogRequest) {
    appChangelogModal.value = { ...appChangelogModal.value, loading: false };
  }
}

let postUpdateChecked = false;
function checkPostUpdateChangelog(ver) {
  if (postUpdateChecked) return;
  const cleanVer = String(ver || '').replace(/^v/i, '').trim();
  if (!cleanVer) return;
  postUpdateChecked = true;
  let pending = null;
  try { pending = JSON.parse(localStorage.getItem('mcl.pendingChangelog') || 'null'); } catch {}
  const prev = String(settings.value.lastSeenAppVersion || '').replace(/^v/i, '').trim();
  if (pending && (!pending.version || String(pending.version).replace(/^v/i, '').trim() === cleanVer)) {
    localStorage.removeItem('mcl.pendingChangelog');
    settings.value.lastSeenAppVersion = cleanVer;
    persistToDisk(true);
    openAppChangelog(cleanVer, pending.body || '', true);
    return;
  }
  if (prev && prev !== cleanVer) {
    settings.value.lastSeenAppVersion = cleanVer;
    persistToDisk(true);
    openAppChangelog(cleanVer, '', true);
    return;
  }
  if (!prev) {
    settings.value.lastSeenAppVersion = cleanVer;
    persistToDisk(true);
  }
}

async function installAppUpdate() {
  if(!tauri||!appUpdate.value?.ready||confirmingAppUpdate.value||installingAppUpdate.value||preventClose.value)return;
  const target=appUpdate.value;
  confirmingAppUpdate.value=true;aboutOpen.value=false;
  try{
    if(!await confirmAction(t('appUpdateRestartConfirm',{ver:target.version}),t('appUpdateInstall'))){
      if(appUpdate.value?.ready)openUpdateMenu();return;
    }
    if(preventClose.value||appUpdate.value?.version!==target.version||!appUpdate.value.ready){notify(t('appUpdateChanged'));return;}
    installingAppUpdate.value=true;
    await settleAvatarWork();
    if(!await persistToDisk(true)||preventClose.value||appUpdate.value?.version!==target.version||!appUpdate.value.ready)return;
    localStorage.setItem('mcl.pendingChangelog',JSON.stringify({version:target.version,body:target.body||''}));
    await invoke('install_app_update',{expected:target.version});
    // Native Windows updater exits/relaunches after launching the installer.
    // A successful IPC response must never allow a duplicate install request.
    appUpdate.value=null;appUpdateProgress.value=null;
  }catch(e){
    try{localStorage.removeItem('mcl.pendingChangelog')}catch{ /* storage may be unavailable */ }
    if(!events.signal.aborted){
      notify(String(e),'error');
      if(String(e).includes('UPDATE_NOT_READY')){
        appUpdate.value=appUpdate.value&&{...appUpdate.value,ready:false};appUpdateProgress.value=null;
      }
      if(appUpdate.value)openUpdateMenu();
    }
  }finally{confirmingAppUpdate.value=false;installingAppUpdate.value=false;}
}

/* Clear cache & storage cleanup */
const clearingCache = ref(false);
async function doCleanTargets(targets, key = 'all') {
  if (!tauri || isBusy.value || clearingCache.value || !targets.length) return;
  const labels = cleanupOptions.value.filter(o => targets.includes(o.key)).map(o => o.label).join(', ');
  if (!await confirmAction(t('cleanupConfirm', { labels }), t('delete'))) return;
  clearingCache.value = true;
  cleaningKey.value = key;
  try {
    const result = await invoke('cleanup_storage', { targets });
    reportRemoval(result, t('cacheCleared', { size: fmtSize(result.freed) }));
    await loadStorageStats();
  } catch (e) {
    notify(String(e), 'error');
  } finally {
    clearingCache.value = false;
    cleaningKey.value = '';
  }
}
async function changeAppDir() {
  if (!tauri) return;
  try {
    const picked = await invoke('pick_app_dir');
    if (!picked || !await confirmAction(t('dirConfirm', { path: picked }), t('changeDirBtn'))) return;
    if (!await persistToDisk(true)) return;
    const saved = await invoke('set_app_dir', { path: picked });
    pendingDirectory.value = saved;
    notify(t('dirChangedMsg', { path: saved }), 'success');
  } catch (e) {
    notify(String(e), 'error');
  }
}
async function deleteDownloadedVersion(verId) {
  if (!tauri || deletingVersionId.value) return;
  if (isBusy.value || !await confirmAction(t('versionConfirm', { id: verId }), t('delete'))) return;
  if (!await persistToDisk(true)) return;
  deletingVersionId.value = verId;
  try {
    const result = await invoke('delete_downloaded_version', { versionId: verId });
    reportRemoval(result, t('versionDeletedMsg', { id: verId, size: fmtSize(result.freed) }));
    await loadStorageStats();
  } catch (e) {
    notify(String(e), 'error');
  } finally {
    deletingVersionId.value = '';
  }
}
function addContent() {
  const inst = routeInstance.value;
  const kind = CONTENT_KINDS.value.find(k => k.id === contentKind.value);
  projectType.value = kind.type;
  fCategories.value = []; fLoaders.value = [];
  targetId.value = inst.id;
  browseReady = false;
  go('browse');
}

/* Shared Performance Center scope, existing launcher owner/state. */
const performanceScope=ref('');
const performanceInstances=computed(()=>instances.value.filter(inst=>!inst.hidden));
function openInstancePerformance(inst,anchor=null){
 if(!inst||instById(inst.id)!==inst)return;
 performanceScope.value=inst.id;void openSettings('java','performanceOverview',anchor);
}
/* java check */
const javaInfo = ref('');
const javaValid = ref(false);
const javaRequest = generation();
watch([() => routeInstance.value?.id, () => routeInstance.value?.javaPath, () => settings.value.javaPath, showSettingsModal], () => {
  javaRequest();
  javaInfo.value = '';
  javaValid.value = false;
});
async function pickJava(target) {
  const current = javaRequest();
  javaInfo.value = '';
  javaValid.value = false;
  try {
    const path = await invoke('pick_java');
    if (path && current()) target.javaPath = path;
  } catch (e) { if (current()) notify(e, 'error'); }
}
async function testJava(path) {
  const current = javaRequest();
  javaInfo.value = t('checking');
  javaValid.value = false;
  try {
    const version = await invoke('check_java', { path: path?.trim() || '' });
    if (!current()) return;
    javaInfo.value = version;
    javaValid.value = true;
  } catch (e) {
    if (current()) javaInfo.value = t('javaCheckFailed', { error: safeLog(e) });
  }
}
const physicalMb = ref(null);
const recommended = computed(() => recommendedMemory(physicalMb.value));
const excessive = value => physicalMb.value && value > Math.max(512, physicalMb.value - Math.max(2048, physicalMb.value * 0.2));
const ramMax = computed(() => Math.min(65536, Math.max(
  Math.floor((physicalMb.value || 16384) / 1024) * 1024, 8192, memory(settings.value.memoryMb),
  memory(routeInstance.value?.memoryMb)
)));
const ramMarks = computed(() => ramMax.value <= 24576 ? [2048, 4096, 8192] : [8192, 16384, 24576]);
const memLabel = (mb) => `${(mb / 1024).toFixed(1).replace('.0', '')} ${lang.value === 'ru' ? 'ГБ' : 'GB'}`;

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */
const commandOpen = ref(false);
const compactSurface = computed(()=>!showSettingsModal.value&&['home','library','friends','tasks'].includes(route.value.name));
const compactWindowLabel = computed(()=>compactSurface.value ? (lang.value==='ru'?'Открыть рабочую область':'Open workspace') : (lang.value==='ru'?'Компактный командный центр':'Compact Command Center'));
function toggleWindowSize(){
 if(appWin?.label!=='main')return;
 if(!compactSurface.value){go('home');return}
 if(selectedId.value && instById(selectedId.value)){go('instance',{id:selectedId.value,tab:'content'});return}
 openBrowse();
}
const familyKey=name=>['friends','tasks'].includes(name)?'utility':windowFamily(name);
const requestFamily=familyRequests(key=>invoke('set_main_window_mode',{mode:key==='utility'?'command':key,home:key==='command'}),e=>notify(e,'error'));
const activeFamily=computed(()=>showSettingsModal.value?'settings':familyKey(route.value.name));
watch(activeFamily,key=>{if(appWin?.label==='main')requestFamily(key)});
function effectiveMotion(){return document.documentElement.dataset.motion==='full' && document.documentElement.dataset.paused!=='true' && !document.hidden && !reducedMotion.matches}
const homeSurface=ref(null),navMenu=ref(false),accountMenu=ref(false),navTrigger=ref(null);
const navMenuAnchor=shallowRef(null),accountMenuAnchor=shallowRef(null);
const commandHome=computed(()=>route.value.name==='home'&&!showSettingsModal.value);
const visualStage = computed(() => showSettingsModal.value || ['home','library','friends','tasks'].includes(route.value.name));
const workStage = computed(()=>!showSettingsModal.value && ['instance','browse','project'].includes(route.value.name));
const desktopShell = computed(()=>visualStage.value || workStage.value);
let lastMaterialRequest=null;
const setMaterialMode=mode=>{if(!events.signal.aborted)document.documentElement.dataset.material=mode};
const enqueueMaterial=materialQueue((enabled,dark,theme,cornerRadius,rememberGeometry,customCorners)=>tauri?invoke('set_window_material',{enabled,dark,theme,cornerRadius,rememberGeometry,customCorners}):Promise.resolve('opaque'),setMaterialMode);
async function syncMaterial(force=false){
 const p=appearance.value,enabled=desktopShell.value&&p.nativeMaterial;
 if(!homeDataReady.value){setMaterialMode('opaque');return;}
 const radius=settings.value.windowCornerRadius??30,remember=settings.value.rememberWindowGeometry!==false;
 const key=p.theme+':'+String(enabled)+':'+String(p.dark)+':'+String(appearanceMedia.forcedColors)+':'+radius+':'+remember+':'+p.customCorners;
 if(!force&&key===lastMaterialRequest)return;
 if(key!==lastMaterialRequest)setMaterialMode('opaque');
 lastMaterialRequest=key;
 return enqueueMaterial(enabled,p.dark,p.theme,radius,remember,p.customCorners);
}
watch([desktopShell,()=>appearance.value.signature,()=>appearanceMedia.forcedColors,()=>settings.value.windowCornerRadius,()=>settings.value.rememberWindowGeometry,homeDataReady],()=>syncMaterial(),{immediate:true,flush:'post'});
// Windows may announce focus before its HWND foreground relationship has
// settled; and native or DOM events can be absent on WebView2 activation.
// Coalesce both events and the already-existing authoritative activity state.
let glassFocusRefresh=0;
function queueGlassFocusMaterial(){
 if(appearance.value.theme!=='liquid-glass'||events.signal.aborted)return;
 clearTimeout(glassFocusRefresh);glassFocusRefresh=setTimeout(()=>{glassFocusRefresh=0;if(!events.signal.aborted&&appearance.value.theme==='liquid-glass')syncMaterial(true);},48);
}
events.signal.addEventListener('abort',()=>clearTimeout(glassFocusRefresh),{once:true});
window.addEventListener('focus',()=>{if(appearance.value.theme==='liquid-glass')queueGlassFocusMaterial();else syncMaterial(true)},{signal:events.signal});
window.addEventListener('blur',queueGlassFocusMaterial,{signal:events.signal});
function closeMenu(open,anchor,restore=false){
 if(!open.value)return;
 const opener=anchor.value;open.value=false;
 if(restore)nextTick(()=>{
   if(!navMenu.value&&!accountMenu.value&&opener?.isConnected&&!opener.closest('[inert]'))opener.focus({preventScroll:true});
 });
}
function closeNav(restore=false){closeMenu(navMenu,navMenuAnchor,restore);}
function closeAccount(restore=false){closeMenu(accountMenu,accountMenuAnchor,restore);}
function closeChromeMenus(restore=false){closeNav(restore);closeAccount(restore)}
function returnToHome(){
 closeChromeMenus(false);
 commandOpen.value=false;
 go('home');
 nextTick(()=>homeSurface.value?.focusSearch?.(false));
}
function toggleNav(source){
 if(navMenu.value){closeNav(true);return}
 const opener=source?.currentTarget||source||navTrigger.value;
 if(!opener?.isConnected||!opener.getBoundingClientRect)return
 closeAccount(false);homeSurface.value?.closeActions?.();
 navMenuAnchor.value=opener;navMenu.value=true;
}
function toggleAccount(source){
 if(accountMenu.value){closeAccount(true);return}
 const opener=source?.currentTarget||source;
 if(!commandHome.value||!opener?.isConnected||!opener.getBoundingClientRect)return
 closeNav(false);homeSurface.value?.closeActions?.();
 accountMenuAnchor.value=opener;accountMenu.value=true;
}
watch([()=>route.value,showSettingsModal,commandOpen,showCreate,showAccountModal,aboutOpen],()=>closeChromeMenus(false));
const appMenuItems=computed(()=>[
 {key:'about',icon:Info,label:lang.value==='ru'?'О Planet Craft':'About Planet Craft'},
 {key:'update',icon:RefreshCw,label:lang.value==='ru'?'Проверить обновления':'Check for updates',disabled:!tauri||checkingAppUpdate.value},
 {key:'data',icon:FolderOpen,label:lang.value==='ru'?'Открыть папку данных':'Open data folder',disabled:!tauri},
 {key:'support',icon:MessageCircle,label:lang.value==='ru'?'Поддержка в Telegram':'Telegram support',disabled:!tauri},
 {key:'minimize',icon:Minus,label:t('minimizeWindow'),disabled:!appWin,divider:true},
 {key:'quit',icon:X,label:lang.value==='ru'?'Выйти':'Quit',disabled:!appWin},
]);
const accountMenuItems=computed(()=>[
 {key:'profile',icon:User,label:lang.value==='ru'?'Профиль':'Profile'},
 {key:'switch',icon:RefreshCw,label:lang.value==='ru'?'Сменить игровой аккаунт':'Switch game account'},
 {key:'auth',icon:Settings,label:isPcSignedIn.value?(lang.value==='ru'?'Управление авторизацией':'Manage sign-in'):(lang.value==='ru'?'Войти в Planet Craft':'Sign in to Planet Craft')},
]);
const accountMenuHeader=computed(()=>({name:ux('Игра','Game')+' · '+homeAccount.value.name+' · '+homeAccount.value.providerLabel,subtitle:'Planet Craft · '+(isPcSignedIn.value?homeAccount.value.socialLabel||settings.value.pcLogin:ux('Для друзей нужен вход','Sign in for friends'))}));
async function runAppMenu(key){
 const item=appMenuItems.value.find(x=>x.key===key);if(!item||item.disabled||!navMenu.value)return;
 closeNav(!['minimize','quit'].includes(key));
 await nextTick();if(events.signal.aborted)return;
 if(key==='about')aboutOpen.value=true;
 else if(key==='update')void checkAppUpdate(true);
 else if(key==='data')void openFolder('');
 else if(key==='support')void openUrl('https://planet-craft.onrender.com/api/support/link');
 else if(key==='minimize')void minimizeWindow();
 else if(key==='quit')void closeWindow();
}
async function runAccountMenu(key){
 if(!accountMenu.value||!accountMenuItems.value.some(x=>x.key===key))return;
 closeAccount(true);await nextTick();if(events.signal.aborted)return;
 if(key==='profile')void openSettings('profile');
 else if(key==='switch')showAccountModal.value=true;
 else if(key==='auth')void openSettings('profile','pcAccountTitle');
}
const contextPanelOpen = ref(false);
function openPalette() {
  if (document.querySelector('.modal-back:not(.modal-leave-active)') || safety.value || !settings.value.onboarded) return;
  closeChromeMenus(); if(route.value.name==='home'&&!showSettingsModal.value&&homeSurface.value){ homeSurface.value.focusSearch(true); return; } commandOpen.value = true;
}
function toggleContextPanel() {
  if(!['browse','project'].includes(route.value.name)){showFriends();return;}
  contextPanelOpen.value = !contextPanelOpen.value;
}
function showFriends() {go('friends')}
watch(() => settings.value.hideSidebar, hidden => { if (hidden) contextPanelOpen.value = false; });
const savedStars = load('mcl.favoriteInstances', []);
const favorites = ref(Array.isArray(savedStars) ? savedStars.filter(x=>typeof x==='string') : []);
function toggleFavorite(id) {
  if (!instById(id)) return;
  favorites.value = favorites.value.includes(id) ? favorites.value.filter(x=>x!==id) : [...favorites.value,id];
  if (!save('mcl.favoriteInstances',favorites.value)) notify(t('saveFailed',{error:''}), 'error');
}
function commandBuild(i){
  const launch=launches[i.id], running=isRunning(i.id), launchPhase=launch?.stopped?'stopping':launch?.phase||'idle';
  return {id:i.id,name:i.name,icon:i.iconUrl,color:colorFor(i.id),favorite:favorites.value.includes(i.id),running,
    disabled:launchActionBlocked({installing:i.installing,running,stopped:launch?.stopped,launchPhase},launchInputsBlocked()),
    ended:!!lastSessions[i.id],meta:['Minecraft '+i.version,loaderName(i.loader)].filter(Boolean).join(' · '),phase:phaseLabel(i.id),launchPhase,launchOperation:launch?.operation||'',spawned:!!launch?.spawned,lastPlayed:i.lastPlayed,relative:i.lastPlayed?fmtRel(i.lastPlayed):'',created:i.created};
}
const quickBuilds = computed(() => instances.value.filter(i=>!i.hidden).map(commandBuild));
const centerCommands = computed(() => {
 const ru=lang.value==='ru',tr=(a,b)=>ru?a:b;
 return [
  ['library',t('navLibrary')],['catalog',tr('Поиск контента','Search content')],['create',t('createInstanceBtn')],['settings',t('navSettings')],
  ['friends',t('friendsTitle')],['operations',tr('Задачи','Tasks')],['home',tr('Главная','Home')],['import',t('importBtn')],['account',tr('Игровая учётная запись','Game account')],['workspace',tr('Открыть рабочую область','Open workspace')],
  ['about',tr('О Planet Craft','About Planet Craft')],['check-update',tr('Проверить обновления','Check for updates')],['data-folder',tr('Открыть папку данных','Open data folder')],['maximize',t('maximizeWindow')],
  ...pinnedServers.value.map(s=>['server:'+s.id,s.title+' · '+s.address])
 ].map(([id,title])=>({id,title,alias:id==='operations'?'операции задачи operations tasks':id==='catalog'?'каталог моды каталог контента browse catalog':id==='workspace'?'workspace рабочая область':id}));
});
function runCenterCommand(code,anchor=null) {
 if(route.value.name==='home'&&!showSettingsModal.value&&!showCreate.value&&!commandOpen.value&&validAperture(anchor,code)){
  if(code==='library'){go('library',{},anchor);return;}
  if(code==='catalog'){openBrowse(null,null,null,anchor);return;}
  if(code==='settings'){void openSettings('appearance',null,anchor);return;}
  if(code==='create'){void openCreate(anchor);return;}
 }
 if(code?.startsWith('server:')){const server=pinnedServers.value.find(s=>'server:'+s.id===code);if(server)openPinnedServer(server);return;}
 const actions={create:openCreate,library:()=>go('library'),catalog:()=>openBrowse(),settings:()=>openSettings(),friends:showFriends,operations:()=>go('tasks'),
 home:()=>go('home'),import:()=>{showCreate.value=true;openImportStep()},account:()=>{showAccountModal.value=true},workspace:()=>{if(activeInstance.value)go('instance',{id:activeInstance.value.id,tab:'content'});else openBrowse()},
 about:()=>{aboutOpen.value=true},'check-update':()=>checkAppUpdate(true),'data-folder':()=>openFolder(''),maximize:toggleMax};
 actions[code]?.();
}
const searchItems = computed(() => {
  if (!commandOpen.value && route.value.name!=='home') return [];
  const ru=lang.value==='ru', list=[], group=ru?'Сборки':'Instances';
  const builds=new Map(quickBuilds.value.map(b=>[b.id,b]));
  for(const i of instances.value.filter(i=>!i.hidden)) {
    const b=builds.get(i.id);
    if(b) list.push({id:'i:'+i.id,group,title:i.name,detail:b.meta,alias:i.loader,suggested:false,kind:'instance',target:i.id,b});
  }
  for(const c of centerCommands.value) list.push({...c,id:'c:'+c.id,target:c.id,kind:'command',group:ru?'Команды':'Commands',suggested:true});
  for(const [tab,keys] of Object.entries(settingGroups)) for(const key of keys.split(' ')){
    const alias=settingSearchTerms(key,settings.value);
    if(alias!==null)list.push({id:'s:'+key,group:t('navSettings'),title:t(key),alias,kind:'setting',key,tab});
  }
  for(const i of instances.value.filter(i=>!i.hidden)) for(const [slug,file] of Object.entries(i.installedFiles||{})) {
    if(typeof file!=='string') continue;
    list.push({id:'f:'+i.id+':'+slug,group:ru?'Установленный контент':'Installed content',title:slug,detail:i.name+' · '+file,kind:'file',target:i.id,file,type:i.installedTypes?.[slug]||null});
  }
  return list;
});
async function searchRemote(q) {
  const result=await boundedRead(invoke('search_mods',{query:q,facets:JSON.stringify([['project_type:mod','project_type:modpack','project_type:resourcepack','project_type:shader','project_type:datapack']]),index:'relevance',limit:7,offset:0}),'Remote search timeout',12000).catch(e=>{if(e?.message==='Remote search timeout')reportDiagnostic('network',e,{...diagnosticContext(),operation:'search_mods',severity:'warning'});throw e;});
  return (result?.hits||[]).filter(h=>h.slug).map(h=>({id:'p:'+h.slug,group:'Modrinth',kind:'project',title:h.title,detail:h.author||h.slug,target:h.slug}));
}
let searchJump=0;
async function chooseSearch(row) {
  const ticket=++searchJump, origin=route.value, beforeTab=origin.tab;
  commandOpen.value=false;
  await nextTick();
  if(ticket!==searchJump || events.signal.aborted)return;
  if(row.kind==='catalog-query'){
    query.value=row.target;
    page.value=0;
    openBrowse(null,'mod');
    if(origin.name==='browse')refilter();
    return;
  }
  if(row.kind==='command') runCenterCommand(row.target);
  if(row.kind==='instance') { selectedId.value=row.target;go('instance',{id:row.target,tab:'content'}); }
  if(row.kind==='file') {
    const instance=instById(row.target);
    if(!instance)return;
    const input=new AbortController();
    // Discard a delayed lookup if the user starts a new interaction or leaves this view.
    const cancel=()=>input.abort();
    for(const name of ['keydown','pointerdown','input'])window.addEventListener(name,cancel,{capture:true,once:true,signal:input.signal});
    window.addEventListener('blur',cancel,{once:true,signal:input.signal});
    try{
      const answer=await resolveContentFolder(row,CONTENT_KINDS.value,folder=>boundedRead(invoke('list_content',{folder:'instances/'+instance.id+'/'+folder}),'File lookup timed out',8000));
      if(input.signal.aborted || events.signal.aborted || ticket!==searchJump || route.value!==origin || origin.tab!==beforeTab || commandOpen.value || instById(row.target)!==instance)return;
      if(answer.status!=='found'){
        const ru=lang.value==='ru';
        const explanation={ambiguous:ru?'Файл с таким именем есть в нескольких папках сборки.':'This filename appears in several instance folders.',missing:ru?'Файл больше не найден в сборке.':'This file is no longer in the instance.',unavailable:ru?'Не удалось проверить все папки сборки.':'Could not check every instance folder.'};
        notify(explanation[answer.status],'error');return;
      }
      const sameInstance=route.value.name==='instance'&&route.value.id===row.target;
      if(sameInstance&&showSettingsModal.value){
        await closeSettings();
        if(input.signal.aborted||events.signal.aborted||ticket!==searchJump||route.value!==origin||origin.tab!==beforeTab||showSettingsModal.value||instById(row.target)!==instance)return;
      }
      selectedId.value=row.target;contentSearch.value=answer.file;contentKind.value=answer.folder;
      if(sameInstance)setInstTab('content');
      else go('instance',{id:row.target,tab:'content'});
    }finally{input.abort();}
  }
  if(row.kind==='project') openProject(row.target);
  if(row.kind==='setting')await openSettings(row.tab,row.key);
}

/* ------------------------------------------------------------------ */
/* Titlebar crumbs                                                     */
/* ------------------------------------------------------------------ */
const crumbs = computed(() => {
  const r = route.value;
  switch (r.name) {
    case 'home': return [{ label: lang.value==='ru'?'Командный центр':'Command Center', route:'home' }];
    case 'library': return [{ label: t('navLibrary'), route: 'library' }];
    case 'settings': return [{ label: lang.value==='ru'?'Центр управления':'Control Center', route:'settings' }];
    case 'browse': return [{ label: t('navBrowse'), route: 'browse' }];
    case 'project': return [{ label: t('navBrowse'), route: 'browse' }, { label: project.value?.title || t('crumbProjectLoading') }];
    case 'instance': return [{ label: t('navLibrary'), route: 'library' }, { label: routeInstance.value?.name || t('crumbProjectLoading') }];
    default: return [{ label: '' }];
  }
});
const navActive = computed(() => {
  const n = route.value.name;
  if (n === 'project') return 'browse';
  if (n === 'instance') return 'library';
  return n;
});
const sidebarMode = computed(() => {
  const n = route.value.name;
  return n==='browse'?'filters':n==='project'?'project':null;
});
// The native HWND starts hidden deliberately until a real frame is ready.
// A usable Home must not wait for decorative GPU shader compilation or a CPU
// artwork raster in the Vue post-flush. This is separate from hidden state,
// effective game mode, keyboard readiness, and the theme/material gate.
const startupArtPending=ref(!!appWin?.isMinimized&&appWin.label==='main');
const hidden = ref(document.hidden), windowInactive = ref(startupArtPending.value);
// A local override belongs to the actual running instance(s), not whichever
// card/settings page happens to be selected. Hidden safety is unconditional.
const gameModeActive = computed(() => runningIds.value.some(id => effectivePerformance(settings.value,instById(id)).policy.game_mode !== false));
const effectsPaused = computed(() => hidden.value || gameModeActive.value);
const glassEnabled=computed(()=>appearance.value.opticalGlass&&!effectsPaused.value);
watch([hidden, windowInactive, startupArtPending, gameModeActive, effectsPaused, glassEnabled], () => {
  const data=document.documentElement.dataset;
  const flags={paused:String(hidden.value),pcInactive:String(!hidden.value&&windowInactive.value),pcStartupArtPending:String(startupArtPending.value),pcGameActive:String(gameModeActive.value),effectsPaused:String(effectsPaused.value),glass:glassEnabled.value?'full':'low'};
  for(const [key,value] of Object.entries(flags))if(data[key]!==value)data[key]=value;
}, { immediate: true });
// Discord uses confirmed mc-state events, independent of friends visibility.
const rpcReady = ref(false);
const rpcStatus = ref('off');
const rpcMode = ref('live');
const rpcSince = Math.floor(performance.timeOrigin / 1000);
const rpcNow = ref(Math.floor(Date.now() / 1000));
const packInstalls = ref(0);
async function installWithPresence(fn) {
  packInstalls.value++;
  try { return await withBusy(fn); }
  finally { packInstalls.value--; }
}
const rpcContext = computed(() => ({
  games: runningIds.value.filter(id => launches[id]?.spawned).map(id => ({
    ...launches[id].rpcGame, start: launches[id].rpcStarted,
  })),
  since: rpcSince, preparing: activeIds.value.some(id => !launches[id].stopped && !launches[id].spawned),
  page: route.value.name, installing: packInstalls.value > 0, creating: showCreate.value,
}));
const rpcLive = computed(() => rpcActivity(settings.value, rpcContext.value, t));
const rpcPreview = computed(() => {
  if (rpcMode.value === 'live') return rpcLive.value;
  const sample = { version: '1.21.1', loader: 'fabric', name: 'Sky Islands', start: rpcSince };
  return rpcActivity(settings.value, {
    games: rpcMode.value === 'game' ? [sample] : [], since: rpcSince, page: 'library',
  }, t);
});
const rpcClock = computed(() => {
  const sec = Math.max(0, rpcNow.value - (rpcPreview.value?.start || rpcNow.value));
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(n => String(n).padStart(2, '0')).join(':');
});
watch(() => showSettingsModal.value && settingsTab.value === 'profile' && !!rpcPreview.value?.start,
  (visible, _, cleanup) => {
    if (!visible) return;
    const tick = () => { rpcNow.value = Math.floor(Date.now() / 1000); };
    tick();
    const timer = setInterval(tick, 1000);
    cleanup(() => clearInterval(timer));
  });
const rpcId = computed(() => String(settings.value.discordClientId || '').trim());
const rpcValid = computed(() => /^[1-9]\d{16,19}$/.test(rpcId.value) && BigInt(rpcId.value) <= 18446744073709551615n);
const rpcIndicator = computed(() => !settings.value.discordRpc ? 'off' : !rpcValid.value ? 'missing'
  : !rpcLive.value ? 'hidden' : rpcStatus.value);
let rpcTimer, rpcGeneration = 0;
function clearRpc() {
  clearTimeout(rpcTimer);
  rpcGeneration++;
  rpcStatus.value = 'off';
  if (tauri) return invoke('clear_discord_presence').catch(() => {});
}
watch(() => rpcReady.value && rpcLive.value && rpcValid.value
  ? JSON.stringify({ ...rpcLive.value, clientId: rpcId.value }) : '',
  (json, previous) => {
    if (!json) { clearRpc(); return; }
    const presence = JSON.parse(json);
    if (previous && JSON.parse(previous).clientId !== presence.clientId) clearRpc();
    clearTimeout(rpcTimer);
    const generation = ++rpcGeneration;
    if (!previous || rpcStatus.value === 'off') rpcStatus.value = 'connecting';
    rpcTimer = setTimeout(() => {
      if (!tauri || generation !== rpcGeneration || events.signal.aborted) return;
      invoke('set_discord_presence', { presence }).catch(() => {
        if (generation === rpcGeneration) rpcStatus.value = 'rejected';
      });
    }, 250);
  }, { flush: 'post' });
function resetRpc() {
  Object.assign(settings.value, rpcDefaults);
  rpcMode.value = 'live';
}

const launcherShell=ref(null);
let releasePointerMotion;
const shellLaunching = ref(false);
const shellExpanding = ref(false);
let expandTimer,splashTimer;
function animateRestore() {
  if(!effectiveMotion()||shellLaunching.value||shellExpanding.value)return;
  shellExpanding.value=true;
  expandTimer=setTimeout(()=>{shellExpanding.value=false},200);
}
const windowMaximized=ref(false),windowActionPending=ref(false);
let refreshMaximized=()=>{};
const maximizeLabel=computed(()=>windowMaximized.value?(lang.value==='ru'?'Восстановить окно':'Restore window'):(lang.value==='ru'?'Развернуть окно':'Maximize window'));
// Tauri's native drag-region handler owns caption double-click and drag.
// A second Vue dblclick handler would race its internal_toggle_maximize.
async function toggleMax() {
  if(!appWin?.toggleMaximize||windowActionPending.value)return;
  windowActionPending.value=true;
  try {
    await appWin.toggleMaximize();
    if(!events.signal.aborted){refreshMaximized();animateRestore();}
  }catch(error){notify(error,'error');}
  finally{windowActionPending.value=false}
}
async function minimizeWindow(){
  if(!appWin?.minimize)return;
  try{await appWin.minimize()}catch(error){notify(error,'error')}
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */
const preventClose = computed(() => recoveryBusy.value || liveWriteLocks.size>0 || bootPending.value || savingVersion.value || isBusy.value || activeTasks.value.length > 0 || shareBusy.value || !!backingUpWorld.value || clearingCache.value || !!deletingVersionId.value || !!deletingOrphanId.value);
let closing = false, detachClose, closeListenerReady;
function installCloseGuard() {
  if (!appWin?.onCloseRequested || events.signal.aborted) return;
  closeListenerReady=appWin.onCloseRequested(e=>{e.preventDefault();void closeWindow()})
    .then(off=>{if(events.signal.aborted)return off();detachClose=off})
    .catch(e=>notify(e,'error'));
}
async function closeWindow() {
  if (closing) return;
  if (preventClose.value||installingAppUpdate.value) {
    notify(t('busyHint'));
    return minimizeWindow();
  }
  closing = true;
  try {
    // The same main writer must finish accepted asynchronous image edits before close.
    await settleAvatarWork();
    if (!hydrationError.value && !await persistToDisk(true) && !await confirmAction(t('unsavedExit'), t('closeLauncher'))) {closing=false;return}
    await clearRpc();
    // Tauri's high-level onCloseRequested() calls destroy() if its JS callback
    // permits close. Remove the guard only after authorized save, then use native close.
    await closeListenerReady;
    if(detachClose){const off=detachClose;detachClose=null;await off()}
    await appWin?.close();
  } catch (e) {closing=false;if(!detachClose)installCloseGuard();notify(e,'error')}
}
onBeforeUnmount(() => {
  releasePointerMotion?.();cancelQuickAperture(launcherShell.value);clearSettingsMorph();sharedPending=null;pendingApertureBack?.source?.stop();pendingApertureBack=null;quickRouteLinks.clear();++createOpenTicket;
  if(detachClose){const off=detachClose;detachClose=null;void off()}
  clearRpc();
  clearTimeout(iconTimer);
  clearTimeout(expandTimer);
  clearTimeout(splashTimer);
  clearTimeout(previewTimer);
  clearTimeout(logTimer);
  logBuffer.clear();
  events.abort();
  subscriptions.forEach(off => off());
  clearTimeout(saveDiskTimer);
  clearTimeout(updateCheckTimer);
  clearTimeout(authDeadline);
  clearFriendsHandshake();
  clearTimeout(fTimer);
  clearTimeout(fDebounce);
  toastTimers.forEach(timer => clearTimeout(timer));
  for (const timer of [createSearchTimer, searchTimer, ...liveTimers.values(), ...legacySyncTimers.values()]) clearTimeout(timer);
  invalidateLiveConnection();
  if (fws) { fws.onclose = null; fws.close(); fws = null; }
});
onMounted(async () => {
  releasePointerMotion=bindPointerMotion(launcherShell.value);
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal });
  on(window, 'planetcraft-error', (e) => {
    if (typeof e?.detail==='string') notify(e.detail, 'error', 'diagnostic-'+e.detail,true);
  });
  on(window, 'blur', () => { dragDepth = 0; isDraggingFiles.value = false; });
  // One deduplicated native event covers minimize, maximize, hide/show and
  // activation. A slow reconciliation read repairs a missed native event;
  // the old host fallback retains bounded visibility checks without a second
  // polling loop. The initial hidden startup HWND is still allowed to paint.
  let nativeCollapsed=false,nativeActivity=null,combinedReader=true;
  const triggerRepaint=()=>{
    const nativeHidden=nativeActivity?.presented&&(!nativeActivity.visible||nativeActivity.minimized);
    const nowHidden=!!(document.hidden||nativeCollapsed||nativeHidden);
    // The presentation event can precede hydration (splash deadline), and
    // hydration can precede presentation. Require both the functional DOM
    // (inert/removed splash) and a visible presented HWND to release art.
    const splash=document.getElementById('splash');
    if(startupArtPending.value&&startupArtMayPaint(nativeActivity,homeDataReady.value,!!splash&&!splash.inert))startupArtPending.value=false;
    windowInactive.value=startupArtPending.value||!!(nativeActivity?.presented&&nativeActivity.visible&&!nativeActivity.minimized&&!nativeActivity.focused);
    if(hidden.value===nowHidden)return;
    const restored=hidden.value&&!nowHidden;
    hidden.value=nowHidden;
    if(restored)nextTick(()=>{if(!hidden.value&&!events.signal.aborted)animateRestore()});
  };
  const activityWatch=appWin?.isMinimized?watchNativeActivity({query:async()=>{
    if(combinedReader){
      try{const state=await tauri.core.invoke('get_main_window_activity');if(validNativeActivity(state))return state}catch{}
      combinedReader=false;
    }
    // Compatibility with a running older native host. When the real event
    // later arrives, restore the combined reader automatically.
    const [minimized,maximized,visible,focused]=await Promise.all([
      appWin.isMinimized(),appWin.isMaximized?.()??false,appWin.isVisible?.()??true,appWin.isFocused?.()??true
    ]);
    return {visible:visible!==false,minimized:!!minimized,maximized:!!maximized,focused:focused!==false,presented:true,eventDriven:false};
  },onState:value=>{
    const prior=nativeActivity;nativeActivity=value;windowMaximized.value=value.maximized;
    if(!prior||prior.focused!==value.focused||prior.presented!==value.presented||prior.visible!==value.visible||prior.minimized!==value.minimized)queueGlassFocusMaterial();
    if(!value.minimized&&value.visible)nativeCollapsed=false;
    triggerRepaint();
  },onError:e=>reportDiagnostic('ipc',e,{...diagnosticContext(),operation:'native-visibility',severity:'warning'})}):null;
  refreshMaximized=()=>activityWatch?.refresh();
  events.signal.addEventListener('abort',()=>activityWatch?.dispose(),{once:true});
  listen('pc-window-activity',({payload})=>{
    if(validNativeActivity(payload)){combinedReader=true;activityWatch?.accept(payload);}
  });
  const refreshVisibility=()=>{triggerRepaint();if(!activityWatch?.eventDriven())activityWatch?.refresh();};
  listen('tauri://resize',({payload})=>{
    if(!payload)return;
    if(!activityWatch?.eventDriven())nativeCollapsed=payload.width===0&&payload.height===0;
    refreshVisibility();
  });
  listen('pc-startup-presented',()=>{syncMaterial(true);activityWatch?.refresh();});
  const refreshNativeFocus=()=>{refreshVisibility();queueGlassFocusMaterial();};
  listen('tauri://focus',refreshNativeFocus);
  listen('tauri://blur',refreshNativeFocus);
  on(document,'visibilitychange',refreshVisibility);
  on(window,'focus',refreshVisibility);
  on(window,'blur',refreshVisibility);
  on(window, 'resize', fitWindow);
  const hydration = hydrateFromDisk();
  on(window, 'beforeunload', () => { clearRpc(); persistToDisk(true); });
  on(window, 'mouseup', (e) => {
    if (e.button === 3) { e.preventDefault(); back(); }
    else if (e.button === 4) { e.preventDefault(); forward(); }
  });
  on(window, 'mousedown', (e) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
    if (openDropdown.value && !e.target?.closest?.('.cselect')) openDropdown.value = null;
  });
  document.addEventListener('pointerdown',outsideVersionPickers,{capture:true,signal:events.signal});
  document.addEventListener('focusin',outsideVersionPickers,{signal:events.signal});
  on(window, 'keydown', async (e) => {
    if(ignoreCommandKey(e))return;
    const editing=e.target?.closest?.('textarea,[contenteditable=true],input:not([type=button]):not([type=checkbox])');
    const shortcutsAllowed=!editing||!!e.target?.closest?.('.cmd-head,.cc-search,.ux-query,.lib-head,.ws-search');
    if(route.value.name==='browse'&&!showSettingsModal.value&&shortcutsAllowed&&matchesHotkey(e,settings.value.hotkeys,'catalog')&&!document.querySelector('.modal-back')){e.preventDefault();toggleCatalogSearch(true);return;}
    if(showSettingsModal.value&&shortcutsAllowed&&matchesHotkey(e,settings.value.hotkeys,'catalog')&&!document.querySelector('.modal-back')){e.preventDefault();document.querySelector('.cc-search input')?.focus();return;}
    if (shortcutsAllowed&&matchesHotkey(e,settings.value.hotkeys,'palette')) { e.preventDefault(); if (!e.repeat) { if(commandOpen.value) commandOpen.value=false; else openPalette(); } return; }
    if(e.key==='Escape'&&(navMenu.value||accountMenu.value)){e.preventDefault();closeChromeMenus(true);return;}
    if(e.key==='Escape'&&aboutOpen.value){aboutOpen.value=false;return;}
    if (e.key==='Escape' && commandOpen.value) {commandOpen.value=false; return;}
    if(e.key==='Escape'&&!showSettingsModal.value&&route.value.name==='browse'&&!document.querySelector('.modal-back')){
      if(catalogMenuOpen.value||catalogSearchOpen.value){e.preventDefault();closeCatalogHeader(true);return;}
      if(!contextPanelOpen.value&&catalogResults.value?.backToResults()){e.preventDefault();return;}
    }
    if (e.key==='Escape' && !showSettingsModal.value && contextPanelOpen.value && !document.querySelector('.modal-back')) {contextPanelOpen.value=false;return;}
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      if (e.repeat || (e.key !== 'F5' && !import.meta.env.DEV)) return;
      if (preventClose.value || downloadingAppUpdate.value || installingAppUpdate.value) {
        notify(t('busyHint'));
        return;
      }
      await settleAvatarWork();
      const saved = hydrationError.value || await persistToDisk(true);
      if (saved && !preventClose.value && !downloadingAppUpdate.value && !installingAppUpdate.value) window.location.reload();
      return;
    }
    if (e.key === 'Escape' && safety.value) { decide(false); return; }
    if (e.key !== 'Escape' || modOperation.value || liveApplyCount.value) return;
    if (liveHistory.value) { liveHistory.value = null; return; }
    if (discardLiveChanges.value) { discardLiveChanges.value = null; return; }
    if (rollbackTarget.value) { rollbackTarget.value = null; return; }
    if (lightboxShot.value) { lightboxShot.value = null; return; }
    if (openDropdown.value) {openDropdown.value=null;return;}
    if(closeVisibleVersionPicker()){e.preventDefault();return;}
    if (modpackInstallModal.value) { modpackInstallModal.value = null; return; }
    if (updatePreviewModal.value) { updatePreviewModal.value = null; return; }
    if (preLaunchDepsModal.value) { preLaunchDepsModal.value = null; return; }
    if (friendProfileName.value) { friendProfileName.value = null; return; }
    if (activeServerModal.value) { activeServerModal.value = null; return; }
    if (appChangelogModal.value) { appChangelogModal.value = null; return; }
    if (changelogModal.value) { changelogModal.value = null; return; }
    if (confirmUninstall.value) { confirmUninstall.value = null; return; }
    if (confirmDelete.value) { confirmDelete.value = null; return; }
    if (iconEditor.value) { iconEditor.value = null; return; }
    if (installModal.value) { installModal.value = null; return; }
    if (showCreate.value) { showCreate.value = false; return; }
    if (showAccountModal.value) { showAccountModal.value = false; return; }
    if (showSettingsModal.value) { void closeSettings(); return; }
    if(!editing&&histIdx.value>0&&['instance','project','browse'].includes(route.value.name)&&!document.querySelector('.modal-back')){e.preventDefault();back();}
  });
  tauri?.app?.getVersion?.().then((v) => { if (v) { appVersion.value = v; if (diskReady) checkPostUpdateChangelog(v); } }).catch(() => {});
  // Catalog and loader metadata load on demand, not on the launch screen.
  listen('launcher-update',({payload})=>{
    if(!downloadingAppUpdate.value&&!installingAppUpdate.value)acceptAppUpdateStatus(payload);
  });
  listen('launcher-update-progress',({payload})=>onAppUpdateProgress(payload));
  listen('discord-status', ({ payload }) => { if (['off','connecting','connected','rejected','waiting'].includes(payload)) rpcStatus.value = payload; });
  listen('mc-log', (e) => {
    const p = e.payload;
    if (p?.id && p.operation && launches[p.id]?.operation === p.operation) {
      observeLine(launches[p.id],String(p.line||''));
      appendInstanceLog(p.id, p.line || '');
    }
  });
  listen('mc-status', (e) => { customStatus.value = e.payload || ''; });
  listen('mc-progress', (e) => {
    const p = e.payload;
    if (p.operation && launches[p.id]?.operation !== p.operation) return;
    if (p.task_id && !activeTasks.value.some(task => task.id === p.task_id)) return;
    if (p.stage !== 'done' || (p.operation && progress.value.operation === p.operation)
        || (p.task_id && progress.value.task_id === p.task_id)) progress.value = p;
    const active = p.task_id && activeTasks.value.find(x => x.id === p.task_id);
    if (active) {
      active.transfer = p.stage === 'modpack';
      if (p.stage === 'publishing') {
        active.subtitle = t('packPublish');
        active.speedBps = 0;
      }
      if (e.payload.total > 0) {
        active.done = e.payload.done;
        active.total = e.payload.total;
      }
      if (e.payload.bytes_total > 0) {
        active.bytesDone = e.payload.bytes_done || 0;
        active.bytesTotal = e.payload.bytes_total;
        updateTaskSpeed(active, active.bytesDone);
      }
    }
  });
  listen('mc-mod-progress', (e) => {
    const { key, filename, done, total } = e.payload || {};
    if (!key) return;
    modProgress.value = { ...modProgress.value, [key]: { done: done || 0, total: total || 0, filename: filename || '' } };
    const tk = activeTasks.value.find(x => x.key === key);
    if (tk) {
      tk.bytesDone = done || 0;
      tk.bytesTotal = total || 0;
      if (total > 0) {
        tk.done = done || 0;
        tk.total = total;
      }
      updateTaskSpeed(tk, tk.bytesDone);
    }
  });
  listen('pc-control-navigate',({payload})=>{if(payload&&isTab(payload.tab))void openSettings(payload.tab,payload.settingKey)});
  listen('mc-state', ({ payload: { id, operation, phase } }) => {
    const launch = launches[id];
    if (!launch || launch.operation !== operation) return;
    if (phase === 'running' && !launch.spawned) {
      // A child really spawned even when Stop won the renderer-side race.
      launch.rpcStarted = Math.floor(Date.now()/1000);
      launch.spawned = true;
      const inst = instById(id);
      if (inst) inst.lastPlayed = Date.now();
      if (!runningIds.value.includes(id)) runningIds.value.push(id);
      if (!launch.stopped && settings.value.minimizeOnLaunch && appWin) appWin.minimize().catch(e=>reportDiagnostic('event',e,{operation:'mc-state',severity:'warning',...diagnosticContext()}));
    }
    if (launch.stopped && ['preparing', 'starting', 'running'].includes(phase)) {
      launch.beforeStopPhase=phase;
      requestStop(id, launch);
      return;
    }
    launch.phase = phase;
  });
  installCloseGuard();
  if (tauri) invoke('physical_memory_mb').then(total => { physicalMb.value = total; }).catch(() => {});
  await hydration;
  // A WebView refresh does not recreate its HWND. Ask the existing owner to
  // reconcile the starting Command family (idempotent on a normal launch).
  if(appWin?.label==='main')try{await invoke('set_main_window_mode',{mode:'command',home:true});}catch(e){reportDiagnostic('navigation',e,{operation:'set_main_window_mode',route:'home'});}
  // Use only hydrated settings; a first-run/recovery screen remains authoritative.
  if(diskReady&&!hydrationError.value&&settings.value.onboarded&&route.value.name==='home'){
    const first=settings.value.startScreen;
    if(first==='browse')openBrowse();
    else if(['library','friends','tasks'].includes(first))go(first);
    if(appWin?.label==='main'&&first!=='home')await requestFamily(activeFamily.value);
  }
  homeDataReady.value=diskReady;
  if(tauri&&diskReady){
    void refreshRemoteFeatures();
    // Consent is read only after hydration. The native process verifies the
    // persisted opt-in again and claims one attempt; no click or remount counts.
    if(settings.value.telemetryLauncherStarts===true)void invoke('report_launcher_start').catch(()=>{});
  }
  rpcReady.value = diskReady;
  await nextTick();
  const sp = document.getElementById('splash');
  if (sp) {
    // Loading is complete. Never leave an invisible input-blocking splash mounted
    // just to finish a motion sequence; make it inert immediately.
    const full=effectiveMotion();
    shellLaunching.value=full;sp.inert=true;sp.classList.add('hide');
    if(full)splashTimer=setTimeout(()=>{sp.remove();shellLaunching.value=false},180);
    else sp.remove();
  }
  window.pcStartupReady?.();
  triggerRepaint(); // release decorative art only if the real HWND is already presented
});

const controlContext=reactive({
  remoteFeatures,refreshRemoteFeatures,performanceScope,performanceInstances,performanceSelectedId:selectedId,performanceActiveIds:activeIds,
  performanceInvoke:invoke,performancePersist:()=>persistToDisk(true),performanceConfirm:confirmAction,performanceNotify:notify,
  performanceOpenStorage:()=>{settingsTab.value='resources';settingsQuery.value=''},bandwidthApplied,bandwidthError,applyDownloadBandwidth,
  homeBuilds:quickBuilds,homeCommands:centerCommands,homeLogo:tintedLogoUrl,homeActivity:activitySummary,homeUpdate,ACCENT_PRESETS,activeUsername,homeAccount,appVersion,appearanceInput,appliedScale,applyAppearance,resetCustomAvatar,bootPending,changeAppDir,checkAppUpdate,checkingAppUpdate,cleaningKey,cleanupOptions,clearingCache,commitAccent,copyText,defaults,deleteDownloadedVersion,deleteOrphanedFolders,deletingOrphanId,deletingVersionId,doCleanTargets,downloadLimit,elySkinUrl,excessive,fmtSize,friendsSend,glassMatte,hiddenInstances,isBusy,isPcSignedIn,javaInfo,javaValid,lang,loadStorageStats,logoutPcAccount,memLabel,memory,motions,offlineAvatarUrl,openAppChangelog,openFolder,openUrl,orphanedBytes,orphanedFolders,pcAuthForm,pendingDirectory,physicalMb,pickJava,previewAccent,ramMarks,ramMax,recommended,refreshProfileAvatar,resetRpc,rpcClock,rpcDefaults,rpcIndicator,rpcMode,rpcPreview,safeCleanupBytes,scales,setAccent,settings,settingsTab,showAccountModal,storageError,storageStats,submitPcAuth,t,tauri,testJava,toggleLaunchOnBoot,visualPreferences,onCustomAvatarSelected,
  syncLaunchOnBoot,effectsPaused,transparencyAllowed,internalGlass,resolvedTheme,avatarBusy,ownerModalOpen:computed(()=>!!(showAccountModal.value||appChangelogModal.value||safety.value)),
  unhideInstance(id){const instance=hiddenInstances.value.find(row=>row.id===id);if(instance)instance.hidden=false}
});

</script>

<template>
  <div ref="launcherShell" class="shell pc-shell" :data-winter="settings.theme==='seasonal'?(settings.winterEffect||'snow'):undefined" :class="{ 'shell-launching': shellLaunching, 'shell-expanding': shellExpanding, 'pc-settings-open': showSettingsModal, 'in-control': showSettingsModal, 'in-command': !showSettingsModal && route.name==='home', 'in-library': !showSettingsModal && route.name==='library', 'in-stage': desktopShell, 'in-work': workStage, 'in-utility': !showSettingsModal && ['tasks','friends'].includes(route.name), 'in-compact-surface': compactSurface, 'nav-menu-open': navMenu||accountMenu }"
>

    <SavedWallpaper v-if="savedWallpaperSrc && resolvedTheme!=='oled' && !(resolvedTheme==='liquid-glass'&&settings.liquidGlassEnabled!==false&&transparencyAllowed)" :src="savedWallpaperSrc" :blur="settings.customBgBlur" :dim="settings.customBgDim"
      :motion="effectiveMotionMode" :paused="effectsPaused || showSettingsModal" />
    <GlassLens v-if="appearance.opticalGlass" shared :refraction="settings.glassRefraction" />
    <div v-if="settings.theme==='seasonal' && settings.winterEffect!=='off'" class="pc-frost" aria-hidden="true"><i/></div>
    <HolidayLights v-if="settings.theme==='seasonal'" :color="settings.garlandColor"
      :animated="!effectsPaused && !windowInactive && !hidden && effectiveMotionMode==='full'"/>

    <!-- ============ Title bar ============ -->
    <header v-if="!commandHome" class="titlebar" data-tauri-drag-region="deep">
      <div class="tb-left" data-tauri-drag-region="deep">
        <button v-if="desktopShell" ref="navTrigger" type="button" class="pc-nav-trigger pc-home-link" :aria-label="ux('На главный экран','Go to Home')" :data-tip="ux('На главный экран','Go to Home')" @click="returnToHome"><img :src="tintedLogoUrl || '/logo.png'" alt=""/></button>
        <div v-if="!desktopShell" class="tb-logo" data-tauri-drag-region>
          <img :src="tintedLogoUrl || '/logo.png'" alt="" class="tb-logo-img" data-tauri-drag-region /><span data-tauri-drag-region>Planet Craft</span>
        </div>
        <button v-if="!showSettingsModal && !visualStage" class="tb-arrow" :aria-label="lang==='ru'?'Назад':'Back'" :disabled="!showSettingsModal && histIdx === 0" @click="back"><ChevronLeft :size="16" /></button>
        <button v-if="!showSettingsModal && !visualStage" class="tb-arrow" :disabled="histIdx >= hist.length - 1" @click="forward"><ChevronRight :size="16" /></button>
        <div v-if="!visualStage" class="crumbs" data-tauri-drag-region="deep">
          <template v-for="(c, i) in crumbs" :key="i">
            <ChevronRight v-if="i > 0" :size="14" class="secondary" data-tauri-drag-region />
            <button v-if="c.route && i < crumbs.length - 1" class="crumb-link truncate" @click="go(c.route)">{{ c.label }}</button>
            <span v-else :class="{ contrast: i === crumbs.length - 1 }" class="truncate" data-tauri-drag-region>{{ c.label }}</span>
          </template>
        </div>
      </div>
      <div class="tb-right" data-tauri-drag-region="false" style="position:relative">

        <button v-if="!showSettingsModal&&route.name!=='home'&&appUpdate" class="tb-update-btn" :title="homeUpdate.title" @click="openUpdateMenu">
          <RefreshCw :size="15" aria-hidden="true"/>
          <span>{{ appUpdateCaption }}</span>
        </button>
        <button v-if="workStage" class="tb-arrow" data-open-tasks :title="t('tasksTitle')" :aria-label="t('tasksTitle')+': '+activitySummary.count" @click="go('tasks')">
          <Download :size="15" aria-hidden="true"/><span v-if="activitySummary.count">{{activitySummary.count}}</span>
        </button>
        <!-- Separate Running Instance pill -->
        <button v-if="!showSettingsModal&&(!desktopShell || activeIds.length)" class="status-pill" :class="{ running: activeIds.length > 0 }" :title="statusText"
                @click="activeIds.length ? go('instance', { id: activeIds.at(-1), tab: 'logs' }) : go('library')">
          <span class="dot" :class="{ on: activeIds.length > 0 }"></span>
          <span class="truncate">{{ statusText }}</span>
        </button>

        <button v-if="!showSettingsModal && !visualStage" class="tb-arrow" :aria-label="lang==='ru'?'Поиск и команды':'Search & commands'" :title="hotkeyLabels(chordFor(settings.hotkeys,'palette')).join(' + ')" @click="openPalette"><Search :size="16" /></button>
        <button v-if="!showSettingsModal&&(route.name==='project'||route.name==='browse')" class="tb-arrow" :aria-expanded="contextPanelOpen" :title="sidebarMode==='filters'?t('filters'):sidebarMode==='project'?t('tabContent'):t('friendsTitle')" @click="toggleContextPanel"><PanelRight :size="16" /></button>
        <div v-if="!compactSurface" class="win-controls">
          <button class="win-btn" :aria-label="t('minimizeWindow')" :title="t('minimizeWindow')" :disabled="!appWin" @click="minimizeWindow"><Minus :size="16" :stroke-width="1.7" /></button>
          <button class="win-btn" :aria-label="maximizeLabel" :title="maximizeLabel" :disabled="!appWin||windowActionPending" @click="toggleMax"><Copy v-if="windowMaximized" :size="13" :stroke-width="1.65"/><Square v-else :size="13" :stroke-width="1.65" /></button>
          <button class="win-btn close" :aria-label="t('closeLauncher')" :title="t('closeLauncher')" @click="closeWindow()"><X :size="16" :stroke-width="1.7" /></button>
        </div>
      </div>
    </header>

    <!-- One application menu, anchored to the real brand in the current
         presentation. The Home footer now belongs to the active account. -->
    <AppChromeMenu id="pc-main-nav" :open="navMenu" :anchor="navMenuAnchor" :items="appMenuItems"
      :label="lang==='ru'?'Меню Planet Craft':'Planet Craft menu'" @dismiss="closeNav" @run="runAppMenu"/>
    <AppChromeMenu id="pc-account-menu" :open="accountMenu" :anchor="accountMenuAnchor" :items="accountMenuItems" :header="accountMenuHeader"
      :label="lang==='ru'?'Меню аккаунта':'Account menu'" @dismiss="closeAccount" @run="runAccountMenu"/>

    <!-- ============ Content ============ -->
    <div v-show="!showSettingsModal || settingsHomeVisible" :inert="showSettingsModal" class="contents" :data-pc-immersive-frame="['instance','project'].includes(route.name)?'':null" :class="{ 'hide-sb': !contextPanelOpen, 'pc-docked': workStage && contextPanelOpen && sidebarMode!=='general' }">
      <main ref="viewportRef" class="viewport pc-view-switch" :data-pc-immersive-scroll="['instance','project'].includes(route.name)?'':null" :style="{'--pc-page-direction':viewDirection}" :class="{ 'viewport-home': route.name === 'home' }">
        <Transition :css="false" @enter="enterPage" @leave="leavePage">
          <!-- ---------- HOME ---------- -->
          <CommandSurface v-if="route.name==='home'" :account="homeAccount" :activity="activitySummary" :logo-menu-open="navMenu" :account-menu-open="accountMenu" @logo-menu="toggleNav" @account-menu="toggleAccount" :update="homeUpdate" :update-menu-open="aboutOpen" @update-menu="openUpdateMenu" :home-settings="settings" :resize-label="appWin?compactWindowLabel:''" @resize-window="toggleWindowSize" :window-controls="appWin?.label==='main'" :window-maximized="windowMaximized" :window-action-pending="windowActionPending" @minimize-window="minimizeWindow" @toggle-maximize="toggleMax" @close-window="closeWindow" ref="homeSurface" key="home" :fit-ready="homeDataReady&&settings.onboarded&&!showSettingsModal&&!settingsGeometryPending" :ru="lang==='ru'" :items="searchItems" :lookup="searchRemote" :logo="tintedLogoUrl" @choose="chooseSearch" :builds="quickBuilds" :commands="centerCommands" :recent="tasks.slice(0,4)"
            @command="runCenterCommand" @play="id=>play(instById(id))" @stop="id=>stop(instById(id))"
            @logs="id=>openSession(id)" @inspect="id=>{selectedId=id;go('instance',{id,tab:'content'})}" @folder="id=>openFolder('instances/'+id)" @favorite="toggleFavorite"><template #tasks><TaskIndicator :summary="activitySummary" :lang="lang" @open="go('tasks')"/></template></CommandSurface>

          <!-- ---------- FRIENDS ---------- -->
          <FriendsSurface v-else-if="route.name==='friends'" key="friends" :state="friendsState" :sent-request="sentRequest" :status="friendsStatus" :server-online="friendsOnlineCount" :requests-enabled="remoteFeatureEnabled('friendRequests')" :shares-enabled="remoteFeatureEnabled('legacyShares')" @refresh-features="refreshRemoteFeatures(true)"
            :lang="lang" :t="t" v-model:draft="friendInput" :username="activeUsername" :handle="friendHandle" :share-busy="shareBusy" :profile-open="!!activeFriendProfile"
            :display-name="friendDisplayName" :avatar="friendAvatar" :ely-skin="friendElySkin" :relative="fmtRel" :loader-name="loaderName"
            @back="histIdx>0?back():go('home')" @account="showAccountModal=true" @settings="openSettings('profile')"
            @profile="name=>friendProfileName=name" @copy="name=>copyText(name)" @add="addFriend"
            @request="(type,from)=>{if((type==='accept'||type==='decline') && friendsState.requests.includes(from)) sendSocialAction({t:type,from})}"
            @import="i=>{if(friendsStatus==='online' && !shareBusy && friendsState.inbox.some(x=>x.id===i.id))importFromInbox(i)}"
            @dismiss-share="id=>sendSocialAction({t:'inbox_clear',id})"/>

          <!-- ---------- LIBRARY ---------- -->
          <section v-else-if="route.name === 'library'" key="library" class="page library-stage">
            <WorkspaceLibrary @inspect-local="inspectSharedLocal" :local-summary="localSummary" :defaults="{memoryMb:settings.memoryMb,javaPath:settings.javaPath}" :sync-view="inst=>sharedPackEnabled(inst)?({remote:liveViews[inst.livePack?.id]?.revision,error:liveSyncErrors[inst.id]?.details}):({local:true})" :items="libraryList" :total="instances.filter(i => !i.hidden).length" :selected-id="selectedId"
              v-model:query="libSearch" v-model:loader="libLoader" v-model:version-filter="libVersion" :available-versions="libraryVersionOptions" :title-for-slug="titleForSlug" @preview-content="resolveContentMetadata" :lang="lang" :compact="settings.compactLibrary" v-model:mode="settings.libraryViewMode" v-model:card-size="settings.libraryCardSize" v-model:pane-width="settings.libraryPaneWidth" v-model:pane-visible="settings.libraryPaneVisible" v-model:pane-pinned="settings.libraryPanePinned"
                :launch-locked="bootPending||!diskReady||savingVersion||!!backingUpWorld||!!modOperation||liveApplyCount>0"
              :show-playtime="settings.showPlaytime" :running="isRunning" :stopping="id => !!launches[id]?.stopped" :launch-operation="id=>launches[id]?.operation||''"
              :phase="phaseLabel" :fmt-rel="fmtRel" :fmt-playtime="fmtPlaytime" :loader-name="loaderName" :color-for="colorFor" :t="t"
              @create="openCreate" @import="showCreate = true; openImportStep()"
              @open="inst => { selectedId = inst.id; go('instance', {id:inst.id,tab:'content'}) }"
              @back="histIdx > 0 ? back() : go('home')" @launch="play($event)" @stop="stop($event)" />
          </section>

          <!-- ---------- TASKS ---------- -->
          <TasksSurface v-else-if="route.name==='tasks'" key="tasks" :tasks="tasks" :sessions="activitySessions" :lang="lang" :format-bytes="fmtBytes" :format-speed="fmtSpeed"
            @transfer="controlPack" @cancel="cancelLocalTask" @copy-detail="detail=>copyText(detail,lang==='ru'?'Диагностика скопирована':'Diagnostics copied')" @dismiss="removeTask" @clear-done="tasks=tasks.filter(x=>x.status!=='done')"
            @visit="visitTask" @stop="id=>stop(instById(id))" @logs="id=>openSession(id)" @back="histIdx>0?back():go('home')"/>

          <!-- ---------- INSTANCE ---------- -->
          <section
            v-else-if="route.name === 'instance' && routeInstance"
            :key="'inst-' + routeInstance.id"
            class="page instance-page"
            @pointerdown="instanceOutside"
            @dragenter.prevent="onInstanceDragEnter"
            @dragover.prevent="onInstanceDragOver"
            @dragleave="onInstanceDragLeave"
            @drop.prevent="onInstanceDrop"
          >
            <div v-if="isDraggingFiles" class="drop-overlay">
              <div class="drop-overlay-box">
                <Upload :size="36" class="brand-text" />
                <div>{{ t('dropFilesHint') }}</div>
              </div>
            </div>
            <div class="instance-float-nav" data-pc-immersive-top>
            <header class="inst-header" data-instance-header>
              <div class="inst-icon big" :data-pc-shared="'instance:'+routeInstance.id+':icon'">
                <img v-if="routeInstance.iconUrl" :src="routeInstance.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" />
                <Box v-else :size="19" :stroke-width="1.6" aria-hidden="true" />
              </div>
              <div class="grow">
                <h1 class="page-title" :title="routeInstance.name" :data-pc-shared="'instance:'+routeInstance.id+':title'" style="margin:0">{{ routeInstance.name }}</h1>
                <div class="instance-profile">
                  <span v-if="tagIcons[routeInstance.loader]" class="tag-svg" :style="{ color: `var(--color-platform-${routeInstance.loader}, var(--color-secondary))` }" v-html="tagIcons[routeInstance.loader]"></span>
                  <span v-else class="loader-dot" :style="{ background: `var(--color-platform-${routeInstance.loader}, var(--color-secondary))` }"></span>
                  {{ routeInstance.version }} · {{ loaderName(routeInstance.loader) }}
                  <span>·</span>
                  <span>{{ phaseLabel(routeInstance.id) || (routeInstance.lastPlayed ? t('playedRel', { rel: fmtRel(routeInstance.lastPlayed) }) : t('neverPlayed')) }}<template v-if="settings.showPlaytime && routeInstance.playtimeMs"> · {{ fmtPlaytime(routeInstance.playtimeMs) }}</template></span>
                </div>
              </div>
              <button v-if="routeInstance.installing" class="btn brand lg" disabled><RefreshCw :size="18" class="spin" /> {{ t('installingBtn') }}</button>
              <button v-else-if="!isRunning(routeInstance.id)" class="btn brand lg pc-chromatic-play" :disabled="bootPending||!diskReady||savingVersion||!!backingUpWorld||!!modOperation||liveApplyCount>0||hasLocalContentWrite(routeInstance.id)" @click="play(routeInstance)"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span><Play :size="18" /> {{ t('play') }}</button>
              <button v-else class="btn red lg" :disabled="launches[routeInstance.id]?.stopped" @click="stop(routeInstance)"><Square :size="14" fill="currentColor" /> {{ launches[routeInstance.id]?.spawned?ux('Остановить игру','Stop game'):ux('Отменить запуск','Cancel launch') }}</button>
              <div class="instance-menu-anchor" data-instance-menu-anchor>
                <button ref="instanceHeaderMenuButton" class="btn icon lg" type="button" :aria-label="lang==='ru'?'Действия сборки':'Instance actions'" :title="lang==='ru'?'Действия сборки':'Instance actions'" :aria-expanded="instanceMenu==='header'" @click="toggleInstanceMenu('header')"><MoreHorizontal :size="18"/></button>
                <PopupMotionTransition stagger :anchor="instanceHeaderMenuButton">
                  <CommandActions v-if="instanceMenu==='header'" class="instance-action-pop" data-pc-edge-exempt data-pc-transition :ru="lang==='ru'" :title="routeInstance.name" :options="instanceMenuOptions" @run="runInstanceMenu" @dismiss="closeInstanceMenu()"/>
                </PopupMotionTransition>
              </div>
            </header>

            <nav ref="instanceTabs" class="tabs" :aria-label="lang === 'ru' ? 'Разделы сборки' : 'Instance sections'" @keydown="instanceTabKey">
              <button class="tab" data-pc-selection-target :aria-pressed="instTab === 'content'" :class="{ active: instTab === 'content' }" @click="setInstTab('content')"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{ t('tabContent') }}</button>
              <button class="tab" data-pc-selection-target :aria-pressed="instTab === 'worlds'" :class="{ active: instTab === 'worlds' }" @click="setInstTab('worlds')"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{ t('tabWorlds') }}</button>
              <button class="tab" data-pc-selection-target :aria-pressed="instTab === 'servers'" :class="{ active: instTab === 'servers' }" @click="setInstTab('servers')"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{ t('tabServers') }}</button>
              <button class="tab" data-pc-selection-target :aria-pressed="instTab === 'logs'" :class="{ active: instTab === 'logs' }" @click="setInstTab('logs')"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{ t('tabLogs') }}</button>
              <button class="tab" data-pc-selection-target :aria-pressed="instTab === 'options'" :class="{ active: instTab === 'options' }" @click="setInstTab('options')"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>{{ t('tabOptions') }}</button>
            </nav>
            </div>

            <Transition name="fade" mode="out-in">
              <div v-if="instTab === 'content'" key="tab-content">
                <div v-if="routeInstance.modpack" class="card modpack-card">
                  <div class="row gap-3">
                    <img v-if="routeInstance.modpack.iconUrl" :src="routeInstance.modpack.iconUrl" alt="" class="modpack-card-ico" />
                    <div v-else class="modpack-card-ico ph"><Box :size="24" /></div>
                    <div class="grow" style="min-width:0">
                      <div class="contrast xbold">{{ t('modpackContentTitle') }}</div>
                      <div class="secondary xs">{{ routeInstance.installing ? t('installingContent') : t('managedBy', { name: routeInstance.modpack.title }) }}</div>
                    </div>
                    <RefreshCw v-if="routeInstance.installing" :size="16" class="spin brand-text" />
                  </div>
                </div>
                <div class="instance-file-float">
                <div class="row instance-toolbar" data-pc-installed-toolbar>
                  <select class="input instance-kind" :aria-label="lang === 'ru' ? 'Тип контента' : 'Content type'" :value="contentKind" @change="setContentKind($event.target.value)">
                    <option v-for="k in CONTENT_KINDS" :key="k.id" :value="k.id">{{ k.label }}</option>
                  </select>
                  <div class="input-icon grow"><Search :size="16" /><input v-model="contentSearch" type="search" class="input" :aria-label="t('searchContent')" :placeholder="t('searchContent')" /></div>
                  <button class="btn" :title="t('checkUpdates')" :disabled="checkingUpdates" @click="checkUpdates(routeInstance, true)">
                    <ArrowUpCircle :size="16" :class="{ spin: checkingUpdates }" /> {{ t('checkUpdates') }}
                  </button>
                  <input ref="localContentInput" hidden multiple type="file" :accept="contentKind === 'mods' ? '.jar' : '.zip'" @change="pickLocalContent" />
                  <div class="instance-menu-anchor" data-instance-menu-anchor>
                    <button ref="instanceFilesMenuButton" class="btn icon" type="button" :aria-label="lang==='ru'?'Действия с файлами':'File actions'" :title="lang==='ru'?'Действия с файлами':'File actions'" :aria-expanded="instanceMenu==='files'" @click="toggleInstanceMenu('files')"><MoreHorizontal :size="17"/></button>
                    <PopupMotionTransition stagger :anchor="instanceFilesMenuButton">
                      <CommandActions v-if="instanceMenu==='files'" class="instance-action-pop" data-pc-edge-exempt data-pc-transition :ru="lang==='ru'" :title="lang==='ru'?'Установленный контент':'Installed content'" :options="instanceMenuOptions" @run="runInstanceMenu" @dismiss="closeInstanceMenu()"/>
                    </PopupMotionTransition>
                  </div>
                  <button class="btn brand" @click="addContent"><Plus :size="16" /> {{ t('addContent') }}</button>
                </div>
                <div ref="installedFiltersHost" class="instance-file-filters"></div>
                <div v-if="tabUpdates.length" class="target-banner update-banner">
                  <ArrowUpCircle :size="16" class="brand-text" />
                  <span class="grow contrast bold">{{ t('updatesFoundBanner', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}`, n: tabUpdates.length }) }}</span>
                  <button class="btn brand sm compact-action-btn" :disabled="updatingFiles.length > 0 || (contentKind === 'mods' && (isBusy || isRunning(routeInstance.id)))" @click="updateAll(routeInstance)">
                    <RefreshCw v-if="updatingFiles.length > 0" :size="14" class="spin" />
                    <ArrowUpCircle v-else :size="14" />
                    {{ t('updateAll') }}
                  </button>
                </div>
                <div v-if="tabEnabledIncompatible.length" class="target-banner incompat-banner">
                  <Info :size="16" class="incompat-icon" />
                  <span class="grow contrast bold">{{ t('incompatibleBanner', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}`, n: tabEnabledIncompatible.length }) }}</span>
                  <button class="btn sm incompat-btn" :disabled="disablingIncompatible || isBusy || isRunning(routeInstance.id) || updatingFiles.length > 0" @click="disableAllIncompatible(routeInstance)">
                    {{ t('disableIncompatible') }}
                  </button>
                </div>
                <div v-if="contentKind==='mods' && depsReadFailed" class="target-banner dep-warn-banner dep-read-error" role="status">
                  <AlertCircle :size="16" class="dep-warn-icon" />
                  <span class="grow contrast">{{lang==='ru'?'Не удалось проверить зависимости.':'Could not check dependencies.'}}</span>
                  <button type="button" class="btn sm" :disabled="checkingDeps||installingDeps" @click="checkMissingDeps(routeInstance)">{{lang==='ru'?'Повторить':'Retry'}}</button>
                </div>
                <div v-if="contentKind === 'mods' && ownDependencyView && missingDeps.length" class="target-banner dep-warn-banner">
                  <AlertCircle :size="16" class="dep-warn-icon" />
                  <div class="grow" style="min-width:0">
                    <div class="contrast bold">{{ t('missingDepsBanner', { n: missingDeps.length }) }}</div>
                    <div class="secondary xs truncate">{{ missingDeps.map(d => d.title).join(', ') }}</div>
                  </div>
                  <button class="btn brand sm compact-action-btn" :disabled="installingDeps || checkingDeps || depsReadFailed || isBusy || isRunning(routeInstance.id) || routeInstance.installing" @click="installAllMissingDeps(routeInstance)">
                    <RefreshCw v-if="installingDeps" :size="14" class="spin" />
                    <Download v-else :size="14" />
                    {{ installingDeps ? t('installingDeps') : t('installMissingDeps') }}
                  </button>
                </div>
                </div>
                <div v-if="contentRefreshError" class="instance-read-error row gap-2 pc-content-read-note" role="status"><AlertCircle :size="15"/><span class="grow">{{lang==='ru'?'Не удалось обновить список. Показаны последние сведения; повторите чтение перед изменениями.':'Could not refresh files. Showing latest known data; retry before changes.'}}</span><button class="btn sm" type="button" @click="refreshContent()">{{lang==='ru'?'Повторить':'Retry'}}</button></div>
                <div v-if="contentLoading" class="empty instance-empty" role="status" :aria-label="lang === 'ru' ? 'Загрузка содержимого' : 'Loading content'"><RefreshCw :size="19" class="spin secondary" /></div>
                <div v-else-if="contentError" class="empty instance-empty instance-read-error" role="status"><AlertCircle :size="19"/><p>{{lang==='ru'?'Не удалось загрузить содержимое.':'Could not load content.'}}</p><button class="btn" type="button" @click="refreshContent()">{{lang==='ru'?'Повторить':'Retry'}}</button></div>
                <div v-else-if="!contentList.length" class="empty instance-empty">
                  <Box :size="20" class="secondary" />
                  <p>{{ contentList.length ? t('nothingFound') : t('emptyHere') }}</p>
                  <button v-if="!contentList.length" class="btn" @click="addContent">{{ t('findContent') }}</button>
                </div>
                <InstanceContentTable v-else :controls-host="installedFiltersHost" :key="contentKind" :view-key="'files:'+routeInstance.id+':'+contentKind"
                  :items="filteredContent" :updates="tabUpdates" :incompatible="tabIncompatible" :version="routeInstance.version"
                  :lang="lang" :t="t" :icon-for="iconForFile" :slug-for="slugForFile" :title-for-file="titleForFile" :size-label="fmtSize"
                  :diff-label="formatUpdateDiff" :pct-for="modPct" :updating="updatingFiles" :mutating="mutatingContentFiles"
                  v-model:group="settings.installedContentGroup" :search-active="!!contentSearch.trim()&&!filteredContent.length" @clear-search="contentSearch=''" :bulk-busy="bulkContentBusy" :refreshing="contentRefreshing"
                  :locked="!contentReady || isBusy || isRunning(routeInstance.id) || routeInstance.installing"
                  @open="(slug,view)=>contentTableCurrent(view,false)&&openProject(slug)"
                  @changelog="(update,view)=>{if(contentTableCurrent(view,false))changelogModal=update}"
                  @bulk="bulkContent"
                  @update="(update,view)=>contentTableCurrent(view)&&applyUpdate(update)"
                  @toggle="(file,view)=>contentTableCurrent(view)&&toggleContent(file)"
                  @remove="(file,view)=>contentTableCurrent(view)&&removeContent(file)" />
              </div>

              <div v-else-if="instTab === 'worlds'" key="tab-worlds" class="col gap-4 instance-media">
                <section class="card instance-group">
                  <div class="row space-between" style="margin-bottom:0.75rem; flex-wrap:wrap; gap:0.5rem">
                    <div class="panel-title row gap-2" style="margin:0"><Globe :size="18" /> {{ t('worldsTitle') }}</div>
                    <div class="row gap-2">
                      <button class="btn sm" @click="openFolder('backups')"><Archive :size="14" /> {{ux('Резервные копии','Backups')}}</button>
                      <button class="btn quiet icon sm" :aria-label="lang === 'ru' ? 'Обновить список миров' : 'Refresh worlds'" @click="loadWorldsAndShots(routeInstance)"><RefreshCw :size="15" :class="{ spin: worldsLoading }" /></button>
                    </div>
                  </div>
                  <div class="secondary xs" style="margin-bottom:.6rem">
                    {{ t(settings.sharedData!==false ? 'worldsShared' : 'worldsLocal') }} · {{settings.sharedData!==false?'saves/':'instances/'+routeInstance.id+'/saves/'}}
                    <span v-if="routeInstance.lastWorldBackup"> · {{ t('lastWorldBackup', { date: fmtRel(routeInstance.lastWorldBackup) }) }}</span>
                  </div>
                  <div v-if="worldResult" class="ux-status" role="status">{{worldResult}}</div>
                  <div v-if="worldPlan" class="ux-world-plan">
                    <strong>{{ux('Папка ссылается на общие миры','This folder links to shared worlds')}}</strong>
                    <p>{{ux('Можно создать отдельные копии для этой сборки. Оригиналы останутся в общей папке.','Create separate copies for this instance. Originals stay in the shared folder.')}}</p>
                    <p>saves/ → instances/{{routeInstance.id}}/saves/ · {{ux('Нужно свободного места','Free space needed')}} · {{fmtBytes(worldPlan.required)}}</p>
                    <p>{{worldPlan.worlds.join(', ')}}</p>
                    <p>{{ux('Конфликты','Conflicts')}} · {{worldPlan.conflicts.join(', ')||ux('Нет','None')}}</p>
                    <button class="btn sm" :disabled="!!backingUpWorld||worldPlan.conflicts.length>0||isRunning(routeInstance.id)" @click="copyWorlds(routeInstance)">{{ux('Создать резервные копии и скопировать','Back up and copy')}}</button>
                  </div>
                  <div v-if="worldsLoading"  class="empty" style="padding:1.5rem"><RefreshCw :size="24" class="spin secondary" /></div>
                  <div v-else-if="worldsError" class="instance-read-error row gap-2" :class="{'ux-checked':worldPlan}" role="status"><span>{{worldPlan&&worldsError===worldProblem('WORLD_LINK')?ux('Обновить проверку','Check again'):worldsError}}</span><button class="btn sm" type="button" @click="loadWorldsAndShots(routeInstance)">{{lang==='ru'?'Повторить':'Retry'}}</button></div>
                    <div v-else-if="!worldsList.length" class="secondary small">{{ t('noWorlds') }}</div>
                  <div v-else class="worlds-grid">
                    <div v-for="w in worldsList" :key="w.folder" class="world-card">
                      <img v-if="w.icon_url" :src="w.icon_url" alt="" class="world-ico" />
                      <div v-else class="world-ico"><Globe :size="22" /></div>
                      <div class="grow" style="min-width:0">
                        <div class="contrast bold truncate selectable">{{ w.folder }}</div>
                        <div class="secondary xs">{{ fmtSize(w.size_bytes) }}<template v-if="w.modified_ms"> · {{ fmtRel(w.modified_ms) }}</template></div>
                      </div>
                      <button class="btn sm" :disabled="isBusy || !!backingUpWorld" @click="doBackupWorld(routeInstance, w.folder)">
                        <RefreshCw v-if="backingUpWorld === w.folder" :size="14" class="spin" />
                        <Archive v-else :size="14" />
                        {{ backingUpWorld === w.folder ? t('backingUp') : t('backupWorldBtn') }}
                      </button>
                    </div>
                  </div>
                </section>

                <section class="card instance-group">
                  <div class="row space-between" style="margin-bottom:0.75rem; flex-wrap:wrap; gap:0.5rem">
                    <div class="panel-title row gap-2" style="margin:0"><Camera :size="18" /> {{ux('Скриншоты','Screenshots')}}</div>
                    <button class="btn sm" @click="openFolder(settings.sharedData !== false ? 'screenshots' : `instances/${routeInstance.id}/screenshots`)">
                      <FolderOpen :size="14" /> {{ t('openScreenshotsFolder') }}
                    </button>
                  </div>
                  <div v-if="screenshotsLoading" class="empty" style="padding:1.5rem"><RefreshCw :size="24" class="spin secondary" /></div>
                  <div v-else-if="screenshotsError" class="instance-read-error row gap-2" role="status"><span>{{lang==='ru'?'Не удалось загрузить снимки.':'Could not load screenshots.'}}</span><button class="btn sm" type="button" @click="loadWorldsAndShots(routeInstance)">{{lang==='ru'?'Повторить':'Retry'}}</button></div>
                    <div v-else-if="!screenshotsList.length" class="secondary small">{{ t('noScreenshots') }}</div>
                  <div v-else class="shot-grid">
                    <button type="button" v-for="s in screenshotsList" :key="s.name" class="shot-card" @click="lightboxShot = s">
                      <img :src="s.data_url" :alt="s.name" loading="lazy" />
                      <span class="shot-cap">{{ s.name }}</span>
                    </button>
                  </div>
                </section>
              </div>

              <div v-else-if="instTab === 'servers'" key="tab-servers" class="col gap-3">
                <section class="card instance-group">
                  <div class="panel-title row gap-2"><Server :size="18" /> {{ t('serversTitle') }}</div>
                  <div class="row gap-2" style="margin-bottom:0.85rem; flex-wrap:wrap">
                    <label class="ux-server">{{ux('Название','Name')}}<input v-model="newServerForm.name" class="input" style="flex:1; min-width:140px" :placeholder="t('serverNamePh')" @keydown.enter="addServer(routeInstance)" /></label>
                    <label class="ux-server">{{ux('Адрес сервера','Server address')}}<input v-model="newServerForm.address" class="input" style="flex:1.2; min-width:160px" :placeholder="t('serverAddrPh')" @keydown.enter="addServer(routeInstance)" /></label>
                    <button class="btn brand" :disabled="!newServerForm.address.trim()||badServer" @click="addServer(routeInstance)">
                      <Plus :size="16" /> {{ t('addServerBtn') }}
                    </button>
                  </div>
                  <p v-if="badServer" role="status">{{ux('Введите адрес без http, например play.example.org:25565','Enter a host without http, e.g. play.example.org:25565')}}</p>
                  <p class="secondary small">{{ux('Быстрый вход запускает эту сборку и подключает к серверу.','Quick connect launches this instance and joins the server.')}}</p>
                  <div v-if="!(routeInstance.servers || []).length"  class="secondary small">{{ t('noServers') }}</div>
                  <div v-else class="col gap-2">
                    <div v-for="(srv, idx) in routeInstance.servers" :key="srv.id || idx" class="server-row">
                      <Server :size="18" class="brand-text" style="flex-shrink:0" />
                      <div class="grow" style="min-width:0">
                        <div class="contrast bold truncate">{{ srv.name }}</div>
                        <div class="secondary xs truncate selectable">{{ srv.address }}</div>
                      </div>
                      <button class="btn brand sm pc-chromatic-play" :disabled="isRunning(routeInstance.id) || routeInstance.installing || bootPending || !diskReady || savingVersion || !!backingUpWorld || !!modOperation || liveApplyCount>0" data-pc-wxperia-transient @click="play(routeInstance, srv.address)"><span class="pc-wxperia-plane" aria-hidden="true"><span class="glass__warp pc-wxperia-warp"/></span>
                        <Play :size="14" /> {{ t('connectBtn') }}
                      </button>
                      <button class="btn quiet icon sm" :title="t('delete')" @click="removeServer(routeInstance, idx)">
                        <Trash2 :size="15" />
                      </button>
                    </div>
                  </div>
                </section>
              </div>

              <div v-else-if="instTab === 'logs'" key="tab-logs">
                <div v-if="crashHint" class="crash-banner">
                  <AlertCircle :size="18" style="color:var(--pc-danger-ink); flex-shrink:0; margin-top:2px" />
                  <div class="grow">
                    <div class="contrast bold small">{{ t('crashDetected') }}</div>
                    <div class="small" style="color:var(--color-base); margin-top:0.15rem">{{ crashHint }}</div>
                    <div v-if="crashInfo?.culprit" style="margin-top:0.5rem">
                      <button class="btn sm incompat-btn" @click="disableCulpritMod(crashInfo.culprit)">
                        {{ t('disableCulpritMod', { name: crashInfo.culprit.title || crashInfo.culprit.file_name }) }}
                      </button>
                    </div>
                  </div>
                  <button class="btn quiet icon sm" :aria-label="t('close')" @click="crashDismissed = { ...crashDismissed, [routeInstance.id]: true }"><X :size="14" /></button>
                </div>
                <div v-if="shownSession" class="ux-status" role="status">
                  <strong>{{historical?resultLabel(shownSession,lang==='ru'):phaseLabel(routeInstance.id)}}</strong>
                  <span v-if="shownSession.warnings">{{ux('Предупреждения','Warnings')}} · {{shownSession.warnings}}</span>
                  <span v-if="shownSession.cached">{{ux('Использован кеш','Used cached data')}}</span>
                  <button v-if="historical" class="btn sm" @click="openSession(routeInstance.id)">{{ux('Текущий журнал','Current log')}}</button>
                </div>
                <InstanceLogViewer :key="shownSession?.operation||routeInstance.id"  :view-key="'log:'+(shownSession?.operation||routeInstance.id)" :text="currentLogText" :lang="lang" :follow="followLogs" :placeholder="t('logsPlaceholder')">
                  <template #footer>
                    <label class="row gap-2 small"><input type="checkbox" v-model="followLogs" /> {{ t('followLogs') }}</label>
                    <button class="btn sm" :disabled="!currentLogText" @click="copyCurrentLog"><Copy :size="14" /> {{ux("Копировать без личных данных","Copy redacted log")}}</button>
                    <button class="btn sm" :disabled="!currentLogText" @click="saveCurrentLog"><Download :size="14" /> {{ux("Файл для поддержки","Support file")}}</button>
                    <button class="btn quiet sm" :disabled="!currentLogText" v-if="!historical" @click="clearCurrentLog"><Trash2 :size="14" /> {{ t('clearLog') }}</button>
                  </template>
                </InstanceLogViewer>
              </div>

              <div v-else key="tab-options" class="options">
                <div class="card opt-card">
                  <div class="panel-title">{{ t('nameLabel') }}</div>
                  <div class="row gap-3">
                    <img v-if="routeInstance.iconUrl" :src="routeInstance.iconUrl" alt="" class="opt-icon-preview" />
                    <div v-else class="opt-icon-ph" :style="{ background: colorFor(routeInstance.id) }">{{ routeInstance.name.charAt(0).toUpperCase() }}</div>
                    <input v-model="routeInstance.name" class="input grow" />
                    <button class="btn sm" @click="pickIconFile(routeInstance)"><ImageIcon :size="14" /> {{ t('chooseIcon') }}</button>
                    <button class="btn sm" @click="openIconEditor(routeInstance)"><Palette :size="14" /> {{ t('iconDecorateBtn') }}</button>
                    <button v-if="routeInstance.iconUrl" class="btn quiet sm" @click="routeInstance.iconUrl = ''">{{ t('resetIcon') }}</button>
                  </div>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('versionAndLoader') }}</div>
                  <div class="ux-status" role="status">{{versionNotice}} <button class="btn sm" v-if="mcError||mcSource?.manifestDate||mcSource?.loaderDate" @click="onLoaderChange(versionDraft)">{{ux('Повторить','Retry')}}</button></div>
                  <div class="row gap-3">
                    <select v-model="versionDraft.version" :aria-label="t('versionField')" :disabled="sharedPackEnabled(routeInstance) || liveToggleBusy.has(routeInstance.id) || isBusy || savingVersion || loadingVersions" class="input">
                      <option v-if="!releaseVersions.includes(versionDraft.version)" :value="versionDraft.version">{{ versionDraft.version }}</option>
                      <option v-for="v in releaseVersions" :key="v" :value="v">{{ v }}</option>
                    </select>
                    <select v-model="versionDraft.loader" :aria-label="t('loaderField')" :disabled="sharedPackEnabled(routeInstance) || liveToggleBusy.has(routeInstance.id) || isBusy || savingVersion" class="input" @change="onLoaderChange(versionDraft)">
                      <option value="vanilla">Vanilla</option>
                      <option value="fabric">Fabric</option>
                      <option value="forge">Forge</option>
                      <option value="neoforge">NeoForge</option>
                      <option value="forgeoptifine">ForgeOptiFine</option>
                      <option value="optifine">OptiFine</option>
                      <option value="quilt">Quilt</option>
                    </select>
                  </div>
                  <label class="row gap-2 small secondary" style="margin-top:0.75rem">
                    <input type="checkbox" v-model="showSnapshots" :disabled="savingVersion" /> {{ t('showSnapshots') }}
                  </label>
                  <div v-if="versionChanged && !sharedPackEnabled(routeInstance)" class="col gap-2" style="margin-top:.75rem">
                    <label class="row gap-2 small"><input type="checkbox" v-model="versionDraft.backup" :disabled="savingVersion" /> {{ backupScope }}</label>
                    <div class="row gap-2">
                      <button class="btn brand sm" :disabled="isBusy || savingVersion || !verifiedChoice(versionDraft)" @click="saveVersionDraft">{{ backingUpWorld ? t('backingUp') : t('applyVersion') }}</button>
                      <button class="btn quiet sm" :disabled="savingVersion" @click="resetVersionDraft">{{ t('cancel') }}</button>
                    </div>
                  </div>
                  <div v-if="versionDirty && !versionChanged" class="target-banner update-banner" style="margin-top:0.75rem; margin-bottom:0">
                    <ArrowUpCircle :size="16" class="brand-text" />
                    <span class="grow small">{{ t('versionChangedHint', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}` }) }}</span>
                    <button class="btn brand sm" @click="runUpdateForNewVersion(routeInstance)">{{ t('updateForNewVer', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}` }) }}</button>
                  </div>
                </div>
                <div class="card opt-card">
                  <div class="row space-between gap-2"><div class="panel-title">{{t('performanceCenter')}}</div><button type="button" class="btn sm" data-open-performance @click="openInstancePerformance(routeInstance,$event.currentTarget)">{{t('performanceOpen')}}</button></div>
                  <p class="secondary small">{{t('performanceInstanceHint')}}</p>
                  <div class="row gap-3 small" style="flex-wrap:wrap"><span>{{t('memoryLabel')}}: {{effectivePerformance(settings,routeInstance).policy.memory_mode==='manual'?memLabel(effectivePerformance(settings,routeInstance).memoryMb):t('performanceAutomatic')}}</span><span>{{t('javaLocationTitle')}}: {{effectivePerformance(settings,routeInstance).javaPath?t('performanceManual'):t('performanceAutomatic')}}</span></div>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('launchOptsTitle') }}</div>
                  <div class="field" style="margin-bottom:0.75rem">
                    <label class="small secondary">{{ t('winSizeLabel') }}</label>
                    <div class="row gap-2">
                      <input v-model.number="routeInstance.winWidth" type="number" min="0" class="input" :placeholder="t('winWidthPh')" />
                      <span class="secondary">×</span>
                      <input v-model.number="routeInstance.winHeight" type="number" min="0" class="input" :placeholder="t('winHeightPh')" />
                    </div>
                  </div>
                  <div class="field" style="margin-bottom:0.75rem">
                    <label class="small secondary">{{ t('serverAddrLabel') }}</label>
                    <input v-model="routeInstance.serverAddress" class="input" :placeholder="t('serverAddrPh')" />
                  </div>
                </div>
                <div class="card opt-card" data-live-section>
                  <div v-if="routeInstance.livePack" class="ux-status">
                    <span>{{ux('Локальная копия','Local copy')}} · {{localSummary(routeInstance)}} · r{{routeInstance.livePack.revision??'—'}}</span>
                    <span>{{ux('Синхронизация','Sync')}} · {{liveViews[routeInstance.livePack.id]?.revision!=null?'r'+liveViews[routeInstance.livePack.id].revision:ux('Нет данных сервера','No server data')}}</span>
                  </div>
                  <div class="row space-between gap-2"><div class="panel-title">{{ t('liveSharing') }}</div>
                    <button class="toggle" :class="{on:sharedPackEnabled(routeInstance)}" type="button" data-live-mode-toggle role="switch" :aria-label="t('liveSharing')" :aria-checked="sharedPackEnabled(routeInstance)" :disabled="liveModeLocked(routeInstance)" :title="liveModeLocked(routeInstance)?t('liveBusy'):undefined" @click="toggleSharedPack(routeInstance)"><span aria-hidden="true"></span></button>
                  </div>
                  <p v-if="!sharedPackEnabled(routeInstance)" class="secondary">{{t(routeInstance.livePack?'liveModePaused':'liveModeLocal')}}</p>
                  <template v-else>
                    <p class="secondary">{{ t('liveRole_' + (liveViews[routeInstance.livePack.id]?.role || routeInstance.livePack.role)) }}</p>
                    <p v-if="!liveViews[routeInstance.livePack.id]" class="secondary small">{{t('liveRoleUnconfirmed')}}</p>
                    <div v-for="member in liveViews[routeInstance.livePack.id]?.members || []" :key="member.login" class="row space-between gap-2">
                      <span>@{{ member.login }}</span>
                      <button v-if="liveViews[routeInstance.livePack.id]?.role==='owner'&&!routeInstance.liveReviewRequired" class="btn sm" :disabled="liveActionLocked(routeInstance)||!remoteFeatureEnabled('packWrites')" :title="!remoteFeatureEnabled('packWrites')?t('remoteFeatureUnavailable'):''" @click="changeLiveRole(routeInstance, member.login, member.role === 'editor' ? 'viewer' : 'editor')">{{ t(member.role === 'editor' ? 'liveRevoke' : 'liveGrant') }}</button>
                    </div>
                  </template>
                  <div v-if="liveFeedback(routeInstance)" data-live-action-status :data-state="liveFeedback(routeInstance).state" class="target-banner" :class="{warn:liveFeedback(routeInstance).state==='error'}" :role="liveFeedback(routeInstance).state==='error'?'alert':'status'" aria-live="polite">
                    <div class="grow selectable" style="overflow-wrap:anywhere"><strong>{{liveFeedbackTitle(liveFeedback(routeInstance))}}</strong><p>{{liveFeedback(routeInstance).details}}</p></div>
                    <p v-if="!remoteFeatureEnabled('packWrites')" class="secondary xs" role="status">{{t('remoteFeatureUnavailable')}} <button class="btn quiet sm" type="button" @click="refreshRemoteFeatures(true)">{{t('remoteFeatureRefresh')}}</button></p>
                     <button v-if="sharedPackEnabled(routeInstance)&&liveSyncErrors[routeInstance.id]&&liveFeedback(routeInstance).state!=='pending'" class="btn sm" data-live-retry :disabled="liveActionLocked(routeInstance)" @click="liveSyncErrors[routeInstance.id].discard?discardLiveChanges=routeInstance:syncLivePack(routeInstance, false, true,'retry')">{{ t('liveRetry') }}</button>
                    <button v-if="sharedPackEnabled(routeInstance)&&liveFeedback(routeInstance).recovered" class="btn sm" @click="copyShareCode(routeInstance)">{{t('liveRecoveredCopy')}}</button>
                  </div>
                  <template v-if="sharedPackEnabled(routeInstance)">
                    <button class="btn sm" data-live-sync :disabled="liveModeLocked(routeInstance)" @click="syncLivePack(routeInstance, false, true)">{{ t('liveSync') }}</button>
                    <button class="btn sm" data-live-history :disabled="liveModeLocked(routeInstance)" @click="openLiveHistory(routeInstance)">{{ t('liveHistory') }}</button>
                    <button v-if="['owner', 'editor'].includes(liveViews[routeInstance.livePack.id]?.role||routeInstance.livePack.role)" class="btn sm" data-live-publish :disabled="liveModeLocked(routeInstance)||!remoteFeatureEnabled('packWrites')" :title="!remoteFeatureEnabled('packWrites')?t('remoteFeatureUnavailable'):''" @click="publishLocalLivePack(routeInstance)">{{ t(liveSyncErrors[routeInstance.id]?.code==='LIVE_PACK_MISSING'&&routeInstance.livePack.role==='owner'?'liveRecover':'livePublish') }}</button>
                    <button v-if="liveViews[routeInstance.livePack.id]?.snapshotAvailable===true&&(routeInstance.liveReviewRequired&&liveReviewChecked.has(routeInstance.id)||!routeInstance.liveReviewRequired&&routeInstance.livePack.dirty&&liveViews[routeInstance.livePack.id].revision > routeInstance.livePack.revision)" class="btn sm" data-live-reconcile :disabled="liveModeLocked(routeInstance)" @click="discardLiveChanges = routeInstance">{{ t(routeInstance.liveReviewRequired?'liveModeApplyRemote':'liveDiscard') }}</button>
                  </template>
                  <button v-if="routeInstance.livePack?.localSnapshot" class="btn sm" @click="openFolder('instances/' + routeInstance.id + '/' + routeInstance.livePack.localSnapshot)">{{ t('liveLocalSnapshot') }}</button>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('instanceActionsTitle') }}</div>
                  <div class="row gap-2" style="flex-wrap:wrap">
                    <button class="btn" @click="duplicateCurrentInstance(routeInstance)"><Copy :size="15" /> {{ t('duplicateBtn') }}</button>
                    <button class="btn" @click="copyShareCode(routeInstance)"><LinkIcon :size="15" /> {{ t('shareCodeBtn') }}</button>
                    <button class="btn" :disabled="exportingMrpack||isBusy||routeInstance.installing" @click="exportCurrentMrpack(routeInstance)"><Package :size="15" /> {{ t('exportMrpackBtn') }}</button>
                    <button class="btn" @click="routeInstance.hidden = true; go('library')"><EyeOff :size="15" /> {{ t('hideInstanceBtn') }}</button>
                  </div>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('deleteSectionTitle') }}</div>
                  <div class="secondary small" style="margin-bottom:0.75rem">{{ t('deleteInstanceHint') }}</div>
                  <button class="btn red-soft" :disabled="isBusy" @click="confirmDelete = routeInstance"><Trash2 :size="16" /> {{ t('deleteInstanceBtn') }}</button>
                </div>
              </div>
            </Transition>
          </section>

          <!-- ---------- BROWSE ---------- -->
          <section v-else-if="route.name === 'browse'" key="browse" class="page cat-stage cat-gallery-stage" @pointerdown="catalogOutside">
            <div class="cat-surface" data-pc-gallery data-pc-immersive-frame>
              <div class="cat-floating-head" data-pc-immersive-top>
              <header class="cat-searchbar cat-gallery-head" @keydown.esc="catalogHeaderEscape">
                <h1 class="cat-gallery-title">{{ currentType?.label || t('navBrowse') }}</h1>
                <form class="ux-query" data-pc-edge-exempt @submit.prevent="refilter" @keydown.esc="catalogHeaderEscape">
                  <Search :size="17" aria-hidden="true"/>
                  <input ref="catalogSearchInput" v-model="query" type="search" class="cat-query" @focus="catalogSearchOpen=true;catalogMenuOpen=false"  :aria-label="t('searchModrinth')" :placeholder="projectType === 'minecraft_java_server' ? (lang === 'ru' ? 'Поиск серверов…' : 'Search servers…') : t('searchModrinth')" @input="scheduleSearch">
                  <button class="cat-glyph" type="button" :aria-label="lang==='ru'?'Очистить запрос':'Clear query'" v-if="query" @click="query='';refilter();catalogSearchInput.focus()" ><X :size="15"/></button>
                </form>
                <button ref="catalogMenuTrigger" type="button" class="cat-glyph cat-gallery-icon" :aria-label="lang==='ru'?'Параметры каталога':'Catalog options'" :title="lang==='ru'?'Параметры каталога':'Catalog options'" :aria-expanded="catalogMenuOpen" @click="toggleCatalogMenu"><MoreHorizontal :size="20"/></button>
              </header>
              <div v-if="canInstallHere||hasFilters" class="ux-target">
                <label v-if="canInstallHere&&targetInstance">{{ux('Цель установки','Install into')}}
                  <select class="cat-select" :value="targetInstance.id" @change="targetId=$event.target.value">
                    <option v-for="i in instances.filter(item=>!item.hidden)" :key="i.id" :value="i.id">{{i.name}} · {{i.version}} / {{loaderName(i.loader)}}</option>
                  </select>
                </label>
                <button v-else-if="canInstallHere" class="btn sm" @click="openCreate()">{{ux('Создать сборку','Create instance')}}</button>
                <div v-if="hasFilters" class="ux-filters" :aria-label="t('filters')">
                  <button v-for="v in fVersions" :key="'v'+v" type="button" :aria-label="t('reset')+': '+v" @click="toggleIn(fVersions,v)">{{ v }} <X :size="10"/></button>
                  <button v-for="l in fLoaders" :key="'l'+l" type="button" :aria-label="t('reset')+': '+loaderName(l)" @click="toggleIn(fLoaders,l)">{{ loaderName(l) }} <X :size="10"/></button>
                  <button v-for="c in fCategories" :key="'c'+c" type="button" :aria-label="t('reset')+': '+tagLabel(c)" @click="toggleIn(fCategories,c)">{{ tagLabel(c) }} <X :size="10"/></button>
                  <button v-if="fEnv.client" type="button" @click="fEnv.client=false;refilter()">{{ t('envClient') }} <X :size="10"/></button>
                  <button v-if="fEnv.server" type="button" @click="fEnv.server=false;refilter()">{{ t('envServer') }} <X :size="10"/></button>
                </div>
                <button type="button" class="ux-filter-button" @click="closeCatalogHeader();toggleContextPanel()"><Sliders :size="14"/>{{t('filters')}}</button>
              </div>
              <Transition name="fade">
              <div v-if="catalogMenuOpen" ref="catalogMenuPanel" class="cat-gallery-pop" data-pc-edge-exempt role="dialog" :aria-label="lang==='ru'?'Параметры каталога':'Catalog options'" @keydown.esc="catalogHeaderEscape" @focusout="e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget)&&e.relatedTarget!==catalogMenuTrigger)closeCatalogHeader(false)}"><FloatingGlassPlane/>
                <label class="cat-gallery-option cat-view-option"><span>{{ lang==='ru'?'Отображение':'View mode' }}</span><select v-model="settings.catalogViewMode" class="cat-select cat-view-select" :aria-label="lang==='ru'?'Отображение каталога':'Catalog view mode'"><option value="list">{{ lang==='ru'?'Список':'List' }}</option><option value="cards">{{ lang==='ru'?'Карточки':'Cards' }}</option><option value="gallery">{{ lang==='ru'?'Галерея':'Gallery' }}</option><option value="split">{{ lang==='ru'?'Две панели':'Two panels' }}</option></select></label>
                <label class="cat-gallery-option"><span>{{ lang==='ru'?'Размер карточек':'Card size' }}</span><select v-model="settings.catalogCardSize" class="cat-select" :aria-label="lang==='ru'?'Размер карточек':'Card size'"><option value="small">{{lang==='ru'?'Малый':'Small'}}</option><option value="medium">{{lang==='ru'?'Средний':'Medium'}}</option><option value="large">{{lang==='ru'?'Большой':'Large'}}</option></select></label>
                <template v-if="settings.catalogViewMode==='split'">
                  <label class="cat-gallery-option"><span>{{lang==='ru'?'Панель подробностей':'Details pane'}}</span><input type="checkbox" v-model="settings.catalogPaneVisible" :aria-label="lang==='ru'?'Показывать панель подробностей':'Show details pane'"/></label>
                  <label class="cat-gallery-option"><span>{{lang==='ru'?'Закрепить панель':'Pin pane'}}</span><input type="checkbox" v-model="settings.catalogPanePinned" :aria-label="lang==='ru'?'Закрепить панель':'Pin pane'"/></label>
                </template>
                <label class="cat-gallery-option"><span>{{ lang==='ru'?'Тип контента':'Content type' }}</span><select class="cat-kind" :aria-label="lang==='ru'?'Тип контента':'Content type'" :value="projectType" @change="setType($event.target.value)"><option v-for="pt in PROJECT_TYPES" :key="pt.id" :value="pt.id">{{ pt.label }}</option></select></label>
                <button type="button" class="cat-gallery-filter" :aria-expanded="contextPanelOpen" @click="closeCatalogHeader(false);toggleContextPanel()"><Sliders :size="16"/>{{ t('filters') }}<ChevronRight :size="14"/></button>
              <div v-if="(targetInstance && (canInstallHere || projectType === 'minecraft_java_server')) || projectType === 'minecraft_java_server' || projectType === 'datapack' || hasFilters" class="cat-tools">
                <div v-if="targetInstance && (canInstallHere || projectType === 'minecraft_java_server')" class="cat-target">
                  <label for="ws-target">{{ projectType === 'minecraft_java_server' ? (lang === 'ru' ? 'Сборка для запуска' : 'Play with') : t('installingInto') }}</label>
                  <select id="ws-target" :value="targetInstance.id" @change="targetId=$event.target.value" class="cat-select"><option v-for="i in instances" :key="i.id" :value="i.id">{{ i.name }} · {{ loaderName(i.loader) }} {{ i.version }}</option></select>
                  <button v-if="canInstallHere" type="button" class="cat-glyph" :title="t('scanContent')" :aria-label="t('scanContent')" :disabled="scanning" @click="scanInstalled(targetInstance, true)"><RefreshCw :size="13" :class="{spin:scanning}"/></button>
                </div>
                <p v-else-if="projectType === 'datapack'" class="cat-note"><Info :size="14" />{{ t('datapackWarn') }}</p>
                <select v-if="projectType === 'minecraft_java_server'" class="cat-select" :value="serverSource" :aria-label="lang === 'ru' ? 'Источник серверов' : 'Server source'" @change="serverSource=$event.target.value;fCategories=[];refilter()">
                  <option v-for="source in [{id:'all',name:lang === 'ru' ? 'Все источники' : 'All sources'},{id:'planet',name:'Planet Craft'},{id:'modrinth',name:'Modrinth'},{id:'saved',name:lang === 'ru' ? 'Мои серверы' : 'My servers'}]" :key="source.id" :value="source.id">{{ source.name }}</option>
                </select>
                <div v-if="hasFilters" class="cat-filters" :aria-label="t('filters')">
                  <button v-for="v in fVersions" :key="'v'+v" type="button" :aria-label="t('reset')+': '+v" @click="toggleIn(fVersions,v)">{{ v }} <X :size="10"/></button>
                  <button v-for="l in fLoaders" :key="'l'+l" type="button" :aria-label="t('reset')+': '+loaderName(l)" @click="toggleIn(fLoaders,l)">{{ loaderName(l) }} <X :size="10"/></button>
                  <button v-for="c in fCategories" :key="'c'+c" type="button" :aria-label="t('reset')+': '+tagLabel(c)" @click="toggleIn(fCategories,c)">{{ tagLabel(c) }} <X :size="10"/></button>
                  <button v-if="fEnv.client" type="button" @click="fEnv.client=false;refilter()">{{ t('envClient') }} <X :size="10"/></button>
                  <button v-if="fEnv.server" type="button" @click="fEnv.server=false;refilter()">{{ t('envServer') }} <X :size="10"/></button>
                  <button type="button" class="cat-reset" @click="resetFilters">{{ t('reset') }}</button>
                </div>
              </div>
                <label v-if="!localServerSearch" class="cat-gallery-option"><span>{{ t('sortLabel') }}</span><select v-model="sortBy" class="cat-select" :aria-label="t('sortLabel')"><option v-for="o in sortOptions" :key="o.value" :value="o.value">{{ o.label }}</option></select></label>
                <label class="cat-gallery-option"><span>{{ t('showCountLabel') }}</span><select v-model.number="limit" class="cat-select cat-limit" :aria-label="t('showCountLabel')"><option v-for="n in [10,20,50,100]" :key="n" :value="n">{{ n }}</option></select></label>
                <button v-if="projectType === 'mod'" type="button" class="cat-external cat-gallery-filter" @click="openUrl('https://www.curseforge.com/minecraft/search?class=mc-mods&search=' + encodeURIComponent(query.trim()))">CurseForge <ExternalLink :size="12"/></button>
              </div>
              </Transition>
              </div>
              <WorkspaceCatalogResults ref="catalogResults" :mode="settings.catalogViewMode" :card-size="settings.catalogCardSize" v-model:pane-width="settings.catalogPaneWidth" :pane-visible="settings.catalogPaneVisible!==false" :pane-pinned="settings.catalogPanePinned!==false" :hits="hits" :total="totalHits" :busy="loadingHits||preparingBrowse" :error="browseLoadError" :type="projectType" :lang="lang"
                :view-key="JSON.stringify([projectType,query,sortBy,page,limit,targetId,serverSource,fVersions,fLoaders,fCategories,fEnv])"
                :target="targetInstance" :installing="installing" :installed="installedSet" :disabled-files="disabledForTarget" :has-update="catalogUpdate" :can-install="canInstallHere"
                :server-meta="serverMeta" :invoke="invoke" :ui="{t, fmtCount, fmtRel, env: envLabel, tags: allHitTags, tagLabel, loaderName, pct:modPct}"
                @retry="refilter" @open="openProject" @copy="copyServerIp" @add-server="addBrowseServer" @play-server="playBrowseServer"
                @open-author="name => openUrl('https://modrinth.com/user/' + encodeURIComponent(name))"
                @install="installCatalogHit" @install-pack="installCatalogHit" @manage-installed="manageInstalledCatalogHit">
                <template #pagination>
                  <nav v-if="hits.length && totalPages>1" class="cat-paging" :aria-label="lang === 'ru' ? 'Страницы каталога' : 'Catalog pages'">
                    <button class="cat-glyph" type="button" :aria-label="lang === 'ru' ? 'Предыдущая страница' : 'Previous page'" :disabled="page===0 || loadingHits" @click="goBrowsePage(page-1)"><ChevronLeft :size="15"/></button>
                    <select class="cat-select" :value="page+1" :aria-label="lang === 'ru' ? 'Перейти на страницу' : 'Go to page'" :disabled="loadingHits" @change="goBrowsePage(Number($event.target.value)-1)"><option v-for="p in pageItems.filter(n=>typeof n==='number')" :key="p" :value="p">{{ p }} / {{ totalPages }}</option></select>
                    <button class="cat-glyph" type="button" :aria-label="lang === 'ru' ? 'Следующая страница' : 'Next page'" :disabled="page+1>=totalPages || loadingHits" @click="goBrowsePage(page+1)"><ChevronRight :size="15"/></button>
                  </nav>
                </template>
              </WorkspaceCatalogResults>
            </div>
          </section>

          <!-- ---------- PROJECT ---------- -->
          <section v-else-if="route.name === 'project'" :key="'proj-'+route.slug" class="page cat-stage project-stage">
            <div class="cat-surface project-surface">
              <header class="cat-searchbar project-toolbar" data-pc-immersive-top>
                <button class="cat-glyph cat-back" type="button" :aria-label="lang === 'ru' ? 'Назад' : 'Back'" @click="histIdx>0 ? back() : go('browse')"><ChevronLeft :size="18"/></button>
                <span data-pc-immersive-secondary>{{ t('navBrowse') }}</span><ChevronRight data-pc-immersive-secondary :size="13" aria-hidden="true"/><strong>Modrinth</strong>
                <button v-if="project" class="cat-glyph project-info" type="button" :aria-label="lang==='ru'?'Информация о проекте':'Project information'" :aria-expanded="contextPanelOpen" @click="toggleContextPanel"><Info :size="17"/></button>
              </header>
              <div v-if="projectLoading" class="ws-empty" role="status"><RefreshCw :size="20" class="spin"/>{{ lang==='ru'?'Загрузка проекта…':'Loading project…' }}</div>
              <div v-else-if="!project" class="ws-empty" role="status"><AlertCircle :size="21"/><strong>{{ lang==='ru'?'Не удалось загрузить проект':'Could not load project' }}</strong><button class="cat-action" type="button" @click="loadProject(route.slug)">{{ lang==='ru'?'Повторить':'Retry' }}</button></div>
              <template v-else>
                <div class="project-summary">
                  <div class="project-name"><span class="project-glyph" :data-pc-shared="'project:'+project.slug+':icon'"><img v-if="project.icon_url" :src="project.icon_url" alt=""><Box v-else :size="23"/></span><h1 :data-pc-shared="'project:'+project.slug+':title'">{{ project.title }}</h1></div>
                  <p v-if="project.description">{{ project.description }}</p>
                  <div v-if="targetInstance&&['mod','resourcepack','shader'].includes(project.project_type)" class="ux-status">
                    <strong>{{targetInstance.name}} · {{targetInstance.version}} / {{loaderName(targetInstance.loader)}}</strong>
                    <span>{{matchingReleases.length?ux('Совместимо','Compatible'):ux('Нет подходящей версии','No matching release')}}</span>
                    <span v-if="installedSet.has(project.slug)">{{ux('Установленный файл','Installed file')}} · {{targetInstance.installedFiles[project.slug]}}<template v-if="disabledForTarget.has(targetInstance.installedFiles[project.slug])"> · {{ux('Отключено','Disabled')}}</template></span>
                    <span v-if="catalogUpdate(targetInstance,project.slug)">{{ux('Доступно обновление','Update available')}}</span>
                    <details v-if="installedSet.has(project.slug)"><summary>{{ux('Ещё','More')}}</summary><button class="btn sm" @click="askUninstall(project.slug,project.project_type,project.title)">{{ux('Удалить из','Remove from')}} {{targetInstance.name}}</button></details>
                  </div>
                  <div class="project-meta">
                    <span v-if="project.author"><User :size="13"/>{{ project.author }}</span><span><Download :size="13"/><AnimatedCount roll appear :duration="440" :value="project.downloads??null" :lang="lang" :formatter="(value,target)=>formatCompactCount(value,target,lang)" :exact-formatter="formatCount" :reset-key="project.slug" :once-key="'project:downloads:'+project.slug"/></span><span><Heart :size="13"/><AnimatedCount roll appear :duration="440" :value="project.followers??null" :lang="lang" :formatter="(value,target)=>formatCompactCount(value,target,lang)" :exact-formatter="formatCount" :reset-key="project.slug" :once-key="'project:followers:'+project.slug"/></span><span v-if="envLabel(project)"><Globe :size="13"/>{{ envLabel(project) }}</span>
                    <details v-if="(project.loaders || []).length || (project.categories || []).length" class="project-tags"><summary>{{ lang==='ru'?'Метки проекта':'Project tags' }}</summary><div>
                      <span v-for="l in (project.loaders||[]).filter(l=>!HIDDEN_TAGS.has(l))" :key="'l'+l">{{ tagLabel(l) }}</span>
                      <span v-for="c in (project.categories||[]).filter(c=>!HIDDEN_TAGS.has(c)&&!LOADER_IDS.includes(c))" :key="'c'+c">{{ tagLabel(c) }}</span>
                    </div></details>
                  </div>
                </div>
                <nav class="project-tabs" :aria-label="lang==='ru'?'Разделы проекта':'Project sections'">
                  <button type="button" :aria-pressed="projectTab==='desc'" @click="projectTab='desc'">{{ t('projTabDesc') }}</button>
                  <button v-if="project.gallery.length" type="button" :aria-pressed="projectTab==='gallery'" @click="projectTab='gallery'">{{ t('projTabGallery') }}</button>
                  <button type="button" :aria-pressed="projectTab==='versions'" @click="projectTab='versions'">{{ t('projTabVersions',{n:projectVersions.length}) }}</button>
                  <button type="button" :aria-pressed="projectTab==='deps'" @click="projectTab='deps'">{{ t('projTabDeps',{n:projectDepsTotal}) }}</button>
                </nav>
                <div class="project-body">
                  <Transition name="fade" mode="out-in">
                    <article v-if="projectTab==='desc'" key="p-desc" class="project-prose markdown selectable" @click="onBodyClick" v-html="projectHtml"></article>
                    <div v-else-if="projectTab==='deps'" key="p-deps">
                      <div v-if="!depsVersion" class="ws-empty"><p>{{ t('noCompatVersions') }}</p></div>
                      <template v-else>
                        <p class="project-deps-state">{{ lang==='ru'?'Зависимости версии':'Dependencies of version' }} {{ depsVersion.version_number || depsVersion.name }}<span v-if="projectDepsTotal>10"> · {{lang==='ru'?'Первые 10 из':'First 10 of'}} {{projectDepsTotal}}</span></p>
                        <div v-if="projectDepsLoading" class="ws-empty" role="status"><RefreshCw class="spin" :size="18"/>{{lang==='ru'?'Загрузка зависимостей…':'Loading dependencies…'}}</div>
                        <div v-else-if="!projectDepsTotal" class="ws-empty"><p>{{ t('noDeps') }}</p></div>
                        <template v-else>
                          <div v-if="projectDepsFailed" class="project-deps-state project-deps-error" role="status">{{lang==='ru'?'Не удалось получить сведения о части зависимостей.':'Some dependency details are unavailable.'}} <button class="cat-action" type="button" @click="loadProjectDependencies">{{lang==='ru'?'Повторить':'Retry'}}</button></div>
                          <div class="project-list">
                            <component :is="d.slug?'button':'div'" v-for="d in projectDeps" :key="d.key" :type="d.slug?'button':undefined" class="project-list-item" @click="d.slug&&openProject(d.slug)">
                              <span class="project-small-icon"><img v-if="d.icon_url" :src="d.icon_url" alt=""><Box v-else :size="15"/></span>
                              <span class="project-row-copy"><strong>{{ d.title || d.label || (lang==='ru'?'Ссылка не указана':'No reference provided') }}</strong><small>{{ d.description || (d.failed?(lang==='ru'?'Сведения недоступны':'Details unavailable'):(d.projectId?'':lang==='ru'?'Ссылка на версию или файл':'Version or file reference')) }}</small></span>
                              <span class="project-qualifier">{{ d.depType==='required'?t('depRequired'):d.depType==='optional'?t('depOptional'):d.depType==='incompatible'?(lang==='ru'?'Конфликт':'Incompatible'):d.depType }}</span><ChevronRight v-if="d.slug" :size="14"/>
                            </component>
                          </div>
                        </template>
                      </template>
                    </div>
                    <div v-else-if="projectTab==='gallery'" key="p-gal" class="project-gallery"><figure v-for="g in project.gallery" :key="g.url"><img :src="g.url" :alt="g.title||''" loading="lazy"/><figcaption v-if="g.title">{{ g.title }}</figcaption></figure></div>
                    <div v-else key="p-vers">
                      <label v-if="targetInstance && project.project_type!=='modpack'" class="project-match"><input v-model="onlyCompatible" type="checkbox">{{ t('onlyCompatible',{name:targetInstance.name,loader:loaderName(targetInstance.loader),version:targetInstance.version}) }}</label>
                      <div v-if="!compatVersions.length" class="ws-empty"><p>{{ t('noCompatVersions') }}</p></div>
                      <div v-else class="project-list"><div v-for="v in compatVersions.slice(0,60)" :key="v.id" class="project-list-item">
                        <span class="project-vtype" :title="v.version_type">{{ v.version_type==='release'?'R':v.version_type==='beta'?'B':'A' }}</span>
                        <span class="project-row-copy"><strong>{{ v.name||v.version_number }}</strong><small>{{ v.loaders.map(loaderName).join(', ') }} · {{ v.game_versions.slice(-4).join(', ') }} · {{ fmtDate(v.date_published) }}</small><small>{{installationNotes(v)}}</small></span>
                        <span class="project-qualifier"><Download :size="12"/>{{ fmtCount(v.downloads) }}</span>
                        <button v-if="['mod','resourcepack','shader'].includes(project.project_type)" class="cat-action" type="button" :disabled="!targetInstance || projectInstallBusy || !matchingReleases.includes(v)" @click="isVersionInstalled(v)?manageProject():installVersion(v)">
                          <RefreshCw v-if="installing.includes(v.id)" :size="13" class="spin"/><Check v-else-if="isVersionInstalled(v)" :size="13"/><Download v-else :size="13"/>{{ installing.includes(v.id)?(modPct(v.id)?modPct(v.id)+'%':t('installingBtn')):isVersionInstalled(v)?t('installed'):t('install') }}
                        </button>
                        <button v-else-if="project.project_type==='modpack'" class="cat-action" type="button" :disabled="projectInstallBusy" @click="openModpackInstall(project.slug,project.title,v.id,project.icon_url||'')"><RefreshCw v-if="installing.includes(v.id)" :size="13" class="spin"/><Download v-else :size="13"/>{{ t('installModpack') }}</button>
                      </div></div>
                    </div>
                  </Transition>
                </div>
                <footer class="cat-foot project-foot" data-pc-immersive-bottom>
                  <div v-if="targetInstance && project.project_type!=='modpack'" class="cat-target">
                    <label for="project-target">{{ ['mod','resourcepack','shader'].includes(project.project_type)?(installedSet.has(project.slug)?ux('Установлено в','Installed in'):t('installingInto')):(lang==='ru'?'Сборка':'Instance') }}</label>
                    <select id="project-target" :value="targetInstance.id" @change="targetId=$event.target.value" class="cat-select"><option v-for="i in instances" :key="i.id" :value="i.id">{{ i.name }} · {{ loaderName(i.loader) }} {{ i.version }}</option></select>
                  </div>
                  <span v-else class="cat-context"><Box :size="14"/>{{ currentType?.id===project.project_type ? currentType.label : 'Modrinth' }}</span>
                  <button v-if="project.project_type==='modpack'" class="cat-action" type="button" :disabled="projectInstallBusy" @click="openModpackInstall(project.slug,project.title,null,project.icon_url||'')"><RefreshCw v-if="installing.includes(project.slug)" class="spin" :size="14"/><Download v-else :size="14"/>{{ t('installModpack') }}</button>
                  <button v-else-if="['mod','resourcepack','shader'].includes(project.project_type)" class="cat-action" type="button" :disabled="projectInstallBusy || (!projectVersions.length&&!installedSet.has(project.slug))" @click="installedSet.has(project.slug)?manageProject():onInstallClick(project.slug,project.project_type,project.title,project.icon_url||'')">
                    <RefreshCw v-if="installing.includes(project.slug)" :size="14" class="spin"/><Check v-else-if="installedSet.has(project.slug)" :size="14"/><Download v-else :size="14"/>{{ installing.includes(project.slug)?(modPct(project.slug)?modPct(project.slug)+'%':t('installingBtn')):installedSet.has(project.slug)?ux('Управлять','Manage'):t('install') }}
                  </button>
                </footer>
              </template>
            </div>
          </section>

        </Transition>
      </main>

      <!-- ============ Right sidebar ============ -->
      <Transition name="pc-panel"><aside v-if="sidebarMode && contextPanelOpen" data-pc-transition class="sidebar pc-context-panel" :aria-label="sidebarMode==='filters'?t('filters'):sidebarMode==='project'?t('tabContent'):t('friendsTitle')"><FloatingGlassPlane/>
        <div class="pc-panel-controls"><span class="pc-panel-heading">{{sidebarMode==='filters'?t('filters'):(lang==='ru'?'О проекте':'Project info')}}</span><button class="btn quiet icon sm" :aria-label="t('cancel')" @click="contextPanelOpen=false"><X :size="15"/></button></div>
        <!-- filters -->
        <template v-if="sidebarMode === 'filters'">
          <div v-if="hasFilters" class="row" style="justify-content:flex-end; margin-bottom:0.5rem">
            <button class="btn quiet sm" @click="resetFilters">{{ t('reset') }}</button>
          </div>

          <div v-if="projectType === 'minecraft_java_server'" class="fsec">
            <input ref="serverFile" type="file" hidden accept=".txt,.json" @change="importServerList" />
            <button class="btn sm" :disabled="!targetInstance" @click="serverFile.click()">{{ lang === 'ru' ? 'Импорт TXT / JSON' : 'Import TXT / JSON' }}</button>
            <p class="secondary small">{{ lang === 'ru' ? 'По одному адресу на строку. Сборка' : 'One address per line. Instance' }} · {{ targetInstance?.name || '—' }}</p>
          </div>
          <div v-if="!localServerSearch" class="fsec">
            <button class="fhead" @click="openSec.v = !openSec.v"><span>{{ t('gameVersion') }}</span><ChevronDown :size="16" :class="{ flip: !openSec.v }" /></button>
            <div v-if="openSec.v" class="fbody">
              <input v-model="versionSearch" class="input" style="height:2rem; margin-bottom:0.5rem" :placeholder="t('findVersion')" />
              <div class="flist">
                <button v-for="v in filterVersionList" :key="v" class="frow" @click="toggleIn(fVersions, v)">
                  <span class="checkbox" :class="{ checked: fVersions.includes(v) }"><Check :size="14" /></span>{{ v }}
                </button>
              </div>
              <button class="frow" style="margin-top:0.25rem" @click="showAllVersions = !showAllVersions">
                <span class="checkbox" :class="{ checked: showAllVersions }"><Check :size="14" /></span>{{ t('showAllVersions') }}
              </button>
            </div>
          </div>

          <div v-if="!localServerSearch && loaderOptions.length" class="fsec">
            <button class="fhead" @click="openSec.l = !openSec.l"><span>{{ t('loader') }}</span><ChevronDown :size="16" :class="{ flip: !openSec.l }" /></button>
            <div v-if="openSec.l" class="flist fbody">
              <button v-for="l in loaderOptions" :key="l" class="frow" @click="toggleIn(fLoaders, l)">
                <span class="checkbox" :class="{ checked: fLoaders.includes(l) }"><Check :size="14" /></span>
                <span class="tag" :class="'tag-' + l">
                  <span v-if="tagIcons[l]" class="tag-svg" v-html="tagIcons[l]"></span>
                  <span v-else class="loader-dot" :style="{ background: `var(--color-platform-${l}, var(--color-secondary))` }"></span>
                  {{ tagLabel(l) }}
                </span>
              </button>
            </div>
          </div>

          <div v-for="g in localServerSearch && serverSource === 'saved' ? [] : categoryGroups" :key="g.header" class="fsec">
            <button class="fhead" @click="openSec[g.header] = !openSec[g.header]"><span>{{ g.title }}</span><ChevronDown :size="16" :class="{ flip: !openSec[g.header] }" /></button>
            <div v-if="openSec[g.header]" class="flist fbody">
              <button v-for="c in g.items" :key="c" class="frow" @click="toggleIn(fCategories, c)">
                <span class="checkbox" :class="{ checked: fCategories.includes(c) }"><Check :size="14" /></span>
                <span v-if="tagIcons[c]" class="tag-svg" v-html="tagIcons[c]"></span>{{ tagLabel(c) }}
              </button>
            </div>
          </div>

          <div v-if="['mod', 'modpack'].includes(projectType)" class="fsec">
            <button class="fhead" @click="openSec.env = !openSec.env"><span>{{ t('environment') }}</span><ChevronDown :size="16" :class="{ flip: !openSec.env }" /></button>
            <div v-if="openSec.env" class="flist fbody">
              <button class="frow" @click="fEnv.client = !fEnv.client; refilter()"><span class="checkbox" :class="{ checked: fEnv.client }"><Check :size="14" /></span><Monitor :size="15" />{{ t('envClient') }}</button>
              <button class="frow" @click="fEnv.server = !fEnv.server; refilter()"><span class="checkbox" :class="{ checked: fEnv.server }"><Check :size="14" /></span><Server :size="15" />{{ t('envServer') }}</button>
            </div>
          </div>
        </template>

        <!-- project details -->
        <template v-else-if="sidebarMode === 'project' && project">
          <div class="fsec first">
            <div class="panel-title">{{ t('compatibility') }}</div>
            <div class="secondary xs" style="margin-bottom:0.25rem">{{ t('mcJavaEdition') }}</div>
            <div class="chips">
              <span v-for="gv in shownGameVersions" :key="gv" class="chip">{{ gv }}</span>
            </div>
            <button v-if="project.game_versions.length > 12" class="btn quiet sm" style="margin-top:0.25rem" @click="showAllGv = !showAllGv">{{ showAllGv ? t('collapse') : t('showAll') }}</button>
            <div v-if="project.loaders.length" class="secondary xs" style="margin:0.75rem 0 0.25rem">{{ t('platforms') }}</div>
            <div class="chips">
              <span v-for="l in project.loaders" :key="l" class="chip" :class="'tag-' + l">
                <span v-if="tagIcons[l]" class="tag-svg" v-html="tagIcons[l]"></span>
                <span v-else class="loader-dot" :style="{ background: `var(--color-platform-${l}, var(--color-secondary))` }"></span>
                {{ tagLabel(l) }}
              </span>
            </div>
            <template v-if="['mod', 'modpack'].includes(project.project_type)">
              <div class="secondary xs" style="margin:0.75rem 0 0.25rem">{{ t('environment') }}</div>
              <div class="chips">
                <span v-if="project.client_side !== 'unsupported'" class="chip"><Monitor :size="13" />{{ t('envClient') }}</span>
                <span v-if="project.server_side !== 'unsupported'" class="chip"><Server :size="13" />{{ t('envServer') }}</span>
              </div>
            </template>
          </div>
          <div v-if="project.issues_url || project.source_url || project.wiki_url || project.discord_url" class="fsec">
            <div class="panel-title">{{ t('links') }}</div>
            <button v-if="project.issues_url" class="frow" @click="openUrl(project.issues_url)"><Bug :size="15" />{{ t('linkIssues') }}</button>
            <button v-if="project.source_url" class="frow" @click="openUrl(project.source_url)"><Code :size="15" />{{ t('linkSource') }}</button>
            <button v-if="project.wiki_url" class="frow" @click="openUrl(project.wiki_url)"><BookOpen :size="15" />{{ t('linkWiki') }}</button>
            <button v-if="project.discord_url" class="frow" @click="openUrl(project.discord_url)"><MessageCircle :size="15" />{{ t('linkDiscord') }}</button>
          </div>
          <div class="fsec">
            <div class="panel-title">{{ t('details') }}</div>
            <div v-if="project.author" class="detail"><User :size="15" /> {{ project.author }}</div>
            <div v-if="project.license" class="detail"><Scale :size="15" /> {{ project.license.name || project.license.id }}</div>
            <div class="detail"><CalendarDays :size="15" /> {{ t('publishedAt', { date: fmtDate(project.published) }) }}</div>
            <div class="detail"><RefreshCw :size="15" /> {{ t('updatedAt', { rel: fmtRel(project.updated) }) }}</div>
            <button class="frow" style="margin-top:0.5rem" @click="openUrl(`https://modrinth.com/${project.project_type}/${project.slug}`)"><LinkIcon :size="15" />{{ t('openOnModrinth') }}</button>
          </div>
        </template>

      </aside></Transition>
    </div>


    <!-- ============ Control Center · Settings Modal compatibility ============ -->
    <Transition :css="false" @leave="leaveSettingsFrame">
    <ControlCenter v-if="showSettingsModal" native-caption embedded-window v-model:active="settingsTab" v-model:query="settingsQuery" v-model:sidebar-width="settings.controlSidebarWidth" v-model:sidebar-compact="settings.controlSidebarCompact" :settings="settings"
                   :results="settingsResults" :t="t" :lang="lang" :version="appVersion"
                   :logo="tintedLogoUrl || '/logo.png'" :opaque="settings.glassReduceTransparency"
                   @reveal="revealSetting" @close="closeSettings" @changelog="openAppChangelog(appVersion)">
              <ControlFields :ctx="controlContext" />
    </ControlCenter>
    </Transition>

    <div v-if="commandOpen" class="modal-back pc-stage-overlay" @click.self="commandOpen=false">
      <CommandSurface overlay :resize-label="appWin?compactWindowLabel:''" @resize-window="toggleWindowSize" :items="searchItems" :lookup="searchRemote" :ru="lang==='ru'" :logo="tintedLogoUrl" :commands="centerCommands" :builds="quickBuilds" :recent="tasks.slice(0,4)"
         @choose="chooseSearch" @close="commandOpen=false" @command="id=>{commandOpen=false;runCenterCommand(id)}" @play="id=>{commandOpen=false;play(instById(id))}" @stop="id=>{commandOpen=false;stop(instById(id))}" @logs="id=>openSession(id)" @inspect="id=>{commandOpen=false;selectedId=id;go('instance',{id,tab:'content'})}" @folder="id=>{commandOpen=false;openFolder('instances/'+id)}" @favorite="toggleFavorite"/>
    </div>

    <div v-if="aboutOpen" class="modal-back" @click.self="aboutOpen=false" @keydown.esc.stop.prevent="aboutOpen=false"><section class="modal pc-about-sheet" role="dialog" aria-modal="true" aria-labelledby="pc-about-title">
      <img class="pc-about-brand" :src="tintedLogoUrl || '/logo.png'" alt=""/><h2 id="pc-about-title">Planet Craft</h2><p>{{lang==='ru'?'Лаунчер Minecraft: Java Edition':'Minecraft: Java Edition launcher'}}</p>
      <p v-if="appVersion" class="secondary">{{lang==='ru'?'Версия':'Version'}} {{appVersion}}</p>
      <template v-if="appUpdate">
        <p data-launcher-update-status :data-phase="appUpdatePhase" role="status" aria-live="polite">{{ appUpdateCaption }} · v{{ appUpdate.version }}<template v-if="downloadingAppUpdate&&!verifyingAppUpdate&&appUpdateProgress!==null"> · {{ appUpdateProgress }}%</template></p>
        <progress v-if="downloadingAppUpdate&&!verifyingAppUpdate" data-launcher-update-progress :value="appUpdateProgress===null?undefined:appUpdateProgress" max="100" :aria-label="t('appUpdateDownloading')" style="width:100%;height:.5rem;accent-color:var(--brand)"></progress>
        <p v-if="appUpdate.ready&&!installingAppUpdate" class="secondary small">{{t('appUpdateReadyHint')}}</p>
      </template>
      <div class="about-actions">
        <button v-if="appUpdate" class="btn sm" data-launcher-update-notes @click="openUpdateNotes">{{t('appChangelogTitle')}}</button>
        <button v-else class="btn sm" @click="aboutOpen=false;openAppChangelog(appVersion)">{{lang==='ru'?'История версий':'Release notes'}}</button>
        <button class="btn sm" @click="copyText(exportDiagnosticText(),lang==='ru'?'Диагностика скопирована':'Diagnostics copied')">{{lang==='ru'?'Копировать диагностику':'Copy diagnostics'}}</button>
        <button v-if="appUpdate&&!appUpdate.ready" class="btn sm brand" data-launcher-update-download :disabled="downloadingAppUpdate||installingAppUpdate||preventClose" @click="downloadAppUpdate">{{downloadingAppUpdate?appUpdateCaption:t('appUpdateDownload')}}</button>
        <button v-if="appUpdate?.ready" class="btn sm brand" data-launcher-update-install :disabled="confirmingAppUpdate||installingAppUpdate||preventClose" @click="installAppUpdate">{{installingAppUpdate?appUpdateCaption:t('appUpdateInstall')}}</button>
        <button class="btn sm" @click="aboutOpen=false">{{lang==='ru'?'Закрыть':'Close'}}</button>
      </div>
    </section></div>

    <!-- ============ Account & Skins Modal (Ely.by) ============ -->
    <Transition name="modal">
      <div v-if="showAccountModal" class="modal-back" @click.self="showAccountModal = false">
        <div class="modal" style="width:clamp(24rem, 30vw, 32rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:0.85rem">
            <h2 style="margin:0">{{ t('accountModalTitle') }}</h2>
            <button class="btn quiet icon" :aria-label="t('dismiss')" @click="showAccountModal = false"><X :size="18" /></button>
          </div>
          <div class="pill-group" style="margin-bottom:1rem">
            <button class="pill" :class="{ active: settings.accountType !== 'elyby' }" @click="settings.accountType = 'offline'">{{ t('accountModeOffline') }}</button>
            <button class="pill" :class="{ active: settings.accountType === 'elyby' }" @click="settings.accountType = 'elyby'">{{ t('accountModeElyby') }}</button>
          </div>

          <template v-if="settings.accountType !== 'elyby'">
            <div class="field">
              <label>{{ t('playerOffline') }}</label>
              <input v-model="settings.username" class="input" :placeholder="t('nicknamePlaceholder')" maxlength="16" />
            </div>
            <div class="row gap-3" style="align-items:center;margin-top:0.75rem">
              <div class="skin-preview-box">
                <img v-if="settings.customAvatar" :src="settings.customAvatar" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" />
                <img v-else-if="unavailableAvatar !== offlineAvatarUrl" :key="offlineAvatarUrl" :src="offlineAvatarUrl" alt="" @error="unavailableAvatar = $event.currentTarget.currentSrc" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" />
                <User v-else :size="28" aria-hidden="true" class="secondary" />
              </div>
              <div class="col gap-2" style="display:flex;flex-direction:column;gap:0.4rem">
                <div class="secondary xs">{{ t('customAvatarHint') }}</div>
                <div v-if="settings.customAvatar" class="row gap-2" style="flex-wrap:wrap">
                  <button class="btn quiet sm" @click="resetCustomAvatar()"><RotateCcw :size="14" /> {{ t('resetAvatarBtn') }}</button>
                </div>
              </div>
            </div>
          </template>

          <template v-else>
            <div v-if="settings.elyby?.accessToken" class="col gap-3">
              <div class="row gap-3" style="align-items:center">
                <div class="skin-preview-box">
                  <img v-if="settings.customAvatar" :src="settings.customAvatar" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" />
                  <div v-else-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
                  <User v-else :size="28" class="secondary" />
                </div>
                <div class="grow" style="min-width:0">
                  <div class="contrast xbold truncate" style="font-size:1.1rem">{{ settings.elyby.username }}</div>
                  <div class="secondary xs truncate">Ely.by · {{ settings.elyby.uuid }}</div>
                </div>
              </div>
              <div class="row gap-2" style="flex-wrap:wrap">
                <button class="btn brand sm" @click="openUrl('https://ely.by/skins')"><ExternalLink :size="14" /> {{ t('elybyChangeSkin') }}</button>
                <button v-if="settings.customAvatar" class="btn quiet sm" @click="resetCustomAvatar()"><RotateCcw :size="14" /> {{ t('resetAvatarBtn') }}</button>
                <button class="btn red-soft sm" @click="signOutElyby">{{ t('elybySignOut') }}</button>
              </div>
            </div>
            <div v-else class="col gap-2">
              <div class="secondary xs">{{ t('elybyHint') }}</div>
              <input v-model="elyForm.login" class="input" :placeholder="t('elybyLoginPh')" />
              <input v-model="elyForm.password" type="password" class="input" :placeholder="t('elybyPassPh')" @keydown.enter="doElybyLogin" />
              <input v-model="elyForm.totp" class="input" :placeholder="t('elybyTotpPh')" @keydown.enter="doElybyLogin" />
              <div v-if="elyForm.error" class="xs" style="color:#ff7b7b">{{ elyForm.error }}</div>
              <div class="row space-between gap-2" style="margin-top:0.4rem;flex-wrap:wrap">
                <button class="btn quiet sm" @click="openUrl('https://account.ely.by/register')">{{ t('elybyRegister') }}</button>
                <button class="btn brand" :disabled="elyForm.loading" @click="doElybyLogin">
                  <RefreshCw v-if="elyForm.loading" :size="15" class="spin" />
                  {{ t('elybySignIn') }}
                </button>
              </div>
            </div>
          </template>
        </div>
      </div>
    </Transition>


    <!-- ============ First-launch Nickname Onboarding Fullscreen ============ -->
    <Transition name="modal">
      <div v-if="!settings.onboarded" class="onboard-screen">
        <div class="onboard-card">
          <div class="row gap-3" style="align-items:center;margin-bottom:1.1rem">
            <img :src="tintedLogoUrl || '/logo.png'" alt="" style="width:2.75rem;height:2.75rem;border-radius:10px" />
            <div>
              <h2 style="margin:0;font-size:1.3rem">{{ t('onboardTitle') }}</h2>
              <div class="secondary xs">Planet Craft</div>
            </div>
          </div>
          <p class="secondary small" style="margin:0 0 1.25rem">{{ t('onboardDesc') }}</p>
          <div class="field" style="margin-bottom:0.9rem">
            <label>{{ t('onboardNickLabel') }}</label>
            <input v-model="onboardNick" class="input" :placeholder="t('nicknamePlaceholder')" maxlength="16" autofocus @keydown.enter="completeOnboarding" />
          </div>
          <div class="card row space-between" style="padding:0.7rem 0.9rem;margin-bottom:1.25rem;box-shadow:none">
            <span class="secondary xs">{{ t('onboardTagPreview') }}</span>
            <span class="contrast bold">{{ (onboardNick || '').trim().replace(/[^\w\-]/g, '').slice(0, 16) || 'Steve' }}</span>
          </div>
          <button class="btn brand lg" style="width:100%" @click="completeOnboarding">{{ t('onboardStartBtn') }}</button>
        </div>
      </div>
    </Transition>

    <input ref="iconInputRef" type="file" accept="image/*" style="display:none" @change="onIconSelected" />

    <!-- ============ Install Project modal ============ -->
    <Transition name="modal">
      <div v-if="installModal" class="modal-back" @click.self="installModal = null">
        <div class="modal" style="width:clamp(26rem, 34vw, 36rem);max-width:calc(100vw - 2rem)">
          <div class="row" style="justify-content:space-between; margin-bottom:1rem">
            <h2 class="modal-title">{{ t('installProjectTitle') }}</h2>
            <button class="btn quiet icon sm" :aria-label="t('dismiss')" @click="installModal = null"><X :size="18" /></button>
          </div>

          <div class="field">
            <label>{{ t('instTypeLabel') }}</label>
            <div class="pill-group">
              <button class="pill" :class="{ active: installModal.mode === 'existing' }" :disabled="!instances.length" @click="installModal.mode = 'existing'">
                <Check v-if="installModal.mode === 'existing'" :size="14" /> {{ t('instTypeExisting') }}
              </button>
              <button class="pill" :class="{ active: installModal.mode === 'new' }" @click="installModal.mode = 'new'">
                <Check v-if="installModal.mode === 'new'" :size="14" /> {{ t('instTypeNew') }}
              </button>
            </div>
          </div>

          <template v-if="installModal.mode === 'existing'">
            <div class="field">
              <label>{{ t('chooseExistingInst') }}</label>
              <div class="existing-inst-list">
                <button type="button" v-for="inst in instances" :key="inst.id" class="existing-inst-row" :aria-pressed="installModal.existingId===inst.id" :class="{ active: installModal.existingId === inst.id }" @click="installModal.existingId = inst.id">
                  <div class="inst-icon sm" :style="{ background: inst.iconUrl ? 'var(--surface-3)' : colorFor(inst.id), width:'2.2rem', height:'2.2rem', borderRadius:'0.55rem', display:'grid', placeItems:'center', overflow:'hidden', flexShrink:0 }">
                    <img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" />
                    <template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template>
                  </div>
                  <div class="grow" style="min-width:0">
                    <div class="contrast bold truncate">{{ inst.name }}</div>
                    <div class="secondary xs">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                  </div>
                  <Check v-if="installModal.existingId === inst.id" :size="16" class="brand-text" />
                </button>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="inst-icon-picker">
              <div class="inst-icon-box">
                <img v-if="installModal.iconUrlNew" :src="installModal.iconUrlNew" alt="" />
              </div>
              <div class="col gap-2">
                <button class="btn sm" @click="pickIconFile(installModal)"><Upload :size="14" /> {{ t('iconFileBtn') }}</button>
                <button class="btn sm" @click="applyRandomIcon(installModal)"><RefreshCw :size="14" /> {{ t('iconRandomBtn') }}</button>
                <button class="btn sm" style="border:1px solid var(--color-brand)" @click="openIconEditor(installModal)"><Palette :size="14" /> {{ t('iconDecorateBtn') }}</button>
              </div>
            </div>
            <div class="field">
              <label>{{ t('nameLabel') }}</label>
              <input v-model="installModal.name" class="input" :placeholder="t('myInstanceDefault')" />
            </div>
            <div class="field">
              <label>{{ t('loader') }}</label>
              <div class="pill-group">
                <button v-for="l in installModal.supportedLoaders" :key="l" class="pill" :class="{ active: installModal.loader === l }" @click="installModal.loader = l">
                  <Check v-if="installModal.loader === l" :size="14" /> {{ loaderName(l) }}
                </button>
              </div>
            </div>
            <div class="field">
              <label>{{ t('gameVersion') }}</label>
              <div class="ver-dropdown" data-version-picker="install">
                <div class="input-icon">
                  <Search :size="15" aria-hidden="true" />
                  <input v-model="installVerQuery" class="input" :aria-label="t('gameVersion')" :placeholder="installModal.version || t('searchVersionPh')" @focus="openVersionPicker('install')" @input="openVersionPicker('install')" />
                  <button type="button" class="btn quiet icon sm" style="position:absolute; right:0.35rem" :aria-label="t('gameVersion')" :aria-expanded="installVerOpen" aria-controls="install-version-options" @click="toggleVersionPicker('install')"><ChevronDown :size="16" /></button>
                </div>
                <div v-if="installVerOpen" id="install-version-options" class="ver-dropdown-list"><FloatingGlassPlane/>
                  <div v-if="!installFilteredVers.length" class="secondary xs" style="padding:0.5rem">{{ t('noVersionsMatch') }}</div>
                  <button v-for="v in installFilteredVers.slice(0, 80)" :key="v" class="ver-dropdown-item" :class="{ active: installModal.version === v }" @click="installModal.version = v; closeVersionPicker('install',true,true)">
                    <span>{{ v }}</span>
                    <Check v-if="installModal.version === v" :size="14" />
                  </button>
                </div>
              </div>
            </div>
          </template>

          <div class="ux-status" role="status">
            <strong v-if="installTarget">{{installTarget.name}} · {{installTarget.version}} / {{loaderName(installTarget.loader)}}</strong>
            <span v-if="installDuplicate">{{ux('Уже установлено','Already installed')}} · {{installTarget.installedFiles[installModal.slug]}}</span>
            <button v-else-if="installModal.failed" class="btn sm" @click="checkInstallReleases(installModal)">{{ux('Версии недоступны. Повторить','Releases unavailable. Retry')}}</button>
            <span v-else-if="!installModal.releases">{{ux('Проверяем совместимость…','Checking compatibility…')}}</span>
            <span v-else-if="installCandidate">{{ux('Совместимо','Compatible')}} · {{installationNotes(installCandidate)}}</span>
            <span v-else>{{ux('Нет подходящей версии','No matching release')}}</span>
          </div>
          <div class="row" style="justify-content:flex-end; gap:0.6rem; margin-top:1.25rem">
            <button class="btn" @click="installModal = null"><X :size="16" /> {{ t('cancel') }}</button>
            <button class="btn brand" :disabled="installDuplicate||!installCandidate" @click="confirmInstallModal"><Download :size="16" /> {{ t('install') }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Icon Editor modal ============ -->
    <Transition name="modal">
      <div v-if="iconEditor" class="modal-back" style="z-index:1100" @click.self="iconEditor = null">
        <div class="modal" style="width:44rem; max-width:94vw">
          <div class="row" style="justify-content:space-between; margin-bottom:1rem">
            <h2 class="modal-title">{{ t('iconEditorTitle') }}</h2>
            <button class="btn quiet icon sm" :aria-label="t('dismiss')" @click="iconEditor = null"><X :size="18" /></button>
          </div>

          <div class="icon-editor-layout">
            <div class="icon-editor-left">
              <div class="icon-editor-preview" :style="{ background: iconEditorBg.css }">
                <img :src="iconEditorGlyph.src" alt="" />
              </div>
              <div class="icon-editor-sizes">
                <div class="icon-size-box" style="width:2.5rem; height:2.5rem" :style="{ background: iconEditorBg.css }">
                  <img :src="iconEditorGlyph.src" alt="" />
                </div>
                <div class="icon-size-box" style="width:1.75rem; height:1.75rem" :style="{ background: iconEditorBg.css }">
                  <img :src="iconEditorGlyph.src" alt="" />
                </div>
                <div class="icon-size-box" style="width:1.15rem; height:1.15rem; border-radius:0.3rem" :style="{ background: iconEditorBg.css }">
                  <img :src="iconEditorGlyph.src" alt="" />
                </div>
              </div>
              <button class="btn sm" style="width:100%" @click="randomizeIconEditor"><RefreshCw :size="14" /> {{ t('iconRandomBtn') }}</button>
            </div>

            <div class="col gap-3" style="min-width:0">
              <div>
                <div class="contrast bold small" style="margin-bottom:0.5rem">{{ t('iconBgLabel') }}</div>
                <div class="icon-bg-strip">
                  <button v-for="bg in ICON_BACKGROUNDS" :key="bg.id" class="icon-bg-swatch" :aria-label="(lang==='ru'?'Фон: ':'Background: ')+bg.id" :aria-pressed="iconEditor.bgId===bg.id" :class="{ active: iconEditor.bgId === bg.id }" :style="{ background: bg.css }" @click="iconEditor.bgId = bg.id">
                    <span v-if="iconEditor.bgId === bg.id" class="icon-check-badge"><Check :size="11" /></span>
                  </button>
                </div>
              </div>

              <div>
                <div class="contrast bold small" style="margin-bottom:0.5rem">{{ t('iconGlyphLabel') }}</div>
                <div class="icon-glyph-grid">
                  <button v-for="g in ICON_GLYPHS" :key="g.id" class="icon-glyph-btn" :aria-label="t('iconGlyphLabel')+': '+g.id" :aria-pressed="iconEditor.glyphId===g.id" :class="{ active: iconEditor.glyphId === g.id }" @click="iconEditor.glyphId = g.id">
                    <img :src="g.src" alt="" />
                    <span v-if="iconEditor.glyphId === g.id" class="icon-check-badge"><Check :size="11" /></span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="row space-between" style="margin-top:1.25rem; flex-wrap:wrap; gap:0.75rem">
            <div class="row gap-2 secondary xs"><Info :size="15" style="color:#4f9cff" /> {{ t('iconEditorHint') }}</div>
            <div class="row gap-2">
              <button class="btn" @click="iconEditor = null"><X :size="16" /> {{ t('cancel') }}</button>
              <button class="btn brand" @click="saveIconEditor"><Check :size="16" /> {{ t('saveIconBtn') }}</button>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Create modal ============ -->
    <Transition name="modal" :css="!createQuickMode" v-on="createQuickMode?{enter:enterQuickCreate,leave:leaveQuickCreate}:{}">
      <div v-if="showCreate" class="modal-back" @click.self="showCreate = false">
        <div class="modal pc-create-panel" role="dialog" aria-modal="true" :aria-label="t('createModalTitle')" style="width:clamp(27rem, 35vw, 37rem);max-width:calc(100vw - 2rem)">
          <input ref="mrpackInputRef" type="file" accept=".mrpack" style="display:none" @change="onLocalMrpack" />
          <div class="row" style="justify-content:space-between; margin-bottom:1rem">
            <h2 class="modal-title">{{ t('createModalTitle') }}</h2>
            <button class="btn quiet icon sm" :aria-label="t('dismiss')" @click="showCreate = false"><X :size="18" /></button>
          </div>

          <template v-if="createStep === 'menu'">
            <div class="bold small contrast" style="margin-bottom:0.4rem">{{ t('createSearchTitle') }}</div>
            <div class="create-search-wrap">
              <div class="row gap-2">
                <div class="input-icon grow">
                  <Search :size="16" />
                  <input v-model="createSearch" class="input" :placeholder="t('createSearchPlaceholder')" @keydown.enter="submitCreateSearch" />
                  <button v-if="createSearch" class="input-clear" :aria-label="lang==='ru'?'Очистить поиск':'Clear search'" @click="createSearch = ''"><X :size="14" /></button>
                </div>
                <button class="btn brand sm" :disabled="!createSearch.trim()" @click="runCreateSearch()">
                  <Search :size="14" />
                </button>
              </div>
              <div v-if="createSearch.trim()" class="create-search-results">
                <div v-if="createSearchLoading" class="row gap-2 secondary small" style="padding:0.65rem 0.75rem">
                  <RefreshCw :size="14" class="spin" /> {{ lang === 'ru' ? 'Поиск...' : 'Searching...' }}
                </div>
                <div v-else-if="createSearchError" role="status" class="pc-create-note">{{lang==='ru'?'Каталог недоступен. Повторите поиск позже или создайте локальную сборку.':'Catalog unavailable. Try again later or create a local instance.'}}</div>
                <div v-else-if="!createSearchResults.length" class="secondary small" style="padding:0.65rem 0.75rem">
                  {{ lang === 'ru' ? 'Ничего не найдено' : 'Nothing found' }}
                </div>
                <template v-else>
                  <div v-for="h in createSearchResults" :key="h.slug" class="create-search-row" tabindex="0" role="group" @keydown.enter.self="showCreate=false;openProject(h.slug)" @click="showCreate = false; openProject(h.slug, h.project_type || 'mod')">
                    <img v-if="h.icon_url" :src="h.icon_url" alt="" class="create-search-ico" />
                    <div v-else class="create-search-ico ph"><Box :size="16" /></div>
                    <div class="grow" style="min-width:0">
                      <div class="row gap-1" style="align-items:center">
                        <span class="contrast bold small truncate">{{ h.title }}</span>
                        <span class="tag xs" style="padding:0.08rem 0.4rem;font-size:0.68rem">{{ h.project_type === 'modpack' ? (lang === 'ru' ? 'Сборка' : 'Modpack') : h.project_type === 'resourcepack' ? (lang === 'ru' ? 'Ресурспак' : 'Resource Pack') : h.project_type === 'shader' ? (lang === 'ru' ? 'Шейдер' : 'Shader') : h.project_type === 'datapack' ? (lang === 'ru' ? 'Датапак' : 'Datapack') : (lang === 'ru' ? 'Мод' : 'Mod') }}</span>
                      </div>
                      <div class="secondary xs truncate">{{ h.author }} · {{ fmtCount(h.downloads) }}</div>
                    </div>
                    <button v-if="h.project_type === 'modpack'" class="btn brand sm" :disabled="installing.includes(h.slug)" @click.stop="showCreate = false; openModpackInstall(h.slug, h.title, null, h.icon_url || '')">
                      {{ t('installModpack') }}
                    </button>
                    <button v-else-if="targetInstance" class="btn brand sm" :disabled="installing.includes(h.slug)" @click.stop="showCreate = false; onInstallClick(h.slug, h.project_type || 'mod', h.title, h.icon_url || '')">
                      {{ t('install') }}
                    </button>
                  </div>
                  <button class="btn quiet sm" style="width:100%;justify-content:center;margin-top:0.25rem" @click="submitCreateSearch">
                    {{ lang === 'ru' ? 'Открыть все результаты в каталоге' : 'Open all results in catalog' }}
                  </button>
                </template>
              </div>
            </div>
            <div class="create-divider"><span>{{ t('orDivider') }}</span></div>
            <div class="bold small contrast" style="margin-bottom:0.6rem">{{ t('chooseInstanceType') }}</div>
            <div class="col gap-2">
              <button class="create-opt" @click="beginCustom('vanilla')">
                <span class="create-opt-ico"><Play :size="20"/></span>
                <span class="grow" style="text-align:left"><strong>{{ux('Обычный Minecraft','Standard Minecraft')}}</strong>
                <div class="secondary xs">{{ux('Без модов · последний стабильный выпуск','No mods · latest stable release')}}</div></span>
              </button>
              <button class="create-opt" @click="beginCustom('fabric')">
                <span class="create-opt-ico"><Box :size="20" /></span>
                <span class="grow" style="text-align:left">
                  <div class="contrast bold">{{ux('Minecraft с модами','Minecraft with mods')}}</div>
                  <div class="secondary xs">{{t('typeCustom')}} · Fabric, Forge, NeoForge</div>
                </span>
              </button>
              <button class="create-opt" @click="showCreate = false; openBrowse(null, 'modpack')">
                <span class="create-opt-ico"><Compass :size="20" /></span>
                <span class="grow" style="text-align:left">
                  <div class="contrast bold">{{ t('typeFromMod') }}</div>
                  <div class="secondary xs">{{ t('typeFromModDesc') }}</div>
                </span>
              </button>
              <button class="create-opt" @click="mrpackInputRef?.click()">
                <span class="create-opt-ico"><Upload :size="20" /></span>
                <span class="grow" style="text-align:left">
                  <div class="contrast bold">{{ t('typeUpload') }}</div>
                  <div class="secondary xs">{{ t('typeUploadDesc') }}</div>
                </span>
              </button>
              <button class="create-opt" @click="createStep = 'share'">
                <span class="create-opt-ico"><LinkIcon :size="20" /></span>
                <span class="grow" style="text-align:left">
                  <div class="contrast bold">{{ t('typeShare') }}</div>
                  <div class="secondary xs">{{ t('typeShareDesc') }}</div>
                </span>
              </button>
              <button class="create-opt" @click="openImportStep">
                <span class="create-opt-ico"><FolderInput :size="20" /></span>
                <span class="grow" style="text-align:left">
                  <div class="contrast bold">{{ t('typeImport') }}</div>
                  <div class="secondary xs">{{ t('typeImportDesc') }}</div>
                </span>
              </button>
            </div>
          </template>

          <template v-else-if="createStep === 'share'">
            <div class="field">
              <label>{{ t('typeShare') }}</label>
              <textarea v-model="shareInput" class="input selectable" rows="4" style="height:auto; padding:0.6rem 0.75rem; resize:none" :placeholder="t('shareInputPlaceholder')"></textarea>
            </div>
            <div class="row gap-2 ux-pinned" style="justify-content:flex-end">
              <button class="btn" @click="createStep = 'menu'"><ChevronLeft :size="16" /> {{ t('backBtn') }}</button>
              <button class="btn brand" :disabled="!shareInput.trim() || shareBusy" @click="importShareCode"><Download :size="16" /> {{ t('shareImportBtn') }}</button>
            </div>
          </template>

          <template v-else-if="createStep === 'import'">
            <div class="field"><label>{{ t('importDirTitle') }}</label><input v-model="importDirPath" class="input" :placeholder="t('importDirPlaceholder')" />
              <div class="secondary xs" style="margin-top:0.35rem">{{ t('importDirHint') }}</div>
            </div>
            <div class="field"><label>{{ t('nameLabel') }}</label><input v-model="newInst.name" class="input" :placeholder="t('myInstanceDefault')" /></div>
            <div class="field">
              <label>{{ t('loader') }}</label>
              <div class="pill-group">
                <button v-for="l in ['vanilla', 'fabric', 'forge', 'forgeoptifine', 'neoforge', 'quilt', 'optifine']" :key="l" class="pill" :class="{ active: newInst.loader === l }" @click="newInst.loader = l; onLoaderChange(newInst)">{{ loaderName(l) }}</button>
              </div>
            </div>
            <div class="field">
              <label>{{ t('gameVersion') }}</label>
              <select v-model="newInst.version" class="input" :disabled="loadingVersions">
                <option v-for="v in releaseVersions" :key="v" :value="v">{{ v }}</option>
              </select>
            </div>
            <div class="ux-status" role="status">{{versionNotice}}
              <button v-if="mcError||mcSource?.loaderDate||mcSource?.manifestDate" class="btn sm" @click="onLoaderChange(newInst)">{{ux('Повторить','Retry')}}</button>
            </div>
            <p v-if="newInst.name.trim()&&instances.some(i=>i.name.toLowerCase()===newInst.name.trim().toLowerCase())" class="pc-create-note">{{ux('Имя уже используется. Будет создана отдельная сборка.','Name in use. A separate instance will be created.')}}</p>
            <div class="row space-between ux-pinned">
              <button class="btn" @click="createStep = 'menu'"><ChevronLeft :size="16" /> {{ t('backBtn') }}</button>
              <div class="row gap-2">
                <button class="btn" @click="showCreate = false"><X :size="16" /> {{ t('cancel') }}</button>
                <button class="btn brand" :disabled="!importDirPath.trim()||!verifiedChoice(newInst)" @click="runImportInstance"><FolderInput :size="16" /> {{ t('importBtn') }}</button>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="field"><label>{{ t('nameLabel') }}</label><input v-model="newInst.name" class="input" :placeholder="t('myInstanceDefault')" @keydown.enter="createFromName" /></div>
            <div class="field">
              <label>{{ t('loader') }}</label>
              <div class="pill-group">
                <button v-for="l in ['vanilla', 'fabric', 'forge', 'forgeoptifine', 'neoforge', 'quilt', 'optifine']" :key="l" class="pill" :class="{ active: newInst.loader === l }" @click="newInst.loader = l; onLoaderChange(newInst)">{{ loaderName(l) }}</button>
              </div>
            </div>
            <div class="field">
              <label>{{ t('gameVersion') }}</label>
              <div class="ver-dropdown" data-version-picker="create">
                <div class="input-icon">
                  <Search :size="15" aria-hidden="true" />
                  <input v-model="createVerQuery" class="input" :disabled="loadingVersions" :aria-label="t('gameVersion')" :placeholder="loadingVersions?(lang==='ru'?'Загрузка версий…':'Loading versions…'):(newInst.version || t('searchVersionPh'))" @focus="openVersionPicker('create')" @input="openVersionPicker('create')" />
                  <button type="button" class="btn quiet icon sm" style="position:absolute; right:0.35rem" :aria-label="t('gameVersion')"  :disabled="loadingVersions" :aria-expanded="createVerOpen" aria-controls="create-version-options" @click="toggleVersionPicker('create')"><ChevronDown :size="16" /></button>
                </div>
                <div v-if="createVerOpen" id="create-version-options" class="ver-dropdown-list"><FloatingGlassPlane/>
                  <div v-if="!createFilteredVers.length" class="secondary xs" style="padding:0.5rem">{{ t('noVersionsMatch') }}</div>
                  <button v-for="v in createFilteredVers.slice(0, 80)" :key="v" class="ver-dropdown-item" :class="{ active: newInst.version === v }" @click="newInst.version = v; closeVersionPicker('create',true,true)">
                    <span>{{ v }}</span>
                    <Check v-if="newInst.version === v" :size="14" />
                  </button>
                </div>
              </div>
              <label class="row gap-2 small secondary" style="margin-top:0.5rem;cursor:pointer">
                <input type="checkbox" v-model="showSnapshots"/> {{t('showSnapshots')}}
              </label>
              <p v-if="createValidation" role="alert" class="pc-create-note">{{createValidation}}</p>
            </div>
            <p v-if="newInst.loader!=='vanilla'" class="secondary small">{{ux('Для Sodium выбирайте версию мода под свой загрузчик. Моды для Fabric, Forge и NeoForge не взаимозаменяемы.','Choose the Sodium release for your loader. Fabric, Forge and NeoForge mods are not interchangeable.')}}</p>
            <details class="ux-icon"><summary>{{ux('Настроить иконку','Customize icon')}}</summary>
            <div class="inst-icon-picker">
              <div class="inst-icon-box" :style="{ background: newInst.iconUrl ? 'var(--surface-3)' : colorFor(newInst.name || 'new') }">
                <img v-if="newInst.iconUrl" :src="newInst.iconUrl" alt="" />
                <template v-else>{{ (newInst.name || 'M').charAt(0).toUpperCase() }}</template>
              </div>
              <div class="col gap-2">
                <button class="btn sm" @click="pickIconFile(newInst)"><Upload :size="14" /> {{ t('iconFileBtn') }}</button>
                <button class="btn sm" @click="applyRandomIcon(newInst)"><RefreshCw :size="14" /> {{ t('iconRandomBtn') }}</button>
                <button class="btn sm" style="border:1px solid var(--color-brand)" @click="openIconEditor(newInst)"><Palette :size="14" /> {{ t('iconDecorateBtn') }}</button>
              </div>
            </div>
            </details>
            <div class="ux-status" role="status">{{versionNotice}}
              <button v-if="mcError||mcSource?.loaderDate||mcSource?.manifestDate" class="btn sm" @click="onLoaderChange(newInst)">{{ux('Повторить','Retry')}}</button>
            </div>
            <p v-if="newInst.name.trim()&&instances.some(i=>i.name.toLowerCase()===newInst.name.trim().toLowerCase())" class="pc-create-note">{{ux('Имя уже используется. Будет создана отдельная сборка.','Name in use. A separate instance will be created.')}}</p>
            <div class="row space-between ux-pinned">
              <button class="btn" @click="createStep = 'menu'"><ChevronLeft :size="16" /> {{ t('backBtn') }}</button>
              <div class="row gap-2">
                <button class="btn" @click="showCreate = false"><X :size="16" /> {{ t('cancel') }}</button>
                <button class="btn brand" :disabled="!!createValidation||!verifiedChoice(newInst)" @click="createInstance"><Plus :size="16" /> {{ t('createShort') }}</button>
              </div>
            </div>
          </template>
        </div>
      </div>
    </Transition>

    <!-- ============ Delete confirm ============ -->
    <Transition name="modal">
      <div v-if="confirmDelete" class="modal-back" @click.self="confirmDelete = null">
        <div class="modal" style="width:clamp(23rem, 28vw, 30rem);max-width:calc(100vw - 2rem)">
          <h2 class="modal-title" style="margin-bottom:0.5rem">{{ t('deleteInstModalTitle', { name: confirmDelete.name }) }}</h2>
          <p class="secondary">{{ t('deleteInstModalBody') }}</p>
          <div class="row gap-2" style="justify-content:flex-end; margin-top:1.25rem">
            <button class="btn" @click="confirmDelete = null">{{ t('cancel') }}</button>
            <button class="btn red" :disabled="isBusy" @click="deleteInstance(confirmDelete)"><Trash2 :size="16" /> {{ t('delete') }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="modal">
      <div v-if="confirmUninstall" class="modal-back" @click.self="confirmUninstall = null">
        <div class="modal" style="width:clamp(23rem, 28vw, 30rem);max-width:calc(100vw - 2rem)">
          <h2 class="modal-title" style="margin-bottom:0.5rem">{{ t('uninstallModalTitle', { title: confirmUninstall.title }) }}</h2>
          <p class="secondary">{{ t('uninstallModalBody', { inst: confirmUninstall.instName }) }} {{ t('recoverContent') }}</p>
          <div class="row gap-2" style="justify-content:flex-end; margin-top:1.25rem">
            <button class="btn" @click="confirmUninstall = null">{{ t('cancel') }}</button>
            <button class="btn red" @click="doUninstall"><Trash2 :size="16" /> {{ t('delete') }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Changelog modal ============ -->
    <Transition name="modal">
      <div v-if="changelogModal" class="modal-back" @click.self="changelogModal = null">
        <div class="modal" style="width:clamp(30rem, 44vw, 46rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:0.5rem; align-items:flex-start">
            <div>
              <h2 class="modal-title">{{ changelogModal.title }}</h2>
              <div class="secondary small" style="margin-top:0.2rem">
                {{ formatUpdateDiff(changelogModal, routeInstance?.version) }}
                <template v-if="changelogModal.date_published"> · {{ t('publishedAt', { date: fmtDate(changelogModal.date_published) }) }}</template>
              </div>
            </div>
            <button class="btn quiet icon sm" @click="changelogModal = null"><X :size="18" /></button>
          </div>
          <div v-if="changelogModal.changelog" class="changelog-body markdown selectable" @click="onBodyClick" v-html="renderMarkdown(changelogModal.changelog)"></div>
          <div v-else class="changelog-body secondary small">{{ t('noChangelog') }}</div>
          <div class="row space-between gap-2" style="margin-top:1rem; flex-wrap:wrap">
            <div class="row gap-2">
              <button class="btn sm" @click="openProject(changelogModal.slug); changelogModal = null">
                <Box :size="14" /> {{ t('openModPage') }}
              </button>
              <button class="btn sm" @click="openUrl(`https://modrinth.com/project/${changelogModal.slug}/version/${changelogModal.new_version_id}`)">
                <ExternalLink :size="14" /> {{ t('openChangelogSite') }}
              </button>
            </div>
            <div class="row gap-2">
              <button class="btn" @click="changelogModal = null">{{ t('close') }}</button>
              <button class="btn brand" :disabled="updatingFiles.includes(changelogModal.old_file)" @click="applyUpdate(changelogModal); changelogModal = null">
                <ArrowUpCircle :size="16" /> {{ t('updateNow') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Launcher Post-Update Changelog modal ============ -->
    <Transition name="modal">
      <div v-if="appChangelogModal" class="modal-back" @click.self="appChangelogModal = null">
        <div class="modal app-cl-modal">
          <div class="row space-between app-cl-head">
            <h2 class="modal-title">{{ t('appChangelogTitle') }}</h2>
            <button class="btn quiet icon sm" @click="appChangelogModal = null"><X :size="18" /></button>
          </div>
          <div v-if="appChangelogModal.loading && !appChangelogModal.releases.length" class="app-cl-scroll row gap-2 secondary small" style="padding:2rem 0">
            <RefreshCw :size="16" class="spin" /> {{ t('appChangelogLoading') }}
          </div>
          <div v-else-if="appChangelogModal.releases.length" class="app-cl-scroll">
            <div v-for="(rel, idx) in appChangelogModal.releases" :key="rel.version + idx" class="app-cl-entry">
              <div class="app-cl-divider">
                <span class="app-cl-pill">
                  <span class="app-cl-ver">{{ rel.version }}</span>
                  <template v-if="rel.date">
                    <span class="app-cl-dot">•</span>
                    <span class="app-cl-date">{{ fmtReleaseDate(rel.date) }}</span>
                  </template>
                </span>
              </div>
              <div v-if="rel.body" class="app-cl-body markdown selectable" @click="onBodyClick" v-html="renderMarkdown(rel.body)"></div>
              <div v-else class="app-cl-body secondary small">{{ t('appChangelogEmpty') }}</div>
            </div>
          </div>
          <div v-else class="app-cl-scroll secondary small" style="padding:1.5rem 0">{{ t('appChangelogEmpty') }}</div>
        </div>
      </div>
    </Transition>

    <!-- ============ Friend Mini-Profile modal ============ -->
    <Transition name="modal">
      <div v-if="activeFriendProfile" class="modal-back" @click.self="friendProfileName = null">
        <div class="modal" role="dialog" aria-modal="true" :aria-label="friendDisplayName(activeFriendProfile)" style="width:clamp(27rem, 35vw, 38rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:1rem">
            <div class="row gap-3" style="min-width:0">
              <div class="friend-ava lg">
                <div v-if="friendElySkin(activeFriendProfile)" class="skin-head-ely" :style="{ backgroundImage: `url(${friendElySkin(activeFriendProfile)})` }"></div>
                <img v-else :src="friendAvatar(activeFriendProfile.name, activeFriendProfile.avatar)" alt="" />
                <span class="friend-dot" :class="{ on: friendsStatus==='online' && activeFriendProfile.online }"></span>
              </div>
              <div style="min-width:0">
                <div class="row gap-2" style="align-items:center;flex-wrap:wrap">
                  <h2 class="modal-title truncate">{{ friendDisplayName(activeFriendProfile) }}</h2>
                  <span class="secondary xs" style="font-weight:600">{{ activeFriendProfile.name }}</span>
                  <span class="tag xs">{{ activeFriendProfile.accountType === 'elyby' ? 'Ely.by' : t('offlineAccount') }}</span>
                </div>
                <div class="xs" :class="friendsStatus==='online' && activeFriendProfile.online && activeFriendProfile.playing ? 'brand-text' : 'secondary'" style="margin-top:0.2rem">
                  {{ friendsStatus!=='online' ? (lang==='ru'?'Статус недоступен':'Status unavailable') : activeFriendProfile.online && activeFriendProfile.playing ? t('friendPlaying', { name: activeFriendProfile.playing }) : activeFriendProfile.online ? t('friendOnline') : (activeFriendProfile.lastSeen ? t('friendLastSeen', { rel: fmtRel(activeFriendProfile.lastSeen) }) : t('friendOffline')) }}
                </div>
                <div v-if="activeFriendProfile.bio" class="secondary xs" style="margin-top:0.25rem">{{ activeFriendProfile.bio }}</div>
              </div>
            </div>
            <button class="btn quiet icon sm" type="button" data-friend-close :aria-label="t('close')" @click="friendProfileName = null"><X :size="18" /></button>
          </div>

          <div class="field">
            <label>{{ t('friendQuickShareTitle') }}</label>
            <div v-if="!instances.length" class="secondary small" style="padding:0.5rem 0">{{ t('friendNoBuildsToSend') }}</div>
            <div v-else class="existing-inst-list" style="max-height:15rem">
              <div v-for="inst in instances" :key="inst.id" class="existing-inst-row">
                <img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" class="existing-inst-ico" />
                <div v-else class="existing-inst-ico ph" :style="{ background: colorFor(inst.id) }">{{ inst.name.charAt(0).toUpperCase() }}</div>
                <div class="grow" style="min-width:0">
                  <div class="contrast bold small truncate">{{ inst.name }}</div>
                  <div class="secondary xs">{{ loaderName(inst.loader) }} {{ inst.version }} · {{ Object.keys(inst.installedFiles || {}).length }}</div>
                </div>
                <span v-if="inst.syncedTo?.includes(activeFriendProfile.name)" class="tag xs" style="color:var(--color-brand)">{{ t('friendSyncedBadge') }}</span>
                <button class="btn brand sm" style="flex-shrink:0" :disabled="friendsStatus!=='online'||!remoteFeatureEnabled('legacyShares')" :title="!remoteFeatureEnabled('legacyShares')?t('remoteFeatureUnavailable'):''" @click="sendBuildToFriend(activeFriendProfile, inst)">
                  <LinkIcon :size="13" /> {{ t('friendSendThisBtn') }}
                </button>
              </div>
            </div>
          </div>

          <div class="row space-between gap-2" style="margin-top:1.15rem">
            <button class="btn red-soft sm" :disabled="friendsStatus!=='online'" @click="() => { const name=activeFriendProfile.name; if(sendSocialAction({t:'remove',name})){removeCachedFriend(name);friendProfileName=null} }">
              <Trash2 :size="14" /> {{ t('friendRemove') }}
            </button>
            <button class="btn" @click="friendProfileName = null">{{ t('close') }}</button>
          </div>
        </div>
      </div>
    </Transition>


    <!-- ============ Shader Version Mismatch Warning Modal ============ -->
    <Transition name="modal">
      <div v-if="shaderWarnModal" class="modal-back" @click.self="shaderWarnModal = null">
        <div class="modal" style="width:clamp(24rem, 30vw, 32rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:0.6rem">
            <h2 class="modal-title row gap-2"><AlertCircle :size="18" style="color:#f5a64b" /> {{ t('shaderMismatchTitle') }}</h2>
            <button class="btn quiet icon sm" @click="shaderWarnModal = null"><X :size="18" /></button>
          </div>
          <p class="secondary small" style="margin:0 0 1.15rem">
            {{ t('shaderMismatchDesc', { title: shaderWarnModal.title, version: shaderWarnModal.inst?.version || '' }) }}
          </p>
          <div class="row space-between gap-2">
            <button class="btn" @click="shaderWarnModal = null">{{ t('cancelBtn') }}</button>
            <button class="btn brand" @click="(() => { const s = shaderWarnModal; shaderWarnModal = null; installProject(s.slug, s.type, s.title, s.iconUrl, s.inst, { ...(s.opts || {}), ignoreVersion: true }); })()">
              {{ t('shaderMismatchConfirm') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Pre-launch Missing Dependencies modal ============ -->
    <Transition name="modal">
      <div v-if="preLaunchDepsModal" class="modal-back" @click.self="preLaunchDepsModal = null">
        <div class="modal" style="width:clamp(28rem, 40vw, 44rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:0.6rem">
            <h2 class="modal-title row gap-2"><AlertCircle :size="18" style="color:#f5a64b" /> {{ t('preLaunchDepsTitle') }}</h2>
            <button class="btn quiet icon sm" @click="preLaunchDepsModal = null"><X :size="18" /></button>
          </div>
          <p class="secondary small" style="margin-bottom:0.85rem">{{ t('preLaunchDepsDesc', { name: preLaunchDepsModal.inst.name }) }}</p>
          <div class="existing-inst-list">
            <div v-for="d in preLaunchDepsModal.deps" :key="d.slug" class="existing-inst-row" style="cursor:default">
              <img v-if="d.icon_url" :src="d.icon_url" alt="" class="existing-inst-ico" />
              <div v-else class="existing-inst-ico ph"><Box :size="15" /></div>
              <div class="grow" style="min-width:0">
                <div class="contrast bold small truncate">{{ d.title }}</div>
                <div class="secondary xs truncate">{{ d.required_by?.join(', ') || d.slug }}</div>
              </div>
            </div>
          </div>
          <div class="row space-between gap-2" style="margin-top:1.15rem;flex-wrap:wrap">
            <button class="btn sm compact-action-btn" :disabled="preLaunchInstalling" @click="(() => { const m = preLaunchDepsModal; preLaunchDepsModal = null; play(m.inst, m.serverOverride, true); })()">
              {{ t('launchAnyway') }}
            </button>
            <div class="row gap-2" style="flex-wrap:wrap">
              <button class="btn sm compact-action-btn" :disabled="preLaunchInstalling" @click="preLaunchDepsModal = null">{{ t('cancel') }}</button>
              <button class="btn brand sm compact-action-btn" :disabled="preLaunchInstalling" @click="installPreLaunchDepsAndPlay">
                <RefreshCw v-if="preLaunchInstalling" :size="14" class="spin" />
                <Download v-else :size="14" />
                {{ t('installAndPlay') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Pinned Server Quick-Launch modal ============ -->
    <Transition name="modal">
      <div v-if="activeServerModal" class="modal-back" @click.self="activeServerModal = null">
        <div class="modal" style="width:clamp(26rem, 32vw, 34rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:1rem">
            <div class="row gap-3" style="min-width:0">
              <img v-if="activeServerModal.iconUrl" :src="activeServerModal.iconUrl" alt="" class="task-ico" style="width:2.75rem;height:2.75rem;border-radius:10px" />
              <div v-else class="task-ico ph" style="width:2.75rem;height:2.75rem;border-radius:10px;font-weight:800" :style="{ background: colorFor(activeServerModal.id) }">{{ activeServerModal.title.charAt(0).toUpperCase() }}</div>
              <div style="min-width:0">
                <h2 class="modal-title truncate">{{ activeServerModal.title }}</h2>
                <div class="row gap-2 small secondary" style="margin-top:0.15rem; flex-wrap:wrap">
                  <span class="truncate">{{ activeServerModal.address }}</span>
                  <button class="btn quiet icon sm" :title="t('copyIpBtn')" @click="copyServerIp(activeServerModal.address)"><Copy :size="13" /></button>
                  <span v-if="serverMeta[activeServerModal.slug]?.online != null" class="srv-online" style="font-size:0.78rem">
                    <span class="srv-dot"></span>
                    {{ serverMeta[activeServerModal.slug].online.toLocaleString('ru-RU') }}
                    <template v-if="serverMeta[activeServerModal.slug]?.latencyMs != null"> · {{ serverMeta[activeServerModal.slug].latencyMs }} {{ t('msUnit') }}</template>
                  </span>
                </div>
              </div>
            </div>
            <button class="btn quiet icon sm" @click="activeServerModal = null"><X :size="18" /></button>
          </div>

          <div class="field">
            <label>{{ t('serverSelectInstance') }}</label>
            <div v-if="!instances.length" class="secondary small" style="padding:0.5rem 0">{{ t('serverNoInstance') }}</div>
            <div v-else class="existing-inst-list">
              <button type="button" v-for="inst in instances" :key="inst.id" class="existing-inst-row" :aria-pressed="activeServerModal.instanceId===inst.id"
                   :class="{ active: activeServerModal.instanceId === inst.id }"
                   @click="activeServerModal.instanceId = inst.id">
                <img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" class="existing-inst-ico" />
                <div v-else class="existing-inst-ico ph" :style="{ background: colorFor(inst.id) }">{{ inst.name.charAt(0).toUpperCase() }}</div>
                <div class="grow" style="min-width:0">
                  <div class="contrast bold small truncate">{{ inst.name }}</div>
                  <div class="secondary xs">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                </div>
                <Check v-if="activeServerModal.instanceId === inst.id" :size="16" class="brand-text" />
              </button>
            </div>
          </div>

          <div class="row space-between gap-2" style="margin-top:1.25rem">
            <button class="btn red-soft sm" @click="unpinServer(activeServerModal.id)">
              <Trash2 :size="14" /> {{ t('unpinServer') }}
            </button>
            <div class="row gap-2">
              <button v-if="activeServerModal.instanceId && isRunning(activeServerModal.instanceId)" class="btn red" @click="stop(instById(activeServerModal.instanceId))">
                <Square :size="14" fill="currentColor" /> {{ t('stop') }}
              </button>
              <button v-else class="btn brand" :disabled="!activeServerModal.instanceId || !instById(activeServerModal.instanceId)" @click="launchPinnedServer(activeServerModal)">
                <Play :size="16" /> {{ t('play') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Modpack Install Choice modal ============ -->
    <Transition name="modal">
      <div v-if="modpackInstallModal" class="modal-back" @click.self="modpackInstallModal = null">
        <div class="modal" style="width:clamp(26rem, 34vw, 35rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:0.75rem">
            <div class="row gap-2" style="min-width:0;align-items:center">
              <img v-if="modpackInstallModal.iconUrl" :src="modpackInstallModal.iconUrl" alt="" class="existing-inst-ico" />
              <div v-else class="existing-inst-ico ph"><Package :size="16" /></div>
              <div class="grow" style="min-width:0">
                <h2 class="modal-title truncate" style="font-size:1.1rem">{{ modpackInstallModal.title }}</h2>
                <div class="secondary xs">{{ lang === 'ru' ? 'Установка готовой сборки' : 'Install modpack' }}</div>
              </div>
            </div>
            <button class="btn quiet icon sm" @click="modpackInstallModal = null"><X :size="18" /></button>
          </div>

          <div class="field" style="margin-bottom:0.85rem">
            <label class="small">{{ lang === 'ru' ? 'Версия сборки' : 'Modpack version' }}</label>
            <div v-if="modpackInstallModal.loading" class="row gap-2 secondary small" style="padding:0.45rem 0">
              <RefreshCw :size="14" class="spin" /> {{ lang === 'ru' ? 'Поиск подходящей версии...' : 'Finding matching version...' }}
            </div>
            <select v-else v-model="modpackInstallModal.versionId" class="input">
              <option v-for="v in modpackInstallModal.versions" :key="v.id" :value="v.id">
                {{ v.version_number }} · {{ (v.game_versions || []).slice(0, 2).join(', ') }} {{ v.loaders?.length ? `(${v.loaders.join(', ')})` : '' }}
              </option>
            </select>
          </div>

          <div class="field" style="margin-bottom:0.25rem">
            <label class="small">{{ lang === 'ru' ? 'Куда установить' : 'Destination' }}</label>
            <div class="col gap-2">
              <button
                v-if="targetInstance"
                type="button"
                class="mp-dest-opt"
                :class="{ active: modpackInstallModal.mode === 'existing' }"
                @click="modpackInstallModal.mode = 'existing'; modpackInstallModal.targetId = targetInstance.id"
              >
                <FolderInput :size="17" class="brand-text" style="flex-shrink:0" />
                <div class="grow" style="min-width:0;text-align:left">
                  <div class="contrast bold small truncate">{{ lang === 'ru' ? `В сборку «${targetInstance.name}»` : `Into «${targetInstance.name}»` }}</div>
                  <div class="secondary xs">{{ loaderName(targetInstance.loader) }} {{ targetInstance.version }}</div>
                </div>
                <span class="theme-radio" :class="{ checked: modpackInstallModal.mode === 'existing' }"></span>
              </button>
              <button
                type="button"
                class="mp-dest-opt"
                :class="{ active: modpackInstallModal.mode === 'new' }"
                @click="modpackInstallModal.mode = 'new'"
              >
                <Plus :size="17" class="brand-text" style="flex-shrink:0" />
                <div class="grow" style="min-width:0;text-align:left">
                  <div class="contrast bold small">{{ lang === 'ru' ? 'Создать новую сборку' : 'Create new instance' }}</div>
                  <div class="secondary xs">{{ lang === 'ru' ? 'Отдельная папка с нужным загрузчиком и версией' : 'Separate instance with its own loader & version' }}</div>
                </div>
                <span class="theme-radio" :class="{ checked: modpackInstallModal.mode === 'new' }"></span>
              </button>
            </div>
          </div>

          <div class="row space-between gap-2" style="margin-top:1.1rem;justify-content:flex-end">
            <button class="btn sm compact-action-btn" @click="modpackInstallModal = null">{{ t('cancel') }}</button>
            <button class="btn brand sm compact-action-btn" :disabled="modpackInstallModal.loading || (!modpackInstallModal.versionId && modpackInstallModal.versions.length > 0)" @click="confirmModpackInstall">
              <Download :size="14" /> {{ t('install') }}
            </button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="modal">
      <div v-if="rollbackTarget" class="modal-back" @click.self="rollbackTarget = null">
        <div class="modal">
          <h2 class="modal-title">{{ t('rollbackMods') }}</h2>
          <p class="secondary">{{ t('rollbackModsConfirm') }}</p>
          <div class="row gap-2">
            <button class="btn" @click="rollbackTarget = null">{{ t('cancel') }}</button>
            <button class="btn brand" @click="restoreMods">{{ t('rollbackMods') }}</button>
          </div>
        </div>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="liveHistory" class="modal-back" @click.self="liveHistory = null">
        <div class="modal" data-live-history-dialog role="dialog" aria-modal="true" aria-labelledby="live-history-title" style="width:min(36rem, 95vw)">
          <div class="row space-between">
            <h2 class="modal-title" id="live-history-title">{{ t('liveHistory') }}</h2>
            <button class="btn quiet icon" :title="t('cancel')" @click="liveHistory = null"><X :size="18" /></button>
          </div>
          <p v-if="liveHistory.busy" role="status">{{ t('liveApplying') }}</p>
          <p v-if="liveHistory.error" class="target-banner warn" role="alert">{{ liveHistory.error }}</p>
          <button v-if="liveHistory.error && !liveHistory.busy" class="btn sm" @click="openLiveHistory(liveHistory.inst)">{{ t('liveRetry') }}</button>
          <div class="col gap-2" style="margin-top:.75rem;overflow:auto">
            <p v-if="!liveHistory.busy && !liveHistory.error && !liveHistory.entries.length" class="secondary">{{ t('liveHistoryEmpty') }}</p>
            <div v-for="entry in liveHistory.entries" :key="entry.revision" class="content-row">
              <div class="grow">
                <strong>#{{ entry.revision }}</strong>
                <span v-if="entry.revision === liveHistory.head" class="tag">{{ t('liveLatest') }}</span>
                <div class="secondary small">
                  {{ [entry.author, entry.timestamp && new Date(entry.timestamp).toLocaleString(), entry.bytes && fmtSize(entry.bytes)].filter(Boolean).join(' · ') }}
                </div>
                <div v-if="entry.rolledBackFrom" class="secondary small">{{ t('liveFromRevision', { revision: entry.rolledBackFrom }) }}</div>
              </div>
              <button v-if="entry.revision !== liveHistory.head && liveHistory.role === 'owner' && !liveHistory.inst.liveReviewRequired" class="btn sm"
                      :disabled="liveHistory.busy" @click="liveHistory.selected = entry.revision">{{ t('liveRestore') }}</button>
            </div>
          </div>
          <div v-if="liveHistory.selected" class="col gap-2" style="margin-top:.75rem">
            <p>{{ t('liveRollbackConfirm', { revision: liveHistory.selected }) }}</p>
            <div class="row gap-2">
              <button class="btn" :disabled="liveHistory.busy" @click="liveHistory.selected = null">{{ t('cancel') }}</button>
              <button class="btn brand" :disabled="liveHistory.busy" @click="rollbackLiveHistory">{{ t('liveRestore') }}</button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="discardLiveChanges" class="modal-back" @click.self="discardLiveChanges = null">
        <div class="modal">
          <h2 class="modal-title">{{ t(discardLiveChanges.liveReviewRequired?'liveModeApplyRemote':'liveDiscard') }}</h2>
          <p>{{discardLiveChanges.name}} · {{ux('На ПК','Local')}} r{{discardLiveChanges.livePack.revision}} · {{discardLiveChanges.version}} / {{loaderName(discardLiveChanges.loader)}}</p>
          <p v-if="liveViews[discardLiveChanges.livePack.id]">{{ux('На сервере','Server')}} r{{liveViews[discardLiveChanges.livePack.id].revision}} · {{liveViews[discardLiveChanges.livePack.id].version}} / {{loaderName(liveViews[discardLiveChanges.livePack.id].loader)}}</p>
          <p>{{ t(discardLiveChanges.liveReviewRequired?'liveModeApplyConfirm':'liveDiscardConfirm') }}</p>
          <button class="btn" @click="discardLiveChanges = null">{{ t('cancel') }}</button>
          <button class="btn brand" @click="syncLivePack(discardLiveChanges, true, true,'reconcile'); discardLiveChanges = null">{{ t(discardLiveChanges.liveReviewRequired?'liveModeApplyRemote':'liveSync') }}</button>
        </div>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="liveApplyCount" class="modal-back" role="status">
        <div class="modal"><RefreshCw :size="16" class="spin" /> {{ t('liveApplying') }}</div>
      </div>
    </Transition>
    <Transition name="modal">
      <div v-if="modOperation" class="modal-back" role="status">
        <div class="modal">
          <div class="row gap-2"><RefreshCw :size="16" class="spin" /> {{ t('modOperationInProgress') }}</div>
        </div>
      </div>
    </Transition>

    <!-- ============ Update Preview modal ============ -->
    <Transition name="modal">
      <div v-if="updatePreviewModal" class="modal-back" @click.self="updatePreviewModal = null">
        <div class="modal" style="width:clamp(29rem, 42vw, 46rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:0.75rem">
            <h2 class="modal-title">{{ t('updatePreviewTitle') }}</h2>
            <button class="btn quiet icon sm" @click="updatePreviewModal = null"><X :size="18" /></button>
          </div>
          <div class="existing-inst-list">
            <label v-for="u in updatePreviewModal.items" :key="u.old_file" class="existing-inst-row" style="cursor:pointer">
              <input type="checkbox" v-model="u.selected" style="accent-color:var(--color-brand)" />
              <img v-if="u.icon_url || iconForFile(u.old_file)" :src="u.icon_url || iconForFile(u.old_file)" alt="" class="existing-inst-ico" />
              <div v-else class="existing-inst-ico ph"><Box :size="15" /></div>
              <div class="grow" style="min-width:0">
                <div class="contrast bold small truncate">{{ u.title }}</div>
                <div class="secondary xs truncate">{{ formatUpdateDiff(u, updatePreviewModal.inst.version) }}</div>
              </div>
            </label>
          </div>
          <label class="row gap-2 small" style="margin-top:.75rem">
            <input type="checkbox" v-model="updatePreviewModal.backup" :disabled="!!backingUpWorld" /> {{ backupScope }}
          </label>
          <div class="row space-between gap-2" style="margin-top:1.1rem;flex-wrap:wrap">
            <button class="btn sm quiet compact-action-btn" @click="(() => { const all = updatePreviewModal.items.every(x => x.selected); updatePreviewModal.items.forEach(x => x.selected = !all); })()">
              {{ updatePreviewModal.items.every(x => x.selected) ? t('deselectAll') : t('selectAll') }}
            </button>
            <div class="row gap-2" style="flex-wrap:wrap">
              <button class="btn sm compact-action-btn" @click="updatePreviewModal = null">{{ t('cancel') }}</button>
              <button class="btn brand sm compact-action-btn" :disabled="!!backingUpWorld || !updatePreviewModal.items.some(x => x.selected)" @click="confirmUpdateSelected">
                <ArrowUpCircle :size="14" /> {{ t('updateSelected', { n: updatePreviewModal.items.filter(x => x.selected).length }) }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Screenshot lightbox ============ -->
    <Transition name="modal">
      <ShotMorphViewer v-if="lightboxShot" :shot="lightboxShot" :items="screenshotsList" :lang="lang"
        :motion="effectiveMotionMode" :paused="effectsPaused" @select="lightboxShot=$event" @close="lightboxShot=null" />
    </Transition>

    <!-- ============ Toasts ============ -->
    <div v-if="safety || hydrationError" class="modal-back safety-layer" @click.self="safety && decide(false)">
      <DialogSheet alert labelledby="safety-message">
        <p id="safety-message">{{ rootUnavailable ? t('rootUnavailable') : hydrationError ? t('hydrateFailed', { error: hydrationError }) : safety.message }}</p>
        <div v-if="rootUnavailable&&recoveryDirectory" class="secondary small" style="margin:.5rem 0;overflow-wrap:anywhere">{{t('dirConfirm',{path:recoveryDirectory})}}</div>
        <div v-if="rootUnavailable&&recoveryDone" role="status" class="secondary small" style="margin:.5rem 0;overflow-wrap:anywhere">{{t('dirChangedMsg',{path:pendingDirectory})}}</div>
        <div class="row gap-2" style="justify-content:flex-end;flex-wrap:wrap">
          <template v-if="hydrationError">
            <UiButton v-if="rootUnavailable&&!recoveryDone&&!recoveryDirectory" :disabled="recoveryBusy" @click="pickRecoveryDirectory">{{t('changeDirBtn')}}</UiButton>
            <template v-if="rootUnavailable&&recoveryDirectory"><UiButton :disabled="recoveryBusy" @click="recoveryDirectory=''">{{t('cancel')}}</UiButton><UiButton :disabled="recoveryBusy" @click="confirmRecoveryDirectory">{{t('changeDirBtn')}}</UiButton></template>
            <UiButton v-if="!rootUnavailable" @click="openFolder('')">{{ t('openExplorerBtn') }}</UiButton>
            <UiButton :disabled="recoveryBusy" @click="closeWindow">{{ t('closeLauncher') }}</UiButton>
          </template>
          <template v-else>
            <UiButton @click="decide(false)">{{ t('cancel') }}</UiButton>
            <UiButton class="red" @click="decide(true)">{{ safety.action }}</UiButton>
          </template>
        </div>
      </DialogSheet>
    </div>
    <div class="toasts">
      <TransitionGroup name="toast">
        <Notification v-for="item in toasts.slice(-1)" :key="item.id" :item="item" :lang="lang" :dismiss="t('dismiss')" @close="dismissToast(item.id)" @copy-detail="detail=>copyText(detail,lang==='ru'?'Диагностика скопирована':'Diagnostics copied')"/>
      </TransitionGroup>
    </div>
  </div>
</template>

<style scoped>
.shell {
  display: grid; grid-template-columns: var(--left-bar-width) 1fr;
  grid-template-rows: var(--top-bar-height) 1fr; height: 100vh; background: var(--surface-3);
  position: relative; overflow: hidden;
}

/* title bar */
.titlebar { grid-column: 1 / 3; display: flex; align-items: center; justify-content: space-between; min-width: 0; }
.tb-left { display: flex; align-items: center; gap: 0.5rem; min-width: 0; flex: 1; }
.tb-logo { width: var(--left-bar-width); display: grid; place-items: center; color: var(--color-contrast); flex-shrink: 0; }
.tb-arrow {
  width: 1.75rem; height: 1.75rem; border-radius: 50%; display: grid; place-items: center;
  background: var(--surface-4); color: var(--color-base);
  transition: background-color 0.15s ease, color 0.15s ease, transform 0.12s ease;
}
.tb-arrow:disabled { opacity: 0.4; cursor: default; }
.tb-arrow:hover:not(:disabled) { background: var(--surface-5); color: var(--color-contrast); }
.tb-arrow:active:not(:disabled) { background: var(--surface-5); }
.crumbs { display: flex; align-items: center; gap: 0.25rem; font-weight: 600; margin-left: 0.5rem; min-width: 0; }
.tb-right { display: flex; align-items: center; gap: 0.75rem; }
.status-pill {
  display: flex; align-items: center; gap: 0.5rem; height: 1.75rem; padding: 0 0.75rem; max-width: 20rem;
  border-radius: 999px; background: var(--surface-4); font-size: 0.8125rem; font-weight: 500;
}
.dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: var(--color-secondary); flex-shrink: 0; }
.win-controls { display: flex; align-items:center; gap:2px; padding-inline:2px; }
.win-btn {
  width: 2.5rem; height: 1.875rem; display:grid;place-items:center;
  border-radius:var(--pc-radius-row,6px);color:var(--pc-ink-muted,var(--color-base));
  transition:background-color .15s ease-out,color .15s ease-out;
}
.win-btn:not(:disabled):hover { background:var(--pc-fill-hover,var(--surface-4)); color:var(--color-contrast); }
.win-btn:not(:disabled):active { background:var(--pc-fill-selected,var(--surface-4)); }
.win-btn.close:not(:disabled):hover { background:var(--color-red); color:#fff; }
.win-btn:focus-visible { outline:1px solid var(--pc-focus-visible,var(--color-brand));outline-offset:-2px; }
.win-btn:disabled { opacity:.45;cursor:default; }

/* nav */
.navbar { display: flex; flex-direction: column; align-items: center; gap: 0.25rem; padding: 0 0.5rem 0.5rem; min-height: 0; overflow-y: auto; overflow-x: hidden; }
.navbar::-webkit-scrollbar { display: none; }
.nav-btn {
  position: relative; width: 3rem; height: 3rem; border-radius: 50%; flex-shrink: 0;
  display: grid; place-items: center; color: var(--color-base);
  transition: background-color 0.16s ease, color 0.16s ease, transform 0.14s var(--ease-out-expo);
}
.nav-btn:hover { background: var(--surface-4); color: var(--color-contrast); }
.nav-btn:active { background: var(--surface-5); }
.nav-btn.active { background: var(--color-button-bg-selected); color: var(--color-button-text-selected); }
.nav-divider { width: 2rem; height: 1px; background: var(--surface-5); margin: 0.25rem 0; flex-shrink: 0; }
.nav-instances { display: flex; flex-direction: column; gap: 0.5rem; align-items: center; padding: 0.25rem 0; }
.nav-inst {
  width: 2.5rem; height: 2.5rem; padding: 0; border: none; border-radius: var(--radius-md); color: #0b0d10; font-weight: 800; font-size: 1.05rem;
  flex-shrink: 0; transition: transform 0.18s var(--ease-spring), outline-color 0.16s ease;
  position: relative; outline: 2px solid transparent; outline-offset: 2px;
}
.nav-inst:hover { filter: brightness(1.08); }
.nav-inst:active { filter: brightness(0.95); }
.nav-inst.selected { outline-color: var(--color-brand); }
.nav-inst.running::after {
  content: ''; position: absolute; right: -3px; bottom: -3px; width: 0.7rem; height: 0.7rem;
  border-radius: 50%; background: var(--color-brand); border: 2px solid var(--surface-3);
}
.nav-spacer { flex: 1; }
.nav-avatar {
  width: 2.25rem; height: 2.25rem; border-radius: 50%; position: relative; overflow: hidden; flex-shrink: 0;
  background: var(--surface-5); color: var(--color-contrast); font-weight: 800; display: grid; place-items: center; margin-top: 0.25rem;
  transition: filter 0.15s ease;
}
.nav-avatar:hover { filter: brightness(1.1); }
.nav-avatar img, .avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; image-rendering: auto; }

/* content shell */
.contents {
  position: relative; display: grid; grid-template-columns: 1fr var(--right-bar-width); min-height: 0; min-width: 0;
  background: var(--surface-1); border-top-left-radius: var(--radius-xl); overflow: hidden;
}
.contents::before {
  content: ''; position: absolute; inset: 0; z-index: 30; pointer-events: none;
  border-top-left-radius: var(--radius-xl); border: 1px solid var(--surface-5);
  border-right: none; border-bottom: none; box-shadow: 1px 1px 15px rgba(0, 0, 0, 0.1) inset;
}
.viewport { overflow-y: auto; overflow-x: hidden; min-width: 0; scrollbar-gutter: stable; }
.page { padding: 1.5rem; width: 100%; }
.viewport.viewport-home > .page { padding-inline-end: 0.625rem; }
.viewport-home::-webkit-scrollbar { width: 8px; }
.viewport-home::-webkit-scrollbar-thumb { border-inline-width: 1px; }
.page-title { font-size: 1.75rem; font-weight: 800; color: var(--color-contrast); margin-bottom: 1rem; line-height: 1.2; }
.section-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.75rem; }
.section-head h2 { font-size: 1.25rem; font-weight: 800; color: var(--color-contrast); }
.empty { display: flex; flex-direction: column; align-items: center; gap: 0.75rem; padding: 3rem 1rem; color: var(--color-secondary); }

/* sidebar */
.sidebar { background: var(--surface-1-5); border-left: 1px solid var(--surface-4); padding: 1.25rem 1rem; overflow-y: auto; min-width: 0; scrollbar-gutter: stable; }
.side-card { background: var(--surface-card, var(--surface-3)); border: 1px solid var(--card-border, transparent); border-radius: var(--radius-lg); padding: 0.75rem; margin-bottom: 0.5rem; box-shadow: none; }
.side-clickable { cursor: pointer; transition: background-color 0.16s ease; }
.side-clickable:hover { background: var(--surface-3-5); }
.avatar { width: 2.5rem; height: 2.5rem; border-radius: var(--radius-sm); position: relative; overflow: hidden; background: var(--surface-5); display: grid; place-items: center; font-weight: 800; color: var(--color-contrast); flex-shrink: 0; }
.bar { height: 0.5rem; background: var(--surface-5); border-radius: 999px; overflow: hidden; margin-top: 0.5rem; }
.bar-fill { height: 100%; background: linear-gradient(to right, var(--color-brand), #1ffa9a); transition: width 0.25s var(--ease-out-expo); }

/* filters */
.fsec { border-top: 1px solid var(--surface-4); padding-top: 0.75rem; margin-top: 0.75rem; }
.fsec.first { border-top: none; padding-top: 0; margin-top: 0; }
.fhead { width: 100%; display: flex; justify-content: space-between; align-items: center; font-weight: 800; color: var(--color-contrast); margin-bottom: 0.5rem; }
.fhead svg { transition: transform 0.2s var(--ease-out-expo); }
.fhead svg.flip { transform: rotate(-90deg); }
.fbody { animation: fadeSlideDown 0.18s var(--ease-out-expo); }
@keyframes fadeSlideDown {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: none; }
}
.flist { display: flex; flex-direction: column; max-height: 15rem; overflow-y: auto; }
.frow {
  display: flex; align-items: center; gap: 0.5rem; width: 100%; padding: 0.3rem 0.4rem; border-radius: var(--radius-sm);
  text-align: left; font-size: 0.9375rem; transition: background-color 0.12s ease, color 0.12s ease;
}
.frow:hover { background: var(--surface-4); color: var(--color-contrast); }
.detail { display: flex; align-items: center; gap: 0.5rem; font-size: 0.875rem; margin-bottom: 0.4rem; }
.chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.chip { display: inline-flex; align-items: center; gap: 0.3rem; background: var(--surface-4); color: var(--color-base); border-radius: 999px; padding: 0.15rem 0.6rem; font-size: 0.8125rem; font-weight: 600; }
.loader-dot { width: 0.6rem; height: 0.6rem; border-radius: 50%; display: inline-block; flex-shrink: 0; }
.tag-svg { display: inline-flex; width: 1rem; height: 1rem; }
.tag-svg :deep(svg) { width: 100%; height: 100%; }

/* tabs & pills */
.tabs { display: flex; gap: 0.25rem; border-bottom: 2px solid var(--surface-4); margin-bottom: 1rem; flex-wrap: wrap; }
.tab { padding: 0.6rem 1rem; font-weight: 700; color: var(--color-base); border-bottom: 2px solid transparent; margin-bottom: -2px; transition: color 0.16s ease, border-color 0.18s ease; }
.tab:hover { color: var(--color-contrast); }
.tab.active { color: var(--color-brand); border-bottom-color: var(--color-brand); }
.pill-group { display: flex; flex-wrap: wrap; max-width: 100%; background: var(--surface-card, var(--surface-3)); border: 1px solid var(--card-border, transparent); border-radius: var(--radius-lg); padding: 0.25rem; gap: 0.25rem; }
.pill {
  padding: 0.35rem 0.9rem; border-radius: 999px; font-weight: 600; font-size: 0.875rem; white-space: nowrap;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.pill:hover { color: var(--color-contrast); }
.pill.active { background: var(--color-button-bg-selected); color: var(--color-button-text-selected); }
.browse-pills {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.2rem;
  padding: 0.3rem;
  margin-bottom: 1rem;
  background: var(--surface-2);
  border: 1px solid var(--surface-4);
  border-radius: 999px;
  max-width: 100%;
}
.browse-pill-indicator {
  position: absolute;
  border-radius: 999px;
  background: var(--color-button-bg-selected);
  pointer-events: none;
  z-index: 0;
}
.browse-pill-indicator.ready {
  transition:
    left 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    top 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    height 0.22s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.15s ease;
}
.browse-pill {
  position: relative;
  z-index: 1;
  padding: 0.45rem 1.05rem;
  border-radius: 999px;
  font-weight: 700;
  font-size: 0.9375rem;
  line-height: 1.2;
  color: var(--color-contrast);
  background: transparent;
  white-space: nowrap;
  transition: color 0.18s ease, background-color 0.18s ease;
}
.browse-pill:hover:not(.active) {
  background: rgba(255, 255, 255, 0.05);
}
.browse-pill:focus, .browse-pill:focus-visible { outline: none; }
.browse-pill.active {
  color: var(--color-brand);
}

/* instances */
.inst-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr)); gap: 0.75rem; }
.inst-grid.compact-list { grid-template-columns: 1fr; gap: 0.45rem; }
.inst-grid.compact-list .inst-card { padding: 0.55rem 0.85rem; }
.inst-card {
  position: relative; display: flex; align-items: center; gap: 0.75rem; padding: 0.875rem;
  background: var(--surface-3); border-radius: var(--radius-xl); cursor: pointer; box-shadow: var(--shadow-card);
  transition: background-color 0.16s ease, transform 0.14s var(--ease-out-expo);
}
.inst-time { display: flex; flex-wrap: wrap; column-gap: .45rem; line-height: 1.4; }
.inst-time span:last-child:not(:only-child) { display: inline-flex; align-items: center; gap: .2rem; white-space: nowrap; }
.inst-card:hover { background: var(--surface-3-5); }
.inst-card:active { transform: scale(0.985); }
.inst-icon { width: 3.5rem; height: 3.5rem; border-radius: var(--radius-lg); display: grid; place-items: center; color: #0b0d10; font-weight: 800; font-size: 1.5rem; flex-shrink: 0; }
.inst-icon.big { width: 6rem; height: 6rem; border-radius: var(--radius-xl); font-size: 2.5rem; }
.inst-icon.sm { width: 2.25rem; height: 2.25rem; border-radius: var(--radius-sm); font-size: 1rem; }
.play-fab {
  width: 2.5rem; height: 2.5rem; border-radius: 50%; background: var(--color-brand); color: var(--color-accent-contrast);
  display: grid; place-items: center; flex-shrink: 0; opacity: 0; transform: scale(0.8);
  transition: opacity 0.18s var(--ease-out-expo), transform 0.18s var(--ease-spring), background-color 0.15s ease;
}
.play-fab:hover { filter: brightness(1.08); }
.play-fab.stop { background: var(--color-red); opacity: 1; transform: none; }
.inst-card:is(:hover, :focus-within, .featured) .play-fab { opacity: 1; transform: none; }
.inst-card.featured { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-brand) 48%, transparent); }
@media (hover: none) {
  .inst-card .play-fab { opacity: 1; transform: none; }
  .inst-card .grow { padding-right: 2.9rem; }
}
.inst-header { display: flex; align-items: center; gap: 1rem; margin-bottom: 1.25rem; }

.ph { background: var(--surface-4); color: var(--color-secondary); display: grid; place-items: center; }

/* browse */
.target-banner { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.75rem; background: var(--surface-3); border-radius: var(--radius-lg); margin-bottom: 0.75rem; font-size: 0.9375rem; }
.target-banner.warn { color: var(--pc-warning-ink); background: var(--color-orange-bg); }
.target-banner.update-banner { background: color-mix(in srgb, var(--color-brand) 14%, transparent); border: 1px solid color-mix(in srgb, var(--color-brand) 32%, transparent); }
.browse-controls { margin-bottom: 0.75rem; flex-wrap: wrap; }
.select-wrap { position: relative; display: inline-flex; align-items: center; }
.select-compact { width: auto !important; min-width: 0; padding: 0 1.85rem 0 0.75rem !important; height: 2.25rem; }
.cselect { position: relative; display: inline-block; }
.cselect-btn { display: inline-flex; align-items: center; gap: 0.45rem; padding: 0 0.75rem !important; cursor: pointer; background: var(--surface-card, var(--surface-3)); color: var(--color-contrast); border: 1px solid var(--card-border, var(--surface-5)); border-radius: var(--radius-md); font-weight: 600; }
.cselect-btn:hover { border-color: var(--color-brand); }
.cselect-chev { transition: transform 0.16s ease; opacity: 0.75; }
.cselect-chev.open { transform: rotate(180deg); }
.cselect-menu { position: absolute; top: calc(100% + 4px); left: 0; min-width: 100%; width: max-content; background: var(--surface-card, var(--surface-3)); border: 1px solid var(--card-border, var(--surface-5)); border-radius: var(--radius-md); padding: 0.25rem; z-index: 90; box-shadow: var(--shadow-floating); display: flex; flex-direction: column; gap: 2px; }
.cselect-opt { text-align: left; padding: 0.4rem 0.65rem; border-radius: var(--radius-sm); background: transparent; color: var(--color-base); font-size: 0.85rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
.cselect-opt:hover { background: var(--surface-4); color: var(--color-contrast); }
.cselect-opt.active { background: color-mix(in srgb, var(--color-brand) 18%, transparent); color: var(--color-brand); }
.nav-srv { position: relative; }
.friend-ava { position: relative; width: 2.1rem; height: 2.1rem; border-radius: 8px; background: var(--surface-4); flex-shrink: 0; }
.friend-ava.sm { width: 1.85rem; height: 1.85rem; border-radius: 6px; }
.friend-ava.lg { width: 3.1rem; height: 3.1rem; border-radius: 12px; }
.friend-ava img { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; display: block; }
.friend-dot { position: absolute; right: -2px; bottom: -2px; width: 10px; height: 10px; border-radius: 50%; background: var(--color-secondary); border: 2px solid var(--surface-2); }
.friend-dot.on { background: var(--color-brand); box-shadow: 0 0 6px var(--color-brand); }
.friend-ava.lg .friend-dot { width: 12px; height: 12px; }
.nav-srv-badge { position: absolute; right: -2px; bottom: -2px; width: 15px; height: 15px; border-radius: 50%; background: var(--surface-2); border: 1.5px solid var(--surface-5); display: flex; align-items: center; justify-content: center; color: var(--color-brand); }
.nav-pop-enter-active { animation: navPopIn 0.36s cubic-bezier(0.34, 1.56, 0.64, 1); }
.nav-pop-leave-active { transition: transform 0.2s ease, opacity 0.2s ease; }
.nav-pop-leave-to { transform: scale(0.4); opacity: 0; }
.nav-pop-move { transition: transform 0.25s ease; }
@keyframes navPopIn {
  0% { opacity: 0; transform: translateX(-14px) scale(0.35); }
  70% { opacity: 1; transform: translateX(0) scale(1.1); }
  100% { opacity: 1; transform: translateX(0) scale(1); }
}
.select-chev { position: absolute; right: 0.55rem; color: var(--color-secondary); pointer-events: none; }
.pager { display: flex; align-items: center; gap: 0.25rem; background: var(--surface-3); border-radius: 999px; padding: 0.25rem; }
.pg {
  min-width: 2rem; height: 2rem; border-radius: 999px; display: grid; place-items: center; font-weight: 700; padding: 0 0.4rem;
  transition: background-color 0.14s ease, color 0.14s ease, transform 0.12s ease;
}
.pg:hover:not(:disabled):not(.cur) { background: var(--surface-4); color: var(--color-contrast); }
.pg:active:not(:disabled) { filter: brightness(.94); }
.pg.cur { background: var(--color-brand); color: var(--color-accent-contrast); }
.pg:disabled { opacity: 0.4; cursor: default; }
.hit-list { display: flex; flex-direction: column; gap: 0.75rem; transition: opacity 0.15s ease; }
.hit-list.dim { opacity: 0.6; pointer-events: none; }
.hit {
  display: flex; align-items: stretch; gap: 1rem; padding: 1rem; background: var(--surface-card, var(--surface-3));
  border: 1px solid var(--card-border, transparent); border-radius: var(--radius-xl); cursor: pointer; box-shadow: var(--shadow-card);
  transition: background-color 0.16s ease, transform 0.12s var(--ease-out-expo);
}
.hit:hover { background: var(--surface-3-5); }
.hit:active { transform: scale(0.992); }
.hit:hover .hit-title { text-decoration: underline; }
.hit-ext { opacity: 0; transition: opacity 0.16s ease; flex-shrink: 0; align-self: center; }
.hit:hover .hit-ext { opacity: 0.85; }
.hit-icon { width: 6rem; height: 6rem; border-radius: var(--radius-lg); object-fit: cover; flex-shrink: 0; background: var(--surface-4); }
.hit-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.35rem; }
.hit-title { font-size: 1.25rem; font-weight: 800; color: var(--color-contrast); }
.hit-desc { color: var(--color-base); line-height: 1.4; }
.hit-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; margin-top: auto; padding-top: 0.2rem; }
.tag {
  display: inline-flex; align-items: center; gap: 0.35rem;
  font-size: 0.8125rem; font-weight: 600; line-height: 1.25;
  color: var(--tag-color, #b0bac5); background: var(--tag-bg, rgba(255, 255, 255, 0.06));
  border: 1px solid var(--tag-border, rgba(255, 255, 255, 0.08));
  border-radius: 999px; padding: 0.22rem 0.62rem;
}
.tag-fabric { color: var(--color-platform-fabric); }
.tag-quilt { color: var(--color-platform-quilt); }
.tag-forge { color: var(--color-platform-forge); }
.tag-neoforge { color: var(--color-platform-neoforge); }
.tag-iris { color: var(--pc-info-ink); }
.tag-optifine { color: var(--pc-warning-ink); }
.tag-canvas { color: var(--color-yellow); }
.hit-side { display: flex; flex-direction: column; align-items: flex-end; justify-content: space-between; gap: 0.5rem; flex-shrink: 0; text-align: right; }
.hit-action-btn {
  height: 2.35rem; min-width: 12.25rem; padding: 0 1rem; border-radius: 10px; font-size: 0.875rem; font-weight: 700;
  justify-content: center; white-space: nowrap;
  background: transparent; border: 1.5px solid var(--color-brand); color: var(--color-brand);
}
.hit-action-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--color-brand) 16%, transparent); color: var(--color-brand); }
.hit-action-btn.installed { background: var(--color-brand); border-color: var(--color-brand); color: var(--color-accent-contrast); }
.hit-action-btn.installed:hover:not(:disabled) { background: var(--color-brand); border-color: var(--color-brand); color: var(--color-accent-contrast); }
.hit-stats { display: flex; flex-direction: column; align-items: flex-end; gap: 0.25rem; }
.hit-stats-top { display: flex; align-items: center; justify-content: flex-end; gap: 0.75rem; }
.server-actions { display: inline-flex; align-items: center; gap: 0.5rem; flex-shrink: 0; }
.srv-add-btn {
  width: 2.35rem; height: 2.35rem; border-radius: 50%; display: grid; place-items: center;
  background: var(--surface-4); color: var(--color-contrast);
  transition: background-color 0.15s ease, transform 0.12s ease;
}
.srv-add-btn:hover { background: var(--surface-5); }
.srv-add-btn:active { background: var(--surface-5); }
.srv-play-btn {
  height: 2.35rem; padding: 0 1rem; border-radius: 10px; font-size: 0.875rem; font-weight: 700;
  background: transparent; border: 1.5px solid var(--color-brand); color: var(--color-brand);
}
.srv-play-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--color-brand) 16%, transparent); color: var(--color-brand); }
.srv-meta-row { gap: 0.5rem; }
.srv-online, .srv-plays {
  display: inline-flex; align-items: center; gap: 0.35rem;
  font-size: 0.875rem; font-weight: 600; color: var(--color-base); margin-right: 0.15rem;
}
.srv-dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: var(--color-brand); display: inline-block; }
.srv-ping {
  display: inline-flex; align-items: center; padding: 0.15rem 0.55rem; border-radius: 999px;
  font-size: 0.8125rem; font-weight: 700; color: var(--color-brand);
  border: 1.5px solid var(--color-brand); background: color-mix(in srgb, var(--color-brand) 10%, transparent);
}
.tag-more { color: var(--color-secondary); padding: 0.22rem 0.55rem; }

/* project */
.proj-head { display: flex; gap: 1.25rem; align-items: flex-start; padding-bottom: 1.25rem; margin-bottom: 1rem; border-bottom: 2px solid var(--surface-4); }
.proj-icon { width: 6rem; height: 6rem; border-radius: var(--radius-xl); object-fit: cover; flex-shrink: 0; }
.gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr)); gap: 1rem; }
.shot img { width: 100%; border-radius: var(--radius-lg); display: block; }
.shot figcaption { margin-top: 0.25rem; }
.vtype { width: 1.75rem; height: 1.75rem; border-radius: var(--radius-sm); display: grid; place-items: center; font-weight: 800; font-size: 0.8125rem; flex-shrink: 0; }
.vtype.release { background: var(--color-brand-highlight); color: var(--color-brand); }
.vtype.beta { background: var(--color-orange-bg); color: var(--pc-warning-ink); }
.vtype.alpha { background: var(--color-red-bg); color: var(--pc-danger-ink); }
.markdown { padding: 1.5rem; line-height: 1.65; overflow-wrap: anywhere; }
.markdown :deep(h1), .markdown :deep(h2), .markdown :deep(h3), .markdown :deep(h4) { color: var(--color-contrast); margin: 1.25rem 0 0.5rem; line-height: 1.25; }
.markdown :deep(h1) { font-size: 1.6rem; } .markdown :deep(h2) { font-size: 1.35rem; } .markdown :deep(h3) { font-size: 1.15rem; }
.markdown :deep(p), .markdown :deep(ul), .markdown :deep(ol), .markdown :deep(table), .markdown :deep(pre) { margin-bottom: 0.85rem; }
.markdown :deep(ul), .markdown :deep(ol) { padding-left: 1.5rem; }
.markdown :deep(a) { color: var(--color-brand); text-decoration: none; cursor: pointer; }
.markdown :deep(a:hover) { text-decoration: underline; }
.markdown :deep(img) { max-width: 100%; border-radius: var(--radius-md); }
.markdown :deep(code) { background: var(--surface-4); padding: 0.1rem 0.35rem; border-radius: var(--radius-xs); font-size: 0.9em; }
.markdown :deep(pre) { background: var(--surface-1); padding: 0.75rem; border-radius: var(--radius-md); overflow-x: auto; }
.markdown :deep(pre code) { background: none; padding: 0; }
.markdown :deep(blockquote) { border-left: 3px solid var(--surface-5); padding-left: 0.75rem; color: var(--color-secondary); margin-bottom: 0.85rem; }
.markdown :deep(table) { border-collapse: collapse; }
.markdown :deep(th), .markdown :deep(td) { border: 1px solid var(--surface-5); padding: 0.4rem 0.7rem; }
.markdown :deep(hr) { border: none; border-top: 1px solid var(--surface-5); margin: 1rem 0; }

/* content rows / options */
.content-list { display: flex; flex-direction: column; gap: 0.5rem; }
.content-row {
  display: flex; align-items: center; gap: 0.75rem; padding: 0.6rem 0.9rem; background: var(--surface-3); border-radius: var(--radius-lg);
  transition: background-color 0.14s ease, opacity 0.16s ease;
}
.content-row:hover { background: var(--surface-3-5); }
.content-row.disabled { opacity: 0.55; }
.content-ico-img { object-fit: cover; }
.content-ico { width: 2.5rem; height: 2.5rem; border-radius: var(--radius-md); background: var(--surface-4); display: grid; place-items: center; color: var(--color-secondary); flex-shrink: 0; }
.options { display: flex; flex-direction: column; gap: 0.75rem; max-width: 40rem; }
.opt-card { box-shadow: none; margin-bottom: 0.75rem; }
.options .opt-card { margin-bottom: 0; }
.range { accent-color: var(--color-brand); height: 1.5rem; }
.logs-box {
  background: var(--surface-2); border-radius: var(--radius-lg); padding: 1rem; height: calc(100vh - 17rem); min-height: 14rem;
  overflow: auto; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 0.78rem; line-height: 1.45; white-space: pre-wrap; color: var(--color-base);
}

/* modal */
.modal-back { position: fixed; top: var(--top-bar-height); left: 0; right: 0; bottom: 0; z-index: 100; padding: 1rem; overflow-y: auto; background: rgba(0, 0, 0, 0.56); display: grid; place-items: center; }
.modal { width: clamp(24rem, 34vw, 34rem); max-width: calc(100vw - 2rem); max-height: calc(100vh - var(--top-bar-height) - 2rem); display: flex; flex-direction: column; background: var(--surface-2); border-radius: var(--radius-xl); padding: clamp(1rem, 1.6vw, 1.35rem); box-shadow: var(--shadow-floating); border: 1px solid var(--surface-4); }
.modal-title { font-size: 1.25rem; font-weight: 800; color: var(--color-contrast); }
.field { margin-bottom: 1rem; }
.field > label { display: block; font-weight: 800; color: var(--color-contrast); margin-bottom: 0.4rem; }
.field > label.row { display: inline-flex; align-items: center; font-weight: 600; color: var(--color-secondary); margin-bottom: 0; }

/* toasts */
.toasts { position: fixed; right: 1rem; bottom: 1rem; z-index: 200; display: flex; flex-direction: column; gap: 0.5rem; max-width: 26rem; }
.toast { padding: 0.75rem 1rem; border-radius: var(--radius-lg); background: var(--surface-4); color: var(--color-contrast); box-shadow: var(--shadow-floating); font-size: 0.9rem; border-left: 4px solid var(--color-blue); user-select: text; word-break: break-word; }
.safety-layer { z-index: 500; }
.safety-layer .modal { width: min(30rem, calc(100vw - 2rem)); overflow-wrap: anywhere; }
.toast.error { display: flex; align-items: center; gap: .75rem; }
.toast.success { border-left-color: var(--color-brand); }
.toast.error { border-left-color: var(--color-red); }

/* Modrinth-style Settings Modal */
.shell.modal-blurred > .navbar,
.shell.modal-blurred > .contents,
.shell.modal-blurred > .sidebar {
  filter: blur(8px);
}
.settings-modal {
  width: min(68rem, calc(100vw - 10rem)); min-width: min(44rem, calc(100vw - 2rem)); max-width: calc(100vw - 4rem);
  height: min(54rem, calc(100vh - 5.5rem)); max-height: calc(100vh - 3.5rem);
  padding: 0; display: flex; flex-direction: column; overflow: hidden;
  background: var(--surface-2); border: 1px solid var(--surface-4);
}
.settings-modal-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 0.9rem 1.25rem; border-bottom: 1px solid var(--surface-3-5); flex-shrink: 0;
}
.settings-modal-body {
  display: flex; flex: 1; min-height: 0;
}
.settings-nav {
  width: 13.75rem; flex-shrink: 0; background: var(--surface-1-5);
  border-right: 1px solid var(--surface-3-5); display: flex; flex-direction: column; justify-content: space-between;
}
.settings-nav-scroll {
  padding: 0.75rem; overflow-y: auto; display: flex; flex-direction: column; gap: 0.2rem;
}
.settings-nav-scroll > * { flex-shrink: 0; }
.settings-nav-group {
  font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em; color: var(--color-secondary);
  padding: 0.65rem 0.65rem 0.25rem; text-transform: uppercase;
}
.settings-nav-group:first-child { padding-top: 0.2rem; }
.settings-nav-item {
  display: flex; align-items: center; gap: 0.6rem; width: 100%; text-align: left;
  padding: 0.5rem 0.7rem; border-radius: var(--radius-md); font-size: 0.88rem; font-weight: 600;
  color: var(--color-base); transition: background-color 0.14s ease, color 0.14s ease;
}
.settings-nav-item:hover { background: var(--surface-3); color: var(--color-contrast); }
.settings-nav-item.active {
  background: var(--color-brand-highlight); color: var(--color-brand);
}
.settings-nav-foot {
  display: flex; align-items: center; gap: 0.65rem; padding: 0.75rem 0.9rem;
  border-top: 1px solid var(--surface-3-5);
}
.settings-nav-foot-btn {
  width: 100%; background: transparent; border: none; border-top: 1px solid var(--surface-3-5);
  text-align: left; cursor: pointer; transition: background 0.15s ease;
}
.settings-nav-foot-btn:hover { background: var(--surface-3); }
.app-cl-modal {
  width: min(44rem, calc(100vw - 2.5rem));
  max-height: min(42rem, calc(100vh - 4rem));
  display: flex;
  flex-direction: column;
  padding: 1.35rem 1.5rem;
}
.app-cl-head { margin-bottom: 0.75rem; flex-shrink: 0; }
.app-cl-scroll {
  overflow-y: auto;
  padding-right: 0.35rem;
  margin-right: -0.35rem;
  flex: 1;
  min-height: 0;
}
.app-cl-entry { margin-bottom: 0.5rem; }
.app-cl-divider {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0.65rem 0 0.85rem;
}
.app-cl-divider::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background: var(--surface-4);
}
.app-cl-pill {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.28rem 0.85rem;
  border-radius: 999px;
  background: var(--surface-3-5);
  border: 1px solid var(--surface-5);
  font-size: 0.82rem;
  line-height: 1.2;
}
.app-cl-ver { font-weight: 800; color: var(--color-contrast); }
.app-cl-dot { color: var(--color-secondary); }
.app-cl-date { color: var(--color-secondary); font-weight: 500; }
.app-cl-body.markdown {
  padding: 0.15rem 0.25rem 0.85rem;
  font-size: 0.96rem;
  line-height: 1.6;
  color: var(--color-contrast);
}
.app-cl-body.markdown :deep(p:first-child) { margin-top: 0; }
.app-cl-body.markdown :deep(p:last-child) { margin-bottom: 0; }
.storage-legend {
  display: flex; flex-wrap: wrap; gap: 0.5rem 1rem; margin: 0.65rem 0 0.25rem; font-size: 0.78rem; color: var(--color-secondary);
}
.storage-ver-list, .storage-cleanup-list {
  display: flex; flex-direction: column; gap: 0.4rem; max-height: 14rem; overflow-y: auto;
}
.storage-ver-row, .storage-cleanup-row {
  display: flex; align-items: center; gap: 0.75rem; padding: 0.55rem 0.75rem;
  border-radius: var(--radius-md); background: var(--surface-3); border: 1px solid var(--surface-4);
}
.storage-cleanup-row { cursor: pointer; }
.storage-cleanup-row.muted { opacity: 0.55; cursor: default; }
.ely-badge {
  display: inline-flex; align-items: center; justify-content: center;
  width: 1.15rem; height: 1.15rem; padding: 0; border-radius: 5px; flex-shrink: 0;
  font-size: 0.68rem; font-weight: 800; line-height: 1; text-align: center;
  color: #1bd96a; background: rgba(27, 217, 106, 0.15);
  border: 1px solid rgba(27, 217, 106, 0.35);
}
.hit-author-wrap { display: inline-flex; align-items: baseline; gap: 0.28rem; }
.hit-author-link {
  background: none; border: none; padding: 0; margin: 0; font: inherit;
  color: inherit; cursor: pointer; text-decoration: none;
  transition: color 0.14s ease;
}
.hit-author-link:hover { color: var(--color-contrast); text-decoration: underline; }
.settings-nav-item:disabled,
.settings-nav-item.disabled {
  opacity: 0.42;
  cursor: default;
  pointer-events: none;
}
.profile-nick-input {
  width: 11.5rem; max-width: 100%; height: 1.95rem;
  padding: 0.2rem 0.6rem; font-size: 0.9rem; font-weight: 700;
}
.profile-actions-row {
  display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;
}
.tb-tasks-anchor {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.create-search-wrap {
  position: relative;
  margin-bottom: 0.75rem;
}
.create-search-results {
  position: absolute; top: calc(100% + 0.35rem); left: 0; right: 0; z-index: 40;
  display: flex; flex-direction: column; gap: 0.35rem;
  max-height: 16rem; overflow-y: auto;
  padding: 0.4rem; border-radius: var(--radius-lg);
  background: var(--surface-2); border: 1px solid var(--surface-4);
  box-shadow: var(--shadow-floating);
}
.task-mini-btn {
  width: 1.55rem !important; height: 1.55rem !important;
  min-width: 1.55rem !important; padding: 0 !important;
}
.mp-dest-opt {
  display: flex; align-items: center; gap: 0.65rem; width: 100%;
  padding: 0.6rem 0.75rem; border-radius: var(--radius-lg);
  background: var(--surface-3); border: 1px solid var(--surface-4);
  cursor: pointer; transition: background-color 0.14s ease, border-color 0.14s ease;
}
.mp-dest-opt:hover { background: var(--surface-3-5); }
.mp-dest-opt.active {
  background: color-mix(in srgb, var(--color-brand) 10%, var(--surface-3));
  border-color: color-mix(in srgb, var(--color-brand) 50%, transparent);
}
.compact-action-btn {
  width: auto !important; min-width: 0 !important;
  padding: 0 0.7rem !important; font-size: 0.8125rem !important;
  white-space: nowrap; flex-shrink: 0;
}
.create-search-row {
  display: flex; align-items: center; gap: 0.65rem;
  padding: 0.45rem 0.55rem; border-radius: var(--radius-md);
  cursor: pointer; transition: background 0.14s ease;
}
.create-search-row:hover { background: var(--surface-3-5); }
.create-search-ico {
  width: 2.25rem; height: 2.25rem; border-radius: var(--radius-sm);
  object-fit: cover; flex-shrink: 0; background: var(--surface-4);
  display: grid; place-items: center; color: var(--color-secondary);
}
.avatar-editable {
  position: relative; width: 4.25rem; height: 4.25rem; border-radius: 999px;
  padding: 0; border: none; cursor: pointer; overflow: hidden; flex-shrink: 0;
}
.avatar-hover-overlay {
  position: absolute; inset: 0; display: grid; place-items: center;
  background: rgba(0, 0, 0, 0.56); color: #fff;
  opacity: 0; transition: opacity 0.16s ease;
}
.avatar-editable:hover .avatar-hover-overlay,
.avatar-editable:focus-visible .avatar-hover-overlay {
  opacity: 1;
}
.profile-action-btn {
  height: 1.82rem; padding: 0 0.55rem; font-size: 0.78rem; gap: 0.32rem;
  border-radius: var(--radius-md);
}
.profile-tag-pill {
  display: inline-flex; align-items: center; gap: 0.35rem;
  padding: 0.18rem 0.55rem; border-radius: 999px;
  background: var(--surface-3-5); border: 1px solid var(--surface-5);
  color: var(--color-secondary); font-size: 0.78rem; font-weight: 700;
  cursor: pointer; transition: background 0.14s ease, color 0.14s ease;
}
.profile-tag-pill:hover { background: var(--surface-4); color: var(--color-contrast); }
.storage-bar > div { transition: width 0.55s cubic-bezier(0.22, 1, 0.36, 1); }
.storage-bar.loading {
  position: relative;
  overflow: hidden;
}
.storage-bar.loading::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255,255,255,0.22), transparent);
  animation: storageShimmer 1.1s infinite;
}
@keyframes storageShimmer {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(100%); }
}
.input-unit-box {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}
.input-unit-box .input { padding-right: 2.8rem; }
.input-unit-lbl {
  position: absolute;
  right: 0.75rem;
  font-size: 0.8rem;
  font-weight: 700;
  color: var(--color-secondary);
  pointer-events: none;
}
.settings-foot-logo { width: 1.75rem; height: 1.75rem; border-radius: 6px; object-fit: contain; }
.settings-pane {
  min-width: 0; flex: 1; padding: 1.5rem 2rem; overflow-y: auto; scrollbar-gutter: stable;
}
@media (max-width: 1100px) {
  .settings-modal { width: calc(100vw - 3rem); max-width: calc(100vw - 3rem); }
  .settings-pane { padding: 1.1rem; }
  .settings-nav { width: 12.5rem; }
  .inst-header { flex-wrap: wrap; }
  .theme-grid.theme-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.appearance-tools > summary { cursor: pointer; }
.appearance-tools > :not(summary) { margin-top: .75rem; }
.accent-dots { flex-wrap: wrap; }
.accent-custom { position: relative; overflow: hidden; box-shadow: inset 0 0 0 1px #80808050; }
.accent-custom svg { color: white; filter: drop-shadow(0 1px 2px #000b); }
.accent-custom input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.accent-custom:focus-within { outline: 2px solid var(--color-contrast); outline-offset: 3px; }
.settings-sec-title { font-size: 1.08rem; font-weight: 800; color: var(--color-contrast); }
.settings-sep { height: 1px; background: var(--surface-3-5); margin: 1.35rem 0; }
.settings-toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 1.25rem; }
.settings-toggle-row .small { font-size: 0.95rem; line-height: 1.35; }
.settings-toggle-row .xs { font-size: 0.84rem; line-height: 1.4; margin-top: 0.15rem; }

/* Theme preview cards (2 rows x 3 columns) */
.theme-grid {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem;
}
.theme-card {
  border-radius: var(--radius-lg); overflow: hidden; background: var(--surface-3);
  border: 2px solid transparent; text-align: left;
  transition: border-color 0.15s ease, transform 0.12s ease;
}
.theme-card:hover { transform: translateY(-2px); border-color: var(--surface-5); }
.theme-card.active { border-color: var(--color-brand); }
.theme-preview {
  height: 5.1rem; padding: 0.7rem; display: flex; align-items: center; justify-content: center;
}
.prev-dark { background: #16181c; }
.prev-dark .tp-box { background: #222429; border: 1px solid #34363c; }
.prev-dark .tp-sq { background: #2e3137; }
.prev-dark .tp-l1 { background: #b0bac5; }
.prev-dark .tp-l2 { background: #646c75; }

.prev-light { background: #eef1f5; }
.prev-light .tp-box { background: #ffffff; border: 1px solid #d3dae5; }
.prev-light .tp-sq { background: #e8ecf2; }
.prev-light .tp-l1 { background: #2d3643; }
.prev-light .tp-l2 { background: #9aa5b5; }

.prev-oled { background: #000000; }
.prev-oled .tp-box { background: #0a0b0e; border: 1px solid #1a1d24; }
.prev-oled .tp-sq { background: #14161b; }
.prev-oled .tp-l1 { background: #b0bac5; }
.prev-oled .tp-l2 { background: #42444a; }

.prev-glass {
  background: #242424;
  background-image: repeating-radial-gradient(ellipse at 87% 155%, transparent 0 11px, #ffffffa0 12px 13px, transparent 14px 20px),
                    linear-gradient(135deg, #191919, #555 54%, #303030);
}
.prev-glass .tp-box { position: relative; }
.prev-glass .tp-box > :not(.glass-lens) { position: relative; z-index: 2; }
.prev-glass .tp-sq { background: rgba(255, 255, 255, 0.22); }
.prev-glass .tp-l1 { background: rgba(255, 255, 255, 0.85); }
.prev-glass .tp-l2 { background: rgba(255, 255, 255, 0.45); }

.tp-box {
  width: 100%; height: 100%; border-radius: 8px; padding: 0.55rem;
  display: flex; align-items: center; gap: 0.5rem;
}
.tp-sq { width: 1.5rem; height: 1.5rem; border-radius: 5px; flex-shrink: 0; }
.tp-lines { flex: 1; display: flex; flex-direction: column; gap: 0.35rem; }
.tp-l1 { height: 0.38rem; width: 85%; border-radius: 999px; }
.tp-l2 { height: 0.38rem; width: 55%; border-radius: 999px; }

.theme-card-foot {
  display: flex; align-items: center; gap: 0.45rem; padding: 0.55rem 0.65rem;
  background: var(--surface-2-5); color: var(--color-contrast);
}
.theme-radio {
  width: 0.85rem; height: 0.85rem; border-radius: 999px; border: 2px solid var(--color-secondary);
  position: relative; flex-shrink: 0;
}
.theme-radio.checked { border-color: var(--color-brand); }
.theme-radio.checked::after {
  content: ''; position: absolute; inset: 2px; border-radius: 999px; background: var(--color-brand);
}

.contents.hide-sb { grid-template-columns: 1fr; }
.prev-seasonal { position: relative; background: var(--season-base); overflow: hidden; }
.prev-seasonal .seasonal-scene { width: 68%; }
.prev-seasonal .tp-box { position: relative; }
.prev-seasonal .tp-box { background: #10192388; border: 1px solid #ffffff36; }
.prev-seasonal .tp-sq { background: var(--season-glow); }
.prev-seasonal .tp-l1 { background: #ffffffcf; }
.prev-seasonal .tp-l2 { background: #ffffff66; }
.lang-warn {
  display: flex; align-items: flex-start; gap: 0.65rem; padding: 0.75rem 0.9rem;
  border-radius: var(--radius-md); background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.42); color: var(--color-contrast);
}
.lang-list { display: flex; flex-direction: column; gap: 0.35rem; }
.lang-row {
  display: flex; align-items: center; gap: 0.65rem; width: 100%;
  padding: 0.65rem 0.85rem; border-radius: var(--radius-md);
  background: var(--surface-3); border: 1px solid transparent; transition: background-color 0.14s ease, border-color 0.14s ease;
}
.lang-row:hover { background: var(--surface-3-5); }
.lang-row.active { border-color: var(--color-brand); background: var(--color-brand-highlight); }
.lang-flag-svg { width: 1.25rem; height: 0.85rem; border-radius: 3px; flex-shrink: 0; box-shadow: 0 0 0 1px rgba(255,255,255,0.12); }
.ram-marks { position: relative; height: 1.5rem; margin-top: 0.25rem; }
.ram-mark {
  position: absolute; top: 0; transform: translateX(-50%);
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  color: var(--color-secondary); font-size: 0.72rem; font-weight: 700;
}
.ram-mark-dot { width: 3px; height: 6px; border-radius: 999px; background: var(--surface-5); }
.ram-mark.active .ram-mark-dot { background: var(--color-brand); }
.ram-mark.active .ram-mark-lbl { color: var(--color-brand); }
.storage-bar {
  display: flex; height: 0.55rem; width: 100%; border-radius: 999px;
  overflow: hidden; background: var(--surface-4);
}
.sb-inst { background: #4f9cff; height: 100%; transition: width 0.25s ease; }
.sb-cache { background: #96a2b0; height: 100%; transition: width 0.25s ease; }
.sb-dot { width: 0.55rem; height: 0.55rem; border-radius: 999px; display: inline-block; }
.rpc-box,.rpc-card { display:grid; grid-template-columns:minmax(0,1fr); gap:.7rem; margin-top:.6rem }
.rpc-card { background:var(--color-brand-highlight); padding:.85rem; border-radius:1rem; margin:0 }
.rpc-line,.rpc-info,.rpc-links { display:flex; flex-wrap:wrap; gap:.6rem; align-items:center }
.rpc-line { justify-content:space-between }
.rpc-line select.input { width:auto; max-width:100% }
.rpc-info { font-variant-numeric:tabular-nums; overflow-wrap:anywhere }
.rpc-info div { min-width:0 }
.rpc-online { color:var(--color-brand) }
html[data-motion="full"] .rpc-card { animation:rpcReveal .18s ease-out }
@keyframes rpcReveal { from { opacity:0; transform:translateY(4px) } }
</style>
