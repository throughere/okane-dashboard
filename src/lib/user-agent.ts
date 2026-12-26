export function describeDevice(ua: string | null | undefined): string {
  if (!ua) return "Unknown device";
  const cli = /^okane-cli \((.*)\)$/.exec(ua);
  if (cli) return `Command line on ${cli[1]}`;

  const browser =
    /Edg\//.test(ua) ? "Edge"
    : /OPR\/|Opera/.test(ua) ? "Opera"
    : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome"
    : /Safari\//.test(ua) ? "Safari"
    : /curl\//.test(ua) ? "curl"
    : null;

  const os =
    /Android/.test(ua) ? "Android"
    : /iPhone|iPad|iOS/.test(ua) ? "iOS"
    : /Windows/.test(ua) ? "Windows"
    : /Mac OS X|Macintosh/.test(ua) ? "macOS"
    : /Linux/.test(ua) ? "Linux"
    : null;

  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? "Unknown device";
}

export function deviceKind(ua: string | null | undefined): "phone" | "tablet" | "desktop" | "cli" {
  if (!ua) return "desktop";
  if (ua.startsWith("okane-cli")) return "cli";
  if (/iPad|Tablet/.test(ua)) return "tablet";
  if (/Android|iPhone|iPod|Mobile/.test(ua)) return "phone";
  return "desktop";
}
