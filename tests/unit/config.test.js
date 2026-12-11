const assert = require('node:assert/strict')
const { describe, test } = require('node:test')

let caldavModule
const previousModule = global.Module
const previousMM = global.MM
const previousLocation = global.location
const previousConfig = global.config
global.Module = {
  register(name, definition) {
    if (name === 'MMM-CalDAV') caldavModule = definition
  },
}
require('../../MMM-CalDAV.js')
if (previousModule === undefined) {
  delete global.Module
} else {
  global.Module = previousModule
}

function restoreGlobals() {
  if (previousMM === undefined) {
    delete global.MM
  } else {
    global.MM = previousMM
  }
  if (previousLocation === undefined) {
    delete global.location
  } else {
    global.location = previousLocation
  }
  if (previousConfig === undefined) {
    delete global.config
  } else {
    global.config = previousConfig
  }
}

function startModule(config) {
  const notifications = []
  const instance = {
    config,
    sendSocketNotification: (...args) => notifications.push(args),
    sendNotification: (...args) => notifications.push(args),
  }
  caldavModule.start.call(instance)
  return { instance, notifications }
}

describe('MMM-CalDAV configuration', () => {
  test('defines the default configuration', () => {
    assert.deepEqual(caldavModule.defaults, {
      updateInterval: 15 * 60 * 1000,
      timeRangeStart: -365,
      timeRangeEnd: 365,
      servers: [],
    })
  })

  test('normalizes targets and preserves server overrides', () => {
    const config = {
      updateInterval: 60000,
      timeRangeStart: -30,
      timeRangeEnd: 90,
      servers: [{
        envPrefix: 'TEST_',
        serverUrl: 'https://caldav.example.test',
        timeRangeStart: -7,
        expand: true,
        targets: [
          'Family',
          { displayName: 'Work' },
          { displayName: 'Custom', icsName: 'custom-feed' },
          42,
        ],
      }],
    }

    const { instance, notifications } = startModule(config)
    const [server] = config.servers

    assert.equal(server.defaultAccountType, 'caldav')
    assert.equal(server.authMethod, 'Basic')
    assert.equal(server.expand, true)
    assert.equal(server.timeRangeStart, -7)
    assert.equal(server.timeRangeEnd, 90)
    assert.equal(server.updateInterval, 60000)
    assert.deepEqual(server.targets, [
      { displayName: 'Family', icsName: 'Family' },
      { displayName: 'Work', icsName: 'Work' },
      { displayName: 'Custom', icsName: 'custom-feed' },
      {},
    ])
    assert.deepEqual(notifications, [['REGISTER', instance.config]])
  })

  test('sets CardDAV type and replaces invalid targets with an empty list', () => {
    const config = {
      servers: [{ accountType: 'carddav', targets: 'Contacts' }],
    }

    startModule(config)

    assert.equal(config.servers[0].defaultAccountType, 'carddav')
    assert.equal(config.servers[0].expand, false)
    assert.deepEqual(config.servers[0].targets, [])
  })

  test('refreshes only calendar instances using the updated local feed', (t) => {
    t.after(restoreGlobals)
    global.location = { origin: 'https://mirror.example.test' }
    global.config = { port: 8081, basePath: '/mirror/' }
    const proxyUrl = 'https://mirror.example.test/mirror/CALDAV/Family.ics'
    const loopbackUrl = 'http://localhost:8081/CALDAV/Family.ics'
    const calls = []
    const calendar = (identifier, urls) => ({
      name: 'calendar',
      config: { calendars: urls.map(url => ({ url })) },
      notificationReceived: (event, payload) => calls.push([identifier, event, payload.url]),
    })
    global.MM = {
      getModules: () => [
        calendar('proxy', [proxyUrl, proxyUrl]),
        calendar('loopback', [loopbackUrl]),
        calendar('other', [
          'https://other.example.test/mirror/CALDAV/Family.ics',
          'https://mirror.example.test/mirror/CALDAV/Work.ics',
          'https://mirror.example.test/other/CALDAV/Family.ics',
          'http://localhost:8080/CALDAV/Family.ics',
          'invalid-url',
        ]),
        { name: 'clock', config: {} },
      ],
    }
    const { instance, notifications } = startModule({ servers: [] })
    notifications.length = 0

    caldavModule.socketNotificationReceived.call(instance, 'CALENDAR_UPDATED', {
      fileName: 'Family.ics',
    })

    assert.deepEqual(notifications, [])
    assert.deepEqual(calls, [
      ['proxy', 'FETCH_CALENDAR', proxyUrl],
      ['loopback', 'FETCH_CALENDAR', loopbackUrl],
    ])
  })
})
