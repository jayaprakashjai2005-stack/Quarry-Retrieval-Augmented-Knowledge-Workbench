import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  ChunkDetail,
  CorpusStats,
  DocumentSummary,
  RetrievedChunk,
} from '../src/types.ts';
import { SAMPLE_DOCUMENTS } from './sampleCorpus.ts';

export const EMBEDDING_MODEL = 'gemini-embedding-2';
export const GENERATION_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_GENERATION_MODEL = 'gemini-3.1-flash-lite';

interface StoredChunk {
  id: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  totalChunks: number;
  content: string;
  startChar: number;
  endChar: number;
  tokenEstimate: number;
  embedding: number[];
}

interface StoredDocument {
  id: string;
  title: string;
  sourceType: 'pdf' | 'markdown' | 'text' | 'csv' | 'json' | 'sample';
  fileName: string;
  charCount: number;
  wordCount: number;
  chunkCount: number;
  chunkSize: number;
  chunkOverlap: number;
  embeddingDimensions: number;
  createdAt: string;
  preview: string;
}

interface KnowledgeBaseStore {
  documents: StoredDocument[];
  chunks: StoredChunk[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'knowledge-base.json');

let storeCache: KnowledgeBaseStore | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable embeddings and grounded generation.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function loadStore(): KnowledgeBaseStore {
  if (storeCache) {
    return storeCache;
  }
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as KnowledgeBaseStore;
      if (Array.isArray(parsed.documents) && Array.isArray(parsed.chunks)) {
        storeCache = parsed;
        return storeCache;
      }
    }
  } catch (err) {
    console.error('Failed to read knowledge-base store, starting fresh:', err);
  }
  storeCache = { documents: [], chunks: [] };
  return storeCache;
}

function saveStore(store: KnowledgeBaseStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
  storeCache = store;
}

function normalizeVector(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm === 0) return vec;
  const out = new Array<number>(vec.length);
  for (let i = 0; i < vec.length; i++) {
    out[i] = vec[i] / norm;
  }
  return out;
}

function vectorNorm(vec: number[]): number {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  return Math.sqrt(sumSq);
}

function cosineSimilarityNormalized(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
  }
  return Math.max(0, Math.min(1, dot));
}

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'that', 'the', 'to', 'was', 'were',
  'will', 'with', 'what', 'when', 'where', 'which', 'who', 'why', 'how', 'can',
  'could', 'should', 'would', 'do', 'does', 'did', 'or', 'not', 'this', 'these',
  'those', 'about', 'into', 'than', 'then', 'there', 'their', 'they', 'them',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\-_]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

function computeLexicalScore(
  queryTokens: string[],
  chunkText: string,
  avgChunkLen: number
): { score: number; matchedTerms: string[] } {
  if (queryTokens.length === 0) {
    return { score: 0, matchedTerms: [] };
  }
  const lower = chunkText.toLowerCase();
  const docTokens = tokenize(chunkText);
  const docLen = Math.max(1, docTokens.length);
  const tfMap = new Map<string, number>();
  for (const t of docTokens) {
    tfMap.set(t, (tfMap.get(t) ?? 0) + 1);
  }

  const uniqueQuery = Array.from(new Set(queryTokens));
  const matchedTerms: string[] = [];
  const k1 = 1.2;
  const b = 0.75;
  let bm25Sum = 0;

  for (const qt of uniqueQuery) {
    const tf = tfMap.get(qt) ?? 0;
    const substringMatch = tf === 0 && lower.includes(qt) ? 0.5 : 0;
    const effectiveTf = tf > 0 ? tf : substringMatch;
    if (effectiveTf > 0) {
      matchedTerms.push(qt);
      const numerator = effectiveTf * (k1 + 1);
      const denominator = effectiveTf + k1 * (1 - b + b * (docLen / Math.max(1, avgChunkLen)));
      bm25Sum += numerator / denominator;
    }
  }

  // Normalize to [0, 1] relative to maximum possible query match
  const maxPossible = uniqueQuery.length * (k1 + 1);
  const coverage = matchedTerms.length / uniqueQuery.length;
  const rawNormalized = Math.min(1, bm25Sum / Math.max(1, maxPossible * 0.75));
  const score = Math.min(1, 0.55 * coverage + 0.45 * rawNormalized);
  return { score, matchedTerms };
}

export interface TextChunkSlice {
  content: string;
  startChar: number;
  endChar: number;
}

