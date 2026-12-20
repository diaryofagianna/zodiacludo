import React, { useState } from 'react';
import gameIconAvif from '../assets/images/game_icon_192.avif';
import gameIconWebp from '../assets/images/game_icon_192.webp';
import gameIconJpg from '../assets/images/game_icon_cocangua_1796980152671.jpg';

interface GameIconPictureProps {
  alt: string;
  className: string;
  onAllFailed?: () => void;
  fallback?: React.ReactNode;
}

export const GameIconPicture: React.FC<GameIconPictureProps> = ({
  alt,
  className,
  onAllFailed,
  fallback = null,
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <>{fallback}</>;
  }

  return (
    <picture>
      <source srcSet={gameIconAvif} type="image/avif" />
      <source srcSet={gameIconWebp} type="image/webp" />
      <img
        src={gameIconJpg}
        alt={alt}
        width={56}
        height={56}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          setFailed(true);
          onAllFailed?.();
        }}
        className={className}
      />
    </picture>
  );
};
