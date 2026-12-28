# Contributing to ShortScene

Thanks for helping creators make playable scenes and vertical shorts.

## Good first contributions

- A new template in `examples/`
- A new visual theme
- A translation
- An exporter for a game engine or video workflow
- Accessibility and mobile UX fixes
- Documentation with a real creator workflow

## Development

```bash
npm test
npm start
```

Open <http://localhost:4173>, make your change, and test at desktop and mobile widths.

## Pull requests

- Keep the app dependency-free unless a dependency clearly earns its place.
- Do not upload user projects or add tracking.
- Add tests for scene-model changes.
- Use original assets or assets with a license that allows redistribution.
- Explain the creator problem your change solves.

## Templates

Template JSON must pass `validateScene`, avoid copyrighted characters, and be understandable without private context.
