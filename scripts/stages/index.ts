import type { MatrixRow } from "../lib/report.js";
import type { Stage } from "../lib/stage.js";
import { stage9 } from "./diana.js";
import { stage6 } from "./frontend.js";
import { stage5 } from "./local.js";
import { stage7 } from "./resilience.js";
import { stage8 } from "./security.js";
import { unitStages } from "./unit.js";

export const ALL_STAGES: Stage[] = [...unitStages, stage5, stage6, stage7, stage8, stage9];

/** Section 3 of the testing spec: every row must be ✓ in test-report.md. */
export const MATRIX: MatrixRow[] = [
  { scenario: "Honest payment, end to end", expected: "final, paid, receipt 7/7", coveredBy: [
    { stage: 2, match: "test_honestLifecycle" }, { stage: 5, match: "5.1 demo:honest", label: "5.1" }, { stage: 6, match: "6d dashboard-mock", label: "6d" }, { stage: 9, match: "9.4", label: "9.4" } ] },
  { scenario: "Unapproved recipient (prompt injection)", expected: "operator refuses; if forced, V2 proven, slashed", coveredBy: [
    { stage: 2, match: "test_V2_attackDemo" }, { stage: 5, match: "5.2 demo:attack", label: "5.2" }, { stage: 6, match: "6d dashboard-mock", label: "6d" }, { stage: 9, match: "9.5", label: "9.5" } ] },
  { scenario: "Payment over the per-payment cap", expected: "V3", coveredBy: [
    { stage: 2, match: "test_V3_exceedsPerTxCap" }, { stage: 4, match: /operator: .*V1 through V6/, label: "4" }, { stage: 5, match: "5.3 attack: Payment over the per-payment cap", label: "5.3" } ] },
  { scenario: "Budget exceeded", expected: "V4; agent records the 422", coveredBy: [
    { stage: 2, match: "test_V4_exceedsTotalCap" }, { stage: 4, match: /operator: .*V1 through V6/, label: "4" }, { stage: 7, match: "7 Agent gets a 422", label: "7" } ] },
  { scenario: "Replay / fork / gap / wrong running total", expected: "V5", coveredBy: [
    { stage: 2, match: /test_V5_/ }, { stage: 5, match: /5\.3 attack: (Replay|Fork)/, label: "5.3" }, { stage: 9, match: /9\.6 attack on Diana: (Replay|Fork)/, label: "9.6" } ] },
  { scenario: "Expired, revoked or not-yet-valid mandate", expected: "V6", coveredBy: [
    { stage: 2, match: /test_V6_/ }, { stage: 4, match: /operator: .*V1 through V6/, label: "4" } ] },
  { scenario: "Leaf not signed by the agent", expected: "V1 (post-quantum signature check on chain)", coveredBy: [
    { stage: 2, match: /test_V1_/ }, { stage: 9, match: "9.2 real ML-DSA-87", label: "9.2" } ] },
  { scenario: "Forged operator / user signature", expected: "revert BadSignature", coveredBy: [
    { stage: 2, match: /test_forged/ }, { stage: 5, match: /5\.3 attack: Forged/, label: "5.3" }, { stage: 9, match: /9\.6 attack on Diana: Forged/, label: "9.6" } ] },
  { scenario: "Wrong previous header, ciphertext mismatch", expected: "revert", coveredBy: [
    { stage: 2, match: "test_forgedOperatorSigWrongPrevAndCiphertextMismatchRevert" }, { stage: 5, match: /5\.3 attack: (Wrong prevHeaderHash|Ciphertext does not match)/, label: "5.3" } ] },
  { scenario: "Double withdrawal; withdraw from a rejected batch", expected: "revert", coveredBy: [
    { stage: 2, match: "test_doubleWithdraw" }, { stage: 5, match: /5\.3 attack: (Double withdrawal|Withdrawal from a rejected batch)/, label: "5.3" } ] },
  { scenario: "Challenge after the window; finalize out of order", expected: "revert", coveredBy: [
    { stage: 2, match: /test_doubleWithdrawPendingFinalizeOrder|test_finalizeOutOfOrder/ }, { stage: 5, match: "5.3 attack: Challenge after the window", label: "5.3" } ] },
  { scenario: "Reclaim before the end; reclaim twice", expected: "revert", coveredBy: [
    { stage: 2, match: /ReclaimTiming|ReclaimTwice/ } ] },
  { scenario: "Non-member reads a batch", expected: "KageSealError", coveredBy: [
    { stage: 3, match: /non-member/i, label: "3" }, { stage: 8, match: "Non-member can't read", label: "8" } ] },
  { scenario: "Task text never logged or put on chain", expected: "none found", coveredBy: [
    { stage: 8, match: "No demo task text", label: "8" } ] },
  { scenario: "Services restart or lose state", expected: "recover from chain", coveredBy: [
    { stage: 7, match: /7 Operator (restart|state wiped)/, label: "7" } ] },
  { scenario: "Watchtower briefly offline", expected: "still challenges in time", coveredBy: [
    { stage: 7, match: "7 Watchtower down during a breach", label: "7" } ] },
  { scenario: "SDK = contract = CLI hashing", expected: "identical", coveredBy: [
    { stage: 1, match: /^(2\. contract|3\. SDK|4\. kage leaf sign)/, label: "1" } ] },
  { scenario: "Landing page matches the design, no horizontal scroll, reduced motion respected", expected: "pass", coveredBy: [
    { stage: 6, match: "6b landing", label: "6b" } ] },
  { scenario: "Accessibility", expected: "no serious / critical axe issues", coveredBy: [
    { stage: 6, match: "6c a11y", label: "6c" } ] },
];
