import { QueryObserver } from '@tanstack/query-core';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { afterEach, expect, test, vi } from 'vitest';

import { api } from '../src/lib/api';
import { queryClient } from '../src/lib/query';

vi.mock('../src/lib/preferences', () => ({ preferenceKeys: {}, preferences: {} }));
vi.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: vi.fn().mockResolvedValue(undefined),
  deactivateKeepAwake: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../src/lib/api', () => ({
  api: {
    listPrinters: vi.fn().mockResolvedValue([]),
    createPrintJob: vi.fn(),
    getPrintJob: vi.fn(),
    printerOffline: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock('../src/lib/device', () => ({
  getDeviceId: vi.fn().mockResolvedValue('device'),
}));
vi.mock('../src/lib/printer', () => ({
  getPrinterState: () => ({ status: 'unsupported' }),
}));
vi.mock('../src/lib/query', async () => {
  const { QueryClient } = await import('@tanstack/query-core');
  return { queryClient: new QueryClient() };
});

test('keeps the device awake after the first successful heartbeat and unregisters when sharing ends', async () => {
  await import('../src/lib/household');
  const heartbeat = new QueryObserver(queryClient, {
    queryKey: ['printer-heartbeat', 'H1'],
    queryFn: async () => 0,
    gcTime: 0,
  });
  const unsubscribe = heartbeat.subscribe(() => {});
  try {
    await vi.waitFor(() => expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1));
    await heartbeat.refetch();
    expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
    expect(api.printerOffline).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
    queryClient.clear();
  }
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(api.printerOffline).toHaveBeenCalledWith('H1', 'device'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  queryClient.clear();
});

const label = { kind: 'box' as const, number: 2, title: 'Books', url: 'https://example.invalid/2' };
const job = { id: 'second', via: 'Host', error: null, claimed: true };

test('resumes checking the same label after losing a print status response', async () => {
  const { printAnywhere } = await import('../src/lib/household');
  vi.useFakeTimers();
  vi.mocked(api.createPrintJob).mockResolvedValueOnce({ ...job, claimed: false, status: 'queued' });
  vi.mocked(api.getPrintJob)
    .mockResolvedValueOnce({ ...job, status: 'printing' })
    .mockRejectedValueOnce(new TypeError('Network request failed'))
    .mockResolvedValueOnce({ ...job, status: 'done' });
  const result = printAnywhere(label, 'H1');
  await vi.advanceTimersByTimeAsync(3000);
  await expect(result).resolves.toBe('Host');
  expect(api.createPrintJob).toHaveBeenCalledTimes(1);
  expect(vi.mocked(api.getPrintJob).mock.calls).toEqual([
    ['H1', job.id],
    ['H1', job.id],
    ['H1', job.id],
  ]);
});

test('identifies the unconfirmed label after a printer disconnect without replaying either box', async () => {
  const { printAnywhere } = await import('../src/lib/household');
  vi.useFakeTimers();
  const first = { ...job, id: 'first' };
  vi.mocked(api.createPrintJob)
    .mockResolvedValueOnce({ ...first, claimed: false, status: 'queued' })
    .mockResolvedValueOnce({ ...job, claimed: false, status: 'queued' });
  vi.mocked(api.getPrintJob)
    .mockResolvedValueOnce({ ...first, status: 'done' })
    .mockResolvedValueOnce({ ...job, status: 'printing' })
    .mockResolvedValueOnce({ ...job, via: null, status: 'failed', error: 'Printer disconnected' });
  const confirmed = printAnywhere(
    { kind: 'box', number: 1, title: 'Toys', url: 'https://example.invalid/1' },
    'H1',
  );
  await vi.advanceTimersByTimeAsync(1000);
  await expect(confirmed).resolves.toBe('Host');
  const failed = printAnywhere(label, 'H1').catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await failed).toEqual(
    new Error(
      'Printer disconnected. The label for box #2 may have printed. Check the printer before trying again.',
    ),
  );
  expect(api.createPrintJob).toHaveBeenCalledTimes(2);
});

test('keeps the original failure for an expired job that no printer claimed', async () => {
  const { printAnywhere } = await import('../src/lib/household');
  vi.useFakeTimers();
  vi.mocked(api.createPrintJob).mockResolvedValueOnce({ ...job, claimed: false, status: 'queued' });
  vi.mocked(api.getPrintJob).mockResolvedValueOnce({
    ...job,
    claimed: false,
    via: null,
    status: 'failed',
    error: 'No printer picked up the label.',
  });
  const result = printAnywhere(label, 'H1').catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await result).toEqual(new Error('No printer picked up the label.'));
  expect(api.getPrintJob).toHaveBeenCalledTimes(1);
});

test('stops polling at the deadline and warns before another print', async () => {
  const { printAnywhere } = await import('../src/lib/household');
  vi.useFakeTimers();
  vi.mocked(api.createPrintJob).mockResolvedValueOnce({ ...job, claimed: false, status: 'queued' });
  vi.mocked(api.getPrintJob).mockRejectedValue(new TypeError('Network request failed'));
  const result = printAnywhere(label, 'H1').catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(45_000);
  expect(await result).toEqual(
    new Error(
      'The printer did not respond in time. The label for box #2 may have printed. Check the printer before trying again.',
    ),
  );
  expect(api.createPrintJob).toHaveBeenCalledTimes(1);
});
