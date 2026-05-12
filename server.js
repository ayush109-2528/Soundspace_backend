require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const app = express();

// ==================== ENV CHECK ====================
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('❌ Missing required environment variables:');
  console.error('   SUPABASE_URL=', SUPABASE_URL);
  console.error('   SUPABASE_SERVICE_ROLE_KEY=', SUPABASE_SERVICE_KEY ? '***set***' : '***MISSING***');
  process.exit(1);
}

// Supabase client with service role for admin operations
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// ==================== MIDDLEWARE ====================
app.use(cors());
app.use(express.json());

// ==================== AUTH MIDDLEWARE ====================
async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'No authorization token provided' });
  }

  try {
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(401).json({ error: 'Authentication failed' });
  }
}

// Optional auth
async function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.split(' ')[1];

  if (token) {
    try {
      const { data: { user } } = await supabase.auth.getUser(token);
      req.user = user;
    } catch (err) {
      // silently fail
    }
  }
  next();
}

// ==================== FILE UPLOAD SETUP ====================
const upload = multer({ storage: multer.memoryStorage() });

// ==================== TRACKS API (PROXY TO SUPABASE) ====================

// Get All Public Tracks
app.get('/api/music/public', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('tracks')
      .select('*, genres(name, color)')
      .eq('is_public', true)
      .order('created_at', { ascending: false });
    
    if (error) throw error;
    res.json(data || []);
  } catch (error) { 
    console.error('Error fetching public tracks:', error);
    res.status(500).json({ error: 'Failed to fetch tracks' }); 
  }
});

// Get Personal Tracks - PROTECTED
app.get('/api/music/personal/:userId', authMiddleware, async (req, res) => {
  try {
    if (req.params.userId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden: Can only access your own tracks' });
    }
    
    const { data, error } = await supabase
      .from('tracks')
      .select('*, genres(name, color)')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });
    
    if (error) throw error;
    res.json(data || []);
  } catch (error) { 
    console.error('Error fetching personal tracks:', error);
    res.status(500).json({ error: 'Failed' }); 
  }
});

// Upload Audio to Supabase Storage
app.post('/api/upload/audio', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No audio file uploaded' });

    const filename = `audio/${Date.now()}_${Math.random().toString(36).substring(7)}${path.extname(req.file.originalname)}`;
    
    const { error: uploadError } = await supabase.storage
      .from('audio-files')
      .upload(filename, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { data: urlData } = supabase.storage
      .from('audio-files')
      .getPublicUrl(filename);

    res.json({
      path: filename,
      url: urlData.publicUrl
    });
  } catch (error) { 
    console.error('Audio upload error:', error);
    res.status(500).json({ error: 'Upload failed' }); 
  }
});

// Upload Cover Image to Supabase Storage
app.post('/api/upload/image', upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No image uploaded' });

    const filename = `covers/${Date.now()}_${Math.random().toString(36).substring(7)}${path.extname(req.file.originalname)}`;
    
    const { error: uploadError } = await supabase.storage
      .from('user_uploads')
      .upload(filename, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { data: urlData } = supabase.storage
      .from('user_uploads')
      .getPublicUrl(filename);

    res.json({
      path: filename,
      url: urlData.publicUrl
    });
  } catch (error) { 
    console.error('Image upload error:', error);
    res.status(500).json({ error: 'Upload failed' }); 
  }
});

// Add New Track
app.post('/api/music/add', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('tracks')
      .insert({
        ...req.body,
        user_id: req.user.id
      })
      .select()
      .single();
    
    if (error) throw error;
    res.json(data);
  } catch (error) { 
    console.error('Error adding track:', error);
    res.status(500).json({ error: 'Failed to save track' }); 
  }
});

// Update Track
app.put('/api/music/:id', authMiddleware, async (req, res) => {
  try {
    // Verify ownership
    const { data: existing } = await supabase
      .from('tracks')
      .select('user_id')
      .eq('id', req.params.id)
      .single();
    
    if (!existing || existing.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { data, error } = await supabase
      .from('tracks')
      .update(req.body)
      .eq('id', req.params.id)
      .select()
      .single();
    
    if (error) throw error;
    res.json(data);
  } catch (error) { 
    console.error('Error updating track:', error);
    res.status(500).json({ error: 'Failed to update track' }); 
  }
});

// Delete Track
app.delete('/api/music/:id', authMiddleware, async (req, res) => {
  try {
    // Get track to find files to delete
    const { data: track, error: fetchError } = await supabase
      .from('tracks')
      .select('*')
      .eq('id', req.params.id)
      .single();
    
    if (fetchError || !track) {
      return res.status(404).json({ error: 'Track not found' });
    }
    
    if (track.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Delete from database
    const { error: deleteError } = await supabase
      .from('tracks')
      .delete()
      .eq('id', req.params.id);
    
    if (deleteError) throw deleteError;

    // Optionally delete files from storage (uncomment if needed)
    // if (track.audio_path) {
    //   const audioPath = track.audio_path.split('/audio-files/')[1];
    //   if (audioPath) await supabase.storage.from('audio-files').remove([audioPath]);
    // }
    // if (track.thumbnail) {
    //   const thumbPath = track.thumbnail.split('/user_uploads/')[1];
    //   if (thumbPath) await supabase.storage.from('user_uploads').remove([thumbPath]);
    // }

    res.json({ message: 'Track deleted' });
  } catch (error) { 
    console.error('Error deleting track:', error);
    res.status(500).json({ error: 'Failed to delete track' }); 
  }
});

// ==================== PLAYLIST API ROUTES (PROTECTED) ====================

// Get user's playlists
app.get('/api/playlists/:userId', authMiddleware, async (req, res) => {
  try {
    if (req.params.userId !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    
    const { data: playlists, error } = await supabase
      .from('playlists')
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });
    
    if (error) throw error;

    // Fetch tracks for each playlist
    const playlistsWithTracks = [];
    for (const playlist of (playlists || [])) {
      const { data: trackData } = await supabase
        .from('playlist_tracks')
        .select('tracks(*)')
        .eq('playlist_id', playlist.id)
        .order('position');
      
      playlistsWithTracks.push({
        ...playlist,
        tracks: (trackData || []).map(pt => pt.tracks).filter(Boolean)
      });
    }

    res.json(playlistsWithTracks);
  } catch (error) { 
    console.error('Error fetching playlists:', error);
    res.status(500).json({ error: 'Failed' }); 
  }
});

// Create playlist
app.post('/api/playlists', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('playlists')
      .insert({
        name: req.body.name,
        user_id: req.user.id,
        is_public: req.body.is_public || false
      })
      .select()
      .single();
    
    if (error) throw error;
    res.json(data);
  } catch (error) { 
    console.error('Error creating playlist:', error);
    res.status(500).json({ error: 'Failed' }); 
  }
});

