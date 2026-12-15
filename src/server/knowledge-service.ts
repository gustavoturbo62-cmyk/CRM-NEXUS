import { db } from './db';
import { generateAiEmbedding } from './ai-provider';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse: (buf: Buffer) => Promise<{ text: string; numpages?: number }> = require('pdf-parse');

export interface RetrievedChunk {
  chunkId: number;
  documentId: number;
  kbId: number;
  kbName: string;
  documentTitle: string;
  sourceType: string;
  content: string;
  score: number;
  semanticScore: number;
  lexicalScore: number;
}

const SPANISH_STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al', 'a', 'en', 'y', 'o', 'u',
  'que', 'es', 'son', 'ser', 'por', 'para', 'con', 'sin', 'sobre', 'entre', 'como', 'cuando', 'donde',
  'cual', 'cuales', 'quien', 'quienes', 'su', 'sus', 'mi', 'mis', 'tu', 'tus', 'se', 'lo', 'le', 'les',
  'me', 'te', 'nos', 'si', 'no', 'mas', 'pero', 'muy', 'ya', 'hay', 'este', 'esta', 'estos', 'estas',
  'ese', 'esa', 'esos', 'esas', 'aqui', 'alli', 'hola', 'buenos', 'buenas', 'dias', 'tardes', 'noches',
  'gracias', 'porfa', 'favor', 'quiero', 'quisiera', 'necesito', 'pueden', 'puedo', 'tienen', 'tiene',
]);

export function normalizeTextForSearch(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractKeywords(input: string): string[] {
  const norm = normalizeTextForSearch(input);
  if (!norm) return [];
  const tokens = norm.split(' ').filter((w) => w.length >= 2 && !SPANISH_STOPWORDS.has(w));
  return Array.from(new Set(tokens));
}

/**
 * Divide un documento en fragmentos (~700 caracteres con solapamiento de 120)
 * respetando párrafos y oraciones. Para FAQ conserva cada bloque Q&A íntegro.
 */
export function chunkDocumentContent(
  rawContent: string,
  sourceType: string,
  maxChars = 720,
  overlapChars = 120
): string[] {
  const clean = String(rawContent || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!clean) return [];

  if (sourceType === 'faq' && clean.length <= maxChars * 2) {
    return [clean];
  }

  const paragraphs = clean
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed) chunks.push(trimmed);
  };

  for (const para of paragraphs) {
    if (para.length > maxChars) {
      if (current.trim()) {
        pushCurrent();
        current = '';
      }
      // Dividir párrafo largo por oraciones o ventana deslizante
      const sentences = para.split(/(?<=[.!?])\s+/);
      let sub = '';
      for (const sent of sentences) {
        if ((sub + ' ' + sent).trim().length <= maxChars) {
          sub = (sub ? sub + ' ' : '') + sent;
        } else {
          if (sub.trim()) chunks.push(sub.trim());
          if (sent.length > maxChars) {
            for (let i = 0; i < sent.length; i += Math.max(200, maxChars - overlapChars)) {
              const slice = sent.slice(i, i + maxChars).trim();
              if (slice) chunks.push(slice);
            }
            sub = '';
          } else {
            const tail = sub.slice(-overlapChars).trim();
            sub = tail ? `${tail} ${sent}` : sent;
          }
        }
      }
      if (sub.trim()) {
        current = sub.trim();
      }
      continue;
    }

    if (!current) {
      current = para;
    } else if (current.length + 2 + para.length <= maxChars) {
      current = `${current}\n\n${para}`;
    } else {
      pushCurrent();
      const tail = current.slice(-overlapChars).trim();
      current = tail && tail.length + 2 + para.length <= maxChars ? `${tail}\n\n${para}` : para;
    }
  }
  pushCurrent();

  return chunks.length > 0 ? chunks : [clean.slice(0, maxChars)];
}

/**
 * Extrae texto plano de archivos subidos en base64 o data URL (.pdf, .txt, .md, .csv).
 */
