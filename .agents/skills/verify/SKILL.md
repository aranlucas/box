---
name: verify
description: Verify Box by running the Worker and the web export on this machine, then packing, printing, inviting and searching as two people in a headless browser. Use before shipping a change to apps/app, apps/worker or packages/; skip for docs-only or test-only changes, and for Android-only native code.
---

# Verify box

`pnpm check:ci` covers the suites and one journey. This drives the app by hand on the same offline server (`apps/worker/test/local-server.mjs`): a throwaway D1 and R2, a fake sign-in service, and an AI that always refuses. No secrets, no accounts. Run everything from the repository root in one shell. Never run `migrate`, `deploy:ci` or `cf deploy`: they act on production.

## Launch

The server picks free ports and prints its address. `$OUT/who` names the person the fake service signs in.

```sh
OUT=$(mktemp -d); export OUT; echo alice > "$OUT/who"
cat > "$OUT/serve.mjs" <<'JS'
import { readFileSync } from 'node:fs';
const server = await import(`${process.cwd()}/apps/worker/test/local-server.mjs`);
const who = () => readFileSync(`${process.env.OUT}/who`, 'utf8').trim();
const set = server.issued.set.bind(server.issued);
server.issued.set = (code, grant) => set(code, { ...grant, sub: who(), name: who() });
process.on('SIGTERM', () => server.stop().then(() => process.exit()));
await server.waitUp();
server.sql("INSERT INTO users (id, auth_sub, created_at) VALUES ('U1', 'alice', 1)");
server.sql("INSERT INTO members (house_id, user_id, role, created_at) VALUES ('HOME0000', 'U1', 'owner', 1)");
console.log(server.B);
JS
pnpm install --frozen-lockfile 2>&1 | tail -1
pnpm build:web 2>&1 | tail -1
BX_VERBOSE=1 PATH="$PWD/apps/worker/node_modules/.bin:$PATH" node "$OUT/serve.mjs" > "$OUT/server.log" 2>&1 & SERVER=$!
until B=$(grep -xE 'http://127.0.0.1:[0-9]+' "$OUT/server.log"); do kill -0 $SERVER || break; sleep 1; done; echo "$B"
pw() { (cd "$OUT" && npx -y @playwright/cli@latest -s=box "$@"); }
quiet() { pw "$@" | grep -A3 '^### Error'; }
text() { pw --raw eval "location.pathname + ' ' + document.body.innerText"; }
api() { pw --raw eval "fetch('/api/$1', { method: '${2:-GET}', headers: { 'content-type': 'application/json', 'x-house-id': 'HOME0000' }, body: JSON.stringify(${3:-undefined}) }).then(async (r) => r.status + ' ' + (await r.text()).slice(0, 200))"; }
as() { echo $1 > "$OUT/who"; quiet cookie-clear; quiet goto "$B/auth/login?return=$2"; sleep 3; }
```

Ready when the address prints. If it stays blank, read `$OUT/server.log`.

## Drive

The fake printer below is the only stand-in in the page: it answers as a D30 over Web Bluetooth and keeps the bytes it receives.

```sh
cat > "$OUT/printer.js" <<'JS'
async (page) => page.addInitScript(() => {
  window.sent = []; window.cover = 0x98;
  let notify = () => {};
  const reply = (...bytes) => notify({ target: { value: new DataView(Uint8Array.from(bytes).buffer) } });
  const port = { addEventListener: (_, listener) => { notify = listener; }, removeEventListener() {}, startNotifications: async () => {}, stopNotifications: async () => {}, writeValue: async (bytes) => { if (bytes.length === 3 && bytes[0] === 0x1f) reply(0x1a, bytes[2] === 0x12 ? 5 : 6, bytes[2] === 0x12 ? window.cover : 0x89); else window.sent.push(...bytes); } };
  const gatt = { connected: false, connect: async () => { gatt.connected = true; return gatt; }, disconnect: () => { gatt.connected = false; }, getPrimaryService: async () => ({ getCharacteristic: async () => port }) };
  Object.defineProperty(navigator, 'bluetooth', { value: { requestDevice: async () => ({ name: 'D30', gatt }), getDevices: async () => [] } });
})
JS
```

1. Pack a box from a photo. Expect `the AI couldn’t read it`, then the typed title, item and room after a reload.

   ```sh
   pw open | grep opened; quiet run-code --filename=printer.js; as alice /
   cp apps/app/assets/images/icon.png "$OUT/photo.png"; quiet click "getByRole('button', { name: 'New box' })"; quiet click "getByRole('button', { name: 'Choose from photos' })"; quiet upload photo.png; sleep 5; text | grep -o 'the AI couldn’t read it'
   quiet fill "getByLabel('Box title')" 'Baking supplies'; quiet fill "getByLabel('New item')" '<b>Rolling pin</b>'; quiet click "getByRole('button', { name: 'Add', exact: true })"; quiet fill "getByLabel('Room')" Kitchen
   quiet click "getByRole('button', { name: 'Save changes' })"; sleep 2; quiet reload; sleep 3; pw --raw eval "[...document.querySelectorAll('input, textarea')].map((e) => e.value)"
   BOX=$(pw --raw eval "location.pathname.split('/')[2]" | tr -d '"'); PHOTO=$(pw --raw eval "fetch('/api/boxes/$BOX').then((r) => r.json()).then((r) => r.box.photos[0].id)" | tr -d '"'); echo "$BOX $PHOTO"
   ```

