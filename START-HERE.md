# Start here (no coding needed)

## Run it on your own computer

**Step 1. Install Node.js (one time only)**
Go to https://nodejs.org and download the **LTS** version. Install it like any normal program (Next, Next, Finish).

**Step 2. Unzip this folder**
Right-click the zip, choose "Extract All" (Windows) or double-click it (Mac). Do not run things from inside the zip.

**Step 3. Double-click the starter**
- Windows: `start-windows.bat`
- Mac: `start-mac.command`
  (If Mac says it can't be opened: right-click it, choose Open, then Open again. If it says "permission denied", open Terminal, type `chmod +x `, drag the file into the window, press Enter, then try again.)

A black window opens. The first time, it asks two questions (your email and your WhatsApp number) and then installs everything. This takes a few minutes. Your browser then opens the app automatically.

**Step 4. Create your account**
On the website, sign up using the **same email** you typed in the black window. That account becomes the admin. Admin page: `http://localhost:3000/admin.html`

**Step 5. Stopping and starting again**
Close the black window to stop the app. Double-click the starter again to start it. It will not ask questions again.

## If something goes wrong
- *"Node.js is not installed"*: do Step 1, then double-click again.
- *Window closes instantly or shows red text*: take a screenshot of the window and send it to whoever built the app.
- *"Port already in use"*: the app is already running in another black window. Close that one first.
- *Want to change the email or WhatsApp number later*: delete the file named `.env` and start again.

## Putting it online so other people can use it
Running it on your computer means only you can use it, and only while the window is open. To share it you need a host such as Railway or Render. Things that must be set up there:
1. Environment variables: `JWT_SECRET` (copy it from your `.env` file), `ADMIN_EMAIL`, `WHATSAPP_NUMBER`, `TRUST_PROXY=1`, and `APP_URL` (your public web address).
2. A **persistent disk/volume mounted at `/data`**. Without it, all accounts and data are erased whenever the host restarts. Free plans often don't include one.
3. Create the admin account first, before sharing the link.

Keep `BILLING_ENABLED=0` until you are ready to take payments.

**Never share or upload your `.env` file.** It holds your secret key.
