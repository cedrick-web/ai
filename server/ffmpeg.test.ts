import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  analyzeMediaComprehensive,
  buildAudioMixFilterGraph,
  buildPiecewiseKeyframeExpr,
  buildRuntimeBinaryUrl,
  buildTransitionOverlayPositionExpr,
  checkFfmpegCapabilities,
  computeWaveformPeaksFromPcm16,
  discoverSystemExecutable,
  enhanceMediaFileWithFfmpeg,
  ensureRuntimeExecutable,
  generateSampleTestClip,
  getRuntimeBinaryPath,
  hasFfmpegFilter,
  parseFfprobeJsonOutput,
  parseFfprobeKeyframesOutput,
  parseSceneCutsStderr,
  renderTimelineWithFfmpeg,
  selectExportCodecArgs,
} from './ffmpeg.ts';

test('parseFfprobeJsonOutput swaps portrait dimensions when rotation metadata is 90/270 and computes metadata', () => {
  const sampleJson = JSON.stringify({
    format: {
      duration: '12.5',
      format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
      bit_rate: '4250000',
    },
    streams: [
      {
        codec_type: 'video',
        codec_name: 'h264',
        pix_fmt: 'yuv420p',
        width: 1920,
        height: 1080,
        avg_frame_rate: '30000/1001',
        nb_frames: '375',
        color_space: 'bt709',
        side_data_list: [{ rotation: -90 }],
      },
      {
        codec_type: 'audio',
        codec_name: 'aac',
        sample_rate: '48000',
        channels: 2,
      },
    ],
  });

  const result = parseFfprobeJsonOutput(sampleJson);
  assert.equal(result.hasVideo, true);
  assert.equal(result.hasAudio, true);
  assert.equal(result.rotationDegrees, 270);
  assert.equal(result.width, 1080);
  assert.equal(result.height, 1920);
  assert.equal(result.aspectRatio, '9:16');
  assert.equal(result.videoCodec, 'h264');
  assert.equal(result.pixelFormat, 'yuv420p');
  assert.equal(result.bitRateKbps, 4250);
  assert.equal(result.frameCount, 375);
  assert.equal(result.colorSpace, 'bt709');
  assert.equal(result.audioCodec, 'aac');
  assert.equal(result.audioSampleRate, 48000);
  assert.equal(result.audioChannels, 2);
  assert.ok(result.frameRate && Math.abs(result.frameRate - 29.97) < 0.01);
});

test('parseSceneCutsStderr extracts valid timestamps from FFmpeg showinfo stderr output', () => {
  const stderr = [
    '[Parsed_showinfo_1 @ 0x1] n:   0 pts:  12000 pts_time:1.33333 fmt:yuv420p',
    '[Parsed_showinfo_1 @ 0x1] n:   1 pts:  48000 pts_time:4.75 fmt:yuv420p',
  ].join('\n');
  assert.deepEqual(parseSceneCutsStderr(stderr), [1.333, 4.75]);
});

test('computeWaveformPeaksFromPcm16 computes normalized peaks and dB RMS/peak levels', () => {
  const samples = new Int16Array(160);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = i < 80 ? 16384 : 8192;
  }
  const buf = Buffer.from(samples.buffer);
  const { peaks, meanVolumeDb, peakVolumeDb } = computeWaveformPeaksFromPcm16(buf, 8);
  assert.equal(peaks.length, 8);
  assert.ok(peaks[0] >= 0.49 && peaks[0] <= 0.51);
  assert.ok(peaks[6] >= 0.24 && peaks[6] <= 0.26);
  assert.ok(meanVolumeDb !== null && meanVolumeDb < 0);
  assert.ok(peakVolumeDb !== null && peakVolumeDb > meanVolumeDb!);
});

test('buildPiecewiseKeyframeExpr handles single and multi-keyframe animation ramps', () => {
  assert.equal(buildPiecewiseKeyframeExpr([], 100, 0, 30), null);
  assert.equal(
    buildPiecewiseKeyframeExpr([{ id: 'k1', frame: 0, property: 'x', value: 25 }], 100, 0, 30),
    '125.000',
  );
  const multi = buildPiecewiseKeyframeExpr(
    [
      { id: 'k1', frame: 0, property: 'x', value: 0 },
      { id: 'k2', frame: 30, property: 'x', value: 120 },
      { id: 'k3', frame: 60, property: 'x', value: 60 },
    ],
    0,
    1,
    30,
  );
  assert.ok(multi && multi.includes('if(lt(t,2.000)') && multi.includes('if(lt(t,3.000)'));
});

