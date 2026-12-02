Set up Kage's accounts on QoreChain **Diana testnet** and deploy the contracts, using one guided script: `npm run setup:diana`. It creates the script accounts, tells me exactly how much test QOR to send each one from my QoreX wallet, waits until the funds arrive, registers every post-quantum key, opens the EVM windows, deploys `KageSettlement`, seeds the demo, and writes every address into the config files.

The `kage/` repo already has `@kage/sdk` (with the `kage` CLI: `keygen`, `register-key`, `doctor`), `contracts/` (Foundry, with `Deploy.s.sol` and `DemoSeed.s.sol`), `operator/`, `watchtower/`, `agent/` and `frontend/`.

---

# 1. My QoreX wallet (public addresses only)

QoreX has no private-key export, so these accounts are **never** used by scripts. I send funds from them by hand, and I connect Ethereum account 2 to the dashboard. Paste the full addresses here (QoreX → Wallets → tap an account → copy address):

```json
// config/wallets.json (commit this file: public addresses only)
{
  "network": "diana",
  "qorex": {
    "main":        { "label": "Account 1",          "address": "qor1adxaf8yxfr5f0mzu28teppgsx73sdjc9n7kzss",  "type": "native"   },
    "funder":      { "label": "Ethereum account",   "address": "qor1wqsakw9am9qxk53462j37t39ej02mrcf3p6zs3",  "type": "evm-coin60" },
    "dashboardUser": { "label": "Ethereum account 2", "address": "qor10n5dx47d…yr44q3", "type": "evm-coin60" }
  }
}
```

- `funder` (Ethereum account, ~50 test QOR) pays all the script accounts.
- `main` (Account 1, ~50 test QOR) is the reserve.
- `dashboardUser` (Ethereum account 2) is the wallet I connect to the live dashboard.

**The script must refuse to run while any address still contains `…`**, and must print which entry to fix. It validates each address with the SDK's bech32 helpers and also shows its `0x` form (the SDK converts `qor1…` ↔ `0x…`).

---

# 2. Script accounts

Created with `kage keygen` (ML-DSA-87 + ML-KEM-1024 + the EVM key), stored in `kage/.keys/` with file mode `600`. `.keys/` must already be in `.gitignore`; the script checks that before writing anything and stops if it is not.

| Role | File | Test QOR to send from `funder` | Used by |
|---|---|---|---|
| deployer | `.keys/deployer.json` | 8 | Foundry deploy + seed scripts |
| operator | `.keys/operator.json` | 25 (bond is 20) | `operator/` |
| watchtower | `.keys/watchtower.json` | 3 | `watchtower/` |
| agent | `.keys/agent.json` | 1 | `agent/` |
| user | `.keys/user.json` | 3 | CLI demos (signs the demo mandate) |
| **Total** | | **40 of the funder's 50** | |

The CLI demos use the `user` script account because a mandate needs an ML-DSA-87 signature from a key the scripts can use. `dashboardUser` in QoreX is for showing the dashboard live; if QoreX cannot sign the mandate digest, the dashboard's fallback (copy the `kage mandate create` command) applies.

---

# 3. What `scripts/setup-diana.ts` does

Run with `npm run setup:diana`. Every step is **idempotent**: rerunning skips what is already done, so a failure halfway is fixed by running it again. It prints a header per step (`◐ step 3/9 · fund accounts`) and ✓ / ✗ lines, never a private key, mnemonic or API token.

1. **Preflight.** Node ≥ 20, Foundry installed, `kage --version` works (if not: "run `npm run build && npm link` in `packages/kage-sdk`"), `config/wallets.json` complete, RPC `https://evm-testnet.qore.host` answers with chain id `9800`.
2. **Create keys.** For each role in the table, run `kage keygen --out .keys/<role>.json` unless the file already exists. Print a table of role → `qor1…` address → `0x…` address.
3. **Fund (manual step, the script waits).** Print exactly what to do in QoreX:
   ```
   In QoreX: Wallets → Ethereum account (qor1wqsakw9am9qxk53462j37t39ej02mrcf3p6zs3) → Use → Send QOR
     send  8 QOR → deployer    qor1…
     send 25 QOR → operator    qor1…
     send  3 QOR → watchtower  qor1…
     send  1 QOR → agent       qor1…
     send  3 QOR → user        qor1…
   ```
   Show each address in full on its own line so it can be copied, and a QR code in the terminal if `qrcode-terminal` is already installed (otherwise skip QR). Then poll every 5 s: `eth_getBalance` on each `0x` address. Tick each role ✓ as its balance reaches its target minus 0.1 QOR. Wait up to 15 minutes; on timeout, show what is still missing and exit cleanly (rerun continues from here).
