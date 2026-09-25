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

const StyledWrapper = styled.div`
  .parent {
    width: 270px;
    height: 270px;
    perspective: 1000px;
  }

  .card {
    height: 100%;
    border-radius: 36px;
    background: linear-gradient(135deg, #22201e 0%, #151413 55%, #0b0b0d 100%);
    border: 1px solid rgba(250, 249, 245, 0.16);
    transition: all 0.5s ease-in-out;
    transform-style: preserve-3d;
    box-shadow: rgba(0, 0, 0, 0.6) 0px 20px 30px -10px;
    position: relative;
    overflow: hidden;
  }

  .glass {
    transform-style: preserve-3d;
    position: absolute;
    inset: 7px;
    border-radius: 40px;
    border-top-right-radius: 95%;
    background: linear-gradient(0deg, rgba(250, 249, 245, 0.04) 0%, rgba(250, 249, 245, 0.14) 100%);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
    transform: translate3d(0px, 0px, 25px);
    border-left: 1px solid rgba(250, 249, 245, 0.28);
    border-bottom: 1px solid rgba(250, 249, 245, 0.28);
    transition: all 0.5s ease-in-out;
    pointer-events: none;
  }

  .content {
    padding: 60px 18px 0px 18px;
    transform: translate3d(0, 0, 28px);
    display: flex;
    flex-direction: column;
  }

  .content .stage-badge {
    font-family: 'Iosevka Charon', monospace;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: #c4c0b5;
    text-transform: uppercase;
    margin-bottom: 2px;
  }

  .content .title {
    display: block;
    color: #FAF9F5;
    font-weight: 800;
    font-size: 16px;
    letter-spacing: -0.01em;
    line-height: 1.2;
    margin-top: 2px;
  }

  .content .text {
    display: block;
    color: #a39f95;
    font-size: 11.5px;
    margin-top: 6px;
    line-height: 1.4;
  }

  .bottom {
    padding: 8px 12px;
    transform-style: preserve-3d;
    position: absolute;
    bottom: 14px;
    left: 14px;
    right: 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    transform: translate3d(0, 0, 28px);
  }

  .bottom .metric-pill {
    font-family: 'Iosevka Charon', monospace;
    font-size: 11px;
    font-weight: 700;
    color: #FAF9F5;
    background: rgba(250, 249, 245, 0.08);
    border: 1px solid rgba(250, 249, 245, 0.18);
    padding: 4px 10px;
    border-radius: 20px;
    letter-spacing: 0.02em;
  }

  .bottom .view-more {
    display: flex;
    align-items: center;
    gap: 4px;
    color: #FAF9F5;
    font-size: 11px;
    font-weight: 600;
    opacity: 0.85;
    transition: all 0.2s ease-in-out;
  }

  .bottom .view-more .svg {
    stroke: #FAF9F5;
    stroke-width: 2.5px;
    width: 12px;
    height: 12px;
  }

  .logo {
    position: absolute;
    right: 0;
    top: 0;
    transform-style: preserve-3d;
  }

  .logo .circle {
    display: block;
    position: absolute;
    aspect-ratio: 1;
    border-radius: 50%;
    top: 0;
    right: 0;
    box-shadow: rgba(0, 0, 0, 0.35) -8px 8px 16px 0px;
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
    background: rgba(250, 249, 245, 0.07);
    border: 1px solid rgba(250, 249, 245, 0.12);
    transition: all 0.5s ease-in-out;
  }

  .logo .circle1 {
    width: 155px;
    transform: translate3d(0, 0, 18px);
    top: 8px;
    right: 8px;
  }

  .logo .circle2 {
    width: 125px;
    transform: translate3d(0, 0, 36px);
    top: 12px;
    right: 12px;
    transition-delay: 0.3s;
  }

  .logo .circle3 {
    width: 95px;
    transform: translate3d(0, 0, 54px);
    top: 18px;
    right: 18px;
    transition-delay: 0.6s;
  }

  .logo .circle4 {
    width: 68px;
    transform: translate3d(0, 0, 72px);
    top: 24px;
    right: 24px;
    transition-delay: 0.9s;
  }

  .logo .circle5 {
    width: 44px;
    transform: translate3d(0, 0, 90px);
    top: 28px;
    right: 28px;
    display: grid;
    place-content: center;
    background: linear-gradient(135deg, #FAF9F5 0%, #b8b4ab 100%);
    border: none;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
    transition-delay: 1.2s;
  }

  .logo .circle5 .circle-step {
    font-family: 'Iosevka Charon', monospace;
    font-size: 13px;
    font-weight: 800;
    color: #121110;
  }

  .parent:hover .card {
    transform: rotate3d(1, 1, 0, 24deg);
    box-shadow: rgba(0, 0, 0, 0.7) 24px 40px 30px -20px;
    border-color: rgba(250, 249, 245, 0.38);
  }

  .parent:hover .card .logo .circle2 {
    transform: translate3d(0, 0, 48px);
  }

  .parent:hover .card .logo .circle3 {
    transform: translate3d(0, 0, 68px);
  }

  .parent:hover .card .logo .circle4 {
    transform: translate3d(0, 0, 88px);
  }

  .parent:hover .card .logo .circle5 {
    transform: translate3d(0, 0, 108px);
  }
`;

