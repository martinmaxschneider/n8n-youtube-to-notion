# n8n Video to Notion Summary

Turn a YouTube video into a structured German summary page in Notion.

**Pipeline:** YouTube URL → yt-dlp (audio) → OpenAI Whisper (transcript) → GPT (summary) → Notion page

`npm start` runs two processes side by side:

| Process | Port | Role |
|---|---|---|
| **n8n** | `5678` | Workflow UI, webhook, OpenAI + Notion nodes |
| **yt-dlp HTTP service** | `3333` | Fetches metadata and downloads audio for n8n |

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

### 1. Environment file

```bash
cp config/example.env .env
```

Edit `.env`:

| Variable | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | Yes | OpenAI API key for Whisper and the summary model |
| `NOTION_PARENT_PAGE_ID` | Yes | Notion page ID under which new summary pages are created |
| `N8N_HOST` | Optional | Defaults to `localhost` |
| `N8N_PROTOCOL` | Optional | Defaults to `http` |
| `WEBHOOK_URL` | Optional | Defaults to `http://localhost:5678/` |
| `TIMEZONE` | Optional | Defaults to `Europe/Berlin` |

**Finding `NOTION_PARENT_PAGE_ID`:** open the target page in Notion and copy the ID from the URL — the long string after the last `/` and before any `?`.

Example: `https://www.notion.so/My-Page-abc123def4567890abcdef1234567890` → `abc123def4567890abcdef1234567890`

**Share the Notion page with your integration:** open the parent page → `…` → *Connections* / *Add connections* → select your integration. Without this, page creation fails.

> The Notion API secret is **not** read from `.env` by the workflow. You add it in n8n as a **Notion API** credential (see below).

### 2. Start the stack

```bash
npm start
```

- n8n UI: [http://localhost:5678](http://localhost:5678)
- yt-dlp health check: [http://localhost:3333/health](http://localhost:3333/health)

On first launch, complete the n8n owner account setup in the browser.

### 3. Import the workflow

1. In n8n: **Workflows → Import from File**
2. Select [`workflows/youtube-to-notion.json`](workflows/youtube-to-notion.json)
3. Create credentials (names can match the stubs in the import):
   - **OpenAI** — paste your OpenAI API key
   - **Notion API** — paste your Notion integration secret
4. Assign those credentials to the OpenAI and Notion nodes if n8n did not map them automatically
5. **Activate** the workflow (required for the webhook)

The workflow uses `$env.NOTION_PARENT_PAGE_ID`, so n8n is started with env access enabled (`N8N_BLOCK_ENV_ACCESS_IN_NODE=false` via `npm start`).

---

## Usage

### Manual (inside n8n)

1. Open the imported workflow
2. Set the YouTube URL in the **YouTube URL Input** node
3. Click **Test workflow**

### Webhook

```http
POST http://localhost:5678/webhook/youtube-summary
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
- A structured German summary (headings, numbered lists, bullet points)

---

## Notes

- **Costs:** OpenAI charges for Whisper transcription and the chat completion used for the summary. Longer videos cost more.
- **Chrome cookies:** Keep Google Chrome installed. On some systems yt-dlp must be able to read the Chrome cookie store (Chrome should not be fully locked down against that).
- **Ports:** `5678` (n8n) and `3333` (yt-dlp service) must be free locally.
- **Language:** The GPT prompt produces a German summary by default; edit the summary node in n8n to change that.

---

## License

[MIT](LICENSE)
