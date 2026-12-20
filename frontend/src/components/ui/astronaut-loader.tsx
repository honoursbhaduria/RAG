import React from 'react';
import { LottieLight, LottieInteractions, lottieInView } from 'lottie-react';

// Play only while on screen: these SVG Lottie animations are heavy and otherwise keep
// repainting on the main thread (even when display:none or scrolled away), stealing frames from scrolling.
const PLAY_IN_VIEW = [lottieInView()];

interface AstronautProps {
  className?: string;
  size?: number;
}

export const AstronautLoader: React.FC<AstronautProps> = ({ className = '', size = 280 }) => {
  return (
    <div
      className={`relative flex items-center justify-center select-none animate-float-smooth ${className}`}
      style={{ width: `${size}px`, height: `${size}px` }}
    >
      <LottieInteractions interactions={PLAY_IN_VIEW}>
        <LottieLight
          src="/astronaut-3d.json"
          loop={true}
          autoplay={false}
          className="w-full h-full object-contain"
        />
      </LottieInteractions>
    </div>
  );
};

export default AstronautLoader;
