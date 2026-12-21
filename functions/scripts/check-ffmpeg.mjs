// Verifies the bundled FFmpeg binary has the encoders the functions use: WebM for
// convertScreenRecording and 16-bit PCM WAV for transcribeAudio.
// Run on Linux (CI) to match the Cloud Functions runtime.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const ffmpegPath = createRequire(import.meta.url)('ffmpeg-static');
if (!ffmpegPath) throw new Error('ffmpeg-static has no FFmpeg binary for this platform');

const run = (args) => execFileSync(ffmpegPath, ['-hide_banner', ...args], { encoding: 'utf8' });

console.log(run(['-version']).split('\n')[0]);

const encoders = run(['-encoders']);
for (const encoder of ['libvpx-vp9', 'libopus', 'pcm_s16le']) {
  if (!new RegExp(`\\s${encoder}\\s`).test(encoders)) {
    throw new Error(`FFmpeg binary is missing the ${encoder} encoder`);
  }
}

// Encode one second of synthetic video and audio with the function's output options.
const dir = mkdtempSync(path.join(tmpdir(), 'ffmpeg-check-'));
try {
  const output = path.join(dir, 'out.webm');
  run([
    '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=15',
    '-f', 'lavfi', '-i', 'sine=duration=1',
    '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1',
    '-c:a', 'libopus', '-f', 'webm', output,
  ]);
  if (statSync(output).size === 0) throw new Error('FFmpeg produced an empty WebM file');
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log('FFmpeg supports libvpx-vp9 and libopus WebM output and pcm_s16le WAV output');
