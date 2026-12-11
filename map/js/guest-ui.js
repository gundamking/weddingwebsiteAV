// Bottom bar and the sheets it opens. Camera work is done by OFView from app.js.
(function () {
  const ROOM_KEY = 'oleander-farms-room';
  let ctx = null;
  let openId = '';
  let photoTab = 'photos';
  let bound = false;
  let returnTo = '';

  function t(key) { return window.OF_t ? window.OF_t(key) : key; }
  function lang() { return window.OF_lang ? window.OF_lang() : 'en'; }
  function debugOn() {
    return new URLSearchParams(location.search).get('debug') === '1';
  }

  function placeName(full) {
    if (!full) return '';
    if (lang() !== 'en' && ctx && ctx.slug) {
      const key = 'place.' + ctx.slug(full);
      const hit = t(key);
      if (hit !== key) return hit;
    }
    return full;
  }
  function eventField(ev, field) {
    if (lang() !== 'en') {
      const hit = t('event.' + ev.id + '.' + (field === 'description' ? 'desc' : field));
      if (!hit.startsWith('event.')) return hit;
    }
    return ev[field] || '';
  }
  function attireField(ev, field) {
    const en = ev.attire && ev.attire[field] ? ev.attire[field] : '';
    if (!en || lang() === 'en') return en;
    const key = 'event.' + ev.id + '.' + field;
    const hit = t(key);
    return hit === key ? en : hit;
  }
  function attireLines(ev, group) {
    const en = (ev.attire && ev.attire[group]) || [];
    if (lang() === 'en') return en.slice();
    return en.map((line, i) => {
      const key = 'event.' + ev.id + '.' + group + '.' + i;
      const hit = t(key);
      return hit === key ? line : hit;
    });
  }
  function listBlock(heading, lines) {
    const block = el('div', 'wear-group');
    block.append(el('h4', '', heading));
    const ul = el('ul', 'wear-list');
    lines.forEach((line) => ul.append(el('li', '', line)));
    block.append(ul);
    return block;
  }
  function fillAttire(parent, ev) {
    const vibe = attireField(ev, 'vibe');
    const men = attireLines(ev, 'men');
    const women = attireLines(ev, 'women');
    if (!vibe && !men.length && !women.length) return;
    if (vibe) parent.append(el('p', 'wear-vibe', vibe));
    const avoid = attireField(ev, 'avoid');
    if (avoid) parent.append(el('p', 'wear-avoid', avoid));
    const cols = el('div', 'wear-cols');
    if (men.length) cols.append(listBlock(t('wear.men'), men));
    if (women.length) cols.append(listBlock(t('wear.women'), women));
    parent.append(cols);
  }
  function syncInfoScroll() {
    const body = document.getElementById('info-body');
    const panel = document.getElementById('info');
    if (!body || !panel) return;
    const overflow = body.scrollHeight - body.clientHeight > 16;
    const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 16;
    panel.classList.toggle('can-scroll', overflow && !atEnd);
  }
  function fill(body, ev) {
    body.append(el('b', '', eventField(ev, 'name')));
    const when = [eventField(ev, 'day'), eventField(ev, 'time')].filter(Boolean).join(' · ');
    if (when) body.append(el('div', 'event-when', when));
    const area = ctx && ctx.areaByName ? ctx.areaByName(ev.area) : null;
    if (ev.area) {
      const where = el('button', 'event-where', placeName(ev.area));
      where.type = 'button';
      if (area) where.addEventListener('click', () => direct(area));
      body.append(where);
    }
    const block = el('section', 'wear-block');
    block.append(el('div', 'wear-label', t('wear.title')));
    fillAttire(block, ev);
    body.append(block);
    const desc = eventField(ev, 'description');
    if (desc) body.append(el('p', 'event-desc', desc));
    requestAnimationFrame(syncInfoScroll);
  }

  function icon(name) {
    const common = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    const paths = {
      schedule: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>',
      map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
      there: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.2"/>',
      room: '<path d="M4 11.5 12 5l8 6.5"/><path d="M7 10.5V19h10v-8.5"/>',
      photos: '<rect x="4" y="6" width="16" height="13" rx="2"/><circle cx="12" cy="12.5" r="3"/><path d="M9 6l1.2-2h3.6L15 6"/>',
      people: '<circle cx="9" cy="8" r="2.2"/><path d="M4.8 18c.5-2.5 2.3-3.8 4.2-3.8s3.7 1.3 4.2 3.8"/><circle cx="16" cy="9" r="1.7"/><path d="M14.5 18c.3-1.6 1.4-2.6 2.8-2.6 1.5 0 2.6 1 3 2.6"/>',
      passport: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="11" r="2.4"/>',
      wa: '<path d="M12 20.2a8 8 0 0 1-3.7-.9L4 20.4l1.1-4.1A8 8 0 1 1 12 20.2z"/>',
      gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
    };
    return '<svg ' + common + '>' + (paths[name] || paths.photos) + '</svg>';
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function clearInfoDom() {
    document.body.classList.remove('detail-open');
    const info = document.getElementById('info');
    const body = document.getElementById('info-body');
    if (body) body.replaceChildren();
    if (!info) return;
    info.classList.remove('visible');
    info.classList.remove('can-scroll');
    info.style.opacity = '0';
  }
  function hideCard() {
    if (window.__clearInfo) window.__clearInfo();
    else clearInfoDom();
  }
  function closePanel() {
    openId = '';
    const panel = document.getElementById('panel');
    if (panel) panel.hidden = true;
    document.body.classList.remove('view-sheet');
  }
  function setDock(id) {
    document.querySelectorAll('#dock button').forEach((btn) => {
      const on = btn.dataset.panel === id;
      btn.classList.toggle('on', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
  }
  function chromeSync() {
    if (window.__updateMapChrome) window.__updateMapChrome();
    if (window.__fitChrome) window.__fitChrome();
  }

  function showMap() {
    hideCard();
    closePanel();
    document.body.classList.add('view-map');
    document.body.classList.remove('view-sheet');
    setDock('map');
    if (window.__renderMap) window.__renderMap();
    chromeSync();
  }

  function openPanel(id) {
    hideCard();
    openId = id;
    document.body.classList.remove('view-map');
    document.body.classList.add('view-sheet');
    setDock(id);
    const panel = document.getElementById('panel');
    const title = document.getElementById('panel-title');
    const body = document.getElementById('panel-body');
    if (!panel || !body) return;
    const titles = {
      settings: 'settings.title',
      photos: 'photos.title',
      schedule: 'schedule.title',
    };
    title.textContent = t(titles[id] || 'schedule.title');
    body.replaceChildren();
    if (id === 'schedule') renderSchedule(body);
    else if (id === 'photos') renderPhotos(body);
    else if (id === 'settings') renderSettings(body);
    panel.hidden = false;
    syncHomeClose();
    const close = document.getElementById('panel-close');
    if (close && !close.hidden) close.focus();
    chromeSync();
  }

  function syncHomeClose() {
    const close = document.getElementById('panel-close');
    const home = openId === 'schedule' && matchMedia('(max-width: 800px)').matches;
    if (close) close.hidden = home;
  }

  function direct(area) {
    if (!area) return;
    returnTo = '';
    hideCard();
    showMap();
    if (ctx && ctx.goTo) ctx.goTo(area, false);
  }

  function dismiss(restore) {
    const back = restore ? returnTo : '';
    returnTo = '';
    hideCard();
    if (back === 'map') showMap();
    else if (back === 'schedule' || back === 'photos' || back === 'settings') openPanel(back);
  }

  function noteDetail() {
    const on = document.querySelector('#dock button.on');
    returnTo = on && on.dataset.panel ? on.dataset.panel : 'map';
    if (returnTo !== 'map') closePanel();
    document.body.classList.add('detail-open');
    const results = document.getElementById('search-results');
    if (results) results.hidden = true;
    chromeSync();
  }

  function rowButton(title, meta, onClick, badge) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'choice';
    const text = el('span', 'choice-text');
    text.append(el('span', 'choice-title', title));
    if (meta) text.append(el('span', 'choice-meta', meta));
    btn.append(text);
    if (badge) btn.append(el('span', 'badge ' + badge.kind, badge.text));
    btn.addEventListener('click', onClick);
    return btn;
  }

  function renderHero(body) {
    const marks = window.OFSchedule ? window.OFSchedule.marks(ctx.events, Date.now()) : {};
    const ev = (marks && marks.now) || (marks && marks.next);
    if (!ev) return;
    const card = el('article', 'hero');
    card.append(el('div', 'hero-kicker', marks.now ? t('schedule.now') : t('schedule.next')));
    card.append(el('h3', 'hero-name', eventField(ev, 'name')));
    const when = [eventField(ev, 'day'), eventField(ev, 'time'), ev.area ? placeName(ev.area) : ''].filter(Boolean).join(' · ');
    if (when) card.append(el('p', 'hero-meta', when));
    const vibe = attireField(ev, 'vibe');
    if (vibe) card.append(el('p', 'hero-wear', t('wear.title') + ': ' + vibe));
    const avoid = attireField(ev, 'avoid');
    if (avoid) card.append(el('p', 'hero-avoid', avoid));
    const area = ctx.areaByName(ev.area);
    if (area) {
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.addEventListener('click', () => direct(area));
    }
    body.append(card);
  }

  function renderSchedule(body) {
    renderHero(body);
    body.append(el('p', 'sheet-note', t('schedule.note')));
    const marks = window.OFSchedule ? window.OFSchedule.marks(ctx.events, Date.now()) : {};
    ctx.events.forEach((ev) => {
      const area = ctx.areaByName(ev.area);
      const when = [eventField(ev, 'day'), eventField(ev, 'time'), area ? placeName(ev.area) : ''].filter(Boolean).join(' · ');
      let badge = null;
      if (marks.now && marks.now.id === ev.id) badge = { kind: 'now', text: t('schedule.now') };
      else if (marks.next && marks.next.id === ev.id) badge = { kind: 'next', text: t('schedule.next') };
      const btn = rowButton(eventField(ev, 'name'), when, () => {
        if (area) direct(area);
      }, badge);
      const text = btn.querySelector('.choice-text');
      const vibe = attireField(ev, 'vibe');
      if (vibe && text) text.append(el('span', 'choice-attire', vibe));
      const avoid = attireField(ev, 'avoid');
      if (avoid && text) text.append(el('span', 'choice-avoid', avoid));
      body.append(btn);
    });
  }

  function parkPassport() {
    const mount = document.getElementById('passport-mount');
    if (!mount) return;
    mount.hidden = true;
    if (mount.parentElement !== document.body) document.body.append(mount);
  }
  function showPassportPane(slot) {
    parkPassport();
    const mount = document.getElementById('passport-mount');
    if (!mount) return;
    mount.hidden = false;
    slot.replaceChildren(mount);
    if (window.__refreshPassport) window.__refreshPassport();
  }
  function showPhotoHome(slot) {
    parkPassport();
    if (!window.OFPhotos && window.OFLoadPhotos && !showPhotoHome.loading) {
      showPhotoHome.loading = true;
      window.OFLoadPhotos(() => {
        showPhotoHome.loading = false;
        if (openId === 'photos' && photoTab === 'photos') showPhotoHome(slot);
      });
    }
    const actions = el('div', 'photo-home');
    const add = el('button', 'big-action', t('photos.add'));
    add.type = 'button';
    add.innerHTML = icon('photos') + '<span></span>';
    add.querySelector('span').textContent = t('photos.add');
    const see = el('button', 'big-action', t('photos.everyone'));
    see.type = 'button';
    see.innerHTML = icon('people') + '<span></span>';
    see.querySelector('span').textContent = t('photos.everyone');
    actions.append(add, see);
    const albums = el('div', 'photo-slot');
    slot.replaceChildren(actions, albums);
    add.addEventListener('click', () => pickAlbum(albums, true));
    see.addEventListener('click', () => pickAlbum(albums, false));
  }
  function renderPhotos(body) {
    const slot = el('div', 'photo-pane');
    const foot = el('div', 'passport-entry');
    body.append(slot, foot);
    function fillFoot() {
      foot.hidden = false;
      foot.replaceChildren();
      foot.append(el('p', 'sheet-note passport-quiet', t('passport.quiet')));
      const pass = el('button', 'text-link', t('passport.open'));
      pass.type = 'button';
      pass.addEventListener('click', showPass);
      foot.append(pass);
    }
    function showPhotos() {
      photoTab = 'photos';
      const title = document.getElementById('panel-title');
      if (title) title.textContent = t('photos.title');
      showPhotoHome(slot);
      fillFoot();
    }
    function showPass() {
      photoTab = 'passport';
      foot.hidden = true;
      const back = el('button', 'text-link', t('passport.back'));
      back.type = 'button';
      back.addEventListener('click', showPhotos);
      const holder = el('div', 'passport-holder');
      slot.replaceChildren(back, holder);
      showPassportPane(holder);
      const title = document.getElementById('panel-title');
      if (title) title.textContent = t('passport.title');
    }
    if (photoTab === 'passport') showPass();
    else showPhotos();
  }

  function pickAlbum(slot, upload) {
    slot.replaceChildren();
    slot.append(el('p', 'sheet-note', t('photos.pick')));
    const albums = ctx.events.map((ev) => ({ id: ev.id, name: eventField(ev, 'name') }));
    ctx.areas.forEach((area) => albums.push({ id: area.albumId, name: placeName(area.name) }));
    albums.forEach((album) => {
      slot.append(rowButton(album.name, '', () => {
        slot.replaceChildren();
        if (window.OFPhotos) window.OFPhotos.mount(slot, album.id, { upload });
        else slot.append(el('p', 'sheet-note', t('photos.offline')));
      }));
    });
  }

  function switchRow(label, on, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'switch-row';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const name = el('span', '', label);
    const pill = el('span', 'switch' + (on ? ' on' : ''), on ? t('settings.on') : t('settings.off'));
    btn.append(name, pill);
    btn.addEventListener('click', onClick);
    return btn;
  }

  function renderSettings(body) {
    body.replaceChildren();
    body.append(el('h3', 'guest-title', t('settings.size')));
    const sizes = el('div', 'seg two');
    const current = window.OF_PREFS && window.OF_PREFS.text ? window.OF_PREFS.text() : 'normal';
    [['normal', 'settings.normal'], ['large', 'settings.large']].forEach(([id, key]) => {
      const b = el('button', 'seg-btn' + (current === id ? ' on' : ''), t(key));
      b.type = 'button';
      b.addEventListener('click', () => {
        if (window.OF_PREFS) window.OF_PREFS.setText(id);
        renderSettings(body);
        chromeSync();
      });
      sizes.append(b);
    });
    body.append(sizes);
    body.append(el('h3', 'guest-title', t('settings.map2d')));
    const mapOn = window.OF_PREFS && window.OF_PREFS.map2d ? window.OF_PREFS.map2d() : false;
    body.append(switchRow(t('settings.map2d'), mapOn, () => {
      if (window.OF_PREFS) window.OF_PREFS.setMap2d(!window.OF_PREFS.map2d());
      renderSettings(body);
    }));
    const aboutRow = document.createElement('button');
    aboutRow.type = 'button';
    aboutRow.className = 'switch-row';
    aboutRow.textContent = t('settings.about');
    aboutRow.setAttribute('aria-expanded', 'false');
    const about = el('p', 'sheet-note');
    about.hidden = true;
    const link = document.createElement('a');
    link.href = 'https://www.esri.com/';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = t('settings.powered');
    about.append(link, document.createTextNode(' ' + t('settings.credits')));
    aboutRow.addEventListener('click', () => {
      about.hidden = !about.hidden;
      aboutRow.setAttribute('aria-expanded', about.hidden ? 'false' : 'true');
    });
    body.append(aboutRow, about);
    if (!debugOn() || !window.OF_FLAGS) return;
    body.append(el('h3', 'guest-title', t('flags.title')));
    body.append(el('p', 'sheet-note', t('flags.note')));
    window.OF_FLAGS.names.forEach((id) => {
      const on = window.OF_FLAGS.get(id);
      body.append(switchRow(t('flags.' + id), on, () => {
        window.OF_FLAGS.set(id, !window.OF_FLAGS.get(id));
        renderSettings(body);
      }));
    });
    body.append(el('p', 'sheet-note', t('flags.liteNote')));
    if (ctx && ctx.getLight) {
      body.append(el('h3', 'guest-title', t('settings.light')));
      const light = el('div', 'seg');
      [['day', 'settings.day'], ['golden', 'settings.golden'], ['night', 'settings.night']].forEach(([id, key]) => {
        const b = el('button', 'seg-btn' + (ctx.getLight() === id ? ' on' : ''), t(key));
        b.type = 'button';
        b.addEventListener('click', () => { ctx.setLight(id); renderSettings(body); });
        light.append(b);
      });
      body.append(light);
    }
  }

  function bindChrome() {
    if (bound) return;
    bound = true;
    const wa = document.getElementById('wa-share');
    if (wa && !wa.querySelector('svg')) wa.insertAdjacentHTML('afterbegin', icon('wa'));
    const settingsBtn = document.getElementById('settings-btn');
    if (settingsBtn && !settingsBtn.querySelector('svg')) settingsBtn.insertAdjacentHTML('afterbegin', icon('gear'));
    document.querySelectorAll('#dock button').forEach((btn) => {
      if (!btn.querySelector('svg')) btn.insertAdjacentHTML('afterbegin', icon(btn.dataset.panel));
    });
    document.getElementById('dock').addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      const id = btn.dataset.panel;
      if (id === 'map') { returnTo = ''; showMap(); return; }
      if (id === 'photos') photoTab = 'photos';
      openPanel(id);
    });
    document.getElementById('panel-close').addEventListener('click', () => {
      returnTo = '';
      closePanel();
      showMap();
    });
    document.getElementById('lang-picker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-lang]');
      if (!btn) return;
      hideCard();
      window.OF_setLang(btn.getAttribute('data-lang'));
    });
    const infoBody = document.getElementById('info-body');
    if (infoBody) infoBody.addEventListener('scroll', syncInfoScroll, { passive: true });
    const infoClose = document.getElementById('info-close');
    if (infoClose) infoClose.addEventListener('click', () => dismiss(true));
    document.getElementById('wa-share').addEventListener('click', () => {
      const page = location.href.split('#')[0];
      const href = 'https://wa.me/?text=' + encodeURIComponent(t('share.text') + ' ' + page);
      window.open(href, '_blank', 'noopener,noreferrer');
    });
    document.getElementById('settings-btn').addEventListener('click', () => openPanel('settings'));
    const zoomIn = document.getElementById('zoom-in');
    const zoomOut = document.getElementById('zoom-out');
    const reset = document.getElementById('view-reset');
    if (zoomIn) zoomIn.addEventListener('click', () => ctx && ctx.zoom && ctx.zoom(-1));
    if (zoomOut) zoomOut.addEventListener('click', () => ctx && ctx.zoom && ctx.zoom(1));
    if (reset) reset.addEventListener('click', () => { if (!ctx) return; ctx.clearPath(); ctx.reset(); });
    addEventListener('resize', syncHomeClose);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const info = document.getElementById('info');
      if (info && info.classList.contains('visible')) { dismiss(true); return; }
      if (openId) { returnTo = ''; closePanel(); showMap(); }
      if (document.body.classList.contains('tv')) {
        document.body.classList.remove('tv');
        window.dispatchEvent(new Event('of-tv'));
      }
    });
    if (window.OF_applyI18n) window.OF_applyI18n();
  }

  window.OFWear = { fill, text: attireField, syncScroll: syncInfoScroll, hideCard };
  window.OFGuest = {
    init(next) {
      ctx = next;
      bindChrome();
      const saved = ctx.getRoom();
      if (saved && ctx.highlight) {
        const area = ctx.areas.find((a) => a.id === saved);
        if (area) ctx.highlight(area);
      }
    },
    open: openPanel,
    map: showMap,
    direct,
    dismiss,
    noteDetail,
    go(area) { direct(area); },
    show(ev) {
      returnTo = document.body.classList.contains('view-map') ? 'map' : (openId || 'schedule');
      if (returnTo !== 'map') closePanel();
      document.body.classList.add('detail-open');
      if (ctx && ctx.showEvent) ctx.showEvent(ev);
    },
    showPassport() {
      photoTab = 'passport';
      openPanel('photos');
    },
    refresh() {
      if (window.OF_applyI18n) window.OF_applyI18n();
      if (window.__syncWalkButton) window.__syncWalkButton();
      if (window.__renderCollection) window.__renderCollection();
      if (window.__renderMap) window.__renderMap();
      if (openId) openPanel(openId);
    },
    close: closePanel,
  };
})();
