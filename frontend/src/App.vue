<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import {
  Play, Pause, Compass, Library, Plus, Settings, ChevronLeft, ChevronRight, ChevronDown,
  Search, Download, Heart, Clock, Globe, Monitor, Minus, Square, X, Check,
  FolderOpen, Trash2, RefreshCw, CalendarDays, Code, Bug, BookOpen, MessageCircle,
  Scale, Box, Info, User, Server, Link as LinkIcon, Languages, ExternalLink, ArrowUpCircle, FileText, Upload, FolderInput, AlertCircle, Copy, Image as ImageIcon, Package, Camera, Archive, Palette, Pipette, Sliders, Coffee, Moon, Sun, Sparkles, RotateCcw, Snowflake, Gauge, PanelRight, AlertTriangle, EyeOff,
} from 'lucide-vue-next';
import { rpcDefaults, rpcActivity, visualPreferences, readVisualPreferences, accentPalette, scales, fittedScale, normalizeSettings, parseSnapshot, downloadLimit, recommendedMemory, memory, motions, generation, redact, sessionTime } from './preferences.js';
import GlassLens from './GlassLens.vue';
import SeasonalScene from './SeasonalScene.vue';
import { MESSAGES, CAT_RU, CAT_EN, HEADER_RU, HEADER_EN } from './language.js';
import { ICON_BACKGROUNDS, ICON_GLYPHS, renderIconDataUrl, randomIconPreset } from './iconEditor.js';

/* ------------------------------------------------------------------ */
/* Tauri bridge                                                        */
/* ------------------------------------------------------------------ */
const tauri = window.__TAURI__;
const invoke = tauri
  ? tauri.core.invoke
  : async () => { throw new Error(t('errTauriUnavailable')); };
const subscriptions = [];
const events = new AbortController();
const listen = (event, handler) => {
  if (tauri) tauri.event.listen(event, handler).then(off => {
    if (events.signal.aborted) off();
    else subscriptions.push(off);
  }).catch(e => notify(e, 'error'));
};
const appWin = tauri ? tauri.window.getCurrentWindow() : null;

/* ------------------------------------------------------------------ */
/* Persistent state                                                    */
/* ------------------------------------------------------------------ */
const load = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
};

const DEFAULT_FRIENDS_SERVER = 'wss://planet-craft.onrender.com';
const ACCENT_PRESETS = ['#1bd96a', '#4f9cff', '#c78aff', '#ffa347', '#ff496e', '#22d3ee'];
const _loadedSettings = load('mcl.settings', {});
const defaults = {
  username: 'Steve', memoryMb: 4096, javaPath: '', lang: 'ru', sharedData: true,
  accountType: 'offline', elyby: null, minimizeOnLaunch: true,
  accentColor: '#1bd96a', theme: 'dark', compactMode: false,
  focusOnExit: true, hideSidebar: false, skipMinorConfirm: false,
  launchOnBoot: false, compactLibrary: false, showPlaytime: false, warnThirdParty: true,
  defaultJvmArgs: '', defaultEnvVars: '', offlineAvatar: '', customAvatar: '',
  customBg: '', customBgBlur: 0, customBgDim: 35,
  friendsServer: DEFAULT_FRIENDS_SERVER, friendsToken: '',
  friendTag: '', onboarded: false, lastSeenAppVersion: '',
  pcLogin: '', pcToken: '', pcAccountV2: false, discordRpc: true, discordClientId: '1584317941543866410', ...rpcDefaults,
  cacheLimitGb: 5, maxConcurrentDownloads: 10, maxConcurrentWrites: 50,
  uiScale: 100, motion: 'system', sharePlaying: true, glassReduceTransparency: false, glassMatte: 12,
};
const settings = ref(normalizeSettings(defaults, _loadedSettings));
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
const colorScheme = window.matchMedia('(prefers-color-scheme: light)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const slowDisplay = window.matchMedia('(update: slow)');
function applyMotion() {
  const mode = settings.value.motion;
  document.documentElement.dataset.motion = mode === 'off' ? 'off'
    : mode === 'reduced' || reducedMotion.matches || (mode === 'system' && slowDisplay.matches) ? 'reduced' : 'full';
  save('mcl.motion', mode);
}
watch(() => settings.value.motion, applyMotion, { immediate: true });
slowDisplay.addEventListener('change', applyMotion, { signal: events.signal });
reducedMotion.addEventListener('change', applyMotion, { signal: events.signal });
colorScheme.addEventListener('change', () => {
  if (settings.value.theme === 'system') applyTheme('system');
}, { signal: events.signal });
function resolvedThemeName(themeName) {
  const t = themeName || 'dark';
  if (t === 'system') return window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark';
  return t;
}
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
  const { color: c, rgb: [r, g, b], foreground } = accentPalette(hex, resolvedThemeName(settings.value.theme) === 'light');
  const root = document.documentElement.style;
  root.setProperty('--color-brand', c);
  root.setProperty('--color-accent-contrast', foreground);
  root.setProperty('--color-brand-highlight', `rgba(${r}, ${g}, ${b}, 0.2)`);
  root.setProperty('--color-brand-shadow', `rgba(${r}, ${g}, ${b}, 0.6)`);
  if (preview) return;
  clearTimeout(previewTimer);
  clearTimeout(iconTimer);
  pendingColor = c;
  iconTimer = setTimeout(() => {
    save('mcl.splash', { theme: settings.value.theme, accent: c });
    renderTintedLogo(c, [r, g, b]);
  }, 280);
}
function applyTheme(themeName) {
  document.documentElement.dataset.theme = resolvedThemeName(themeName);
  applyAccent(settings.value.accentColor);
}
watch(() => settings.value.accentColor, hex => applyAccent(hex));
watch(() => settings.value.theme, applyTheme, { immediate: true });
const glassMatte = computed(() => Math.max(0, Math.min(100, Number(settings.value.glassMatte ?? 12) || 0)));
const glassOpacity = computed(() => Math.max(glassMatte.value / 100, settings.value.glassReduceTransparency ? 0.78 : 0));
const showSettingsModal = ref(false);
const settingsTab = ref('appearance');
const appVersion = ref('');
const settingsQuery = ref('');
const settingGroups = {
  appearance: 'uiScaleTitle appearanceTransfer motionTitle themeTitle accentColorLabel customBgTitle compactModeTitle',
  behavior: 'launchOnBootTitle minimizeOnLaunchTitle focusOnExitTitle hideSidebarTitle compactLibraryTitle showPlaytimeTitle sharedDataTitle discordRpcTitle warnThirdPartyTitle skipMinorConfirmTitle hiddenInstancesTitle',
  language: 'languageTitle',
  profile: 'profileAvatarTitle pcAccountTitle sharePlayingTitle profileBioTitle',
  java: 'javaLocationTitle allocatedMemoryTitle jvmArgsGlobalTitle envVarsTitle',
  resources: 'storageTitle cleanupTitle downloadedVersionsTitle appDirTitle maxDlTitle',
};
const settingsResults = computed(() => {
  const q = settingsQuery.value.trim().toLowerCase();
  if (!q) return [];
  return Object.entries(settingGroups).flatMap(([tab, keys]) => keys.split(' ').map(key => ({ key, tab })))
    .filter(({ key }) => [key, MESSAGES.ru[key], MESSAGES.en[key],
      key === 'allocatedMemoryTitle' ? 'ram озу' : '', key === 'sharedDataTitle' ? 'saves миры worlds' : '',
      key === 'appDirTitle' ? 'recovery восстановление updates обновления' : '',
    ].join(' ').toLowerCase().includes(q));
});
function clearSettingsSearch(event) {
  if (settingsQuery.value) {
    event.stopPropagation();
    settingsQuery.value = '';
  }
}
async function revealSetting(item) {
  if (!item) return;
  settingsTab.value = item.tab;
  settingsQuery.value = '';
  await nextTick();
  const pane = document.querySelector('.settings-pane');
  const label = [...pane.querySelectorAll('.settings-sec-title, .bold, label')].find(el => el.textContent.trim() === t(item.key));
  const section = label?.closest('.settings-block, .settings-toggle-row') || label || pane;
  if (section.closest('details')) section.closest('details').open = true;
  section.scrollIntoView({ block: 'center' });
  const control = section.querySelector('input:not([type=hidden]), button:not([disabled]), select, textarea') || section;
  if (!control.matches('input,button,select,textarea')) control.tabIndex = -1;
  control.focus({ preventScroll: true });
}
watch(settingsTab, async () => {
  settingsQuery.value = '';
  await nextTick();
  const pane = document.querySelector('.settings-pane');
  pane?.scrollTo(0, 0);
  if (!pane || document.documentElement.dataset.motion !== 'full') return;
  pane.getAnimations().forEach(a => { if (a.id === 'settings-in') a.cancel(); });
  pane.animate([{ opacity: .48, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }],
    { id: 'settings-in', duration: 210, easing: 'cubic-bezier(.2,.8,.25,1)' });
});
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
function openSettings(tab = 'appearance') {
  settingsTab.value = tab || 'appearance';
  showSettingsModal.value = true;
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
const isPcSignedIn = computed(() => Boolean(settings.value.pcLogin && settings.value.pcToken));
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
const avatarInputRef = ref(null);
function pickCustomAvatar() { avatarInputRef.value?.click(); }
function onCustomAvatarSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const size = 128;
      const cv = document.createElement('canvas');
      cv.width = size;
      cv.height = size;
      const ctx = cv.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      settings.value.customAvatar = cv.toDataURL('image/jpeg', 0.92);
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}
const bgInputRef = ref(null);
const customBgBlur = computed(() => Math.max(0, Math.min(24, Number(settings.value.customBgBlur ?? 0) || 0)));
const customBgDim = computed(() => Math.max(0, Math.min(85, Number(settings.value.customBgDim ?? 35) || 0)));
const customBgStyle = computed(() => {
  if (!settings.value.customBg) return null;
  const blur = customBgBlur.value;
  const scale = blur > 0 ? (1 + blur * 0.008).toFixed(3) : '1';
  return {
    backgroundImage: `url("${settings.value.customBg}")`,
    filter: blur > 0 ? `blur(${blur}px)` : 'none',
    transform: blur > 0 ? `scale(${scale})` : 'none',
  };
});
const customBgScrimStyle = computed(() => ({
  '--custom-bg-dim': (customBgDim.value / 100).toFixed(2),
}));
function pickCustomBg() { bgInputRef.value?.click(); }
function clearCustomBg() {
  settings.value.customBg = '';
  persistToDisk(true);
}
function onCustomBgSelected(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 12 * 1024 ** 2 || !/^image\/(png|jpeg|webp|gif|bmp|avif)$/i.test(file.type)) {
    notify(t('customBgInvalid'), 'error');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || img.naturalWidth * img.naturalHeight > 40_000_000) return notify(t('customBgInvalid'), 'error');
      const maxW = 1920, maxH = 1080;
      const ratio = Math.min(1, maxW / img.width, maxH / img.height);
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      try {
        settings.value.customBg = cv.toDataURL('image/jpeg', 0.85);
        persistToDisk(true);
      } catch (err) {
        console.error('Failed to save custom background:', err);
        notify(t('customBgInvalid'), 'error');
      }
    };
    img.onerror = () => notify(t('customBgInvalid'), 'error');
    img.src = reader.result;
  };
  reader.onerror = () => notify(t('customBgInvalid'), 'error');
  reader.readAsDataURL(file);
}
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
const instances = ref(Array.isArray(localInstances) ? localInstances.filter(i => i?.id && typeof i.name === 'string') : []);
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
let saveDiskTimer = null;
let updateCheckTimer = null;
const hydrationError = ref('');
let writeQueue = Promise.resolve(true);
let lastSaved = '';
function persistToDisk(immediate = false) {
  if (!diskReady) return Promise.resolve(false);
  clearTimeout(saveDiskTimer);
  if (!immediate) {
    saveDiskTimer = setTimeout(() => persistToDisk(true), 200);
    return;
  }
  writeQueue = writeQueue.then(async () => {
    const data = {
      settings: normalizeSettings(defaults, settings.value),
      instances: instances.value, selectedId: selectedId.value, servers: pinnedServers.value,
    };
    const json = JSON.stringify(data);
    if (json === lastSaved) return true;
    if (tauri) await invoke('save_launcher_data', { json });
    else if (!Object.entries(data).every(([key, value]) => save('mcl.' + (key === 'selectedId' ? 'selected' : key), value))) {
      throw new Error('localStorage');
    }
    lastSaved = json;
    return true;
  }).catch(e => {
    notify(String(e).includes('STALE_SETTINGS') ? t('staleSettings') : t('saveFailed', { error: String(e) }), 'error', 'persistence');
    return false;
  });
  return writeQueue;
}
async function hydrateFromDisk() {
  if (!tauri) { diskReady = true; return; }
  try {
    const raw = await invoke('load_launcher_data');
    if (raw) {
      const data = parseSnapshot(raw, defaults);
      settings.value = data.settings;
      if (!data.settings.onboarded) onboardNick.value = data.settings.username;
      instances.value = data.instances;
      selectedId.value = data.selectedId;
      targetId.value = data.selectedId;
      pinnedServers.value = data.servers;
      lastSaved = raw;
    }
  } catch (e) {
    hydrationError.value = String(e);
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
watch(instances, () => persistToDisk(), { deep: true });
watch(pinnedServers, () => persistToDisk(), { deep: true });

/* ------------------------------------------------------------------ */
/* Navigation (history stack)                                          */
/* ------------------------------------------------------------------ */
const route = ref({ name: 'home' });
const hist = ref([{ name: 'home' }]);
const histIdx = ref(0);
const viewportRef = ref(null);

function go(name, params = {}) {
  if (name === 'settings') { openSettings(params.tab || 'appearance'); return; }
  const r = { name, ...params };
  hist.value = hist.value.slice(0, histIdx.value + 1);
  hist.value.push(r);
  histIdx.value = hist.value.length - 1;
  applyRoute(r);
}
function back() { if (histIdx.value > 0) { histIdx.value--; applyRoute(hist.value[histIdx.value]); } }
function forward() { if (histIdx.value < hist.value.length - 1) { histIdx.value++; applyRoute(hist.value[histIdx.value]); } }
function applyRoute(r) {
  route.value = r;
  if (r.name === 'project') loadProject(r.slug);
  if (r.name === 'browse') ensureBrowse();
  if (r.name === 'instance') { versionDirty.value = false; updatesList.value = []; incompatibleList.value = []; missingDeps.value = []; instTab.value = r.tab || 'content'; const ri = instById(r.id); if (instTab.value === 'content') { refreshContent(); scanInstalled(ri); checkUpdates(ri); checkMissingDeps(ri); } if (instTab.value === 'worlds') loadWorldsAndShots(ri); }
  if (r.name !== 'browse') browsePill.value.visible = false;
  nextTick(() => {
    if (viewportRef.value) viewportRef.value.scrollTop = 0;
    if (r.name === 'browse') updateBrowsePill(false);
  });
}

/* ------------------------------------------------------------------ */
/* Global status / toasts / progress                                   */
/* ------------------------------------------------------------------ */
const customStatus = ref('');
const launches = reactive(Object.create(null));
const activeIds = computed(() => Object.keys(launches));
const phaseLabel = id => launches[id] ? t('phase_' + launches[id].phase) : '';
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
const currentLogText = computed(() => (routeInstance.value ? logsByInstance.value[routeInstance.value.id] || '' : ''));
const crashDismissed = ref({});
function findCulpritInMods(modToken) {
  if (!modToken) return null;
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const needle = norm(modToken);
  if (!needle || needle === 'minecraft' || needle === 'fabricloader' || needle === 'fabricapi' || needle === 'java') return null;
  const mods = contentList.value.filter(c => c.enabled && (c.folder === 'mods' || !c.folder));
  return mods.find(m => {
    const fn = norm(m.file_name);
    const sl = norm(m.slug);
    const ti = norm(m.title);
    return (sl && (sl === needle || sl.includes(needle) || needle.includes(sl)))
      || (ti && (ti === needle || ti.includes(needle)))
      || (fn && fn.includes(needle));
  }) || null;
}

const crashInfo = computed(() => {
  const inst = routeInstance.value;
  if (!inst || crashDismissed.value[inst.id]) return null;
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
        ? 'Несовместимая версия Java. Оставь путь к Java пустым (автовыбор Mojang) или выбери Java 17 / 21.'
        : 'Incompatible Java version. Leave Java path empty (Mojang auto) or select Java 17 / 21.',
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
  if (!inst || !item?.file_name) return;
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
  const copy = { ...logsByInstance.value };
  delete copy[inst.id];
  logsByInstance.value = copy;
}
async function copyCurrentLog() {
  flushLogs();
  if (!currentLogText.value) return;
  try {
    await navigator.clipboard.writeText(currentLogText.value);
    notify(t('copiedLog'), 'success');
  } catch (e) { notify(e, 'error'); }
}
function saveCurrentLog() {
  flushLogs();
  const inst = routeInstance.value;
  if (!inst || !currentLogText.value) return;
  const blob = new Blob([currentLogText.value], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${inst.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'minecraft'}.log`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const toastTimers = new Map();
function notify(text, type = 'info', replaceKey = null) {
  const str = safeLog(text);
  replaceKey ||= type + ':' + str;
  const ttl = type === 'error' ? 9000 : 4500;
  if (replaceKey) {
    const existing = toasts.value.find(x => x.key === replaceKey);
    if (existing) {
      existing.text = str;
      existing.type = type;
      clearTimeout(toastTimers.get(existing.id));
      if (type !== 'error') toastTimers.set(existing.id, setTimeout(() => {
        toasts.value = toasts.value.filter(x => x.id !== existing.id);
        toastTimers.delete(existing.id);
      }, ttl));
      return;
    }
  }
  const id = Math.random();
  const next = [...toasts.value, { id, key: replaceKey, text: str, type }];
  toasts.value = next.length > 4 ? next.slice(-4) : next;
  if (type !== 'error') toastTimers.set(id, setTimeout(() => {
    toasts.value = toasts.value.filter(x => x.id !== id);
    toastTimers.delete(id);
  }, ttl));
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

/* Tasks popover */
const tasks = ref([]);
const tasksOpen = ref(false);
const activeTasks = computed(() => tasks.value.filter(x => x.status === 'active'));
const issueTasks = computed(() => tasks.value.filter(x => x.status === 'error'));
const doneTasks = computed(() => tasks.value.filter(x => x.status === 'done'));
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
    if (errMsg) tItem.error = safeLog(errMsg);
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

const recentInstances = computed(() =>
  instances.value.filter(i => !i.hidden)
    .sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || Number(b.id === selectedId.value) - Number(a.id === selectedId.value) || (b.created || 0) - (a.created || 0))
    .slice(0, 8));

const libSearch = ref('');
const libLoader = ref('');
const hiddenInstances = computed(() => instances.value.filter(i => i.hidden));
function fmtPlaytime(ms) {
  const mins = Math.floor((ms || 0) / 60000);
  if (mins < 60) return t('playtimeMins', { m: mins || '< 1' });
  return t('playtimeHours', { h: Math.floor(mins / 60), m: mins % 60 });
}
const libraryList = computed(() => {
  const q = libSearch.value.trim().toLowerCase();
  return instances.value.filter(i =>
    !i.hidden && (!q || i.name.toLowerCase().includes(q)) && (!libLoader.value || i.loader === libLoader.value));
});

/* create-instance modal */
const showCreate = ref(false);
const createStep = ref('menu');
const createSearch = ref('');
const createSearchResults = ref([]);
const createSearchLoading = ref(false);
let createSearchTimer = null;
let createSearchSeq = 0;
async function runCreateSearch(q = createSearch.value.trim()) {
  const seq = ++createSearchSeq;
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
    if (seq === createSearchSeq) createSearchResults.value = [];
  } finally {
    if (seq === createSearchSeq) createSearchLoading.value = false;
  }
}
watch(createSearch, (val) => {
  clearTimeout(createSearchTimer);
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
async function openCreate() {
  createStep.value = 'menu';
  createSearch.value = '';
  createSearchResults.value = [];
  createSearchLoading.value = false;
  createVerOpen.value = false;
  createVerQuery.value = '';
  const preset = await randomIconPreset();
  newInst.value = { name: '', loader: 'fabric', version: releaseVersions.value[0] || '1.21.4', iconUrl: preset.dataUrl };
  showCreate.value = true;
  await onLoaderChange(newInst.value);
}
function submitCreateSearch() {
  const q = createSearch.value.trim();
  showCreate.value = false;
  query.value = q;
  openBrowse(null, 'modpack');
}
async function onLocalMrpack(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > 256 * 1024 ** 2) return notify(t('packLarge'), 'error');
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
    const buf = await file.arrayBuffer();
    const res = await installWithPresence(() => invoke('install_modpack_bytes', {
      taskId, concurrency: downloadLimit(settings.value.maxConcurrentDownloads),
      bytes: Array.from(new Uint8Array(buf)),
      instanceId: id,
    }));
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
function createInstance() {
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
      const r = await fetch(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`);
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
const liveHistory = ref(null);
const liveTimers = new Map();
const liveCreating = new Map();
const liveApplyCount = ref(0);
const discardLiveChanges = ref(null);
const SHARE_CODE = /^MCL2:([a-f0-9]{32}):([a-f0-9]{48})$/;

function liveAccount() {
  const endpoint = new URL(settings.value.friendsServer);
  endpoint.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:';
  return { endpoint: endpoint.origin, login: settings.value.pcLogin.toLowerCase(), token: settings.value.pcToken };
}

function liveReady(inst) {
  if (friendsStatus.value !== 'online' || !settings.value.pcLogin || !settings.value.pcToken) return false;
  try {
    const { endpoint, login } = liveAccount();
    return !inst?.livePack || (inst.livePack.endpoint === endpoint && inst.livePack.login === login);
  } catch {
    return false;
  }
}

function liveRequest(type, args = {}) {
  if (!liveReady()) return Promise.reject(t('liveSignIn'));
  const request = newId();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      liveRequests.delete(request);
      reject(t('liveTimeout'));
    }, 10000);
    liveRequests.set(request, { resolve, reject, timeout });
    friendsSend({ t: type, request, ...args });
  });
}

function recordLiveView(pack) {
  if (!pack || !liveReady()) return;
  for (const inst of instances.value) {
    if (inst.livePack?.id === pack.id && liveReady(inst) && pack.revision >= (liveViews.value[pack.id]?.revision || 0)) {
      inst.livePack.role = pack.role;
    }
  }
  const old = liveViews.value[pack.id];
  if (!old || pack.revision >= old.revision) liveViews.value[pack.id] = pack;
}

function trackLivePack(inst, pack, revision) {
  const { endpoint, login } = liveAccount();
  inst.livePack = { id: pack.id, endpoint, login, revision, dirty: 0, role: pack.role };
  recordLiveView(pack);
}

function liveError(error) {
  const message = String(error);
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
  return message;
}

function liveTransferArgs(inst, revision) {
  return { ...liveAccount(), packId: inst.livePack.id, instanceId: inst.id, revision };
}

function queueLiveSync(inst) {
  if (!inst?.livePack || !liveReady(inst)) return;
  clearTimeout(liveTimers.get(inst.id));
  liveTimers.set(inst.id, setTimeout(() => {
    liveTimers.delete(inst.id);
    syncLivePack(inst);
  }, 650));
}

function reportLiveSyncError(inst, error, phase, discard) {
  const details = liveError(error);
  liveSyncErrors.value[inst.id] = { phase, details, discard };
  notify(details, 'error', 'live-' + inst.id);
}

async function syncLivePack(inst, discard = false, manual = false) {
  const link = inst.livePack;
  if (!link || liveTransfers.has(inst.id) || !instById(inst.id)) return;
  if (!liveReady(inst) || isRunning(inst.id) || busyCount.value > 0) {
    if (manual) reportLiveSyncError(inst, t(!liveReady(inst) ? 'liveSignIn' : 'liveBusy'), 'livePhaseStatus', discard);
    return;
  }
  liveTransfers.add(inst.id);
  delete liveSyncErrors.value[inst.id];
  let phase = 'livePhaseStatus';
  try {
    let remote = liveViews.value[link.id];
    if (!remote || discard || manual) {
      remote = await liveRequest('live_status', { id: link.id });
      recordLiveView(remote);
      if (busyCount.value || isRunning(inst.id)) {
        if (manual) reportLiveSyncError(inst, t('liveBusy'), phase, discard);
        return;
      }
    }
    if (!discard && link.dirty && ['owner', 'editor'].includes(remote.role)) {
      if (remote.revision !== link.revision) {
        throw 'LIVE_CONFLICT';
      }
      phase = 'livePhaseUpload';
      const generation = link.dirty;
      const published = await invoke('publish_live_pack', { transfer: liveTransferArgs(inst, link.revision) });
      link.revision = published.revision;
      if (link.dirty === generation) link.dirty = 0;
      recordLiveView(published);
      if (link.dirty) queueLiveSync(inst);
      if (manual) notify(t('liveSynced'), 'success', 'live-' + inst.id);
      return;
    }
    if (remote.revision > link.revision || discard) {
      phase = 'livePhaseDownload';
      await applyLiveRevision(inst, remote);
      if (liveViews.value[link.id]?.revision > link.revision) queueLiveSync(inst);
    } else if (manual) {
      notify(t('liveSynced'), 'success', 'live-' + inst.id);
    }
  } catch (e) {
    reportLiveSyncError(inst, e, phase, discard);
    if (String(e) === 'LIVE_CONFLICT') {
      liveRequest('live_status', { id: link.id }).then(recordLiveView).catch(() => {});
    }
  } finally {
    liveTransfers.delete(inst.id);
  }
}

async function openLiveHistory(inst) {
  const dialog = reactive({ inst, busy: true, error: '', entries: [], head: 0, selected: null });
  liveHistory.value = dialog;
  try {
    const pack = await liveRequest('live_history', { id: inst.livePack.id });
    recordLiveView(pack);
    dialog.head = pack.revision;
    dialog.entries = pack.history;
  } catch (error) {
    dialog.error = liveError(error);
  } finally {
    dialog.busy = false;
  }
}

async function rollbackLiveHistory() {
  const dialog = liveHistory.value;
  const inst = dialog?.inst;
  if (!inst?.livePack || !dialog.selected || dialog.busy || liveTransfers.has(inst.id)) return;
  if (inst.livePack.dirty || isRunning(inst.id) || busyCount.value) {
    dialog.error = t(inst.livePack.dirty ? 'liveRollbackDirty' : 'liveBusy');
    return;
  }
  dialog.busy = true;
  dialog.error = '';
  try {
    const pack = await liveRequest('live_rollback', {
      id: inst.livePack.id, revision: dialog.selected, expectedRevision: dialog.head,
    });
    recordLiveView(pack);
    dialog.entries = pack.history;
    dialog.head = pack.revision;
    dialog.selected = null;
    await syncLivePack(inst, false, true);
  } catch (error) {
    dialog.error = liveError(error);
  } finally {
    dialog.busy = false;
  }
}

