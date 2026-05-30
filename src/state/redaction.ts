// Secret redaction (Security Requirements). Replaces known token shapes and the
// values of known secret-bearing keys before persistence or display. Pure and
// immutable: never mutates the input, always returns a redacted copy.

const REDACTED = "[REDACTED]";

const SECRET_KEY_NAMES = new Set(
  ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GITHUB_TOKEN", "AGENT_FLOW_TOKEN"].map(
    (name) => name.toLowerCase()
  )
);

// Ordered list of token shapes. Each pattern matches a secret embedded anywhere
// in a string and is replaced with the redaction marker.
const SECRET_PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9_-]{8,}/g, // Anthropic API key
  /sk-proj-[A-Za-z0-9_-]{8,}/g, // OpenAI project key
  /sk-[A-Za-z0-9]{16,}/g, // OpenAI classic key
  /gh[pousr]_[A-Za-z0-9]{16,}/g, // GitHub PAT / OAuth / server / user / refresh
  /github_pat_[A-Za-z0-9_]{20,}/g, // GitHub fine-grained PAT
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/g // Bearer authorization tokens
];

export function redactSecretsInString(value: string): string {
  return SECRET_PATTERNS.reduce(
    (acc, pattern) => acc.replace(pattern, REDACTED),
    value
  );
}

export function redactSecrets<T>(value: T): T {
  return redactValue(value) as T;
}

function redactValue(value: unknown): unknown {
  if (typeof value === "string") {
    return redactSecretsInString(value);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item));
  }

  if (value && typeof value === "object") {
    return redactRecord(value as Record<string, unknown>);
  }

  return value;
}

function redactRecord(record: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(record)) {
    if (typeof nested === "string" && SECRET_KEY_NAMES.has(key.toLowerCase())) {
      result[key] = REDACTED;
      continue;
    }
    result[key] = redactValue(nested);
  }
  return result;
}
