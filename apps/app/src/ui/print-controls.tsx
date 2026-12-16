import { labelName, type LabelInput } from '@box/label';
import { useQuery } from '@tanstack/react-query';
import { startTransition, useActionState } from 'react';
import { StyleSheet, View } from 'react-native';

import { printAnywhere } from '@/lib/household';
import { queries } from '@/lib/queries';
import { errorMessage } from '@/lib/util';

import { Banner, Button } from './components';
import { LabelPreview } from './label-preview';
import { usePrinting } from './printer-bar';
import { space } from './theme';

/** The label preview and its print button. `toPrint` saves pending edits first, then gives the label to print. */
export function PrintControls({
  houseId,
  preview,
  toPrint,
  hasEdits,
  saveError,
}: {
  houseId: string;
  preview: LabelInput;
  toPrint: () => Promise<LabelInput>;
  /** Printing saves unsaved edits first; the button says so. */
  hasEdits: boolean;
  /** Already shown by the screen's save bar, so not repeated here. */
  saveError: Error | null;
}) {
  const { printer, via, availability } = usePrinting(houseId);
  useQuery(queries.printerReconnect());

  const [result, print, pending] = useActionState<string | Error | undefined>(async () => {
    try {
      const label = await toPrint();
      const printedBy = await printAnywhere(label, houseId);
      return printedBy
        ? `Label for ${labelName(label)} printed via ${printedBy}.`
        : `Label for ${labelName(label)} sent to the printer.`;
    } catch (error) {
      return error instanceof Error ? error : new Error(errorMessage(error));
    }
  }, undefined);
  return (
    <>
      <LabelPreview label={preview} />
      <View style={s.printing}>
        <Button
          label={`${hasEdits ? 'Save & print label' : 'Print label'}${via ? ` via ${via.device_name}` : ''}`}
          big
          busy={pending || printer.status === 'printing'}
          disabled={availability === 'unavailable'}
          onPress={() => {
            startTransition(print);
          }}
        />
        {!pending && typeof result === 'string' ? <Banner tone="success">{result}</Banner> : null}
        {!pending && result instanceof Error && result !== saveError ? (
          <Banner tone="error">{result.message}</Banner>
        ) : null}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  printing: { alignSelf: 'stretch', gap: space(2) },
});
