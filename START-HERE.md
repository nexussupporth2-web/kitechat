# KiteChat: full project and setup guide (version V2.5)

This zip is the whole KiteChat app: the screens (`src`), the Cloudflare server (`cf`), the original Render server (`server.ts`, `server`), images and icons (`public`), and the setup notes (`docs`).

**Which hosting does Kite use?** Today it runs on **Cloudflare** (Workers + Durable Objects + R2), code pushed from **GitHub**. There is no SQL database and no Vercel in this project. See "About Vercel" at the end.

```
Your phone ──upload──▶ GitHub ──auto build──▶ Cloudflare Worker (app, chat, calls)
                                                   │
                                     Cloudflare R2 (photos, videos, files)
```

---

## PART 1: GitHub (keeps your code)

1. Go to github.com and sign in. Tap **+**, then **New repository**. Name it `kitechat`. Choose **Private**. Tap **Create repository**.
2. Unzip this file on your phone (or computer). You get one folder with `src`, `cf`, `server`, `public`, `package.json` and more.
3. On the new repository page tap **uploading an existing file**. Select **all files and folders** from the unzipped folder and drop them in. (On a phone, GitHub may take folders one at a time. Upload the loose files first, then each folder.)
4. At the bottom tap **Commit changes**.

Never upload passwords or keys to GitHub. The project already ignores `.env` files.

**Updating later:** open the folder that holds the file (for example `src`), tap **Add file, then Upload files**, drop the new file, and Commit. Cloudflare rebuilds by itself in 2 to 3 minutes.

---

## PART 2: Cloudflare (runs the app)

### A. Storage for photos, videos and files (R2)
1. Log in at dash.cloudflare.com, then **R2 Object Storage**, **Create bucket**. Name it `kitechat`.
2. Open the bucket, **Settings**, **CORS Policy**, **Add**. Paste the text from `cloudflare/cors.json` in this project. Change the web address inside it to your own app address (for example `https://kitechat-test.YOURNAME.workers.dev`, or your own domain).
3. **R2**, **Manage API tokens**, **Create API token** with **Object Read & Write** for the `kitechat` bucket. Copy the three values: **Account ID**, **Access Key ID**, **Secret Access Key**. Keep them private.

### B. Connect GitHub to a Worker
1. **Workers & Pages**, **Create**, **Import a repository** (Workers Builds). Choose the `kitechat` repository, branch `main`.
2. Use the same settings as your test copy:
   - **Build command:** `npm install && npm run build`
   - **Deploy command:** `npx wrangler deploy -c cf/wrangler.jsonc`
3. Save and deploy. After the first build, Cloudflare gives you the app address ending in `.workers.dev`.

The file `cf/wrangler.jsonc` already sets up the chat storage (Durable Object `Hub`), the R2 bucket named `kitechat`, and the translation AI. Change `"name"` there if you want a different app name.

### C. Settings and secrets
Open the Worker, **Settings**, **Variables and Secrets**. Add these. Use **Secret** type for anything private:

| Name | What to put | Needed? |
| --- | --- | --- |
| `AUTH_SECRET` | A long random text (40+ letters and numbers). Signs logins. | Yes |
| `ADMIN_ID` | The User ID that becomes the admin, for example `KITEADMIN` | Yes |
| `R2_ACCOUNT_ID` | From the R2 token step | Yes (photos, videos) |
| `R2_ACCESS_KEY_ID` | From the R2 token step | Yes |
| `R2_SECRET_ACCESS_KEY` | From the R2 token step | Yes |
| `R2_BUCKET` | `kitechat` | Yes |
| `SIGHTENGINE_USER`, `SIGHTENGINE_SECRET` | Adult-content check keys from sightengine.com | For posting |
| `TURN_KEY_ID`, `TURN_API_TOKEN` | Cloudflare Realtime TURN keys, so calls work on mobile data | Recommended |

After saving, redeploy (or push any change to GitHub).

### D. First login
1. Open the app address. Tap **Register** and create the account whose User ID equals `ADMIN_ID`. That account is the admin.
2. Open the menu (the three dots) to see **System Broadcast**, **Moderation** and **Office accounts**.
3. Every user must tap **Allow** on the notifications screen before they can enter.

---

## PART 3: Updating the app (every time)
1. Receive a zip of changed files with their folder names.
2. Upload each file into the same folder on GitHub (Add file, Upload files), Commit.
3. Wait 2 to 3 minutes, then refresh the app. Name the version in the zip (V2.6, V2.7, ...). Every 50 updates the first number goes up: after V2.50 comes V3.1. Also change the number in `src/version.ts`, which is shown at the bottom of the menu.

---

## Alternative: Render (the original hosting)
The project still contains the first Node server (`server.ts`, `render.yaml`). The complete step-by-step is in `docs/SETUP.md` (GitHub, then R2, then Render). Use it only if you ever leave Cloudflare. Not every newer feature (for example closed-app notifications and Office accounts) exists on the Render server, because the Cloudflare server in `cf/` is the main one now.

## About Vercel
Vercel is **not suitable** for Kite as it is. Kite keeps one live chat connection (WebSocket) and stores everyone's accounts and messages in one place. Vercel's servers start and stop for each request, so they cannot hold that connection or that storage. Putting only the screens on Vercel would still need the Cloudflare Worker behind it, and would add problems with logins and security for no benefit. Use Cloudflare for everything.

## About SQL
There is no SQL database. Accounts and messages live in Cloudflare Durable Object storage, and files live in R2. A SQL database (such as Postgres) is only worth adding much later, when you have many thousands of users.

## Before going public
- Replace the test address in `cloudflare/cors.json` and in `cf/hub.ts` (`PUSH_SUBJECT`) with your real address.
- Rotate any key you ever pasted into a chat or message.
- Delete old unused R2 tokens.
- Keep a copy of this zip somewhere safe.
