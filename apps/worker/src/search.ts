import { provider } from './provider.ts';
import type { BoxSummary } from '@box/api';
import { cosineSimilarity, embedMany } from 'ai';

const MODEL = 'text-embedding-3-small';
const DIMENSIONS = 256;
const MIN_SIMILARITY = 0.4;
const MAX_SEMANTIC_RESULTS = 12;

export const summaries = `SELECT b.*,
  (SELECT COUNT(*) FROM items i WHERE i.box_id = b.id) AS item_count,
  (SELECT group_concat(name, ', ') FROM (SELECT name FROM items i WHERE i.box_id = b.id ORDER BY i.bag_id IS NOT NULL, position LIMIT 6)) AS preview`;
const numberMatch = 'CAST(b.number AS TEXT) = ?2';
export const keywordMatch = `(${numberMatch} OR instr(lower(b.title), lower(?1)) > 0
  OR instr(lower(b.room), lower(?1)) > 0 OR instr(lower(b.notes), lower(?1)) > 0
  OR EXISTS (SELECT 1 FROM items i WHERE i.box_id = b.id AND instr(lower(i.name), lower(?1)) > 0)
  OR EXISTS (SELECT 1 FROM bags g WHERE g.box_id = b.id AND instr(lower(g.name), lower(?1)) > 0))`;
// Bag names count as contents too ("bed frame screws"). Boxes without bags keep their cached vectors.
export const searchItems = `(SELECT substr(group_concat(name, ', '), 1, 1500) FROM
  (SELECT name FROM (SELECT name, 0 AS g, position FROM items i WHERE i.box_id = b.id
    UNION ALL SELECT name, 1 AS g, position FROM bags g WHERE g.box_id = b.id AND name <> '')
   ORDER BY g, position))`;
export const upsertEmbedding = `INSERT INTO box_search_embeddings (box_id, cache_key, embedding)
  SELECT id, ?, ? FROM boxes WHERE id = ?
  ON CONFLICT(box_id) DO UPDATE SET cache_key = excluded.cache_key, embedding = excluded.embedding`;

type SearchRow = BoxSummary & {
  keyword_match: 0 | 1 | null;
  search_items: string | null;
  cache_key: string | null;
  embedding: string | null;
};

export async function searchBoxes(
  db: D1Database,
  apiKey: string,
  houseId: string,
  query: string,
): Promise<BoxSummary[]> {
  if (!query) {
    const { results } = await db
      .prepare(`${summaries} FROM boxes b WHERE b.house_id = ? ORDER BY b.number DESC`)
      .bind(houseId)
      .all<BoxSummary>();
    return results;
  }

  // Printed bag codes identify a box and one of its bags. Keep bare terms like "3M" searchable.
  const { box, code } =
    /^(?:bag(?:\s*#)?|#)\s*(?<box>\d+)(?<code>[a-z])$/i.exec(query)?.groups ?? {};
  if (box && code) {
    const { results } = await db
      .prepare(
        `${summaries} FROM boxes b JOIN bags g ON g.box_id = b.id
         WHERE b.house_id = ? AND b.number = ? AND g.code = ?`,
      )
      .bind(houseId, box, code.toUpperCase())
      .all<BoxSummary>();
    return results;
  }

  // "12", "#12" or "box 12". Only a prefixed number is certainly a box number.
  const { prefix, digits } =
    /^(?<prefix>box\s*#?\s*|#\s*)?(?<digits>\d+)$/i.exec(query)?.groups ?? {};
  const number = digits?.replace(/^0+(?=\d)/, '') ?? '';
  if (prefix) {
    const { results } = await db
      .prepare(`${summaries} FROM boxes b WHERE b.house_id = ? AND CAST(b.number AS TEXT) = ?`)
      .bind(houseId, number)
      .all<BoxSummary>();
    return results;
  }

  if (!digits && query.length <= 512 && /\p{L}/u.test(query)) {
    try {
      const { results } = await db
        .prepare(
          `${summaries}, ${keywordMatch} AS keyword_match, ${searchItems} AS search_items, e.cache_key, e.embedding
         FROM boxes b LEFT JOIN box_search_embeddings e ON e.box_id = b.id
         WHERE b.house_id = ?3
         ORDER BY b.number DESC`,
        )
        .bind(query, number, houseId)
        .all<SearchRow>();

      return await rankMatches(db, apiKey, query, results);
    } catch (error) {
      // Keyword search below still answers.
      console.warn(
        'Semantic box search unavailable',
        error instanceof Error ? error.name : 'Unknown error',
      );
    }
  }

  const { results } = await db
    .prepare(
      `${summaries} FROM boxes b WHERE b.house_id = ?3 AND ${keywordMatch} ORDER BY ${numberMatch} DESC, b.number DESC`,
    )
    .bind(query, number, houseId)
    .all<BoxSummary>();
  return results;
}

export function embeddingDocument(title: string, room: string | null, items: string | null) {
  // Keep notes in keyword search. Embeddings only need the labels and item names.
  const input = [title.slice(0, 80), room?.slice(0, 100), items].filter(Boolean).join('\n');
  return { input, cacheKey: `${MODEL}:${DIMENSIONS}\n${input}` };
}

export async function embedSearchTexts(apiKey: string, values: string[]) {
  const openai = provider(apiKey);
  const { embeddings } = await embedMany({
    model: openai.embedding(MODEL),
    values,
    providerOptions: { openai: { dimensions: DIMENSIONS } },
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(4000),
  });
  return embeddings;
}

async function rankMatches(db: D1Database, apiKey: string, query: string, rows: SearchRow[]) {
  const keywords: BoxSummary[] = [];
  const candidates = rows.flatMap(
    ({ keyword_match, search_items, cache_key, embedding, ...box }) => {
      if (keyword_match) {
        keywords.push(box);
        return [];
      }
      const { input, cacheKey } = embeddingDocument(box.title, box.room, search_items);
      if (!input.trim()) {
        return [];
      }

      // A changed input invalidates its vector, including edits made during a concurrent search.
      const cached = cache_key === cacheKey && embedding;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- our own cache, written by upsertEmbedding below
      const vector = cached ? (JSON.parse(cached) as number[]) : undefined;
      return [{ box, input, cacheKey, vector }];
    },
  );
  if (candidates.length === 0) {
    return keywords;
  }

  const missing = candidates.filter((candidate) => !candidate.vector);
  const [queryVector, ...newVectors] = await embedSearchTexts(apiKey, [
    query,
    ...missing.map(({ input }) => input),
  ]);
  if (!queryVector) {
    return keywords;
  }

  if (missing.length > 0) {
    const upsert = db.prepare(upsertEmbedding);
    const writes = missing.map((candidate, index) => {
      candidate.vector = newVectors[index];
      return upsert.bind(candidate.cacheKey, JSON.stringify(candidate.vector), candidate.box.id);
    });
    // The matches are usable even if D1 cannot persist the cache.
    await db.batch(writes).catch(() => {
      console.warn('Could not cache box search embeddings');
    });
  }

  const related = candidates
    .map(({ box, vector }) => ({ box, score: vector ? cosineSimilarity(queryVector, vector) : 0 }))
    .filter(({ score }) => score >= MIN_SIMILARITY)
    .toSorted((a, b) => b.score - a.score || b.box.number - a.box.number)
    .slice(0, MAX_SEMANTIC_RESULTS)
    .map(({ box }) => box);
  return [...keywords, ...related];
}
