# Countdown to 2027: live New Year fireworks, voice and music

**Live:** [new-year.siquijor.workers.dev](https://new-year.siquijor.workers.dev/)
**See the midnight moment any time:** [new-year.siquijor.workers.dev/?preview=13](https://new-year.siquijor.workers.dev/?preview=13)

![Midnight: "Happy New Year 2027" while a firework writes 2027 in the sky over the harbour](docs/midnight.jpg)

A New Year's Eve countdown built to be watched together, sent to friends and embedded on other sites. It counts down to midnight wherever the viewer is. A crowd counts down the last ten seconds and screams "Happy New Year!", a choreographed fireworks finale bursts exactly at 00:00:00, and a party track kicks in as the year rolls over. The fireworks, the city and the music are generated live in the browser; the crowd, the street noise and the firework sounds are real recordings.

## Why I built it

Most countdown pages are a timer on top of a stock video. They look the same for everyone, they trust whatever time the device says, and there's nothing to see once the year changes. But New Year's Eve is something you share: you send it to family on Messenger or WhatsApp, you watch it with friends in other places, and at midnight it should feel like a show.

I also wanted it to sound like New Year's Eve here in the Philippines: torotot, motorbikes revving, firecrackers and everyone shouting. So I wrote the fireworks engine myself, used real recordings for the crowd and the street, and made it easy to send to someone or embed on another site.

## What I built

### A fireworks engine, written from scratch

- **WebGL2 renderer.** Up to 16,000 particles are simulated on the CPU in typed arrays and drawn as motion-blurred capsules. Light trails persist across frames, a six-level HDR bloom adds glow, and ACES tone mapping finishes the image. A Canvas 2D renderer takes over where WebGL2 isn't available.
- **Twelve shell types:** peony, chrysanthemum, willow, kamuro, palm, ring and double ring, crossette (each star splits into four), heart, strobe, crackle, salute, and **text shells** that write the year, or a friend's name, in the sky.
- **A harbour city.** A seeded skyline with lit windows, a suspension bridge and blinking aviation beacons sits on rippling water that reflects every burst. Bursts light the haze and the building faces around them.
- **Adaptive quality.** Resolution and particle density step down automatically if a device can't hold a smooth frame rate.

### The midnight moment

- **Four phases.** The countdown uses rolling odometer digits. The final minute turns into a clock dial that empties second by second. The last ten seconds are giant gold numbers with shockwaves and a dimmed sky. At midnight the year flips on an odometer, with a flash, confetti cannons and the finale.
- **A choreographed finale.** About thirty seconds of scripted shells: an opening fan, rings, hearts, the year in fireworks, willow curtains, gold crowns and a closing salute. The first shells launch before midnight so they burst exactly on the stroke of twelve.
- **A real crowd.** The last ten seconds are a real crowd counting down, with two clear voices underneath, timed so its cheer lands exactly on midnight. Then the street erupts the way it does in the Philippines: screams and cheering, torotot-style party horns, motorbikes revving, car horns and firecracker strings, plus people yelling with noisemakers on a real New Year's Eve. A real party crowd murmurs under the final minute, and a host voice calls out "One minute to go" and "Thirty seconds".
- **A generated soundtrack.** Ambient pads and bells slowly build toward midnight, and a riser and a heartbeat carry the last ten seconds. At midnight a 124 bpm party track takes over: four-on-the-floor drums, a pumping bass, bright chord stabs, an original hook and an upbeat Auld Lang Syne (traditional, public domain). All of it is synthesized live with Web Audio.
- **Real fireworks sound.** Every burst plays one of a dozen real firework recordings, pitched, panned and filtered by distance, with real whistles and firecracker pops.

### Shared, wherever you are

- **Everyone's own midnight.** The countdown follows the viewer's time zone. `?tz=` links can fix it to a city instead.
- **Midnight around the world.** A live strip of thirteen cities, from Kiritimati to Honolulu, shows which ones have already welcomed the new year and which is next.
- **Server time sync.** The page reads the host's `Date` header and corrects devices whose clock is more than two seconds off.
- **Personal greetings.** With `?to=Maria&from=Kyle`, the countdown shows who is counting down with you. At midnight the greeting appears and the name is written in fireworks.
- **Sharing.** A share sheet covers the native share menu, WhatsApp, Messenger (mobile), Facebook, X, Telegram and email. Rich link previews use Open Graph and Twitter cards, with an image rendered by the engine itself.
- **Embedding.** An iframe code generator (responsive 16:9, fixed or square) and a compact embed layout work on any site. oEmbed discovery is included.

## Screenshots

| Final ten seconds | The finale |
| --- | --- |
| ![Giant gold 9 inside a clock dial with ten glowing ticks](docs/final-ten.jpg) | ![Gold willow and violet bursts behind "Happy New Year 2027"](docs/finale.jpg) |

| The live countdown | Share a personal greeting |
| --- | --- |
| ![Countdown digits with fireworks over the city and the world strip below](docs/countdown.jpg) | ![Share dialog with To and From fields and share buttons](docs/share.jpg) |

| Phone: countdown | Phone: a personal greeting at midnight | Embedded on another site |
| --- | --- | --- |
| ![Phone countdown with fireworks](docs/mobile-countdown.jpg) | ![Phone celebration: To Maria, with love from Kyle](docs/mobile-greeting.jpg) | ![Compact embed with fireworks and an Open full screen button](docs/embed.jpg) |

## Tech

- **App:** TypeScript (strict), Vite, no UI framework. A small orchestrator coordinates a cue timeline around midnight, the show director, the views and the audio engine.
- **Graphics:** WebGL2 and GLSL (instanced capsules, ping-pong trail buffers, a bloom mip chain, procedural sky and water), Canvas 2D (skyline, confetti, fallback renderer) and the Web Animations API for the type.
- **Audio:** Web Audio API (FM and subtractive synths, convolution reverb, compressor, a lookahead scheduler). Real recordings (Freesound and Mixkit) are cut, aligned and mixed into small MP3s by a Node script; the host lines come from Kokoro-82M.
- **Platform:** `Intl` time-zone maths, `<dialog>`, the Popover API, the Web Share API and the Fullscreen API. Fraunces and Manrope are self-hosted.
- **Quality:** Node test runner unit tests for the time-zone and countdown logic, plus Playwright end-to-end tests: countdown, preview through midnight, personal links, embed mode and the share and embed dialogs.
- **Hosting:** Cloudflare Workers static assets.

## Accessibility and performance

- Respects `prefers-reduced-motion`: no shake or flash, fewer and gentler fireworks, no strobing stars.
- Screen readers hear milestone announcements (one minute, ten seconds, Happy New Year) and get a labelled timer, without a per-second flood.
- Keyboard shortcuts: Space launches a firework, M toggles sound, F goes full screen.
- Holds 60 fps through the finale on an integrated laptop GPU. The JavaScript bundle is about 30 KB gzipped.

## Status

Live for New Year's Eve 2026 into 2027. Visitors can watch the real countdown, send personal greetings and embed it on their own sites.

## Credits

- Crowd countdown: ["countdownandcheer_01" by xtrgamr](https://freesound.org/s/239496/) (CC BY 4.0).
- New Year's Eve yelling and noisemakers: [TRP](https://freesound.org/s/573624/) (CC0). Firecracker string: [Lenguaverde](https://freesound.org/s/380157/) (CC0).
- Cheers, screams, party crowd, party horns, motorbikes, car horns, voices counting and fireworks: [Mixkit](https://mixkit.co/) (Mixkit Sound Effects Free License).
- Host voice: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0).
- Fonts: Fraunces and Manrope (SIL Open Font License).
- Auld Lang Syne: traditional, public domain.