4. **Register post-quantum keys.** For each role, `kage register-key --keys .keys/<role>.json` unless `kage doctor` already reports it registered. Print each registration tx with a link to `https://explore.qore.network`.
5. **Open EVM windows.** For each role, let `kage doctor --keys .keys/<role>.json` open or renew the EVM authorisation window. Record each window's end time and warn if any closes in under 30 minutes.
6. **Doctor.** Run `kage doctor` for every role; all lines must be ✓ before deploying. Stop with the fixes otherwise.
7. **Write env files** (never committed; each must be git-ignored, checked first):
   - `kage/.env`: `DIANA_RPC`, `KAGE_CHAIN_ID=9800`, `DEPLOYER_PRIVATE_KEY` (read from `.keys/deployer.json`), `OPERATOR_KEYS_FILE`, `OPERATOR_PRIVATE_KEY`, `WATCHTOWER_KEYS_FILE`, `WATCHTOWER_PRIVATE_KEY`, `AGENT_KEYS_FILE`, `USER_KEYS_FILE`, `WATCHTOWER_ADDRESS`, `DEMO_USER_ADDRESS` (the `user` role), `DASHBOARD_USER_ADDRESS` (`qorex.dashboardUser`).
   - Write only missing keys; never overwrite a value that is already set, and list what was added.
8. **Test and deploy.**
   - `cd contracts && forge build && forge test`. Stop if anything fails.
   - `forge script script/Deploy.s.sol --rpc-url $DIANA_RPC --broadcast` with the deployer key. If it fails with a transaction-type error, retry once with `--legacy`. If it fails because the window closed, run step 5 for the deployer and retry once.
   - `QorePqVerifier` must call QoreChain's ML-DSA verification precompile. Reported addresses: **`0x0A01`** (ML-DSA verify) and **`0x0A02`** (key status). Confirm the exact input format against the official `01-qday-vault` example before deploying, and keep the address in a named constant with a comment linking the source.
   - Then run `script/DemoSeed.s.sol`, which mints 1,000 mock USDC to the `user` role **and** to `qorex.dashboardUser` (converted to `0x`), and bonds the operator with 20 QOR.
9. **Wire everything up.**
   - Read `contracts/deployments/diana.json` and check with `eth_getCode` that `KageSettlement`, `QorePqVerifier` and `MockUSDC` all have code.
   - Write `KAGE_SETTLEMENT_ADDRESS` and `KAGE_DEPLOY_BLOCK` into `kage/.env`, the matching `NEXT_PUBLIC_*` values into `frontend/.env.local`, and copy the ABI into `packages/kage-sdk/src/abi/KageSettlement.ts`.
   - Create or update `DEPLOYMENTS.md` with: network (Diana, chain 9800, RPC, explorer), contract addresses with deploy tx and block, every role's public address, the three QoreX public addresses and what each is for, and every tx from steps 4 and 8, all linked to the explorer.
   - Finish with a summary box: contract addresses, operator bond, each role's balance, window end times, and the next command: `npm run dev:all`, then `npm run demo:honest`.

---

# 4. Helper commands

Add these to the root `package.json`:

| Script | Does |
|---|---|
| `setup:diana` | the full script above |
| `setup:diana -- --from <step>` | resume from a step number |
| `setup:balances` | one table of every role and QoreX address with its test QOR and mock USDC balance |
| `setup:windows` | reopens every role's EVM window (run before recording the demo) |
| `setup:topup -- --role operator --to 25` | prints the QoreX send instruction for one role and waits for it |

---

# 5. Safety rules

- Never print, log or commit private keys, mnemonics or `.env` values. In output, mask secrets as `0x…a1b2`.
- Never ask for or accept the QoreX recovery phrase. If anything needs a QoreX signature, print the instruction for me to do it in the extension.
- `.keys/`, `.env` and `frontend/.env.local` must be git-ignored before any file is written; stop if not.
- These are testnet-only keys. Add one line to the README: "Testnet keys only. Never reuse these accounts on mainnet."

---

# DONE WHEN

- `npm run setup:diana` finishes with all ✓, from a fresh clone plus my funded QoreX wallet, and a second run changes nothing.
- `contracts/deployments/diana.json` and `DEPLOYMENTS.md` list the deployed addresses, and `eth_getCode` confirms them.
- The operator is bonded (≥ 20 QOR) and both the `user` role and my QoreX Ethereum account 2 hold 1,000 mock USDC.
- `git status` shows no key or env file staged.
