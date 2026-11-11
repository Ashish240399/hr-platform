/** Fields that must never leave the server, at any depth. */
const SECRET_FIELDS = new Set(["password"]);

/** Converts service results into JSON-safe values and strips secrets. */
export class ResponseSerializer {
  static serialize(value: unknown): unknown {
    if (value === undefined) return null;
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map((v) => ResponseSerializer.serialize(v));
    if (value instanceof Map) return ResponseSerializer.serialize(Object.fromEntries(value));
    if (value instanceof Set) return ResponseSerializer.serialize([...value]);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_FIELDS.has(k) || v === undefined || typeof v === "function") continue;
      out[k] = ResponseSerializer.serialize(v);
    }
    return out;
  }
}
