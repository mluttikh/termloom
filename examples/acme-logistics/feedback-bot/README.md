# Feedback bot

Lets domain experts give feedback from the website **without a GitHub account**. The website's
feedback buttons open a short form; this bot receives it and creates a GitHub issue that looks
exactly like one from the GitHub issue forms, so triage and stewards handle both the same way.

It is a small [Cloudflare Worker](https://developers.cloudflare.com/workers/) (the free plan is
plenty). Without it, the buttons simply open GitHub's own forms.

## Try it locally (no accounts needed)

```bash
node dev.mjs                          # dry run on http://localhost:8787: shows the issue, creates nothing
```

In another terminal, from the repository root:

```bash
termloom serve                        # with feedback.endpoint: "http://localhost:8787" in ontology.yaml
```

Open a term, send feedback, and watch the issue text appear in the first terminal.

## Deploy

1. **Give the bot a GitHub identity.** Two options:

   - **A GitHub App (recommended, and what companies usually require).** The bot then works with
     short-lived tokens limited to creating issues in this one repository, issues appear as created
     by the app rather than by a person, and nothing breaks when someone leaves.
     On GitHub: your organisation → Settings → Developer settings → GitHub Apps → New GitHub App
     (on your own server or ghe.com, the same menu there).
     - Name: e.g. "Vocabulary feedback". Homepage URL: the website's address.
     - Webhook: switch *Active* off.
     - Repository permissions: **Issues: Read and write** and **Pull requests: Read and write**
       (Metadata: read-only is added automatically). Nothing else. The pull-request permission lets
       people say what they think of a proposed change on its preview: the bot adds their verdict as
       a comment on the pull request. Without it, everything else works.
     - Where can it be installed: *Only on this account*.
     - Create it, note its **App ID**, and *Generate a private key* (a `.pem` file).
     - *Install App* → only select repositories → this repository. Organisation owners may need to
       approve the installation.
     - If your organisation uses an IP allow list, enable *IP allow list configuration for installed
       GitHub Apps* and add the bot's outgoing addresses to the app's IP allow list, or the calls
       will be refused.

   - **A fine-grained personal access token** (quicker for trying it out): Settings → Developer
     settings → Fine-grained tokens → Generate new token; only this repository; *Issues: Read and
     write* and *Pull requests: Read and write*. Organisations may need to approve it, or may not
     allow such tokens at all.

2. **Check `wrangler.toml`**: `GITHUB_REPO`, `GITHUB_API_URL`, `BASE_IRI` and `ALLOWED_ORIGINS`
   (the website's address without a path, e.g. `https://owner.github.io`; for a privately
   published site, the origin of `site.url` in `ontology.yaml`). For a GitHub App, also set
   `GITHUB_APP_ID`. If `ontology.iri` in `ontology.yaml` isn't the default, set `ONTOLOGY_IRI` to it,
   so feedback on classes and properties is accepted too.
3. **Deploy** (needs a free Cloudflare account and Node.js):
   ```bash
   npx wrangler login
   npx wrangler secret put GITHUB_APP_PRIVATE_KEY < app.private-key.pem   # or: secret put GITHUB_TOKEN
   npx wrangler deploy                       # prints the bot's address, e.g. https://....workers.dev
   ```
4. **Turn it on**: put that address in `ontology.yaml` under `feedback.endpoint`, commit and push.
   The website is rebuilt with the form.

The bot is a standard web request handler (`handle(request, env)` in `worker.js`), so it can also
run on other platforms your company allows, such as a container with `node dev.mjs`, Deno or Bun;
pass the same settings as environment variables.

## Sign in with GitHub, for the editor (optional)

The website has an editor at `<site>/edit/`. People who may change the repository can sign in there
with an access token they create themselves; with this option they just click *Sign in with GitHub*.

1. In the GitHub App from step 1 above (a GitHub App is required for this), add the repository
   permissions **Contents: Read and write** and **Pull requests: Read and write**. The bot's own
   tokens stay limited to issues; these permissions are only used on behalf of people who sign in,
   and never go beyond what each person may do themselves. Organisation owners approve the change.
