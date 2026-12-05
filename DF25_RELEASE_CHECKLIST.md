# DF25 (`SIGHASH_FORKID`) Light Wallet Release Checklist

This checklist governs the DeFiChain Light Wallet release required for mainnet `DF25Height` DVM `SIGHASH_FORKID` (`0x40`) activation.

## 1. Minimum Compatible App Version

- **Baseline prior release:** `v2.43.3` (does **not** support `SIGHASH_FORKID` or `getsigninginfo` discovery; DVM transactions signed by `<= v2.43.3` will be rejected after mainnet `DF25Height`).
- **Minimum DF25-compatible version:** **`v2.44.0`** (stamped into `app.json` via `standard-version-expo` during release tagging).
- **SDK dependency baseline:** All 19 `@defichain/*` packages pinned to `4.1.0-beta.1` (or subsequent stable `4.1.0+` release) with `SIGHASH.FORKID` (`0x40`), 24-bit `fork_id` digest mixing, and `WhaleSigningInfoProvider`.
- **Signing path audit status:**
  - Zero hardcoded `SIGHASH.ALL` overrides in `shared/` or `mobile-app/app/`.
  - All DVM signing flows (UTXO Send, DEX Swap/Add/Remove Liquidity, Vaults/Loans, Auctions, OCG, DFI Converter, and DVM-side TransferDomain) route through `WhaleWalletAccount.withTransactionBuilder()`.
  - `OceanInterface.tsx` invalidates `account.signingInfoProvider.clearCache()` on broadcast failure so retries fetch fresh `getsigninginfo` parameters before re-signing.

## 2. Pre-Release Verification

- [ ] `npm install --allow-remote=all --legacy-peer-deps` succeeds cleanly in local, CI, and EAS build environments (if using npm 12+, ensure remote tarball fetching is permitted or switch overrides to published registry versions before store submission).
- [ ] Full Jest unit test suite passes (`npx jest --ci`), including `mobile-app/app/api/wallet/signing_forkid.test.ts` (pre-DF25 `0x01`, boundary `DF25Height - 1 -> DF25Height`, post-DF25 `0x41` with 24-bit `fork_id`, TransferDomain DVM+EVM signing, legacy 404 fallback, and broadcast-failure cache invalidation).
- [ ] Cypress / regtest E2E smoke tests pass against a DF25-enabled Ocean + `defid` (`v4.2.7`) backend across:
  - [ ] Pre-DF25 (`height < DF25Height - 5`)
  - [ ] Activation boundary (`tip == DF25Height - 1` -> `DF25Height`)
  - [ ] Post-DF25 (`height > DF25Height`)
  - [ ] Flows verified: DVM UTXO Send, DEX Swap, Vault/Loan action, and DVM <-> EVM TransferDomain.
- [ ] Testnet / Changi end-to-end verification completed on physical iOS and Android builds via TestFlight / Google Play Internal Testing.

## 3. Mandatory Rollout Sequencing & Store Lead-Time Gating

Mainnet `DF25Height` **must not** activate before all upstream and mobile store gates are satisfied:

| Gate | Target Lead Time Before Mainnet `DF25Height` | Requirement |
|---|---|---|
| **G1 — Core & Ocean** | **T - 28 days** | `defid` `v4.2.7` deployed on mainnet infrastructure and Ocean API exposes `getsigninginfo` passthrough. |
| **G2 — Store Submission** | **T - 21 days** | EAS production builds (`v2.44.0`) submitted to **Apple App Store Connect** and **Google Play Console**. |
| **G3 — Store Approval & Live** | **T - 14 days** | Both iOS App Store and Google Play builds approved and released to 100% of users (accounts for 2–5 business days review + resubmission buffer). |
| **G4 — User Adoption Window** | **T - 14 to T - 0 days** | In-app upgrade prompt / remote feature flag notice active for users running `< v2.44.0`; verify adoption telemetry before `DF25Height`. |
| **G5 — Activation Monitoring** | **T - 0 (`DF25Height`)** | Monitor Ocean `rawtx/send` error rates across `DF25Height - 1 -> DF25Height` for any `mandatory-script-verify-flag-failed` or stale-client rejections. |

## 4. Rollback & Contingency

- Because `WhaleSigningInfoProvider` dynamically queries `getsigninginfo` and falls back to legacy `SIGHASH.ALL` (`0x01`) on unupgraded Ocean servers (`404` / `-32601`), shipping `v2.44.0` early is safe before `DF25Height` is scheduled or if `DF25Height` is delayed.
- If iOS App Store or Google Play review is delayed past **T - 14 days**, coordinate with Core maintainers to postpone mainnet `DF25Height` before releasing the final mainnet activation height.
