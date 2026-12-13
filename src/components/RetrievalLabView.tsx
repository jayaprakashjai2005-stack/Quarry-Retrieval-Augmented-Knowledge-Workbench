import React, { useState } from 'react';
import { AlertCircle, Search } from 'lucide-react';
import type { DocumentSummary, RetrievedChunk } from '../types.ts';

interface RetrievalLabViewProps {
  documents: DocumentSummary[];
  onOpenIngest: () => void;
}

export const RetrievalLabView: React.FC<RetrievalLabViewProps> = ({
  documents,
  onOpenIngest,
}) => {
  const [query, setQuery] = useState('How are split votes prevented during leader election?');
  const [topK, setTopK] = useState(5);
  const [alpha, setAlpha] = useState(0.72);
  const [minScore, setMinScore] = useState(0.15);
  const [results, setResults] = useState<RetrievedChunk[] | null>(null);
  const [timings, setTimings] = useState<{ embeddingMs: number; searchMs: number; totalCandidates: number } | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setIsSearching(true);
    setError(null);

    try {
      const response = await fetch('/api/retrieve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query.trim(), topK, alpha, minScore }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Retrieval request failed.');
      }
      setResults(payload.chunks ?? []);
      setTimings({
        embeddingMs: payload.embeddingMs ?? 0,
        searchMs: payload.searchMs ?? 0,
        totalCandidates: payload.totalCandidates ?? 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run retrieval search.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Retrieval Lab
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Benchmark hybrid retrieval directly against the vector store without synthesis. Tune semantic vs. lexical weighting and inspect candidate scores.
        </p>
      </div>

      <form
        onSubmit={handleRunSearch}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Enter a test retrieval query..."
              className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={isSearching || documents.length === 0 || !query.trim()}
            className="px-5 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isSearching ? 'Searching...' : 'Run Retrieval'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-2 border-t border-slate-100">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Top-K Results</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">{topK}</span>
            </div>
            <input
              type="range"
              min={1}
              max={12}
              step={1}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Vector Weight (Alpha)</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {alpha.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={alpha}
              onChange={(e) => setAlpha(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Min Score Cutoff</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {minScore.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.75}
              step={0.05}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
        </div>
      </form>

      {error && (
        <div className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {documents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900">No indexed chunks available</p>
          <p className="text-xs text-slate-500">
            Add at least one document before running retrieval benchmarks.
          </p>
          <button
            type="button"
            onClick={onOpenIngest}
            className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Add Document
          </button>
        </div>
      ) : results !== null ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-medium text-slate-900">
              {results.length} chunks returned
            </span>
            {timings && (
              <span className="font-mono tabular-nums text-slate-500">
                Scanned {timings.totalCandidates} chunks · Query embed {timings.embeddingMs}ms · Ranking {timings.searchMs}ms
              </span>
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {results.map((chunk) => (
              <div key={chunk.id} className="p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <span className="font-mono tabular-nums text-blue-700">#{chunk.rank}</span>
                    <span>{chunk.documentTitle}</span>
                    <span className="text-xs font-normal text-slate-500 font-mono tabular-nums">
                      Chunk {chunk.chunkIndex}/{chunk.totalChunks}
                    </span>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <span className="text-slate-500">
                      Vector <strong className="text-slate-900">{chunk.vectorScore.toFixed(4)}</strong>
                    </span>
                    <span className="text-slate-500">
                      Lexical <strong className="text-slate-900">{chunk.lexicalScore.toFixed(4)}</strong>
                    </span>
                    <span className="text-blue-700 font-semibold">
                      Hybrid {(chunk.hybridScore * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                  {chunk.content}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                  <span>
                    Offsets {chunk.startChar}–{chunk.endChar} · ~{chunk.tokenEstimate} tokens
                  </span>
                  {chunk.matchedTerms.length > 0 && (
                    <span>Matched terms: {chunk.matchedTerms.join(' · ')}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};
