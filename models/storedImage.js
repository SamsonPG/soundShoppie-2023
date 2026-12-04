const mongoose = require("mongoose");

// Admin-uploaded product and banner images, kept in MongoDB because Render's free disk is wiped
// on every restart and deploy (utils/storedImages.js). The seed catalogue's images are in git.
const storedImageSchema = new mongoose.Schema({
  folder: { type: String, required: true, enum: ["product", "carousel"] },
  name: { type: String, required: true },
  data: { type: Buffer, required: true },
});
storedImageSchema.index({ folder: 1, name: 1 }, { unique: true });

module.exports = mongoose.model("StoredImage", storedImageSchema);
