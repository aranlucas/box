import type { LabelInput } from '@box/label';

const MAX = 32;
const cache = new Map<string, string | undefined>();

/**
 * The preview image for a label, drawn once per distinct label. Screens build a new label object on
 * every render (each keystroke), and a box with several bags shows several previews, so redrawing
 * every QR code and outline each time would make typing lag.
 */
export function previewUri(
  label: LabelInput,
  draw: (label: LabelInput) => string | undefined,
): string | undefined {
  const key = JSON.stringify(label);
  if (cache.has(key)) {
    return cache.get(key);
  }
  const uri = draw(label);
  cache.set(key, uri);
  if (cache.size > MAX) {
    cache.delete(cache.keys().next().value ?? key);
  }
  return uri;
}
