# zodiac ludo · tài liệu

Bộ tài liệu thiết kế gồm 19 tài liệu chia 6 nhóm, đánh số theo nhóm để thêm tài liệu mà không phải đánh số lại.

Bắt đầu ở [docs/README.md](docs/README.md) — readme & governance: cách đọc, bản đồ tài liệu, quy ước id, vòng đời trạng thái, definition of done.

```
docs/
├─ README.md                          00 readme & governance
├─ 01-product-spec.md
├─ 02-architecture-overview.md
├─ 03-glossary.md
├─ 10-game-rules.md
├─ 11-rules-engine.md
├─ 12-bot-ai.md
├─ 20-ux-game-flow.md
├─ 21-client-architecture.md
├─ 22-3d-assets.md
├─ 30-multiplayer-protocol.md         v1.1
├─ 31-room-session-lifecycle.md       v1.1
├─ 32-backend-architecture.md         v1.1
├─ 33-data-persistence.md             v1.2
├─ 40-security-fair-play-privacy.md   v1.1
├─ 41-operations-delivery.md
├─ 50-test-strategy.md
├─ 60-decision-log.md                 mục lục adr
├─ 61-risks-open-questions.md
├─ adr/
│  ├─ ADR-0001-client-stack.md
│  ├─ ADR-0002-state-format-and-rng.md
│  ├─ ADR-0003-protocol-sequence-snapshot.md
│  ├─ ADR-0004-durable-object-per-room.md
│  ├─ ADR-0005-persistent-storage.md
│  ├─ ADR-0006-identity-and-fair-play.md
│  ├─ ADR-0007-cicd-and-environments.md
│  └─ ADR-0008-leaderboard-scoring.md
└─ diagrams/
   ├─ context.puml
   ├─ containers.puml
   └─ room-state-machine.puml
```

## release gate

Tài liệu phải ở trạng thái approved trước khi release đó bắt đầu code.

- v1.0: 00, 01, 02, 03, 10, 11, 12, 20, 21, 22, 41, 50, 60, 61
- v1.1: 30, 31, 32, 40
- v1.2: 33

## thứ tự viết

Luật trước engine, engine trước giao thức: 00 → 01 → 03 → 02 → adr → 10 → 11 → 12 → 20 → 21 → 22 → 41 → 31 → 30 → 32 → 40 → 33.

## sơ đồ

Nguồn PlantUML ở `docs/diagrams/`. Render bằng plantuml cli hoặc extension PlantUML trong editor:

```
plantuml docs/diagrams/*.puml
```
