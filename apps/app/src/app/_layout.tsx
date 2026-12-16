import { DbProvider } from '@tanstack/react-db';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Stack, type NativeStackHeaderProps, type NativeStackNavigationOptions } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { useSharePrinter } from '@/lib/household';
import { queries } from '@/lib/queries';
import { dbClient, queryClient } from '@/lib/query';
import { useSession } from '@/lib/session';
import { colors } from '@/ui/theme';
import { TopBar } from '@/ui/top-bar';

const screenOptions: NativeStackNavigationOptions = {
  headerStyle: { backgroundColor: colors.bg },
  headerShadowVisible: false,
  headerTintColor: colors.kraftDark,
  headerTitleStyle: { color: colors.ink, fontWeight: '700' },
  headerTitleAlign: 'center',
  contentStyle: { backgroundColor: colors.bg },
  // The native header can't be confined to the page column on wide web screens; TopBar can.
  ...(Platform.OS === 'web' && {
    header: (props: NativeStackHeaderProps) => <TopBar {...props} />,
  }),
};

export default function RootLayout() {
  return (
    <KeyboardProvider>
      <QueryClientProvider client={queryClient}>
        <DbProvider client={dbClient}>
          <HouseholdSync />
          <StatusBar style="dark" />
          <Stack screenOptions={screenOptions}>
            <Stack.Screen name="index" options={{ title: 'Box', headerShown: false }} />
            <Stack.Screen name="new" options={{ title: 'New box' }} />
            <Stack.Screen name="b/[id]/index" options={{ title: 'Box' }} />
            <Stack.Screen name="b/[id]/[bag]" options={{ title: 'Bag' }} />
            <Stack.Screen name="spices" options={{ title: 'Spice labels' }} />
            <Stack.Screen name="settings" options={{ title: 'Settings' }} />
            <Stack.Screen name="invite/[token]" options={{ title: 'Invite' }} />
            <Stack.Screen name="auth" options={{ headerShown: false }} />
          </Stack>
        </DbProvider>
      </QueryClientProvider>
    </KeyboardProvider>
  );
}

/**
 * Share this device's printer with the house it is looking at, and reconnect the last-used printer
 * once at app start (whatever screen opens first) so a shared printer keeps serving the house.
 */
function HouseholdSync() {
  const session = useSession();
  const houseId = session.status === 'signed-in' ? session.house?.id : undefined;
  // Only once this device is in a house: a signed-out device has nobody to share the printer with.
  useQuery({ ...queries.printerReconnect(), enabled: houseId !== undefined });
  useSharePrinter(houseId);
  return null;
}
