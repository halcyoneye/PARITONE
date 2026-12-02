// Electron shell for Paritone · Color Matching OS. The renderer is the untouched web
// build in dist/, served over a secure app:// origin so fetch(), Web Audio and
// localStorage behave exactly as they do in a browser.
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  net,
  protocol,
  session,
  shell,
} from "electron";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
} from "node:fs";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { installImageService } from "./image-service.mjs";
import { installGuideService } from "./guide-service.mjs";
import { installZoomService } from "./zoom-service.mjs";
import { installWindowAppearance, windowAppearanceOptions } from "./window-appearance.mjs";
import { installWindowCaption, useCustomCaption } from "./window-caption.mjs";
import { downloadPresentation } from "./download-presentation.mjs";
import {
  FIRST_PAINT_GRACE_MS,
  LOAD_RETRY_DELAY_MS,
  shouldForceShow,
  shouldReloadRenderer,
  shouldRetryLoad,
  secondInstanceAction,
} from "./window-policy.mjs";

const directory = dirname(fileURLToPath(import.meta.url));
const SCHEME = "app";
// PARITONE uses its own origin and Electron identity; no legacy app storage is consulted.
const HOST = "paritone";
const ENTRY = `${SCHEME}://${HOST}/index.html`;
let guideService;
let zoomService;
let captionService;

app.setName("PARITONE");
app.setAppUserModelId("com.paritone.studio");

const root = resolve(directory, "..");
const typographyMode = process.env.PARITONE_LOCAL_TYPOGRAPHY;
const localTypography = !app.isPackaged && (typographyMode === "1" || typographyMode === "desktop");
const dist = localTypography ? join(root, ".build", "typography-local") : join(root, "dist");
if (localTypography && typographyMode === "1" && !app.commandLine.hasSwitch("user-data-dir")) {
  const profile = join(root, ".build", "typography-profile");
  mkdirSync(profile, { recursive: true });
  app.setPath("userData", profile);
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

/** Resolve a request to a file under dist/, never outside it. */
function fileFor(requestUrl) {
  const url = new URL(requestUrl);
  if (url.host !== HOST) return null;
  const target = normalize(join(dist, decodeURIComponent(url.pathname)));
  if (target !== dist && !target.startsWith(dist + sep)) return null;
  if (existsSync(target) && statSync(target).isDirectory())
    return join(target, "index.html");
  return target;
}

function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "视图",
        submenu: [
          { role: "reload", label: "重新载入" },
          { role: "togglefullscreen", label: "全屏", accelerator: "F11" },
          { label: "自动适应", click: (_, win) => zoomService.menu("auto", win) },
          { label: "实际大小 (100%)", accelerator: "CmdOrCtrl+0", click: (_, win) => zoomService.menu("reset", win) },
          { label: "放大界面", accelerator: "CmdOrCtrl+=", click: (_, win) => zoomService.menu("in", win) },
          { label: "放大界面", accelerator: "CmdOrCtrl+Plus", visible: false, click: (_, win) => zoomService.menu("in", win) },
          { label: "缩小界面", accelerator: "CmdOrCtrl+-", click: (_, win) => zoomService.menu("out", win) },
          { type: "separator" },
          { role: "toggleDevTools", label: "开发者工具" },
        ],
      },
      {
        label: "窗口",
        submenu: [{ role: "minimize" }, { role: "close", label: "关闭" }],
      },
    ]),
  );
}

function handleDownloads() {
  session.defaultSession.on("will-download", (event, item, contents) => {
    const url = item.getURL(), filename = item.getFilename();
    item.once("done", (_event, state) => {
      if (!contents.isDestroyed())
        contents.send("paritone:download", { url, filename, state });
    });
    const owner =
      BrowserWindow.fromWebContents(contents) ??
      BrowserWindow.getFocusedWindow();
    const presentation = downloadPresentation(item.getFilename());
    const chosen = dialog.showSaveDialogSync(owner, {
      title: presentation.title,
      defaultPath: join(app.getPath("documents"), item.getFilename()),
      filters: [
        presentation.filter,
        { name: "全部文件", extensions: ["*"] },
      ],
    });
    if (!chosen) {
      item.cancel();
      return;
    }
    item.setSavePath(chosen);
  });
}

