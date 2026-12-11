// Runs before the 3D model. Schedule, search, and the passport
// work from the small place list. The heavy scripts load after the page is up.
(function () {
  const PASS_KEY = 'oleander-farms-passport-v1';
  const EGG_KEY = 'oleander-farms-eggs-v1';
  const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const EGGS = ['mandap', 'peacock', 'chai', 'couple'];
  const params = new URLSearchParams(location.search);

  function t(key) { return window.OF_t ? window.OF_t(key) : key; }
  function places() { return window.OF_PLACES || []; }
  function slug(name) {
    return String(name).toLowerCase().replace(/\(inferred\)/gi, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  }
  function placeLabel(name) {
    if (window.OF_lang && window.OF_lang() !== 'en' && window.OF_t) {
      const hit = window.OF_t('place.' + slug(name));
      if (hit !== 'place.' + slug(name)) return hit;
    }
    return name;
  }
  function eventLabel(ev) {
    if (window.OF_lang && window.OF_lang() !== 'en' && window.OF_t) {
      const hit = window.OF_t('event.' + ev.id + '.name');
      if (!hit.startsWith('event.')) return hit;
    }
    return ev.name;
  }
  function placeKind(name) {
    const n = String(name).toLowerCase();
    if (n.includes('residence')) return 'venue';
    if (n.includes('lawn')) return 'lawn';
    if (/hub|garden|greenery|zoo/.test(n)) return 'garden';
    return 'venue';
  }
  function placeSubtitle(area) {
    const kind = t('kind.' + placeKind(area.name));
    const marks = ['Central Lawn', 'The Lake Side', 'Hill Top', 'The Business Centre'];
    let near = null;
    let best = Infinity;
    marks.forEach((name) => {
      if (name === area.name) return;
      const spot = places().find((item) => item.name === name);
      if (!spot) return;
      const dist = Math.hypot(spot.x - area.x, spot.z - area.z);
      if (dist < best) { best = dist; near = spot; }
    });
    if (!near) return kind;
    return t('search.near').replace('{kind}', kind).replace('{place}', placeLabel(near.name));
  }
  function eventBit(ev, field) {
    if (window.OF_lang && window.OF_lang() !== 'en' && window.OF_t) {
      const key = 'event.' + ev.id + '.' + field;
      const hit = window.OF_t(key);
      if (hit !== key) return hit;
    }
    return ev[field] || '';
  }
  function loadPass() {
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(PASS_KEY) || '{}'); } catch { raw = {}; }
    const known = new Set(places().map((area) => area.id));
    const stamps = Array.isArray(raw.stamps) ? [...new Set(raw.stamps.filter((id) => known.has(id)))] : [];
    const id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id.toLowerCase() : crypto.randomUUID();
    const name = typeof raw.name === 'string' ? raw.name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) : '';
    return { id, name, stamps, celebrated: !!raw.celebrated };
  }
  let pass = loadPass();
  function savePass() {
    try { localStorage.setItem(PASS_KEY, JSON.stringify(pass)); } catch { /* ignore */ }
  }
  savePass();
  function eggIds() {
    try {
      const raw = JSON.parse(localStorage.getItem(EGG_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((id) => EGGS.includes(id)) : [];
    } catch { return []; }
  }

  function toast(text) {
    const el = document.getElementById('toast');
    if (!el || window.__ready) return;
    el.textContent = text;
    el.classList.add('show');
    document.body.classList.add('toast-on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      el.classList.remove('show');
      document.body.classList.remove('toast-on');
    }, 2400);
  }
  function updateCount() {
    if (window.__ready) return;
    const total = places().length;
    const count = document.getElementById('passport-count');
    if (count) count.textContent = pass.stamps.length + '/' + total;
    const prog = document.getElementById('passport-progress');
    if (prog) prog.textContent = pass.stamps.length + ' / ' + total;
    const fill = document.getElementById('passport-fill');
    if (fill) fill.style.width = (total ? (pass.stamps.length / total) * 100 : 0) + '%';
  }
  function renderCollection() {
    const box = document.getElementById('collection-eggs');
    if (!box) return;
    const found = new Set(eggIds());
    box.replaceChildren();
    EGGS.forEach((id) => {
      const row = document.createElement('div');
      row.className = 'choice' + (found.has(id) ? ' on' : '');
      row.textContent = t('eggs.' + id + '.name') + ' · ' + (found.has(id) ? t('collection.found') : t('collection.left'));
      box.append(row);
    });
    updateCount();
  }
  function renderStamps() {
    const grid = document.getElementById('passport-stamps');
    if (!grid || window.__ready) { renderCollection(); return; }
    grid.replaceChildren();
    places().forEach((area) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'stamp' + (pass.stamps.includes(area.id) ? ' got' : '');
      btn.textContent = placeLabel(area.name);
      btn.addEventListener('click', () => {
        if (window.OFGuest) window.OFGuest.close();
        if (window.OFGuest) window.OFGuest.go(area, false);
      });
      grid.append(btn);
    });
    renderCollection();
  }
  window.__refreshPassport = function () {
    renderStamps();
    const name = document.getElementById('passport-name');
    if (name && document.activeElement !== name) name.value = pass.name;
  };
  function stamp(id) {
    if (window.__ready && window.__collect) return window.__collect(id);
    if (pass.stamps.includes(id)) return false;
    pass.stamps.push(id);
    savePass();
    renderStamps();
    return true;
  }

  let pending = null;
  function goTo(area) {
    if (area && !window.__ready) stamp(area.id);
    focusName = area ? area.name : '';
    pending = { area, withPath: false };
    if (window.__focusArea) window.__focusArea(area);
    renderMap();
  }

  const guide = window.OF_GUIDE || { entrance: '', rooms: [] };
  const events = window.OF_EVENTS || [];
  window.OFGuest.init({
    areas: places(),
    events,
    rooms: guide.rooms,
    slug,
    areaByName: (name) => places().find((area) => area.name === name),
    getRoom: () => localStorage.getItem('oleander-farms-room') || '',
    setRoom(area) { localStorage.setItem('oleander-farms-room', area.id); },
    highlight() {},
    goTo,
    showEvent(ev) {
      const area = places().find((item) => item.name === ev.area);
      if (area) goTo(area, false);
      const body = document.getElementById('info-body');
      const panel = document.getElementById('info');
      if (!body || !panel || !window.OFWear) return;
      body.replaceChildren();
      window.OFWear.fill(body, ev);
      panel.classList.add('visible');
      panel.style.opacity = '1';
    },
    openPassport() {
      if (window.OFGuest && window.OFGuest.showPassport) window.OFGuest.showPassport();
    },
    toast,
    zoom() {},
    reset() {},
    clearPath() {},
    setLight() {},
    getLight: () => 'day',
    toggleSpin() {},
    spinning: () => false,
    toggleLabels() {},
    labelsOn: () => true,
    setAngle() {},
  });
  window.__shellReady = true;
  window.__pendingGo = () => pending;
  window.__clearPending = () => { pending = null; };
  window.__renderCollection = renderCollection;
  renderCollection();

  const TEXT_KEY = 'oleander-farms-text';
  const MAP_KEY = 'oleander-farms-simple-map';
  let failed = false;
  let map2d = localStorage.getItem(MAP_KEY) === '1' || params.get('map') === '2d';
  function applyText(size) {
    document.documentElement.classList.toggle('text-large', size === 'large');
  }
  applyText(localStorage.getItem(TEXT_KEY) === 'large' ? 'large' : 'normal');
  window.OF_PREFS = {
    text: () => (document.documentElement.classList.contains('text-large') ? 'large' : 'normal'),
    setText(size) {
      const next = size === 'large' ? 'large' : 'normal';
      try { localStorage.setItem(TEXT_KEY, next); } catch { /* ignore */ }
      applyText(next);
    },
    map2d: () => map2d,
    setMap2d(on) {
      map2d = !!on;
      try { localStorage.setItem(MAP_KEY, map2d ? '1' : '0'); } catch { /* ignore */ }
      if (map2d) document.body.classList.add('map-simple');
      else document.body.classList.remove('map-simple');
      updateMapChrome();
    },
  };
  if (map2d) document.body.classList.add('map-simple');

  function fitChrome() {
    const top = document.getElementById('top');
    const dock = document.getElementById('dock');
    if (top) document.documentElement.style.setProperty('--chrome-top', top.offsetHeight + 'px');
    if (dock) document.documentElement.style.setProperty('--chrome-dock', dock.offsetHeight + 'px');
  }
  window.__fitChrome = fitChrome;
  fitChrome();
  addEventListener('resize', fitChrome);

  const mapRoot = document.getElementById('map-2d');
  const MAP_PINS = ['Central Lawn', 'The Lake Side', 'Hill Top', 'The Business Centre', 'Rose Garden Residence'];
  let focusName = '';

  window.__markFocus = (area) => {
    focusName = area ? area.name : '';
    renderMap();
  };

  function mapStatus() {
    if (map2d) return t('load.simple');
    if (failed) return t('load.fail');
    if (!window.__ready) return t('load.title') + ' ' + t('load.note');
    return '';
  }
  function renderMap() {
    if (!mapRoot) return;
    const status = document.createElement('p');
    status.className = 'map-status';
    status.textContent = mapStatus();
    const frame = document.createElement('div');
    frame.className = 'map-frame';
    const spots = places();
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    spots.forEach((area) => {
      minX = Math.min(minX, area.x); maxX = Math.max(maxX, area.x);
      minZ = Math.min(minZ, area.z); maxZ = Math.max(maxZ, area.z);
    });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'map-svg');
    const lake = spots.find((area) => area.name === 'Lake');
    if (lake) {
      const ellipse = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
      const px = ((lake.x - minX) / (maxX - minX || 1)) * 84 + 8;
      const py = ((lake.z - minZ) / (maxZ - minZ || 1)) * 84 + 8;
      ellipse.setAttribute('cx', px);
      ellipse.setAttribute('cy', py);
      ellipse.setAttribute('rx', '10');
      ellipse.setAttribute('ry', '7');
      ellipse.setAttribute('class', 'map-lake');
      svg.append(ellipse);
    }
    frame.append(svg);
    const pins = [];
    MAP_PINS.forEach((name) => {
      const area = spots.find((item) => item.name === name);
      if (!area) return;
      pins.push({
        area,
        name,
        x: ((area.x - minX) / (maxX - minX || 1)) * 72 + 14,
        y: ((area.z - minZ) / (maxZ - minZ || 1)) * 70 + 12,
      });
    });
    function tooClose(a, b) {
      return Math.abs(a.x - b.x) < 36 && Math.abs(a.y - b.y) < 18;
    }
    for (let pass = 0; pass < 24; pass++) {
      let moved = false;
      for (let i = 0; i < pins.length; i++) {
        for (let j = 0; j < i; j++) {
          const a = pins[i];
          const b = pins[j];
          if (!tooClose(a, b)) continue;
          moved = true;
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          if (Math.abs(dx) >= Math.abs(dy)) a.x = Math.max(16, Math.min(84, a.x + (dx >= 0 ? 12 : -12)));
          else a.y = Math.max(12, Math.min(88, a.y + (dy >= 0 ? 12 : -12)));
        }
      }
      if (!moved) break;
    }
    pins.forEach((pin) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-pin' + (focusName === pin.name ? ' on' : '');
      btn.textContent = placeLabel(pin.name);
      btn.style.left = pin.x + '%';
      btn.style.top = pin.y + '%';
      btn.addEventListener('click', () => {
        if (window.OFGuest) window.OFGuest.go(pin.area, true);
      });
      frame.append(btn);
    });
    const all = document.createElement('h3');
    all.className = 'guest-title';
    all.textContent = t('map.all');
    const list = document.createElement('div');
    spots.forEach((area) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice';
      const text = document.createElement('span');
      text.className = 'choice-text';
      text.append(Object.assign(document.createElement('span'), { className: 'choice-title', textContent: placeLabel(area.name) }));
      const meta = document.createElement('span');
      meta.className = 'choice-meta';
      meta.textContent = placeSubtitle(area);
      text.append(meta);
      btn.append(text);
      btn.addEventListener('click', () => {
        if (window.OFGuest) window.OFGuest.go(area, true);
      });
      list.append(btn);
    });
    const loading = document.getElementById('loading');
    if (loading) frame.append(loading);
    mapRoot.replaceChildren(status, frame, all, list);
  }
  window.__renderMap = renderMap;
  renderMap();

  let sceneStarted = false;
  let loadTimer = 0;
  function updateMapChrome() {
    const mapOn = document.body.classList.contains('view-map');
    // Three.js, the heightfield, and the satellite stay off the schedule.
    // They start the first time the venue map is actually on screen.
    if (mapOn && !map2d && !failed && !sceneStarted) load3d();
    const twoD = map2d || failed || !window.__ready;
    const three = mapOn && !!window.__ready && !map2d && !failed;
    document.body.classList.toggle('show-2d', mapOn && twoD);
    document.body.classList.toggle('view-3d', three);
    if (mapRoot) mapRoot.hidden = !(mapOn && twoD);
    const loading = document.getElementById('loading');
    if (loading) loading.hidden = !(mapOn && !window.__ready && !failed && !map2d);
    const zoom = document.getElementById('zoom-tools');
    if (zoom) zoom.hidden = !three;
    const locateBtn = document.getElementById('locate-btn');
    if (locateBtn) locateBtn.hidden = !three;
    if (!mapOn && window.__stopLocate) window.__stopLocate();
    if (three && window.__poke) window.__poke();
    const loadingTitle = document.getElementById('loading-title');
    if (loadingTitle) loadingTitle.textContent = t('load.title');
    const loadingNote = document.getElementById('loading-note');
    if (loadingNote) loadingNote.textContent = t('load.note');
    fitChrome();
  }
  window.__updateMapChrome = updateMapChrome;
  window.__hideFlat = () => updateMapChrome();
  window.__failFlat = () => {
    failed = true;
    document.body.classList.add('map-failed');
    document.body.classList.remove('map-loading');
    updateMapChrome();
    renderMap();
  };
  window.__mapReady = () => {
    clearTimeout(loadTimer);
    failed = false;
    document.body.classList.remove('map-loading', 'map-failed');
    updateMapChrome();
    renderMap();
  };

  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');
  function hideResults() { if (searchResults) searchResults.hidden = true; }
  function runSearch() {
    if (!searchResults || !searchInput) return;
    const q = searchInput.value.trim().toLowerCase();
    searchResults.replaceChildren();
    if (!q) { searchResults.hidden = true; return; }
    const hits = [];
    events.forEach((ev) => {
      const label = eventLabel(ev);
      if ((label + ' ' + ev.name + ' ' + ev.area).toLowerCase().includes(q)) hits.push({ kind: 'event', ev, label });
    });
    places().forEach((area) => {
      const label = placeLabel(area.name);
      if ((label + ' ' + area.name).toLowerCase().includes(q)) hits.push({ kind: 'place', area, label });
    });
    if (!hits.length) {
      const empty = document.createElement('p');
      empty.className = 'sheet-note';
      empty.textContent = t('search.empty');
      searchResults.append(empty);
    }
    function shortDay(ev) {
      const dec11 = ev.id === 'haldi-ka-mela' || ev.id === 'the-grand-glitz';
      return t(dec11 ? 'day.11' : 'day.12');
    }
    hits.slice(0, 8).forEach((hit) => {
      const row = document.createElement('div');
      row.className = 'search-hit';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice';
      const text = document.createElement('span');
      text.className = 'choice-text';
      const title = document.createElement('span');
      title.className = 'choice-title';
      title.textContent = hit.label;
      const meta = document.createElement('span');
      meta.className = 'choice-meta';
      if (hit.ev) meta.textContent = [shortDay(hit.ev), hit.ev.area ? placeLabel(hit.ev.area) : ''].filter(Boolean).join(' · ');
      else meta.textContent = placeSubtitle(hit.area);
      text.append(title, meta);
      btn.append(text);
      btn.addEventListener('click', () => {
        hideResults();
        document.body.classList.remove('search-open');
        searchInput.value = '';
        const area = hit.area || (hit.ev && places().find((item) => item.name === hit.ev.area));
        if (area && window.OFGuest) window.OFGuest.go(area);
        else if (hit.ev && window.OFGuest) window.OFGuest.show(hit.ev);
      });
      row.append(btn);
      searchResults.append(row);
    });
    searchResults.hidden = false;
    fitChrome();
  }
  if (searchInput) {
    searchInput.addEventListener('input', runSearch);
    searchInput.addEventListener('focus', runSearch);
    document.addEventListener('click', (e) => {
      if (e.target.closest('#search-wrap') || e.target.closest('#search-open')) return;
      hideResults();
      document.body.classList.remove('search-open');
    });
    document.getElementById('search-open')?.addEventListener('click', () => {
      document.body.classList.add('search-open');
      if (searchInput) searchInput.focus();
      runSearch();
    });
  }

  const passportName = document.getElementById('passport-name');
  if (passportName && !passportName.dataset.bound) {
    passportName.dataset.bound = '1';
    passportName.addEventListener('change', () => {
      pass.name = String(passportName.value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
      savePass();
      if (window.OFPassport) window.OFPassport.setName(pass.name);
    });
  }

  document.getElementById('tv-exit')?.addEventListener('click', () => {
    document.body.classList.remove('tv');
    window.dispatchEvent(new Event('of-tv'));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('tv')) {
      document.body.classList.remove('tv');
      window.dispatchEvent(new Event('of-tv'));
    }
  });
  if (window.OF_FLAGS && window.OF_FLAGS.get('tv') && params.get('tv') === '1') {
    document.body.classList.add('tv');
  }
  window.addEventListener('of-flags', (e) => {
    if (e.detail && e.detail.name === 'tv' && !e.detail.value) document.body.classList.remove('tv');
    renderCollection();
  });

  if (params.get('debug') === '1' && params.get('flags') === '1') document.getElementById('settings-btn')?.click();

  window.OFLoadPhotos = function (cb) {
    if (window.OFPhotos) { if (cb) cb(); return; }
    const script = document.createElement('script');
    script.src = '/map/js/photos.js';
    script.onload = () => { if (cb) cb(); };
    script.onerror = () => { if (cb) cb(); };
    document.body.append(script);
  };

  function webglOk() {
    if (params.get('webgl') === '0' || params.get('scene') === '0') return false;
    try {
      const canvas = document.createElement('canvas');
      return !!(canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'));
    } catch { return false; }
  }
  function load3d() {
    if (sceneStarted || map2d) return;
    if (!webglOk()) { window.__failFlat(); return; }
    sceneStarted = true;
    document.body.classList.add('map-loading');
    updateMapChrome();
    loadTimer = setTimeout(() => {
      if (!window.__ready) window.__failFlat();
    }, 20000);
    const data = document.createElement('script');
    data.src = '/map/js/data.js';
    data.onload = () => {
      const app = document.createElement('script');
      app.type = 'module';
      app.src = '/map/js/app.js';
      app.onerror = () => { if (window.__failFlat) window.__failFlat(); };
      document.body.append(app);
    };
    data.onerror = () => { if (window.__failFlat) window.__failFlat(); };
    document.body.append(data);
  }
  window.addEventListener('error', (e) => {
    const file = String(e.filename || '');
    const message = String(e.message || '');
    if (file.includes('app.js') || /webgl/i.test(message)) window.__failFlat();
  });
  function hashTab() {
    const hash = String(location.hash || '').replace(/^#/, '').toLowerCase();
    if (hash === 'schedule' || hash === 'photos' || hash === 'settings' || hash === 'map') return hash;
    return '';
  }
  function openTab(name) {
    if (!window.OFGuest) return;
    if (name === 'photos' || name === 'schedule' || name === 'settings') window.OFGuest.open(name);
    else window.OFGuest.map();
  }
  openTab(hashTab() || params.get('tab') || 'map');
  window.addEventListener('hashchange', () => openTab(hashTab() || 'map'));
  requestAnimationFrame(fitChrome);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/map/sw.js', { scope: '/map/' }).catch(() => {});
    });
  }
})();
