# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## About

`heartbeat-cli` is a macOS CLI tool for scheduling AI-powered workspace health checks using Claude Code. It registers workspaces with macOS launchd, which periodically invokes `claude` with a user-defined prompt and logs the result.

## Commands

```bash
# Run the CLI
bun src/index.ts <command>

# CLI commands
bun src/index.ts init [workspace]      # Scaffold HEARTBEAT.md in a workspace
bun src/index.ts add <workspace>       # Register a workspace with launchd
bun src/index.ts remove <workspace>   # Unregister and unload launchd job
bun src/index.ts list                  # List all registered workspaces
bun src/index.ts run <workspace>       # Manually trigger a heartbeat run
bun src/index.ts logs [workspace]      # View run history
```

No build step — Bun runs TypeScript directly. There are no tests.

## Architecture

The tool has a flat `src/` structure with clear per-file responsibilities:

| File | Role |
|---|---|
| `src/index.ts` | CLI command dispatcher |
| `src/config.ts` | `~/.heartbeat/config.json` workspace registry; `taskId` = first 8 chars of SHA-256 of absolute path |
| `src/heartbeat.ts` | Parses `HEARTBEAT.md` — splits `---` YAML frontmatter (name, schedule, timeout, enabled) from the prompt body |
| `src/runner.ts` | Spawns `claude --output-format stream-json --print -`, feeds prompt via stdin, parses streaming JSON, classifies result |
| `src/scheduler.ts` | Generates Apple plist XML; handles interval schedules (`15m`, `1h`, `6h`, `1d`) and full 5-part cron; calls `launchctl load/unload` |
| `src/logs.ts` | Appends/reads `~/.heartbeat/heartbeats.jsonl` (newline-delimited JSON) |

**Data flow:**
```
HEARTBEAT.md (per workspace)
  -> parseHeartbeat()    reads frontmatter + prompt
  -> registerJob()       writes plist to ~/Library/LaunchAgents, loads via launchctl
  -> (launchd fires)
  -> runHeartbeat()      spawns claude CLI, parses stream-json output, classifies result
  -> appendLog()         appends to ~/.heartbeat/heartbeats.jsonl
```

**Result classification** (in `runner.ts`): Claude must respond with `HEARTBEAT_OK` (→ ok status) or `ATTENTION: <description>` (→ attention status). Anything else falls back to attention with the raw text.

**Disk state:**
- `~/.heartbeat/config.json` — workspace registry
- `~/.heartbeat/heartbeats.jsonl` — append-only run log
- `~/Library/LaunchAgents/com.heartbeat.scheduler.<taskId>.plist` — launchd job definitions
