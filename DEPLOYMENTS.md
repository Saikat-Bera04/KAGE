# Deployments

## Network

| | |
|---|---|
| Network | QoreChain Diana testnet |
| EVM chain id | 9800 |
| Cosmos chain id | `qorechain-diana` |
| EVM RPC | `https://evm-testnet.qore.host` |
| REST | `https://api-testnet.qore.host` |
| Explorer | <https://explore.qore.network> |
| Challenge window | 600 s · claim period 600 s · minimum bond 20 QOR |

## Contracts

Written by `forge script script/Deploy.s.sol --rpc-url $DIANA_RPC --broadcast` to [contracts/deployments/diana.json](contracts/deployments/diana.json).

| Contract | Address | Deploy tx | Block |
|---|---|---|---|
| KageSettlement | _pending deploy_ | _pending_ | _pending_ |
| QorePqVerifier (ML-DSA-87 precompile wrapper) | _pending deploy_ | _pending_ | _pending_ |
| MockUSDC (6 decimals, public mint) | _pending deploy_ | _pending_ | _pending_ |

## Actors

| Role | Address |
|---|---|
| Operator | _pending_ |
| Watchtower | _pending_ |
| Agent (QoreChain address with registered ML-KEM key) | _pending_ |
| Demo user | _pending_ |
| Supplier A | `0xa11ce00000000000000000000000000000000001` |
| Supplier B | `0xb0b0000000000000000000000000000000000002` |
| Attacker (prompt-injected address) | `0xa77AC40000000000000000000000000000000001` |

## Recorded runs

Each `npm run demo:honest`, `demo:attack` and `demo:attacks` on Diana appends a section here (from `cli/src/lib/runlog.ts`) and writes the full log to `cli/runs/`.
