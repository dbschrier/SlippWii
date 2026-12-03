/**
 * npm run icons: draws every app icon from assets/icon.svg with the bundled Barlow font
 * (assets/fonts, SIL Open Font License), so it comes out the same on any computer.
 *
 *   assets/icon.png          1024 px (the window and Linux)
 *   assets/icons/NxN.png     each size Linux packages use
 *   assets/icon.ico          Windows: 16 to 256 px
 *   assets/icon.icns         macOS: 16 to 1024 px
 *
 * Runs by itself before packaging (npm run package: "prepackage").
 */
const fs = require("fs");
const path = require("path");
const { Resvg } = require("@resvg/resvg-js");
const { makeIco, makeIcns } = require("./icon_containers");

const ROOT = path.join(__dirname, "..");
const ASSETS = path.join(ROOT, "assets");
const svg = fs.readFileSync(path.join(ASSETS, "icon.svg"));
const font = path.join(ASSETS, "fonts", "Barlow-Bold.ttf");

function render(size) {
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
    font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: "Barlow" },
  });
  return resvg.render().asPng();
}

function main() {
  const cache = new Map();
  const png = (size) => {
    if (!cache.has(size)) {
      cache.set(size, render(size));
    }
    return cache.get(size);
  };

  fs.writeFileSync(path.join(ASSETS, "icon.png"), png(1024));
  const linuxDir = path.join(ASSETS, "icons");
  for (const size of [16, 24, 32, 48, 64, 96, 128, 256, 512]) {
    fs.writeFileSync(path.join(linuxDir, `${size}x${size}.png`), png(size));
  }
  fs.writeFileSync(
    path.join(ASSETS, "icon.ico"),
    makeIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: png(size) }))),
  );
  fs.writeFileSync(
    path.join(ASSETS, "icon.icns"),
    makeIcns([16, 32, 64, 128, 256, 512, 1024].map((size) => ({ size, png: png(size) }))),
  );
  console.log("icons: assets/icon.png, icon.ico, icon.icns and assets/icons/*.png from assets/icon.svg");
}

main();
