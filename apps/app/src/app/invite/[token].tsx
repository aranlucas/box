import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';

import { api, displayName, isApiError, type InviteInfo, type InviteStatus } from '@/lib/api';
import { queries } from '@/lib/queries';
import { useEnterHouse, useSession, useSignIn, type Session } from '@/lib/session';
import { Banner, Button, Card, LoadingScreen, Screen } from '@/ui/components';
import { styles } from '@/ui/styles';

const UNUSABLE: Record<Exclude<InviteStatus, 'valid'>, string> = {
  used: 'This invite link has already been used. Ask for a new one.',
  expired: 'This invite link has expired. Ask for a new one.',
  revoked: 'This invite link was cancelled. Ask for a new one.',
};

export default function InviteScreen() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const session = useSession();
  const signIn = useSignIn();
  const invite = useQuery({ ...queries.invite(token), enabled: session.status === 'signed-in' });

  if (session.status === 'loading') {
    return <LoadingScreen />;
  }
  if (session.status === 'signed-out') {
    return (
      <Screen>
        <Text style={styles.h1} accessibilityRole="header">
          House invitation
        </Text>
        {signIn.error ? <Banner tone="error">{signIn.error.message}</Banner> : null}
        <Button
          label="Sign in to view invitation"
          big
          busy={signIn.isPending}
          onPress={() => {
            signIn.mutate(`/invite/${encodeURIComponent(token)}`);
          }}
        />
      </Screen>
    );
  }

  if (invite.data) {
    return <Invite token={token} info={invite.data} session={session} />;
  }
  if (invite.error) {
    return (
      <Screen>
        <Banner tone="error">
          {isApiError(invite.error, 404) ? 'This invite link is not valid.' : invite.error.message}
        </Banner>
      </Screen>
    );
  }
  return <LoadingScreen />;
}

function Invite({
  token,
  info,
  session,
}: {
  token: string;
  info: InviteInfo;
  session: Extract<Session, { status: 'signed-in' }>;
}) {
  const qc = useQueryClient();
  const accept = useEnterHouse(async (inviteToken) => {
    const house = await api.acceptInvite(inviteToken);
    void qc.invalidateQueries({ queryKey: queries.invite(inviteToken).queryKey });
    void qc.invalidateQueries({ queryKey: queries.members(house.id).queryKey });
    return house;
  });
  const problem = accept.error;

  return (
    <Screen>
      <Text style={styles.h1} accessibilityRole="header">
        Join “{info.house_name}”
      </Text>
      <Card>
        <Text style={styles.body}>
          {info.inviter_name ?? 'Someone'} invited you to join their house on Box. Members can add,
          search and print boxes for this house.
        </Text>
        {info.status === 'valid' ? null : <Banner tone="error">{UNUSABLE[info.status]}</Banner>}
        {problem ? <Banner tone="error">{problem.message}</Banner> : null}
        {/* Existing members can join even after using the invitation. */}
        <Button
          label="Join"
          big
          busy={accept.isPending}
          onPress={() => {
            accept.mutate(token);
          }}
        />
      </Card>
      <Text style={styles.muted}>Signed in as {displayName(session.user) ?? 'your account'}</Text>
    </Screen>
  );
}
