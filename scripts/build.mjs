import { packager } from '@electron/packager';

await packager({
  dir: '.', name: 'LEDDotStudio', platform: 'win32', arch: 'x64',
  asar: true, overwrite: true, out: 'dist',
  electronZipDir: process.env.ELECTRON_ZIP_DIR,
  ignore: /^\/(test|dist|\.github)(\/|$)/,
});
