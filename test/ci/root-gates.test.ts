// @vitest-environment node
import { expect, test } from "vitest";

import { runGateCli } from "@/test/helpers/gate-cli";
import { repositoryWorkTree } from "@/test/helpers/repository-root";

test.each([
  { id: "format", title: "Format" },
  { id: "lint", title: "Lint" },
  { id: "typecheck", title: "Typecheck" },
  { id: "dead-code", title: "Dead code" },
  { id: "duplication", title: "Duplication" },
  { id: "sast", title: "SAST" },
  { id: "dependency-audit", title: "Dependency audit" },
  { id: "secret-scan", title: "Secret scan" },
  { id: "workflow-lint", title: "Workflow lint" },
  { id: "public-env", title: "Public env" },
])(
  "$id gate passes on the repository's own tree",
  async ({ id, title }) => {
    const { code, lines } = await runGateCli({
      id,
      tree: repositoryWorkTree(),
    });

    expect({ code, lastLine: lines.at(-1) }).toEqual({
      code: 0,
      lastLine: expect.stringMatching(new RegExp(`^${title} gate PASSED`)),
    });
  },
  300_000,
);
