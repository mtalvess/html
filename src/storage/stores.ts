import { DEFAULT_SETTINGS, mergeSettings, type Settings } from '../core/settings';

const SETTINGS_KEY = 'fts.settings.v1';
const DB_NAME = 'fts-vault';
const DB_VERSION = 1;
export type VaultStoreName = 'references' | 'models';

/** Preferências (sem imagens) em localStorage, com validação de tipos na leitura. */
export const SettingsStore = {
  load(): Settings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? mergeSettings(DEFAULT_SETTINGS, JSON.parse(raw)) : structuredClone(DEFAULT_SETTINGS);
    } catch {
      return structuredClone(DEFAULT_SETTINGS);
    }
  },
  save(s: Settings): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    } catch {
      /* armazenamento indisponível (janela privada): segue só em memória */
    }
  },
  clear(): void {
    try {
      localStorage.removeItem(SETTINGS_KEY);
    } catch {
      /* ignore */
    }
  },
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ['references', 'models']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: VaultStoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Cofre local opcional (IndexedDB). Só recebe dados quando o usuário marca
 * "manter neste dispositivo". Nunca sai do navegador.
 */
export const Vault = {
  put<T extends { id: string }>(store: VaultStoreName, value: T): Promise<IDBValidKey> {
    return tx(store, 'readwrite', (s) => s.put(value));
  },
  getAll<T>(store: VaultStoreName): Promise<T[]> {
    return tx(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
  },
  delete(store: VaultStoreName, id: string): Promise<undefined> {
    return tx(store, 'readwrite', (s) => s.delete(id));
  },
  async clearAll(): Promise<void> {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
  },
  async estimate(): Promise<{ usage: number; quota: number } | null> {
    try {
      const e = await navigator.storage.estimate();
      return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
    } catch {
      return null;
    }
  },
};
