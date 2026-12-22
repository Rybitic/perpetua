# Perpetua

A private dashboard for Binance USDⓈ-M Futures results. It is a static site: there is no backend.

- **Keys** stay in the browser. Requests are signed with WebCrypto and sent straight to Binance. The key and saved history are encrypted with a required passphrase (AES-GCM, PBKDF2) and the page locks itself when idle.
- **Face ID and Touch ID.** Optional passkey unlock using the WebAuthn PRF extension. The passkey seals the encryption key, so it is not just a screen lock. Set up once per device.
- **Owner lock.** Put your account fingerprint (Settings, Security) in `src/owner.ts` and the site refuses every other account. This is a courtesy barrier in client code; what protects your data is that it is never on the server.
- **Read-only by design.** The client can only send GET requests. Still, create a key with only "Enable Reading" on.
- **Locked down.** The content security policy lets the page talk only to `fapi.binance.com` and `demo-fapi.binance.com`.
- **History.** Binance serves about three months of futures history. The app stores what it reads in IndexedDB, so history grows over time. Backups live in Settings.

## Commands
`npm run dev` · `npm test` · `npm run build` (outputs `dist/`)

## Deploy
The built `dist/` folder is served from the `gh-pages` branch by GitHub Pages. `.replit` is also configured for a static deployment on Replit.

## How numbers are worked out
- Net results come from Binance's income ledger (realised P&L, commission, funding, rebates). Transfers are excluded.
- Round trips are rebuilt from fills, per symbol and position side, by walking position size through zero. A trade counts on the day it closes.
- Fees in other coins, such as BNB, are converted at that day's average of open and close.
- Balance history is estimated by walking back from today's wallet. Return chains daily results over the balance at the start of the day plus that day's deposits.
- In the orbit chart, ray length uses a square-root scale so small days stay visible.
- COIN-M futures are not included.
