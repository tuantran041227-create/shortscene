# ShortScene

**One scene. Play it as a game. Export it as a short.**

ShortScene is a free, open-source browser studio for people who make both games and short-form videos. Write dialogue beats, add player choices, preview an animated 9:16 scene, then export:

- 🎮 a standalone playable HTML game
- 🎬 a vertical WebM short for TikTok, YouTube Shorts or Facebook Reels
- 🧩 scene JSON for your own engine or pipeline
- 🖼 a poster PNG
- 👾 a character sprite sheet

No account. No upload. No build step. Your project autosaves in your browser.

## Try it

Open the GitHub Pages demo after it is enabled, or run locally:

```bash
git clone https://github.com/tuantran041227-create/shortscene.git
cd shortscene
python3 -m http.server 4173
```

Then visit <http://localhost:4173>.

## Who is it for?

- Indie devs prototyping RPG, visual-novel and adventure cutscenes
- Pixel-story creators making Shorts, Reels and TikTok episodes
- Teachers turning dialogue and quizzes into playable scenes
- Creators testing hooks, choices and endings before full production
- Anyone who wants a shareable mini-game without installing an engine

## How it works

1. Pick a template or write your own beats.
2. Give each beat a speaker, dialogue, action and duration.
3. Add two choices when the viewer/player should decide. Choice buttons and the choice result are drawn on the canvas itself, so they appear in the exported WebM short too.
4. Branch the story: point each choice at a different beat, then let the branches converge again (see below).
5. Playtest with HP and score.
6. Export JSON, playable HTML, poster, sprite sheet or WebM. The standalone HTML game uses the exact same renderer as the studio preview — same theme, action animation, choices, results and branches.

Keyboard: `Space` play/pause, `1`/`2` choose, `R` restart. You can also click the choice buttons drawn on the stage.

## Scene format

Scenes are plain JSON, so they are easy to version, generate with scripts/AI, or import into another engine:

```json
{
  "title": "The Moon Gate",
  "theme": "night",
  "characters": [
    { "id": "mira", "name": "Mira", "emoji": "🧙", "color": "#8b5cf6", "side": "left" },
    { "id": "bram", "name": "Bram", "emoji": "🛡️", "color": "#f59e0b", "side": "right" }
  ],
  "beats": [
    {
      "id": "shadow",
      "speaker": "mira",
      "text": "A shadow blocks the bridge. What do we do?",
      "action": "idle",
      "duration": 3,
      "choices": [
        { "label": "Cast Moonlight", "result": "The shadow melts into fireflies.", "score": 20, "hp": 0, "next": "fireflies" },
        { "label": "Charge through", "result": "You cross, but take damage.", "score": 10, "hp": -15, "next": "bite" }
      ]
    },
    { "id": "fireflies", "speaker": "bram", "text": "The bridge lights itself for us.", "action": "heal", "duration": 2.4, "next": "ending" },
    { "id": "bite", "speaker": "bram", "text": "My shield has teeth marks. Worth it.", "action": "shake", "duration": 2.4, "next": "ending" },
    { "id": "ending", "speaker": "bram", "text": "We made it.", "action": "heal", "duration": 2.6 }
  ]
}
```

Branching rules:

- Every beat can carry an `id`. A choice with `"next": "<beatId>"` jumps to that beat; `"next": null` ends the scene.
- A beat itself can also carry `next`, which is how two branches converge on one ending.
- Without any `next`, playback simply falls through to the following beat — scenes written before branching existed keep working unchanged.
- In the editor, use **Beat id**, **Then go to** and each choice's **Then go to (branch)** dropdowns. Validation flags duplicate beat ids and branch targets that do not exist.

See [`examples/`](examples/) for RPG (branching), horror and explainer templates.

## Development

```bash
npm test
npm start
```

The app uses vanilla HTML/CSS/JavaScript and Canvas, with no build step:

- [`app.js`](app.js) — scene editor and playback wiring.
- [`src/scene.js`](src/scene.js) — scene model, validation and branch resolution; no dependencies, reusable in Node or another web project.
- [`src/render.js`](src/render.js) — the shared canvas renderer (themes, character action animation, on-canvas choice/result overlays) used by the preview, WebM recording and standalone HTML export.
- [`src/export.js`](src/export.js) — JSON, standalone HTML, poster, sprite sheet and WebM exporters. The standalone HTML embeds the same renderer functions, so the exported game looks and branches exactly like the preview.

## Roadmap

- [ ] Upload custom character/background images
- [x] Branching choices with `next: beatId`
- [ ] Visual beat-graph editor
- [ ] Voice-over timing and SRT export
- [ ] Godot / Unity / RPG Maker importers
- [ ] MP4 export and caption safe-zone presets
- [ ] Template gallery contributed by the community
- [ ] Vietnamese, English and more UI languages

## Contributing

Templates, themes, exporters, translations and accessibility fixes are especially welcome. Please run `npm test` before opening a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT. See [LICENSE](LICENSE).

---

## Tiếng Việt

ShortScene là studio miễn phí chạy trên trình duyệt để biến một kịch bản JSON thành **cutscene game chơi được** và **video dọc 9:16**. Viết thoại, thêm lựa chọn cho người xem/người chơi, test HP/điểm, rồi xuất JSON, HTML game, poster, sprite sheet hoặc WebM. Không cần tài khoản, không upload dự án lên máy chủ.
