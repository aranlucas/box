import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';

import { queries } from '@/lib/queries';
import { BoxEditor, type Fresh } from '@/ui/box-editor';
import { BoxMissing } from '@/ui/box-missing';
import { LoadingScreen } from '@/ui/components';

export default function BoxScreen() {
  // `fresh` is set by the New box screen, for the hint shown on a box that was just made.
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: Fresh }>();
  const { data: box, error } = useQuery(queries.box(id.toUpperCase()));

  if (!box) {
    return error ? <BoxMissing error={error} /> : <LoadingScreen />;
  }
  return (
    <>
      <Stack.Screen options={{ title: `Box #${box.number}` }} />
      <BoxEditor box={box} fresh={fresh} />
    </>
  );
}