2. Set the app's **Callback URL** to the bot's address followed by `/auth/callback`
   (e.g. `https://....workers.dev/auth/callback`), and tick *Expire user authorization tokens*.
3. *Generate a new client secret*, and copy the app's **Client ID**.
4. Put `GITHUB_CLIENT_ID = "Iv1...."` in `wrangler.toml`, then:
   ```bash
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler deploy
   ```

The editor finds the button by itself (through `feedback.endpoint`). Sign-in only works from the
addresses in `ALLOWED_ORIGINS`; the token is handed to the editor in the part of the address after
`#`, which browsers never send to any server, and is kept only in that browser tab.

**The same service for the editor of your data.** varda's editor on a website can use it too, so nobody
has to make a token there either. Install the GitHub App on the data's repository as well, add that
website's address (without a path) to `ALLOWED_ORIGINS` and deploy the bot again. In the data project's
`varda.yaml`, put the bot's address under `web_editor: sign_in:`.

## Spam protection

- A hidden field that only bots fill in, and a minimum time to fill in the form. Bots get a normal
  "thank you" so they don't adapt.
- Only the website's own address (`ALLOWED_ORIGINS`) may send feedback, and only about terms
  under `BASE_IRI`. Texts are length-limited, and `@mentions` are defused so visitors can't
  notify GitHub users.
- Optional, recommended for public sites: [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/),
  a privacy-friendly check that usually needs no clicks. Create a widget for the website's domain,
  run `npx wrangler secret put TURNSTILE_SECRET` with its secret key, and put its site key in
  `ontology.yaml` under `feedback.turnstile_site_key`.

The bot can only create issues and comments in one repository, so a leaked key or token can at worst
create spam issues; revoke it on GitHub (generate a new app key, or a new token) and set the new one.

## Email notifications

Optional. People who send feedback from the website have no GitHub account, so GitHub can't tell them about
replies. With notifications on, the forms get an optional email field; the sender then gets an
email for each reply, and one when the feedback is closed. Off by default.

1. **A place for the addresses**: a Cloudflare KV namespace, bound as `SENDERS`:
   ```bash
   npx wrangler kv namespace create SENDERS     # prints an id; add it to wrangler.toml:
   ```
   ```toml
   [[kv_namespaces]]
   binding = "SENDERS"
   id = "<the id>"
   ```
2. **A way to send email**: an account at [Resend](https://resend.com) with your domain verified,
   then `npx wrangler secret put RESEND_API_KEY` and `MAIL_FROM` in `[vars]` (such as
   `"Acme vocabulary <vocabulary@acme.example>"`). Or, for your company's own mail service, a web
   address that accepts `{"to", "subject", "text"}` as JSON: `MAIL_WEBHOOK_URL`. Set `SITE_TITLE`
   to the vocabulary's name, for the emails.
3. **A shared secret** between the bot and the repository: make a long random string, then
   `npx wrangler secret put NOTIFY_SECRET`, and add the same string to the repository as the
   Actions secret `TERMLOOM_NOTIFY_SECRET` (Settings → Secrets and variables → Actions).
4. **Turn it on**: `feedback.notify: true` in `ontology.yaml`. The `notify-senders` workflow passes
   each reply and the closing of website feedback to the bot (`POST /notify`), which emails the
   sender if they asked for it.

## Privacy

Feedback is published as a public GitHub issue (in a public repository). The form says so, and the
name field is optional.

The bot stores nothing, unless email notifications are on and a sender gives an address. Then the
address is kept in the bot's `SENDERS` store only, with the issue number, so the issue never shows
it. It is used only to tell that sender about replies to that feedback, and deleted when the issue is
closed, when the sender clicks *Stop these emails* in an email, or after a year at the latest. The
repository's maintainers can't see the addresses; whoever runs the Cloudflare account can. Mention it
in your privacy statement if you have one.

## Tests

```bash
node --test
```
