import { router } from 'expo-router';

import { isApiError } from '@/lib/api';

import { Banner, Button, Screen } from './components';

export function BoxMissing({ error }: { error: Error }) {
  return (
    <Screen>
      <Banner tone="error">
        {isApiError(error, 404) ? 'This box does not exist (or was deleted).' : error.message}
      </Banner>
      <Button
        label="Go to your boxes"
        variant="secondary"
        onPress={() => {
          router.replace('/');
        }}
      />
    </Screen>
  );
}
