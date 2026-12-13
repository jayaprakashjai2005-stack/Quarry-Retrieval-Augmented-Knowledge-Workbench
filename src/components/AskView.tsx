import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  BookOpen,
  Check,
  Database,
  FileText,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AskTurn,
  CorpusStats,
  DocumentSummary,
  RetrievalParams,
  RetrievedChunk,
} from '../types.ts';
import { MarkdownAnswer } from './MarkdownAnswer.tsx';

interface AskViewProps {
  documents: DocumentSummary[];
  stats: CorpusStats | null;
  turns: AskTurn[];
  setTurns: React.Dispatch<React.SetStateAction<AskTurn[]>>;
  isSeeding: boolean;
  onSeedSampleCorpus: () => void;
  onOpenIngest: () => void;
}

const STARTER_QUESTIONS = [
  'How does Raft prevent split votes during leader elections, and what happens when a server sees a higher term?',
  'What are the maximum freeze-thaw limits and standard curve QC acceptance criteria in SOP-418?',
  'Under the Zero-Trust policy, what is the maximum SPIFFE mTLS certificate TTL and secret rotation schedule?',
];

export const AskView: React.FC<AskViewProps> = ({
  documents,
  stats,
  turns,
  setTurns,
  isSeeding,
  onSeedSampleCorpus,
  onOpenIngest,
}) => {
  const [question, setQuestion] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [topK, setTopK] = useState(5);
  const [alpha, setAlpha] = useState(0.72);
  const [minScore, setMinScore] = useState(0.25);
  const [reasoningMode, setReasoningMode] = useState<'fast' | 'balanced'>('fast');
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const chunkRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Keep selectedDocIds synchronized when documents change (default = all in scope when empty means all)
  const effectiveTurn =
    turns.find((t) => t.id === activeTurnId) ?? turns[turns.length - 1] ?? null;

  useEffect(() => {
    if (turns.length > 0 && !activeTurnId) {
      setActiveTurnId(turns[turns.length - 1].id);
    }
  }, [turns, activeTurnId]);

  const handleToggleDocScope = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleSelectCitation = (turnId: string, rank: number) => {
    setActiveTurnId(turnId);
    setActiveCitation(rank);
    setTimeout(() => {
      chunkRefs.current[rank]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const submitQuestion = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || isStreaming) return;

    const turnId = `turn-${Date.now()}`;
    const params: RetrievalParams = {
      topK,
      alpha,
      minScore,
      documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
      reasoningMode,
    };

    const initialTurn: AskTurn = {
      id: turnId,
      question: trimmed,
      answer: '',
      citations: [],
      retrievedChunks: [],
      timings: { embeddingMs: 0, searchMs: 0, generationMs: 0, totalMs: 0 },
      params,
      model: stats?.generationModel ?? 'gemini-4-hydrogen',
      status: 'streaming',
      createdAt: new Date().toISOString(),
    };

    setTurns((prev) => [...prev, initialTurn]);
    setActiveTurnId(turnId);
    setActiveCitation(null);
    setQuestion('');
    setIsStreaming(true);

    setTimeout(() => {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);

    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          topK,
          alpha,
          minScore,
          documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
          reasoningMode,
        }),
      });

      if (!response.ok || !response.body) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(errPayload.error || `Request failed (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const processEventBlock = (block: string) => {
        const lines = block.split('\n');
        let eventName = 'message';
        let dataRaw = '';
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataRaw += line.slice(5).trim();
          }
        }
        if (!dataRaw) return;
        const data = JSON.parse(dataRaw);

        if (eventName === 'retrieval') {
          const chunks = (data.chunks ?? []) as RetrievedChunk[];
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    retrievedChunks: chunks,
                    timings: {
                      ...t.timings,
                      embeddingMs: data.embeddingMs ?? 0,
                      searchMs: data.searchMs ?? 0,
                    },
                  }
                : t
            )
          );
        } else if (eventName === 'token') {
          const delta = String(data.text ?? '');
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId ? { ...t, answer: t.answer + delta } : t
            )
          );
        } else if (eventName === 'done') {
          const fullText = String(data.fullText ?? '');
          const foundCites = Array.from(fullText.matchAll(/\[(\d+)\]/g))
            .map((m) => parseInt(m[1], 10))
            .filter((n) => !Number.isNaN(n));
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    answer: fullText || t.answer,
                    citations: Array.from(new Set(foundCites)),
                    timings: data.timings ?? t.timings,
                    model: data.model ?? t.model,
                    status: 'complete',
                  }
                : t
            )
          );
        } else if (eventName === 'error') {
          setTurns((prev) =>
            prev.map((t) =>
              t.id === turnId
                ? {
                    ...t,
                    status: 'error',
                    errorMessage: data.message || 'Grounded synthesis failed.',
                  }
                : t
            )
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() ?? '';
        for (const part of parts) {
          if (part.trim()) processEventBlock(part);
        }
      }
      if (buffer.trim()) {
        processEventBlock(buffer);
      }
    } catch (err) {
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                status: 'error',
                errorMessage: err instanceof Error ? err.message : 'Network error during RAG request.',
              }
            : t
        )
      );
    } finally {
      setIsStreaming(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitQuestion(question);
  };

  const scopeCount = selectedDocIds.length === 0 ? documents.length : selectedDocIds.length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_380px] h-[calc(100vh-57px)] bg-slate-50 overflow-hidden">
      {/* Left Sidebar: Corpus Scope & Retrieval Parameters */}
      <aside className="hidden lg:flex flex-col border-r border-slate-200 bg-white overflow-y-auto">
        <div className="p-4 border-b border-slate-200">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-slate-500" />
              <span>Corpus Scope</span>
            </h2>
            {selectedDocIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedDocIds([])}
                className="text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                Use All
              </button>
            )}
          </div>
          <p className="text-xs text-slate-500 mb-3">
            {documents.length === 0
              ? 'No documents indexed yet.'
              : selectedDocIds.length === 0
              ? `Searching across all ${documents.length} indexed documents.`
              : `Filtered to ${selectedDocIds.length} of ${documents.length} documents.`}
          </p>

          {documents.length === 0 ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={onSeedSampleCorpus}
                disabled={isSeeding}
                className="w-full px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {isSeeding ? 'Indexing Sample Corpus...' : 'Load Sample Corpus'}
              </button>
              <button
                type="button"
                onClick={onOpenIngest}
                className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Upload Custom File
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              {documents.map((doc) => {
                const isExplicit = selectedDocIds.includes(doc.id);
                const isIncluded = selectedDocIds.length === 0 || isExplicit;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => handleToggleDocScope(doc.id)}
                    className={`w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      isExplicit
                        ? 'bg-blue-50/70 text-slate-900'
                        : 'hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                        isExplicit
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : isIncluded
                          ? 'border-slate-300 bg-white'
                          : 'border-slate-200 bg-slate-100'
                      }`}
                    >
                      {isExplicit && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium truncate">{doc.title}</span>
                      <span className="block text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {doc.chunkCount} chunks · {doc.sourceType}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="p-4 space-y-4">
          <h2 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            <span>Retrieval Parameters</span>
          </h2>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="param-topk" className="text-slate-600">
                Top-K Passages
              </label>
              <span className="font-mono tabular-nums font-medium text-slate-900">{topK}</span>
            </div>
            <input
              id="param-topk"
              type="range"
              min={2}
              max={10}
              step={1}
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="param-alpha" className="text-slate-600">
                Vector Weight (Alpha)
              </label>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {Math.round(alpha * 100)}% / {Math.round((1 - alpha) * 100)}%
              </span>
            </div>
            <input
              id="param-alpha"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={alpha}
              onChange={(e) => setAlpha(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-slate-400 mt-0.5">
              <span>Lexical</span>
              <span>Semantic</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="param-minscore" className="text-slate-600">
                Min Hybrid Score
              </label>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {minScore.toFixed(2)}
              </span>
            </div>
            <input
              id="param-minscore"
              type="range"
              min={0}
              max={0.7}
              step={0.05}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <span className="block text-xs text-slate-600 mb-1.5">Synthesis Reasoning</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setReasoningMode('fast')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  reasoningMode === 'fast'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fast
              </button>
              <button
                type="button"
                onClick={() => setReasoningMode('balanced')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  reasoningMode === 'balanced'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Balanced
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Center Pane: Grounded Q&A Stream */}
      <section className="flex flex-col min-w-0 bg-slate-50 overflow-hidden">
        <div className="flex-1 overflow-y-auto px-6 py-6">
          {turns.length === 0 ? (
            <div className="max-w-2xl mx-auto pt-8 space-y-6">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                  Ask your knowledge base with verifiable citations
                </h1>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Every query is embedded with Gemini Embedding 2, matched against your indexed chunks using hybrid vector + lexical scoring, and synthesized with inline source citations.
                </p>
              </div>

              {documents.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <BookOpen className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" />
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900">
                        Your knowledge base is empty
                      </h2>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        Load our 3-document starter corpus (Distributed Consensus, Zero-Trust Security Policy, and Clinical Biomarker SOP) or upload your own PDF, Markdown, or text documents to begin.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={onSeedSampleCorpus}
                      disabled={isSeeding}
                      className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isSeeding ? 'Indexing Sample Corpus...' : 'Load Sample Corpus (3 Docs)'}
                    </button>
                    <button
                      type="button"
                      onClick={onOpenIngest}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Upload Document
                    </button>
                  </div>
                </div>
              ) : stats?.sampleCorpusLoaded ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Suggested verification queries</span>
                    <span className="font-mono tabular-nums">
                      {scopeCount} {scopeCount === 1 ? 'document' : 'documents'} · {stats?.chunkCount ?? 0} chunks ready
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    {STARTER_QUESTIONS.map((q, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => submitQuestion(q)}
                        className="w-full text-left px-4 py-3.5 text-sm text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                      >
                        <span>{q}</span>
                        <span className="text-xs font-medium text-blue-600 shrink-0">Ask</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {scopeCount} {scopeCount === 1 ? 'document' : 'documents'} indexed and ready
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      {stats?.chunkCount ?? 0} vector chunks searchable below.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSeedSampleCorpus}
                    disabled={isSeeding}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    {isSeeding ? 'Indexing...' : 'Also Load Sample Corpus'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-6">
              {turns.map((turn) => {
                const isSelectedTurn = effectiveTurn?.id === turn.id;
                return (
                  <article
                    key={turn.id}
                    onClick={() => setActiveTurnId(turn.id)}
                    className={`bg-white border rounded-xl transition-colors cursor-pointer ${
                      isSelectedTurn ? 'border-slate-300' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-4">
                      <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                        {turn.question}
                      </h3>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                        Top {turn.params.topK} · {turn.retrievedChunks.length} matched
                      </span>
                    </div>

                    <div className="p-5">
                      {turn.status === 'error' ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3.5">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>{turn.errorMessage}</span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              submitQuestion(turn.question);
                            }}
                            disabled={isStreaming}
                            className="px-3 py-1.5 text-xs font-medium text-red-800 bg-white border border-red-200 rounded-md hover:bg-red-100/60 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                          >
                            Retry
                          </button>
                        </div>
                      ) : !turn.answer && turn.status === 'streaming' ? (
                        <div className="space-y-2.5">
                          <div className="h-4 w-3/4 bg-slate-100 rounded animate-pulse" />
                          <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
                          <div className="h-4 w-2/3 bg-slate-100 rounded animate-pulse" />
                        </div>
                      ) : (
                        <MarkdownAnswer
                          text={turn.answer}
                          activeCitation={isSelectedTurn ? activeCitation : null}
                          maxCitation={turn.retrievedChunks.length}
                          onSelectCitation={(rank) => handleSelectCitation(turn.id, rank)}
                        />
                      )}
                    </div>

                    {turn.retrievedChunks.length > 0 && (
                      <details className="lg:hidden border-t border-slate-100 px-5 py-2.5 text-xs">
                        <summary className="font-medium text-slate-700 cursor-pointer select-none">
                          Retrieved Evidence ({turn.retrievedChunks.length} passages)
                        </summary>
                        <div className="mt-3 space-y-3 divide-y divide-slate-100">
                          {turn.retrievedChunks.map((chunk) => (
                            <div key={chunk.id} className="pt-2.5 first:pt-0 space-y-1">
                              <div className="flex items-center justify-between gap-2 font-medium text-slate-900">
                                <span className="truncate">
                                  [{chunk.rank}] {chunk.documentTitle}
                                </span>
                                <span className="font-mono tabular-nums text-blue-700 shrink-0">
                                  {(chunk.hybridScore * 100).toFixed(1)}%
                                </span>
                              </div>
                              <p className="text-slate-600 leading-relaxed">{chunk.content}</p>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    <div className="px-5 py-2.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 rounded-b-xl">
                      <div className="flex items-center gap-2 font-mono tabular-nums">
                        <span>Embed {turn.timings.embeddingMs}ms</span>
                        <span aria-hidden="true">·</span>
                        <span>Search {turn.timings.searchMs}ms</span>
                        <span aria-hidden="true">·</span>
                        <span>Synthesis {turn.timings.generationMs}ms</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span>{turn.citations.length} cited passages</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{turn.model}</span>
                      </div>
                    </div>
                  </article>
                );
              })}
              <div ref={threadEndRef} />
            </div>
          )}
        </div>

        {/* Sticky Bottom Query Composer */}
        <div className="border-t border-slate-200 bg-white px-6 py-4">
          <form onSubmit={handleFormSubmit} className="max-w-3xl mx-auto">
            <div className="flex items-end gap-3 border border-slate-200 rounded-xl bg-white px-3.5 py-2.5 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 transition-shadow">
              <textarea
                rows={1}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitQuestion(question);
                  }
                }}
                disabled={isStreaming || documents.length === 0}
                placeholder={
                  documents.length === 0
                    ? 'Load the sample corpus or upload a document to ask questions...'
                    : `Ask a question grounded in ${scopeCount} ${
                        scopeCount === 1 ? 'document' : 'documents'
                      }...`
                }
                className="flex-1 resize-none bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none py-1 max-h-32"
              />
              <button
                type="submit"
                disabled={isStreaming || !question.trim() || documents.length === 0}
                aria-label="Send question"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{isStreaming ? 'Synthesizing...' : 'Ask'}</span>
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Right Rail: Retrieved Evidence Inspector */}
      <aside className="hidden lg:flex flex-col border-l border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-900">Retrieved Evidence</h2>
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            {effectiveTurn ? `${effectiveTurn.retrievedChunks.length} passages` : 'Idle'}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
          {!effectiveTurn || effectiveTurn.retrievedChunks.length === 0 ? (
            <div className="p-6 text-center space-y-2 mt-8">
              <FileText className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="text-xs font-medium text-slate-700">No evidence selected</p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Ask a question to inspect the ranked vector passages and cosine similarity scores used to ground the answer.
              </p>
            </div>
          ) : (
            effectiveTurn.retrievedChunks.map((chunk) => {
              const isHighlighted = activeCitation === chunk.rank;
              return (
                <div
                  key={chunk.id}
                  ref={(el) => {
                    chunkRefs.current[chunk.rank] = el;
                  }}
                  onClick={() => setActiveCitation(chunk.rank)}
                  className={`p-4 transition-colors cursor-pointer ${
                    isHighlighted ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                        <span className="font-mono tabular-nums text-blue-700">[{chunk.rank}]</span>
                        <span className="truncate">{chunk.documentTitle}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        Chunk {chunk.chunkIndex}/{chunk.totalChunks} · {chunk.tokenEstimate} est. tokens
                      </div>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                      {(chunk.hybridScore * 100).toFixed(1)}%
                    </span>
                  </div>

                  {/* Score decomposition bars */}
                  <div className="grid grid-cols-2 gap-3 my-2.5 text-[11px] font-mono tabular-nums text-slate-600">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span>Vector</span>
                        <span>{chunk.vectorScore.toFixed(3)}</span>
                      </div>
                      <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-600 rounded-full"
                          style={{ width: `${Math.round(chunk.vectorScore * 100)}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span>Lexical</span>
                        <span>{chunk.lexicalScore.toFixed(3)}</span>
                      </div>
                      <div className="h-1 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-600 rounded-full"
                          style={{ width: `${Math.round(chunk.lexicalScore * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {chunk.content}
                  </p>

                  {chunk.matchedTerms.length > 0 && (
                    <div className="mt-2.5 text-[11px] text-slate-500">
                      Matched: {chunk.matchedTerms.slice(0, 6).join(' · ')}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
