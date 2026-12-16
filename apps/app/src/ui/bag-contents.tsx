import { Text, View } from 'react-native';

import type { Bag, Box } from '@/lib/api';
import { count } from '@/lib/util';

import { Card } from './components';
import { styles } from './styles';

/** A bag's code, name and items, read-only. */
export function BagContents({ box, bag }: { box: Pick<Box, 'number'>; bag: Bag }) {
  return (
    <Card>
      <View style={styles.spread}>
        <Text style={styles.kicker}>Bag #{`${box.number}${bag.code}`}</Text>
        <Text style={styles.muted}>{count(bag.items.length, 'item')}</Text>
      </View>
      {bag.name ? (
        <Text style={styles.h2} accessibilityRole="header">
          {bag.name}
        </Text>
      ) : null}
      {bag.items.map((item) => (
        <Text key={item.id} style={styles.body}>
          • {item.name}
          {item.quantity ? `  ×${item.quantity}` : ''}
        </Text>
      ))}
    </Card>
  );
}
