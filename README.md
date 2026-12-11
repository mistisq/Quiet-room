# Quiet Room

Quiet Room is an ambient soundscape and focus timer. Open `index.html` in a browser to run it. It uses plain HTML, CSS, and JavaScript, and plays four bundled recordings when served over HTTP. When a recording is unavailable, the corresponding sound is synthesized locally.

Choose a mood, adjust the sound layers, and select **Start session** to turn on audio. Tap a layer’s icon to mute or restore it. With the slider focused, Space or Enter does the same. The 25-, 45-, and 90-minute sessions show a quiet progress bar and fade out at the end. Choose **No Timer** for continuous playback.

**Random Vibe** chooses a mood, sound mix, duration, and note. The browser remembers your settings. When the app is hosted at a URL the recipient can open, **Copy mix link** lets you share those settings.

## Publish to Cloudflare Pages

Connect the GitHub repository, choose `main` as the production branch, and set the framework preset to **None**. Use `exit 0` for the build command and `/` for the build output directory. Leave the root directory and environment variables at their defaults.

## Development checks

The GitHub Actions workflow runs Chromium smoke tests on pull requests and pushes to `main`. The site itself needs no build tools or browser-test dependencies.

## Sound credits

The bundled loops were edited from the supplied recordings.

- **Cosmic Scapes** — Relaxing Smoothed Brown Noise (294838)
- **SoundReality** — Rain Sound (550289), Fire Forest 2 (377740), Wind Lake SFX (522908)
