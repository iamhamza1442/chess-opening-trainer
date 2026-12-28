# OpeningLab — Interactive Chess Opening Trainer

An interactive chess opening trainer inspired by Chess.com's dark workspace. Learn high-impact openings and their key variations with guided move explanations, practice interactively with hints and mistake feedback, and earn mastery badges synced to your account.

## Features

- **Curated Repertoire (8 Openings, 24 Variations, 294 Validated Moves)**:
  - **White**: Italian Game (Giuoco Piano, Fried Liver, Evans Gambit), Queen's Gambit (QGD, QGA, Slav Counter), London System (Classical Pyramid, Anti-`...c5`, Jobava Attack), Ruy Lopez (Morphy Closed, Exchange, Berlin Counter).
  - **Black**: Sicilian Defense (Najdorf, Dragon, Alapin Counter), Caro-Kann Defense (Classical, Advance, Exchange), French Defense (Advance Counter, Classical Steinitz, Tarrasch Counter), King's Indian Defense (Classical Main Line, Sämisch Counter, Fianchetto Setup).
- **3-Stage Intuitive Training Flow**:
  - **Learn**: Guided walkthrough with green directional coach arrows, strategic commentary on every move, key ideas, VCR controls, and auto-play.
  - **Practice**: Interactive sparring with click-to-move and drag-and-drop, instant mistake coaching, strategic text clues, and optional move arrows.
  - **Mastery Drill**: Hint-free recall exam that awards **Mastered** status upon completing a flawless 100% run (or two 90%+ runs with zero hints).
- **Progress & Mastery Tracking**: Per-variation status (`Not Started`, `Learning`, `Practicing`, `Mastered`), accuracy tracking, White vs. Black mastery breakdown, and recent training history synced via Google Sign-In.
- **Customizable Board & Audio**: 4 tournament board themes (Classic Green, Tournament Walnut, Grandmaster Slate, Emerald Club), coordinates toggle, and synthesized audio feedback.

## Local Development

```bash
bun install
bun run verify:openings
bun run dev
```

## Production Build & Run

```bash
bun run build
npm start
```
