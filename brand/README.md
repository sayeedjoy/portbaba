# Port Baba brand

The mark is **Red Mouth**: an ethernet socket whose opening is filled red. The port is dead; no symbol needed.

![App icon](app-icon.png)

## Files

| File | Use it for |
| --- | --- |
| `app-icon.svg` / `app-icon.png` | The app icon: graphite tile, white socket, red opening. Windows, Linux, in-app, favicon, store listings. |
| `app-icon-macos.svg` | The same icon inset to Apple's 824 px grid, so it sits at the right size in the Dock. Source of `icon.icns`. |
| `app-icon-small.svg` | Small-size cut for 16–32 px: bigger glyph so the red opening stays a clear block, no rim. Source of `32x32.png` and the 16/24/32 layers of `icon.ico`. |
| `mark.svg` | Flat mark on light backgrounds: ink socket, red opening. |
| `mark-reversed.svg` | Flat mark on dark backgrounds: white socket, red opening. |
| `mark-black.svg` / `mark-white.svg` | One-colour versions, for print, embossing, or anywhere red isn't available. The opening stays empty here, never filled in the socket's colour. |
| `lockup.svg` / `lockup-reversed.svg` | Mark with "Port Baba" in Geist SemiBold, converted to outlines. |

Use the app icon wherever the product appears as an app (dock, taskbar, tray, store, favicon). Use the flat mark or the lockup in documents, the README, slides and the website.

## Colour

| Name | Hex | Where |
| --- | --- | --- |
| Ink | `#171717` | Flat socket on light; the wordmark |
| Kill red | `#d91f26` | The opening (flat). Same red as the app's Kill buttons |
| Red highlight | `#ff5c5c` | Top of the opening's gradient in the app icon only |
| Graphite | `#2a2a2c` → `#0b0b0c` | App tile, top to bottom |

The opening is the only red. Don't recolour the socket, and don't use the gradient on the flat mark.

## Spacing and size

- **Clear space:** keep at least one socket wall (the solid band between the mouth and the outer edge, about ⅕ of the mark's width) clear on every side.
- **Minimum size:** flat mark 16 px; below 32 px use `app-icon-small.svg` for icons. Lockup no narrower than 120 px.
- **Lockup:** the cap height of "Port Baba" is about half the socket's height, and the caps are centred on it. Don't re-set the name in another font or weight; use the outlined lockup files.

## Don't

- Rotate, skew, or outline the mark.
- Put the red mark on a red or busy background; use `mark-white.svg` there.
- Add a symbol (×, slash, power) inside the opening; the red fill is the message.
- Fill the opening with the socket's own colour; a one-colour mark leaves it open.
- Rebuild the name in live text; the lockup files are already outlined.

## Rebuilding

Edit the geometry in `build.py`, not the SVGs (needs `pip install fonttools brotli`):

```bash
python brand/build.py
```

Then regenerate the app icons from a 1024 px render of `app-icon.svg` (any SVG renderer; headless Chrome works):

```bash
pnpm tauri icon brand/app-icon.png                  # writes src-tauri/icons
```

After that:

1. Replace `src-tauri/icons/icon.icns` with one generated from `app-icon-macos.svg`, using `pnpm tauri icon <png> -o <tmp dir>`.
2. Replace `32x32.png` with a render of `app-icon-small.svg`, and rebuild `icon.ico` so its 16, 24 and 32 px layers come from the small cut.
3. Delete the `android/`, `ios/` and `64x64.png` outputs. This is a desktop-only app.
4. Render `app-icon.svg` at 256 px to `public/portbaba.png` for the favicon.

The name is set in Geist (SIL Open Font License), which permits use in a logo.
