import { createOpenAI } from '@ai-sdk/openai';
import type { SpiceMatch } from '@box/api';
import { LETTER_CASES, SPICE_FONT_IDS, SPICE_FONTS } from '@box/label/spiceFonts';
import { generateText, Output } from 'ai';
import { z } from 'zod';

const matchSchema = z.object({
  font: z
    .enum(SPICE_FONT_IDS)
    .describe('The bundled typeface closest to the lettering of the spice name on the label.'),
  letterCase: z
    .enum(LETTER_CASES)
    .describe(
      'How the spice name is cased: "upper" (CUMIN), "title" (Smoked Paprika) or "lower" (cinnamon).',
    ),
  name: z
    .string()
    .describe('The spice name exactly as printed on the label, or "" if no label is readable.'),
}) satisfies z.ZodType<SpiceMatch>;

const SYSTEM = `You match the lettering on spice-jar labels to one of a few typefaces, so new labels
for the same spice rack can be printed in the closest style on a small black-and-white label printer.
Look only at the lettering of the spice's name (the biggest text on the label), not at logos or small print.
The typefaces:
${SPICE_FONT_IDS.map((id) => `- ${id}: ${SPICE_FONTS[id].looksLike}`).join('\n')}
Pick the closest one even when none is exact. Weight and color do not matter, only the letter shapes.`;

/** Which bundled typeface and letter case best match the spice label in the photo. */
export async function matchSpiceFont(opts: {
  apiKey: string;
  model: string;
  image: Uint8Array;
  mediaType: string;
}): Promise<SpiceMatch> {
  const openai = createOpenAI({ apiKey: opts.apiKey });
  const { output } = await generateText({
    model: openai(opts.model),
    output: Output.object({ schema: matchSchema }),
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Which typeface is the spice name on this label set in?' },
          { type: 'image', image: opts.image, mediaType: opts.mediaType },
        ],
      },
    ],
    abortSignal: AbortSignal.timeout(30_000),
  });
  return { ...output, name: output.name.trim().slice(0, 60) };
}
