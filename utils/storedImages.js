const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const StoredImage = require("../models/storedImage");

// Render's free disk is wiped on every restart (15 min idle) and deploy, so an image the admin
// uploads must also live in MongoDB. Files stay on disk as a fast cache: express.static serves
// them while they exist; serveStoredImage answers (and re-creates the file) once they're gone.
const FOLDERS = ["product", "carousel"];
const fileOf = (folder, name) => path.join("uploads", folder, path.basename(name));

/** Copies an image just written to uploads/<folder>/<name> into the database. */
async function keepImage(folder, name) {
  const data = await fs.promises.readFile(fileOf(folder, name));
  await StoredImage.updateOne({ folder, name }, { $set: { data } }, { upsert: true });
}

/** Removes images from the database (their files are deleted by the caller as before). */
// trusted: app.js turns on sanitizeFilter, which would make $in a literal match.
const forgetImages = (folder, names) =>
  StoredImage.deleteMany({ folder, name: mongoose.trusted({ $in: (names || []).map(String) }) });

/** GET /uploads/:folder/:name after express.static missed: serve from the database. */
async function serveStoredImage(req, res, next) {
  const { folder } = req.params;
  const name = path.basename(String(req.params.name || ""));
  if (!FOLDERS.includes(folder) || !name || name.startsWith(".") || StoredImage.db.readyState !== 1) return next();
  const image = await StoredImage.findOne({ folder, name }).catch(() => null);
  if (!image) return next();
  fs.promises.writeFile(fileOf(folder, name), image.data).catch(() => {}); // refill the disk cache
  res.type(path.extname(name) || "jpeg").send(image.data);
}

module.exports = { keepImage, forgetImages, serveStoredImage };
