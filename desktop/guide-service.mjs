import { app, BrowserWindow, dialog, ipcMain, screen } from "electron";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { windowAppearanceOptions } from "./window-appearance.mjs";
import { randomUUID } from "node:crypto";
import { fitWindowBounds } from "./display-policy.mjs";

const origin = "app://paritone";
export const validGuideCommand = (c) => {
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  if (
    [
      "generate",
      "cancel",
      "refresh",
      "export-lut",
      "save",
      "attach",
      "legacy",
      "refine",
      "discard-import",
    ].includes(c.type)
  )
    return true;
  if (["view", "copy"].includes(c.type))
    return (
      c.layerId === null ||
      (typeof c.layerId === "string" && c.layerId.length < 200)
    );
  if (["complete", "skip"].includes(c.type))
    return typeof c.layerId === "string" && c.layerId.length < 200;
  if (["adopt-preview", "confirm-import"].includes(c.type))
    return typeof c.key === "string" && c.key.length <= 36;
  if (c.type === "mode") return c.mode === "brief" || c.mode === "detailed";
  if (c.type === "scroll")
    return (
      Number.isFinite(c.scrollTop) && c.scrollTop >= 0 && c.scrollTop < 1e7
    );
  return (
    c.type === "import" &&
    c.bytes instanceof ArrayBuffer &&
    c.bytes.byteLength > 0 &&
    c.bytes.byteLength <= 512 * 1024 * 1024 &&
    typeof c.name === "string" &&
    c.name.length < 1024
  );
};
export function installGuideService(directory, zoomService) {
  const disabled = process.env.PARITONE_GUIDE_DISABLED === "1";
  let owner = null,
    guide = null,
    snapshot = null,
    currentToken = "",
    boundsTimer = null;
  const flushes = new Map(),
    captures = new Map(),
    file = join(app.getPath("userData"), "guide-window.json");
  let saved = { pinned: false };
  try {
    const s = JSON.parse(readFileSync(file, "utf8"));
    saved = { ...s, pinned: s.pinned === true };
  } catch {}
  const source = (event, window, path) => {
    if (
      !window ||
      window.isDestroyed() ||
      event.sender !== window.webContents ||
      event.senderFrame !== event.sender.mainFrame
    )
      return false;
    try {
      const u = new URL(event.senderFrame.url);
      return (
        u.protocol === "app:" && u.host === "paritone" && u.pathname === path
      );
    } catch {
      return false;
    }
  };
  const send = () => {
    if (guide && !guide.isDestroyed() && snapshot)
      guide.webContents.send("paritone:guide-snapshot", {
        ...snapshot,
        pinned: saved.pinned,
        readOnly: snapshot.projectToken !== currentToken || snapshot.readOnly,
      });
  };
  const persist = () => {
    if (!guide || guide.isDestroyed()) return;
    saved = { ...guide.getNormalBounds(), pinned: guide.isAlwaysOnTop() };
    try {
      writeFileSync(file + ".tmp", JSON.stringify(saved));
      renameSync(file + ".tmp", file);
    } catch (e) {
      console.warn("Guide window preference save failed", e.message);
    }
  };
  const capturePosition = () =>
    new Promise((resolve) => {
      if (!guide || guide.isDestroyed()) {
        resolve();
        return;
      }
      const id = randomUUID(),
        timer = setTimeout(() => {
          captures.delete(id);
          resolve();
        }, 1000);
      captures.set(id, () => {
        clearTimeout(timer);
        resolve();
      });
      guide.webContents.send("paritone:guide-capture", id);
    });
  const draftRequest = (action, token) => new Promise(resolve => {
    if (!owner || owner.isDestroyed()) return resolve({status:'failed'});
    const id=randomUUID(), contents=owner.webContents;
    const finish=result=>{clearTimeout(timer);flushes.delete(id);resolve(result);};
    const timer=setTimeout(()=>{
      if(!contents.isDestroyed())contents.send('paritone:guide-flush-cancel',id);
      finish({status:'timeout'});
    },5000);
    flushes.set(id,result=>finish(action==='status'
      ? (result.status==='dirty'||result.status==='clean'?result:{status:'failed'})
      : {status:result.status==='ok'?'ok':'failed'}));
    contents.send('paritone:guide-flush',{id,action,token});
  });
  function guardClose(window,before=()=>{}) {
    let allow=false, pending=false;
    window.on('close',event=>{
      if (allow) { allow=false; return; }
      event.preventDefault();
      if (pending) return;
      pending=true;
      void (async()=>{
        before(); await capturePosition();
        while (!window.isDestroyed()) {
          const main=window===owner;
          let result=await draftRequest(main?'status':'flush');
          let action=main?'status':'flush';
          if (main && result.status==='dirty') {
            const {response}=await dialog.showMessageBox(window,{
              type:'question',title:'保留当前创作？',message:'当前项目有未保存的修改。',
              buttons:['继续编辑','保留恢复草稿并退出','放弃修改并离开'],defaultId:0,cancelId:0,
            });
            if(response!==1&&response!==2)return;
            action=response===1?'save':'discard';
            result=await draftRequest(action,result.token);
          }
          if (result.status!=='ok' && result.status!=='clean') {
            const operation=action==='discard'?'清理草稿':action==='status'?'确认项目状态':'保存草稿';
            if(window.isDestroyed())return;
            const {response}=await dialog.showMessageBox(window,{
              type:'warning',title:'无法关闭窗口',message:operation+(result.status==='timeout'?'未及时完成。':'失败。'),
              buttons:['继续编辑','重试'],defaultId:0,cancelId:0,
            });
            if(response===1)continue;
            return;
          }
          if (!window.isDestroyed()) {
            allow=true; window.close();
          }
          return;
        }
      })().catch(e=>console.error('窗口关闭失败',e)).finally(()=>{pending=false;});
    });
  }
  const open = () => {
    if (guide && !guide.isDestroyed()) {
      if (guide.isMinimized()) guide.restore();
      guide.show();
      guide.focus();
      return;
    }
    const anchor =
      Number.isFinite(saved.x) && Number.isFinite(saved.y)
        ? { x: saved.x, y: saved.y }
        : owner.getBounds();
    const area = screen.getDisplayMatching({
      ...anchor,
      width: 440,
      height: 720,
    }).workArea;
    const bounds = fitWindowBounds(saved, area);
    guide = new BrowserWindow({
      ...bounds,
      minWidth: 360,
      minHeight: 420,
      show: false,
      title: "PARITONE · 图层操作指南",
      icon: join(directory, "..", "dist", "icons", process.platform === "win32" ? "app.ico" : "icon-512.png"),
      autoHideMenuBar: true,
      ...windowAppearanceOptions(),
      alwaysOnTop: saved.pinned,
      webPreferences: {
        preload: join(directory, "preload.cjs"),
        contextIsolation: true,
        zoomMode: "isolated",
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });
    const window = guide;
    zoomService?.attach(window, "guide");
    window.setMenuBarVisibility(false);
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event, url) => {
      if (url !== `${origin}/guide.html`) event.preventDefault();
    });
    window.webContents.on("did-finish-load", send);
    window.once("ready-to-show", () => {
      if (!window.isDestroyed()) window.show();
    });
    window.on("move", () => {
      clearTimeout(boundsTimer);
      boundsTimer = setTimeout(persist, 250);
    });
    window.on("resize", () => {
      clearTimeout(boundsTimer);
      boundsTimer = setTimeout(persist, 250);
    });
    guardClose(window, persist);
    window.on("closed", () => {
      clearTimeout(boundsTimer);
      if (guide === window) guide = null;
    });
    void window.loadURL(`${origin}/guide.html`);
  };
  ipcMain.handle("paritone:guide-open", (event) => {
    if (!source(event, owner, "/index.html"))
      throw new Error("不允许的指南窗口来源");
    open();
    return { disabled };
  });
  ipcMain.handle("paritone:guide-get", (event) => {
    if (!source(event, guide, "/guide.html"))
      throw new Error("不允许的指南读取来源");
    return snapshot ? { ...snapshot, pinned: saved.pinned } : null;
  });
  ipcMain.handle("paritone:guide-publish", (event, value, token) => {
    if (
      !source(event, owner, "/index.html") ||
      !value ||
      typeof value.projectToken !== "string" ||
      typeof token !== "string" ||
      value.projectToken.length > 128 ||
      token.length > 128
    )
      throw new Error("不允许的指南状态来源");
    snapshot = { ...value, disabled };
    currentToken = token;
    send();
  });
  ipcMain.handle("paritone:guide-command", (event, value) => {
    if (
      !source(event, guide, "/guide.html") ||
      !snapshot ||
      !value ||
      value.projectToken !== snapshot.projectToken ||
      value.recipeId !== (snapshot.guide?.recipe.id ?? null) ||
      !validGuideCommand(value.command)
    )
      throw new Error("无效或已过期的指南命令");
    if (
      value.command.type !== "attach" &&
      (snapshot.projectToken !== currentToken || snapshot.readOnly)
    )
      return;
    if (owner && !owner.isDestroyed())
      owner.webContents.send("paritone:guide-command", value);
  });
  ipcMain.handle("paritone:guide-pin", (event, value) => {
    if (!source(event, guide, "/guide.html") || typeof value !== "boolean")
      throw new Error("无效的置顶设置");
    guide.setAlwaysOnTop(value);
    persist();
    return guide.isAlwaysOnTop();
  });
  ipcMain.handle("paritone:guide-back", (event) => {
    if (!source(event, guide, "/guide.html")) throw new Error("无效的指南窗口来源");
    if (!owner || owner.isDestroyed()) return;
    guide.hide();
    if (owner.isMinimized()) owner.restore();
    owner.show();
    owner.focus();
  });
  ipcMain.on("paritone:guide-flushed", (event, id, result) => {
    if (source(event, owner, "/index.html")) {
      const status=result?.status;
      flushes.get(id)?.(status==='dirty'&&typeof result.token==='string'&&/^\d+:\d+$/.test(result.token)
        ? {status,token:result.token} : {status:['ok','clean'].includes(status)?status:'failed'});
    }
  });
  ipcMain.on("paritone:guide-position", (event, id, value) => {
    if (!source(event, guide, "/guide.html") || !captures.has(id)) return;
    if (
      snapshot &&
      !snapshot.readOnly &&
      snapshot.projectToken === currentToken &&
      value?.projectToken === currentToken &&
      value.recipeId === (snapshot.guide?.recipe.id ?? null) &&
      value.command?.type === "scroll" &&
      validGuideCommand(value.command) &&
      owner &&
      !owner.isDestroyed()
    )
      owner.webContents.send("paritone:guide-command", value);
    captures.get(id)();
    captures.delete(id);
  });
  return {
    attachOwner(window) {
      owner = window;
      guardClose(window);
      window.on("closed", () => {
        if (guide && !guide.isDestroyed()) guide.destroy();
        owner = null;
        snapshot = null;
      });
      window.webContents.on("did-start-loading", () => {
        if (snapshot) {
          snapshot = {
            ...snapshot,
            readOnly: true,
            notice: "主窗口正在重新载入，恢复会话后可继续。",
          };
          send();
        }
      });
    },
  };
}
