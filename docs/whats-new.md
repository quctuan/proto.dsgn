# Post-update highlights

Set `OD_WHATS_NEW_URL` to serve an optional highlight on Home. Without that setting, the card is disabled in every release channel. The daemon reads the document through `GET /api/whats-new` and the local `od whats-new` command.

A highlight requires `id`, `title`, and `body`. It may also include `imageUrl`, `linkUrl`, `ctaLabel`, and per-locale overrides under `locales`. Use HTTPS for image and link URLs. Give a new highlight a new ID so users see it once.

An empty object retires the highlight. The file [whats-new.json](whats-new.json) is a validated example of that state.
