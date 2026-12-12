<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue';
import {
  Play, Compass, Library, Plus, Settings, ChevronLeft, ChevronRight, ChevronDown,
  Search, Download, Heart, Clock, Globe, Monitor, Minus, Square, X, Check,
  FolderOpen, Trash2, RefreshCw, CalendarDays, Code, Bug, BookOpen, MessageCircle,
  Scale, Box, Info, User, Server, Link as LinkIcon, Languages, ExternalLink, ArrowUpCircle, FileText, Upload, FolderInput, AlertCircle, Copy, Image as ImageIcon, Package, Camera, Archive, Palette,
} from 'lucide-vue-next';
import { marked } from 'marked';
import { MESSAGES, CAT_RU, CAT_EN, HEADER_RU, HEADER_EN } from './language.js';
import { ICON_BACKGROUNDS, ICON_GLYPHS, renderIconDataUrl, randomIconPreset } from './iconEditor.js';

/* ------------------------------------------------------------------ */
/* Tauri bridge                                                        */
/* ------------------------------------------------------------------ */
const tauri = window.__TAURI__;
const invoke = tauri
  ? tauri.core.invoke
  : async () => { throw new Error(t('errTauriUnavailable')); };
const listen = tauri ? tauri.event.listen : async () => () => {};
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
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
};

const ACCENT_PRESETS = ['#1bd96a', '#4f9cff', '#c78aff', '#ffa347', '#ff496e', '#22d3ee'];
const settings = ref({
  username: 'Steve', memoryMb: 4096, javaPath: '', lang: 'ru', sharedData: true,
  accountType: 'offline', elyby: null, minimizeOnLaunch: true,
  accentColor: '#1bd96a', compactMode: false, friendsServer: '', friendsToken: '',
  ...load('mcl.settings', {}),
});
function applyAccent(hex) {
  const c = /^#[0-9a-fA-F]{6}$/.test(hex || '') ? hex : '#1bd96a';
  const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
  const root = document.documentElement.style;
  root.setProperty('--color-brand', c);
  root.setProperty('--color-brand-highlight', `rgba(${r}, ${g}, ${b}, 0.25)`);
  root.setProperty('--color-brand-shadow', `rgba(${r}, ${g}, ${b}, 0.7)`);
}
watch(() => settings.value.accentColor, applyAccent, { immediate: true });
const activeUsername = computed(() =>
  settings.value.accountType === 'elyby' && settings.value.elyby?.username
    ? settings.value.elyby.username
    : (settings.value.username || 'Steve'));
const showAccountModal = ref(false);
const elyForm = ref({ login: '', password: '', totp: '', loading: false, error: '' });
const skinBust = ref(0);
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

function t(key, vars = {}) {
  const dict = MESSAGES[lang.value] || MESSAGES.ru;
  let str = dict[key] ?? MESSAGES.ru[key] ?? key;
  for (const [k, v] of Object.entries(vars)) str = str.replaceAll(`{${k}}`, String(v));
  return str;
}

const instances = ref(load('mcl.instances', []));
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
let diskReady = false;
let saveDiskTimer = null;
function persistToDisk(immediate = false) {
  save('mcl.settings', settings.value);
  save('mcl.instances', instances.value);
  save('mcl.selected', selectedId.value);
  if (!diskReady || !tauri) return;
  const payload = JSON.stringify({
    settings: settings.value,
    instances: instances.value,
    selectedId: selectedId.value,
  });
  if (immediate) {
    invoke('save_launcher_data', { json: payload }).catch(() => {});
    return;
  }
  clearTimeout(saveDiskTimer);
  saveDiskTimer = setTimeout(() => {
    invoke('save_launcher_data', { json: payload }).catch(() => {});
  }, 150);
}
async function hydrateFromDisk() {
  if (!tauri) { diskReady = true; return; }
  try {
    const raw = await invoke('load_launcher_data');
    if (raw && raw.trim()) {
      const data = JSON.parse(raw);
      if (data.settings && typeof data.settings === 'object') {
        settings.value = { username: 'Steve', memoryMb: 4096, javaPath: '', lang: 'ru', sharedData: true, accentColor: '#1bd96a', compactMode: false, ...data.settings };
      }
      if (Array.isArray(data.instances)) {
        instances.value = data.instances;
      }
      if (data.selectedId !== undefined) {
        selectedId.value = data.selectedId;
      }
    }
  } catch { /* ignore */ }
  diskReady = true;
  setTimeout(() => checkAppUpdate(false), 1800);
  if (!selectedId.value && instances.value[0]) selectedId.value = instances.value[0].id;
  if (!targetId.value) targetId.value = selectedId.value;
  persistToDisk(true);
}
watch(settings, () => persistToDisk(), { deep: true });
watch(instances, () => persistToDisk(), { deep: true });

/* ------------------------------------------------------------------ */
/* Navigation (history stack)                                          */
/* ------------------------------------------------------------------ */
const route = ref({ name: 'home' });
const hist = ref([{ name: 'home' }]);
const histIdx = ref(0);
const viewportRef = ref(null);

