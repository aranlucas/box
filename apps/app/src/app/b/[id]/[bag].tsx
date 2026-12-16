import { useQuery } from '@tanstack/react-query';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';

import { queries } from '@/lib/queries';
import { BagContents } from '@/ui/bag-contents';
import { BoxMissing } from '@/ui/box-missing';
import { Banner, Button, LoadingScreen, Screen } from '@/ui/components';
import { styles } from '@/ui/styles';

/** What scanning a bag's label opens: that bag's contents, and the way to the box it's packed in. */
export default function BagScreen() {
  const params = useLocalSearchParams<{ id: string; bag: string }>();
  const id = params.id.toUpperCase();
  const code = params.bag.toUpperCase();
  const { data: box, error } = useQuery(queries.box(id));

  if (!box) {
    return error ? <BoxMissing error={error} /> : <LoadingScreen />;
  }
  const bag = box.bags.find((other) => other.code === code);
  const openBox = (
    <Button
      label={`Open box #${box.number}${box.can_edit ? ' to edit' : ''}`}
      variant="secondary"
      onPress={() => {
        router.replace({ pathname: '/b/[id]', params: { id: box.id } });
      }}
    />
  );
  return (
    <Screen>
      <Stack.Screen options={{ title: `Bag #${box.number}${code}` }} />
      <View style={styles.heading}>
        <Text style={styles.kicker}>
          In box #{box.number} · {box.title}
        </Text>
      </View>
      {bag ? (
        <BagContents box={box} bag={bag} />
      ) : (
        <Banner tone="error">
          Box #{box.number} has no bag {code} any more. It may have been removed.
        </Banner>
      )}
      {openBox}
    </Screen>
  );
}
