# MMM-CalDAV

![MMM-CalDAV logo](logo.png)

CalDAV-to-iCalendar bridge for MagicMirror.

## Concept and motivation

Some CalDAV providers do not offer a calendar feed that MagicMirror's calendar modules can read directly.

MMM-CalDAV retrieves calendars from a CalDAV server, converts their events to iCalendar (`.ics`) feeds, and serves those feeds from your MagicMirror instance. A CardDAV source can generate a yearly birthday feed from contacts. The module runs in the background, so you use a calendar module to display the generated events.

## Installation

```sh
cd ~/MagicMirror/modules
git clone https://github.com/MMRIZE/MMM-CalDAV
cd MMM-CalDAV
npm install
```

## Update

Back up your `.env` file before updating so that your provider credentials are safe.

```sh
cd ~/MagicMirror/modules/MMM-CalDAV
git pull
npm install
```

## Demo

The demo connects to the public [CalDAV demo server](https://www.caldavserver.com/) and reads its `Cal 1` calendar. Public test credentials and local feed credentials are configured automatically, so no account setup or `.env` changes are needed to start it.

If the public server rotates its credentials, set `CALDAV_DEMO_username` and `CALDAV_DEMO_password` in `.env`. The public service is intended for light testing, and its calendar may be empty. The repository therefore includes a local weekly demo event in the generated feed; a successful fetch from the remote calendar replaces the feed with the actual CalDAV events.

```sh
node --run demo
```

## Configuration

Configure the CalDAV source in `MMM-CalDAV`, and configure the matching generated feed in your calendar module. Before enabling a provider, also read the [`.env` and preparation](#env-and-preparation) section below.
```js
{
  module: "MMM-CalDAV", // Runs in the background; no position is needed.
  config: {
    timeRangeStart: -30,
    servers: [
      {
        envPrefix: "ICLOUD_",
        serverUrl: "https://caldav.icloud.com",
        targets: [
          { displayName: "Family" },
          { displayName: "Home", icsName: "home_calendar" },
          "Work",
        ],
      },
      {
        envPrefix: "GOOGLE_",
        serverUrl: "https://apidata.googleusercontent.com/caldav/v2/",
        authMethod: "Oauth",
        targets: [],
        updateInterval: 30 * 60 * 1000,
      },
      {
        accountType: "carddav",
        envPrefix: "SYNOLOGY_",
        serverUrl: "http://mynas.example.com:5000/carddav/USERNAME/a1234567-ef5b-4d4a-b742-9d3e5886d229",
        targets: ["Team Contacts", "Partners"],
      },
    ],
  },
},
```

The configured targets produce local iCalendar URLs such as:

```text
http://localhost:8080/CALDAV/ICLOUD_Family.ics
http://localhost:8080/CALDAV/ICLOUD_home_calendar.ics
http://localhost:8080/CALDAV/ICLOUD_Work.ics
http://localhost:8080/CALDAV/SYNOLOGY_Team_Contacts.ics
```

MMM-CalDAV sanitizes generated filenames so that they are safe to use in a URL. For example, `회사` becomes `_ED_9A_8C_EC_82_AC`. Set an explicit `icsName` when you prefer a short, predictable filename.

The server's `envPrefix` is prepended to every generated filename. This keeps similarly named calendars from different providers separate.

Use the generated URL as a feed for a calendar module. The default MagicMirror calendar module uses the `calendars` property:

```js
{
  module: "calendar",
  position: "top_left",
  config: {
    calendars: [
      {
        symbol: "calendar-check",
        url: "http://localhost:8080/CALDAV/ICLOUD_Family.ics",
        auth: {
          user: "username1",
          pass: "password1",
          method: "basic",
        },
      },
    ],
  },
},
```

`username1` and `password1` are the `CALDAV_SERVICE_USERNAME` and `CALDAV_SERVICE_PASSWORD` values from `.env`, not the credentials of the upstream calendar provider.

The generated feeds are stored as hidden `.ics` files in `modules/MMM-CalDAV/service`. Delete a file there if you need to discard previously downloaded data; MMM-CalDAV will recreate it during the next successful update.

### Configuration options

#### Global

| Field | Default | Description |
|---|---:|---|
| `servers` | `[]` | Required list of CalDAV or CardDAV servers. |
| `updateInterval` | `900000` | Time in milliseconds between refreshes. The default is 15 minutes. |
| `timeRangeStart` | `-365` | First day to request, relative to today. |
| `timeRangeEnd` | `365` | Last day to request, relative to today. |

`updateInterval`, `timeRangeStart`, and `timeRangeEnd` can be overridden per server. `timeRangeStart` and `timeRangeEnd` are ignored for CardDAV sources.

#### CalDAV server

| Field | Default | Description |
|---|---:|---|
| `accountType` | `caldav` | Account type for calendar events. |
| `envPrefix` | `DEFAULT_` | Prefix used to find credentials in `.env`. Use a unique prefix for each server. |
| `serverUrl` | — | Required CalDAV endpoint. |
| `authMethod` | `Basic` | Use `Oauth` for Google Calendar. |
| `targets` | `[]` | Calendars to publish. An empty list publishes all calendars. |
| `timeRangeStart` | Global value | Optional override for the start of the requested range. |
| `timeRangeEnd` | Global value | Optional override for the end of the requested range. |
| `updateInterval` | Global value | Optional refresh interval override. |

#### CardDAV server (contact birthdays)

| Field | Default | Description |
|---|---:|---|
| `accountType` | `carddav` | Required to read contacts and create birthday events. |
| `envPrefix` | `DEFAULT_` | Prefix used to find credentials in `.env`. Use a unique prefix for each server. |
| `serverUrl` | — | Required CardDAV endpoint. |
| `authMethod` | `Basic` | Use `Oauth` for providers that require OAuth. |
| `targets` | `[]` | Address books to publish. An empty list publishes all address books. |
| `updateInterval` | Global value | Optional refresh interval override. |

#### Additional server options

| Field | Default | Description |
|---|---:|---|
| `expand` | `false` | Ask the server to expand recurring events. Keep this disabled if the calendar consumer should process `RRULE` values itself. |
| `useMultiGet` | `true` | Retrieve specific calendar resources with a multi-get request. The default is suitable for most servers. |



#### `targets`

Each target can be a calendar or address-book name:

```js
targets: ["Family", "Work"],
```

Or use an object to map the provider's display name to a friendlier generated filename:

```js
targets: [
  { displayName: "Family", icsName: "private" },
  { displayName: "Work", icsName: "company" },
],
```

After writing a new or changed feed, MMM-CalDAV asks only the instances of MagicMirror's built-in `calendar` module that use that feed to reload it. No additional target option is needed. The URL must use the generated `/CALDAV/` path, optionally prefixed by MagicMirror's `basePath`, and either the same origin as the MagicMirror page or a loopback address with the configured server protocol and port. Other URLs and calendar modules still refresh at their normal intervals.

With `envPrefix: "SOME_"`, these examples produce feeds such as `SOME_Family.ics`, `SOME_private.ics`, and `SOME_company.ics`. Use an empty list to publish every calendar or address book.

If a CardDAV server does not expose an address-book display name, the fallback filename is `untitled.ics` with the configured prefix. Google accounts usually expose a `Birthdays` calendar directly, so CardDAV is not needed for that use case.

## `.env` and preparation

MMM-CalDAV reads provider credentials from `.env` in the module directory. If the file does not exist, copy `env.example` to `.env` and uncomment the entries for the providers you use.

### Common credentials

These credentials protect the generated `.ics` feeds. They are used by the calendar module that reads the local feed, not by the upstream CalDAV provider.

```env
CALDAV_SERVICE_USERNAME=username1
CALDAV_SERVICE_PASSWORD=password1
```

Use the same values in the consuming calendar configuration:

```js
{
  module: "calendar",
  position: "top_left",
  config: {
    calendars: [
      {
        symbol: "calendar-check",
        url: "http://localhost:8080/CALDAV/ICLOUD_Family.ics",
        auth: {
          user: "username1",
          pass: "password1",
          method: "basic",
        },
      },
    ],
  },
},
```

### Apple iCloud calendars

Create an [app-specific password](https://support.apple.com/en-us/102654), then add it to `.env`:

```env
ICLOUD_username=user@icloud.com
ICLOUD_password=abcd-efgh-ijkl-mnop
```

```js
{
  envPrefix: "ICLOUD_",
  serverUrl: "https://caldav.icloud.com",
  targets: ["Family", "Work"],
}
```

### Apple iCloud birthdays

Use the same credentials with the CardDAV endpoint:

```js
{
  accountType: "carddav",
  envPrefix: "ICLOUD_",
  serverUrl: "https://contacts.icloud.com",
  targets: [],
}
```

### Yahoo calendars

Yahoo requires a [third-party app password](https://help.yahoo.com/kb/enter-yahoo-generated-password-sln15241.html). Yahoo does not currently provide the needed CardDAV access through this setup.

```env
YAHOO_username=user@yahoo.com
YAHOO_password=third-party-app-password
```

```js
{
  envPrefix: "YAHOO_",
  serverUrl: "https://caldav.calendar.yahoo.com",
  targets: [],
}
```

### Fastmail

Use the endpoints documented by [Fastmail](https://www.fastmail.help/hc/en-us/articles/1500000278342):

- CalDAV: `https://caldav.fastmail.com/`
- CardDAV: `https://carddav.fastmail.com/`

The rest of the setup follows the Apple examples above.

### Other Basic Auth providers

Nextcloud, Synology, and similar providers use their own CalDAV or CardDAV endpoint. Obtain the endpoint from the provider's documentation or administrator, add the matching credentials to `.env`, and configure the server with a unique prefix.

```env
MY_SERVER_username=user
MY_SERVER_password=password
```

```js
{
  envPrefix: "MY_SERVER_",
  serverUrl: "https://calendar.example.com/caldav/",
  targets: [],
}
```

### Google calendars

Google CalDAV requires OAuth 2.0.

1. Open the [Google Cloud Console](https://console.developers.google.com/).
2. Create or select a project.
3. Enable the CalDAV API.
4. Create OAuth credentials for a **Desktop app**.
5. Add the account that will use the calendar to the app's test users if the app is still in testing mode.
6. Add the OAuth settings to `.env`:

```env
AUTH_authHost=http://localhost
AUTH_authPort=3000

GOOGLE_tokenUrl=https://accounts.google.com/o/oauth2/token
GOOGLE_username=user@gmail.com
GOOGLE_clientId=your-client-id.apps.googleusercontent.com
GOOGLE_clientSecret=your-client-secret
GOOGLE_refreshToken=
```

7. Run the authorization helper with the same prefix used for the server:

```sh
cd ~/MagicMirror/modules/MMM-CalDAV
node google_auth.js GOOGLE_
```

The helper opens a browser and prints a refresh token. Save that token as `GOOGLE_refreshToken` in `.env`.

8. Configure the provider with OAuth enabled:

```js
{
  envPrefix: "GOOGLE_",
  serverUrl: "https://apidata.googleusercontent.com/caldav/v2/",
  authMethod: "Oauth",
  targets: [],
}
```

Google normally exposes birthdays as a regular calendar named `Birthdays`, so you can select it with a `targets` entry instead of configuring CardDAV.

### Multiple providers

Use a unique prefix for each provider and keep the matching credentials in `.env`:

```env
SERVER1_username=john.doe@icloud.com
SERVER1_password=abcd-efgh-ijkl-mnop

SERVER2_username=johndoe1234
SERVER2_password=abcd1234
```

```js
servers: [
  {
    envPrefix: "SERVER1_",
    serverUrl: "https://caldav.example.com",
  },
  {
    envPrefix: "SERVER2_",
    serverUrl: "https://other.example.com/caldav",
  },
],
```

## Expected behavior and limitations

- The first sync can take some time. Your calendar module may initially report that it has no data. After the first successful update, the consumer will show events on its next refresh.
- Provider support varies because CalDAV implementations do not always behave identically. If a provider exposes an unsupported edge case, please include a redacted server response when opening an issue or pull request.
- Generated `.ics` feeds are protected with Basic authentication. Use `CALDAV_SERVICE_USERNAME` and `CALDAV_SERVICE_PASSWORD` in the consuming calendar module.
- Unchanged feeds are not rewritten. The calendar's normal fetch interval remains in place even when automatic refresh is available.
- Two targets that resolve to the same generated filename overwrite each other. Assign distinct `icsName` values when targets contain similar names or come from the same prefix.
- `targets` filters both CalDAV calendars and CardDAV address books when the provider exposes a `displayName`.

## More help

Additional tips and examples are available in the [wiki](https://github.com/MMRIZE/MMM-CalDAV/wiki).

## History

See [CHANGELOG.md](CHANGELOG.md) for the complete release history.

## Author

- Seongnoh Yi (eouia0819@gmail.com)

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/Y8Y56IFLK)
