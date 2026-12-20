import { useState, useEffect } from 'react';
import TextFlippingBoardDemo from '@/components/text-flipping-board-demo';
import KeyboardDemo from '@/components/keyboard-demo';
import BrandTimeline from '@/components/brand-timeline';
import RippleGrid from '@/components/ui/RippleGrid';
import LogoLoop, { type LogoItem } from '@/components/ui/LogoLoop';
import RagFlowchartSection from '@/components/ui/rag-flowchart-section';
import ManifestoStacking from '@/components/ui/ManifestoStacking';
import DraggableCardDemo from '@/components/ui/draggable-card-demo-2';
import GooeyNav from '@/components/ui/GooeyNav';
import RagChatbotPage from '@/components/chatbot/RagChatbotPage';
import ChatbotLoadingTransition from '@/components/chatbot/ChatbotLoadingTransition';
import ChatbotSkeleton from '@/components/chatbot/ChatbotSkeleton';
import { API_BASE_URL } from '@/config';
import {
  IconCpu,
  IconDatabase,
  IconShieldCheck,
  IconBrain,
  IconSparkles,
  IconBolt,
  IconServer,
  IconActivity,
  IconChartBar,
  IconBrandOpenai,
} from '@tabler/icons-react';
import {
  Navbar,
  NavBody,
  MobileNav,
  NavbarLogo,
  NavbarButton,
  MobileNavHeader,
  MobileNavToggle,
  MobileNavMenu,
} from '@/components/ui/resizable-navbar';

type AppView = 'landing' | 'loading' | 'skeleton' | 'chat';

// Static data lives at module level so the memoized LogoLoop/GooeyNav don't get new props
// (and re-measure / re-render) every time App re-renders.
const navItems = [
  { name: "Pipeline", link: "#pipeline" },
  { name: "Architecture", link: "#architecture" },
  { name: "Subsystems", link: "#subsystems" },
];

const partnerLogos: LogoItem[] = [
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconBrain className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">LangGraph</span>
      </div>
    ),
    title: "LangGraph",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconShieldCheck className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">NVIDIA NeMo</span>
      </div>
    ),
    title: "NVIDIA NeMo",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconDatabase className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">pgvector</span>
      </div>
    ),
    title: "pgvector",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconCpu className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">Groq LPUs</span>
      </div>
    ),
    title: "Groq LPUs",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconSparkles className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">Gemini 3072d</span>
      </div>
    ),
    title: "Gemini 3072d",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconBolt className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">FlashRank</span>
      </div>
    ),
    title: "FlashRank",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconBrandOpenai className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">Portkey AI</span>
      </div>
    ),
    title: "Portkey AI",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconActivity className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">Logfire</span>
      </div>
    ),
    title: "Logfire",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconChartBar className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">LangSmith</span>
      </div>
    ),
    title: "LangSmith",
  },
  {
    node: (
      <div className="flex items-center gap-3 text-neutral-600 hover:text-black transition-colors duration-200 select-none cursor-pointer">
        <IconServer className="w-6 h-6 stroke-[1.75]" />
        <span className="font-h3 text-2xl md:text-3xl font-semibold tracking-tight">FastAPI</span>
      </div>
    ),
    title: "FastAPI",
  },
];

const gooeyNavItems = [
  { label: "Pipeline", href: "#pipeline" },
  { label: "Architecture", href: "#architecture" },
  { label: "Subsystems", href: "#subsystems" },
];

const gooeyNavColors = [1, 2, 3, 1, 2, 3, 1, 4];
const gooeyNavDistances: [number, number] = [90, 10];