2. Print from this browser, then let it print for a second device. Expect 3853 bytes (320 rows of 12, a header and a footer), and the raster read back as a QR code for this box. That address, uppercase, must redirect to the box. The relayed job must end `done`; with the printer's cover open it must end `failed` with `Close the printer cover` and add no bytes.

   ```sh
   quiet click "getByRole('button', { name: 'Print label' })"; sleep 5; pw --raw eval "sent.length"
   pw --raw eval "(async () => { const canvas = new OffscreenCanvas(136, 360), ink = canvas.getContext('2d'); ink.fillStyle = '#fff'; ink.fillRect(0, 0, 136, 360); ink.fillStyle = '#000'; sent.slice(10, -3).forEach((byte, i) => { for (let bit = 0; bit < 8; bit++) if ((byte >> (7 - bit)) & 1) ink.fillRect(20 + (i % 12) * 8 + bit, 20 + Math.floor(i / 12), 1, 1); }); return (await new BarcodeDetector({ formats: ['qr_code'] }).detect(canvas)).map((code) => code.rawValue); })()"
   curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$B/B/$BOX"; quiet screenshot --filename=box.png
   relay() { pw --raw eval "window.cover = $1" > /dev/null; pw --raw eval "(async () => { const call = (path, init) => fetch('/api/' + path, { ...init, headers: { 'content-type': 'application/json', 'x-house-id': 'HOME0000' } }).then((r) => r.json()); const { job, error } = await call('print-jobs', { method: 'POST', body: JSON.stringify({ deviceId: 'phone', label: { kind: 'box', number: 1, title: 'Relayed', url: location.href } }) }); if (!job) return error; await new Promise((done) => setTimeout(done, 12000)); const end = (await call('print-jobs/' + job.id)).job; return end.status + ' ' + end.error + ' ' + sent.length; })()"; }
   relay 0x98; relay 0x99
   ```

3. Search, then send bad input. Expect box 1 for `rolling`, nothing for `zzz`, then `400` for an unknown status and `415` for a script posing as a photo.

   ```sh
   quiet goto "$B/"; for word in rolling zzz; do quiet fill "getByLabel('Search boxes')" $word; sleep 3; text; done
   api boxes/$BOX PATCH "{ status: 'lost' }"
   pw --raw eval "(() => { const form = new FormData(); form.append('photo', new Blob(['<script>'], { type: 'image/png' }), 'x.png'); return fetch('/api/boxes', { method: 'POST', headers: { 'x-house-id': 'HOME0000' }, body: form }).then(async (r) => r.status + ' ' + await r.text()); })()"
   ```

4. Come back as a stranger. Expect `Only members of this house can open this label`, `403` for the box, its photo and an edit, and `401` when signed out.

   ```sh
   INVITE=$(api houses/HOME0000/invites POST | grep -oE 'invite/[A-Za-z0-9_-]+'); as bob "/b/$BOX"; text
   api boxes/$BOX; api photos/$PHOTO; api boxes/$BOX PATCH "{ title: 'Mine' }"; curl -s -w ' %{http_code}\n' "$B/api/boxes/$BOX"
   ```

5. Join with the invite, then use it again. Expect the invitation, then `already been used` on the second visit, then the box list, and `403` when the new member renames the house. After the owner removes him, the box is `403` again.

   ```sh
   for visit in first second; do quiet goto "$B/$INVITE"; sleep 2; text; quiet click "getByRole('button', { name: 'Join' })"; sleep 3; done; text
   api houses/HOME0000 PATCH "{ name: 'Mine' }"
   as alice /settings; quiet screenshot --full-page --filename=settings.png
   BOB=$(pw --raw eval "fetch('/api/houses/HOME0000/members').then((r) => r.json()).then((r) => r.members.find((m) => m.role !== 'owner').user_id)" | tr -d '"'); api houses/HOME0000/members/$BOB DELETE; as bob /; api boxes/$BOX
   ```

A real D30, Safari, the Android app, AI results, semantic search and the real sign-in service stay unverified.

## Clean up

```sh
pw close; kill $SERVER; wait $SERVER; git status --short
```

Screenshots stay in `$OUT`; stopping the server deletes its database.

## Report

List the journeys driven, the values printed, and the screenshot paths. Say that the printer, sign-in and AI were stand-ins. If a step failed, quote `$OUT/server.log`.
