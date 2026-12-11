const path = require('path')
const { hash } = require('node:crypto')
const existsSync = require('fs').existsSync
const envPath = path.resolve(__dirname, '.env')
if (existsSync(envPath)) process.loadEnvFile(envPath)
const { DAVClient } = require('tsdav')
const vCard = require('vcard-parser')
const fs = require('fs').promises
const createReadStream = require('fs').createReadStream

const NodeHelper = require('node_helper')
const requiredOAuthCredentials = [ 'username', 'refreshToken', 'clientId', 'clientSecret', 'tokenUrl' ]

class Fetcher {
  constructor(options, notifyUpdated) {
    const prefix = options.envPrefix || ''
    const credentials = Object.entries(process.env).reduce((res, [ key, value ]) => {
      if (key?.startsWith(prefix)) {
        res[ key.slice(prefix.length) ] = value
      }
      return res
    }, {})

    this.options = { ...options, credentials }
    this.notifyUpdated = notifyUpdated
    this.timer = null
    try {
      this.work()
    } catch (e) {
      console.error(e)
    }
  }

  async work() {
    clearTimeout(this.timer)
    this.timer = null
    const options = { ...this.options }
    const { serverUrl, credentials, authMethod, defaultAccountType, timeRangeStart, timeRangeEnd, expand, useMultiGet, targets, envPrefix } = options
    console.log(`[CALDAV] Fetching ${envPrefix} : ${defaultAccountType} ...`)

    const client = new DAVClient({
      serverUrl,
      credentials,
      authMethod,
      defaultAccountType,
      expand,
      useMultiGet,
    })

    const dateFormat = (dt) => {
      return `${dt.getUTCFullYear()}${(dt.getUTCMonth() + 1).toString().padStart(2, '0')}${dt.getUTCDate().toString().padStart(2, '0')}`
    }

    const convertDate = (str) => {
      let formatted
      if (/^\d{8}$/.test(str)) {
        formatted = str.replace(
          /(\d{4})(\d{2})(\d{2})/,
          '$1-$2-$3'
        )
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        formatted = str
      } else {
        formatted = new Date(str).toISOString().slice(0, 10)
      }
      return formatted
    }

    const saveIcs = async (fileId, vevents) => {
      const buildVcalendar = (vevents) => {
        const eventLines = vevents.replace(/(?:\r\n|\n)+$/, '')
        const lines = [
          'BEGIN:VCALENDAR',
          'PRODID:-//github.com/MMRIZE/MMM-CalDAV',
          'VERSION:2.0',
        ]
        if (eventLines) lines.push(eventLines)
        lines.push('END:VCALENDAR', '')
        return lines.join('\r\n')
      }
      const fileCoded = encodeURIComponent(fileId || 'untitled')
      const fileName = encodeURI(envPrefix + (fileCoded).replace(/[^\w\s]/g, '_') + '.ics')
      const filePath = path.resolve(__dirname, 'service', '.' + fileName)
      const content = buildVcalendar(vevents)
      let previousContent
      try {
        previousContent = await fs.readFile(filePath, 'utf8')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      if (previousContent === content) return

      await fs.writeFile(filePath, content)
      console.log(`[CALDAV] File: ${fileName} is refreshed.`)
      this.notifyUpdated({ fileName })
    }

    const inTargets = (dispName, targets) => {
      if (Array.isArray(targets) && targets.length > 0) {
        return targets.some(c => c.displayName === dispName)
      } else {
        return true
      }
    }

    try {
      if (authMethod === 'Oauth') {
        const missingCredentials = requiredOAuthCredentials.filter(key => !credentials[key]?.trim())
        if (missingCredentials.length > 0) {
          const envKeys = missingCredentials.map(key => `${envPrefix || ''}${key}`)
          throw new Error(`Missing OAuth credentials: ${envKeys.join(', ')}. Check envPrefix and .env key names.`)
        }
      }
      await client.login()
      if (defaultAccountType === 'carddav') { //carddav
        const fetchedAddressBooks = await client.fetchAddressBooks()
        for (const addressBook of fetchedAddressBooks) {
          //console.log(addressBook) /* To help to gather addressBook info, especially displayName */
          if (!inTargets(addressBook.displayName, targets)) continue
          const birthdays = []
          const vcards = await client.fetchVCards({
            addressBook,
          })
          for (const vcard of vcards) {
            // console.log(vcard) /* To help to gather vcard info, especially data */
            const card = vCard.parse(vcard.data.toString())
            const birthday = card?.bday?.[0]?.value ?? false
            if (birthday) {
              const uid = card?.uid?.[ 0 ]?.value || hash('sha256', vcard.url || vcard.data)
              const bday = new Date(`${convertDate(birthday)}T00:00:00.000Z`)
              const bdayEnd = new Date(Date.UTC(bday.getUTCFullYear(), bday.getUTCMonth(), bday.getUTCDate() + 1))
              const rev = new Date(card?.rev?.[ 0 ]?.value ?? 0)
              const fn = card?.fn?.[ 0 ]?.value ?? card?.n?.[ 0 ]?.value?.join?.(' ') ?? 'Unknown'

              birthdays.push([
                'BEGIN:VEVENT',
                `UID:${uid}`,
                `DTSTAMP:${rev.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`,
                `DTSTART;VALUE=DATE:${dateFormat(bday)}`,
                `DTEND;VALUE=DATE:${dateFormat(bdayEnd)}`,
                `SUMMARY:${fn}`,
                'RRULE:FREQ=YEARLY',
                'END:VEVENT',
              ].join('\r\n'))
            }
          }
          const target = targets.find(c => c.displayName === addressBook.displayName)
          const fileName = target?.icsName || addressBook.displayName || ''
          await saveIcs(fileName, birthdays.join('\r\n'))
        }
      } else { // caldav
        const today = new Date(Date.now())
        const start = new Date(new Date(today.valueOf()).setDate(today.getDate() + timeRangeStart)).toISOString()
        const end = new Date(new Date(today.valueOf()).setDate(today.getDate() + timeRangeEnd)).toISOString()

        const fetchedCalendars = await client.fetchCalendars()
        for (const calendar of fetchedCalendars) {
          if (!inTargets(calendar.displayName, targets)) continue
          const objects = await client.fetchCalendarObjects({
            calendar,
            timeRange: { start, end },
            expand,
            useMultiGet,
          })

          const vevents = objects.reduce((result, { data }) => {
            const txt = data.toString()
            const regex = /BEGIN:VEVENT[\s\S]*?END:VEVENT/gm
            const matches = txt.match(regex)
            if (matches) {
              return result + matches.join('\r\n') + '\r\n'
            } else {
              return result
            }
          }, '')
          const target = targets.find(c => c.displayName === calendar.displayName)
          const fileName = target?.icsName || calendar.displayName || ''
          await saveIcs(fileName, vevents)

        }
      }
    } catch (e) {
      console.log(`[CALDAV] ${options.envPrefix} - Fetch failed. It will retry after updateInterval.`)
      //clearTimeout(this.timer)
      //this.timer = null
      console.error(e)
    } finally {
      this.timer = setTimeout(() => {
        this.work()
      }, options.updateInterval)
    }
  }
}

module.exports = NodeHelper.create({
  start: function () {
    this.config = {}
    this.vevents = ''
    this.timer = null
    this.seed = Math.random()
    this.fetchers = []

    this.expressApp.get('/CALDAV/:file', (req, res) => {
      const requested = req.params.file
      const realFile = '.' + requested
      const auth = req.get('Authorization')
      if (!auth) {
        console.log("[CALDAV] NO AUTH")
        res.set('WWW-Authenticate', 'Basic realm="MMM-CalDAV Service"')
        return res.status(401).send()
      }
      const [ username, password ] = Buffer.from(auth.slice(6), 'base64').toString().split(':')
      if (username !== process.env.CALDAV_SERVICE_USERNAME || password !== process.env.CALDAV_SERVICE_PASSWORD) {
        console.log('[CALDAV] Invalid username or password')
        res.set('WWW-Authenticate', 'Basic realm="MMM-CalDAV Service"')
        return res.status(401).send()
      } else {
        const filePath = path.resolve(__dirname, 'service', realFile)
        if (existsSync(filePath)) {
          createReadStream(filePath).pipe(res)
        } else {
          console.log(`[CALDAV] ${filePath} is not found.`)
          res.status(404).send()
        }
      }
    })
  },

  socketNotificationReceived: function (notification, payload) {
    if (notification === 'REGISTER') {
      const servers = payload.servers || []
      for (const server of servers) {
        this.fetchers.push(new Fetcher(server, (payload) => {
          this.sendSocketNotification('CALENDAR_UPDATED', payload)
        }))
      }
    }
  },
})
