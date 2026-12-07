const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("himgiriDesktop", {
  isDesktop: true,
  platform: process.platform,
});
