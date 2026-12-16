import {
  DEFAULT_SPICE_FONT,
  LETTER_CASES,
  SPICE_FONT_IDS,
  type LetterCase,
  type SpiceFontId,
} from '@box/label';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { preferenceKeys, preferences } from './preferences';

/** The look of this device's spice labels, kept so the next jar matches the last. */
export type SpiceStyle = { font: SpiceFontId; letterCase: LetterCase };

export const DEFAULT_SPICE_STYLE: SpiceStyle = { font: DEFAULT_SPICE_FONT, letterCase: 'title' };

const isFont = (value: unknown): value is SpiceFontId =>
  SPICE_FONT_IDS.some((font) => font === value);
const isCase = (value: unknown): value is LetterCase =>
  LETTER_CASES.some((letterCase) => letterCase === value);

/** A stored style, or the default when there is none or it names a font this build doesn't have. */
export function parseSpiceStyle(stored: string | null): SpiceStyle {
  try {
    const value: unknown = JSON.parse(stored ?? 'null');
    if (value && typeof value === 'object' && 'font' in value && 'letterCase' in value) {
      const { font, letterCase } = value;
      if (isFont(font) && isCase(letterCase)) {
        return { font, letterCase };
      }
    }
  } catch {
    // fall through to the default
  }
  return DEFAULT_SPICE_STYLE;
}

const spiceStyleQuery = queryOptions({
  queryKey: ['spice-style'],
  queryFn: async () => parseSpiceStyle(await preferences.getItem(preferenceKeys.spiceStyle)),
  staleTime: Infinity,
});

export function useSpiceStyle() {
  const qc = useQueryClient();
  const { data } = useQuery(spiceStyleQuery);
  const save = useMutation({
    mutationFn: (style: SpiceStyle) =>
      preferences.setItem(preferenceKeys.spiceStyle, JSON.stringify(style)),
    onMutate: (style) => {
      qc.setQueryData(spiceStyleQuery.queryKey, style);
    },
  });
  return { style: data, setStyle: save.mutate };
}
