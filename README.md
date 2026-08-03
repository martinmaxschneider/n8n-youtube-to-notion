# n8n Youtube to Notion Summary

Turn a YouTube video into a structured summary page in Notion.

**Project page:** [martin-schneider.ch (EN)](https://martin-schneider.ch/en/tools/process-optimization/n8n-youtube-to-notion) · [Deutsch](https://martin-schneider.ch/tools/prozessoptimierung/n8n-youtube-to-notion)

**Pipeline:** YouTube URL → yt-dlp (audio) → OpenAI Whisper (transcript) → GPT (summary) → Notion page

`npm start` runs two processes side by side:

| Process | Port | Role |
|---|---|---|
| **n8n UI / webhooks** | `4840` | Auth proxy → n8n (login skipped locally) |
| **yt-dlp HTTP service** | `4841` | Fetches metadata and downloads audio for n8n |
| **n8n (internal)** | `14840` | Real n8n process (not opened in the browser) |

---

## Requirements

- [Node.js](https://nodejs.org/) and npm
- [n8n](https://n8n.io) installed globally (`npm install -g n8n`)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [ffmpeg](https://ffmpeg.org) available in your `PATH`
- **Google Chrome** installed and logged into YouTube if needed — the local service uses `--cookies-from-browser chrome` so yt-dlp can access videos that require cookies
- An [OpenAI API key](https://platform.openai.com/api-keys) (Whisper + chat model usage is billed by OpenAI)
- A [Notion integration](https://www.notion.so/my-integrations) with access to the parent page where summaries should be created

---

## Install dependencies

### macOS

```bash
brew install ffmpeg yt-dlp
npm install -g n8n
```

### Ubuntu / Debian

```bash
sudo apt install ffmpeg -y

sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
sudo chmod +x /usr/local/bin/yt-dlp

npm install -g n8n
```

### Project packages

From the repository root:

```bash
npm install
```

---

## Configuration

### 1. Create a Notion integration

The workflow creates child pages under a parent page. Notion only allows that if you create an integration and explicitly connect it to that page.

1. Open [notion.so/my-integrations](https://www.notion.so/my-integrations) and click **New integration**.
2. Choose the workspace where summaries should be stored, give it a name (e.g. `YouTube Summaries`), and create it.
3. Under **Capabilities**, leave content access enabled so the integration can **read**, **update**, and **insert** content (needed to create pages and append blocks).
4. Open the **Secrets** tab and copy the **Internal Integration Secret** (starts with `ntn_` or `secret_`). You will paste this into n8n as the Notion API credential — not into `.env`.
5. In Notion, open (or create) the **parent page** under which new summaries should appear.
6. On that page, open `…` (top right) → **Connections** → **Connect to** / **Add connections** → select your integration and confirm.
7. Copy the parent page ID from the browser URL — the long hex string after the last `/` and before any `?`.

Example: `https://www.notion.so/My-Page-abc123def4567890abcdef1234567890` → `abc123def4567890abcdef1234567890`

Without the connection in step 6, Notion returns permission errors and no page is created.

### 2. Environment file

```bash
cp .env.example .env
```

Edit `.env`:

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | Yes | OpenAI API key for Whisper and the summary model |
| `NOTION_PARENT_PAGE_ID` | Yes | Notion page ID from step 1 (parent for new summary pages) |
| `SUMMARY_LANGUAGE` | Optional | Output language for the GPT summary (default: `German`). Use a language name such as `English`, `French`, or `Spanish` |
| `N8N_HOST` | Optional | Defaults to `localhost` |
| `N8N_PROTOCOL` | Optional | Defaults to `http` |
| `WEBHOOK_URL` | Optional | Defaults to `http://localhost:4840/` |
| `TIMEZONE` | Optional | Defaults to `Europe/Berlin` |

### 3. Start the stack

```bash
npm start
```

- n8n UI: [http://localhost:4840](http://localhost:4840)
- yt-dlp health check: [http://localhost:4841/health](http://localhost:4841/health)

On very first launch only, complete the n8n owner account setup once (needed so an owner user exists in the DB).
After that, `n8n-auth-proxy.js` injects a local auth cookie on port `4840`, so the login screen is skipped.

### 4. Import the workflow (if it is not there yet)

The workflow is **not** loaded automatically when you start the stack. If you open [http://localhost:4840](http://localhost:4840) and do not see **YouTube to Notion Summary** in the workflow list, import it once from this repo:

1. Open the n8n UI: [http://localhost:4840](http://localhost:4840)
2. Go to **Workflows** (left sidebar).
3. Open the menu (three dots `…` or the create menu in the top right) → **Import from File…**  
   (In some n8n versions: **Add workflow** → **Import from File…**)
4. Choose this file from the repository:

   [`workflows/youtube-to-notion.json`](workflows/youtube-to-notion.json)

5. Confirm the import. n8n opens the workflow **YouTube to Notion Summary**.
6. Create / connect credentials (the import references these names — you can keep them or create new ones and re-select them on the nodes):
   - **OpenAi account** (type: OpenAI) — paste your OpenAI API key  
     Used by nodes: `OpenAI Whisper`, `GPT-4o Zusammenfassung`
   - **Notion account** (type: Notion API) — paste the Internal Integration Secret from step 1  
     Used by nodes: `Create Notion Page`, `Append Blocks to Notion`
7. If a node still shows a red warning on credentials, open the node → **Credential** → select the matching account.
8. Toggle the workflow **Active** (top right). Required so the webhook `POST /webhook/youtube-summary` is registered.

You only need this import once per n8n instance. After that it stays in your local n8n database (`~/.n8n`).

The workflow reads `$env.NOTION_PARENT_PAGE_ID` and `$env.SUMMARY_LANGUAGE`, so n8n is started with env access enabled (`N8N_BLOCK_ENV_ACCESS_IN_NODE=false` via `npm start`).

---

## Usage

### Manual (inside n8n)

For a one-off run from the editor:

1. Open the imported **YouTube to Notion Summary** workflow.
2. Click the **YouTube URL Input** node (the Set node on the manual branch).
3. Paste the YouTube URL into the `url` field value (replace the sample URL).
4. Click **Execute workflow** / **Test workflow** (runs from the **Manual Trigger**).

The manual branch does not use the webhook. You must put the URL in **YouTube URL Input** before each test run; the Manual Trigger itself has no URL field.

### Webhook

```http
POST http://localhost:4840/webhook/youtube-summary
Content-Type: application/json

{
  "youtube_url": "https://www.youtube.com/watch?v=..."
}
```

Successful response:

```json
{
  "success": true,
  "notion_page_url": "https://www.notion.so/..."
}
```

---

## Notion page structure

Each run creates a new Notion page with:

- A callout with channel name and video duration
- A bookmark link to the YouTube video
- A structured summary in your configured language (headings, numbered lists, bullet points)

---

## Notes

- **Costs:** OpenAI charges for Whisper transcription and the chat completion used for the summary. Longer videos cost more.
- **Chrome cookies:** Keep Google Chrome installed. On some systems yt-dlp must be able to read the Chrome cookie store (Chrome should not be fully locked down against that).
- **Ports:** `4840` (auth proxy), `4841` (yt-dlp), and `14840` (internal n8n) must be free locally.
- **Language:** Set `SUMMARY_LANGUAGE` in `.env` (default `German`). Restart `npm start` after changing it so n8n picks up the new value.

---

## License

[MIT](LICENSE)
