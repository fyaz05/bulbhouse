# WiZ local protocol

What one WiZ colour bulb does on the local network, tested with a small request tool and this app.

- **Bulb:** `ESP25_SHRGB_01`. It updated itself from firmware **1.38.0 to 1.39.4** during testing on 24 December 2026.
- **Setting:** the WiZ app allowed local communication for all controls.

Other models and firmware can behave differently. Each item is marked:

| Mark | Meaning |
|---|---|
| ✅ | Confirmed on this bulb |
| 💬 | Reported by others, not confirmed here |
| ❓ | Unknown |

Where the firmware matters, it is given in brackets.

## Basics

- ✅ JSON over UDP. Requests go to port **38899**; the bulb answers the port that asked.
- ✅ Request: `{"method":"getPilot","id":7,"params":{}}`. The bulb repeats `id`, so replies can be matched to requests.
- ✅ Replies hold `result` or `error`, and `"env":"pro"`.
- ✅ Packets get lost and sometimes arrive twice. Send one command at a time, retry, and never retry an old value after sending a newer one.
- ✅ A reply took about 107 ms (1.38.0) and 193 ms (1.39.4) in the middle of 30 reads, and up to about 0.7 s. The two runs were not made under controlled conditions.

| Error | Seen when |
|---|---|
| `-32602` Invalid params | ✅ A value is out of range (such as speed 9), or a request needs parameters. ✅ Also an unsigned write before local control was allowed (1.38.0) |
| `-32605` Security error | ✅ A write with a signature the bulb didn't accept, before local control was allowed (1.38.0) |
| `-32601` Method not found | 💬 The method is not available on this model |
| `-32600` Invalid request | ✅ `setUserConfig` sent locally. 💬 The method is only accepted from the cloud |

## Reading

✅ All of these answer without parameters (both firmware versions):

| Method | Useful content |
|---|---|
| `getPilot` | Current state: `state`, `dimming`, `temp`, `r g b c w`, `sceneId`, `speed`, `rssi` |
| `getSystemConfig` | Model, firmware, home and room IDs |
| `getDevInfo` | Model, MAC, flash details |
| `getModelConfig` | `minDimLevel` (1), `cctRange` (2200–6500 K), LED driver details |
| `getUserConfig` | Fade times (500 ms), power-on settings, `dim2WarmPoints`, `autoUpd` (1: updates itself) |
| `getCctTable` | How each white is mixed from the five LED channels |
| `getTime` | Bulb clock; it matched the computer to within a second |
| `getFavs`, `getEffect`, `getScenario`, `getSensorConfig`, `getColorProfile`, `getPowerProfile`, `getWifiBeaconing`, `getWifiProcessing`, `getIotpOTAStatus`, `getAcc` | Mostly defaults or empty on this bulb |
| `getPower` | Always 0 here, even at full brightness |

✅ `getTelemetry` and `getLuxSensing` return `-32602` without parameters. ❓ What they need.

## `setPilot`

| Parameter | Range | Notes |
|---|---|---|
| `state` | true / false | ✅ |
| `dimming` | 1–100 | ✅ 1, 3, 5 and 10 are accepted. 1 is visibly dimmer than 3; 3 and 5 look alike. No flicker seen in Warm White. ❓ 0 |
| `temp` | 2200–6500 K | ✅ Values outside are accepted but moved to the nearest limit (1800 → 2200, 7000 → 6500) |
| `r` `g` `b` | 0–255 | ✅ |
| `w` `c` | 0–255 | ✅ Warm and cool white LEDs, alone or mixed into a colour. Tested at 200 alone, and `w` at 80 and 100 in a colour |
| `sceneId` | see below | ✅ |
| `speed` | 10–200 | ✅ 9 and 201 return `-32602`. Ignored if sent with `state` but without `sceneId` |

- ✅ `dimming` alone keeps the current scene, colour or white.
- ✅ After dimming to 1% and turning off, the bulb still reports 1%. Send `dimming` along with `state:true` to come back brighter.
- 💬 wiz-re found that values below 10 are rejected (`ESP24_SHRGB_01`). That is not true of this bulb.
- 💬 `fadeIn` and `fadeOut` are accepted but ignored; fade time can only be changed from the cloud.

### Scenes

✅ 1–32 are in the app; not every one was checked by eye. The names follow pywizlight. wiz-re numbers many of them differently.

| ID | Name | Seen on this bulb |
|---|---|---|
| 33 | Diwali | ✅ Slowly changing colours, uses `speed` |
| 34 | White | ✅ Steady neutral white, reported as 4000 K |
| 35 | Alarm | ✅ **Flashes.** Left out of the app |
| 36 | Snowy sky | ✅ Slow cool whites or blues, uses `speed` |
| 40 | Dim-to-warm | ✅ Warmer at 10% than at 100%. Doesn't report `temp` |
| 201–204, 256–265, 1000 | Sync, custom modes, Rhythm | 💬 Listed by pywizlight |

## Temporary effects

Tested on 1.39.4, unsigned, from warm white at 50%. The app doesn't use these.

