<p align="center"><img src="brand/app-icon.svg" width="96" alt=""></p>
<h1 align="center">Bulbhouse</h1>
<p align="center">Every light at home, on one screen.<br>A Windows app for WiZ, Philips Hue and Wipro/Tuya bulbs, on your own Wi-Fi. No account, no cloud.</p>

Install it, join the same Wi-Fi or hotspot as your lights, and press Connect. Tap a window of the house to switch a room, drag it to dim, or drag along the evening to see and plan what comes next.

Routines run while Bulbhouse is open. Minimised is fine; closing it quits. "Start with the computer" in Settings opens it minimised.

On its first start it brings over lights, rooms and routines from WiZ Control. The old file is only read.

## Building it yourself

You need [Bun](https://bun.sh), [Node.js](https://nodejs.org) 22.18 or newer, and [Rust and the tools Tauri asks for](https://tauri.app/start/prerequisites/).

```bash
bun install
bun run app          # the app, while working on it
bun run app:build    # the app and its installer, in src-tauri/target/release
bun run dev          # only the screens, with the demo home, at http://localhost:5190
```

## How it is put together

| Folder | What it holds |
| --- | --- |
| `core/` | The engine: brands, routines, saving. It knows nothing about the system it runs on (`core/system.ts` says what it needs) |
| `src/` | The screens. `src/lib/native.ts` runs the engine inside the window |
| `src-tauri/` | The Rust part: network messages, the data file, the window. It refuses to send anything outside your home |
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
```

No test contacts a real light.

## Releases

A tag such as `v1.0.0` makes GitHub build the installer and publish it.

Tried with real WiZ bulbs. Hue and Tuya support follows their documented protocols and is tested against pretend devices, not yet against real ones.

## Credits

Bulbhouse grew out of [WiZ Control](https://github.com/realanshuman/wiz-control) (MIT). It is not affiliated with WiZ, Philips Hue, Signify, Wipro or Tuya; their names are used only to say which bulbs it works with.

The text is set in Google Sans Flex, cut down to Latin letters, under the [SIL Open Font License](src/fonts/OFL.txt). Google has nothing to do with Bulbhouse.
