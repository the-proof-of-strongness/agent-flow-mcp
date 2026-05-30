import assert from "node:assert/strict";
import test from "node:test";

import { redactSecrets, redactSecretsInString } from "../src/state/redaction.js";

test("redaction removes known token shapes from strings", () => {
  assert.equal(
    redactSecretsInString("key sk-ant-abcdef0123456789 end"),
    "key [REDACTED] end"
  );
  assert.equal(
    redactSecretsInString("token ghp_0123456789abcdefghij done"),
    "token [REDACTED] done"
  );
  assert.equal(
    redactSecretsInString("auth Bearer abcdef0123456789 tail"),
    "auth [REDACTED] tail"
  );
});

test("redaction scrubs values of known secret keys and nested fields", () => {
  const input = {
    OPENAI_API_KEY: "sk-proj-shouldberedacted123456",
    nested: {
      ANTHROPIC_API_KEY: "literal-but-keyed-secret",
      note: "contains sk-ant-deadbeefcafebabe0001 inline"
    },
    list: ["ghp_0123456789abcdefghij", "safe text"]
  };

  const output = redactSecrets(input);

  assert.equal(output.OPENAI_API_KEY, "[REDACTED]");
  assert.equal(output.nested.ANTHROPIC_API_KEY, "[REDACTED]");
  assert.equal(output.nested.note, "contains [REDACTED] inline");
  assert.equal(output.list[0], "[REDACTED]");
  assert.equal(output.list[1], "safe text");
  // Original object is not mutated.
  assert.equal(input.OPENAI_API_KEY, "sk-proj-shouldberedacted123456");
});
