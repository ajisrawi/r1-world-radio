# World Radio for Rabbit r1

Live radio from 245 countries and territories, sized for the r1 screen (240x282).
Plain HTML, CSS and JavaScript: no build step, API key or account.
Stations come from the community directory [Radio Browser](https://www.radio-browser.info).

## Controls

| Input | In lists | In the player |
| --- | --- | --- |
| Scroll wheel | Move selection | Change station (or volume, after tapping the speaker) |
| Side button | Open | Play / stop |
| Hold side button | Back | Back to the list |
| Touch | Tap a row | Swipe the dial, tap the heart to save |

On a computer: arrow keys = wheel, Enter = side button, Escape = back.

## Try it on a computer

Run `python -m http.server 8123` in this folder, then open http://localhost:8123.

## Install on the r1

1. Open https://ajisrawi.github.io/r1-world-radio/install.html on a computer. (To host your own copy, upload this folder to any static https host and open its `install.html`.)
2. The page shows a QR code.
3. Scan the code with the r1 camera and confirm.

## Limits

- Only https streams are listed, because an https page cannot play plain http audio.
- In December 2026, Micronesia, Saint Kitts and Nevis, Solomon Islands,
  São Tomé and Príncipe, and Timor-Leste had no https streams listed. They fill in if stations are added.
- Stations are run by third parties, so some will be offline or restricted by region.
