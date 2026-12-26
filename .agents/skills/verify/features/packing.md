# Packing and search

Create a box from a sample photo and find a saved item after a reload.

## Sub-features

- Manual entry after AI failure
- Editing, search and input validation

## How to get to it (user POV)

Sign in, choose New box and Choose from photos. Save changes, then search from the box list.

## Driving it with Playwright

Preconditions: Doctor passed. The app icon is the photo.

1. Run the packing test. Expect “the AI couldn’t read it”, then Baking supplies, literal `<b>Rolling pin</b>` and Kitchen after reloading. The test rejects a lost status with 400 and a script posing as a PNG with 415. Search boxes shows Box 1 for rolling and “Nothing matches” for zzz.

```sh
box_drive packing 'sign in, create a box'
```

## Gotchas

The local Worker deliberately refuses AI requests. This checks the manual fallback only.
