const { app, BrowserWindow, dialog, shell } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");

const PREFERRED_PORT = Number(process.env.HIMGIRI_DESKTOP_PORT || 41735);
const DIST_DIR = path.resolve(__dirname, "..", "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

let staticServer;
let appOrigin = "";

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
        let relPath = decodeURIComponent(reqUrl.pathname || "/");
        if (relPath === "/") relPath = "/index.html";

        const normalized = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
        let targetPath = path.resolve(DIST_DIR, `.${path.sep}${normalized}`);

        if (!targetPath.startsWith(DIST_DIR)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }

        let stat = null;
        try {
          stat = await fsp.stat(targetPath);
        } catch {
          stat = null;
        }

        // SPA fallback for BrowserRouter routes
        if (!stat || stat.isDirectory()) {
          targetPath = path.join(DIST_DIR, "index.html");
        }

        const ext = path.extname(targetPath).toLowerCase();
        const contentType = MIME_TYPES[ext] || "application/octet-stream";
        const data = await fsp.readFile(targetPath);

        res.writeHead(200, {
          "Content-Type": contentType,
          "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
        });
        res.end(data);
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(err instanceof Error ? err.message : "Failed to load desktop assets");
      }
    });

    server.on("error", (err) => {
      if (err && err.code === "EADDRINUSE") {
        server.listen(0, "127.0.0.1");
      } else {
        reject(err);
      }
    });

    server.on("listening", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        staticServer = server;
        appOrigin = `http://127.0.0.1:${addr.port}`;
        resolve(appOrigin);
      }
    });

    server.listen(PREFERRED_PORT, "127.0.0.1");
  });
}

function stopStaticServer() {
  if (staticServer) {
    staticServer.close();
    staticServer = undefined;
  }
}

function createWindow() {
  const distIcon = path.join(DIST_DIR, "icons", "icon-512x512.png");
  const publicIcon = path.join(__dirname, "..", "public", "icons", "icon-512x512.png");
  const iconPath = fs.existsSync(distIcon) ? distIcon : publicIcon;

  const win = new BrowserWindow({
    width: 1380,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#f8f9fa",
    title: "Himgiri Biller — GST Invoicing & B2B Network",
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(appOrigin)) {
      return { action: "allow" };
    }
    void shell.openExternal(url);
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(appOrigin)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  void win.loadURL(appOrigin);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const existing = BrowserWindow.getAllWindows()[0];
    if (existing) {
      if (existing.isMinimized()) existing.restore();
      existing.focus();
    }
  });

  app.whenReady().then(async () => {
    if (!fs.existsSync(path.join(DIST_DIR, "index.html"))) {
      dialog.showErrorBox(
        "Himgiri Biller",
        "Frontend build artifacts (dist/index.html) were not found."
      );
      app.quit();
      return;
    }

    await startStaticServer();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on("window-all-closed", () => {
  stopStaticServer();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", stopStaticServer);

process.on("uncaughtException", (error) => {
  console.error("Himgiri Biller desktop runtime error:", error);
  if (app.isReady()) {
    dialog.showErrorBox("Himgiri Biller desktop error", error.message);
  }
});
