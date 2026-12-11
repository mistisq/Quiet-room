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

## App downloads

The self-contained download site is in `downloads/`. With the current Cloudflare Pages settings, merging this update adds the page at `https://quiet-rooms.pages.dev/downloads/`. For a separate Cloudflare Pages project, create a **Direct Upload** project and upload the contents of that folder together. For a Git-connected project, set **Framework preset** to **None**, **Build command** to `exit 0`, and **Build output directory** to `downloads`. In either case the Browser Test button opens `https://quiet-rooms.pages.dev/`.

The Android APK is a signed test build for sideloading on Android 8.0 and up, with an up-to-date Android System WebView. The portable Windows EXE targets Windows 10/11 x64 and requires [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The EXE is unsigned. Both bundle the web app and its recordings for offline use.

### Rebuild the native apps

Run the following from the repository root. Each build writes its binary into `downloads/`. Refresh the checksums after rebuilding.

- **Android** uses JDK 21, Android platform 35, Android build tools 35, and `zip`. Set `ANDROID_JAR`, `ANDROID_BUILD_TOOLS`, `QUIET_ROOM_KEYSTORE`, and `QUIET_ROOM_KEYSTORE_PASSWORD`, then run `bash packaging/build.sh android`. Set `QUIET_ROOM_KEY_ALIAS` if your alias differs from `quiet-room`. Keep your own signing key private and reuse it for updates. An APK signed with a different key cannot update the supplied test installation in place.
- **Windows** uses Go 1.25.5 or newer. Run `bash packaging/build.sh windows` to cross-compile the x64 EXE. Set `GO_BIN` if your Go executable is outside your PATH.
- Generate checksums with `(cd downloads && sha256sum quiet-room.apk quiet-room.exe > SHA256SUMS.txt)`.