export function chunkText(
  rawText: string,
  chunkSize = 750,
  chunkOverlap = 120
): TextChunkSlice[] {
  const cleaned = rawText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const safeSize = Math.max(200, Math.min(2400, chunkSize));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeSize * 0.4), chunkOverlap));

  const slices: TextChunkSlice[] = [];
  let cursor = 0;

  while (cursor < cleaned.length) {
    let end = Math.min(cleaned.length, cursor + safeSize);

    if (end < cleaned.length) {
      // Prefer breaking on paragraph, then sentence, then space
      const windowStart = cursor + Math.floor(safeSize * 0.55);
      const sliceWindow = cleaned.slice(windowStart, end);

      const paraBreak = sliceWindow.lastIndexOf('\n\n');
      const lineBreak = sliceWindow.lastIndexOf('\n');
      const sentenceBreak = Math.max(
        sliceWindow.lastIndexOf('. '),
        sliceWindow.lastIndexOf('? '),
        sliceWindow.lastIndexOf('! ')
      );
      const spaceBreak = sliceWindow.lastIndexOf(' ');

      if (paraBreak !== -1) {
        end = windowStart + paraBreak + 2;
      } else if (sentenceBreak !== -1) {
        end = windowStart + sentenceBreak + 2;
      } else if (lineBreak !== -1) {
        end = windowStart + lineBreak + 1;
      } else if (spaceBreak !== -1) {
        end = windowStart + spaceBreak + 1;
      }
    }

    const content = cleaned.slice(cursor, end).trim();
    if (content.length > 0) {
      slices.push({
        content,
        startChar: cursor,
        endChar: end,
      });
    }

    if (end >= cleaned.length) {
      break;
    }

    const nextCursor = end - safeOverlap;
    cursor = nextCursor > cursor ? nextCursor : end;
  }

  return slices;
}

function isTransientApiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('Service Unavailable') ||
    msg.includes('high demand') ||
    msg.includes('500') ||
    msg.includes('INTERNAL') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 700
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientApiError(err) || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 250);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}

async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ai = getGeminiClient();
  const concurrency = 5;
  const allVectors: number[][] = new Array(texts.length);

  for (let i = 0; i < texts.length; i += concurrency) {
    const slice = texts.slice(i, i + concurrency);
    const results = await Promise.all(
      slice.map(async (text) => {
        const result = await withRetry(() =>
          ai.models.embedContent({
            model: EMBEDDING_MODEL,
            contents: text,
          })
        );
        const values = result.embeddings?.[0]?.values ?? [];
        if (values.length === 0) {
          throw new Error('Received empty embedding vector from Gemini API.');
        }
        return normalizeVector(values);
      })
    );
    for (let j = 0; j < results.length; j++) {
      allVectors[i + j] = results[j];
    }
  }

  return allVectors;
}

export function getCorpusOverview(): {
  documents: DocumentSummary[];
  stats: CorpusStats;
} {
  const store = loadStore();
  const totalCharacters = store.documents.reduce((acc, d) => acc + d.charCount, 0);
  const embeddingDimensions =
    store.documents[0]?.embeddingDimensions ??
    store.chunks[0]?.embedding.length ??
    0;

  const sampleIds = new Set(SAMPLE_DOCUMENTS.map((s) => s.id));
  const sampleCorpusLoaded = store.documents.some((d) => sampleIds.has(d.id));

  return {
    documents: [...store.documents].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    ),
    stats: {
      documentCount: store.documents.length,
      chunkCount: store.chunks.length,
      totalCharacters,
      embeddingDimensions,
      embeddingModel: EMBEDDING_MODEL,
      generationModel: GENERATION_MODEL,
      sampleCorpusLoaded,
    },
  };
}

export function getDocumentChunks(docId: string): ChunkDetail[] {
  const store = loadStore();
  return store.chunks
    .filter((c) => c.documentId === docId)
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
    .map((c) => ({
      id: c.id,
      documentId: c.documentId,
      documentTitle: c.documentTitle,
      chunkIndex: c.chunkIndex,
      totalChunks: c.totalChunks,
      content: c.content,
      startChar: c.startChar,
      endChar: c.endChar,
      tokenEstimate: c.tokenEstimate,
      embeddingPreview: c.embedding.slice(0, 12).map((n) => Number(n.toFixed(4))),
      embeddingNorm: Number(vectorNorm(c.embedding).toFixed(4)),
    }));
}