export async function extractTextFromUploadedFile(
  filename: string,
  mimeType: string,
  base64OrDataUrl: string
): Promise<{ text: string; pages?: number }> {
  const raw = String(base64OrDataUrl || '').trim();
  if (!raw) throw new Error('Archivo vacío.');

  const commaIdx = raw.indexOf(',');
  const base64Part = raw.startsWith('data:') && commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw;
  const buf = Buffer.from(base64Part, 'base64');

  const lowerName = String(filename || '').toLowerCase();
  const lowerMime = String(mimeType || '').toLowerCase();

  if (lowerName.endsWith('.pdf') || lowerMime.includes('pdf')) {
    const parsed = await pdfParse(buf);
    const extracted = String(parsed?.text || '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!extracted) {
      throw new Error('El PDF no contiene texto seleccionable (puede ser una imagen escaneada).');
    }
    return { text: extracted, pages: parsed?.numpages };
  }

  if (
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.json') ||
    lowerMime.startsWith('text/') ||
    lowerMime.includes('csv')
  ) {
    const text = buf.toString('utf8').trim();
    if (!text) throw new Error('El archivo de texto está vacío.');
    return { text };
  }

  throw new Error('Formato no soportado. Usa archivos PDF, TXT, MD o CSV.');
}

/**
 * Crea o actualiza un documento en la Base de Conocimientos, genera sus chunks y embeddings opcionales.
 */
