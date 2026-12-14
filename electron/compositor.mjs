/**
 * Wait for a compositing manager before the first window exists.
 *
 * The overlay is nothing but a card: the window is transparent and the desktop
 * behind it must stay exactly as bright as it was. Chromium hands a transparent
 * window an ARGB visual only while a compositing manager owns the
 * `_NET_WM_CM_S<screen>` selection, and it asks that question once, when it
 * builds the visuals for its first window. Pm2 resurrects vocab at login, a
 * moment before Cinnamon's Muffin has connected to X, so that first window came
 * out opaque — a 24-bit visual with no alpha at all, painting the whole screen
 * black around the card. Nothing in the page can fix that afterwards: the window
 * has to be created after the compositor is there.
 *
 * The question goes to the X server directly. No helper binary can answer it:
 * `xprop` reads window properties and a selection is not one (which is why a
 * bare `xprop -root _NET_WM_CM_S0` claims no compositor on a perfectly
 * composited desktop), and `xclip` would ask for the selection's contents
 * instead of its owner. The X protocol knows both.
 */
import { connect } from 'node:net'

/** `InternAtom`: name a selection, `GetSelectionOwner`: who holds it. */
const INTERN_ATOM = 16
const GET_SELECTION_OWNER = 23

/** A reply to either request is a fixed 32 bytes; the atom or owner is at 8. */
const REPLY_BYTES = 32

/** How long one X connection may stall before it is given up on. */
const CONNECTION_TIMEOUT_MS = 3000

/** How often the compositor's arrival is checked while waiting. */
const POLL_MS = 250

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * The local socket and screen of a `$DISPLAY` such as `:0` or `:0.0`. A remote
 * display has no socket here, and nothing is worth waiting for blind.
 */
function localDisplay(display) {
  const match = /^:(\d+)(?:\.(\d+))?$/.exec(display.trim())
  if (match === null) return null
  return { path: `/tmp/.X11-unix/X${match[1]}`, screen: Number(match[2] ?? 0) }
}

/**
 * A pull reader over the socket: whole packets, however they arrive. A closed
 * or failed connection becomes an error at the next read rather than a hang.
 */
function packetReader(socket) {
  let buffered = Buffer.alloc(0)
  let wake = null
  let failure = null

  const settle = (error) => {
    failure = error
    wake?.()
    wake = null
  }

  socket.on('data', (chunk) => {
    buffered = Buffer.concat([buffered, chunk])
    wake?.()
    wake = null
  })
  socket.on('error', settle)
  socket.on('close', () => settle(new Error('the X connection closed')))

  return async (length) => {
    while (buffered.length < length) {
      if (failure !== null) throw failure
      await new Promise((resolve) => {
        wake = resolve
      })
    }
    if (failure !== null) throw failure
    const packet = buffered.subarray(0, length)
    buffered = buffered.subarray(length)
    return packet
  }
}

/** The X connection setup: byte order, protocol version, and no authorization. */
async function handshake(socket, read) {
  const request = Buffer.alloc(12)
  request.write('l', 0, 'latin1')
  request.writeUInt16LE(11, 2)
  socket.write(request)

  const header = await read(8)
  if (header[0] !== 1) throw new Error('the X server refused the connection')
  // Vendor string, pixmap formats and screens follow; they are not wanted, but
  // they must leave the stream before the next reply.
  const extra = header.readUInt16LE(6) * 4
  if (extra > 0) await read(extra)
}

async function internAtom(socket, read, name) {
  const bytes = Buffer.from(name, 'latin1')
  const padded = (bytes.length + 3) & ~3
  const request = Buffer.alloc(8 + padded)
  request[0] = INTERN_ATOM
  // A request's length field counts its whole 4-byte-aligned size, header word
  // included — not what follows the field, as the name suggests.
  request.writeUInt16LE((8 + padded) / 4, 2)
  request.writeUInt16LE(bytes.length, 4)
  bytes.copy(request, 8)
  socket.write(request)

  const reply = await read(REPLY_BYTES)
  if (reply[0] !== 1) throw new Error('the X server refused an atom')
  return reply.readUInt32LE(8)
}

async function selectionOwner(socket, read, atom) {
  const request = Buffer.alloc(8)
  request[0] = GET_SELECTION_OWNER
  request.writeUInt16LE(2, 2)
  request.writeUInt32LE(atom, 4)
  socket.write(request)

  const reply = await read(REPLY_BYTES)
  if (reply[0] !== 1) throw new Error('the X server refused a selection query')
  return reply.readUInt32LE(8)
}

/** The window holding `_NET_WM_CM_<screen>`: 0 when no compositor has started. */
async function compositorOwner(display) {
  const socket = connect(display.path)
  try {
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve)
      socket.once('error', reject)
    })
    socket.setTimeout(CONNECTION_TIMEOUT_MS, () => {
      socket.destroy(new Error('the X server did not answer'))
    })

    const read = packetReader(socket)
    await handshake(socket, read)
    const atom = await internAtom(socket, read, `_NET_WM_CM_S${display.screen}`)
    // An atom nobody has ever interned belongs to no one.
    if (atom === 0) return 0
    return await selectionOwner(socket, read, atom)
  } finally {
    socket.destroy()
  }
}

/**
 * Resolve once a compositing manager has claimed the screen, or after
 * `timeoutMs` without one. `true` means the window about to be created can be
 * transparent; `false` means it will be opaque, and the caller says so loudly
 * instead of covering the screen in black without a word.
 */
export async function waitForCompositor(timeoutMs = 10_000) {
  const value = process.env.DISPLAY
  if (process.platform !== 'linux' || value === undefined) return true
  const display = localDisplay(value)
  if (display === null) return true

  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      if ((await compositorOwner(display)) !== 0) return true
    } catch {
      // X may not be listening yet, or a query may have been cut short; both
      // are worth another attempt until the deadline.
    }
    if (Date.now() >= deadline) return false
    await delay(POLL_MS)
  }
}
