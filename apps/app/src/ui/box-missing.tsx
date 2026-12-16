import { useQueryClient } from '@tanstack/react-query';
import { useSignIn } from '@/lib/session';
import { router } from 'expo-router';

import { isApiError } from '@/lib/api';

import { Banner, Button, Screen } from './components';

export function BoxMissing({ error }: { error: Error }) {
  const signIn = useSignIn();
  const client = useQueryClient();
  return (
    <Screen>
      <Banner tone="error">
        {isApiError(error, 404) ? 'This box does not exist (or was deleted).' : error.message}
      </Banner>
      {isApiError(error, 401) && (
        <Button
          label="Sign in"
          busy={signIn.isPending}
          onPress={() => {
            signIn.mutate(undefined, {
              onSuccess: (signedIn) => {
                if (signedIn) {
                  void client.invalidateQueries({ queryKey: ['box'] });
                }
              },
            });
          }}
        />
      )}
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
