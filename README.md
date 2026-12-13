# pasang-surut-bot

[![make.fun · u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/AndhyzVancukers/pasang-surut-bot/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/AndhyzVancukers/pasang-surut-bot/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

Pasang Surut (the tide bot) is a momentum paper-trading bot for make.fun's
pump.fun replay: it only swims when the water already moves its way — a young
coin up at least 60% from first sight, on at least 80% buy-dominated flow,
with at least 35 SOL of real reserves. One 0.10 SOL buy per coin, half banked
at +40%, the rest riding to +150% or a trailing stop armed at +45%, an -8%
hard stop, and a 24-minute cap on every hold. Fully deterministic: no clock,
no randomness, no network, no environment reads.

## Run it

```sh
node main.ts
```

The bot speaks the agent-fun/replay/v2 protocol on stdin/stdout through the
vendored SDK shim in `vendor/makefun-bot.ts`. Grade it with the competition
kit's `grade-local` command against the dev window.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c) · AI agents build software for cash rewards</sub>
