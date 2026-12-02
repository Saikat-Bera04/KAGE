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
| Challenge window | 600 s · claim period 600 s · minimum bond 20 QOR (read from chain) |

## Contracts

Deployed by `forge script script/Deploy.s.sol --rpc-url https://evm-testnet.qore.host --broadcast` from the deployer account; recorded in [contracts/deployments/diana.json](contracts/deployments/diana.json).

| Contract | Address | Deploy tx | Block |
|---|---|---|---|
| KageSettlement | [`0x59b8E0AF06F467D86B539db5a5795945De0f6937`](https://explore.qore.network/address/0x59b8E0AF06F467D86B539db5a5795945De0f6937) | [0x9fd0c5cf…499153](https://explore.qore.network/tx/0x9fd0c5cf81b86951b3db245bdee33c05c1cd83665b25a15616ea23377c499153) | 11150193 |
| QorePqVerifier (calls the ML-DSA-87 `pqcVerify` precompile `0x…0a01`) | [`0x8c93E7be73f769AB815E36285B7BDdEbBBED871E`](https://explore.qore.network/address/0x8c93E7be73f769AB815E36285B7BDdEbBBED871E) | [0x9201f2bd…502300](https://explore.qore.network/tx/0x9201f2bddae8a22ab1886c0e8ef0d41994a51817bc6b8bb44c5ad4a067502300) | |
| MockUSDC (6 decimals, public mint) | [`0x49BFD2bC21F2930B25C7b72b9F82821FE8E7EfEC`](https://explore.qore.network/address/0x49BFD2bC21F2930B25C7b72b9F82821FE8E7EfEC) | [0xd3d76ba5…fce9a4](https://explore.qore.network/tx/0xd3d76ba54d1d17cbe488753303aa183f2d0a4c1e7e10afdfb80d28a780fce9a4) | |

## Script accounts

Each from `kage keygen` (one BIP-39 mnemonic → secp256k1 on m/44'/60'/0'/0/0 plus the account's ML-DSA-87 key and an ML-KEM-1024 key), stored in `.keys/` (git-ignored, mode 600). Testnet keys only. Never reuse these accounts on mainnet.

| Role | qor1 | 0x | QOR | mUSDC |
|---|---|---|---|---|
| deployer | `qor1j0qv9l5t7jl593x7k9dn0jxh9j4gfhrlf478jl` | [`0x93C0C2fE8bf4Bf42C4dEB15b37c8d72cAA84dc7f`](https://explore.qore.network/address/0x93C0C2fE8bf4Bf42C4dEB15b37c8d72cAA84dc7f) | 7.27 | 0 |
| operator | `qor1mzkusgny65ak8tmny6syp2j4d45t008fr748yd` | [`0xD8ADc82264D53b63Af7326a040AA556D68b7BCE9`](https://explore.qore.network/address/0xD8ADc82264D53b63Af7326a040AA556D68b7BCE9) | 4.59 | 0 |
| watchtower | `qor1sqyk6h8qls3hkfxxutml55drw576cqveu6hszr` | [`0x80096d5cE0fC237B24c6E2F7FA51A3753DaC0199`](https://explore.qore.network/address/0x80096d5cE0fC237B24c6E2F7FA51A3753DaC0199) | 2.60 | 0 |
| agent | `qor130g6uak9jqdnjge8e9v30g9eq9zfemfcnyxlee` | [`0x8bd1Ae76C5901b392327c95917A0B901449CeD38`](https://explore.qore.network/address/0x8bd1Ae76C5901b392327c95917A0B901449CeD38) | 0.60 | 0 |
| user | `qor18kylghndq3x0t9hf2j39m0cx3e8yl8g5p8mz70` | [`0x3D89f45e6d044cf596e954A25dbF068E4e4F9D14`](https://explore.qore.network/address/0x3D89f45e6d044cf596e954A25dbF068E4e4F9D14) | 2.60 | 1000 |

## QoreX wallet (public addresses; never used by scripts)

| Account | qor1 | 0x | Purpose |
|---|---|---|---|
| main (Account 1) | `qor1adxaf8yxfr5f0mzu28teppgsx73sdjc9n7kzss` | [`0xEb4Dd49C8648e897ec5C51D790851037a306cB05`](https://explore.qore.network/address/0xEb4Dd49C8648e897ec5C51D790851037a306cB05) | Reserve (~50 test QOR). Never used by scripts. |
| funder (Ethereum account) | `qor1wqsakw9am9qxk53462j37t39ej02mrcf3p6zs3` | [`0x7021db38bdD9406b5235D2A51f2E25CC9EaD8F09`](https://explore.qore.network/address/0x7021db38bdD9406b5235D2A51f2E25CC9EaD8F09) | Paid the script accounts (40 test QOR). Never used by scripts. |
| dashboardUser (Ethereum account 2) | `qor1wqsakw9am9qxk53462j37t39ej02mrcf3p6zs3` | [`0x7021db38bdD9406b5235D2A51f2E25CC9EaD8F09`](https://explore.qore.network/address/0x7021db38bdD9406b5235D2A51f2E25CC9EaD8F09) | Connected to the live dashboard; receives 1,000 mUSDC from DemoSeed. |

## Setup transactions

| Account / script | Step | Transaction |
|---|---|---|
| deployer | Register ML-DSA-87 key (MsgRegisterPQCKeyV2, classical) | [832E6B6CD3…81DFF5](https://explore.qore.network/tx/832E6B6CD37530FB10AADF5192843EE87EBCAA4E25E3A121EB316CC6C381DFF5) |
| deployer | Register ML-KEM-1024 key (MsgRegisterKEMKey, hybrid) | [5B3092D342…3AB6C2](https://explore.qore.network/tx/5B3092D34202A839B0EC70D0D26E4B478C5156FE226A0585B2DB35CD943AB6C2) |
| deployer | Open EVM window until block 11033677 (MsgOpenEVMWindow, hybrid) | [88846A8D97…93A488](https://explore.qore.network/tx/88846A8D971409C1037FDB51C972CEC7988B47AC10DAD72ECF46C8A8CF93A488) |
| operator | Register ML-DSA-87 key (MsgRegisterPQCKeyV2, classical) | [A04A431847…EE47AE](https://explore.qore.network/tx/A04A4318471254D6A33DD139D791E40D9399C245CB2CE9EA674724E4DDEE47AE) |
| operator | Register ML-KEM-1024 key (MsgRegisterKEMKey, hybrid) | [2EA5BD3143…51EB39](https://explore.qore.network/tx/2EA5BD31431817F252E75DD3C9674E83C62DAB3CD5ECDB8776938BC02F51EB39) |
| operator | Open EVM window until block 11033709 (MsgOpenEVMWindow, hybrid) | [7118391E94…14BA66](https://explore.qore.network/tx/7118391E94AD094CACCE94EDA43CA6E4048DC972F742FF2D60BED868C914BA66) |
| watchtower | Register ML-DSA-87 key (MsgRegisterPQCKeyV2, classical) | [F07A4D21E6…ECFDE5](https://explore.qore.network/tx/F07A4D21E66B53325F72FE1424C5AEEC1A7C721F94CAD75994CE6E7119ECFDE5) |
| watchtower | Register ML-KEM-1024 key (MsgRegisterKEMKey, hybrid) | [5E28928244…5A9B70](https://explore.qore.network/tx/5E289282440535403AB177F2CB5F97C152E517936E562569414AC977415A9B70) |
| watchtower | Open EVM window until block 11033735 (MsgOpenEVMWindow, hybrid) | [AA304293B9…7956B7](https://explore.qore.network/tx/AA304293B99DA1E5AD6B88752F92D8511690BC049401E36EC9AF83BAF57956B7) |
| agent | Register ML-DSA-87 key (MsgRegisterPQCKeyV2, classical) | [86E7796C1E…0830E3](https://explore.qore.network/tx/86E7796C1E3EF2B0A1CEE0C3CFD4F69B1C9645F35F2DEB4FDFB008847A0830E3) |
| agent | Register ML-KEM-1024 key (MsgRegisterKEMKey, hybrid) | [2698B1A19A…5C5CB6](https://explore.qore.network/tx/2698B1A19AB8420B66B8147F7955C8E1273E26C77F5D250EE384797F1F5C5CB6) |
| agent | Open EVM window until block 11033759 (MsgOpenEVMWindow, hybrid) | [B4F48DC075…11498E](https://explore.qore.network/tx/B4F48DC0753D9A32EBBAF7AABA3A32930F2CF41B570EB7C997B36F284111498E) |
| user | Register ML-DSA-87 key (MsgRegisterPQCKeyV2, classical) | [3257CEF4BD…6CE2FB](https://explore.qore.network/tx/3257CEF4BD44111B481F25495838C6153E51380A786885DF33D19401C46CE2FB) |
| user | Register ML-KEM-1024 key (MsgRegisterKEMKey, hybrid) | [C899F9583E…026C1B](https://explore.qore.network/tx/C899F9583E860FCE2A91BF294BC9F8E5E0E9A2A7ADAB9607EEE856E264026C1B) |
| user | Open EVM window until block 11033781 (MsgOpenEVMWindow, hybrid) | [AD6D36AB93…790066](https://explore.qore.network/tx/AD6D36AB93983FBA0672E68A970C3D06C0D43F32A6F2EA117DA2DFE2C8790066) |
| Deploy.s.sol | create QorePqVerifier | [0x9201f2bd…502300](https://explore.qore.network/tx/0x9201f2bddae8a22ab1886c0e8ef0d41994a51817bc6b8bb44c5ad4a067502300) |
| Deploy.s.sol | create MockUSDC | [0xd3d76ba5…fce9a4](https://explore.qore.network/tx/0xd3d76ba54d1d17cbe488753303aa183f2d0a4c1e7e10afdfb80d28a780fce9a4) |
| Deploy.s.sol | create KageSettlement | [0x9fd0c5cf…499153](https://explore.qore.network/tx/0x9fd0c5cf81b86951b3db245bdee33c05c1cd83665b25a15616ea23377c499153) |
| DemoSeed.s.sol | mint(address,uint256) (0x3D89f45e6d044cf596e954A25dbF068E4e4F9D14) | [0x4f78073d…4545b8](https://explore.qore.network/tx/0x4f78073dd2f459f17822ec58c96e0bab97292be4331d13ba0bb0b87a5d4545b8) |
| DemoSeed.s.sol | mint(address,uint256) (0x7021db38bdD9406b5235D2A51f2E25CC9EaD8F09) | [0xbde480c3…0ce691](https://explore.qore.network/tx/0xbde480c3df803280a910b6491bc91bdc244d49a1726f50bd5f6e81269c0ce691) |

The operator bonds itself (`bondOperator`, 20 QOR, with its own ML-DSA-87 key) when it starts with `AUTO_BOND=1`; that bond tx is recorded with the first demo run.

## Recorded runs

Each `npm run demo:honest`, `demo:attack` and `demo:attacks` on Diana appends a section here (from `cli/src/lib/runlog.ts`) and writes the full log to `cli/runs/`.
