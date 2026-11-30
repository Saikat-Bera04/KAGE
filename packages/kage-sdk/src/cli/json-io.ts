import { KageError, KageValidationError } from "../errors.js";

/**
 * Machine interface used by the Python agent and the demo scripts:
 * one JSON object in on stdin, one JSON object out on stdout, no colour, no intro.
 * Errors are `{ "error": { code, message, hint } }` on stdout with exit code 1.
 */

export interface JsonError {
  error: { code: string; message: string; hint?: string };
}

export async function readStdinJson(stream: NodeJS.ReadableStream = process.stdin): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) {
    throw new KageValidationError("Expected a JSON object on stdin", "stdin");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new KageValidationError("stdin is not valid JSON", "stdin");
  }
}

export function toJsonError(err: unknown): JsonError {
  if (err instanceof KageError) {
    return { error: { code: err.code, message: err.message, hint: err.hint } };
  }
  return {
    error: {
      code: "INTERNAL_ERROR",
      message: err instanceof Error ? err.message : String(err),
    },
  };
}

export function writeJson(value: unknown): void {
  process.stdout.write(JSON.stringify(value) + "\n");
}

/** Runs a JSON command: reads stdin, writes the result or a JSON error, returns the exit code. */
export async function runJsonCommand(
  handler: (input: unknown) => Promise<unknown>,
): Promise<number> {
  try {
    const input = await readStdinJson();
    writeJson(await handler(input));
    return 0;
  } catch (err) {
    writeJson(toJsonError(err));
    return 1;
  }
}

export function requireObject(input: unknown, what: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new KageValidationError(`${what} must be a JSON object`, what);
  }
  return input as Record<string, unknown>;
}

export function requireString(obj: Record<string, unknown>, field: string): string {
  const v = obj[field];
  if (typeof v !== "string" || v.length === 0) {
    throw new KageValidationError(`"${field}" must be a non-empty string`, field);
  }
  return v;
}