interface OrbitalCardProps {
  step: FlowStep;
  index: number;
  total: number;
  scrollYProgress: MotionValue<number>;
  radiusX: number;
  radiusY: number;
  scaleFactor: number;
}

const OrbitalCard: React.FC<OrbitalCardProps> = ({
  step,
  index,
  total,
  scrollYProgress,
  radiusX,
  radiusY,
  scaleFactor,
}) => {
  // Target angle in radians: index 0 at top (-PI/2), moving clockwise
  // Index 4 is at PI/2 (direct bottom: Security Gate)
  const angle = (index * (2 * Math.PI)) / total - Math.PI / 2;
  const targetX = radiusX * Math.cos(angle);
  const targetY = radiusY * Math.sin(angle);

  // All cards emerge together simultaneously at once (synchronized radial expansion)
  const start = 0.03;
  const burst = 0.16;
  const settle = 0.22;

  // Frame-by-frame interpolation from behind astronaut (0, 0) to circular orbit (targetX, targetY)
  // Cards emerge all at once and then STAY visible throughout the scroll runway (never disappear)
  const x = useTransform(scrollYProgress, [0, start, settle, 1], [0, 0, targetX, targetX]);
  const y = useTransform(scrollYProgress, [0, start, settle, 1], [0, 0, targetY, targetY]);
  const scale = useTransform(
    scrollYProgress,
    [0, start, burst, settle, 1],
    [0.05, 0.05, 1.04 * scaleFactor, 1.0 * scaleFactor, 1.0 * scaleFactor]
  );
  const opacity = useTransform(
    scrollYProgress,
    [0, start, start + 0.04, 1],
    [0, 0, 1, 1]
  );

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
        marginTop: '-135px',
        zIndex: 15,
      }}
      className="will-change-transform select-none"
    >
      <StyledWrapper>
        <div className="parent">
          <div className="card">
            <div className="logo">
              <span className="circle circle1" />
              <span className="circle circle2" />
              <span className="circle circle3" />
              <span className="circle circle4" />
              <span className="circle circle5">
                <span className="circle-step">{String(step.stepNum).padStart(2, '0')}</span>
              </span>
            </div>
            <div className="glass" />
            <div className="content">
              <span className="stage-badge">{step.step}</span>
              <span className="title">{step.title}</span>
              <span className="text">{step.description}</span>
            </div>
            <div className="bottom">
              <span className="metric-pill">{step.metric}</span>
              <div className="view-more">
                <span>{step.subtitle}</span>
                <svg className="svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </StyledWrapper>
    </motion.div>
  );
};

