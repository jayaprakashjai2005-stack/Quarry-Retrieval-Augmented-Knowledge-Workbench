import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Plus } from 'lucide-react';
import type { AskTurn, CorpusStats, DocumentSummary } from './types.ts';
import { AskView } from './components/AskView.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { RetrievalLabView } from './components/RetrievalLabView.tsx';
import { PipelineView } from './components/PipelineView.tsx';
import { IngestModal } from './components/IngestModal.tsx';

type WorkspaceTab = 'ask' | 'documents' | 'retrieval' | 'pipeline';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('ask');
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [stats, setStats] = useState<CorpusStats | null>(null);
  const [isLoadingCorpus, setIsLoadingCorpus] = useState(true);
  const [isSeeding, setIsSeeding] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isIngestOpen, setIsIngestOpen] = useState(false);
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [inspectedDocId, setInspectedDocId] = useState<string | null>(null);

  const loadCorpus = useCallback(async () => {
    setIsLoadingCorpus(true);
    try {
      const response = await fetch('/api/corpus');
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to load knowledge base.');
      }
      setDocuments(data.documents ?? []);
      setStats(data.stats ?? null);
      setGlobalError(null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to reach RAG backend.');
    } finally {
      setIsLoadingCorpus(false);
    }
  }, []);

  useEffect(() => {
    loadCorpus();
  }, [loadCorpus]);

  const handleSeedSampleCorpus = async () => {
    setIsSeeding(true);
    setGlobalError(null);
    try {
      const response = await fetch('/api/corpus/seed', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to index sample corpus.');
      }
      setDocuments(data.documents ?? []);
      setStats(data.stats ?? null);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to index sample corpus.');
    } finally {
      setIsSeeding(false);
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    setGlobalError(null);
    const response = await fetch(`/api/corpus/${encodeURIComponent(docId)}`, {
      method: 'DELETE',
    });
    const data = await response.json();
    if (!response.ok) {
      setGlobalError(data.error || 'Failed to delete document.');
      return;
    }
    setDocuments(data.documents ?? []);
    setStats(data.stats ?? null);
  };

  const handleInspectDocument = (docId: string) => {
    setInspectedDocId(docId);
    setActiveTab('pipeline');
  };

  const navItems: { id: WorkspaceTab; label: string }[] = [
    { id: 'ask', label: 'Ask' },
    { id: 'documents', label: 'Documents' },
    { id: 'retrieval', label: 'Retrieval Lab' },
    { id: 'pipeline', label: 'Pipeline' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="h-[57px] bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#ask"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('ask');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 font-[var(--font-display)]"
        >
          Quarry
        </a>

        {/* Zone 2: 4 clean single-line text nav links */}
        <nav className="flex items-center gap-6 h-full overflow-x-auto" aria-label="Workspace views">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => setIsIngestOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Document</span>
          </button>
        </div>
      </header>

      {globalError && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-2.5 flex items-center justify-between gap-4 text-xs text-red-700">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{globalError}</span>
          </div>
          <button
            type="button"
            onClick={() => setGlobalError(null)}
            className="font-medium underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <main className="flex-1">
        {activeTab === 'ask' && (
          <AskView
            documents={documents}
            stats={stats}
            turns={turns}
            setTurns={setTurns}
            isSeeding={isSeeding}
            onSeedSampleCorpus={handleSeedSampleCorpus}
            onOpenIngest={() => setIsIngestOpen(true)}
          />
        )}

        {activeTab === 'documents' && (
          <DocumentsView
            documents={documents}
            stats={stats}
            isLoading={isLoadingCorpus}
            isSeeding={isSeeding}
            onSeedSampleCorpus={handleSeedSampleCorpus}
            onOpenIngest={() => setIsIngestOpen(true)}
            onDeleteDocument={handleDeleteDocument}
            onInspectDocument={handleInspectDocument}
          />
        )}

        {activeTab === 'retrieval' && (
          <RetrievalLabView
            documents={documents}
            onOpenIngest={() => setIsIngestOpen(true)}
          />
        )}

        {activeTab === 'pipeline' && (
          <PipelineView
            documents={documents}
            stats={stats}
            selectedDocId={inspectedDocId}
            onSelectDocId={setInspectedDocId}
          />
        )}
      </main>

      <IngestModal
        isOpen={isIngestOpen}
        onClose={() => setIsIngestOpen(false)}
        onIngested={(docs, nextStats) => {
          setDocuments(docs);
          setStats(nextStats);
        }}
      />
    </div>
  );
}
