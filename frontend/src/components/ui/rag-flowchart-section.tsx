import React, { useRef, useState, useEffect } from 'react';
import styled from 'styled-components';
import { motion, useScroll, useTransform, MotionValue } from 'motion/react';
import Loader from './astronaut-loader';

interface FlowStep {
  step: string;
  stepNum: number;
  title: string;
  subtitle: string;
  metric: string;
  description: string;
}

const FLOW_STEPS: FlowStep[] = [
  {
    step: 'STAGE 01',
    stepNum: 1,
    title: 'Document Ingestion',
    subtitle: 'Multi-Format Cascade',
    metric: 'Lossless',
    description: 'Lossless text extraction across PDF, Office docs, source code, and HTML.',
  },
  {
    step: 'STAGE 02',
    stepNum: 2,
    title: 'Semantic Chunking',
    subtitle: 'AST Token Boundaries',
    metric: 'Syntax',
    description: 'Recursive syntax-aware chunking preserving contextual code spans.',
  },
  {
    step: 'STAGE 03',
    stepNum: 3,
    title: 'Dense Embeddings',
    subtitle: 'Gemini Latent Space',
    metric: '3072-D',
    description: 'High-dimensional semantic vector projections with Gemini 004.',
  },
  {
    step: 'STAGE 04',
    stepNum: 4,
    title: 'Vector Indexing',
    subtitle: 'HNSW Graph Partition',
    metric: '< 5ms',
    description: 'Ultra-low latency graph traversal with strict session-isolated payload filters.',
  },
  {
    step: 'STAGE 05',
    stepNum: 5,
    title: 'Security Gate',
    subtitle: 'Zero-Trust Shield',
    metric: '< 1ms',
    description: 'Fast-path regex & cloud semantic gate blocking jailbreaks, SQLi, and scripts.',
  },
  {
    step: 'STAGE 06',
    stepNum: 6,
    title: 'Hybrid Retrieval',
    subtitle: 'Session-Isolated Recall',
    metric: 'Top-25',
    description: 'Session-scoped vector search preventing cross-chat data leakage.',
  },
  {
    step: 'STAGE 07',
    stepNum: 7,
    title: 'FlashRank Rerank',
    subtitle: 'Cross-Attention Scoring',
    metric: 'Top-5',
    description: 'Local CPU cross-encoder filtering out noise and keeping top precision passages.',
  },
  {
    step: 'STAGE 08',
    stepNum: 8,
    title: 'Groq LPU Synthesis',
    subtitle: 'Deterministic Citations',
    metric: '120B',
    description: 'Compound reasoning with gpt-oss-120b and automatic low-latency fallback.',
  },
];

const StyledCardWrapper = styled.div`
  .outer {
    width: 270px;
    height: 220px;
    border-radius: 10px;
    padding: 1px;
    background: radial-gradient(circle 230px at 0% 0%, #ffffff, #0c0d0d);
    position: relative;
    box-shadow: none;
  }

  .dot {
    width: 5px;
    aspect-ratio: 1;
    position: absolute;
    background-color: #fff;
    border-radius: 100px;
    z-index: 4;
    right: 10%;
    top: 10%;
    box-shadow: none;
    animation: moveDot 6s linear infinite;
  }

  @keyframes moveDot {
    0%,
    100% {
      top: 10%;
      right: 10%;
    }
    25% {
      top: 10%;
      right: calc(100% - 35px);
    }
    50% {
      top: calc(100% - 30px);
      right: calc(100% - 35px);
    }
    75% {
      top: calc(100% - 30px);
      right: 10%;
    }
  }

  .card {
    z-index: 1;
    width: 100%;
    height: 100%;
    border-radius: 9px;
    border: solid 1px #202222;
    background-size: 20px 20px;
    background: radial-gradient(circle 280px at 0% 0%, #444444, #0c0d0d);
    display: flex;
    align-items: center;
    justify-content: center;
    position: relative;
    flex-direction: column;
    color: #fff;
    padding: 18px 14px;
    box-shadow: none;
    overflow: hidden;
  }

  .ray {
    width: 220px;
    height: 45px;
    border-radius: 100px;
    position: absolute;
    background-color: #c7c7c7;
    opacity: 0.15;
    transform-origin: 10%;
    top: 0%;
    left: 0;
    transform: rotate(40deg);
    pointer-events: none;
    box-shadow: none;
  }

  .card .stage-badge {
    font-family: 'Iosevka Charon', monospace, monospace;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.15em;
    color: #a1a1aa;
    text-transform: uppercase;
    z-index: 2;
    margin-bottom: 2px;
  }

  .card .text {
    font-weight: bolder;
    font-size: 2.4rem;
    line-height: 1.1;
    background: linear-gradient(45deg, #000000 4%, #ffffff, #000000);
    background-clip: text;
    -webkit-background-clip: text;
    color: transparent;
    z-index: 2;
    font-family: inherit;
    text-align: center;
  }

  .card .card-title {
    font-weight: 600;
    font-size: 0.875rem;
    color: #f4f4f5;
    margin-top: 4px;
    z-index: 2;
    text-align: center;
    letter-spacing: -0.01em;
  }

  .card .card-subtitle {
    font-family: 'Iosevka Charon', monospace, monospace;
    font-size: 0.7rem;
    color: #71717a;
    margin-top: 2px;
    z-index: 2;
    text-align: center;
  }

  .line {
    width: 100%;
    height: 1px;
    position: absolute;
    background-color: #2c2c2c;
    pointer-events: none;
  }
  .topl {
    top: 10%;
    background: linear-gradient(90deg, #888888 30%, #1d1f1f 70%);
  }
  .bottoml {
    bottom: 10%;
  }
  .leftl {
    left: 10%;
    width: 1px;
    height: 100%;
    background: linear-gradient(180deg, #747474 30%, #222424 70%);
  }
  .rightl {
    right: 10%;
    width: 1px;
    height: 100%;
  }
`;

