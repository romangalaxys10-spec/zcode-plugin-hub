# Changelog

## 0.1.0 - 2026-11-02

- Initial release: stdlib wrapper around the documented `mika` CLI for driving Mika on an Android phone from the desktop.
- Subcommands: status, connect, send, status-poll, list, answer, result, cancel, with JSON or human output, poll timeouts, and `--adb-serial` passthrough.
- Missing-CLI path prints the documented install instructions and exits 2.
- Workflow skill with documented prerequisites (adb, `adb devices`, install path), connect flow, and task lifecycle; payments/consent explicitly left to the phone.