export async function ingestKnowledgeDocument(params: {
  id?: number;
  kbId: number;
  title: string;
  sourceType: 'text' | 'faq' | 'file' | 'url';
  sourceUrl?: string;
  rawContent: string;
  metadata?: Record<string, any>;
}): Promise<{ document: any; chunkCount: number; embeddedCount: number }> {
  const title = String(params.title || '').trim();
  const rawContent = String(params.rawContent || '').trim();
  if (!title) throw new Error('El título del documento es obligatorio.');
  if (!rawContent) throw new Error('El contenido del documento no puede estar vacío.');

  const chunks = chunkDocumentContent(rawContent, params.sourceType);
  let docRow: any;

  if (params.id) {
    const upd = await db.query(
      `UPDATE ai_knowledge_documents
       SET kb_id = $1, title = $2, source_type = $3, source_url = $4, raw_content = $5,
           metadata_json = $6::jsonb, status = 'processing', chunk_count = $7, char_count = $8,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $9
       RETURNING *`,
      [
        params.kbId,
        title.slice(0, 200),
        params.sourceType,
        String(params.sourceUrl || '').trim(),
        rawContent,
        JSON.stringify(params.metadata || {}),
        chunks.length,
        rawContent.length,
        params.id,
      ]
    );
    if (upd.rowCount === 0) throw new Error('Documento no encontrado.');
    docRow = upd.rows[0];
    await db.query('DELETE FROM ai_knowledge_chunks WHERE document_id = $1', [docRow.id]);
  } else {
    const ins = await db.query(
      `INSERT INTO ai_knowledge_documents
         (kb_id, title, source_type, source_url, raw_content, metadata_json, status, chunk_count, char_count)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'processing', $7, $8)
       RETURNING *`,
      [
        params.kbId,
        title.slice(0, 200),
        params.sourceType,
        String(params.sourceUrl || '').trim(),
        rawContent,
        JSON.stringify(params.metadata || {}),
        chunks.length,
        rawContent.length,
      ]
    );
    docRow = ins.rows[0];
  }

  let embeddedCount = 0;
  for (let i = 0; i < chunks.length; i++) {
    const content = chunks[i];
    const keywordsText = extractKeywords(`${title} ${content}`).join(' ');
    const embedding = await generateAiEmbedding(`${title}\n${content}`);
    if (embedding && embedding.length > 0) embeddedCount += 1;

    await db.query(
      `INSERT INTO ai_knowledge_chunks (document_id, kb_id, chunk_index, content, keywords_text, embedding_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        docRow.id,
        params.kbId,
        i,
        content,
        keywordsText,
        JSON.stringify(embedding || []),
      ]
    );
  }

  const finalRes = await db.query(
    `UPDATE ai_knowledge_documents
     SET status = 'ready', chunk_count = $1, char_count = $2, updated_at = CURRENT_TIMESTAMP
     WHERE id = $3
     RETURNING *`,
    [chunks.length, rawContent.length, docRow.id]
  );

  await db.query('UPDATE ai_knowledge_bases SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [params.kbId]);

  return {
    document: finalRes.rows[0],
    chunkCount: chunks.length,
    embeddedCount,
  };
}

/**
 * Re-indexa embeddings de todos los chunks de una Base de Conocimientos (útil tras configurar la API Key IA).
 */
export async function reindexKnowledgeBaseEmbeddings(kbId: number): Promise<{
  totalChunks: number;
  embeddedChunks: number;
}> {
  const res = await db.query<any>(
    `SELECT c.id, c.content, d.title
     FROM ai_knowledge_chunks c
     JOIN ai_knowledge_documents d ON d.id = c.document_id
     WHERE c.kb_id = $1
     ORDER BY c.id ASC`,
    [kbId]
  );

  let embeddedChunks = 0;
  for (const row of res.rows) {
    const vec = await generateAiEmbedding(`${row.title}\n${row.content}`);
    if (vec && vec.length > 0) {
      embeddedChunks += 1;
      await db.query('UPDATE ai_knowledge_chunks SET embedding_json = $1::jsonb WHERE id = $2', [
        JSON.stringify(vec),
        row.id,
      ]);
    }
  }
  return { totalChunks: res.rowCount, embeddedChunks };
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

function parseEmbedding(raw: unknown): number[] {
  if (Array.isArray(raw)) return raw.map(Number);
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p.map(Number) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Recuperación Híbrida (RAG): combina similitud semántica (coseno) + coincidencia léxica.
 * Funciona tanto en PostgreSQL externo como en PGlite embebido.
 */
export async function retrieveRelevantContext(
  query: string,
  kbIds?: number[],
  topK = 5
): Promise<RetrievedChunk[]> {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return [];

  let sql = `
    SELECT c.id as chunk_id, c.document_id, c.kb_id, c.content, c.keywords_text, c.embedding_json,
           d.title as document_title, d.source_type,
           kb.name as kb_name
    FROM ai_knowledge_chunks c
    JOIN ai_knowledge_documents d ON d.id = c.document_id
    JOIN ai_knowledge_bases kb ON kb.id = c.kb_id
    WHERE kb.is_active = true AND d.status = 'ready'
  `;
  const params: any[] = [];
  if (Array.isArray(kbIds) && kbIds.length > 0) {
    const cleanIds = kbIds.map(Number).filter((n) => Number.isFinite(n) && n > 0);
    if (cleanIds.length > 0) {
      sql += ` AND c.kb_id = ANY($1::int[])`;
      params.push(cleanIds);
    }
  }

  const res = await db.query<any>(sql, params);
  if (res.rowCount === 0) return [];

  const queryKeywords = extractKeywords(cleanQuery);
  const normQuery = normalizeTextForSearch(cleanQuery);

  // Intentar embedding de consulta solo si al menos un chunk tiene embedding
  const hasAnyEmbeddings = res.rows.some((r) => parseEmbedding(r.embedding_json).length > 0);
  const queryEmbedding = hasAnyEmbeddings ? await generateAiEmbedding(cleanQuery) : null;

  const scored: RetrievedChunk[] = [];

  for (const row of res.rows) {
    const chunkNorm = normalizeTextForSearch(`${row.document_title} ${row.content}`);
    const chunkKwSet = new Set(
      String(row.keywords_text || '')
        .split(/\s+/)
        .filter(Boolean)
    );

    // 1. Score léxico (coincidencia exacta de frase + proporción de keywords)
    let lexicalScore = 0;
    if (queryKeywords.length > 0) {
      let hits = 0;
      for (const kw of queryKeywords) {
        if (chunkKwSet.has(kw) || chunkNorm.includes(kw)) {
          hits += 1;
        }
      }
      lexicalScore = hits / queryKeywords.length;
    }
    if (normQuery.length >= 4 && chunkNorm.includes(normQuery)) {
      lexicalScore = Math.min(1, lexicalScore + 0.35);
    }

    // 2. Score semántico (coseno)
    let semanticScore = 0;
    if (queryEmbedding && queryEmbedding.length > 0) {
      const chunkVec = parseEmbedding(row.embedding_json);
      if (chunkVec.length === queryEmbedding.length) {
        semanticScore = Math.max(0, cosineSimilarity(queryEmbedding, chunkVec));
      }
    }

    // 3. Combinación híbrida
    const score =
      semanticScore > 0 ? semanticScore * 0.68 + lexicalScore * 0.32 : lexicalScore;

    if (score >= 0.14) {
      scored.push({
        chunkId: Number(row.chunk_id),
        documentId: Number(row.document_id),
        kbId: Number(row.kb_id),
        kbName: String(row.kb_name || ''),
        documentTitle: String(row.document_title || ''),
        sourceType: String(row.source_type || 'text'),
        content: String(row.content || ''),
        score: Number(score.toFixed(4)),
        semanticScore: Number(semanticScore.toFixed(4)),
        lexicalScore: Number(lexicalScore.toFixed(4)),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(10, topK)));
}
