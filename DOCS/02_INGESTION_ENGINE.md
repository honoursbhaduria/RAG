# 📥 Ingestion Engine: Data to Knowledge

The Ingestion Engine is a modular, high-performance pipeline designed to convert raw enterprise data into a searchable vector format.

## 🔄 The Pipeline Flow
```mermaid
graph LR
    Raw[Raw Data] --> Parser{Smart Parser}
    Parser -->|PDF| Local[pypdf / pdfplumber]
    Parser -->|HTML| BS4[BeautifulSoup]
    Parser -->|TXT| Simple[Text Loader]
    Parser -->|DOCX/PPTX| Office[python-docx / python-pptx]
    Local --> Chunker[Semantic Chunker]
    BS4 --> Chunker
    Simple --> Chunker
    Office --> Chunker
    Chunker --> Embedder[Gemini gemini-embedding-2-preview]
    Embedder -.->|on failure| LocalEmb[bge-small-en-v1.5 ONNX]
    Embedder --> VectorDB[(Neon Postgres + pgvector)]
    LocalEmb --> VectorDB
```

---

## 🛠️ Technical Specifications

### 1. Smart Parsing (Local, No External OCR)
All document parsing runs entirely on-device — no external OCR service or cloud API is required:
*   **PDFs**: Parsed locally via **pypdf** (primary) and **pdfplumber** (fallback for complex layouts). Handles multi-page PDFs without any page-count limits.
*   **HTML**: Processed via **BeautifulSoup**. It intelligently strips out `<script>`, `<style>`, and metadata tags to extract only the readable content.
*   **Office Docs**: Supports `.docx` via `python-docx` and `.pptx` via `python-pptx`.
*   **Plain Text**: Loaded directly with a simple text reader.

### 2. Semantic Chunking
*   **Chunk Size**: `1500` characters.
*   **Overlap**: Natural overlap (we split by paragraph breaks `\n\n` rather than arbitrary character counts).
*   **Logic**: The system uses a semantic-ish, paragraph-aware splitter. It attempts to keep paragraphs together to maintain context, ensuring that no chunk is cut off mid-sentence whenever possible. This prevents the LLM from getting "hallucinated" fragments.

### 3. Vectorization & Storage
*   **Embedding Model**: `gemini-embedding-2-preview` (Google Gemini). A state-of-the-art embedding model specifically tuned for retrieval tasks.
*   **Vector Dimensions**: `3072` dimensions. Batches are retried with exponential backoff on rate limits.
*   **Local Fallback**: If Gemini still fails, the rest of that document is embedded locally with **ONNX Runtime** (no PyTorch) using `BAAI/bge-small-en-v1.5` (`384` dimensions). The model is downloaded at build time and loaded lazily, only when a fallback is actually needed. Gemini is re-probed after a 5-minute cooldown instead of being disabled for the life of the process.
*   **Vector Database**: **pgvector on Neon Postgres** — the same Neon database that stores sessions and chat history. All chunks live in one table, `rag_chunks` (`id UUID`, `text`, `source`, `source_type`, `session_id`, `embedder`, `created_at`, `gemini halfvec(3072)`, `local vector(384)`). Each row fills exactly one vector column, depending on which model embedded it. `halfvec` is used for Gemini because pgvector can index `halfvec` up to 4000 dimensions.
*   **Indexes**: HNSW indexes on both vector columns (`halfvec_cosine_ops` / `vector_cosine_ops`) plus B-tree indexes on `session_id` and `source`.
*   **Distance Metric**: **Cosine distance** via pgvector's `<=>` operator; the reported score is `1 - distance`.
*   **Why pgvector**: It keeps the whole data layer in one free-tier Neon database (no separate vector DB account or payment card) and keeps the backend inside Render's 512 MB free-tier memory limit.

---

## 🌍 Universal Ingestion Command
The engine is "Universal," meaning it automatically detects folder structures and maps them to metadata (e.g., "True" vs "Noisy" data).

```powershell
# Command to run the full ingestion
# --wipe drops and recreates the rag_chunks table before indexing
python -m app.ingestion.processor DATA --wipe
```
