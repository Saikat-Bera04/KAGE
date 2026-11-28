export type KageErrorCode =
  | "VALIDATION_ERROR"
  | "SEAL_ERROR"
  | "SIGNATURE_ERROR"
  | "TX_ERROR"
  | "NETWORK_ERROR"
  | "NOT_READY";

export class KageError extends Error {
  readonly code: KageErrorCode;
  readonly hint?: string;

  constructor(code: KageErrorCode, message: string, hint?: string) {
    super(message);
    this.name = "KageError";
    this.code = code;
    this.hint = hint;
  }
}

export class KageValidationError extends KageError {
  readonly field?: string;

  constructor(message: string, field?: string, hint?: string) {
    super("VALIDATION_ERROR", message, hint);
    this.name = "KageValidationError";
    this.field = field;
  }
}

export class KageSealError extends KageError {
  constructor(message: string, hint?: string) {
    super("SEAL_ERROR", message, hint);
    this.name = "KageSealError";
  }
}

export class KageSignatureError extends KageError {
  constructor(message: string, hint?: string) {
    super("SIGNATURE_ERROR", message, hint);
    this.name = "KageSignatureError";
  }
}

export class KageTxError extends KageError {
  readonly txHash?: string;
  readonly reason?: string;

  constructor(message: string, opts?: { txHash?: string; reason?: string; hint?: string }) {
    super("TX_ERROR", message, opts?.hint);
    this.name = "KageTxError";
    this.txHash = opts?.txHash;
    this.reason = opts?.reason;
  }
}

export class KageNetworkError extends KageError {
  constructor(message: string, hint?: string) {
    super("NETWORK_ERROR", message, hint);
    this.name = "KageNetworkError";
  }
}

export class NotReadyError extends KageError {
  constructor(message: string, hint?: string) {
    super("NOT_READY", message, hint);
    this.name = "NOT_READY";
  }
}
