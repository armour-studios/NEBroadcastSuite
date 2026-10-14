// node_modules/electron/dist/electron scripts/make-overwolf-icons.js
// Icons for the Overwolf relay (companion-overwolf/icons), drawn from the app icon so the relay
// reads as part of NE Broadcast Suite in the Overwolf dock and store:
//   icon.png         256x256 colour (dock, mouse-over)      icon_gray.png  256x256 greyscale (dock, idle)
//   window_icon.png  32x32 (the settings window)            launcher_icon.ico  copied from the installer icon
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow } = require('electron');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'assets', 'app-icon.png');
const OUT = path.join(ROOT, 'companion-overwolf', 'icons');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<canvas></canvas>');
  const src = 'data:image/png;base64,' + fs.readFileSync(SRC).toString('base64');
  const out = await win.webContents.executeJavaScript(`(async () => {
    const img = new Image(); img.src = ${JSON.stringify(src)}; await img.decode();
    const draw = (size, grey) => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      if (grey) g.filter = 'grayscale(1) brightness(0.85)';
      g.drawImage(img, 0, 0, size, size);
      return c.toDataURL('image/png').split(',')[1];
    };
    return { icon: draw(256, false), gray: draw(256, true), win: draw(32, false) };
  })()`);
  fs.writeFileSync(path.join(OUT, 'icon.png'), Buffer.from(out.icon, 'base64'));
  fs.writeFileSync(path.join(OUT, 'icon_gray.png'), Buffer.from(out.gray, 'base64'));
  fs.writeFileSync(path.join(OUT, 'window_icon.png'), Buffer.from(out.win, 'base64'));
  fs.copyFileSync(path.join(ROOT, 'assets', 'installer', 'app.ico'), path.join(OUT, 'launcher_icon.ico'));
  console.log('overwolf icons written to', OUT);
  app.exit(0);
});
