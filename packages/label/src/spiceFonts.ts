// The typefaces a spice label can print in. Metadata only (no glyph data), so the Worker can name
// them to the AI without bundling the outlines. Outlines: ./fonts/*.ts, made by scripts/build-spice-fonts.mjs.

export const SPICE_FONT_IDS = [
  'sans',
  'serif',
  'script',
  'condensed',
  'typewriter',
  'handwritten',
] as const;
export type SpiceFontId = (typeof SPICE_FONT_IDS)[number];

/** How the spice's name is cased on the jar: "CUMIN", "Smoked Paprika", "cinnamon". */
export const LETTER_CASES = ['upper', 'title', 'lower'] as const;
export type LetterCase = (typeof LETTER_CASES)[number];

export const SPICE_FONTS: Record<SpiceFontId, { name: string; looksLike: string }> = {
  sans: {
    name: 'Clean sans',
    looksLike:
      'geometric sans-serif (Montserrat, Futura, Gotham): round letters, even strokes, modern',
  },
  serif: {
    name: 'Classic serif',
    looksLike:
      'high-contrast serif (Playfair Display, Didot, Bodoni): thick and thin strokes, elegant apothecary or pantry look',
  },
  script: {
    name: 'Script',
    looksLike: 'flowing, joined-up calligraphy or cursive script (Dancing Script)',
  },
  condensed: {
    name: 'Tall condensed',
    looksLike: 'tall, narrow condensed sans-serif (Oswald, Bebas Neue, Impact), often all caps',
  },
  typewriter: {
    name: 'Typewriter',
    looksLike: 'monospaced slab-serif typewriter (Courier): every letter equally wide, retro',
  },
  handwritten: {
    name: 'Handwritten',
    looksLike: 'casual hand lettering or marker (Caveat): informal, slightly uneven',
  },
};

export const DEFAULT_SPICE_FONT: SpiceFontId = 'sans';
