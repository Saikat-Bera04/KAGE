import { H as Hex, K as KeyBundle } from './types-CRBmaTq4.cjs';

interface SerializedKeyFile {
    version: 1;
    alg: {
        dsa: "ML-DSA-87";
        kem: "ML-KEM-1024";
    };
    dsa: {
        publicKey: Hex;
        secretKey: Hex;
    };
    kem: {
        publicKey: Hex;
        secretKey: Hex;
    };
}
declare function serializeKeyBundle(bundle: KeyBundle): SerializedKeyFile;
declare function deserializeKeyBundle(raw: SerializedKeyFile): KeyBundle;
declare function saveKeyFile(filePath: string, bundle: KeyBundle, opts?: {
    force?: boolean;
}): Promise<string>;
declare function loadKeyFile(filePath: string): Promise<KeyBundle>;
declare function loadDotEnv(cwd?: string): Record<string, string>;

export { type SerializedKeyFile, deserializeKeyBundle, loadDotEnv, loadKeyFile, saveKeyFile, serializeKeyBundle };
