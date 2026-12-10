const fs = require("fs");
const sharp = require("sharp");

/**
 * Turns an uploaded profile photo into the 400px square kept ON THE USER (MongoDB), not on
 * disk: Render's disk is wiped on every restart and deploy, which broke every shopper's photo.
 * user.image is only the photo's name in its URL (/userimage/<name>); user.imageData is the JPEG.
 */
async function setUserPhoto(user, file) {
  // 400px square: the profile page shows it at 250px, and a square never stretches in the round frame.
  user.imageData = await sharp(file.path).rotate().resize(400, 400, { fit: "cover" }).jpeg({ quality: 80 }).toBuffer();
  user.image = `${Date.now()}-${Math.round(Math.random() * 1e9)}.jpg`;
  fs.unlink(file.path, () => {}); // the full-size upload isn't kept
}

module.exports = { setUserPhoto };
