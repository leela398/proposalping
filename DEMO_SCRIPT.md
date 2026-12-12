# ProposalPing — 2-Minute Demo Script

## Before the Demo (Important: Free-Tier Warmup)
1. Open `https://<your-domain>/health` in your browser 60 seconds before starting so the Render instance is awake.
2. Have **Claude** open with your ProposalPing custom connector enabled (`https://<your-domain>/mcp/<token>`).
3. Have a normal browser tab logged into ProposalPing (`/app`) and a **Private / Incognito** window ready to simulate the client.

---

## Minute 0:00 – 0:35 | Draft & Save via Claude (MCP)
1. In **Claude**, prompt:
   > *"Write a proposal for a logo design for Riya at Bloom Cafe, ₹40,000, 2 weeks, and save it in ProposalPing."*
2. Show that Claude drafts the full proposal text itself and calls `create_proposal`.
3. Point out the returned `edit_url` and `public_url` (currently a `draft`).

## Minute 0:35 – 1:05 | Review, Edit & Live Preview in Dashboard
1. Switch to the **ProposalPing Dashboard** (`/app`) and refresh—the new draft appears immediately.
2. Click **Edit** to open `/app/proposals/:id`.
3. Tweak a line (e.g., adjust timeline or deliverables) and point out the **Live Public Preview** updating in real time.
4. Click **Save Changes**, then click **Publish Proposal** and **Copy public link**.

## Minute 1:05 – 1:40 | Client Views & Accepts (Private Window)
1. Open the copied `/p/:slug` link in the **Private / Incognito** window.
2. Show the clean, printable client proposal view.
3. Scroll to **Ready to move forward?**, type `Riya Sharma`, check the confirmation box, and click **Accept Proposal**.
4. Point out the green confirmation banner and that the proposal is now locked/read-only.

## Minute 1:40 – 2:00 | Back to Dashboard & Claude Tracking
1. Refresh `/app` (or ask Claude: *"Check the status of my Bloom Cafe proposal"* via `get_proposal_status`).
2. Show status **`accepted`**, **Views: 1**, `accepted_by_name: Riya Sharma`, and the full event timeline (`created` → `edited` → `published` → `viewed` → `accepted`).
