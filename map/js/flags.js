// One place for feature defaults. Preview keeps the six guest features on.
// Lite mode stays off unless the phone looks slow, the URL says so, or someone switches it on.
// Stored shape: { values: {diorama:true, ...}, explicit: {lite:true} }
(function () {
  const KEY = 'oleander-farms-flags-v1';
  const DEFAULTS = {
    diorama: true,
    motion: true,
    eggs: true,
    search: true,
    collection: true,
    tv: true,
    lite: false,
  };
  const NAMES = Object.keys(DEFAULTS);
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { saved = {}; }
  const explicit = saved.explicit && typeof saved.explicit === 'object' ? saved.explicit : {};
  const values = Object.assign({}, DEFAULTS);
  if (saved.values && typeof saved.values === 'object') {
    NAMES.forEach((name) => {
      if (typeof saved.values[name] === 'boolean' && explicit[name]) values[name] = saved.values[name];
    });
  }
  const params = new URLSearchParams(location.search);
  NAMES.forEach((name) => {
    if (!params.has(name)) return;
    const raw = params.get(name);
    values[name] = raw !== '0' && raw !== 'false' && raw !== 'off';
    explicit[name] = true;
  });

  function deviceLooksSlow() {
    const net = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (net) {
      if (net.saveData) return true;
      const kind = String(net.effectiveType || '');
      if (kind === 'slow-2g' || kind === '2g' || kind === '3g') return true;
    }
    if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory > 0 && navigator.deviceMemory <= 2) return true;
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 2) return true;
    return false;
  }
  if (!explicit.lite && deviceLooksSlow()) values.lite = true;

  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify({ values, explicit })); } catch { /* private mode */ }
  }
  if (NAMES.some((name) => params.has(name))) persist();

  function paint() {
    const root = document.documentElement;
    NAMES.forEach((name) => root.classList.toggle('flag-' + name, !!values[name]));
    root.classList.toggle('lite', !!values.lite);
  }
  function emit(name) {
    paint();
    window.dispatchEvent(new CustomEvent('of-flags', { detail: { name, value: values[name], all: Object.assign({}, values) } }));
  }
  function set(name, value) {
    if (!DEFAULTS.hasOwnProperty(name)) return;
    values[name] = !!value;
    explicit[name] = true;
    persist();
    emit(name);
  }
  // Low frame rate may turn lite on. A switch the guest touched wins.
  function autoLite(on) {
    if (explicit.lite) return;
    if (values.lite === !!on) return;
    values.lite = !!on;
    emit('lite');
  }
  paint();
  window.OF_FLAGS = {
    defaults: DEFAULTS,
    names: NAMES,
    get: (name) => !!values[name],
    set,
    autoLite,
    explicit: (name) => !!explicit[name],
    all: () => Object.assign({}, values),
  };
})();
