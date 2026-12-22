// electron-builder afterPack: signAndEditExecutable kapalı olduğundan exe ikonu ve adı burada yazılır.
const path = require("path");
const rcedit = require("rcedit");
module.exports = async ({ appOutDir, packager }) => {
  await rcedit(path.join(appOutDir, `${packager.appInfo.productFilename}.exe`), {
    icon: path.join(__dirname, "..", "build", "icon.ico"),
    "version-string": { FileDescription: "The Muse Yönetim", ProductName: "The Muse Yönetim" },
    "product-version": packager.appInfo.version, "file-version": packager.appInfo.version });
};