// Update playlist
app.put('/api/playlists/:id', authMiddleware, async (req, res) => {
  try {
    // Verify ownership
    const { data: existing } = await supabase
      .from('playlists')
      .select('user_id')
      .eq('id', req.params.id)
      .single();
    
    if (!existing || existing.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { data, error } = await supabase
      .from('playlists')
      .update({
        name: req.body.name,
        is_public: req.body.is_public
      })
      .eq('id', req.params.id)
      .select()
      .single();
    
    if (error) throw error;
    res.json(data);
  } catch (error) { 
    console.error('Error updating playlist:', error);
    res.status(500).json({ error: 'Failed' }); 
  }
});

// Add/Remove track from playlist
app.put('/api/playlists/:id/tracks', authMiddleware, async (req, res) => {
  try {
    const { data: existing } = await supabase
      .from('playlists')
      .select('user_id')
      .eq('id', req.params.id)
      .single();
    
    if (!existing || existing.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { trackId, action } = req.body;
    
    if (action === 'add') {
      // Get current max position
      const { data: maxPos } = await supabase
        .from('playlist_tracks')
        .select('position')
        .eq('playlist_id', req.params.id)
        .order('position', { ascending: false })
        .limit(1);
      
      const nextPosition = (maxPos?.[0]?.position || 0) + 1;
      
      const { error } = await supabase
        .from('playlist_tracks')
        .insert({
          playlist_id: req.params.id,
          track_id: trackId,
          position: nextPosition
        });
      
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('playlist_tracks')
        .delete()
        .eq('playlist_id', req.params.id)
        .eq('track_id', trackId);
      
      if (error) throw error;
    }

    // Return updated playlist with tracks
    const { data: trackData } = await supabase
      .from('playlist_tracks')
      .select('tracks(*)')
      .eq('playlist_id', req.params.id)
      .order('position');
    
    res.json({
      ...existing,
      tracks: (trackData || []).map(pt => pt.tracks).filter(Boolean)
    });
  } catch (error) { 
    console.error('Error updating playlist tracks:', error);
    res.status(500).json({ error: 'Failed' }); 
  }
});

// Delete playlist
app.delete('/api/playlists/:id', authMiddleware, async (req, res) => {
  try {
    const { data: existing } = await supabase
      .from('playlists')
      .select('user_id')
      .eq('id', req.params.id)
      .single();
    
    if (!existing || existing.user_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    // Delete junction records first
    await supabase.from('playlist_tracks').delete().eq('playlist_id', req.params.id);
    
    // Delete playlist
    const { error } = await supabase.from('playlists').delete().eq('id', req.params.id);
    if (error) throw error;
    
    res.json({ message: 'Deleted' });
  } catch (error) { 
    console.error('Error deleting playlist:', error);
    res.status(500).json({ error: 'Failed' }); 
  }
});

// ==================== GENRE API ROUTES ====================
app.get('/api/genres', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('genres')
      .select('*')
      .eq('is_active', true)
      .order('name');
    
    if (error) throw error;
    res.json(data || []);
  } catch (error) { 
    console.error('Error fetching genres:', error);
    res.status(500).json({ error: 'Failed to fetch genres' }); 
  }
});

app.post('/api/genres/add', authMiddleware, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('genres')
      .insert({
        name: req.body.name,
        color: req.body.color || '#6366f1',
        user_id: req.user.id,
        is_active: true
      })
      .select()
      .single();
    
    if (error) throw error;
    res.json(data);
  } catch (error) { 
    console.error('Error adding genre:', error);
    res.status(500).json({ error: 'Failed to add genre' }); 
  }
});

app.delete('/api/genres/:id', authMiddleware, async (req, res) => {
  try {
    const { error } = await supabase
      .from('genres')
      .delete()
      .eq('id', req.params.id);
    
    if (error) throw error;
    res.json({ message: 'Genre deleted' });
  } catch (error) { 
    console.error('Error deleting genre:', error);
    res.status(500).json({ error: 'Failed to delete genre' }); 
  }
});

// ==================== STATIC FILES & SPA ROUTING ====================
app.use(express.static(path.join(__dirname, 'dist/soundspace/browser')));

app.get('/{*any}', (req, res) => {
  if (req.url.startsWith('/api')) {
    return res.status(404).json({ error: "API Endpoint not found" });
  }
  const indexPath = path.join(__dirname, 'dist/soundspace/browser/index.html');
  res.sendFile(indexPath);
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 SoundSpace Server running on port ${PORT}`);
  console.log(`🔐 Supabase Auth: Connected`);
  console.log(`📦 Supabase Storage: audio-files, user_uploads`);
});