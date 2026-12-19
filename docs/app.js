'use strict';

document.documentElement.classList.add('js');
const $ = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const en = document.documentElement.lang === 'en';
const motion = matchMedia('(prefers-reduced-motion: reduce)');

// Keep hash links usable on Pages, under a path prefix and from local files.
const menu = $('#menu');
const nav = $('#nav');
const language = $('.lang');

function toggleMenu(open) {
  nav.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  if (open) nav.querySelector('a').focus({preventScroll: true});
}

menu.addEventListener('click', () => toggleMenu(!nav.classList.contains('open')));
document.addEventListener('click', event => {
  if (!menu.contains(event.target)) toggleMenu(false);
  if (!language.contains(event.target)) language.open = false;
});
language.addEventListener('toggle', () => {
  if (language.open) {
    for (const link of all('.lang a')) link.hash = location.hash;
  }
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (language.open) {
    language.open = false;
    $('.lang summary').focus();
  }
  if (nav.classList.contains('open')) {
    toggleMenu(false);
    menu.focus();
  }
});
document.addEventListener('focusin', event => {
  if (!language.contains(event.target)) language.open = false;
  if (!nav.contains(event.target) && !menu.contains(event.target)) toggleMenu(false);
});

for (const dialog of all('dialog')) {
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}

const tabs = all('[data-shot]');
const viewer = $('#viewer');
const zoomed = $('.zoomed');
const fullImage = $('.zoomed img');
let current = 0;

function selectShot(index) {
  current = (index + tabs.length) % tabs.length;
  tabs.forEach((tab, i) => {
    const isCurrent = current === i;
    const image = $('#shot-' + tab.dataset.shot);
    image.hidden = !isCurrent;
    if (isCurrent) tab.setAttribute('aria-current', 'true');
    else tab.removeAttribute('aria-current');
    if (!isCurrent) return;

    $('#zoom').href = tab.href;
    if (viewer.open) {
      zoomed.classList.remove('full');
      fullImage.src = tab.href;
      fullImage.alt = image.alt;
      $('#viewer span').textContent = tab.textContent;
    }
  });
}

function enlarge() {
  viewer.showModal();
  selectShot(current);
  viewer.querySelector('.close').focus();
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', event => {
    event.preventDefault();
    selectShot(index);
  });
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    selectShot(index + (event.key === 'ArrowLeft' ? -1 : 1));
    tabs[current].focus();
  });
});

$('#zoom').onclick = event => {
  event.preventDefault();
  enlarge();
};
$('.shots').onclick = enlarge;
$('.prev').onclick = () => selectShot(current - 1);
$('.next').onclick = () => selectShot(current + 1);
viewer.addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft') selectShot(current - 1);
  if (event.key === 'ArrowRight') selectShot(current + 1);
});
function magnify(x, y) {
  if (zoomed.classList.toggle('full')) {
    zoomed.scrollLeft = x * fullImage.clientWidth - zoomed.clientWidth / 2;
    zoomed.scrollTop = y * fullImage.clientHeight - zoomed.clientHeight / 2;
  }
}
fullImage.onclick = event => {
  magnify(event.offsetX / fullImage.clientWidth, event.offsetY / fullImage.clientHeight);
};
zoomed.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    magnify(0.5, 0.5);
  }
  if (zoomed.classList.contains('full') && event.key.startsWith('Arrow')) event.stopPropagation();
});
for (const area of [$('.shots'), zoomed]) {
  let start;
  area.addEventListener('touchstart', event => {
    start = event.touches.length === 1 ? event.touches[0] : null;
  }, {passive: true});
  area.addEventListener('touchend', event => {
    if (!start || area.classList.contains('full')) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > Math.max(50, Math.abs(dy) * 2)) selectShot(current - Math.sign(dx));
    start = null;
  }, {passive: true});
}

// Only trust public Windows assets from this repository. Leave the static
// /releases/latest link in place if the API is offline or the format changes.
const repo = 'vansek12/planet-craft';
const releases = 'https://github.com/' + repo + '/releases/';
const release = $('#release');
const statusText = $('#status');
for (const link of all('[data-notes]')) {
  link.onclick = event => {
    event.preventDefault();
    release.showModal();
    release.querySelector('.scroll').scrollTop = 0;
  };
}

