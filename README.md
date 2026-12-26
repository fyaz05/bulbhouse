<p align="center"><img src="brand/app-icon.svg" width="96" alt=""></p>
<h1 align="center">Bulbhouse</h1>
<p align="center">Every light at home, on one screen.<br>An app for Windows and Android, for WiZ, Philips Hue and Wipro/Tuya bulbs on your own Wi-Fi. No account, no cloud.</p>

Install it, join the same Wi-Fi or hotspot as your lights, and press Connect. Tap a window of the house to switch a room, drag it to dim, or drag along the evening to see and plan what comes next.

Routines run while Bulbhouse is open. Minimised is fine; closing it quits. "Start with the computer" in Settings opens it minimised.

On an Android phone (Android 7 or newer) routines run only while Bulbhouse is open on the screen: Android puts apps to sleep once you leave them. The phone and the computer each keep their own lights and routines. "Backup" in Settings carries names, rooms and routines from one to the other; find the lights there first.

On its first start on Windows it brings over lights, rooms and routines from WiZ Control. The old file is only read.

## Building it yourself

You need [Bun](https://bun.sh), [Node.js](https://nodejs.org) 22.18 or newer, and [Rust and the tools Tauri asks for](https://tauri.app/start/prerequisites/).

```bash
bun install
bun run app          # the app, while working on it
bun run app:build    # the app and its installer, in src-tauri/target/release
bun run android:build # the Android app, see below
bun run dev          # only the screens, with the demo home, at http://localhost:5190
```

### For Android

It also needs [what Tauri asks for on Android](https://tauri.app/start/prerequisites/#android): Java 21, the Android SDK (platform 36, build tools 36.0.0), NDK 28 and Rust's Android targets, with `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` set. On Windows, switch on Developer Mode.

`bun run android:build` makes one APK for today's phones (arm64), in `src-tauri/gen/android/app/build/outputs/apk`. Without a key of your own it is signed with this computer's debug key: fine for your own phone, not for giving to others. For that, make a key and describe it in `src-tauri/gen/android/keystore.properties` (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`), which Git ignores. Android only updates an app that is signed with the same key.

## How it is put together

| Folder | What it holds |
| --- | --- |
| `core/` | The engine: brands, routines, saving. It knows nothing about the system it runs on (`core/system.ts` says what it needs) |
| `src/` | The screens. `src/lib/native.ts` runs the engine inside the window |
| `src-tauri/` | The Rust part: network messages, the data file, the window. It refuses to send anything outside your home |
| `src-tauri/gen/android/` | The Android project. `MainActivity.kt` holds what only a phone needs: the Wi-Fi, the edges of the screen, the Back button |
| `docs/PROTOCOL.md` | What is known about how WiZ bulbs talk |
| `brand/` | The logo. After changing it, `bun run icons` draws every icon again |
| `src-tauri/installer/` | How the installer looks. `bun run installer` draws its pictures again |

## Tests

```bash
bun run check         # types
bun run test          # the engine
bun run build         # the next two use the built screens
bun run test:screens  # every screen: tasks, narrow windows, accessibility, speed
bun run test:native   # the engine inside the window
bun run test:app      # the real app: opening, closing, routines while minimised (after app:build)
bun run test:android  # the Android app on a running emulator (after: bunx tauri android build --debug --apk --target x86_64)
```

No test contacts a real light.

## Releases

A tag such as `v1.0.1`, the same as the version in `package.json` and `src-tauri/Cargo.toml`, makes GitHub build the Windows installer and the Android app and publish both. For Android it needs two secrets in the repository: `ANDROID_KEY`, the signing key file (alias `bulbhouse`) as base64, and `ANDROID_KEY_PASSWORD`. Keep a copy of both elsewhere: without them nobody can update the app they have. Started by hand under Actions, it builds without publishing.

Tried with real WiZ bulbs. Hue and Tuya support follows their documented protocols and is tested against pretend devices, not yet against real ones.

## Credits

Bulbhouse grew out of [WiZ Control](https://github.com/realanshuman/wiz-control) (MIT). It is not affiliated with WiZ, Philips Hue, Signify, Wipro or Tuya; their names are used only to say which bulbs it works with.

The text is set in Google Sans Flex, cut down to Latin letters, under the [SIL Open Font License](src/fonts/OFL.txt). Google has nothing to do with Bulbhouse.
