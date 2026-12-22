import { b64, openLock, openWithBits, savedLock, seal, un, unseal } from './store';
/* Face ID / Touch ID unlock. The passkey's PRF output (a secret only released after a biometric check)
   seals the same key material the passphrase produces. No PRF, no unlock: this is encryption, not a UI gate. */
const REC = 'perpetua.passkey';
interface Rec { id: string; salt: string; iv: string; data: string; lock: string }
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const lockSalt = () => { try { return JSON.parse(savedLock()!).salt as string; } catch { return ''; } };
const read = (): Rec | null => { try { const r = JSON.parse(localStorage.getItem(REC)!) as Rec; return r && r.lock === lockSalt() ? r : null; } catch { return null; } };
export const hasPasskey = () => !!read();
export const removePasskey = () => localStorage.removeItem(REC);
export const canPasskey = async () => { try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch { return false; } };
export const biometric = () => /iPhone/.test(navigator.userAgent) ? 'Face ID' : /Macintosh/.test(navigator.userAgent) ? 'Touch ID' : 'fingerprint or face';
const device = () => /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Macintosh/.test(navigator.userAgent) ? 'Mac' : 'this device';

const prfKey = async (out: BufferSource) => { const k = await crypto.subtle.importKey('raw', out, 'HKDF', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode('perpetua-passkey-v1') }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); };
const prfOf = (c: Credential | null) => (c as PublicKeyCredential | null)?.getClientExtensionResults().prf;
async function ask(id: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>) {
  const c = await navigator.credentials.get({ publicKey: { challenge: rand(32), allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }], userVerification: 'required', extensions: { prf: { eval: { first: salt } } } } });
  const out = prfOf(c)?.results?.first; if (!out) throw new Error('This browser can’t unlock encrypted data with a passkey. Update your device, or keep using your passphrase.'); return prfKey(out as BufferSource);
}
export const passkeyError = (e: unknown) => e instanceof DOMException && e.name === 'NotAllowedError' ? `${biometric()} was cancelled or timed out. Try again, or use your passphrase.` : e instanceof DOMException ? 'This browser couldn’t use a passkey here. Use your passphrase instead.' : e instanceof Error ? e.message : 'The passkey didn’t work. Use your passphrase instead.';

/** Step one creates the passkey. Returns a finish step, because some browsers need a second tap to release the secret. */
export async function createPasskey(pass: string): Promise<{ done: boolean; finish: () => Promise<void> }> {
  let bits: Uint8Array<ArrayBuffer>; try { bits = (await openLock(savedLock()!, pass)).bits; } catch { throw new Error('That passphrase doesn’t match.'); }
  const salt = rand(32), label = `Perpetua on ${device()}`;
  // A random user id per setup, so a passkey synced through iCloud never replaces the one another device relies on.
  const c = await navigator.credentials.create({ publicKey: { challenge: rand(32), rp: { name: 'Perpetua' }, user: { id: rand(16), name: label, displayName: label }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' }, extensions: { prf: { eval: { first: salt } } } } }) as PublicKeyCredential;
  const p = prfOf(c), id = new Uint8Array(c.rawId), store = async (k: CryptoKey) => { const s = await seal(k, b64(bits)); localStorage.setItem(REC, JSON.stringify({ id: b64(id), salt: b64(salt), iv: b64(s.iv), data: b64(new Uint8Array(s.data)), lock: lockSalt() } satisfies Rec)); };
  if (p?.results?.first) { await store(await prfKey(p.results.first as BufferSource)); return { done: true, finish: async () => {} }; }
  if (p && p.enabled === false) throw new Error('This device’s passkeys can’t unlock encrypted data. It needs iOS 18 or macOS 15, or newer. Keep using your passphrase.');
  return { done: false, finish: async () => store(await ask(id, salt)) };
}
export async function unlockWithPasskey() {
  const r = read(); if (!r) throw new Error('Set up the passkey again in Settings.');
  const k = await ask(un(r.id), un(r.salt)); return openWithBits(savedLock()!, un(await unseal<string>(k, { iv: un(r.iv), data: un(r.data).buffer })));
}
