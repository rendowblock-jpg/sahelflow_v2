import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { oldDraftWithoutLegal, releaseFromDraft } from "./legal-test-fixtures";

/** Deterministic digest for a draft with no `legal` key (updated with the 1.0.0-internal.62 Noir couture palette). */
const FROZEN_DIGEST = "995f4e0fb2ed5226627199ba5043545f3f0b9fee2d28f9477f2044c008e5ace1";

describe("releases published before the legal pages", () => {
  it("an old draft publishes byte for byte what it published before", () => {
    const input = releaseFromDraft(oldDraftWithoutLegal());
    expect(Object.keys(input.publicArtifact as Record<string, unknown>)).not.toContain("legal");
    expect(createHash("sha256").update(JSON.stringify(input)).digest("hex")).toBe(FROZEN_DIGEST);
  });
});
