import { useDbClient } from '@tanstack/react-db';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';

import { preferenceKeys, preferences } from './preferences';
import type { House, User } from './api';
import { signIn as platformSignIn, signOut as platformSignOut } from './auth';
import { queries } from './queries';

export type Session =
  | { status: 'loading' }
  /** `error` is set when the server could not be asked who is signed in. */
  | { status: 'signed-out'; error?: string }
  /** `house` is the one this device is looking at; a user who has not joined a house yet has none. */
  | {
      status: 'signed-in';
      user: User;
      houses: House[];
      house?: House;
    };

/** Who's signed in, their houses, and the house this device is currently looking at. */
export function useSession(): Session {
  const me = useQuery(queries.me());
  const saved = useQuery(queries.savedHouse());
  if (me.isPending || saved.isPending) {
    return { status: 'loading' };
  }
  if (!me.data?.user) {
    return { status: 'signed-out', error: me.error?.message };
  }
  const { user, houses } = me.data;
  return {
    status: 'signed-in',
    user,
    houses,
    house: houses.find((h) => h.id === saved.data) ?? houses[0],
  };
}

export function useSetHouse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await preferences.setItem(preferenceKeys.houseId, id).catch(() => {});
      return id;
    },
    onSuccess: (id) => qc.setQueryData(queries.savedHouse().queryKey, id),
  });
}

export function useSignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (returnTo?: string) => platformSignIn(returnTo),
    onSuccess: (signedIn) =>
      signedIn ? qc.invalidateQueries({ queryKey: queries.me().queryKey }) : undefined,
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  const db = useDbClient();
  return useMutation({
    mutationFn: async () => {
      await platformSignOut();
      await preferences.removeItem(preferenceKeys.houseId).catch(() => {});
    },
    onSuccess: async () => {
      qc.clear();
      qc.setQueryData(queries.me().queryKey, {
        user: null,
        houses: [],
      });
      await db.cleanup().catch(() => {});
      await qc.invalidateQueries({ queryKey: queries.me().queryKey });
    },
  });
}

/** After joining/claiming/creating a house: refresh houses and switch to it. */
export function useEnterHouse(mutationFn: (input: string) => Promise<House>) {
  const qc = useQueryClient();
  const setHouse = useSetHouse();
  return useMutation({
    mutationFn,
    onSuccess: async (house) => {
      await qc.invalidateQueries({ queryKey: queries.me().queryKey });
      await setHouse.mutateAsync(house.id);
      router.replace('/');
    },
  });
}
