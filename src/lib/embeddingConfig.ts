/**
 * Embedding model configuration — single source of truth.
 *
 * Both server.ts and src/scripts/syncDocsWorker.ts import this constant so
 * that a model upgrade only requires a change in one place.
 *
 * Model lifecycle notes:
 *  - text-embedding-004  →  current stable model (as of 2024-Q3)
 *  - text-embedding-latest was deprecated and is no longer available on the
 *    v1beta endpoint; requests return HTTP 404 NOT_FOUND.
 *
 * When Google releases a new version, update EMBEDDING_MODEL here and
 * re-run syncDocsWorker to re-vectorise all documents with the new model.
 */
export const EMBEDDING_MODEL = 'text-embedding-004';
