import React, { useMemo, useState } from 'react';
import { FileText, Plus, Search, Trash2 } from 'lucide-react';
import type { CorpusStats, DocumentSummary } from '../types.ts';

interface DocumentsViewProps {
  documents: DocumentSummary[];
  stats: CorpusStats | null;
  isLoading: boolean;
  isSeeding: boolean;
  onSeedSampleCorpus: () => void;
  onOpenIngest: () => void;
  onDeleteDocument: (docId: string) => Promise<void>;
  onInspectDocument: (docId: string) => void;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  documents,
  stats,
  isLoading,
  isSeeding,
  onSeedSampleCorpus,
  onOpenIngest,
  onDeleteDocument,
  onInspectDocument,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'sample' | 'pdf' | 'markdown' | 'text'>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (typeFilter !== 'all' && doc.sourceType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q) ||
        doc.preview.toLowerCase().includes(q)
      );
    });
  }, [documents, search, typeFilter]);

  const handleDelete = async (docId: string) => {
    setDeletingId(docId);
    try {
      await onDeleteDocument(docId);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Indexed Knowledge Base
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage ingested documents, inspect chunking parameters, or add new files for vector indexing.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!stats?.sampleCorpusLoaded && (
            <button
              type="button"
              onClick={onSeedSampleCorpus}
              disabled={isSeeding}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSeeding ? 'Indexing Sample Corpus...' : 'Load Sample Corpus'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenIngest}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Document</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Indexed Documents</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {stats?.documentCount ?? 0}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Vector Chunks</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {stats?.chunkCount ?? 0}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Corpus Characters</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {(stats?.totalCharacters ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Embedding Dimensions</div>
          <div className="text-xl font-semibold text-slate-900 font-mono tabular-nums mt-1">
            {stats?.embeddingDimensions ? `${stats.embeddingDimensions}d` : '—'}
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter documents by title or filename..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(['all', 'sample', 'pdf', 'markdown', 'text'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setTypeFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors capitalize whitespace-nowrap shrink-0 cursor-pointer ${
                typeFilter === tab
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Documents Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="divide-y divide-slate-200">
            {[1, 2, 3].map((row) => (
              <div key={row} className="px-5 py-4 flex items-center justify-between gap-4">
                <div className="h-4 w-64 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-32 bg-slate-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <FileText className="w-7 h-7 text-slate-300 mx-auto" />
            <div className="text-sm font-medium text-slate-900">
              {documents.length === 0 ? 'No documents in corpus' : 'No matching documents'}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {documents.length === 0
                ? 'Load the 3-document starter corpus or upload a PDF, Markdown, or text file to generate vector embeddings.'
                : 'Adjust your search query or source format filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">Document</th>
                  <th className="py-2.5 px-4">Format</th>
                  <th className="py-2.5 px-4 text-right">Chunks</th>
                  <th className="py-2.5 px-4 text-right">Words</th>
                  <th className="py-2.5 px-4 text-right">Window</th>
                  <th className="py-2.5 px-4 text-right">Indexed</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filtered.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3 px-4 max-w-sm">
                      <div className="font-medium text-slate-900 truncate">{doc.title}</div>
                      <div className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
                        {doc.fileName}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 capitalize">{doc.sourceType}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {doc.chunkCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {doc.wordCount.toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                      {doc.chunkSize}/{doc.chunkOverlap}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(doc.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onInspectDocument(doc.id)}
                          className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                        >
                          Inspect Chunks
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(doc.id)}
                          disabled={deletingId === doc.id}
                          aria-label={`Delete ${doc.title}`}
                          className="text-slate-400 hover:text-red-600 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
