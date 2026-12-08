import convict from 'convict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import convictFormatWithValidator from 'convict-format-with-validator'

const dirname = path.dirname(fileURLToPath(import.meta.url))

// How long a signed-in session lasts before signing in again
const oneHourMs = 3600000
const oneWeekMs = 604800000

const isProduction = process.env.NODE_ENV === 'production'
const isTest = process.env.NODE_ENV === 'test'
const isDevelopment = process.env.NODE_ENV === 'development'

convict.addFormats(convictFormatWithValidator)

// Email addresses separated by commas, ignoring spaces around them and empty
// entries, such as from a trailing comma
convict.addFormat({
  name: 'email-list',
  coerce: (value) =>
    value
      .split(',')
      .map((email) => email.trim())
      .filter(Boolean),
  validate: (emails) =>
    emails.forEach((email) => convictFormatWithValidator.email.validate(email))
})

// Names separated by commas, ignoring spaces around them and empty entries
convict.addFormat({
  name: 'list',
  coerce: (value) =>
    value
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
  validate: (names) => {
    if (!Array.isArray(names)) {
      throw new TypeError('must be a list')
    }
  }
})

export const config = convict({
  serviceVersion: {
    doc: 'The service version, this variable is injected into your docker container in CDP environments',
    format: String,
    nullable: true,
    default: null,
    env: 'SERVICE_VERSION'
  },
  host: {
    doc: 'The IP address to bind',
    format: 'ipaddress',
    default: '0.0.0.0',
    env: 'HOST'
  },
  port: {
    doc: 'The port to bind.',
    format: 'port',
    default: 3000,
    env: 'PORT'
  },
  staticCacheTimeout: {
    doc: 'Static cache timeout in milliseconds',
    format: Number,
    default: oneWeekMs,
    env: 'STATIC_CACHE_TIMEOUT'
  },
  serviceName: {
    doc: 'Applications Service Name',
    format: String,
    default: 'DWT admin portal'
  },
  cdpEnvironment: {
    doc: 'The CDP environment the app is running in. With the addition of "local" for local development',
    format: [
      'local',
      'infra-dev',
      'management',
      'dev',
      'test',
      'perf-test',
      'ext-test',
      'prod'
    ],
    default: 'local',
    env: 'ENVIRONMENT'
  },
  root: {
    doc: 'Project root',
    format: String,
    default: path.resolve(dirname, '../..')
  },
  assetPath: {
    doc: 'Asset path',
    format: String,
    default: '/public',
    env: 'ASSET_PATH'
  },
  isProduction: {
    doc: 'If this application running in the production environment',
    format: Boolean,
    default: isProduction
  },
  isDevelopment: {
    doc: 'If this application running in the development environment',
    format: Boolean,
    default: isDevelopment
  },
  isTest: {
    doc: 'If this application running in the test environment',
    format: Boolean,
    default: isTest
  },
  log: {
    enabled: {
      doc: 'Is logging enabled',
      format: Boolean,
      default: process.env.NODE_ENV !== 'test',
      env: 'LOG_ENABLED'
    },
    level: {
      doc: 'Logging level',
      format: ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
      default: 'info',
      env: 'LOG_LEVEL'
    },
    format: {
      doc: 'Format to output logs in.',
      format: ['ecs', 'pino-pretty'],
      default: isProduction ? 'ecs' : 'pino-pretty',
      env: 'LOG_FORMAT'
    },
    redact: {
      doc: 'Log paths to redact',
      format: Array,
      default: isProduction
        ? ['req.headers.authorization', 'req.headers.cookie', 'res.headers']
        : [],
      env: 'LOG_REDACT'
    }
  },
  httpProxy: {
    doc: 'HTTP Proxy',
    format: String,
    nullable: true,
    default: null,
    env: 'HTTP_PROXY'
  },
  isSecureContextEnabled: {
    doc: 'Enable Secure Context',
    format: Boolean,
    default: isProduction,
    env: 'ENABLE_SECURE_CONTEXT'
  },
  session: {
    cache: {
      engine: {
        doc: 'backend cache is written to',
        format: ['redis', 'memory'],
        default: isProduction ? 'redis' : 'memory',
        env: 'SESSION_CACHE_ENGINE'
      },
      name: {
        doc: 'server side session cache name',
        format: String,
        default: 'session',
        env: 'SESSION_CACHE_NAME'
      },
      ttl: {
        doc: 'server side session cache ttl',
        format: Number,
        default: oneHourMs,
        env: 'SESSION_CACHE_TTL'
      }
    },
    cookie: {
      ttl: {
        doc: 'Session cookie ttl',
        format: Number,
        default: oneHourMs,
        env: 'SESSION_COOKIE_TTL'
      },
      password: {
        doc: 'session cookie password',
        format: String,
        default: 'the-password-must-be-at-least-32-characters-long',
        env: 'SESSION_COOKIE_PASSWORD',
        sensitive: true
      },
      secure: {
        doc: 'set secure flag on cookie',
        format: Boolean,
        default: isProduction,
        env: 'SESSION_COOKIE_SECURE'
      }
    }
  },
  entra: {
    // Required. Locally, floci-az stands in for Entra ID: see compose.yml
    // and .env.example
    clientId: {
      doc: "The admin UI's app registration client ID in Microsoft Entra ID",
      format: String,
      default: '',
      env: 'ENTRA_CLIENT_ID'
    },
    discoveryUri: {
      doc: "Entra ID's OpenID Connect discovery document, for the tenant",
      format: String,
      default: '',
      env: 'ENTRA_DISCOVERY_URI'
    },
    useHttp: {
      doc: 'Allow plain HTTP to Entra ID, for floci-az locally',
      format: Boolean,
      default: !isProduction,
      env: 'ENTRA_USE_HTTP'
    },
    externalBaseUrl: {
      doc: "The admin UI's address as the browser sees it, for Entra ID to send the user back to",
      format: String,
      default: isProduction ? '' : 'http://localhost:3000',
      env: 'APP_BASE_URL'
    },
    federatedCredentialAudience: {
      doc: "The audience of the federated credential on the app registration, which trusts the admin UI's AWS role",
      format: String,
      default: 'digital-waste-tracking-admin-ui',
      env: 'ENTRA_FEDERATED_CREDENTIAL_AUDIENCE'
    },
    localRoles: {
      doc: "Roles to give everyone who signs in, as floci-az can't give its users roles. Locally only",
      format: 'list',
      default: [],
      env: 'ENTRA_LOCAL_ROLES'
    }
  },
  redis: {
    host: {
      doc: 'Redis cache host',
      format: String,
      default: '127.0.0.1',
      env: 'REDIS_HOST'
    },
    username: {
      doc: 'Redis cache username',
      format: String,
      default: '',
      env: 'REDIS_USERNAME'
    },
    password: {
      doc: 'Redis cache password',
      format: '*',
      default: '',
      sensitive: true,
      env: 'REDIS_PASSWORD'
    },
    keyPrefix: {
      doc: 'Redis cache key prefix name used to isolate the cached results across multiple clients',
      format: String,
      default: 'digital-waste-tracking-admin-ui:',
      env: 'REDIS_KEY_PREFIX'
    },
    useSingleInstanceCache: {
      doc: 'Connect to a single instance of redis instead of a cluster.',
      format: Boolean,
      default: !isProduction,
      env: 'USE_SINGLE_INSTANCE_CACHE'
    },
    useTLS: {
      doc: 'Connect to redis using TLS',
      format: Boolean,
      default: isProduction,
      env: 'REDIS_TLS'
    }
  },
  nunjucks: {
    watch: {
      doc: 'Reload templates when they are changed.',
      format: Boolean,
      default: isDevelopment
    },
    noCache: {
      doc: 'Use a cache and recompile templates each time',
      format: Boolean,
      default: isDevelopment
    }
  },
  tracing: {
    header: {
      doc: 'Which header to track',
      format: String,
      default: 'x-cdp-request-id',
      env: 'TRACING_HEADER'
    }
  },
  services: {
    wasteOrganisation: {
      doc: 'Waste Organisation Service URL',
      format: String,
      default: 'https://waste-organisation-backend.dev.cdp-int.defra.cloud',
      env: 'WASTE_ORGANISATION_SERVICE_URL'
    },
    clientSync: {
      doc: 'DWT Client Sync Service URL',
      format: String,
      default: 'https://dwt-client-sync.dev.cdp-int.defra.cloud',
      env: 'DWT_CLIENT_SYNC_SERVICE_URL'
    }
  },
  environmentLinks: {
    prod: {
      doc: 'The production admin portal base URL',
      format: 'url',
      default:
        'https://digital-waste-tracking-admin-ui.prod.cdp-int.defra.cloud',
      env: 'ADMIN_UI_PROD_URL'
    },
    extTest: {
      doc: 'The external test admin portal base URL',
      format: 'url',
      default:
        'https://digital-waste-tracking-admin-ui.ext-test.cdp-int.defra.cloud',
      env: 'ADMIN_UI_EXT_TEST_URL'
    },
    perfTest: {
      doc: 'The performance test admin portal base URL',
      format: 'url',
      default:
        'https://digital-waste-tracking-admin-ui.perf-test.cdp-int.defra.cloud',
      env: 'ADMIN_UI_PERF_TEST_URL'
    },
    test: {
      doc: 'The test admin portal base URL',
      format: 'url',
      default:
        'https://digital-waste-tracking-admin-ui.test.cdp-int.defra.cloud',
      env: 'ADMIN_UI_TEST_URL'
    },
    dev: {
      doc: 'The dev admin portal base URL',
      format: 'url',
      default:
        'https://digital-waste-tracking-admin-ui.dev.cdp-int.defra.cloud',
      env: 'ADMIN_UI_DEV_URL'
    }
  },
  clientCredentials: {
    tenantServiceName: {
      doc: 'The service whose client credentials the Software providers page lists',
      format: String,
      default: 'waste-movement-external-api',
      env: 'CLIENT_CREDENTIALS_TENANT_SERVICE_NAME'
    },
    createEnabled: {
      // Off in production until the security concerns raised in refinement
      // are resolved (DWTSPI-458)
      doc: 'Whether staff can create client credentials. Set for each environment below, and can be turned on in production from the CDP portal without a code change',
      format: Boolean,
      default: true,
      env: 'CLIENT_CREDENTIALS_CREATE_ENABLED'
    },
    deleteEnabled: {
      // Off in production, as creating is, until it's agreed it's wanted there
      doc: 'Whether staff can delete a software provider. Set for each environment below, and can be turned on in production from the CDP portal without a code change',
      format: Boolean,
      default: true,
      env: 'CLIENT_CREDENTIALS_DELETE_ENABLED'
    },
    apiUrl: {
      // Set for each environment below
      doc: 'The API URL shown with new client credentials, for the software provider to connect to, and in reports of exposed credentials',
      format: String,
      default: '',
      env: 'CLIENT_CREDENTIALS_API_URL'
    }
  },
  accessEmail: {
    doc: 'Where someone signed in without a role is told to ask for access',
    format: 'email',
    default: 'wastetracking_developers@defra.gov.uk',
    env: 'ACCESS_EMAIL'
  },
  // CDP's process for credentials that may have been exposed: email the
  // security team, copying in these people
  securityTeam: {
    email: {
      doc: 'Where staff report credentials that may have been exposed',
      format: 'email',
      default: 'security.team@defra.gov.uk',
      env: 'SECURITY_TEAM_EMAIL'
    },
    cc: {
      doc: 'Who is copied in on reports of exposed credentials, separated by commas',
      format: 'email-list',
      default: ['chris.knight@defra.gov.uk', 'steve.wilson@defra.gov.uk'],
      env: 'SECURITY_TEAM_CC'
    }
  },
  serviceAuth: {
    username: {
      doc: 'Username for authenticating with internal backend services',
      format: String,
      default: 'digital-waste-tracking-admin-ui',
      env: 'SERVICE_AUTH_USERNAME'
    },
    password: {
      doc: 'Password for authenticating with internal backend services',
      format: String,
      default: '',
      env: 'SERVICE_AUTH_PASSWORD'
    }
  },
  clientSyncAuth: {
    stsAudience: {
      doc: "Call DWT Client Sync with an AWS STS token for this audience, rather than basic auth (CDP's service-to-service auth). Client Sync must accept STS tokens for this audience, as its STS_AUDIENCE. Unset uses basic auth",
      format: String,
      nullable: true,
      default: null,
      env: 'DWT_CLIENT_SYNC_STS_AUDIENCE'
    }
  }
})

// The external API's address in each environment, from the CDP portal.
// Production has a public address of its own
const externalApiUrls = {
  local: 'http://localhost:3001',
  prod: 'https://waste-tracking.api.defra.gov.uk'
}

const overrideConfig = {
  clientCredentials: {
    createEnabled: config.get('cdpEnvironment') !== 'prod',
    deleteEnabled: config.get('cdpEnvironment') !== 'prod',
    apiUrl:
      externalApiUrls[config.get('cdpEnvironment')] ??
      `https://waste-movement-external-api.api.${config.get('cdpEnvironment')}.cdp-int.defra.cloud`
  },
  services: {
    wasteOrganisation: `https://waste-organisation-backend.${config.get('cdpEnvironment')}.cdp-int.defra.cloud`,
    clientSync: `https://dwt-client-sync.${config.get('cdpEnvironment')}.cdp-int.defra.cloud`
  }
}

config.load(overrideConfig)

config.validate({ allowed: 'strict' })
