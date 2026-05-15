import { createHash } from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type { Firestore } from 'firebase-admin/firestore';
import { XMLParser } from 'fast-xml-parser';
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from './embeddingConfig.js';
import { sanitiseBriefing } from './briefingSchema.js';
import {
  buildIntelFeedSources,
  normaliseIntelFeedConfig,
  type IntelFeedConfig,
  type IntelFeedSource,
} from './intelFeedConfig.js';

export const NEWS_INGEST_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

const ENRICH_PROMPT_VERSION = 'v2';
const MAX_ITEMS_PER_RUN = 10;
const TRACKING_QUERY_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'gclid',
  'fbclid',
  'mc_cid',
  'mc_eid',
];

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  cdataPropName: '__cdata',
  parseTagValue: false,
});

interface ParsedFeedItem {
  title: string;
  url: string;
  pubDate: string;
  summary: string;
  sourceUrl: string;
  sourceName: string;
  feedSourceLabel: string;
}

interface IngestionLogger {
  info?: (...args: unknown[]) => void;
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

interface RunNewsFeedIngestionOptions {
  db: Firestore;
  ai?: GoogleGenAI | null;
  logger?: IngestionLogger;
  limit?: number;
}

function createLogger(logger?: IngestionLogger) {
  return {
    info: logger?.info ?? console.log,
    warn: logger?.warn ?? console.warn,
    error: logger?.error ?? console.error,
  };
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function decodeNumericEntity(codePoint: number): string {
  if (codePoint >= 0 && codePoint <= 0x10ffff && (codePoint < 0xd800 || codePoint > 0xdfff)) {
    return String.fromCodePoint(codePoint);
  }
  return '';
}

function decodeAmpersandEntities(s: string): string {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function stripHtml(html: string): string {
  let s = html
    .replace(/<[a-zA-Z\/!?][^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#x27;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => decodeNumericEntity(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => decodeNumericEntity(parseInt(hex, 16)));
  // Two bounded decode+strip passes reveal tags hidden by successive &amp; layers:
  // pass 1 handles double-escaped (&amp;lt;b&amp;gt;),
  // pass 2 handles triple-escaped (&amp;amp;lt;b&amp;amp;gt;).
  for (let decodePass = 0; decodePass < 2; decodePass++) {
    s = decodeAmpersandEntities(s).replace(/<[a-zA-Z\/!?][^>]*>/g, ' ');
  }
  return s.replace(/\s{2,}/g, ' ').trim();
}

function extractText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object') return '';

  const record = value as Record<string, unknown>;
  for (const key of ['__cdata', '#text', '@_href', '@_url']) {
    const nested = record[key];
    if (typeof nested === 'string' && nested.trim()) {
      return nested.trim();
    }
  }

  for (const nested of Object.values(record)) {
    const text = extractText(nested);
    if (text) return text;
  }

  return '';
}

function getFeedEntryLink(entry: Record<string, unknown>): string {
  const origLink = extractText(entry['feedburner:origLink']);
  if (origLink) return origLink;

  const link = entry.link;
  if (typeof link === 'string') return link.trim();

  for (const candidate of asArray(link as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }

    if (candidate && typeof candidate === 'object') {
      const href = (candidate as Record<string, unknown>)['@_href'];
      const rel = (candidate as Record<string, unknown>)['@_rel'];
      if (typeof href === 'string' && (!rel || rel === 'alternate')) {
        return href.trim();
      }
    }
  }

  return extractText(entry.guid);
}

function normaliseArticleUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed);
    url.hash = '';
    for (const param of TRACKING_QUERY_PARAMS) {
      url.searchParams.delete(param);
    }
    return url.toString();
  } catch {
    return trimmed;
  }
}

function hostnameFromUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function parseFeedDate(value: string): number {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function parseFeedItems(xml: string, source: IntelFeedSource): ParsedFeedItem[] {
  const parsed = xmlParser.parse(xml);
  const rssChannel = parsed?.rss?.channel;
  const atomFeed = parsed?.feed;
  const items: ParsedFeedItem[] = [];

  if (rssChannel) {
    const feedTitle = extractText(rssChannel.title) || source.label;
    for (const entry of asArray<Record<string, unknown>>(rssChannel.item)) {
      const title = stripHtml(extractText(entry.title));
      const url = normaliseArticleUrl(getFeedEntryLink(entry));
      if (!title || !url) continue;

      const sourceUrl =
        extractText((entry.source as Record<string, unknown> | undefined)?.['@_url']) || url;
      items.push({
        title,
        url,
        pubDate: extractText(entry.pubDate) || extractText(entry.published) || extractText(entry.updated),
        summary:
          stripHtml(extractText(entry.description)) ||
          stripHtml(extractText(entry.summary)) ||
          stripHtml(extractText(entry['content:encoded'])) ||
          title,
        sourceUrl,
        sourceName: extractText(entry.source) || feedTitle,
        feedSourceLabel: source.label,
      });
    }
  }

  if (atomFeed) {
    const feedTitle = extractText(atomFeed.title) || source.label;
    for (const entry of asArray<Record<string, unknown>>(atomFeed.entry)) {
      const title = stripHtml(extractText(entry.title));
      const url = normaliseArticleUrl(getFeedEntryLink(entry));
      if (!title || !url) continue;

      items.push({
        title,
        url,
        pubDate: extractText(entry.published) || extractText(entry.updated),
        summary: stripHtml(extractText(entry.summary)) || stripHtml(extractText(entry.content)) || title,
        sourceUrl: url,
        sourceName: extractText(entry.author) || feedTitle,
        feedSourceLabel: source.label,
      });
    }
  }

  return items;
}

function getDefaultEnrichment(item: ParsedFeedItem) {
  const sourceLabel = item.sourceName || item.feedSourceLabel || 'industry';
  return {
    summary: item.summary || item.title,
    atos_strategic_value:
      `Track this ${sourceLabel} update for potential Cloud, Data, Security, or GenAI relevance to Atos clients.`,
    outreach_icebreaker_text:
      'I noticed this industry update and thought it could be relevant to your current priorities around [Area of Interest].',
  };
}

async function fetchSourceItems(
  source: IntelFeedSource,
  logger: ReturnType<typeof createLogger>,
): Promise<ParsedFeedItem[]> {
  logger.info(`📡 Fetching feed source: ${source.label} (${source.url})`);
  const response = await fetch(source.url, {
    headers: { 'User-Agent': 'Atos-Go-Next-Intel/2.0' },
  });

  if (!response.ok) {
    throw new Error(`Feed fetch failed: ${response.status} ${response.statusText}`);
  }

  const xml = await response.text();
  const items = parseFeedItems(xml, source);
  logger.info(`📰 Parsed ${items.length} items from ${source.label}.`);
  return items;
}

async function readIntelFeedConfig(
  db: Firestore,
  logger: ReturnType<typeof createLogger>,
): Promise<IntelFeedConfig> {
  try {
    const configDoc = await db.collection('System_Config').doc('intel_feed_config').get();
    return normaliseIntelFeedConfig(configDoc.data(), {
      applyDefaultSearchQuery: !configDoc.exists,
    });
  } catch (error) {
    logger.warn('⚠️ Could not read intel_feed_config. Falling back to defaults.', error);
    return normaliseIntelFeedConfig(undefined, { applyDefaultSearchQuery: true });
  }
}

function itemMatchesWhitelist(item: ParsedFeedItem, whitelist: string[]): boolean {
  if (whitelist.length === 0) return true;

  const candidateHosts = [
    hostnameFromUrl(item.sourceUrl),
    hostnameFromUrl(item.url),
  ].filter(Boolean);

  return candidateHosts.some((host) =>
    whitelist.some((domain) => host === domain || host.endsWith(`.${domain}`)),
  );
}

async function loadDocContext(
  db: Firestore,
  logger: ReturnType<typeof createLogger>,
): Promise<{ id: string; title: string }[]> {
  try {
    const docsSnap = await db.collection('Next26_Knowledge').get();
    return docsSnap.docs.map((doc) => ({ id: doc.id, title: doc.data().title }));
  } catch (error) {
    logger.warn('⚠️ Could not read Next26_Knowledge for enrichment context.', error);
    return [];
  }
}

async function enrichItem(
  item: ParsedFeedItem,
  ai: GoogleGenAI,
  docContext: { id: string; title: string }[],
): Promise<{ summary: string; atos_strategic_value: string; outreach_icebreaker_text: string }> {
  const enrichPrompt = [
    'You are an Atos strategy expert. Enrich the following news article for the Atos Go-Next app.',
    `Feed source: ${item.feedSourceLabel}`,
    `Publisher: ${item.sourceName || 'Unknown publisher'}`,
    `Article title: "${item.title}"`,
    `Article URL: ${item.url}`,
    `Feed summary: ${item.summary || 'Not provided'}`,
    `Atos document titles for context: ${docContext.map((doc) => doc.title).join(', ') || 'None'}`,
    '',
    'Return ONLY a JSON object (no markdown) with these exact keys:',
    '- summary: A 1-2 sentence plain-English summary of the article.',
    '- atos_strategic_value: 2-3 sentences on the direct value-add for Atos and its clients (Data Analytics, Cloud Infrastructure, Cybersecurity, GenAI).',
    '- outreach_icebreaker_text: One professional sentence usable as a follow-up email opener. Use the placeholder [Area of Interest].',
  ].join('\n');

  const enrichResult = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: [{ role: 'user', parts: [{ text: enrichPrompt }] }],
    config: { responseMimeType: 'application/json' },
  });

