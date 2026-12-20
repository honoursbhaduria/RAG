import React, { useRef } from 'react';
import { motion, useScroll, useSpring, useTransform, MotionValue } from 'motion/react';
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

interface ManifestoCardProps {
  line: ManifestoLine;
  index: number;
  scrollYProgress: MotionValue<number>;
}

const ManifestoCard: React.FC<ManifestoCardProps> = ({ line, index, scrollYProgress }) => {
  // Paced sequential stacking across scroll (0.05 -> 0.52)
  const start = 0.05 + index * 0.12;
  const end = start + 0.11;

  // Stacking motion: enters smoothly from below, scales up, locks firmly into stack
  const y = useTransform(scrollYProgress, [0, start, end, 1], [44, 44, 0, 0]);
  const opacity = useTransform(scrollYProgress, [0, start, end, 1], [0.18, 0.18, 1, 1]);
  const scale = useTransform(scrollYProgress, [0, start, end, 1], [0.97, 0.97, 1, 1]);

  return (
    <motion.div
      style={{ y, opacity, scale }}
      className="w-full bg-[#FFFFFF]/95 sm:bg-[#FFFFFF]/90 rounded-[18px] sm:rounded-[22px] border border-[#D9D7D0] px-5 py-4 sm:px-7 sm:py-5 flex flex-col sm:flex-row sm:items-baseline gap-2.5 sm:gap-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)] will-change-transform [backface-visibility:hidden]"
    >
      <div className="flex items-center gap-2 sm:min-w-[150px] shrink-0">
        <span className="font-mono text-[10px] font-bold text-neutral-600 bg-neutral-100 border border-neutral-200/80 px-2 py-0.5 rounded-md">
          {line.step}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-muted font-medium">
          {line.label}
        </span>
      </div>

      <p
        className={`font-display text-base sm:text-xl md:text-[24px] lg:text-[26px] leading-snug tracking-tight ${
          line.isStrong ? 'text-text font-semibold' : 'text-muted font-normal'
        }`}
      >
        {line.text}
      </p>
    </motion.div>
  );
};

export const ManifestoStacking: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  // Extended 360vh runway ensures the text stacks progressively from scroll
  // AND remains visible for an extended period (0.52 -> 1.0) without disappearing instantly
  const { scrollYProgress: rawProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });
  // Light spring smooths out stepped mouse-wheel input so the cards glide instead of
  // jumping 40px at a time; tuned to settle fast enough that it never feels laggy.
  const scrollYProgress = useSpring(rawProgress, {
    stiffness: 260,
    damping: 40,
    mass: 0.35,
    restDelta: 0.0005,
  });

  return (
    <div
      ref={containerRef}
      className="relative w-full bg-page-bg select-none"
      style={{ height: '360vh' }}
    >
      {/* Sticky Fullscreen Stage */}
      <div className="sticky top-0 h-screen w-full flex flex-col items-center justify-center px-4 sm:px-6 md:px-margin max-w-[1300px] mx-auto overflow-hidden">
        {/* Subtle Ambient Globe in Background (No Glow) */}
        <div className="absolute top-1/2 -translate-y-1/2 right-[-40px] md:right-[3%] w-[320px] h-[320px] sm:w-[440px] sm:h-[440px] md:w-[540px] md:h-[540px] opacity-40 pointer-events-none z-0">
          <RedNetworkGlobe size="100%" glow={false} />
        </div>

        {/* Section Tag */}
        <div className="mb-6 sm:mb-8 text-center z-10">
          <span className="font-mono text-[11px] sm:text-xs uppercase tracking-[0.2em] text-muted font-medium">
            Core Manifesto // Architectural Principle
          </span>
        </div>

        {/* Stacking Lines Deck - Progressively stacks as you scroll and stays rock-solid */}
        <div className="w-full max-w-[1040px] flex flex-col gap-3.5 sm:gap-4 z-10">
          {MANIFESTO_LINES.map((line, index) => (
            <ManifestoCard
              key={line.step}
              line={line}
              index={index}
              scrollYProgress={scrollYProgress}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default ManifestoStacking;