function installer(assets, type) {
  return assets.find(asset => {
    if (asset.state !== 'uploaded' || !asset.size || !/x64/i.test(asset.name)) return false;
    if (!asset.name.toLowerCase().endsWith('.' + type)) return false;
    let url;
    try { url = new URL(asset.browser_download_url); }
    catch { return false; }
    return url.origin === 'https://github.com' &&
      url.pathname.startsWith('/' + repo + '/releases/download/') &&
      url.pathname.endsWith('.' + type);
  });
}

// Render release text with DOM nodes. Never inject HTML from GitHub.
function showChanges(body, tag) {
  const changes = $('#changes');
  const translation = $('#translated');
  if (translation?.dataset.tag === tag) body = translation.content.textContent;
  const notes = document.createElement('div');
  if (/[а-яё]/i.test(body)) notes.lang = 'ru';
  changes.append(notes);
  let list;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim().replace(/^([-*+] |#+ )/, '').replace(/\*\*/g, '').trim();
    if (!line) continue;
    if (raw.startsWith('#') || (/\p{Lu}/u.test(line) && line === line.toUpperCase())) {
      const heading = document.createElement('h3');
      heading.textContent = line;
      notes.append(heading);
      list = null;
    } else {
      if (!list) {
        list = document.createElement('ul');
        notes.append(list);
      }
      const item = document.createElement('li');
      item.textContent = line;
      list.append(item);
    }
  }
}

async function loadRelease() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
      signal: controller.signal, credentials: 'omit'
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!data.tag_name || !Array.isArray(data.assets) || data.prerelease || data.draft) throw Error();
    const date = new Date(data.published_at).toLocaleDateString(en ? 'en-US' : 'ru-RU', {
      dateStyle: 'long', timeZone: 'UTC'
    });
    for (const label of all('.version')) label.textContent = data.tag_name;
    for (const type of ['exe', 'msi']) {
      const file = installer(data.assets, type);
      if (!file) continue;
      for (const link of all('[data-download="' + type + '"]')) link.href = file.browser_download_url;
      if (type === 'exe') {
        const size = (file.size / 1000000).toLocaleString(en ? 'en' : 'ru', { maximumFractionDigits: 1 });
        $('[data-size]').textContent = size + (en ? ' MB' : ' МБ');
      }
    }
    const body = data.body?.trim();
    statusText.textContent = date;
    if (body) showChanges(body, data.tag_name);
    else statusText.textContent += en ? ' · No release notes provided.' : ' · Описание релиза не добавлено.';
    if (data.html_url?.startsWith(releases + 'tag/')) $('#release .notes').href = data.html_url;
  } catch {
    statusText.textContent = en
      ? 'Could not load the latest version. Open GitHub to see the release notes and download the installer.'
      : 'Не удалось загрузить данные релиза. Список изменений и установщики доступны на GitHub.';
  } finally {
    clearTimeout(timeout);
  }
}
loadRelease();

if (!motion.matches) {
  const sparks = $('#sparks');
  for (let i = 0; i < 32; i++) {
    const dot = document.createElement('i');
    dot.style.left = (42 + Math.random() * 56) + '%';
    dot.style.top = (8 + Math.random() * 85) + '%';
    dot.style.animationDelay = (-Math.random() * 8) + 's';
    dot.style.animationDuration = (4 + Math.random() * 5) + 's';
    sparks.append(dot);
  }
  const button = $('#motion');
  button.hidden = false;
  button.onclick = () => {
    const paused = $('.hero').classList.toggle('paused');
    button.setAttribute('aria-pressed', String(!paused));
  };
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const {target, isIntersecting} of entries) {
        if (!isIntersecting) continue;
        target.classList.replace('waiting', 'appear');
        observer.unobserve(target);
      }
    });
    for (const element of all('.reveal')) {
      element.classList.add('waiting');
      observer.observe(element);
    }
  }
}
