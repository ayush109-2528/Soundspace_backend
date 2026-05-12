// backend/routes/musicRoutes.js
const express = require('express');
const router = express.Router(); // ✅ Corrected line
const Track = require('../models/Track');
// ==========================================
// 📥 FRONTEND ROUTE: Get all tracks
// ==========================================
router.get('/', async (req, res) => {
  try {
    // Fetch all tracks, sorted by newest first
    const tracks = await Track.find().sort({ createdAt: -1 });
    res.status(200).json(tracks);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch tracks' });
  }
});

// ==========================================
// 📤 CMS ROUTE: Add a new track
// ==========================================
router.post('/add', async (req, res) => {
  try {
    const { title, artist, album, audioUrl, coverArtUrl, duration } = req.body;

    // Create a new track document
    const newTrack = new Track({
      title,
      artist,
      album,
      audioUrl,
      coverArtUrl,
      duration
    });

    // Save to MongoDB
    const savedTrack = await newTrack.save();
    res.status(201).json({ message: 'Track added successfully', track: savedTrack });
  } catch (error) {
    console.error('Error saving track:', error);
    res.status(500).json({ error: 'Failed to save track to database' });
  }
});

// ==========================================
// 🗑️ CMS ROUTE: Delete a track
// ==========================================
router.delete('/:id', async (req, res) => {
  try {
    await Track.findByIdAndDelete(req.params.id);
    res.status(200).json({ message: 'Track deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete track' });
  }
});

module.exports = router;