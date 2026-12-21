import {
  ACTOR_HEADER,
  actorHeader,
  clientSyncActor
} from './client-sync-actor.js'

const decode = (header) =>
  JSON.parse(Buffer.from(header, 'base64url').toString())

const requestFor = (credentials, userAgent = 'Mozilla/5.0 (Macintosh)') => ({
  auth: { credentials },
  headers: { 'user-agent': userAgent }
})

describe('#clientSyncActor', () => {
  const user = {
    id: 'entra-object-id',
    username: 'jo.bloggs@defra.onmicrosoft.com',
    name: 'Jo Bloggs',
    roles: ['admin'],
    scope: ['admin']
  }

  test('Should name the signed-in user by their Entra username', () => {
    expect(clientSyncActor(requestFor(user))).toStrictEqual({
      id: 'jo.bloggs@defra.onmicrosoft.com',
      name: 'Jo Bloggs',
      roles: ['admin'],
      userAgent: 'Mozilla/5.0 (Macintosh)'
    })
  })

  test('Should give no user when no one is signed in', () => {
    expect(clientSyncActor({ auth: {}, headers: {} })).toBeUndefined()
  })

  test('Should cope with a user without a name, roles or browser', () => {
    expect(
      clientSyncActor({
        auth: { credentials: { username: 'jo' } },
        headers: {}
      })
    ).toStrictEqual({ id: 'jo', name: '', roles: [], userAgent: null })
  })

  test('Should cut fields to what Client Sync accepts, rather than lose the user', () => {
    const actor = clientSyncActor(
      requestFor(
        {
          username: 'u'.repeat(300),
          name: 'n'.repeat(300),
          roles: Array.from({ length: 25 }, () => 'r'.repeat(200))
        },
        'a'.repeat(2000)
      )
    )

    expect(actor.id).toHaveLength(256)
    expect(actor.name).toHaveLength(256)
    expect(actor.roles).toHaveLength(20)
    expect(actor.roles[0]).toHaveLength(128)
    expect(actor.userAgent).toHaveLength(1024)
  })
})

describe('#actorHeader', () => {
  test('Should send the user as base64url JSON, which keeps any characters in their name', () => {
    const actor = {
      id: 'jo@example.com',
      name: 'Jo Ó Briain, "JB"',
      roles: ['admin'],
      userAgent: null
    }

    const header = actorHeader(actor)[ACTOR_HEADER]

    expect(header).toMatch(/^[\w-]+$/)
    expect(decode(header)).toStrictEqual(actor)
  })

  test('Should send no header without a user', () => {
    expect(actorHeader(undefined)).toStrictEqual({})
  })
})