| Command | Result |
|---|---|
| `setEffect` `{"preview":{"state":1,"duration":4,"cct":6500}}` | ✅ Shows that white for about 4 seconds, then returns to the previous light by itself. `duration` is in seconds |
| `pulse` `{"delta":30,"duration":1500}` | ✅ One rise in brightness and back, same colour. A negative `delta` dips instead. `duration` is in milliseconds; the bulb reported the pulse for about 3 seconds |
| `setEffect` `{"stepOff":{"state":1,"duration":6000}}` | ✅ Turns off **straight away**, in three tries. wiz-re describes it as a delayed turn-off, so it can't replace a sleep timer here |

- ✅ While one runs, `getPilot` adds `"effect":"preview"` or `"effect":"pulse"`.
- ✅ **During a pulse, `getPilot` is misleading:** it reported scene 248 and an old colour, while the light stayed warm white. Ignore the colour until `effect` is gone.
- ✅ `getEffect` answers with `{"effect":{"state":false}}` when nothing is running.
- ❓ Previews with colours, scenes or `elm` steps, and the repeating `pulse` mode of `setEffect`. The last one was skipped because it may flash.

## Settings kept in the bulb

`getUserConfig` holds what the wall switch does (WiZclick) and a few other settings:

| Field | Meaning |
|---|---|
| `wizc1`, `wizc2` | 💬 Light when switched on, and when switched off and on again within 5 seconds. `mode` starts with a scene ID; this bulb has 11 (Warm White) and 14 (Night Light). `opts.dim` is the brightness |
| `po` | 💬 `true` returns to the last light instead of using WiZclick. This bulb: `false` |
| `fadeIn`, `fadeOut` | ✅ Milliseconds. This bulb: 500 and 500 |
| `dftDim` | ✅ Default brightness. This bulb: 100 |

- ✅ **They can't be changed locally.** `setUserConfig` with `fadeIn`, `fadeOut`, `dftDim`, `po` and `userConfigTs` was refused with `-32600` (1.39.4, one try, using the values the bulb already had). Nothing changed. This agrees with wiz-re, which found the method is only accepted from the cloud.
- Use the WiZ app to change them.

## Pushed updates

1. ✅ Listen on UDP port **38900**.
2. ✅ Send `registration` with `phoneIp` (this computer), `phoneMac` (any made-up address) and `register: true`. It works unsigned.
3. ✅ The bulb sends `syncPilot` with its full state in `params`.

- ✅ One arrives right after registering, then about every 5 seconds (`"src":"hb"`).
- ✅ A change sent over the local network is pushed at once (`"src":"udp"`), 86–503 ms after the command in four tries.
- ✅ Updates stop if the registration isn't renewed. The last one came 26 s (1.38.0) and 21 s (1.39.4) after registering, one run each. This app renews every 15 seconds; pywizlight uses 20.
- ✅ Updates can be lost, so ask with `getPilot` when they stop.
- 💬 `firstBeat` is sent when a bulb starts up.
- ✅ Changes made in the WiZ app show up on this app's page. ❓ How fast, and the exact lifetime of a registration.

## Signed commands

💬 The scheme, from [pywizlight PR 216](https://github.com/sbidy/pywizlight/pull/216):

1. Add `sigTs` (Unix time in seconds) to `params`.
2. Make an HMAC-SHA256 of the compact JSON of `params`. The key is the hex-decoded `udp_signing_key` exported by the WiZ app.
3. Send it, base64-encoded, as `hmac`, with `"env":"pro"`.

It also reports that a `sigTs` 30 seconds old is accepted and one 60 seconds old is refused.

- ✅ Before local control was allowed, unsigned writes failed with `-32602` and writes signed with the saved key failed with `-32605` (1.38.0).
- ✅ Afterwards, unsigned writes work, and so did writes with a wrong signature (1.38.0). Unsigned writes still work on 1.39.4.
- ✅ Replies and pushed updates carry no `hmac` now, so a key can't be checked against them.
- ❓ Why the saved key didn't match. The signing code gives pywizlight's known answer and the clocks agree, so an old key, or one from another WiZ home, is the likeliest cause.

To allow local control, open the WiZ app: **Settings → Security → Allow local communication**. Any device on the network can then control the bulb.

## Not tested, on purpose

- 💬 `setState` is described by wiz-re as working locally, like `setPilot` but without turning the light on.
- 💬 `setFavs`, `setWiZClick`, `setSchd`, `setWifi`, `updateOta`, `reboot` and similar are described as cloud-only.
- 💬 `reset` may be accepted locally and erases the bulb's setup. **Don't send it.**

## Sources

- [alxgmpr/wiz-re](https://github.com/alxgmpr/wiz-re): firmware analysis of `ESP24_SHRGB_01`, 1.30.1 and 1.36.1
- [sbidy/pywizlight](https://github.com/sbidy/pywizlight): Python library, scene names, signing
- [andrewmk/WiZ-lamp-control](https://github.com/andrewmk/WiZ-lamp-control): basic control of `ESP25_SHRGB_01`, 1.38.0
