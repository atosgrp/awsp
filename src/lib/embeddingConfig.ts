/**
 * Embedding model configuration — single source of truth.
 *
 * Both server.ts and src/scripts/syncDocsWorker.ts import these constants so
 * that a model upgrade only requires a change in one place.
 *
 * Model lifecycle notes:
 *  - gemini-embedding-001  →  current stable model (GA as of 2025)
 *  - text-embedding-004    →  deprecated on 2026-01-14; returns HTTP 404 NOT_FOUND
 *  - text-embedding-latest →  was deprecated and removed from the v1beta endpoint
 *
 * gemini-embedding-001 defaults to 3072 dimensions but supports 768 via
 * outputDimensionality (Matryoshka Representation Learning).  We use 768 to
 * remain compatible with the existing Firestore COSINE vector index.
 *
 * When upgrading to a new model, update EMBEDDING_MODEL and EMBEDDING_DIMENSIONS
 * here, recreate the Firestore vector index if the dimension changes, and
 * re-run syncDocsWorker to re-vectorise all documents.
 */
export const EMBEDDING_MODEL = 'gemini-embedding-001';

/**
 * Output dimensionality for the embedding vectors.
 * Must match the Firestore COSINE vector index dimension.
 */
export const EMBEDDING_DIMENSIONS = 768;
