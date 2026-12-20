import React, { useEffect, useRef, useState } from 'react';
import Loader from './astronaut-loader';

interface FlowStep {
  step: string;
  stepNum: number;
  title: string;
  description: string;
  metric: string;
  filename: string;
  code: string;
  tag: string;
  endpoint: string;
  desktopPos: React.CSSProperties;
}

const FLOW_STEPS: FlowStep[] = [
  {
    step: 'STAGE 01',
    stepNum: 1,
    title: 'Document Ingestion',
    description: 'Zero cloud OCR lock-in: 3-tier on-device document extraction cascade (pypdf → pdfplumber → pypdfium2) alongside clean paragraph chunking.',
    metric: 'Lossless OCR',
    filename: 'loaders.py',
    code: `def extract_pdf_cascade(file_path: str):
    text = pypdf_loader(file_path)
    if len(text) < 100:
        text = pdfplumber_loader(file_path)
    if not text:
        text = pypdfium2_loader(file_path)
    return chunk_paragraphs(text, max_chars=1500)`,
    tag: 'pypdf → pdfplumber → pdfium2',
    endpoint: 'Multi-Format Ingestion',
    desktopPos: { left: '50%', top: '24px', transform: 'translateX(-50%)', width: '350px' },
  },
  {
    step: 'STAGE 02',
    stepNum: 2,
    title: 'Semantic Chunking',
    description: 'Recursive syntax-aware chunking preserving contextual code boundaries, Markdown AST blocks, and parent-child hierarchy.',
    metric: 'Syntax-Aware',
    filename: 'chunking.py',
    code: `def semantic_ast_chunk(markdown_text: str):
    splitter = MarkdownHeaderTextSplitter(
        headers_to_split_on=HEADER_LEVELS,
        strip_headers=False
    )
    chunks = splitter.split_text(markdown_text)
    return recursive_refine(chunks, max_size=1000)`,
    tag: 'AST Syntax Preservation',
    endpoint: 'chunk_size=1000',
    desktopPos: { right: '2%', top: '150px', width: '340px' },
  },
  {
    step: 'STAGE 03',
    stepNum: 3,
    title: 'Dense Embeddings',
    description: 'High-dimensional semantic projections with Gemini (3072-d) and automatic failover to a local 384-d bge-small-en-v1.5 ONNX model.',
    metric: '3072-D Vector',
    filename: 'embedding.py',
    code: `def embed_documents_with_fallback(chunks: list[str]):
    try:
        vecs = _gemini_embed_documents(batch)  # 3072-d, backoff
        results.extend(("gemini", v) for v in vecs)
    except Exception:
        _mark_gemini_failed()  # re-probed after 5 min cooldown
        # Local ONNX Runtime BAAI/bge-small-en-v1.5, 384-d
        results.extend(("local", v) for v in _local_encode(batch))`,
    tag: 'Gemini 3072d + 384d Failover',
    endpoint: 'Cosine Similarity',
    desktopPos: { right: '1%', top: '530px', width: '340px' },
  },
  {
    step: 'STAGE 04',
    stepNum: 4,
    title: 'Vector Indexing',
    description: 'Hierarchical Navigable Small World (HNSW) indexes in pgvector on Neon Postgres, with every chunk tagged by session_id.',
    metric: '< 5ms HNSW',
    filename: 'vector_store.py',
    code: `def upsert_chunks(chunks, embedded, source, source_type, session_id):
    execute_values(cur,
        "INSERT INTO rag_chunks (id, text, source, source_type, "
        "session_id, embedder, gemini, local) VALUES %s",
        rows,
        template="(%s,%s,%s,%s,%s,%s,%s::halfvec(3072),%s::vector(384))")
    return len(rows)`,
    tag: 'HNSW Graph Partition',
    endpoint: '< 5ms Latency',
    desktopPos: { right: '2%', bottom: '150px', width: '340px' },
  },
  {
    step: 'STAGE 05',
    stepNum: 5,
    title: 'Security Gate',
    description: 'Dual-tier safety shield: sub-millisecond regex scanning (< 1ms) plus NVIDIA NeMo Guardrails Colang flows intercepting prompt injections.',
    metric: '< 1ms Shield',
    filename: 'guardrails.py',
    code: `async def verify_safety(query: str):
    # Tier 1: Sub-millisecond regex fast-path (<1ms)
    if any(re.search(p, query) for p in JAILBREAK_REGEX):
        raise SecurityException("Blocked exploit")
    # Tier 2: NVIDIA NeMo Colang rails
    return await nemo_rails.generate_async(query)`,
    tag: 'Regex Gate + Colang 1.0',
    endpoint: '< 1ms Intercept',
    desktopPos: { left: '50%', bottom: '24px', transform: 'translateX(-50%)', width: '350px' },
  },
  {
    step: 'STAGE 06',
    stepNum: 6,
    title: 'Hybrid Retrieval',
    description: 'Session-scoped vector search preventing cross-chat data leakage and ensuring strict multi-tenant tenant isolation.',
    metric: 'Top-25 Pool',
    filename: 'vector_store.py',
    code: `def search_session_documents(query: str, session_id: str, limit=25):
    vec = vec_literal(embed_query(query)["gemini"])
    cur.execute(
        "SELECT id, text, source, 1 - (gemini <=> %s::halfvec(3072)) AS score "
        "FROM rag_chunks WHERE gemini IS NOT NULL AND session_id = %s "
        "ORDER BY gemini <=> %s::halfvec(3072) LIMIT %s",
        (vec, session_id, vec, limit))
    return cur.fetchall()`,
    tag: 'Session-Isolated Recall',
    endpoint: 'pgvector Cosine Search',
    desktopPos: { left: '2%', bottom: '150px', width: '340px' },
  },
  {
    step: 'STAGE 07',
    stepNum: 7,
    title: 'FlashRank Rerank',
    description: 'Sub-80ms local CPU cross-encoder reranking (TinyBERT) discarding irrelevant candidate chunks for high precision.',
    metric: 'Top-5 Precision',
    filename: 'ranking_service.py',
    code: `def rerank_documents(query: str, candidates: list[str]):
    ranker = FlashRank(model="ms-marco-TinyBERT-L-2-v2")
    request = RerankRequest(query=query, passages=candidates)
    scored = ranker.rerank(request)
    return scored[:5]`,
    tag: 'ONNX CPU Cross-Encoder',
    endpoint: 'sub-80ms Latency',
    desktopPos: { left: '1%', top: '530px', width: '340px' },
  },
  {
    step: 'STAGE 08',
    stepNum: 8,
    title: 'Groq LPU Synthesis',
    description: 'Compound reasoning with gpt-oss-120b and automatic fallback, synthesizing grounded answers with deterministic source citations.',
    metric: '120B LPUs',
    filename: 'synthesis.py',
    code: `async def generate_grounded_answer(query: str, context: list[dict]):
    system_prompt = build_rag_system_prompt(context)
    return await groq.chat.completions.create(
        model="gpt-oss-120b",
        messages=[{"role": "system", "content": system_prompt}, {"role": "user", "content": query}]
    )`,
    tag: 'Grounded Source Citations',
    endpoint: 'POST /query',
    desktopPos: { left: '2%', top: '150px', width: '340px' },
  },
];

