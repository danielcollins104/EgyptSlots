import React, { memo } from 'react';

/**
 * 3D Ultra-High-Definition Vegas Casino Top Arch Logo
 * Uses native alpha-transparent WebP directly (no runtime chroma-keying needed).
 */
const DcLogoPlaque = memo(function DcLogoPlaque({ className = '', textOverride = null }) {
  return (
    <div className={`dc-cabinet-logo-container ${className}`}>
      <img
        src="/assets/neon/dc_enterprises_wide_logo.webp"
        alt={textOverride || "PHARAOH'S CHAKRA DYNASTY"}
        className="dc-cabinet-logo-emblem dc-cabinet-logo-wide-emblem"
        draggable={false}
        decoding="async"
      />
    </div>
  );
});

export default DcLogoPlaque;
