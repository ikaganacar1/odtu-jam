class NetworkManager {
  constructor() {
    this.socket = null;
    this.listeners = new Map();
  }

  connect() {
    // Detect base path from current URL for subpath deployments
    var base = window.location.pathname.split('/').slice(0, -1).filter(Boolean);
    var socketPath = (base.length ? '/' + base[0] : '') + '/socket.io';
    this.socket = io({ path: socketPath, transports: ['websocket', 'polling'] });
    // attach handlers registered with on() before the socket existed
    for (const [event, callbacks] of this.listeners) {
      for (const cb of callbacks) this.socket.on(event, cb);
    }
    return new Promise((resolve, reject) => {
      this.socket.on('connect', () => {
        console.log('Connected:', this.socket.id);
        resolve(this.socket.id);
      });
      this.socket.on('connect_error', (err) => {
        console.error('Socket connect error:', err.message);
        reject(err);
      });
    });
  }

  on(event, callback) {
    if (this.socket) {
      this.socket.on(event, callback);
    } else {
      // remember it; connect() attaches it once the socket exists
      if (!this.listeners.has(event)) this.listeners.set(event, []);
      this.listeners.get(event).push(callback);
    }
  }

  emit(event, data) {
    if (this.socket) {
      this.socket.emit(event, data);
    }
  }

  get id() {
    return this.socket?.id;
  }
}

window.network = new NetworkManager();