export default function App() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [view, setView] = useState<AppView>('landing');

  const handleLaunchChat = () => {
    window.location.hash = '#chat';
    setView('loading');
  };

  useEffect(() => {
    const handleHash = () => {
      if (window.location.hash === '#chat') {
        setView((prev) => (prev === 'landing' ? 'loading' : prev));
      } else {
        setView('landing');
      }
    };
    handleHash();
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  // Skeleton -> chat hand-off as an effect so the timer is cancelled if the user navigates back
  // (hashchange to landing) before it fires; previously it would force the chat view open anyway.
  useEffect(() => {
    if (view !== 'skeleton') return;
    const timer = setTimeout(() => setView('chat'), 1400);
    return () => clearTimeout(timer);
  }, [view]);

  if (view === 'loading') {
    return (
      <ChatbotLoadingTransition
        durationMs={3800}
        onComplete={() => setView('skeleton')}
      />
    );
  }

  if (view === 'skeleton') {
    return <ChatbotSkeleton />;
  }

  if (view === 'chat') {
    return (
      <RagChatbotPage
        onBack={() => {
          window.location.hash = '';
          setView('landing');
        }}
      />
    );
  }

  return (
    <div className="text-text font-body-lg min-h-screen antialiased selection:bg-black selection:text-white bg-page-bg overflow-x-clip">
      {/* 1. Dynamic Resizable Navbar */}
      <Navbar>
        {/* Desktop Navigation */}
        <NavBody>
          <NavbarLogo logoText="Cognivault" />
          <GooeyNav
            items={gooeyNavItems}
            particleCount={15}
            particleDistances={gooeyNavDistances}
            particleR={100}
            initialActiveIndex={0}
            animationTime={600}
            timeVariance={300}
            colors={gooeyNavColors}
          />
          <div className="flex items-center gap-3 relative z-20 shrink-0">
            <NavbarButton variant="secondary" href={`${API_BASE_URL}/api/docs`} target="_blank" rel="noreferrer">
              Swagger Docs
            </NavbarButton>
            <NavbarButton
              as="button"
              variant="primary"
              onClick={handleLaunchChat}
              className="flex items-center gap-1.5 cursor-pointer"
            >
              <span>Launch</span>
              <span className="text-[10px] opacity-70">↗</span>
            </NavbarButton>
          </div>
        </NavBody>

        {/* Mobile Navigation */}
        <MobileNav>
          <MobileNavHeader>
            <NavbarLogo logoText="Cognivault" />
            <MobileNavToggle
              isOpen={isMobileMenuOpen}
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            />
          </MobileNavHeader>

          <MobileNavMenu
            isOpen={isMobileMenuOpen}
            onClose={() => setIsMobileMenuOpen(false)}
          >
            {navItems.map((item, idx) => (
              <a
                key={`mobile-link-${idx}`}
                href={item.link}
                onClick={() => setIsMobileMenuOpen(false)}
                className="relative py-2 px-3 rounded-lg text-sm font-medium text-neutral-300 hover:text-white hover:bg-neutral-800 transition-colors"
              >
                <span className="block">{item.name}</span>
              </a>
            ))}
            <div className="flex w-full flex-col gap-3 pt-3 border-t border-neutral-800">
              <NavbarButton
                href={`${API_BASE_URL}/api/docs`}
                target="_blank"
                rel="noreferrer"
                variant="secondary"
                className="w-full justify-center"
              >
                Swagger Docs
              </NavbarButton>
              <NavbarButton
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  handleLaunchChat();
                }}
                variant="primary"
                className="w-full justify-center flex items-center gap-1.5 cursor-pointer"
              >
                <span>Launch</span>
                <span>↗</span>
              </NavbarButton>
            </div>
          </MobileNavMenu>
        </MobileNav>
      </Navbar>

      <main>
        {/* 1. Hero */}
        <section className="min-h-auto md:min-h-[1000px] pt-[120px] sm:pt-[170px] md:pt-[240px] pb-10 sm:pb-16 md:pb-24 px-3 sm:px-6 md:px-margin max-w-[1728px] mx-auto flex flex-col items-center text-center relative overflow-hidden md:overflow-visible bg-page-bg">
          <div className="relative w-full max-w-5xl flex flex-col items-center justify-center">
            {/* Moving Perspective Grid (Zero Shadow Background) */}
            <div className="absolute -inset-x-8 md:-inset-x-24 -top-16 md:-top-24 h-[440px] md:h-[520px] overflow-hidden rounded-3xl pointer-events-auto -z-0">
              <RippleGrid
                enableRainbow={false}
                gridColor="#8C8880"
                moveSpeed={0.22}
                rippleIntensity={0.02}
                perspective={0.5}
                gridSize={12}
                gridThickness={16}
                fadeDistance={1.4}
                vignetteStrength={2.2}
                mouseInteraction={true}
                mouseInteractionRadius={1.2}
                opacity={0.45}
                glowIntensity={0}
              />
            </div>

            <h1 className="relative z-10 font-display text-3xl sm:text-5xl md:text-[80px] leading-[1.1] sm:leading-[1.05] tracking-[-0.03em] sm:tracking-[-0.04em] text-balance max-w-5xl mb-6 sm:mb-8 text-text font-semibold pointer-events-none select-none px-2">
              Enterprise Agentic RAG
            </h1>
          </div>
          {/* Interactive Keyboard */}
          <div className="w-full max-w-[1492px] flex items-center justify-center relative z-10 py-2 sm:py-4 md:py-8 overflow-x-hidden md:overflow-x-visible">
            <KeyboardDemo />
          </div>
        </section>

        {/* 2. Trust Strip with LogoLoop */}
        <section className="w-full bg-page-bg relative z-10 overflow-hidden">
          <div className="pt-10 sm:pt-14 md:pt-16 pb-12 sm:pb-16 md:pb-20 px-4 md:px-margin max-w-[1728px] mx-auto flex flex-col items-center">
            <p className="font-label text-xs uppercase tracking-[0.2em] text-muted mb-8 text-center font-medium">
              Engineered with production-grade AI infrastructure
            </p>
            <div className="w-full overflow-hidden">
              <LogoLoop
                logos={partnerLogos}
                speed={60}
                direction="left"
                logoHeight={36}
                gap={72}
                hoverSpeed={0}
                scaleOnHover
                fadeOut
                fadeOutColor="#FAF9F5"
                ariaLabel="Partner brand logos"
              />
            </div>
          </div>
        </section>

        {/* 3. Flowchart Visual Architecture around Central Astronaut */}
        <section id="pipeline" className="w-full relative overflow-x-clip">
          <RagFlowchartSection />
        </section>

        {/* 4. Manifesto with Line-by-Line Stacking Effect */}
        <section id="manifesto" className="w-full relative overflow-x-clip">
          <ManifestoStacking />
        </section>

        {/* 5. Architecture Timeline */}
        <section id="architecture" className="py-[32px] sm:py-[40px] md:py-[80px] px-3 sm:px-6 md:px-margin max-w-[1728px] mx-auto bg-page-bg overflow-clip">
          <BrandTimeline />
        </section>

        {/* 6. Core Subsystems */}
        <section id="subsystems" className="py-[100px] md:py-[160px] px-4 sm:px-6 md:px-margin max-w-[1728px] mx-auto flex flex-col items-center bg-page-bg overflow-x-clip">
          <h2 className="font-display text-2xl md:text-h2 mb-4 font-semibold text-center text-text">
            Engineered for enterprise scale.
          </h2>
          <p className="font-body-md text-base md:text-lg text-muted text-center max-w-2xl mb-12 md:mb-16">
            Production-hardened components delivering high throughput, fault tolerance, and deterministic multi-turn conversations.
          </p>

          {/* Equal-sized, same-color, shadow-free 2-col card grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 w-full relative pb-8 md:pb-0">
            {/* Card 1 */}
            <div className="w-full h-full flex flex-col">
              <div className="bg-panel-bg rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 flex flex-col justify-between group border border-line/40 hover:border-line/70 transition-colors duration-300 h-full">
                <div className="min-h-[110px] sm:min-h-[120px] flex flex-col">
                  <h4 className="font-h3 text-xl sm:text-2xl font-semibold mb-2 text-text">Adaptive Planning & Memory</h4>
                  <p className="font-body-md text-sm sm:text-base text-muted leading-relaxed">
                    LangGraph StateGraph dynamically classifies intents between pure conversational context, document summaries, and technical retrieval, backed by MemorySaver thread persistence.
                  </p>
                </div>

                {/* IDE Code Window (Shadow Free, Uniform Height) */}
                <div className="mt-6 rounded-2xl bg-[#111111] border border-neutral-800/90 overflow-hidden flex flex-col h-[270px] justify-between">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-[#181818] border-b border-neutral-800/80 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]/90"></span>
                      <span className="ml-2 font-mono text-xs text-neutral-400">planner.py</span>
                    </div>
                    <span className="text-[10px] font-mono uppercase text-neutral-500 font-medium">python</span>
                  </div>
                  <pre className="p-4 font-mono text-[11px] sm:text-xs leading-relaxed text-neutral-300 overflow-x-auto flex-1 flex items-center">
                    <code>
                      <span className="text-[#c678dd]">async def</span> <span className="text-[#61afef]">planner_node</span>(state: AgentState):{'\n'}
                      {'    '}intent = <span className="text-[#c678dd]">await</span> classify_intent(state[<span className="text-[#98c379]">"current_query"</span>]){'\n'}
                      {'    '}<span className="text-[#c678dd]">if</span> intent == <span className="text-[#98c379]">"CONVERSATIONAL"</span>:{'\n'}
                      {'        '}<span className="text-[#c678dd]">return</span> &#123;<span className="text-[#98c379]">"route"</span>: <span className="text-[#98c379]">"responder"</span>&#125;{'\n'}
                      {'    '}<span className="text-[#c678dd]">return</span> &#123;<span className="text-[#98c379]">"plan"</span>: [<span className="text-[#98c379]">"pgvector"</span>, <span className="text-[#98c379]">"flashrank"</span>], <span className="text-[#98c379]">"route"</span>: <span className="text-[#98c379]">"retriever"</span>&#125;
                    </code>
                  </pre>
                  <div className="px-4 py-2.5 bg-[#161616] border-t border-neutral-800/60 flex items-center justify-between text-[11px] font-mono text-neutral-400 shrink-0">
                    <span className="text-emerald-400">route_planner() &rarr; RETRIEVAL | CONV</span>
                    <span className="text-neutral-500">MemorySaver()</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2 */}
            <div className="w-full h-full flex flex-col">
              <div className="bg-panel-bg rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 flex flex-col justify-between group border border-line/40 hover:border-line/70 transition-colors duration-300 h-full">
                <div className="min-h-[110px] sm:min-h-[120px] flex flex-col">
                  <h4 className="font-h3 text-xl sm:text-2xl font-semibold mb-2 text-text">Zero-Trust NeMo Guardrails</h4>
                  <p className="font-body-md text-sm sm:text-base text-muted leading-relaxed">
                    Dual-tier safety shield: sub-millisecond regex scanning (&lt; 1ms) plus NVIDIA NeMo Guardrails Colang 1.0 dialog flows intercepting prompt injections and jailbreaks before LLM or vector search.
                  </p>
                </div>

                {/* IDE Code Window (Shadow Free, Uniform Height) */}
                <div className="mt-6 rounded-2xl bg-[#111111] border border-neutral-800/90 overflow-hidden flex flex-col h-[270px] justify-between">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-[#181818] border-b border-neutral-800/80 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]/90"></span>
                      <span className="ml-2 font-mono text-xs text-neutral-400">rails.py</span>
                    </div>
                    <span className="text-[10px] font-mono uppercase text-neutral-500 font-medium">python</span>
                  </div>
                  <pre className="p-4 font-mono text-[11px] sm:text-xs leading-relaxed text-neutral-300 overflow-x-auto flex-1 flex items-center">
                    <code>
                      <span className="text-[#c678dd]">async def</span> <span className="text-[#61afef]">verify_safety</span>(query: str):{'\n'}
                      {'    '}<span className="text-[#5c6370]"># Tier 1: Sub-millisecond regex gate (&lt;1ms)</span>{'\n'}
                      {'    '}<span className="text-[#c678dd]">if</span> any(re.search(p, query) <span className="text-[#c678dd]">for</span> p <span className="text-[#c678dd]">in</span> PATTERNS):{'\n'}
                      {'        '}<span className="text-[#c678dd]">raise</span> SecurityException(<span className="text-[#98c379]">"Blocked exploit"</span>){'\n'}
                      {'    '}<span className="text-[#5c6370]"># Tier 2: NeMo Colang rails</span>{'\n'}
                      {'    '}<span className="text-[#c678dd]">return await</span> nemo_rails.generate_async(query)
                    </code>
                  </pre>
                  <div className="px-4 py-2.5 bg-[#161616] border-t border-neutral-800/60 flex items-center justify-between text-[11px] font-mono text-neutral-400 shrink-0">
                    <span className="text-blue-400">Regex Gate: &lt; 1ms latency</span>
                    <span className="text-neutral-500">Colang 1.0 Flows</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 3 */}
            <div className="w-full h-full flex flex-col">
              <div className="bg-panel-bg rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 flex flex-col justify-between group border border-line/40 hover:border-line/70 transition-colors duration-300 h-full">
                <div className="min-h-[110px] sm:min-h-[120px] flex flex-col">
                  <h4 className="font-h3 text-xl sm:text-2xl font-semibold mb-2 text-text">Dual-Column pgvector & FlashRank</h4>
                  <p className="font-body-md text-sm sm:text-base text-muted leading-relaxed">
                    One pgvector table on Neon Postgres with 3072-dim Gemini embeddings and automatic failover to a local 384-dim bge-small-en-v1.5 model on ONNX Runtime, followed by sub-100ms FlashRank CPU cross-encoder reranking.
                  </p>
                </div>

                {/* IDE Code Window (Shadow Free, Uniform Height) */}
                <div className="mt-6 rounded-2xl bg-[#111111] border border-neutral-800/90 overflow-hidden flex flex-col h-[270px] justify-between">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-[#181818] border-b border-neutral-800/80 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]/90"></span>
                      <span className="ml-2 font-mono text-xs text-neutral-400">vector_store.py</span>
                    </div>
                    <span className="text-[10px] font-mono uppercase text-neutral-500 font-medium">python</span>
                  </div>
                  <pre className="p-4 font-mono text-[11px] sm:text-xs leading-relaxed text-neutral-300 overflow-x-auto flex-1 flex items-center">
                    <code>
                      <span className="text-[#c678dd]">def</span> <span className="text-[#61afef]">search_session</span>(query: str, session_id: str):{'\n'}
                      {'    '}vec = embed_query(query)[<span className="text-[#98c379]">"gemini"</span>]{'\n'}
                      {'    '}cur.execute(<span className="text-[#98c379]">"SELECT text, 1 - (gemini &lt;=&gt; %s) AS score "</span>{'\n'}
                      {'        '}<span className="text-[#98c379]">"FROM rag_chunks WHERE session_id = %s "</span>{'\n'}
                      {'        '}<span className="text-[#98c379]">"ORDER BY gemini &lt;=&gt; %s LIMIT 15"</span>, (vec, session_id, vec)){'\n'}
                      {'    '}<span className="text-[#c678dd]">return</span> flashrank.rerank(query, cur.fetchall(), top_n=5)
                    </code>
                  </pre>
                  <div className="px-4 py-2.5 bg-[#161616] border-t border-neutral-800/60 flex items-center justify-between text-[11px] font-mono text-neutral-400 shrink-0">
                    <span className="text-purple-400">pgvector HNSW: 3072d + 384d</span>
                    <span className="text-neutral-500">ONNX TinyBERT (&lt;80ms)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 4 */}
            <div className="w-full h-full flex flex-col">
              <div className="bg-panel-bg rounded-[24px] sm:rounded-[32px] p-6 sm:p-8 flex flex-col justify-between group border border-line/40 hover:border-line/70 transition-colors duration-300 h-full">
                <div className="min-h-[110px] sm:min-h-[120px] flex flex-col">
                  <h4 className="font-h3 text-xl sm:text-2xl font-semibold mb-2 text-text">Local Ingestion & Code Copilot</h4>
                  <p className="font-body-md text-sm sm:text-base text-muted leading-relaxed">
                    Zero cloud OCR lock-in: 3-tier on-device document extraction cascade (pypdf &rarr; pdfplumber &rarr; pypdfium2) alongside an AI Code Copilot (/code/assist) powered by Groq LPUs & Gemini.
                  </p>
                </div>

                {/* IDE Code Window (Shadow Free, Uniform Height) */}
                <div className="mt-6 rounded-2xl bg-[#111111] border border-neutral-800/90 overflow-hidden flex flex-col h-[270px] justify-between">
                  <div className="flex items-center justify-between px-4 py-2.5 bg-[#181818] border-b border-neutral-800/80 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ff5f56]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e]/90"></span>
                      <span className="w-2.5 h-2.5 rounded-full bg-[#27c93f]/90"></span>
                      <span className="ml-2 font-mono text-xs text-neutral-400">loaders.py</span>
                    </div>
                    <span className="text-[10px] font-mono uppercase text-neutral-500 font-medium">python</span>
                  </div>
                  <pre className="p-4 font-mono text-[11px] sm:text-xs leading-relaxed text-neutral-300 overflow-x-auto flex-1 flex items-center">
                    <code>
                      <span className="text-[#c678dd]">def</span> <span className="text-[#61afef]">extract_pdf_cascade</span>(file_path: str):{'\n'}
                      {'    '}text = pypdf_loader(file_path){'\n'}
                      {'    '}<span className="text-[#c678dd]">if</span> len(text) &lt; 100:{'\n'}
                      {'        '}text = pdfplumber_loader(file_path){'\n'}
                      {'    '}<span className="text-[#c678dd]">if not</span> text:{'\n'}
                      {'        '}text = pypdfium2_loader(file_path){'\n'}
                      {'    '}<span className="text-[#c678dd]">return</span> chunk_paragraphs(text, max_chars=1500)
                    </code>
                  </pre>
                  <div className="px-4 py-2.5 bg-[#161616] border-t border-neutral-800/60 flex items-center justify-between text-[11px] font-mono text-neutral-400 shrink-0">
                    <span className="text-amber-400">pypdf &rarr; pdfplumber &rarr; pdfium2</span>
                    <span className="text-neutral-500">POST /code/assist</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Testimonial */}
        <section className="py-[100px] md:py-[160px] px-4 sm:px-6 md:px-margin max-w-[1400px] mx-auto flex flex-col items-center text-center bg-page-bg overflow-x-clip">
          {/* Split-Flap Interactive Quote Board */}
          <div className="w-full max-w-5xl mb-12">
            <TextFlippingBoardDemo />
          </div>

          <div className="flex items-center gap-4 mt-4">
            <div className="w-14 h-14 rounded-full bg-line overflow-hidden border border-line/40 shadow-sm">
              <img
                alt="Honours Bhadauria, Full Stack Developer"
                className="w-full h-full object-cover"
                src="https://lh3.googleusercontent.com/aida-public/AB6AXuC1VIcb_dh48u8vUQuC7XZTgj7oB_3w3BskgDGqYgkBlYd2P672QeJNyH1IwFQaDx68BXSs_NFT0BRY0Qm8PyTYkQNcW_inCFD5lVmD9hnJRdcHbWVrKNRSYBgj2UegNx6F-Gqt4ji-jfUhSzOL0Kr8XslosIJfEpOMZ5EaFgBLAB0YZ_OzrUErFWwfLYRJ1UABvEUMpumJA3oayLtZ64tgEUE7W5LkZOJKQj7NyZIZjhSjHrzCF20-FxFA1DJGbNNuPwKeeTO3Kuck"
              />
            </div>
            <div className="text-left">
              <p className="font-label text-sm font-bold text-text">Honours Bhadauria</p>
              <p className="font-label text-xs text-muted">Full Stack Developer</p>
            </div>
          </div>
        </section>



        {/* 10. Draggable Cards */}
        <section className="w-full relative overflow-clip">
          <DraggableCardDemo />
        </section>
      </main>

      {/* 11. Dark Footer */}
      <footer className="bg-black text-page-bg font-body-md text-body-md w-full pt-12 md:pt-16 pb-4 px-4 sm:px-6 md:px-margin flex flex-col items-center rounded-t-[32px] md:rounded-t-[40px] mt-section overflow-x-clip">
        <div className="max-w-[1728px] mx-auto w-full">
          {/* Subheader info bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between w-full pb-8 text-neutral-500 text-xs font-mono tracking-wider uppercase">
            <span>Enterprise Autonomous Knowledge & Intelligence</span>
            <div className="flex items-center gap-4 mt-2 sm:mt-0">
              <span>© {new Date().getFullYear()} Cognivault</span>
              <span>•</span>
              <span>All rights reserved</span>
            </div>
          </div>

          {/* Massive Cognivault Wordmark in clean black shade */}
          <div className="w-full overflow-hidden flex justify-center items-center pt-4 sm:pt-6 pb-2 select-none border-t border-neutral-800">
            <svg
              viewBox="0 0 1200 240"
              className="w-full h-auto select-none pointer-events-auto transition-colors duration-500"
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
            >
              <text
                x="50%"
                y="65%"
                dominantBaseline="middle"
                textAnchor="middle"
                fill="#262626"
                className="hover:fill-[#404040] transition-colors duration-300"
                style={{
                  fontFamily: "'Dancing Script', cursive",
                  fontSize: "180px",
                  fontWeight: 700,
                }}
              >
                Cognivault
              </text>
            </svg>
            <h1 className="sr-only">Cognivault</h1>
          </div>
        </div>
      </footer>
    </div>
  );
}
