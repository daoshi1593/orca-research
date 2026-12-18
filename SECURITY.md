# Security and data handling

- Install only in a private directory controlled by your own account. The launcher, Node path, tools and version pointer are trusted local files. Launch from the generated shortcut to keep the Research profile separate.
- The local installer builds upstream code and dependencies with your user permissions. Review upstream changes before upgrading. The Windows installer is checked before extraction. The resulting customized package is built locally.
- Selecting the Codex update action sends the task prompt and any source excerpts read by Codex to the configured model service. The merge workspace is isolated from the live checkout. Workspace-write restricts writes but is not a confidentiality boundary for all local reads. Keep credentials outside workspaces. Use a separate OS account if necessary.
- Cloud sessions rely on your own CLI identity and provider. Never commit an installation directory, local storage, agent logs, transcripts, screenshots containing project data, access keys or backups. Update logs and model reports may include sensitive context.
- The scheduled workflow never uses local profiles or model credentials. Only a validated release pin may be proposed. Review the upstream tag, source, license changes and Windows runtime before merging a sync PR.
- Report security issues privately using the repository Security tab when available. Avoid including personal data or credentials in public issues. Revoke any exposed credentials at their provider immediately.
