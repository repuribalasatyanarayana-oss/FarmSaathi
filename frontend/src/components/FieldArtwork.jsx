export function BrandLeafMark() {
  return (
    <svg
      className="brand-mark-svg"
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="10" className="brand-mark-bg" />
      <path
        d="M11 27.5C11 17.5 18.2 11 28.5 11C28.5 21 21.5 27.5 11 27.5Z"
        className="brand-mark-leaf"
      />
      <path
        d="M12 27.5C17 22.5 21.8 17.8 27.2 12.4"
        className="brand-mark-vein"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M9.5 31.5H30.5"
        className="brand-mark-soil"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function HeroFieldIllustration({ caption, cropsLabel, cropNames }) {
  return (
    <figure className="hero-artwork" aria-label={caption}>
      <div className="hero-artwork-frame">
        <svg
          className="hero-field-svg"
          viewBox="0 0 440 280"
          fill="none"
          role="img"
          aria-label={caption}
        >
          {/* Warm sky & sun horizon */}
          <rect width="440" height="280" rx="12" className="field-sky" />
          <circle cx="348" cy="64" r="28" className="field-sun-halo" />
          <circle cx="348" cy="64" r="16" className="field-sun" />

          {/* Distant Deccan plateau hills */}
          <path
            d="M0 148C56 126 112 124 176 138C242 152 310 120 440 136V280H0V148Z"
            className="field-hill-far"
          />
          <path
            d="M0 168C84 150 154 166 238 156C312 147 368 156 440 164V280H0V168Z"
            className="field-hill-mid"
          />

          {/* Terraced crop rows in forest green, leaf green and terracotta soil lines */}
          <path
            d="M0 190C115 176 235 196 440 176V280H0V190Z"
            className="field-row-sage"
          />
          <path
            d="M0 214C140 198 280 216 440 198V280H0V214Z"
            className="field-row-leaf"
          />
          <path
            d="M0 238C155 224 295 238 440 222V280H0V238Z"
            className="field-row-forest"
          />
          <path
            d="M0 258C150 248 290 256 440 244"
            className="field-soil-furrow"
            strokeWidth="2.5"
            strokeLinecap="round"
          />

          {/* Botanical crop stalks in foreground */}
          <g className="field-botanical-group">
            <path
              d="M96 244C96 205 104 174 118 148"
              className="field-stalk"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M101 206C82 199 70 186 67 170C84 171 98 184 103 200Z"
              className="field-leaf-accent"
            />
            <path
              d="M106 184C126 177 140 165 144 150C127 151 112 164 106 180Z"
              className="field-leaf-light"
            />
            <path
              d="M114 156C119 141 128 131 140 125C136 141 127 152 114 156Z"
              className="field-leaf-light"
            />
          </g>

          {/* Subtle contour rain / weather arc */}
          <path
            d="M278 64C302 52 328 52 348 64"
            className="field-weather-arc"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <figcaption className="hero-artwork-caption">
        <span className="hero-caption-title">{caption}</span>
        {Array.isArray(cropNames) && cropNames.length > 0 && (
          <div className="hero-crop-ledger" aria-label={cropsLabel}>
            <span className="hero-crop-label">{cropsLabel}:</span>
            <div className="hero-crop-list">
              {cropNames.map((crop) => (
                <span key={crop} className="hero-crop-chip">
                  {crop}
                </span>
              ))}
            </div>
          </div>
        )}
      </figcaption>
    </figure>
  );
}
