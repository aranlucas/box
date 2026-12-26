// A port can be taken between the free-port probe and cf dev binding it.
// The Worker must point at this fixture's issuer with this run's random client ID.
export async function checkWorker(
  origin: string,
  authorize: string,
  clientId: string,
  alive: () => boolean,
) {
  const response = await fetch(`${origin}/auth/login`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(3000),
  }).catch(() => null);
  if (!alive()) {
    throw new Error('cf dev stopped during startup');
  }
  if (!response || response.status >= 500) {
    return false;
  }
  const location = response.headers.get('location');
  const target = location && new URL(location);
  if (
    response.status !== 302 ||
    !target ||
    target.origin + target.pathname !== authorize ||
    target.searchParams.get('client_id') !== clientId
  ) {
    throw new Error('Unexpected response from the local Worker port');
  }
  return true;
}
