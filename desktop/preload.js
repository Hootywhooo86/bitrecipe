// Tells the web app it is running as the Windows desktop app.
const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('bitDesktop', { platform: process.platform });
