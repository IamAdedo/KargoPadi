import { Platform } from '@kargopadi/shared';

const HOST_PLATFORMS: Array<{ platform: Platform; suffixes: string[] }> = [
  { platform: 'TMALL', suffixes: ['tmall.com', 'tmall.hk'] },
  { platform: 'TAOBAO', suffixes: ['taobao.com', 'tb.cn'] },
  { platform: 'ALIBABA_1688', suffixes: ['1688.com'] },
];

const SHORT_LINK_HOSTS = ['m.tb.cn', 'qr.1688.com'];

function toUrl(input: string | URL): URL | null {
  if (input instanceof URL) return input;
  try {
    return new URL(input.trim());
  } catch {
    return null;
  }
}

export function detectPlatform(input: string | URL): Platform | null {
  const url = toUrl(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  for (const { platform, suffixes } of HOST_PLATFORMS) {
    if (suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
      return platform;
    }
  }
  return null;
}

/** Pull the first http(s) URL out of a mobile share snippet. */
export function extractUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s"'<>，。]+/);
  return match ? match[0] : null;
}

export function isShortLink(input: string | URL): boolean {
  const url = toUrl(input);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return SHORT_LINK_HOSTS.some((shortHost) => host === shortHost);
}

export function extractItemId(url: URL): string | null {
  const fromQuery =
    url.searchParams.get('id') ??
    url.searchParams.get('offerId') ??
    url.searchParams.get('itemId');
  if (fromQuery && /^\d+$/.test(fromQuery)) return fromQuery;

  const offerPath = url.pathname.match(/\/offer\/(\d+)\.html/);
  if (offerPath) return offerPath[1];

  const itemPath = url.pathname.match(/\/item\/(\d+)/);
  if (itemPath) return itemPath[1];

  return null;
}

/**
 * Accepts a raw URL or a share snippet, extracts the URL and validates that it
 * belongs to a supported marketplace. Returns null for unsupported input.
 */
export function normalizeMarketplaceUrl(raw: string): { url: URL; platform: Platform } | null {
  const direct = toUrl(raw);
  const candidate = direct ?? (extractUrlFromText(raw) ? toUrl(extractUrlFromText(raw)!) : null);
  if (!candidate) return null;
  if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') return null;
  const platform = detectPlatform(candidate);
  if (!platform) return null;
  return { url: candidate, platform };
}
