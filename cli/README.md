# TokenStream CLI Watcher

Zero-dependency Node.js (`>=18`) watcher that tails local session/usage files from **Claude Code**, **Codex CLI**, and **Cursor** and streams numeric token deltas to your TokenStream profile (`platform: "cli"`).

## Quickstart

```bash
node cli/watch.js --key YOUR_API_KEY
```

Credentials are saved to `~/.tokenstreamrc.json` and failed batches are queued in `~/.tokenstream-queue.json` for automatic offline retry.