  return JSON.parse(enrichResult.text || '{}');
}

async function embedItem(ai: GoogleGenAI, title: string, summary: string, strategicValue: string) {
  const fullText = `${title} ${summary} ${strategicValue}`;
  const embedResult = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: [fullText],
    config: { outputDimensionality: EMBEDDING_DIMENSIONS },
  });
  return embedResult.embeddings[0].values;
}

export async function runNewsFeedIngestion({
  db,
  ai,
  logger: rawLogger,
  limit = MAX_ITEMS_PER_RUN,
}: RunNewsFeedIngestionOptions): Promise<void> {
  const logger = createLogger(rawLogger);
  logger.info('🔄 Starting news feed ingestion...');

  const config = await readIntelFeedConfig(db, logger);
  const sources = buildIntelFeedSources(config);

  if (sources.length === 0) {
    logger.warn('⚠️ No RSS feed URLs or search query configured. Skipping ingestion.');
    return;
  }

  logger.info(
    `🧭 Feed sources configured: ${sources.map((source) => source.label).join(', ')}`,
  );

  const fetchedSources = await Promise.all(
    sources.map(async (source) => {
      try {
        return await fetchSourceItems(source, logger);
      } catch (error) {
        logger.warn(`⚠️ Failed to fetch ${source.label}.`, error);
        return [];
      }
    }),
  );

  const dedupeSet = new Set<string>();
  const allItems = fetchedSources
    .flat()
    .filter((item) => itemMatchesWhitelist(item, config.domainWhitelist))
    .filter((item) => {
      if (dedupeSet.has(item.url)) return false;
      dedupeSet.add(item.url);
      return true;
    })
    .sort((a, b) => parseFeedDate(b.pubDate) - parseFeedDate(a.pubDate));

  logger.info(`🧹 ${allItems.length} candidate stories remain after filtering and dedupe.`);

  const docContext = ai ? await loadDocContext(db, logger) : [];
  let savedCount = 0;

  for (const item of allItems) {
    if (savedCount >= limit) break;

    const urlHash = createHash('md5').update(item.url).digest('hex');
    const existing = await db.collection('Live_Briefing_Feed').where('urlHash', '==', urlHash).limit(1).get();
    if (!existing.empty) {
      logger.info(`⏭️ Skipping duplicate story already in feed: ${item.title}`);
      continue;
    }

    let enriched = getDefaultEnrichment(item);
    if (ai) {
      try {
        enriched = await enrichItem(item, ai, docContext);
      } catch (error) {
        logger.warn(`⚠️ AI enrichment failed for "${item.title}". Using feed metadata.`, error);
      }
    }

    let embedding: number[] = [];
    if (ai) {
      try {
        embedding = await embedItem(ai, item.title, enriched.summary, enriched.atos_strategic_value);
      } catch (error) {
        logger.warn(`⚠️ Embedding failed for "${item.title}".`, error);
      }
    }

    const ingestedAt = Date.now();
    const publishedAt = parseFeedDate(item.pubDate) || ingestedAt;
    const sourceDomain = hostnameFromUrl(item.sourceUrl || item.url);
    const docId = `update-${ingestedAt}-${urlHash.substring(0, 8)}`;
    const briefing = sanitiseBriefing({
      title: item.title,
      summary: enriched.summary,
      atos_strategic_value: enriched.atos_strategic_value,
      outreach_icebreaker_text: enriched.outreach_icebreaker_text,
      url: item.url,
      urlHash,
      timestamp: ingestedAt,
      sort_key: publishedAt,
      published_at: item.pubDate || new Date(publishedAt).toISOString(),
      status: 'active',
      isVerified: false,
      sourceName: item.sourceName,
      sourceDomain,
      ingestSourceLabel: item.feedSourceLabel,
      enrichPromptVersion: ENRICH_PROMPT_VERSION,
      ...(embedding.length > 0 ? { embedding } : {}),
    });

    await db.collection('Live_Briefing_Feed').doc(docId).set(briefing);
    savedCount += 1;
    logger.info(`✅ Saved news story: ${item.title}`);
  }

  logger.info(`✅ News feed ingestion complete. Saved ${savedCount} story(s).`);
}
