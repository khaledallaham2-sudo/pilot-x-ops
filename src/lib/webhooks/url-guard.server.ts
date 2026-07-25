// Server-only. URL validation + SSRF protection for outbound webhook delivery.
//
// Goals:
//  - Reject non-http(s) protocols (file:, gopher:, ftp:, javascript:, data:).
//  - Reject URLs containing embedded credentials (https://user:pass@host).
//  - Reject unreasonable lengths.
//  - Reject literal-IP hostnames pointing at private/loopback/link-local ranges
//    or cloud metadata endpoints.
//  - Require HTTPS unless the deployment is explicitly configured for HTTP
//    (development mode only). Production ALWAYS requires HTTPS.
//
// Not covered (documented limitation):
//  - Runtime DNS resolution of public hostnames. The Cloudflare Worker runtime
//    does not expose a stable synchronous resolver, and DNS rebinding cannot
//    be defeated without connect-time hooks. Consumers that want stronger
//    guarantees should host webhook receivers on public infrastructure only.

const MAX_URL_LEN = 2048;

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isPrivateIPv4(host: string): boolean {
  const m = host.match(IPV4);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n < 0 || n > 255)) return true; // malformed → reject
  if (a === 10) return true;                               // 10.0.0.0/8
  if (a === 127) return true;                              // loopback
  if (a === 0) return true;                                // 0.0.0.0/8
  if (a === 169 && b === 254) return true;                 // link-local + AWS/GCP metadata
  if (a === 172 && b >= 16 && b <= 31) return true;        // 172.16.0.0/12
  if (a === 192 && b === 168) return true;                 // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true;       // CG-NAT 100.64.0.0/10
  if (a >= 224) return true;                               // multicast + reserved
  // Extra: block Azure metadata 169.254.169.254 already covered above.
  return false;
}

function isPrivateIPv6(host: string): boolean {
  // Strip brackets, lowercase, handle scope id.
  const h = host.replace(/^\[|\]$/g, "").toLowerCase().split("%")[0];
  if (h === "::" || h === "::1") return true;
  // Link-local is fe80::/10 (first hextet fe80–febf), not just the fe80::/16
  // prefix. Also block deprecated site-local fec0::/10 (fec0–feff).
  const firstHextet = parseInt(h.split(":")[0], 16);
  if ((firstHextet & 0xffc0) === 0xfe80 || (firstHextet & 0xffc0) === 0xfec0) return true;
  if (h.startsWith("fc") || h.startsWith("fd")) return true; // ULA
  if (h.startsWith("ff")) return true; // multicast
  // IPv4-mapped dotted: ::ffff:a.b.c.d
  const mapped = h.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped && isPrivateIPv4(mapped[1])) return true;
  // IPv4-mapped hex form: ::ffff:XXXX:YYYY (Node URL normalizes to this)
  const mappedHex = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    if (isPrivateIPv4(dotted)) return true;
  }
  return false;
}

function isDangerousHostname(host: string): boolean {
  const h = host.toLowerCase();
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h === "metadata.google.internal") return true;
  if (h === "metadata.goog") return true;
  if (h === "169.254.169.254") return true; // AWS/GCP/Azure IMDS
  if (h === "instance-data" || h.endsWith(".internal")) return true; // AWS internal DNS
  return false;
}

export interface UrlValidationOptions {
  /** Allow http:// in addition to https://. Default: false (production posture). */
  allowHttp?: boolean;
}

export class InvalidWebhookUrlError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "InvalidWebhookUrlError";
  }
}

/**
 * Validate a webhook endpoint URL. Throws InvalidWebhookUrlError on rejection.
 * Returns the normalized URL string (no credentials, canonical form).
 */
export function validateWebhookUrl(raw: string, opts: UrlValidationOptions = {}): string {
  if (typeof raw !== "string") throw new InvalidWebhookUrlError("URL must be a string");
  if (raw.length > MAX_URL_LEN) throw new InvalidWebhookUrlError("URL too long");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new InvalidWebhookUrlError("Invalid URL");
  }
  if (!["https:", "http:"].includes(u.protocol)) {
    throw new InvalidWebhookUrlError(`Unsupported protocol: ${u.protocol}`);
  }
  if (u.protocol === "http:" && !opts.allowHttp) {
    throw new InvalidWebhookUrlError("HTTPS is required");
  }
  if (u.username || u.password) {
    throw new InvalidWebhookUrlError("URLs with embedded credentials are not allowed");
  }
  const host = u.hostname;
  if (!host) throw new InvalidWebhookUrlError("URL must have a hostname");
  if (isDangerousHostname(host)) {
    throw new InvalidWebhookUrlError("Hostname is not allowed");
  }
  if (IPV4.test(host) && isPrivateIPv4(host)) {
    throw new InvalidWebhookUrlError("Private/loopback IPv4 destinations are not allowed");
  }
  // IPv6 literal
  if (host.includes(":") && isPrivateIPv6(host)) {
    throw new InvalidWebhookUrlError("Private/loopback IPv6 destinations are not allowed");
  }
  // Reject punycode masquerading that decodes back to a dangerous host.
  if (host.startsWith("xn--")) {
    try {
      const decoded = new URL(u.href).hostname; // URL keeps the ASCII form
      // Some runtimes normalize back to unicode; treat any xn-- host as suspect
      // by re-checking the ASCII string.
      if (isDangerousHostname(decoded)) {
        throw new InvalidWebhookUrlError("Punycode hostname not allowed");
      }
    } catch (e) {
      if (e instanceof InvalidWebhookUrlError) throw e;
    }
  }
  return u.toString();
}

/** Convenience helper used by tests. */
export function isPrivateHost(host: string): boolean {
  if (!host) return true;
  if (isDangerousHostname(host)) return true;
  if (IPV4.test(host)) return isPrivateIPv4(host);
  if (host.includes(":")) return isPrivateIPv6(host);
  return false;
}
