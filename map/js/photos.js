// Guest photos. Upload controls appear only when /api/health says uploads are on.
// A plain static server leaves them hidden. Every photo is stored on the
// guest's passport. Sharing into the place's gallery is a separate opt-in.
(function () {
  const ALBUM_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
  function tr(key) { return window.OF_t ? window.OF_t(key) : key; }

  function photoConfig() {
    return fetch('/api/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : {}))
      .then((data) => ({ uploads: !!(data && data.uploads) }))
      .catch(() => ({ uploads: false }));
  }

  function identity() {
    const api = window.OFPassport;
    if (!api || typeof api.identity !== 'function') return null;
    return api.identity();
  }

  function compressImage(file) {
    if (file.size > 25 * 1024 * 1024) {
      return Promise.reject(new Error(tr('photos.tooBig')));
    }
    return createImageBitmap(file).then((bitmap) => {
      const maxEdge = 1600;
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      if (bitmap.close) bitmap.close();
      const encode = (quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      let quality = 0.82;
      return encode(quality).then(function shrink(blob) {
        if (blob && blob.size > 1200000 && quality > 0.5) {
          quality = Math.round((quality - 0.1) * 10) / 10;
          return encode(quality).then(shrink);
        }
        if (!blob || blob.size > 1800000) throw new Error(tr('photos.stillBig'));
        return { blob, width, height };
      });
    }).catch((err) => {
      if (err && err.message && /too large|compressing/.test(err.message)) throw err;
      throw new Error(tr('photos.unreadable'));
    });
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function albumName(id) {
    const names = window.OFAlbumNames || {};
    return names[id] || id;
  }

  function mineSrc(id, passportId) {
    return '/api/mine/photos/' + id + '/image?passport=' + encodeURIComponent(passportId);
  }

  function openLightbox(src, caption) {
    const box = el('div', 'photo-lightbox');
    box.id = 'photo-lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', caption || tr('photos.sharedOne'));
    const img = document.createElement('img');
    img.src = src;
    img.alt = caption || tr('photos.sharedOne');
    const close = el('button', 'photo-lightbox-close', tr('close'));
    close.type = 'button';
    const dismiss = () => box.remove();
    close.addEventListener('click', dismiss);
    box.addEventListener('click', (event) => { if (event.target === box) dismiss(); });
    box.append(close, img);
    document.body.append(box);
    close.focus();
  }

  async function loadGallery(albumId) {
    const res = await fetch('/api/galleries/' + encodeURIComponent(albumId), { cache: 'no-store' });
    if (!res.ok) throw new Error(tr('photos.couldNot'));
    const data = await res.json();
    return Array.isArray(data.photos) ? data.photos : [];
  }

  async function loadMine(albumId) {
    const who = identity();
    if (!who) return [];
    const query = new URLSearchParams({ passport: who.id });
    if (albumId) query.set('album', albumId);
    const res = await fetch('/api/mine?' + query.toString(), { cache: 'no-store' });
    if (!res.ok) throw new Error(tr('photos.couldNot'));
    const data = await res.json();
    return Array.isArray(data.photos) ? data.photos : [];
  }

  async function mineAction(id, action) {
    const who = identity();
    const res = await fetch('/api/mine/photos/' + id, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passportId: who.id, action }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || tr('photos.failed'));
    return data;
  }

  function renderShared(row, photos) {
    row.replaceChildren();
    if (!photos.length) {
      row.append(el('p', 'guest-empty', tr('photos.none')));
      return;
    }
    photos.forEach((photo) => {
      const button = el('button', 'guest-thumb');
      button.type = 'button';
      const caption = photo.ownerName ? photo.ownerName : tr('photos.sharedOne');
      button.setAttribute('aria-label', caption);
      const img = document.createElement('img');
      img.alt = '';
      img.src = '/api/photos/' + photo.id;
      button.append(img);
      if (photo.ownerName) button.append(el('span', 'guest-by', photo.ownerName));
      button.addEventListener('click', () => openLightbox(img.src, caption));
      row.append(button);
    });
  }

  function renderOwn(list, photos, onChange) {
    list.replaceChildren();
    const who = identity();
    if (!who) return;
    photos.forEach((photo) => {
      const card = el('article', 'mine-card');
      const button = el('button', 'guest-thumb');
      button.type = 'button';
      button.setAttribute('aria-label', tr('photos.yours'));
      const img = document.createElement('img');
      img.alt = '';
      img.src = mineSrc(photo.id, who.id);
      button.append(img);
      button.addEventListener('click', () => openLightbox(img.src, tr('photos.yours')));
      const meta = el('div', 'mine-meta');
      if (!photo.albumId) {
        /* place name is shown by the parent when this list is for one spot */
      } else if (!list.dataset.single) {
        meta.append(el('div', 'mine-place', albumName(photo.albumId)));
      }
      const label = el('label', 'share-toggle');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !!photo.shared;
      const text = el('span', '', tr('photos.share'));
      label.append(box, text);
      box.addEventListener('change', async () => {
        box.disabled = true;
        try {
          await mineAction(photo.id, box.checked ? 'share' : 'unshare');
          if (onChange) await onChange();
        } catch (err) {
          box.checked = !box.checked;
          note(list, err.message);
        } finally {
          box.disabled = false;
        }
      });
      const del = el('button', 'guest-btn ghost', tr('photos.delete'));
      del.type = 'button';
      del.addEventListener('click', async () => {
        if (!confirm(tr('photos.deleteConfirm'))) return;
        del.disabled = true;
        try {
          await mineAction(photo.id, 'delete');
          if (onChange) await onChange();
        } catch (err) {
          note(list, err.message);
          del.disabled = false;
        }
      });
      meta.append(label);
      if (photo.shared && photo.hidden) meta.append(el('p', 'guest-note', tr('photos.hiddenNote')));
      meta.append(del);
      card.append(button, meta);
      list.append(card);
    });
  }

  function note(near, text) {
    const p = near.parentElement && near.parentElement.querySelector('.guest-note');
    if (p) p.textContent = text;
  }

  function nameField(who) {
    const wrap = el('label', 'guest-name');
    wrap.append(el('span', '', tr('photos.name')));
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 40;
    input.autocomplete = 'name';
    input.placeholder = tr('photos.namePh');
    input.value = who && who.name ? who.name : '';
    input.addEventListener('change', () => {
      if (window.OFPassport) window.OFPassport.setName(input.value.trim());
    });
    wrap.append(input);
    return { wrap, input };
  }

  async function mount(slot, albumId, opts) {
    const allowUpload = !opts || opts.upload !== false;
    const token = String((Number(slot.dataset.token) || 0) + 1);
    slot.dataset.token = token;
    slot.replaceChildren();
    if (!albumId || !ALBUM_RE.test(albumId)) return;
    const cfg = await photoConfig();
    if (slot.dataset.token !== token) return;
    if (!cfg.uploads) { slot.append(el('p', 'guest-empty', tr('photos.offline'))); return; }

    const wrap = el('section', 'guest-photos');
    wrap.append(el('h3', 'guest-title', tr('photos.shared')));
    const sharedRow = el('div', 'guest-row');
    const ownTitle = el('h3', 'guest-title', tr('photos.mine'));
    const ownList = el('div', 'mine-list');
    ownList.dataset.single = '1';
    const actions = el('div', 'guest-actions');
    const who = identity();
    const naming = nameField(who);
    const shareLabel = el('label', 'share-toggle');
    const shareBox = document.createElement('input');
    shareBox.type = 'checkbox';
    shareBox.checked = false;
    shareLabel.append(shareBox, el('span', '', tr('photos.share')));
    const hint = el('p', 'guest-hint', tr('photos.hint'));
    const cameraInput = document.createElement('input');
    cameraInput.type = 'file';
    cameraInput.accept = 'image/*';
    cameraInput.setAttribute('capture', 'user');
    cameraInput.hidden = true;
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/jpeg,image/png,image/webp,image/*';
    fileInput.hidden = true;
    const take = el('button', 'guest-btn', tr('photos.take'));
    take.type = 'button';
    const choose = el('button', 'guest-btn ghost', tr('photos.choose'));
    choose.type = 'button';
    const status = el('p', 'guest-note', '');
    take.addEventListener('click', () => cameraInput.click());
    choose.addEventListener('click', () => fileInput.click());
    actions.append(take, choose, cameraInput, fileInput);
    wrap.append(sharedRow, ownTitle, ownList);
    if (allowUpload) wrap.append(naming.wrap, shareLabel, hint, actions, status);
    else wrap.append(status);
    slot.append(wrap);

    const refresh = async () => {
      try {
        const [shared, mine] = await Promise.all([loadGallery(albumId), loadMine(albumId)]);
        if (slot.dataset.token !== token) return;
        renderShared(sharedRow, shared);
        ownTitle.hidden = mine.length === 0;
        ownList.hidden = mine.length === 0;
        renderOwn(ownList, mine, refresh);
      } catch {
        if (slot.dataset.token !== token) return;
        sharedRow.replaceChildren(el('p', 'guest-empty', tr('photos.couldNot')));
      }
    };

    async function onFile(event) {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      const current = identity();
      const name = (naming.input.value || '').trim();
      if (window.OFPassport) window.OFPassport.setName(name);
      if (!current || !name) {
        status.textContent = tr('photos.needName');
        naming.input.focus();
        return;
      }
      take.disabled = true;
      choose.disabled = true;
      status.textContent = tr('photos.preparing');
      try {
        const compressed = await compressImage(file);
        status.textContent = tr('photos.sending');
        const body = new FormData();
        body.set('album', albumId);
        body.set('ownerId', current.id);
        body.set('ownerName', name);
        body.set('share', shareBox.checked ? '1' : '0');
        body.set('width', String(compressed.width));
        body.set('height', String(compressed.height));
        body.set('image', compressed.blob, 'photo.jpg');
        const res = await fetch('/api/photos', { method: 'POST', body });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('photos.failed'));
        status.textContent = data.shared ? tr('photos.savedShared') : tr('photos.saved');
        shareBox.checked = false;
        await refresh();
        if (window.OFPassport && window.OFPassport.refreshMine) window.OFPassport.refreshMine();
      } catch (err) {
        status.textContent = err.message || tr('photos.failed');
      } finally {
        take.disabled = false;
        choose.disabled = false;
      }
    }
    cameraInput.addEventListener('change', onFile);
    fileInput.addEventListener('change', onFile);
    refresh();
  }

  async function mountMine(slot) {
    const token = String((Number(slot.dataset.token) || 0) + 1);
    slot.dataset.token = token;
    slot.replaceChildren();
    const cfg = await photoConfig();
    if (slot.dataset.token !== token || !cfg.uploads) return;
    const wrap = el('section', 'guest-photos mine-passport');
    wrap.append(el('h3', 'guest-title', tr('photos.myTitle')));
    const list = el('div', 'mine-list');
    const status = el('p', 'guest-note', '');
    wrap.append(list, status);
    slot.append(wrap);
    const refresh = async () => {
      try {
        const photos = await loadMine('');
        if (slot.dataset.token !== token) return;
        if (!photos.length) {
          list.replaceChildren(el('p', 'guest-empty', tr('photos.mineEmpty')));
          return;
        }
        renderOwn(list, photos, refresh);
      } catch (err) {
        if (slot.dataset.token !== token) return;
        status.textContent = err.message || tr('photos.couldNot');
      }
    };
    if (window.OFPassport) window.OFPassport.refreshMine = refresh;
    refresh();
  }

  window.OFPhotos = { mount, mountMine, photoConfig };
})();
