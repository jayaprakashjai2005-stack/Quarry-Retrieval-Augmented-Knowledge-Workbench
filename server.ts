import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { extractText } from 'unpdf';
import {
  deleteDocument,
  EMBEDDING_MODEL,
  GENERATION_MODEL,
  getCorpusOverview,
  getDocumentChunks,
  ingestDocument,
  retrieveChunks,
  seedSampleCorpus,
  streamGroundedAnswer,
} from './server/rag.ts';

const PORT = 3000;

function extractCleanErrorMessage(raw: string): string {
  try {
    const outer = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
    const innerMsg =
      typeof outer?.error === 'object' && outer.error !== null
        ? outer.error.message
        : typeof outer?.error === 'string'
        ? outer.error
        : outer?.message;
    if (innerMsg) {
      try {
        const nested = JSON.parse(innerMsg) as { error?: { message?: string } };
        if (nested?.error?.message) return nested.error.message;
      } catch {
        return innerMsg;
      }
      return innerMsg;
    }
  } catch {
    // Not JSON, return raw string
  }
  return raw;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const cleanMessage = extractCleanErrorMessage(rawMessage);

  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message:
        'Gemini API key is missing or invalid. Check your key in the Settings > Secrets panel.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message:
        'Gemini API quota exceeded. Please wait a moment or check your billing tier in Settings > Secrets.',
    };
  }
  if (
    rawMessage.includes('503') ||
    rawMessage.includes('UNAVAILABLE') ||
    rawMessage.includes('high demand')
  ) {
    return {
      status: 503,
      message:
        'Gemini model is temporarily experiencing high demand (503). Please retry in a few seconds.',
    };
  }
  return { status: 500, message: cleanMessage || 'Unexpected server error' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
      embeddingModel: EMBEDDING_MODEL,
      generationModel: GENERATION_MODEL,
    });
  });

  app.get('/api/corpus', (_req, res) => {
    try {
      const overview = getCorpusOverview();
      res.json(overview);
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get('/api/corpus/:docId/chunks', (req, res) => {
    try {
      const chunks = getDocumentChunks(req.params.docId);
      res.json({ chunks });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/corpus/seed', async (_req, res) => {
    try {
      const added = await seedSampleCorpus();
      const overview = getCorpusOverview();
      res.json({ addedCount: added.length, ...overview });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/corpus/ingest', async (req, res) => {
    try {
      const {
        title,
        fileName,
        sourceType,
        content,
        pdfBase64,
        chunkSize,
        chunkOverlap,
      } = req.body as {
        title?: string;
        fileName?: string;
        sourceType?: 'pdf' | 'markdown' | 'text' | 'csv' | 'json';
        content?: string;
        pdfBase64?: string;
        chunkSize?: number;
        chunkOverlap?: number;
      };

      let extractedContent = content ?? '';

      if (pdfBase64) {
        const buffer = Buffer.from(pdfBase64, 'base64');
        const pdfData = await extractText(new Uint8Array(buffer), { mergePages: true });
        extractedContent = Array.isArray(pdfData.text)
          ? pdfData.text.join('\n\n')
          : String(pdfData.text ?? '');
      }

      if (!extractedContent.trim()) {
        res.status(400).json({ error: 'No readable text content found in the submitted document.' });
        return;
      }

      const document = await ingestDocument({
        title: title?.trim() || fileName || 'Untitled Document',
        fileName: fileName || 'pasted-text.txt',
        sourceType: pdfBase64 ? 'pdf' : sourceType ?? 'text',
        content: extractedContent,
        chunkSize: Number(chunkSize) || 750,
        chunkOverlap: Number(chunkOverlap) || 120,
      });

      const overview = getCorpusOverview();
      res.json({ document, ...overview });
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.delete('/api/corpus/:docId', (req, res) => {
    try {
      const removed = deleteDocument(req.params.docId);
      if (!removed) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      const overview = getCorpusOverview();
      res.json(overview);
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/retrieve', async (req, res) => {
    try {
      const { query, topK, alpha, minScore, documentIds } = req.body as {
        query?: string;
        topK?: number;
        alpha?: number;
        minScore?: number;
        documentIds?: string[];
      };

      if (!query || !query.trim()) {
        res.status(400).json({ error: 'Query text is required.' });
        return;
      }

      const result = await retrieveChunks({
        query: query.trim(),
        topK,
        alpha,
        minScore,
        documentIds,
      });
      res.json(result);
    } catch (err) {
      const formatted = formatApiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ask', async (req, res) => {
    const { query, topK, alpha, minScore, documentIds, reasoningMode } = req.body as {
      query?: string;
      topK?: number;
      alpha?: number;
      minScore?: number;
      documentIds?: string[];
      reasoningMode?: 'fast' | 'balanced';
    };

    if (!query || !query.trim()) {
      res.status(400).json({ error: 'Question cannot be empty.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const tTotalStart = performance.now();
      const retrieval = await retrieveChunks({
        query: query.trim(),
        topK,
        alpha,
        minScore,
        documentIds,
      });

      sendEvent('retrieval', {
        chunks: retrieval.chunks,
        embeddingMs: retrieval.embeddingMs,
        searchMs: retrieval.searchMs,
        totalCandidates: retrieval.totalCandidates,
      });

      const generation = await streamGroundedAnswer({
        query: query.trim(),
        chunks: retrieval.chunks,
        reasoningMode,
        onToken: (token) => {
          sendEvent('token', { text: token });
        },
      });

      const totalMs = Math.round(performance.now() - tTotalStart);

      sendEvent('done', {
        fullText: generation.fullText,
        model: generation.modelUsed,
        timings: {
          embeddingMs: retrieval.embeddingMs,
          searchMs: retrieval.searchMs,
          generationMs: generation.generationMs,
          totalMs,
        },
      });
      res.end();
    } catch (err) {
      const formatted = formatApiError(err);
      sendEvent('error', { message: formatted.message, status: formatted.status });
      res.end();
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Quarry RAG server listening on http://localhost:${PORT}`);
  });
}

startServer();
