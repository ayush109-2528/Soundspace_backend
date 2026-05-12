// backend/models/Track.js
const mongoose = require("mongoose");

const trackSchema = new mongoose.Schema({
  title: { type: String, required: true },
  artist: { type: String, required: true },
  genre: { type: String, required: true }, // 👈 Added Genre
  audioUrl: { type: String, default: "" }, // 👈 Optional now
  coverArtUrl: { type: String, required: true }, // 👈 The Thumbnail
  duration: { type: Number, default: 0 },
});

module.exports = mongoose.model("Track", trackSchema);
