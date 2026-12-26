# Box journeys

Launch and pass Doctor first. Each Playwright invocation starts with a new local database and an owner named Alice. No shared state is required. Run these in order.

1. [Packing and search](packing.md)
2. [Printing](printing.md)
3. [House access](sharing.md)

Require one pass per browser command. Read the assertions in `apps/worker/test/browser.spec.mjs` alongside each trace. Check what was stored or sent as well as the page. A missing attachment or an unexpected status fails verification.
