# Printing

Follow a label from the editor to the simulated D30 and check what a second device can queue.

## Sub-features

- Cover, paper and recovery
- QR destination and uppercase redirect
- Successful and rejected relays

## How to get to it (user POV)

Open a box and press Print label. Keep the page open to accept jobs from another device.

## Driving it with Playwright and Core Image

Preconditions: Doctor passed. Web Bluetooth is simulated before the page loads.

1. Print with the cover open, with no labels and then with both fixed. Expect “Close the printer cover”, “out of labels” and then “sent to the printer”. Job bytes must total 0, 0 and 3853. The uppercase path redirects with 301. The relay adds 3853 bytes on done and none on failed.

```sh
box_drive printing 'local D30'
```

2. Decode the captured raster offline. Expect the uppercase URL of the same box.

```sh
box_qr() {
  [ -n "$CHECKED" ] && box_doctor || return 1
  local raster url
  raster=$(find "${BOX_PRINT:?run printing first}" -name 'raster*.png') && url=$(find "${BOX_PRINT:?run printing first}" -name 'url*.txt') && [ -s "$raster" ] && [ -s "$url" ] &&
    box_iso swift -e 'import CoreImage
import Foundation
let input = CIImage(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))!
let reader = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])!
let codes = reader.features(in: input).compactMap { ($0 as? CIQRCodeFeature)?.messageString }
guard codes == [CommandLine.arguments[2]] else { exit(1) }
print(codes[0])' "$raster" "$(cat "$url")"
}
box_qr
```

## Gotchas

Three-byte status requests are separate from print data. The relay uses the real heartbeat and job endpoints with a second device ID. No physical printer is involved.
