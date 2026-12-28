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
3. Add two choices when the viewer/player should decide.
4. Playtest with HP and score.
5. Export JSON, playable HTML, poster, sprite sheet or WebM.

Keyboard: `Space` play/pause, `1`/`2` choose, `R` restart.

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
      "speaker": "mira",
      "text": "A shadow blocks the bridge. What do we do?",
      "action": "idle",
      "duration": 3,
      "choices": [
        { "label": "Cast Moonlight", "result": "The shadow melts into fireflies.", "score": 20, "hp": 0 },
        { "label": "Charge through", "result": "You cross, but take damage.", "score": 10, "hp": -15 }
      ]
    }
  ]
}
```

See [`examples/`](examples/) for RPG, horror and explainer templates.

## Development

```bash
npm test
npm start
```

The app uses vanilla HTML/CSS/JavaScript and Canvas. The scene model in [`src/scene.js`](src/scene.js) has no dependencies and can be reused in Node or another web project.

## Roadmap

- [ ] Upload custom character/background images
- [ ] Branching beat graph instead of linear choices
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
