# House access

Check what a stranger, a member and the owner can see and change.

## Sub-features

- Label and photo permissions
- Joining, reusing an invitation and losing access
- Renaming as owner

## How to get to it (user POV)

Open a label as a stranger. Follow an invitation and choose Join. Return to Settings as the owner.

## Driving it with Playwright

Preconditions: Doctor passed. Two browser contexts use fake identities.

1. Open the label signed out and as Bob. Expect API 401, then “Only members” with 403 for reading, editing and fetching the photo. Join twice. The second visit shows “already been used”. Bob can read the box but cannot rename the house. Removing him restores 403.

```sh
box_drive membership 'invite a stranger'
```

2. Change Name of this house to Lake house and press Rename house. The heading persists after reload and the unchanged form is disabled.

```sh
box_drive owner 'an owner renames'
```

## Gotchas

Only the path of the invitation goes to the local Worker. Never open the absolute invitation URL.