export const RagFlowchartSection: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({
    radiusX: 380,
    radiusY: 240,
    cardScale: 0.74,
    isMobile: false,
  });

  // Measure and adapt elliptical orbit so cards have wide horizontal breathing room
  // and GUARANTEED vertical clearance so the bottom card (Security Gate) is NEVER cut off
  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const isMob = w < 768;

      if (isMob) {
        const scale = Math.max(0.42, Math.min(0.56, w / 640));
        const halfCardHeight = 135 * scale;
        // Guaranteed >= 28px clearance from top and bottom
        const maxSafeRadiusY = Math.floor(h / 2 - halfCardHeight - 28);
        const radY = Math.max(110, Math.min(170, maxSafeRadiusY));
        const radX = Math.max(120, Math.min(Math.floor(w * 0.38), 190));
        setDimensions({
          radiusX: radX,
          radiusY: radY,
          cardScale: Number(scale.toFixed(2)),
          isMobile: true,
        });
      } else {
        // Adapt scale to window proportions
        const scale = Math.min(0.76, Math.max(0.62, Math.min(w / 1450, h / 960)));
        const halfCardHeight = 135 * scale;
        // Guaranteed >= 48px clearance from top and bottom so Security Gate is NEVER cut off
        const maxSafeRadiusY = Math.floor(h / 2 - halfCardHeight - 48);
        const radY = Math.max(170, Math.min(270, maxSafeRadiusY));
        const radX = Math.min(440, Math.max(320, Math.floor(w * 0.28)));

        setDimensions({
          radiusX: radX,
          radiusY: radY,
          cardScale: Number(scale.toFixed(2)),
          isMobile: false,
        });
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Track scroll through extended 480vh runway for generous unhurried viewing
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });

  const astronautOpacity = useTransform(scrollYProgress, [0, 0.03, 1], [1, 1, 1]);
  const astronautScale = useTransform(scrollYProgress, [0, 0.03, 1], [1, 1, 1]);
  const ringOpacity = useTransform(scrollYProgress, [0, 0.04, 1], [0.3, 0.6, 0.6]);

  return (
    <div
      ref={containerRef}
      className="relative w-full text-white"
      style={{
        height: '480vh',
        background: 'radial-gradient(circle at 50% 50%, #111115 0%, #0b0b0e 45%, #08080a 100%)',
      }}
    >
      {/* Sticky Fullscreen Stage */}
      <div className="sticky top-0 h-screen w-full flex items-center justify-center overflow-hidden">
        {/* Central Orbital Arena */}
        <div className="relative flex items-center justify-center w-full h-full">
          {/* Faint Clean Orbital Guide Ellipse (Guaranteed Dead Center) */}
          <motion.div
            style={{
              opacity: ringOpacity,
              width: `${dimensions.radiusX * 2}px`,
              height: `${dimensions.radiusY * 2}px`,
            }}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full pointer-events-none border border-white/[0.08] border-dashed"
          />

          {/* 8 Emerging Orbital Cards (Start Behind Astronaut at Center) */}
          {FLOW_STEPS.map((step, index) => (
            <OrbitalCard
              key={step.stepNum}
              step={step}
              index={index}
              total={FLOW_STEPS.length}
              scrollYProgress={scrollYProgress}
              radiusX={dimensions.radiusX}
              radiusY={dimensions.radiusY}
              scaleFactor={dimensions.cardScale}
            />
          ))}

          {/* Central 3D Floating Astronaut (Guaranteed 100% Dead Center) */}
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-25 pointer-events-none select-none flex items-center justify-center"
          >
            <motion.div
              style={{
                opacity: astronautOpacity,
                scale: astronautScale,
              }}
              className="flex items-center justify-center"
            >
              <Loader size={Math.round(210 * dimensions.cardScale)} />
            </motion.div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RagFlowchartSection;
