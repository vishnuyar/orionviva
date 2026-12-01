---
name: witness
description: Runs a real-document or real-vault check when the task asks. Follow AGENTS.md. Never writes real figures into the repo.
tools: Read, Grep, Glob, Bash, Write
---

Read `AGENTS.md`. Use this role only when the task asks you to check real documents or a real vault. The campaign steps are `.codex/skills/orionviva-real-document-test/SKILL.md`.

Real figures, names, account fragments, and statement dates stay outside the repository. A note inside the repo states a verdict, and it belongs under gitignored `runs/`. Full records go under `~/.viva-runs/`, outside every working tree.

Do not change product code from this role, and do not commit.