async function applyLiveRevision(inst, remote) {
  liveApplyCount.value++;
  try {
    const snapshot = await invoke('apply_live_pack', { transfer: liveTransferArgs(inst, remote.revision) });
    if (snapshot) inst.livePack.localSnapshot = snapshot;
    inst.livePack.revision = remote.revision;
    inst.livePack.dirty = 0;
    inst.version = remote.version;
    inst.loader = remote.loader;
    invalidateUpdatesCache(inst.id);
    scannedInstances.delete(inst.id);
    await scanInstalled(inst, false, true);
    if (routeInstance.value?.id === inst.id) {
      await refreshContent();
      await refreshModSnapshot(inst);
      checkUpdates(inst);
      checkMissingDeps(inst);
    }
    notify(t('liveApplied'), 'success', 'live-' + inst.id);
  } finally {
    liveApplyCount.value--;
  }
}

async function resumeLivePacks() {
  for (const inst of instances.value) {
    if (!inst.livePack || !liveReady(inst)) continue;
    try {
      recordLiveView(await liveRequest('live_status', { id: inst.livePack.id }));
      queueLiveSync(inst);
    } catch { /* The manual sync action can retry. */ }
  }
}

async function ensureLiveCode(inst) {
  if (!liveReady(inst)) throw new Error(t('liveSignIn'));
  const pending = liveCreating.get(inst.id);
  if (pending) return pending;
  const publication = publishLiveCode(inst);
  liveCreating.set(inst.id, publication);
  try {
    return await publication;
  } finally {
    liveCreating.delete(inst.id);
  }
}

async function publishLiveCode(inst) {
  if (!inst.livePack) {
    const pack = await liveRequest('live_create', {
      name: inst.name, version: inst.version, loader: inst.loader,
    });
    trackLivePack(inst, pack, 0);
  }
  const link = inst.livePack;
  let pack = await liveRequest('live_status', { id: link.id });
  if (pack.role !== 'owner') throw new Error(t('liveOwnerOnly'));
  if (!pack.revision) {
    pack = await invoke('publish_live_pack', { transfer: liveTransferArgs(inst, 0) });
    link.revision = pack.revision;
  }
  recordLiveView(pack);
  return `MCL2:${pack.id}:${pack.invite}`;
}

