const { contextBridge, ipcRenderer } = require('electron');

// Map original listener -> wrapped IPC listener so removeListener can detach correctly.
// (ipcRenderer.on receives a wrapper that strips the Event; removeListener must use that same wrapper.)
const listenerWrappers = new WeakMap();

function getWrapper(channel, func) {
  let byChannel = listenerWrappers.get(func);
  if (!byChannel) {
    byChannel = new Map();
    listenerWrappers.set(func, byChannel);
  }
  let wrapper = byChannel.get(channel);
  if (!wrapper) {
    wrapper = (event, ...args) => func(...args);
    byChannel.set(channel, wrapper);
  }
  return wrapper;
}

function takeWrapper(channel, func) {
  const byChannel = listenerWrappers.get(func);
  if (!byChannel) return null;
  const wrapper = byChannel.get(channel) || null;
  if (wrapper) {
    byChannel.delete(channel);
  }
  return wrapper;
}

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electron', {
  ipcRenderer: {
    send: (channel, data) => {
      // Whitelist channels
      const validChannels = ['cart-updated', 'request-cart-state', 'app-closing', 'app-minimize', 'toggle-fullscreen'];
      if (validChannels.includes(channel)) {
        ipcRenderer.send(channel, data);
      }
    },
    on: (channel, func) => {
      const validChannels = ['cart-updated', 'app-closing', 'fullscreen-exited', 'backend-status'];
      if (validChannels.includes(channel)) {
        const wrapper = getWrapper(channel, func);
        ipcRenderer.on(channel, wrapper);
      }
    },
    removeListener: (channel, func) => {
      const validChannels = ['cart-updated', 'app-closing', 'fullscreen-exited', 'backend-status'];
      if (validChannels.includes(channel)) {
        const wrapper = takeWrapper(channel, func);
        if (wrapper) {
          ipcRenderer.removeListener(channel, wrapper);
        }
      }
    },
    invoke: (channel, ...args) => {
      // Whitelist channels for invoke
      const validChannels = ['open-till', 'get-printers', 'print-receipt-raw', 'test-print', 'print-silent'];
      if (validChannels.includes(channel)) {
        return ipcRenderer.invoke(channel, ...args);
      }
      return Promise.reject(new Error(`Invalid channel: ${channel}`));
    }
  }
});