interface OrbitalCardProps {
  step: FlowStep;
  index: number;
  total: number;
  scrollYProgress: MotionValue<number>;
  radius: number;
  scaleFactor: number;
}

const OrbitalCard: React.FC<OrbitalCardProps> = ({
  step,
  index,
  total,
  scrollYProgress,
  radius,
  scaleFactor,
}) => {
  // Target angle in radians: index 0 at top (-PI/2), moving clockwise
  const angle = (index * (2 * Math.PI)) / total - Math.PI / 2;
  const targetX = radius * Math.cos(angle);
  const targetY = radius * Math.sin(angle);

  // Stagger sequence over scroll progress range 0.05 -> 0.78
  const scrollSpan = 0.72;
  const stepInterval = scrollSpan / total; // ~0.09 per card
  const start = 0.05 + index * stepInterval;
  const burst = start + stepInterval * 0.7;
  const settle = start + stepInterval;

  // Frame-by-frame interpolation from behind astronaut (0, 0) to circular orbit (targetX, targetY)
  const x = useTransform(scrollYProgress, [0, start, settle, 1], [0, 0, targetX, targetX]);
  const y = useTransform(scrollYProgress, [0, start, settle, 1], [0, 0, targetY, targetY]);
  const scale = useTransform(
    scrollYProgress,
    [0, start, burst, settle, 1],
    [0.05, 0.05, 1.05 * scaleFactor, 1.0 * scaleFactor, 1.0 * scaleFactor]
  );
  const opacity = useTransform(scrollYProgress, [0, start, start + 0.02, 1], [0, 0, 1, 1]);

  return (
    <motion.div
      style={{
        x,
        y,
        scale,
        opacity,
        position: 'absolute',
        left: '50%',
        top: '50%',
        marginLeft: '-135px',
        marginTop: '-110px',
        zIndex: 15,
      }}
      className="will-change-transform select-none"
    >
      <StyledCardWrapper>
        <div className="outer">
          <div className="dot" style={{ animationDelay: `-${index * 0.75}s` }} />
          <div className="card">
            <div className="ray" />
            <div className="stage-badge">{step.step}</div>
            <div className="text">{step.metric}</div>
            <div className="card-title">{step.title}</div>
            <div className="card-subtitle">{step.subtitle}</div>
            <div className="line topl" />
            <div className="line leftl" />
            <div className="line bottoml" />
            <div className="line rightl" />
          </div>
        </div>
      </StyledCardWrapper>
    </motion.div>
  );
};

export const RagFlowchartSection: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({
    radius: 390,
    cardScale: 1,
    isMobile: false,
  });

  // Measure and adapt circle radius based on viewport
  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isMob = w < 768;

      const minDim = Math.min(w, h);
      let rad = 390;
      let scale = 1;

      if (isMob) {
        rad = Math.max(135, Math.min(w * 0.34, h * 0.28));
        scale = Math.max(0.55, w / 720);
      } else if (minDim < 850) {
        rad = Math.max(260, minDim * 0.34);
        scale = Math.max(0.72, minDim / 1150);
      } else if (minDim < 1050) {
        rad = Math.max(320, minDim * 0.36);
        scale = Math.max(0.85, minDim / 1250);
      } else {
        rad = 410;
        scale = 1;
      }

      setDimensions({
        radius: rad,
        cardScale: scale,
        isMobile: isMob,
      });
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Track scroll through the 350vh runway
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });

  return (
    <div
      ref={containerRef}
      className="relative w-full bg-[#08080a] text-white"
      style={{ height: '360vh' }}
    >
      {/* Sticky Fullscreen Stage */}
      <div className="sticky top-0 h-screen w-full flex items-center justify-center overflow-hidden">
        {/* Central Orbital Arena */}
        <div className="relative flex items-center justify-center w-full h-full">
          {/* Faint Clean Orbital Guide Circle (No Shadow / No Glow) */}
          <div
            className="absolute rounded-full pointer-events-none border border-white/[0.06] border-dashed"
            style={{
              width: `${dimensions.radius * 2}px`,
              height: `${dimensions.radius * 2}px`,
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
            }}
          />

          {/* 8 Emerging Orbital Cards (Start Behind Astronaut at Center) */}
          {FLOW_STEPS.map((step, index) => (
            <OrbitalCard
              key={step.stepNum}
              step={step}
              index={index}
              total={FLOW_STEPS.length}
              scrollYProgress={scrollYProgress}
              radius={dimensions.radius}
              scaleFactor={dimensions.cardScale}
            />
          ))}

          {/* Central 3D Floating Astronaut (Z-Index: 25 - Cards Emerge From Behind Him) */}
          <div
            className="absolute z-25 pointer-events-none select-none flex flex-col items-center justify-center"
            style={{
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
            }}
          >
            <div className="relative flex items-center justify-center">
              <Loader size={Math.round(270 * dimensions.cardScale)} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RagFlowchartSection;
