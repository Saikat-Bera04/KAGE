import { createPublicClient, http } from "viem";
import { DIANA_CHAIN_ID, SDK_VERSION } from "../../constants.js";
import { keyStatus } from "../../pq.js";
import type { CliConfig } from "../env.js";
import { styleText } from "../intro/color.js";
import { playIntro } from "../intro/play.js";
import { renderBox, visibleLength } from "../ui/box.js";
import { formatMark } from "../ui/table.js";

interface CheckStatus {
  status: "ok" | "fail" | "unknown";
  text: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function shortAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

async function checkNetwork(config: CliConfig): Promise<CheckStatus> {
  try {
    const client = createPublicClient({ transport: http(config.rpcUrl) });
    const id = await withTimeout(client.getChainId(), 2500);
    if (id === DIANA_CHAIN_ID) {
      return { status: "ok", text: "reachable" };
    }
    return { status: "fail", text: `wrong chain ${id}` };
  } catch {
    return { status: "fail", text: "unreachable" };
  }
}

async function checkContract(config: CliConfig): Promise<CheckStatus> {
  if (!config.settlementAddress) {
    return { status: "unknown", text: "not configured" };
  }
  try {
    const client = createPublicClient({ transport: http(config.rpcUrl) });
    const code = await withTimeout(
      client.getCode({ address: config.settlementAddress }),
      2500,
    );
    if (code && code !== "0x") {
      return { status: "ok", text: "found" };
    }
    return { status: "fail", text: "no code" };
  } catch {
    return { status: "fail", text: "rpc error" };
  }
}

async function checkPqKey(config: CliConfig): Promise<CheckStatus> {
  if (!config.accountAddress) {
    return { status: "unknown", text: "not configured" };
  }
  try {
    const status = await withTimeout(
      keyStatus(config.accountAddress, { restUrl: config.restUrl }),
      2500,
    );
    if (status === "registered") {
      return { status: "ok", text: "registered" };
    }
    return {
      status: "fail",
      text: "not registered: run kage register-key",
    };
  } catch {
    return { status: "fail", text: "check failed" };
  }
}

export async function runHome(config: CliConfig): Promise<void> {
  const netPromise = checkNetwork(config);
  const contractPromise = checkContract(config);
  const pqPromise = checkPqKey(config);

  if (config.json) {
    const [network, contract, pqKey] = await Promise.all([
      netPromise,
      contractPromise,
      pqPromise,
    ]);
    process.stdout.write(
      JSON.stringify(
        {
          version: SDK_VERSION,
          chainId: DIANA_CHAIN_ID,
          rpcUrl: config.rpcUrl,
          settlementAddress: config.settlementAddress ?? null,
          keysFile: config.keysFile,
          checks: { network, contract, pqKey },
        },
        null,
        2,
      ) + "\n",
    );
    return;
  }

  const color = await playIntro({
    noIntro: config.noIntro,
    quiet: config.quiet,
    json: config.json,
    version: SDK_VERSION,
  });

  if (config.quiet) return;

  const [network, contract, pqKey] = await Promise.all([
    netPromise,
    contractPromise,
    pqPromise,
  ]);

  const cols = process.stdout.columns ?? 80;
  const boxWidth = Math.min(64, Math.max(40, cols - 2));
  const innerContentWidth = boxWidth - 6; // 2 borders + 2*2 padding

  const formatRow = (
    label: string,
    mid: string,
    res: CheckStatus,
  ): string => {
    const left = `${styleText(label.padEnd(11, " "), color, "dim")} ${mid}`;
    const mark = formatMark(res.status, color);
    const statusLabel =
      res.status === "ok"
        ? styleText(res.text, color, "mint")
        : res.status === "fail"
          ? styleText(res.text, color, "error")
          : styleText(res.text, color, "dim");
    const right = `${mark} ${statusLabel}`;
    const gap = Math.max(
      1,
      innerContentWidth - visibleLength(left) - visibleLength(right),
    );
    return `${left}${" ".repeat(gap)}${right}`;
  };

  const contractLabel = config.settlementAddress
    ? `KageSettlement ${shortAddress(config.settlementAddress)}`
    : "KageSettlement (unset)";

  const lines = [
    `${styleText("✦", color, "violet")} Welcome to Kage SDK  ${styleText(`v${SDK_VERSION}`, color, "dim")}`,
    "",
    formatRow("Network", "QoreChain Diana · chain 9800", network),
    formatRow("Contract", contractLabel, contract),
    formatRow("PQ key", "ML-DSA-87", pqKey),
    `${styleText("Keys file".padEnd(11, " "), color, "dim")} ${config.keysFile}`,
    "",
    `${styleText("Try:", color, "dim")}  kage doctor · kage mandate create · kage verify <file>`,
  ];

  process.stdout.write("\n" + renderBox(lines, { width: boxWidth, color }) + "\n");
  process.stdout.write(
    styleText(
      "Docs: README.md · Tip: KAGE_NO_INTRO=1 skips the animation",
      color,
      "dim",
    ) + "\n",
  );
}
