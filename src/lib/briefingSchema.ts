import { z } from 'zod';

// ---------------------------------------------------------------------------
// Briefing field-length limits
// These values MUST stay in sync with the Firestore security rules.
// ---------------------------------------------------------------------------

const TITLE_MAX = 199;
const SUMMARY_MAX = 999;
const ATOS_VALUE_MAX = 1999;
const ICEBREAKER_MAX = 999;
const URL_MAX = 499;
const URL_HASH_MAX = 99;
const RELEVANT_DOC_MAX = 99;
const SOURCE_NAME_MAX = 199;
const SOURCE_DOMAIN_MAX = 199;
const INGEST_SOURCE_LABEL_MAX = 199;

/**
 * Zod schema for a Live_Briefing_Feed document.
 * Acts as the single source of truth for field limits and defaults, replacing
 * the ~40-line manual truncation blocks previously duplicated across
 * intelService.ts and the ingestion workers.
 */
export const BriefingSchema = z.object({
  title: z.string().max(TITLE_MAX).default('Untitled Update'),
  summary: z.string().max(SUMMARY_MAX).default('No summary provided.'),
  atos_strategic_value: z.string().max(ATOS_VALUE_MAX).default('No strategic value provided.'),
  outreach_icebreaker_text: z.string().max(ICEBREAKER_MAX).default('No icebreaker provided.'),
  url: z.string().max(URL_MAX).optional(),
  urlHash: z.string().max(URL_HASH_MAX).optional(),
  relevantDocId: z.string().max(RELEVANT_DOC_MAX).nullable().optional(),
  sourceName: z.string().max(SOURCE_NAME_MAX).optional(),
  sourceDomain: z.string().max(SOURCE_DOMAIN_MAX).optional(),
  ingestSourceLabel: z.string().max(INGEST_SOURCE_LABEL_MAX).optional(),
  timestamp: z.number(),
  sort_key: z.number(),
  published_at: z.string(),
  status: z.enum(['active', 'deleted', 'archived']).default('active'),
  isVerified: z.boolean().default(false),
  embedding: z.array(z.number()).optional(),
});

export type BriefingInput = z.input<typeof BriefingSchema>;
export type BriefingData = z.output<typeof BriefingSchema>;

/**
 * Validate and sanitise a raw briefing object before writing to Firestore.
 *
 * String fields are truncated to their maximum lengths before Zod validation
 * so oversized AI output is gracefully truncated rather than rejected.
 * The `workerSecret` field (legacy) is stripped — the Admin SDK that runs
 * server-side ingestion bypasses Firestore rules entirely, so the field is
 * no longer needed.
 */
export function sanitiseBriefing(raw: Record<string, unknown>): BriefingData {
  const truncated: Record<string, unknown> = { ...raw };

  // Strip the legacy workerSecret field.
  delete truncated['workerSecret'];

  const strLimits: Array<[string, number]> = [
    ['title', TITLE_MAX],
    ['summary', SUMMARY_MAX],
    ['atos_strategic_value', ATOS_VALUE_MAX],
    ['outreach_icebreaker_text', ICEBREAKER_MAX],
    ['url', URL_MAX],
    ['urlHash', URL_HASH_MAX],
    ['relevantDocId', RELEVANT_DOC_MAX],
    ['sourceName', SOURCE_NAME_MAX],
    ['sourceDomain', SOURCE_DOMAIN_MAX],
    ['ingestSourceLabel', INGEST_SOURCE_LABEL_MAX],
  ];

  for (const [field, max] of strLimits) {
    if (typeof truncated[field] === 'string') {
      truncated[field] = (truncated[field] as string).substring(0, max);
    } else if (truncated[field] === null) {
      // Normalise null to undefined so optional fields are simply omitted from
      // Firestore documents rather than stored as null.
      delete truncated[field];
    }
  }

  // Drop empty embedding arrays — store only non-empty vectors.
  if (Array.isArray(truncated['embedding']) && (truncated['embedding'] as number[]).length === 0) {
    delete truncated['embedding'];
  }

  return BriefingSchema.parse(truncated);
}
