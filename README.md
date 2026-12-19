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

## Actor Replacement & Performance Transfer (Free / Local)

The **Actor & Motion Transfer** workspace (`/actor-motion-transfer`) adds two separate workflows using the official **Wan2.2 Animate 14B** open-source model. It does not use a paid video API or upload source clips to a third-party inference provider.

- **Identity swap:** Video A supplies a still identity frame; Video B supplies the action, pose, facial movement, background, and target-actor mask.
- **Identity + performance transfer:** Video A supplies the identity frame, pose sequence, and facial-movement sequence. Video B supplies its background and actor mask. The two preprocessed tracks are combined before Wan replacement inference.
- The pipeline aligns both clips to the destination aspect orientation and frame rate, extracts a selectable identity frame, performs pose/face preprocessing and target segmentation, uses Wan's replacement mode with its optional relighting LoRA, then restores Video B's original audio when requested.
- Generated results are registered in the existing Render Queue and Media Library.

### Local Wan2.2 setup

This feature is intentionally local-first. The machine running the Express API must have a compatible NVIDIA CUDA GPU, enough GPU memory for Wan2.2 Animate 14B, sufficient disk space for model checkpoints and temporary video files, and the Wan dependencies installed. The model and code are free/open-source (Apache 2.0), but GPU compute, electricity, and storage are still real requirements. A normal CPU-only or small integrated-graphics laptop is not a practical inference host. There is no hidden free cloud GPU.

1. Clone the official repository: `https://github.com/Wan-Video/Wan2.2`.
2. Follow the official installation instructions and install its Python requirements in a dedicated Python environment. The official instructions require PyTorch 2.4 or newer.
3. Download `Wan-AI/Wan2.2-Animate-14B` into a local checkpoint directory.
4. Confirm the checkpoint directory includes the official preprocessing models:
   - `process_checkpoint/det/yolov10m.onnx`
   - `process_checkpoint/pose2d/vitpose_h_wholebody.onnx`
   - `process_checkpoint/sam2/sam2_hiera_large.pt`
5. Set the local paths in `.env`:
   - `WAN_ANIMATE_REPO_DIR`: cloned Wan2.2 repository root (contains `generate.py`).
   - `WAN_ANIMATE_CKPT_DIR`: downloaded Animate-14B checkpoint root (contains `process_checkpoint` and model weights).
   - `WAN_ANIMATE_PYTHON`: Python executable from the environment where the Wan requirements are installed.
   - `WAN_ANIMATE_WORKSPACE_DIR`: optional local scratch folder with adequate free disk space.
6. Restart the Express server and open **Actor & Motion Transfer**. The readiness panel checks the paths, Python modules, FFmpeg/FFprobe, and CUDA before enabling render submission.

Example Windows configuration (replace paths with the actual locations):
```dotenv
WAN_ANIMATE_REPO_DIR=C:\\AI\\Wan2.2
WAN_ANIMATE_CKPT_DIR=C:\\AI\\Wan2.2-Animate-14B
WAN_ANIMATE_PYTHON=C:\\AI\\Wan2.2-venv\\Scripts\\python.exe
WAN_ANIMATE_WORKSPACE_DIR=D:\\Wan-Temp
```

### Input and quality guidance

- Use a single clearly visible person in each clip. The official built-in replacement mask preprocessing is designed for single-person videos; multi-person scenes need a separate subject-selection and segmentation workflow.
- Use clips with similar actor proportions and camera framing. Large body-proportion differences, heavy occlusions, fast motion, and crowded backgrounds can cause artifacts.
- Choose a clear frame from Video A where the person's face and clothing are visible. The selected still becomes the identity reference.
- Start with short tests (about 4–6 seconds) before rendering longer segments. Model inference can take a long time and needs substantial local GPU memory.
- Wan basic pose retargeting is recommended when the reference and driving actors have different body proportions, but its documentation requires a front-facing stretched pose at both the reference image and the driving clip's first frame. The UI exposes this as a toggle. The optional enhanced FLUX image-retargeting path is not bundled because it needs another large model and materially increases local compute and storage requirements.
- In performance-transfer mode, both inputs are trimmed to a common selected duration and normalized to the destination video's supported landscape or portrait model frame. Optional basic pose retargeting helps align the driving motion to the replacement actor's proportions, but requires the selected identity frame to be the first frame of Video A and both to show a front-facing, clearly visible stretched pose; the UI aligns those timestamps when enabled and the option can be disabled for other starting poses. Padded model borders are cropped back to the destination video's original aspect ratio after inference; the destination audio is optionally restored.
- Review the generated clip frame by frame. Relighting helps the model adapt the actor to the destination scene, but no model can guarantee perfect identity, anatomy, lighting, occlusion, or frame-to-frame consistency on every shot.

The application checks local readiness and disables the submit action when the Wan model, required checkpoints, Python dependencies, FFmpeg, or CUDA GPU are unavailable. Cloud-hosted deployments without a configured GPU cannot run this local feature; run the API on a compatible GPU workstation/server or attach a self-hosted GPU execution service.

### Official model references

- Wan2.2 source: `https://github.com/Wan-Video/Wan2.2`
- Animate-14B model and Apache 2.0 license: `https://huggingface.co/Wan-AI/Wan2.2-Animate-14B`
- Official preprocessing guide: `https://github.com/Wan-Video/Wan2.2/blob/main/wan/modules/animate/preprocess/UserGuider.md`
