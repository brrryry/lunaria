# Lunaria ↔ OpenClaw Integration

Connect your local **OpenClaw** server directly to your **Lunaria** financial data.

---

## ⚡ Quick 1-Minute Setup

### Step 1: Copy Skill to OpenClaw
Copy this folder into your OpenClaw skills directory:

```bash
# If using workspace skills:
mkdir -p ~/.openclaw/workspace/skills/lunaria
cp -r ./openclaw-skill/* ~/.openclaw/workspace/skills/lunaria/

# OR if using global skills:
mkdir -p ~/.openclaw/skills/lunaria
cp -r ./openclaw-skill/* ~/.openclaw/skills/lunaria/
```

### Step 2: Ensure Permissions
Make sure the CLI script is executable:
```bash
chmod +x ~/.openclaw/workspace/skills/lunaria/lunaria.sh
```

### Step 3: Configure Your Agent Key
Set `LUNARIA_AGENT_API_KEY` in Lunaria's `.env` and export the same key in your OpenClaw environment:
```bash
export LUNARIA_AGENT_API_KEY=your_openclaw_agent_api_key_here
```
`lunaria.sh` requires `LUNARIA_AGENT_API_KEY` to be set in the environment and exits with an error if it is missing.

---

## 💬 What to Ask Your OpenClaw Agent

Now you can message OpenClaw via **Telegram**, **Discord**, **WhatsApp**, or your web UI:

* *"What's my net worth and cash balance right now?"*
* *"How much did I spend this week?"*
* *"Am I on track with my monthly budget?"*
* *"Give me my morning financial briefing."*
* *"What are my top expenses from the past 14 days?"*
* *"Categorize that $34.50 charge as Dining."*

---

## ⏰ Autonomous Morning Briefings (OpenClaw Cron)

You can set up a recurring cron task in OpenClaw (e.g. daily at 8:00 AM) to automatically send you a financial digest:

**Prompt to OpenClaw:**
> *"Every morning at 8:00 AM, run the Lunaria briefing command and send me a concise financial snapshot with my net worth, yesterday's spending, and budget status."*