test('selectExportCodecArgs configures libx264, libx265 HEVC, and row-multithreaded VP9 WebM', () => {
  const mp4 = selectExportCodecArgs('mp4', 'balanced');
  assert.ok(mp4.includes('libx264') && mp4.includes('aac'));

  const hevc = selectExportCodecArgs('hevc', 'high');
  assert.ok(hevc.includes('libx265') && hevc.includes('hvc1'));

  const webm = selectExportCodecArgs('webm', 'draft');
  assert.ok(webm.includes('libvpx-vp9') && webm.includes('-row-mt') && webm.includes('libopus'));
});

test('parseFfprobeKeyframesOutput accepts legacy and modern FFprobe timestamp fields', () => {
  const parsed = parseFfprobeKeyframesOutput(
    JSON.stringify({
      frames: [
        { pkt_pts_time: '0.000' },
        { pts_time: '0.500' },
        { best_effort_timestamp_time: '1.250' },
      ],
    }),
  );
  assert.deepEqual(parsed, [0, 0.5, 1.25]);
  assert.deepEqual(
    parseFfprobeKeyframesOutput(JSON.stringify({ frames: [{ pts_time: '0.1' }, { pts_time: '0.2' }] }), 1),
    [0.1],
  );
});

test('real system FFmpeg & FFprobe generate sample clip and run deep analysis', async () => {
  const caps = await checkFfmpegCapabilities();
  assert.equal(caps.ffmpegAvailable, true);
  assert.equal(caps.ffprobeAvailable, true);
  assert.ok(caps.ffmpegFilters.includes('loudnorm'));
  assert.ok(caps.videoEncoders.includes('libx264'));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-studio-fftest-'));
  const samplePath = path.join(tmpDir, 'probe-sample.mp4');
  try {
    await generateSampleTestClip(samplePath, 'cyber-grid');
    const analysis = await analyzeMediaComprehensive(samplePath);
    assert.equal(analysis.probe.hasVideo, true);
    assert.equal(analysis.probe.hasAudio, true);
    assert.equal(analysis.probe.width, 1280);
    assert.equal(analysis.probe.height, 720);
    assert.equal(analysis.probe.videoCodec, 'h264');
    assert.ok((analysis.probe.durationSeconds ?? 0) >= 4.5);
    assert.ok(analysis.keyframesSeconds.length >= 1);
    assert.ok(analysis.waveformPeaks.length === 72);
    assert.ok(analysis.meanVolumeDb !== null && analysis.meanVolumeDb > -40);

    const enhancedPath = path.join(tmpDir, 'stabilized.mp4');
    await enhanceMediaFileWithFfmpeg({
      inputPath: samplePath,
      outputPath: enhancedPath,
      preset: 'stabilize',
      hasAudio: true,
    });
    assert.equal(fs.existsSync(enhancedPath), true);
    assert.ok(fs.statSync(enhancedPath).size > 1000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('buildAudioMixFilterGraph generates sidechaincompress VO ducking graph and broadcast loudnorm pass', () => {
  const ducked = buildAudioMixFilterGraph({
    voiceLabels: ['[a1]'],
    musicLabels: ['[a2]'],
    normalizeAudio: true,
    duckMusicUnderVoice: true,
  });
  assert.equal(ducked.outputLabel, '[aout]');
  const joined = ducked.filterParts.join(';');
  assert.ok(joined.includes('asplit=2[vo_main][vo_sc]'));
  assert.ok(joined.includes('sidechaincompress='));
  assert.ok(joined.includes('loudnorm=I=-14'));

  const single = buildAudioMixFilterGraph({
    voiceLabels: [],
    musicLabels: ['[a2]'],
    normalizeAudio: false,
    duckMusicUnderVoice: true,
  });
  assert.equal(single.outputLabel, '[a2]');
  assert.equal(single.filterParts.length, 0);
});

test('buildTransitionOverlayPositionExpr quotes expressions containing commas and strips nested keyframe quotes', () => {
  const kfExpr = buildPiecewiseKeyframeExpr(
    [
      { id: 'k1', frame: 0, property: 'x', value: 0 },
      { id: 'k2', frame: 30, property: 'x', value: 40 },
    ],
    0,
    0,
    30,
  )!;
  const result = buildTransitionOverlayPositionExpr({
    transitionIn: { type: 'wipeleft', durationFrames: 12 },
    baseX: 0,
    baseY: 0,
    rawPosXExpr: kfExpr,
    rawPosYExpr: '0',
    startSec: 0,
    fps: 30,
    width: 1280,
    height: 720,
  });

  assert.equal(result.posYExpr, '0');
  assert.ok(result.posXExpr.startsWith("'") && result.posXExpr.endsWith("'"));
  const inner = result.posXExpr.slice(1, -1);
  assert.ok(!inner.includes("'"), 'Inner FFmpeg expression must not contain stray single quotes');
  assert.ok(inner.startsWith('if(lt(t,0.400),'));

  const slideResult = buildTransitionOverlayPositionExpr({
    transitionIn: { type: 'slideup', durationFrames: 15 },
    baseX: 10,
    baseY: 20,
    rawPosXExpr: '10',
    rawPosYExpr: '20',
    startSec: 1,
    fps: 30,
    width: 1280,
    height: 720,
  });
  assert.equal(slideResult.posXExpr, '10');
  assert.ok(slideResult.posYExpr.startsWith("'if(lt(t,1.500),") && slideResult.posYExpr.endsWith("'"));
});

test('real FFmpeg renderTimelineWithFfmpeg succeeds with wipeleft transition and animated keyframes', async () => {
  const testFolder = `__test_wipe_${Date.now()}__`;
  const relPath = `${testFolder}/source.mp4`;
  const bucketSourceDir = path.resolve(process.cwd(), 'storage', 'source-media', testFolder);
  const samplePath = path.join(bucketSourceDir, 'source.mp4');
  const outPath = path.join(bucketSourceDir, 'out.mp4');
  fs.mkdirSync(bucketSourceDir, { recursive: true });
  try {
    await generateSampleTestClip(samplePath, 'color-bars');
    const { durationSeconds, width, height } = await renderTimelineWithFfmpeg({
      timeline: {
        schemaVersion: 1,
        playheadFrame: 0,
        sequence: {
          width: 640,
          height: 360,
          frameRate: 30,
          background: '#000000',
          duckMusicUnderVoice: false,
        },
        tracks: [
          {
            id: 'v1',
            name: 'Video 1',
            type: 'video',
            order: 0,
            muted: false,
            locked: false,
            visible: true,
            clips: [
              {
                id: 'c1',
                name: 'Color Bars',
                kind: 'media',
                assetId: 'asset-1',
                startFrame: 0,
                sourceInFrame: 0,
                sourceOutFrame: 44,
                speed: 1,
                volume: 1,
                fadeInFrames: 0,
                fadeOutFrames: 0,
                blurAmount: 0,
                transitionIn: { type: 'wipeleft', durationFrames: 12 },
                transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
                colorGrade: { brightness: 0, contrast: 1, saturation: 1 },
                chromaKey: { enabled: false, colorHex: '#00FF00', similarity: 0.15, blend: 0.05 },
                keyframes: [
                  { id: 'kx1', frame: 0, property: 'x', value: 0 },
                  { id: 'kx2', frame: 30, property: 'x', value: 24 },
                ],
              },
            ],
          },
        ],
      },
      assetsById: new Map([
        [
          'asset-1',
          {
            id: 'asset-1',
            bucket_id: 'source-media',
            storage_path: relPath,
            asset_type: 'source_video',
            mime_type: 'video/mp4',
          },
        ],
      ]),
      outputPath: outPath,
      qualityPreset: 'draft',
      format: 'mp4',
      onProgress: () => {},
    });

    assert.equal(width, 640);
    assert.equal(height, 360);
    assert.ok(durationSeconds >= 1.5);
    assert.equal(fs.existsSync(outPath), true);
    assert.ok(fs.statSync(outPath).size > 2000);
  } finally {
    fs.rmSync(bucketSourceDir, { recursive: true, force: true });
  }
});

test('runtime FFmpeg/FFprobe binary fallback, capability checks, and title-export render work reliably', async () => {
  const linuxFfmpegUrl = buildRuntimeBinaryUrl('ffmpeg', 'linux', 'x64');
  const linuxFfprobeUrl = buildRuntimeBinaryUrl('ffprobe', 'linux', 'x64');
  assert.ok(linuxFfmpegUrl?.endsWith('/ffmpeg-linux-x64.gz'));
  assert.ok(linuxFfprobeUrl?.endsWith('/ffprobe-linux-x64.gz'));
  assert.equal(buildRuntimeBinaryUrl('ffmpeg', 'aix', 'ppc64'), null);
  assert.ok(getRuntimeBinaryPath('ffmpeg').endsWith('ffmpeg'));

  const resolvedFfmpeg = await ensureRuntimeExecutable('ffmpeg');
  const resolvedFfprobe = await ensureRuntimeExecutable('ffprobe');
  assert.ok(resolvedFfmpeg && fs.existsSync(resolvedFfmpeg), 'FFmpeg binary should resolve');
  assert.ok(resolvedFfprobe && fs.existsSync(resolvedFfprobe), 'FFprobe binary should resolve');
  assert.equal(discoverSystemExecutable('ffmpeg', null), null);
  assert.equal(discoverSystemExecutable('ffprobe', null), null);
  assert.equal(await ensureRuntimeExecutable('ffmpeg', null), null);
  assert.equal(await ensureRuntimeExecutable('ffprobe', null), null);

  const caps = await checkFfmpegCapabilities({
    ffmpegPath: resolvedFfmpeg,
    ffprobePath: resolvedFfprobe,
  });
  assert.equal(caps.ffmpegAvailable, true);
  assert.equal(caps.ffprobeAvailable, true);
  assert.ok(caps.videoEncoders.includes('libx264'));

  const hasFakeFilter = await hasFfmpegFilter(resolvedFfmpeg, '__nonexistent_filter__');
  assert.equal(hasFakeFilter, false);

  const testFolder = `__test_static_ff_${Date.now()}__`;
  const bucketSourceDir = path.resolve(process.cwd(), 'storage', 'source-media', testFolder);
  const outPath = path.join(bucketSourceDir, 'static-out.mp4');
  fs.mkdirSync(bucketSourceDir, { recursive: true });
  try {
    const { durationSeconds } = await renderTimelineWithFfmpeg({
      timeline: {
        schemaVersion: 1,
        playheadFrame: 0,
        sequence: {
          width: 320,
          height: 180,
          frameRate: 24,
          background: '#0A0D14',
          duckMusicUnderVoice: false,
        },
        tracks: [
          {
            id: 'ov1',
            name: 'Overlay',
            type: 'overlay',
            order: 0,
            muted: false,
            locked: false,
            visible: true,
            clips: [
              {
                id: 'title-1',
                name: 'Title',
                kind: 'title',
                assetId: null,
                startFrame: 0,
                sourceInFrame: 0,
                sourceOutFrame: 23,
                speed: 1,
                volume: 1,
                fadeInFrames: 0,
                fadeOutFrames: 0,
                blurAmount: 0,
                transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
                colorGrade: { brightness: 0, contrast: 1, saturation: 1 },
                chromaKey: { enabled: false, colorHex: '#00FF00', similarity: 0.15, blend: 0.05 },
                keyframes: [],
                title: {
                  text: 'Static FFmpeg Check',
                  fontSize: 24,
                  colorHex: '#FFFFFF',
                  backgroundHex: '#0F172A',
                  stylePreset: 'lower-third',
                },
              },
            ],
          },
        ],
      },
      assetsById: new Map(),
      outputPath: outPath,
      qualityPreset: 'draft',
      format: 'mp4',
      burnInTimecode: true,
      ffmpegPath: resolvedFfmpeg,
      ffprobePath: resolvedFfprobe,
      onProgress: () => {},
    });
    assert.ok(durationSeconds >= 1);
    assert.equal(fs.existsSync(outPath), true);
    assert.ok(fs.statSync(outPath).size > 1000);
  } finally {
    fs.rmSync(bucketSourceDir, { recursive: true, force: true });
  }
});

