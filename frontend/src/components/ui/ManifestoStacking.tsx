import React, { useRef } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import RedNetworkGlobe from '@/components/ui/red-network-globe';

interface ManifestoLine {
  step: string;
  label: string;
  text: string;
  isStrong?: boolean;
}

const MANIFESTO_LINES: ManifestoLine[] = [
  {
    step: '01',
    label: 'CONVENTIONAL LIMIT',
    text: 'Unlike basic flat-similarity RAG pipelines,',
    isStrong: false,
  },
  {
    step: '02',
    label: 'AGENTIC BRAIN',
    text: 'our Enterprise Agentic RAG implements dynamic LangGraph reasoning,',
    isStrong: true,
  },
  {
    step: '03',
    label: 'ZERO-TRUST DEFENSE',
    text: 'zero-trust NeMo guardrails,',
    isStrong: true,
  },
  {
    step: '04',
    label: 'DETERMINISTIC RETRIEVAL',
    text: 'and two-stage cross-encoder reranking for deterministic, hallucination-free retrieval.',
    isStrong: true,
  },
];

export const ManifestoStacking: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });

  return (
    <div
      ref={containerRef}
      className="relative w-full bg-page-bg select-none"
      style={{ height: '220vh' }}
    >
      {/* Sticky Fullscreen Stage */}
      <div className="sticky top-0 h-screen w-full flex flex-col items-center justify-center px-4 sm:px-6 md:px-margin max-w-[1300px] mx-auto overflow-hidden">
        {/* Subtle Ambient Globe in Background (No Glow) */}
        <div className="absolute top-1/2 -translate-y-1/2 right-[-40px] md:right-[4%] w-[300px] h-[300px] sm:w-[420px] sm:h-[420px] md:w-[500px] md:h-[500px] opacity-35 pointer-events-none z-0">
          <RedNetworkGlobe size="100%" glow={false} />
        </div>

        {/* Section Tag */}
        <div className="mb-5 sm:mb-7 text-center z-10">
          <span className="font-mono text-[11px] sm:text-xs uppercase tracking-[0.2em] text-muted font-medium">
            Core Manifesto // Architectural Principle
          </span>
        </div>

        {/* Stacking Lines Deck */}
        <div className="w-full max-w-[1040px] flex flex-col gap-3 sm:gap-4 z-10">
          {MANIFESTO_LINES.map((line, index) => {
            // Sequential scroll window for each line
            const start = 0.05 + index * 0.19;
            const end = start + 0.15;

            const y = useTransform(scrollYProgress, [0, start, end, 1], [36, 36, 0, 0]);
            const opacity = useTransform(scrollYProgress, [0, start, end, 1], [0.15, 0.15, 1, 1]);
            const scale = useTransform(scrollYProgress, [0, start, end, 1], [0.97, 0.97, 1, 1]);

            return (
              <motion.div
                key={line.step}
                style={{ y, opacity, scale }}
                className="w-full bg-panel-bg rounded-[18px] sm:rounded-[22px] border border-line/40 px-5 py-3.5 sm:px-7 sm:py-4 flex flex-col sm:flex-row sm:items-baseline gap-2 sm:gap-4"
              >
                <div className="flex items-center gap-2 sm:min-w-[140px] shrink-0">
                  <span className="font-mono text-[10px] font-semibold text-neutral-500 bg-neutral-200/80 px-1.5 py-0.5 rounded">
                    {line.step}
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted">
                    {line.label}
                  </span>
                </div>

                <p
                  className={`font-display text-base sm:text-xl md:text-[25px] lg:text-[27px] leading-snug tracking-tight ${
                    line.isStrong ? 'text-text font-semibold' : 'text-muted font-normal'
                  }`}
                >
                  {line.text}
                </p>
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default ManifestoStacking;
