import React, { useRef, useState } from 'react';
import { FileText, Upload, X, AlertCircle } from 'lucide-react';
import type { CorpusStats, DocumentSummary } from '../types.ts';

interface IngestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onIngested: (documents: DocumentSummary[], stats: CorpusStats) => void;
}

export const IngestModal: React.FC<IngestModalProps> = ({
  isOpen,
  onClose,
  onIngested,
}) => {
  const [mode, setMode] = useState<'file' | 'paste'>('file');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState('');
  const [sourceType, setSourceType] = useState<'pdf' | 'markdown' | 'text' | 'csv' | 'json'>('text');
  const [pdfBase64, setPdfBase64] = useState<string | null>(null);
  const [chunkSize, setChunkSize] = useState(750);
  const [chunkOverlap, setChunkOverlap] = useState(120);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const resetForm = () => {
    setTitle('');
    setContent('');
    setFileName('');
    setPdfBase64(null);
    setError(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    setFileName(file.name);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
    }

    if (ext === 'pdf') {
      setSourceType('pdf');
      setContent('');
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        setPdfBase64(base64);
      };
      reader.onerror = () => {
        setError('Failed to read the selected PDF file.');
      };
      reader.readAsDataURL(file);
    } else {
      setPdfBase64(null);
      if (ext === 'md' || ext === 'markdown') setSourceType('markdown');
      else if (ext === 'csv') setSourceType('csv');
      else if (ext === 'json') setSourceType('json');
      else setSourceType('text');

      try {
        const text = await file.text();
        setContent(text);
      } catch {
        setError('Unable to read file as plain text.');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'file' && !pdfBase64 && !content.trim()) {
      setError('Select a readable document file (.pdf, .md, .txt, .csv, .json) first.');
      return;
    }
    if (mode === 'paste' && !content.trim()) {
      setError('Paste document text before indexing.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/corpus/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || fileName || 'Untitled Document',
          fileName: fileName || 'pasted-document.txt',
          sourceType: mode === 'paste' ? 'text' : sourceType,
          content: pdfBase64 ? undefined : content,
          pdfBase64: pdfBase64 ?? undefined,
          chunkSize,
          chunkOverlap,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Document indexing failed.');
      }

      onIngested(payload.documents, payload.stats);
      resetForm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to index document.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ingest-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="ingest-modal-title" className="text-base font-semibold text-slate-900">
            Add Source Document
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => {
                setMode('file');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'file'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upload File
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('paste');
                setPdfBase64(null);
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'paste'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Paste Text
            </button>
          </div>

          <div>
            <label htmlFor="doc-title" className="block text-xs font-medium text-slate-700 mb-1.5">
              Document Title
            </label>
            <input
              id="doc-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Architecture Spec v2.1 or Q3 Financial Notes"
              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {mode === 'file' ? (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Source File (.pdf, .md, .txt, .csv, .json)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.md,.markdown,.txt,.csv,.json"
                onChange={handleFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex flex-col items-center justify-center gap-2 px-4 py-7 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100/70 transition-colors cursor-pointer text-center"
              >
                {fileName ? (
                  <>
                    <FileText className="w-5 h-5 text-blue-600" />
                    <span className="text-sm font-medium text-slate-900">{fileName}</span>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {pdfBase64
                        ? 'PDF ready for server-side text extraction'
                        : `${content.length.toLocaleString()} characters loaded`}
                    </span>
                  </>
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-slate-400" />
                    <span className="text-sm font-medium text-slate-700">
                      Choose a file from your computer
                    </span>
                    <span className="text-xs text-slate-500">
                      Text is chunked and embedded via Gemini Embedding 2
                    </span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div>
              <label htmlFor="doc-content" className="block text-xs font-medium text-slate-700 mb-1.5">
                Document Text
              </label>
              <textarea
                id="doc-content"
                rows={7}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Paste markdown, technical documentation, policy text, or notes..."
                className="w-full px-3 py-2.5 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 font-sans leading-relaxed"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 pt-1">
            <div>
              <label htmlFor="chunk-size" className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                <span>Chunk Size</span>
                <span className="font-mono tabular-nums text-slate-500">{chunkSize} chars</span>
              </label>
              <select
                id="chunk-size"
                value={chunkSize}
                onChange={(e) => setChunkSize(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600"
              >
                <option value={450}>450 chars (Granular)</option>
                <option value={750}>750 chars (Balanced)</option>
                <option value={1200}>1200 chars (Broad Context)</option>
              </select>
            </div>
            <div>
              <label htmlFor="chunk-overlap" className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
                <span>Window Overlap</span>
                <span className="font-mono tabular-nums text-slate-500">{chunkOverlap} chars</span>
              </label>
              <select
                id="chunk-overlap"
                value={chunkOverlap}
                onChange={(e) => setChunkOverlap(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-blue-600"
              >
                <option value={60}>60 chars</option>
                <option value={120}>120 chars (Default)</option>
                <option value={220}>220 chars</option>
              </select>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSubmitting ? 'Chunking & Embedding...' : 'Index Document'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
