# digital-waste-tracking-admin-ui

[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_digital-waste-tracking-admin-ui&metric=security_rating)](https://sonarcloud.io/summary/new_code?id=DEFRA_digital-waste-tracking-admin-ui)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_digital-waste-tracking-admin-ui&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=DEFRA_digital-waste-tracking-admin-ui)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_digital-waste-tracking-admin-ui&metric=coverage)](https://sonarcloud.io/summary/new_code?id=DEFRA_digital-waste-tracking-admin-ui)

Core delivery platform Node.js Frontend Template.

- [Requirements](#requirements)
  - [Node.js](#nodejs)
- [Server-side Caching](#server-side-caching)
- [Redis](#redis)
- [Local Development](#local-development)
  - [Setup](#setup)
  - [Development](#development)
  - [Production](#production)
  - [Npm scripts](#npm-scripts)
  - [Update dependencies](#update-dependencies)
  - [Formatting](#formatting)
    - [Windows prettier issue](#windows-prettier-issue)
- [Docker](#docker)
  - [Development image](#development-image)
  - [Production image](#production-image)
  - [Docker Compose](#docker-compose)
  - [Dependabot](#dependabot)
  - [SonarCloud](#sonarcloud)
- [Licence](#licence)
  - [About the licence](#about-the-licence)

## Requirements

### Node.js

Please install Node Version Manager [nvm](https://github.com/creationix/nvm)

To use the correct version of Node.js for this application, via nvm:

```bash
cd digital-waste-tracking-admin-ui
nvm use
```

## Server-side Caching

We use Catbox for server-side caching. By default the service will use CatboxRedis when deployed and CatboxMemory for
local development.
You can override the default behaviour by setting the `SESSION_CACHE_ENGINE` environment variable to either `redis` or
`memory`.

Please note: CatboxMemory (`memory`) is _not_ suitable for production use! The cache will not be shared between each
instance of the service and it will not persist between restarts.

## Redis

Redis is an in-memory key-value store. Every instance of a service has access to the same Redis key-value store similar
to how services might have a database (or MongoDB). All frontend services are given access to a namespaced prefixed that
matches the service name. e.g. `my-service` will have access to everything in Redis that is prefixed with `my-service`.

If your service does not require a session cache to be shared between instances or if you don't require Redis, you can
disable setting `SESSION_CACHE_ENGINE=false` or changing the default value in `src/config/index.js`.

## Proxy

We are using forward-proxy which is set up by default. To make use of this: `import { fetch } from 'undici'` then
because of the `setGlobalDispatcher(new ProxyAgent(proxyUrl))` calls will use the ProxyAgent Dispatcher

If you are not using Wreck, Axios or Undici or a similar http that uses `Request`. Then you may have to provide the
proxy dispatcher:

To add the dispatcher to your own client:

```javascript
import { ProxyAgent } from 'undici'

return await fetch(url, {
  dispatcher: new ProxyAgent({
    uri: proxyUrl,
    keepAliveTimeout: 10,
    keepAliveMaxTimeout: 10
  })
})
```

## Local Development

### Setup

Install application dependencies:

```bash
npm install
```

### Git hooks

Install git hooks (optional)

```bash
npm run git:hooks
```

### Development

To run the application in `development` mode run:

```bash
npm run dev
```

### Production

To mimic the application running in `production` mode locally run:

```bash
npm start
```

### Npm scripts

All available Npm scripts can be seen in [package.json](./package.json)
To view them in your command line run:

```bash
npm run
```

### Update dependencies

To update dependencies use [npm-check-updates](https://github.com/raineorshine/npm-check-updates):

> The following script is a good start. Check out all the options on
> the [npm-check-updates](https://github.com/raineorshine/npm-check-updates)

```bash
ncu --interactive --format group
```

### Formatting

#### Windows prettier issue

If you are having issues with formatting of line breaks on Windows update your global git config by running:

```bash
git config --global core.autocrlf false
```

## Docker

### Development image

> [!TIP]
> For Apple Silicon users, you may need to add `--platform linux/amd64` to the `docker run` command to ensure
> compatibility fEx: `docker build --platform=linux/arm64 --no-cache --tag digital-waste-tracking-admin-ui`

Build:

```bash
docker build --target development --no-cache --tag digital-waste-tracking-admin-ui:development .
```

Run:

```bash
docker run -p 3000:3000 digital-waste-tracking-admin-ui:development
```

### Production image

Build:

```bash
docker build --no-cache --tag digital-waste-tracking-admin-ui .
```

Run:

```bash
docker run -p 3000:3000 digital-waste-tracking-admin-ui
```

### Docker Compose

The compose stack runs the admin UI with the services it calls: waste-organisation-backend
(for the Reporting page) and dwt-client-sync (for the Software providers page), with their
own dependencies. They come from the stack shared with the other DWT service repos, in
[digital-waste-tracking-uat](https://github.com/DEFRA/digital-waste-tracking-uat/tree/main/shared-compose),
so `docker compose` needs network access to fetch it. Every credential in it is made up
and local-only, so you don't need a `.env` for it.

There are two ways to run it. Either run everything in Docker, with the admin UI built from
your checkout and `src/` mounted so it reloads as you edit:

```bash
docker compose up --build -d digital-waste-tracking-admin-ui
```

Naming the service starts just it and the services it depends on. Plain `docker compose up`
starts the whole shared stack, which you don't need here.

Mounting `src/` covers code, templates and styles. After changing dependencies or config
outside `src/` (such as `vite.config.js`), rebuild with `--build`.

Or start just the backends in Docker and run the admin UI locally:

```bash
cp .env.example .env
npm run dev:deps
npm run dev
```

Either way, the admin UI is at <http://localhost:3000>.

#### Signing in

You sign in with Microsoft Entra ID. Locally, floci-az stands in for Entra ID and signs in its
dev user, `dev-user@floci-az.local`, without asking anything. The admin UI proves who it is to
Entra ID with a federated credential, a token from AWS STS for its role rather than a client
secret. Locally, the shared stack's `aws-sts-stub` issues that token, as AWS STS does on CDP. It
also issues the tokens the admin UI calls client sync with.

floci-az builds its addresses from the host name it's called by, so the admin UI and your browser
both call it `floci-az`. For your browser to find it, add this line to `/etc/hosts` once:

```text
127.0.0.1 floci-az
```

Who can sign in is set in Entra ID, not here: the admin UI lets in anyone Entra ID signs in for
it. Its Enterprise Application should have "Assignment required" on, with only the admin UI's
group assigned.

What they can do once signed in depends on their app roles, which Entra ID sends in the token's
`roles` claim. Every page needs the Administrator role. Without it, every page shows "You do not
have access to this service", with an email address to ask for access (`ACCESS_EMAIL`, which
defaults to `wastetracking_developers@defra.gov.uk`). The role's value on the app registration
must be exactly `Admin`, as it's case-sensitive, and the admin UI's group assigned to it on the
Enterprise Application. Roles are read when someone signs in, so a change in Entra ID applies the
next time they sign in.

floci-az can't give its users roles, so locally `ENTRA_LOCAL_ROLES` gives everyone who signs in
the roles listed (`Admin` in `compose.yml` and `.env.example`). This is for local use only. If it's
set in a CDP environment, the admin UI refuses to start, so it can't give everyone the Admin role
by mistake.

On CDP, set `ENTRA_CLIENT_ID`, `ENTRA_DISCOVERY_URI`
(`https://login.microsoftonline.com/<tenant ID>/v2.0/.well-known/openid-configuration`) and
`APP_BASE_URL` for each environment. The app registration needs a redirect URI of
`<APP_BASE_URL>/auth`, and a federated credential trusting that environment's admin UI
role, with the audience `digital-waste-tracking-admin-ui`.

The Software providers page lists the three test clients the stack seeds. dwt-client-sync
also starts a fake of the CDP API it manages clients through, so syncing, and creating,
rotating and deleting clients, work too:

```bash
curl -X POST -u digital-waste-tracking-admin-ui:local-admin-ui localhost:3005/clients/sync
```

Building the admin UI's image needs Docker BuildKit (the Dockerfile uses `COPY --chmod`). If
`docker buildx version` fails, install the buildx plugin, e.g. `brew install docker-buildx`
with Colima.

To try changes to the shared stack, point `SHARED_COMPOSE` at your local checkout:

```bash
SHARED_COMPOSE=../digital-waste-tracking-uat/shared-compose/compose.yml docker compose up --build -d
```

### Browser tests

The admin tool's browser tests, including its accessibility checks, live in
[digital-waste-tracking-fe-uat](https://github.com/DEFRA/digital-waste-tracking-fe-uat). They run in CI
against this repo's compose stack, and you can run them locally against your working copy the same way.

Start the admin UI with a Chrome browser for the tests to drive, and load the organisations the report
tests expect:

```bash
docker compose -f compose.yml -f compose.browser-tests.yml up --build -d digital-waste-tracking-admin-ui selenium-chrome
docker compose exec -T mongodb mongosh waste-organisation-backend --quiet < ../digital-waste-tracking-fe-uat/test/utils/test-data-organisations.js
```

Then, in your fe-uat checkout:

```bash
ENVIRONMENT=local ADMIN_UI_BASE_URL=http://digital-waste-tracking-admin-ui:3000 SERVICE_AUTH_PASSWORD=local-external-api DWT_CLIENT_SYNC_SERVICE_URL=http://localhost:3005 npm run test:grid:ci:admin-ui
```

The browser reaches the admin UI by its service name, `digital-waste-tracking-admin-ui`, so `vite.config.js`
allows that host, and the session cookie isn't `Secure` outside production. floci-az signs the tests
in, as it does you.

The pull request workflow also starts ZAP (`compose.zap.yml`) and sends that browser
through it. It runs `npm run test:grid:ci:admin-ui`, which skips scenarios tagged
`@CI_INCOMPATIBLE`. After the scenarios it runs fe-uat's `npm run test:zap`, which
fails the job when the saved report has a high-risk alert, and uploads `zap-report/`
next to the Allure report. The test runner calls dwt-client-sync at
`http://dwt-client-sync:3001`, which ZAP can open. fe-uat leaves
that host out of the report. Client-sync is scanned in digital-waste-tracking-uat. floci is
excluded from the report.

To run the same scan locally, add the overlay:

```bash
docker compose -f compose.yml -f compose.browser-tests.yml -f compose.zap.yml up --build -d digital-waste-tracking-admin-ui selenium-chrome zap
docker compose exec -T mongodb mongosh waste-organisation-backend --quiet < ../digital-waste-tracking-fe-uat/test/utils/test-data-organisations.js
```

Then, in your fe-uat checkout:

```bash
ENVIRONMENT=local ADMIN_UI_BASE_URL=http://digital-waste-tracking-admin-ui:3000 SERVICE_AUTH_PASSWORD=local-external-api DWT_CLIENT_SYNC_SERVICE_URL=http://dwt-client-sync:3001 HTTP_PROXY=http://127.0.0.1:8080 PROXY_MODE=zap GRID_HOST=selenium-chrome npm run test:grid:ci:admin-ui
PROXY_MODE=off npm run test:zap
```

### Dependabot

We have added an example dependabot configuration file to the repository. You can enable it by renaming
the [.github/example.dependabot.yml](.github/example.dependabot.yml) to `.github/dependabot.yml`

### SonarCloud

Instructions for setting up SonarCloud can be found in [sonar-project.properties](./sonar-project.properties).

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government license v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