const FlowchartCard: React.FC<{ step: FlowStep; className?: string }> = ({ step, className = '' }) => {
  return (
    <div
      className={`bg-panel-bg rounded-[22px] sm:rounded-[26px] p-4 sm:p-5 flex flex-col justify-between border border-line/50 hover:border-line/80 transition-colors duration-200 shadow-sm ${className}`}
    >
      {/* Card Header & Description */}
      <div className="flex flex-col mb-3">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="font-mono text-[10px] sm:text-[11px] uppercase tracking-wider text-muted font-bold">
            {step.step}
          </span>
          <span className="font-mono text-[10px] text-emerald-600 font-semibold bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20 whitespace-nowrap">
            {step.metric}
          </span>
        </div>
        <h4 className="font-h3 text-base sm:text-lg font-semibold text-text mb-1 leading-snug">
          {step.title}
        </h4>
        <p className="font-body-md text-xs text-muted leading-relaxed line-clamp-2 sm:line-clamp-none">
          {step.description}
        </p>
      </div>

      {/* IDE Code Window */}
      <div className="rounded-xl bg-[#111111] border border-neutral-800/90 overflow-hidden flex flex-col justify-between">
        {/* Terminal Window Header */}
        <div className="flex items-center justify-between px-3 py-2 bg-[#181818] border-b border-neutral-800/80 shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#ff5f56]/90" />
            <span className="w-2 h-2 rounded-full bg-[#ffbd2e]/90" />
            <span className="w-2 h-2 rounded-full bg-[#27c93f]/90" />
            <span className="ml-1.5 font-mono text-[10.5px] text-neutral-400">{step.filename}</span>
          </div>
          <span className="text-[9.5px] font-mono uppercase text-neutral-500 font-medium">python</span>
        </div>

        {/* Code Content */}
        <pre className="p-3 font-mono text-[10.5px] leading-relaxed text-neutral-300 overflow-x-auto whitespace-pre">
          <code>{step.code}</code>
        </pre>

        {/* Bottom Tag Bar */}
        <div className="px-3 py-1.5 bg-[#161616] border-t border-neutral-800/60 flex items-center justify-between text-[10px] font-mono text-neutral-400 shrink-0">
          <span className="text-amber-400 truncate max-w-[65%]">{step.tag}</span>
          <span className="text-neutral-500 truncate max-w-[35%] text-right">{step.endpoint}</span>
        </div>
      </div>
    </div>
  );
};

