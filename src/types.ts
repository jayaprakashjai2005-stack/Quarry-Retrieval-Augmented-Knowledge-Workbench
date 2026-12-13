export interface DocumentSummary {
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

export interface ChunkDetail {
  id: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  totalChunks: number;
  content: string;
  startChar: number;
  endChar: number;
  tokenEstimate: number;
  embeddingPreview: number[];
  embeddingNorm: number;
}

export interface RetrievedChunk {
  rank: number;
  id: string;
  documentId: string;
  documentTitle: string;
  chunkIndex: number;
  totalChunks: number;
  content: string;
  startChar: number;
  endChar: number;
  tokenEstimate: number;
  vectorScore: number;
  lexicalScore: number;
  hybridScore: number;
  matchedTerms: string[];
}

export interface RetrievalParams {
  topK: number;
  alpha: number; // 0 = pure lexical, 1 = pure vector
  minScore: number;
  documentIds?: string[];
  reasoningMode?: 'fast' | 'balanced';
}

export interface AskTurn {
  id: string;
  question: string;
  answer: string;
  citations: number[];
  retrievedChunks: RetrievedChunk[];
  timings: {
    embeddingMs: number;
    searchMs: number;
    generationMs: number;
    totalMs: number;
  };
  params: RetrievalParams;
  model: string;
  status: 'streaming' | 'complete' | 'error';
  errorMessage?: string;
  createdAt: string;
}

export interface CorpusStats {
  documentCount: number;
  chunkCount: number;
  totalCharacters: number;
  embeddingDimensions: number;
  embeddingModel: string;
  generationModel: string;
  sampleCorpusLoaded: boolean;
}
