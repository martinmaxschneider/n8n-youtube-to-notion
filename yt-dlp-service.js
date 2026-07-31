require('dotenv').config();

const http = require('http');
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 3333;

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => (body += chunk));
    req.on('end', () => {
      try { resolve(JSON.parse(body)); } catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function extractUrl(body) {
  const candidates = [body.url, body.youtube_url, body['']].concat(Object.values(body));
  return candidates.find(v => typeof v === 'string' && v.startsWith('http') && !['undefined', ''].includes(v));
}

// ── HTTP Server ───────────────────────────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, `http://localhost:${PORT}`).pathname;

  if (req.method === 'GET' && pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (req.method === 'POST' && pathname === '/metadata') {
    const body = await parseBody(req);
    const videoUrl = extractUrl(body);
    if (!videoUrl) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing youtube_url — fill in the YouTube URL Input node before testing.' }));
      return;
    }
    try {
      const raw = execSync(`yt-dlp --print "%(title)s|||%(channel)s|||%(duration_string)s|||%(id)s" --cookies-from-browser chrome --no-update "${videoUrl}"`).toString().trim();
      const [title, channel, duration, videoId] = raw.split('|||');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ title, channel, duration, videoId, youtube_url: videoUrl }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  if (req.method === 'POST' && pathname === '/download-audio') {
    const body = await parseBody(req);
    const videoUrl = extractUrl(body);
    if (!videoUrl) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Missing url in request body.' }));
      return;
    }
    const videoId = body.videoId || body.video_id || Date.now().toString();
    const outputPath = path.join(os.tmpdir(), `${videoId}.mp3`);
    try {
      // Optimised for Whisper: mono, 16kHz, 32kbps — reduces a typical 30MB file to ~4MB
      execSync(`yt-dlp -x --audio-format mp3 --postprocessor-args "ffmpeg:-ac 1 -ar 16000 -b:a 32k" --cookies-from-browser chrome --no-update -o '${outputPath}' "${videoUrl}"`, { timeout: 600000 });
      const audioData = fs.readFileSync(outputPath);
      fs.unlinkSync(outputPath);
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Disposition': 'attachment; filename="audio.mp3"',
        'Content-Length': audioData.length
      });
      res.end(audioData);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  res.writeHead(404);
  res.end();
});

server.listen(PORT, () => {
  console.log(`yt-dlp service running on http://localhost:${PORT}`);
});
