/**
 * Stockage 100 % local : IndexedDB pour les fichiers CSV/opérations,
 * localStorage pour les préférences, règles, corrections et budgets.
 */
const DB_NAME = "mbongo-db";
const DB_VERSION = 1;
const STORE_SOURCES = "sources";

const PREFS_KEY = "mbongo_prefs_v1";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SOURCES)) {
        db.createObjectStore(STORE_SOURCES, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAllSources() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SOURCES, "readonly");
    const req = tx.objectStore(STORE_SOURCES).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveSource(source) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SOURCES, "readwrite");
    tx.objectStore(STORE_SOURCES).put(source);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteSource(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SOURCES, "readwrite");
    tx.objectStore(STORE_SOURCES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllSources() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_SOURCES, "readwrite");
    tx.objectStore(STORE_SOURCES).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore corrupted JSON
  }
  return {};
}

export function savePrefs(prefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
}

export async function exportBackupJSON() {
  const sources = await getAllSources();
  const prefs = loadPrefs();
  return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), sources, prefs }, null, 2);
}

export async function importBackupJSON(jsonText) {
  const data = JSON.parse(jsonText);
  if (!data || !Array.isArray(data.sources)) {
    throw new Error("Format de sauvegarde invalide.");
  }
  await clearAllSources();
  for (const s of data.sources) {
    if (s && s.id && Array.isArray(s.rows)) {
      await saveSource(s);
    }
  }
  if (data.prefs && typeof data.prefs === "object") {
    savePrefs(data.prefs);
  }
  return data.sources.length;
}