const XL_QUERY = '(min-width: 1280px)';

// Only one of the desktop/mobile layouts is visible at a time; mounting the 2.3MB astronaut
// Lottie in both (one hidden with display:none) doubled the parse + SVG DOM cost.
const useIsXl = () => {
  const [isXl, setIsXl] = useState(() =>
    typeof window !== 'undefined' && !!window.matchMedia ? window.matchMedia(XL_QUERY).matches : true
  );
  useEffect(() => {
    if (!window.matchMedia) return;
    const mql = window.matchMedia(XL_QUERY);
    const onChange = () => setIsXl(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return isXl;
};

export const RagFlowchartSection: React.FC = () => {
  const isXl = useIsXl();
  const svgRef = useRef<SVGSVGElement>(null);

  // Pause the 8 SMIL dot animations while the diagram is offscreen / tab hidden so the large
  // connector SVG isn't repainted every frame for nothing.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof svg.pauseAnimations !== 'function') return;
    let inView = false;
    const sync = () => {
      if (inView && !document.hidden) svg.unpauseAnimations();
      else svg.pauseAnimations();
    };
    const io = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    });
    io.observe(svg);
    document.addEventListener('visibilitychange', sync);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [isXl]);

  return (
    <div className="w-full relative bg-page-bg py-12 sm:py-16 md:py-24 select-none">
      {/* Section Header */}
      <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-14 px-4">
        <span className="font-mono text-xs uppercase tracking-[0.2em] text-muted font-semibold block mb-2.5">
          End-to-End Pipeline // Orchestration
        </span>
        <h2 className="font-display text-2xl sm:text-3xl md:text-5xl font-semibold text-text tracking-tight mb-3 sm:mb-4">
          Cyclic Agentic Architecture
        </h2>
        <p className="font-body-md text-sm sm:text-base text-muted max-w-2xl mx-auto leading-relaxed">
          Eight production stages coordinated in a continuous circular loop around the central cognitive agent.
        </p>
      </div>

      {/* =========================================================================
          DESKTOP CIRCULAR FLOWCHART VIEW (xl:block)
          Surrounds the 3D Astronaut in a normal circular manner with SVG connectors
          ========================================================================= */}
      <div className="hidden xl:block relative w-full max-w-[1680px] h-[1420px] mx-auto overflow-hidden">
        {/* SVG Flowchart Connectors (Circular flow arrows connecting 01 -> 02 -> ... -> 08 -> 01) */}
        <svg
          ref={svgRef}
          className="absolute inset-0 w-full h-full pointer-events-none z-0"
          viewBox="0 0 1600 1420"
          fill="none"
          preserveAspectRatio="none"
        >
          <defs>
            <marker
              id="flowArrow"
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <path d="M 0 0 L 7 3.5 L 0 7 Z" fill="#8C8880" />
            </marker>
          </defs>

          {/* Central Circular Orbital Rings behind Astronaut */}
          <circle
            cx="800"
            cy="710"
            r="230"
            stroke="#D9D7D0"
            strokeWidth="1.5"
            strokeDasharray="5 5"
            fill="none"
            opacity="0.8"
          />
          <circle
            cx="800"
            cy="710"
            r="440"
            stroke="#D9D7D0"
            strokeWidth="1"
            strokeDasharray="6 6"
            fill="none"
            opacity="0.5"
          />

          {/* Circular Conduit Paths between cards:
              Path 01 (Top) -> Path 02 (Top-Right) */}
          <path
            d="M 975 140 C 1120 140, 1220 160, 1310 200"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3.5s" repeatCount="indefinite" path="M 975 140 C 1120 140, 1220 160, 1310 200" />
          </circle>

          {/* Path 02 (Top-Right) -> Path 03 (Right) */}
          <path
            d="M 1480 430 C 1510 460, 1510 500, 1490 530"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3s" repeatCount="indefinite" path="M 1480 430 C 1510 460, 1510 500, 1490 530" />
          </circle>

          {/* Path 03 (Right) -> Path 04 (Bottom-Right) */}
          <path
            d="M 1490 810 C 1510 840, 1510 880, 1480 910"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3s" repeatCount="indefinite" path="M 1490 810 C 1510 840, 1510 880, 1480 910" />
          </circle>

          {/* Path 04 (Bottom-Right) -> Path 05 (Bottom) */}
          <path
            d="M 1310 1220 C 1220 1260, 1120 1280, 975 1280"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3.5s" repeatCount="indefinite" path="M 1310 1220 C 1220 1260, 1120 1280, 975 1280" />
          </circle>

          {/* Path 05 (Bottom) -> Path 06 (Bottom-Left) */}
          <path
            d="M 625 1280 C 480 1280, 380 1260, 290 1220"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3.5s" repeatCount="indefinite" path="M 625 1280 C 480 1280, 380 1260, 290 1220" />
          </circle>

          {/* Path 06 (Bottom-Left) -> Path 07 (Left) */}
          <path
            d="M 120 910 C 90 880, 90 840, 110 810"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3s" repeatCount="indefinite" path="M 120 910 C 90 880, 90 840, 110 810" />
          </circle>

          {/* Path 07 (Left) -> Path 08 (Top-Left) */}
          <path
            d="M 110 530 C 90 500, 90 460, 120 430"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3s" repeatCount="indefinite" path="M 110 530 C 90 500, 90 460, 120 430" />
          </circle>

          {/* Path 08 (Top-Left) -> Path 01 (Top) [Completes Cycle] */}
          <path
            d="M 290 200 C 380 160, 480 140, 625 140"
            stroke="#8C8880"
            strokeWidth="1.75"
            strokeDasharray="6 5"
            markerEnd="url(#flowArrow)"
          />
          <circle r="3.5" fill="#52525b">
            <animateMotion dur="3.5s" repeatCount="indefinite" path="M 290 200 C 380 160, 480 140, 625 140" />
          </circle>
        </svg>

        {/* Central Floating 3D Astronaut (100% Dead Center) */}
        <div
          className="absolute z-20 pointer-events-none select-none flex flex-col items-center justify-center"
          style={{ left: '50%', top: '710px', transform: 'translate(-50%, -50%)' }}
        >
          {isXl && <Loader size={290} />}
        </div>

        {/* 8 Flowchart Cards positioned circularly around the astronaut */}
        {FLOW_STEPS.map((step) => (
          <div
            key={step.stepNum}
            className="absolute z-10"
            style={step.desktopPos}
          >
            <FlowchartCard step={step} />
          </div>
        ))}
      </div>

      {/* =========================================================================
          MOBILE & TABLET RESPONSIVE FLOWCHART VIEW (xl:hidden)
          Clean, mobile-optimized responsive flowchart with central astronaut
          ========================================================================= */}
      <div className="block xl:hidden w-full max-w-4xl mx-auto px-4 sm:px-6">
        {/* Central 3D Astronaut Anchor */}
        <div className="flex flex-col items-center justify-center mb-8 sm:mb-12">
          {!isXl && <Loader size={190} />}
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted font-semibold mt-2">
            Central Cognitive Core
          </span>
        </div>

        {/* Responsive Grid of Flowchart Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 w-full">
          {FLOW_STEPS.map((step) => (
            <div key={step.stepNum} className="w-full">
              <FlowchartCard step={step} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default RagFlowchartSection;
