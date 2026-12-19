// Kyoob: save slots, backups and tab ownership. No game rules here; the sim does serialize/deserialize.
// Pure apart from the storage object and the channel passed in, so node tests can drive it.
//
// Rules:
// - Two rotating slots (A, B), each with its write time. Load the newest slot that loads.
// - A slot that holds a save from a NEWER app version is never written over: saving stops
//   (blocked = 'newer') and one 'saveBlocked' event says so.
// - Saves that cannot be read are copied to backups; at most MAX_BACKUPS backups exist (oldest go
//   first), and the same text is never backed up twice.
// - Storage full: drop the backups, try again; if it still fails, one 'saveFailed' event.

export const MAX_BACKUPS = 2;
const SLOTS = ['A', 'B'];

// The save version without parsing 90 KB: serialize writes {"v":N,... first.
export function peekVersion(raw) {
  if (typeof raw !== 'string') return null;
  const m = /^\{"v":(\d+)/.exec(raw);
  return m ? Number(m[1]) : null;
}

// A small wrapper around localStorage (or a test double) that never throws.
export function makeStore(ls, prefix) {
  return {
    get(k) { try { return ls ? ls.getItem(prefix + k) : null; } catch { return null; } },
    // 'ok', 'quota' (storage full) or 'error'.
    set(k, v) {
      try { ls.setItem(prefix + k, v); return 'ok'; } catch (e) {
        const quota = e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
        return quota ? 'quota' : 'error';
      }
    },
    del(k) { try { ls.removeItem(prefix + k); } catch { /* ignore */ } },
    keys(start) {
      const out = [];
      try { for (let i = 0; i < ls.length; i++) { const k = ls.key(i); if (k && k.startsWith(prefix + start)) out.push(k.slice(prefix.length)); } } catch { /* ignore */ }
      return out;
    },
  };
}

// opts: { ls, prefix, serialize, deserialize, version, now, onEvent }
export function createSaves(opts) {
  const store = makeStore(opts.ls, opts.prefix);
  const now = opts.now || (() => Date.now());
  const emit = opts.onEvent || (() => {});
  const self = {
    store,
    blocked: null,       // null | 'newer' (a newer app's save is here) | 'tab' (another tab owns the saves)
    note: null,          // after load: null | 'newer' | 'broken'
    failed: false,       // the last save failed for lack of space (reported once)
    nextSlot: 'A',
    lastMs: 0,           // time of the last save in ms (for measurements)
  };

  function backups() {
    return store.keys('backup.').map((k) => ({ k, t: Number(k.split('.')[1]) || 0 })).sort((a, b) => a.t - b.t);
  }
  function prune(max) {
    const list = backups();
    while (list.length > max) store.del(list.shift().k);
  }
  // Keep a copy of a save that this version cannot use. Never twice the same text.
  function backup(raw, name) {
    const list = backups();
    if (list.some((b) => store.get(b.k) === raw)) return;
    prune(MAX_BACKUPS - 1);
    let k = `backup.${now()}.${name}`;
    while (store.get(k) !== null) k += '_';
    if (store.set(k, raw) !== 'ok') { prune(0); store.set(k, raw); }
    prune(MAX_BACKUPS);
  }
  self.backup = backup;
  self.backups = () => backups().map((b) => b.k);

  function slots() {
    return SLOTS.map((n) => ({ n, raw: store.get(`save.${n}`), t: Number(store.get(`save.${n}.t`)) || 0 })).filter((s) => s.raw);
  }
  function newerSlots() { return slots().filter((s) => (peekVersion(s.raw) ?? 0) > opts.version); }

  // Returns the loaded state or null. Sets note and blocked.
  self.load = function load() {
    self.note = null;
    if (self.blocked === 'newer') self.blocked = null;
    const list = slots().sort((a, b) => b.t - a.t);
    const newer = list.filter((s) => (peekVersion(s.raw) ?? 0) > opts.version);
    let state = null, from = null;
    for (const s of list) {
      if (newer.includes(s)) continue;
      const r = opts.deserialize(s.raw);
      if (r.ok) { state = r.state; from = s.n; break; }
    }
    if (newer.length) {
      // A newer app wrote here: never write over it. Play on read-only until the update arrives.
      self.blocked = 'newer'; self.note = 'newer';
      for (const s of newer) backup(s.raw, s.n);
    } else if (list.length && !state) {
      self.note = 'broken';
      for (const s of list) backup(s.raw, s.n);
    }
    // Write next to the slot we did not load from (keep the save we loaded as the fallback).
    self.nextSlot = from ? (from === 'A' ? 'B' : 'A') : (store.get('slot') === 'A' ? 'B' : 'A');
    return state;
  };

  // Writes the state to the next slot. Returns true when saved.
  self.save = function save(state) {
    if (self.blocked) return false;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    let text;
    try { text = opts.serialize(state); } catch { return false; }
    // Another tab or a newer app may have written a newer save since we loaded.
    if (newerSlots().length) {
      self.blocked = 'newer';
      emit({ kind: 'saveBlocked', reason: 'newer' });
      return false;
    }
    const n = self.nextSlot;
    let r = store.set(`save.${n}`, text);
    if (r !== 'ok') {
      // Storage full: backups go first, then try once more.
      prune(0);
      r = store.set(`save.${n}`, text);
    }
    if (r !== 'ok') {
      if (!self.failed) emit({ kind: 'saveFailed', reason: r });
      self.failed = true;
      return false;
    }
    self.failed = false;
    store.set(`save.${n}.t`, String(now()));
    store.set('slot', n);
    self.nextSlot = n === 'A' ? 'B' : 'A';
    if (t0) self.lastMs = performance.now() - t0;
    return true;
  };
  return self;
}

// Two tabs of the same app must not write over each other's saves. The newest tab (or the one the
// player returns to) owns the saves: it sends 'claim'; the owner saves and answers 'yielded';
// the claimer then reloads the save. A tab that yielded stops saving until it claims again.
// opts: { channel (BroadcastChannel-like or null), id, now, onYield(), onTakeover() }
export function createTabLock(opts) {
  const ch = opts.channel;
  const now = opts.now || (() => Date.now());
  const lock = { owner: true, id: opts.id, claimedAt: 0, waiting: null };
  if (!ch) return Object.assign(lock, { claim() {}, close() {} });
  ch.onmessage = (e) => {
    const m = e.data || {};
    if (m.id === lock.id) return;
    if (m.t === 'claim') {
      if (!lock.owner) return;
      // Both tabs claimed at the same moment (ours is still unanswered): the larger id keeps the saves.
      if (lock.waiting && lock.id > m.id) return;
      lock.owner = false;
      opts.onYield();
      ch.postMessage({ t: 'yielded', id: lock.id, to: m.id });
    } else if (m.t === 'yielded' && m.to === lock.id) {
      finish();
    }
  };
  function finish() {
    if (!lock.waiting) return;
    clearTimeout(lock.waiting); lock.waiting = null;
    opts.onTakeover();
  }
  // wasOwner: a tab that still owns the saves takes over at once; one that yielded reloads first.
  lock.claim = function claim() {
    lock.claimedAt = now();
    const reload = !lock.owner;
    lock.owner = true;
    ch.postMessage({ t: 'claim', id: lock.id });
    clearTimeout(lock.waiting);
    // Wait for the owner to save; with no answer (no other tab), go on after a short time.
    lock.waiting = setTimeout(() => { lock.waiting = null; if (reload) opts.onTakeover(); }, 400);
  };
  lock.close = function close() { try { ch.close(); } catch { /* ignore */ } };
  return lock;
}
