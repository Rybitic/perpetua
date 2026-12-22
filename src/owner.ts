/** Fingerprint of the only Binance account this dashboard will open. Empty means not claimed yet. It is a one-way hash, not a secret. */
export const OWNER: string = '';
export async function fingerprint(accountId: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('perpetua-owner:' + accountId));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
export const allowed = (fp: string, owner = OWNER) => !owner || fp === owner;