export async function ingestDocument(params: {
  id?: string;
  title: string;
  fileName: string;
  sourceType: 'pdf' | 'markdown' | 'text' | 'csv' | 'json' | 'sample';
  content: string;
  chunkSize?: number;
  chunkOverlap?: number;
}): Promise<DocumentSummary> {
  const chunkSize = params.chunkSize ?? 750;
  const chunkOverlap = params.chunkOverlap ?? 120;

  const slices = chunkText(params.content, chunkSize, chunkOverlap);
  if (slices.length === 0) {
    throw new Error('Document contains no readable text content to index.');
  }

  const vectors = await embedTexts(slices.map((s) => s.content));
  const docId = params.id ?? `doc-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  const dimensions = vectors[0]?.length ?? 0;
  const words = params.content.trim().split(/\s+/).filter(Boolean).length;

  const docSummary: StoredDocument = {
    id: docId,
    title: params.title.trim() || params.fileName,
    sourceType: params.sourceType,
    fileName: params.fileName,
    charCount: params.content.length,
    wordCount: words,
    chunkCount: slices.length,
    chunkSize,
    chunkOverlap,
    embeddingDimensions: dimensions,
    createdAt,
    preview: params.content.replace(/\s+/g, ' ').trim().slice(0, 220),
  };

  const newChunks: StoredChunk[] = slices.map((slice, idx) => ({
    id: `${docId}-c${idx + 1}`,
    documentId: docId,
    documentTitle: docSummary.title,
    chunkIndex: idx + 1,
    totalChunks: slices.length,
    content: slice.content,
    startChar: slice.startChar,
    endChar: slice.endChar,
    tokenEstimate: Math.max(1, Math.round(slice.content.length / 4)),
    embedding: vectors[idx],
  }));

  const store = loadStore();
  // Replace if same id exists
  store.documents = store.documents.filter((d) => d.id !== docId);
  store.chunks = store.chunks.filter((c) => c.documentId !== docId);

  store.documents.push(docSummary);
  store.chunks.push(...newChunks);
  saveStore(store);

  return docSummary;
}

export async function seedSampleCorpus(): Promise<DocumentSummary[]> {
  const store = loadStore();
  const existingIds = new Set(store.documents.map((d) => d.id));
  const added: DocumentSummary[] = [];

  for (const sample of SAMPLE_DOCUMENTS) {
    if (!existingIds.has(sample.id)) {
      const doc = await ingestDocument({
        id: sample.id,
        title: sample.title,
        fileName: sample.fileName,
        sourceType: sample.sourceType,
        content: sample.content,
        chunkSize: 720,
        chunkOverlap: 110,
      });
      added.push(doc);
    }
  }
  return added;
}

export function deleteDocument(docId: string): boolean {
  const store = loadStore();
  const prevLen = store.documents.length;
  store.documents = store.documents.filter((d) => d.id !== docId);
  store.chunks = store.chunks.filter((c) => c.documentId !== docId);
  if (store.documents.length !== prevLen) {
    saveStore(store);
    return true;
  }
  return false;
}

export async function retrieveChunks(options: {
  query: string;
  topK?: number;
  alpha?: number;
  minScore?: number;
  documentIds?: string[];
}): Promise<{
  chunks: RetrievedChunk[];
  embeddingMs: number;
  searchMs: number;
  totalCandidates: number;
}> {
  const store = loadStore();
  const topK = Math.max(1, Math.min(12, options.topK ?? 5));
  const alpha = Math.max(0, Math.min(1, options.alpha ?? 0.72));
  const minScore = Math.max(0, Math.min(0.95, options.minScore ?? 0.25));

  const filterSet =
    options.documentIds && options.documentIds.length > 0
      ? new Set(options.documentIds)
      : null;

  const candidates = filterSet
    ? store.chunks.filter((c) => filterSet.has(c.documentId))
    : store.chunks;

  if (candidates.length === 0) {
    return { chunks: [], embeddingMs: 0, searchMs: 0, totalCandidates: 0 };
  }

  const tEmbedStart = performance.now();
  const [queryVector] = await embedTexts([options.query]);
  const embeddingMs = Math.round(performance.now() - tEmbedStart);

  const tSearchStart = performance.now();
  const queryTokens = tokenize(options.query);
  const avgChunkLen =
    candidates.reduce((sum, c) => sum + tokenize(c.content).length, 0) /
    Math.max(1, candidates.length);

  const scored = candidates.map((chunk) => {
    const vectorScore = cosineSimilarityNormalized(queryVector, chunk.embedding);
    const { score: lexicalScore, matchedTerms } = computeLexicalScore(
      queryTokens,
      chunk.content,
      avgChunkLen
    );
    const hybridScore = alpha * vectorScore + (1 - alpha) * lexicalScore;

    return {
      chunk,
      vectorScore: Number(vectorScore.toFixed(4)),
      lexicalScore: Number(lexicalScore.toFixed(4)),
      hybridScore: Number(hybridScore.toFixed(4)),
      matchedTerms,
    };
  });

  scored.sort((a, b) => b.hybridScore - a.hybridScore);

  const filtered = scored.filter((item) => item.hybridScore >= minScore);
  const selected = (filtered.length > 0 ? filtered : scored.slice(0, 1)).slice(0, topK);
  const searchMs = Math.max(1, Math.round(performance.now() - tSearchStart));

  const retrieved: RetrievedChunk[] = selected.map((item, idx) => ({
    rank: idx + 1,
    id: item.chunk.id,
    documentId: item.chunk.documentId,
    documentTitle: item.chunk.documentTitle,
    chunkIndex: item.chunk.chunkIndex,
    totalChunks: item.chunk.totalChunks,
    content: item.chunk.content,
    startChar: item.chunk.startChar,
    endChar: item.chunk.endChar,
    tokenEstimate: item.chunk.tokenEstimate,
    vectorScore: item.vectorScore,
    lexicalScore: item.lexicalScore,
    hybridScore: item.hybridScore,
    matchedTerms: item.matchedTerms,
  }));

  return {
    chunks: retrieved,
    embeddingMs,
    searchMs,
    totalCandidates: candidates.length,
  };
}

export async function streamGroundedAnswer(params: {
  query: string;
  chunks: RetrievedChunk[];
  reasoningMode?: 'fast' | 'balanced';
  onToken: (textChunk: string) => void;
}): Promise<{ fullText: string; generationMs: number; modelUsed: string }> {
  const ai = getGeminiClient();
  const tStart = performance.now();

  if (params.chunks.length === 0) {
    const msg =
      'No indexed documents or matching passages are currently in scope. Add documents or broaden your active corpus filter to answer this question.';
    params.onToken(msg);
    return { fullText: msg, generationMs: 0, modelUsed: GENERATION_MODEL };
  }

  const contextBlock = params.chunks
    .map(
      (c) =>
        `[${c.rank}] Source: "${c.documentTitle}" (Chunk ${c.chunkIndex}/${c.totalChunks}, Hybrid Score: ${c.hybridScore.toFixed(3)})\n${c.content}`
    )
    .join('\n\n---\n\n');

  const systemInstruction = `You are a precision Retrieval-Augmented Generation (RAG) synthesis engine.
Follow these strict grounding rules:
1. Answer ONLY using facts explicitly present in the provided numbered context passages ([1], [2], etc.).
2. Cite your sources inline immediately after each factual claim using square brackets like [1] or [1][2].
3. If the provided passages do not contain enough evidence to answer part or all of the user's question, state clearly what is missing or unverified rather than guessing or relying on outside knowledge.
4. Format your response cleanly with short paragraphs or structured bullet points where helpful, preserving exact numbers, thresholds, and terminology from the source text.
5. Keep responses concise, thorough, and strictly faithful to the retrieved passages.`;

  const prompt = `Retrieved Context Passages:\n\n${contextBlock}\n\n---\n\nUser Question: ${params.query}\n\nGrounded Answer (with inline [n] citations):`;

  const tryStreamWithModel = async (
    model: string,
    thinkingLevel: ThinkingLevel
  ): Promise<string> => {
    let emittedAny = false;
    let accumulated = '';

    const attemptOnce = async () => {
      emittedAny = false;
      accumulated = '';
      const stream = await ai.models.generateContentStream({
        model,
        contents: prompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel },
        },
      });
      for await (const chunk of stream) {
        const delta = chunk.text ?? '';
        if (delta) {
          emittedAny = true;
          accumulated += delta;
          params.onToken(delta);
        }
      }
      return accumulated;
    };

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        return await attemptOnce();
      } catch (err) {
        if (emittedAny || !isTransientApiError(err) || attempt === 3) {
          throw err;
        }
        const delay = 800 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 250);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
    return accumulated;
  };

  const primaryThinking =
    params.reasoningMode === 'balanced' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;

  let fullText = '';
  let modelUsed = GENERATION_MODEL;

  try {
    fullText = await tryStreamWithModel(GENERATION_MODEL, primaryThinking);
  } catch (err) {
    if (isTransientApiError(err)) {
      modelUsed = FALLBACK_GENERATION_MODEL;
      fullText = await tryStreamWithModel(FALLBACK_GENERATION_MODEL, ThinkingLevel.LOW);
    } else {
      throw err;
    }
  }

  const generationMs = Math.round(performance.now() - tStart);
  return { fullText, generationMs, modelUsed };
}
