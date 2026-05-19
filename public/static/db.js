// EduMada - Base de données locale 100% hors-ligne
// Moteur principal : IndexedDB (capacité élevée, performance)
// Fallback : localStorage (si IndexedDB indisponible)
// Migration automatique depuis l'ancien localStorage si présent.
//
// ⚠️ L'API publique DB.* reste SYNCHRONE (compat avec tout le code existant).
// Les données sont chargées une seule fois au boot dans un cache mémoire,
// puis persistées en IndexedDB de façon asynchrone (debounced).

(function() {
  'use strict';

  const LS_DATA_KEY = 'edumada_db_v1';
  const LS_SETTINGS_KEY = 'edumada_settings_v1';

  const IDB_NAME = 'edumada_db';
  const IDB_VERSION = 1;
  const STORE_KV = 'kv'; // key-value store: rows {key, value}
  const KEY_DATA = 'data';
  const KEY_SETTINGS = 'settings';

  // Schéma initial — entièrement vierge
  const initialData = {
    students: [],
    teachers: [],
    classes: [],
    subjects: [],
    timetable: [],
    attendance: [],
    grades: [],
    bulletins: [],
    cashier: [],
    hr_employees: [],
    hr_tasks: [],
    hr_schedules: [],
    hr_performances: [],
    hr_activities: [],
    documents: [],
    examens: [],
    journal: [],
    counters: {
      students: 0,
      teachers: 0,
      classes: 0,
      cashier: 0,
      hr: 0,
    },
    meta: {
      schoolName: '',
      schoolYear: '',
      address: '',
      phone: '',
      email: '',
      director: '',
      logo: null,
      createdAt: Date.now(),
    }
  };

  const defaultSettings = {
    lang: 'fr',
    currency: 'Ar',
    theme: 'light',
    accentColor: '#1e40af',
    fontSize: 'normal',
    schoolLogo: null,
    notifications: true,
    aiEnabled: true,
    geminiApiKey: '',
  };

  // === IndexedDB helpers ===
  const IDB = {
    db: null,
    available: false,

    open() {
      return new Promise((resolve) => {
        if (typeof indexedDB === 'undefined') {
          this.available = false;
          return resolve(null);
        }
        try {
          const req = indexedDB.open(IDB_NAME, IDB_VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_KV)) {
              db.createObjectStore(STORE_KV, { keyPath: 'key' });
            }
          };
          req.onsuccess = (e) => {
            this.db = e.target.result;
            this.available = true;
            // Si la connexion se ferme inopinément
            this.db.onclose = () => { this.available = false; };
            this.db.onerror = (err) => console.warn('[IDB] erreur:', err);
            resolve(this.db);
          };
          req.onerror = () => {
            console.warn('[IDB] open error, fallback localStorage');
            this.available = false;
            resolve(null);
          };
          req.onblocked = () => {
            console.warn('[IDB] open blocked');
          };
        } catch (e) {
          console.warn('[IDB] exception:', e);
          this.available = false;
          resolve(null);
        }
      });
    },

    get(key) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(null);
        try {
          const tx = this.db.transaction(STORE_KV, 'readonly');
          const store = tx.objectStore(STORE_KV);
          const req = store.get(key);
          req.onsuccess = () => resolve(req.result ? req.result.value : null);
          req.onerror = () => resolve(null);
        } catch (e) {
          resolve(null);
        }
      });
    },

    put(key, value) {
      return new Promise((resolve) => {
        if (!this.db) return resolve(false);
        try {
          const tx = this.db.transaction(STORE_KV, 'readwrite');
          const store = tx.objectStore(STORE_KV);
          store.put({ key, value });
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (e) {
          resolve(false);
        }
      });
    },

    clear() {
      return new Promise((resolve) => {
        if (!this.db) return resolve(false);
        try {
          const tx = this.db.transaction(STORE_KV, 'readwrite');
          tx.objectStore(STORE_KV).clear();
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (e) {
          resolve(false);
        }
      });
    }
  };

  // === DB principal (API synchrone) ===
  const DB = {
    data: null,
    settings: null,
    _ready: false,
    _readyPromise: null,
    _saveTimer: null,
    _settingsSaveTimer: null,

    // Initialisation synchrone immédiate (utilise localStorage),
    // puis hydratation asynchrone depuis IndexedDB en tâche de fond.
    init() {
      // 1) Chargement synchrone immédiat depuis localStorage (boot rapide)
      this._loadFromLocalStorage();

      // 2) Boot asynchrone IndexedDB en parallèle
      this._readyPromise = this._bootIndexedDB();
      return this._readyPromise;
    },

    _loadFromLocalStorage() {
      try {
        const stored = localStorage.getItem(LS_DATA_KEY);
        if (stored) {
          this.data = JSON.parse(stored);
          for (const key of Object.keys(initialData)) {
            if (!(key in this.data)) this.data[key] = initialData[key];
          }
        } else {
          this.data = JSON.parse(JSON.stringify(initialData));
        }
      } catch (e) {
        console.warn('DB: lecture localStorage échouée, reset', e);
        this.data = JSON.parse(JSON.stringify(initialData));
      }
      try {
        const s = localStorage.getItem(LS_SETTINGS_KEY);
        this.settings = s ? { ...defaultSettings, ...JSON.parse(s) } : { ...defaultSettings };
      } catch {
        this.settings = { ...defaultSettings };
      }
    },

    async _bootIndexedDB() {
      const db = await IDB.open();
      if (!db) {
        // IndexedDB indisponible → on continue avec localStorage uniquement
        this._ready = true;
        return;
      }
      try {
        // Charger depuis IDB
        const idbData = await IDB.get(KEY_DATA);
        const idbSettings = await IDB.get(KEY_SETTINGS);

        // Stratégie : IndexedDB est la source autoritaire.
        // Si IDB vide mais localStorage non vide → on migre LS → IDB.
        if (idbData) {
          this.data = idbData;
          // Garantir intégrité du schéma
          for (const key of Object.keys(initialData)) {
            if (!(key in this.data)) this.data[key] = initialData[key];
          }
        } else if (this.data && this._hasContent(this.data)) {
          // Migration LS → IDB
          await IDB.put(KEY_DATA, this.data);
          console.info('[DB] Migration localStorage → IndexedDB effectuée.');
        } else {
          // Initialisation vierge dans IDB
          this.data = JSON.parse(JSON.stringify(initialData));
          await IDB.put(KEY_DATA, this.data);
        }

        if (idbSettings) {
          this.settings = { ...defaultSettings, ...idbSettings };
        } else if (this.settings) {
          await IDB.put(KEY_SETTINGS, this.settings);
        }

        this._ready = true;

        // Si on a rechargé des données différentes, notifie l'app pour rafraîchir
        try {
          window.dispatchEvent(new CustomEvent('db:ready'));
        } catch(e) {}
      } catch (e) {
        console.warn('[DB] boot IDB erreur:', e);
        this._ready = true;
      }
    },

    _hasContent(d) {
      try {
        return (
          (d.students && d.students.length) ||
          (d.teachers && d.teachers.length) ||
          (d.classes && d.classes.length) ||
          (d.cashier && d.cashier.length) ||
          (d.meta && d.meta.schoolName)
        );
      } catch { return false; }
    },

    // Persistance double : localStorage (synchrone, secours) + IndexedDB (async, débondé)
    save() {
      // 1) localStorage immédiat (fallback rapide)
      try {
        localStorage.setItem(LS_DATA_KEY, JSON.stringify(this.data));
      } catch (e) {
        // Si quota dépassé sur localStorage, on s'appuie sur IDB
        console.warn('[DB] localStorage save error:', e);
      }
      // 2) IndexedDB débondé (regroupe les écritures rapides)
      if (this._saveTimer) clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => {
        if (IDB.available) {
          IDB.put(KEY_DATA, this.data).catch(() => {});
        }
      }, 120);
    },

    saveSettings() {
      try {
        localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(this.settings));
      } catch (e) {
        console.warn('[DB] localStorage settings save error:', e);
      }
      if (this._settingsSaveTimer) clearTimeout(this._settingsSaveTimer);
      this._settingsSaveTimer = setTimeout(() => {
        if (IDB.available) {
          IDB.put(KEY_SETTINGS, this.settings).catch(() => {});
        }
      }, 120);
    },

    // Force la persistance immédiate (utile avant unload)
    flush() {
      try {
        localStorage.setItem(LS_DATA_KEY, JSON.stringify(this.data));
        localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(this.settings));
      } catch(e) {}
      if (IDB.available) {
        return Promise.all([
          IDB.put(KEY_DATA, this.data),
          IDB.put(KEY_SETTINGS, this.settings),
        ]);
      }
      return Promise.resolve();
    },

    // === CRUD générique ===
    list(collection) {
      return Array.isArray(this.data[collection]) ? this.data[collection] : [];
    },

    get(collection, id) {
      return this.list(collection).find(x => x.id === id);
    },

    add(collection, item) {
      if (!this.data[collection]) this.data[collection] = [];
      const newItem = { ...item, id: item.id || this.generateId(), createdAt: Date.now() };
      this.data[collection].push(newItem);
      this.save();
      return newItem;
    },

    update(collection, id, updates) {
      const idx = this.data[collection].findIndex(x => x.id === id);
      if (idx === -1) return null;
      this.data[collection][idx] = { ...this.data[collection][idx], ...updates, updatedAt: Date.now() };
      this.save();
      return this.data[collection][idx];
    },

    delete(collection, id) {
      if (!this.data[collection]) return false;
      const before = this.data[collection].length;
      this.data[collection] = this.data[collection].filter(x => x.id !== id);
      this.save();
      return this.data[collection].length < before;
    },

    deleteAll(collection) {
      this.data[collection] = [];
      this.save();
    },

    generateId() {
      return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    },

    // === Réinitialisation totale ===
    resetAll() {
      this.data = JSON.parse(JSON.stringify(initialData));
      this.save();
      if (IDB.available) {
        IDB.put(KEY_DATA, this.data).catch(() => {});
      }
    },

    // === Export / Import JSON ===
    exportJSON() {
      return JSON.stringify({
        version: 2,
        exportedAt: new Date().toISOString(),
        data: this.data,
        settings: this.settings,
      }, null, 2);
    },

    importJSON(jsonStr) {
      const parsed = JSON.parse(jsonStr);
      if (!parsed.data) throw new Error('Format invalide');
      this.data = { ...JSON.parse(JSON.stringify(initialData)), ...parsed.data };
      if (parsed.settings) {
        this.settings = { ...defaultSettings, ...parsed.settings };
        this.saveSettings();
      }
      this.save();
      return true;
    },

    // === Stats ===
    stats() {
      return {
        students: this.list('students').length,
        teachers: this.list('teachers').length,
        classes: this.list('classes').length,
        attendance: this.list('attendance').length,
        cashier: this.list('cashier').length,
        hrTasks: this.list('hr_tasks').length,
      };
    },

    // Diagnostic
    storageInfo() {
      return {
        idb: IDB.available,
        ready: this._ready,
      };
    }
  };

  window.DB = DB;
  DB.init();

  // Persister avant que la page se ferme
  window.addEventListener('beforeunload', () => {
    try { DB.flush(); } catch(e) {}
  });
  // Mobile: la page peut être suspendue sans beforeunload
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      try { DB.flush(); } catch(e) {}
    }
  });
})();
