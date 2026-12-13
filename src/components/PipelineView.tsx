import React, { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import type { ChunkDetail, CorpusStats, DocumentSummary } from '../types.ts';

interface PipelineViewProps {
  documents: DocumentSummary[];
  stats: CorpusStats | null;
  selectedDocId: string | null;
  onSelectDocId: (docId: string) => void;
}

export const PipelineView: React.FC<PipelineViewProps> = ({
  documents,
  stats,
  selectedDocId,
  onSelectDocId,
}) => {
  const [chunks, setChunks] = useState<ChunkDetail[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const activeDocId = selectedDocId ?? documents[0]?.id ?? null;

  useEffect(() => {
    if (!activeDocId) {
      setChunks([]);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    fetch(`/api/corpus/${encodeURIComponent(activeDocId)}/chunks`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) {
          setChunks(data.chunks ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setChunks([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeDocId]);

  const activeDoc = documents.find((d) => d.id === activeDocId) ?? null;

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Pipeline & Chunk Inspector
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Inspect how source documents are segmented into overlapping passages and mapped to normalized embedding vectors.
        </p>
      </div>

      {/* Pipeline Stages Overview */}
      <div className="grid grid-cols-1 md:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y md:divide-y-0 md:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-[11px] font-mono text-slate-500">01. Ingestion</div>
          <div className="text-sm font-semibold text-slate-900 mt-1">PDF & Text Extraction</div>
          <div className="text-xs text-slate-600 mt-1">
            Sentence-aware sliding window splitter with configurable character overlap.
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-mono text-slate-500">02. Embedding</div>
          <div className="text-sm font-semibold text-slate-900 mt-1">
            {stats?.embeddingModel ?? 'gemini-embedding-2'}
          </div>
          <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {stats?.embeddingDimensions
              ? `${stats.embeddingDimensions}-dim L2-normalized vectors`
              : 'Dense vector representation'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-mono text-slate-500">03. Retrieval</div>
          <div className="text-sm font-semibold text-slate-900 mt-1">Hybrid Cosine + BM25</div>
          <div className="text-xs text-slate-600 mt-1">
            Combines semantic vector similarity with exact-term lexical weighting.
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-mono text-slate-500">04. Synthesis</div>
          <div className="text-sm font-semibold text-slate-900 mt-1">
            {stats?.generationModel ?? 'gemini-4-hydrogen'}
          </div>
          <div className="text-xs text-slate-600 mt-1">
            Streams citation-grounded answers constrained to retrieved evidence.
          </div>
        </div>
      </div>

      {/* Document Chunk Browser */}
      {documents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Layers className="w-6 h-6 text-slate-300 mx-auto" />
          <p className="text-sm font-medium text-slate-900">No indexed documents to inspect</p>
          <p className="text-xs text-slate-500">
            Index a document from the Documents or Ask tab to examine its chunk boundaries and embeddings.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-6 items-start">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900">
              Select Document
            </div>
            <div className="divide-y divide-slate-200">
              {documents.map((doc) => {
                const isSelected = doc.id === activeDocId;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => onSelectDocId(doc.id)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className={`text-xs font-medium truncate ${isSelected ? 'text-blue-700' : 'text-slate-900'}`}>
                      {doc.title}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                      {doc.chunkCount} chunks · {doc.chunkSize}/{doc.chunkOverlap} window
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 truncate">
                {activeDoc?.title ?? 'Document Chunks'}
              </span>
              {activeDoc && (
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  {activeDoc.embeddingDimensions}d vector · {activeDoc.chunkCount} slices
                </span>
              )}
            </div>

            {isLoading ? (
              <div className="p-6 space-y-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 bg-slate-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {chunks.map((chunk) => (
                  <div key={chunk.id} className="p-5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        Chunk {chunk.chunkIndex} of {chunk.totalChunks}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        Chars {chunk.startChar}–{chunk.endChar} · ~{chunk.tokenEstimate} tokens · L2 norm {chunk.embeddingNorm.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                      {chunk.content}
                    </p>
                    <div className="pt-1 text-[11px] font-mono tabular-nums text-slate-400 truncate">
                      vec[0..11] = [{chunk.embeddingPreview.join(', ')}, ...]
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