function go(name, params = {}) {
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
const statusText = computed(() => customStatus.value || t('noActiveInstances'));
const busyCount = ref(0);
const isBusy = computed(() => busyCount.value > 0 || runningIds.value.length > 0);
const toasts = ref([]);
const progress = ref({ stage: 'done', done: 0, total: 0 });
const runningIds = ref([]);
const logsByInstance = ref({});
const currentLogText = computed(() => (routeInstance.value ? logsByInstance.value[routeInstance.value.id] || '' : ''));
const crashDismissed = ref({});
const crashHint = computed(() => {
  const inst = routeInstance.value;
  if (!inst || crashDismissed.value[inst.id]) return '';
  const txt = currentLogText.value;
  if (!txt) return '';
  const isRu = lang.value === 'ru';
  if (/OutOfMemoryError|Java heap space/i.test(txt)) {
    return isRu
      ? 'Нехватка оперативной памяти (ОЗУ). Увеличь объём памяти в Настройках сборки.'
      : 'Out of memory (Java heap space). Increase allocated RAM in Instance Options.';
  }
  if (/UnsupportedClassVersionError|class file version|requires Java/i.test(txt)) {
    return isRu
      ? 'Несовместимая версия Java. Оставь путь к Java пустым (автовыбор Mojang) или выбери Java 17 / 21.'
      : 'Incompatible Java version. Leave Java path empty (Mojang auto) or select Java 17 / 21.';
  }
  if (/ModResolutionException|Incompatible mod set|Missing or unsupported mandatory dependencies|requires any version of/i.test(txt)) {
    return isRu
      ? 'Конфликт модов или не хватает обязательной библиотеки. Проверь вкладку «Контент».'
      : 'Mod conflict or missing dependency. Check the Content tab for missing libraries.';
  }
  if (/MixinApplyError|MixinTransformerError/i.test(txt)) {
    return isRu
      ? 'Ошибка Mixin — один из модов несовместим с текущей версией игры или другим модом.'
      : 'Mixin error — one of the mods is incompatible with this Minecraft version or another mod.';
  }
  if (/GLFW error|Pixel format not accelerated|EXCEPTION_ACCESS_VIOLATION/i.test(txt)) {
    return isRu
      ? 'Сбой видеодрайвера / OpenGL. Попробуй обновить драйверы или отключить шейдеры.'
      : 'Graphics driver / OpenGL crash. Try updating GPU drivers or disabling shaders.';
  }
  const exitMatch = txt.match(/Игра завершилась со статусом: exit code: (-?\d+)/);
  if (exitMatch && exitMatch[1] !== '0') {
    return isRu
      ? `Игра завершилась с кодом ошибки ${exitMatch[1]}. Проверь последние строки лога выше.`
      : `Game exited with error code ${exitMatch[1]}. Check the last lines of the log above.`;
  }
  return '';
});
function appendInstanceLog(id, line) {
  if (!id) return;
  const prev = logsByInstance.value[id] || '';
  let next = prev + line + '\n';
  if (next.length > 250000) next = next.slice(-180000);
  logsByInstance.value = { ...logsByInstance.value, [id]: next };
}
function clearCurrentLog() {
  const inst = routeInstance.value;
  if (!inst) return;
  const copy = { ...logsByInstance.value };
  delete copy[inst.id];
  logsByInstance.value = copy;
}
async function copyCurrentLog() {
  if (!currentLogText.value) return;
  try {
    await navigator.clipboard.writeText(currentLogText.value);
    notify(t('copiedLog'), 'success');
  } catch (e) { notify(e, 'error'); }
}
function saveCurrentLog() {
  const inst = routeInstance.value;
  if (!inst || !currentLogText.value) return;
  const blob = new Blob([currentLogText.value], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${inst.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'minecraft'}.log`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function notify(text, type = 'info') {
  const id = Math.random();
  toasts.value.push({ id, text: String(text), type });
  setTimeout(() => { toasts.value = toasts.value.filter(x => x.id !== id); }, type === 'error' ? 9000 : 4500);
}
async function withBusy(fn) {
  busyCount.value++;
  try { return await fn(); } finally { busyCount.value--; }
}

const progressPct = computed(() =>
  progress.value.total > 0 ? Math.round((progress.value.done / progress.value.total) * 100) : 0);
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
function startTask(title, subtitle, iconUrl = '', key = '') {
  const id = newId();
  tasks.value.unshift({
    id, key, title, subtitle, iconUrl,
    done: 0, total: 0, bytesDone: 0, bytesTotal: 0, speedBps: 0,
    _lastTs: 0, _lastBytes: 0, status: 'active', error: '',
  });
  return id;
}
function finishTask(id, ok = true, errMsg = '') {
  const tItem = tasks.value.find(x => x.id === id);
  if (tItem) {
    tItem.status = ok ? 'done' : 'error';
    if (errMsg) tItem.error = String(errMsg);
    if (tItem.total > 0 && ok) tItem.done = tItem.total;
  }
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
const isRunning = (id) => runningIds.value.includes(id);

const recentInstances = computed(() =>
  [...instances.value]
    .sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || (b.created || 0) - (a.created || 0))
    .slice(0, 8));

const libSearch = ref('');
const libLoader = ref('');
const libraryList = computed(() => {
  const q = libSearch.value.trim().toLowerCase();
  return instances.value.filter(i =>
    (!q || i.name.toLowerCase().includes(q)) && (!libLoader.value || i.loader === libLoader.value));
});

/* create-instance modal */
const showCreate = ref(false);
const createStep = ref('menu');
const createSearch = ref('');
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
    const res = await withBusy(() => invoke('install_modpack_bytes', {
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
    notify(t('installedModpack', { name: res.name || title, n: res.files_count }), 'success');
    if (route.value.name === 'instance' && route.value.id === id) refreshContent();
  } catch (err) {
    finishTask(taskId, false, err);
    instances.value = instances.value.filter(i => i.id !== id);
    try { await invoke('delete_instance_dir', { instanceId: id }); } catch { /* ignore */ }
    notify(t('errInstall', { e: err }), 'error');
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
function buildShareCode(inst) {
  const data = { v: 1, n: inst.name, g: inst.version, l: inst.loader, m: Object.keys(inst.installedFiles || {}) };
  return { code: 'MCL1:' + btoa(unescape(encodeURIComponent(JSON.stringify(data)))), count: data.m.length };
}
async function copyShareCode(inst) {
  const { code, count } = buildShareCode(inst);
  try {
    await navigator.clipboard.writeText(code);
    notify(t('shareCopied', { n: count }), 'success');
  } catch (e) {
    notify(String(e), 'error');
  }
}
async function importShareCode(codeArg) {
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
  shareBusy.value = true;
  const id = newId();
  const inst = {
    id, name: data.n.slice(0, 48) || t('myInstanceDefault'), version: data.g, loader: data.l, iconUrl: '',
    created: Date.now(), lastPlayed: null, memoryMb: 0, javaPath: '', installedFiles: {},
  };
  instances.value.push(inst);
  selectedId.value = id;
  targetId.value = id;
  showCreate.value = false;
  shareInput.value = '';
  go('instance', { id, tab: 'content' });
  let failed = 0;
  for (let i = 0; i < data.m.length; i++) {
    notify(t('shareImporting', { i: i + 1, n: data.m.length }), 'info');
    await installProject(data.m[i], 'mod', data.m[i], '', instances.value.find(x => x.id === id));
    if (!instances.value.find(x => x.id === id)?.installedFiles?.[data.m[i]]) failed++;
  }
  shareBusy.value = false;
  notify(t('shareDone', { failed }), failed ? 'error' : 'success');
}

/* ---- друзья: присутствие и обмен сборками через небольшой WebSocket-сервер ---- */
const friendsState = ref({ friends: [], requests: [], inbox: [] });
const friendsStatus = ref('off'); // off | connecting | online | error
const friendInput = ref('');
let fws = null;
let fTimer = null;
let fFirstState = true;
const friendsSend = (o) => { if (fws?.readyState === 1) fws.send(JSON.stringify(o)); };
function sendPresence() {
  const name = runningIds.value.length ? instById(runningIds.value[0])?.name : null;
  friendsSend({ t: 'presence', playing: name || null });
}
function friendsConnect() {
  clearTimeout(fTimer);
  if (fws) { fws.onclose = null; fws.close(); fws = null; }
  const url = (settings.value.friendsServer || '').trim();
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
  ws.onopen = () => {
    fFirstState = true;
    ws.send(JSON.stringify({ t: 'hello', name: activeUsername.value, token: settings.value.friendsToken }));
    friendsStatus.value = 'online';
    sendPresence();
  };
  ws.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'state') {
      const prev = friendsState.value;
      friendsState.value = { friends: m.friends, requests: m.requests, inbox: m.inbox };
      if (!fFirstState) {
        if (m.requests.length > prev.requests.length) notify(t('friendRequestNew'), 'info');
        if (m.inbox.length > prev.inbox.length) notify(t('friendShareNew', { name: m.inbox[m.inbox.length - 1].from }), 'info');
      }
      fFirstState = false;
    } else if (m.t === 'error') {
      notify(m.msg, 'error');
    }
  };
  ws.onclose = () => {
    if (fws !== ws) return;
    friendsStatus.value = 'error';
    fTimer = setTimeout(friendsConnect, 5000);
  };
}
let fDebounce = null;
watch(() => [settings.value.friendsServer, activeUsername.value], () => {
  clearTimeout(fDebounce);
  fDebounce = setTimeout(friendsConnect, 600);
}, { immediate: true });
watch(runningIds, sendPresence, { deep: true });
function addFriend() {
  const n = friendInput.value.trim();
  if (n) friendsSend({ t: 'add', to: n });
  friendInput.value = '';
}
function sendBuildToFriend(f) {
  const inst = activeInstance.value;
  if (!inst) return;
  friendsSend({ t: 'share', to: f.name, code: buildShareCode(inst).code });
  notify(t('friendSent', { name: f.name, inst: inst.name }), 'success');
}
async function importFromInbox(item) {
  friendsSend({ t: 'inbox_clear', id: item.id });
  await importShareCode(item.code);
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
  try { await invoke('delete_instance_dir', { instanceId: inst.id }); } catch (e) { notify(e, 'error'); }
  instances.value = instances.value.filter(i => i.id !== inst.id);
  if (selectedId.value === inst.id) selectedId.value = instances.value[0]?.id || null;
  if (targetId.value === inst.id) targetId.value = selectedId.value;
  confirmDelete.value = null;
  go('library');
}

/* ------------------------------------------------------------------ */
/* Launch / stop                                                       */
/* ------------------------------------------------------------------ */
async function play(inst, serverOverride = '') {
  if (isRunning(inst.id)) return;
  selectedId.value = inst.id;
  logsByInstance.value = { ...logsByInstance.value, [inst.id]: '' };
  crashDismissed.value = { ...crashDismissed.value, [inst.id]: false };
  inst.lastPlayed = Date.now();
  customStatus.value = t('launching', { name: inst.name });
  try {
    await invoke('launch_instance', {
      spec: specOf(inst),
      username: activeUsername.value.trim() || 'Steve',
      instanceId: inst.id,
      memoryMb: Number(inst.memoryMb || settings.value.memoryMb),
      javaPath: inst.javaPath || settings.value.javaPath || '',
      sharedData: settings.value.sharedData !== false,
      launchOpts: {
        jvm_args: inst.jvmArgs || '',
        win_width: Number(inst.winWidth) || null,
        win_height: Number(inst.winHeight) || null,
        server_address: serverOverride || inst.serverAddress || '',
      },
      auth: settings.value.accountType === 'elyby' && settings.value.elyby?.accessToken
        ? { kind: 'elyby', uuid: settings.value.elyby.uuid, access_token: settings.value.elyby.accessToken }
        : { kind: 'offline' },
    });
  } catch (e) {
    appendInstanceLog(inst.id, `ERROR: ${e}`);
    notify(t('errLaunch', { name: inst.name, e }), 'error');
    go('instance', { id: inst.id, tab: 'logs' });
  }
}
async function stop(inst) {
  try { await invoke('stop_instance', { instanceId: inst.id }); } catch (e) { notify(e, 'error'); }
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
  const unitMb = lang.value === 'ru' ? 'МБ' : 'MB';
  const unitKb = lang.value === 'ru' ? 'КБ' : 'KB';
  return b > 1048576 ? `${(b / 1048576).toFixed(1)} ${unitMb}` : `${Math.max(1, Math.round(b / 1024))} ${unitKb}`;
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

const safeSvg = (s) => (typeof s === 'string' && s.trim().startsWith('<svg') && !/<script|on\w+=|javascript:/i.test(s)) ? s : '';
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
const mcCache = {};
const releaseVersions = computed(() => {
  const list = mcList.value.filter(v => showSnapshots.value || v.kind === 'release').map(v => v.id);
  if (list.length) return list;
  const fb = gameVersions.value.filter(v => showSnapshots.value || v.version_type === 'release').map(v => v.version);
  return fb.length ? fb : ['1.21.4', '1.21.1', '1.20.1'];
});
async function loadMcVersions(loader) {
  try {
    if (!mcCache[loader]) mcCache[loader] = await invoke('get_mc_versions', { loader });
    mcList.value = mcCache[loader];
  } catch (e) {
    notify(t('errLoadVersions', { e }), 'error');
  }
  return releaseVersions.value;
}
async function onLoaderChange(target) {
  await loadMcVersions(target.loader);
  if (!releaseVersions.value.includes(target.version)) target.version = releaseVersions.value[0];
}
watch(showSnapshots, () => {
  const target = showCreate.value ? newInst.value : routeInstance.value;
  if (target && !releaseVersions.value.includes(target.version)) target.version = releaseVersions.value[0];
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
const sortBy = ref('relevance');
const limit = ref(20);
const page = ref(0);
const totalHits = ref(0);
const hits = ref([]);
const loadingHits = ref(false);
const serverMeta = ref({});
async function loadServerMeta(list) {
  const ids = [...new Set((list || []).map(h => h.project_id).filter(Boolean))];
  if (!ids.length) return;
  try {
    const next = { ...serverMeta.value };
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
    serverMeta.value = next;
  } catch { /* ignore network errors */ }
}
async function resolveServerAddress(h) {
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
async function addBrowseServer(h) {
  const inst = targetInstance.value;
  if (!inst) { notify(t('errCreateFirst'), 'error'); return; }
  const addr = await resolveServerAddress(h);
  if (!addr) { notify(t('serverNoAddress'), 'error'); return; }
  const exists = (inst.servers || []).some(s => (s.address || '').toLowerCase() === addr.toLowerCase());
  if (!exists) {
    inst.servers = [...(inst.servers || []), { id: newId(), name: h.title, address: addr }];
    persistToDisk();
  }
  notify(t('addedServerToInst', { name: h.title }), 'success');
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
    if (isSrv && !query.value.trim() && lang.value === 'ru' && sortBy.value === 'relevance') {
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
        const merged = [...byId.values()];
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
    hits.value = res.hits;
    totalHits.value = res.total_hits;
    if (isSrv) loadServerMeta(res.hits);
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
function refilter() { page.value = 0; searchMods(); }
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
async function scanInstalled(inst = targetInstance.value, showToast = false) {
  if (!inst || scanning.value || !tauri) return;
  if (!showToast && scannedInstances.has(inst.id)) return;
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

/* install */
const installing = ref([]);
const installedSet = computed(() => new Set(Object.keys(targetInstance.value?.installedFiles || {})));
const folderFor = (type, inst) => {
  const item = PROJECT_TYPES.value.find(p => p.id === type);
  return item?.folder ? `instances/${inst.id}/${item.folder}` : null;
};
async function installProject(slug, type = projectType.value, title = slug, iconUrl = '', instOverride = null) {
  const inst = instOverride || targetInstance.value;
  if (!inst) { notify(t('errCreateFirst'), 'error'); return; }
  if (installing.value.includes(slug) || installedSet.value.has(slug)) return;
  const folder = folderFor(type, inst);
  if (!folder) { notify(t('errCantInstallDirect'), 'error'); return; }
  installing.value.push(slug);
  const taskId = startTask(title, t('downloadingContent'), iconUrl || '', slug);
  customStatus.value = t('downloadingMod', { title });
  try {
    const res = await withBusy(() => invoke('install_mod', {
      slug, spec: specOf(inst), folder, useLoader: type === 'mod', taskKey: slug,
    }));
    inst.installedFiles = { ...(inst.installedFiles || {}), [slug]: res.file };
    finishTask(taskId, true);
    notify(res.message, 'success');
    if (route.value.name === 'instance') refreshContent();
  } catch (e) {
    finishTask(taskId, false, e);
    notify(t('errInstall', { e }), 'error');
  } finally {
    installing.value = installing.value.filter(s => s !== slug);
    const mp = { ...modProgress.value };
    delete mp[slug];
    modProgress.value = mp;
    customStatus.value = '';
  }
}

async function installModpack(slug, title = slug, versionId = null, iconUrl = '') {
  const key = versionId || slug;
  if (installing.value.includes(key)) return;
  const id = newId();
  installing.value.push(key);
  const taskId = startTask(title, t('downloadingContent'), iconUrl || '');
  customStatus.value = t('installingModpack', { title });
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
  selectedId.value = id;
  targetId.value = id;
  go('instance', { id, tab: 'content' });
  try {
    const res = await withBusy(() => invoke('install_modpack', {
      slug, instanceId: id, versionId: versionId || null,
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
    notify(t('installedModpack', { name: res.name || title, n: res.files_count }), 'success');
    if (route.value.name === 'instance' && route.value.id === id) refreshContent();
  } catch (e) {
    finishTask(taskId, false, e);
    instances.value = instances.value.filter(i => i.id !== id);
    try { await invoke('delete_instance_dir', { instanceId: id }); } catch { /* ignore */ }
    notify(t('errInstall', { e }), 'error');
    if (route.value.name === 'instance' && route.value.id === id) go('home');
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
  confirmUninstall.value = { slug, type, title, instName: inst.name, file: inst.installedFiles?.[slug] || '' };
}
async function doUninstall() {
  const c = confirmUninstall.value;
  const inst = targetInstance.value;
  confirmUninstall.value = null;
  if (!c || !inst) return;
  const folder = folderFor(c.type, inst);
  if (!folder || !c.file) { notify(t('errCantFindFile'), 'error'); return; }
  try {
    try {
      await invoke('remove_content', { folder, fileName: c.file });
    } catch {
      await invoke('remove_content', { folder, fileName: c.file + '.disabled' });
    }
  } catch (e) {
    if (!/os error 2|не удается найти|No such file|cannot find/i.test(String(e))) notify(t('errDelete', { e }), 'error');
  }
  inst.installedFiles = Object.fromEntries(Object.entries(inst.installedFiles || {}).filter(([k]) => k !== c.slug));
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
async function loadProject(slug) {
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
      })).then(items => { projectDeps.value = items.filter(Boolean); });
    }
  } catch (e) {
    notify(t('errLoadProject', { e }), 'error');
  } finally {
    projectLoading.value = false;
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
const ALLOWED_TAGS = new Set(['P', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'STRONG', 'EM', 'B', 'I', 'U', 'S', 'DEL', 'CODE', 'PRE', 'BLOCKQUOTE', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'CENTER', 'DIV', 'SPAN', 'DETAILS', 'SUMMARY', 'KBD', 'SUP', 'SUB', 'INPUT']);
const ALLOWED_ATTRS = new Set(['href', 'src', 'alt', 'title', 'width', 'height', 'align', 'colspan', 'rowspan', 'type', 'checked', 'disabled']);
function renderMarkdown(md) {
  const html = marked.parse(md || '', { gfm: true });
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
const changelogModal = ref(null);

const tabUpdates = computed(() => updatesList.value.filter(u => u.folder === contentKind.value));
const tabIncompatible = computed(() => incompatibleList.value.filter(x => x.folder === contentKind.value));

const updateForFile = (fileName) =>
  tabUpdates.value.find(u => u.old_file === fileName);

const incompatForFile = (fileName) =>
  tabIncompatible.value.find(x => x.file_name === fileName);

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
  const files = Array.from(e.dataTransfer?.files || []);
  if (!files.length) return;
  let added = 0;
  for (const file of files) {
    const low = file.name.toLowerCase();
    try {
      if (low.endsWith('.mrpack')) {
        const buf = await file.arrayBuffer();
        const res = await withBusy(() => invoke('install_modpack_bytes', {
          bytes: Array.from(new Uint8Array(buf)),
          instanceId: inst.id,
        }));
        if (res.version) inst.version = res.version;
        if (res.loader) inst.loader = res.loader;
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
async function checkUpdates(inst = routeInstance.value, showToast = false) {
  if (!inst || checkingUpdates.value || !tauri) return;
  const cacheKey = `${inst.id}:${specOf(inst)}`;
  const cached = updatesCache.get(cacheKey);
  if (!showToast && cached && Date.now() - cached.ts < 5 * 60 * 1000) {
    updatesList.value = cached.list;
    incompatibleList.value = cached.incompat;
    return;
  }
  checkingUpdates.value = true;
  try {
    const res = await invoke('check_content_updates', { instanceId: inst.id, spec: specOf(inst) });
    const list = Array.isArray(res) ? res : (res.updates || []);
    const incompat = Array.isArray(res) ? [] : (res.incompatible || []);
    updatesList.value = list;
    incompatibleList.value = incompat;
    updatesCache.set(cacheKey, { ts: Date.now(), list, incompat });
    if (showToast && !list.length && !incompat.length) notify(t('noUpdatesFound'), 'info');
  } catch (e) {
    if (showToast) notify(e, 'error');
  } finally {
    checkingUpdates.value = false;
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
  await refreshContent();
  notify(t('disabledIncompatible', { n: count }), 'success');
}

async function applyUpdate(u, inst = routeInstance.value, silent = false) {
  if (!inst || updatingFiles.value.includes(u.old_file)) return false;
  updatingFiles.value.push(u.old_file);
  const taskId = startTask(u.title, u.new_version_number || t('downloadingContent'), u.icon_url || '', u.old_file);
  customStatus.value = t('downloadingMod', { title: u.title });
  try {
    const newFile = await withBusy(() => invoke('apply_content_update', { instanceId: inst.id, update: u }));
    const cleanNew = newFile.replace(/\.disabled$/, '');
    inst.installedFiles = { ...(inst.installedFiles || {}), [u.slug]: cleanNew };
    updatesList.value = updatesList.value.filter(x => !(x.folder === u.folder && x.old_file === u.old_file));
    finishTask(taskId, true);
    if (!silent) {
      notify(t('updatedItem', { title: u.title, ver: u.new_version_number }), 'success');
      await refreshContent();
    }
    return true;
  } catch (e) {
    finishTask(taskId, false, e);
    if (!silent) notify(t('errInstall', { e }), 'error');
    return false;
  } finally {
    updatingFiles.value = updatingFiles.value.filter(f => f !== u.old_file);
    const mp = { ...modProgress.value };
    delete mp[u.old_file];
    modProgress.value = mp;
    customStatus.value = '';
  }
}

async function updateAll(inst = routeInstance.value) {
  if (!inst || !updatesList.value.length) return;
  const todo = [...updatesList.value];
  let count = 0;
  for (const u of todo) {
    if (await applyUpdate(u, inst, true)) count++;
  }
  await refreshContent();
  notify(t('updatedAllDone', { n: count }), 'success');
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
async function refreshContent() {
  const inst = routeInstance.value;
  if (!inst) return;
  contentLoading.value = true;
  try {
    contentList.value = await invoke('list_content', { folder: `instances/${inst.id}/${contentKind.value}` });
    scanInstalled(inst);
  } catch (e) {
    contentList.value = [];
    notify(e, 'error');
  } finally {
    contentLoading.value = false;
  }
}
async function toggleContent(c) {
  const inst = routeInstance.value;
  try {
    await invoke('toggle_content', { folder: `instances/${inst.id}/${contentKind.value}`, fileName: c.file_name });
    await refreshContent();
  } catch (e) { notify(e, 'error'); }
}
async function removeContent(c) {
  const inst = routeInstance.value;
  try {
    await invoke('remove_content', { folder: `instances/${inst.id}/${contentKind.value}`, fileName: c.file_name });
    const base = c.file_name.replace(/\.disabled$/, '');
    inst.installedFiles = Object.fromEntries(Object.entries(inst.installedFiles || {}).filter(([, f]) => f !== base));
    await refreshContent();
  } catch (e) { notify(e, 'error'); }
}
function setContentKind(k) { contentKind.value = k; refreshContent(); }
function setInstTab(tabName) {
  instTab.value = tabName;
  if (tabName === 'content') { refreshContent(); scanInstalled(routeInstance.value); checkUpdates(routeInstance.value); checkMissingDeps(routeInstance.value); }
  if (tabName === 'worlds' && routeInstance.value) loadWorldsAndShots(routeInstance.value);
  if (tabName === 'options' && routeInstance.value) loadMcVersions(routeInstance.value.loader);
}

/* Missing dependencies check */
const missingDeps = ref([]);
const checkingDeps = ref(false);
const installingDeps = ref(false);
async function checkMissingDeps(inst = routeInstance.value) {
  if (!inst || !tauri || inst.loader === 'vanilla' || checkingDeps.value) return;
  checkingDeps.value = true;
  try {
    missingDeps.value = await invoke('check_missing_deps', { instanceId: inst.id });
  } catch {
    missingDeps.value = [];
  } finally {
    checkingDeps.value = false;
  }
}
async function installAllMissingDeps(inst = routeInstance.value) {
  if (!inst || !missingDeps.value.length || installingDeps.value) return;
  installingDeps.value = true;
  try {
    for (const d of [...missingDeps.value]) {
      await installProject(d.slug, 'mod', d.title, d.icon_url || '', inst);
    }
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
async function loadWorldsAndShots(inst = routeInstance.value) {
  if (!inst || !tauri) return;
  const sharedData = settings.value.sharedData !== false;
  worldsLoading.value = true;
  screenshotsLoading.value = true;
  try {
    worldsList.value = await invoke('list_worlds', { instanceId: inst.id, sharedData });
  } catch { worldsList.value = []; } finally { worldsLoading.value = false; }
  try {
    screenshotsList.value = await invoke('list_screenshots', { instanceId: inst.id, sharedData });
  } catch { screenshotsList.value = []; } finally { screenshotsLoading.value = false; }
}
async function doBackupWorld(inst, folder) {
  if (!inst || backingUpWorld.value) return;
  backingUpWorld.value = folder;
  try {
    const file = await invoke('backup_world', {
      instanceId: inst.id,
      worldFolder: folder,
      sharedData: settings.value.sharedData !== false,
    });
    notify(t('backupCreated', { file }), 'success');
  } catch (e) {
    notify(String(e), 'error');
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
    const info = await invoke('check_app_update');
    appUpdate.value = info || null;
    if (manual && !info) notify(t('appUpdateLatest'), 'info');
  } catch (e) {
    if (manual) notify(t('appUpdateErr', { e }), 'error');
  } finally {
    checkingAppUpdate.value = false;
  }
}
async function installAppUpdate() {
  if (!tauri || installingAppUpdate.value) return;
  installingAppUpdate.value = true;
  try {
    await invoke('install_app_update');
  } catch (e) {
    notify(String(e), 'error');
    installingAppUpdate.value = false;
  }
}

/* Clear cache */
const clearingCache = ref(false);
async function doClearCache() {
  if (!tauri || clearingCache.value) return;
  clearingCache.value = true;
  try {
    const freed = await invoke('clear_cache');
    notify(t('cacheCleared', { size: fmtSize(freed) }), 'success');
  } catch (e) {
    notify(String(e), 'error');
  } finally {
    clearingCache.value = false;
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
async function testJava(path) {
  javaInfo.value = t('checking');
  try { javaInfo.value = (await invoke('check_java', { path: path || '' })) || 'OK'; }
  catch (e) { javaInfo.value = String(e); }
}
const RAM_TICKS = Array.from({ length: 16 }, (_, i) => (i + 1) * 1024);
const ramPct = (mb) => Math.max(0, Math.min(100, ((Math.min(16384, Math.max(1024, Number(mb) || 4096)) - 1024) / (16384 - 1024)) * 100));
const memLabel = (mb) => `${(mb / 1024).toFixed(1).replace('.0', '')} ${lang.value === 'ru' ? 'ГБ' : 'GB'}`;

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */
const popular = ref([]);
const newMods = ref([]);
const popularModpacks = ref([]);
const popularShaders = ref([]);
async function loadPopular() {
  try {
    const [modsRes, newRes, packsRes, shadersRes] = await Promise.all([
      invoke('search_mods', { query: '', facets: JSON.stringify([['project_type:mod']]), index: 'downloads', limit: 12, offset: 0 }),
      invoke('search_mods', { query: '', facets: JSON.stringify([['project_type:mod']]), index: 'newest', limit: 12, offset: 0 }),
      invoke('search_mods', { query: '', facets: JSON.stringify([['project_type:modpack']]), index: 'downloads', limit: 12, offset: 0 }),
      invoke('search_mods', { query: '', facets: JSON.stringify([['project_type:shader']]), index: 'downloads', limit: 12, offset: 0 }),
    ]);
    popular.value = modsRes.hits;
    newMods.value = newRes.hits;
    popularModpacks.value = packsRes.hits;
    popularShaders.value = shadersRes.hits;
  } catch { /* offline: ignore */ }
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
async function toggleMax() { await appWin?.toggleMaximize(); }

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */
onMounted(() => {
  window.addEventListener('planetcraft-error', (e) => {
    if (e?.detail) notify(String(e.detail), 'error');
  });
  window.addEventListener('blur', () => { dragDepth = 0; isDraggingFiles.value = false; });
  window.addEventListener('resize', () => { if (route.value.name === 'browse') updateBrowsePill(false); });
  if (route.value.name === 'browse') nextTick(() => updateBrowsePill(false));
  hydrateFromDisk();
  window.addEventListener('beforeunload', () => persistToDisk(true));
  tagsPromise = loadTags();
  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) { e.preventDefault(); back(); }
    else if (e.button === 4) { e.preventDefault(); forward(); }
  });
  window.addEventListener('mousedown', (e) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
  });
  loadMcVersions('vanilla');
  loadPopular();
  listen('mc-log', (e) => {
    const p = e.payload;
    if (p && typeof p === 'object' && p.id) appendInstanceLog(p.id, p.line || '');
    else if (typeof p === 'string') appendInstanceLog(selectedId.value, p);
  });
  listen('mc-status', (e) => { customStatus.value = e.payload || ''; });
  listen('mc-progress', (e) => {
    progress.value = e.payload;
    const active = activeTasks.value.find(x => !x.key) || activeTasks.value[0];
    if (active) {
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
  listen('mc-state', (e) => {
    const { id, running } = e.payload;
    if (running) {
      if (!runningIds.value.includes(id)) runningIds.value.push(id);
      if (settings.value.minimizeOnLaunch && appWin) {
        appWin.minimize().catch(() => {});
      }
    } else {
      runningIds.value = runningIds.value.filter(x => x !== id);
      if (runningIds.value.length === 0 && settings.value.minimizeOnLaunch && appWin) {
        appWin.unminimize().then(() => appWin.setFocus()).catch(() => {});
      }
    }
  });
  if (!selectedId.value && instances.value[0]) selectedId.value = instances.value[0].id;
  if (!targetId.value) targetId.value = selectedId.value;
  setTimeout(() => {
    const sp = document.getElementById('splash');
    if (sp) {
      sp.classList.add('hide');
      setTimeout(() => sp.remove(), 320);
    }
  }, 350);
});
watch(currentLogText, async () => {
  if (instTab.value !== 'logs') return;
  await nextTick();
  const el = document.querySelector('.logs-box');
  if (el) el.scrollTop = el.scrollHeight;
});
</script>

<template>
  <div class="shell" :class="{ compact: settings.compactMode }">
    <!-- ============ Title bar ============ -->
    <header class="titlebar" data-tauri-drag-region>
      <div class="tb-left" data-tauri-drag-region>
        <div class="tb-logo" data-tauri-drag-region>
          <img src="/logo.png" alt="" class="tb-logo-img" data-tauri-drag-region />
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
        <button v-if="appUpdate" class="tb-update-btn" :disabled="installingAppUpdate"
                :title="`v${appUpdate.version}${appUpdate.body ? ' — ' + appUpdate.body : ''}`" @click="installAppUpdate">
          <RefreshCw :size="15" :class="{ spin: installingAppUpdate }" />
          <span>{{ installingAppUpdate ? t('appUpdateInstalling') : t('appUpdateInstall', { ver: appUpdate.version }) }}</span>
        </button>
        <!-- Split Tasks pill (when tasks exist or busy) -->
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

        <!-- Separate Running Instance pill -->
        <button class="status-pill" :class="{ running: runningIds.length > 0 }" :title="statusText"
                @click="runningIds.length ? go('instance', { id: runningIds[0], tab: 'logs' }) : go('library')">
          <span class="dot" :class="{ on: runningIds.length > 0 }"></span>
          <span class="truncate">{{ runningIds.length ? statusText : t('noActiveInstances') }}</span>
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
                      <div class="secondary xs">{{ tk.subtitle }}</div>
                    </div>
                  </div>
                  <div class="bar" style="margin:0.5rem 0 0.25rem"><div class="bar-fill" :style="{ width: (tk.bytesTotal > 0 ? Math.min(100, Math.round((tk.bytesDone / tk.bytesTotal) * 100)) : tk.total > 0 ? Math.round((tk.done / tk.total) * 100) : 15) + '%' }"></div></div>
                  <div class="row space-between secondary xs" v-if="tk.bytesTotal > 0">
                    <span>{{ fmtBytes(tk.bytesDone) }} / {{ fmtBytes(tk.bytesTotal) }}</span>
                    <span>{{ Math.min(100, Math.round((tk.bytesDone / tk.bytesTotal) * 100)) }}%</span>
                  </div>
                  <div class="row space-between secondary xs" v-else-if="tk.total > 0">
                    <span>{{ tk.done }} / {{ tk.total }}</span>
                    <span>{{ Math.round((tk.done / tk.total) * 100) }}%</span>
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
        <div class="win-controls">
          <button class="win-btn" @click="appWin?.minimize()"><Minus :size="16" /></button>
          <button class="win-btn" @click="toggleMax"><Square :size="13" /></button>
          <button class="win-btn close" @click="persistToDisk(true); appWin?.close()"><X :size="17" /></button>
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
          v-for="inst in instances.slice(0, 6)" :key="inst.id" class="nav-inst"
          :class="{ selected: route.name === 'instance' && route.id === inst.id, running: isRunning(inst.id) }"
          :style="{ background: inst.iconUrl ? 'transparent' : colorFor(inst.id) }" :title="inst.name"
          @click="selectedId = inst.id; go('instance', { id: inst.id, tab: 'content' })"
        ><img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit" /><template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template></button>
      </div>
      <button class="nav-btn" :title="t('navCreate')" @click="openCreate"><Plus :size="22" /></button>
      <div class="nav-spacer"></div>
      <button class="nav-btn" :class="{ active: navActive === 'settings' }" :title="t('navSettings')" @click="go('settings')"><Settings :size="22" /></button>
      <button class="nav-avatar" :title="activeUsername" @click="showAccountModal = true">
        <div v-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
        <img v-else :src="`https://mc-heads.net/avatar/${encodeURIComponent(activeUsername)}/64`" alt="" @error="$event.target.style.display = 'none'" />
        <span v-if="!elySkinUrl">{{ activeUsername.charAt(0).toUpperCase() }}</span>
      </button>
    </nav>

    <!-- ============ Content ============ -->
    <div class="contents">
      <main ref="viewportRef" class="viewport">
        <Transition name="page" mode="out-in">
          <!-- ---------- HOME ---------- -->
          <section v-if="route.name === 'home'" key="home" class="page">
            <div class="home-hero">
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
            <div v-if="!instances.length" class="empty home-empty">
              <Box :size="40" class="secondary" />
              <p>{{ t('noInstancesYet') }}</p>
              <button class="btn brand" @click="openCreate"><Plus :size="16" /> {{ t('createInstanceBtn') }}</button>
            </div>
            <div v-else class="inst-grid">
              <div v-for="inst in recentInstances" :key="inst.id" class="inst-card" @click="go('instance', { id: inst.id, tab: 'content' })">
                <div class="inst-icon" :style="{ background: inst.iconUrl ? 'var(--surface-3)' : colorFor(inst.id), overflow: 'hidden' }"><img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" /><template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template></div>
                <div class="grow">
                  <div class="contrast xbold truncate">{{ inst.name }}</div>
                  <div class="secondary small truncate">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                  <div class="secondary xs truncate">{{ inst.lastPlayed ? t('playedRel', { rel: fmtRel(inst.lastPlayed) }) : t('neverPlayed') }}</div>
                </div>
                <button v-if="!isRunning(inst.id)" class="play-fab" :title="t('play')" @click.stop="play(inst)"><Play :size="18" /></button>
                <button v-else class="play-fab stop" :title="t('stop')" @click.stop="stop(inst)"><Square :size="14" fill="currentColor" /></button>
              </div>
            </div>

            <div v-for="(sec, sIdx) in [
              { title: t('popularMods'), items: popular, type: 'mod', sort: 'downloads', dir: 'left' },
              { title: t('newMods'), items: newMods, type: 'mod', sort: 'newest', dir: 'right' },
              { title: t('popularModpacks'), items: popularModpacks, type: 'modpack', sort: 'downloads', dir: 'left' },
              { title: t('popularShaders'), items: popularShaders, type: 'shader', sort: 'downloads', dir: 'right' },
            ]" :key="sec.title">
              <div class="section-head" style="margin-top:2rem">
                <h2>{{ sec.title }}</h2>
                <button class="btn quiet sm" @click="openBrowse(null, sec.type, sec.sort)">{{ t('seeAll') }} <ChevronRight :size="14" /></button>
              </div>
              <div v-if="!sec.items.length" class="popular-grid-4">
                <div v-for="n in 4" :key="n" class="pop-card skeleton" style="height:11.5rem"></div>
              </div>
              <div v-else class="pop-marquee">
                <div class="pop-marquee-track" :class="'dir-' + sec.dir">
                  <div v-for="(h, i) in [...sec.items, ...sec.items]" :key="`${sIdx}-${h.slug}-${i}`" class="pop-card" @click="openProject(h.slug)">
                    <img v-if="h.icon_url" :src="h.icon_url" alt="" loading="lazy" class="pop-icon" />
                    <div v-else class="pop-icon ph"><Box :size="26" /></div>
                    <div class="contrast xbold truncate pop-title">{{ h.title }}</div>
                    <div class="secondary xs truncate" style="width:100%">{{ t('byAuthor', { author: h.author }) }}</div>
                    <div class="pop-dl"><Download :size="11" /> {{ fmtCount(h.downloads) }}</div>
                  </div>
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
            <div v-else class="inst-grid">
              <div v-for="inst in libraryList" :key="inst.id" class="inst-card" @click="selectedId = inst.id; go('instance', { id: inst.id, tab: 'content' })">
                <div class="inst-icon" :style="{ background: inst.iconUrl ? 'var(--surface-3)' : colorFor(inst.id), overflow: 'hidden' }"><img v-if="inst.iconUrl" :src="inst.iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" /><template v-else>{{ inst.name.charAt(0).toUpperCase() }}</template></div>
                <div class="grow">
                  <div class="contrast xbold truncate">{{ inst.name }}</div>
                  <div class="secondary small truncate">{{ loaderName(inst.loader) }} {{ inst.version }}</div>
                  <div class="secondary xs truncate">{{ inst.lastPlayed ? t('playedRel', { rel: fmtRel(inst.lastPlayed) }) : t('neverPlayed') }}</div>
                </div>
                <button v-if="!isRunning(inst.id)" class="play-fab" :title="t('play')" @click.stop="play(inst)"><Play :size="18" /></button>
                <button v-else class="play-fab stop" :title="t('stop')" @click.stop="stop(inst)"><Square :size="14" fill="currentColor" /></button>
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
                  <span class="loader-dot" :style="{ background: `var(--color-platform-${routeInstance.loader}, var(--color-secondary))` }"></span>
                  {{ loaderName(routeInstance.loader) }} {{ routeInstance.version }}
                  <span>·</span>
                  <span>{{ routeInstance.lastPlayed ? t('playedRel', { rel: fmtRel(routeInstance.lastPlayed) }) : t('neverPlayed') }}</span>
                </div>
              </div>
              <button v-if="routeInstance.installing" class="btn brand lg" disabled><RefreshCw :size="18" class="spin" /> {{ t('installingBtn') }}</button>
              <button v-else-if="!isRunning(routeInstance.id)" class="btn brand lg" @click="play(routeInstance)"><Play :size="18" /> {{ t('play') }}</button>
              <button v-else class="btn red lg" @click="stop(routeInstance)"><Square :size="14" fill="currentColor" /> {{ t('stop') }}</button>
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
                  <button class="btn brand" @click="addContent"><Plus :size="16" /> {{ t('addContent') }}</button>
                </div>
                <div v-if="tabUpdates.length" class="target-banner update-banner">
                  <ArrowUpCircle :size="16" class="brand-text" />
                  <span class="grow contrast bold">{{ t('updatesFoundBanner', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}`, n: tabUpdates.length }) }}</span>
                  <button class="btn brand sm" :disabled="updatingFiles.length > 0" @click="updateAll(routeInstance)">
                    <RefreshCw v-if="updatingFiles.length > 0" :size="14" class="spin" />
                    <ArrowUpCircle v-else :size="14" />
                    {{ t('updateAll') }}
                  </button>
                </div>
                <div v-if="tabIncompatible.length" class="target-banner incompat-banner">
                  <Info :size="16" class="incompat-icon" />
                  <span class="grow contrast bold">{{ t('incompatibleBanner', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}`, n: tabIncompatible.length }) }}</span>
                  <button v-if="tabIncompatible.some(x => x.enabled)" class="btn sm incompat-btn" @click="disableAllIncompatible(routeInstance)">
                    {{ t('disableIncompatible') }}
                  </button>
                </div>
                <div v-if="contentKind === 'mods' && missingDeps.length" class="target-banner dep-warn-banner">
                  <AlertCircle :size="16" class="dep-warn-icon" />
                  <div class="grow" style="min-width:0">
                    <div class="contrast bold">{{ t('missingDepsBanner', { n: missingDeps.length }) }}</div>
                    <div class="secondary xs truncate">{{ missingDeps.map(d => d.title).join(', ') }}</div>
                  </div>
                  <button class="btn brand sm" :disabled="installingDeps" @click="installAllMissingDeps(routeInstance)">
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
                    <div class="content-ico"><Box :size="20" /></div>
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
                    <button class="toggle" :class="{ on: c.enabled }" :title="c.enabled ? t('disable') : t('enable')" @click="toggleContent(c)"></button>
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
                      <button class="btn sm" :disabled="!!backingUpWorld" @click="doBackupWorld(routeInstance, w.folder)">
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
                    <select v-model="routeInstance.version" class="input" @change="versionDirty = true">
                      <option v-if="!releaseVersions.includes(routeInstance.version)" :value="routeInstance.version">{{ routeInstance.version }}</option>
                      <option v-for="v in releaseVersions" :key="v" :value="v">{{ v }}</option>
                    </select>
                    <select v-model="routeInstance.loader" class="input" @change="onLoaderChange(routeInstance); versionDirty = true">
                      <option value="vanilla">Vanilla</option>
                      <option value="fabric">Fabric</option>
                      <option value="forge">Forge</option>
                      <option value="neoforge">NeoForge</option>
                      <option value="forgeoptifine">ForgeOptiFine</option>
                      <option value="optifine">OptiFine</option>
                      <option value="quilt">Quilt</option>
                    </select>
                  </div>
                  <label class="row gap-2 small secondary" style="margin-top:0.75rem; cursor:pointer" @click="showSnapshots = !showSnapshots">
                    <span class="checkbox" :class="{ checked: showSnapshots }"><Check :size="14" /></span> {{ t('showSnapshots') }}
                  </label>
                  <div v-if="versionDirty" class="target-banner update-banner" style="margin-top:0.75rem; margin-bottom:0">
                    <ArrowUpCircle :size="16" class="brand-text" />
                    <span class="grow small">{{ t('versionChangedHint', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}` }) }}</span>
                    <button class="btn brand sm" @click="runUpdateForNewVersion(routeInstance)">{{ t('updateForNewVer', { spec: `${loaderName(routeInstance.loader)} ${routeInstance.version}` }) }}</button>
                  </div>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('memoryLabel') }}</div>
                  <div class="row gap-3" style="align-items:flex-start">
                    <div class="ram-slider-wrap grow">
                      <div class="ram-track-box">
                        <div class="ram-track">
                          <div class="ram-fill" :style="{ width: ramPct(routeInstance.memoryMb || settings.memoryMb) + '%' }"></div>
                          <div class="ram-thumb" :style="{ left: ramPct(routeInstance.memoryMb || settings.memoryMb) + '%' }"></div>
                        </div>
                        <input type="range" min="1024" max="16384" step="1024" class="ram-native-input"
                               :value="Math.round((routeInstance.memoryMb || settings.memoryMb) / 1024) * 1024"
                               @input="routeInstance.memoryMb = Number($event.target.value)" />
                      </div>
                      <div class="ram-ticks">
                        <button v-for="mb in RAM_TICKS" :key="mb" type="button" class="ram-tick"
                                :class="{ major: [1024,4096,8192,12288,16384].includes(mb), active: Math.round((routeInstance.memoryMb || settings.memoryMb) / 1024) * 1024 === mb }"
                                @click="routeInstance.memoryMb = mb">
                          <span class="ram-tick-line"></span>
                          <span v-if="[1024,4096,8192,12288,16384].includes(mb)" class="ram-tick-lbl">{{ memLabel(mb) }}</span>
                        </button>
                      </div>
                    </div>
                    <span class="contrast bold" style="width:4.5rem; text-align:right; padding-top:0.35rem">{{ memLabel(routeInstance.memoryMb || settings.memoryMb) }}</span>
                  </div>
                  <div class="secondary xs" style="margin-top:0.5rem">{{ t('memoryDefaultHint', { mem: memLabel(settings.memoryMb) }) }}</div>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('javaPathLabel') }}</div>
                  <div class="row gap-3">
                    <input v-model="routeInstance.javaPath" class="input" :placeholder="t('javaAutoPlaceholder')" />
                    <button class="btn" @click="testJava(routeInstance.javaPath || settings.javaPath)">{{ t('checkBtn') }}</button>
                  </div>
                  <div v-if="javaInfo" class="secondary small selectable" style="margin-top:0.5rem">{{ javaInfo }}</div>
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
                <div class="card opt-card">
                  <div class="panel-title">{{ t('instanceActionsTitle') }}</div>
                  <div class="row gap-2" style="flex-wrap:wrap">
                    <button class="btn" @click="duplicateCurrentInstance(routeInstance)"><Copy :size="15" /> {{ t('duplicateBtn') }}</button>
                    <button class="btn" @click="copyShareCode(routeInstance)"><LinkIcon :size="15" /> {{ t('shareCodeBtn') }}</button>
                    <button class="btn" @click="exportCurrentMrpack(routeInstance)"><Package :size="15" /> {{ t('exportMrpackBtn') }}</button>
                  </div>
                </div>
                <div class="card opt-card">
                  <div class="panel-title">{{ t('deleteSectionTitle') }}</div>
                  <div class="secondary small" style="margin-bottom:0.75rem">{{ t('deleteInstanceHint') }}</div>
                  <button class="btn red-soft" @click="confirmDelete = routeInstance"><Trash2 :size="16" /> {{ t('deleteInstanceBtn') }}</button>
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

            <div class="input-icon" style="margin-bottom:0.75rem">
              <Search :size="16" />
              <input v-model="query" class="input" style="height:2.75rem" :placeholder="t('searchModrinth')" @input="scheduleSearch" @keydown.enter="refilter" />
            </div>

            <div class="row gap-3 browse-controls">
              <label class="row gap-2 small">{{ t('sortLabel') }}
                <span class="select-wrap">
                  <select v-model="sortBy" class="input select-compact" @change="refilter">
                    <option value="relevance">{{ t('sortRelevance') }}</option>
                    <option value="downloads">{{ t('sortDownloads') }}</option>
                    <option value="follows">{{ t('sortFollows') }}</option>
                    <option value="newest">{{ t('sortNewest') }}</option>
                    <option value="updated">{{ t('sortUpdated') }}</option>
                  </select>
                  <ChevronDown :size="14" class="select-chev" />
                </span>
              </label>
              <label class="row gap-2 small">{{ t('showCountLabel') }}
                <span class="select-wrap">
                  <select v-model="limit" class="input select-compact" @change="refilter">
                    <option v-for="n in [10, 20, 50, 100]" :key="n" :value="n">{{ n }}</option>
                  </select>
                  <ChevronDown :size="14" class="select-chev" />
                </span>
              </label>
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
              <article v-for="h in hits" :key="h.slug" class="hit" @click="openProject(h.slug)">
                <img v-if="h.icon_url" :src="h.icon_url" alt="" loading="lazy" class="hit-icon" />
                <div v-else class="hit-icon ph"><Box :size="36" /></div>

                <template v-if="projectType === 'minecraft_java_server'">
                  <div class="hit-body">
                    <div class="row space-between" style="align-items:flex-start; gap:0.75rem">
                      <div class="row gap-2 grow" style="min-width:0; align-items:baseline">
                        <h3 class="hit-title truncate">{{ h.title }}</h3>
                        <ExternalLink :size="14" class="hit-ext secondary" />
                      </div>
                      <div class="server-actions">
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
                        {{ serverMeta[h.slug]?.online != null ? serverMeta[h.slug].online.toLocaleString('ru-RU') : fmtCount(h.downloads) }}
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
                      <span class="secondary small truncate">{{ t('byAuthor', { author: h.author }) }}</span>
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
                            @click.stop="installModpack(h.slug, h.title, null, h.icon_url || '')">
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
                    <button v-if="project.wiki_url" class="tag" style="cursor:pointer" @click="openUrl(project.wiki_url)"><BookOpen :size="13" /> Wiki</button>
                    <button v-if="project.issues_url" class="tag" style="cursor:pointer" @click="openUrl(project.issues_url)"><Bug :size="13" /> Issues</button>
                    <button v-if="project.discord_url" class="tag" style="cursor:pointer" @click="openUrl(project.discord_url)"><MessageCircle :size="13" /> Discord</button>
                    <span v-for="c in project.categories.filter(c => !HIDDEN_TAGS.has(c) && !LOADER_IDS.includes(c)).slice(0, 4)" :key="c" class="tag">
                      <span v-if="tagIcons[c]" class="tag-svg" v-html="tagIcons[c]"></span>{{ tagLabel(c) }}
                    </span>
                  </div>
                </div>
                <button v-if="project.project_type === 'modpack'" class="btn brand lg"
                        :disabled="installing.includes(project.slug)" @click="installModpack(project.slug, project.title, null, project.icon_url || '')">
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
                      <button v-else-if="project.project_type === 'modpack'" class="btn brand sm" :disabled="installing.includes(v.id)" @click="installModpack(project.slug, project.title, v.id, project.icon_url || '')">
                        <RefreshCw v-if="installing.includes(v.id)" :size="14" class="spin" /><Download v-else :size="14" /> {{ t('installModpack') }}
                      </button>
                    </div>
                  </div>
                </div>
              </Transition>
            </template>
          </section>

          <!-- ---------- SETTINGS ---------- -->
          <section v-else-if="route.name === 'settings'" key="settings" class="page" style="max-width:46rem">
            <h1 class="page-title">{{ t('settingsTitle') }}</h1>
            <div class="card opt-card">
              <div class="panel-title row gap-2"><Languages :size="18" /> {{ t('languageTitle') }}</div>
              <div class="secondary xs" style="margin-bottom:0.75rem">{{ t('languageDesc') }}</div>
              <div class="pill-group">
                <button class="pill" :class="{ active: settings.lang === 'ru' }" @click="settings.lang = 'ru'">Русский</button>
                <button class="pill" :class="{ active: settings.lang === 'en' }" @click="settings.lang = 'en'">English</button>
              </div>
            </div>
            <div class="card opt-card">
              <div class="panel-title row gap-2"><Palette :size="18" /> {{ t('appearanceTitle') }}</div>
              <div class="small secondary" style="margin-bottom:0.5rem">{{ t('accentColorLabel') }}</div>
              <div class="accent-dots" style="margin-bottom:1rem">
                <button v-for="col in ACCENT_PRESETS" :key="col" class="accent-dot"
                        :class="{ active: (settings.accentColor || '#1bd96a') === col }"
                        :style="{ background: col }" @click="settings.accentColor = col">
                  <Check v-if="(settings.accentColor || '#1bd96a') === col" :size="14" />
                </button>
              </div>
              <div class="row" style="justify-content:space-between; gap:1rem">
                <div class="grow">
                  <div class="bold contrast small">{{ t('compactModeTitle') }}</div>
                  <div class="secondary xs">{{ t('compactModeDesc') }}</div>
                </div>
                <button class="toggle" :class="{ on: !!settings.compactMode }" @click="settings.compactMode = !settings.compactMode"></button>
              </div>
            </div>
            <div class="card opt-card">
              <div class="row space-between" style="margin-bottom:0.5rem; flex-wrap:wrap; gap:0.75rem">
                <div class="panel-title" style="margin:0">{{ t('accountModalTitle') }}</div>
                <button class="btn sm brand" style="flex-shrink:0" @click="showAccountModal = true"><User :size="14" /> {{ settings.accountType === 'elyby' && settings.elyby ? settings.elyby.username : t('elybyAccount') }}</button>
              </div>
              <div class="secondary xs" style="margin-bottom:0.6rem">{{ t('elybyHint') }}</div>
              <input v-if="settings.accountType !== 'elyby'" v-model="settings.username" class="input" :placeholder="t('nicknamePlaceholder')" maxlength="16" />
            </div>
            <div class="card opt-card">
              <div class="panel-title">{{ t('defaultMemory') }}</div>
              <div class="row gap-3" style="align-items:flex-start">
                <div class="ram-slider-wrap grow">
                  <div class="ram-track-box">
                    <div class="ram-track">
                      <div class="ram-fill" :style="{ width: ramPct(settings.memoryMb) + '%' }"></div>
                      <div class="ram-thumb" :style="{ left: ramPct(settings.memoryMb) + '%' }"></div>
                    </div>
                    <input v-model.number="settings.memoryMb" type="range" min="1024" max="16384" step="1024" class="ram-native-input" />
                  </div>
                  <div class="ram-ticks">
                    <button v-for="mb in RAM_TICKS" :key="mb" type="button" class="ram-tick"
                            :class="{ major: [1024,4096,8192,12288,16384].includes(mb), active: Math.round(settings.memoryMb / 1024) * 1024 === mb }"
                            @click="settings.memoryMb = mb">
                      <span class="ram-tick-line"></span>
                      <span v-if="[1024,4096,8192,12288,16384].includes(mb)" class="ram-tick-lbl">{{ memLabel(mb) }}</span>
                    </button>
                  </div>
                </div>
                <span class="contrast bold" style="width:4.5rem; text-align:right; padding-top:0.35rem">{{ memLabel(settings.memoryMb) }}</span>
              </div>
            </div>
            <div class="card opt-card">
              <div class="panel-title">{{ t('friendsServerTitle') }}</div>
              <div class="row gap-3">
                <input v-model="settings.friendsServer" class="input" placeholder="ws://192.168.0.10:8787" />
                <button class="btn" @click="friendsConnect">{{ t('friendsReconnect') }}</button>
              </div>
              <div class="secondary xs" style="margin-top:0.5rem">{{ t('friendsServerHint') }} — {{ t('friendsStatus_' + friendsStatus) }}</div>
            </div>
            <div class="card opt-card">
              <div class="panel-title">{{ t('javaTitle') }}</div>
              <div class="row gap-3">
                <input v-model="settings.javaPath" class="input" :placeholder="t('javaAutoPlaceholder')" />
                <button class="btn" @click="testJava(settings.javaPath)">{{ t('checkBtn') }}</button>
              </div>
              <div class="secondary xs" style="margin-top:0.5rem">{{ t('javaAutoNote') }}</div>
              <div v-if="javaInfo" class="secondary small selectable" style="margin-top:0.5rem">{{ javaInfo }}</div>
            </div>
            <div class="card opt-card">
              <div class="row" style="justify-content:space-between; gap:1rem">
                <div class="grow">
                  <div class="panel-title" style="margin-bottom:0.25rem">{{ t('minimizeOnLaunchTitle') }}</div>
                  <div class="secondary xs">{{ t('minimizeOnLaunchDesc') }}</div>
                </div>
                <button class="toggle" :class="{ on: settings.minimizeOnLaunch !== false }" @click="settings.minimizeOnLaunch = settings.minimizeOnLaunch === false"></button>
              </div>
            </div>
            <div class="card opt-card">
              <div class="row" style="justify-content:space-between; gap:1rem">
                <div class="grow">
                  <div class="panel-title" style="margin-bottom:0.25rem">{{ t('sharedDataTitle') }}</div>
                  <div class="secondary xs">{{ t('sharedDataDesc') }}</div>
                </div>
                <button class="toggle" :class="{ on: settings.sharedData !== false }" @click="settings.sharedData = settings.sharedData === false"></button>
              </div>
            </div>
            <div class="card opt-card">
              <div class="panel-title">{{ t('dataTitle') }}</div>
              <div class="row gap-2" style="flex-wrap:wrap">
                <button class="btn" @click="openFolder('')"><FolderOpen :size="16" /> {{ t('openMinecraftFolder') }}</button>
                <button class="btn" :disabled="clearingCache" @click="doClearCache">
                  <RefreshCw v-if="clearingCache" :size="16" class="spin" />
                  <Trash2 v-else :size="16" />
                  {{ t('clearCacheBtn') }}
                </button>
                <button class="btn" :disabled="checkingAppUpdate" @click="checkAppUpdate(true)">
                  <RefreshCw v-if="checkingAppUpdate" :size="16" class="spin" />
                  <ArrowUpCircle v-else :size="16" />
                  {{ t('appUpdateCheckBtn') }}
                </button>
              </div>
            </div>
          </section>
        </Transition>
      </main>

      <!-- ============ Right sidebar ============ -->
      <aside class="sidebar">
        <!-- filters -->
        <template v-if="sidebarMode === 'filters'">
          <div class="row" style="justify-content:space-between; margin-bottom:0.5rem">
            <div class="panel-title" style="margin:0">{{ t('filters') }}</div>
            <button v-if="hasFilters" class="btn quiet sm" @click="resetFilters">{{ t('reset') }}</button>
          </div>

          <div class="fsec">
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

          <div v-if="loaderOptions.length" class="fsec">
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

          <div v-for="g in categoryGroups" :key="g.header" class="fsec">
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
              <span v-for="l in project.loaders" :key="l" class="chip"><span class="loader-dot" :style="{ background: `var(--color-platform-${l}, var(--color-secondary))` }"></span>{{ tagLabel(l) }}</span>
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
              <div v-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
              <img v-else :src="`https://mc-heads.net/avatar/${encodeURIComponent(activeUsername)}/64`" alt="" @error="$event.target.style.display = 'none'" />
              <span v-if="!elySkinUrl">{{ activeUsername.charAt(0).toUpperCase() }}</span>
            </div>
            <div class="grow" style="min-width:0">
              <div class="contrast xbold truncate">{{ activeUsername }}</div>
              <div class="secondary xs">{{ settings.accountType === 'elyby' && settings.elyby ? t('elybyAccount') : t('offlineAccount') }}</div>
            </div>
          </div>

          <div class="panel-title row" style="margin-top:1.25rem; justify-content:space-between">
            <span>{{ t('friendsTitle') }}</span>
            <span class="xs" :class="friendsStatus === 'online' ? 'brand-text' : 'secondary'">{{ t('friendsStatus_' + friendsStatus) }}</span>
          </div>
          <div v-if="friendsStatus === 'off'" class="secondary small">
            {{ t('friendsSetup') }} <button class="btn quiet sm" @click="go('settings')">{{ t('settingsTitle') }}</button>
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
              <div class="grow truncate"><span class="contrast bold">{{ i.from }}</span><div class="secondary xs">{{ t('friendSharedBuild') }}</div></div>
              <button class="btn brand sm icon" :disabled="shareBusy" :title="t('shareImportBtn')" @click="importFromInbox(i)"><Download :size="14" /></button>
              <button class="btn quiet sm icon" @click="friendsSend({ t: 'inbox_clear', id: i.id })"><X :size="14" /></button>
            </div>
            <div v-if="!friendsState.friends.length" class="secondary small">{{ t('friendsEmpty') }}</div>
            <div v-for="f in friendsState.friends" :key="f.name" class="card side-card row gap-2">
              <span class="dot" :class="{ on: f.online }" style="flex-shrink:0"></span>
              <div class="grow" style="min-width:0">
                <div class="contrast bold truncate">{{ f.name }}</div>
                <div class="xs truncate" :class="f.playing ? 'brand-text' : 'secondary'">{{ f.playing ? t('friendPlaying', { name: f.playing }) : f.online ? t('friendOnline') : t('friendOffline') }}</div>
              </div>
              <button v-if="activeInstance" class="btn quiet sm icon" :title="t('friendSendBtn', { inst: activeInstance.name })" @click="sendBuildToFriend(f)"><LinkIcon :size="14" /></button>
              <button class="btn quiet sm icon" :title="t('friendRemove')" @click="friendsSend({ t: 'remove', name: f.name })"><Trash2 :size="14" /></button>
            </div>
          </template>

          <div class="panel-title" style="margin-top:1.25rem">{{ t('runningInstances') }}</div>
          <div v-if="!runningIds.length && !showProgress" class="secondary small">{{ t('noActiveInstances') }}</div>
          <div v-for="id in runningIds" :key="id" class="card side-card row gap-3">
            <div class="inst-icon sm" :style="{ background: instById(id)?.iconUrl ? 'var(--surface-3)' : colorFor(id), overflow: 'hidden' }"><img v-if="instById(id)?.iconUrl" :src="instById(id).iconUrl" alt="" style="width:100%;height:100%;object-fit:cover" /><template v-else>{{ (instById(id)?.name || '?').charAt(0).toUpperCase() }}</template></div>
            <div class="grow">
              <div class="contrast bold truncate">{{ instById(id)?.name }}</div>
              <div class="brand-text xs">{{ t('runningStatus') }}</div>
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


    <!-- ============ Account & Skins Modal (Ely.by) ============ -->
    <Transition name="modal">
      <div v-if="showAccountModal" class="modal-back" @click.self="showAccountModal = false">
        <div class="modal" style="max-width:28rem">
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
          </template>

          <template v-else>
            <div v-if="settings.elyby?.accessToken" class="col gap-3">
              <div class="row gap-3" style="align-items:center">
                <div class="skin-preview-box">
                  <div v-if="elySkinUrl" class="skin-head-ely" :style="{ backgroundImage: `url(${elySkinUrl})` }"></div>
                  <User v-else :size="28" class="secondary" />
                </div>
                <div class="grow" style="min-width:0">
                  <div class="contrast xbold truncate" style="font-size:1.1rem">{{ settings.elyby.username }}</div>
                  <div class="secondary xs truncate">Ely.by · {{ settings.elyby.uuid }}</div>
                </div>
              </div>
              <div class="row gap-2" style="flex-wrap:wrap">
                <button class="btn brand sm" @click="openUrl('https://ely.by/skins')"><ExternalLink :size="14" /> {{ t('elybyChangeSkin') }}</button>
                <button class="btn sm" @click="skinBust++"><RefreshCw :size="14" /> {{ t('elybyRefreshSkin') }}</button>
                <button class="btn red-soft sm" @click="signOutElyby">{{ t('elybySignOut') }}</button>
              </div>
            </div>
            <div v-else class="col gap-2">
              <div class="secondary xs">{{ t('elybyHint') }}</div>
              <input v-model="elyForm.login" class="input" :placeholder="t('elybyLoginPh')" />
              <input v-model="elyForm.password" type="password" class="input" :placeholder="t('elybyPassPh')" @keydown.enter="doElybyLogin" />
              <input v-model="elyForm.totp" class="input" :placeholder="t('elybyTotpPh')" @keydown.enter="doElybyLogin" />
              <div v-if="elyForm.error" class="xs" style="color:#ff7b7b">{{ elyForm.error }}</div>
              <div class="row space-between" style="margin-top:0.4rem">
                <button class="btn quiet sm" @click="openUrl('https://account.ely.by/register')"><ExternalLink :size="14" /> {{ t('elybyRegister') }}</button>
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

    <input ref="iconInputRef" type="file" accept="image/*" style="display:none" @change="onIconSelected" />

    <!-- ============ Install Project modal ============ -->
    <Transition name="modal">
      <div v-if="installModal" class="modal-back" @click.self="installModal = null">
        <div class="modal" style="width:31rem">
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
        <div class="modal" style="width:32rem">
          <input ref="mrpackInputRef" type="file" accept=".mrpack" style="display:none" @change="onLocalMrpack" />
          <div class="row" style="justify-content:space-between; margin-bottom:1rem">
            <h2 class="modal-title">{{ t('createModalTitle') }}</h2>
            <button class="btn quiet icon sm" @click="showCreate = false"><X :size="18" /></button>
          </div>

          <template v-if="createStep === 'menu'">
            <div class="bold small contrast" style="margin-bottom:0.4rem">{{ t('createSearchTitle') }}</div>
            <div class="input-icon" style="margin-bottom:0.75rem">
              <Search :size="16" />
              <input v-model="createSearch" class="input" :placeholder="t('createSearchPlaceholder')" @keydown.enter="submitCreateSearch" />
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
        <div class="modal" style="width:26rem">
          <h2 class="modal-title" style="margin-bottom:0.5rem">{{ t('deleteInstModalTitle', { name: confirmDelete.name }) }}</h2>
          <p class="secondary">{{ t('deleteInstModalBody') }}</p>
          <div class="row gap-2" style="justify-content:flex-end; margin-top:1.25rem">
            <button class="btn" @click="confirmDelete = null">{{ t('cancel') }}</button>
            <button class="btn red" @click="deleteInstance(confirmDelete)"><Trash2 :size="16" /> {{ t('delete') }}</button>
          </div>
        </div>
      </div>
    </Transition>

    <Transition name="modal">
      <div v-if="confirmUninstall" class="modal-back" @click.self="confirmUninstall = null">
        <div class="modal" style="width:26rem">
          <h2 class="modal-title" style="margin-bottom:0.5rem">{{ t('uninstallModalTitle', { title: confirmUninstall.title }) }}</h2>
          <p class="secondary">{{ t('uninstallModalBody', { inst: confirmUninstall.instName }) }}</p>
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
        <div class="modal" style="width:38rem">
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

    <!-- ============ Toasts ============ -->
    <div class="toasts">
      <TransitionGroup name="toast">
        <div v-for="item in toasts" :key="item.id" class="toast" :class="item.type">{{ item.text }}</div>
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
.nav-btn:active { transform: scale(0.92); }
.nav-btn.active { background: var(--color-button-bg-selected); color: var(--color-button-text-selected); }
.nav-divider { width: 2rem; height: 1px; background: var(--surface-5); margin: 0.25rem 0; flex-shrink: 0; }
.nav-instances { display: flex; flex-direction: column; gap: 0.5rem; align-items: center; padding: 0.25rem 0; }
.nav-inst {
  width: 2.5rem; height: 2.5rem; padding: 0; border: none; border-radius: var(--radius-md); color: #0b0d10; font-weight: 800; font-size: 1.05rem;
  flex-shrink: 0; transition: transform 0.18s var(--ease-spring), outline-color 0.16s ease;
  position: relative; outline: 2px solid transparent; outline-offset: 2px;
}
.nav-inst:hover { transform: scale(1.08); }
.nav-inst:active { transform: scale(0.95); }
.nav-inst.selected { outline-color: var(--color-brand); }
.nav-inst.running::after {
  content: ''; position: absolute; right: -3px; bottom: -3px; width: 0.7rem; height: 0.7rem;
  border-radius: 50%; background: var(--color-brand); border: 2px solid var(--surface-3);
}
.nav-spacer { flex: 1; }
.nav-avatar {
  width: 2.25rem; height: 2.25rem; border-radius: 50%; position: relative; overflow: hidden; flex-shrink: 0;
  background: var(--surface-5); color: var(--color-contrast); font-weight: 800; display: grid; place-items: center; margin-top: 0.25rem;
  transition: transform 0.15s var(--ease-spring);
}
.nav-avatar:hover { transform: scale(1.08); }
.nav-avatar img, .avatar img { position: absolute; inset: 0; width: 100%; height: 100%; image-rendering: pixelated; }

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
.viewport { overflow-y: auto; overflow-x: hidden; min-width: 0; }
.page { padding: 1.5rem; width: 100%; }
.page-title { font-size: 1.75rem; font-weight: 800; color: var(--color-contrast); margin-bottom: 1rem; line-height: 1.2; }
.section-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.75rem; }
.section-head h2 { font-size: 1.25rem; font-weight: 800; color: var(--color-contrast); }
.empty { display: flex; flex-direction: column; align-items: center; gap: 0.75rem; padding: 3rem 1rem; color: var(--color-secondary); }

/* sidebar */
.sidebar { background: var(--surface-1-5); border-left: 1px solid var(--surface-4); padding: 1.25rem 1rem; overflow-y: auto; min-width: 0; }
.side-card { background: var(--surface-3); border-radius: var(--radius-lg); padding: 0.75rem; margin-bottom: 0.5rem; box-shadow: none; }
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
.pill-group { display: flex; flex-wrap: wrap; max-width: 100%; background: var(--surface-3); border-radius: var(--radius-lg); padding: 0.25rem; gap: 0.25rem; }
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
.inst-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 0.75rem; }
.inst-card {
  position: relative; display: flex; align-items: center; gap: 0.75rem; padding: 0.875rem;
  background: var(--surface-3); border-radius: var(--radius-xl); cursor: pointer; box-shadow: var(--shadow-card);
  transition: background-color 0.16s ease, transform 0.14s var(--ease-out-expo);
}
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
.play-fab:hover { background: #26ea77; }
.play-fab.stop { background: var(--color-red); opacity: 1; transform: none; }
.inst-card:hover .play-fab { opacity: 1; transform: none; }
.inst-header { display: flex; align-items: center; gap: 1rem; margin-bottom: 1.25rem; }

.home-hero {
  display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
  padding: 1.25rem 1.4rem; margin-bottom: 1.5rem; border-radius: var(--radius-xl);
  background: linear-gradient(135deg, rgba(27, 217, 106, 0.12) 0%, rgba(27, 217, 106, 0.02) 55%, var(--surface-2-5) 100%);
  border: 1px solid rgba(27, 217, 106, 0.2); box-shadow: var(--shadow-card);
}
.home-hero-title { font-size: 1.6rem; font-weight: 800; color: var(--color-contrast); line-height: 1.2; margin: 0; }
.home-empty { background: var(--surface-2-5); border-radius: var(--radius-xl); border: 1px dashed var(--surface-5); }
.popular-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.85rem; }
.pop-marquee {
  position: relative; overflow: hidden; padding: 0.25rem 0;
  -webkit-mask-image: linear-gradient(to right, transparent 0%, #000 3%, #000 97%, transparent 100%);
  mask-image: linear-gradient(to right, transparent 0%, #000 3%, #000 97%, transparent 100%);
}
.pop-marquee-track {
  display: flex; gap: 0.85rem; width: max-content; will-change: transform;
}
.pop-marquee-track.dir-right { animation: marqueeRight 85s linear infinite; }
.pop-marquee-track.dir-left { animation: marqueeLeft 85s linear infinite; }
.pop-marquee:hover .pop-marquee-track { animation-play-state: paused; }
.pop-marquee .pop-card { flex: 0 0 13.75rem; width: 13.75rem; }
@keyframes marqueeLeft {
  0% { transform: translateX(0); }
  100% { transform: translateX(-50%); }
}
@keyframes marqueeRight {
  0% { transform: translateX(-50%); }
  100% { transform: translateX(0); }
}
.pop-card {
  display: flex; flex-direction: column; align-items: center; gap: 0.3rem; text-align: center;
  padding: 1.05rem 0.85rem; background: var(--surface-2-5); border: 1px solid rgba(255, 255, 255, 0.05);
  border-radius: var(--radius-xl); cursor: pointer; box-shadow: var(--shadow-card);
  transition: background-color 0.16s ease, border-color 0.16s ease, transform 0.16s var(--ease-out-expo);
}
.pop-card:hover { background: var(--surface-3); border-color: rgba(27, 217, 106, 0.3); transform: translateY(-3px); }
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
.target-banner.update-banner { background: rgba(27, 217, 106, 0.12); border: 1px solid rgba(27, 217, 106, 0.3); }
.browse-controls { margin-bottom: 0.75rem; flex-wrap: wrap; }
.select-wrap { position: relative; display: inline-flex; align-items: center; }
.select-compact { width: auto !important; min-width: 0; padding: 0 1.85rem 0 0.75rem !important; height: 2.25rem; }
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
  display: flex; align-items: stretch; gap: 1rem; padding: 1rem; background: var(--surface-3);
  border-radius: var(--radius-xl); cursor: pointer; box-shadow: var(--shadow-card);
  content-visibility: auto; contain-intrinsic-size: 128px;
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
  color: #b0bac5; background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.08);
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
  height: 2.35rem; min-width: 9.75rem; padding: 0 1rem; border-radius: 10px; font-size: 0.875rem; font-weight: 700;
  justify-content: center; white-space: nowrap;
  background: transparent; border: 1.5px solid var(--color-brand); color: var(--color-brand);
}
.hit-action-btn:hover:not(:disabled) { background: rgba(27, 217, 106, 0.14); color: var(--color-brand); }
.hit-action-btn.installed { background: var(--color-brand); border-color: var(--color-brand); color: var(--color-accent-contrast); }
.hit-action-btn.installed:hover:not(:disabled) { background: #26ea77; border-color: #26ea77; color: var(--color-accent-contrast); }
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
.srv-play-btn:hover:not(:disabled) { background: rgba(27, 217, 106, 0.14); color: var(--color-brand); }
.srv-meta-row { gap: 0.5rem; }
.srv-online, .srv-plays {
  display: inline-flex; align-items: center; gap: 0.35rem;
  font-size: 0.875rem; font-weight: 600; color: var(--color-base); margin-right: 0.15rem;
}
.srv-dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: var(--color-brand); display: inline-block; }
.srv-ping {
  display: inline-flex; align-items: center; padding: 0.15rem 0.55rem; border-radius: 999px;
  font-size: 0.8125rem; font-weight: 700; color: var(--color-brand);
  border: 1.5px solid var(--color-brand); background: rgba(27, 217, 106, 0.08);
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
.modal-back { position: fixed; inset: 0; z-index: 100; background: rgba(0, 0, 0, 0.65); display: grid; place-items: center; }
.modal { width: 30rem; max-width: calc(100vw - 2rem); background: var(--surface-2); border-radius: var(--radius-xl); padding: 1.25rem; box-shadow: var(--shadow-floating); border: 1px solid var(--surface-4); }
.modal-title { font-size: 1.25rem; font-weight: 800; color: var(--color-contrast); }
.field { margin-bottom: 1rem; }
.field > label { display: block; font-weight: 800; color: var(--color-contrast); margin-bottom: 0.4rem; }
.field > label.row { display: inline-flex; align-items: center; font-weight: 600; color: var(--color-secondary); margin-bottom: 0; }

/* toasts */
.toasts { position: fixed; right: 1rem; bottom: 1rem; z-index: 200; display: flex; flex-direction: column; gap: 0.5rem; max-width: 26rem; }
.toast { padding: 0.75rem 1rem; border-radius: var(--radius-lg); background: var(--surface-4); color: var(--color-contrast); box-shadow: var(--shadow-floating); font-size: 0.9rem; border-left: 4px solid var(--color-blue); user-select: text; word-break: break-word; }
.toast.success { border-left-color: var(--color-brand); }
.toast.error { border-left-color: var(--color-red); }
</style>
