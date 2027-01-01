import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a printer that switches itself off stops being offered as connected', async () => {
  const device = Object.assign(new EventTarget(), {
    name: 'D30',
    gatt: {
      connected: false,
      async connect() {
        this.connected = true;
        return { getPrimaryService: async () => ({ getCharacteristic: async () => ({}) }) };
      },
    },
  });
  vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => device } });
  const { connectPrinter, getPrinterState } = await import('../src/lib/printer.web');
  await connectPrinter();
  expect(getPrinterState().status).toBe('connected');

  device.gatt.connected = false;
  device.dispatchEvent(new Event('gattserverdisconnected'));
  expect(getPrinterState().status).toBe('disconnected');

  // Connecting again must still notice the next time it goes.
  await connectPrinter();
  expect(getPrinterState().status).toBe('connected');
  device.gatt.connected = false;
  device.dispatchEvent(new Event('gattserverdisconnected'));
  expect(getPrinterState().status).toBe('disconnected');
});
