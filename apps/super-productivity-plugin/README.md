# PaperSync plugin for Super Productivity

Requires Super Productivity 18.21.2 or newer. Install the ZIP from PaperSync Settings under Super Productivity Settings → Plugins. Open the plugin settings and paste a connection key created in PaperSync. Connect one installation; SuperSync synchronizes its imported tasks to your other devices.

Click the “Import homework” header button to fetch approved homework, choose a project, review the subject tags, and import. Each subject automatically selects an existing tag with the same name, ignoring case and surrounding spaces. Missing or duplicate matches require choosing a tag or “No tag”; you can also change an automatic match. These choices apply to that import only. Cancel leaves the queue untouched. The plugin makes no background checks. Existing tasks keep their project and tags when PaperSync updates their wording, due date, or details. Keys stay in Super Productivity’s local secret storage. Replacing or revoking a key in PaperSync invalidates the old connection.

Tasks carry a PaperSync ID in their notes. A retry finds that ID in active or archived tasks before creating anything. Reviewed wording and a reviewed due date, including its removal, are applied to the matching active task, so correcting an already saved entry with “Review entry” updates its task. The marker and the week, written-on day, and subject lines right after it follow the reviewed entry; other notes written in Super Productivity are kept. Completion is managed in Super Productivity, and archived tasks stay archived. Keep the marker in the task notes if you want retries to recognize the task. A later scan that reads wording different from both the saved reading and its correction creates a distinct task, so check the review before approving it.

Install the current ZIP before importing corrections. PaperSync holds corrections back from plugin 1.2.0 and older because they cannot rename tasks. Version 1.3.0 acknowledges corrections without updating the day or subject in task notes. Upgrading cannot replay those corrections. Check the notes on affected tasks and correct them by hand.

`src/api.ts` describes the methods this plugin uses from the [v18.21.2 host contract](https://github.com/super-productivity/super-productivity/blob/v18.21.2/packages/plugin-api/src/types.ts). The published `@super-productivity/plugin-api` package is older and lacks the supported HTTP and secret-storage APIs.

Run `bun run build` to generate `dist/papersync-plugin.zip`. The plugin has no environment variables. Its sole network destination is declared in `manifest.json` and `src/import-homework.ts`.

For another PaperSync deployment address, change `serviceUrl` in `src/import-homework.ts` and the matching host in `manifest.json` before building. The distributed ZIP targets `papersync.vornholt.online`; a key from another deployment will not connect it to that deployment.
