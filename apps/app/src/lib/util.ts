export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/** Base64 of raw bytes (not of text). */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** "1 item", "3 items". */
export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** Run each operation after the previous one succeeds (jobs and BLE writes share one printer). */
export async function inOrder<T>(items: readonly T[], run: (item: T) => Promise<void>) {
  let previous = Promise.resolve();
  for (const item of items) {
    previous = previous.then(() => run(item));
  }
  await previous;
}
