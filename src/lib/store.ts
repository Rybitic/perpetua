import type { Creds, Vault } from './types';
const openOnce = (ms: number) => new Promise<IDBDatabase>((ok, no) => {
  let late = false; const r = indexedDB.open('perpetua', 1), t = setTimeout(() => { late = true; no(new Error('Storage did not respond')); }, ms);
  r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => { clearTimeout(t); if (late) r.result.close(); else ok(r.result); }; r.onerror = () => { clearTimeout(t); no(r.error); };
});
/** Safari can leave the first open hanging after an app starts; asking again usually works. */
const open = () => openOnce(3000).catch(() => openOnce(5000));
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((ok, no) => { const t = db.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error ?? r.error); }); }
  finally { db.close(); }
}
/* Nothing sensitive is stored in the clear. The key and the history are both sealed with AES-GCM under a
   key derived from the passphrase (PBKDF2). That key is non-extractable and lives only in memory. */
const LS = 'perpetua.locked', REC = 'vault';
export interface Lock { blob: string; key: CryptoKey }
export const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
export const un = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/** Raw key material; callers import it straight into a non-extractable key and drop it. */
async function stretch(pass: string, salt: Uint8Array<ArrayBuffer>) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, k, 256));
}
const aes = (bits: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']);
export interface Sealed { iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer }
export async function seal(key: CryptoKey, value: unknown): Promise<Sealed> { const iv = crypto.getRandomValues(new Uint8Array(12)); return { iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))) }; }
export async function unseal<T>(key: CryptoKey, s: Sealed): Promise<T> { return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv }, key, s.data))); }

export async function makeLock(c: Creds, pass: string): Promise<Lock> { const salt = crypto.getRandomValues(new Uint8Array(16)), key = await aes(await stretch(pass, salt)), s = await seal(key, c); return { key, blob: JSON.stringify({ salt: b64(salt), iv: b64(s.iv), data: b64(new Uint8Array(s.data)) }) }; }
export async function openWithBits(blob: string, bits: Uint8Array<ArrayBuffer>): Promise<Lock & { creds: Creds }> { const o = JSON.parse(blob), key = await aes(bits); return { blob, key, creds: await unseal<Creds>(key, { iv: un(o.iv), data: un(o.data).buffer }) }; }
export async function openLock(blob: string, pass: string) { const bits = await stretch(pass, un(JSON.parse(blob).salt)); return { ...await openWithBits(blob, bits), bits }; }
export const savedLock = () => localStorage.getItem(LS);
export const saveLock = (l: Lock) => localStorage.setItem(LS, l.blob);

/** Undefined when there is no history for this account under this passphrase. */
export async function loadVault(id: string, key: CryptoKey): Promise<Vault | undefined> {
  const old = await tx<Vault | undefined>('readonly', s => s.get('vault:' + id)); if (old) return old; // unencrypted record from the first version; sealed on next save
  const rec = await tx<Sealed | undefined>('readonly', s => s.get(REC)); if (!rec) return;
  const v = await unseal<Vault>(key, rec).catch(() => undefined); return v?.id === id ? v : undefined;
}
export async function saveVault(v: Vault, key: CryptoKey) { const s = await seal(key, v); await tx('readwrite', o => o.put(s, REC)); await tx('readwrite', o => o.delete('vault:' + v.id)); }
/** Removes the saved key and all history from this browser. */
export async function eraseAll() { await tx('readwrite', s => s.clear()); localStorage.removeItem(LS); localStorage.removeItem('perpetua.passkey'); }

export interface Prefs { theme: 'auto' | 'light' | 'dark'; tz: 'local' | 'utc'; hide: boolean; target: number; limit: number; idle: number; pkAsked: boolean }
const DEF: Prefs = { theme: 'auto', tz: 'local', hide: false, target: 0, limit: 0, idle: 15, pkAsked: false };
export const loadPrefs = (): Prefs => { try { return { ...DEF, ...JSON.parse(localStorage.getItem('perpetua.prefs') || '{}') }; } catch { return DEF; } };
export const savePrefs = (p: Prefs) => localStorage.setItem('perpetua.prefs', JSON.stringify(p));