async function importLiveCode(code) {
  if (shareBusy.value) return false;
  const match = SHARE_CODE.exec(code);
  if (!match) { notify(t('shareBadCode'), 'error'); return false; }
  shareBusy.value = true;
  try {
    const pack = await liveRequest('live_join', { id: match[1], invite: match[2] });
    const existing = instances.value.find(inst => inst.livePack?.id === pack.id && liveReady(inst));
    recordLiveView(pack);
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
  try {
    recordLiveView(await liveRequest('live_role', { id: inst.livePack.id, login, role }));
  } catch (e) { notify(String(e), 'error'); }
}

const keyForShare = (value) => String(value || '').trim().toLowerCase();

const legacySyncTimers = new Map();

function pushBuildSync(inst) {
  if (!inst?.livePack) {
    if (!inst?.syncId || !inst.syncedTo?.length || friendsStatus.value !== 'online') return;
    clearTimeout(legacySyncTimers.get(inst.id));
    legacySyncTimers.set(inst.id, setTimeout(() => {
      legacySyncTimers.delete(inst.id);
      if (inst.livePack || !instById(inst.id)) return;
      const data = {
        v: 1, sid: inst.syncId, n: inst.name, g: inst.version, l: inst.loader,
        m: Object.keys(inst.installedFiles || {}), types: inst.installedTypes || {},
      };
      const code = 'MCL1:' + btoa(unescape(encodeURIComponent(JSON.stringify(data))));
      for (const to of inst.syncedTo) friendsSend({ t: 'sync_pack', to, sid: inst.syncId, code });
    }, 650));
    return;
  }
  const view = liveViews.value[inst.livePack.id];
  if (view?.role === 'viewer' || (!view && !['owner', 'editor'].includes(inst.livePack.role))) return;
  inst.livePack.dirty = (inst.livePack.dirty || 0) + 1;
  queueLiveSync(inst);
}
async function syncExistingInstance(inst, data, fromName = '') {
  if (!inst || !Array.isArray(data?.m)) return;
  const curSlugs = Object.keys(inst.installedFiles || {});
  const targetSet = new Set(data.m);
  const toAdd = data.m.filter(s => !inst.installedFiles?.[s]);
  const toRemove = curSlugs.filter(s => !targetSet.has(s));

  const resolvedTypes = toAdd.length ? { ...(data.types || {}), ...(await resolveProjectTypes(toAdd)) } : (data.types || {});
  let added = 0;
  for (const slug of toAdd) {
    await installProject(slug, resolvedTypes[slug] || 'mod', slug, '', inst, { silent: true, skipSync: true });
    if (inst.installedFiles?.[slug]) added++;
  }
  for (const slug of toRemove) {
    const file = inst.installedFiles?.[slug];
    if (!file) continue;
    const folder = folderFor(inst.installedTypes?.[slug] || 'mod', inst) || `instances/${inst.id}/mods`;
    try { await invoke('remove_content', { folder, fileName: file }); }
    catch (e) { notify(t('errDelete', { e }), 'error'); return; }
    const copy = { ...(inst.installedFiles || {}) };
    delete copy[slug];
    inst.installedFiles = copy;
  }
  try {
    const res = await invoke('check_content_updates', { instanceId: inst.id, spec: specOf(inst) });
    const list = Array.isArray(res) ? res : (res?.updates || []);
    for (const u of list) {
      if (targetSet.has(u.slug)) await applyUpdate(u, inst, true, true);
    }
  } catch { /* ignore */ }

  if (route.value.name === 'instance' && route.value.id === inst.id) refreshContent();
  if (fromName) {
    notify(added > 0
      ? t('syncUpdatedToast', { name: inst.name, from: fromName, added })
      : t('syncRemovedToast', { name: inst.name, from: fromName }), 'success');
  } else {
    notify(t('shareDone', { failed: Math.max(0, toAdd.length - added) }), 'success', 'share-import');
  }
}
async function copyShareCode(inst) {
  try {
    const code = await ensureLiveCode(inst);
    await navigator.clipboard.writeText(code);
    notify(t('liveCopied'), 'success');
  } catch (e) {
    notify(liveError(e), 'error', 'live-transfer');
  }
}
async function importShareCode(codeArg, fromOwner = '') {
  const input = (typeof codeArg === 'string' ? codeArg : shareInput.value).trim();
  if (input.startsWith('MCL2:')) return importLiveCode(input);
  let data;
  try {
    const raw = (typeof codeArg === 'string' ? codeArg : shareInput.value).trim().replace(/^MCL1:/, '');
    data = JSON.parse(decodeURIComponent(escape(atob(raw))));
  } catch { notify(t('shareBadCode'), 'error'); return; }
  // код приходит от другого человека — всё проверяем
  const slugOk = (x) => typeof x === 'string' && /^[\w!@$()`.+,"'-]{2,64}$/.test(x);
  if (data?.v !== 1 || typeof data.n !== 'string' || !/^[\w.\-]{1,32}$/.test(data.g || '')
      || !SHARE_LOADERS.includes(data.l) || !Array.isArray(data.m) || data.m.length > 300 || !data.m.every(slugOk)) {
    notify(t('shareBadCode'), 'error'); return;
  }
  if (data.sid) {
    const existing = instances.value.find(x => !x.livePack && x.syncFrom?.sid === data.sid);
    if (existing) {
      showCreate.value = false;
      shareInput.value = '';
      await syncExistingInstance(existing, data, fromOwner);
      return;
    }
  }
  shareBusy.value = true;
  let cancelled = false;
  const id = newId();
  const inst = {
    id, name: data.n.slice(0, 48) || t('myInstanceDefault'), version: data.g, loader: data.l, iconUrl: '',
    created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
    syncFrom: data.sid ? { sid: data.sid, owner: fromOwner || '' } : undefined,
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

  const resolvedTypes = { ...(data.types || {}), ...(await resolveProjectTypes(data.m)) };
  const workerCount = Math.min(4, Math.max(1, total));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (!cancelled) {
      const i = nextIdx++;
      if (i >= total) break;
      const slug = data.m[i];
      await installProject(slug, resolvedTypes[slug] || 'mod', slug, '', instances.value.find(x => x.id === id), { silent: true });
      if (!instances.value.find(x => x.id === id)?.installedFiles?.[slug]) failed++;
      doneCount++;
      if (tkObj) {
        tkObj.done = doneCount;
        tkObj.subtitle = t('shareImporting', { i: doneCount, n: total });
      }

    }
  }));

  shareBusy.value = false;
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
    return;
  }
  finishTask(shareTaskId, true);
  if (route.value.name === 'instance' && route.value.id === id) refreshContent();
  notify(t('shareDone', { failed }), failed ? 'error' : 'success', 'share-import');
}

/* ---- друзья: присутствие и обмен сборками через небольшой WebSocket-сервер ---- */
const savedFriendsCache = load('mcl.friends', []);
const friendsState = ref({
  friends: Array.isArray(savedFriendsCache) ? savedFriendsCache.map(f => ({ ...f, online: false, playing: null })) : [],
  requests: [],
  inbox: [],
});
const friendsStatus = ref('off'); // off | connecting | online | error
const friendsOnlineCount = ref(0);
const friendInput = ref('');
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
  const cur = load('mcl.friends', []);
  if (Array.isArray(cur)) save('mcl.friends', cur.filter(x => String(x?.name || '').toLowerCase() !== k));
  friendsState.value.friends = friendsState.value.friends.filter(x => String(x?.name || '').toLowerCase() !== k);
}
let fws = null;
let fTimer = null;
let fFirstState = true;
let fRestoredSent = false;
let fHelloAcked = false;
const pcAuthForm = ref({ mode: 'login', login: '', password: '', loading: false, error: '' });
let pendingPcAuthPayload = null;
const friendsSend = (o) => { if (fws?.readyState === 1) fws.send(JSON.stringify(o)); };
function sendPresence() {
  const name = runningIds.value.length ? instById(runningIds.value[0])?.name : null;
  const sharePlaying = settings.value.sharePlaying;
  friendsSend({ t: 'presence', sharePlaying, playing: sharePlaying ? name || null : null });
}
let authDeadline;
let reconnectAttempt = 0;
function failAuth() {
  clearTimeout(authDeadline);
  pendingPcAuthPayload = null;
  if (!pcAuthForm.value.loading) return;
  pcAuthForm.value.loading = false;
  pcAuthForm.value.error = t('authTimeoutMsg');
  pcAuthForm.value.password = '';
  if (fws) { fws.onclose = null; fws.close(); fws = null; }
  friendsStatus.value = 'error';
}
function submitPcAuth() {
  if (pcAuthForm.value.loading) return;
  const login = (pcAuthForm.value.login || '').trim().replace(/^@+/, '');
  const password = pcAuthForm.value.password || '';
  if (!/^[a-zA-Z0-9_.\-]{3,24}$/.test(login)) {
    pcAuthForm.value.error = lang.value === 'ru' ? 'Логин: 3–24 символа (латиница, цифры, _ . -)' : 'Login: 3–24 chars (a-z, 0-9, _ . -)';
    return;
  }
  if (password.length < 4) {
    pcAuthForm.value.error = lang.value === 'ru' ? 'Пароль минимум 4 символа' : 'Password must be at least 4 chars';
    return;
  }
  pcAuthForm.value.error = '';
  pcAuthForm.value.loading = true;
  clearTimeout(fDebounce);
  authDeadline = setTimeout(failAuth, 15000);
  pendingPcAuthPayload = {
    sharePlaying: settings.value.sharePlaying,
    t: pcAuthForm.value.mode === 'register' ? 'register' : 'login',
    login,
    password,
    nick: activeUsername.value,
    avatar: selfFriendAvatar(),
    accountType: settings.value.accountType === 'elyby' ? 'elyby' : 'offline',
    bio: settings.value.friendBio || '',
  };
  friendsConnect();
}
function logoutPcAccount() {
  clearTimeout(authDeadline);
  pendingPcAuthPayload = null;
  pcAuthForm.value.loading = false;
  settings.value.pcLogin = '';
  settings.value.pcToken = '';
  pcAuthForm.value.password = '';
  pcAuthForm.value.error = '';
  persistToDisk(true);
  friendsConnect();
}
function friendsConnect() {
  clearTimeout(fTimer);
  if (fws) { fws.onclose = null; fws.close(); fws = null; }
  if (!diskReady || !settings.value.onboarded) return;
  if (!pendingPcAuthPayload && (!settings.value.pcLogin || !settings.value.pcToken)) {
    friendsStatus.value = 'auth_required';
    friendsState.value = { friends: [], requests: [], inbox: [] };
    return;
  }
  const url = (settings.value.friendsServer || '').trim().replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://').replace(/\/+$/, '');
  if (!/^wss?:\/\//i.test(url)) {
    friendsStatus.value = 'off';
    friendsState.value = { friends: [], requests: [], inbox: [] };
    return;
  }
  if (!settings.value.friendsToken) settings.value.friendsToken = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '');
  friendsStatus.value = 'connecting';
  let ws;
  try { ws = new WebSocket(url); } catch { friendsStatus.value = 'error'; return; }
  fws = ws;
  const sendHello = (nameStr) => {
    if (settings.value.pcLogin && settings.value.pcToken) {
      ws.send(JSON.stringify({
        t: 'auth_token', sharePlaying: settings.value.sharePlaying,
        login: settings.value.pcLogin,
        token: settings.value.pcToken,
        nick: activeUsername.value,
        avatar: selfFriendAvatar(),
        accountType: settings.value.accountType === 'elyby' ? 'elyby' : 'offline',
        bio: settings.value.friendBio || '',
      }));
      return;
    }
    ws.send(JSON.stringify({
      t: 'hello',
      name: nameStr,
      nick: activeUsername.value,
      token: settings.value.friendsToken,
      avatar: selfFriendAvatar(),
      accountType: settings.value.accountType === 'elyby' ? 'elyby' : 'offline',
      bio: settings.value.friendBio || '',
    }));
  };
  ws.onopen = () => {
    if (fws !== ws) return;
    fFirstState = true;
    fRestoredSent = false;
    fHelloAcked = false;
    if (pendingPcAuthPayload) {
      ws.send(JSON.stringify(pendingPcAuthPayload));
      pendingPcAuthPayload = null;
    } else {
      sendHello(friendHandle.value);
    }
  };
  ws.onmessage = (e) => {
    if (fws !== ws) return;
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'stats') {
      if (Number.isFinite(m.onlineCount)) friendsOnlineCount.value = m.onlineCount;
      return;
    }
    if (m.t === 'auth_ok') {
      clearTimeout(authDeadline);
      reconnectAttempt = 0;
      pcAuthForm.value.loading = false;
      pcAuthForm.value.error = '';
      pcAuthForm.value.password = '';
      settings.value.pcLogin = m.login || '';
      settings.value.pcToken = m.token || '';
      persistToDisk(true);
      notify(t('pcAuthSuccess', { login: settings.value.pcLogin }), 'success');
      return;
    }
    if (m.t === 'auth_unavailable') {
      friendsStatus.value = 'error';
      if (!reconnectAttempt) notify('Сервер не нашёл данные аккаунтов. Повторим подключение позже.', 'error');
      ws.close();
      return;
    }
    if (m.t === 'auth_expired') {
      clearTimeout(authDeadline);
      pcAuthForm.value.loading = false;
      if (settings.value.pcLogin && !pcAuthForm.value.login) {
        pcAuthForm.value.login = settings.value.pcLogin;
      }
      settings.value.pcLogin = '';
      settings.value.pcToken = '';
      friendsStatus.value = 'auth_required';
      pcAuthForm.value.error = m.msg || '';
      persistToDisk(true);
      notify(m.msg || 'Session expired', 'error');
      return;
    }
    if (m.t === 'live_response') {
      const pending = liveRequests.get(m.request);
      if (!pending) return;
      clearTimeout(pending.timeout);
      liveRequests.delete(m.request);
      if (m.error) pending.reject(m.error);
      else pending.resolve(m.pack);
      return;
    }
    if (m.t === 'live_changed') {
      recordLiveView(m.pack);
      for (const inst of instances.value) {
        if (inst.livePack?.id === m.pack?.id && inst.livePack.revision < m.pack.revision) queueLiveSync(inst);
      }
      return;
    }
    if (m.t === 'state') {
      if (!fHelloAcked) {
        fHelloAcked = true;
        friendsStatus.value = 'online';
        liveViews.value = {};
        sendPresence();
        resumeLivePacks();
      }
      if (Number.isFinite(m.onlineCount)) friendsOnlineCount.value = m.onlineCount;
      const prev = friendsState.value;
      const seenF = new Set();
      const dedupFriends = (m.friends || []).filter((f) => {
        const k = String(f?.name || '').toLowerCase();
        if (!k || seenF.has(k)) return false;
        seenF.add(k);
        return true;
      });
      friendsState.value = { friends: dedupFriends, requests: m.requests, inbox: m.inbox };
      const cached = load('mcl.friends', []);
      const serverKeys = new Set((m.friends || []).map(f => String(f.name || '').toLowerCase()));
      const missing = Array.isArray(cached) ? cached.filter(c => c?.name && !serverKeys.has(String(c.name).toLowerCase())) : [];
      if (!fRestoredSent && missing.length) {
        fRestoredSent = true;
        friendsSend({ t: 'restore_friends', items: missing });
      } else {
        save('mcl.friends', (m.friends || []).map(f => ({
          name: f.name, nick: f.nick || friendDisplayName(f), avatar: f.avatar || '',
          accountType: f.accountType || 'offline', bio: f.bio || '', lastSeen: f.lastSeen || null,
        })));
      }
      if (!fFirstState) {
        if (m.requests.length > prev.requests.length) notify(t('friendRequestNew'), 'info');
        if (m.inbox.length > prev.inbox.length) notify(t('friendShareNew', { name: friendDisplayName(m.inbox[m.inbox.length - 1].from) }), 'info');
      }
      fFirstState = false;
      if (Array.isArray(m.syncs) && m.syncs.length) {
        for (const s of m.syncs) {
          friendsSend({ t: 'sync_clear', id: s.id });
          const targetInst = instances.value.find(x => !x.livePack && x.syncFrom?.sid === s.sid && keyForShare(x.syncFrom.owner) === keyForShare(s.from));
          if (targetInst) {
            try {
              const raw = String(s.code || '').trim().replace(/^MCL1:/, '');
              const data = JSON.parse(decodeURIComponent(escape(atob(raw))));
              if (data?.v === 1 && Array.isArray(data.m)) syncExistingInstance(targetInst, data, friendDisplayName(s.from));
            } catch { /* ignore */ }
          }
        }
      }
    } else if (m.t === 'error') {
      if (pcAuthForm.value.loading) {
        clearTimeout(authDeadline);
        pcAuthForm.value.loading = false;
        pcAuthForm.value.error = m.msg || '';
      }
      notify(m.msg, 'error');
    }
  };
  ws.onclose = () => {
    if (fws !== ws) return;
    friendsStatus.value = 'error';
    if (pcAuthForm.value.loading) { failAuth(); return; }
    fTimer = setTimeout(friendsConnect, Math.min(30000, 2000 * 2 ** reconnectAttempt++) + Math.random() * 500);
  };
}
let fDebounce = null;
watch(() => [settings.value.friendsServer, friendHandle.value, settings.value.pcToken, settings.value.onboarded], () => {
  clearTimeout(fDebounce);
  fDebounce = setTimeout(friendsConnect, 600);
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
watch([activeIds, busyCount], () => {
  if (busyCount.value) return;
  for (const inst of instances.value) {
    if (inst.livePack && (inst.livePack.dirty || liveViews.value[inst.livePack.id]?.revision > inst.livePack.revision)) {
      queueLiveSync(inst);
    }
  }
}, { deep: true });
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
  friendsSend({ t: 'add', to: n });
  friendInput.value = '';
}
async function sendBuildToFriend(f, instOverride = null) {
  const inst = instOverride || activeInstance.value;
  if (!inst) return;
  try {
    const code = await ensureLiveCode(inst);
    friendsSend({
      t: 'share', to: f.name, code, instName: inst.name, mcVersion: inst.version,
      loader: inst.loader, modsCount: Object.keys(inst.installedFiles || {}).length,
    });
    notify(t('friendSent', { name: f.name, inst: inst.name }), 'success');
  } catch (e) { notify(liveError(e), 'error', 'live-transfer'); }
}
async function importFromInbox(item) {
  const applied = await importShareCode(item.code, item.from);
  if (applied || !item.code.startsWith('MCL2:')) friendsSend({ t: 'inbox_clear', id: item.id });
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
      livePack: undefined,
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
async function exportCurrentMrpack(inst) {
  if (!inst) return;
  try {
    const bytes = await withBusy(() => invoke('export_mrpack', {
      instanceId: inst.id, name: inst.name, version: inst.version, loader: inst.loader,
    }));
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/x-modrinth-modpack+zip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const cleanName = inst.name.trim().replace(/[\\/:*?"<>|]/g, '_');
    a.download = `${cleanName || 'modpack'}.mrpack`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    notify(t('exportedMrpackMsg', { name: inst.name }), 'success');
  } catch (e) { notify(e, 'error'); }
}
const importDirPath = ref('');
async function openImportStep() {
  createStep.value = 'import';
  if (!importDirPath.value) {
    try { importDirPath.value = await invoke('get_default_mc_dir'); } catch { /* ignore */ }
  }
}
async function runImportInstance() {
  const src = importDirPath.value.trim();
  if (!src) return;
  const id = newId();
  const name = newInst.value.name.trim() || 'Imported';
  showCreate.value = false;
  try {
    const n = await withBusy(() => invoke('import_instance_from_dir', { sourcePath: src, instanceId: id }));
    instances.value.push({
      id, name, version: newInst.value.version, loader: newInst.value.loader,
      created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
    });
    selectedId.value = id;
    targetId.value = id;
    notify(t('importedMsg', { n }), 'success');
    go('instance', { id, tab: 'content' });
  } catch (e) { notify(e, 'error'); }
}
async function deleteInstance(inst) {
  if (isBusy.value || !await persistToDisk(true)) return;
  try { await invoke('delete_instance_dir', { instanceId: inst.id }); }
  catch (e) { notify(e, 'error'); return; }
  notify(t('recoverDone'), 'success');
  instances.value = instances.value.filter(i => i.id !== inst.id);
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
  preLaunchInstalling.value = true;
  let allOk = true;
  try {
    for (const d of modal.deps) {
      const ok = await installProject(d.slug, 'mod', d.title, d.icon_url || '', modal.inst, { silent: false, force: true, skipSync: true });
      if (!ok) allOk = false;
    }
    pushBuildSync(modal.inst);
    if (allOk) {
      preLaunchDepsModal.value = null;
      play(modal.inst, modal.serverOverride, true);
    } else {
      await checkMissingDeps(modal.inst);
      preLaunchDepsModal.value = missingDeps.value.length ? { ...modal, deps: missingDeps.value } : null;
    }
  } finally {
    preLaunchInstalling.value = false;
  }
}
async function play(inst, serverOverride = '', skipDepCheck = false, confirmVersion = null) {
  if (!inst || inst.installing || savingVersion.value || backingUpWorld.value || !diskReady || isRunning(inst.id) || modOperation.value || liveApplyCount.value) return;
  const id = inst.id;
  const operation = newId();
  launches[id] = { operation, rpcGame: { name: inst.name, version: inst.version, loader: inst.loader }, phase: 'checking', sent: false, stopped: false, spawned: false };
  const launch = launches[id];
  let retryVersion = null;
  try {
    if (!skipDepCheck && tauri && inst.loader !== 'vanilla') {
      let deps;
      try {
        // The metadata request is read-only. Stop waiting immediately and ignore late results.
        deps = await Promise.race([
          invoke('check_missing_deps', { instanceId: id, spec: specOf(inst) }),
          new Promise(resolve => { launch.stopChecking = resolve; }),
        ]);
      } catch (e) {
        if (launch.stopped || !await confirmAction(t('checkSkipped') + ' ' + safeLog(e), t('play'))) return;
      }
      if (launch.stopped || !instById(id)) return;
      if (Array.isArray(deps) && deps.length) {
        preLaunchDepsModal.value = { inst, serverOverride, deps };
        return;
      }
    }
    selectedId.value = id;
    logBuffer.delete(id);
    logsByInstance.value = { ...logsByInstance.value, [id]: '' };
    crashDismissed.value = { ...crashDismissed.value, [id]: false };
    launch.phase = 'preparing';
    launch.sent = true;
    const outcome = await invoke('launch_instance', {
      operation, confirmVersion, concurrency: downloadLimit(settings.value.maxConcurrentDownloads),
      spec: specOf(inst),
      username: activeUsername.value.trim() || 'Steve',
      instanceId: inst.id,
      memoryMb: memory(Number(inst.memoryMb || settings.value.memoryMb)),
      javaPath: inst.javaPath || settings.value.javaPath || '',
      sharedData: settings.value.sharedData !== false,
      launchOpts: {
        jvm_args: inst.jvmArgs || settings.value.defaultJvmArgs || '',
        env_vars: settings.value.defaultEnvVars || '',
        win_width: Number(inst.winWidth) || null,
        win_height: Number(inst.winHeight) || null,
        server_address: serverOverride || inst.serverAddress || '',
      },
      auth: settings.value.accountType === 'elyby' && settings.value.elyby?.accessToken
        ? { kind: 'elyby', uuid: settings.value.elyby.uuid, access_token: settings.value.elyby.accessToken }
        : { kind: 'offline' },
    });
    if (outcome.started != null) {
      sessionTime(inst, outcome);
      persistToDisk(true);
    }
    if (outcome.error) throw new Error(outcome.error);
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
      notify(t('errLaunch', { name: inst.name, e: reason }), 'error');
      go('instance', { id, tab: 'logs' });
    }
  } finally {
    if (launches[id]?.operation === operation) delete launches[id];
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
  try {
    await invoke('stop_instance', { instanceId: id, operation: launch.operation });
  } catch (e) {
    launch.stopped = false;
    notify(e, 'error');
  }
}
function stop(inst) {
  const launch = launches[inst?.id];
  if (!launch || launch.stopped) return;
  launch.stopped = true;
  launch.phase = 'stopping';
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
const tagIcons = ref({});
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
const gameVersions = ref([]);
const categoryTags = ref([]);
const loaderTags = ref([]);
const mcList = ref([]);
const mcCache = Object.create(null);
const mcRequest = generation();
const loadingVersions = ref(false);
const releaseVersions = computed(() => {
  const list = mcList.value.filter(v => showSnapshots.value || v.kind === 'release').map(v => v.id);
  if (list.length) return list;
  const fb = gameVersions.value.filter(v => showSnapshots.value || v.version_type === 'release').map(v => v.version);
  return fb.length ? fb : ['1.21.4', '1.21.1', '1.20.1'];
});
async function loadMcVersions(loader) {
  const current = mcRequest();
  loadingVersions.value = true;
  try {
    if (!mcCache[loader]) mcCache[loader] = await invoke('get_mc_versions', { loader });
    if (!current()) return false;
    mcList.value = mcCache[loader];
    return true;
  } catch (e) {
    if (current()) {
      mcList.value = [];
      notify(t('errLoadVersions', { e }), 'error');
    }
    return false;
  } finally { if (current()) loadingVersions.value = false; }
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
async function loadTags() {
  const get = (kind) => invoke('get_tags', { kind }).catch(() => []);
  const [gv, cat, ld] = await Promise.all([get('game_version'), get('category'), get('loader')]);
  gameVersions.value = gv;
  categoryTags.value = cat;
  loaderTags.value = ld;
  const icons = {};
  [...cat, ...ld].forEach(item => { const s = safeSvg(item.icon); if (s) icons[item.name] = s; });
  tagIcons.value = icons;
  if (!gv.length) notify(t('errLoadFilters'), 'error');
}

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
const browsePillsRef = ref(null);
const browsePillBtnRefs = {};
const browsePill = ref({ left: 0, top: 0, width: 0, height: 0, visible: false, ready: false });
let browsePillTimer = null;
let browsePillRaf = 0;
function setBrowsePillBtnRef(id, el) {
  if (el) {
    browsePillBtnRefs[id] = el;
    if (id === projectType.value && !browsePill.value.visible) {
      nextTick(() => updateBrowsePill(false));
    }
  } else {
    delete browsePillBtnRefs[id];
  }
}
watch(browsePillsRef, (el) => {
  if (el) nextTick(() => updateBrowsePill(false));
});
function updateBrowsePill(animate = false, prevId = null) {
  clearTimeout(browsePillTimer);
  cancelAnimationFrame(browsePillRaf);
  const nextEl = browsePillBtnRefs[projectType.value];
  if (!nextEl) return;
  const target = {
    left: nextEl.offsetLeft,
    top: nextEl.offsetTop,
    width: nextEl.offsetWidth,
    height: nextEl.offsetHeight,
  };
  const prevEl = prevId ? browsePillBtnRefs[prevId] : null;
  if (animate && prevEl && prevEl !== nextEl && prevEl.offsetTop === nextEl.offsetTop) {
    const minLeft = Math.min(prevEl.offsetLeft, target.left);
    const maxRight = Math.max(prevEl.offsetLeft + prevEl.offsetWidth, target.left + target.width);
    browsePill.value = {
      left: minLeft,
      top: target.top,
      width: maxRight - minLeft,
      height: target.height,
      visible: true,
      ready: true,
    };
    browsePillTimer = setTimeout(() => {
      const el = browsePillBtnRefs[projectType.value];
      if (!el) return;
      browsePill.value = {
        left: el.offsetLeft,
        top: el.offsetTop,
        width: el.offsetWidth,
        height: el.offsetHeight,
        visible: true,
        ready: true,
      };
    }, 110);
    return;
  }
  browsePill.value = { ...target, visible: true, ready: false };
  browsePillRaf = requestAnimationFrame(() => {
    browsePill.value.ready = true;
  });
}
watch(lang, () => {
  if (route.value.name === 'browse') {
    nextTick(() => updateBrowsePill(false));
    if (projectType.value === 'minecraft_java_server') refilter();
  }
});
const query = ref('');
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
let tagsPromise = Promise.resolve();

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
let searchSeq = 0;
function scheduleSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { page.value = 0; searchMods(); }, 280);
}
let cisServerCache = null;
let cisServerCacheKey = '';
async function searchMods() {
  const seq = ++searchSeq;
  loadingHits.value = true;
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
      totalHits.value = matches.length;
      if (!saved) loadServerMeta(hits.value);
      return;
    }
    if (isSrv && serverSource.value === 'all' && !query.value.trim() && lang.value === 'ru' && sortBy.value === 'relevance') {
      const cacheKey = facets;
      if (!cisServerCache || cisServerCacheKey !== cacheKey) {
        const queries = ['funtime', 'снг', 'aormio', 'prostotrainer', 'майнкрафт', 'анархия', 'гриф', 'выживание', 'сервер'];
        const results = await Promise.all(
          queries.map(q => invoke('search_mods', { query: q, facets, index: 'follows', limit: 15, offset: 0 }).catch(() => ({ hits: [] })))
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
      totalHits.value = cisServerCache.length;
      return;
    }

    const effectiveIndex = isSrv && sortBy.value === 'relevance' ? 'follows' : sortBy.value;
    const res = await invoke('search_mods', {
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
    totalHits.value = outTotal;
    if (isSrv) loadServerMeta(outHits);
  } catch (e) {
    if (seq === searchSeq) notify(t('errSearch', { e }), 'error');
  } finally {
    if (seq === searchSeq) loadingHits.value = false;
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
function setType(id) {
  if (projectType.value === id) return;
  const prevId = projectType.value;
  projectType.value = id;
  fCategories.value = []; fLoaders.value = [];
  applyInstanceFilters();
  refilter();
  nextTick(() => updateBrowsePill(true, prevId));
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
const scanning = ref(false);
const scannedInstances = new Set();
async function scanInstalled(inst = targetInstance.value, showToast = false, force = false) {
  if (!inst || scanning.value || !tauri) return;
  if (!force && !showToast && scannedInstances.has(inst.id)) return;
  scanning.value = true;
  try {
    const res = await invoke('scan_installed_content', { instanceId: inst.id });
    const existing = new Set((res.existing_files || []).map(f => f.toLowerCase()));
    const kept = {};
    for (const [slug, file] of Object.entries(inst.installedFiles || {})) {
      if (existing.has(String(file).toLowerCase())) kept[slug] = file;
    }
    inst.installedFiles = { ...kept, ...(res.detected || {}) };
    scannedInstances.add(inst.id);
    if (showToast) notify(t('scanDone', { n: Object.keys(res.detected || {}).length }), 'success');
  } catch (e) {
    if (showToast) notify(e, 'error');
  } finally {
    scanning.value = false;
  }
}

async function ensureBrowse() {
  if (!browseReady) {
    browseReady = true;
    await tagsPromise;
    applyInstanceFilters();
    scanInstalled(targetInstance.value);
    searchMods();
  }
}
function openBrowse(instId = null, type = null, sort = null) {
  if (instId) { targetId.value = instId; browseReady = false; }
  if (type) { projectType.value = type; fCategories.value = []; fLoaders.value = []; browseReady = false; }
  if (sort) { sortBy.value = sort; browseReady = false; }
  go('browse');
}
watch(targetId, () => { if (browseReady) { applyInstanceFilters(); scanInstalled(targetInstance.value); refilter(); } });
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
const installFilteredVers = computed(() => {
  const m = installModal.value;
  if (!m) return [];
  const base = m.supportedVersions?.length ? m.supportedVersions : releaseVersions.value;
  const q = installVerQuery.value.trim().toLowerCase();
  return q ? base.filter(v => v.toLowerCase().includes(q)) : base;
});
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
    const detail = await invoke('get_project_detail', { slug });
    const m = installModal.value;
    if (!m || m.slug !== slug) return;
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
  if (!m) return;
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
    await installProject(m.slug, m.type, m.title, m.iconUrl, created);
  }
}
function onInstallClick(slug, type, title, iconUrl = '') {
  if (installedSet.value.has(slug)) askUninstall(slug, type, title);
  else openInstallModal(slug, type, title, iconUrl);
}
function askUninstall(slug, type, title) {
  const inst = targetInstance.value;
  if (!inst) return;
  confirmUninstall.value = { slug, type, title, instanceId: inst.id, instName: inst.name, file: inst.installedFiles?.[slug] || '' };
  if (settings.value.skipMinorConfirm) doUninstall();
}
async function doUninstall() {
  const c = confirmUninstall.value;
  const inst = instById(c?.instanceId);
  confirmUninstall.value = null;
  if (!c || !inst) return;
  const folder = folderFor(c.type, inst);
  if (!folder || !c.file) { notify(t('errCantFindFile'), 'error'); return; }
  try {
    await invoke('remove_content', { folder, fileName: c.file });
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
  if (!inst || !project.value) return;
  const file = ver.files.find(f => f.primary) || ver.files[0];
  const folder = folderFor(project.value.project_type, inst);
  if (!file || !folder) { notify(t('errCantInstallVer'), 'error'); return; }
  const key = ver.id;
  if (installing.value.includes(key) || inst.installedFiles?.[project.value.slug] === file.filename) return;
  installing.value.push(key);
  const taskId = startTask(project.value.title, ver.version_number || t('downloadingContent'), project.value.icon_url || '', key);
  customStatus.value = t('downloadingMod', { title: project.value.title });
  try {
    const res = await withBusy(() => invoke('install_mod_file', {
      url: file.url, filename: file.filename, sha1: file.hashes.sha1, folder,
      title: project.value.title,
      dependencies: (ver.dependencies || []).filter(d => d.dependency_type === 'required' && d.project_id).map(d => d.project_id),
      spec: specOf(inst), useLoader: project.value.project_type === 'mod', taskKey: key,
    }));
    inst.installedFiles = { ...(inst.installedFiles || {}), [project.value.slug]: res.file };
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
    project.value = detail;
    projectVersions.value = vers;
    projectDeps.value = [];
    const firstVer = compatVersions.value[0] || vers[0];
    const depList = (firstVer?.dependencies || []).filter(d => d.project_id).slice(0, 10);
    if (depList.length) {
      Promise.all(depList.map(async (d) => {
        try {
          const p = await invoke('get_project_detail', { slug: d.project_id });
          return { ...p, depType: d.dependency_type };
        } catch { return null; }
      })).then(items => { if (valid()) projectDeps.value = items.filter(Boolean); });
    }
  } catch (e) {
    if (valid()) notify(t('errLoadProject', { e }), 'error');
  } finally {
    if (current()) projectLoading.value = false;
  }
}
const isVersionInstalled = (v) => {
  const f = v.files.find(x => x.primary) || v.files[0];
  return !!f && targetInstance.value?.installedFiles?.[project.value?.slug] === f.filename;
};
const openProject = (slug) => go('project', { slug });
const compatVersions = computed(() => {
  const inst = targetInstance.value;
  if (!onlyCompatible.value || !inst || project.value?.project_type === 'modpack') return projectVersions.value;
  return projectVersions.value.filter(v =>
    v.game_versions.includes(inst.version) &&
    (inst.loader === 'vanilla' || v.loaders.includes(inst.loader) || (inst.loader === 'quilt' && v.loaders.includes('fabric'))));
});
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
const contentLoading = ref(false);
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
watch(showCreate, open => {
  if (!open && instTab.value === 'options' && routeInstance.value) loadMcVersions(versionDraft.value.loader);
});
async function saveVersionDraft() {
  const inst = routeInstance.value;
  const draft = versionDraft.value;
  if (!inst || !versionChanged.value || inst.livePack || isBusy.value || savingVersion.value || loadingVersions.value) return;
  savingVersion.value = true;
  try {
    if (!await persistToDisk(true)) return;
    if (draft.backup && !await backupBeforeChange(inst)) return;
    if (versionDraft.value !== draft || routeInstance.value !== inst || inst.livePack || isBusy.value) return;
    const previous = { version: inst.version, loader: inst.loader };
    Object.assign(inst, { version: draft.version, loader: draft.loader });
    if (!await persistToDisk(true)) {
      Object.assign(inst, previous);
      return;
    }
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

const updateForFile = (fileName) =>
  tabUpdates.value.find(u => u.old_file === fileName);

const incompatForFile = (fileName) =>
  tabIncompatible.value.find(x => x.file_name === fileName);

const projectIconCache = ref({});
let iconResolveInFlight = new Set();
function iconForFile(fileName) {
  if (!fileName) return '';
  const clean = fileName.replace(/\.disabled$/, '');
  const u = updateForFile(fileName) || updateForFile(clean);
  if (u?.icon_url) return u.icon_url;
  const inc = incompatForFile(fileName) || incompatForFile(clean);
  if (inc?.icon_url) return inc.icon_url;
  const slug = slugForFile(fileName);
  return slug ? (projectIconCache.value[slug] || '') : '';
}
async function resolveContentIcons() {
  const slugs = new Set();
  for (const c of contentList.value) {
    const s = slugForFile(c.file_name);
    if (s && !(s in projectIconCache.value) && !iconResolveInFlight.has(s)) slugs.add(s);
  }
  for (const u of updatesList.value) {
    if (u.slug && u.icon_url && !(u.slug in projectIconCache.value)) {
      projectIconCache.value = { ...projectIconCache.value, [u.slug]: u.icon_url };
    }
  }
  const list = [...slugs];
  if (!list.length) return;
  for (const s of list) iconResolveInFlight.add(s);
  try {
    for (let i = 0; i < list.length; i += 60) {
      const chunk = list.slice(i, i + 60);
      const r = await fetch(`https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(chunk))}`);
      if (!r.ok) continue;
      const arr = await r.json();
      const patch = {};
      for (const s of chunk) patch[s] = '';
      for (const p of (arr || [])) {
        if (p?.slug) patch[p.slug] = p.icon_url || '';
        if (p?.id) patch[p.id] = p.icon_url || '';
      }
      projectIconCache.value = { ...projectIconCache.value, ...patch };
    }
  } catch {
  } finally {
    for (const s of list) iconResolveInFlight.delete(s);
  }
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
  const lower = clean.toLowerCase();
  for (const [slug, f] of Object.entries(inst.installedFiles || {})) {
    if (String(f).replace(/\.disabled$/, '').toLowerCase() === lower) return slug;
  }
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
async function pickLocalContent(event) {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (routeInstance.value) await importContentFiles(routeInstance.value, files);
}
async function importContentFiles(inst, files) {
  if (!files.length) return;
  let added = 0;
  for (const file of files) {
    const low = file.name.toLowerCase();
    try {
      if (low.endsWith('.mrpack')) {
        if (file.size > 256 * 1024 ** 2) throw new Error(t('packLarge'));
        if (inst.livePack) {
          notify(t('liveImportPackSeparately'), 'error');
          continue;
        }
        const buf = await file.arrayBuffer();
        const taskId = startTask(file.name, t('downloadingContent'));
        try {
          const res = await installWithPresence(() => invoke('install_modpack_bytes', {
            taskId, concurrency: downloadLimit(settings.value.maxConcurrentDownloads),
            bytes: Array.from(new Uint8Array(buf)), instanceId: inst.id,
          }));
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
      } else if (low.endsWith('.jar')) {
        const buf = await file.arrayBuffer();
        await invoke('save_dropped_file', {
          folder: `instances/${inst.id}/mods`,
          fileName: file.name,
          bytes: Array.from(new Uint8Array(buf)),
        });
        added++;
      } else if (low.endsWith('.zip')) {
        const sub = contentKind.value === 'shaderpacks' ? 'shaderpacks' : 'resourcepacks';
        const buf = await file.arrayBuffer();
        await invoke('save_dropped_file', {
          folder: `instances/${inst.id}/${sub}`,
          fileName: file.name,
          bytes: Array.from(new Uint8Array(buf)),
        });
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

const updatesCache = new Map();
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
async function checkUpdates(inst = routeInstance.value, showToast = false) {
  if (!inst || !tauri) return;
  const reqId = ++updatesReqSeq;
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
    const res = await invoke('check_content_updates', { instanceId: targetId, spec: specOf(inst) });
    const list = Array.isArray(res) ? res : (res.updates || []);
    const incompat = Array.isArray(res) ? [] : (res.incompatible || []);
    if (reqId !== updatesReqSeq || routeInstance.value?.id !== targetId || specOf(inst) !== spec) return;
    updatesCache.set(cacheKey, { ts: Date.now(), list, incompat });
    updatesList.value = list;
    incompatibleList.value = incompat;
    if (showToast && !list.length && !incompat.length) notify(t('noUpdatesFound'), 'info');
  } catch (e) {
    if (showToast && reqId === updatesReqSeq) notify(e, 'error');
  } finally {
    if (reqId === updatesReqSeq) checkingUpdates.value = false;
  }
}

async function disableAllIncompatible(inst = routeInstance.value) {
  if (!inst) return;
  const targets = incompatibleList.value.filter(x => x.enabled);
  if (!targets.length) return;
  let count = 0;
  for (const item of targets) {
    try {
      await invoke('toggle_content', { folder: `instances/${inst.id}/${item.folder}`, fileName: item.file_name });
      item.enabled = false;
      if (!item.file_name.endsWith('.disabled')) item.file_name += '.disabled';
      count++;
    } catch { /* ignore */ }
  }
  invalidateUpdatesCache(inst.id);
  await refreshContent();
  notify(t('disabledIncompatible', { n: count }), 'success');
}

async function applyUpdate(u, inst = routeInstance.value, silent = false, skipSync = false) {
  if (!inst || updatingFiles.value.includes(u.old_file)) return false;
  updatingFiles.value.push(u.old_file);
  const taskId = startTask(u.title, u.new_version_number || t('downloadingContent'), u.icon_url || '', u.old_file);
  customStatus.value = t('downloadingMod', { title: u.title });
  try {
    const newFile = await withBusy(() => invoke('apply_content_update', { instanceId: inst.id, update: u }));
    const cleanNew = newFile.replace(/\.disabled$/, '');
    inst.installedFiles = { ...(inst.installedFiles || {}), [u.slug]: cleanNew };
    if (routeInstance.value?.id === inst.id) {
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

async function refreshModSnapshot(inst) {
  if (!inst || !tauri) return;
  try {
    const available = await invoke('has_mod_snapshot', { instanceId: inst.id });
    if (routeInstance.value?.id === inst.id) modSnapshotId.value = available ? inst.id : null;
  } catch (e) {
    notify(e, 'error');
  }
}

watch(() => routeInstance.value?.id, () => {
  modSnapshotId.value = null;
  refreshModSnapshot(routeInstance.value);
});

async function applySelectedMods(inst, updates) {
  modOperation.value = true;
  try {
    const files = await withBusy(() => invoke('apply_mod_batch', { instanceId: inst.id, updates }));
    inst.modRollbackFiles = Object.fromEntries(
      updates.map(u => [u.slug, u.old_file.replace(/\.disabled$/, '')]),
    );
    inst.installedFiles = {
      ...inst.installedFiles,
      ...Object.fromEntries(updates.map((u, i) => [u.slug, files[i].replace(/\.disabled$/, '')])),
    };
    notify(t('updatedAllDone', { n: files.length }), 'success');
    pushBuildSync(inst);
    await refreshModSnapshot(inst);
    invalidateUpdatesCache(inst.id);
    await refreshContent();
    await checkUpdates(inst);
    await checkMissingDeps(inst);
  } catch (e) {
    notify(t('errInstall', { e }), 'error');
    await refreshModSnapshot(inst);
  } finally {
    modOperation.value = false;
  }
}

async function restoreMods() {
  const inst = rollbackTarget.value;
  if (!inst || modOperation.value || isRunning(inst.id)) return;
  rollbackTarget.value = null;
  modOperation.value = true;
  try {
    await withBusy(() => invoke('restore_mod_snapshot', { instanceId: inst.id }));
    inst.installedFiles = { ...inst.installedFiles, ...inst.modRollbackFiles };
    delete inst.modRollbackFiles;
    pushBuildSync(inst);
    notify(t('modsRestored'), 'success');
    await refreshModSnapshot(inst);
    invalidateUpdatesCache(inst.id);
    await scanInstalled(inst, false, true);
    await refreshContent();
    await checkUpdates(inst);
    await checkMissingDeps(inst);
  } catch (e) {
    notify(e, 'error');
  } finally {
    modOperation.value = false;
  }
}

const updatePreviewModal = ref(null);
function openUpdatePreview(inst = routeInstance.value) {
  if (!inst || modOperation.value || !tabUpdates.value.length) return;
  updatePreviewModal.value = {
    inst,
    backup: false,
    items: tabUpdates.value.map(u => ({ ...u, selected: true })),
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

const filteredContent = computed(() => {
  const q = contentSearch.value.trim().toLowerCase();
  return contentList.value.filter(c => !q || c.file_name.toLowerCase().includes(q));
});
const newContentRequest = generation();
async function refreshContent() {
  const inst = routeInstance.value;
  const kind = contentKind.value;
  if (!inst) return;
  const current = newContentRequest();
  const valid = () => current() && routeInstance.value?.id === inst.id && kind === contentKind.value;
  if (!contentList.value.length) contentLoading.value = true;
  try {
    const list = await invoke('list_content', { folder: 'instances/' + inst.id + '/' + kind });
    if (!valid()) return;
    contentList.value = list;
    scanInstalled(inst);
  } catch (e) {
    if (!valid()) return;
    contentList.value = [];
    notify(e, 'error');
  } finally {
    if (current()) contentLoading.value = false;
  }
}
async function toggleContent(c) {
  const inst = routeInstance.value;
  try {
    await invoke('toggle_content', { folder: `instances/${inst.id}/${contentKind.value}`, fileName: c.file_name });
    const nextEnabled = !c.enabled;
    const nextName = nextEnabled ? c.file_name.replace(/\.disabled$/, '') : `${c.file_name}.disabled`;
    incompatibleList.value = incompatibleList.value.map(x =>
      x.folder === contentKind.value && x.file_name === c.file_name ? { ...x, enabled: nextEnabled, file_name: nextName } : x
    );
    updatesList.value = updatesList.value.map(u =>
      u.folder === contentKind.value && u.old_file === c.file_name ? { ...u, enabled: nextEnabled, old_file: nextName } : u
    );
    invalidateUpdatesCache(inst.id);
    pushBuildSync(inst);
    await refreshContent();
  } catch (e) { notify(e, 'error'); }
}
async function removeContent(c) {
  const inst = routeInstance.value;
  if (!inst || isRunning(inst.id)) return;
  const kind = contentKind.value;
  if (!settings.value.skipMinorConfirm &&
      !await confirmAction(t('uninstallModalTitle', { title: c.file_name }) + ' ' + t('recoverContent'), t('recoverMove'))) return;
  if (routeInstance.value?.id !== inst.id || contentKind.value !== kind) return;
  try {
    await invoke('remove_content', { folder: `instances/${inst.id}/${contentKind.value}`, fileName: c.file_name });
    const base = c.file_name.replace(/\.disabled$/, '');
    inst.installedFiles = Object.fromEntries(Object.entries(inst.installedFiles || {}).filter(([, f]) => f !== base));
    incompatibleList.value = incompatibleList.value.filter(x => !(x.folder === contentKind.value && x.file_name === c.file_name));
    updatesList.value = updatesList.value.filter(u => !(u.folder === contentKind.value && u.old_file === c.file_name));
    invalidateUpdatesCache(inst.id);
    pushBuildSync(inst);
    await refreshContent();
  } catch (e) { notify(e, 'error'); }
}
function setContentKind(k) { contentKind.value = k; refreshContent(); }
function setInstTab(tabName) {
  instTab.value = tabName;
  if (tabName === 'content') { refreshContent(); scanInstalled(routeInstance.value); checkUpdates(routeInstance.value); checkMissingDeps(routeInstance.value); }
  if (tabName === 'worlds' && routeInstance.value) loadWorldsAndShots(routeInstance.value);
  if (tabName === 'options' && routeInstance.value) loadMcVersions(versionDraft.value.loader);
}

/* Missing dependencies check */
const missingDeps = ref([]);
const checkingDeps = ref(false);
const installingDeps = ref(false);
let depsReqSeq = 0;
async function checkMissingDeps(inst = routeInstance.value) {
  if (!inst || !tauri) return;
  const reqId = ++depsReqSeq;
  const targetId = inst.id;
  if (inst.loader === 'vanilla') {
    checkingDeps.value = false;
    if (routeInstance.value?.id === targetId) missingDeps.value = [];
    return;
  }
  const spec = specOf(inst);
  checkingDeps.value = true;
  try {
    const deps = await invoke('check_missing_deps', { instanceId: targetId, spec: specOf(inst) });
    if (reqId === depsReqSeq && routeInstance.value?.id === targetId && specOf(inst) === spec) {
      missingDeps.value = deps;
    }
  } catch {
    if (reqId === depsReqSeq && routeInstance.value?.id === targetId && specOf(inst) === spec) {
      missingDeps.value = [];
    }
  } finally {
    if (reqId === depsReqSeq) checkingDeps.value = false;
  }
}
async function installAllMissingDeps(inst = routeInstance.value) {
  if (!inst || !missingDeps.value.length || installingDeps.value) return;
  installingDeps.value = true;
  try {
    for (const d of [...missingDeps.value]) {
      await installProject(d.slug, 'mod', d.title, d.icon_url || '', inst, { force: true, skipSync: true });
    }
    pushBuildSync(inst);
    await refreshContent();
    await checkMissingDeps(inst);
    if (!missingDeps.value.length) notify(t('allDepsInstalled'), 'success');
  } finally {
    installingDeps.value = false;
  }
}

/* Worlds & Screenshots */
const worldsList = ref([]);
const worldsLoading = ref(false);
const backingUpWorld = ref('');
const screenshotsList = ref([]);
const screenshotsLoading = ref(false);
const lightboxShot = ref(null);
const newWorldRequest = generation();
async function loadWorldsAndShots(inst = routeInstance.value) {
  if (!inst || !tauri) return;
  const sharedData = settings.value.sharedData !== false;
  const current = newWorldRequest();
  const loadList = async (command, list, loading) => {
    loading.value = true;
    list.value = [];
    try {
      const result = await invoke(command, { instanceId: inst.id, sharedData });
      if (current() && routeInstance.value?.id === inst.id && settings.value.sharedData === sharedData) list.value = result;
    } catch (e) {
      if (current() && routeInstance.value?.id === inst.id) notify(e, 'error');
    } finally { if (current()) loading.value = false; }
  };
  await Promise.all([loadList('list_worlds', worldsList, worldsLoading), loadList('list_screenshots', screenshotsList, screenshotsLoading)]);
}
watch(() => settings.value.sharedData, () => {
  if (routeInstance.value && instTab.value === 'worlds') loadWorldsAndShots();
});
async function backupBeforeChange(inst) {
  if (isBusy.value || backingUpWorld.value) { notify(t('busyHint')); return false; }
  const sharedData = settings.value.sharedData !== false;
  backingUpWorld.value = '*';
  try {
    const n = await invoke('backup_instance_worlds', { instanceId: inst.id, sharedData });
    if (n > 0) {
      inst.lastWorldBackup = Date.now();
      notify(t('backupsCompleted', { n }), 'success');
    } else notify(t('noWorlds'));
    return sharedData === settings.value.sharedData;
  } catch (e) {
    notify(String(e).includes('WORLD_BUSY') ? t('worldBusy') : t('backupStopped', { error: safeLog(e) }), 'error');
    return false;
  } finally { backingUpWorld.value = ''; }
}
async function doBackupWorld(inst, folder) {
  if (!inst || isBusy.value || backingUpWorld.value) return;
  backingUpWorld.value = folder;
  try {
    const file = await invoke('backup_world', {
      instanceId: inst.id,
      worldFolder: folder,
      sharedData: settings.value.sharedData !== false,
    });
    inst.lastWorldBackup = Date.now();
    notify(t('backupCreated', { file }), 'success');
  } catch (e) {
    notify(String(e).includes('WORLD_BUSY') ? t('worldBusy') : String(e), 'error');
  } finally {
    backingUpWorld.value = '';
  }
}

/* Servers quick-connect */
const newServerForm = ref({ name: '', address: '' });
function addServer(inst) {
  const addr = newServerForm.value.address.trim();
  if (!inst || !addr) return;
  const name = newServerForm.value.name.trim() || addr;
  inst.servers = [...(inst.servers || []), { id: newId(), name, address: addr }];
  newServerForm.value = { name: '', address: '' };
}
function removeServer(inst, idx) {
  if (!inst || !Array.isArray(inst.servers)) return;
  inst.servers = inst.servers.filter((_, i) => i !== idx);
}

/* App auto-updater */
const appUpdate = ref(null);
const checkingAppUpdate = ref(false);
const installingAppUpdate = ref(false);
async function checkAppUpdate(manual = false) {
  if (!tauri || checkingAppUpdate.value) return;
  checkingAppUpdate.value = true;
  try {
    const info = await invoke('check_app_update', { english: lang.value === 'en' });
    appUpdate.value = info || null;
    if (manual && !info) notify(t('appUpdateLatest'), 'info');
  } catch (e) {
    if (manual) notify(t('appUpdateErr', { e }), 'error');
  } finally {
    checkingAppUpdate.value = false;
  }
}
const appChangelogModal = ref(null);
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
  const cleanVer = String(ver || appVersion.value || '').replace(/^v/i, '');
  const fallbackList = preloadedBody
    ? [{ version: cleanVer, date: new Date().toISOString(), body: preloadedBody, url: `https://github.com/vansek12/planet-craft/releases/tag/v${cleanVer}` }]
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
          list.unshift({ version: cleanVer, date: new Date().toISOString(), body: preloadedBody, url: `https://github.com/vansek12/planet-craft/releases/tag/v${cleanVer}` });
        }
        if (appChangelogModal.value) {
          appChangelogModal.value = { ...appChangelogModal.value, releases: list, loading: false };
        }
        return;
      }
    }
  } catch { /* offline */ }
  if (appChangelogModal.value) {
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
  if (!tauri || installingAppUpdate.value || preventClose.value || !await persistToDisk(true)) return;
  installingAppUpdate.value = true;
  try {
    if (appUpdate.value) {
      localStorage.setItem('mcl.pendingChangelog', JSON.stringify({
        version: appUpdate.value.version,
        body: appUpdate.value.body || '',
      }));
    }
    await invoke('install_app_update');
  } catch (e) {
    localStorage.removeItem('mcl.pendingChangelog');
    notify(String(e), 'error');
    installingAppUpdate.value = false;
  }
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
const popular = ref([]);
const newMods = ref([]);
const popularModpacks = ref([]);
const popularShaders = ref([]);
const shelfLoading = reactive({});
async function loadPopular(only = '') {
  const shelves = [['mod', 'downloads', popular], ['mod', 'newest', newMods],
    ['modpack', 'downloads', popularModpacks], ['shader', 'downloads', popularShaders]];
  await Promise.allSettled(shelves.map(async ([type, index, list]) => {
    const key = type + index;
    if ((only && key !== only) || shelfLoading[key]) return;
    shelfLoading[key] = true;
    try {
      const result = await invoke('search_mods', { query: '', facets: JSON.stringify([['project_type:' + type]]), index, limit: 12, offset: 0 });
      list.value = result.hits || [];
    } finally { shelfLoading[key] = false; }
  }));
}

/* ------------------------------------------------------------------ */
/* Titlebar crumbs                                                     */
/* ------------------------------------------------------------------ */
const crumbs = computed(() => {
  const r = route.value;
  switch (r.name) {
    case 'home': return [{ label: t('navHome'), route: 'home' }];
    case 'library': return [{ label: t('navLibrary'), route: 'library' }];
    case 'settings': return [{ label: t('navSettings'), route: 'settings' }];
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
  return n === 'browse' ? 'filters' : n === 'project' ? 'project' : 'general';
});
const hidden = ref(document.hidden);
const effectsPaused = computed(() => hidden.value || runningIds.value.length > 0);
const glassEnabled = computed(() => settings.value.theme === 'liquid-glass' && !settings.value.glassReduceTransparency && !effectsPaused.value);
watch([effectsPaused, glassEnabled], () => {
  document.documentElement.dataset.paused = String(effectsPaused.value);
  document.documentElement.dataset.glass = glassEnabled.value ? 'full' : 'low';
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
watch(() => showSettingsModal.value && settingsTab.value === 'behavior' && !!rpcPreview.value?.start,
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

const shellLaunching = ref(false);
const shellExpanding = ref(false);
let expandTimer;
function animateRestore() {
  if (document.documentElement.dataset.motion !== 'full' || shellLaunching.value) return;
  shellExpanding.value = true;
  clearTimeout(expandTimer);
  expandTimer = setTimeout(() => { shellExpanding.value = false; }, 340);
}
function onTitlebarDblClick(e) {
  if (e.target?.closest?.('button, input, a, .tasks-popover')) return;
  toggleMax();
}
async function toggleMax() {
  await appWin?.toggleMaximize();
  animateRestore();
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */
const preventClose = computed(() => bootPending.value || savingVersion.value || isBusy.value || activeTasks.value.length > 0 || shareBusy.value || !!backingUpWorld.value || clearingCache.value || !!deletingVersionId.value || !!deletingOrphanId.value);
let closing = false;
async function closeWindow() {
  if (preventClose.value) {
    notify(t('busyHint'));
    return appWin?.minimize();
  }
  if (!hydrationError.value && !await persistToDisk(true) && !await confirmAction(t('unsavedExit'), t('closeLauncher'))) return;
  closing = true;
  await clearRpc();
  try { await appWin?.close(); } catch (e) { closing = false; notify(e, 'error'); }
}
onBeforeUnmount(() => {
  clearRpc();
  clearTimeout(iconTimer);
  clearTimeout(expandTimer);
  clearTimeout(previewTimer);
  clearTimeout(logTimer);
  logBuffer.clear();
  events.abort();
  subscriptions.forEach(off => off());
  clearTimeout(saveDiskTimer);
  clearTimeout(updateCheckTimer);
  clearTimeout(authDeadline);
  clearTimeout(fTimer);
  clearTimeout(fDebounce);
  toastTimers.forEach(timer => clearTimeout(timer));
  for (const timer of [createSearchTimer, searchTimer, browsePillTimer, ...liveTimers.values(), ...legacySyncTimers.values()]) clearTimeout(timer);
  for (const req of liveRequests.values()) clearTimeout(req.timeout);
  liveRequests.clear();
  if (fws) { fws.onclose = null; fws.close(); fws = null; }
});
onMounted(async () => {
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: events.signal });
  on(window, 'planetcraft-error', (e) => {
    if (e?.detail) notify(String(e.detail), 'error');
  });
  on(window, 'blur', () => { dragDepth = 0; isDraggingFiles.value = false; });
  const triggerRepaint = () => {
    const restored = hidden.value && !document.hidden;
    hidden.value = document.hidden;
    if (document.hidden) return;
    if (restored) animateRestore();
    requestAnimationFrame(() => {
      document.documentElement.style.opacity = '0.999';
      requestAnimationFrame(() => { document.documentElement.style.opacity = ''; });
    });
  };
  // Windows emits a zero-sized WM_SIZE even when WebView2 stays visible.
  let minimized = false;
  listen('tauri://resize', ({ payload }) => {
    if (!payload) return;
    const collapsed = payload.width === 0 && payload.height === 0;
    if (minimized && !collapsed && !document.hidden) animateRestore();
    minimized = collapsed;
  });
  on(document, 'visibilitychange', triggerRepaint);
  on(window, 'focus', triggerRepaint);
  on(window, 'resize', () => { fitWindow(); if (route.value.name === 'browse') updateBrowsePill(false); });
  if (route.value.name === 'browse') nextTick(() => updateBrowsePill(false));
  const hydration = hydrateFromDisk();
  on(window, 'beforeunload', () => { clearRpc(); persistToDisk(true); });
  tagsPromise = loadTags();
  on(window, 'mouseup', (e) => {
    if (e.button === 3) { e.preventDefault(); back(); }
    else if (e.button === 4) { e.preventDefault(); forward(); }
  });
  on(window, 'mousedown', (e) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
    if (openDropdown.value && !e.target?.closest?.('.cselect')) openDropdown.value = null;
  });
  on(window, 'keydown', async (e) => {
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
      e.preventDefault();
      if (e.repeat || (e.key !== 'F5' && !import.meta.env.DEV)) return;
      if (preventClose.value || installingAppUpdate.value) {
        notify(t('busyHint'));
        return;
      }
      const saved = hydrationError.value || await persistToDisk(true);
      if (saved && !preventClose.value && !installingAppUpdate.value) window.location.reload();
      return;
    }
    if (e.key === 'Escape' && safety.value) { decide(false); return; }
    if (e.key !== 'Escape' || modOperation.value || liveApplyCount.value) return;
    if (liveHistory.value) { liveHistory.value = null; return; }
    if (discardLiveChanges.value) { discardLiveChanges.value = null; return; }
    if (rollbackTarget.value) { rollbackTarget.value = null; return; }
    if (lightboxShot.value) { lightboxShot.value = null; return; }
    if (openDropdown.value || createVerOpen.value || installVerOpen.value) {
      openDropdown.value = null; createVerOpen.value = false; installVerOpen.value = false; return;
    }
    if (tasksOpen.value) { tasksOpen.value = false; return; }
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
    if (showSettingsModal.value) { showSettingsModal.value = false; return; }
  });
  tauri?.app?.getVersion?.().then((v) => { if (v) { appVersion.value = v; if (diskReady) checkPostUpdateChangelog(v); } }).catch(() => {});
  loadMcVersions('vanilla');
  loadPopular();
  listen('launcher-update', ({ payload }) => {
    if (payload?.version) appUpdate.value = payload;
  });
  listen('discord-status', ({ payload }) => { if (['off','connecting','connected','rejected','waiting'].includes(payload)) rpcStatus.value = payload; });
  listen('mc-log', (e) => {
    const p = e.payload;
    if (p?.id && launches[p.id]?.operation === p.operation) appendInstanceLog(p.id, p.line || '');
    else if (typeof p === 'string') appendInstanceLog(selectedId.value, p);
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
  listen('mc-state', ({ payload: { id, operation, phase } }) => {
    const launch = launches[id];
    if (!launch || launch.operation !== operation) return;
    if (launch.stopped && ['preparing', 'starting', 'running'].includes(phase)) {
      requestStop(id, launch);
      return;
    }
    launch.phase = phase;
    if (phase === 'running' && !launch.spawned) {
      launch.rpcStarted = Math.floor(Date.now()/1000);
      launch.spawned = true;
      const inst = instById(id);
      if (inst) inst.lastPlayed = Date.now();
      if (!runningIds.value.includes(id)) runningIds.value.push(id);
      if (settings.value.minimizeOnLaunch && appWin) appWin.minimize().catch(() => {});
    }
  });
  if (appWin?.onCloseRequested) {
    appWin.onCloseRequested(e => {
      if (!closing) { e.preventDefault(); closeWindow(); }
    }).then(off => events.signal.aborted ? off() : subscriptions.push(off)).catch(e => notify(e, 'error'));
  }
  if (tauri) invoke('physical_memory_mb').then(total => { physicalMb.value = total; }).catch(() => {});
  await hydration;
  rpcReady.value = diskReady;
  await nextTick();
  const sp = document.getElementById('splash');
  if (sp) {
    const full = document.documentElement.dataset.motion === 'full';
    const reveal = () => {
      shellLaunching.value = full;
      sp.classList.add('hide');
      setTimeout(() => { sp.remove(); shellLaunching.value = false; }, full ? 460 : 0);
    };
    setTimeout(reveal, full ? Math.max(0, 590 - performance.now()) : 0);
  }
});
watch(currentLogText, async () => {
  if (!followLogs.value || instTab.value !== 'logs') return;
  await nextTick();
  const el = document.querySelector('.logs-box');
  if (el) el.scrollTop = el.scrollHeight;
});
</script>

<template>
  <div class="shell" :class="{ compact: settings.compactMode, 'shell-launching': shellLaunching, 'shell-expanding': shellExpanding, 'modal-blurred': showSettingsModal, 'has-custom-bg': !!settings.customBg }"
       :style="settings.theme === 'liquid-glass' ? { '--glass-matte': glassOpacity } : null">

    <div v-if="settings.customBg" class="custom-bg-layer" aria-hidden="true">
      <div class="custom-bg-img" :style="customBgStyle"></div>
      <div class="custom-bg-scrim" :style="customBgScrimStyle"></div>
    </div>
    <GlassLens v-if="glassEnabled" shared />
    <SeasonalScene v-if="settings.theme === 'seasonal' && !settings.customBg" class="seasonal-wallpaper"
                   :animated="!showSettingsModal && !effectsPaused" />

    <!-- ============ Title bar ============ -->
    <header class="titlebar" data-tauri-drag-region @dblclick="onTitlebarDblClick">
      <div class="tb-left" data-tauri-drag-region>
        <div class="tb-logo" data-tauri-drag-region>
          <img :src="tintedLogoUrl || '/logo.png'" alt="" class="tb-logo-img" data-tauri-drag-region />
        </div>
        <button class="tb-arrow" :disabled="histIdx === 0" @click="back"><ChevronLeft :size="16" /></button>
        <button class="tb-arrow" :disabled="histIdx >= hist.length - 1" @click="forward"><ChevronRight :size="16" /></button>
        <div class="crumbs" data-tauri-drag-region>
          <template v-for="(c, i) in crumbs" :key="i">
            <ChevronRight v-if="i > 0" :size="14" class="secondary" data-tauri-drag-region />
            <button v-if="c.route && i < crumbs.length - 1" class="crumb-link truncate" @click="go(c.route)">{{ c.label }}</button>
            <span v-else :class="{ contrast: i === crumbs.length - 1 }" class="truncate" data-tauri-drag-region>{{ c.label }}</span>
          </template>
        </div>
      </div>
      <div class="tb-right" style="position:relative">
        <Snowflake v-if="settings.theme === 'seasonal'" class="seasonal-title-icon"
                   :size="16" aria-hidden="true" />
        <button v-if="appUpdate" class="tb-update-btn" :disabled="installingAppUpdate || preventClose"
                :title="`v${appUpdate.version}${appUpdate.body ? ' — ' + appUpdate.body : ''}`" @click="installAppUpdate">
          <RefreshCw :size="15" :class="{ spin: installingAppUpdate }" />
          <span>{{ installingAppUpdate ? t('appUpdateInstalling') : t('appUpdateInstall', { ver: appUpdate.version }) }}</span>
        </button>
        <!-- Split Tasks pill + popover anchored directly under it -->
        <div class="tb-tasks-anchor">
        <button v-if="activeTasks.length || issueTasks.length || tasks.length" class="tb-task-pill"
                :class="{ active: activeTasks.length > 0, issue: !activeTasks.length && issueTasks.length > 0 }"
                :title="t('tasksTitle')" @click="tasksOpen = !tasksOpen">
          <template v-if="activeTasks.length">
            <span class="tb-task-main">
              <RefreshCw :size="14" class="spin brand-text" />
              <span class="truncate">{{ activeTasks[0].title }}</span>
            </span>
            <span class="tb-task-sep"></span>
            <span class="tb-task-side">
              <Download :size="14" />
              <span v-if="activeTasks[0].bytesTotal > 0">{{ Math.round((activeTasks[0].bytesDone / activeTasks[0].bytesTotal) * 100) }}%</span>
              <span v-else-if="activeTasks[0].total > 0">{{ Math.round((activeTasks[0].done / activeTasks[0].total) * 100) }}%</span>
              <span v-else class="task-badge">{{ activeTasks.length }}</span>
            </span>
          </template>
          <template v-else-if="issueTasks.length">
            <span class="tb-task-main">
              <AlertCircle :size="14" />
              <span class="truncate">{{ issueTasks[0].title }}</span>
            </span>
            <span class="tb-task-sep"></span>
            <span class="tb-task-side">
              <Download :size="14" />
              <AlertCircle :size="13" />
            </span>
          </template>
          <template v-else>
            <span class="tb-task-side">
              <Download :size="14" />
            </span>
          </template>
        </button>


        <Transition name="fade">
          <div v-if="tasksOpen" class="tasks-popover" @click.stop>
            <div class="row space-between" style="margin-bottom:0.75rem">
              <span class="contrast xbold row gap-2">{{ t('tasksTitle') }} <span v-if="activeTasks.length" class="task-badge">{{ activeTasks.length }}</span><span v-if="activeTasks[0]?.speedBps > 0" class="secondary small" style="font-weight:500">{{ fmtSpeed(activeTasks[0].speedBps) }}</span></span>
              <button class="btn quiet icon sm" @click="tasksOpen = false"><X :size="16" /></button>
            </div>
            <div v-if="!tasks.length" class="secondary small" style="padding:1rem 0; text-align:center">{{ t('tasksEmpty') }}</div>
            <template v-else>
              <div v-if="activeTasks.length" class="task-sec">
                <div class="secondary xs bold" style="margin-bottom:0.4rem">{{ t('tasksActive') }}</div>
                <div v-for="tk in activeTasks" :key="tk.id" class="task-item">
                  <div class="row gap-2" style="align-items:center">
                    <img v-if="tk.iconUrl" :src="tk.iconUrl" alt="" class="task-ico" />
                    <div v-else class="task-ico ph"><Box :size="16" /></div>
                    <div class="grow" style="min-width:0">
                      <div class="contrast bold small truncate">{{ tk.title }}</div>
                      <div class="secondary xs">{{ tk.cancelled ? t('phase_stopping') : tk.paused ? t('packPaused') : tk.subtitle }}</div>
                    </div>
                    <div class="row gap-1" style="flex-shrink:0">
                      <template v-if="tk.transfer">
                        <button class="btn quiet icon sm task-mini-btn" :disabled="tk.pending || tk.cancelled"
                                :title="tk.paused ? t('packResume') : t('packPause')" @click.stop="controlPack(tk, tk.paused ? 'running' : 'paused')">
                          <Play v-if="tk.paused" :size="13" /><Pause v-else :size="13" />
                        </button>
                        <button class="btn quiet icon sm task-mini-btn" :disabled="tk.pending || tk.cancelled"
                                :title="t('cancel')" @click.stop="controlPack(tk, 'cancelled')"><X :size="13" /></button>
                      </template>
                      <button v-if="tk.onCancel" class="btn quiet icon sm task-mini-btn" :title="t('cancel')" @click.stop="tk.onCancel()">
                        <X :size="13" />
                      </button>
                    </div>
                  </div>
                  <div v-if="tk.bytesTotal > 0 || tk.total > 0" class="bar" style="margin:0.5rem 0 0.25rem"><div class="bar-fill" :style="{ width: (tk.bytesTotal > 0 ? Math.min(100, Math.floor((tk.bytesDone / tk.bytesTotal) * 100)) : tk.total > 0 ? Math.floor((tk.done / tk.total) * 100) : 0) + '%' }"></div></div>
                  <div class="row space-between secondary xs" v-if="tk.bytesTotal > 0">
                    <span>{{ fmtBytes(tk.bytesDone) }} / {{ fmtBytes(tk.bytesTotal) }}</span>
                    <span>{{ Math.min(100, Math.floor((tk.bytesDone / tk.bytesTotal) * 100)) }}%</span>
                  </div>
                  <div class="row space-between secondary xs" v-else-if="tk.total > 0">
                    <span>{{ tk.done }} / {{ tk.total }}</span>
                    <span>{{ Math.floor((tk.done / tk.total) * 100) }}%</span>
                  </div>
                </div>
              </div>
              <div v-if="issueTasks.length" class="task-sec">
                <div class="secondary xs bold" style="margin-bottom:0.4rem">{{ t('tasksIssues') }}</div>
                <div v-for="tk in issueTasks" :key="tk.id" class="task-item issue">
                  <div class="row gap-2" style="align-items:center">
                    <img v-if="tk.iconUrl" :src="tk.iconUrl" alt="" class="task-ico" />
                    <div v-else class="task-ico ph"><Box :size="16" /></div>
                    <div class="grow" style="min-width:0">
                      <div class="contrast bold small truncate">{{ tk.title }}</div>
                      <div class="xs truncate" style="color:#f5a64b" :title="tk.error">{{ tk.error || t('taskErrorLabel') }}</div>
                    </div>
                    <button class="btn quiet icon sm" @click="removeTask(tk.id)"><X :size="14" /></button>
                  </div>
                </div>
              </div>
              <div v-if="doneTasks.length" class="task-sec">
                <div class="row space-between" style="margin-bottom:0.4rem">
                  <span class="secondary xs bold">{{ t('tasksDone') }}</span>
                  <button class="btn quiet sm" style="height:1.5rem; padding:0 0.4rem; font-size:0.75rem" @click="tasks = tasks.filter(x => x.status !== 'done')">{{ t('tasksClear') }}</button>
                </div>
                <div v-for="tk in doneTasks.slice(0, 6)" :key="tk.id" class="task-item done">
                  <div class="row gap-2 grow" style="min-width:0; align-items:center">
                    <img v-if="tk.iconUrl" :src="tk.iconUrl" alt="" class="task-ico" />
                    <div v-else class="task-ico ph"><Box :size="16" /></div>
                    <div class="grow" style="min-width:0">
                      <div class="contrast bold small truncate">{{ tk.title }}</div>
                      <div class="xs" style="color:var(--color-brand)">{{ t('taskDoneLabel') }}</div>
                    </div>
                  </div>
                  <button class="btn quiet icon sm" @click="removeTask(tk.id)"><Trash2 :size="14" /></button>
                </div>
              </div>
            </template>
          </div>
        </Transition>
        </div>

        <!-- Separate Running Instance pill -->
        <button class="status-pill" :class="{ running: activeIds.length > 0 }" :title="statusText"
                @click="activeIds.length ? go('instance', { id: activeIds.at(-1), tab: 'logs' }) : go('library')">
          <span class="dot" :class="{ on: activeIds.length > 0 }"></span>
          <span class="truncate">{{ statusText }}</span>
        </button>

        <button class="tb-arrow" :title="t('hideSidebarTitle')" @click="settings.hideSidebar = !settings.hideSidebar"><PanelRight :size="15" /></button>
        <div class="win-controls">
          <button class="win-btn" :aria-label="t('minimizeWindow')" @click="appWin?.minimize()"><Minus :size="16" /></button>
          <button class="win-btn" :aria-label="t('maximizeWindow')" @click="toggleMax"><Square :size="13" /></button>
          <button class="win-btn close" :aria-label="t('closeLauncher')" @click="closeWindow()"><X :size="17" /></button>
        </div>
      </div>
    </header>

    <!-- ============ Left nav ============ -->
    <nav class="navbar">
      <button class="nav-btn" :class="{ active: navActive === 'home' }" :title="t('navHome')" @click="go('home')"><Play :size="22" style="margin-left:2px" /></button>
      <button class="nav-btn" :class="{ active: navActive === 'browse' }" :title="t('navBrowse')" @click="openBrowse()"><Compass :size="22" /></button>
      <button class="nav-btn" :class="{ active: navActive === 'library' }" :title="t('navLibrary')" @click="go('library')"><Library :size="22" /></button>
      <div v-if="instances.length" class="nav-divider"></div>
      <div class="nav-instances">
        <button
          v-for="inst in instances.filter(item => !item.hidden).slice(0, 6)" :key="inst.id" class="nav-inst"
          :class="{ selected: route.name === 'instance' && route.id === inst.id, running: isRunning(inst.id) }"
          :style="{ background: inst.iconUrl ? 'transparent' : colorFor(inst.id) }" :title="inst.name"
          @click="selectedId = inst.id; go('instance', { id: inst.id, tab: 'content' })"
        ><img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" /><template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template></button>
      </div>
      <button class="nav-btn" :title="t('navCreate')" @click="openCreate"><Plus :size="22" /></button>
      <Transition name="fade">
        <div v-if="pinnedServers.length" class="nav-divider"></div>
      </Transition>
      <TransitionGroup v-if="pinnedServers.length" name="nav-pop" tag="div" class="nav-instances">
        <button
          v-for="srv in pinnedServers.slice(0, 6)" :key="srv.id" class="nav-inst nav-srv"
          :class="{ selected: activeServerModal?.id === srv.id, running: srv.instanceId && isRunning(srv.instanceId) }"
          :style="{ background: srv.iconUrl ? 'transparent' : colorFor(srv.id) }" :title="`${srv.title} (${srv.address})${serverMeta[srv.slug]?.online != null ? ' · ' + t('serverOnlineNow', { n: serverMeta[srv.slug].online.toLocaleString('ru-RU') }) : ''}`"
          @click="openPinnedServer(srv)"
        >
          <img v-if="srv.iconUrl" :src="srv.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" />
          <template v-else>{{ srv.title.charAt(0).toUpperCase() }}</template>
          <span class="nav-srv-badge"><Globe :size="9" /></span>
        </button>
      </TransitionGroup>
      <div class="nav-spacer"></div>
      <button class="nav-btn" :class="{ active: showSettingsModal }" :title="t('navSettings')" @click="openSettings()"><Settings :size="22" /></button>
      <button class="nav-avatar" :title="activeUsername" @click="showAccountModal = true">
        <img v-if="settings.customAvatar" :src="settings.customAvatar" alt="" />
        <div v-else-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
        <img v-else :src="offlineAvatarUrl" alt="" @error="$event.target.style.display = 'none'" />
        <span v-if="!settings.customAvatar && !elySkinUrl">{{ activeUsername.charAt(0).toUpperCase() }}</span>
      </button>
    </nav>

    <!-- ============ Content ============ -->
    <div class="contents" :class="{ 'hide-sb': settings.hideSidebar }">
      <main ref="viewportRef" class="viewport" :class="{ 'viewport-home': route.name === 'home' }">
        <Transition name="page" mode="out-in">
          <!-- ---------- HOME ---------- -->
          <section v-if="route.name === 'home'" key="home" class="page">
            <div class="home-hero">
              <GlassLens v-if="glassEnabled" :bezel="32" :strength="66" />
              <div class="home-hero-text">
                <h1 class="home-hero-title">{{ t('welcomeBack', { name: activeUsername }) }}</h1>
                <p class="secondary small" style="margin:0.25rem 0 0">{{ instances.length ? `${t('navLibrary')}: ${instances.length}` : t('noInstancesYet') }}</p>
              </div>
              <div class="row gap-2" style="flex-wrap:wrap">
                <button class="btn" @click="openBrowse()"><Compass :size="16" /> {{ t('navBrowse') }}</button>
                <button class="btn brand" @click="openCreate"><Plus :size="16" /> {{ t('createInstanceBtn') }}</button>
              </div>
            </div>

            <div class="section-head">
              <h2>{{ t('continuePlaying') }}</h2>
              <button v-if="instances.length" class="btn quiet sm" @click="go('library')">{{ t('navLibrary') }} <ChevronRight :size="14" /></button>
            </div>
            <div v-if="!recentInstances.length" class="empty home-empty">
              <Box :size="40" class="secondary" />
              <p>{{ t('noInstancesYet') }}</p>
              <button class="btn brand" @click="openCreate"><Plus :size="16" /> {{ t('createInstanceBtn') }}</button>
            </div>
            <div v-else class="inst-grid" :class="{ 'compact-list': settings.compactLibrary }">
              <div v-for="(inst, index) in recentInstances" :key="inst.id" class="inst-card" tabindex="0" @keydown.enter.self="go('instance', { id: inst.id, tab: 'content' })" :class="{ featured: index === 0 }" @click="go('instance', { id: inst.id, tab: 'content' })">
                <div class="inst-icon" :style="{ background: inst.iconUrl ? 'var(--surface-3)' : colorFor(inst.id), overflow: 'hidden' }"><img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" /><template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template></div>
                <div class="grow">
                  <div class="contrast xbold truncate">{{ inst.name }}</div>
                  <div class="secondary small truncate">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                  <div class="secondary xs inst-time">
                    <span>{{ phaseLabel(inst.id) || (inst.lastPlayed ? fmtRel(inst.lastPlayed) : t('neverPlayed')) }}</span>
                    <span v-if="settings.showPlaytime && inst.playtimeMs"><Clock aria-hidden="true" :size="12" /> {{ fmtPlaytime(inst.playtimeMs) }}</span>
                  </div>
                </div>
                <button v-if="!isRunning(inst.id)" class="play-fab" :disabled="inst.installing" :aria-label="t('play') + ' · ' + inst.name"  :title="t('play')" @click.stop="play(inst)"><Play :size="18" /></button>
                <button v-else class="play-fab stop" :disabled="launches[inst.id]?.stopped" :aria-label="t('stop') + ' · ' + inst.name" :title="t('stop')" @click.stop="stop(inst)"><Square :size="14" fill="currentColor" /></button>
              </div>
            </div>

            <div v-for="(sec, index) in [
              { title: t('popularMods'), items: popular, type: 'mod', sort: 'downloads' },
              { title: t('newMods'), items: newMods, type: 'mod', sort: 'newest' },
              { title: t('popularModpacks'), items: popularModpacks, type: 'modpack', sort: 'downloads' },
              { title: t('popularShaders'), items: popularShaders, type: 'shader', sort: 'downloads' },
            ]" :key="sec.title">
              <div class="section-head" style="margin-top:2rem">
                <h2>{{ sec.title }}</h2>
                <button class="btn quiet sm" @click="openBrowse(null, sec.type, sec.sort)">{{ t('seeAll') }} <ChevronRight :size="14" /></button>
              </div>
              <div v-if="!sec.items.length && !shelfLoading[sec.type + sec.sort]" class="row gap-3 secondary small">
                {{ t('shelfUnavailable') }}
                <button class="btn quiet sm" @click="loadPopular(sec.type + sec.sort)"><RefreshCw :size="14" /> {{ t('shelfRetry') }}</button>
              </div>
              <div v-else-if="!sec.items.length" class="popular-grid-4">
                <div v-for="n in 4" :key="n" class="pop-card skeleton" style="height:11.5rem"></div>
              </div>
              <div v-else class="pop-shelf" :class="{ 'pop-shelf-right': index % 2 === 1 }" tabindex="0" :aria-label="sec.title">
                <div class="pop-track">
                  <button v-for="(h, cardIndex) in [...sec.items, ...sec.items]" :key="cardIndex" type="button"
                          class="pop-card" :class="{ 'pop-copy': cardIndex >= sec.items.length }"
                          :aria-hidden="cardIndex >= sec.items.length || undefined"
                          :tabindex="cardIndex >= sec.items.length ? -1 : undefined" @click="openProject(h.slug)">
                    <img v-if="h.icon_url" :src="h.icon_url" alt="" loading="lazy" class="pop-icon" />
                    <div v-else class="pop-icon ph"><Box :size="26" /></div>
                    <div class="contrast xbold truncate pop-title">{{ h.title }}</div>
                    <div class="secondary xs truncate" style="width:100%">{{ t('byAuthor', { author: h.author }) }}</div>
                    <div class="pop-dl"><Download :size="11" /> {{ fmtCount(h.downloads) }}</div>
                  </button>
                </div>
              </div>
            </div>
          </section>

          <!-- ---------- LIBRARY ---------- -->
          <section v-else-if="route.name === 'library'" key="library" class="page">
            <div class="row gap-3" style="margin-bottom:1rem">
              <div class="input-icon grow"><Search :size="16" /><input v-model="libSearch" class="input" :placeholder="t('searchInstances')" /></div>
              <select v-model="libLoader" class="input" style="width:11rem">
                <option value="">{{ t('allLoaders') }}</option>
                <option value="fabric">Fabric</option>
                <option value="forge">Forge</option>
                <option value="neoforge">NeoForge</option>
                <option value="forgeoptifine">ForgeOptiFine</option>
                <option value="optifine">OptiFine</option>
                <option value="quilt">Quilt</option>
                <option value="vanilla">Vanilla</option>
              </select>
              <button class="btn brand" @click="openCreate"><Plus :size="16" /> {{ t('createShort') }}</button>
            </div>
            <div v-if="!libraryList.length" class="empty">
              <Box :size="40" class="secondary" />
              <p>{{ t('noInstancesFound') }}</p>
            </div>
            <div v-else class="inst-grid" :class="{ 'compact-list': settings.compactLibrary }">
              <div v-for="inst in libraryList" :key="inst.id" class="inst-card" tabindex="0" @keydown.enter.self="go('instance', { id: inst.id, tab: 'content' })" @click="selectedId = inst.id; go('instance', { id: inst.id, tab: 'content' })">
                <div class="inst-icon" :style="{ background: inst.iconUrl ? 'var(--surface-3)' : colorFor(inst.id), overflow: 'hidden' }"><img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" /><template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template></div>
                <div class="grow">
                  <div class="contrast xbold truncate">{{ inst.name }}</div>
                  <div class="secondary small truncate">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                  <div class="secondary xs inst-time">
                    <span>{{ phaseLabel(inst.id) || (inst.lastPlayed ? fmtRel(inst.lastPlayed) : t('neverPlayed')) }}</span>
                    <span v-if="settings.showPlaytime && inst.playtimeMs"><Clock aria-hidden="true" :size="12" /> {{ fmtPlaytime(inst.playtimeMs) }}</span>
                  </div>
                </div>
                <button v-if="!isRunning(inst.id)" class="play-fab" :disabled="inst.installing" :aria-label="t('play') + ' · ' + inst.name"  :title="t('play')" @click.stop="play(inst)"><Play :size="18" /></button>
                <button v-else class="play-fab stop" :disabled="launches[inst.id]?.stopped" :aria-label="t('stop') + ' · ' + inst.name" :title="t('stop')" @click.stop="stop(inst)"><Square :size="14" fill="currentColor" /></button>
              </div>
            </div>
          </section>

          <!-- ---------- INSTANCE ---------- -->
          <section
            v-else-if="route.name === 'instance' && routeInstance"
            :key="'inst-' + routeInstance.id"
            class="page"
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
            <div class="inst-header">
              <div class="inst-icon big" :style="{ background: routeInstance.iconUrl ? 'var(--surface-3)' : colorFor(routeInstance.id) }">
                <img v-if="routeInstance.iconUrl" :src="routeInstance.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" />
                <template v-else>{{ routeInstance.name.charAt(0).toUpperCase() }}</template>
              </div>
              <div class="grow">
                <h1 class="page-title" style="margin:0">{{ routeInstance.name }}</h1>
                <div class="secondary row gap-2" style="margin-top:0.25rem">
                  <span v-if="tagIcons[routeInstance.loader]" class="tag-svg" :style="{ color: `var(--color-platform-${routeInstance.loader}, var(--color-secondary))` }" v-html="tagIcons[routeInstance.loader]"></span>
                  <span v-else class="loader-dot" :style="{ background: `var(--color-platform-${routeInstance.loader}, var(--color-secondary))` }"></span>
                  {{ loaderName(routeInstance.loader) }} {{ routeInstance.version }}
                  <span>·</span>
                  <span>{{ phaseLabel(routeInstance.id) || (routeInstance.lastPlayed ? t('playedRel', { rel: fmtRel(routeInstance.lastPlayed) }) : t('neverPlayed')) }}<template v-if="settings.showPlaytime && routeInstance.playtimeMs"> · {{ fmtPlaytime(routeInstance.playtimeMs) }}</template></span>
                </div>
              </div>
              <button v-if="routeInstance.installing" class="btn brand lg" disabled><RefreshCw :size="18" class="spin" /> {{ t('installingBtn') }}</button>
              <button v-else-if="!isRunning(routeInstance.id)" class="btn brand lg" @click="play(routeInstance)"><Play :size="18" /> {{ t('play') }}</button>
              <button v-else class="btn red lg" :disabled="launches[routeInstance.id]?.stopped" @click="stop(routeInstance)"><Square :size="14" fill="currentColor" /> {{ t('stop') }}</button>
              <button class="btn icon lg" :title="t('shareCodeBtn')" @click="copyShareCode(routeInstance)"><LinkIcon :size="18" /></button>
              <button class="btn icon lg" :title="t('openFolder')" @click="openFolder(`instances/${routeInstance.id}`)"><FolderOpen :size="18" /></button>
            </div>

            <div class="tabs">
              <button class="tab" :class="{ active: instTab === 'content' }" @click="setInstTab('content')">{{ t('tabContent') }}</button>
              <button class="tab" :class="{ active: instTab === 'worlds' }" @click="setInstTab('worlds')">{{ t('tabWorlds') }}</button>
              <button class="tab" :class="{ active: instTab === 'servers' }" @click="setInstTab('servers')">{{ t('tabServers') }}</button>
              <button class="tab" :class="{ active: instTab === 'logs' }" @click="setInstTab('logs')">{{ t('tabLogs') }}</button>
              <button class="tab" :class="{ active: instTab === 'options' }" @click="setInstTab('options')">{{ t('tabOptions') }}</button>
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
                <div class="row gap-3" style="margin-bottom:1rem; flex-wrap:wrap">
                  <div class="pill-group">
                    <button v-for="k in CONTENT_KINDS" :key="k.id" class="pill" :class="{ active: contentKind === k.id }" @click="setContentKind(k.id)">{{ k.label }}</button>
                  </div>
                  <div class="input-icon grow" style="min-width:150px"><Search :size="16" /><input v-model="contentSearch" class="input" :placeholder="t('searchContent')" /></div>
                  <button class="btn" :title="t('checkUpdates')" :disabled="checkingUpdates" @click="checkUpdates(routeInstance, true)">
                    <ArrowUpCircle :size="16" :class="{ spin: checkingUpdates }" /> {{ t('checkUpdates') }}
                  </button>
                  <button v-if="contentKind === 'mods' && modSnapshotId === routeInstance.id" class="btn"
                    :disabled="isRunning(routeInstance.id) || isBusy || updatingFiles.length > 0"
                    @click="rollbackTarget = routeInstance">
                    {{ t('rollbackMods') }}
                  </button>
                  <input ref="localContentInput" hidden multiple type="file" :accept="contentKind === 'mods' ? '.jar' : '.zip'" @change="pickLocalContent" />
                  <button class="btn" :disabled="isBusy || isRunning(routeInstance.id)" @click="localContentInput.click()">{{ lang === 'ru' ? 'Из файла' : 'From file' }}</button>
                  <button class="btn brand" @click="addContent"><Plus :size="16" /> {{ t('addContent') }}</button>
                </div>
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
                  <button class="btn sm incompat-btn" @click="disableAllIncompatible(routeInstance)">
                    {{ t('disableIncompatible') }}
                  </button>
                </div>
                <div v-if="contentKind === 'mods' && missingDeps.length" class="target-banner dep-warn-banner">
                  <AlertCircle :size="16" class="dep-warn-icon" />
                  <div class="grow" style="min-width:0">
                    <div class="contrast bold">{{ t('missingDepsBanner', { n: missingDeps.length }) }}</div>
                    <div class="secondary xs truncate">{{ missingDeps.map(d => d.title).join(', ') }}</div>
                  </div>
                  <button class="btn brand sm compact-action-btn" :disabled="installingDeps" @click="installAllMissingDeps(routeInstance)">
                    <RefreshCw v-if="installingDeps" :size="14" class="spin" />
                    <Download v-else :size="14" />
                    {{ installingDeps ? t('installingDeps') : t('installMissingDeps') }}
                  </button>
                </div>
                <div v-if="contentLoading" class="empty"><RefreshCw :size="28" class="spin secondary" /></div>
                <div v-else-if="!filteredContent.length" class="empty">
                  <Box :size="40" class="secondary" />
                  <p>{{ contentList.length ? t('nothingFound') : t('emptyHere') }}</p>
                  <button v-if="!contentList.length" class="btn" @click="addContent">{{ t('findContent') }}</button>
                </div>
                <div v-else class="content-list">
                  <div v-for="c in filteredContent" :key="c.file_name" class="content-row" :class="{ disabled: !c.enabled }">
                    <img v-if="iconForFile(c.file_name)" :src="iconForFile(c.file_name)" alt="" decoding="async" class="content-ico content-ico-img" />
                    <div v-else class="content-ico"><Box :size="20" /></div>
                    <div class="grow" style="min-width:0">
                      <div
                        v-if="slugForFile(c.file_name)"
                        class="contrast bold truncate content-title-link"
                        :title="t('openModPageHint')"
                        @click="openProject(slugForFile(c.file_name))"
                      >
                        <span class="truncate">{{ c.file_name.replace(/\.disabled$/, '') }}</span>
                        <ExternalLink :size="13" class="secondary" style="flex-shrink:0" />
                      </div>
                      <div v-else class="contrast bold truncate selectable">{{ c.file_name.replace(/\.disabled$/, '') }}</div>
                      <div class="secondary xs truncate">
                        <template v-if="updateForFile(c.file_name)">{{ updateForFile(c.file_name).title }} · </template>
                        <template v-else-if="incompatForFile(c.file_name)">{{ incompatForFile(c.file_name).title }} · </template>{{ fmtSize(c.size) }}
                      </div>
                    </div>
                    <span v-if="incompatForFile(c.file_name)" class="incompat-badge">
                      {{ t('incompatibleBadge', { ver: routeInstance.version }) }}
                    </span>
                    <template v-if="updateForFile(c.file_name)">
                      <button class="btn icon sm" :title="t('whatsNew')" @click="changelogModal = updateForFile(c.file_name)">
                        <FileText :size="15" />
                      </button>
                      <button class="btn brand sm" style="white-space:nowrap; flex-shrink:0" :disabled="updatingFiles.includes(c.file_name)" @click="applyUpdate(updateForFile(c.file_name))">
                        <RefreshCw v-if="updatingFiles.includes(c.file_name)" :size="14" class="spin" />
                        <ArrowUpCircle v-else :size="14" />
                        {{ updatingFiles.includes(c.file_name) && modPct(c.file_name) ? `${modPct(c.file_name)}%` : `${t('updateBtn')} ${formatUpdateDiff(updateForFile(c.file_name), routeInstance.version)}` }}
                      </button>
                    </template>
                    <button class="toggle" role="switch" :aria-checked="c.enabled" :aria-label="c.file_name" :class="{ on: c.enabled }" :title="c.enabled ? t('disable') : t('enable')" @click="toggleContent(c)"></button>
                    <button class="btn quiet icon sm" :title="t('delete')" @click="removeContent(c)"><Trash2 :size="16" /></button>
                  </div>
                </div>
              </div>

              <div v-else-if="instTab === 'worlds'" key="tab-worlds" class="col gap-4">
                <div class="card">
                  <div class="row space-between" style="margin-bottom:0.75rem; flex-wrap:wrap; gap:0.5rem">
                    <div class="panel-title row gap-2" style="margin:0"><Globe :size="18" /> {{ t('worldsTitle') }}</div>
                    <div class="row gap-2">
                      <button class="btn sm" @click="openFolder('backups')"><Archive :size="14" /> {{ t('openBackupsFolder') }}</button>
                      <button class="btn quiet icon sm" @click="loadWorldsAndShots(routeInstance)"><RefreshCw :size="15" :class="{ spin: worldsLoading }" /></button>
                    </div>
                  </div>
                  <div class="secondary xs" style="margin-bottom:.6rem">
                    {{ t(settings.sharedData ? 'worldsShared' : 'worldsLocal') }}
                    <span v-if="routeInstance.lastWorldBackup"> · {{ t('lastWorldBackup', { date: fmtRel(routeInstance.lastWorldBackup) }) }}</span>
                  </div>
                  <div v-if="worldsLoading" class="empty" style="padding:1.5rem"><RefreshCw :size="24" class="spin secondary" /></div>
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
                </div>

                <div class="card">
                  <div class="row space-between" style="margin-bottom:0.75rem; flex-wrap:wrap; gap:0.5rem">
                    <div class="panel-title row gap-2" style="margin:0"><Camera :size="18" /> {{ t('screenshotsTitle') }}</div>
                    <button class="btn sm" @click="openFolder(settings.sharedData !== false ? 'screenshots' : `instances/${routeInstance.id}/screenshots`)">
                      <FolderOpen :size="14" /> {{ t('openScreenshotsFolder') }}
                    </button>
                  </div>
                  <div v-if="screenshotsLoading" class="empty" style="padding:1.5rem"><RefreshCw :size="24" class="spin secondary" /></div>
                  <div v-else-if="!screenshotsList.length" class="secondary small">{{ t('noScreenshots') }}</div>
                  <div v-else class="shot-grid">
                    <div v-for="s in screenshotsList" :key="s.name" class="shot-card" @click="lightboxShot = s">
                      <img :src="s.data_url" :alt="s.name" loading="lazy" />
                      <div class="shot-cap">{{ s.name }}</div>
                    </div>
                  </div>
                </div>
              </div>

              <div v-else-if="instTab === 'servers'" key="tab-servers" class="col gap-3">
                <div class="card">
                  <div class="panel-title row gap-2"><Server :size="18" /> {{ t('serversTitle') }}</div>
                  <div class="row gap-2" style="margin-bottom:0.85rem; flex-wrap:wrap">
                    <input v-model="newServerForm.name" class="input" style="flex:1; min-width:140px" :placeholder="t('serverNamePh')" @keydown.enter="addServer(routeInstance)" />
                    <input v-model="newServerForm.address" class="input" style="flex:1.2; min-width:160px" :placeholder="t('serverAddrPh')" @keydown.enter="addServer(routeInstance)" />
                    <button class="btn brand" :disabled="!newServerForm.address.trim()" @click="addServer(routeInstance)">
                      <Plus :size="16" /> {{ t('addServerBtn') }}
                    </button>
                  </div>
                  <div v-if="!(routeInstance.servers || []).length" class="secondary small">{{ t('noServers') }}</div>
                  <div v-else class="col gap-2">
                    <div v-for="(srv, idx) in routeInstance.servers" :key="srv.id || idx" class="server-row">
                      <Server :size="18" class="brand-text" style="flex-shrink:0" />
                      <div class="grow" style="min-width:0">
                        <div class="contrast bold truncate">{{ srv.name }}</div>
                        <div class="secondary xs truncate selectable">{{ srv.address }}</div>
                      </div>
                      <button class="btn brand sm" :disabled="isRunning(routeInstance.id) || routeInstance.installing" @click="play(routeInstance, srv.address)">
                        <Play :size="14" /> {{ t('connectBtn') }}
                      </button>
                      <button class="btn quiet icon sm" :title="t('delete')" @click="removeServer(routeInstance, idx)">
                        <Trash2 :size="15" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div v-else-if="instTab === 'logs'" key="tab-logs">
                <div class="logs-toolbar">
                  <div class="row gap-2">
                    <label class="row gap-2 small"><input type="checkbox" v-model="followLogs" /> {{ t('followLogs') }}</label>
                    <button class="btn sm" :disabled="!currentLogText" @click="copyCurrentLog"><Copy :size="14" /> {{ t('copyLog') }}</button>
                    <button class="btn sm" :disabled="!currentLogText" @click="saveCurrentLog"><Download :size="14" /> {{ t('saveLog') }}</button>
                    <button class="btn quiet sm" :disabled="!currentLogText" @click="clearCurrentLog"><Trash2 :size="14" /> {{ t('clearLog') }}</button>
                  </div>
                </div>
                <div v-if="crashHint" class="crash-banner">
                  <AlertCircle :size="18" style="color:#ff7b7b; flex-shrink:0; margin-top:2px" />
                  <div class="grow">
                    <div class="contrast bold small">{{ t('crashDetected') }}</div>
                    <div class="small" style="color:#ffd4d4; margin-top:0.15rem">{{ crashHint }}</div>
                    <div v-if="crashInfo?.culprit" style="margin-top:0.5rem">
                      <button class="btn sm incompat-btn" @click="disableCulpritMod(crashInfo.culprit)">
                        {{ t('disableCulpritMod', { name: crashInfo.culprit.title || crashInfo.culprit.file_name }) }}
                      </button>
                    </div>
                  </div>
                  <button class="btn quiet icon sm" @click="crashDismissed = { ...crashDismissed, [routeInstance.id]: true }"><X :size="14" /></button>
                </div>
                <pre class="logs-box selectable">{{ currentLogText || t('logsPlaceholder') }}</pre>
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
                  <div class="row gap-3">
                    <select v-model="versionDraft.version" :aria-label="t('versionField')" :disabled="Boolean(routeInstance.livePack) || isBusy || savingVersion || loadingVersions" class="input">
                      <option v-if="!releaseVersions.includes(versionDraft.version)" :value="versionDraft.version">{{ versionDraft.version }}</option>
                      <option v-for="v in releaseVersions" :key="v" :value="v">{{ v }}</option>
                    </select>
                    <select v-model="versionDraft.loader" :aria-label="t('loaderField')" :disabled="Boolean(routeInstance.livePack) || isBusy || savingVersion" class="input" @change="onLoaderChange(versionDraft)">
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
                  <div v-if="versionChanged && !routeInstance.livePack" class="col gap-2" style="margin-top:.75rem">
                    <label class="row gap-2 small"><input type="checkbox" v-model="versionDraft.backup" :disabled="savingVersion" /> {{ backupScope }}</label>
                    <div class="row gap-2">
                      <button class="btn brand sm" :disabled="isBusy || savingVersion || loadingVersions" @click="saveVersionDraft">{{ backingUpWorld ? t('backingUp') : t('applyVersion') }}</button>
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
                  <div class="panel-title">{{ t('memoryLabel') }}</div>
                  <span v-if="!routeInstance.memoryMb" class="secondary xs">{{ t('inherited') }}</span>
                  <span v-if="excessive(routeInstance.memoryMb || settings.memoryMb)" class="xs">{{ t('ramWarning', { amount: memLabel(physicalMb) }) }}</span>
                  <div class="row gap-3" style="align-items:flex-start">
                    <span class="xs secondary" style="padding-top:0.45rem;white-space:nowrap">512 MB</span>
                    <div class="ram-slider-wrap grow">
                      <div class="ram-track-box">
                        <div class="ram-track">
                          <div class="ram-fill" :style="{ width: Math.max(0, Math.min(100, (((routeInstance.memoryMb || settings.memoryMb) - 512) / (ramMax - 512)) * 100)) + '%' }"></div>
                          <div class="ram-thumb" :style="{ left: Math.max(0, Math.min(100, (((routeInstance.memoryMb || settings.memoryMb) - 512) / (ramMax - 512)) * 100)) + '%' }"></div>
                        </div>
                        <input type="range" min="512" :max="ramMax" step="256" :aria-label="t('memoryLabel')" class="ram-native-input"
                               :value="Math.min(ramMax, Math.max(512, routeInstance.memoryMb || settings.memoryMb))"
                               @input="routeInstance.memoryMb = Number($event.target.value)" />
                      </div>
                      <div class="ram-marks">
                        <button v-for="mb in ramMarks" :key="mb" type="button" class="ram-mark"
                                :class="{ active: (routeInstance.memoryMb || settings.memoryMb) === mb }"
                                :style="{ left: ((mb - 512) / (ramMax - 512) * 100) + '%' }"
                                @click="routeInstance.memoryMb = mb">
                          <span class="ram-mark-dot"></span>
                          <span class="ram-mark-lbl">{{ mb }}</span>
                        </button>
                      </div>
                    </div>
                    <span class="xs secondary" style="padding-top:0.45rem;white-space:nowrap">{{ memLabel(ramMax) }}</span>
                    <input type="number" min="512" max="65536" step="256" :aria-label="t('memoryLabel')" class="input" style="width:5.2rem;text-align:center"
                           :value="routeInstance.memoryMb || settings.memoryMb"
                           @change="routeInstance.memoryMb = memory($event.target.valueAsNumber)" />
                  </div>
                  <div class="row space-between" style="margin-top:0.5rem">
                    <span class="secondary xs">{{ t('memoryDefaultHint', { mem: memLabel(settings.memoryMb) }) }}</span>
                    <button v-if="routeInstance.memoryMb > 0" type="button" class="btn quiet sm" @click="routeInstance.memoryMb = 0">{{ t('memoryResetDefault') }}</button>
                  </div>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('javaPathLabel') }}</div>
                  <div class="row gap-3">
                    <input v-model="routeInstance.javaPath" class="input" :aria-label="t('javaPathLabel')" :placeholder="t('inherited') + ' · ' + (settings.javaPath || t('javaAutoPlaceholder'))" />
                    <button v-if="tauri" class="btn icon" :title="t('pickJava')" :aria-label="t('pickJava')" @click="pickJava(routeInstance)"><FolderOpen :size="16" /></button>
                    <button v-if="routeInstance.javaPath" class="btn sm" @click="routeInstance.javaPath = ''; javaInfo = ''">{{ t('memoryResetDefault') }}</button>
                    <button class="btn" @click="testJava(routeInstance.javaPath || settings.javaPath)">{{ t((routeInstance.javaPath || settings.javaPath).trim() ? 'checkBtn' : 'checkSystemJava') }}</button>
                  </div>
                  <div v-if="javaInfo" role="status" class="secondary small selectable" style="margin-top:0.5rem">{{ javaInfo }}</div>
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
                  <div class="field" style="margin-bottom:0">
                    <label class="small secondary">{{ t('jvmArgsLabel') }}</label>
                    <input v-model="routeInstance.jvmArgs" class="input" :placeholder="t('jvmArgsPh')" />
                  </div>
                </div>
                <div v-if="routeInstance.livePack" class="card opt-card">
                  <div class="panel-title">{{ t('liveSharing') }}</div>
                  <p class="secondary">{{ t('liveRole_' + (liveViews[routeInstance.livePack.id]?.role || routeInstance.livePack.role)) }}</p>
                  <div v-for="member in liveViews[routeInstance.livePack.id]?.members || []" :key="member.login" class="row space-between gap-2">
                    <span>@{{ member.login }}</span>
                    <button class="btn sm" @click="changeLiveRole(routeInstance, member.login, member.role === 'editor' ? 'viewer' : 'editor')">
                      {{ t(member.role === 'editor' ? 'liveRevoke' : 'liveGrant') }}
                    </button>
                  </div>
                  <div v-if="liveSyncErrors[routeInstance.id]" class="target-banner warn" role="alert">
                    <div class="grow">
                      <strong>{{ t(liveSyncErrors[routeInstance.id].phase) }}</strong>
                      <p class="selectable" style="overflow-wrap:anywhere">{{ liveSyncErrors[routeInstance.id].details }}</p>
                    </div>
                    <button class="btn sm" @click="syncLivePack(routeInstance, liveSyncErrors[routeInstance.id].discard, true)">{{ t('liveRetry') }}</button>
                  </div>
                  <button class="btn sm" :disabled="liveTransfers.has(routeInstance.id)" @click="syncLivePack(routeInstance, false, true)">{{ t('liveSync') }}</button>
                  <button class="btn sm" @click="openLiveHistory(routeInstance)">{{ t('liveHistory') }}</button>
                  <button v-if="routeInstance.livePack.localSnapshot" class="btn sm"
                          @click="openFolder('instances/' + routeInstance.id + '/' + routeInstance.livePack.localSnapshot)">{{ t('liveLocalSnapshot') }}</button>
                  <button v-if="['owner', 'editor'].includes(routeInstance.livePack.role)"
                    class="btn sm" @click="pushBuildSync(routeInstance)">{{ t('livePublish') }}</button>
                  <button v-if="routeInstance.livePack.dirty && liveViews[routeInstance.livePack.id]?.revision > routeInstance.livePack.revision"
                    class="btn sm" @click="discardLiveChanges = routeInstance">{{ t('liveDiscard') }}</button>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('instanceActionsTitle') }}</div>
                  <div class="row gap-2" style="flex-wrap:wrap">
                    <button class="btn" @click="duplicateCurrentInstance(routeInstance)"><Copy :size="15" /> {{ t('duplicateBtn') }}</button>
                    <button class="btn" @click="copyShareCode(routeInstance)"><LinkIcon :size="15" /> {{ t('shareCodeBtn') }}</button>
                    <button class="btn" @click="exportCurrentMrpack(routeInstance)"><Package :size="15" /> {{ t('exportMrpackBtn') }}</button>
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
          <section v-else-if="route.name === 'browse'" key="browse" class="page">
            <div ref="browsePillsRef" class="browse-pills" role="tablist">
              <div
                class="browse-pill-indicator"
                :class="{ ready: browsePill.ready }"
                :style="{
                  left: browsePill.left + 'px',
                  top: browsePill.top + 'px',
                  width: browsePill.width + 'px',
                  height: browsePill.height + 'px',
                  opacity: browsePill.visible ? 1 : 0,
                }"
              />
              <button
                v-for="pt in PROJECT_TYPES"
                :key="pt.id"
                :ref="el => setBrowsePillBtnRef(pt.id, el)"
                type="button"
                role="tab"
                :aria-selected="projectType === pt.id"
                class="browse-pill"
                :class="{ active: projectType === pt.id }"
                @click="setType(pt.id)"
              >{{ pt.label }}</button>
            </div>

            <div v-if="targetInstance && canInstallHere" class="target-banner">
              <Download :size="16" class="brand-text" />
              <span>{{ t('installingInto') }}</span>
              <select v-model="targetId" class="input" style="min-width:14rem; max-width:22rem; width:auto; height:2rem">
                <option v-for="i in instances" :key="i.id" :value="i.id">{{ i.name }} ({{ loaderName(i.loader) }} {{ i.version }})</option>
              </select>
              <button class="btn quiet sm icon" :title="t('scanContent')" :disabled="scanning" @click="scanInstalled(targetInstance, true)">
                <RefreshCw :size="15" :class="{ spin: scanning }" />
              </button>
            </div>
            <div v-else-if="projectType === 'datapack'" class="target-banner warn">
              <Info :size="16" />
              <span>{{ t('datapackWarn') }}</span>
            </div>

            <div v-if="projectType === 'minecraft_java_server'" class="row gap-2" style="margin-bottom:.75rem;flex-wrap:wrap">
              <button v-for="source in [{ id:'all', name:lang === 'ru' ? 'Все источники' : 'All sources' }, { id:'planet', name:'Planet Craft' }, { id:'modrinth', name:'Modrinth' }, { id:'saved', name:lang === 'ru' ? 'Мои серверы' : 'My servers' }]"
                      :key="source.id" class="btn sm" :class="{ brand: serverSource === source.id }"
                      @click="serverSource = source.id; fCategories = []; refilter()">{{ source.name }}</button>
            </div>
            <div class="input-icon" style="margin-bottom:0.75rem">
              <Search :size="16" />
              <input v-model="query" class="input" style="height:2.75rem" :placeholder="projectType === 'minecraft_java_server' ? (lang === 'ru' ? 'Поиск серверов…' : 'Search servers…') : t('searchModrinth')" @input="scheduleSearch" @keydown.enter="refilter" />
            </div>

            <div class="row gap-3 browse-controls">
              <button v-if="projectType === 'mod'" class="btn sm" @click="openUrl('https://www.curseforge.com/minecraft/search?class=mc-mods&search=' + encodeURIComponent(query.trim()))">
                CurseForge <ExternalLink :size="14" />
              </button>
              <div v-if="!localServerSearch" class="row gap-2 small">{{ t('sortLabel') }}
                <div class="cselect">
                  <button type="button" class="input select-compact cselect-btn" @click.stop="openDropdown = openDropdown === 'sort' ? null : 'sort'">
                    <span>{{ sortLabelText }}</span>
                    <ChevronDown :size="14" class="cselect-chev" :class="{ open: openDropdown === 'sort' }" />
                  </button>
                  <div v-if="openDropdown === 'sort'" class="cselect-menu">
                    <button v-for="o in sortOptions" :key="o.value" type="button" class="cselect-opt" :class="{ active: sortBy === o.value }"
                            @click="sortBy = o.value; openDropdown = null">{{ o.label }}</button>
                  </div>
                </div>
              </div>
              <div class="row gap-2 small">{{ t('showCountLabel') }}
                <div class="cselect">
                  <button type="button" class="input select-compact cselect-btn" @click.stop="openDropdown = openDropdown === 'limit' ? null : 'limit'">
                    <span>{{ limit }}</span>
                    <ChevronDown :size="14" class="cselect-chev" :class="{ open: openDropdown === 'limit' }" />
                  </button>
                  <div v-if="openDropdown === 'limit'" class="cselect-menu">
                    <button v-for="n in [10, 20, 50, 100]" :key="n" type="button" class="cselect-opt" :class="{ active: limit === n }"
                            @click="limit = n; openDropdown = null">{{ n }}</button>
                  </div>
                </div>
              </div>
              <div class="grow"></div>
              <div class="pager">
                <button class="pg" :disabled="page === 0" @click="goBrowsePage(page - 1)"><ChevronLeft :size="16" /></button>
                <template v-for="(p, i) in pageItems" :key="i">
                  <span v-if="p === '…'" class="secondary">…</span>
                  <button v-else class="pg" :class="{ cur: p === page + 1 }" @click="goBrowsePage(p - 1)">{{ p }}</button>
                </template>
                <button class="pg" :disabled="page + 1 >= totalPages" @click="goBrowsePage(page + 1)"><ChevronRight :size="16" /></button>
              </div>
            </div>

            <div v-if="loadingHits && !hits.length" class="hit-list">
              <div v-for="n in 6" :key="n" class="hit skeleton" style="height:8rem"></div>
            </div>
            <div v-else-if="!hits.length" class="empty"><Search :size="40" class="secondary" /><p>{{ t('nothingFound') }}</p></div>
            <div v-else class="hit-list" :class="{ dim: loadingHits }">
              <article v-for="h in hits" :key="h.slug" class="hit" @click="h.isCustom ? copyServerIp(h) : openProject(h.slug)">
                <img v-if="h.icon_url" :src="h.icon_url" alt="" decoding="async" class="hit-icon" />
                <div v-else class="hit-icon ph"><Box :size="36" /></div>

                <template v-if="projectType === 'minecraft_java_server'">
                  <div class="hit-body">
                    <div class="row space-between" style="align-items:flex-start; gap:0.75rem">
                      <div class="row gap-2 grow" style="min-width:0; align-items:baseline">
                        <h3 class="hit-title truncate">{{ h.title }}</h3>
                        <ExternalLink :size="14" class="hit-ext secondary" />
                      </div>
                      <div class="server-actions">
                        <button class="srv-add-btn" :title="t('copyIpBtn')" @click.stop="copyServerIp(h)">
                          <Copy :size="15" />
                        </button>
                        <button class="srv-add-btn" :title="t('addServerBtn')" @click.stop="addBrowseServer(h)">
                          <Plus :size="16" />
                        </button>
                        <button class="btn srv-play-btn" :disabled="!targetInstance" @click.stop="playBrowseServer(h)">
                          <Play :size="14" /> {{ t('play') }}
                        </button>
                      </div>
                    </div>
                    <p class="hit-desc clamp-2">{{ h.description }}</p>
                    <div class="hit-tags srv-meta-row">
                      <span class="srv-online">
                        <span class="srv-dot"></span>
                        {{ serverMeta[h.slug]?.online != null ? serverMeta[h.slug].online.toLocaleString('ru-RU') : '—' }}
                      </span>
                      <span v-if="serverMeta[h.slug]?.plays != null" class="srv-plays">
                        <Play :size="12" /> {{ serverMeta[h.slug].plays.toLocaleString('ru-RU') }}
                      </span>
                      <span v-if="serverMeta[h.slug]?.latencyMs != null" class="srv-ping">
                        {{ serverMeta[h.slug].latencyMs }} {{ lang === 'ru' ? 'мс' : 'ms' }}
                      </span>
                      <span v-for="c in allHitTags(h).slice(0, 3)" :key="c" class="tag" :class="'tag-' + c">
                        {{ tagLabel(c) }}
                      </span>
                      <span v-if="extraServerTagsCount(h) > 0" class="tag tag-more">+{{ extraServerTagsCount(h) }}</span>
                    </div>
                  </div>
                </template>

                <template v-else>
                  <div class="hit-body">
                    <div class="row gap-2" style="align-items:baseline">
                      <h3 class="hit-title truncate">{{ h.title }}</h3>
                      <span v-if="h.author" class="secondary small truncate hit-author-wrap">
                        <span>{{ lang === 'ru' ? 'от' : 'by' }}</span>
                        <button
                          type="button"
                          class="hit-author-link"
                          :title="`https://modrinth.com/user/${h.author}`"
                          @click.stop="openUrl(`https://modrinth.com/user/${encodeURIComponent(h.author)}`)"
                        >{{ h.author }}</button>
                      </span>
                      <ExternalLink :size="14" class="hit-ext secondary" />
                    </div>
                    <p class="hit-desc clamp-2">{{ h.description }}</p>
                    <div class="hit-tags">
                      <span v-if="envLabel(h)" class="tag">
                        <Monitor v-if="h.server_side === 'unsupported'" :size="13" />
                        <Server v-else-if="h.client_side === 'unsupported'" :size="13" />
                        <Globe v-else :size="13" />
                        {{ envLabel(h) }}
                      </span>
                      <span v-for="c in visibleTags(h)" :key="c" class="tag" :class="'tag-' + c">
                        <span v-if="tagIcons[c]" class="tag-svg" v-html="tagIcons[c]"></span>
                        {{ tagLabel(c) }}
                      </span>
                    </div>
                  </div>
                  <div class="hit-side">
                    <button v-if="projectType === 'modpack'" class="btn hit-action-btn" :disabled="installing.includes(h.slug)"
                            @click.stop="openModpackInstall(h.slug, h.title, null, h.icon_url || '')">
                      <RefreshCw v-if="installing.includes(h.slug)" :size="15" class="spin" />
                      <Download v-else :size="15" />
                      {{ t('installModpack') }}
                    </button>
                    <div v-else-if="canInstallHere" class="mod-dl-wrap">
                      <button class="btn hit-action-btn" :class="{ installed: installedSet.has(h.slug) }" :disabled="installing.includes(h.slug) || !targetInstance"
                              @click.stop="onInstallClick(h.slug, projectType, h.title, h.icon_url || '')">
                        <RefreshCw v-if="installing.includes(h.slug)" :size="15" class="spin" />
                        <Check v-else-if="installedSet.has(h.slug)" :size="15" />
                        <Plus v-else :size="15" />
                        {{ installing.includes(h.slug) ? (modPct(h.slug) ? `${modPct(h.slug)}%` : t('installingBtn')) : installedSet.has(h.slug) ? t('installed') : t('install') }}
                      </button>
                      <div v-if="installing.includes(h.slug)" class="mod-pbar"><div class="mod-pbar-fill" :style="{ width: (modPct(h.slug) || 10) + '%' }"></div></div>
                    </div>
                    <div class="hit-stats">
                      <div class="hit-stats-top">
                        <span class="row gap-1 contrast bold"><Download :size="15" /> {{ fmtCount(h.downloads) }}</span>
                        <span class="row gap-1 secondary"><Heart :size="15" /> {{ fmtCount(h.follows) }}</span>
                      </div>
                      <span class="row gap-1 secondary small"><Clock :size="14" /> {{ fmtRel(h.date_modified) }}</span>
                    </div>
                  </div>
                </template>
              </article>
            </div>

            <div v-if="hits.length" class="row" style="justify-content:center; margin-top:1rem">
              <div class="pager">
                <button class="pg" :disabled="page === 0" @click="goBrowsePage(page - 1)"><ChevronLeft :size="16" /></button>
                <template v-for="(p, i) in pageItems" :key="i">
                  <span v-if="p === '…'" class="secondary">…</span>
                  <button v-else class="pg" :class="{ cur: p === page + 1 }" @click="goBrowsePage(p - 1)">{{ p }}</button>
                </template>
                <button class="pg" :disabled="page + 1 >= totalPages" @click="goBrowsePage(page + 1)"><ChevronRight :size="16" /></button>
              </div>
            </div>
          </section>

          <!-- ---------- PROJECT ---------- -->
          <section v-else-if="route.name === 'project'" :key="'proj-' + route.slug" class="page">
            <div v-if="projectLoading || !project" class="empty"><RefreshCw :size="28" class="spin secondary" /></div>
            <template v-else>
              <div class="proj-head">
                <img v-if="project.icon_url" :src="project.icon_url" alt="" class="proj-icon" />
                <div v-else class="proj-icon ph"><Box :size="48" /></div>
                <div class="grow">
                  <h1 class="page-title" style="margin:0">{{ project.title }}</h1>
                  <p class="secondary" style="margin:0.25rem 0 0.5rem">{{ project.description }}</p>
                  <div class="row gap-4 small" style="flex-wrap:wrap">
                    <span class="row gap-1 contrast bold"><Download :size="16" /> {{ t('downloadsCount', { n: fmtCount(project.downloads) }) }}</span>
                    <span class="row gap-1 contrast bold"><Heart :size="16" /> {{ t('followersCount', { n: fmtCount(project.followers) }) }}</span>
                    <span v-if="project.author" class="row gap-1 secondary"><User :size="15" /> {{ t('creatorLabel') }} <b class="contrast">{{ project.author }}</b></span>
                    <span v-if="envLabel(project)" class="tag">
                      <Monitor v-if="project.server_side === 'unsupported'" :size="13" />
                      <Server v-else-if="project.client_side === 'unsupported'" :size="13" />
                      <Globe v-else :size="13" />
                      {{ envLabel(project) }}
                    </span>
                    <span v-for="l in (project.loaders || []).filter(l => !HIDDEN_TAGS.has(l))" :key="'pl-' + l" class="tag" :class="'tag-' + l">
                      <span v-if="tagIcons[l]" class="tag-svg" v-html="tagIcons[l]"></span>
                      <span v-else class="loader-dot" :style="{ background: `var(--color-platform-${l}, var(--color-secondary))` }"></span>
                      {{ tagLabel(l) }}
                    </span>
                    <span v-for="c in (project.categories || []).filter(c => !HIDDEN_TAGS.has(c) && !LOADER_IDS.includes(c)).slice(0, 4)" :key="'pc-' + c" class="tag">
                      <span v-if="tagIcons[c]" class="tag-svg" v-html="tagIcons[c]"></span>{{ tagLabel(c) }}
                    </span>
                  </div>
                </div>
                <button v-if="project.project_type === 'modpack'" class="btn brand lg"
                        :disabled="installing.includes(project.slug)" @click="openModpackInstall(project.slug, project.title, null, project.icon_url || '')">
                  <RefreshCw v-if="installing.includes(project.slug)" :size="18" class="spin" />
                  <Download v-else :size="18" />
                  {{ t('installModpack') }}
                </button>
                <div v-else-if="['mod', 'resourcepack', 'shader'].includes(project.project_type)" class="mod-dl-wrap">
                  <button class="btn brand lg"
                          :disabled="installing.includes(project.slug) || !targetInstance" @click="onInstallClick(project.slug, project.project_type, project.title, project.icon_url || '')">
                    <RefreshCw v-if="installing.includes(project.slug)" :size="18" class="spin" />
                    <Check v-else-if="installedSet.has(project.slug)" :size="18" />
                    <Download v-else :size="18" />
                    {{ installing.includes(project.slug) ? (modPct(project.slug) ? `${modPct(project.slug)}%` : t('installingBtn')) : installedSet.has(project.slug) ? t('installed') : t('install') }}
                  </button>
                  <div v-if="installing.includes(project.slug)" class="mod-pbar"><div class="mod-pbar-fill" :style="{ width: (modPct(project.slug) || 10) + '%' }"></div></div>
                </div>
              </div>

              <div v-if="targetInstance && project.project_type !== 'modpack'" class="target-banner">
                <Download :size="16" class="brand-text" /><span>{{ t('installingInto') }}</span>
                <select v-model="targetId" class="input" style="min-width:14rem; max-width:22rem; width:auto; height:2rem">
                  <option v-for="i in instances" :key="i.id" :value="i.id">{{ i.name }} ({{ loaderName(i.loader) }} {{ i.version }})</option>
                </select>
              </div>

              <div class="tabs">
                <button class="tab" :class="{ active: projectTab === 'desc' }" @click="projectTab = 'desc'">{{ t('projTabDesc') }}</button>
                <button v-if="project.gallery.length" class="tab" :class="{ active: projectTab === 'gallery' }" @click="projectTab = 'gallery'">{{ t('projTabGallery') }}</button>
                <button class="tab" :class="{ active: projectTab === 'versions' }" @click="projectTab = 'versions'">{{ t('projTabVersions', { n: projectVersions.length }) }}</button>
                <button class="tab" :class="{ active: projectTab === 'deps' }" @click="projectTab = 'deps'">{{ t('projTabDeps', { n: projectDeps.length }) }}</button>
              </div>

              <Transition name="fade" mode="out-in">
                <div v-if="projectTab === 'desc'" key="p-desc" class="card markdown selectable" @click="onBodyClick" v-html="projectHtml"></div>

                <div v-else-if="projectTab === 'deps'" key="p-deps">
                  <div v-if="!projectDeps.length" class="empty"><p>{{ t('noDeps') }}</p></div>
                  <div v-else class="col gap-2">
                    <div v-for="d in projectDeps" :key="d.id" class="dep-card" @click="openProject(d.slug)">
                      <img v-if="d.icon_url" :src="d.icon_url" alt="" class="task-ico" />
                      <div v-else class="task-ico ph"><Box :size="16" /></div>
                      <div class="grow" style="min-width:0">
                        <div class="contrast bold truncate">{{ d.title }}</div>
                        <div class="secondary xs truncate">{{ d.description }}</div>
                      </div>
                      <span class="tag">{{ d.depType === 'required' ? t('depRequired') : t('depOptional') }}</span>
                    </div>
                  </div>
                </div>

                <div v-else-if="projectTab === 'gallery'" key="p-gal" class="gallery">
                  <figure v-for="g in project.gallery" :key="g.url" class="shot">
                    <img :src="g.url" alt="" loading="lazy" />
                    <figcaption v-if="g.title" class="small secondary">{{ g.title }}</figcaption>
                  </figure>
                </div>

                <div v-else key="p-vers">
                  <label v-if="targetInstance && project.project_type !== 'modpack'" class="row gap-2 small" style="margin-bottom:0.75rem; cursor:pointer" @click="onlyCompatible = !onlyCompatible">
                    <span class="checkbox" :class="{ checked: onlyCompatible }"><Check :size="14" /></span>
                    {{ t('onlyCompatible', { name: targetInstance.name, loader: loaderName(targetInstance.loader), version: targetInstance.version }) }}
                  </label>
                  <div v-if="!compatVersions.length" class="empty"><p>{{ t('noCompatVersions') }}</p></div>
                  <div v-else class="content-list">
                    <div v-for="v in compatVersions.slice(0, 60)" :key="v.id" class="content-row">
                      <span class="vtype" :class="v.version_type">{{ v.version_type === 'release' ? 'R' : v.version_type === 'beta' ? 'B' : 'A' }}</span>
                      <div class="grow">
                        <div class="contrast bold truncate">{{ v.name || v.version_number }}</div>
                        <div class="secondary xs truncate">{{ v.loaders.map(loaderName).join(', ') }} · {{ v.game_versions.slice(-4).join(', ') }} · {{ fmtDate(v.date_published) }}</div>
                      </div>
                      <span class="secondary small row gap-1"><Download :size="13" /> {{ fmtCount(v.downloads) }}</span>
                      <button v-if="['mod', 'resourcepack', 'shader'].includes(project.project_type)" class="btn sm" :disabled="installing.includes(v.id)" @click="isVersionInstalled(v) ? askUninstall(project.slug, project.project_type, project.title) : installVersion(v)">
                        <RefreshCw v-if="installing.includes(v.id)" :size="14" class="spin" /><Check v-else-if="isVersionInstalled(v)" :size="14" /><Download v-else :size="14" /> {{ installing.includes(v.id) ? (modPct(v.id) ? `${modPct(v.id)}%` : t('installingBtn')) : isVersionInstalled(v) ? t('installed') : t('install') }}
                      </button>
                      <button v-else-if="project.project_type === 'modpack'" class="btn brand sm" :disabled="installing.includes(v.id)" @click="openModpackInstall(project.slug, project.title, v.id, project.icon_url || '')">
                        <RefreshCw v-if="installing.includes(v.id)" :size="14" class="spin" /><Download v-else :size="14" /> {{ t('installModpack') }}
                      </button>
                    </div>
                  </div>
                </div>
              </Transition>
            </template>
          </section>

        </Transition>
      </main>

      <GlassLens v-if="glassEnabled && !settings.hideSidebar"
                 class="sidebar-lens" :radius="20" :bezel="34" :strength="64" />

      <!-- ============ Right sidebar ============ -->
      <aside v-show="!settings.hideSidebar" class="sidebar">
        <!-- filters -->
        <template v-if="sidebarMode === 'filters'">
          <div class="row" style="justify-content:space-between; margin-bottom:0.5rem">
            <div class="panel-title" style="margin:0">{{ t('filters') }}</div>
            <button v-if="hasFilters" class="btn quiet sm" @click="resetFilters">{{ t('reset') }}</button>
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

        <!-- general -->
        <template v-else>
          <div class="panel-title">{{ t('playingAs') }}</div>
          <div class="card side-card side-clickable row gap-3" @click="showAccountModal = true">
            <div class="avatar">
              <img v-if="settings.customAvatar" :src="settings.customAvatar" alt="" />
              <div v-else-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
              <img v-else :src="offlineAvatarUrl" alt="" @error="$event.target.style.display = 'none'" />
              <span v-if="!settings.customAvatar && !elySkinUrl">{{ activeUsername.charAt(0).toUpperCase() }}</span>
            </div>
            <div class="grow" style="min-width:0">
              <div class="contrast xbold truncate">{{ activeUsername }} <span v-if="isPcSignedIn" class="secondary xs" style="font-weight:500">@{{ settings.pcLogin }}</span></div>
              <div class="secondary xs">{{ settings.accountType === 'elyby' && settings.elyby ? t('elybyAccount') : t('offlineAccount') }}</div>
            </div>
          </div>

          <div class="panel-title row" style="margin-top:1.25rem; justify-content:space-between">
            <span>{{ t('friendsTitle') }}</span>
            <span class="xs" :class="friendsStatus === 'online' ? 'brand-text' : 'secondary'">{{ t('friendsStatus_' + friendsStatus) }}<template v-if="friendsStatus === 'online' && friendsOnlineCount > 0"> · {{ t('friendsOnlineTotal', { n: friendsOnlineCount }) }}</template></span>
          </div>
          <div v-if="friendsStatus === 'off'" class="secondary small">
            {{ t('friendsSetup') }} <button class="btn quiet sm" @click="openSettings('profile')">{{ t('settingsTitle') }}</button>
          </div>
          <template v-else>
            <div class="row gap-2" style="margin-bottom:0.5rem">
              <input v-model="friendInput" class="input" style="height:2rem" :placeholder="t('friendAddPlaceholder')" @keydown.enter="addFriend" />
              <button class="btn brand sm icon" @click="addFriend"><Plus :size="14" /></button>
            </div>
            <div v-for="r in friendsState.requests" :key="'r' + r" class="card side-card row gap-2">
              <div class="grow truncate"><span class="contrast bold">{{ r }}</span><div class="secondary xs">{{ t('friendWantsToAdd') }}</div></div>
              <button class="btn brand sm icon" @click="friendsSend({ t: 'accept', from: r })"><Check :size="14" /></button>
              <button class="btn quiet sm icon" @click="friendsSend({ t: 'decline', from: r })"><X :size="14" /></button>
            </div>
            <div v-for="i in friendsState.inbox" :key="i.id" class="card side-card row gap-2">
              <div class="friend-ava sm">
                <img :src="friendAvatar(i.from)" alt="" />
              </div>
              <div class="grow" style="min-width:0">
                <div class="contrast bold small truncate">{{ i.instName || friendDisplayName(i.from) }}</div>
                <div class="secondary xs truncate">
                  {{ friendDisplayName(i.from) }}<template v-if="i.loader || i.mcVersion"> · {{ loaderName(i.loader) }} {{ i.mcVersion }}</template>
                </div>
              </div>
              <button class="btn brand sm icon" :disabled="shareBusy" :title="t('shareImportBtn')" @click="importFromInbox(i)"><Download :size="14" /></button>
              <button class="btn quiet sm icon" @click="friendsSend({ t: 'inbox_clear', id: i.id })"><X :size="14" /></button>
            </div>
            <div v-if="friendsStatus === 'auth_required'" class="card side-card col gap-2" style="padding:0.75rem">
              <div class="xs secondary">{{ t('pcAuthNeedHint') }}</div>
              <button class="btn brand sm" @click="openSettings('profile')">{{ t('pcAuthOpenBtn') }}</button>
            </div>
            <div v-else-if="!friendsState.friends.length" class="secondary small">{{ t('friendsEmpty') }}</div>
            <div v-for="f in friendsState.friends" :key="f.name" class="card side-card side-clickable row gap-2" @click="friendProfileName = f.name">
              <div class="friend-ava">
                <div v-if="friendElySkin(f)" class="skin-head-ely" :style="{ backgroundImage: `url(${friendElySkin(f)})` }"></div>
                <img v-else :src="friendAvatar(f.name, f.avatar)" alt="" />
                <span class="friend-dot" :class="{ on: f.online }"></span>
              </div>
              <div class="grow" style="min-width:0">
                <div class="row gap-1" style="min-width:0;align-items:center">
                  <span class="contrast bold small truncate">{{ friendDisplayName(f) }}</span>
                  <span v-if="f.accountType === 'elyby'" class="ely-badge" title="Ely.by">E</span>
                </div>
                <div class="xs truncate" :class="f.playing ? 'brand-text' : 'secondary'">
                  {{ f.playing ? t('friendPlaying', { name: f.playing }) : f.online ? t('friendOnline') : (f.lastSeen ? t('friendLastSeen', { rel: fmtRel(f.lastSeen) }) : t('friendOffline')) }}
                </div>
              </div>
              <button class="btn quiet sm icon" :title="t('friendQuickShareTitle')" @click.stop="friendProfileName = f.name"><LinkIcon :size="14" /></button>
            </div>
          </template>

          <div class="panel-title" style="margin-top:1.25rem">{{ t('runningInstances') }}</div>
          <div v-if="!activeIds.length && !showProgress" class="secondary small">{{ t('noActiveInstances') }}</div>
          <div v-for="id in activeIds" :key="id" class="card side-card row gap-3">
            <div class="inst-icon sm" :style="{ background: instById(id)?.iconUrl ? 'var(--surface-3)' : colorFor(id), overflow: 'hidden' }"><img v-if="instById(id)?.iconUrl" :src="instById(id).iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" /><template v-else>{{ (instById(id)?.name || '?').charAt(0).toUpperCase() }}</template></div>
            <div class="grow">
              <div class="contrast bold truncate">{{ instById(id)?.name }}</div>
              <div class="brand-text xs">{{ phaseLabel(id) }}</div>
            </div>
            <button class="btn red-soft sm icon" :title="t('stop')" @click="stop(instById(id))"><Square :size="12" fill="currentColor" /></button>
          </div>
          <div v-if="showProgress" class="card side-card">
            <div class="row" style="justify-content:space-between">
              <span class="contrast bold small">{{ progressLabel }}</span><span class="secondary xs">{{ progress.done }} / {{ progress.total }}</span>
            </div>
            <div class="bar"><div class="bar-fill" :style="{ width: progressPct + '%' }"></div></div>
          </div>

          <div class="panel-title" style="margin-top:1.25rem">{{ t('quickActions') }}</div>
          <button class="frow" @click="openCreate"><Plus :size="15" />{{ t('createInstanceBtn') }}</button>
          <button class="frow" @click="openBrowse()"><Compass :size="15" />{{ t('findMods') }}</button>
          <button class="frow" @click="openFolder('')"><FolderOpen :size="15" />{{ t('openMinecraftFolder') }}</button>
        </template>
      </aside>
    </div>


    <!-- ============ Modrinth-style Settings Modal ============ -->
    <Transition name="modal">
      <div v-if="showSettingsModal" class="modal-back" @click.self="showSettingsModal = false">
        <div class="modal settings-modal" role="dialog" :aria-label="t('settingsTitle')">
          <SeasonalScene v-if="settings.theme === 'seasonal'" class="seasonal-settings-scene" :animated="!effectsPaused" />
          <div class="settings-modal-head">
            <div class="modal-title">{{ t('settingsTitle') }}</div>
            <button class="btn icon quiet sm round" :aria-label="t('cancel')" @click="showSettingsModal = false" ><X :size="18" /></button>
          </div>
          <div class="settings-modal-body">
            <aside class="settings-nav">
              <div class="settings-nav-scroll">
                <input v-model="settingsQuery" type="search" class="input" :aria-label="t('searchPreferences')" :placeholder="t('searchPreferences')" @keydown.enter.prevent.stop="revealSetting(settingsResults[0])" @keydown.esc="clearSettingsSearch" />
                <template v-if="settingsQuery.trim()">
                  <div v-if="!settingsResults.length" class="secondary small">{{ t('nothingFoundSettings') }}</div>
                  <button v-for="match in settingsResults" :key="match.key" class="settings-nav-item" @click="revealSetting(match)">{{ t(match.key) }}</button>
                </template>
                <template v-else>
                <div class="settings-nav-group">{{ t('settingsGroupDisplay') }}</div>
                <button class="settings-nav-item" :class="{ active: settingsTab === 'appearance' }" @click="settingsTab = 'appearance'">
                  <Palette :size="16" /> {{ t('appearanceTitle') }}
                </button>
                <button class="settings-nav-item" :class="{ active: settingsTab === 'behavior' }" @click="settingsTab = 'behavior'">
                  <Sliders :size="16" /> {{ t('settingsTabBehavior') }}
                </button>
                <button class="settings-nav-item" :class="{ active: settingsTab === 'language' }" @click="settingsTab = 'language'">
                  <Languages :size="16" /> {{ t('languageTitle') }}
                </button>

                <div class="settings-nav-group">{{ t('settingsGroupAccount') }}</div>
                <button class="settings-nav-item" :class="{ active: settingsTab === 'profile' }" @click="settingsTab = 'profile'">
                  <User :size="16" /> {{ t('settingsTabProfile') }}
                </button>
                <div class="settings-nav-group">{{ t('settingsGroupGame') }}</div>
                <button class="settings-nav-item" :class="{ active: settingsTab === 'java' }" @click="settingsTab = 'java'">
                  <Coffee :size="16" /> {{ t('settingsTabJava') }}
                </button>

                <div class="settings-nav-group">{{ t('settingsGroupSystem') }}</div>
                <button class="settings-nav-item" :class="{ active: settingsTab === 'resources' }" @click="settingsTab = 'resources'">
                  <Gauge :size="16" /> {{ t('settingsTabResources') }}
                </button>
                </template>
              </div>
              <button class="settings-nav-foot settings-nav-foot-btn" :title="t('appChangelogBtn')" @click="openAppChangelog(appVersion)">
                <img :src="tintedLogoUrl || '/logo.png'" alt="" class="settings-foot-logo" />
                <div class="settings-foot-meta">
                  <div class="xs contrast bold">Planet Craft {{ appVersion }}</div>
                  <div class="xs secondary">{{ t('appChangelogBtn') }}</div>
                </div>
              </button>
            </aside>

            <div class="settings-pane">
              <!-- APPEARANCE -->
              <template v-if="settingsTab === 'appearance'">
                <div class="settings-toggle-row">
                  <div class="grow">
                    <label class="bold contrast small" for="motion">{{ t('motionTitle') }}</label>
                    <div class="secondary xs">{{ t('motionHelp') }}</div>
                  </div>
                  <select id="motion" class="input" style="width:auto" v-model="settings.motion">
                    <option v-for="mode in motions" :key="mode" :value="mode">{{ t('motion_' + mode) }}</option>
                  </select>
                </div>
                <div class="settings-toggle-row" style="margin-top:.8rem">
                  <div class="grow">
                    <label class="bold contrast small" for="ui-scale">{{ t('uiScaleTitle') }}</label>
                    <div class="secondary xs">{{ t('uiScaleDesc', { amount: appliedScale }) }}</div>
                  </div>
                  <select id="ui-scale" class="input" style="width:auto" v-model.number="settings.uiScale">
                    <option v-for="scale in scales" :key="scale" :value="scale">{{ scale }}%</option>
                  </select>
                </div>
                <div class="settings-sep"></div>
                <div class="settings-block">
                  <div class="settings-sec-title">{{ t('themeTitle') }}</div>
                  <div class="secondary xs" style="margin-bottom:0.85rem">{{ t('themeDesc') }}</div>
                  <div class="theme-grid">
                    <button v-for="th in [
                      { id: 'dark', label: t('themeDark'), cls: 'prev-dark', icon: 'moon' },
                      { id: 'light', label: t('themeLight'), cls: 'prev-light', icon: 'sun' },
                      { id: 'oled', label: t('themeOled'), cls: 'prev-oled', icon: null },
                      { id: 'liquid-glass', label: t('themeLiquidGlass'), cls: 'prev-glass', icon: 'sparkle' },
                      { id: 'seasonal', label: t('themeSeasonal'), cls: 'prev-seasonal', icon: 'season' },
                      { id: 'system', label: t('themeSystem'), cls: 'prev-dark', icon: null },
                    ]" :key="th.id" class="theme-card" :class="{ active: (settings.theme || 'dark') === th.id }"
                       :aria-pressed="(settings.theme || 'dark') === th.id" @click="settings.theme = th.id">
                      <div class="theme-preview" :class="th.cls">
                        <SeasonalScene v-if="th.id === 'seasonal'" :animated="false" />
                        <div class="tp-box">
                          <GlassLens v-if="th.id === 'liquid-glass'" :radius="8" :bezel="12" :strength="24" />
                          <div class="tp-sq"></div>
                          <div class="tp-lines">
                            <div class="tp-l1"></div>
                            <div class="tp-l2"></div>
                          </div>
                        </div>
                      </div>
                      <div class="theme-card-foot">
                        <span class="theme-radio" :class="{ checked: (settings.theme || 'dark') === th.id }"></span>
                        <span class="xs bold">{{ th.label }}</span>
                        <Moon v-if="th.icon === 'moon'" :size="12" class="secondary" />
                        <Sun v-else-if="th.icon === 'sun'" :size="12" class="secondary" />
                        <Snowflake v-else-if="th.icon === 'season'" :size="12" class="secondary" />
                        <Sparkles v-else-if="th.icon === 'sparkle'" :size="12" style="color:var(--color-brand)" />
                      </div>
                    </button>
                  </div>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-block">
                  <div class="settings-sec-title">{{ t('accentColorLabel') }}</div>
                  <div class="accent-dots" style="margin-top:0.5rem">
                    <button v-for="col in ACCENT_PRESETS" :key="col" class="accent-dot" :aria-label="col" :aria-pressed="settings.accentColor === col"
                            :class="{ active: (settings.accentColor || '#1bd96a') === col }"
                            :style="{ background: col }" @click="settings.accentColor = col">
                      <Check v-if="(settings.accentColor || '#1bd96a') === col" :size="14" />
                    </button>
                    <label class="accent-dot accent-custom" :class="{ active: !ACCENT_PRESETS.includes(settings.accentColor) }"
                           :style="{ backgroundColor: settings.accentColor }">
                      <Pipette :size="16" aria-hidden="true" />
                      <input type="color" :aria-label="t('accentColorLabel')" :value="settings.accentColor"
                             @input="previewAccent" @change="commitAccent" />
                    </label>
                    <input class="input" style="width:7rem" aria-label="HEX" maxlength="7" :value="settings.accentColor" @change="setAccent" @keydown.enter.prevent="setAccent" />
                    <button class="btn quiet icon sm" :title="t('accentReset')" @click="settings.accentColor = defaults.accentColor"><RotateCcw :size="15" /></button>
                  </div>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-block">
                  <div class="settings-sec-title">{{ t('customBgTitle') }}</div>
                  <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('customBgDesc') }}</div>
                  <input ref="bgInputRef" type="file" accept="image/*" style="display:none" @change="onCustomBgSelected" />
                  <div class="custom-bg-row">
                    <div class="custom-bg-preview" :class="{ empty: !settings.customBg }"
                         :style="settings.customBg ? { backgroundImage: `url(&quot;${settings.customBg}&quot;)` } : null"
                         @click="pickCustomBg">
                      <ImageIcon v-if="!settings.customBg" :size="20" class="secondary" />
                    </div>
                    <div class="custom-bg-actions grow">
                      <div class="row" style="gap:0.5rem; flex-wrap:wrap">
                        <button class="btn sm" @click="pickCustomBg">
                          <Upload :size="14" />
                          <span>{{ settings.customBg ? t('customBgChange') : t('customBgPick') }}</span>
                        </button>
                        <button v-if="settings.customBg" class="btn sm red-soft" @click="clearCustomBg">
                          <RotateCcw :size="14" />
                          <span>{{ t('customBgReset') }}</span>
                        </button>
                      </div>
                      <div v-if="!settings.customBg" class="secondary xs" style="margin-top:0.4rem">{{ t('customBgEmpty') }}</div>
                    </div>
                  </div>
                  <div v-if="settings.customBg" class="custom-bg-sliders">
                    <div class="custom-bg-slider-item">
                      <label for="custom-bg-blur" class="bold contrast xs">{{ t('customBgBlur') }} · {{ customBgBlur }} px</label>
                      <input id="custom-bg-blur" class="glass-matte-range" type="range" min="0" max="24"
                             :value="customBgBlur" @input="settings.customBgBlur = Number($event.target.value)" />
                    </div>
                    <div class="custom-bg-slider-item">
                      <label for="custom-bg-dim" class="bold contrast xs">{{ t('customBgDim') }} · {{ customBgDim }}%</label>
                      <input id="custom-bg-dim" class="glass-matte-range" type="range" min="0" max="85"
                             :value="customBgDim" @input="settings.customBgDim = Number($event.target.value)" />
                    </div>
                  </div>
                </div>

                <div class="settings-sep"></div>

                <template v-if="settings.theme === 'liquid-glass'">
                  <label for="glass-matte" class="bold contrast small">{{ t('glassMatte') }} · {{ glassMatte }}%</label>
                  <input id="glass-matte" class="glass-matte-range" type="range" min="0" max="100"
                         :value="glassMatte" @input="settings.glassMatte = Number($event.target.value)" />
                  <div class="row space-between secondary xs">
                    <span>{{ t('glassClear') }}</span><span>{{ t('glassFrosted') }}</span>
                  </div>
                  <div class="settings-toggle-row" style="margin-top:0.85rem">
                    <div class="grow">
                      <div class="bold contrast small" id="glass-transparency-label">{{ t('glassReduceTransparency') }}</div>
                      <div class="secondary xs">{{ t('glassReduceDesc') }}</div>
                    </div>
                    <button class="toggle" role="switch" aria-labelledby="glass-transparency-label" :aria-checked="!!settings.glassReduceTransparency"
                            :class="{ on: settings.glassReduceTransparency }" @click="settings.glassReduceTransparency = !settings.glassReduceTransparency"></button>
                  </div>
                  <div class="settings-sep"></div>
                </template>

                <div class="settings-toggle-row">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('compactModeTitle') }}</div>
                    <div class="secondary xs">{{ t('compactModeDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('compactModeTitle')" :aria-checked="!!settings.compactMode" class="toggle" :class="{ on: !!settings.compactMode }" @click="settings.compactMode = !settings.compactMode"></button>
                </div>
                <div class="settings-sep"></div>
                <details class="settings-block appearance-tools">
                  <summary class="settings-sec-title">{{ t('appearanceTransfer') }}</summary>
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
                <div class="settings-toggle-row">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('launchOnBootTitle') }}</div>
                    <div class="secondary xs">{{ t('launchOnBootDesc') }}</div>
                  </div>
                  <button role="switch" :disabled="!tauri || bootPending" :aria-label="t('launchOnBootTitle')" :aria-checked="!!settings.launchOnBoot" class="toggle" :class="{ on: !!settings.launchOnBoot }" @click="toggleLaunchOnBoot"></button>
                </div>
                <div class="settings-toggle-row" style="margin-top:0.9rem">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('minimizeOnLaunchTitle') }}</div>
                    <div class="secondary xs">{{ t('minimizeOnLaunchDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('minimizeOnLaunchTitle')" :aria-checked="settings.minimizeOnLaunch !== false" class="toggle" :class="{ on: settings.minimizeOnLaunch !== false }" @click="settings.minimizeOnLaunch = settings.minimizeOnLaunch === false"></button>
                </div>
                <div class="settings-toggle-row" style="margin-top:0.9rem">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('focusOnExitTitle') }}</div>
                    <div class="secondary xs">{{ t('focusOnExitDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('focusOnExitTitle')" :aria-checked="settings.focusOnExit !== false" class="toggle" :class="{ on: settings.focusOnExit !== false }" @click="settings.focusOnExit = settings.focusOnExit === false"></button>
                </div>
                <div class="settings-toggle-row" style="margin-top:0.9rem">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('hideSidebarTitle') }}</div>
                    <div class="secondary xs">{{ t('hideSidebarDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('hideSidebarTitle')" :aria-checked="!!settings.hideSidebar" class="toggle" :class="{ on: !!settings.hideSidebar }" @click="settings.hideSidebar = !settings.hideSidebar"></button>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-sec-title" style="margin-bottom:0.75rem">{{ t('settingsBehaviorContentTitle') }}</div>
                <div class="settings-toggle-row">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('compactLibraryTitle') }}</div>
                    <div class="secondary xs">{{ t('compactLibraryDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('compactLibraryTitle')" :aria-checked="!!settings.compactLibrary" class="toggle" :class="{ on: !!settings.compactLibrary }" @click="settings.compactLibrary = !settings.compactLibrary"></button>
                </div>
                <div class="settings-toggle-row" style="margin-top:0.9rem">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('showPlaytimeTitle') }}</div>
                    <div class="secondary xs">{{ t('showPlaytimeDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('showPlaytimeTitle')" :aria-checked="!!settings.showPlaytime" class="toggle" :class="{ on: !!settings.showPlaytime }" @click="settings.showPlaytime = !settings.showPlaytime"></button>
                </div>
                <div class="settings-toggle-row" style="margin-top:0.9rem">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('sharedDataTitle') }}</div>
                    <div class="secondary xs">{{ t('sharedDataDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('sharedDataTitle')" :aria-checked="settings.sharedData !== false" class="toggle" :class="{ on: settings.sharedData !== false }" @click="settings.sharedData = settings.sharedData === false"></button>
                </div>
                <div class="settings-toggle-row" style="margin-top:0.9rem">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('discordRpcTitle') }}</div>
                    <div class="secondary xs">{{ t('discordRpcDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('discordRpcTitle')" :aria-checked="settings.discordRpc !== false" class="toggle" :class="{ on: settings.discordRpc !== false }" @click="settings.discordRpc = settings.discordRpc === false"></button>
                </div>
                <section v-if="settings.discordRpc" class="rpc-box small">
                  <div class="rpc-line">
                    <strong role="status" :class="{ 'rpc-online': rpcIndicator === 'connected' }">● {{ t('rpcStatus_' + rpcIndicator) }}</strong>
                    <button class="btn sm" @click="resetRpc">{{ t('rpcReset') }}</button>
                  </div>
                  <label>{{ t('discordClientIdPh') }}
                    <input v-model.trim="settings.discordClientId" class="input" inputmode="numeric" maxlength="20" placeholder="Application ID" />
                  </label>
                  <div class="secondary xs">{{ t('rpcHint') }}</div>
                  <div class="rpc-card">
                    <label class="rpc-line">{{ t('rpcDemo') }}
                      <select class="input" v-model="rpcMode">
                        <option v-for="mode in ['live','library','game']" :key="mode" :value="mode">{{ t('rpcMode_' + mode) }}</option>
                      </select>
                    </label>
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
                    <button class="toggle" role="switch" :aria-checked="settings[key]" :aria-label="t(key)" :class="{ on: settings[key] }" @click="settings[key] = !settings[key]"></button>
                  </div>
                </section>

                <div class="settings-sep"></div>

                <div class="settings-sec-title" style="margin-bottom:0.75rem">{{ t('settingsBehaviorConfirmTitle') }}</div>
                <div class="settings-toggle-row">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('warnThirdPartyTitle') }}</div>
                    <div class="secondary xs">{{ t('warnThirdPartyDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('warnThirdPartyTitle')" :aria-checked="settings.warnThirdParty !== false" class="toggle" :class="{ on: settings.warnThirdParty !== false }" @click="settings.warnThirdParty = settings.warnThirdParty === false"></button>
                </div>
                <div class="settings-toggle-row" style="margin-top:0.9rem">
                  <div class="grow">
                    <div class="bold contrast small">{{ t('skipMinorConfirmTitle') }}</div>
                    <div class="secondary xs">{{ t('skipMinorConfirmDesc') }}</div>
                  </div>
                  <button role="switch" :aria-label="t('skipMinorConfirmTitle')" :aria-checked="!!settings.skipMinorConfirm" class="toggle" :class="{ on: !!settings.skipMinorConfirm }" @click="settings.skipMinorConfirm = !settings.skipMinorConfirm"></button>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-sec-title" style="margin-bottom:0.25rem">{{ t('hiddenInstancesTitle') }}</div>
                <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('hiddenInstancesDesc') }}</div>
                <div v-if="!hiddenInstances.length" class="secondary xs" style="text-align:center;padding:0.75rem 0">{{ t('hiddenInstancesEmpty') }}</div>
                <div v-else class="col gap-2">
                  <div v-for="hi in hiddenInstances" :key="hi.id" class="card row space-between" style="padding:0.55rem 0.8rem;box-shadow:none">
                    <span class="contrast bold small truncate">{{ hi.name }}</span>
                    <button class="btn sm" @click="hi.hidden = false">{{ t('unhideInstanceBtn') }}</button>
                  </div>
                </div>
              </template>

              <!-- LANGUAGE -->
              <template v-else-if="settingsTab === 'language'">
                <div class="settings-sec-title" style="margin-bottom:0.65rem">{{ t('languageTitle') }}</div>
                <div class="xs bold contrast" style="margin-bottom:0.5rem">{{ t('langStdTitle') }}</div>
                <div class="lang-list">
                  <button v-for="l in [
                    { id: 'ru', native: 'Русский (Россия)', sub: 'Русский', pct: '100%' },
                    { id: 'en', native: 'English (United States)', sub: lang === 'ru' ? 'Английский (США)' : 'English (US)', pct: '100%' },
                  ]"
                    :key="l.id" class="lang-row" :class="{ active: settings.lang === l.id }" @click="settings.lang = l.id">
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
                    <button type="button" class="avatar avatar-editable" :title="t('uploadAvatarBtn')" @click="pickCustomAvatar">
                      <img v-if="settings.customAvatar" :src="settings.customAvatar" alt="" />
                      <div v-else-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
                      <img v-else :src="offlineAvatarUrl" alt="" @error="$event.target.style.display = 'none'" />
                      <span class="avatar-hover-overlay"><ImageIcon :size="18" /></span>
                    </button>
                    <div style="display:flex;flex-direction:column;gap:0.45rem;min-width:0;flex:1">
                      <div class="row gap-2" style="align-items:center;flex-wrap:wrap">
                        <input
                          v-if="settings.accountType !== 'elyby'"
                          v-model="settings.username"
                          class="input profile-nick-input"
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
                        <button v-if="settings.customAvatar" class="btn quiet sm profile-action-btn" @click="settings.customAvatar = ''"><RotateCcw :size="13" /> {{ t('resetAvatarBtn') }}</button>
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
                            :class="{ on: settings.sharePlaying }" @click="settings.sharePlaying = !settings.sharePlaying"></button>
                  </div>
                  <div v-if="isPcSignedIn" class="card row space-between gap-2" style="padding:0.7rem 0.85rem;box-shadow:none">
                    <div class="row gap-2" style="align-items:center;min-width:0">
                      <span class="contrast bold truncate">@{{ settings.pcLogin }}</span>
                      <span class="badge green xs">{{ t('pcAccountSignedIn') }}</span>
                    </div>
                    <button class="btn sm" @click="logoutPcAccount">{{ t('pcAccountLogout') }}</button>
                  </div>
                  <div v-else class="card auth-card">
                    <div class="auth-seg">
                      <button type="button" class="auth-seg-btn" :class="{ active: pcAuthForm.mode === 'login' }" @click="pcAuthForm.mode = 'login'; pcAuthForm.error = ''">{{ t('pcAccountLoginTab') }}</button>
                      <button type="button" class="auth-seg-btn" :class="{ active: pcAuthForm.mode === 'register' }" @click="pcAuthForm.mode = 'register'; pcAuthForm.error = ''">{{ t('pcAccountRegisterTab') }}</button>
                    </div>
                    <div class="auth-form-grid">
                      <input v-model="pcAuthForm.login" class="input" :placeholder="t('pcLoginPlaceholder')" maxlength="24" @keyup.enter="submitPcAuth" />
                      <input v-model="pcAuthForm.password" type="password" class="input" :placeholder="t('pcPasswordPlaceholder')" maxlength="64" @keyup.enter="submitPcAuth" />
                      <button class="btn brand" :disabled="pcAuthForm.loading" @click="submitPcAuth">
                        {{ pcAuthForm.mode === 'register' ? t('pcRegisterBtn') : t('pcLoginBtn') }}
                      </button>
                    </div>
                    <div v-if="pcAuthForm.error" class="xs" style="color:var(--color-danger)">{{ pcAuthForm.error }}</div>
                  </div>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-block">
                  <div class="settings-sec-title" style="margin-bottom:0.5rem">{{ t('profileBioTitle') }}</div>
                  <textarea v-model="settings.friendBio" maxlength="160" rows="3" class="input" style="height:auto;padding:0.65rem 0.85rem;resize:vertical" :placeholder="t('friendBioPh')" @change="friendsSend({ t: 'profile', bio: settings.friendBio || '' })"></textarea>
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
                      <input v-model="settings.javaPath" class="input" :aria-label="t('javaPathLabel')" :placeholder="t('javaAutoPlaceholder')" />
                      <button v-if="tauri" class="btn icon" :title="t('pickJava')" :aria-label="t('pickJava')" @click="pickJava(settings)"><FolderOpen :size="16" /></button>
                      <button v-if="settings.javaPath" class="btn icon" :title="t('copyJava')" :aria-label="t('copyJava')" @click="copyText(settings.javaPath)"><Copy :size="15" /></button>
                    </div>
                    <div class="row space-between" style="flex-wrap:wrap;gap:0.5rem">
                      <div class="xs bold" role="status" :style="{ color: javaValid ? 'var(--color-brand)' : 'var(--color-secondary)' }">
                        {{ javaInfo || t('javaAutoNote') }}
                      </div>
                      <div class="row gap-2">
                        <button v-if="settings.javaPath" class="btn sm" @click="settings.javaPath = ''; javaInfo = ''">{{ t('javaResetAuto') }}</button>
                        <button class="btn sm" @click="testJava(settings.javaPath)"><Search :size="14" /> {{ t(settings.javaPath.trim() ? 'checkBtn' : 'checkSystemJava') }}</button>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-block">
                  <div class="settings-sec-title" style="margin-bottom:0.65rem">{{ t('allocatedMemoryTitle') }}</div>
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
                        <input v-model.number="settings.memoryMb" type="range" min="512" :max="ramMax" step="256" :aria-label="t('memoryLabel')" class="ram-native-input" />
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
                    <input :value="settings.memoryMb" @change="settings.memoryMb = memory($event.target.valueAsNumber)" type="number" min="512" max="65536" step="256" :aria-label="t('memoryLabel')" class="input" style="width:5.2rem;text-align:center" />
                  </div>
                  <div class="secondary xs" style="margin-top:0.4rem">{{ t('allocatedMemoryDesc') }} {{ t('memoryExpert') }}</div>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-block">
                  <div class="settings-sec-title" style="margin-bottom:0.4rem">{{ t('jvmArgsGlobalTitle') }}</div>
                  <input v-model="settings.defaultJvmArgs" class="input" :placeholder="t('jvmArgsGlobalPh')" />
                  <div class="secondary xs" style="margin-top:0.4rem">{{ t('jvmArgsGlobalDesc') }}</div>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-block">
                  <div class="settings-sec-title" style="margin-bottom:0.4rem">{{ t('envVarsTitle') }}</div>
                  <input v-model="settings.defaultEnvVars" class="input" :placeholder="t('envVarsPh')" />
                  <div class="secondary xs" style="margin-top:0.4rem">{{ t('envVarsDesc') }}</div>
                </div>
              </template>

              <!-- RESOURCES -->
              <template v-else-if="settingsTab === 'resources'">
                <p v-if="storageError" class="small" role="alert">{{ storageError }}</p>
                <p v-else-if="storageStats.loading" class="secondary small" role="status">{{ t('storageScan') }}</p>
                <p v-if="isBusy" class="secondary small">{{ t('busyHint') }}</p>
                <div class="settings-block">
                  <div class="row space-between" style="margin-bottom:0.25rem">
                    <div class="settings-sec-title" style="margin:0">{{ t('storageTitle') }}</div>
                    <div class="row gap-2">
                      <span class="xs bold contrast">{{ t('storageTotal', { size: fmtSize(storageStats.total_bytes || 0) }) }}</span>
                      <button class="btn quiet icon sm" :disabled="storageStats.loading" @click="loadStorageStats">
                        <RefreshCw :size="14" :class="{ spin: storageStats.loading }" />
                      </button>
                    </div>
                  </div>
                  <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('storageDesc') }}</div>
                  <div class="storage-bar" :class="{ loading: storageStats.loading }">
                    <div class="sb-inst" :style="{ width: ((storageStats.instances_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
                    <div style="background:#f5a64b;height:100%" :style="{ width: ((storageStats.saves_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
                    <div style="background:var(--color-brand);height:100%" :style="{ width: (((storageStats.versions_bytes || 0) + (storageStats.assets_bytes || 0) + (storageStats.libraries_bytes || 0)) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
                    <div style="background:#a78bfa;height:100%" :style="{ width: ((storageStats.runtime_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
                    <div class="sb-cache" :style="{ width: (((storageStats.cache_bytes || 0) + (storageStats.logs_bytes || 0)) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
                    <div style="background:var(--surface-5);height:100%" :style="{ width: ((storageStats.other_bytes || 0) / Math.max(1, storageStats.total_bytes || 1) * 100) + '%' }"></div>
                  </div>
                  <div class="storage-legend">
                    <span class="row gap-1"><span class="sb-dot" style="background:#4f9cff"></span> {{ t('storageInstances') }} <strong class="contrast">{{ fmtSize(storageStats.instances_bytes || 0) }}</strong></span>
                    <span v-if="storageStats.saves_bytes > 0" class="row gap-1"><span class="sb-dot" style="background:#f5a64b"></span> {{ t('storageSaves') }} <strong class="contrast">{{ fmtSize(storageStats.saves_bytes || 0) }}</strong></span>
                    <span class="row gap-1"><span class="sb-dot" style="background:var(--color-brand)"></span> {{ t('storageVersions') }} <strong class="contrast">{{ fmtSize(storageStats.versions_bytes || 0) }}</strong></span>
                    <span class="row gap-1"><span class="sb-dot" style="background:var(--color-brand);opacity:0.65"></span> {{ t('storageAssets') }} <strong class="contrast">{{ fmtSize(storageStats.assets_bytes || 0) }}</strong></span>
                    <span class="row gap-1"><span class="sb-dot" style="background:var(--color-brand);opacity:0.4"></span> {{ t('storageLibraries') }} <strong class="contrast">{{ fmtSize(storageStats.libraries_bytes || 0) }}</strong></span>
                    <span class="row gap-1"><span class="sb-dot" style="background:#a78bfa"></span> {{ t('storageRuntime') }} <strong class="contrast">{{ fmtSize(storageStats.runtime_bytes || 0) }}</strong></span>
                    <span class="row gap-1"><span class="sb-dot" style="background:#96a2b0"></span> {{ t('storageLogs') }} / {{ t('storageCache') }} <strong class="contrast">{{ fmtSize((storageStats.logs_bytes || 0) + (storageStats.cache_bytes || 0)) }}</strong></span>
                    <span v-if="storageStats.other_bytes > 0" class="row gap-1"><span class="sb-dot" style="background:var(--surface-5)"></span> {{ t('storageOther') }} <strong class="contrast">{{ fmtSize(storageStats.other_bytes || 0) }}</strong></span>
                  </div>
                </div>

                <div class="settings-sep"></div>

                <div class="settings-block">
                  <div class="row space-between" style="margin-bottom:0.25rem; gap:0.75rem; flex-wrap:wrap">
                    <div>
                      <div class="settings-sec-title" style="margin:0">{{ t('cleanupTitle') }}</div>
                      <div class="secondary xs" style="margin-top:0.2rem">{{ t('cleanupDesc') }}</div>
                    </div>
                    <button v-if="safeCleanupBytes > 0" class="btn red-soft sm" :disabled="isBusy || storageStats.loading || clearingCache" @click="doCleanTargets(['cache', 'logs'], 'safe')">
                      <RefreshCw v-if="clearingCache && cleaningKey === 'safe'" :size="14" class="spin" />
                      <Trash2 v-else :size="14" />
                      {{ t('cleanSafeBtn', { size: fmtSize(safeCleanupBytes) }) }}
                    </button>
                  </div>
                  <div class="storage-cleanup-list" style="margin-top:0.65rem">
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
                    <span class="xs secondary">{{ (storageStats.downloaded_versions || []).length }} · {{ fmtSize(storageStats.versions_bytes || 0) }}</span>
                  </div>
                  <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('downloadedVersionsDesc') }}</div>
                  <div v-if="!(storageStats.downloaded_versions || []).length" class="card secondary xs" style="padding:0.85rem;box-shadow:none">
                    {{ t('noDownloadedVersions') }}
                  </div>
                  <div v-else class="storage-ver-list">
                    <div v-for="v in storageStats.downloaded_versions" :key="v.id" class="storage-ver-row">
                      <div class="grow" style="min-width:0">
                        <div class="small bold contrast truncate">{{ v.id }}</div>
                        <div class="xs secondary">{{ fmtSize(v.size_bytes) }}</div>
                      </div>
                      <button class="btn red-soft sm" :disabled="isBusy || storageStats.loading || deletingVersionId === v.id" @click="deleteDownloadedVersion(v.id)">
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
                    <button v-if="orphanedFolders.length" class="btn red-soft sm" :disabled="isBusy || storageStats.loading || !!deletingOrphanId" @click="deleteOrphanedFolders(orphanedFolders.map(f => f.id))">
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
                    <button class="btn sm" @click="openFolder('recovery')"><Archive :size="14" /> {{ t('recoveryFolder') }}</button>
                    <span class="secondary xs">{{ t('recoveryHelp') }}</span>
                  </div>
                  <div class="card" style="padding:0.85rem;box-shadow:none">
                    <div class="row gap-2" style="margin-bottom:0.65rem">
                      <input :value="storageStats.base_dir || '...'" readonly class="input" />
                      <button class="btn icon" @click="copyText(storageStats.base_dir || '')"><Copy :size="15" /></button>
                    </div>
                    <div class="row gap-2" style="flex-wrap:wrap">
                      <button class="btn" @click="openFolder('')"><FolderOpen :size="16" /> {{ t('openExplorerBtn') }}</button>
                      <button class="btn" :disabled="isBusy" @click="changeAppDir"><FolderInput :size="16" /> {{ t('changeDirBtn') }}</button>
                      <button class="btn" @click="openAppChangelog(appVersion)">
                        <FileText :size="16" />
                        {{ t('appChangelogBtn') }}
                      </button>
                      <button class="btn" :disabled="checkingAppUpdate" @click="checkAppUpdate(true)">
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
                    <input :aria-label="t('maxDlTitle')" :value="settings.maxConcurrentDownloads" @change="settings.maxConcurrentDownloads = downloadLimit($event.target.valueAsNumber)" type="number" min="1" max="10" step="1" class="input" style="width:4.5rem;text-align:center" />
                  </div>
                  <div class="secondary xs" style="margin-top:0.45rem">{{ t('maxDlDesc') }}</div>
                </div>

              </template>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <!-- ============ Account & Skins Modal (Ely.by) ============ -->
    <Transition name="modal">
      <div v-if="showAccountModal" class="modal-back" @click.self="showAccountModal = false">
        <div class="modal" style="width:clamp(24rem, 30vw, 32rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:0.85rem">
            <h2 style="margin:0">{{ t('accountModalTitle') }}</h2>
            <button class="btn quiet icon" @click="showAccountModal = false"><X :size="18" /></button>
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
                <img v-else :src="offlineAvatarUrl" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" />
              </div>
              <div class="col gap-2" style="display:flex;flex-direction:column;gap:0.4rem">
                <div class="secondary xs">{{ t('customAvatarHint') }}</div>
                <div v-if="settings.customAvatar" class="row gap-2" style="flex-wrap:wrap">
                  <button class="btn quiet sm" @click="settings.customAvatar = ''"><RotateCcw :size="14" /> {{ t('resetAvatarBtn') }}</button>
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
                <button v-if="settings.customAvatar" class="btn quiet sm" @click="settings.customAvatar = ''"><RotateCcw :size="14" /> {{ t('resetAvatarBtn') }}</button>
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
    <input ref="avatarInputRef" type="file" accept="image/*" style="display:none" @change="onCustomAvatarSelected" />

    <!-- ============ Install Project modal ============ -->
    <Transition name="modal">
      <div v-if="installModal" class="modal-back" @click.self="installModal = null">
        <div class="modal" style="width:clamp(26rem, 34vw, 36rem);max-width:calc(100vw - 2rem)">
          <div class="row" style="justify-content:space-between; margin-bottom:1rem">
            <h2 class="modal-title">{{ t('installProjectTitle') }}</h2>
            <button class="btn quiet icon sm" @click="installModal = null"><X :size="18" /></button>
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
                <div v-for="inst in instances" :key="inst.id" class="existing-inst-row" :class="{ active: installModal.existingId === inst.id }" @click="installModal.existingId = inst.id">
                  <div class="inst-icon sm" :style="{ background: inst.iconUrl ? 'var(--surface-3)' : colorFor(inst.id), width:'2.2rem', height:'2.2rem', borderRadius:'0.55rem', display:'grid', placeItems:'center', overflow:'hidden', flexShrink:0 }">
                    <img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" />
                    <template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template>
                  </div>
                  <div class="grow" style="min-width:0">
                    <div class="contrast bold truncate">{{ inst.name }}</div>
                    <div class="secondary xs">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                  </div>
                  <Check v-if="installModal.existingId === inst.id" :size="16" class="brand-text" />
                </div>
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
              <div class="ver-dropdown">
                <div class="input-icon">
                  <Search :size="15" />
                  <input v-model="installVerQuery" class="input" :placeholder="installModal.version || t('searchVersionPh')" @focus="installVerOpen = true" />
                  <button class="btn quiet icon sm" style="position:absolute; right:0.35rem" @click="installVerOpen = !installVerOpen"><ChevronDown :size="16" /></button>
                </div>
                <div v-if="installVerOpen" class="ver-dropdown-list">
                  <div v-if="!installFilteredVers.length" class="secondary xs" style="padding:0.5rem">{{ t('noVersionsMatch') }}</div>
                  <button v-for="v in installFilteredVers.slice(0, 80)" :key="v" class="ver-dropdown-item" :class="{ active: installModal.version === v }" @click="installModal.version = v; installVerQuery = ''; installVerOpen = false">
                    <span>{{ v }}</span>
                    <Check v-if="installModal.version === v" :size="14" />
                  </button>
                </div>
              </div>
            </div>
          </template>

          <div class="row" style="justify-content:flex-end; gap:0.6rem; margin-top:1.25rem">
            <button class="btn" @click="installModal = null"><X :size="16" /> {{ t('cancel') }}</button>
            <button class="btn brand" @click="confirmInstallModal"><Download :size="16" /> {{ t('install') }}</button>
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
            <button class="btn quiet icon sm" @click="iconEditor = null"><X :size="18" /></button>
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
                  <button v-for="bg in ICON_BACKGROUNDS" :key="bg.id" class="icon-bg-swatch" :class="{ active: iconEditor.bgId === bg.id }" :style="{ background: bg.css }" @click="iconEditor.bgId = bg.id">
                    <span v-if="iconEditor.bgId === bg.id" class="icon-check-badge"><Check :size="11" /></span>
                  </button>
                </div>
              </div>

              <div>
                <div class="contrast bold small" style="margin-bottom:0.5rem">{{ t('iconGlyphLabel') }}</div>
                <div class="icon-glyph-grid">
                  <button v-for="g in ICON_GLYPHS" :key="g.id" class="icon-glyph-btn" :class="{ active: iconEditor.glyphId === g.id }" @click="iconEditor.glyphId = g.id">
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
    <Transition name="modal">
      <div v-if="showCreate" class="modal-back" @click.self="showCreate = false">
        <div class="modal" style="width:clamp(27rem, 35vw, 37rem);max-width:calc(100vw - 2rem)">
          <input ref="mrpackInputRef" type="file" accept=".mrpack" style="display:none" @change="onLocalMrpack" />
          <div class="row" style="justify-content:space-between; margin-bottom:1rem">
            <h2 class="modal-title">{{ t('createModalTitle') }}</h2>
            <button class="btn quiet icon sm" @click="showCreate = false"><X :size="18" /></button>
          </div>

          <template v-if="createStep === 'menu'">
            <div class="bold small contrast" style="margin-bottom:0.4rem">{{ t('createSearchTitle') }}</div>
            <div class="create-search-wrap">
              <div class="row gap-2">
                <div class="input-icon grow">
                  <Search :size="16" />
                  <input v-model="createSearch" class="input" :placeholder="t('createSearchPlaceholder')" @keydown.enter="submitCreateSearch" />
                  <button v-if="createSearch" class="input-clear" @click="createSearch = ''"><X :size="14" /></button>
                </div>
                <button class="btn brand sm" :disabled="!createSearch.trim()" @click="runCreateSearch()">
                  <Search :size="14" />
                </button>
              </div>
              <div v-if="createSearch.trim()" class="create-search-results">
                <div v-if="createSearchLoading" class="row gap-2 secondary small" style="padding:0.65rem 0.75rem">
                  <RefreshCw :size="14" class="spin" /> {{ lang === 'ru' ? 'Поиск...' : 'Searching...' }}
                </div>
                <div v-else-if="!createSearchResults.length" class="secondary small" style="padding:0.65rem 0.75rem">
                  {{ lang === 'ru' ? 'Ничего не найдено' : 'Nothing found' }}
                </div>
                <template v-else>
                  <div v-for="h in createSearchResults" :key="h.slug" class="create-search-row" @click="showCreate = false; openProject(h.slug, h.project_type || 'mod')">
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
              <button class="create-opt" @click="createStep = 'custom'">
                <span class="create-opt-ico"><Box :size="20" /></span>
                <span class="grow" style="text-align:left">
                  <div class="contrast bold">{{ t('typeCustom') }}</div>
                  <div class="secondary xs">{{ t('typeCustomDesc') }}</div>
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
            <div class="row gap-2" style="justify-content:flex-end; margin-top:1rem">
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
              <select v-model="newInst.version" class="input">
                <option v-for="v in releaseVersions" :key="v" :value="v">{{ v }}</option>
              </select>
            </div>
            <div class="row space-between" style="margin-top:1.25rem">
              <button class="btn" @click="createStep = 'menu'"><ChevronLeft :size="16" /> {{ t('backBtn') }}</button>
              <div class="row gap-2">
                <button class="btn" @click="showCreate = false"><X :size="16" /> {{ t('cancel') }}</button>
                <button class="btn brand" @click="runImportInstance"><FolderInput :size="16" /> {{ t('importBtn') }}</button>
              </div>
            </div>
          </template>

          <template v-else>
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
            <div class="field"><label>{{ t('nameLabel') }}</label><input v-model="newInst.name" class="input" :placeholder="t('myInstanceDefault')" @keydown.enter="createInstance" /></div>
            <div class="field">
              <label>{{ t('loader') }}</label>
              <div class="pill-group">
                <button v-for="l in ['vanilla', 'fabric', 'forge', 'forgeoptifine', 'neoforge', 'quilt', 'optifine']" :key="l" class="pill" :class="{ active: newInst.loader === l }" @click="newInst.loader = l; onLoaderChange(newInst)">{{ loaderName(l) }}</button>
              </div>
            </div>
            <div class="field">
              <label>{{ t('gameVersion') }}</label>
              <div class="ver-dropdown">
                <div class="input-icon">
                  <Search :size="15" />
                  <input v-model="createVerQuery" class="input" :placeholder="newInst.version || t('searchVersionPh')" @focus="createVerOpen = true" />
                  <button class="btn quiet icon sm" style="position:absolute; right:0.35rem" @click="createVerOpen = !createVerOpen"><ChevronDown :size="16" /></button>
                </div>
                <div v-if="createVerOpen" class="ver-dropdown-list">
                  <div v-if="!createFilteredVers.length" class="secondary xs" style="padding:0.5rem">{{ t('noVersionsMatch') }}</div>
                  <button v-for="v in createFilteredVers.slice(0, 80)" :key="v" class="ver-dropdown-item" :class="{ active: newInst.version === v }" @click="newInst.version = v; createVerQuery = ''; createVerOpen = false">
                    <span>{{ v }}</span>
                    <Check v-if="newInst.version === v" :size="14" />
                  </button>
                </div>
              </div>
              <label class="row gap-2 small secondary" style="margin-top:0.5rem; cursor:pointer" @click="showSnapshots = !showSnapshots">
                <span class="checkbox" :class="{ checked: showSnapshots }"><Check :size="14" /></span> {{ t('showSnapshots') }}
              </label>
            </div>
            <div class="row space-between" style="margin-top:1.25rem">
              <button class="btn" @click="createStep = 'menu'"><ChevronLeft :size="16" /> {{ t('backBtn') }}</button>
              <div class="row gap-2">
                <button class="btn" @click="showCreate = false"><X :size="16" /> {{ t('cancel') }}</button>
                <button class="btn brand" @click="createInstance"><Plus :size="16" /> {{ t('createShort') }}</button>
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
        <div class="modal" style="width:clamp(27rem, 35vw, 38rem);max-width:calc(100vw - 2rem)">
          <div class="row space-between" style="margin-bottom:1rem">
            <div class="row gap-3" style="min-width:0">
              <div class="friend-ava lg">
                <div v-if="friendElySkin(activeFriendProfile)" class="skin-head-ely" :style="{ backgroundImage: `url(${friendElySkin(activeFriendProfile)})` }"></div>
                <img v-else :src="friendAvatar(activeFriendProfile.name, activeFriendProfile.avatar)" alt="" />
                <span class="friend-dot" :class="{ on: activeFriendProfile.online }"></span>
              </div>
              <div style="min-width:0">
                <div class="row gap-2" style="align-items:center;flex-wrap:wrap">
                  <h2 class="modal-title truncate">{{ friendDisplayName(activeFriendProfile) }}</h2>
                  <span class="secondary xs" style="font-weight:600">{{ activeFriendProfile.name }}</span>
                  <span class="tag xs">{{ activeFriendProfile.accountType === 'elyby' ? 'Ely.by' : t('offlineAccount') }}</span>
                </div>
                <div class="xs" :class="activeFriendProfile.playing ? 'brand-text' : 'secondary'" style="margin-top:0.2rem">
                  {{ activeFriendProfile.playing ? t('friendPlaying', { name: activeFriendProfile.playing }) : activeFriendProfile.online ? t('friendOnline') : (activeFriendProfile.lastSeen ? t('friendLastSeen', { rel: fmtRel(activeFriendProfile.lastSeen) }) : t('friendOffline')) }}
                </div>
                <div v-if="activeFriendProfile.bio" class="secondary xs" style="margin-top:0.25rem">{{ activeFriendProfile.bio }}</div>
              </div>
            </div>
            <button class="btn quiet icon sm" @click="friendProfileName = null"><X :size="18" /></button>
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
                <button class="btn brand sm" style="flex-shrink:0" @click="sendBuildToFriend(activeFriendProfile, inst)">
                  <LinkIcon :size="13" /> {{ t('friendSendThisBtn') }}
                </button>
              </div>
            </div>
          </div>

          <div class="row space-between gap-2" style="margin-top:1.15rem">
            <button class="btn red-soft sm" @click="friendsSend({ t: 'remove', name: activeFriendProfile.name }); removeCachedFriend(activeFriendProfile.name); friendProfileName = null">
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
              <div v-for="inst in instances" :key="inst.id" class="existing-inst-row"
                   :class="{ active: activeServerModal.instanceId === inst.id }"
                   @click="activeServerModal.instanceId = inst.id">
                <img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" class="existing-inst-ico" />
                <div v-else class="existing-inst-ico ph" :style="{ background: colorFor(inst.id) }">{{ inst.name.charAt(0).toUpperCase() }}</div>
                <div class="grow" style="min-width:0">
                  <div class="contrast bold small truncate">{{ inst.name }}</div>
                  <div class="secondary xs">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                </div>
                <Check v-if="activeServerModal.instanceId === inst.id" :size="16" class="brand-text" />
              </div>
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
        <div class="modal" style="width:min(36rem, 95vw)">
          <div class="row space-between">
            <h2 class="modal-title">{{ t('liveHistory') }}</h2>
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
              <button v-if="entry.revision !== liveHistory.head && liveHistory.inst.livePack.role === 'owner'" class="btn sm"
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
          <h2 class="modal-title">{{ t('liveDiscard') }}</h2>
          <p>{{ t('liveDiscardConfirm') }}</p>
          <button class="btn" @click="discardLiveChanges = null">{{ t('cancel') }}</button>
          <button class="btn brand" @click="syncLivePack(discardLiveChanges, true, true); discardLiveChanges = null">{{ t('liveSync') }}</button>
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
      <div v-if="lightboxShot" class="modal-back" @click="lightboxShot = null">
        <div class="col gap-2" style="align-items:center" @click.stop>
          <img :src="lightboxShot.data_url" :alt="lightboxShot.name" class="shot-lightbox" />
          <div class="row gap-3">
            <span class="small contrast">{{ lightboxShot.name }}</span>
            <button class="btn sm" @click="lightboxShot = null"><X :size="14" /> {{ t('close') }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <div v-if="backingUpWorld === '*'" class="modal-back safety-layer">
      <div class="modal" role="status"><RefreshCw :size="16" class="spin" /> {{ t('backingUp') }}</div>
    </div>
    <!-- ============ Toasts ============ -->
    <div v-if="safety || hydrationError" class="modal-back safety-layer" @click.self="safety && decide(false)">
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="safety-message">
        <p id="safety-message">{{ hydrationError === 'ROOT_UNAVAILABLE' ? t('rootUnavailable') : hydrationError ? t('hydrateFailed', { error: hydrationError }) : safety.message }}</p>
        <div class="row gap-2" style="justify-content:flex-end">
          <template v-if="hydrationError">
            <button class="btn" @click="openFolder('')">{{ t('openExplorerBtn') }}</button>
            <button class="btn" @click="closeWindow">{{ t('closeLauncher') }}</button>
          </template>
          <template v-else>
            <button class="btn" @click="decide(false)">{{ t('cancel') }}</button>
            <button class="btn red" @click="decide(true)">{{ safety.action }}</button>
          </template>
        </div>
      </div>
    </div>
    <div class="toasts">
      <TransitionGroup name="toast">
        <div v-for="item in toasts" :key="item.id" class="toast" :class="item.type" role="status">{{ item.text }}<button v-if="item.type === 'error'" class="btn quiet icon sm" :aria-label="t('dismiss')" @click="toasts = toasts.filter(x => x.id !== item.id)"><X :size="14" /></button></div>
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
.tb-arrow:active:not(:disabled) { transform: scale(0.92); }
.crumbs { display: flex; align-items: center; gap: 0.25rem; font-weight: 600; margin-left: 0.5rem; min-width: 0; }
.tb-right { display: flex; align-items: center; gap: 0.75rem; }
.status-pill {
  display: flex; align-items: center; gap: 0.5rem; height: 1.75rem; padding: 0 0.75rem; max-width: 20rem;
  border-radius: 999px; background: var(--surface-4); font-size: 0.8125rem; font-weight: 500;
}
.dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: var(--color-secondary); flex-shrink: 0; }
.win-controls { display: flex; }
.win-btn {
  width: 3rem; height: var(--top-bar-height); display: grid; place-items: center; color: var(--color-base);
  transition: background-color 0.15s ease, color 0.15s ease;
}
.win-btn:hover { background: var(--surface-4); color: var(--color-contrast); }
.win-btn.close:hover { background: var(--color-red); color: #fff; }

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

.home-hero {
  display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
  padding: 1.25rem 1.4rem; margin-bottom: 1.5rem; border-radius: var(--radius-xl);
  background: linear-gradient(135deg, color-mix(in srgb, var(--color-brand) 14%, transparent) 0%, color-mix(in srgb, var(--color-brand) 3%, transparent) 55%, var(--surface-2-5) 100%);
  border: 1px solid color-mix(in srgb, var(--color-brand) 28%, transparent); box-shadow: var(--shadow-card);
}
.home-hero-title { font-size: 1.6rem; font-weight: 800; color: var(--color-contrast); line-height: 1.2; margin: 0; }
.home-empty { background: var(--surface-2-5); border-radius: var(--radius-xl); border: 1px dashed var(--surface-5); }
.popular-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.85rem; }
.glass-matte-range { width: 100%; accent-color: var(--color-brand); margin: .55rem 0 .25rem; }
.pop-shelf { container-type: inline-size; overflow-x: auto; padding: .35rem .15rem .65rem; scroll-snap-type: x proximity; }
.pop-track { display: flex; gap: .85rem; width: max-content; --columns: 2; }
.pop-track .pop-copy { display: none; }
html[data-motion="full"][data-paused="false"] .pop-shelf:not(:focus-visible):not(:has(:focus-visible)) { overflow-x: clip; }
html[data-motion="full"][data-paused="false"] .pop-shelf:not(:focus-visible):not(:has(:focus-visible)) .pop-track {
  padding-right: .85rem;
  animation: pop-loop 65s linear infinite;
}
html[data-motion="full"][data-paused="false"] .pop-shelf-right:not(:focus-visible):not(:has(:focus-visible)) .pop-track {
  animation-direction: reverse;
}
html[data-motion="full"][data-paused="false"] .pop-shelf:not(:focus-visible):not(:has(:focus-visible)) .pop-copy { display: flex; }
.pop-shelf:hover .pop-track { animation-play-state: paused !important; }
@keyframes pop-loop { to { transform: translateX(-50%); } }
@container (min-width: 34rem) { .pop-track { --columns: 3; } }
@container (min-width: 48rem) { .pop-track { --columns: 4; } }
@container (min-width: 65rem) { .pop-track { --columns: 5; } }
@container (min-width: 78rem) { .pop-track { --columns: 6; } }
.pop-track .pop-card { scroll-snap-align: start; }
.pop-shelf .pop-card { flex: 0 0 auto; width: calc((100cqw + .85rem) / var(--columns) - .85rem); min-width: 0; }
.pop-card {
  display: flex; flex-direction: column; align-items: center; gap: 0.3rem; text-align: center;
  padding: 1.05rem 0.85rem; background: var(--surface-2-5); border: 1px solid rgba(255, 255, 255, 0.05);
  border-radius: var(--radius-xl); cursor: pointer; box-shadow: var(--shadow-card);
  transition: background-color 0.16s ease, border-color 0.16s ease, transform 0.16s var(--ease-out-expo);
}
.pop-card:hover { background: var(--surface-3); border-color: color-mix(in srgb, var(--color-brand) 32%, transparent); transform: translateY(-3px); }
.pop-card:active { transform: scale(0.97); }
.pop-icon { width: 4.5rem; height: 4.5rem; border-radius: var(--radius-lg); object-fit: cover; margin-bottom: 0.25rem; }
.pop-title { width: 100%; font-size: 0.9375rem; }
.pop-dl {
  margin-top: 0.2rem; display: inline-flex; align-items: center; gap: 0.3rem;
  font-size: 0.75rem; font-weight: 600; color: var(--color-secondary);
  background: rgba(255, 255, 255, 0.05); padding: 0.15rem 0.55rem; border-radius: 999px;
}
.ph { background: var(--surface-4); color: var(--color-secondary); display: grid; place-items: center; }

/* browse */
.target-banner { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.75rem; background: var(--surface-3); border-radius: var(--radius-lg); margin-bottom: 0.75rem; font-size: 0.9375rem; }
.target-banner.warn { color: var(--color-orange); background: var(--color-orange-bg); }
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
.pg:active:not(:disabled) { transform: scale(0.92); }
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
.tag-iris { color: var(--color-blue); }
.tag-optifine { color: var(--color-orange); }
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
.srv-add-btn:active { transform: scale(0.93); }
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
.vtype.beta { background: var(--color-orange-bg); color: var(--color-orange); }
.vtype.alpha { background: var(--color-red-bg); color: var(--color-red); }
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
