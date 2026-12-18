import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { discoverSystemExecutable, validateExecutablePath } from './ffmpeg.ts';
import {
  createRenderWorker,
  detectDefaultWorkerConfig,
  DisabledRenderWorker,
  HttpRenderWorker,
  LocalHostRenderWorker,
} from './renderWorker.ts';

test('validateExecutablePath and discoverSystemExecutable reject unsafe paths and handle explicit nulls', () => {
  assert.equal(discoverSystemExecutable('ffmpeg', null), null);
  assert.equal(discoverSystemExecutable('ffprobe', null), null);
  assert.equal(discoverSystemExecutable('ffmpeg', '/nonexistent/path/to/ffmpeg'), null);
  assert.equal(discoverSystemExecutable('ffmpeg', 'ffmpeg; rm -rf /'), null);
  assert.equal(validateExecutablePath(''), null);
});

test('detectDefaultWorkerConfig auto-enables when FFmpeg & FFprobe are available and disables cleanly when missing', () => {
  const missing = detectDefaultWorkerConfig({ ffmpegPath: null, ffprobePath: null });
  assert.equal(missing.mode, 'disabled');

  const linuxReady = detectDefaultWorkerConfig({
    ffmpegPath: 'ffmpeg',
    ffprobePath: 'ffprobe',
    platform: 'linux',
  });
  assert.equal(linuxReady.mode, 'cloud-linux');

  const winReady = detectDefaultWorkerConfig({
    ffmpegPath: 'ffmpeg.exe',
    ffprobePath: 'ffprobe.exe',
    platform: 'win32',
  });
  assert.equal(winReady.mode, 'local-windows');
});

test('DisabledRenderWorker reports videoProcessingEnabled=false and refuses media operations cleanly', async () => {
  const worker = createRenderWorker({
    mode: 'disabled',
    workerUrl: null,
    workerName: 'Frontend / Auth Only',
  });
  assert.ok(worker instanceof DisabledRenderWorker);

  const report = await worker.probeCapabilities();
  assert.equal(report.mode, 'disabled');
  assert.equal(report.platform, 'none');
  assert.equal(report.ffmpegAvailable, false);
  assert.equal(report.ffprobeAvailable, false);
  assert.equal(report.videoProcessingEnabled, false);

  await assert.rejects(() => worker.probeMedia('/tmp/nonexistent.mp4'), /disabled/i);
});

test('LocalHostRenderWorker does not assume local FFmpeg/FFprobe exist when paths are unset or missing', async () => {
  const unsetWorker = new LocalHostRenderWorker('local-windows', {
    ffmpegPath: null,
    ffprobePath: null,
  });
  const unsetReport = await unsetWorker.probeCapabilities();
  assert.equal(unsetReport.mode, 'local-windows');
  assert.equal(unsetReport.platform, 'windows');
  assert.equal(unsetReport.ffmpegAvailable, false);
  assert.equal(unsetReport.ffprobeAvailable, false);
  assert.equal(unsetReport.videoProcessingEnabled, false);

  const badPathWorker = new LocalHostRenderWorker('cloud-linux', {
    ffmpegPath: '/nonexistent/bin/ffmpeg',
    ffprobePath: '/nonexistent/bin/ffprobe',
  });
  const badReport = await badPathWorker.probeCapabilities();
  assert.equal(badReport.mode, 'cloud-linux');
  assert.equal(badReport.platform, 'linux');
  assert.equal(badReport.ffmpegAvailable, false);
  assert.equal(badReport.ffprobeAvailable, false);
  assert.equal(badReport.videoProcessingEnabled, false);
});

test('HttpRenderWorker only enables video processing when remote worker reports both FFmpeg and FFprobe', async () => {
  let mockPayload = {
    workerId: 'win-dev-01',
    platform: 'windows',
    ffmpegAvailable: true,
    ffprobeAvailable: false,
    ffmpegFilters: ['overlay'],
    blenderAvailable: false,
    opencvAvailable: false,
  };

  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(mockPayload));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const url = `http://127.0.0.1:${addr.port}`;

  try {
    const worker = createRenderWorker({
      mode: 'local-windows',
      workerUrl: url,
      workerName: 'Local Windows Worker',
    });
    assert.ok(worker instanceof HttpRenderWorker);

    const partialReport = await worker.probeCapabilities();
    assert.equal(partialReport.reachable, true);
    assert.equal(partialReport.ffmpegAvailable, true);
    assert.equal(partialReport.ffprobeAvailable, false);
    assert.equal(partialReport.videoProcessingEnabled, false);

    mockPayload = {
      ...mockPayload,
      ffprobeAvailable: true,
    };
    const readyReport = await worker.probeCapabilities();
    assert.equal(readyReport.reachable, true);
    assert.equal(readyReport.ffmpegAvailable, true);
    assert.equal(readyReport.ffprobeAvailable, true);
    assert.equal(readyReport.videoProcessingEnabled, true);
    assert.equal(readyReport.platform, 'windows');
    assert.deepEqual(readyReport.ffmpegFilters, ['overlay']);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
