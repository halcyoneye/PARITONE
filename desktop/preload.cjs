// Sandboxed renderer receives only the desktop marker and the narrow image/task IPC.
const { contextBridge, ipcRenderer } = require("electron");
const guideWindow = location.pathname === "/guide.html";
// Subscribe before application modules load: ready-to-show can precede them.
let windowVisible = false;
ipcRenderer.on('paritone:window-visibility', (_event, visible) => { windowVisible = visible; });
const listen = (channel, callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};
const draftRequests = new Map();
if (!guideWindow) ipcRenderer.on('paritone:guide-flush-cancel',(_event,id)=>draftRequests.get(id)?.abort());
const guide = {
  open: () => ipcRenderer.invoke("paritone:guide-open"),
  getSnapshot: () => ipcRenderer.invoke("paritone:guide-get"),
  publish: (snapshot, token) =>
    ipcRenderer.invoke("paritone:guide-publish", snapshot, token),
  command: (envelope) => ipcRenderer.invoke("paritone:guide-command", envelope),
  pin: (value) => ipcRenderer.invoke("paritone:guide-pin", value),
  back: () => ipcRenderer.invoke("paritone:guide-back"),
  onSnapshot: (callback) => listen("paritone:guide-snapshot", callback),
  onCapture: (callback) =>
    listen("paritone:guide-capture", (id) =>
      ipcRenderer.send("paritone:guide-position", id, callback()),
    ),
  onCommand: (callback) => listen("paritone:guide-command", callback),
  onFlush: (callback) =>
    listen("paritone:guide-flush", async ({id,action,token}) => {
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),5000);
      draftRequests.set(id,controller);
      try {
        const result=await callback(action,token,()=>controller.signal.aborted,
          (cancel)=>controller.signal.addEventListener('abort',cancel,{once:true}));
        if(!controller.signal.aborted)ipcRenderer.send("paritone:guide-flushed", id, result);
      } catch (error) {
        console.error("Guide draft flush failed", error);
        if(!controller.signal.aborted)ipcRenderer.send("paritone:guide-flushed", id, {status:'failed'});
      } finally {
        clearTimeout(timeout);
        draftRequests.delete(id);
      }
    }),
};

if (!guideWindow) {
  const pointers = new Set();
  const report = () => ipcRenderer.send("paritone:zoom-busy", pointers.size > 0);
  addEventListener("pointerdown", (event) => {
    if (!event.isTrusted || !event.target.closest?.('input[type="range"], #photo-stage, .viewer-stage, .belt, canvas')) return;
    pointers.add(event.pointerId);
    report();
  }, true);
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
    addEventListener(name, (event) => { if (pointers.delete(event.pointerId)) report(); }, true);
  addEventListener("blur", () => { if (pointers.size) { pointers.clear(); report(); } });
}

contextBridge.exposeInMainWorld("paritoneDesktopHost", {
  desktop: true,
  version: process.versions.electron,
  setWindowAppearance: (appearance) => ipcRenderer.send("paritone:window-appearance", appearance),
  guide: guideWindow
    ? {
        getSnapshot: guide.getSnapshot,
        command: guide.command,
        pin: guide.pin,
        back: guide.back,
        onSnapshot: guide.onSnapshot,
        onCapture: guide.onCapture,
      }
    : {
        open: guide.open,
        publish: guide.publish,
        onCommand: guide.onCommand,
        onFlush: guide.onFlush,
      },
  ...(!guideWindow
    ? {
        ...(process.platform === "win32" ? { caption: {
          getState: () => ipcRenderer.invoke("paritone:caption-state"),
          run: (command) => ipcRenderer.send("paritone:caption-run", command),
          reportRect: (rect) => ipcRenderer.send("paritone:caption-rect", rect),
          onState: (callback) => listen("paritone:caption-state", callback),
          onVisual: (callback) => listen("paritone:caption-visual", callback),
        } } : {}),
        setInterfaceZoom: (value) => ipcRenderer.invoke("paritone:zoom-preference", value),
        onInterfaceZoom: (callback) => listen("paritone:zoom-state", callback),
        onInterfaceZoomIntent: (callback) => listen("paritone:zoom-intent", callback),
        onWindowVisibility: (callback) => listen('paritone:window-visibility', callback),
        isWindowVisible: () => windowVisible,
        onDownload: (callback) => listen("paritone:download", callback),
        image: (request) => ipcRenderer.invoke("paritone:image", request),
        onProgress: (callback) => {
          const listener = (_event, value) => callback(value);
          ipcRenderer.on("paritone:progress", listener);
          return () => {
            ipcRenderer.removeListener("paritone:progress", listener);
          };
        },
        onTasks: (callback) => {
          const listener = (_event, value) => callback(value);
          ipcRenderer.on("paritone:tasks", listener);
          return () => {
            ipcRenderer.removeListener("paritone:tasks", listener);
          };
        },
      }
    : {}),
});
