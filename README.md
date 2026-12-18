# AI Video Studio

Browser-based multitrack video editor, 3D WebGL CGI & GPU particle suite, DaVinci-style color grading studio, VFX compositing engine, and Gemini-powered commercial production platform.

## Architecture Overview

- **Web Client (`src/`)**: React 19, TypeScript, Vite (with PWA support), Tailwind CSS v4, React Router, Zustand, Zod, Three.js WebGL, and Firebase Client Authentication.
- **Standalone Pro Suites**:
  - **3D & CGI Studio (`/3d-studio`)**: Hardware/software-aware Three.js viewport with camera rigs, keyframe tracks, bloom/vignette/chromatic post-FX, procedural HDRI environments, GPU particle physics nodes, Blender script generation, and 4K transparent PNG/WebM baking.
  - **Color Grading Studio (`/color-studio`)**: Rec.709 Lift / Gamma / Gain shadow-midtone-highlight color wheels, cubic spline Master/RGB curves, white balance temperature & tint, interactive 15-preset LUT intensity mixer, live 256-bin luminance histogram & clipping telemetry, split-wipe comparison, and live video playback grading.
  - **AI Production Director & Lab (`/ai-studio`)**: Commercial film director planning with 13-point scene breakdowns, human/product reference preservation controls, Gemini Studio Voiceover synthesis (24kHz WAV), Audio/Video -> `.SRT` subtitle transcription, Reference-conditioned image generation, Gemini Omni 1.2 video generation (T2V/I2V/V2V/extend), and Lyria music score composition with direct one-click addition to project timelines.
- **Full-Stack Server & Worker Orchestration (`server.ts`, `server/`, `src/db/`)**: Express server on port `3000` with **Cloud SQL (PostgreSQL via Drizzle ORM)** persistence, **Firebase Auth** token verification (`firebase-admin`), owner-scoped local/container media storage (`/api/files/*` with Range streaming), configurable FFmpeg rendering worker (`disabled`, `local-windows`, `cloud-linux`), and strict server-side AI proxy routes (`/api/ai/*`).
- **Python Companion Worker (`worker/`)**: Configurable Python FFmpeg / Blender capability server (`worker/app/main.py`) with strict job allow-listing, path confinement, and unit tests.
- **CI/CD & Container Release (`.github/workflows/ci-cd.yml`, `Dockerfile`, `netlify.toml`)**: Multi-stage Node 22 + FFmpeg container build, GitHub Actions validation, and Cloud Run deployment (`europe-west2`).

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. FFmpeg, FFprobe, and Online Cloud AI engines are auto-detected with zero manual worker env setup (see `.env.example` for optional `GEMINI_API_KEY` and Cloud SQL connection parameters).

## Verification & Testing

- `npm run lint` — Run TypeScript strict type checking (`tsc --noEmit`).
- `npm run test` — Run timeline, audio/speed math, validation, color grading, 3D particle/keyframe, AI provider, and render worker unit tests.
- `python3 -m unittest discover -s worker/tests -p "test_*.py" -v` — Run Python worker unit tests.
- `npm run build` — Build production Vite + PWA client bundle into `dist/`.
- `npm run start` — Serve production `dist/` and API routes on port `3000`.

## Container & Cloud Deployment

1. **Docker Build & Run**:
   ```bash
   docker build -t ai-video-studio .
   docker run -p 3000:3000 --env-file .env ai-video-studio
   ```
2. **Cloud Run Release**:
   The repository includes `.github/workflows/ci-cd.yml` for automated testing and deployment to Google Cloud Run (`europe-west2`) with `NODE_ENV=production` and `/usr/bin/ffmpeg` enabled.


## Two-video actor replacement

The **Actor Replacement** workspace is available at `/actor-swap`. Upload an identity/source video (Video A), extract a clear still frame at a selected timestamp, upload the target performance video (Video B), then submit the replacement job. The provider uses the still frame for identity and the target video for movement, camera and scene. The result is saved as an MP4 asset in the user's Media Library. When enabled, the target clip's original audio is muxed back onto the generated video.

This feature uses Alibaba Cloud Model Studio's `wan2.2-animate-mix` actor-replacement model. It is **not a free local model**: the provider bills successful generated video duration. Configure `DASHSCOPE_API_KEY` and `DASHSCOPE_REGION` on the server. The default region is Singapore; a Beijing key must use `DASHSCOPE_REGION=beijing`. Optional `DASHSCOPE_API_BASE_URL` and `DASHSCOPE_UPLOAD_API_BASE_URL` overrides allow workspace-specific inference endpoints while keeping the regional temporary-upload endpoint separate. Do not expose the key in frontend code or commit a real key to Git.

The target video is limited to 2–30 seconds and normalized to the provider's supported dimensions and MP4 format before upload. For best results, use a clear full-body identity frame and a target clip with one clearly visible main subject. Automatic identity selection can be ambiguous in crowded or heavily occluded scenes. Colour, illumination, edge and movement matching are AI-generated best efforts and should be reviewed before publishing.

The user must own or have permission to process both videos and must explicitly consent to provider processing. Temporary provider input uploads and output links expire; the server downloads the completed video immediately and stores it in the app's own media storage.
