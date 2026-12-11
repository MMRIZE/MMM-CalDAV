/* global MM, Module */
Module.register('MMM-CalDAV', {
  defaults: {
    updateInterval: 15 * 60 * 1000,
    timeRangeStart: -365,
    timeRangeEnd: 365,
    servers: [],
  },


  start: function () {
    const defaultServer = {
      envPrefix: 'DEFAULT_',
      serverUrl: 'https://INVALIDCALDAVSERVER.com',
      authMethod: 'Basic',
      defaultAccountType: 'caldav',
      targets: [],
      timeRangeStart: this.config.timeRangeStart,
      timeRangeEnd: this.config.timeRangeEnd,
      expand: false,
      useMultiGet: true,
      updateInterval: this.config.updateInterval,
      credentials: {},
    }
    this.config.servers = this.config.servers.map((server) => {
      if (server?.accountType === 'carddav') server.defaultAccountType = 'carddav'
      if (!Array.isArray(server.targets)) {
        server.targets = []
      }
      const targets = server.targets.map((target) => {
        if (typeof target === 'string') target = { displayName: target }
        return (typeof target === 'object' && target?.displayName) ? { ...{ icsName: target.displayName }, ...target } : {}
      })
      return { ...defaultServer, ...server, targets }
    })
    this.sendSocketNotification('REGISTER', this.config)
  },

  socketNotificationReceived: function (notification, payload) {
    if (notification !== 'CALENDAR_UPDATED' || !payload?.fileName) return

    const config = globalThis.config ?? {}
    const protocol = config.useHttps ? 'https:' : 'http:'
    const port = String(config.port ?? 8080)
    const localOrigins = new Set([
      globalThis.location.origin,
      ...['localhost', '127.0.0.1', '[::1]'].map(host => new URL(`${protocol}//${host}:${port}`).origin),
    ])
    const feedPath = `/CALDAV/${payload.fileName}`
    const basePath = (config.basePath ?? '/').replace(/\/$/, '')

    for (const calendar of MM.getModules()) {
      if (calendar.name !== 'calendar') continue

      const urls = new Set((calendar.config.calendars ?? []).map(feed => feed.url))
      for (const url of urls) {
        let feedUrl
        try {
          feedUrl = new URL(url)
        } catch {
          continue
        }
        if (localOrigins.has(feedUrl.origin) && (feedUrl.pathname === feedPath || feedUrl.pathname === basePath + feedPath)) {
          calendar.notificationReceived('FETCH_CALENDAR', { url }, this)
        }
      }
    }
  },
})
