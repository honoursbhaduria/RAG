import React from 'react';
import { LottieLight, LottieInteractions, lottieInView } from 'lottie-react';

// Play only while on screen: these SVG Lottie animations are heavy and otherwise keep
// repainting on the main thread (even when display:none or scrolled away), stealing frames from scrolling.
const PLAY_IN_VIEW = [lottieInView()];

interface RedNetworkGlobeProps {
  className?: string;
  size?: number | string;
  glow?: boolean;
}

export const RedNetworkGlobe: React.FC<RedNetworkGlobeProps> = ({
  className = '',
  size = 420,
  glow = false,
}) => {
  const sizeStyle =
    typeof size === 'number'
      ? { width: `${size}px`, height: `${size}px` }
      : { width: size, height: size };

  return (
    <div
      className={`relative flex items-center justify-center select-none ${className}`}
      style={sizeStyle}
    >
      {glow && (
        <div className="absolute inset-0 rounded-full bg-radial from-red-600/25 via-red-600/10 to-transparent blur-3xl pointer-events-none -z-10" />
      )}
      <LottieInteractions interactions={PLAY_IN_VIEW}>
        <LottieLight
          src="/red-network-globe.json"
          loop={true}
          autoplay={false}
          className="w-full h-full object-contain"
        />
      </LottieInteractions>
    </div>
  );
};

export default RedNetworkGlobe;
