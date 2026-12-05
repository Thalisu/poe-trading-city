import { gate as aiReview } from "./ai-review.ts";
import { gate as aiReviewComment } from "./ai-review-comment.ts";
import { gate as deadCode } from "./dead-code.ts";
import { gate as dependencyAudit } from "./dependency-audit.ts";
import { gate as duplication } from "./duplication.ts";
import { gate as format } from "./format.ts";
import { gate as lint } from "./lint.ts";
import { gate as mutationTesting } from "./mutation-testing.ts";
import { gate as coverageGate } from "./coverage.ts";
import { gate as e2eGate } from "./e2e.ts";
import { gate as nodeVersion } from "./node-version.ts";
import { gate as prTitle } from "./pr-title.ts";
import { gate as productionSourceGuard } from "./production-source-guard.ts";
import { gate as publicEnv } from "./public-env.ts";
import { gate as rulesetDrift } from "./ruleset-drift.ts";
import { gate as sast } from "./sast.ts";
import { gate as secretScan } from "./secret-scan.ts";
import { gate as typecheck } from "./typecheck.ts";
import type { Gate } from "./types.ts";
import { gate as workflowLint } from "./workflow-lint.ts";

const GATE_IDS = [
  "node-version",
  "pr-title",
  "format",
  "lint",
  "typecheck",
  "dead-code",
  "duplication",
  "production-source-guard",
  "mutation-testing",
  "coverage",
  "e2e",
  "ai-review",
  "ai-review-comment",
  "sast",
  "dependency-audit",
  "secret-scan",
  "workflow-lint",
  "public-env",
  "ruleset-drift",
] as const;

export type GateId = (typeof GATE_IDS)[number];

export const GATES: { readonly [K in GateId]: Gate<K> } = {
  "node-version": nodeVersion,
  "pr-title": prTitle,
  format,
  lint,
  typecheck,
  "dead-code": deadCode,
  duplication,
  "production-source-guard": productionSourceGuard,
  "mutation-testing": mutationTesting,
  coverage: coverageGate,
  e2e: e2eGate,
  "ai-review": aiReview,
  "ai-review-comment": aiReviewComment,
  sast,
  "dependency-audit": dependencyAudit,
  "secret-scan": secretScan,
  "workflow-lint": workflowLint,
  "public-env": publicEnv,
  "ruleset-drift": rulesetDrift,
};

export function isGateId(value: string): value is GateId {
  return (GATE_IDS as readonly string[]).includes(value);
}
