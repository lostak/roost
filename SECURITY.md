# Security

Roost is a public repository. Nothing that grants access belongs in its source: webhook URLs, passwords and
keys live only in the gitignored `.env` in your Roost folder (or in real environment variables).

| Setting | What it does | Where it lives |
|---|---|---|
| `FEEDBACK_RELAY_BUG`, `FEEDBACK_RELAY_FEATURE` (or one `FEEDBACK_RELAY`) | Catch-hook (e.g. a Make webhook) the Contact form posts to, one per toggle | `.env` |
| `CONTACT_WEBHOOK_BUG`, `CONTACT_WEBHOOK_FEATURE` (or one `CONTACT_WEBHOOK`), `CONTACT_EMAIL` | Your own Slack/Discord webhook, posted to directly; `CONTACT_EMAIL` fills in "Email it" | `.env` |
| `DEV_UNLOCK_HASH` | scrypt hash of the developer-mode password; the password itself is never stored | `.env` |
| `ai_key` / `ANTHROPIC_API_KEY` | Optional AI insights | `config.json` / environment |

Set the first three by double-clicking **Set-Private-Settings.bat** in your Roost folder (or
`node localsecrets.js setup --dir <your Roost folder>`), then restart Roost. With nothing set, the Contact form
saves to `feedback.jsonl` and offers a prefilled email or a copy, and developer mode doesn't appear.

## Rotation needed after December 2026

Earlier versions of `server.js` contained two Make webhook URLs (bug reports and feature requests) and the
developer-mode password in plain text. They're gone from the current source but remain in git history, so treat
them as public:

1. **Make webhooks (one per scenario: bug reports, then feature requests).** In Make, open the scenario, click
   the **Webhooks** trigger module, click **Add** to create a new webhook, **Save**, then **Copy address to
   clipboard**. Save the scenario. Then open **Webhooks** in Make's left menu and **Delete** the old hook, so the
   leaked address stops working.
2. **Give Roost the new addresses.** Double-click **Set-Private-Settings.bat** in your Roost folder, paste the
   bug-report URL and the feature-request URL, and restart Roost. Each computer or Windows-app install that
   should send feedback to Slack needs this once.
3. **Developer password.** At the same prompt, type a new developer password (twice). The old one no longer
   works anywhere: Roost only accepts the password whose hash is in that computer's `.env`. Don't reuse the old one
   anywhere else.
4. Optional: in each Make scenario, add a filter (e.g. `source` equals `Roost`) and a Slack rate limit, since any
   catch-hook a desktop app posts to can be found on that computer.

No Slack webhook was ever in this repo (Make holds the Slack connection), so nothing in Slack needs rotating.

## Reporting a problem

Please use the in-app Contact form (Bug report) or open a GitHub issue without sensitive details, and say you'd
like to share more privately.
