export const DEFAULT_INTEL_SEARCH_QUERY = '"Google Cloud Next 2026" AND (announcements OR keynote OR launch)';

export interface IntelFeedConfig {
  searchQuery: string;
  domainWhitelist: string[];
  rssFeedUrls: string[];
}

export interface IntelFeedSource {
  kind: 'rss' | 'google-news-search';
  label: string;
  url: string;
}

function normaliseHostname(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return '';

  try {
    return new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname;
  } catch {
    return trimmed.replace(/^https?:\/\//, '').split('/')[0].split('?')[0];
  }
}

export function normaliseDomainList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const domains: string[] = [];

  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const hostname = normaliseHostname(entry);
    if (!hostname || seen.has(hostname)) continue;
    seen.add(hostname);
    domains.push(hostname);
  }

  return domains;
}

export function normaliseRssFeedUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const urls: string[] = [];

  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;

    try {
      const url = new URL(trimmed);
      if (!['http:', 'https:'].includes(url.protocol)) continue;
      const normalised = url.toString();
      if (seen.has(normalised)) continue;
      seen.add(normalised);
      urls.push(normalised);
    } catch {
      continue;
    }
  }

  return urls;
}

export function normaliseIntelFeedConfig(
  data?: Record<string, unknown>,
  options: { applyDefaultSearchQuery?: boolean } = {},
): IntelFeedConfig {
  const rawSearchQuery = typeof data?.searchQuery === 'string' ? data.searchQuery.trim() : '';

  return {
    searchQuery: rawSearchQuery || (options.applyDefaultSearchQuery ? DEFAULT_INTEL_SEARCH_QUERY : ''),
    domainWhitelist: normaliseDomainList(data?.domainWhitelist),
    rssFeedUrls: normaliseRssFeedUrls(data?.rssFeedUrls),
  };
}

export function buildGoogleNewsFeedUrl(searchQuery: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery)}&hl=en-US&gl=US&ceid=US:en`;
}

function labelForFeedUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export function buildIntelFeedSources(config: IntelFeedConfig): IntelFeedSource[] {
  const sources: IntelFeedSource[] = config.rssFeedUrls.map((url) => ({
    kind: 'rss',
    label: labelForFeedUrl(url),
    url,
  }));

  if (config.searchQuery.trim()) {
    sources.unshift({
      kind: 'google-news-search',
      label: 'Google News Search',
      url: buildGoogleNewsFeedUrl(config.searchQuery.trim()),
    });
  }

  return sources;
}
