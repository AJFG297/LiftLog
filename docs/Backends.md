# Backends

Forza can assign the social feed, AI planner, and automatic remote backup to separate backends.
Add servers under **You → Backends**, then choose a server for each feature.

See the [self-hosting guide](./SelfHosting.md) to run a server.

## What a backend is

| Field   | Meaning                                                    |
| ------- | ---------------------------------------------------------- |
| Name    | What it is called in the app. Yours to choose.             |
| URL     | Where it lives.                                            |
| Type    | `Forza backend` or `Backup endpoint only`.                  |
| Headers | Sent with every request to it. Free-form name/value pairs. |

The built-in **Forza** backend serves the feed and AI planner when the app has a valid
`EXPO_PUBLIC_BACKEND_URL`. Set this variable to the base URL when building the app or publishing an
EAS Update. Development builds use `http://10.0.2.2:5264` on Android and `http://127.0.0.1:5264`
elsewhere when the variable is absent. In production, leaving the variable unset omits the built-in
backend. You can still add your own server in the app.

### The two types

**Forza backend** - a full instance of [the server](../backend). Its URL is a _base_: the app
appends `/backup`, `/events`, `/ai-chat-v2` and so on. Assignable to any feature.

**Backup endpoint only** - a bare implementation of the backup protocol, like the reference servers in
[`examples/remote-backup`](../examples/remote-backup). Its URL is the _literal_ address backups are
posted to. Backup is the only feature it can serve.

A full Forza server can also receive backups at its `/backup` route.

### Headers, and forward auth

Headers can be specified to provide a level of authentication:

- **API key** - add `X-API-Key` with the value of the server's `Auth__ApiKey__Value`.
- **Forward auth** - if the server sits behind Authelia, Authentik, oauth2-proxy or similar,
  they usually support a form of basic auth via the `Authorization` header

## Assigning features

### Remote backup

Backup has **no default backend**. Pick a backend under You → Backends, or on the Automatic remote backup
screen.

### AI planner

Forza sends the headers configured for the AI planner's assigned backend. The app no longer sends
RevenueCat purchase tokens. If your self-hosted planner uses `X-API-Key` or forward auth, add the
server as a custom backend in **You → Backends**, set the required headers, and assign it to the AI
planner. The built-in `EXPO_PUBLIC_BACKEND_URL` backend has no editable headers in the app.

### Feed - moving it destroys your account

Changing the feed backend:

1. deletes your account on the old server,
2. wipes your local feed data - followers, follow requests, and every feed item,
3. creates a fresh account on the new server, keeping your display name and publish settings.

The app confirms before doing any of this. If the old server cannot be reached the switch still goes
through, and your data will be deleted off the old server after it expires.

Share links use the `forza://` scheme. Recipients need Forza installed and the same feed backend
as the sender.
