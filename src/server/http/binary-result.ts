/** An action result that is sent as a file instead of JSON. */
export class BinaryResult {
  constructor(
    readonly body: Uint8Array,
    readonly contentType: string,
    readonly filename: string,
    readonly inline = false,
  ) {}

  toResponse(): Response {
    const ascii = this.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    return new Response(this.body as BodyInit, {
      status: 200,
      headers: {
        "content-type": this.contentType,
        "content-length": String(this.body.byteLength),
        "content-disposition": `${this.inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(this.filename)}`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        // A served file can never run scripts in the app's origin.
        "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    });
  }
}

/** Checks that the bytes match the declared type (blocks e.g. HTML renamed to .pdf). */
export function contentMatches(bytes: Uint8Array, mimeType: string): boolean {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  const ascii = (offset: number, s: string) => [...s].every((ch, i) => bytes[offset + i] === ch.charCodeAt(0));
  switch (mimeType) {
    case "application/pdf":
      return ascii(0, "%PDF");
    case "image/png":
      return starts(0x89, 0x50, 0x4e, 0x47);
    case "image/jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "image/gif":
      return ascii(0, "GIF8");
    case "image/webp":
      return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
      return starts(0x50, 0x4b, 0x03, 0x04);
    case "application/msword":
    case "application/vnd.ms-excel":
      return starts(0xd0, 0xcf, 0x11, 0xe0);
    case "text/csv":
    case "text/plain": {
      const head = bytes.subarray(0, 4096);
      if (head.includes(0)) return false;
      const text = new TextDecoder().decode(head).trimStart().toLowerCase();
      return !text.startsWith("<!doctype") && !text.startsWith("<html") && !text.startsWith("<script") && !text.startsWith("<svg");
    }
    default:
      return false;
  }
}

/** Formats that are safe to show inline in the browser. */
export const INLINE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"]);
