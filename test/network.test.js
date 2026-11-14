const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { createRequire } = require('node:module');
const { Server } = require('socket.io');

// The shipped browser bundle needs XMLHttpRequest to exercise real HTTP polling in Node.
global.XMLHttpRequest = class {
  constructor() { this.withCredentials = false; this.headers = {}; this.controller = new AbortController(); }
  open(method, url) { this.method = method; this.url = url; this.readyState = 1; }
  setRequestHeader(key, value) { this.headers[key] = value; }
  getAllResponseHeaders() { return ''; }
  send(body) {
    fetch(this.url, { method: this.method, headers: this.headers, body: body || undefined, signal: this.controller.signal })
      .then(async (res) => {
        this.status = res.status; this.responseText = await res.text(); this.readyState = 4;
        if (this.onreadystatechange) this.onreadystatechange();
      }).catch(() => {
        if (this.aborted) return;
        this.status = 0; this.readyState = 4;
        if (this.onreadystatechange) this.onreadystatechange();
      });
  }
  abort() { this.aborted = true; this.controller.abort(); }
};
const socketRequire = createRequire(require.resolve('socket.io'));
const engineRequire = createRequire(socketRequire.resolve('engine.io'));
global.WebSocket ||= engineRequire('ws');
const io = require(path.join(path.dirname(require.resolve('socket.io')), '..', 'client-dist', 'socket.io.js'));
const source = fs.readFileSync(path.join(__dirname, '..', 'client/network/socket.js'), 'utf8');

function network(pathname, createSocket) {
  const context = { window: { location: { pathname } }, io: createSocket, console: { log() {}, error() {} } };
  vm.runInNewContext(source, context);
  return context.window.network;
}

for (const pathname of ['/', '/index.html', '/jam/', '/games/jam/', '/games/jam/index.html']) {
  test('socket path follows the full page directory: ' + pathname, () => {
    const net = network(pathname, (opts) => ({ opts, on() {} }));
    net.connect();
    const directory = pathname.slice(0, pathname.lastIndexOf('/'));
    assert.equal(net.socket.opts.path, directory + '/socket.io');
  });
}

test('the actual client falls back to polling when the server rejects WebSocket', async (t) => {
  const server = http.createServer();
  const sio = new Server(server, { transports: ['polling'] });
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await new Promise((resolve) => sio.close(resolve));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const net = network('/', (opts) => {
    const socket = io(url, { ...opts, forceNew: true, reconnection: false, timeout: 2000 });
    sockets.push(socket);
    return socket;
  });
  await net.connect();
  assert.equal(net.socket.connected, true);
  assert.equal(net.socket.io.engine.transport.name, 'polling');
});