function openExternally(target) {
  const url = new URL(target);
  if (url.protocol === `${SCHEME}:`) {
    const file = fileFor(target);
    if (file && existsSync(file)) void shell.openPath(file);
    return;
  }
  if (url.protocol === "http:" || url.protocol === "https:")
    void shell.openExternal(target);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 540,
    show: false,
    ...windowAppearanceOptions(),
    ...(useCustomCaption ? { frame: false, thickFrame: true } : {}),
    title: "PARITONE · COLOR MATCHING OS",
    icon: join(dist, "icons", process.platform === "win32" ? "app.ico" : "icon-512.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(directory, "preload.cjs"),
      contextIsolation: true,
      zoomMode: "isolated",
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  zoomService.attach(win, "main", false);
  captionService.attach(win);
  win.setMenuBarVisibility(false);
  // backgroundThrottling is disabled for the functional workspace. Publish
  // native visibility explicitly so decorative home drawing can fully stop.
  const publishVisibility = () => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send('paritone:window-visibility', win.isVisible() && !win.isMinimized());
  };
  win.on('show', publishVisibility);
  win.on('hide', publishVisibility);
  win.on('minimize', publishVisibility);
  win.on('restore', publishVisibility);
  win.webContents.on('dom-ready', publishVisibility);
  win.webContents.on('did-finish-load', publishVisibility);
  const syncMinimumContentSize = () => {
    // Electron minimum sizes include the native frame. Reserve that frame so
    // dragging the window cannot shrink the supported content below 960×540.
    const [outerWidth, outerHeight] = win.getSize();
    const [contentWidth, contentHeight] = win.getContentSize();
    win.setMinimumSize(960 + outerWidth - contentWidth, 540 + outerHeight - contentHeight);
  };
  syncMinimumContentSize();
  win.webContents.on("did-finish-load", syncMinimumContentSize);
  // Showing on the first paint is the polite path, but it may never arrive on a slow or
  // driver-troubled machine, so the window is shown anyway after a grace period: a shell
  // that opens late is recoverable, a shell that never opens looks like a broken launcher.
  const openedAt = Date.now();
  let shown = false;
  let paintTimer = null;
  const show = () => {
    if (win.isDestroyed()) return;
    syncMinimumContentSize();
    shown = true;
    if (paintTimer) clearTimeout(paintTimer);
    paintTimer = null;
    win.show();
  };
  win.once("ready-to-show", show);
  paintTimer = setTimeout(() => {
    if (
      !shouldForceShow({
        shown,
        waitingMs: Date.now() - openedAt,
        hasWindow: !win.isDestroyed(),
      })
    )
      return;
    console.log(
      "[paritone] showing the window before its first paint: the renderer never reported ready-to-show",
    );
    show();
  }, FIRST_PAINT_GRACE_MS);
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternally(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(`${SCHEME}://${HOST}/`)) {
      event.preventDefault();
      openExternally(url);
    }
  });
  let loadFailures = 0;
  win.webContents.on(
    "did-fail-load",
    (_event, code, description, url, isMainFrame) => {
      console.error(`[paritone] load failed ${code} ${description} ${url}`);
      if (!shouldRetryLoad({ failures: loadFailures, isMainFrame, code }))
        return;
      loadFailures += 1;
      // The retry must not run through a window that was closed in the meantime.
      setTimeout(() => {
        if (!win.isDestroyed()) void win.loadURL(ENTRY);
      }, LOAD_RETRY_DELAY_MS);
    },
  );
  let rendererDeaths = 0;
  win.webContents.on("render-process-gone", (_event, details) => {
    console.error(`[paritone] renderer gone: ${details.reason}`);
    // A dead renderer is otherwise a blank window the reader has to reload by hand, which on
    // a weak machine looks exactly like the application having crashed for good.
    if (
      !shouldReloadRenderer({
        reason: details.reason,
        attempts: rendererDeaths,
      })
    )
      return;
    rendererDeaths += 1;
    if (!win.isDestroyed()) win.reload();
  });
  void win.loadURL(ENTRY);
  guideService?.attachOwner(win);
  return win;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const [win] = BrowserWindow.getAllWindows();
    const action = secondInstanceAction(Boolean(win));
    if (action === "focus" && win) {
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
      return;
    }
    // The first copy holds the lock but has no window of its own, so this launch opens one
    // instead of quietly exiting: otherwise double-clicking the launcher does nothing.
    createWindow();
  });
  app.whenReady().then(() => {
    installImageService();
    installWindowAppearance(`${SCHEME}://${HOST}`);
    captionService = installWindowCaption(ENTRY);
    zoomService = installZoomService(`${SCHEME}://${HOST}`);
    guideService=installGuideService(directory, zoomService);
    protocol.handle(SCHEME, (request) => {
      const file = fileFor(request.url);
      if (!file || !existsSync(file))
        return new Response("Not Found", { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
    handleDownloads();
    buildMenu();
    createWindow();
    app.on("activate", () => {
      if (!BrowserWindow.getAllWindows().length) createWindow();
    });
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
