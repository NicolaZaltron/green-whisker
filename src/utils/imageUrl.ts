// Hosts whose image links expire (Instagram / Facebook CDNs)
const EXPIRING_IMAGE_HOSTS = ['instagram.com', 'cdninstagram.com', 'fbcdn.net'];

// True if the URL is not a valid http(s) URL or points to an expiring image host (subdomains included)
export function isExpiringImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    const host = parsed.hostname.toLowerCase();
    return EXPIRING_IMAGE_HOSTS.some(domain => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return true;
  }
}
