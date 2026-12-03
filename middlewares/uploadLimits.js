/*
  Shared multer limits. Every upload form used multer({ storage }) with no limits, so any
  file type of any size could be written to the server's disk.
*/
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

module.exports = {
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
  fileFilter(req, file, cb) {
    cb(null, IMAGE_TYPES.has(file.mimetype));
  },
};
